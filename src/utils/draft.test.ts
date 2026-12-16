import { describe, it, expect } from 'vitest';
import type { TournamentConfig, Team, Player } from '@/types';
import {
  getRoundSchedule, generatePickOrder, getPickContext, getSlotFairness,
  getFairnessSpread, canUseBalancedGrid, shuffleTeams, assignCaptainsToTeams,
  getDraftTotalPicks, validateDraftConfig, initialDraftState,
  getOpenRounds, getDraftReadiness, getDraftSetupErrors, getDraftAvailablePlayers,
  getDraftRemainingCounts, getPickCategory, getOpenRoundOrder, isDrawOnShow,
} from '@/utils/draft';
import { BALANCED_GRID, OPEN_ROUND } from '@/constants/draft';

/** Build a draft config: T teams, counts = picks/team per category. */
function cfg(T: number, counts: number[]): TournamentConfig {
  const squad = counts.reduce((a, b) => a + b, 0);
  return {
    tournamentName: 'T', mode: 'draft', totalTeams: T, playersPerTeam: squad + 1,
    budget: 0, minBidReserve: 0, logoBase64: null,
    categories: counts.map((n, i) => ({
      name: `C${i}`, color: '#ffffff', bgColor: '#000000', min: 0, max: 0, draftCount: n,
    })),
  };
}

const SEED = 'a1b2c3d4e5f60718';

describe('BALANCED_GRID structural invariants', () => {
  it('is 6 rows × 7 columns and every column is a permutation of 1..6', () => {
    expect(BALANCED_GRID).toHaveLength(6);
    for (const row of BALANCED_GRID) expect(row).toHaveLength(7);
    for (let c = 0; c < 7; c++) {
      const col = BALANCED_GRID.map((row) => row[c]).sort().join('');
      expect(col).toBe('123456');
    }
  });

  it('gives every slot Gold=7, Bronze=7, Silver 10/11, overall 24/25 (the proven fair totals)', () => {
    for (const row of BALANCED_GRID) {
      const gold = row[0] + row[1];
      const silver = row[2] + row[3] + row[4];
      const bronze = row[5] + row[6];
      expect(gold).toBe(7);
      expect(bronze).toBe(7);
      expect([10, 11]).toContain(silver);
      expect([24, 25]).toContain(gold + silver + bronze);
    }
  });
});

// [teams, per-category picks, expect the Balanced Grid?]
const BATTERY: [number, number[], boolean][] = [
  [6,  [2, 3, 2],    true ],  // the canonical Balanced Grid shape
  [6,  [3, 2, 2],    false],  // 6 teams but wrong round grouping → snake
  [6,  [2, 3, 2, 0], true ],  // zero-count extra category — grouping still 2-3-2
  [2,  [1, 1, 1],    false],
  [4,  [2, 2, 1],    false],
  [5,  [3, 2, 2],    false],
  [7,  [1, 2, 1],    false],
  [8,  [3, 3, 2],    false],
  [10, [2, 2, 2],    false],
  [12, [1, 3, 2],    false],
];

describe.each(BATTERY)('full draft simulation — %i teams, counts %j', (T, counts, expectGrid) => {
  const config = cfg(T, counts);
  const squad = counts.reduce((a, b) => a + b, 0);
  // Deterministic shuffled (non-identity) base order.
  const baseOrder = shuffleTeams(Array.from({ length: T }, (_, i) => i + 1), SEED);
  const draw = { baseOrder, seed: SEED };
  const schedule = getRoundSchedule(config);
  const pickOrder = generatePickOrder(config, draw);
  const total = getDraftTotalPicks(config);

  it('validates and gates the Balanced Grid correctly', () => {
    expect(validateDraftConfig(config)).toHaveLength(0);
    expect(canUseBalancedGrid(config)).toBe(expectGrid);
    expect(schedule).toHaveLength(squad);
    expect(total).toBe(T * squad);
    expect(pickOrder).toHaveLength(squad);
  });

  it('gives every team exactly one pick per round', () => {
    const idSet = [...baseOrder].sort((a, b) => a - b).join(',');
    for (const round of pickOrder) {
      expect([...round].sort((a, b) => a - b).join(',')).toBe(idSet);
    }
  });

  it('walks pick-by-pick consistently and every team gets EXACTLY its per-category picks', () => {
    const perTeamCat = new Map<number, Record<string, number>>(baseOrder.map((id) => [id, {}]));
    for (let i = 0; i < total; i++) {
      const ctx = getPickContext(config, draw, i);
      const r = Math.floor(i / T);
      expect(ctx.complete).toBe(false);
      expect(ctx.round).toBe(r + 1);
      expect(ctx.category).toBe(schedule[r]);
      expect(ctx.pickNumber).toBe(i + 1);
      expect(ctx.onClockTeamId).toBe(pickOrder[r][i % T]);
      const m = perTeamCat.get(ctx.onClockTeamId!)!;
      m[ctx.category] = (m[ctx.category] ?? 0) + 1;
    }
    expect(getPickContext(config, draw, total).complete).toBe(true);

    for (const id of baseOrder) {
      const m = perTeamCat.get(id)!;
      counts.forEach((n, ci) => expect(m[`C${ci}`] ?? 0).toBe(n));
    }
  });

  it('reports fairness totals matching an independent recount, with the expected spread', () => {
    const fairness = getSlotFairness(config, draw);
    const independent = new Map<number, number>(baseOrder.map((id) => [id, 0]));
    pickOrder.forEach((row) => row.forEach((id, idx) => independent.set(id, independent.get(id)! + idx + 1)));
    for (const f of fairness) expect(f.overall).toBe(independent.get(f.teamId));

    const spread = getFairnessSpread(fairness);
    if (expectGrid) {
      expect(spread).toBeLessThanOrEqual(1);
      for (const f of fairness) expect([24, 25]).toContain(f.overall);
    } else {
      // Snake theory: slot s totals (s+1) in odd rounds and (T-s) in even rounds,
      // so the spread is (T-1) for an odd round count and 0 for an even one.
      expect(spread).toBe(squad % 2 === 1 ? T - 1 : 0);
    }
  });
});

describe('shuffleTeams (seeded Fisher–Yates)', () => {
  const ids = [1, 2, 3, 4, 5, 6, 7, 8];

  it('is deterministic for the same seed and a valid permutation', () => {
    const a = shuffleTeams(ids, 'deadbeef01234567');
    const b = shuffleTeams(ids, 'deadbeef01234567');
    expect(a).toEqual(b);
    expect([...a].sort((x, y) => x - y)).toEqual(ids);
  });

  it('differs for a different seed and never mutates its input', () => {
    const a = shuffleTeams(ids, 'deadbeef01234567');
    const c = shuffleTeams(ids, '0badc0de87654321');
    expect(a).not.toEqual(c);
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
});

describe('assignCaptainsToTeams (seeded captain draw)', () => {
  const teams: Team[] = ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => ({
    id: i + 1, name: `Team${n}`, captain: `Cap${n}`, color: '#123456',
    logoBase64: null, captainBase64: `img${n}`,
  }));

  it('is a reproducible bijection — every captain lands exactly once', () => {
    const r1 = assignCaptainsToTeams(teams, 'a1b2c3d4e5f60718');
    const r2 = assignCaptainsToTeams(teams, 'a1b2c3d4e5f60718');
    expect(r1).toEqual(r2);
    expect(r1.map((t) => t.captain).sort()).toEqual(teams.map((t) => t.captain).sort());
  });

  it('moves the photo WITH its captain and never touches franchise identity', () => {
    const r = assignCaptainsToTeams(teams, 'a1b2c3d4e5f60718');
    r.forEach((t, i) => {
      expect(t.captainBase64).toBe(`img${t.captain.slice(3)}`); // photo follows captain
      expect(t.id).toBe(teams[i].id);
      expect(t.name).toBe(teams[i].name);
      expect(t.color).toBe(teams[i].color);
    });
  });

  it('is roughly uniform across seeds (CapA lands on slot 1 ≈ 1/6 of the time)', () => {
    let hits = 0;
    const N = 3000;
    for (let s = 0; s < N; s++) {
      const seed = s.toString(16).padStart(8, '0') + '00000000';
      if (assignCaptainsToTeams(teams, seed)[0].captain === 'CapA') hits++;
    }
    const p = hits / N;
    expect(p).toBeGreaterThan(0.12);
    expect(p).toBeLessThan(0.21);
  });
});

describe('initialDraftState', () => {
  it('starts at the captain draw, teams in setup order, nothing drawn yet', () => {
    const teams: Team[] = [4, 2, 9].map((id) => ({
      id, name: '', captain: '', color: '#123456', logoBase64: null, captainBase64: null,
    }));
    expect(initialDraftState(teams)).toEqual({ phase: 'captains', baseOrder: [4, 2, 9], seed: '', captainSeed: '' });
  });
});

describe('validateDraftConfig honesty', () => {
  it('rejects draftCounts that do not fit in the squad', () => {
    const bad = cfg(6, [2, 3, 2]);
    bad.playersPerTeam = 7; // squad 6 < 2+3+2
    expect(validateDraftConfig(bad)).toMatchObject([{ field: 'draftCount' }]);
  });

  it('accepts fewer than the squad size — the rest are open rounds', () => {
    const open = cfg(6, [2, 3, 2]);
    open.playersPerTeam = 9; // squad 8 = 2+3+2 + 1 open
    expect(validateDraftConfig(open)).toHaveLength(0);
    expect(getOpenRounds(open)).toBe(1);
  });

  it('keeps the open-round name for open rounds', () => {
    const bad = cfg(4, [2, 2]);
    bad.categories[1].name = ' any TIER ';
    expect(validateDraftConfig(bad)).toMatchObject([{ field: 'cat_name_1' }]);
  });

  it('rejects negative draftCounts', () => {
    const bad = cfg(4, [2, 2, 1]);
    bad.categories[0].draftCount = -1;
    expect(validateDraftConfig(bad).length).toBeGreaterThan(0);
  });
});

// ─── Open rounds (a pool that doesn't divide evenly between the teams) ────────

/** A pool with `sizes[i]` players in category Ci, ids running on. */
function poolOf(sizes: number[]): Player[] {
  return sizes.flatMap((n, c) => Array.from({ length: n }, () => `C${c}`))
    .map((category, i) => ({ id: i + 1, name: `P${i + 1}`, description: '', category, basePrice: 0, status: 'pending', photoBase64: null }));
}

/** As `cfg`, with a squad larger than the guaranteed picks. */
function openCfg(T: number, counts: number[], squad: number): TournamentConfig {
  return { ...cfg(T, counts), playersPerTeam: squad + 1 };
}

/** Drafts to the end, always taking the player `choose` points at; returns each team's tally. */
function runDraft(config: TournamentConfig, pool: Player[], choose: (available: Player[]) => Player) {
  const baseOrder = shuffleTeams(Array.from({ length: config.totalTeams }, (_, i) => i + 1), SEED);
  const draw = { baseOrder, seed: SEED };
  let players = pool;
  const tally = new Map<number, Record<string, number>>(baseOrder.map((id) => [id, {}]));
  for (let i = 0; i < getDraftTotalPicks(config); i++) {
    const ctx = getPickContext(config, draw, i);
    const available = getDraftAvailablePlayers(config, players, ctx.category);
    expect(available.length).toBeGreaterThan(0); // nobody is ever left without a pick
    const taken = choose(available);
    players = players.map((p) => (p.id === taken.id ? { ...p, status: 'sold' as const } : p));
    const m = tally.get(ctx.onClockTeamId!)!;
    m[taken.category] = (m[taken.category] ?? 0) + 1;
  }
  return { tally, left: players.filter((p) => p.status === 'pending').length };
}

describe('open rounds', () => {
  // 6 teams, squads of 5 + captain, 10 Gold / 12 Silver / 8 Bronze = exactly 30 players.
  const config = openCfg(6, [1, 2, 1], 5);
  const pool = poolOf([10, 12, 8]);

  it('puts the open round after every guaranteed round', () => {
    expect(getRoundSchedule(config)).toEqual(['C0', 'C1', 'C1', 'C2', OPEN_ROUND]);
    expect(getDraftTotalPicks(config)).toBe(30);
    expect(validateDraftConfig(config)).toHaveLength(0);
    expect(getDraftReadiness(config, pool)).toHaveLength(0);
  });

  it('drafts a 10/12/8 pool to the last player, every team full with its guaranteed picks', () => {
    for (const choose of [(a: Player[]) => a[0], (a: Player[]) => a[a.length - 1]]) {
      const { tally, left } = runDraft(config, pool, choose);
      expect(left).toBe(0);
      for (const m of tally.values()) {
        expect(Object.values(m).reduce((a, b) => a + b, 0)).toBe(5);
        expect(m.C0).toBeGreaterThanOrEqual(1);
        expect(m.C1).toBe(2);
        expect(m.C2).toBeGreaterThanOrEqual(1);
      }
      expect([...tally.values()].filter((m) => m.C0 === 2)).toHaveLength(4);
    }
  });

  it('draws the open round by lot: its own order, the same one every time', () => {
    const baseOrder = [1, 2, 3, 4, 5, 6];
    const draw = { baseOrder, seed: SEED };
    const order = generatePickOrder(config, draw);
    expect(order.slice(0, 4)).toEqual([baseOrder, [...baseOrder].reverse(), baseOrder, [...baseOrder].reverse()]);
    expect(order[4]).toEqual(getOpenRoundOrder(draw));
    expect([...order[4]].sort()).toEqual(baseOrder);
    // Only the second half of the seed decides it, so it doesn't follow from the base order.
    expect(getOpenRoundOrder({ baseOrder, seed: `00000000${SEED.slice(8)}` })).toEqual(order[4]);
    expect(getOpenRoundOrder({ baseOrder, seed: `${SEED.slice(0, 8)}0badc0de` })).not.toEqual(order[4]);
  });

  it('snakes from the drawn order when there are several open rounds', () => {
    const c = openCfg(5, [1], 4);
    const draw = { baseOrder: [1, 2, 3, 4, 5], seed: SEED };
    const open = getOpenRoundOrder(draw);
    expect(generatePickOrder(c, draw).slice(1)).toEqual([open, [...open].reverse(), open]);
  });

  it('gives every team the same chance of every place, wherever it stands in the base order', () => {
    const T = 6, runs = 12000;
    // Seeds in the app's format from a fixed generator (makeSeed needs a browser), so the result never varies.
    let x = 0x9e3779b9;
    const half = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0).toString(16).padStart(8, '0'); };
    const seen = Array.from({ length: T }, () => new Array<number>(T).fill(0)); // [base slot][open place]
    for (let i = 0; i < runs; i++) {
      const seed = half() + half();
      const baseOrder = shuffleTeams([1, 2, 3, 4, 5, 6], seed);
      getOpenRoundOrder({ baseOrder, seed }).forEach((id, place) => { seen[baseOrder.indexOf(id)][place]++; });
    }
    // Expected 2000 per cell, σ ≈ 41: allow 5σ.
    for (const row of seen) for (const n of row) expect(Math.abs(n - runs / T)).toBeLessThan(205);
  });

  it('has a draw to show only once drawn, before drafting, and with an open round', () => {
    const drawn = { phase: 'order' as const, baseOrder: [1, 2, 3, 4, 5, 6], seed: SEED, captainSeed: '' };
    expect(isDrawOnShow(config, drawn)).toBe(true);
    expect(isDrawOnShow(config, { ...drawn, phase: 'preview' })).toBe(true);
    expect(isDrawOnShow(config, { ...drawn, seed: '' })).toBe(false);
    for (const phase of ['captains', 'drafting', 'finalized'] as const) expect(isDrawOnShow(config, { ...drawn, phase })).toBe(false);
    expect(isDrawOnShow(cfg(6, [2, 2, 1]), drawn)).toBe(false);
  });

  it('leaves the Balanced Grid to drafts without open rounds', () => {
    expect(canUseBalancedGrid(openCfg(6, [2, 3], 7))).toBe(false);
    expect(canUseBalancedGrid(cfg(6, [2, 3, 2]))).toBe(true);
  });

  it('no exact split of that pool exists, which is what the old rule demanded', () => {
    let ready = 0;
    for (let g = 0; g <= 5; g++) for (let s = 0; g + s <= 5; s++) {
      if (getDraftReadiness(cfg(6, [g, s, 5 - g - s]), pool).length === 0) ready++;
    }
    expect(ready).toBe(0);
  });

  it('can draft ANY pool that has enough players, whatever its split', () => {
    let seen = 0;
    for (const T of [2, 3, 5, 6, 7]) for (const squad of [1, 4, 5]) for (let a = 0; a <= T * squad; a += 3) for (let b = 0; a + b <= T * squad; b += 4) {
      const sizes = [a, b, T * squad - a - b];
      const c = openCfg(T, sizes.map((n) => Math.floor(n / T)), squad);
      expect(validateDraftConfig(c)).toHaveLength(0);
      expect(getDraftReadiness(c, poolOf(sizes))).toHaveLength(0);
      expect(runDraft(c, poolOf(sizes), (x) => x[0]).left).toBe(0);
      seen++;
    }
    expect(seen).toBeGreaterThan(100);
  });

  it('works with no guaranteed picks at all', () => {
    const all = openCfg(4, [0, 0], 3);
    expect(getRoundSchedule(all)).toEqual([OPEN_ROUND, OPEN_ROUND, OPEN_ROUND]);
    expect(runDraft(all, poolOf([5, 7]), (x) => x[0]).left).toBe(0);
  });

  it('reports what is missing: a tier, or players for the open round', () => {
    expect(getDraftReadiness(config, poolOf([5, 12, 13]))).toEqual([{ category: 'C0', need: 6, have: 5 }]);
    expect(getDraftReadiness(config, poolOf([8, 12, 8]))).toEqual([{ category: OPEN_ROUND, need: 6, have: 4 }]);
    const named = Array.from({ length: 6 }, (_, i): Team => ({ id: i + 1, name: `T${i}`, captain: `K${i}`, color: '#fff', logoBase64: null, captainBase64: null }));
    expect(getDraftSetupErrors(config, named, poolOf([8, 12, 8]))).toEqual([
      'Not enough players for the open rounds: 4 left over after the tier rounds, 6 needed.',
    ]);
  });

  it('lists an open round tier by tier, and counts every tier', () => {
    const mixed = [...poolOf([2, 2])].reverse();
    expect(getDraftAvailablePlayers(openCfg(2, [0, 0], 1), mixed, OPEN_ROUND).map((p) => p.category)).toEqual(['C0', 'C0', 'C1', 'C1']);
    expect(getDraftRemainingCounts(openCfg(2, [1, 0], 2), mixed).map((c) => c.cat)).toEqual(['C0', 'C1']);
    expect(getDraftRemainingCounts(cfg(2, [1, 0]), mixed).map((c) => c.cat)).toEqual(['C0']);
  });

  it('records an open pick under the player\'s own tier', () => {
    const schedule = getRoundSchedule(config);
    expect(getPickCategory(schedule, 4, { category: 'C2' })).toBe('C2');
    expect(getPickCategory(schedule, 0, { category: 'C0' })).toBe('C0');
  });
});
