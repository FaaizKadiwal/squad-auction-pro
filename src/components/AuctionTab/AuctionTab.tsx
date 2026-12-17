import { useState, useMemo, useCallback } from 'react';
import type { Team, Player, SoldPlayer, Category, DemotionResult } from '@/types';
import type { BidIncrement } from '@/constants/auction';
import type { AuctionStage, BidLogEntry } from '@/types/live';
import type { BroadcastHandle } from '@/hooks/useBroadcast';
import { getCategoryStyle, getActiveIncrement, getTotalSlots, MAX_LOG_ENTRIES, LOW_BUDGET_THRESHOLD } from '@/constants/auction';
import {
  getBidCap, getSquad, getSpent, getCapStatus, getCategoryNeeds, getTotalSpent, countByCategory, validateBid,
  getStagePlayer, toBiddingPayload,
} from '@/utils/auction';
import { formatPts, formatPct, getBarColorToken, teamLabel } from '@/utils/format';
import { withAlpha, readableOnDark } from '@/utils/color';
import { useTournament } from '@/context/TournamentContext';
import { Avatar } from '@/components/Avatar/Avatar';
import { Icon } from '@/components/Icon/Icon';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import { CategoryPills } from '@/components/CategoryPills/CategoryPills';
import { BidTeamPanel } from './BidTeamPanel';
import styles from './AuctionTab.module.css';

// ─── Types ────────────────────────────────────────────────────────────────────

interface AuctionTabProps {
  teams: Team[];
  players: Player[];
  soldPlayers: SoldPlayer[];
  /** In-progress bidding — owned and persisted by App so it survives a tab switch or reload. */
  stage: AuctionStage | null;
  onStageChange: (stage: AuctionStage | null) => void;
  onSell: (player: Player, teamId: number, finalPrice: number) => void;
  onUnsold: (playerId: number) => DemotionResult;
  onUndoLastSale: () => SoldPlayer | null;
  onToast: (msg: string, type: 'ok' | 'warn') => void;
  broadcast?: BroadcastHandle;
}

/** A stage as bidding opens: at the base price, no leader, nothing to undo. */
function openingStage(player: Player): AuctionStage {
  return { playerId: player.id, currentBid: player.basePrice, leadingTeamId: null, log: [], history: [] };
}

// ─── AuctionTab ───────────────────────────────────────────────────────────────

export function AuctionTab({
  teams, players, soldPlayers, stage, onStageChange, onSell, onUnsold, onUndoLastSale, onToast, broadcast,
}: AuctionTabProps) {
  const { config, squadSize } = useTournament();

  const [filterCat,     setFilterCat]     = useState<Category | 'All'>('All');
  const [search,        setSearch]        = useState('');
  const [confirmingSale, setConfirmingSale] = useState(false);

  // The stage only counts while it still fits the pool (see getStagePlayer);
  // `live` is the stage narrowed to that case, and everything below reads it.
  // (App drops a stage that stops fitting; this keeps the render safe meanwhile.)
  const currentPlayer = useMemo(() => getStagePlayer(stage, players, teams), [stage, players, teams]);
  const live          = currentPlayer ? stage : null;
  const currentBid    = live?.currentBid ?? 0;
  const leadingTeamId = live?.leadingTeamId ?? null;
  const log           = live?.log ?? [];
  const canUndoBid    = (live?.history.length ?? 0) > 0;

  const pending       = useMemo(() => players.filter((p) => p.status === 'pending'), [players]);
  const displayPending = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pending.filter((p) =>
      (filterCat === 'All' || p.category === filterCat) &&
      (q === '' || p.name.toLowerCase().includes(q))
    );
  }, [pending, filterCat, search]);
  const catCounts   = useMemo(() => countByCategory(pending, config), [pending, config]);

  const totalSpent  = useMemo(() => getTotalSpent(soldPlayers), [soldPlayers]);
  const leadingTeam = useMemo(() => teams.find((t) => t.id === leadingTeamId) ?? null, [teams, leadingTeamId]);
  const unsold      = useMemo(() => players.filter((p) => p.status === 'unsold'), [players]);
  const totalSlots  = getTotalSlots(config);

  const startBidding = useCallback((player: Player) => {
    onStageChange(openingStage(player));
    broadcast?.broadcastBiddingStart(player, player.basePrice);
  }, [onStageChange, broadcast]);

  /** Make `teamId` the leader at `bid` — a raise, or a base pick when `bid` is the current bid. */
  const placeBid = useCallback((teamId: number, bid: number) => {
    if (!live || !currentPlayer) return;
    // A team never bids against itself (its panel buttons are disabled too).
    if (teamId === live.leadingTeamId) return;
    const team = teams.find((t) => t.id === teamId);
    if (!team) return;
    const result = validateBid(teamId, soldPlayers, currentPlayer.category, bid, config);
    if (!result.valid) {
      onToast(`${teamLabel(team)}: ${result.reason}`, 'warn');
      return;
    }
    const entry: BidLogEntry = { teamId, teamName: team.name, teamColor: team.color, bid };
    onStageChange({
      ...live,
      currentBid: bid,
      leadingTeamId: teamId,
      log: [entry, ...live.log.slice(0, MAX_LOG_ENTRIES - 1)],
      history: [...live.history, { bid: live.currentBid, teamId: live.leadingTeamId }],
    });
    broadcast?.broadcastBidUpdate(bid, teamId, entry);
  }, [live, currentPlayer, teams, soldPlayers, config, onToast, onStageChange, broadcast]);

  const handleBid = useCallback(
    (teamId: number, increment: BidIncrement) => placeBid(teamId, currentBid + increment),
    [placeBid, currentBid]
  );

  const handleBasePick = useCallback(
    (teamId: number) => placeBid(teamId, currentBid),
    [placeBid, currentBid]
  );

  const resetStage = useCallback(() => {
    onStageChange(null);
    broadcast?.broadcastBiddingCancel();
  }, [onStageChange, broadcast]);

  /**
   * The leading team, once its bid is re-checked against the squads as they
   * stand now. A bid outlives a visit to another tab, so a sale corrected in
   * Squads (or a budget edit) can leave a bid that was fine when placed no
   * longer affordable — that must not be sold as-is.
   */
  const getSaleTeam = useCallback((): Team | null => {
    if (!currentPlayer || !leadingTeamId) { onToast('No bid placed yet.', 'warn'); return null; }
    const team = teams.find((t) => t.id === leadingTeamId);
    if (!team) return null;
    const result = validateBid(leadingTeamId, soldPlayers, currentPlayer.category, currentBid, config);
    if (!result.valid) {
      onToast(`${teamLabel(team)} can no longer take this bid — ${result.reason} Undo the bid or restart.`, 'warn');
      return null;
    }
    return team;
  }, [currentPlayer, leadingTeamId, currentBid, teams, soldPlayers, config, onToast]);

  // SOLD button opens a confirmation guarding against selling to the wrong team.
  const requestSale = useCallback(() => {
    if (getSaleTeam()) setConfirmingSale(true);
  }, [getSaleTeam]);

  const confirmSale = useCallback(() => {
    const team = getSaleTeam();
    setConfirmingSale(false);
    if (!team || !currentPlayer || !leadingTeamId) return;
    onSell(currentPlayer, leadingTeamId, currentBid);

    // Broadcast SOLD before resetStage (which broadcasts CANCEL)
    const soldPayload = {
      player: currentPlayer,
      teamId: leadingTeamId,
      teamName: team.name,
      teamColor: team.color,
      teamLogoBase64: team.logoBase64,
      finalPrice: currentBid,
    };
    const updatedSold = [...soldPlayers, { ...currentPlayer, status: 'sold' as const, teamId: leadingTeamId, teamName: team.name, teamColor: team.color, finalPrice: currentBid }];
    const updatedPlayers = players.map((p) => p.id === currentPlayer.id ? { ...p, status: 'sold' as const } : p);
    broadcast?.broadcastSold(soldPayload, updatedSold, updatedPlayers);

    onToast(`${currentPlayer.name} SOLD to ${teamLabel(team)} for ${formatPts(currentBid)} pts!`, 'ok');
    // Clear the stage without broadcasting cancel (the sale broadcast takes priority)
    onStageChange(null);
  }, [getSaleTeam, currentPlayer, leadingTeamId, currentBid, soldPlayers, players, onSell, onToast, onStageChange, broadcast]);

  const markUnsold = useCallback(() => {
    if (!currentPlayer) return;
    const playerName = currentPlayer.name;
    const result = onUnsold(currentPlayer.id);
    if (result.demoted) {
      onToast(`${playerName} moved to ${result.newCategory} (Base: ${formatPts(result.newBasePrice!)} pts)`, 'warn');
    } else if (result.halvedInPlace) {
      onToast(`${playerName} base price halved to ${formatPts(result.newBasePrice!)} pts`, 'warn');
    } else {
      onToast(`${playerName} — UNSOLD`, 'warn');
    }
    // Broadcast unsold with locally computed updated players
    let updatedPlayers: Player[];
    if (result.demoted) {
      updatedPlayers = players.map((p) => p.id === currentPlayer.id ? { ...p, status: 'pending' as const, category: result.newCategory!, basePrice: result.newBasePrice! } : p);
    } else if (result.halvedInPlace) {
      updatedPlayers = players.map((p) => p.id === currentPlayer.id ? { ...p, status: 'pending' as const, basePrice: result.newBasePrice! } : p);
    } else {
      updatedPlayers = players.map((p) => p.id === currentPlayer.id ? { ...p, status: 'unsold' as const } : p);
    }
    broadcast?.broadcastUnsold(currentPlayer, result.demoted, result.newCategory, updatedPlayers, result.halvedInPlace);
    // Clear the stage without broadcasting cancel
    onStageChange(null);
  }, [currentPlayer, players, onUnsold, onToast, onStageChange, broadcast]);

  const undoLastBid = useCallback(() => {
    if (!live || !currentPlayer || live.history.length === 0) return;
    const prev = live.history[live.history.length - 1];
    const rolledBack: AuctionStage = {
      ...live,
      currentBid: prev.bid,
      leadingTeamId: prev.teamId,
      log: live.log.slice(1),
      history: live.history.slice(0, -1),
    };
    onStageChange(rolledBack);
    // Roll the live viewer back to the restored bid state (BID_UPDATE only adds).
    broadcast?.broadcastBiddingSync(toBiddingPayload(rolledBack, currentPlayer));
  }, [live, currentPlayer, onStageChange, broadcast]);

  const restartBidding = useCallback(() => {
    if (!currentPlayer) return;
    onStageChange(openingStage(currentPlayer));
    onToast(`Bidding restarted for ${currentPlayer.name}`, 'warn');
    // Reuse BIDDING_START to reset the viewer to base with an empty log; phase
    // stays BIDDING so no logo-transition sting re-fires.
    broadcast?.broadcastBiddingStart(currentPlayer, currentPlayer.basePrice);
  }, [currentPlayer, onStageChange, onToast, broadcast]);

  const handleUndoSale = useCallback(() => {
    const undone = onUndoLastSale();
    if (undone) {
      onToast(`Sale undone — ${undone.name} returned to pool`, 'warn');
      const updatedSold = soldPlayers.filter((s) => s.id !== undone.id);
      const updatedPlayers = players.map((p) => p.id === undone.id ? { ...p, status: 'pending' as const } : p);
      broadcast?.broadcastUndoSale(updatedSold, updatedPlayers);
    }
  }, [onUndoLastSale, onToast, soldPlayers, players, broadcast]);

  return (
    <main aria-label="Live auction">
      {/* Stats */}
      <div className={styles.statsBar} role="status" aria-live="polite">
        {config.categories.map((cat) => (
          <div key={cat.name} className={styles.statItem}>
            <span className={styles.statLabel} style={{ color: cat.color }}>{cat.name}</span>
            <span className={styles.statValue} style={{ color: cat.color }}>
              {catCounts[cat.name] ?? 0}
            </span>
          </div>
        ))}
        <div className={styles.statDivider} aria-hidden="true" />
        <div className={styles.statItem}>
          <span className={styles.statLabel}>Sold</span>
          <span className={styles.statValue} style={{ color: 'var(--success)' }}>{soldPlayers.length}/{totalSlots}</span>
        </div>
        <div className={styles.statDivider} aria-hidden="true" />
        <div className={styles.statItem}>
          <span className={styles.statLabel}>Pts Spent</span>
          <span className={styles.statValue} style={{ fontFamily: 'var(--font-mono)', fontSize: 14, color: 'var(--accent)' }}>
            {formatPts(totalSpent)}
          </span>
        </div>
      </div>

      <div className={styles.layout}>
        {/* ── LEFT ── */}
        <div>
          {/* Auction Stage */}
          <section className={styles.stage} aria-label="Auction stage" aria-live="assertive">
            <div className={styles.stageGlow} aria-hidden="true" />

            {!currentPlayer && (
              <div className={styles.stageContent} key="empty">
                <div className={styles.emptyStage}>
                  <div className={styles.emptyIcon} aria-hidden="true"><Icon name="crosshair" size={40} /></div>
                  <p className={styles.emptyTitle}>Select a player to open bidding</p>
                  <p style={{ fontSize: 13 }}>{pending.length} player{pending.length !== 1 ? 's' : ''} remaining</p>
                  {soldPlayers.length > 0 && (
                    <button className={styles.btnUndoSale} onClick={handleUndoSale}>
                      <Icon name="undo" size={13} /> Undo Last Sale ({soldPlayers[soldPlayers.length - 1].name})
                    </button>
                  )}
                  {broadcast && (
                    <div className={styles.liveControls}>
                      <span className={styles.liveControlLabel}>Live Viewer:</span>
                      <button className={styles.btnLiveSquads} onClick={() => broadcast.broadcastShowSquads()} aria-label="Show squads on live viewer">
                        <Icon name="users" size={13} /> Show Squads
                      </button>
                      <button className={styles.btnLiveIdle} onClick={() => broadcast.broadcastShowIdle()} aria-label="Show tournament logo on live viewer">
                        <Icon name="monitor" size={13} /> Show Logo
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

            {currentPlayer && (
              <div className={styles.stageContent} key={currentPlayer.id}>
                {/* Player photo */}
                {(() => {
                  const catStyle = getCategoryStyle(config, currentPlayer.category);
                  return (
                    <>
                      <Avatar
                        src={currentPlayer.photoBase64}
                        name={currentPlayer.name}
                        size={96}
                        color={catStyle.color}
                        style={{
                          margin: '0 auto 12px',
                          border: `3px solid ${catStyle.color}`,
                        }}
                      />
                      <div
                        className={styles.playerCatLabel}
                        style={{
                          color:      catStyle.color,
                          background: catStyle.bg,
                          border:     `1px solid ${withAlpha(catStyle.color, 0.25)}`,
                        }}
                      >
                        ◆ {currentPlayer.category.toUpperCase()} CATEGORY ◆
                      </div>

                      <h2 className={styles.playerName}>{currentPlayer.name}</h2>
                      {currentPlayer.description && (
                        <div className={styles.playerDescWrap} style={{ '--desc-color': catStyle.color } as React.CSSProperties}>
                          <span className={styles.playerDescQuote}>"</span>
                          <span className={styles.playerDescText}>{currentPlayer.description}</span>
                          <span className={styles.playerDescQuote}>"</span>
                        </div>
                      )}
                      <p className={styles.playerBase}>
                        Base Price: <span className={styles.playerBasePts}>{formatPts(currentPlayer.basePrice)} pts</span>
                      </p>
                    </>
                  );
                })()}

                {/* Current bid */}
                <div className={styles.bidDisplay}>
                  <div className={styles.bidLabel}>Current Bid</div>
                  <div key={currentBid} className={styles.bidAmount} style={{ color: readableOnDark(leadingTeam?.color) ?? 'var(--accent)' }}>
                    {formatPts(currentBid)} pts
                  </div>
                  <div key={leadingTeam?.id ?? 'none'} className={styles.bidLeader}>
                    {leadingTeam ? (
                      <>
                        <Avatar src={leadingTeam.logoBase64} name={leadingTeam.name} size={18} color={leadingTeam.color} square />
                        <span><Icon name="trophy" size={14} /> <strong>{teamLabel(leadingTeam)}</strong></span>
                      </>
                    ) : (
                      <span>No bids yet</span>
                    )}
                  </div>
                </div>

                {/* Per-team panels */}
                <div className={styles.bidTeamsGrid}>
                  {teams.map((team) => (
                    <BidTeamPanel
                      key={team.id}
                      team={team}
                      soldPlayers={soldPlayers}
                      currentBid={currentBid}
                      currentCategory={currentPlayer.category}
                      leadingTeamId={leadingTeamId}
                      onBid={handleBid}
                      onBasePick={handleBasePick}
                    />
                  ))}
                </div>

                <div className={styles.actionArea}>
                  <div className={styles.actionRow}>
                    <button className={styles.btnSold} onClick={requestSale} disabled={!leadingTeamId}>
                      <Icon name="gavel" size={14} /> SOLD{leadingTeam ? ` — ${teamLabel(leadingTeam)}` : ''}
                    </button>
                    <button className={styles.btnUnsold} onClick={markUnsold}><Icon name="x-circle" size={14} /> Unsold</button>
                  </div>
                  <div className={styles.actionRowSecondary}>
                    <button className={styles.btnUndo} onClick={undoLastBid} disabled={!canUndoBid}>
                      ↩ Undo Bid
                    </button>
                    <button className={styles.btnRestart} onClick={restartBidding}><Icon name="refresh" size={13} /> Restart</button>
                    <button className={styles.btnCancel} onClick={resetStage}>← Cancel</button>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Player pool */}
          <div className={styles.poolCard}>
            <div className={styles.poolHeader}>
              <div className={styles.poolTitle}>Player Pool</div>
              <div className={styles.filterRow} role="group" aria-label="Filter by category">
                {(['All', ...config.categories.map((c) => c.name)] as (Category | 'All')[]).map((cat) => {
                  const catStyle = cat === 'All' ? null : getCategoryStyle(config, cat);
                  return (
                    <button
                      key={cat}
                      className={styles.filterBtn}
                      onClick={() => setFilterCat(cat)}
                      aria-pressed={filterCat === cat}
                      style={{
                        background:  filterCat === cat ? 'var(--accent)' : 'var(--surface2)',
                        color:       filterCat === cat ? '#000' : catStyle?.color ?? 'var(--text)',
                        borderColor: filterCat === cat ? 'var(--accent)' : catStyle ? withAlpha(catStyle.color, 0.375) : 'var(--border)',
                      }}
                    >{cat}</button>
                  );
                })}
              </div>
            </div>

            <input
              className={styles.poolSearch}
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search players by name…"
              aria-label="Search players by name"
            />

            {displayPending.length === 0 ? (
              <p style={{ color: 'var(--muted)', textAlign: 'center', padding: '20px 0', fontSize: 13 }}>
                {search.trim() ? `No players match "${search.trim()}"` : 'No pending players in this filter'}
              </p>
            ) : (
              <table className={styles.poolTable} aria-label="Available players">
                <thead>
                  <tr>
                    <th scope="col">Player</th>
                    <th scope="col">Category</th>
                    <th scope="col">Base</th>
                    <th scope="col"><span className="sr-only">Action</span></th>
                  </tr>
                </thead>
                <tbody>
                  {displayPending.map((p) => {
                    const { color } = getCategoryStyle(config, p.category);
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className={styles.playerInfoCell}>
                            <Avatar src={p.photoBase64} name={p.name} size={32} color={color} />
                            <span style={{ fontWeight: 600 }}>{p.name}</span>
                          </div>
                        </td>
                        <td>
                          <span
                            className={styles.catBadgePill}
                            style={{ background: withAlpha(color, 0.125), color, border: `1px solid ${withAlpha(color, 0.25)}` }}
                          >{p.category}</span>
                        </td>
                        <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--accent)' }}>
                          {formatPts(p.basePrice)}
                        </td>
                        <td>
                          <button
                            className={styles.openBidBtn}
                            disabled={!!currentPlayer}
                            onClick={() => startBidding(p)}
                            aria-label={`Open bidding for ${p.name}`}
                          ><Icon name="crosshair" size={12} /> Bid</button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Log */}
          {log.length > 0 && (
            <div className={styles.logCard}>
              <div className={styles.poolTitle} style={{ fontSize: 15, marginBottom: 10 }}><Icon name="list" size={14} /> Bid Log</div>
              <div className={styles.logScroll} role="log" aria-live="polite">
                {log.map((e, i) => (
                  <div key={i} className={styles.logEntry}>
                    <span style={{ color: readableOnDark(e.teamColor), fontWeight: 700 }}>{teamLabel({ name: e.teamName, id: e.teamId })}</span>
                    <span style={{ color: 'var(--muted)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{currentPlayer?.name}</span>
                    <span style={{ color: 'var(--gold)', fontWeight: 700 }}>{formatPts(e.bid)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── RIGHT SIDEBAR ── */}
        <aside className={styles.sidebar} aria-label="Team budgets">
          <div className={styles.sidebarTitle}><Icon name="coins" size={14} /> Budgets &amp; Caps</div>

          {currentPlayer && (
            <div className={styles.capBanner} role="note">
              <Icon name="lock" size={12} /> Bid caps shown — teams must keep {config.minBidReserve} pts per remaining slot in reserve.
            </div>
          )}

          {teams.map((team) => {
            const squad      = getSquad(team.id, soldPlayers);
            const spent      = getSpent(team.id, soldPlayers);
            const remaining  = config.budget - spent;
            const used       = formatPct(spent, config.budget);
            const slotsLeft  = squadSize - squad.length;
            const isLeading  = team.id === leadingTeamId;
            const { cap, reserve, slotsAfterWin } = currentPlayer
              ? getBidCap(team.id, soldPlayers, config)
              : { cap: 0, reserve: 0, slotsAfterWin: 0 };

            const activeInc = currentPlayer ? getActiveIncrement(currentBid) : 0;
            const capStatus = currentPlayer ? getCapStatus(cap, currentBid, activeInc, slotsLeft) : 'safe';
            const capCls = !currentPlayer ? ''
              : capStatus === 'danger' ? styles.capDanger
              : capStatus === 'warn' ? styles.capWarn
              : styles.capSafe;

            return (
              <div
                key={team.id}
                className={`${styles.sbTeam} ${isLeading ? styles.sbTeamLeading : ''}`}
                style={{ borderLeftColor: isLeading ? team.color : 'var(--border)' }}
                aria-label={`${teamLabel(team)}: ${formatPts(remaining)} pts remaining`}
              >
                {/* Team header with logo */}
                <div className={styles.sbTeamHeader}>
                  <Avatar src={team.logoBase64} name={team.name} size={36} color={team.color} square />
                  <div className={styles.sbTeamInfo}>
                    {isLeading && <div className={styles.sbLeadTag} style={{ color: readableOnDark(team.color) }}><Icon name="trophy" size={11} /> Leader</div>}
                    <div className={styles.sbTeamName} style={{ color: readableOnDark(team.color) }}>
                      {teamLabel(team)}
                    </div>
                    {team.captain && (
                      <div className={styles.sbCaptain} style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Avatar src={team.captainBase64} name={team.captain} size={14} color={team.color} />
                        {team.captain}
                      </div>
                    )}
                  </div>
                </div>

                {/* Budget */}
                <div className={styles.sbBudgetRow}>
                  <div>
                    <div className={styles.sbPts} style={{ color: remaining < LOW_BUDGET_THRESHOLD ? 'var(--danger)' : 'var(--text)' }}>
                      {formatPts(remaining)} pts
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--muted)' }}>remaining</div>
                  </div>
                  <div className={styles.sbSlots}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, fontWeight: 700 }}>
                      {squad.length}/{squadSize}
                    </div>
                    <div>{slotsLeft} slot{slotsLeft !== 1 ? 's' : ''} left</div>
                  </div>
                </div>

                <div className={styles.progressWrap}>
                  <div
                    className={styles.progressBar}
                    style={{ width: `${used}%`, background: getBarColorToken(used) }}
                    role="progressbar"
                    aria-valuenow={used}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuetext={`${used}% of budget spent`}
                    aria-label={`${teamLabel(team)} budget usage`}
                  />
                </div>

                {currentPlayer && (
                  <>
                    <div className={styles.capDetailRow}>
                      <span className={styles.capDetailLabel}><Icon name="lock" size={11} /> Max Bid</span>
                      <span className={`${styles.capPill} ${capCls}`}>
                        {cap <= 0 ? 'CAPPED OUT' : `${formatPts(cap)} pts`}
                      </span>
                    </div>
                    {slotsAfterWin > 0 && cap > 0 && (
                      <p className={styles.reserveNote}>
                        Reserve: {formatPts(reserve)} for {slotsAfterWin} pick{slotsAfterWin !== 1 ? 's' : ''}
                      </p>
                    )}
                  </>
                )}

                <div className={styles.catBadges}>
                  <CategoryPills teamId={team.id} soldPlayers={soldPlayers} config={config} />
                </div>

                {(() => {
                  const needs = getCategoryNeeds(team.id, soldPlayers, config);
                  if (needs.length === 0) return null;
                  const totalNeed = needs.reduce((sum, n) => sum + n.need, 0);
                  const impossible = totalNeed > slotsLeft;
                  return (
                    <div className={`${styles.needsRow} ${impossible ? styles.needsImpossible : ''}`}>
                      <Icon name="alert-triangle" size={10} /> Needs {needs.map((n) => `${n.need}${n.category[0]}`).join(' ')}
                    </div>
                  );
                })()}
              </div>
            );
          })}

          {unsold.length > 0 && (
            <div className={styles.unsoldSection}>
              <p className={styles.unsoldTitle}>Unsold ({unsold.length})</p>
              {unsold.map((p) => (
                <span key={p.id} className={styles.unsoldChip}>
                  <span style={{ color: getCategoryStyle(config, p.category).color, fontSize: 10, fontWeight: 700 }}>
                    {p.category[0]}
                  </span>
                  {p.name}
                </span>
              ))}
            </div>
          )}
        </aside>
      </div>

      {confirmingSale && currentPlayer && leadingTeam && (
        <ConfirmDialog
          title="Confirm Sale"
          message={
            <>Sell <strong style={{ color: 'var(--text)' }}>{currentPlayer.name}</strong> to{' '}
            <strong style={{ color: readableOnDark(leadingTeam.color) }}>{teamLabel(leadingTeam)}</strong> for{' '}
            <strong style={{ color: 'var(--gold)' }}>{formatPts(currentBid)} pts</strong>?</>
          }
          confirmLabel="Confirm SOLD"
          tone="success"
          onConfirm={confirmSale}
          onCancel={() => setConfirmingSale(false)}
        />
      )}
    </main>
  );
}
