import { useState, useEffect, useRef } from 'react';
import { useLiveViewer } from '@/hooks/useLiveViewer';
import type { Team } from '@/types';
import type { ViewerPhase, SoldPayload } from '@/types/live';
import { TournamentProvider } from '@/context/TournamentContext';
import { ErrorBoundary } from '@/components/ErrorBoundary';
import { LiveIdleScreen } from '@/components/LiveIdleScreen/LiveIdleScreen';
import { LiveBiddingScreen } from '@/components/LiveBiddingScreen/LiveBiddingScreen';
import { LivePlayerReveal, type RevealTeam } from '@/components/LivePlayerReveal/LivePlayerReveal';
import { LiveUnsoldOverlay } from '@/components/LiveUnsoldOverlay/LiveUnsoldOverlay';
import { LiveSquadView } from '@/components/LiveSquadView/LiveSquadView';
import { LiveDraftScreen } from '@/components/LiveDraftScreen/LiveDraftScreen';
import { LiveDrawScreen } from '@/components/LiveDrawScreen/LiveDrawScreen';
import { LogoTransition } from '@/components/LogoTransition/LogoTransition';
import { Loader } from '@/components/Loader/Loader';
import { Icon } from '@/components/Icon/Icon';
import { getMode } from '@/constants/auction';
import { isDrawOnShow } from '@/utils/draft';
import styles from './LiveViewer.module.css';

// ─── Display phase includes LOGO_TRANSITION on top of data phases ───────────

type DisplayPhase = ViewerPhase | 'LOGO_TRANSITION';

// ─── Timing constants (ms) ──────────────────────────────────────────────────

const LOGO_DURATION  = 2000;
const SOLD_DISPLAY   = 10000;
const UNSOLD_DISPLAY = 5000;

// ─── Waiting Screen ─────────────────────────────────────────────────────────

function WaitingScreen() {
  return (
    <div className={styles.waiting} role="status">
      <Loader size="clamp(96px, 16vh, 180px)">
        <Icon name="trophy" strokeWidth={1.5} />
      </Loader>
      <h1 className={styles.waitingTitle}>Waiting to start</h1>
      <p className={styles.waitingSubtitle}>
        This screen follows the organiser's and will update by itself.
      </p>
    </div>
  );
}

/** The buying team as the reveal wants it: the live team (for its card artwork),
 *  or what the sale itself recorded if that team has since been removed. */
function soldTeam(sold: SoldPayload, teams: Team[]): RevealTeam {
  return teams.find((t) => t.id === sold.teamId)
    ?? { id: sold.teamId, name: sold.teamName, color: sold.teamColor, logoBase64: sold.teamLogoBase64 };
}

// ─── Live Viewer App (entry point for ?mode=live) ───────────────────────────

export function LiveViewerApp() {
  const state = useLiveViewer();
  const [displayPhase, setDisplayPhase] = useState<DisplayPhase>('IDLE');
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timer2Ref = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevDataPhase  = useRef<ViewerPhase>('IDLE');
  const soldCountRef   = useRef(state.soldPlayers.length);
  soldCountRef.current = state.soldPlayers.length;

  const clearTimers = () => {
    if (timerRef.current) { clearTimeout(timerRef.current); timerRef.current = null; }
    if (timer2Ref.current) { clearTimeout(timer2Ref.current); timer2Ref.current = null; }
  };

  // Orchestrate transitions when data phase changes
  useEffect(() => {
    const dataPhase = state.phase;
    const prev = prevDataPhase.current;
    prevDataPhase.current = dataPhase;

    // Same phase — no transition needed (e.g. BID_UPDATE within BIDDING)
    if (dataPhase === prev) return;

    clearTimers();

    // ── BIDDING_START: logo transition → bidding screen
    if (dataPhase === 'BIDDING') {
      setDisplayPhase('LOGO_TRANSITION');
      timerRef.current = setTimeout(() => setDisplayPhase('BIDDING'), LOGO_DURATION);
      return;
    }

    // ── SOLD: sold overlay → logo → squad view (or idle if no squads yet)
    if (dataPhase === 'SOLD') {
      setDisplayPhase('SOLD');
      timerRef.current = setTimeout(() => {
        const afterPhase = soldCountRef.current > 0 ? 'SQUAD_VIEW' : 'IDLE';
        setDisplayPhase('LOGO_TRANSITION');
        timer2Ref.current = setTimeout(() => setDisplayPhase(afterPhase), LOGO_DURATION);
      }, SOLD_DISPLAY);
      return;
    }

    // ── UNSOLD: unsold overlay → logo → idle (or squad view if squads exist)
    if (dataPhase === 'UNSOLD') {
      setDisplayPhase('UNSOLD');
      timerRef.current = setTimeout(() => {
        const afterPhase = soldCountRef.current > 0 ? 'SQUAD_VIEW' : 'IDLE';
        setDisplayPhase('LOGO_TRANSITION');
        timer2Ref.current = setTimeout(() => setDisplayPhase(afterPhase), LOGO_DURATION);
      }, UNSOLD_DISPLAY);
      return;
    }

    // ── All other phases: show directly
    setDisplayPhase(dataPhase);
  }, [state.phase, state.soldPlayers.length]);

  // Cleanup on unmount
  useEffect(() => () => clearTimers(), []);

  // The unsold message carries the player as they stood on the stage; the
  // base they return to the pool with is in the synced player list.
  const unsoldId = state.unsoldInfo?.player.id;
  const unsoldBase = state.players.find((p) => p.id === unsoldId)?.basePrice;

  // Before the first pick, the draft's scene is the draw that decides its order.
  const showDraw = state.config !== null && state.draftState !== null && isDrawOnShow(state.config, state.draftState);

  if (!state.connected || !state.config) {
    return (
      <div className={styles.liveRoot}>
        <div className={styles.backdrop} aria-hidden="true" />
        <WaitingScreen />
      </div>
    );
  }

  return (
    <TournamentProvider config={state.config}>
      <ErrorBoundary fallbackLabel="Live Viewer">
        <div className={styles.liveRoot}>
          <div className={styles.backdrop} aria-hidden="true" />

          {/* Header bar */}
          <header className={styles.header}>
            <div className={styles.headerLeft}>
              {state.config.logoBase64 && (
                <img
                  src={state.config.logoBase64}
                  alt={state.config.tournamentName}
                  className={styles.headerLogo}
                />
              )}
              <div className={styles.headerText}>
                <span className={styles.tournamentName}>{state.config.tournamentName}</span>
                <span className={styles.headerSub}>{getMode(state.config) === 'draft' ? 'Player draft' : 'Player auction'}</span>
              </div>
            </div>
            <div className={styles.liveBadge}>
              <span className={styles.liveDot} />
              LIVE
            </div>
          </header>

          {/* Phase content */}
          <div className={styles.phaseContainer}>
            {displayPhase === 'LOGO_TRANSITION' && (
              <div className={styles.phaseEnter} key="logo-transition">
                <LogoTransition config={state.config} />
              </div>
            )}

            {displayPhase === 'IDLE' && (
              <div className={styles.phaseEnter} key="idle">
                <LiveIdleScreen
                  config={state.config}
                  soldPlayers={state.soldPlayers}
                  teams={state.teams}
                />
              </div>
            )}

            {displayPhase === 'BIDDING' && state.bidding && (
              <div className={styles.phaseEnter} key="bidding">
                <LiveBiddingScreen
                  bidding={state.bidding}
                  teams={state.teams}
                  soldPlayers={state.soldPlayers}
                  config={state.config}
                />
              </div>
            )}

            {displayPhase === 'SOLD' && state.lastSold && (
              <div className={styles.phaseEnter} key="sold">
                <LivePlayerReveal
                  kind="sold"
                  player={state.lastSold.player}
                  team={soldTeam(state.lastSold, state.teams)}
                  price={state.lastSold.finalPrice}
                  config={state.config}
                />
              </div>
            )}

            {displayPhase === 'UNSOLD' && state.unsoldInfo && (
              <div className={styles.phaseEnter} key="unsold">
                <LiveUnsoldOverlay
                  player={state.unsoldInfo.player}
                  demoted={state.unsoldInfo.demoted}
                  newCategory={state.unsoldInfo.newCategory}
                  halvedInPlace={state.unsoldInfo.halvedInPlace}
                  newBasePrice={unsoldBase}
                  config={state.config}
                />
              </div>
            )}

            {displayPhase === 'SQUAD_VIEW' && (
              <div className={styles.phaseEnter} key="squads">
                <LiveSquadView
                  teams={state.teams}
                  soldPlayers={state.soldPlayers}
                  config={state.config}
                />
              </div>
            )}

            {displayPhase === 'DRAFT' && state.draftState && showDraw && (
              <div className={styles.phaseEnter} key={`draw-${state.draftState.seed}`}>
                <LiveDrawScreen draftState={state.draftState} teams={state.teams} config={state.config} />
              </div>
            )}

            {displayPhase === 'DRAFT' && state.draftState && !showDraw && (
              <div className={styles.phaseEnter} key="draft">
                <LiveDraftScreen
                  draftState={state.draftState}
                  teams={state.teams}
                  players={state.players}
                  soldPlayers={state.soldPlayers}
                  config={state.config}
                />
              </div>
            )}
          </div>
        </div>
      </ErrorBoundary>
    </TournamentProvider>
  );
}
