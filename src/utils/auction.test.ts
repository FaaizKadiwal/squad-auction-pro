import { describe, it, expect } from 'vitest';
import type { Player, PlayerStatus, SoldPlayer, Team, TournamentConfig } from '@/types';
import type { AuctionStage } from '@/types/live';
import {
  getSquad, getSpent, getCatCount, getTotalSpent, countByCategory,
  getBidCap, getCapStatus, validateBid, getCategoryNeeds, validateSaleEdit,
  validatePlayerForm, validateConfig, getStagePlayer, toBiddingPayload,
  normaliseConfig, getCategoryRenames, validateConfigEdit,
} from '@/utils/auction';

// 3 teams, squad of 3 (4 per team incl. captain), 1000 pts, 100 held per open slot.
// Gold: max 1, min 1 · Silver: max 2, no min · Bronze: unlimited, min 2.
function cfg(overrides: Partial<TournamentConfig> = {}): TournamentConfig {
  return {
    tournamentName: 'T', mode: 'auction', totalTeams: 3, playersPerTeam: 4,
    budget: 1000, minBidReserve: 100, logoBase64: null,
    categories: [
      { name: 'Gold',   color: '#ffd700', bgColor: '#2a1f00', min: 1, max: 1, draftCount: 1 },
      { name: 'Silver', color: '#c0c0c0', bgColor: '#1a1a2a', min: 0, max: 2, draftCount: 1 },
      { name: 'Bronze', color: '#cd7f32', bgColor: '#1f0f00', min: 2, max: 0, draftCount: 1 },
    ],
    ...overrides,
  };
}

function player(id: number, status: PlayerStatus = 'pending', category = 'Gold', basePrice = 100): Player {
  return { id, name: `P${id}`, description: '', category, basePrice, status, photoBase64: null };
}

function sold(id: number, teamId: number, category: string, finalPrice: number): SoldPlayer {
  return { ...player(id, 'sold', category), teamId, teamName: `Team ${teamId}`, teamColor: '#ffffff', finalPrice };
}

function team(id: number): Team {
  return { id, name: `Team ${id}`, captain: `C${id}`, color: '#ffffff', logoBase64: null, captainBase64: null };
}

describe('squad queries', () => {
  const sales = [
    sold(1, 1, 'Gold', 300), sold(2, 1, 'Bronze', 120), sold(3, 2, 'Silver', 250), sold(4, 1, 'Bronze', 100),
  ];

  it('getSquad returns only that team, in sale order', () => {
    expect(getSquad(1, sales).map((s) => s.id)).toEqual([1, 2, 4]);
    expect(getSquad(2, sales).map((s) => s.id)).toEqual([3]);
    expect(getSquad(3, sales)).toEqual([]);
  });

  it('getSpent and getTotalSpent sum final prices', () => {
    expect(getSpent(1, sales)).toBe(520);
    expect(getSpent(2, sales)).toBe(250);
    expect(getSpent(3, sales)).toBe(0);
    expect(getTotalSpent(sales)).toBe(770);
    expect(getTotalSpent([])).toBe(0);
  });

  it('getCatCount counts one category on one team', () => {
    expect(getCatCount(1, 'Bronze', sales)).toBe(2);
    expect(getCatCount(1, 'Silver', sales)).toBe(0);
    expect(getCatCount(2, 'Silver', sales)).toBe(1);
  });

  it('countByCategory seeds every configured category and keeps unknown ones', () => {
    expect(countByCategory([], cfg())).toEqual({ Gold: 0, Silver: 0, Bronze: 0 });
    expect(countByCategory(sales, cfg())).toEqual({ Gold: 1, Silver: 1, Bronze: 2 });
    expect(countByCategory([{ category: 'Platinum' }], cfg()))
      .toEqual({ Gold: 0, Silver: 0, Bronze: 0, Platinum: 1 });
  });
});

describe('getBidCap', () => {
  it('holds back the reserve for every slot still open after this win', () => {
    expect(getBidCap(1, [], cfg())).toEqual({ cap: 800, reserve: 200, slotsAfterWin: 2, remaining: 1000 });
    expect(getBidCap(1, [sold(1, 1, 'Gold', 300)], cfg()))
      .toEqual({ cap: 600, reserve: 100, slotsAfterWin: 1, remaining: 700 });
  });

  it('releases the whole remaining budget on the last pick', () => {
    const sales = [sold(1, 1, 'Gold', 300), sold(2, 1, 'Silver', 200)];
    expect(getBidCap(1, sales, cfg())).toEqual({ cap: 500, reserve: 0, slotsAfterWin: 0, remaining: 500 });
  });

  it('never reports negative slots for a full squad', () => {
    const sales = [sold(1, 1, 'Gold', 300), sold(2, 1, 'Silver', 200), sold(3, 1, 'Bronze', 100)];
    expect(getBidCap(1, sales, cfg())).toEqual({ cap: 400, reserve: 0, slotsAfterWin: 0, remaining: 400 });
  });

  it("is unaffected by other teams' purchases", () => {
    expect(getBidCap(1, [sold(1, 2, 'Gold', 900)], cfg()).cap).toBe(800);
  });

  it('is the full budget less nothing when the reserve is 0', () => {
    expect(getBidCap(1, [], cfg({ minBidReserve: 0 })).cap).toBe(1000);
  });

  it('a team that always pays its cap can still fill its squad', () => {
    const config = cfg({ categories: cfg().categories.map((c) => ({ ...c, max: 0 })) });
    const sales: SoldPlayer[] = [];
    for (let pick = 1; pick <= 3; pick++) {
      const { cap } = getBidCap(1, sales, config);
      expect(cap).toBeGreaterThanOrEqual(config.minBidReserve);
      expect(validateBid(1, sales, 'Bronze', cap, config).valid).toBe(true);
      expect(validateBid(1, sales, 'Bronze', cap + 1, config).valid).toBe(false);
      sales.push(sold(pick, 1, 'Bronze', cap));
    }
    expect(sales.map((s) => s.finalPrice)).toEqual([800, 100, 100]);
    expect(getSpent(1, sales)).toBe(config.budget);
  });
});

describe('getCapStatus', () => {
  it('is danger when capped out, out of slots, or unable to afford the next raise', () => {
    expect(getCapStatus(0, 100, 20, 2)).toBe('danger');
    expect(getCapStatus(-50, 100, 20, 2)).toBe('danger');
    expect(getCapStatus(800, 100, 20, 0)).toBe('danger');
    expect(getCapStatus(119, 100, 20, 2)).toBe('danger');
  });

  it('is warn when one raise is affordable but not two', () => {
    expect(getCapStatus(120, 100, 20, 2)).toBe('warn');
    expect(getCapStatus(139, 100, 20, 2)).toBe('warn');
  });

  it('is safe from two raises of headroom upwards', () => {
    expect(getCapStatus(140, 100, 20, 2)).toBe('safe');
    expect(getCapStatus(800, 100, 20, 1)).toBe('safe');
  });
});

describe('validateBid', () => {
  it('accepts a bid up to and including the cap', () => {
    expect(validateBid(1, [], 'Gold', 100, cfg())).toEqual({ valid: true });
    expect(validateBid(1, [], 'Gold', 800, cfg())).toEqual({ valid: true });
  });

  it('rejects a bid over the cap and explains the reserve', () => {
    const over = validateBid(1, [], 'Gold', 801, cfg());
    expect(over.valid).toBe(false);
    expect(over.reason).toContain('Bid cap exceeded');
    expect(over.reason).toContain('2 slots × 100 min');
    expect(over.reason).toContain('Max allowed: 800 pts');

    const oneSlot = validateBid(1, [sold(1, 1, 'Gold', 300)], 'Silver', 601, cfg());
    expect(oneSlot.valid).toBe(false);
    expect(oneSlot.reason).toContain('1 slot × 100 min');
  });

  it('rejects a full squad before anything else', () => {
    const sales = [sold(1, 1, 'Gold', 100), sold(2, 1, 'Silver', 100), sold(3, 1, 'Bronze', 100)];
    expect(validateBid(1, sales, 'Gold', 100, cfg())).toEqual({ valid: false, reason: 'Squad is already full.' });
  });

  it('enforces the per-team category maximum', () => {
    const r = validateBid(1, [sold(1, 1, 'Gold', 100)], 'Gold', 100, cfg());
    expect(r).toEqual({ valid: false, reason: 'Gold category limit reached (max 1 per team).' });
    // Another team's Gold does not count against this one.
    expect(validateBid(2, [sold(1, 1, 'Gold', 100)], 'Gold', 100, cfg()).valid).toBe(true);
  });

  it('treats max 0 and unconfigured categories as unlimited', () => {
    const sales = [sold(1, 1, 'Bronze', 100), sold(2, 1, 'Bronze', 100)];
    expect(validateBid(1, sales, 'Bronze', 800, cfg()).valid).toBe(true);
    expect(validateBid(1, [], 'Platinum', 100, cfg()).valid).toBe(true);
  });
});

describe('getCategoryNeeds', () => {
  it('lists every unmet minimum and ignores categories without one', () => {
    expect(getCategoryNeeds(1, [], cfg())).toEqual([
      { category: 'Gold',   count: 0, min: 1, need: 1 },
      { category: 'Bronze', count: 0, min: 2, need: 2 },
    ]);
  });

  it('drops a category once its minimum is met', () => {
    const sales = [sold(1, 1, 'Gold', 100), sold(2, 1, 'Bronze', 100)];
    expect(getCategoryNeeds(1, sales, cfg())).toEqual([{ category: 'Bronze', count: 1, min: 2, need: 1 }]);
    expect(getCategoryNeeds(1, [...sales, sold(3, 1, 'Bronze', 100)], cfg())).toEqual([]);
  });
});

describe('validateSaleEdit', () => {
  const full = [sold(1, 1, 'Gold', 300), sold(2, 1, 'Silver', 300), sold(3, 1, 'Bronze', 300)];

  it('rejects a price below 1 or a non-finite price', () => {
    for (const price of [0, -5, NaN, Infinity]) {
      expect(validateSaleEdit(full, 1, 'Gold', 1, price, cfg()))
        .toEqual({ valid: false, reason: 'Price must be at least 1 pt.' });
    }
  });

  it('measures a same-team price change without counting the sale twice', () => {
    // Full squad of 3: editing one of them must not trip "squad full" or the Gold max.
    expect(validateSaleEdit(full, 1, 'Gold', 1, 400, cfg())).toEqual({ valid: true });
    const over = validateSaleEdit(full, 1, 'Gold', 1, 401, cfg());
    expect(over.valid).toBe(false);
    expect(over.reason).toContain('Exceeds budget');
  });

  it('rejects a move onto a team whose squad is full', () => {
    const sales = [...full, sold(4, 2, 'Silver', 100)];
    expect(validateSaleEdit(sales, 4, 'Silver', 1, 100, cfg()))
      .toEqual({ valid: false, reason: 'Squad is already full (3 players).' });
  });

  it('rejects a move that breaks the target category maximum', () => {
    const sales = [sold(1, 1, 'Gold', 300), sold(2, 2, 'Gold', 300)];
    expect(validateSaleEdit(sales, 1, 'Gold', 2, 300, cfg()))
      .toEqual({ valid: false, reason: 'Gold limit reached (max 1 per team).' });
  });

  it("rejects a price beyond the target team's remaining budget", () => {
    const sales = [sold(1, 1, 'Gold', 300), sold(2, 2, 'Silver', 900)];
    expect(validateSaleEdit(sales, 1, 'Gold', 2, 101, cfg()).valid).toBe(false);
  });

  it('does not apply the bidding reserve — a correction may use the last point', () => {
    // Team 2 would be left with 0 pts and a slot still open: allowed by design.
    const sales = [sold(1, 1, 'Gold', 300), sold(2, 2, 'Silver', 900)];
    expect(validateSaleEdit(sales, 1, 'Gold', 2, 100, cfg())).toEqual({ valid: true });
  });
});

describe('validatePlayerForm', () => {
  it('accepts a named player with a positive base price', () => {
    expect(validatePlayerForm('Amy', 100)).toEqual([]);
    expect(validatePlayerForm(` ${'x'.repeat(60)} `, 1)).toEqual([]); // length is measured after trimming
  });

  it('requires a name of at most 60 characters', () => {
    expect(validatePlayerForm('', 100).map((e) => e.field)).toEqual(['name']);
    expect(validatePlayerForm('   ', 100).map((e) => e.field)).toEqual(['name']);
    expect(validatePlayerForm('x'.repeat(61), 100).map((e) => e.field)).toEqual(['name']);
  });

  it('requires a base price of at least 1', () => {
    expect(validatePlayerForm('Amy', 0).map((e) => e.field)).toEqual(['basePrice']);
    expect(validatePlayerForm('Amy', NaN).map((e) => e.field)).toEqual(['basePrice']);
    expect(validatePlayerForm('', NaN).map((e) => e.field)).toEqual(['name', 'basePrice']);
  });
});

describe('validateConfig', () => {
  it('accepts the defaults and the inclusive bounds', () => {
    expect(validateConfig(6, 8, 3000, 100)).toEqual([]);
    expect(validateConfig(2, 3, 100, 0)).toEqual([]);
    expect(validateConfig(20, 15, 3000, 100)).toEqual([]);
  });

  it('rejects out-of-range or fractional team and squad counts', () => {
    for (const teams of [1, 21, 2.5, NaN]) {
      expect(validateConfig(teams, 8, 3000, 100).map((e) => e.field)).toEqual(['totalTeams']);
    }
    for (const perTeam of [2, 16, 7.5, NaN]) {
      expect(validateConfig(6, perTeam, 3000, 100).map((e) => e.field)).toEqual(['playersPerTeam']);
    }
  });

  it('rejects a budget under 100 and a negative reserve', () => {
    expect(validateConfig(6, 8, 99, 0).map((e) => e.field)).toEqual(['budget']);
    expect(validateConfig(6, 8, NaN, 0).map((e) => e.field)).toEqual(['budget']);
    expect(validateConfig(6, 8, 3000, -1).map((e) => e.field)).toEqual(['minBidReserve']);
    expect(validateConfig(6, 8, 3000, NaN).map((e) => e.field)).toEqual(['minBidReserve']);
  });

  it('rejects a reserve the budget cannot cover for a whole squad', () => {
    expect(validateConfig(6, 8, 700, 100)).toEqual([]); // 7 slots × 100 = 700, exactly covered
    const errors = validateConfig(6, 8, 600, 100);
    expect(errors.map((e) => e.field)).toEqual(['minBidReserve']);
    expect(errors[0].message).toContain('Total reserve exceeds budget');
  });

  it('only runs the reserve-vs-budget check once the fields are individually valid', () => {
    expect(validateConfig(1, 8, 600, 100).map((e) => e.field)).toEqual(['totalTeams']);
  });
});

describe('normaliseConfig', () => {
  it('trims the tournament and category names and leaves everything else alone', () => {
    const base = cfg({ tournamentName: '  Summer Cup ' });
    const messy = { ...base, categories: base.categories.map((c, i) => (i === 0 ? { ...c, name: ' Gold  ' } : c)) };
    expect(normaliseConfig(messy)).toEqual(cfg({ tournamentName: 'Summer Cup' }));
    expect(normaliseConfig(cfg({ tournamentName: '   ' })).tournamentName).toBe('');
  });

  it('does not change the config it was given', () => {
    const messy = cfg({ tournamentName: ' T ' });
    normaliseConfig(messy);
    expect(messy.tournamentName).toBe(' T ');
  });
});

describe('getCategoryRenames', () => {
  const cats = cfg().categories;
  const named = (...names: string[]) => names.map((name, i) => ({ ...cats[i % cats.length], name }));

  it('maps a renamed slot from its old name to its new one', () => {
    expect([...getCategoryRenames(cats, named('Platinum', 'Silver', 'Bronze'))]).toEqual([['Gold', 'Platinum']]);
  });

  it('treats a pure reorder as no rename at all', () => {
    expect(getCategoryRenames(cats, named('Bronze', 'Gold', 'Silver')).size).toBe(0);
  });

  it('picks up a name that only lost its stray spaces', () => {
    expect([...getCategoryRenames(named('Gold ', 'Silver', 'Bronze'), cats)]).toEqual([['Gold ', 'Gold']]);
  });

  it('ignores slots that were added or removed', () => {
    expect(getCategoryRenames(cats, named('Gold', 'Silver', 'Bronze', 'Iron')).size).toBe(0);
    expect(getCategoryRenames(cats, named('Gold', 'Silver')).size).toBe(0);
  });
});

describe('validateConfigEdit', () => {
  const teams = [team(1), team(2), team(3)];
  // Team 1 has spent 520 on 1 Gold + 2 Bronze; team 2 has spent 250 on 1 Silver.
  const sales = [
    sold(1, 1, 'Gold', 300), sold(2, 1, 'Bronze', 120), sold(3, 2, 'Silver', 250), sold(4, 1, 'Bronze', 100),
  ];
  const withCat = (name: string, change: Partial<TournamentConfig['categories'][number]>) =>
    cfg({ categories: cfg().categories.map((c) => (c.name === name ? { ...c, ...change } : c)) });

  it('accepts an edit that changes nothing, and any edit before the first sale', () => {
    expect(validateConfigEdit(cfg(), cfg(), teams, sales)).toEqual([]);
    expect(validateConfigEdit(cfg(), cfg({ budget: 100 }), teams, [])).toEqual([]);
  });

  it('refuses a budget below what a team has already spent, naming the team', () => {
    expect(validateConfigEdit(cfg(), cfg({ budget: 520 }), teams, sales)).toEqual([]);
    expect(validateConfigEdit(cfg(), cfg({ budget: 519 }), teams, sales)).toEqual([
      { field: 'budget', message: 'Budget cannot go below 520 pts — Team 1 has already spent that much.' },
    ]);
  });

  it('refuses a category maximum below what a team already holds', () => {
    expect(validateConfigEdit(cfg(), withCat('Bronze', { max: 2 }), teams, sales)).toEqual([]);
    expect(validateConfigEdit(cfg(), withCat('Bronze', { max: 1 }), teams, sales)).toEqual([
      { field: 'cat_max_2', message: 'Max cannot go below 2 — Team 1 already has 2 Bronze players.' },
    ]);
  });

  it('treats a maximum of 0 as unlimited', () => {
    expect(validateConfigEdit(cfg(), withCat('Gold', { max: 0 }), teams, sales)).toEqual([]);
  });

  it('counts sales under the new name when a category is renamed in the same edit', () => {
    const errors = validateConfigEdit(cfg(), withCat('Bronze', { name: 'Iron', max: 1 }), teams, sales);
    expect(errors).toEqual([
      { field: 'cat_max_2', message: 'Max cannot go below 2 — Team 1 already has 2 Iron players.' },
    ]);
  });

  it('follows a reordered category to its new slot', () => {
    const [gold, silver, bronze] = withCat('Bronze', { max: 1 }).categories;
    const errors = validateConfigEdit(cfg(), cfg({ categories: [bronze, gold, silver] }), teams, sales);
    expect(errors.map((e) => e.field)).toEqual(['cat_max_0']);
  });

  it('reports the budget and the category together', () => {
    const edited = { ...withCat('Bronze', { max: 1 }), budget: 400 };
    expect(validateConfigEdit(cfg(), edited, teams, sales).map((e) => e.field)).toEqual(['budget', 'cat_max_2']);
  });

  it('labels an unnamed team the way the rest of the app does', () => {
    const unnamed = [{ ...team(1), name: '  ' }, team(2), team(3)];
    expect(validateConfigEdit(cfg(), cfg({ budget: 500 }), unnamed, sales)[0].message).toContain('Team 1 has already spent');
  });

  it('has nothing to check in draft mode', () => {
    expect(validateConfigEdit(cfg(), cfg({ mode: 'draft', budget: 100 }), teams, sales)).toEqual([]);
  });
});

describe('auction stage', () => {
  const teams = [team(1), team(2)];
  const stage = (overrides: Partial<AuctionStage> = {}): AuctionStage => ({
    playerId: 7, currentBid: 100, leadingTeamId: null, log: [], history: [], ...overrides,
  });

  it('resolves the staged player from the pool', () => {
    const p = player(7);
    expect(getStagePlayer(stage(), [player(6), p], teams)).toBe(p);
    expect(getStagePlayer(stage({ leadingTeamId: 2 }), [p], teams)).toBe(p);
  });

  it('is null when there is no stage', () => {
    expect(getStagePlayer(null, [player(7)], teams)).toBeNull();
  });

  it('is null when the player is gone or no longer pending', () => {
    expect(getStagePlayer(stage(), [player(6)], teams)).toBeNull();
    expect(getStagePlayer(stage(), [player(7, 'sold')], teams)).toBeNull();
    expect(getStagePlayer(stage(), [player(7, 'unsold')], teams)).toBeNull();
  });

  it('is null when the leading team no longer exists', () => {
    expect(getStagePlayer(stage({ leadingTeamId: 9 }), [player(7)], teams)).toBeNull();
  });

  it('toBiddingPayload carries the live player and bid, not the undo stack', () => {
    const p = player(7);
    const log = [{ teamId: 2, teamName: 'Team 2', teamColor: '#ffffff', bid: 120 }];
    const s = stage({ currentBid: 120, leadingTeamId: 2, log, history: [{ bid: 100, teamId: null }] });
    expect(toBiddingPayload(s, p)).toEqual({ player: p, currentBid: 120, leadingTeamId: 2, log });
  });
});
