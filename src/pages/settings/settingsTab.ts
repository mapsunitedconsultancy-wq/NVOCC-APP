/** Fix 13: a link elsewhere can ask Settings to open on one of its tabs ("Settings > AI"), once. */
export const settingsTabAsked: { current: 'ai' | 'cutoffs' | 'quotes' | null } = { current: null };
