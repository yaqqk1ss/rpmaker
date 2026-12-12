import { useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Combine, Crown, Loader2, RotateCcw } from 'lucide-react';
import { Modal } from './Modal';
import { PackThumb } from './PackThumb';
import { toast } from './Toast';
import { Pack, usePacks } from '../lib/packs';
import { analyze, defaultName, highestVersion, MERGE_LIMIT, mergePacks, pickAll, winnerOf } from '../lib/merge';
import { prettyName } from '../lib/textures';
import { useVersions } from '../lib/versions';
import { useT } from '../i18n';
import './MergeModal.css';

const PAGE = 48;

interface Props {
  open: boolean;
  packs: Pack[];
  pro: boolean;
  onClose(): void;
  onNeedPro(): void;
  onLimit(): void;
  onCreated(pack: Pack): void;
}

export function MergeModal({ open, packs, pro, onClose, onNeedPro, onLimit, onCreated }: Props) {
  const t = useT();
  const versions = useVersions((s) => s.list);
  const [order, setOrder] = useState<string[]>([]);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [version, setVersion] = useState('');
  const [touched, setTouched] = useState({ name: false, desc: false, version: false });
  const [openCats, setOpenCats] = useState<Set<string>>(new Set());
  const [shown, setShown] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const max = pro ? MERGE_LIMIT.pro : MERGE_LIMIT.free;
  const byId = useMemo(() => new Map(packs.map((p) => [p.id, p])), [packs]);
  const selected = useMemo(() => order.map((id) => byId.get(id)).filter((p): p is Pack => !!p), [order, byId]);
  const idsKey = useMemo(() => [...order].sort().join('|'), [order]);
  const info = useMemo(() => analyze(selected), [selected]);
  const rest = useMemo(() => packs.filter((p) => !order.includes(p.id)).sort((a, b) => b.updatedAt - a.updatedAt), [packs, order]);
  const mixedVersions = new Set(selected.map((p) => p.version)).size > 1;
  const fromGallery = selected.some((p) => p.origin);

  const groups = useMemo(() => {
    const m = new Map<string, typeof info.conflicts>();
    for (const c of info.conflicts) m.set(c.category, [...(m.get(c.category) ?? []), c]);
    return [...m.entries()];
  }, [info]);

  useEffect(() => {
    if (!open) return;
    setOrder([]); setPicks({}); setName(''); setDesc(''); setVersion('');
    setTouched({ name: false, desc: false, version: false });
    setOpenCats(new Set()); setShown({}); setBusy(false);
  }, [open]);

  useEffect(() => { setPicks({}); }, [idsKey]);

  useEffect(() => {
    if (!selected.length) return;
    if (!touched.name) setName(defaultName(selected));
    if (!touched.desc) setDesc(selected[0].description);
    if (!touched.version) setVersion(highestVersion(selected));
  }, [selected, touched]);

  const catLabel = (c: string) => { const l = t(`categories.${c}`); return l.startsWith('categories.') ? c : l; };
  const packName = (id: string) => byId.get(id)?.name.trim() || t('common.untitled');

  function toggle(id: string) {
    if (order.includes(id)) { setOrder(order.filter((x) => x !== id)); return; }
    if (order.length >= max) { if (!pro) onNeedPro(); return; }
    setOrder([...order, id]);
  }

  function move(id: string, dir: -1 | 1) {
    const i = order.indexOf(id), j = i + dir;
    if (j < 0 || j >= order.length) return;
    const next = [...order];
    [next[i], next[j]] = [next[j], next[i]];
    setOrder(next);
  }

  function toggleCat(c: string) {
    setOpenCats((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; });
  }

  async function submit() {
    if (busy || selected.length < 2 || !name.trim()) return;
    setBusy(true);
    try {
      const merged = mergePacks(selected, picks, { name: name.trim(), description: desc.trim(), version });
      const pack = await usePacks.getState().create(merged);
      toast(t('merge.created', { name: pack.name }));
      onCreated(pack);
    } catch (ex) {
      const msg = (ex as Error).message;
      if (msg === 'web_limit') onClose();
      else if (msg === 'quota_exceeded') onLimit();
      else toast(t('merge.failed'), 'err');
    } finally { setBusy(false); }
  }

  const ready = selected.length >= 2;
  const total = info.total;

  return (
    <Modal open={open} onClose={onClose} title={t('merge.title')} width={720}>
      <div className="merge">
        <p className="merge-lead">{t('merge.intro')}</p>

        <section className="merge-sec">
          <h4>{t('merge.pick')}</h4>
          {packs.length < 2 ? <p className="merge-note">{t('merge.empty')}</p> : (
            <>
              <ul className="merge-list">
                {selected.map((p, i) => (
                  <li key={p.id} className="merge-row on">
                    <button type="button" role="checkbox" aria-checked className="merge-pick" onClick={() => toggle(p.id)}>
                      <span className="merge-box"><Check /></span>
                      <span className="merge-thumb"><PackThumb pack={p} size="sm" /></span>
                      <span className="merge-info"><b>{p.name.trim() || t('common.untitled')}</b><small>Java {p.version} · {t.p('plural.textures', Object.keys(p.textures).length)}</small></span>
                    </button>
                    <span className="merge-rank" title={t('merge.rankTip')}>#{i + 1}</span>
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i === 0} onClick={() => move(p.id, -1)} aria-label={t('merge.up')} title={t('merge.up')}><ArrowUp /></button>
                    <button type="button" className="btn btn-ghost btn-icon btn-sm" disabled={i === selected.length - 1} onClick={() => move(p.id, 1)} aria-label={t('merge.down')} title={t('merge.down')}><ArrowDown /></button>
                  </li>
                ))}
                {rest.map((p) => (
                  <li key={p.id} className="merge-row">
                    <button type="button" role="checkbox" aria-checked={false} className="merge-pick" onClick={() => toggle(p.id)}>
                      <span className="merge-box" />
                      <span className="merge-thumb"><PackThumb pack={p} size="sm" /></span>
                      <span className="merge-info"><b>{p.name.trim() || t('common.untitled')}</b><small>Java {p.version} · {t.p('plural.textures', Object.keys(p.textures).length)}</small></span>
                      {order.length >= max && !pro && <Crown className="merge-crown" aria-label="Pro" />}
                    </button>
                  </li>
                ))}
              </ul>
              <p className="merge-hint">
                {pro ? t('merge.limitPro', { max }) : <><Crown className="merge-crown inline" /> {t('merge.limitFree', { free: MERGE_LIMIT.free, max: MERGE_LIMIT.pro })}</>}
                {' '}{t('merge.priority')}
              </p>
            </>
          )}
        </section>

        {ready && (
          <section className="merge-sec">
            <h4>{t('merge.result')}</h4>
            <p className="merge-sum">
              {t('merge.summary', { textures: t.p('plural.textures', total) })}
              {' '}{info.conflicts.length
                ? t('merge.conflicts', { n: info.conflicts.length })
                : t('merge.noConflicts')}
            </p>

            {groups.length > 0 && (
              <div className="merge-conf">
                <div className="merge-conf-tools">
                  <button type="button" className="btn btn-ghost btn-sm" disabled={!Object.keys(picks).length} onClick={() => setPicks({})}><RotateCcw /> {t('merge.reset')}</button>
                </div>
                {groups.map(([cat, list]) => {
                  const isOpen = openCats.has(cat);
                  const limit = shown[cat] ?? PAGE;
                  return (
                    <div key={cat} className={`merge-cat ${isOpen ? 'open' : ''}`}>
                      <div className="merge-cat-head">
                        <button type="button" className="merge-cat-toggle" aria-expanded={isOpen} onClick={() => toggleCat(cat)}>
                          {isOpen ? <ChevronDown /> : <ChevronRight />}
                          <b>{catLabel(cat)}</b>
                          <span className="chip">{list.length}</span>
                        </button>
                        <span className="merge-cat-all">
                          {selected.map((p) => (
                            <button key={p.id} type="button" className="btn btn-ghost btn-sm" title={t('merge.takeAllTip', { name: packName(p.id), cat: catLabel(cat) })}
                              onClick={() => setPicks((pk) => pickAll(list, p.id, pk))}>
                              {t('merge.takeAll', { name: packName(p.id) })}
                            </button>
                          ))}
                        </span>
                      </div>
                      {isOpen && (
                        <ul className="merge-conf-list">
                          {list.slice(0, limit).map((c) => {
                            const win = winnerOf(c, picks);
                            return (
                              <li key={c.path} className="merge-conf-row">
                                <span className="merge-conf-name" title={c.path}>{prettyName(c.path)}</span>
                                <span className="merge-variants">
                                  {c.variants.map((v) => (
                                    <button key={v.packIds[0]} type="button" className={`merge-variant ${v === win ? 'on' : ''}`} aria-pressed={v === win}
                                      onClick={() => setPicks((pk) => ({ ...pk, [c.path]: v.packIds[0] }))}>
                                      <span className="merge-tile checker"><img src={v.entry.thumb ?? v.entry.data} alt="" draggable={false} /></span>
                                      <small>{v.packIds.map(packName).join(', ')}</small>
                                    </button>
                                  ))}
                                </span>
                              </li>
                            );
                          })}
                          {list.length > limit && (
                            <li><button type="button" className="btn btn-ghost btn-sm" onClick={() => setShown((s) => ({ ...s, [cat]: limit + PAGE }))}>{t('merge.more', { n: list.length - limit })}</button></li>
                          )}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {(info.sounds > 0 || info.extras > 0 || info.inventory) && <p className="merge-hint">{t('merge.others')}</p>}
            {mixedVersions && <p className="merge-warn">{t('merge.versionMix')}</p>}
            {fromGallery && <p className="merge-warn">{t('merge.originNote')}</p>}
          </section>
        )}

        {ready && (
          <section className="merge-sec merge-form">
            <label><span>{t('merge.name')}</span>
              <input className="input" value={name} maxLength={40} onChange={(e) => { setName(e.target.value); setTouched((x) => ({ ...x, name: true })); }} />
            </label>
            <label><span>{t('merge.description')}</span>
              <textarea className="textarea" rows={2} maxLength={120} value={desc} onChange={(e) => { setDesc(e.target.value); setTouched((x) => ({ ...x, desc: true })); }} />
            </label>
            <label><span>{t('merge.version')}</span>
              <select className="select" value={version} onChange={(e) => { setVersion(e.target.value); setTouched((x) => ({ ...x, version: true })); }}>
                {!versions.includes(version) && <option value={version}>Java {version}</option>}
                {versions.map((v) => <option key={v} value={v}>Java {v}</option>)}
              </select>
            </label>
          </section>
        )}

        <div className="merge-foot">
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={!ready || !name.trim() || busy} onClick={submit}>
            {busy ? <Loader2 className="spin" /> : <Combine />} {ready ? t('merge.create', { n: selected.length }) : t('merge.needTwo')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
