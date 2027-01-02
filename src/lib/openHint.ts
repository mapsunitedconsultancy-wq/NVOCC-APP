/**
 * Fix 16: a one-time "open on this tab" hint from one screen to another (e.g. the party page opens the Tariff on its
 * Customer rates tab). Memory only, read once, never saved: a screen preference, not business data.
 */
const hints = new Map<string, string>();
export const setOpenHint = (view: string, value: string): void => { hints.set(view, value); };
export const takeOpenHint = (view: string): string | undefined => { const v = hints.get(view); hints.delete(view); return v; };
