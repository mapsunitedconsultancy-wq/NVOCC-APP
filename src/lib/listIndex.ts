/**
 * Fix 14 T6: quick look-ups in long lists (no rule lives here).
 *
 * `candidates(list, name, keysOf, keys)` gives the records of `list` that carry one of `keys`, in the list's own order.
 * The caller still runs its own full check on them, so the answer is the same as reading the whole list - only quicker.
 * The index of a list is kept as long as the list itself (the app never changes a saved list in place: every edit makes a
 * new one). A short list is returned as it is: reading it is quicker than indexing it.
 */
const SHORT = 40;
const kept = new WeakMap<object, Map<string, { length: number; index: Map<string, number[]> }>>();

export function candidates<T>(list: T[] | null | undefined, name: string, keysOf: (item: T) => string[], keys: string[]): T[] {
  const all = list || [];
  if (all.length < SHORT) return all;
  let byName = kept.get(all);
  if (!byName) kept.set(all, (byName = new Map()));
  let entry = byName.get(name);
  if (!entry || entry.length !== all.length) {
    const index = new Map<string, number[]>();
    all.forEach((item, i) => {
      if (!item) return;
      for (const k of new Set(keysOf(item))) {
        if (!k) continue;
        const at = index.get(k);
        if (at) at.push(i); else index.set(k, [i]);
      }
    });
    entry = { length: all.length, index };
    byName.set(name, entry);
  }
  const found = new Set<number>();
  for (const k of keys) if (k) for (const i of entry.index.get(k) || []) found.add(i);
  return [...found].sort((a, b) => a - b).map(i => all[i]!);
}

/** The same text worked on thousands of times gives its answer from memory. Only for pure text -> text functions. */
export function rememberText(work: (text: string) => string): (text: string) => string {
  const seen = new Map<string, string>();
  return text => {
    const known = seen.get(text);
    if (known !== undefined) return known;
    const out = work(text);
    if (seen.size > 20_000) seen.clear();
    seen.set(text, out);
    return out;
  };
}
