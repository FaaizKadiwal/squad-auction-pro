import { useEffect, useRef, useState } from 'react';
import type { Team, Player, SoldPlayer, TournamentConfig, ToastType } from '@/types';
import type { DraftState } from '@/types/draft';
import type { RemoteSession, RemoteMessage } from '@/types/remote';
import { buildSnapshot, validateRemotePick } from '@/utils/remote';
import { openRemoteTransport, type RemoteTransport } from '@/utils/remoteTransport';
import { teamLabel } from '@/utils/format';

/** A captain's device counts as connected while it has said HELLO this recently. */
const SEEN_TTL_MS = 20_000;

interface CaptainHostInput {
  /** null = captain devices are off. */
  session: RemoteSession | null;
  config: TournamentConfig | null;
  teams: Team[];
  players: Player[];
  soldPlayers: SoldPlayer[];
  draftState: DraftState | null;
  /** The same handler the admin's own pick uses. */
  onPick: (player: Player, teamId: number, finalPrice: number) => void;
  onToast: (message: string, type: ToastType) => void;
}

/**
 * The organiser's side of captain devices: the referee. While a session is on
 * it sends every captain the current (image-free) state, answers their HELLOs,
 * and decides each pick request with `validateRemotePick` before applying it
 * through the admin's own pick handler — so a pick from a phone and a pick made
 * on this screen are the same thing.
 */
export function useCaptainHost(input: CaptainHostInput): { connectedTeamIds: number[] } {
  // The message handler outlives renders; it reads the latest state from here.
  const latest = useRef(input);
  latest.current = input;

  const transportRef = useRef<RemoteTransport | null>(null);
  const versionRef = useRef(0);
  const seenRef = useRef(new Map<number, number>());       // teamId → last HELLO (ms)
  const answeredRef = useRef(new Map<string, RemoteMessage>()); // reqId → accepted RESULT, for a retried request
  // The pick number just accepted. Two requests can arrive before React has
  // re-rendered with the first one applied; this stops the second being judged
  // against the old state.
  const acceptedPickRef = useRef(0);
  const [connectedTeamIds, setConnectedTeamIds] = useState<number[]>([]);

  const { session, config, teams, players, soldPlayers, draftState } = input;
  const room = session && config ? session.room : null;
  // Reopen the link when the set of keys changes (a team added or removed in Edit Config).
  const keysSignature = session ? Object.entries(session.keys).map(([id, key]) => `${id}:${key}`).join(',') : '';

  useEffect(() => {
    const seen = seenRef.current;
    const answered = answeredRef.current;
    if (!room) {
      setConnectedTeamIds([]);
      return;
    }

    const refreshConnected = () => {
      const now = Date.now();
      const ids = [...seen].filter(([, at]) => now - at < SEEN_TTL_MS).map(([id]) => id).sort((a, b) => a - b);
      setConnectedTeamIds((prev) => (prev.join() === ids.join() ? prev : ids));
    };

    const transport = openRemoteTransport({ room, keys: latest.current.session?.keys ?? {} }, (message) => {
      const now = latest.current;
      if (!now.session || !now.config) return;

      if (message.type === 'HELLO') {
        const ok = !!message.key && now.session.keys[message.teamId] === message.key;
        transport.send({ type: 'WELCOME', room, teamId: message.teamId, ok, v: versionRef.current });
        if (!ok) return;
        seen.set(message.teamId, Date.now());
        refreshConnected();
        // The device is behind (just opened, or it missed an update): send the state again.
        if (message.v !== versionRef.current) {
          transport.send({
            type: 'STATE', room,
            snapshot: buildSnapshot(versionRef.current, now.config, now.teams, now.players, now.soldPlayers, now.draftState),
          }, message.teamId);
        }
        return;
      }

      if (message.type === 'PICK') {
        // A retry of a request already accepted gets the same answer, not a second pick.
        const previous = answered.get(message.reqId);
        if (previous) { transport.send(previous); return; }

        let verdict = validateRemotePick(message, now.session, now.config, now.teams, now.players, now.soldPlayers, now.draftState);
        if (verdict.ok && acceptedPickRef.current === verdict.ctx.pickNumber) {
          verdict = { ok: false, error: 'That pick has already been made.' };
        }
        if (!verdict.ok) {
          transport.send({ type: 'RESULT', room, teamId: message.teamId, reqId: message.reqId, ok: false, error: verdict.error });
          return;
        }
        acceptedPickRef.current = verdict.ctx.pickNumber;
        now.onPick(verdict.player, message.teamId, 0);
        now.onToast(`${verdict.player.name} → ${teamLabel(verdict.team)} (Round ${verdict.ctx.round}) — picked on the captain's device`, 'ok');
        const result: RemoteMessage = { type: 'RESULT', room, teamId: message.teamId, reqId: message.reqId, ok: true };
        answered.set(message.reqId, result);
        transport.send(result);
      }
    });

    transportRef.current = transport;
    versionRef.current = Date.now(); // keeps rising across a reload of this screen
    const timer = window.setInterval(refreshConnected, 5000);
    return () => {
      window.clearInterval(timer);
      transport.close();
      transportRef.current = null;
      seen.clear();
      answered.clear();
    };
  }, [room, keysSignature]);

  // Push the state whenever it changes (and once when the session opens — this
  // effect runs right after the one above).
  useEffect(() => {
    const transport = transportRef.current;
    if (!room || !transport || !config) return;
    versionRef.current += 1;
    transport.send({ type: 'STATE', room, snapshot: buildSnapshot(versionRef.current, config, teams, players, soldPlayers, draftState) });
  }, [room, keysSignature, config, teams, players, soldPlayers, draftState]);

  // The pick count moved (a pick landed, or one was undone): the guard is spent.
  useEffect(() => {
    acceptedPickRef.current = 0;
  }, [soldPlayers.length]);

  return { connectedTeamIds };
}
