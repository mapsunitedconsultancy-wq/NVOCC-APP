/**
 * Round 11c fix 4 (D1): a custom role can be given a module to VIEW without EDIT. On such a screen the buttons that change data
 * (Save, Add, New, Delete, Issue, Approve ...) and every form submit are stopped, and a "View only" line is shown. Buttons that only
 * look (Download, Print, Export, Close, Back, Search, Filter, tabs) keep working. Fixed roles are never affected.
 */
const MUTATING =
  /^[+\s]*(save|add|new|create|edit|delete|remove|issue|approve|reject|record|update|upload|generate|send|mark|convert|submit|confirm|release|cancel\s+(invoice|shipment|booking|quote|do|hbl)|void|apply|reset|change|assign|post|pay|collect|extend|re-?issue|acknowledge|settle|reconcile|lock|unlock|override|import|attach|link|unlink|duplicate|clone|rename|deactivate|reactivate|resend|re-?send|dispatch|book|accept|decline|raise|file|transmit|verify|certify)\b/i;

export function isMutatingLabel(text: string | null | undefined): boolean {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return Boolean(t) && MUTATING.test(t);
}

export const VIEW_ONLY_MESSAGE = 'View only: your role can open this screen but not change it. Ask a Super Admin for edit access.';
