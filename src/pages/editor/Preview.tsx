import { useEffect, useMemo, useRef, useState } from 'react';
import { compositeLayers, useEditor } from './store';
import { BaseCatalog, isCubeShaped, loadPixels, Pixels, readBase } from '../../lib/textures';
import { cubeQuads, humanoidKind, humanoidQuads, ModelDB, modelQuads, Quad, spriteQuads } from '../../lib/blockModel';
import { getModels } from '../../lib/modelData';
import { chestGeo, entityFamily, geoQuads, isChest, resolveGeo } from '../../lib/entityModel';
import { Viewer3D } from '../../lib/gl3d';
import { useT } from '../../i18n';

type Mode = 'model' | 'tile' | 'flat';

interface Props {
  /** Текстуры пака (путь → data-URL): модели берут оттуда уже перерисованные соседние текстуры */
  textures: Record<string, { data: string; updatedAt: number }>;
  catalog: BaseCatalog | null;
}

/** Базы моделей по версии — разбор JSON и индекс «текстура → модель» строятся один раз */
const dbCache = new Map<string, ModelDB>();

/** Живое превью: настоящая 3D-модель (блок, предмет, броня, скин), плитка 3×3 или плоско */
export function Preview({ textures, catalog }: Props) {
  const t = useT();
  const rawPixels = useEditor((s) => s.pixels);
  const layers = useEditor((s) => s.layers);
  const path = useEditor((s) => s.path);
  const rev = useEditor((s) => s.rev);
  const pixels = layers.length > 1 ? compositeLayers(layers) : rawPixels;

  const hk = path ? humanoidKind(path) : null;
  const family = path && !hk ? entityFamily(path) : null;
  const chest = !!path && isChest(path);
  const kind: 'humanoid' | 'sprite' | 'block' | 'entity' | null = hk ? 'humanoid' : path?.startsWith('item/') ? 'sprite' : path?.startsWith('block/') ? 'block'
    : chest || family ? 'entity' : null;
  const isSky = !!path && path.startsWith('environment/');
  // солнце и луна в игре рисуются добавлением света: чёрный фон картинки не виден (аналог режима screen)
  const additive = isSky && /\/(sun|moon)/.test(path!);

  const [mode, setMode] = useState<Mode>('model');
  const [glFailed, setGlFailed] = useState(false);
  const [noGeo, setNoGeo] = useState<string | null>(null); // сущность без подходящей модели — показываем плоско
  const has3d = !!kind && !glFailed && noGeo !== path;
  const effective: Mode = !has3d && mode === 'model' ? 'flat' : mode;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const tileRef = useRef<HTMLCanvasElement>(null);
  const [viewer, setViewer] = useState<Viewer3D | null>(null);
  const [db, setDb] = useState<ModelDB | null>(null);
  const [modelsState, setModelsState] = useState<'idle' | 'loading' | 'failed'>('idle');
  const texRef = useRef(textures);
  texRef.current = textures;
  const latest = useRef<Pixels | null>(null);
  latest.current = pixels;
  const texCache = useRef(new Map<string, Promise<Pixels | null>>());

  /* ---------- Плоский режим и плитка 3×3 ---------- */
  useEffect(() => {
    if (!pixels) return;
    const t = tileRef.current;
    if (!t) return;
    // для анимированных (высоких) текстур берём первый кадр
    const fw = pixels.w, fh = Math.min(pixels.h, pixels.w);
    const img = new ImageData(new Uint8ClampedArray(pixels.data.slice(0, fw * fh * 4)), fw, fh);
    const n = effective === 'tile' ? 3 : 1;
    t.width = fw * n; t.height = fh * n;
    const ctx = t.getContext('2d')!;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) ctx.putImageData(img, x * fw, y * fh);
  }, [pixels, rev, effective]);

  /* ---------- WebGL-просмотрщик ---------- */
  const show3d = effective === 'model' && has3d;
  useEffect(() => {
    if (!show3d || !canvasRef.current) return;
    let v: Viewer3D;
    try { v = new Viewer3D(canvasRef.current); } catch { setGlFailed(true); return; }
    setViewer(v);
    return () => { v.dispose(); setViewer(null); };
  }, [show3d]);

  /* ---------- Модели блоков: подгружаем один раз на версию ---------- */
  const version = catalog?.version;
  const wantModels = kind === 'block' && catalog?.kind === 'vanilla' && !!version;
  useEffect(() => {
    if (!wantModels || !version) return;
    const cached = dbCache.get(version);
    if (cached) { setDb(cached); return; }
    let alive = true;
    setModelsState('loading');
    getModels(version).then((raw) => {
      if (!alive) return;
      if (!raw) { setModelsState('failed'); return; }
      const d = new ModelDB(raw);
      dbCache.set(version, d);
      setDb(d);
      setModelsState('idle');
    });
    return () => { alive = false; };
  }, [wantModels, version]);

  /** Картинка текстуры по id модели ('block/anvil_top'): сначала из пака, потом оригинал из игры */
  const loadTex = (id: string): Promise<Pixels | null> => {
    const key = id + '.png';
    const mine = texRef.current[key];
    const cacheKey = mine ? `${key}@${mine.updatedAt}` : `${version}:${key}`;
    let p = texCache.current.get(cacheKey);
    if (!p) {
      p = (async () => {
        if (mine) return loadPixels(mine.data);
        const d = catalog ? await readBase(catalog, key) : null;
        return d ? loadPixels(d) : null;
      })().catch(() => null);
      texCache.current.set(cacheKey, p);
    }
    return p;
  };

  /* ---------- Сборка сцены при смене текстуры/модели ---------- */
  const texId = path ? path.replace(/\.png$/, '') : '';
  const blockModel = useMemo(() => (kind === 'block' && db && path ? db.modelForBlockTexture(path) : null), [kind, db, path]);
  useEffect(() => {
    if (!viewer || !path || !kind || !latest.current) return;
    let alive = true;
    const live = latest.current;
    let quads: Quad[] = [];
    if (kind === 'entity') {
      // геометрия мобов подгружается из образцов Mojang; пока её нет — пустая сцена
      viewer.setQuads([]);
      setModelsState('loading');
      (chest ? Promise.resolve(chestGeo()) : resolveGeo(path, live.w, live.h)).then((geo) => {
        if (!alive) return;
        setModelsState('idle');
        if (!geo) { setNoGeo(path); return; }
        const px = latest.current ?? live;
        const q = geoQuads(geo, 'self', px.w, px.h);
        viewer.setQuads(q);
        viewer.setTexture('self', latest.current ?? live);
      });
      return () => { alive = false; };
    }
    if (kind === 'humanoid') quads = humanoidQuads(hk!, live.w, live.h);
    else if (kind === 'sprite') quads = spriteQuads(texId, live);
    else {
      const resolved = blockModel && db ? db.resolve(blockModel) : null;
      if (resolved?.elements.length) quads = modelQuads(resolved);
      if (!quads.length) quads = isCubeShaped(path) ? cubeQuads(texId) : spriteQuads(texId, live);
    }
    viewer.setQuads(quads);
    const ids = [...new Set(quads.map((q) => q.tex))];
    for (const id of ids) {
      if (id === 'self' || id === texId) { viewer.setTexture(id, live); continue; }
      loadTex(id).then((px) => { if (alive && px) viewer.setTexture(id, px); });
    }
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, path, kind, blockModel, db, family, chest]);

  /* ---------- Правки на холсте — сразу в 3D ---------- */
  const frame = useRef(0);
  useEffect(() => {
    if (!viewer || !kind || !pixels) return;
    cancelAnimationFrame(frame.current);
    frame.current = requestAnimationFrame(() => {
      const id = kind === 'humanoid' || kind === 'entity' ? 'self' : texId;
      if (kind === 'sprite') viewer.setQuads(spriteQuads(texId, pixels)); // контур с толщиной зависит от рисунка
      viewer.setTexture(id, pixels);
      // та же текстура может быть обёрткой «self» и id — у блока всегда id
    });
    return () => cancelAnimationFrame(frame.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewer, pixels, rev, kind, texId]);

  if (!pixels) return null;

  const modes: Mode[] = has3d ? ['model', 'tile', 'flat'] : ['flat', 'tile'];
  const label = (m: Mode) => (m === 'model' ? '3D' : m === 'tile' ? '3×3' : '1×');

  return (
    <div className="preview">
      <div className="preview-head">
        <h4 className="pal-title">{t('editor.preview')}</h4>
        <div className="seg" role="tablist">
          {modes.map((m) => (
            <button key={m} role="tab" aria-selected={effective === m} className={effective === m ? 'on' : ''} onClick={() => setMode(m)}>
              {label(m)}
            </button>
          ))}
        </div>
      </div>
      <div className={`preview-stage ${isSky ? 'sky' : ''}`}>
        {show3d ? (
          <canvas key="gl" ref={canvasRef} className="preview-gl" title={t('editor.preview3dHint')} />
        ) : (
          <canvas key="flat" ref={tileRef} className={`pixel preview-flat ${effective === 'flat' && kind !== 'block' && !isSky ? 'item' : ''} ${additive ? 'screen' : ''}`} />
        )}
      </div>
      {show3d && (
        <p className="preview-note faint">
          {(kind === 'block' || kind === 'entity') && modelsState === 'loading' ? t('editor.modelsLoading') : (kind === 'block' || kind === 'entity') && modelsState === 'failed' ? t('editor.modelsFailed') : t('editor.preview3dHint')}
        </p>
      )}
    </div>
  );
}
