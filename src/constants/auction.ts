import type { Category, CategoryDefinition, TournamentConfig, TournamentMode, TabId } from '@/types';
import type { IconName } from '@/components/Icon/Icon';
import { OPEN_ROUND, OPEN_ROUND_STYLE } from '@/constants/draft';

// ─── App Identity ────────────────────────────────────────────────────────────

/** The product name, wherever the UI or an exported file shows it. (Storage keys keep their historical `cap_` prefix.) */
export const APP_NAME = 'Squad Auction Pro';

// ─── Default Categories ──────────────────────────────────────────────────────

export const DEFAULT_CATEGORIES: CategoryDefinition[] = [
  { name: 'Gold',   color: '#FFD700', bgColor: '#2a1f00', min: 0, max: 3, draftCount: 2 },
  { name: 'Silver', color: '#C0C0C0', bgColor: '#1a1a2a', min: 0, max: 4, draftCount: 3 },
  { name: 'Bronze', color: '#CD7F32', bgColor: '#1f0f00', min: 0, max: 4, draftCount: 2 },
];

// ─── Config Defaults ──────────────────────────────────────────────────────────

export const DEFAULT_CONFIG: TournamentConfig = {
  tournamentName: 'My Tournament',
  mode: 'auction',
  totalTeams: 6,
  playersPerTeam: 8, // including captain → squadSize = 7 (draftCounts 2+3+2 = 7)
  budget: 3000,
  minBidReserve: 100,
  categories: DEFAULT_CATEGORIES,
  logoBase64: null,
};

// ─── Derived Helpers ──────────────────────────────────────────────────────────

/** Auction picks per team = players per team − 1 (captain is pre-assigned) */
export function getSquadSize(config: TournamentConfig): number {
  return config.playersPerTeam - 1;
}

/** Total auctionable/draftable slots across the tournament = teams × squad size. */
export function getTotalSlots(config: TournamentConfig): number {
  return config.totalTeams * getSquadSize(config);
}

/** The tournament mode, tolerant of legacy configs saved before the field existed. */
export function getMode(config: TournamentConfig): TournamentMode {
  return config.mode ?? 'auction';
}

// ─── Category Helpers ────────────────────────────────────────────────────────

/** Look up a CategoryDefinition by its name from config. */
function getCategoryDef(
  config: TournamentConfig,
  categoryName: Category,
): CategoryDefinition | undefined {
  return config.categories.find((c) => c.name === categoryName);
}

/** Get category style (color + bg) by name from config. Fallback for unknown. */
export function getCategoryStyle(
  config: TournamentConfig,
  categoryName: Category,
): { color: string; bg: string } {
  if (categoryName === OPEN_ROUND) return OPEN_ROUND_STYLE;
  const def = getCategoryDef(config, categoryName);
  return def
    ? { color: def.color, bg: def.bgColor }
    : { color: '#888888', bg: '#1a1a1a' };
}

/** Get ordered list of category names from config. */
export function getCategoryNames(config: TournamentConfig): Category[] {
  return config.categories.map((c) => c.name);
}

// ─── Bid Increments ───────────────────────────────────────────────────────────

export const BID_INCREMENTS = [20, 50, 100, 200] as const;
export type BidIncrement = (typeof BID_INCREMENTS)[number];

/** Bid-threshold tiers: below each `upto` value the increment is `inc`. */
const BID_TIERS: { upto: number; inc: BidIncrement }[] = [
  { upto: 400,  inc: 20  },
  { upto: 1000, inc: 50  },
  { upto: 2000, inc: 100 },
  { upto: Infinity, inc: 200 },
];

/** Return the single active bid increment for the given current bid amount. */
export function getActiveIncrement(currentBid: number): BidIncrement {
  for (const tier of BID_TIERS) {
    if (currentBid < tier.upto) return tier.inc;
  }
  return 200;
}

/** Human-readable increment-tier lines derived from BID_TIERS (for the rules page/PDF). */
export function describeBidTiers(): string[] {
  const lines: string[] = [];
  let lower = 0;
  for (const tier of BID_TIERS) {
    if (tier.upto === Infinity) {
      lines.push(`${lower.toLocaleString()}+ pts → +${tier.inc}`);
    } else {
      lines.push(`${lower.toLocaleString()}–${(tier.upto - 1).toLocaleString()} pts → +${tier.inc}`);
      lower = tier.upto;
    }
  }
  return lines;
}

// ─── Default Team Colors ──────────────────────────────────────────────────────

export const DEFAULT_TEAM_COLORS: string[] = [
  '#e63946', '#f4a261', '#2a9d8f',
  '#e9c46a', '#a8dadc', '#c77dff',
  '#06d6a0', '#ef476f', '#ffd166',
  '#118ab2', '#073b4c', '#8ecae6',
  '#ffb703', '#fb8500', '#023047',
  '#219ebc', '#8338ec', '#3a86ff',
  '#ff006e', '#fb5607',
];

// ─── Magic Number Constants ─────────────────────────────────────────────────

export const MAX_LOG_ENTRIES = 60;
export const MAX_VISIBLE_BIDS = 8;
export const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10 MB
/** Below this many remaining points a team's budget is shown in the danger colour. */
export const LOW_BUDGET_THRESHOLD = 300;
/** Base price given to an imported auction player when the CSV omits a valid price (editable afterwards). */
export const IMPORT_FALLBACK_BASE_PRICE = 100;

// ─── Live Viewer Channel ──────────────────────────────────────────────────

export const LIVE_CHANNEL_NAME = 'cap_live_auction';
/** Channel for captain devices (see utils/remoteTransport.ts) — separate from the projector's. */
export const REMOTE_CHANNEL_NAME = 'cap_remote_control';

// ─── Storage Keys ─────────────────────────────────────────────────────────────

export const STORAGE_KEYS = {
  CONFIG:       'cap_config',
  TEAMS:        'cap_teams',
  PLAYERS:      'cap_players',
  SOLD_PLAYERS: 'cap_sold_players',
  ACTIVE_TAB:   'cap_tab',
  DRAFT:        'cap_draft',
  BIDDING:      'cap_bidding',
  RULES:        'cap_rules',
  REMOTE:       'cap_remote',
} as const;

// ─── Navigation Tabs ──────────────────────────────────────────────────────────

/** Navigation tabs for the current mode — the middle tab is Auction or Draft. */
export function getTabs(mode: TournamentMode): { id: TabId; label: string; icon: IconName }[] {
  const mid: { id: TabId; label: string; icon: IconName } = mode === 'draft'
    ? { id: 'draft',   label: 'Draft',   icon: 'layers' }
    : { id: 'auction', label: 'Auction', icon: 'gavel'  };
  return [
    { id: 'setup',  label: 'Setup',  icon: 'settings' },
    mid,
    { id: 'squads', label: 'Squads', icon: 'users'    },
    { id: 'rules',  label: 'Rules',  icon: 'list'     },
  ];
}
