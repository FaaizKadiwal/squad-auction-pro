import { useEffect, useMemo, useRef, useState } from 'react';
import type { TournamentConfig, Team, Player, SoldPlayer } from '@/types';
import type { DraftState } from '@/types/draft';
import { getCategoryStyle } from '@/constants/auction';
import {
  getPickContext, generatePickOrder, getRoundSchedule,
  getDraftRemainingCounts, getUpcomingTeams, getRecentPicks,
} from '@/utils/draft';
import { teamLabel } from '@/utils/format';
import { getInitials } from '@/utils/image';
import { withAlpha } from '@/utils/color';
import { Avatar } from '@/components/Avatar/Avatar';
import { Icon } from '@/components/Icon/Icon';
import { LivePlayerReveal } from '@/components/LivePlayerReveal/LivePlayerReveal';
import styles from './LiveDraftScreen.module.css';

interface LiveDraftScreenProps {
  draftState: DraftState;
  teams: Team[];
  players: Player[];
  soldPlayers: SoldPlayer[];
  config: TournamentConfig;
}

/** How long a pick's card holds the screen before the board returns (ms). */
const REVEAL_MS = 8000;

// Avatars on this screen take their size from `--av`, so they scale with the projector.
const FLUID_AVATAR: React.CSSProperties = {
  width: 'var(--av)', height: 'var(--av)', fontSize: 'calc(var(--av) * 0.36)',
};

/** Full-screen "on the clock" draft board for the projector (Event Mode, spec §2.20). */
export function LiveDraftScreen({ draftState, teams, players, soldPlayers, config }: LiveDraftScreenProps) {
  const schedule = useMemo(() => getRoundSchedule(config), [config]);
  const pickOrder = useMemo(() => generatePickOrder(config, draftState.baseOrder), [config, draftState.baseOrder]);
  const pickCtx = getPickContext(config, draftState.baseOrder, soldPlayers.length);
  const onClock = teams.find((t) => t.id === pickCtx.onClockTeamId) ?? null;

  // ── A new pick takes the screen: exactly one more player than a moment ago.
  // Anything else (an undo, a restore, the first snapshot) shows no card.
  const count = soldPlayers.length;
  const prevCount = useRef(count);
  const latestSold = useRef(soldPlayers);
  latestSold.current = soldPlayers;
  const [revealId, setRevealId] = useState<number | null>(null);

  useEffect(() => {
    const prev = prevCount.current;
    prevCount.current = count;
    if (count === prev) return;
    setRevealId(count === prev + 1 ? latestSold.current[count - 1].id : null);
  }, [count]);

  useEffect(() => {
    if (revealId === null) return;
    const timer = window.setTimeout(() => setRevealId(null), REVEAL_MS);
    return () => window.clearTimeout(timer);
  }, [revealId]);

  // Looked up fresh each render, so a pick that is undone mid-reveal drops out.
  const revealIndex = revealId === null ? -1 : soldPlayers.findIndex((p) => p.id === revealId);
  if (revealIndex >= 0) {
    const pick = soldPlayers[revealIndex];
    const team = teams.find((t) => t.id === pick.teamId)
      ?? { id: pick.teamId, name: pick.teamName, color: pick.teamColor, logoBase64: null };
    return (
      <LivePlayerReveal
        key={pick.id}
        kind="pick"
        player={pick}
        team={team}
        config={config}
        round={Math.floor(revealIndex / config.totalTeams) + 1}
        pickNumber={revealIndex + 1}
        totalPicks={pickCtx.totalPicks}
      />
    );
  }

  if (pickCtx.complete) {
    return (
      <div className={styles.complete}>
        <div className={styles.completeIcon} aria-hidden="true"><Icon name="trophy" size={96} strokeWidth={1.5} /></div>
        <h1 className={styles.completeTitle}>Draft complete</h1>
        <p className={styles.completeSub}>{config.tournamentName}</p>
      </div>
    );
  }

  const catStyle = getCategoryStyle(config, pickCtx.category);
  // Same derivations as the admin DraftBoard — one implementation in utils/draft.
  const counters = getDraftRemainingCounts(config, players);
  const upcoming = getUpcomingTeams(config, pickOrder, teams, soldPlayers.length, 4);
  const lastPicks = getRecentPicks(config, teams, soldPlayers, 4);
  const teamVar = { '--team': onClock?.color ?? 'var(--accent)' } as React.CSSProperties;

  return (
    <div className={styles.screen} style={teamVar}>
      <div className={styles.ambient} key={pickCtx.pickNumber} aria-hidden="true" />

      {/* ── On the clock ─────────────────────────────────────────────────── */}
      <section className={styles.hero} key={`hero-${pickCtx.pickNumber}`} aria-live="polite">
        <div className={styles.metaRow}>
          <span className={styles.metaItem}>Round <b>{pickCtx.round}</b><i>/{schedule.length}</i></span>
          <span
            className={styles.catBadge}
            style={{ color: catStyle.color, background: catStyle.bg, borderColor: withAlpha(catStyle.color, 0.4) }}
          >
            {pickCtx.category}
          </span>
          <span className={styles.metaItem}>Pick <b>{pickCtx.pickNumber}</b><i>/{pickCtx.totalPicks}</i></span>
        </div>

        {onClock && (
          <>
            <span className={styles.onClockLabel}><span className={styles.pulseDot} aria-hidden="true" />On the clock</span>
            <div className={styles.logoWrap}>
              <span className={styles.ring} aria-hidden="true" />
              <span className={styles.ring} aria-hidden="true" />
              {onClock.logoBase64
                ? <img className={styles.logo} src={onClock.logoBase64} alt="" />
                : <span className={styles.logoFallback}>{getInitials(teamLabel(onClock))}</span>}
            </div>
            <h1 className={styles.teamName}><span>{teamLabel(onClock)}</span></h1>
            {onClock.captain && (
              <div className={styles.captain}>
                <Avatar src={onClock.captainBase64} name={onClock.captain} color={onClock.color} style={FLUID_AVATAR} />
                <span className={styles.captainLabel}>Captain</span>
                <span className={styles.captainName}>{onClock.captain}</span>
              </div>
            )}
          </>
        )}
      </section>

      {/* ── Who is next, and what just happened ──────────────────────────── */}
      <aside className={styles.rail}>
        <section className={styles.panel}>
          <h2 className={styles.panelTitle}>Up next</h2>
          <ol className={styles.queue}>
            {upcoming.map((t, i) => {
              const pickNo = pickCtx.pickNumber + 1 + i;
              return (
                <li key={pickNo} className={styles.queueRow} style={{ '--team': t.color } as React.CSSProperties}>
                  <span className={styles.queueNum}>{pickNo}</span>
                  <Avatar src={t.logoBase64} name={teamLabel(t)} color={t.color} square style={FLUID_AVATAR} />
                  <span className={styles.queueName}>{teamLabel(t)}</span>
                </li>
              );
            })}
            {upcoming.length === 0 && <li className={styles.railEmpty}>This is the last pick.</li>}
          </ol>
        </section>

        <section className={`${styles.panel} ${styles.panelGrow}`}>
          <h2 className={styles.panelTitle}>Recent picks</h2>
          <ul className={styles.recent}>
            {lastPicks.map(({ player, team, round }) => (
              <li key={player.id} className={styles.recentRow}>
                <Avatar
                  src={player.photoBase64}
                  name={player.name}
                  color={getCategoryStyle(config, player.category).color}
                  style={FLUID_AVATAR}
                />
                <div className={styles.recentText}>
                  <span className={styles.recentName}>{player.name}</span>
                  <span className={styles.recentTeam} style={{ color: team?.color }}>
                    {team ? teamLabel(team) : player.teamName}
                  </span>
                </div>
                <span className={styles.recentRound}>R{round}</span>
              </li>
            ))}
            {lastPicks.length === 0 && <li className={styles.railEmpty}>No picks yet.</li>}
          </ul>
        </section>
      </aside>

      {/* ── Pool left + the rounds ───────────────────────────────────────── */}
      <footer className={styles.footer}>
        <div className={styles.counters}>
          {counters.map(({ cat, remaining }) => (
            <div key={cat} className={styles.counter} style={{ '--cat': getCategoryStyle(config, cat).color } as React.CSSProperties}>
              <span className={styles.counterNum} key={remaining}>{remaining}</span>
              <span className={styles.counterLabel}>{cat} left</span>
            </div>
          ))}
        </div>

        <ol className={styles.rounds} aria-label="Rounds" data-dense={schedule.length > 8 || undefined}>
          {schedule.map((cat, i) => {
            const roundNo = i + 1;
            const fill = roundNo < pickCtx.round ? 1
              : roundNo === pickCtx.round ? (pickCtx.positionInRound - 1) / config.totalTeams
              : 0;
            return (
              <li
                key={roundNo}
                className={styles.roundSeg}
                data-state={roundNo < pickCtx.round ? 'done' : roundNo === pickCtx.round ? 'current' : 'ahead'}
                style={{ '--cat': getCategoryStyle(config, cat).color, '--fill': fill } as React.CSSProperties}
              >
                <span className={styles.roundBar}><span /></span>
                <span className={styles.roundLabel}>R{roundNo}<em> {cat}</em></span>
              </li>
            );
          })}
        </ol>
      </footer>
    </div>
  );
}
