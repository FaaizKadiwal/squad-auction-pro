import { describe, it, expect } from 'vitest';
import type { Player, SoldPlayer, Team, TournamentConfig } from '@/types';
import { parseCsvRows } from '@/utils/csvImport';
import {
  buildAuctionCsv, buildAuctionJson, csvEscape, fileBase, withUtf8Bom, type AuctionExportInput,
} from '@/utils/export';

const config: TournamentConfig = {
  tournamentName: 'Summer Cup', mode: 'auction', totalTeams: 2, playersPerTeam: 4,
  budget: 1000, minBidReserve: 100, logoBase64: null,
  categories: [
    { name: 'Gold',   color: '#ffd700', bgColor: '#2a1f00', min: 0, max: 0, draftCount: 1 },
    { name: 'Silver', color: '#c0c0c0', bgColor: '#1a1a2a', min: 0, max: 0, draftCount: 2 },
  ],
};

const teams: Team[] = [
  { id: 1, name: 'Lions', captain: 'Cap One', color: '#e63946', logoBase64: null, captainBase64: null },
  { id: 2, name: '',      captain: '',        color: '#2a9d8f', logoBase64: null, captainBase64: null }, // unnamed
];

function player(id: number, name: string, category: string, basePrice: number, status: Player['status'] = 'pending'): Player {
  return { id, name, description: '', category, basePrice, status, photoBase64: null };
}

function sale(p: Player, teamId: number, finalPrice: number, soldAt?: string): SoldPlayer {
  const team = teams.find((t) => t.id === teamId)!;
  return { ...p, status: 'sold', teamId, teamName: team.name, teamColor: team.color, finalPrice, soldAt };
}

// Sale order: Cara (team 2), Amy (team 1), "Smith, Bo" (team 1). Dee and Eve were not sold.
const amy  = player(1, 'Amy', 'Gold', 200);
const bo   = player(2, 'Smith, Bo', 'Silver', 100);
const cara = player(3, 'Cara', 'Silver', 100);
const dee  = player(4, 'Dee', 'Silver', 50);
const eve  = player(5, 'Eve "The Wall"', 'Gold', 200);

const input: AuctionExportInput = {
  config,
  teams,
  players: [amy, bo, cara, dee, eve].map((p) => ([1, 2, 3].includes(p.id) ? { ...p, status: 'sold' as const } : p)),
  soldPlayers: [
    sale(cara, 2, 150, '2026-12-15T10:00:00.000Z'),
    sale(amy, 1, 420, '2026-12-15T10:05:00.000Z'),
    sale(bo, 1, 100),
  ],
  generatedAt: '2026-12-15T11:00:00.000Z',
};

describe('csvEscape / fileBase', () => {
  it('quotes only the fields that need it', () => {
    expect(csvEscape('plain')).toBe('plain');
    expect(csvEscape('a,b')).toBe('"a,b"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape('line1\nline2')).toBe('"line1\nline2"');
    expect(csvEscape('line1\rline2')).toBe('"line1\rline2"');
  });

  it('writes text a spreadsheet would run as a formula as plain text', () => {
    expect(csvEscape('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(csvEscape('@handle')).toBe("'@handle");
    expect(csvEscape('+1 extra')).toBe("'+1 extra");
    expect(csvEscape('-Sam-')).toBe("'-Sam-");
    expect(csvEscape('=1,2')).toBe('"\'=1,2"'); // guarded, then quoted for its comma
    expect(csvEscape('A=B')).toBe('A=B');       // only the first character matters
  });

  it('leaves plain numbers alone, signed or not', () => {
    expect(csvEscape('420')).toBe('420');
    expect(csvEscape('-5')).toBe('-5');
    expect(csvEscape('+12.5')).toBe('+12.5');
  });

  it('builds a filename-safe stem, falling back when the name is empty or blank', () => {
    expect(fileBase('Summer Cup 2026', 'auction')).toBe('Summer_Cup_2026');
    expect(fileBase('U-19 / Finals!', 'auction')).toBe('U-19_Finals_');
    expect(fileBase('  Summer Cup ', 'auction')).toBe('Summer_Cup');
    expect(fileBase('', 'auction')).toBe('auction');
    expect(fileBase('   ', 'auction')).toBe('auction');
  });
});

describe('withUtf8Bom', () => {
  const BOM = String.fromCharCode(0xfeff);

  it('puts one byte-order mark in front, never two', () => {
    expect(withUtf8Bom('a,b')).toBe(`${BOM}a,b`);
    expect(withUtf8Bom(withUtf8Bom('a,b'))).toBe(`${BOM}a,b`);
  });

  it('still reads back through the CSV parser', () => {
    expect(parseCsvRows(withUtf8Bom(buildAuctionCsv(input)))[0][0]).toBe('Lot');
  });
});

describe('buildAuctionCsv', () => {
  const rows = parseCsvRows(buildAuctionCsv(input));

  it('has a header and one row per pool player', () => {
    expect(rows[0]).toEqual(['Lot', 'Player', 'Category', 'Base Price', 'Status', 'Team', 'Captain', 'Final Price', 'Time']);
    expect(rows).toHaveLength(1 + 5);
  });

  it('lists the sales first, in sale order, numbered as lots', () => {
    expect(rows[1]).toEqual(['1', 'Cara', 'Silver', '100', 'Sold', 'Team 2', '', '150', '2026-12-15T10:00:00.000Z']);
    expect(rows[2]).toEqual(['2', 'Amy', 'Gold', '200', 'Sold', 'Lions', 'Cap One', '420', '2026-12-15T10:05:00.000Z']);
    expect(rows[3]).toEqual(['3', 'Smith, Bo', 'Silver', '100', 'Sold', 'Lions', 'Cap One', '100', '']);
  });

  it('then lists the players nobody bought, with no lot, team or price', () => {
    expect(rows[4]).toEqual(['', 'Dee', 'Silver', '50', 'Not sold', '', '', '', '']);
    expect(rows[5]).toEqual(['', 'Eve "The Wall"', 'Gold', '200', 'Not sold', '', '', '', '']);
  });

  it('survives commas and quotes in names (round-trips through the parser)', () => {
    const csv = buildAuctionCsv(input);
    expect(csv).toContain('"Smith, Bo"');
    expect(csv).toContain('"Eve ""The Wall"""');
    expect(csv.split('\r\n')).toHaveLength(6);
  });

  it('cannot be used to plant a formula through a player or team name', () => {
    const trap = player(9, '=HYPERLINK("http://example.com","Click")', 'Gold', 200);
    const rows = parseCsvRows(buildAuctionCsv({ ...input, players: [trap], soldPlayers: [] }));
    expect(rows[1][1]).toBe('\'=HYPERLINK("http://example.com","Click")');
  });

  it('writes prices as plain numbers, never locale-formatted', () => {
    const big = { ...input, soldPlayers: [sale(amy, 1, 12500)], players: [{ ...amy, status: 'sold' as const }] };
    expect(parseCsvRows(buildAuctionCsv(big))[1][7]).toBe('12500');
  });

  it('is just the header for an empty tournament', () => {
    expect(buildAuctionCsv({ ...input, players: [], soldPlayers: [] }).split('\r\n')).toHaveLength(1);
  });

  it('trusts the sale list over a stale pool status', () => {
    // Dee is flagged sold in the pool but has no sale record → still "Not sold".
    const stale = { ...input, players: input.players.map((p) => (p.id === 4 ? { ...p, status: 'sold' as const } : p)) };
    const out = parseCsvRows(buildAuctionCsv(stale));
    expect(out.find((r) => r[1] === 'Dee')?.[4]).toBe('Not sold');
  });
});

describe('buildAuctionJson', () => {
  const out = JSON.parse(buildAuctionJson(input));

  it('carries the tournament header and totals', () => {
    expect(out.tournament).toBe('Summer Cup');
    expect(out.mode).toBe('auction');
    expect(out.generatedAt).toBe('2026-12-15T11:00:00.000Z');
    expect(out.budget).toBe(1000);
    expect(out.totals).toEqual({ sold: 3, slots: 6, spent: 670 });
  });

  it('gives each team its roster and budget position', () => {
    expect(out.rosters).toEqual([
      {
        team: 'Lions', captain: 'Cap One', spent: 520, remaining: 480,
        players: [
          { name: 'Amy', category: 'Gold', basePrice: 200, price: 420 },
          { name: 'Smith, Bo', category: 'Silver', basePrice: 100, price: 100 },
        ],
      },
      {
        team: 'Team 2', captain: null, spent: 150, remaining: 850,
        players: [{ name: 'Cara', category: 'Silver', basePrice: 100, price: 150 }],
      },
    ]);
  });

  it('keeps the sale history in order, with a null timestamp when none was recorded', () => {
    expect(out.history.map((h: { lot: number; player: string; team: string; price: number }) =>
      [h.lot, h.player, h.team, h.price])).toEqual([[1, 'Cara', 'Team 2', 150], [2, 'Amy', 'Lions', 420], [3, 'Smith, Bo', 'Lions', 100]]);
    expect(out.history[0].timestamp).toBe('2026-12-15T10:00:00.000Z');
    expect(out.history[2].timestamp).toBeNull();
  });

  it('lists the players not sold', () => {
    expect(out.notSold).toEqual([
      { name: 'Dee', category: 'Silver', basePrice: 50 },
      { name: 'Eve "The Wall"', category: 'Gold', basePrice: 200 },
    ]);
  });

  it('spent across rosters equals the total', () => {
    const sum = out.rosters.reduce((n: number, r: { spent: number }) => n + r.spent, 0);
    expect(sum).toBe(out.totals.spent);
  });
});
