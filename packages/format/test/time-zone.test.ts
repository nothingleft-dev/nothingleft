import { describe, expect, test } from 'bun:test';
import { LEGACY_TIME_ZONES } from '../src/legacy-time-zones.ts';
import { canonicalTimeZone } from '../src/time-zone.ts';

describe('canonicalTimeZone', () => {
  test('a legacy link name becomes its current zone', () => {
    expect(canonicalTimeZone('Asia/Calcutta')).toBe('Asia/Kolkata');
    expect(canonicalTimeZone('Europe/Kiev')).toBe('Europe/Kyiv');
    expect(canonicalTimeZone('Asia/Saigon')).toBe('Asia/Ho_Chi_Minh');
    expect(canonicalTimeZone('US/Eastern')).toBe('America/New_York');
  });

  test('a current zone, UTC and an unknown name pass through unchanged', () => {
    expect(canonicalTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
    expect(canonicalTimeZone('Europe/Amsterdam')).toBe('Europe/Amsterdam');
    expect(canonicalTimeZone('UTC')).toBe('UTC');
    expect(canonicalTimeZone('Mars/Olympus_Mons')).toBe('Mars/Olympus_Mons');
  });

  test('every legacy name maps straight to a current zone the runtime knows', () => {
    for (const current of LEGACY_TIME_ZONES.values()) {
      expect(LEGACY_TIME_ZONES.has(current)).toBe(false);
      expect(() => new Intl.DateTimeFormat('en', { timeZone: current })).not.toThrow();
    }
  });
});
