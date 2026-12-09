import { DragEvent, FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { FilePlus2, Upload, Loader2, ArrowRight, CalendarClock, CloudDownload } from 'lucide-react';
import { AppHeader } from '../components/AppHeader';
import { LimitModal } from '../components/LimitModal';
import { PackThumb } from '../components/PackThumb';
import { toast } from '../components/Toast';
import { canCreate, createdToday, DAILY_LIMIT, useAuth } from '../lib/auth';
import { importZip, usePacks } from '../lib/packs';
import { DEFAULT_VERSION, formatFor, formatLabel, useVersions, versionGroup } from '../lib/versions';
import { bridge, isDesktop } from '../lib/platform';
import { useWebGate, webPackLimitReached } from '../lib/webGate';
import { getCatalog } from '../lib/textures';
import { ago, useT } from '../i18n';
import './EditorStart.css';

export function EditorStart() {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const { packs, create } = usePacks();
  const versions = useVersions((s) => s.list);
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [version, setVersion] = useState(DEFAULT_VERSION);
  const [nameErr, setNameErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [upgrade, setUpgrade] = useState(false);
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set());
  const fileRef = useRef<HTMLInputElement>(null);
  const importAbort = useRef<AbortController | null>(null);

  const used = createdToday(user.id);
  const limit = DAILY_LIMIT[user.plan];

  useEffect(() => {
    useVersions.getState().load().then(() => setVersion((v) => v || useVersions.getState().list[0]));
    bridge?.vanilla.versions().then((s) => setDownloaded(new Set(s.map((x) => x.id))));
  }, []);

  // ушли со страницы (сменили раздел/разлогинились) — обрываем незавершённую загрузку импорта
  useEffect(() => () => importAbort.current?.abort(), []);

  // группы для выпадающего списка: 26.x, 1.21.x, …
  const groups = useMemo(() => {
    const m = new Map<string, string[]>();
    versions.forEach((v) => { const g = versionGroup(v); m.set(g, [...(m.get(g) ?? []), v]); });
    return [...m.entries()];
  }, [versions]);

  const [creating, setCreating] = useState(false);
  async function onCreate(e: FormEvent) {
    e.preventDefault();
    // защита от спама: повторные клики по «Создать», пока первый запрос ещё летит к серверу,
    // не должны создавать несколько паков подряд (и тратить за это дневной лимит)
    if (creating) return;
    // новый пак создаём вместо незавершённого импорта — он больше не нужен
    if (importAbort.current) { importAbort.current.abort(); importAbort.current = null; setBusy(false); }
    if (!canCreate(user)) return setUpgrade(true);
    if (webPackLimitReached(user.plan, packs.length)) return useWebGate.getState().show();
    if (!name.trim()) { setNameErr(t('estart.nameErr')); return; }
    setCreating(true);
    try {
      const p = await create({ name: name.trim(), description: desc.trim(), version });
      getCatalog(version); // начинаем скачивать текстуры сразу
      toast(t('estart.created'));
      navigate(`/editor/${p.id}`);
    } catch (ex) {
      if ((ex as Error).message === 'quota_exceeded') setUpgrade(true);
      else if ((ex as Error).message !== 'web_limit') toast(t('estart.readFail'), 'err');
    } finally { setCreating(false); }
  }

  async function onImport(file?: File) {
    if (!file) return;
    if (!canCreate(user)) return setUpgrade(true);
    if (webPackLimitReached(user.plan, packs.length)) return useWebGate.getState().show();
    if (!/\.zip$/i.test(file.name)) { toast(t('estart.needZip'), 'err'); return; }
    importAbort.current?.abort();
    const controller = new AbortController();
    importAbort.current = controller;
    setBusy(true);
    try {
      const imp = await importZip(file);
      if (controller.signal.aborted) return;
      const p = await create(imp, { signal: controller.signal });
      toast(t('estart.imported', { n: Object.keys(imp.textures).length }));
      navigate(`/editor/${p.id}`);
    } catch (ex) {
      if (controller.signal.aborted || (ex as Error)?.name === 'AbortError') return; // отменено пользователем — тихо
      if ((ex as Error).message === 'web_limit') return; // окно уже показано
      if ((ex as Error).message === 'quota_exceeded') setUpgrade(true);
      else toast((ex as Error).message === 'noMcmeta' ? t('estart.noMcmeta') : t('estart.readFail'), 'err');
    } finally {
      if (importAbort.current === controller) { importAbort.current = null; setBusy(false); }
    }
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); onImport(e.dataTransfer.files[0]); };
  const recent = [...packs].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4);

  return (
    <div>
      <AppHeader />
      <div className="estart">
        <motion.h1 className="h-pixel" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>{t('estart.title')}</motion.h1>
        <p className="muted estart-sub">
          {t('estart.sub')} <span className="chip estart-quota"><CalendarClock /> {t('limits.today', { used: Math.min(used, limit), max: limit })}</span>
        </p>
        {!isDesktop && <p className="chip chip-gold" style={{ marginBottom: 16 }}>{t('estart.webHint')}</p>}

        <div className="estart-grid">
          {/* Новый */}
          <motion.form className="estart-card panel notch" onSubmit={onCreate}
            initial={{ opacity: 0, x: -20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05, duration: 0.4 }}>
            <div className="estart-ico"><FilePlus2 /></div>
            <h2 className="h-pixel">{t('estart.newTitle')}</h2>
            <label className="field">
              <span>{t('estart.name')}</span>
              <input className="input" value={name} maxLength={40} placeholder={t('estart.namePh')}
                onChange={(e) => { setName(e.target.value); setNameErr(''); }} aria-invalid={!!nameErr} />
              {nameErr && <span className="err">{nameErr}</span>}
            </label>
            <label className="field">
              <span>{t('estart.version')}</span>
              <select className="select" value={version} onChange={(e) => setVersion(e.target.value)}>
                {groups.map(([g, list]) => (
                  <optgroup key={g} label={`${g}.x`}>
                    {list.map((v) => (
                      <option key={v} value={v}>
                        {v} · pack_format {formatLabel(formatFor(v))}{downloaded.has(v) ? ` · ✓ ${t('estart.downloaded')}` : ''}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
              <span className="hint"><CloudDownload className="inline-ico" /> {t('estart.versionHint')}</span>
            </label>
            <label className="field">
              <span>{t('estart.desc')} <i className="faint">{t('estart.optional')}</i></span>
              <textarea className="textarea" rows={2} maxLength={120} value={desc} onChange={(e) => setDesc(e.target.value)}
                placeholder={t('estart.descPh')} />
            </label>
            <button className="btn btn-primary btn-lg btn-block" disabled={creating}>
              {creating ? <Loader2 className="spin" /> : null} {t('estart.create')} <ArrowRight />
            </button>
          </motion.form>

          {/* Импорт */}
          <motion.div className="estart-col" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.1, duration: 0.4 }}>
            <div className={`estart-drop notch ${drag ? 'drag' : ''}`}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
              onClick={() => fileRef.current?.click()} role="button" tabIndex={0}
              onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') fileRef.current?.click(); }}>
              <div className="estart-ico gold">{busy ? <Loader2 className="spin" /> : <Upload />}</div>
              <h2 className="h-pixel">{t('estart.importTitle')}</h2>
              <p className="muted">{t('estart.importText')}</p>
              <input ref={fileRef} type="file" accept=".zip" hidden onChange={(e) => { onImport(e.target.files?.[0]); e.target.value = ''; }} />
            </div>

            {recent.length > 0 && (
              <div className="estart-recent">
                <h3 className="h-pixel">{t('estart.continue')}</h3>
                {recent.map((p) => (
                  <button key={p.id} className="estart-recent-item" onClick={() => navigate(`/editor/${p.id}`)}>
                    <PackThumb pack={p} size="sm" />
                    <span><b>{p.name || t('common.untitled')}</b><i className="faint">Java {p.version} · {ago(p.updatedAt, t)}</i></span>
                    <ArrowRight />
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        </div>
      </div>
      <LimitModal open={upgrade} onClose={() => setUpgrade(false)} />
    </div>
  );
}
