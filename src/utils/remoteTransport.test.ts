import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RemoteMessage, CaptainSnapshot } from '@/types/remote';

// The online link against a stand-in relay: every client that joins a channel
// name hears what the others send on it, as Supabase Realtime Broadcast does.
type Listener = (event: { payload: unknown }) => void;
const relay = vi.hoisted(() => ({ channels: new Map<string, Set<unknown>>() }));

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    channel: (name: string) => {
      const members = (relay.channels.get(name) ?? new Set()) as Set<{ hear: Listener }>;
      relay.channels.set(name, members);
      const channel = {
        hear: (() => undefined) as Listener,
        on: (_type: string, _filter: unknown, listener: Listener) => { channel.hear = listener; return channel; },
        subscribe: (onStatus: (status: string) => void) => { members.add(channel); onStatus('SUBSCRIBED'); return channel; },
        send: ({ payload }: { payload: unknown }) => {
          members.forEach((m) => { if (m !== channel) m.hear({ payload }); });
          return Promise.resolve('ok');
        },
        leave: () => members.delete(channel),
      };
      return channel;
    },
    removeChannel: (channel: { leave: () => void }) => channel.leave(),
  }),
}));

const ROOM = 'room';
const KEYS = { 1: 'key-one', 2: 'key-two' };
const state = (v: number): RemoteMessage => ({ type: 'STATE', room: ROOM, snapshot: { v } as CaptainSnapshot });

/** The organiser and both captains, each with a log of what reached them. */
async function openRoom() {
  const { openRemoteTransport } = await import('@/utils/remoteTransport');
  const heard = { host: [] as RemoteMessage[], one: [] as RemoteMessage[], two: [] as RemoteMessage[] };
  const host = openRemoteTransport({ room: ROOM, keys: KEYS }, (m) => heard.host.push(m));
  const one = openRemoteTransport({ room: ROOM, keys: { 1: KEYS[1] } }, (m) => heard.one.push(m));
  const two = openRemoteTransport({ room: ROOM, keys: { 2: KEYS[2] } }, (m) => heard.two.push(m));
  await vi.waitFor(() => expect([...relay.channels.values()].map((m) => m.size)).toEqual([2, 2]));
  return { host, one, two, heard };
}

beforeEach(() => {
  vi.resetModules();
  relay.channels.clear();
  vi.stubEnv('VITE_SUPABASE_URL', 'https://relay.invalid');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test');
});
afterEach(() => vi.unstubAllEnvs());

describe('online captain link', () => {
  it('carries requests to the organiser and the state to every captain, or to one', async () => {
    const { host, one, heard } = await openRoom();
    const hello: RemoteMessage = { type: 'HELLO', room: ROOM, teamId: 1, key: KEYS[1], v: 0 };
    one.send(hello);
    expect(heard.host).toEqual([hello]);

    host.send(state(1));
    host.send(state(2), 2);
    expect(heard.one).toEqual([state(1)]);
    expect(heard.two).toEqual([state(1), state(2)]);
  });

  it('opens no channel that a room code alone would reach', async () => {
    await openRoom();
    expect([...relay.channels.keys()].sort()).toEqual(['sap-room-key-one', 'sap-room-key-two']);
  });

  it("keeps a captain's messages away from the other captains", async () => {
    const { one, heard } = await openRoom();
    one.send(state(99)); // posing as the organiser
    one.send(state(99), 2);
    expect(heard.two).toEqual([]);
  });

  it('drops a message that names another team than the line it came in on', async () => {
    const { heard } = await openRoom();
    const { createClient } = await import('@supabase/supabase-js');
    const ownLine = createClient('', '').channel(`sap-${ROOM}-${KEYS[1]}`);
    ownLine.subscribe(() => undefined);
    const posing: RemoteMessage = { type: 'HELLO', room: ROOM, teamId: 2, key: 'wrong', v: 0 };
    void ownLine.send({ type: 'broadcast', event: 'message', payload: posing });
    expect(heard.host).toEqual([]);
  });
});
