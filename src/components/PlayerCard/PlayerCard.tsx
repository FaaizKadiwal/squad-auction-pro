import { getInitials } from '@/utils/image';
import styles from './PlayerCard.module.css';

export interface PlayerCardProps {
  name: string;
  /** Category label + colour; the chip is left out when no label is given. */
  category?: string;
  categoryColor?: string;
  photo: string | null;
  teamName: string;
  teamColor: string;
  teamLogo: string | null;
  /** The team's own card artwork. Without it the card is drawn from the team colour. */
  art?: string | null;
  /** Small line above the name, e.g. "Round 2 · Pick 9" or "500 pts". */
  meta?: string;
  /** Play the light sweep once. A parent delays it with `--sheen-delay`. */
  sheen?: boolean;
  className?: string;
}

/**
 * A team-branded player card: the team's artwork (or a generated one), the
 * player's photo, name and category. It fills the width it is given and every
 * measure inside is a share of that width, so the same card works as a small
 * preview in Setup and as the hero of the projector.
 */
export function PlayerCard({
  name, category, categoryColor, photo, teamName, teamColor, teamLogo, art = null, meta, sheen = false, className = '',
}: PlayerCardProps) {
  // resizeImage only writes a PNG for an image with transparency, so a PNG here
  // is a cut-out: it stands on the artwork instead of sitting in a frame.
  const cutout = !!photo && photo.startsWith('data:image/png');
  const vars = { '--team': teamColor, '--cat': categoryColor ?? teamColor } as React.CSSProperties;

  return (
    <div
      className={`${styles.card} ${className}`.trim()}
      style={vars}
      role="img"
      aria-label={`${name}, ${teamName}`}
      data-sheen={sheen || undefined}
    >
      <div className={styles.face}>
        <div className={styles.art} />
        {art && <img className={styles.artImg} src={art} alt="" />}

        {/* Initials stand in for a missing photo on the generated card only; a
            team's own artwork is the picture, so nothing covers it. */}
        {(photo || !art) && (
          <div className={styles.photo} data-kind={photo ? (cutout ? 'cutout' : 'framed') : 'empty'}>
            {photo ? <img src={photo} alt="" /> : <span className={styles.initials}>{getInitials(name)}</span>}
          </div>
        )}

        <div className={styles.scrim} />

        <div className={styles.top}>
          {teamLogo
            ? <img className={styles.logo} src={teamLogo} alt="" />
            : <span className={styles.logoFallback}>{getInitials(teamName)}</span>}
          {category && <span className={styles.cat}>{category}</span>}
        </div>

        <div className={styles.plate}>
          {meta && <span className={styles.meta}>{meta}</span>}
          <span className={styles.name} data-long={name.length > 16 || undefined}>{name}</span>
          <span className={styles.team}>{teamName}</span>
        </div>

        <div className={styles.frame} />
        <div className={styles.sheen} />
      </div>
    </div>
  );
}
