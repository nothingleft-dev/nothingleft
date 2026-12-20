import { describe, expect, test } from 'bun:test';
import { csvId, uniqueCsvHeaders } from '../src/index.ts';

describe('csvId', () => {
  test('lowercases and joins words with an underscore', () => {
    expect(csvId('Test failed')).toBe('test_failed');
    expect(csvId("  Won't fix! ")).toBe('won_t_fix');
  });

  test('keeps letters beyond ASCII', () => {
    expect(csvId('Rechazado según QA')).toBe('rechazado_según_qa');
  });

  test('is empty when nothing is a letter or digit', () => {
    expect(csvId('🐛 — ✓')).toBe('');
  });
});

describe('uniqueCsvHeaders', () => {
  test('keeps distinct headers as they are', () => {
    expect(uniqueCsvHeaders(['opened', 'closed'])).toEqual(['opened', 'closed']);
  });

  test('numbers a repeat from 2', () => {
    expect(uniqueCsvHeaders(['test_failed', 'test_failed', 'test_failed'])).toEqual([
      'test_failed',
      'test_failed_2',
      'test_failed_3',
    ]);
  });

  test('steps around reserved headers and suffixes already in use', () => {
    expect(uniqueCsvHeaders(['user', 'closed_2', 'closed', 'closed'], ['user', 'username'])).toEqual([
      'user_2',
      'closed_2',
      'closed',
      'closed_3',
    ]);
  });
});
