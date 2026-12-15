import type { Player, TournamentConfig } from '@/types';
import { getCategoryStyle } from '@/constants/auction';
import { formatPts } from '@/utils/format';
import { getInitials } from '@/utils/image';
import { withAlpha } from '@/utils/color';
import { Icon } from '@/components/Icon/Icon';
import styles from './LiveUnsoldOverlay.module.css';

interface LiveUnsoldOverlayProps {
  /** The player as they stood on the stage (category and base before any change). */
  player: Player;
  demoted: boolean;
  newCategory?: string;
  halvedInPlace?: boolean;
  /** The base price the player returns to the pool with, when it changed. */
  newBasePrice?: number;
  config: TournamentConfig;
}

function chipStyle(cat: { color: string; bg: string }): React.CSSProperties {
  return { color: cat.color, background: cat.bg, borderColor: withAlpha(cat.color, 0.4) };
}

/**
 * The projector's "nobody bid" moment. It is laid out like the sale reveal
 * (portrait on the left, announcement on the right) so the two outcomes of a
 * lot read as one family; here the portrait has no team, so it drains of colour.
 */
export function LiveUnsoldOverlay({
  player, demoted, newCategory, halvedInPlace, newBasePrice, config,
}: LiveUnsoldOverlayProps) {
  const cat = getCategoryStyle(config, player.category);
  const moved = demoted && newCategory ? getCategoryStyle(config, newCategory) : null;
  const returns = Boolean(moved) || Boolean(halvedInPlace);
  const outcome = moved ? `Moves to ${newCategory}` : halvedInPlace ? 'Base price halved' : 'No bids';
  const baseChanged = newBasePrice !== undefined && newBasePrice !== player.basePrice;

  return (
    <div className={styles.scene} data-tone={returns ? 'returns' : 'unsold'}>
      <div className={styles.slab} aria-hidden="true" />

      <div className={styles.portraitCol}>
        <div className={styles.portrait}>
          {player.photoBase64
            ? <img src={player.photoBase64} alt="" />
            : <span className={styles.initials} aria-hidden="true">{getInitials(player.name)}</span>}
        </div>
      </div>

      <div className={styles.info}>
        <span className={styles.stamp}>UNSOLD</span>

        <h1 className={styles.playerName} data-long={player.name.length > 14 || undefined}>
          <span>{player.name}</span>
        </h1>

        <div className={`${styles.tags} ${styles.late}`} style={{ '--i': 0 } as React.CSSProperties}>
          <span className={styles.catChip} style={chipStyle(cat)}>{player.category}</span>
          {moved && (
            <>
              <span className={styles.arrow} aria-hidden="true"><Icon name="arrow-down" /></span>
              <span className={styles.catChip} style={chipStyle(moved)}>{newCategory}</span>
            </>
          )}
        </div>

        <div className={styles.rule} />

        <div className={`${styles.outcome} ${styles.late}`} style={{ '--i': 2 } as React.CSSProperties}>
          <span className={styles.outcomeLine}>{outcome}</span>
          <span className={styles.base}>
            Base{' '}
            {baseChanged && <s>{formatPts(player.basePrice)}</s>}
            <b>{formatPts(baseChanged ? newBasePrice! : player.basePrice)}</b> pts
            {returns && <em>Back in the pool</em>}
          </span>
        </div>
      </div>
    </div>
  );
}
