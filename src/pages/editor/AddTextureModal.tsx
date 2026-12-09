import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Search, Info } from 'lucide-react';
import { Modal } from '../../components/Modal';
import { BaseCatalog, categoryOf, matchesQuery, prettyName, readBase } from '../../lib/textures';
import { useT } from '../../i18n';

/** Миниатюра, которая грузит картинку только когда видна на экране */
export function LazyThumb({ cat, path, src: given }: { cat: BaseCatalog; path: string; src?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [src, setSrc] = useState<string | null>(given ?? null);
  useEffect(() => {
    if (given) { setSrc(given); return; }
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { readBase(cat, path).then(setSrc); io.disconnect(); }
    }, { rootMargin: '200px' });
    io.observe(el);
    return () => io.disconnect();
  }, [cat, path, given]);
  return <span ref={ref} className="lazy-thumb checker">{src && <img src={src} alt="" draggable={false} />}</span>;
}

interface Props {
  open: boolean;
  onClose(): void;
  catalog: BaseCatalog | null;
  inPack: Set<string>;
  onAdd(paths: string[]): void;
}

export function AddTextureModal({ open, onClose, catalog, inPack, onAdd }: Props) {
  const t = useT();
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('block');
  const [sel, setSel] = useState<Set<string>>(new Set());

  useEffect(() => { if (open) setSel(new Set()); }, [open]);

  const cats = useMemo(() => {
    const m = new Map<string, number>();
    catalog?.paths.forEach((p) => m.set(categoryOf(p), (m.get(categoryOf(p)) ?? 0) + 1));
    // блоки, предметы и небо — первыми, остальное по количеству
    const order = (c: string) => (c === 'block' ? 0 : c === 'item' ? 1 : c === 'environment' ? 2 : 3);
    return [...m.entries()].sort((a, b) => order(a[0]) - order(b[0]) || b[1] - a[1]);
  }, [catalog]);

  useEffect(() => { if (cats.length && !cats.some(([c]) => c === cat)) setCat(cats[0][0]); }, [cats, cat]);

  const list = useMemo(() => {
    const needle = q.trim();
    return (catalog?.paths ?? []).filter((p) => (needle ? matchesQuery(p, needle) : categoryOf(p) === cat));
  }, [catalog, q, cat]);

  const toggle = (p: string) => setSel((s) => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const catLabel = (c: string) => { const l = t(`categories.${c}`); return l.startsWith('categories.') ? c : l; };

  return (
    <Modal open={open} onClose={onClose} width={980} title={t('editor.addTitle')}>
      {catalog?.kind === 'demo' && (
        <div className="estart-note" style={{ marginBottom: 16 }}>
          <Info /><span>{catalog.error ? t('vanilla.failed', { v: catalog.requested }) : t('vanilla.demoNote')}</span>
        </div>
      )}
      <div className="addtex">
        <aside className="addtex-cats">
          {cats.map(([c, n]) => (
            <button key={c} className={!q && cat === c ? 'on' : ''} onClick={() => { setCat(c); setQ(''); }}>
              <span>{catLabel(c)}</span><i>{n}</i>
            </button>
          ))}
        </aside>
        <div className="addtex-main">
          <div className="input-icon">
            <Search />
            <input className="input" placeholder={t('editor.addSearch')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('editor.addSearch')} />
          </div>
          <div className="addtex-grid">
            {list.map((p) => {
              const has = inPack.has(p);
              const on = sel.has(p);
              return (
                <button key={p} className={`addtex-item ${on ? 'on' : ''}`} disabled={has} onClick={() => toggle(p)} title={p}>
                  {catalog && <LazyThumb cat={catalog} path={p} />}
                  <span className="addtex-name">{prettyName(p)}</span>
                  {has && <span className="addtex-tag">{t('editor.inPack')}</span>}
                  {on && <span className="addtex-check"><Check /></span>}
                </button>
              );
            })}
            {!list.length && <p className="muted">{t('editor.nothingFound')}</p>}
          </div>
        </div>
      </div>
      <div className="addtex-foot">
        <span className="faint">
          {catalog
            ? t('vanilla.source', {
              src: catalog.kind === 'demo' ? t('vanilla.demo') : t('vanilla.mc', { v: catalog.version }),
              n: t.p('plural.textures', catalog.paths.length),
            })
            : t('editor.loading')}
        </span>
        <button className="btn btn-ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button className="btn btn-primary" disabled={!sel.size} onClick={() => onAdd([...sel])}>
          {sel.size ? t('editor.addN', { n: sel.size }) : t('common.add')}
        </button>
      </div>
    </Modal>
  );
}
