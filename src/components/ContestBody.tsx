import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, ThumbsUp, Trophy } from 'lucide-react';
import { PxCoin } from './PxCoin';
import { toast } from './Toast';
import { useAuth } from '../lib/auth';
import { usePacks } from '../lib/packs';
import { fmtPx, pxApi, pxCode, PxEntry, PxEvent, PxWinner, usePx } from '../lib/pixels';
import { useT } from '../i18n';

export function ContestBody({ event, onChanged }: { event: PxEvent; onChanged(): void }) {
  const t = useT();
  const user = useAuth((s) => s.user)!;
  const config = usePx((s) => s.config);
  const refreshWallet = usePx((s) => s.refresh);
  const packs = usePacks((s) => s.packs);
  const [board, setBoard] = useState<PxEntry[] | null>(null);
  const [winners, setWinners] = useState<PxWinner[]>([]);
  const [failed, setFailed] = useState(false);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [myVotes, setMyVotes] = useState(event.myVotes);
  const [changing, setChanging] = useState(false);

  const active = event.status === 'active' && Date.now() >= event.startsAt && Date.now() <= event.endsAt;
  const eligible = useMemo(
    () => packs.filter((p) => !p.hidden && !p.locked && !p.origin && Object.keys(p.textures).length > 0),
    [packs],
  );
  const mine = board?.find((e) => e.mine);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const [b, w] = await Promise.all([pxApi.board(event.id), event.status === 'closed' ? pxApi.winners(event.id) : Promise.resolve([])]);
      setBoard(b);
      setWinners(w);
    } catch { setFailed(true); }
  }, [event.id, event.status]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setMyVotes(event.myVotes); }, [event.myVotes]);
  useEffect(() => { if (!pick && eligible.length) setPick(eligible[0].id); }, [eligible, pick]);

  const errText = (ex: unknown) => t(`px.err.${pxCode(ex)}`, { days: config.voterMinAgeDays, cap: config.voteCap });

  async function enter() {
    if (!pick || busy) return;
    setBusy('enter');
    try {
      await pxApi.enter(event.id, pick);
      toast(t('px.event.entered'), 'ok');
      setChanging(false);
      await load();
      onChanged();
    } catch (ex) { toast(errText(ex), 'err'); } finally { setBusy(null); }
  }

  async function vote(e: PxEntry) {
    if (busy) return;
    setBusy(e.userId);
    try {
      const votes = await pxApi.vote(event.id, e.userId);
      setBoard((b) => b?.map((x) => (x.userId === e.userId ? { ...x, votes, myVote: true } : x)) ?? b);
      setMyVotes((n) => n + 1);
      toast(config.voteReward > 0 ? t('px.event.votedReward', { n: config.voteReward }) : t('px.event.voted'), 'ok');
      refreshWallet().catch(() => {});
      onChanged();
    } catch (ex) { toast(errText(ex), 'err'); load(); } finally { setBusy(null); }
  }

  const nameOf = (id: string) => board?.find((e) => e.userId === id)?.userName ?? '';
  const top = Math.max(1, ...(board ?? []).map((e) => e.votes));
  const dateTime = (ts: number) => new Date(ts).toLocaleString(t.locale, { dateStyle: 'medium', timeStyle: 'short' });
  const canVote = active && myVotes < config.voteCap;
  const myWin = winners.find((w) => w.userId === user.id);

  return (
    <div className="px-contest">
      {event.description && <p className="muted" style={{ marginTop: 0 }}>{event.description}</p>}
      <p className="faint px-note">
        {dateTime(event.startsAt)} — {dateTime(event.endsAt)} · <Trophy className="inline-ico" /> {event.prizes.map((p, i) => `${i + 1}: ${fmtPx(p, t.locale)}`).join(' · ')} px
      </p>
      <p className="faint px-note">{t('px.event.rules', { min: event.minEntries, days: config.voterMinAgeDays, cap: config.voteCap, reward: config.voteReward })}</p>

      {event.status === 'closed' && event.note === 'not_enough_entries' && <p className="muted">{t('px.event.notEnough', { n: event.minEntries })}</p>}
      {event.status === 'closed' && event.note === 'no_votes' && <p className="muted">{t('px.event.noVotes')}</p>}
      {event.status === 'cancelled' && <p className="muted">{t('px.event.cancelled')}</p>}

      {winners.length > 0 && (
        <div className="px-winners">
          <b className="h-pixel">{t('px.event.winners')}</b>
          {winners.filter((w) => w.status === 'paid').map((w) => (
            <div key={w.id} className="px-winner">
              <span className="chip chip-gold">#{w.place}</span>
              <b>{nameOf(w.userId) || w.userId.slice(0, 8)}</b>
              <span className="faint">{t('px.event.votesCount', { n: w.votes })}</span>
              <span className="px-price"><PxCoin size={16} /> +{fmtPx(w.prize, t.locale)}</span>
            </div>
          ))}
          {myWin && myWin.status === 'pending' && <p className="muted px-note">{t('px.event.prizePending', { n: fmtPx(myWin.prize, t.locale) })}</p>}
        </div>
      )}

      {active && (
        <div className="px-enter">
          {mine && !changing ? (
            <>
              <span><Check className="inline-ico" /> {t('px.event.yourEntry', { name: mine.packName })}</span>
              {mine.votes === 0 && <button className="btn btn-ghost btn-sm" onClick={() => setChanging(true)}>{t('px.event.change')}</button>}
            </>
          ) : eligible.length === 0 ? (
            <span className="muted">{t('px.event.noPacks')}</span>
          ) : (
            <>
              <select className="select" value={pick} onChange={(e) => setPick(e.target.value)} aria-label={t('px.event.pick')}>
                {eligible.map((p) => <option key={p.id} value={p.id}>{p.name || t('common.untitled')}</option>)}
              </select>
              <button className="btn btn-primary" disabled={!pick || busy === 'enter'} onClick={enter}>
                {busy === 'enter' ? <Loader2 className="spin" /> : <Trophy />} {t(mine ? 'px.event.change' : 'px.event.enter')}
              </button>
            </>
          )}
        </div>
      )}

      {active && <p className="faint px-note">{t('px.event.votesLeft', { used: myVotes, cap: config.voteCap, reward: config.voteReward })}</p>}

      {failed ? <p className="muted">{t('px.loadFail')}</p> : board === null ? <p className="muted"><Loader2 className="spin inline-ico" /></p> : board.length === 0 ? (
        <p className="muted">{t('px.event.noEntries')}</p>
      ) : (
        <div className="px-board">
          {board.map((e, i) => (
            <div key={e.userId} className={`px-entry${e.disqualified ? ' px-dq' : ''}`}>
              <span className="px-rank h-pixel">{i + 1}</span>
              <span className="px-icon checker">{e.icon && <img src={e.icon} alt="" draggable={false} />}</span>
              <span className="px-entry-name">
                <Link className="inline-link" to={`/pack/${e.packId}`}><b>{e.packName || t('common.untitled')}</b></Link>
                <span className="faint">{t('gallery.by', { name: e.userName })}</span>
                <i className="px-bar"><i style={{ width: `${(e.votes / top) * 100}%` }} /></i>
              </span>
              <b className="px-votes">{e.votes}</b>
              {active && (
                <button className="btn btn-ghost btn-sm" disabled={e.mine || e.myVote || !canVote || busy === e.userId} onClick={() => vote(e)}
                  title={e.mine ? t('px.event.ownEntry') : undefined}>
                  {busy === e.userId ? <Loader2 className="spin" /> : e.myVote ? <Check /> : <ThumbsUp />} {t(e.myVote ? 'px.event.votedShort' : 'px.event.vote')}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
