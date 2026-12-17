import { describe, it, expect } from 'vitest';
import type { Team, Player, SoldPlayer, TournamentConfig } from '@/types';
import type { DraftState } from '@/types/draft';
import type { RemoteSession } from '@/types/remote';
import {
  createRemoteSession, withTeamKeys, buildCaptainLink, parseCaptainLink,
  buildSnapshot, validateRemotePick, getCaptainView,
} from '@/utils/remote';
import { OPEN_ROUND } from '@/constants/draft';
import { getOpenRoundOrder } from '@/utils/draft';

// 2 teams, 2 rounds (Gold then Silver). Snake order from [1, 2]: picks go 1, 2, 2, 1.
const config: TournamentConfig = {
  tournamentName: 'T', mode: 'draft', totalTeams: 2, playersPerTeam: 3, budget: 0, minBidReserve: 0, logoBase64: 'data:logo',
  categories: [
    { name: 'Gold', color: '#fff', bgColor: '#000', min: 0, max: 0, draftCount: 1 },
    { name: 'Silver', color: '#fff', bgColor: '#000', min: 0, max: 0, draftCount: 1 },
  ],
};
const teams: Team[] = [1, 2].map((id) => ({ id, name: `Team ${id}`, captain: `Cap ${id}`, color: '#123456', logoBase64: 'data:l', captainBase64: 'data:c', cardBase64: 'data:k' }));
const player = (id: number, category: string): Player => ({ id, name: `P${id}`, description: '', category, basePrice: 0, status: 'pending', photoBase64: 'data:p' });
const pool: Player[] = [player(1, 'Gold'), player(2, 'Gold'), player(3, 'Gold'), player(4, 'Silver'), player(5, 'Silver'), player(6, 'Silver')];
const drafting: DraftState = { phase: 'drafting', baseOrder: [1, 2], seed: 'aa', captainSeed: 'bb' };
const session: RemoteSession = { room: 'room1', keys: { 1: 'key-one', 2: 'key-two' } };

/** The state after the given [playerId, teamId] picks, in order. */
function after(picks: Array<[number, number]>): { players: Player[]; sold: SoldPlayer[] } {
  const taken = new Map(picks);
  const players = pool.map((p) => (taken.has(p.id) ? { ...p, status: 'sold' as const } : p));
  const sold = picks.map(([playerId, teamId]) => ({
    ...pool.find((p) => p.id === playerId)!, status: 'sold' as const, teamId, teamName: `Team ${teamId}`, teamColor: '#123456', finalPrice: 0,
  }));
  return { players, sold };
}

const ask = (teamId: number, playerId: number, pickNumber: number, state = after([]), key = session.keys[teamId], draft: DraftState | null = drafting) =>
  validateRemotePick({ teamId, key, playerId, pickNumber }, session, config, teams, state.players, state.sold, draft);

describe('remote session + links', () => {
  let n = 0;
  const fake = (length: number) => `${'x'.repeat(length - 1)}${n++}`;

  it('creates a room and one key per team', () => {
    const s = createRemoteSession(teams, fake);
    expect(s.room).toHaveLength(10);
    expect(Object.keys(s.keys)).toEqual(['1', '2']);
    expect(s.keys[1]).not.toBe(s.keys[2]);
  });

  it('keeps existing keys, adds missing ones, drops removed teams, and is a no-op when in sync', () => {
    expect(withTeamKeys(session, teams, fake)).toBe(session);
    const grown = withTeamKeys(session, [...teams, { ...teams[0], id: 3 }], fake);
    expect(grown.keys[1]).toBe('key-one');
    expect(grown.keys[3]).toHaveLength(16);
    expect(withTeamKeys(session, [teams[0]], fake).keys).toEqual({ 1: 'key-one' });
  });

  it('round-trips a captain link and rejects incomplete ones', () => {
    const url = buildCaptainLink('https://example.test/app', { room: 'room1', teamId: 2, key: 'key-two' });
    expect(url).toBe('https://example.test/app?mode=captain&room=room1&team=2&key=key-two');
    expect(parseCaptainLink(url.slice(url.indexOf('?')))).toEqual({ room: 'room1', teamId: 2, key: 'key-two' });
    expect(parseCaptainLink('?mode=captain&room=room1&team=2')).toBeNull();
    expect(parseCaptainLink('?mode=captain&room=room1&team=abc&key=k')).toBeNull();
    expect(parseCaptainLink('?mode=captain&team=0&room=r&key=k')).toBeNull();
  });
});

describe('buildSnapshot', () => {
  it('removes every image and keeps the rest', () => {
    const { players, sold } = after([[1, 1]]);
    const snap = buildSnapshot(7, config, teams, players, sold, drafting);
    expect(JSON.stringify(snap)).not.toContain('data:');
    expect(snap.v).toBe(7);
    expect(snap.config.tournamentName).toBe('T');
    expect(snap.teams[1].captain).toBe('Cap 2');
    expect(snap.soldPlayers[0]).toMatchObject({ id: 1, teamId: 1 });
    expect(snap.draftState).toBe(drafting);
  });

  it('leaves out team fields this version does not know, such as art in another version\'s backup', () => {
    const foreign = teams.map((t) => ({ ...t, portraitArt: { full: 'data:x' } }));
    const snap = buildSnapshot(1, config, foreign, pool, [], drafting);
    expect(JSON.stringify(snap)).not.toContain('data:');
    expect(snap.teams[0]).toMatchObject({ id: 1, name: 'Team 1', captain: 'Cap 1', color: '#123456' });
  });
});

describe('validateRemotePick', () => {
  it('accepts the on-the-clock team picking an available player of the round category', () => {
    const verdict = ask(1, 2, 1);
    expect(verdict).toMatchObject({ ok: true, player: { id: 2 }, team: { id: 1 }, ctx: { pickNumber: 1, round: 1 } });
  });

  it('refuses a wrong, empty or other team’s key', () => {
    expect(ask(1, 2, 1, after([]), 'nope')).toMatchObject({ ok: false, error: expect.stringContaining('not valid') });
    expect(ask(1, 2, 1, after([]), '')).toMatchObject({ ok: false });
    expect(ask(1, 2, 1, after([]), session.keys[2])).toMatchObject({ ok: false });
    expect(validateRemotePick({ teamId: 1, key: 'key-one', playerId: 2, pickNumber: 1 }, null, config, teams, pool, [], drafting)).toMatchObject({ ok: false });
  });

  it('refuses when the draft is not in the picking phase', () => {
    expect(ask(1, 2, 1, after([]), 'key-one', { ...drafting, phase: 'preview' })).toMatchObject({ ok: false, error: 'The draft is not running right now.' });
    expect(ask(1, 2, 1, after([]), 'key-one', null)).toMatchObject({ ok: false });
  });

  it('refuses a team that is not on the clock', () => {
    expect(ask(2, 2, 1)).toEqual({ ok: false, error: 'It is not your turn.' });
  });

  it('refuses a late or repeated tap (the pick it names is already made)', () => {
    const state = after([[1, 1]]); // pick 1 done; pick 2 belongs to team 2
    expect(ask(1, 2, 1, state)).toEqual({ ok: false, error: 'That pick has already been made.' });
    expect(ask(2, 2, 2, state)).toMatchObject({ ok: true });
  });

  it('refuses a taken or unknown player, and one from another category', () => {
    const state = after([[1, 1]]);
    expect(ask(2, 1, 2, state)).toEqual({ ok: false, error: 'That player is no longer available.' });
    expect(ask(2, 99, 2, state)).toEqual({ ok: false, error: 'That player is no longer available.' });
    expect(ask(2, 4, 2, state)).toEqual({ ok: false, error: 'This round picks from Gold.' });
  });

  it('accepts any pending player in an open round, and shows the captain all of them', () => {
    const open: TournamentConfig = { ...config, categories: config.categories.map((c, i) => ({ ...c, draftCount: i === 0 ? 1 : 0 })) };
    const { players, sold } = after([[1, 1], [2, 2]]); // round 2 is open, in its drawn order
    const [first, second] = getOpenRoundOrder(drafting);
    const pick = (playerId: number, teamId = first) =>
      validateRemotePick({ teamId, key: session.keys[teamId], playerId, pickNumber: 3 }, session, open, teams, players, sold, drafting);
    expect(pick(3)).toMatchObject({ ok: true, player: { category: 'Gold' } });
    expect(pick(4)).toMatchObject({ ok: true, player: { category: 'Silver' } });
    expect(pick(1)).toMatchObject({ ok: false });
    expect(pick(3, second)).toEqual({ ok: false, error: 'It is not your turn.' });
    const v = getCaptainView(buildSnapshot(1, open, teams, players, sold, drafting), first);
    expect(v).toMatchObject({ myTurn: true, browseCategory: OPEN_ROUND });
    expect(v.available.map((p) => p.id)).toEqual([3, 4, 5, 6]);
  });

  it('refuses once every pick is made', () => {
    const state = after([[1, 1], [2, 2], [4, 2], [5, 1]]);
    expect(ask(1, 6, 5, state)).toEqual({ ok: false, error: 'The draft is complete.' });
  });
});

describe('getCaptainView', () => {
  const view = (picks: Array<[number, number]>, teamId: number, draft: DraftState | null = drafting) => {
    const { players, sold } = after(picks);
    return getCaptainView(buildSnapshot(1, config, teams, players, sold, draft), teamId);
  };

  it('is waiting before the draft starts', () => {
    const v = view([], 1, { ...drafting, phase: 'preview' });
    expect(v).toMatchObject({ phase: 'preview', ctx: null, myTurn: false, picksUntilMyTurn: null, available: [] });
    expect(v.team?.name).toBe('Team 1');
  });

  it('shows the on-the-clock team its pool', () => {
    const v = view([], 1);
    expect(v).toMatchObject({ phase: 'drafting', myTurn: true, picksUntilMyTurn: 0, browseCategory: 'Gold', totalRounds: 2 });
    expect(v.available.map((p) => p.id)).toEqual([1, 2, 3]);
    expect(v.onClockTeam?.id).toBe(1);
  });

  it('tells a waiting team how far away its next pick is and what it will pick from', () => {
    // After pick 1 (team 1): team 2 is on the clock twice (snake), then team 1 picks Silver.
    const v = view([[1, 1]], 1);
    expect(v).toMatchObject({ myTurn: false, picksUntilMyTurn: 2, browseCategory: 'Silver' });
    expect(v.available.map((p) => p.id)).toEqual([4, 5, 6]);
    expect(v.squad.map((p) => p.id)).toEqual([1]);
    expect(v.onClockTeam?.id).toBe(2);
  });

  it('has nothing left to pick for a team that is finished, and when the draft is complete', () => {
    const almost = view([[1, 1], [2, 2], [4, 2]], 2); // team 2 has both picks; team 1 is on the clock
    expect(almost).toMatchObject({ myTurn: false, picksUntilMyTurn: null, browseCategory: null });
    const done = view([[1, 1], [2, 2], [4, 2], [5, 1]], 1);
    expect(done.ctx?.complete).toBe(true);
    expect(done.squad).toHaveLength(2);
  });

  it('copes with a team that no longer exists and with an auction tournament', () => {
    expect(view([], 9).team).toBeNull();
    const auction = getCaptainView(buildSnapshot(1, { ...config, mode: 'auction' }, teams, pool, [], null), 1);
    expect(auction.phase).toBe('none');
  });
});
