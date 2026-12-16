import type { SupabaseClient } from '@supabase/supabase-js';
import type { RemoteMessage } from '@/types/remote';
import { REMOTE_CHANNEL_NAME } from '@/constants/auction';

/**
 * Carries captain-device messages between the organiser's screen and the
 * captains' devices. `useCaptainHost` and `useCaptainClient` talk to this
 * interface only — this file is the one place that knows how messages travel.
 *
 * Two ways, chosen by configuration:
 * - **Online** (Supabase Realtime Broadcast) when `VITE_SUPABASE_URL` and
 *   `VITE_SUPABASE_ANON_KEY` are set: works between any devices on the internet.
 *   Supabase only relays messages — nothing is stored there, no tables are used.
 * - **Local** (`BroadcastChannel`) otherwise: other tabs of the same browser on
 *   the same computer only. Good for trying the feature out.
 */
export interface RemoteTransport {
  /**
   * A message goes to the team it names. A `STATE` names none: it goes to every
   * team this screen has a line to, or to `onlyTeamId` alone.
   */
  send(message: RemoteMessage, onlyTeamId?: number): void;
  close(): void;
}

/** Where a screen listens and speaks. */
export interface RemoteAddress {
  room: string;
  /**
   * teamId → key: the private lines this screen uses — every team's for the
   * organiser, just its own for a captain. Everything travels on a line named
   * after the team's key, the tournament state included. There is no line the
   * whole room shares: every captain knows the room code, so on a shared line
   * one captain could pose as the organiser to the others.
   */
  keys: Record<number, string>;
}

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** True when the build carries the two values that switch the online link on. */
export function isOnlineLinkConfigured(): boolean {
  return !!SUPABASE_URL && !!SUPABASE_KEY;
}

export function openRemoteTransport(address: RemoteAddress, onMessage: (message: RemoteMessage) => void): RemoteTransport {
  const deliver = (data: unknown) => {
    const message = data as RemoteMessage | null;
    if (message && typeof message === 'object' && message.room === address.room) onMessage(message);
  };
  return isOnlineLinkConfigured() ? openOnline(address, deliver) : openLocal(deliver);
}

// ─── Local: same browser only ─────────────────────────────────────────────────

function openLocal(deliver: (data: unknown) => void): RemoteTransport {
  const channel = new BroadcastChannel(REMOTE_CHANNEL_NAME);
  let open = true;
  channel.onmessage = (event: MessageEvent<unknown>) => deliver(event.data);
  return {
    // Guarded: a late timer must not post on a channel that has been closed.
    send: (message) => { if (open) channel.postMessage(message); },
    close: () => { open = false; channel.close(); },
  };
}

// ─── Online: Supabase Realtime Broadcast ──────────────────────────────────────

const BROADCAST_EVENT = 'message';
/** Messages held while a line is (re)connecting; the oldest are dropped past this. */
const MAX_WAITING = 12;

// One client per page, loaded on first use — the library stays out of the
// bundle for anyone who never turns captain devices on.
let clientPromise: Promise<SupabaseClient> | null = null;
function getClient(): Promise<SupabaseClient> {
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) =>
    // No sign-in is used: don't keep or refresh a session.
    createClient(SUPABASE_URL ?? '', SUPABASE_KEY ?? '', { auth: { persistSession: false, autoRefreshToken: false } })
  );
  return clientPromise;
}

interface Line {
  send(message: RemoteMessage): void;
  close(): void;
}

/** One Realtime channel. Messages sent before it is joined (or while it reconnects) wait and go out when it is. */
function openLine(client: SupabaseClient, name: string, deliver: (data: unknown) => void): Line {
  const waiting: RemoteMessage[] = [];
  let ready = false;
  const channel = client.channel(name, { config: { broadcast: { self: false } } });
  const push = (message: RemoteMessage) => void channel.send({ type: 'broadcast', event: BROADCAST_EVENT, payload: message });

  channel
    .on('broadcast', { event: BROADCAST_EVENT }, ({ payload }) => deliver(payload))
    .subscribe((status) => {
      ready = status === 'SUBSCRIBED';
      if (ready) waiting.splice(0).forEach(push);
    });

  return {
    send: (message) => {
      if (ready) { push(message); return; }
      waiting.push(message);
      if (waiting.length > MAX_WAITING) waiting.shift();
    },
    close: () => void client.removeChannel(channel),
  };
}

function openOnline(address: RemoteAddress, deliver: (data: unknown) => void): RemoteTransport {
  const early: [RemoteMessage, number?][] = []; // sent before the library has loaded
  let closed = false;
  let opened = false;
  const teamLines = new Map<number, Line>();

  const route = (message: RemoteMessage, onlyTeamId?: number) => {
    const teamId = message.type === 'STATE' ? onlyTeamId : message.teamId;
    if (teamId === undefined) teamLines.forEach((line) => line.send(message));
    else teamLines.get(teamId)?.send(message);
  };

  // A team's line speaks for that team only. Without this, a captain could name
  // another team on their own line and have the answer sent to that team.
  const deliverFrom = (teamId: number) => (data: unknown) => {
    const message = data as RemoteMessage | null;
    if (message && typeof message === 'object' && 'teamId' in message && message.teamId !== teamId) return;
    deliver(data);
  };

  void getClient().then((client) => {
    if (closed) return;
    for (const [id, key] of Object.entries(address.keys)) {
      const teamId = Number(id);
      if (key) teamLines.set(teamId, openLine(client, `sap-${address.room}-${key}`, deliverFrom(teamId)));
    }
    opened = true;
    early.splice(0).forEach(([message, onlyTeamId]) => route(message, onlyTeamId));
  }).catch((error: unknown) => {
    console.error('[captain devices] could not open the online link', error);
  });

  return {
    send: (message, onlyTeamId) => {
      if (closed) return;
      if (opened) route(message, onlyTeamId);
      else if (early.length < MAX_WAITING) early.push([message, onlyTeamId]);
    },
    close: () => {
      closed = true;
      teamLines.forEach((line) => line.close());
      teamLines.clear();
    },
  };
}
