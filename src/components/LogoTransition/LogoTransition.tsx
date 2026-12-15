import type { TournamentConfig } from '@/types';
import { Icon } from '@/components/Icon/Icon';
import { Loader } from '@/components/Loader/Loader';
import styles from './LogoTransition.module.css';

interface LogoTransitionProps {
  config: TournamentConfig;
}

/** The short pause between two projector scenes: the tournament mark inside
 *  the app's own loader. */
export function LogoTransition({ config }: LogoTransitionProps) {
  return (
    <div className={styles.container}>
      <div className={styles.halo} aria-hidden="true" />
      <Loader size="clamp(200px, 42vh, 420px)">
        {config.logoBase64 ? (
          <img src={config.logoBase64} alt={config.tournamentName} />
        ) : (
          <Icon name="trophy" strokeWidth={1.4} />
        )}
      </Loader>
    </div>
  );
}
