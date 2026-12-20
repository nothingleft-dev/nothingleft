import { LEGACY_TIME_ZONES } from './legacy-time-zones.ts';

/** `Asia/Calcutta` → `Asia/Kolkata`. Browsers still report legacy names that Postgres can reject. */
export function canonicalTimeZone(name: string): string {
  return LEGACY_TIME_ZONES.get(name) ?? name;
}
