import type { TournamentConfig, Team, Player, SoldPlayer } from '@/types';
import type { DraftState } from '@/types/draft';
import { getTotalSlots } from '@/constants/auction';
import { getRoundSchedule, getPickCategory, getOpenRounds, getOpenRoundOrder } from '@/utils/draft';
import { getSquad, getSpent, getTotalSpent } from '@/utils/auction';
import { teamLabel, teamNameById } from '@/utils/format';

export interface DraftExportInput {
  config: TournamentConfig;
  teams: Team[];
  soldPlayers: SoldPlayer[];
  draftState: DraftState;
  generatedAt: string; // ISO timestamp — passed in (Date is a side effect the caller owns)
}

/**
 * One CSV field. Quoted when it contains a comma, quote or line break (RFC-4180).
 * Text a spreadsheet would run as a formula — a name starting with `=`, `+`, `-`,
 * `@`, a tab or a carriage return — gets a leading apostrophe so it stays text.
 * Plain numbers are left alone, so prices can still be summed.
 */
export function csvEscape(v: string): string {
  const isFormulaLike = /^[=+\-@\t\r]/.test(v) && !/^[+-]?\d+(\.\d+)?$/.test(v);
  const safe = isFormulaLike ? `'${v}` : v;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** Draft history as CSV — one row per pick, in pick order. */
export function buildDraftCsv({ config, teams, soldPlayers }: DraftExportInput): string {
  const schedule = getRoundSchedule(config);
  const T = config.totalTeams;
  const rows: string[][] = [['Pick', 'Round', 'Category', 'Team', 'Captain', 'Player', 'Time']];
  soldPlayers.forEach((sp, i) => {
    const r = Math.floor(i / T);
    const team = teams.find((t) => t.id === sp.teamId);
    rows.push([
      String(i + 1),
      String(r + 1),
      getPickCategory(schedule, r, sp),
      teamNameById(teams, sp.teamId),
      team?.captain ?? '',
      sp.name,
      sp.soldAt ?? '',
    ]);
  });
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

/** Full draft results as structured JSON — rosters + ordered history + provenance. */
export function buildDraftJson({ config, teams, soldPlayers, draftState, generatedAt }: DraftExportInput): string {
  const schedule = getRoundSchedule(config);
  const T = config.totalTeams;

  const history = soldPlayers.map((sp, i) => {
    const r = Math.floor(i / T);
    return {
      pick: i + 1,
      round: r + 1,
      category: getPickCategory(schedule, r, sp),
      team: teamNameById(teams, sp.teamId),
      player: sp.name,
      timestamp: sp.soldAt ?? null,
    };
  });

  const rosters = teams.map((team) => ({
    team: teamLabel(team),
    captain: team.captain || null,
    players: getSquad(team.id, soldPlayers).map((sp) => ({ name: sp.name, category: sp.category })),
  }));

  return JSON.stringify(
    {
      tournament: config.tournamentName,
      mode: 'draft',
      generatedAt,
      seed: draftState.seed,
      captainSeed: draftState.captainSeed,
      baseOrder: draftState.baseOrder.map((id) => teamNameById(teams, id)),
      ...(getOpenRounds(config) > 0 && {
        openRoundOrder: getOpenRoundOrder(draftState).map((id) => teamNameById(teams, id)),
      }),
      rosters,
      history,
    },
    null,
    2,
  );
}

// ─── Auction results ──────────────────────────────────────────────────────────

export interface AuctionExportInput {
  config: TournamentConfig;
  teams: Team[];
  players: Player[];        // the whole pool — players nobody bought are listed too
  soldPlayers: SoldPlayer[]; // in sale order
  generatedAt: string;      // ISO timestamp — passed in, as for the draft export
}

/** Pool players with no sale recorded, in pool order. `soldPlayers` is the source of truth. */
function getNotSold(players: Player[], soldPlayers: SoldPlayer[]): Player[] {
  const soldIds = new Set(soldPlayers.map((s) => s.id));
  return players.filter((p) => !soldIds.has(p.id));
}

/**
 * Auction results as CSV — one row per player: every sale in sale order (its
 * `Lot` number), then the players not sold. Prices are plain numbers so a
 * spreadsheet can sum or pivot them by team.
 */
export function buildAuctionCsv({ teams, players, soldPlayers }: AuctionExportInput): string {
  const rows: string[][] = [
    ['Lot', 'Player', 'Category', 'Base Price', 'Status', 'Team', 'Captain', 'Final Price', 'Time'],
  ];
  soldPlayers.forEach((sp, i) => {
    const team = teams.find((t) => t.id === sp.teamId);
    rows.push([
      String(i + 1),
      sp.name,
      sp.category,
      String(sp.basePrice),
      'Sold',
      teamNameById(teams, sp.teamId),
      team?.captain ?? '',
      String(sp.finalPrice),
      sp.soldAt ?? '',
    ]);
  });
  for (const p of getNotSold(players, soldPlayers)) {
    rows.push(['', p.name, p.category, String(p.basePrice), 'Not sold', '', '', '', '']);
  }
  return rows.map((row) => row.map(csvEscape).join(',')).join('\r\n');
}

/** Full auction results as structured JSON — totals, per-team rosters with budgets, and the ordered sale history. */
export function buildAuctionJson({ config, teams, players, soldPlayers, generatedAt }: AuctionExportInput): string {
  const rosters = teams.map((team) => {
    const spent = getSpent(team.id, soldPlayers);
    return {
      team: teamLabel(team),
      captain: team.captain || null,
      spent,
      remaining: config.budget - spent,
      players: getSquad(team.id, soldPlayers).map((sp) => ({
        name: sp.name, category: sp.category, basePrice: sp.basePrice, price: sp.finalPrice,
      })),
    };
  });

  const history = soldPlayers.map((sp, i) => ({
    lot: i + 1,
    player: sp.name,
    category: sp.category,
    basePrice: sp.basePrice,
    price: sp.finalPrice,
    team: teamNameById(teams, sp.teamId),
    timestamp: sp.soldAt ?? null,
  }));

  const notSold = getNotSold(players, soldPlayers).map((p) => ({
    name: p.name, category: p.category, basePrice: p.basePrice,
  }));

  return JSON.stringify(
    {
      tournament: config.tournamentName,
      mode: 'auction',
      generatedAt,
      budget: config.budget,
      totals: {
        sold: soldPlayers.length,
        slots: getTotalSlots(config),
        spent: getTotalSpent(soldPlayers),
      },
      rosters,
      history,
      notSold,
    },
    null,
    2,
  );
}

// ─── Files ────────────────────────────────────────────────────────────────────

/** A filename-safe stem from the tournament name (`Summer Cup 2026` → `Summer_Cup_2026`), or `fallback` when it has none. */
export function fileBase(tournamentName: string, fallback: string): string {
  return (tournamentName.trim() || fallback).replace(/[^\w-]+/g, '_') || fallback;
}

const UTF8_BOM = String.fromCharCode(0xfeff);

/** Text with a UTF-8 byte-order mark in front. Excel reads a CSV without one in the local code page, garbling accented and non-Latin names. */
export function withUtf8Bom(text: string): string {
  return text.startsWith(UTF8_BOM) ? text : UTF8_BOM + text;
}

/** Trigger a client-side file download. CSV files are written with a UTF-8 byte-order mark (see withUtf8Bom). */
export function downloadFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([mime.startsWith('text/csv') ? withUtf8Bom(content) : content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
