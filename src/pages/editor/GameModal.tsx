import { useEffect } from 'react';
import { Crown, Download, FolderOpen, Gamepad2, Loader2, Radio } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { Pack } from '../../lib/packs';
import { useGame } from '../../lib/game';
import { gameBridge, goDownload, isDesktop } from '../../lib/platform';
import { useT } from '../../i18n';
import './GameModal.css';

interface Props {
  open: boolean;
  pack: Pack;
  pro: boolean;
  onClose(): void;
  onNeedPro(): void;
}

export function GameModal({ open, pack, pro, onClose, onNeedPro }: Props) {
  const t = useT();
  const { config, installed, liveId, busy, error, loadConfig, pickDir, resetDir, install, startLive, stopLive } = useGame();
  const info = installed[pack.id];
  const live = liveId === pack.id;

  useEffect(() => { if (open) loadConfig(); }, [open, loadConfig]);

  async function toggleLive(on: boolean) {
    if (!on) { stopLive(); return; }
    if (!pro) { onNeedPro(); return; }
    await startLive(pack.id);
  }

  const errorText = error ? (t(`editor.game.err_${error}`).startsWith('editor.game.') ? t('editor.game.err_write') : t(`editor.game.err_${error}`)) : '';

  return (
    <Modal open={open} onClose={onClose} title={t('editor.game.title')} width={600}>
      {!isDesktop || !gameBridge ? (
        <div className="game">
          <p className="game-lead">{isDesktop ? t('editor.game.oldApp') : t('editor.game.webOnly')}</p>
          <button className="btn btn-primary" onClick={goDownload}><Download /> {isDesktop ? t('editor.game.newVersion') : t('editor.game.download')}</button>
        </div>
      ) : (
        <div className="game">
          <p className="game-lead">{t('editor.game.lead')}</p>

          <section className="game-sec">
            <h4>{t('editor.game.folder')}</h4>
            <div className="game-path">
              <code title={config?.dir}>{config?.dir ?? '…'}</code>
              <div className="game-path-actions">
                <button className="btn btn-ghost btn-sm" onClick={pickDir} disabled={busy}>{t('editor.game.change')}</button>
                {config && !config.isDefault && <button className="btn btn-ghost btn-sm" onClick={resetDir} disabled={busy}>{t('editor.game.reset')}</button>}
              </div>
            </div>
            {config && !config.exists && <p className="game-warn">{t('editor.game.noFolder')}</p>}
          </section>

          <div className="game-actions">
            <button className="btn btn-primary" onClick={() => install(pack.id)} disabled={busy || !config?.exists}>
              {busy ? <Loader2 className="spin" /> : <Gamepad2 />} {info ? t('editor.game.update') : t('editor.game.install')}
            </button>
            {info && <button className="btn btn-ghost" onClick={() => gameBridge?.openFolder(pack.id)}><FolderOpen /> {t('editor.game.open')}</button>}
          </div>
          {errorText && <p className="game-warn">{errorText}</p>}
          {info && !error && <p className="game-ok">{t('editor.game.done', { folder: info.folder, time: new Date(info.at).toLocaleTimeString() })}</p>}

          <section className="game-sec">
            <h4>{t('editor.game.live')} {!pro && <Crown className="gold-ico" />}</h4>
            <label className="game-live">
              <input type="checkbox" checked={live} onChange={(e) => toggleLive(e.target.checked)} disabled={busy} />
              <span>{t('editor.game.liveLabel')}</span>
              {live && <Radio className="game-live-dot" />}
            </label>
            <p className="game-hint">{t('editor.game.liveHint')}</p>
          </section>

          <section className="game-sec">
            <h4>{t('editor.game.steps')}</h4>
            <ol className="game-steps">
              <li>{t('editor.game.step1', { name: pack.name || t('common.untitled') })}</li>
              <li>{t('editor.game.step2')}</li>
              <li>{t('editor.game.step3')}</li>
            </ol>
          </section>
        </div>
      )}
    </Modal>
  );
}
