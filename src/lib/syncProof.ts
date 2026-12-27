/**
 * Fix 9 (B3): one helper that proves a collection really reaches Supabase (rule R-j). Used by the fix 9 tests:
 *   assert.deepEqual(syncProblems({ storageKey, snapshotKey, stateVar, list: true }), [])
 * It checks the browser key list, the snapshot key list, the drop guard (lists), and the five places in AppContext the
 * snapshot path needs (saved to the browser, put in the save payload, read back from the snapshot, watched by the save
 * timer, and typed on WorkspaceSnapshot).
 */
import { readFileSync } from 'node:fs';
import { WORKSPACE_DATA_KEYS } from './tenantWorkspace';
import { WORKSPACE_COLLECTION_KEYS, LIST_DROP_GUARD_KEYS, buildWorkspacePayload, InMemoryWorkspaceStore } from './workspaceSync';

const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

export function syncProblems(o: { storageKey: string; snapshotKey: string; stateVar?: string; list?: boolean }): string[] {
  const problems: string[] = [];
  const stateVar = o.stateVar || o.snapshotKey;
  if (!(WORKSPACE_DATA_KEYS as readonly string[]).includes(o.storageKey)) problems.push(`${o.storageKey} missing from WORKSPACE_DATA_KEYS`);
  if (!(WORKSPACE_COLLECTION_KEYS as readonly string[]).includes(o.snapshotKey)) problems.push(`${o.snapshotKey} missing from WORKSPACE_COLLECTION_KEYS`);
  if (o.list && !(LIST_DROP_GUARD_KEYS as readonly string[]).includes(o.snapshotKey)) problems.push(`${o.snapshotKey} missing from LIST_DROP_GUARD_KEYS`);
  const app = read('../context/AppContext.tsx');
  // Fix 11 B13: the browser copy is written through the safe helper (never a raw setItem that can throw)
  if (!app.includes(`localStorage.setItem('${o.storageKey}'`) && !app.includes(`safeWriteJson('${o.storageKey}'`)) problems.push(`AppContext never writes ${o.storageKey}`);
  const live = /liveStateRef\.current = \{([\s\S]*?)\};/.exec(app)?.[1] || '';
  if (!new RegExp(`\\b${o.snapshotKey}\\b`).test(live)) problems.push(`${o.snapshotKey} not in the save payload (liveStateRef)`);
  const apply = /const applyWorkspaceSnapshot = [\s\S]*?\n  \};/.exec(app)?.[0] || '';
  if (!apply.includes(`snap.${o.snapshotKey}`)) problems.push(`${o.snapshotKey} not read back in applyWorkspaceSnapshot`);
  const deps = /runWorkspaceSave\(\)\.catch\(\(\) => \{\}\);\n    \}, 1500\);[\s\S]*?\]\);/.exec(app)?.[0] || '';
  if (!new RegExp(`\\b${stateVar}\\b`).test(deps)) problems.push(`${stateVar} not watched by the save timer`);
  const svc = read('../services/supabaseSyncService.ts');
  if (!new RegExp(`\\b${o.snapshotKey}\\?:`).test(svc)) problems.push(`${o.snapshotKey} not typed on WorkspaceSnapshot`);
  // round trip: the payload carries it and a save / load in the (same-rule) store gives it back
  const sample = [{ id: 'x1' }];
  const payload = buildWorkspacePayload({ [o.snapshotKey]: sample });
  const store = new InMemoryWorkspaceStore();
  store.save('T', payload, null);
  const back = store.load('T')?.payload?.[o.snapshotKey];
  if (JSON.stringify(back) !== JSON.stringify(sample)) problems.push(`${o.snapshotKey} does not survive a save and load`);
  return problems;
}
