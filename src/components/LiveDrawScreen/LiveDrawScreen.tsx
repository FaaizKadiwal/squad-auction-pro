import type { Team, TournamentConfig } from '@/types';
import type { DraftState } from '@/types/draft';
import { getOpenRoundOrder, getOpenRounds } from '@/utils/draft';
import { teamLabel } from '@/utils/format';
import { Avatar } from '@/components/Avatar/Avatar';
import styles from './LiveDrawScreen.module.css';

interface LiveDrawScreenProps {
  draftState: DraftState;
  teams: Team[];
  config: TournamentConfig;
}

// The draft order lands first, quickly; then the open round, one team at a time
// from last place up, so who chooses first is the last thing the room learns.
const BASE_TOTAL = 1200;
const OPEN_FROM = 1900;
const OPEN_STEP = 650;
const OPEN_TOTAL = 6500; // a big field goes faster rather than longer

const FLUID_AVATAR: React.CSSProperties = {
  width: 'var(--av)', height: 'var(--av)', fontSize: 'calc(var(--av) * 0.36)',
};

interface OrderListProps {
  ids: number[];
  teams: Team[];
  /** When the team in this place (0-based) lands, in ms. */
  landsAt: (place: number) => number;
}

function OrderList({ ids, teams, landsAt }: OrderListProps) {
  const cols = ids.length > 8 ? 2 : 1;
  return (
    <ol
      className={styles.list}
      style={{ '--cols': cols, '--rows': Math.ceil(ids.length / cols) } as React.CSSProperties}
    >
      {ids.map((id, place) => {
        const team = teams.find((t) => t.id === id);
        if (!team) return null;
        return (
          <li
            key={id}
            className={styles.place}
            style={{ '--team': team.color, '--at': `${landsAt(place)}ms` } as React.CSSProperties}
          >
            <span className={styles.num}>{place + 1}</span>
            <span className={styles.team}>
              <Avatar src={team.logoBase64} name={teamLabel(team)} color={team.color} square style={FLUID_AVATAR} />
              <span className={styles.name}>{teamLabel(team)}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The draw, for the audience: the draft order and the open round's own order,
 * which one shuffle decides together. Key it by the seed, so a re-shuffle plays
 * again and nothing else does.
 */
export function LiveDrawScreen({ draftState, teams, config }: LiveDrawScreenProps) {
  const { baseOrder, seed } = draftState;
  const openRounds = getOpenRounds(config);
  const count = baseOrder.length;
  const step = Math.min(OPEN_STEP, OPEN_TOTAL / count);

  return (
    <div className={styles.screen}>
      <header className={styles.head}>
        <h1 className={styles.title}>The draw</h1>
        <p className={styles.seed}>Recorded as <b>{seed}</b>, so it can be checked afterwards</p>
      </header>

      <section className={styles.panel} aria-label="Draft order">
        <h2 className={styles.panelTitle}>Draft order</h2>
        <p className={styles.panelSub}>Who picks first in the tier rounds</p>
        <OrderList ids={baseOrder} teams={teams} landsAt={(p) => 300 + (p * BASE_TOTAL) / count} />
      </section>

      <section className={`${styles.panel} ${styles.open}`} aria-label="Open round order">
        <h2 className={styles.panelTitle}>Open round order</h2>
        <p className={styles.panelSub}>
          Who chooses first from the players left over
          {openRounds > 1 && ` — reverses in each of the ${openRounds} open rounds`}
        </p>
        <OrderList
          ids={getOpenRoundOrder(draftState)}
          teams={teams}
          landsAt={(p) => OPEN_FROM + (count - 1 - p) * step}
        />
      </section>
    </div>
  );
}
