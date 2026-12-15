import { describe, it, expect } from 'vitest';
import type { Team } from '@/types';
import { APP_NAME, DEFAULT_CONFIG } from '@/constants/auction';
import { BACKUP_SCHEMA_VERSION, buildBackup, parseBackup, type BackupInput } from '@/utils/backup';

const input: BackupInput = {
  config: { ...DEFAULT_CONFIG, tournamentName: 'Summer Cup' },
  teams: [],
  players: [],
  soldPlayers: [],
  draftState: null,
  rules: { text: '# Eligibility\nRegister first.', showBuiltIn: false },
  exportedAt: '2026-12-15T10:00:00.000Z',
};

describe('buildBackup', () => {
  it('writes the current app tag, schema version and the organiser\'s rules', () => {
    const data = JSON.parse(buildBackup(input));
    expect(data.app).toBe('squad-auction-pro');
    expect(data.schemaVersion).toBe(BACKUP_SCHEMA_VERSION);
    expect(data.exportedAt).toBe('2026-12-15T10:00:00.000Z');
    expect(data.rules).toEqual(input.rules);
  });

  it('round-trips through parseBackup', () => {
    const result = parseBackup(buildBackup(input));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.data.config.tournamentName).toBe('Summer Cup');
      expect(result.data.rules).toEqual(input.rules);
    }
  });
});

describe('parseBackup', () => {
  const raw = () => JSON.parse(buildBackup(input));

  it('still accepts backups written under the app\'s earlier name', () => {
    const legacy = { ...raw(), app: 'cricket-auction-pro' };
    delete legacy.rules; // those backups predate custom rules
    const result = parseBackup(JSON.stringify(legacy));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.data.rules).toBeUndefined();
  });

  it('rejects a file from another app, naming this one', () => {
    for (const app of ['some-other-app', undefined, 42]) {
      const result = parseBackup(JSON.stringify({ ...raw(), app }));
      expect(result).toEqual({ ok: false, error: `This is not a ${APP_NAME} backup file.` });
    }
    expect(parseBackup('null').ok).toBe(false);
  });

  it('rejects invalid JSON', () => {
    expect(parseBackup('{not json')).toEqual({ ok: false, error: 'That file is not valid JSON.' });
  });

  it('rejects a newer schema version and a missing one', () => {
    expect(parseBackup(JSON.stringify({ ...raw(), schemaVersion: BACKUP_SCHEMA_VERSION + 1 })).ok).toBe(false);
    expect(parseBackup(JSON.stringify({ ...raw(), schemaVersion: undefined })).ok).toBe(false);
  });

  it('rejects a backup missing its core data', () => {
    for (const key of ['config', 'teams', 'players', 'soldPlayers']) {
      const broken = raw();
      delete broken[key];
      const result = parseBackup(JSON.stringify(broken));
      expect(result.ok).toBe(false);
    }
  });

  it('reads an auction backup with no draft state as having none', () => {
    const noDraft = raw();
    delete noDraft.draftState;
    const result = parseBackup(JSON.stringify(noDraft));
    expect(result.ok && result.data.draftState).toBeNull();
  });
});

describe('parseBackup — draft tournaments', () => {
  const team = (id: number): Team => ({
    id, name: `Team ${id}`, captain: `C${id}`, color: '#ffffff', logoBase64: null, captainBase64: null,
  });
  const draftInput: BackupInput = {
    ...input,
    config: { ...DEFAULT_CONFIG, tournamentName: 'Summer Draft', mode: 'draft', totalTeams: 3 },
    teams: [team(1), team(2), team(3)],
    draftState: { phase: 'drafting', baseOrder: [3, 1, 2], seed: 'a1b2c3d4e5f60718', captainSeed: '0badc0de87654321' },
  };
  const pick = {
    id: 1, name: 'Amy', description: '', category: 'Gold', basePrice: 0, status: 'sold', photoBase64: null,
    teamId: 3, teamName: 'Team 3', teamColor: '#ffffff', finalPrice: 0,
  };
  /** The draft backup with its draft state (and optionally its picks) replaced. */
  const withDraftState = (draftState: unknown, soldPlayers: unknown[] = []) =>
    JSON.stringify({ ...JSON.parse(buildBackup(draftInput)), draftState, soldPlayers });
  const fresh = { phase: 'captains', baseOrder: [1, 2, 3], seed: '', captainSeed: '' };

  it('keeps a usable draft state exactly as it was saved', () => {
    const result = parseBackup(withDraftState(draftInput.draftState, [pick]));
    expect(result.ok && result.data.draftState).toEqual(draftInput.draftState);
  });

  it('starts a draft with no picks at the captain draw when its draft state is missing', () => {
    for (const missing of [null, undefined, 'nope', 42]) {
      const result = parseBackup(withDraftState(missing));
      expect(result.ok && result.data.draftState).toEqual(fresh);
    }
  });

  it('treats a draft state the Draft tab could not run as missing', () => {
    const unusable = [
      { phase: 'drafting' },                        // no base order
      { phase: 'warp', baseOrder: [1, 2, 3] },      // unknown phase
      { phase: 'order', baseOrder: [1, 2] },        // a team short
      { phase: 'order', baseOrder: [1, 1, 2] },     // a team twice
      { phase: 'order', baseOrder: [1, 2, 9] },     // a team that does not exist
    ];
    for (const state of unusable) {
      const result = parseBackup(withDraftState(state));
      expect(result.ok && result.data.draftState).toEqual(fresh);
    }
  });

  it('refuses a draft that has picks but no usable pick order', () => {
    for (const state of [null, { phase: 'drafting', baseOrder: [1, 2] }]) {
      const result = parseBackup(withDraftState(state, [pick]));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toContain('pick order');
    }
  });

  it('reads seeds missing from an older backup as not recorded', () => {
    const result = parseBackup(withDraftState({ phase: 'preview', baseOrder: [2, 3, 1] }));
    expect(result.ok && result.data.draftState).toEqual({ phase: 'preview', baseOrder: [2, 3, 1], seed: '', captainSeed: '' });
  });
});
