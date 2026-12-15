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
  send(message: RemoteMessage): void;
  close(): void;
}

/** Where a screen listens and speaks. */
export interface RemoteAddress {
  room: string;
  /**
   * teamId → key: the private lines this screen uses — every team's for the
   * organiser, just its own for a captain. A team's requests and their answers
   * travel on a line named after its key, so no other captain's device ever
   * sees that key; only the (public) tournament state goes to the whole room.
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
  const early: RemoteMessage[] = []; // sent before the library has loaded
  let closed = false;
  let roomLine: Line | null = null;
  const teamLines = new Map<number, Line>();

  // The whole room hears the tournament state; everything else is between the
  // organiser and one team, on that team's private line.
  const route = (message: RemoteMessage) => {
    const line = message.type === 'STATE' ? roomLine : teamLines.get(message.teamId);
    line?.send(message);
  };

  void getClient().then((client) => {
    if (closed) return;
    roomLine = openLine(client, `sap-${address.room}`, deliver);
    for (const [teamId, key] of Object.entries(address.keys)) {
      if (key) teamLines.set(Number(teamId), openLine(client, `sap-${address.room}-${key}`, deliver));
    }
    early.splice(0).forEach(route);
  }).catch((error: unknown) => {
    console.error('[captain devices] could not open the online link', error);
  });

  return {
    send: (message) => {
      if (closed) return;
      if (roomLine) route(message);
      else if (early.length < MAX_WAITING) early.push(message);
    },
    close: () => {
      closed = true;
      roomLine?.close();
      teamLines.forEach((line) => line.close());
      teamLines.clear();
      roomLine = null;
    },
  };
}
