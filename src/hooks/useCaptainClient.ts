import { useCallback, useEffect, useRef, useState } from 'react';
import type { CaptainLink, CaptainSnapshot, RemoteMessage } from '@/types/remote';
import { randomCode } from '@/utils/remote';
import { openRemoteTransport, type RemoteTransport } from '@/utils/remoteTransport';

const HELLO_EVERY_MS = 8_000;
const LOST_AFTER_MS = 20_000;   // nothing heard from the organiser's screen for this long
const RETRY_AFTER_MS = 2_500;   // a pick request is sent once more…
const GIVE_UP_AFTER_MS = 7_000; // …and then reported as unanswered

/** connecting: nothing heard yet · live · lost: was live, now silent · rejected: the link's key was refused */
export type CaptainStatus = 'connecting' | 'live' | 'lost' | 'rejected';

export type PickAttempt =
  | { status: 'idle' }
  | { status: 'sending'; playerId: number }
  | { status: 'done'; playerId: number }
  | { status: 'failed'; playerId: number; error: string };

interface PendingPick {
  reqId: string;
  playerId: number;
  timers: number[];
}

/**
 * A captain device's side of the link: keeps the latest snapshot from the
 * organiser's screen, reports whether that screen is reachable, and sends pick
 * requests. It never changes the tournament itself — a pick only exists once the
 * organiser's screen has accepted it and sent the new state back.
 */
export function useCaptainClient(link: CaptainLink | null) {
  const [snapshot, setSnapshot] = useState<CaptainSnapshot | null>(null);
  const [status, setStatus] = useState<CaptainStatus>('connecting');
  const [attempt, setAttempt] = useState<PickAttempt>({ status: 'idle' });
  const transportRef = useRef<RemoteTransport | null>(null);
  const versionRef = useRef(0);
  const pendingRef = useRef<PendingPick | null>(null);

  const room = link?.room ?? null;
  const teamId = link?.teamId ?? 0;
  const key = link?.key ?? '';

  useEffect(() => {
    if (!room) return;
    let lastHeard = 0;
    let rejected = false;

    const settle = (next: PickAttempt) => {
      pendingRef.current?.timers.forEach((t) => window.clearTimeout(t));
      pendingRef.current = null;
      setAttempt(next);
    };

    const transport = openRemoteTransport({ room, keys: { [teamId]: key } }, (message) => {
      if (message.type === 'STATE') {
        lastHeard = Date.now();
        versionRef.current = message.snapshot.v;
        setSnapshot(message.snapshot);
        if (!rejected) setStatus('live');
        // The answer to a pick can get lost; the new state showing the player
        // in this team's squad is the same news.
        const pending = pendingRef.current;
        if (pending && message.snapshot.soldPlayers.some((p) => p.id === pending.playerId && p.teamId === teamId)) {
          settle({ status: 'done', playerId: pending.playerId });
        }
      } else if (message.type === 'WELCOME' && message.teamId === teamId) {
        rejected = !message.ok;
        if (rejected) { setStatus('rejected'); return; }
        lastHeard = Date.now();
        setStatus('live');
      } else if (message.type === 'RESULT' && message.teamId === teamId) {
        const pending = pendingRef.current;
        if (!pending || pending.reqId !== message.reqId) return;
        settle(message.ok
          ? { status: 'done', playerId: pending.playerId }
          : { status: 'failed', playerId: pending.playerId, error: message.error ?? 'The pick was not accepted.' });
      }
    });
    transportRef.current = transport;

    const hello = () => transport.send({ type: 'HELLO', room, teamId, key, v: versionRef.current });
    hello();
    const helloTimer = window.setInterval(hello, HELLO_EVERY_MS);
    const watchTimer = window.setInterval(() => {
      if (!rejected && Date.now() - lastHeard > LOST_AFTER_MS) setStatus((s) => (s === 'live' ? 'lost' : s));
    }, 2000);

    return () => {
      window.clearInterval(helloTimer);
      window.clearInterval(watchTimer);
      pendingRef.current?.timers.forEach((t) => window.clearTimeout(t));
      pendingRef.current = null;
      transport.close();
      transportRef.current = null;
    };
  }, [room, teamId, key]);

  /** Ask the organiser's screen to make this pick. `pickNumber` is the pick the captain was shown. */
  const sendPick = useCallback((playerId: number, pickNumber: number) => {
    const transport = transportRef.current;
    if (!transport || !room || pendingRef.current) return;
    const reqId = randomCode(12);
    const message: RemoteMessage = { type: 'PICK', room, teamId, key, reqId, playerId, pickNumber };
    const timers = [
      window.setTimeout(() => transport.send(message), RETRY_AFTER_MS),
      window.setTimeout(() => {
        pendingRef.current = null;
        setAttempt({ status: 'failed', playerId, error: 'No answer from the organiser’s screen. Check your connection and try again.' });
      }, GIVE_UP_AFTER_MS),
    ];
    pendingRef.current = { reqId, playerId, timers };
    setAttempt({ status: 'sending', playerId });
    transport.send(message);
  }, [room, teamId, key]);

  const clearAttempt = useCallback(() => setAttempt((a) => (a.status === 'sending' ? a : { status: 'idle' })), []);

  return { snapshot, status, attempt, sendPick, clearAttempt };
}
