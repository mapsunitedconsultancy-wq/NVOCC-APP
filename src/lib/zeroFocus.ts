/**
 * Round 11c fix 4 (E5): a number box that shows "0" is selected when it gets focus, so the first digit typed replaces the 0
 * instead of being added after it ("05000"). Boxes that hold any other value are left alone.
 */
export function isZeroValue(value: string | null | undefined): boolean {
  return /^0+(\.0*)?$/.test(String(value ?? '').trim());
}

export function selectZeroOnFocus(target: EventTarget | null): void {
  const el = target as HTMLInputElement | null;
  if (!el || typeof el.tagName !== 'string' || el.tagName !== 'INPUT') return;
  if (el.type !== 'number' || el.readOnly || el.disabled) return;
  if (isZeroValue(el.value)) {
    try { el.select(); } catch { /* some browsers refuse select() on a number box: nothing to do */ }
  }
}
