import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Globe } from 'lucide-react';
import { LANGS, useLang, useT } from '../i18n';
import './LangSwitch.css';

/** Выбор языка интерфейса: UA / RU / EN */
export function LangSwitch() {
  const { lang, setLang } = useLang();
  const t = useT();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div className="lang" ref={ref}>
      <button className="lang-btn" onClick={() => setOpen(!open)} aria-haspopup="listbox" aria-expanded={open} aria-label={t('nav.language')}>
        <Globe /> {LANGS.find((l) => l.id === lang)!.label}
      </button>
      <AnimatePresence>
        {open && (
          <motion.ul className="lang-menu notch" role="listbox" aria-label={t('nav.language')}
            initial={{ opacity: 0, y: -6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.14 }}>
            {LANGS.map((l) => (
              <li key={l.id}>
                <button role="option" aria-selected={lang === l.id} className={lang === l.id ? 'on' : ''}
                  onClick={() => { setLang(l.id); setOpen(false); }}>
                  <b>{l.label}</b> {l.name} {lang === l.id && <Check />}
                </button>
              </li>
            ))}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}
