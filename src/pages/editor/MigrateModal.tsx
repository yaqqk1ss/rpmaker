import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, Crown, Loader2, Search } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Pack } from '../../lib/packs';
import { useVanillaProgress, prettyName } from '../../lib/textures';
import { useVersions, cmpVersion } from '../../lib/versions';
import { applyPlan, buildPlan, CatalogError, Choice, defaultChoices, Plan, Progress, searchTargets, Stage } from '../../lib/migrate';
import { useT } from '../../i18n';
import './MigrateModal.css';

const PAGE = 40;

interface Props {
  open: boolean;
  pack: Pack;
  pro: boolean;
  onClose(): void;
  onNeedPro(): void;
  onApply(to: string, plan: Plan, choices: Record<string, Choice>): Promise<void>;
}

type Phase = 'idle' | 'running' | 'ready' | 'error';

export function MigrateModal({ open, pack, pro, onClose, onNeedPro, onApply }: Props) {
  const t = useT();
  const versions = useVersions((s) => s.list);
  const [target, setTarget] = useState('');
  const [phase, setPhase] = useState<Phase>('idle');
  const [stage, setStage] = useState<{ stage: Stage; done: number; total: number } | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [errorVersion, setErrorVersion] = useState('');
  const [moveLimit, setMoveLimit] = useState(PAGE);
  const [searching, setSearching] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const run = useRef(0);
  const jar = useVanillaProgress((s) => (target ? s.byId[target] : undefined));

  const options = useMemo(() => versions.filter((v) => v !== pack.version), [versions, pack.version]);

  useEffect(() => {
    if (!open) return;
    run.current++;
    setPhase('idle'); setPlan(null); setChoices({}); setStage(null); setSearching({}); setMoveLimit(PAGE); setBusy(false);
    const newer = options.find((v) => cmpVersion(v, pack.version) > 0);
    setTarget(newer ?? options[0] ?? '');
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function analyze() {
    if (!target) return;
    const id = ++run.current;
    setPhase('running'); setPlan(null); setStage({ stage: 'catalogs', done: 0, total: 2 });
    const progress: Progress = (s, done, total) => { if (run.current === id) setStage({ stage: s, done, total }); };
    try {
      const p = await buildPlan(pack.textures, pack.version, target, progress);
      if (run.current !== id) return;
      setPlan(p); setChoices(defaultChoices(p)); setSearching({}); setMoveLimit(PAGE); setPhase('ready');
    } catch (ex) {
      if (run.current !== id) return;
      setErrorVersion(ex instanceof CatalogError ? ex.version : target);
      setPhase('error');
    }
  }

  const taken = useMemo(() => {
    const s = new Set<string>();
    Object.values(choices).forEach((c) => { if (c.kind === 'move') s.add(c.to); });
    return s;
  }, [choices]);

  const summary = useMemo(() => {
    if (!plan) return null;
    const a = applyPlan(pack.textures, choices);
    return { moved: a.moved.length, dropped: a.dropped.length, skipped: a.skipped };
  }, [plan, choices, pack.textures]);

  const tile = (path: string) => { const e = pack.textures[path]; return e ? e.thumb ?? e.data : ''; };
  const set = (from: string, c: Choice) => setChoices((x) => ({ ...x, [from]: c }));

  function chooseLost(from: string, value: string) {
    if (value === 'keep') set(from, { kind: 'keep' });
    else if (value === 'drop') set(from, { kind: 'drop' });
    else if (value === 'search') setSearching((s) => ({ ...s, [from]: '' }));
    else set(from, { kind: 'move', to: value.slice(3) });
  }

  async function apply() {
    if (!plan || busy) return;
    if (!pro) { onNeedPro(); return; }
    setBusy(true);
    try { await onApply(plan.to, plan, choices); } finally { setBusy(false); }
  }

  const stageText = stage
    ? stage.stage === 'catalogs'
      ? (jar?.stage === 'download' && jar.total
        ? t('editor.migrate.downloading', { v: target, mb: Math.round((jar.received ?? 0) / 1048576), total: Math.round(jar.total / 1048576) })
        : t('editor.migrate.catalogs', { v: target }))
      : stage.stage === 'read' ? t('editor.migrate.reading', { n: stage.done, total: stage.total })
        : t('editor.migrate.pixels', { n: stage.done, total: stage.total })
    : '';
  const pct = stage && stage.total ? Math.round((stage.done / stage.total) * 100) : 0;

  return (
    <Modal open={open} onClose={onClose} title={t('editor.migrate.title')} width={720}>
      <div className="migrate">
        <p className="migrate-lead">{t('editor.migrate.intro')}</p>

        <div className="migrate-pick">
          <span className="chip">Java {pack.version}</span>
          <ArrowRight />
          <select className="select" value={target} onChange={(e) => { run.current++; setTarget(e.target.value); setPhase('idle'); setPlan(null); }} aria-label={t('editor.migrate.target')}>
            {options.map((v) => <option key={v} value={v}>Java {v}</option>)}
          </select>
          <button className="btn btn-primary" onClick={analyze} disabled={!target || phase === 'running'}>
            {phase === 'running' ? <Loader2 className="spin" /> : <Search />} {t('editor.migrate.compare')}
          </button>
        </div>

        {phase === 'running' && (
          <div className="migrate-progress" role="status">
            <div className="migrate-bar"><i style={{ width: `${pct}%` }} /></div>
            <span>{stageText}</span>
          </div>
        )}

        {phase === 'error' && <p className="migrate-warn">{t('editor.migrate.failed', { v: errorVersion })}</p>}

        {phase === 'ready' && plan && (
          <>
            <ul className="migrate-stats">
              <li><b>{plan.keep}</b><span>{t('editor.migrate.keep')}</span></li>
              <li className="ok"><b>{plan.moves.length}</b><span>{t('editor.migrate.moves')}</span></li>
              <li className={plan.lost.length ? 'warn' : ''}><b>{plan.lost.length}</b><span>{t('editor.migrate.lost')}</span></li>
              {plan.custom.length > 0 && <li><b>{plan.custom.length}</b><span>{t('editor.migrate.custom')}</span></li>}
            </ul>

            {plan.moves.length === 0 && plan.lost.length === 0 && <p className="migrate-note">{t('editor.migrate.nothing')}</p>}

            {plan.moves.length > 0 && (
              <section className="migrate-sec">
                <h4>{t('editor.migrate.movesTitle')}</h4>
                <p className="migrate-hint">{t('editor.migrate.movesHint')}</p>
                <ul className="migrate-list">
                  {plan.moves.slice(0, moveLimit).map((m) => {
                    const c = choices[m.from];
                    const on = c?.kind === 'move';
                    const current = on ? c.to : m.to;
                    return (
                      <li key={m.from} className={`migrate-row ${on ? '' : 'off'}`}>
                        <label className="migrate-check">
                          <input type="checkbox" checked={on} onChange={(e) => set(m.from, e.target.checked ? { kind: 'move', to: current } : { kind: 'keep' })} />
                          <span className="migrate-tile checker"><img src={tile(m.from)} alt="" draggable={false} /></span>
                        </label>
                        <span className="migrate-path" title={m.from}><s>{m.from.replace(/\.png$/, '')}</s></span>
                        <ArrowRight className="migrate-arrow" />
                        {m.alt.length ? (
                          <select className="select migrate-sel" value={current} disabled={!on} onChange={(e) => set(m.from, { kind: 'move', to: e.target.value })}>
                            {[m.to, ...m.alt].map((q) => <option key={q} value={q} disabled={taken.has(q) && q !== current}>{q.replace(/\.png$/, '')}</option>)}
                          </select>
                        ) : <span className="migrate-path new" title={m.to}>{m.to.replace(/\.png$/, '')}</span>}
                        {m.how !== 'bytes' && <span className="chip" title={t(m.how === 'pixels' ? 'editor.migrate.pixelsTip' : 'editor.migrate.nameTip')}>{m.how === 'pixels' ? '≈' : 'Aa'}</span>}
                      </li>
                    );
                  })}
                  {plan.moves.length > moveLimit && (
                    <li><button type="button" className="btn btn-ghost btn-sm" onClick={() => setMoveLimit((n) => n + PAGE)}>{t('editor.migrate.more', { n: plan.moves.length - moveLimit })}</button></li>
                  )}
                </ul>
              </section>
            )}

            {plan.lost.length > 0 && (
              <section className="migrate-sec">
                <h4>{t('editor.migrate.lostTitle')}</h4>
                <p className="migrate-hint">{t('editor.migrate.lostHint')}</p>
                <div className="migrate-bulk">
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChoices((x) => { const n = { ...x }; plan.lost.forEach((l) => { n[l.path] = { kind: 'keep' }; }); return n; })}>{t('editor.migrate.keepAll')}</button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={() => setChoices((x) => { const n = { ...x }; plan.lost.forEach((l) => { n[l.path] = { kind: 'drop' }; }); return n; })}>{t('editor.migrate.dropAll')}</button>
                </div>
                <ul className="migrate-list">
                  {plan.lost.map((l) => {
                    const c = choices[l.path] ?? { kind: 'keep' as const };
                    const query = searching[l.path];
                    const found = query !== undefined ? searchTargets(plan, query) : [];
                    const value = c.kind === 'move' ? `to:${c.to}` : c.kind;
                    const known = c.kind !== 'move' || l.hints.includes(c.to);
                    return (
                      <li key={l.path} className="migrate-row lost">
                        <span className="migrate-tile checker"><img src={tile(l.path)} alt="" draggable={false} /></span>
                        <span className="migrate-path" title={l.path}>{prettyName(l.path)}</span>
                        <select className="select migrate-sel" value={value} onChange={(e) => chooseLost(l.path, e.target.value)}>
                          <option value="keep">{t('editor.migrate.keepAsIs')}</option>
                          <option value="drop">{t('editor.migrate.drop')}</option>
                          {l.hints.map((q) => <option key={q} value={`to:${q}`} disabled={taken.has(q)}>→ {q.replace(/\.png$/, '')}</option>)}
                          {!known && c.kind === 'move' && <option value={`to:${c.to}`}>→ {c.to.replace(/\.png$/, '')}</option>}
                          <option value="search">{t('editor.migrate.search')}</option>
                        </select>
                        {query !== undefined && (
                          <div className="migrate-find">
                            <input className="input input-sm" autoFocus value={query} placeholder={t('editor.migrate.searchPh')}
                              onChange={(e) => setSearching((s) => ({ ...s, [l.path]: e.target.value }))} />
                            <div className="migrate-found">
                              {found.map((q) => (
                                <button key={q} type="button" className="btn btn-ghost btn-sm" disabled={taken.has(q) || !!pack.textures[q]}
                                  onClick={() => { set(l.path, { kind: 'move', to: q }); setSearching((s) => { const { [l.path]: _gone, ...rest } = s; return rest; }); }}>
                                  {q.replace(/\.png$/, '')}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            <p className="migrate-hint">{t('editor.migrate.scope')}</p>
          </>
        )}

        <div className="migrate-foot">
          {phase === 'ready' && summary && (
            <span className="migrate-sum">{t('editor.migrate.summary', { moved: summary.moved, dropped: summary.dropped })}</span>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="button" className="btn btn-primary" disabled={phase !== 'ready' || busy} onClick={apply}>
            {busy ? <Loader2 className="spin" /> : pro ? <Check /> : <Crown />} {t('editor.migrate.apply', { v: plan?.to ?? target })}
          </button>
        </div>
      </div>
    </Modal>
  );
}
