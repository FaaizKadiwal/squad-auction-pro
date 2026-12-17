import { memo } from 'react';
import type { Team, SoldPlayer, Category } from '@/types';
import type { BidIncrement } from '@/constants/auction';
import { getActiveIncrement } from '@/constants/auction';
import { getBidCap, getSquad, getCatCount, getCapStatus } from '@/utils/auction';
import { formatPts, teamLabel } from '@/utils/format';
import { readableOnDark } from '@/utils/color';
import { Avatar } from '@/components/Avatar/Avatar';
import { Icon } from '@/components/Icon/Icon';
import { useTournament } from '@/context/TournamentContext';
import styles from './BidTeamPanel.module.css';

interface BidTeamPanelProps {
  team: Team;
  soldPlayers: SoldPlayer[];
  currentBid: number;
  currentCategory: Category;
  leadingTeamId: number | null;
  onBid: (teamId: number, increment: BidIncrement) => void;
  onBasePick: (teamId: number) => void;
}

export const BidTeamPanel = memo(function BidTeamPanel({
  team, soldPlayers, currentBid, currentCategory, leadingTeamId, onBid, onBasePick,
}: BidTeamPanelProps) {
  const { config, squadSize } = useTournament();
  const squad      = getSquad(team.id, soldPlayers);
  const { cap }    = getBidCap(team.id, soldPlayers, config);
  const slotsLeft  = squadSize - squad.length;
  const isLeading  = team.id === leadingTeamId;

  const isFull    = squad.length >= squadSize;
  const catDef    = config.categories.find((c) => c.name === currentCategory);
  const catMax    = catDef?.max ?? 0;
  const isCatFull = catMax > 0 && getCatCount(team.id, currentCategory, soldPlayers) >= catMax;
  const isBlocked = isFull || isCatFull || cap <= 0;

  let blockReason = '';
  if (isFull) blockReason = 'SQUAD FULL';
  else if (isCatFull) blockReason = `${currentCategory} LIMIT`;
  else if (cap <= 0) blockReason = 'NO BUDGET';

  const activeInc = getActiveIncrement(currentBid);

  const capStatus = getCapStatus(cap, currentBid, activeInc, slotsLeft);
  const capClass = capStatus === 'danger' ? styles.capDanger
    : capStatus === 'warn' ? styles.capWarn
    : styles.capSafe;

  // Base-pick commits at the current (base) bid, so it must also be blocked when
  // the base already exceeds this team's cap — mirroring the "+inc" over-cap check.
  const basePickDisabled = isBlocked || leadingTeamId !== null || currentBid > cap;

  return (
    <div
      className={`${styles.panel} ${isLeading ? styles.panelLeading : ''} ${isBlocked ? styles.panelBlocked : ''}`}
      style={{ '--lead-color': team.color } as React.CSSProperties}
      aria-label={`${teamLabel(team)} bid panel`}
    >
      {/* Header */}
      <div className={styles.header}>
        <Avatar src={team.logoBase64} name={team.name} size={28} color={team.color} square />
        <div className={styles.nameBlock}>
          {isLeading && <div className={styles.leadTag} style={{ color: readableOnDark(team.color) }}><Icon name="trophy" size={10} /> Leading</div>}
          <div className={styles.teamName} style={{ color: readableOnDark(team.color) }}>
            {teamLabel(team)}
          </div>
        </div>
      </div>

      {/* Bid cap */}
      <div className={styles.capRow}>
        {isBlocked ? (
          <span style={{ color: 'var(--danger)', fontWeight: 700 }}>{blockReason}</span>
        ) : (
          <>
            <Icon name="lock" size={10} style={{ color: 'var(--muted)', marginRight: 2 }} />
            <span className={`${styles.capValue} ${capClass}`}>{formatPts(cap)}</span>
            <span style={{ color: 'var(--muted)', fontSize: 9 }}> pts · {slotsLeft}sl</span>
          </>
        )}
      </div>

      {/* Increment buttons */}
      <div className={styles.btnRow} role="group" aria-label={`Bid for ${teamLabel(team)}`}>
        <button
          className={`${styles.incBtn} ${styles.basePickBtn}`}
          disabled={basePickDisabled}
          onClick={() => onBasePick(team.id)}
          aria-label="Pick at base price"
          style={{
            borderColor: basePickDisabled ? 'var(--border)' : team.color,
            color:       basePickDisabled ? 'var(--muted)'  : team.color,
          }}
        >=</button>
        {(() => {
          const nextBid  = currentBid + activeInc;
          const overCap  = nextBid > cap;
          // The leader can't raise against itself — only a rival bid moves the price.
          const disabled = isBlocked || overCap || isLeading;
          return (
            <button
              className={styles.incBtn}
              disabled={disabled}
              onClick={() => onBid(team.id, activeInc)}
              aria-label={`+${activeInc} pts`}
              style={{
                borderColor: disabled ? 'var(--border)' : team.color,
                color:       disabled ? 'var(--muted)'  : team.color,
              }}
            >+{activeInc}</button>
          );
        })()}
      </div>
    </div>
  );
});
