import { useId, useState } from 'react';
import type { Team, ToastType } from '@/types';
import type { RemoteSession } from '@/types/remote';
import { buildCaptainLink } from '@/utils/remote';
import { isOnlineLinkConfigured } from '@/utils/remoteTransport';
import { teamLabel } from '@/utils/format';
import { Icon } from '@/components/Icon/Icon';
import { ConfirmDialog } from '@/components/ConfirmDialog/ConfirmDialog';
import styles from './CaptainDevices.module.css';

interface CaptainDevicesProps {
  /** null = off. */
  session: RemoteSession | null;
  teams: Team[];
  connectedTeamIds: number[];
  onEnable: () => void;
  onDisable: () => void;
  onToast: (message: string, type: ToastType) => void;
}

/**
 * The organiser's switch for captain devices (Draft tab): turn it on, hand each
 * captain their team's link, and see who is connected. Turning it off kills
 * every link; the organiser can always make a pick on this screen regardless.
 */
export function CaptainDevices({ session, teams, connectedTeamIds, onEnable, onDisable, onToast }: CaptainDevicesProps) {
  const [open, setOpen] = useState(false);
  const [confirmingOff, setConfirmingOff] = useState(false);
  const panelId = useId();
  const online = isOnlineLinkConfigured();
  const onThisComputerOnly = ['localhost', '127.0.0.1'].includes(window.location.hostname);

  const linkFor = (teamId: number) =>
    session
      ? buildCaptainLink(`${window.location.origin}${window.location.pathname}`, { room: session.room, teamId, key: session.keys[teamId] ?? '' })
      : '';

  const copy = async (team: Team) => {
    try {
      await navigator.clipboard.writeText(linkFor(team.id));
      onToast(`Link for ${teamLabel(team)} copied.`, 'ok');
    } catch {
      onToast('Could not copy the link — use Open and copy it from the address bar.', 'warn');
    }
  };

  return (
    <section className={styles.bar} aria-label="Captain devices">
      <div className={styles.row}>
        <span className={styles.icon} aria-hidden="true"><Icon name="users" size={16} /></span>
        <div className={styles.text}>
          <span className={styles.title}>Captain devices</span>
          <span className={styles.sub} role="status">
            {session
              ? `On · ${connectedTeamIds.length} of ${teams.length} connected`
              : 'Off — turn on to let each captain make their own picks from their own screen.'}
          </span>
        </div>
        {session ? (
          <>
            <button className={styles.btn} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={open ? panelId : undefined}>
              {open ? 'Hide links' : 'Show links'}
            </button>
            <button className={styles.btnDanger} onClick={() => setConfirmingOff(true)}>Turn off</button>
          </>
        ) : (
          <button className={styles.btnPrimary} onClick={() => { onEnable(); setOpen(true); }}>Turn on</button>
        )}
      </div>

      {session && open && (
        <div id={panelId} className={styles.panel}>
          <p className={styles.note}>
            Each captain opens their own team's link. The link is that team's key, so send it only to that captain.{' '}
            {!online
              ? 'The online connection is not set up, so a link opens only in this browser on this computer.'
              : onThisComputerOnly
                ? 'This page is running on this computer only, so these links will not open on a phone — open the hosted address and make the links there.'
                : 'Links open on any phone or computer with internet.'}
          </p>
          <ul className={styles.list}>
            {teams.map((team) => {
              const connected = connectedTeamIds.includes(team.id);
              return (
                <li key={team.id} className={styles.item} style={{ '--team-color': team.color } as React.CSSProperties}>
                  <span className={styles.dot} data-on={connected} aria-hidden="true" />
                  <div className={styles.itemText}>
                    <span className={styles.itemName}>{teamLabel(team)}</span>
                    <span className={styles.itemSub}>{team.captain || 'Captain not set'} · {connected ? 'Connected' : 'Not connected'}</span>
                  </div>
                  <button className={styles.btn} onClick={() => void copy(team)} aria-label={`Copy the link for ${teamLabel(team)}`}>
                    Copy link
                  </button>
                  <button
                    className={styles.btn}
                    onClick={() => window.open(linkFor(team.id), `cap_captain_${team.id}`)}
                    aria-label={`Open the captain screen for ${teamLabel(team)}`}
                  >
                    Open
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {confirmingOff && (
        <ConfirmDialog
          title="Turn off captain devices?"
          message="Every captain's link stops working straight away. Turning it on again makes new links."
          confirmLabel="Turn off"
          tone="danger"
          onConfirm={() => {
            setConfirmingOff(false);
            setOpen(false);
            onDisable();
          }}
          onCancel={() => setConfirmingOff(false)}
        />
      )}
    </section>
  );
}
