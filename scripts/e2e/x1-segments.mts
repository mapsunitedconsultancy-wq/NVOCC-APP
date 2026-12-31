/** Fix 15b X: CPU profile of one Dashboard reload, cut into busy stretches; for each stretch the functions that ran
 *  longest (time inside the function and what it called). Local builds only, not minified for readable names. */
import { open } from './kit.mts';
const [,, seed, who = 'owner'] = process.argv; const k = await open(seed!, who); const { page } = k;
await page.goto(new URL('/dashboard', process.env.APP_URL).toString()); await page.waitForTimeout(4000);
const cdp = await page.context().newCDPSession(page);
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
await cdp.send('Profiler.start'); const t0 = Date.now(); await page.reload();
await page.waitForFunction(() => Boolean(document.querySelector('[data-today]')), undefined, { timeout: 60000 });
const shown = Date.now() - t0; await page.waitForTimeout(200);
const { profile } = await cdp.send('Profiler.stop') as any;
const byId = new Map<number, any>(); for (const n of profile.nodes) byId.set(n.id, n);
const parent = new Map<number, number>(); for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
const name = (n: any) => `${n.callFrame.functionName || '(anon)'}@${String(n.callFrame.url).split('/').pop()}:${n.callFrame.lineNumber}`;
let t = 0; const samples: Array<{ t: number; id: number }> = [];
for (let i = 0; i < profile.samples.length; i++) { t += profile.timeDeltas[i] / 1000; samples.push({ t, id: profile.samples[i] }); }
const idle = (id: number) => /^\((idle|program|garbage collector)\)/.test(byId.get(id).callFrame.functionName);
// busy stretches: runs of non-idle samples with gaps under 20 ms
const segs: Array<{ a: number; b: number; ids: number[] }> = []; let cur: any = null;
for (const s of samples) { if (idle(s.id)) continue; if (cur && s.t - cur.b < 20) { cur.b = s.t; cur.ids.push(s.id); } else { cur = { a: s.t, b: s.t, ids: [s.id] }; segs.push(cur); } }
console.log('Today shown after', shown, 'ms (wall clock from reload)');
for (const g of segs.filter(x => x.b - x.a > 150)) {
  const incl = new Map<string, number>(); const per = (g.b - g.a) / g.ids.length;
  for (const id of g.ids) { const seen = new Set<string>(); for (let n: number | undefined = id; n !== undefined; n = parent.get(n)) { const nm = name(byId.get(n)); if (!seen.has(nm)) { seen.add(nm); incl.set(nm, (incl.get(nm) || 0) + per); } } }
  const top = [...incl.entries()].filter(([n]) => !/^\(root\)|^\(anon\)@:|performWorkUntilDeadline|flushPassiveEffects|commitRoot|renderRootSync|workLoopSync|performUnitOfWork|beginWork|recursivelyTraverse|commitPassiveMountOnFiber|runWithFiberInDEV|callCallback|performSyncWorkOnRoot|flushSyncWork|processRootSchedule|performWorkOnRoot|renderWithHooks|updateFunctionComponent|mountIndeterminate|updateMemo|mountMemo|commitHookEffectListMount|commitHookPassiveMountEffects|reconnectPassiveEffects|flushSpawnedWork|scheduleImmediateRootScheduleTask|workLoopConcurrent|renderRootConcurrent|performWorkOnRootViaSchedulerTask|completeUnitOfWork|completeWork/.test(n)).sort((x, y) => y[1] - x[1]).slice(0, 14);
  console.log(`\n-- busy ${Math.round(g.a)}-${Math.round(g.b)} ms (${Math.round(g.b - g.a)} ms)`);
  for (const [n, v] of top) console.log('  ', Math.round(v), n);
}
process.exit(0);
