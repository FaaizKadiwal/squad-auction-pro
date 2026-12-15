import { useMemo, memo } from 'react';
import type { TournamentConfig, Team, SoldPlayer } from '@/types';
import { getCategoryStyle, getSquadSize, getMode } from '@/constants/auction';
import { getSquad, getSpent } from '@/utils/auction';
import { formatPts, teamLabel } from '@/utils/format';
import { Avatar } from '@/components/Avatar/Avatar';
import { CategoryPills } from '@/components/CategoryPills/CategoryPills';
import styles from './LiveSquadView.module.css';

interface LiveSquadViewProps {
  teams: Team[];
  soldPlayers: SoldPlayer[];
  config: TournamentConfig;
}

// Avatars take their size from `--av`, so they scale with the projector.
const FLUID_AVATAR: React.CSSProperties = {
  width: 'var(--av)', height: 'var(--av)', fontSize: 'calc(var(--av) * 0.36)',
};

/**
 * Every squad on one screen. The grid is sized to the screen, not to its
 * content: the teams are split over as few rows as read well at a distance, and
 * each card shows every squad slot — filled or still open — so the cards stay
 * the same shape from the first pick to the last.
 */
export function LiveSquadView({ teams, soldPlayers, config }: LiveSquadViewProps) {
  const squadSize = getSquadSize(config);
  const rows = teams.length <= 4 ? 1 : teams.length <= 10 ? 2 : 3;
  const cols = Math.max(1, Math.ceil(teams.length / rows));

  return (
    <div className={styles.container} style={{ '--cols': cols, '--rows': rows } as React.CSSProperties}>
      <h2 className={styles.title}>Squads</h2>
      <div className={styles.grid} data-single={rows === 1 || undefined}>
        {teams.map((team, i) => (
          <TeamCard key={team.id} team={team} index={i} soldPlayers={soldPlayers} config={config} squadSize={squadSize} />
        ))}
      </div>
    </div>
  );
}

// ─── Team Card ──────────────────────────────────────────────────────────────

interface TeamCardProps {
  team: Team;
  index: number;
  soldPlayers: SoldPlayer[];
  config: TournamentConfig;
  squadSize: number;
}

const TeamCard = memo(function TeamCard({ team, index, soldPlayers, config, squadSize }: TeamCardProps) {
  const isDraft = getMode(config) === 'draft';
  const squad = useMemo(() => getSquad(team.id, soldPlayers), [team.id, soldPlayers]);
  const spent = useMemo(() => getSpent(team.id, soldPlayers), [team.id, soldPlayers]);
  const remaining = config.budget - spent;
  const isFull = squad.length >= squadSize;
  const slots = Math.max(squadSize, squad.length);

  return (
    <article
      className={styles.card}
      style={{ '--team': team.color, '--slots': slots, '--i': index } as React.CSSProperties}
      aria-label={teamLabel(team)}
    >
      <header className={styles.cardHeader}>
        <Avatar src={team.logoBase64} name={team.name} color={team.color} square style={FLUID_AVATAR} />
        <div className={styles.headerInfo}>
          <span className={styles.teamName}>{teamLabel(team)}</span>
          {team.captain && <span className={styles.captain}>Captain · {team.captain}</span>}
        </div>
        <span className={`${styles.sizeBadge} ${isFull ? styles.sizeFull : ''}`}>
          {squad.length}/{squadSize}
        </span>
      </header>

      <ol className={styles.playerList}>
        {Array.from({ length: slots }, (_, i) => {
          const p = squad[i];
          return p ? (
            <li key={p.id} className={styles.playerRow}>
              <span className={styles.slotNum}>{i + 1}</span>
              <span className={styles.catDot} style={{ background: getCategoryStyle(config, p.category).color }} />
              <span className={styles.pName}>{p.name}</span>
              {!isDraft && <span className={styles.pPrice}>{formatPts(p.finalPrice)}</span>}
            </li>
          ) : (
            <li key={`open-${i}`} className={`${styles.playerRow} ${styles.openRow}`} aria-label="Open slot">
              <span className={styles.slotNum}>{i + 1}</span>
              <span className={styles.openLine} />
            </li>
          );
        })}
      </ol>

      <footer className={styles.cardFooter}>
        {!isDraft && (
          <div className={styles.footerStat}>
            <span className={styles.footerLabel}>Spent</span>
            <span className={styles.footerValue}>{formatPts(spent)}</span>
          </div>
        )}
        {!isDraft && (
          <div className={styles.footerStat}>
            <span className={styles.footerLabel}>Left</span>
            <span className={`${styles.footerValue} ${styles.footerLeft}`}>{formatPts(remaining)}</span>
          </div>
        )}
        <div className={styles.catPills}>
          <CategoryPills teamId={team.id} soldPlayers={soldPlayers} config={config} />
        </div>
      </footer>
    </article>
  );
});
