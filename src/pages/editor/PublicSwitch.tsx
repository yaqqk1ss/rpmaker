import { useEffect, useState } from 'react';
import { AlertTriangle, Crown, Globe2 } from 'lucide-react';
import { Pack, publishBlock, usePacks } from '../../lib/packs';
import { galleryApi } from '../../lib/gallery';
import { useAuth } from '../../lib/auth';
import { toast } from '../../components/Toast';
import { useT } from '../../i18n';

/**
 * Переключатель «Публичный» в шапке редактора.
 * Паки публичные по умолчанию; скрыть пак может только Pro.
 * Значок-предупреждение — если пак не скрыт, но другим всё равно не виден (копия без изменений и т. п.).
 */
export function PublicSwitch({ pack, onNeedPro }: { pack: Pack; onNeedPro(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user);
  const patch = usePacks((s) => s.patch);
  const [dup, setDup] = useState(false);
  const pro = user?.plan === 'pro';
  const on = !pack.hidden;
  const block = publishBlock(pack);

  // такой же пак у другого автора в галерее — проверяем после правок
  useEffect(() => {
    if (!user || pack.hidden) { setDup(false); return; }
    let alive = true;
    const h = setTimeout(() => galleryApi.isCopyOfOthers(user.id, pack).then((d) => alive && setDup(d)), 400);
    return () => { alive = false; clearTimeout(h); };
  }, [pack.updatedAt, pack.hidden, user]); // eslint-disable-line react-hooks/exhaustive-deps

  const warn = on && (block || dup)
    ? block === 'copy' ? t('editor.publish.blockCopy', { name: pack.origin?.name ?? '', author: pack.origin?.author ?? '' })
      : block === 'empty' ? t('editor.publish.blockEmpty')
        : block === 'locked' ? t('editor.publish.blockLocked')
          : t('editor.publish.blockDup')
    : null;

  function toggle() {
    if (!pro) { onNeedPro(); return; }
    patch(pack.id, { hidden: on });
    toast(on ? t('editor.publish.off') : t('editor.publish.on'), on ? 'info' : 'ok');
  }

  return (
    <button
      type="button" role="switch" aria-checked={on}
      className={`pub-switch ${on ? 'on' : ''} ${pro ? '' : 'locked'}`}
      title={!pro ? t('editor.publish.proOnly') : warn ?? t('editor.publish.label')}
      onClick={toggle}
    >
      <span className="switch" aria-hidden><i /></span>
      <Globe2 className="pub-ico" />
      <span>{t('editor.publish.label')}</span>
      {!pro && <Crown className="pub-crown" aria-label="Pro" />}
      {warn && <AlertTriangle className="pub-warn" aria-label={warn} />}
    </button>
  );
}
