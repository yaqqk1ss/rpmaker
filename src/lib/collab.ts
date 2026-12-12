import { create } from 'zustand';
import { supabase } from './supabaseClient';
import { useAuth } from './auth';
import { getPack, setPackHook, TextureChange, TextureEntry, usePacks } from './packs';
import { usePx } from './pixels';
import { getT } from '../i18n';
import { toast } from '../components/Toast';

export type CollabRole = 'host' | 'guest';
export type CollabStatus = 'idle' | 'connecting' | 'live' | 'lost' | 'ended';

export interface Member { id: string; name: string; avatar?: string; frame?: string; role: CollabRole; color: string; path: string | null; seen: number }
export interface LockInfo { by: string; at: number }
export interface RemoteCursor { x: number; y: number; path: string; at: number }

type Wire = { t: string; from: string; to?: string } & Record<string, unknown>;

export interface Transport { send(payload: unknown): void; close(): void }
export type TransportFactory = (token: string, handlers: { onPayload(p: unknown): void; onState(up: boolean): void }) => Transport;

export type CollabError = 'not_authenticated' | 'forbidden' | 'not_pro' | 'bad_pack' | 'pack_locked' | 'session_closed' | 'is_host' | 'session_full'
  | 'not_member' | 'host_offline' | 'busy' | 'failed';
const KNOWN: CollabError[] = ['not_authenticated', 'forbidden', 'not_pro', 'bad_pack', 'pack_locked', 'session_closed', 'is_host', 'session_full', 'not_member', 'host_offline', 'busy'];

export class CollabFail extends Error {
  constructor(public code: CollabError) { super(code); }
}
export const collabCode = (ex: unknown): CollabError => (ex instanceof CollabFail ? ex.code : 'failed');
const failOf = (error: { message?: string }) => new CollabFail(KNOWN.find((c) => (error.message ?? '').includes(c)) ?? 'failed');
const one = <T>(data: unknown): T | undefined => (Array.isArray(data) ? data[0] : data) as T | undefined;

const COLORS = ['#ff5fc1', '#3cc9c0', '#f4b740', '#b06bff', '#ff7a45', '#5b7cff', '#7ee081', '#ef4b4b'];
export const colorOf = (id: string) => {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return COLORS[h % COLORS.length];
};

const CHUNK = 90000;
const TICK_MS = 1000;
const HB_TICKS = 3;
const MEMBER_TTL = 10000;
const HOST_TTL = 14000;
const LOCK_IDLE = 30000;
const LOCK_STALE = 70000;
const CURSOR_GAP = 100;
const REQ_TIMEOUT = 4000;
const EDIT_TIMEOUT = 10000;
const JOIN_TIMEOUT = 20000;
const CLAIM_AFTER = 125000;
const CLAIM_EVERY = 60000;
const CLAIM_TRIES = 6;
const MAX_DATA = 4000000;
const MAX_TEXTURES = 4000;
const BULK_LIMIT = 40;

const PATH_RE = /^(?!.*\.\.)[\w\-./ ]{1,200}\.png$/i;
export const validPath = (p: unknown): p is string => typeof p === 'string' && PATH_RE.test(p) && !p.startsWith('/');

function cleanEntry(path: string, raw: unknown): TextureEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (o.path !== path || typeof o.data !== 'string' || !o.data.startsWith('data:image/png;base64,') || o.data.length > MAX_DATA) return null;
  const out: TextureEntry = { path, data: o.data, updatedAt: typeof o.updatedAt === 'number' ? o.updatedAt : Date.now() };
  for (const k of ['px', 'thumb'] as const) {
    const v = o[k];
    if (v === undefined || v === null) continue;
    if (typeof v !== 'string' || v.length > MAX_DATA) return null;
    out[k] = v;
  }
  if (o.anim !== undefined && o.anim !== null) {
    const a = o.anim as Record<string, unknown>;
    if (typeof a !== 'object' || typeof a.frametime !== 'number' || !Number.isFinite(a.frametime)) return null;
    out.anim = { frametime: a.frametime, interpolate: !!a.interpolate };
    if (typeof a.width === 'number') out.anim.width = a.width;
    if (typeof a.height === 'number') out.anim.height = a.height;
  }
  return out;
}

interface CollabState {
  status: CollabStatus;
  role: CollabRole | null;
  token: string | null;
  packId: string | null;
  hostId: string | null;
  busy: boolean;
  members: Record<string, Member>;
  locks: Record<string, LockInfo>;
  cursors: Record<string, RemoteCursor>;
  remoteRev: number;
  remotePaths: string[];
  startHost(packId: string): Promise<string>;
  join(token: string): Promise<string>;
  leave(): void;
  end(): Promise<void>;
  gate(path: string): boolean;
  canCommit(path: string): boolean;
  release(path: string): void;
  setPath(path: string | null): void;
  cursor(path: string, x: number, y: number): void;
  cursorOff(): void;
}

let transport: Transport | null = null;
let factory: TransportFactory = supabaseTransport;
export const setTransportFactory = (f: TransportFactory | null) => { factory = f ?? supabaseTransport; };

let ticker: number | undefined;
let tickN = 0;
let myPath: string | null = null;
let lastCursor = 0;
let hostSeen = 0;
let upOnce = false;
let buffered: Wire[] | null = null;
let ready: { resolve(): void; reject(e: CollabFail): void; timer: number } | null = null;
let claimTimer: number | undefined;
let claimTries = 0;
const lockReqs = new Map<string, { path: string; resolve(v: boolean): void; timer: number }>();
const edits = new Map<string, { path: string; timer: number }>();
const releaseAfter = new Set<string>();
const touched = new Map<string, number>();
const assembling = new Map<string, { parts: string[]; n: number; got: number; at: number }>();
const joining = new Map<string, Promise<string>>();

const rid = () => crypto.randomUUID().replace(/-/g, '').slice(0, 16);
const myId = () => useAuth.getState().user?.id ?? '';

function emit(msg: Omit<Wire, 'from'>) {
  const tr = transport;
  if (!tr) return;
  const full = { ...msg, from: myId() } as Wire;
  const s = JSON.stringify(full);
  if (s.length <= CHUNK) { tr.send({ m: full }); return; }
  const id = rid();
  const n = Math.ceil(s.length / CHUNK);
  for (let i = 0; i < n; i++) tr.send({ c: { id, i, n, d: s.slice(i * CHUNK, (i + 1) * CHUNK) } });
}

let handler: (m: Wire) => void = () => {};

function receive(p: unknown) {
  const o = p as { m?: Wire; c?: { id: string; i: number; n: number; d: string } } | null;
  if (!o) return;
  if (o.m) { handler(o.m); return; }
  const c = o.c;
  if (!c || typeof c.id !== 'string' || !Number.isInteger(c.i) || !Number.isInteger(c.n) || c.n < 1 || c.n > 200 || typeof c.d !== 'string') return;
  let a = assembling.get(c.id);
  if (!a) { a = { parts: new Array(c.n).fill(''), n: c.n, got: 0, at: Date.now() }; assembling.set(c.id, a); }
  if (c.i < 0 || c.i >= a.n || a.parts[c.i]) return;
  a.parts[c.i] = c.d;
  a.got++;
  if (a.got < a.n) return;
  assembling.delete(c.id);
  try { handler(JSON.parse(a.parts.join('')) as Wire); } catch { }
}

function supabaseTransport(token: string, h: { onPayload(p: unknown): void; onState(up: boolean): void }): Transport {
  let channel: ReturnType<typeof supabase.channel> | null = null;
  let closed = false;
  let up = false;
  let everUp = false;
  const open = (priv: boolean) => {
    const ch = supabase.channel(`collab:${token}`, { config: { private: priv, broadcast: { self: false, ack: false } } });
    channel = ch;
    ch.on('broadcast', { event: 'm' }, ({ payload }) => h.onPayload(payload));
    ch.subscribe((status) => {
      if (closed || channel !== ch) return;
      if (status === 'SUBSCRIBED') { everUp = true; up = true; h.onState(true); return; }
      if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && priv && !everUp) {
        void supabase.removeChannel(ch);
        open(false);
        return;
      }
      if (up) { up = false; h.onState(false); }
    });
  };
  open(true);
  return {
    send(payload) { if (up && channel) void channel.send({ type: 'broadcast', event: 'm', payload }); },
    close() {
      closed = true;
      up = false;
      if (channel) void supabase.removeChannel(channel);
      channel = null;
    },
  };
}

export interface CollabInfo {
  active: boolean; packName: string; version: string; hostName: string; hostAvatar?: string;
  members: number; limit: number; joined: boolean; isHost: boolean; ownPack?: string;
}

export async function collabInfo(token: string): Promise<CollabInfo | null> {
  const { data, error } = await supabase.rpc('collab_info', { p_token: token });
  if (error) return null;
  const r = one<{
    active: boolean; pack_name: string; pack_version: string; host_name: string; host_avatar: string | null;
    member_count: number; guest_limit: number; joined: boolean; is_host: boolean; own_pack: string | null;
  }>(data);
  if (!r) return null;
  return {
    active: r.active, packName: r.pack_name, version: r.pack_version, hostName: r.host_name, hostAvatar: r.host_avatar ?? undefined,
    members: r.member_count, limit: r.guest_limit, joined: r.joined, isHost: r.is_host, ownPack: r.own_pack ?? undefined,
  };
}

export const collabLink = (token: string) => {
  const origin = typeof location !== 'undefined' && location.protocol.startsWith('http') ? location.origin : 'https://rpmaker.xyz';
  return `${origin}/#/collab/${token}`;
};

export const useCollab = create<CollabState>((set, get) => {
  const me = () => useAuth.getState().user!;
  const selfMember = (role: CollabRole): Member => {
    const u = me();
    return { id: u.id, name: u.name, avatar: u.avatar, frame: u.frame, role, color: colorOf(u.id), path: myPath, seen: Date.now() };
  };
  const bump = (paths: string[]) => set({ remoteRev: get().remoteRev + 1, remotePaths: paths });
  const t = () => getT();

  const addMember = (m: { id: string; name: string; avatar?: string; frame?: string; role: CollabRole }, announce: boolean) => {
    const known = get().members[m.id];
    const next: Member = { ...(known ?? { path: null }), ...m, color: colorOf(m.id), seen: Date.now() } as Member;
    set({ members: { ...get().members, [m.id]: next } });
    if (!known && announce && m.id !== myId()) toast(t()('collab.joined', { name: m.name }), 'info');
    maybeClaim();
  };
  const dropMember = (id: string, announce: boolean) => {
    const known = get().members[id];
    if (!known) return;
    const { [id]: _gone, ...rest } = get().members;
    const { [id]: _cur, ...curs } = get().cursors;
    set({ members: rest, cursors: curs });
    if (announce) toast(t()('collab.left', { name: known.name }), 'info');
    if (get().role === 'host') {
      const locks = { ...get().locks };
      let changed = false;
      for (const p of Object.keys(locks)) if (locks[p].by === id) { delete locks[p]; changed = true; }
      if (changed) { set({ locks }); broadcastLocks(); }
    }
  };

  const broadcastLocks = () => emit({ t: 'locks', locks: get().locks });

  const hostLock = (path: string, by: string): boolean => {
    const l = get().locks[path];
    if (l && l.by !== by) return false;
    const fresh = !l;
    set({ locks: { ...get().locks, [path]: { by, at: Date.now() } } });
    if (fresh) broadcastLocks();
    return true;
  };

  const requestLock = (path: string): Promise<boolean> => {
    const s = get();
    const id = myId();
    if (!s.role || s.status !== 'live') return Promise.resolve(s.role === 'host');
    const l = s.locks[path];
    if (l && l.by !== id) return Promise.resolve(false);
    touched.set(path, Date.now());
    if (s.role === 'host') return Promise.resolve(hostLock(path, id));
    if (l && l.by === id) return Promise.resolve(true);
    for (const r of lockReqs.values()) if (r.path === path) return new Promise((res) => { const prev = r.resolve; r.resolve = (v) => { prev(v); res(v); }; });
    return new Promise((resolve) => {
      const req = rid();
      const timer = window.setTimeout(() => { lockReqs.delete(req); resolve(false); }, REQ_TIMEOUT);
      lockReqs.set(req, { path, resolve, timer });
      emit({ t: 'lock', req, path });
    });
  };

  const revert = (id: string, changes: TextureChange[], before: Record<string, TextureEntry>) => {
    const back = changes.map((c) => ({ path: c.path, entry: before[c.path] ?? null }));
    usePacks.getState().applyRemote(id, back);
    bump(back.map((c) => c.path));
  };

  const loadPack = async (token: string) => {
    const { data, error } = await supabase.rpc('collab_pack', { p_token: token });
    if (error) throw failOf(error);
    const row = data as { id: string; owner_id: string; name: string; description: string; version: string; icon: string | null; textures: Record<string, TextureEntry> } | null;
    if (!row) throw new CollabFail('failed');
    usePacks.getState().setShared({
      id: row.id, ownerId: row.owner_id, name: row.name, description: row.description ?? '', version: row.version, icon: row.icon ?? undefined,
      textures: row.textures ?? {}, hidden: true, locked: false, createdAt: Date.now(), updatedAt: Date.now(),
    });
    const queued = buffered ?? [];
    buffered = null;
    for (const m of queued) applyTex(m);
    set({ status: 'live' });
    bump(['*']);
    maybeClaim();
  };

  const applyTex = (m: Wire) => {
    const packId = get().packId;
    if (!packId || !validPath(m.path)) return;
    const entry = m.entry === null ? null : cleanEntry(m.path, m.entry);
    if (m.entry !== null && !entry) return;
    usePacks.getState().applyRemote(packId, [{ path: m.path, entry }]);
    bump([m.path]);
  };

  const hostEdit = (m: Wire) => {
    const packId = get().packId;
    const from = m.from;
    if (!packId || !get().members[from]) return;
    const path = m.path;
    const req = String(m.req ?? '');
    const reject = (why: string) => {
      emit({ t: 'deny', to: from, req, path, why });
      emit({ t: 'tex', to: from, by: myId(), path, entry: validPath(path) ? getPack(packId)?.textures[path] ?? null : null });
    };
    if (!validPath(path)) return reject('invalid');
    const entry = cleanEntry(path, m.entry);
    if (!entry) return reject('invalid');
    const exists = !!getPack(packId)?.textures[path];
    if (!exists && Object.keys(getPack(packId)?.textures ?? {}).length >= MAX_TEXTURES) return reject('full');
    if (!hostLock(path, from)) return reject('busy');
    const l = get().locks[path];
    set({ locks: { ...get().locks, [path]: { ...l, at: Date.now() } } });
    usePacks.getState().applyRemote(packId, [{ path, entry }]);
    bump([path]);
    emit({ t: 'tex', by: from, path, entry });
    emit({ t: 'ack', to: from, req });
  };

  const handle = (m: Wire) => {
    const id = myId();
    if (!id || m.from === id || typeof m.t !== 'string') return;
    if (m.to && m.to !== id) return;
    const s = get();
    if (!s.role || s.status === 'ended') return;
    const from = m.from;
    if (typeof from !== 'string') return;

    if (m.t === 'hello') {
      const name = typeof m.name === 'string' ? m.name.slice(0, 40) : '';
      addMember({ id: from, name, avatar: typeof m.avatar === 'string' ? m.avatar : undefined, frame: typeof m.frame === 'string' ? m.frame : undefined, role: 'guest' }, true);
      if (s.role === 'host' && s.packId) {
        void usePacks.getState().flush(s.packId).then(() => {
          const members = Object.values(get().members).map(({ id: i, name: n, avatar, frame, role }) => ({ id: i, name: n, avatar, frame, role }));
          emit({ t: 'welcome', to: from, locks: get().locks, members });
        });
      }
      return;
    }
    if (m.t === 'welcome' && s.role === 'guest') {
      for (const x of (Array.isArray(m.members) ? m.members : []) as { id: string; name: string; avatar?: string; frame?: string; role: CollabRole }[]) {
        if (x && typeof x.id === 'string' && x.id !== id) addMember({ id: x.id, name: String(x.name ?? '').slice(0, 40), avatar: x.avatar, frame: x.frame, role: x.role === 'host' ? 'host' : 'guest' }, false);
      }
      if (m.locks && typeof m.locks === 'object') set({ locks: m.locks as Record<string, LockInfo> });
      hostSeen = Date.now();
      if (get().status === 'connecting' || get().status === 'lost') {
        const first = !!ready;
        loadPack(s.token!).then(() => { ready?.resolve(); ready = null; }).catch((ex) => { if (first) { ready?.reject(ex instanceof CollabFail ? ex : new CollabFail('failed')); ready = null; } });
      }
      return;
    }
    if (m.t === 'hb') {
      const known = get().members[from];
      if (!known) {
        addMember({ id: from, name: typeof m.name === 'string' ? m.name.slice(0, 40) : '', role: from === s.hostId ? 'host' : 'guest' }, false);
      }
      const cur = get().members[from];
      if (cur) set({ members: { ...get().members, [from]: { ...cur, path: typeof m.path === 'string' ? m.path : null, seen: Date.now() } } });
      if (from === s.hostId) {
        hostSeen = Date.now();
        if (s.role === 'guest') {
          if (m.locks && typeof m.locks === 'object') set({ locks: m.locks as Record<string, LockInfo> });
          if (s.status === 'lost' && buffered === null) {
            buffered = [];
            set({ status: 'connecting' });
            const u = me();
            emit({ t: 'hello', name: u.name, avatar: u.avatar, frame: u.frame });
          }
        }
      }
      return;
    }
    if (m.t === 'bye') {
      dropMember(from, true);
      if (s.role === 'guest' && from === s.hostId) set({ status: 'lost' });
      return;
    }
    if (m.t === 'cur') {
      if (typeof m.path !== 'string' || typeof m.x !== 'number' || typeof m.y !== 'number') return;
      if (!m.path) { const { [from]: _c, ...rest } = get().cursors; set({ cursors: rest }); return; }
      set({ cursors: { ...get().cursors, [from]: { x: m.x, y: m.y, path: m.path, at: Date.now() } } });
      return;
    }

    if (s.role === 'host') {
      if (!get().members[from]) return;
      if (m.t === 'lock') {
        const path = m.path;
        const req = String(m.req ?? '');
        if (!validPath(path)) { emit({ t: 'deny', to: from, req, path, why: 'invalid' }); return; }
        if (hostLock(path, from)) emit({ t: 'granted', to: from, req, path });
        else emit({ t: 'deny', to: from, req, path, why: 'busy' });
        return;
      }
      if (m.t === 'unlock') {
        const path = m.path;
        if (typeof path === 'string' && get().locks[path]?.by === from) {
          const { [path]: _l, ...rest } = get().locks;
          set({ locks: rest });
          broadcastLocks();
        }
        return;
      }
      if (m.t === 'edit') hostEdit(m);
      return;
    }

    if (m.t === 'locks') { if (from === s.hostId && m.locks && typeof m.locks === 'object') set({ locks: m.locks as Record<string, LockInfo> }); return; }
    if (from !== s.hostId) return;
    if (m.t === 'granted' || m.t === 'deny') {
      const r = lockReqs.get(String(m.req ?? ''));
      if (r) { clearTimeout(r.timer); lockReqs.delete(String(m.req)); r.resolve(m.t === 'granted'); }
      if (m.t === 'deny') {
        const e = [...edits.entries()].find(([k]) => k === String(m.req ?? ''));
        if (e) { clearTimeout(e[1].timer); edits.delete(e[0]); toast(t()('collab.rejected'), 'err'); flushRelease(e[1].path); }
      }
      return;
    }
    if (m.t === 'ack') {
      const req = String(m.req ?? '');
      const e = edits.get(req);
      if (e) { clearTimeout(e.timer); edits.delete(req); flushRelease(e.path); }
      return;
    }
    if (m.t === 'tex') {
      if (m.by === id) return;
      if (buffered) { buffered.push(m); return; }
      applyTex(m);
      return;
    }
    if (m.t === 'resync') { if (get().token && !buffered) void loadPack(get().token!).catch(() => {}); return; }
    if (m.t === 'end') {
      toast(t()('collab.ended'), 'info');
      teardown();
      const mine = get().members[id];
      set({ status: 'ended', locks: {}, cursors: {}, members: mine ? { [id]: mine } : {} });
    }
  };

  const flushRelease = (path: string) => {
    if (releaseAfter.has(path) && ![...edits.values()].some((e) => e.path === path)) {
      releaseAfter.delete(path);
      get().release(path);
    }
  };

  const maybeClaim = () => {
    const s = get();
    if (s.status !== 'live' || Object.keys(s.members).length < 2 || claimTimer !== undefined || !s.token || claimTries >= CLAIM_TRIES) return;
    const run = async () => {
      claimTimer = undefined;
      const st = get();
      if (st.status !== 'live' || !st.token || Object.keys(st.members).length < 2) return;
      claimTries++;
      try { await supabase.rpc('collab_claim', { p_token: st.token }); await usePx.getState().refresh(); } catch { }
      if (usePx.getState().achievements.has('first_collab') || claimTries >= CLAIM_TRIES) return;
      claimTimer = window.setTimeout(run, CLAIM_EVERY);
    };
    if (usePx.getState().achievements.has('first_collab')) return;
    claimTimer = window.setTimeout(run, CLAIM_AFTER);
  };

  const tick = () => {
    tickN++;
    const s = get();
    if (!s.role) return;
    const now = Date.now();
    for (const [k, a] of assembling) if (now - a.at > 30000) assembling.delete(k);
    if (tickN % HB_TICKS === 0 && s.status !== 'ended') {
      emit({ t: 'hb', name: me().name, path: myPath, ...(s.role === 'host' ? { locks: s.locks } : {}) });
    }
    for (const m of Object.values(s.members)) {
      if (m.id === myId() || m.role === 'host' && s.role === 'guest') continue;
      if (now - m.seen > MEMBER_TTL) dropMember(m.id, true);
    }
    if (s.role === 'guest' && s.status === 'live' && hostSeen && now - hostSeen > HOST_TTL) set({ status: 'lost' });
    const mine = get().locks;
    for (const [path, l] of Object.entries(mine)) {
      if (l.by === myId()) {
        if (now - (touched.get(path) ?? 0) > LOCK_IDLE) get().release(path);
      } else if (s.role === 'host' && now - l.at > LOCK_STALE) {
        const { [path]: _x, ...rest } = get().locks;
        set({ locks: rest });
        broadcastLocks();
      }
    }
    const curs = get().cursors;
    const stale = Object.keys(curs).filter((k) => now - curs[k].at > 4000);
    if (stale.length) { const next = { ...curs }; for (const k of stale) delete next[k]; set({ cursors: next }); }
  };

  const teardown = () => {
    clearInterval(ticker);
    ticker = undefined;
    clearTimeout(claimTimer);
    claimTimer = undefined;
    claimTries = 0;
    const closing = transport;
    transport = null;
    if (closing) window.setTimeout(() => closing.close(), 400);
    for (const r of lockReqs.values()) { clearTimeout(r.timer); r.resolve(false); }
    lockReqs.clear();
    for (const e of edits.values()) clearTimeout(e.timer);
    edits.clear();
    releaseAfter.clear();
    touched.clear();
    assembling.clear();
    buffered = null;
    if (ready) { clearTimeout(ready.timer); ready = null; }
    upOnce = false;
    hostSeen = 0;
  };

  const connect = (role: CollabRole, token: string, packId: string, hostId: string) => {
    teardown();
    tickN = 0;
    set({ role, token, packId, hostId, status: 'connecting', members: { [myId()]: selfMember(role) }, locks: {}, cursors: {}, remoteRev: 0, remotePaths: [] });
    buffered = role === 'guest' ? [] : null;
    transport = factory(token, {
      onPayload: receive,
      onState: (up) => {
        if (!get().role) return;
        if (!up) { if (get().role === 'guest' && get().status === 'live') set({ status: 'lost' }); return; }
        const reconnect = upOnce;
        upOnce = true;
        if (role === 'host') {
          set({ status: 'live' });
          emit({ t: 'hb', name: me().name, path: myPath, locks: get().locks });
          maybeClaim();
          return;
        }
        if (reconnect) buffered = [];
        const u = me();
        emit({ t: 'hello', name: u.name, avatar: u.avatar, frame: u.frame });
      },
    });
    ticker = window.setInterval(tick, TICK_MS);
  };

  const onLocalChange = (packId: string, changes: TextureChange[], before: Record<string, TextureEntry>) => {
    const s = get();
    if (packId !== s.packId || !s.role) return;
    const id = myId();
    if (s.role === 'host') {
      const bad: TextureChange[] = [];
      const good: TextureChange[] = [];
      for (const c of changes) {
        const l = get().locks[c.path];
        if (l && l.by !== id) bad.push(c); else good.push(c);
      }
      if (bad.length) {
        revert(packId, bad, before);
        const holder = get().members[get().locks[bad[0].path]?.by ?? '']?.name ?? '';
        toast(t()('collab.busy', { name: holder }), 'err');
      }
      if (!good.length) return;
      if (good.length > BULK_LIMIT) {
        void usePacks.getState().flush(packId).then(() => emit({ t: 'resync' }));
        return;
      }
      for (const c of good) {
        hostLock(c.path, id);
        touched.set(c.path, Date.now());
        emit({ t: 'tex', by: id, path: c.path, entry: c.entry });
      }
      return;
    }
    if (s.status !== 'live') {
      revert(packId, changes, before);
      toast(t()('collab.offline'), 'err');
      return;
    }
    for (const c of changes) {
      if (!c.entry) { revert(packId, [c], before); toast(t()('collab.noDelete'), 'err'); continue; }
      const req = rid();
      const timer = window.setTimeout(() => {
        edits.delete(req);
        toast(t()('collab.timeout'), 'err');
        if (get().token) void loadPack(get().token!).catch(() => {});
      }, EDIT_TIMEOUT);
      edits.set(req, { path: c.path, timer });
      touched.set(c.path, Date.now());
      emit({ t: 'edit', req, path: c.path, entry: c.entry });
    }
  };

  handler = handle;

  setPackHook({
    active: (id) => get().role !== null && get().packId === id,
    changed: onLocalChange,
  });

  return {
    status: 'idle',
    role: null,
    token: null,
    packId: null,
    hostId: null,
    busy: false,
    members: {},
    locks: {},
    cursors: {},
    remoteRev: 0,
    remotePaths: [],

    async startHost(packId) {
      const user = useAuth.getState().user;
      if (!user) throw new CollabFail('not_authenticated');
      const s = get();
      if (s.role === 'host' && s.packId === packId && s.token) return s.token;
      if (s.role) throw new CollabFail('busy');
      set({ busy: true });
      try {
        const { data, error } = await supabase.rpc('collab_start', { p_pack: packId });
        if (error) throw failOf(error);
        const row = one<{ session_token: string }>(data);
        if (!row) throw new CollabFail('failed');
        connect('host', row.session_token, packId, user.id);
        return row.session_token;
      } finally { set({ busy: false }); }
    },

    join(token) {
      const running = joining.get(token);
      if (running) return running;
      const p = (async () => {
      const user = useAuth.getState().user;
      if (!user) throw new CollabFail('not_authenticated');
      const s = get();
      if (s.role === 'guest' && s.token === token && s.packId) return s.packId;
      if (s.role) throw new CollabFail('busy');
      set({ busy: true });
      try {
        const { data, error } = await supabase.rpc('collab_join', { p_token: token });
        if (error) throw failOf(error);
        const row = one<{ r_pack_id: string; r_host: string }>(data);
        if (!row) throw new CollabFail('failed');
        connect('guest', token, row.r_pack_id, row.r_host);
        const waiting = new Promise<void>((resolve, reject) => {
          const timer = window.setTimeout(() => { ready = null; reject(new CollabFail('host_offline')); }, JOIN_TIMEOUT);
          ready = { resolve: () => { clearTimeout(timer); resolve(); }, reject: (e) => { clearTimeout(timer); reject(e); }, timer };
        });
        try { await waiting; } catch (ex) { get().leave(); throw ex; }
        return row.r_pack_id;
      } finally { set({ busy: false }); }
      })().finally(() => joining.delete(token));
      joining.set(token, p);
      return p;
    },

    leave() {
      const s = get();
      if (!s.role) return;
      emit({ t: 'bye' });
      const packId = s.packId;
      teardown();
      if (s.role === 'guest' && packId) usePacks.getState().setShared(null, packId);
      myPath = null;
      set({ status: 'idle', role: null, token: null, packId: null, hostId: null, members: {}, locks: {}, cursors: {} });
    },

    async end() {
      const s = get();
      if (s.role !== 'host' || !s.token) { get().leave(); return; }
      const token = s.token;
      emit({ t: 'end' });
      get().leave();
      await supabase.rpc('collab_end', { p_token: token });
    },

    gate(path) {
      const s = get();
      if (!s.role) return true;
      if (s.status !== 'live') return s.role === 'host';
      const l = s.locks[path];
      if (l && l.by !== myId()) return false;
      void requestLock(path);
      return true;
    },

    canCommit(path) {
      const s = get();
      if (!s.role) return true;
      if (s.status !== 'live') return s.role === 'host';
      const l = s.locks[path];
      if (l && l.by !== myId()) return false;
      if (!l) void requestLock(path);
      return true;
    },

    release(path) {
      const s = get();
      if (!s.role) return;
      const l = s.locks[path];
      if (!l || l.by !== myId()) return;
      if ([...edits.values()].some((e) => e.path === path)) { releaseAfter.add(path); return; }
      touched.delete(path);
      const { [path]: _l, ...rest } = s.locks;
      set({ locks: rest });
      if (s.role === 'host') broadcastLocks(); else emit({ t: 'unlock', path });
    },

    setPath(path) {
      myPath = path;
      const s = get();
      const id = myId();
      if (!s.role || !s.members[id]) return;
      set({ members: { ...s.members, [id]: { ...s.members[id], path } } });
      emit({ t: 'hb', name: me().name, path, ...(s.role === 'host' ? { locks: s.locks } : {}) });
    },

    cursor(path, x, y) {
      const s = get();
      if (!s.role || s.status !== 'live' || Object.keys(s.members).length < 2) return;
      const now = Date.now();
      if (now - lastCursor < CURSOR_GAP) return;
      lastCursor = now;
      emit({ t: 'cur', path, x, y });
    },

    cursorOff() {
      const s = get();
      if (!s.role || s.status !== 'live') return;
      lastCursor = 0;
      emit({ t: 'cur', path: '', x: -1, y: -1 });
    },
  };
});

useAuth.subscribe((s, prev) => {
  if (prev.user && !s.user && useCollab.getState().role) void useCollab.getState().end().catch(() => {});
});

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', () => {
    const s = useCollab.getState();
    if (!s.role) return;
    s.leave();
  });
}
