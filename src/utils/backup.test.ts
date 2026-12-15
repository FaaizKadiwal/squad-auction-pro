import { describe, it, expect } from 'vitest';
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
});
