import type { Team, Player, SoldPlayer, TournamentConfig } from '@/types';
import type { DraftState } from '@/types/draft';

// ─── Captain devices ──────────────────────────────────────────────────────────
// Captains act from their own device; the organiser's screen stays the referee.
// A captain's device only ever *asks* ("pick this player") — the organiser's
// screen checks the request against the live tournament and applies it.

/** Captain control as switched on by the organiser: one room, one secret key per team. */
export interface RemoteSession {
  room: string;
  keys: Record<number, string>; // teamId → key
}

/** What a captain's link carries. */
export interface CaptainLink {
  room: string;
  teamId: number;
  key: string;
}

/**
 * The tournament as a captain's device receives it: the app's own shapes with
 * every image removed, so the pure helpers in `utils/` work on it unchanged and
 * it stays small enough to send over a network.
 */
export interface CaptainSnapshot {
  v: number; // version — changes with every snapshot the organiser's screen sends
  config: TournamentConfig;
  teams: Team[];
  players: Player[];
  soldPlayers: SoldPlayer[];
  draftState: DraftState | null;
}

export type RemoteMessage =
  // captain → organiser
  /** "I'm here" — sent on opening the link and then on a timer. `v` is the snapshot the device holds. */
  | { type: 'HELLO'; room: string; teamId: number; key: string; v: number }
  /** A pick request. `pickNumber` is the pick the captain was looking at, so a late or repeated tap is refused. */
  | { type: 'PICK'; room: string; teamId: number; key: string; reqId: string; playerId: number; pickNumber: number }
  // organiser → captains
  /** Answer to HELLO: whether the link is accepted, and the current snapshot version. */
  | { type: 'WELCOME'; room: string; teamId: number; ok: boolean; v: number }
  | { type: 'STATE'; room: string; snapshot: CaptainSnapshot }
  /** Answer to PICK. */
  | { type: 'RESULT'; room: string; teamId: number; reqId: string; ok: boolean; error?: string };
