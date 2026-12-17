import { describe, it, expect } from 'vitest';
import { readableOnDark } from '@/utils/color';

describe('team colours as text', () => {
  it('leaves a colour alone when it already reads on the dark surfaces', () => {
    expect(readableOnDark('#00d4ff')).toBe('#00d4ff');
    expect(readableOnDark('#FFD700')).toBe('#FFD700');
  });

  it('lightens a black or navy team until it can be read', () => {
    for (const hex of ['#000000', '#1a1a1a', '#10203f']) {
      expect(readableOnDark(hex)).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    }
  });

  it('passes through what it cannot parse', () => {
    expect(readableOnDark(undefined)).toBeUndefined();
    expect(readableOnDark('teal')).toBe('teal');
  });
});
