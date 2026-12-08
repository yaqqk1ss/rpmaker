import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Music2, Play, RotateCcw, Square, Upload, Loader2 } from 'lucide-react';
import { Pack, usePacks } from '../../lib/packs';
import { useAuth } from '../../lib/auth';
import {
  applyEffects, bufferDuration, decodeAudio, encodeOgg, readVanillaSound, SOUND_CATALOG, SoundCatalogEntry, trimBuffer, blobToDataURL,
} from '../../lib/sounds';
import { Modal } from '../../components/Modal';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';
import { Waveform } from './Waveform';

const GROUPS = ['ui', 'player', 'blocks', 'mobs', 'music'] as const;

/** Звуки игры (Pro): заменить вшитый звук своим файлом, обрезать, настроить громкость и затухание */
export function SoundsPanel({ pack, onNeedPro }: { pack: Pack; onNeedPro(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const removeSound = usePacks((s) => s.removeSound);
  const pro = user?.plan === 'pro';
  const [editing, setEditing] = useState<SoundCatalogEntry | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [pendingEntry, setPendingEntry] = useState<SoundCatalogEntry | null>(null);

  const byGroup = useMemo(() => {
    const m = new Map<string, SoundCatalogEntry[]>();
    for (const e of SOUND_CATALOG) m.set(e.group, [...(m.get(e.group) ?? []), e]);
    return m;
  }, []);

  function openUpload(entry: SoundCatalogEntry) {
    if (!pro) { onNeedPro(); return; }
    setPendingEntry(entry);
    fileRef.current?.click();
  }

  function onFile(f?: File) {
    const entry = pendingEntry;
    setPendingEntry(null);
    if (!f || !entry) return;
    setEditing(entry);
    (async () => {
      try {
        const buf = await decodeAudio(await f.arrayBuffer());
        setDecoded(buf);
      } catch { toast(t('editor.soundEdit.badFile'), 'err'); setEditing(null); }
    })();
  }

  const [decoded, setDecoded] = useState<AudioBuffer | null>(null);

  /* ---------- Прослушать текущий звук по наведению — чтобы понять, что сейчас реально используется ---------- */
  const hoverAudio = useRef<HTMLAudioElement | null>(null);
  const hoverToken = useRef(0);
  useEffect(() => () => hoverAudio.current?.pause(), []);
  function stopHoverPreview() {
    hoverAudio.current?.pause();
    hoverAudio.current = null;
  }
  async function hoverPreview(entry: SoundCatalogEntry, custom?: { data: string }) {
    stopHoverPreview();
    const token = ++hoverToken.current;
    const url = custom ? custom.data : await readVanillaSound(pack.version, entry.path);
    if (!url || hoverToken.current !== token) return;
    const audio = new Audio(url);
    hoverAudio.current = audio;
    audio.play().catch(() => {});
  }

  return (
    <div className={`sounds-panel ${pro ? '' : 'locked'}`}>
      <div className="field">
        <span>{t('editor.sounds.title')} {!pro && <Crown className="gold-ico" aria-label="Pro" />}</span>
        <p className="hint">{t('editor.sounds.hint')}</p>
      </div>
      {GROUPS.map((g) => (
        <div className="sound-group" key={g}>
          <h4>{t(`editor.sounds.groups.${g}`)}</h4>
          {(byGroup.get(g) ?? []).map((entry) => {
            const custom = pack.sounds?.[entry.path];
            return (
              <div className="sound-row" key={entry.path}>
                <span
                  className="sound-ico playable" title={t('editor.sounds.hoverPlay')}
                  onMouseEnter={() => hoverPreview(entry, custom)} onMouseLeave={stopHoverPreview}
                >
                  <Music2 />
                </span>
                <span className="sound-text">
                  <b>{t(`editor.soundsList.${entry.id}`)}</b>
                  <i>{entry.path}</i>
                </span>
                {custom ? (
                  <>
                    <span className="chip chip-grass">{t('editor.sounds.custom')}</span>
                    <button className="btn btn-ghost btn-sm" onClick={() => { removeSound(pack.id, entry.path); toast(t('editor.sounds.removed'), 'info'); }}>
                      <RotateCcw /> {t('editor.sounds.remove')}
                    </button>
                  </>
                ) : (
                  <button className="btn btn-ghost btn-sm" onClick={() => openUpload(entry)}>
                    <Upload /> {t('editor.sounds.upload')} {!pro && <Crown className="gold-ico" />}
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ))}
      <input ref={fileRef} type="file" accept="audio/*" hidden onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />

      {editing && (
        <SoundEditModal
          pack={pack} entry={editing} buffer={decoded}
          onClose={() => { setEditing(null); setDecoded(null); }}
        />
      )}
    </div>
  );
}

/** Модалка редактирования: обрезка, громкость, плавное появление/затухание, прослушивание, сохранение в .ogg */
function SoundEditModal({ pack, entry, buffer, onClose }: { pack: Pack; entry: SoundCatalogEntry; buffer: AudioBuffer | null; onClose(): void }) {
  const t = useT();
  const setSound = usePacks((s) => s.setSound);
  const custom = pack.sounds?.[entry.path];
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(0);
  const [gain, setGain] = useState(1);
  const [fadeIn, setFadeIn] = useState(0);
  const [fadeOut, setFadeOut] = useState(0);
  const [saving, setSaving] = useState(false);
  const [playing, setPlaying] = useState<'new' | 'current' | null>(null);
  const [playhead, setPlayhead] = useState<number | null>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => { if (buffer) setEnd(bufferDuration(buffer)); }, [buffer]);

  function stopAll() {
    if (rafRef.current != null) { cancelAnimationFrame(rafRef.current); rafRef.current = null; }
    ctxRef.current?.close();
    ctxRef.current = null;
    audioRef.current?.pause();
    audioRef.current = null;
    setPlaying(null);
    setPlayhead(null);
  }
  useEffect(() => stopAll, []);

  const processed = useMemo(() => {
    if (!buffer) return null;
    return applyEffects(trimBuffer(buffer, start, Math.max(start + 0.05, end)), { gain, fadeIn, fadeOut });
  }, [buffer, start, end, gain, fadeIn, fadeOut]);

  function previewNew() {
    if (!processed) return;
    stopAll();
    const ctx = new AudioContext();
    ctxRef.current = ctx;
    const src = ctx.createBufferSource();
    src.buffer = processed;
    src.connect(ctx.destination);
    src.start();
    setPlaying('new');
    const dur = bufferDuration(processed);
    const tick = () => {
      if (ctxRef.current !== ctx) return;
      const elapsed = ctx.currentTime;
      if (elapsed >= dur) { stopAll(); return; }
      setPlayhead(start + elapsed);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }

  function previewCurrent() {
    if (!custom) return;
    stopAll();
    const audio = new Audio(custom.data);
    audioRef.current = audio;
    audio.onended = () => stopAll();
    audio.play();
    setPlaying('current');
  }

  async function save() {
    if (!processed) return;
    setSaving(true);
    try {
      const blob = await encodeOgg(processed);
      const data = await blobToDataURL(blob);
      setSound(pack.id, { path: entry.path, data, updatedAt: Date.now() });
      toast(t('editor.soundEdit.saved'));
      stopAll();
      onClose();
    } finally { setSaving(false); }
  }

  return (
    <Modal open onClose={onClose} title={t('editor.soundEdit.title')} width={560}>
      {!buffer ? <Loader2 className="spin" /> : (
        <div className="sound-edit">
          <p className="faint" style={{ marginTop: 0 }}>{t(`editor.soundsList.${entry.id}`)} · {entry.path}</p>

          <Waveform
            buffer={buffer} start={start} end={end} playhead={playing === 'new' ? playhead : null}
            onChange={(s, e) => { setStart(s); setEnd(e); }}
          />

          <label className="field">
            <span>{t('editor.soundEdit.gain')} ({Math.round(gain * 100)}%)</span>
            <input type="range" min={0} max={2} step={0.05} value={gain} onChange={(e) => setGain(+e.target.value)} />
          </label>
          <label className="field">
            <span>{t('editor.soundEdit.fadeIn')} ({fadeIn.toFixed(2)}s)</span>
            <input type="range" min={0} max={Math.max(0.01, (end - start) / 2)} step={0.01} value={fadeIn} onChange={(e) => setFadeIn(+e.target.value)} />
          </label>
          <label className="field">
            <span>{t('editor.soundEdit.fadeOut')} ({fadeOut.toFixed(2)}s)</span>
            <input type="range" min={0} max={Math.max(0.01, (end - start) / 2)} step={0.01} value={fadeOut} onChange={(e) => setFadeOut(+e.target.value)} />
          </label>

          <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end', marginTop: 20 }}>
            {custom && (
              <button className="btn btn-ghost" onClick={playing === 'current' ? stopAll : previewCurrent}>
                {playing === 'current' ? <Square /> : <Play />} {t('editor.soundEdit.previewCurrent')}
              </button>
            )}
            <button className="btn btn-ghost" onClick={playing === 'new' ? stopAll : previewNew}>
              {playing === 'new' ? <Square /> : <Play />} {t('editor.soundEdit.preview')}
            </button>
            <button className="btn btn-ghost" onClick={() => { stopAll(); onClose(); }}>{t('editor.soundEdit.cancel')}</button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving ? <Loader2 className="spin" /> : null} {saving ? t('editor.soundEdit.saving') : t('editor.soundEdit.save')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
