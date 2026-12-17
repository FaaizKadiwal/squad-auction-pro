import type { Team, Player, SoldPlayer, TournamentConfig, Category } from '@/types';
import type { DraftState, DraftPhase, PickContext } from '@/types/draft';
import type { RemoteSession, CaptainLink, CaptainSnapshot } from '@/types/remote';
import { getMode } from '@/constants/auction';
import { OPEN_ROUND } from '@/constants/draft';
import { teamLabel } from '@/utils/format';
import { getPickContext, generatePickOrder, getRoundSchedule, getDraftAvailablePlayers, canPickInRound } from '@/utils/draft';

// Captain devices — the pure half: room/key codes, links, the image-free
// snapshot, the referee check for a pick request, and the captain's view.

const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'; // no look-alikes (0/o, 1/l/i)
const ROOM_CODE_LENGTH = 10;
const TEAM_KEY_LENGTH = 16;

/** A random code from the browser's secure generator. */
export function randomCode(length: number): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** A new session: a fresh room and a key for every team. */
export function createRemoteSession(teams: Team[], random: (length: number) => string = randomCode): RemoteSession {
  return withTeamKeys({ room: random(ROOM_CODE_LENGTH), keys: {} }, teams, random);
}

/**
 * The session with exactly one key per current team — existing keys are kept,
 * so links already handed out keep working. Returns the same object when
 * nothing needs to change.
 */
export function withTeamKeys(session: RemoteSession, teams: Team[], random: (length: number) => string = randomCode): RemoteSession {
  const ids = teams.map((t) => t.id);
  const unchanged = ids.length === Object.keys(session.keys).length && ids.every((id) => !!session.keys[id]);
  if (unchanged) return session;
  const keys: Record<number, string> = {};
  for (const id of ids) keys[id] = session.keys[id] ?? random(TEAM_KEY_LENGTH);
  return { ...session, keys };
}

export function buildCaptainLink(baseUrl: string, link: CaptainLink): string {
  const params = new URLSearchParams({ mode: 'captain', room: link.room, team: String(link.teamId), key: link.key });
  return `${baseUrl}?${params.toString()}`;
}

/** Reads a captain link's query string; null when a part is missing or malformed. */
export function parseCaptainLink(search: string): CaptainLink | null {
  const params = new URLSearchParams(search);
  const room = params.get('room') ?? '';
  const key = params.get('key') ?? '';
  const teamId = Number(params.get('team'));
  if (!room || !key || !Number.isInteger(teamId) || teamId <= 0) return null;
  return { room, teamId, key };
}

/** The current state with every image removed (see `CaptainSnapshot`). */
export function buildSnapshot(
  v: number,
  config: TournamentConfig,
  teams: Team[],
  players: Player[],
  soldPlayers: SoldPlayer[],
  draftState: DraftState | null
): CaptainSnapshot {
  return {
    v,
    config: { ...config, logoBase64: null },
    // Field by field: a backup from another version can carry team fields (even
    // images) this one does not know, and they must not travel to the phones.
    teams: teams.map(({ id, name, captain, color }) => ({ id, name, captain, color, logoBase64: null, captainBase64: null, cardBase64: null })),
    players: players.map((p) => ({ ...p, photoBase64: null })),
    soldPlayers: soldPlayers.map((p) => ({ ...p, photoBase64: null })),
    draftState,
  };
}

// ─── Referee ──────────────────────────────────────────────────────────────────

export interface PickRequest {
  teamId: number;
  key: string;
  playerId: number;
  pickNumber: number;
}

export type PickVerdict =
  | { ok: true; player: Player; team: Team; ctx: PickContext }
  | { ok: false; error: string };

const INVALID_LINK = 'This link is not valid any more. Ask the organiser for a new one.';

/**
 * Decides a captain's pick request against the live tournament. Everything a
 * device says is checked here — the link's key, that the draft is running, that
 * the request is for the pick now on the clock (a late or repeated tap names an
 * older pick), that it is this team's turn, and that the player is still
 * available in this round's category.
 */
export function validateRemotePick(
  request: PickRequest,
  session: RemoteSession | null,
  config: TournamentConfig,
  teams: Team[],
  players: Player[],
  soldPlayers: SoldPlayer[],
  draftState: DraftState | null
): PickVerdict {
  const fail = (error: string): PickVerdict => ({ ok: false, error });

  if (!session || !request.key || session.keys[request.teamId] !== request.key) return fail(INVALID_LINK);
  const team = teams.find((t) => t.id === request.teamId);
  if (!team) return fail(INVALID_LINK);

  if (getMode(config) !== 'draft' || !draftState || draftState.phase !== 'drafting') {
    return fail('The draft is not running right now.');
  }
  const ctx = getPickContext(config, draftState, soldPlayers.length);
  if (ctx.complete) return fail('The draft is complete.');
  if (request.pickNumber !== ctx.pickNumber) return fail('That pick has already been made.');
  if (ctx.onClockTeamId !== request.teamId) return fail('It is not your turn.');

  const player = players.find((p) => p.id === request.playerId);
  if (!player || player.status !== 'pending') return fail('That player is no longer available.');
  if (!canPickInRound(player, ctx.category)) return fail(`This round picks from ${ctx.category}.`);

  return { ok: true, player, team, ctx };
}

// ─── Captain's view ───────────────────────────────────────────────────────────

export interface CaptainView {
  /** The link's team, or null when it no longer exists. */
  team: Team | null;
  /** 'none' when the tournament is not a draft. */
  phase: DraftPhase | 'none';
  /** The pick on the clock — null until the draft is running. */
  ctx: PickContext | null;
  onClockTeam: Team | null;
  myTurn: boolean;
  /** How many picks come before this team's next one (0 = on the clock now); null when it has none left. */
  picksUntilMyTurn: number | null;
  /** Category of this team's next pick (or `OPEN_ROUND`) — what the captain browses. */
  browseCategory: Category | null;
  /** Players still available in `browseCategory`. */
  available: Player[];
  /** This team's picks, in pick order. */
  squad: SoldPlayer[];
  totalRounds: number;
}

/** Everything the captain screen shows, derived from a snapshot. */
export function getCaptainView(snapshot: CaptainSnapshot, teamId: number): CaptainView {
  const { config, teams, players, soldPlayers, draftState } = snapshot;
  const team = teams.find((t) => t.id === teamId) ?? null;
  const squad = soldPlayers.filter((p) => p.teamId === teamId);
  const schedule = getRoundSchedule(config);
  const view: CaptainView = {
    team, phase: 'none', ctx: null, onClockTeam: null, myTurn: false,
    picksUntilMyTurn: null, browseCategory: null, available: [], squad, totalRounds: schedule.length,
  };
  if (getMode(config) !== 'draft' || !draftState) return view;
  view.phase = draftState.phase;
  if (draftState.phase !== 'drafting') return view;

  const done = soldPlayers.length;
  const ctx = getPickContext(config, draftState, done);
  view.ctx = ctx;
  if (ctx.complete) return view;
  view.onClockTeam = teams.find((t) => t.id === ctx.onClockTeamId) ?? null;
  view.myTurn = ctx.onClockTeamId === teamId;

  // This team's next pick, counting from the one on the clock.
  const flat = generatePickOrder(config, draftState).flat();
  const next = flat.findIndex((id, i) => i >= done && id === teamId);
  if (next === -1) return view;
  view.picksUntilMyTurn = next - done;
  view.browseCategory = schedule[Math.floor(next / config.totalTeams)] ?? null;
  if (view.browseCategory) view.available = getDraftAvailablePlayers(config, players, view.browseCategory);
  return view;
}

/** The captain's situation in words: a headline and one line under it. */
export function describeCaptainTurn(view: CaptainView): { headline: string; detail: string } {
  const { phase, ctx, myTurn, onClockTeam, picksUntilMyTurn } = view;
  if (phase === 'none') {
    return { headline: 'No draft here', detail: 'This tournament is not a draft, so there is nothing to pick on this screen.' };
  }
  if (phase === 'finalized' || ctx?.complete) {
    return { headline: 'Draft complete', detail: 'Every pick is in. Your squad is below.' };
  }
  if (phase !== 'drafting' || !ctx) {
    return { headline: 'Waiting for the draft to start', detail: 'Keep this page open — you will pick here when it is your turn.' };
  }
  if (myTurn) {
    return {
      headline: 'Your pick',
      detail: ctx.category === OPEN_ROUND ? 'Open round: choose any player below.' : `Choose a ${ctx.category} player below.`,
    };
  }
  return {
    headline: onClockTeam ? `${teamLabel(onClockTeam)} is picking` : 'Waiting',
    detail: picksUntilMyTurn === null
      ? 'You have made all your picks.'
      : picksUntilMyTurn === 1
        ? 'You are next.'
        : `Your next pick is ${picksUntilMyTurn} picks away.`,
  };
}
