import { describe, it, expect } from 'vitest';
import type { TournamentConfig } from '@/types';
import {
  BID_INCREMENTS, DEFAULT_CONFIG, getActiveIncrement, describeBidTiers,
  getSquadSize, getTotalSlots, getMode, getCategoryStyle, getCategoryNames, getTabs,
} from '@/constants/auction';

describe('getActiveIncrement', () => {
  it('switches tier exactly at each threshold', () => {
    expect(getActiveIncrement(0)).toBe(20);
    expect(getActiveIncrement(399)).toBe(20);
    expect(getActiveIncrement(400)).toBe(50);
    expect(getActiveIncrement(999)).toBe(50);
    expect(getActiveIncrement(1000)).toBe(100);
    expect(getActiveIncrement(1999)).toBe(100);
    expect(getActiveIncrement(2000)).toBe(200);
    expect(getActiveIncrement(1_000_000)).toBe(200);
  });

  it('only ever returns a listed increment, and never steps down as the bid rises', () => {
    let previous = 0;
    for (let bid = 0; bid <= 5000; bid += 10) {
      const inc = getActiveIncrement(bid);
      expect(BID_INCREMENTS).toContain(inc);
      expect(inc).toBeGreaterThanOrEqual(previous);
      previous = inc;
    }
  });
});

describe('describeBidTiers', () => {
  it('describes every tier with the increment the engine actually applies', () => {
    const n = (v: number) => v.toLocaleString(); // same formatting the rules page uses
    expect(describeBidTiers()).toEqual([
      `${n(0)}–${n(399)} pts → +20`,
      `${n(400)}–${n(999)} pts → +50`,
      `${n(1000)}–${n(1999)} pts → +100`,
      `${n(2000)}+ pts → +200`,
    ]);
  });
});

describe('config helpers', () => {
  it('derives squad size and total slots without the captain', () => {
    expect(getSquadSize(DEFAULT_CONFIG)).toBe(7);
    expect(getTotalSlots(DEFAULT_CONFIG)).toBe(42);
  });

  it('getMode falls back to auction for configs saved before modes existed', () => {
    const legacy: Partial<TournamentConfig> = { ...DEFAULT_CONFIG };
    delete legacy.mode;
    expect(getMode(legacy as TournamentConfig)).toBe('auction');
    expect(getMode({ ...DEFAULT_CONFIG, mode: 'draft' })).toBe('draft');
  });

  it('getCategoryStyle falls back to neutral colours for an unknown category', () => {
    expect(getCategoryStyle(DEFAULT_CONFIG, 'Gold')).toEqual({ color: '#FFD700', bg: '#2a1f00' });
    expect(getCategoryStyle(DEFAULT_CONFIG, 'Platinum')).toEqual({ color: '#888888', bg: '#1a1a1a' });
  });

  it('getCategoryNames keeps the configured tier order', () => {
    expect(getCategoryNames(DEFAULT_CONFIG)).toEqual(['Gold', 'Silver', 'Bronze']);
  });

  it('getTabs swaps the middle tab by mode', () => {
    expect(getTabs('auction').map((t) => t.id)).toEqual(['setup', 'auction', 'squads', 'rules']);
    expect(getTabs('draft').map((t) => t.id)).toEqual(['setup', 'draft', 'squads', 'rules']);
  });
});
