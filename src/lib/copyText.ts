/**
 * Fix 14 S9: the one way to copy text. Resolves true only when the text really is on the clipboard: a browser that refuses
 * (no permission, old browser, page not in front) used to show "Copied!" with nothing copied.
 */
export async function copyText(text: string): Promise<boolean> {
  try { if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(text); return true; } } catch { /* refused: the older way below is tried next */ }
  if (typeof document === 'undefined' || !document.execCommand) return false;
  const box = document.createElement('textarea');
  box.value = text; box.setAttribute('readonly', ''); box.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
  const had = document.activeElement as HTMLElement | null;
  document.body.appendChild(box); box.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; /* not supported: the caller says so */ }
  box.remove(); had?.focus?.();
  return ok;
}
/** What to tell the person when copying was refused. */
export const COPY_REFUSED = 'Your browser did not allow copying. Select the text and copy it by hand.';
