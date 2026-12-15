import type { TournamentConfig, Player } from '@/types';
import { getCategoryStyle } from '@/constants/auction';
import { formatPts, teamLabel } from '@/utils/format';
import { getInitials } from '@/utils/image';
import { withAlpha } from '@/utils/color';
import { useCountUp } from '@/hooks/useCountUp';
import { PlayerCard } from '@/components/PlayerCard/PlayerCard';
import styles from './LivePlayerReveal.module.css';

/** The team a player has just joined — a `Team`, or what a sale payload carries. */
export interface RevealTeam {
  id: number;
  name: string;
  color: string;
  logoBase64: string | null;
  cardBase64?: string | null;
  captain?: string;
}

interface LivePlayerRevealProps {
  /** `pick` = a draft pick (round + pick number); `sold` = an auction sale (price). */
  kind: 'pick' | 'sold';
  player: Player;
  team: RevealTeam;
  config: TournamentConfig;
  round?: number;
  pickNumber?: number;
  totalPicks?: number;
  price?: number;
}

// When the card has turned to its front, in ms — the moment the name lands.
// A pick holds on the card's back first; a sale has no secret left to keep.
const FRONT_AT = { pick: 1500, sold: 950 } as const;

// Fixed burst around the SOLD stamp (angle in degrees, distance in vw).
const SPARKS = [
  [-150, 9], [-118, 11], [-82, 8], [-48, 10], [-15, 12], [22, 9], [58, 11], [96, 8], [132, 10], [168, 12],
] as const;

/**
 * The projector's "player joins a team" moment, shared by the draft (a pick)
 * and the auction (a sale): the team's card turns over to show the player,
 * while the line beside it names who picked, or what they paid.
 */
export function LivePlayerReveal({
  kind, player, team, config, round, pickNumber, totalPicks, price = 0,
}: LivePlayerRevealProps) {
  const cat = getCategoryStyle(config, player.category);
  const name = teamLabel(team);
  const shownPrice = useCountUp(price, FRONT_AT.sold + 350);
  const meta = kind === 'pick'
    ? `Round ${round} · Pick ${pickNumber}`
    : `${formatPts(price)} pts`;

  return (
    <div
      className={styles.reveal}
      data-kind={kind}
      style={{ '--team': team.color, '--front-at': `${FRONT_AT[kind]}ms` } as React.CSSProperties}
    >
      <div className={styles.slab} aria-hidden="true" />
      <div className={styles.glow} aria-hidden="true" />

      {/* ── The card: lands on its back, then turns over ─────────────────── */}
      <div className={styles.cardCol}>
        <div className={styles.cardEnter}>
          <div className={styles.flip}>
            <div className={styles.back} aria-hidden="true">
              {team.logoBase64
                ? <img src={team.logoBase64} alt="" />
                : <span>{getInitials(name)}</span>}
            </div>
            <div className={styles.front}>
              <PlayerCard
                name={player.name}
                category={player.category}
                categoryColor={cat.color}
                photo={player.photoBase64}
                teamName={name}
                teamColor={team.color}
                teamLogo={team.logoBase64}
                art={team.cardBase64}
                meta={meta}
                sheen
              />
            </div>
          </div>
        </div>
      </div>

      {/* ── The announcement ─────────────────────────────────────────────── */}
      <div className={styles.info}>
        {kind === 'sold' ? (
          <div className={styles.stampArea}>
            {SPARKS.map(([angle, dist], i) => (
              <span
                key={i}
                className={styles.spark}
                style={{ '--angle': `${angle}deg`, '--dist': `${dist}vw`, '--i': i } as React.CSSProperties}
              />
            ))}
            <span className={styles.stamp}>SOLD</span>
          </div>
        ) : (
          <span className={`${styles.eyebrow} ${styles.early}`} style={{ '--i': 0 } as React.CSSProperties}>
            With pick {pickNumber}{totalPicks ? ` of ${totalPicks}` : ''} · Round {round}
          </span>
        )}

        <span className={`${styles.teamLine} ${styles.early}`} style={{ '--i': 1 } as React.CSSProperties}>
          {kind === 'sold' ? `To ${name}` : `${name} select`}
        </span>

        <h1 className={styles.playerName} data-long={player.name.length > 14 || undefined}>
          <span>{player.name}</span>
        </h1>

        <div className={`${styles.tags} ${styles.late}`} style={{ '--i': 1 } as React.CSSProperties}>
          <span
            className={styles.catChip}
            style={{ color: cat.color, background: cat.bg, borderColor: withAlpha(cat.color, 0.4) }}
          >
            {player.category}
          </span>
          {player.description && <span className={styles.desc}>{player.description}</span>}
        </div>

        <div className={styles.rule} />

        {kind === 'sold' ? (
          <div className={`${styles.price} ${styles.late}`} style={{ '--i': 3 } as React.CSSProperties}>
            <span className={styles.priceLabel}>Final price</span>
            <span className={styles.priceValue}>{formatPts(shownPrice)}<small>PTS</small></span>
          </div>
        ) : team.captain ? (
          <div className={`${styles.captain} ${styles.late}`} style={{ '--i': 3 } as React.CSSProperties}>
            <span className={styles.captainLabel}>Captain</span>
            <span className={styles.captainName}>{team.captain}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}
