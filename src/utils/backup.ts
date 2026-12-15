import type { TournamentConfig, Team, Player, SoldPlayer } from '@/types';
import type { DraftPhase, DraftState } from '@/types/draft';
import type { RulesDoc } from '@/types/rules';
import { APP_NAME, getMode } from '@/constants/auction';
import { initialDraftState } from '@/utils/draft';

/** Bumped when the persisted shape changes in a way that breaks older backups. */
export const BACKUP_SCHEMA_VERSION = 1;
const APP_TAG = 'squad-auction-pro';
/** Tags written under the app's earlier names — backups made then must still import. */
const LEGACY_APP_TAGS: readonly string[] = ['cricket-auction-pro'];

/** A full, portable snapshot of a tournament (spec §2.19 — complete state, not just results). */
export interface BackupData {
  app: string;
  schemaVersion: number;
  exportedAt: string;
  config: TournamentConfig;
  teams: Team[];
  players: Player[];
  soldPlayers: SoldPlayer[];
  draftState: DraftState | null;
  /** The organiser's rules. Absent from backups made before custom rules existed — treat as "none written". */
  rules?: RulesDoc;
}

export interface BackupInput {
  config: TournamentConfig;
  teams: Team[];
  players: Player[];
  soldPlayers: SoldPlayer[];
  draftState: DraftState | null;
  rules: RulesDoc;
  exportedAt: string; // ISO — caller owns the Date side effect
}

export function buildBackup(input: BackupInput): string {
  const data: BackupData = {
    app: APP_TAG,
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: input.exportedAt,
    config: input.config,
    teams: input.teams,
    players: input.players,
    soldPlayers: input.soldPlayers,
    draftState: input.draftState,
    rules: input.rules,
  };
  return JSON.stringify(data, null, 2);
}

const DRAFT_PHASES: readonly DraftPhase[] = ['captains', 'order', 'preview', 'drafting', 'finalized'];

/**
 * The backup's draft state if the Draft tab can run it — a known phase and a
 * base order that is exactly the backup's teams — otherwise null. Seeds missing
 * from an older backup are read as "not recorded".
 */
function readDraftState(raw: unknown, teams: Team[]): DraftState | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<DraftState>;
  const phase = DRAFT_PHASES.find((p) => p === s.phase);
  if (!phase || !Array.isArray(s.baseOrder)) return null;
  const teamIds = new Set(teams.map((t) => t?.id));
  const order = s.baseOrder;
  if (order.length !== teamIds.size || new Set(order).size !== order.length || !order.every((id) => teamIds.has(id))) {
    return null;
  }
  return {
    phase,
    baseOrder: order,
    seed: typeof s.seed === 'string' ? s.seed : '',
    captainSeed: typeof s.captainSeed === 'string' ? s.captainSeed : '',
  };
}

/** Parse + validate a backup file's structure and schema version before it may be loaded (§2.19.2). */
export function parseBackup(json: string): { ok: true; data: BackupData } | { ok: false; error: string } {
  let d: unknown;
  try {
    d = JSON.parse(json);
  } catch {
    return { ok: false, error: 'That file is not valid JSON.' };
  }
  const b = d as Partial<BackupData>;
  if (!b || typeof b.app !== 'string' || (b.app !== APP_TAG && !LEGACY_APP_TAGS.includes(b.app))) {
    return { ok: false, error: `This is not a ${APP_NAME} backup file.` };
  }
  if (typeof b.schemaVersion !== 'number' || b.schemaVersion > BACKUP_SCHEMA_VERSION) {
    return { ok: false, error: `Unsupported backup version (${b.schemaVersion}). This app supports up to v${BACKUP_SCHEMA_VERSION}.` };
  }
  if (!b.config || !Array.isArray(b.teams) || !Array.isArray(b.players) || !Array.isArray(b.soldPlayers)) {
    return { ok: false, error: 'The backup is missing required data (config, teams, players, or picks).' };
  }

  // A draft tournament cannot run without its draft state — the Draft tab would
  // be blank. With no picks made a fresh one loses nothing; with picks made the
  // order they were made in cannot be rebuilt, so the file is refused.
  let draftState: DraftState | null = b.draftState ?? null;
  if (getMode(b.config) === 'draft') {
    draftState = readDraftState(b.draftState, b.teams);
    if (!draftState) {
      if (b.soldPlayers.length > 0) {
        return { ok: false, error: 'This draft backup has picks but no usable pick order, so it cannot be restored.' };
      }
      draftState = initialDraftState(b.teams);
    }
  }
  return { ok: true, data: { ...(b as BackupData), draftState } };
}
