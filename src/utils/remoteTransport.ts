import type { RemoteMessage } from '@/types/remote';
import { REMOTE_CHANNEL_NAME } from '@/constants/auction';

/**
 * Carries captain-device messages between the organiser's screen and the
 * captains' devices. Everything else (`useCaptainHost`, `useCaptainClient`)
 * talks to this interface only, so the way messages travel can change without
 * touching them.
 */
export interface RemoteTransport {
  send(message: RemoteMessage): void;
  close(): void;
}

/**
 * Opens the link for one room and delivers that room's messages to `onMessage`.
 *
 * Today this is a `BroadcastChannel`: it reaches other tabs and windows of the
 * same browser on the same computer, nothing else. A network transport (so
 * phones can join) replaces the body of this function and keeps its signature.
 */
export function openRemoteTransport(room: string, onMessage: (message: RemoteMessage) => void): RemoteTransport {
  const channel = new BroadcastChannel(REMOTE_CHANNEL_NAME);
  let open = true;
  channel.onmessage = (event: MessageEvent<RemoteMessage>) => {
    const message = event.data;
    if (message && typeof message === 'object' && message.room === room) onMessage(message);
  };
  return {
    // Guarded: a late timer must not post on a channel that has been closed.
    send: (message) => { if (open) channel.postMessage(message); },
    close: () => { open = false; channel.close(); },
  };
}
