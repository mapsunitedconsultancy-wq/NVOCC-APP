/** Fix 13: a link elsewhere can ask Settings to open on one of its tabs ("Settings > AI"), once. */
// Fix 15b A9 / E4: a blocked print and the setup checklist open the exact tab (firm details, bank, charges, rates …)
export type SettingsTabId = 'firm' | 'branding' | 'audit' | 'bank' | 'charges' | 'tally' | 'import' | 'users' | 'numbering' | 'integrations' | 'branches' | 'approvals' | 'ports' | 'rates' | 'ai' | 'cutoffs' | 'quotes';
export const settingsTabAsked: { current: SettingsTabId | null } = { current: null };
/** Opens Settings on one tab: the one way other screens jump there. */
export function openSettingsTab(tab: SettingsTabId, setActiveView: (v: string) => void): void {
  settingsTabAsked.current = tab;
  setActiveView('settings');
}
