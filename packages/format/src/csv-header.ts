/** `Test failed` → `test_failed`; empty when the name has no letter or digit. */
export function csvId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
}

/** Each header kept unless already taken (by an earlier one or by `reserved`), else given `_2`, `_3`… */
export function uniqueCsvHeaders(headers: readonly string[], reserved: readonly string[] = []): string[] {
  const taken = new Set(reserved);
  return headers.map(header => {
    let id = header;
    for (let n = 2; taken.has(id); n += 1) id = `${header}_${n}`;
    taken.add(id);
    return id;
  });
}
