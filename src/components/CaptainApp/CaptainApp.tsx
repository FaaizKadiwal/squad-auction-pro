import { useEffect, useMemo, useState } from 'react';
import type { Player } from '@/types';
import type { CaptainSnapshot } from '@/types/remote';
import { APP_NAME, getSquadSize, getCategoryStyle } from '@/constants/auction';
import { OPEN_ROUND } from '@/constants/draft';
import { parseCaptainLink, getCaptainView } from '@/utils/remote';
import { teamLabel } from '@/utils/format';
import { withAlpha } from '@/utils/color';
import { useCaptainClient, type CaptainStatus, type PickAttempt } from '@/hooks/useCaptainClient';
import { Avatar } from '@/components/Avatar/Avatar';
import { Icon } from '@/components/Icon/Icon';
import { Loader } from '@/components/Loader/Loader';
import { PlayerCard } from '@/components/PlayerCard/PlayerCard';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { CategoryPills } from '@/components/CategoryPills/CategoryPills';
import styles from './CaptainApp.module.css';

/**
 * The captain's own screen (`?mode=captain&room=…&team=…&key=…`), built for a
 * phone. It shows one team's view of the draft and lets its captain make the
 * team's pick when it is on the clock. It holds no tournament state of its own:
 * everything comes from the organiser's screen, and a pick is only a request
 * until that screen accepts it.
 */
export function CaptainApp() {
  const link = useMemo(() => parseCaptainLink(window.location.search), []);
  const { snapshot, status, attempt, sendPick, clearAttempt } = useCaptainClient(link);

  if (!link) {
    return <Notice title="This link is incomplete" body="Ask the organiser for your team's link and open it again." />;
  }
  if (status === 'rejected') {
    return <Notice title="This link no longer works" body="Ask the organiser for your team's current link." />;
  }
  if (!snapshot) {
    return <Notice busy title="Connecting" body="Waiting for the organiser's screen. If this takes more than a few seconds, ask the organiser to check that captain devices are on and that this is your team's current link." />;
  }
  return (
    <CaptainScreen
      snapshot={snapshot}
      teamId={link.teamId}
      status={status}
      attempt={attempt}
      onPick={sendPick}
      onClearAttempt={clearAttempt}
    />
  );
}

function Notice({ title, body, busy = false }: { title: string; body: string; busy?: boolean }) {
  return (
    <main className={styles.notice} role="status">
      {busy
        ? <Loader size={76}><Icon name="shield" strokeWidth={1.5} /></Loader>
        : <span className={styles.noticeIcon} aria-hidden="true"><Icon name="alert-circle" size={36} /></span>}
      <h1 className={styles.noticeTitle}>{title}</h1>
      <p className={styles.noticeBody}>{body}</p>
      <span className={styles.noticeBrand}>{APP_NAME}</span>
    </main>
  );
}

interface CaptainScreenProps {
  snapshot: CaptainSnapshot;
  teamId: number;
  status: CaptainStatus;
  attempt: PickAttempt;
  onPick: (playerId: number, pickNumber: number) => void;
  onClearAttempt: () => void;
}

function CaptainScreen({ snapshot, teamId, status, attempt, onPick, onClearAttempt }: CaptainScreenProps) {
  const { config } = snapshot;
  const view = useMemo(() => getCaptainView(snapshot, teamId), [snapshot, teamId]);
  const { team, ctx, myTurn } = view;
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState<Player | null>(null);
  const live = status === 'live';
  const squadSize = getSquadSize(config);

  // A buzz when the turn arrives, where the device supports it. Browsers refuse
  // (and log a warning) until the page has been touched once, so ask first.
  useEffect(() => {
    if (myTurn && navigator.userActivation?.hasBeenActive) navigator.vibrate?.(200);
  }, [myTurn]);

  // The pick on the clock moved: a half-made choice belonged to the old one.
  const pickNumber = ctx?.pickNumber ?? 0;
  useEffect(() => {
    setPending(null);
    setSearch('');
  }, [pickNumber]);

  // A success message clears itself; a failure stays until dismissed.
  useEffect(() => {
    if (attempt.status !== 'done') return;
    const timer = window.setTimeout(onClearAttempt, 6000);
    return () => window.clearTimeout(timer);
  }, [attempt.status, onClearAttempt]);

  if (!team) {
    return <Notice title="This team is no longer in the tournament" body="Ask the organiser for a new link." />;
  }

  const drafting = view.phase === 'drafting' && !!ctx && !ctx.complete;
  let headline: string;
  let detail: string;
  if (view.phase === 'none') {
    headline = 'No draft here';
    detail = 'This tournament is not a draft, so there is nothing to pick on this screen.';
  } else if (view.phase === 'finalized' || ctx?.complete) {
    headline = 'Draft complete';
    detail = 'Every pick is in. Your squad is below.';
  } else if (view.phase !== 'drafting' || !ctx) {
    headline = 'Waiting for the draft to start';
    detail = 'Keep this page open — you will pick here when it is your turn.';
  } else if (myTurn) {
    headline = 'Your pick';
    detail = ctx.category === OPEN_ROUND ? 'Open round: choose any player below.' : `Choose a ${ctx.category} player below.`;
  } else {
    headline = view.onClockTeam ? `${teamLabel(view.onClockTeam)} is picking` : 'Waiting';
    detail = view.picksUntilMyTurn === null
      ? 'You have made all your picks.'
      : view.picksUntilMyTurn === 1
        ? 'You are next.'
        : `Your next pick is ${view.picksUntilMyTurn} picks away.`;
  }

  const query = search.trim().toLowerCase();
  const shown = query ? view.available.filter((p) => p.name.toLowerCase().includes(query)) : view.available;
  const catStyle = view.browseCategory ? getCategoryStyle(config, view.browseCategory) : null;

  // The pick this device just made, once the organiser's screen has it.
  const wonIndex = attempt.status === 'done' ? snapshot.soldPlayers.findIndex((p) => p.id === attempt.playerId) : -1;
  const won = wonIndex >= 0 ? snapshot.soldPlayers[wonIndex] : null;

  const pageVars = {
    '--team-color': team.color,
    '--clock-color': myTurn ? 'var(--success)' : view.onClockTeam?.color ?? 'var(--accent)',
  } as React.CSSProperties;

  return (
    <main className={styles.page} style={pageVars} aria-label="Captain screen">
      <div className={styles.backdrop} aria-hidden="true" />

      <header className={styles.top}>
        <span className={styles.tournament}>{config.tournamentName || APP_NAME}</span>
        <span className={styles.conn} data-state={status} role="status">
          <span className={styles.connDot} aria-hidden="true" />
          {live ? 'Live' : status === 'lost' ? 'Reconnecting…' : 'Connecting…'}
        </span>
      </header>

      <div className={styles.columns}>
        <div className={styles.colMain}>
          <section className={styles.statusCard} data-mine={myTurn || undefined} aria-live="polite">
            {drafting && ctx && (
              <div className={styles.statusMeta}>
                <span>Round {ctx.round} / {view.totalRounds}</span>
                <span>Pick {ctx.pickNumber} / {ctx.totalPicks}</span>
              </div>
            )}
            <h1 className={styles.headline} key={headline}>{headline}</h1>
            <p className={styles.detail}>{detail}</p>
            {drafting && ctx && (
              <div className={styles.progress} aria-hidden="true">
                <span style={{ width: `${((ctx.pickNumber - 1) / ctx.totalPicks) * 100}%` }} />
              </div>
            )}
          </section>

          {won && (
            <section className={styles.wonCard} role="status">
              <div className={styles.wonArt}>
                <PlayerCard
                  name={won.name}
                  category={won.category}
                  categoryColor={getCategoryStyle(config, won.category).color}
                  photo={null}
                  teamName={teamLabel(team)}
                  teamColor={team.color}
                  teamLogo={null}
                  meta={`Pick ${wonIndex + 1}`}
                  sheen
                />
              </div>
              <div className={styles.wonText}>
                <span className={styles.wonLabel}><Icon name="check-circle" size={14} /> Pick confirmed</span>
                <span className={styles.wonName}>{won.name} is yours.</span>
                <span className={styles.wonSub}>{won.category} · Round {Math.floor(wonIndex / config.totalTeams) + 1}</span>
              </div>
            </section>
          )}
          {attempt.status === 'done' && !won && (
            <div className={styles.banner} data-tone="ok" role="status">
              <Icon name="check-circle" size={16} />
              <span>Your pick is in.</span>
            </div>
          )}
          {attempt.status === 'failed' && (
            <div className={styles.banner} data-tone="warn" role="alert">
              <Icon name="alert-triangle" size={16} />
              <span>{attempt.error}</span>
              <button className={styles.bannerClose} onClick={onClearAttempt} aria-label="Dismiss this message">
                <Icon name="x" size={14} />
              </button>
            </div>
          )}

          {view.browseCategory && catStyle && (
            <section className={styles.card} aria-label={view.browseCategory === OPEN_ROUND ? 'Available players' : `Available ${view.browseCategory} players`}>
              <div className={styles.cardHead}>
                <h2 className={styles.sectionTitle}>{myTurn ? 'Choose a player' : 'Your next pick comes from'}</h2>
                <span
                  className={styles.catPill}
                  style={{ color: catStyle.color, background: catStyle.bg, borderColor: withAlpha(catStyle.color, 0.25) }}
                >
                  {view.browseCategory} · {view.available.length}
                </span>
              </div>
              <input
                className={styles.search}
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search players"
                aria-label="Search players"
              />
              {myTurn && !live && (
                <p className={styles.hint}>Reconnecting — you can pick as soon as the connection is back.</p>
              )}
              <ul className={styles.playerList}>
                {shown.map((p, i) => (
                  <li key={p.id} className={styles.playerRow} style={{ '--i': Math.min(i, 12) } as React.CSSProperties}>
                    <Avatar src={null} name={p.name} size={38} color={getCategoryStyle(config, p.category).color} />
                    <div className={styles.playerText}>
                      <span className={styles.playerName}>{p.name}</span>
                      {p.description && <span className={styles.playerDesc}>{p.description}</span>}
                    </div>
                    {view.browseCategory === OPEN_ROUND && (
                      <span className={styles.squadCat} style={{ color: getCategoryStyle(config, p.category).color }}>{p.category}</span>
                    )}
                    {myTurn && (
                      <button
                        className={styles.pickBtn}
                        onClick={() => setPending(p)}
                        disabled={!live || attempt.status === 'sending'}
                        aria-label={`Pick ${p.name}`}
                      >
                        {attempt.status === 'sending' && attempt.playerId === p.id ? 'Sending…' : 'Pick'}
                      </button>
                    )}
                  </li>
                ))}
                {shown.length === 0 && (
                  <li className={styles.empty}>{query ? 'No player matches that search.' : 'No players left to pick from.'}</li>
                )}
              </ul>
            </section>
          )}
        </div>

        <div className={styles.colSide}>
          <section className={styles.teamCard} aria-label="Your team">
            <Avatar src={null} name={team.name} size={52} color={team.color} square />
            <div className={styles.teamText}>
              <div className={styles.teamName}>{teamLabel(team)}</div>
              {team.captain && <div className={styles.teamCaptain}>Captain · {team.captain}</div>}
            </div>
            <span className={styles.count}>{view.squad.length}<i>/{squadSize}</i></span>
          </section>

          <section className={styles.card} aria-label="Your squad">
            <div className={styles.cardHead}>
              <h2 className={styles.sectionTitle}>Your squad</h2>
              {view.squad.length > 0 && (
                <div className={styles.pills}>
                  <CategoryPills teamId={team.id} soldPlayers={snapshot.soldPlayers} config={config} />
                </div>
              )}
            </div>
            <ol className={styles.squadList}>
              {Array.from({ length: Math.max(squadSize, view.squad.length) }, (_, i) => {
                const p = view.squad[i];
                return p ? (
                  <li key={p.id} className={styles.squadRow}>
                    <span className={styles.squadNum}>{i + 1}</span>
                    <span className={styles.playerName}>{p.name}</span>
                    <span className={styles.squadCat} style={{ color: getCategoryStyle(config, p.category).color }}>{p.category}</span>
                  </li>
                ) : (
                  <li key={`open-${i}`} className={`${styles.squadRow} ${styles.squadOpen}`} aria-label="Open slot">
                    <span className={styles.squadNum}>{i + 1}</span>
                    <span className={styles.squadLine} />
                  </li>
                );
              })}
            </ol>
          </section>
        </div>
      </div>

      {pending && ctx && (
        <ConfirmDialog
          title={`Pick ${pending.name}?`}
          message={`${pending.category} · Round ${ctx.round}. Once confirmed, only the organiser can change it.`}
          confirmLabel="Confirm pick"
          tone="success"
          onConfirm={() => {
            onPick(pending.id, ctx.pickNumber);
            setPending(null);
          }}
          onCancel={() => setPending(null)}
        />
      )}
    </main>
  );
}
