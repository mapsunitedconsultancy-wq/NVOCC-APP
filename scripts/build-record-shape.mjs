/**
 * Fix 14 S14: reads the record types and writes src/lib/recordShape.generated.ts: for every saved list, which text
 * fields and lists a record must have. `node scripts/build-record-shape.mjs` after changing a record type
 * (src/lib/fix14-s14.test.ts fails when it was forgotten).
 */
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const LISTS = { shipments: 'Shipment', hbls: 'HBL', mbls: 'MBL', invoices: 'Invoice', vendorBills: 'VendorBill', salesQuotations: 'SalesQuotation', oldQuotes: 'Quotation', parties: 'Party', managedContainers: 'ManagedContainer', vgmDeclarations: 'VgmDeclaration', dgShipments: 'DangerousGoodsItem', chaJobs: 'ChaJob', igmRecords: 'IgmRecord', shippingInstructions: 'ShippingInstruction', deliveryOrders: 'DeliveryOrderItem', arrivalNotices: 'ArrivalNoticeRecord', approvalRequests: 'ApprovalRequest', sailings: 'Sailing', documents: 'DocumentItem', chargeMaster: 'ChargeMasterItem', communications: 'CommunicationMessage', truckingTrips: 'TruckingTrip', branchOffices: 'BranchOffice', waTemplates: 'WaTemplate', cargoManifests: 'CargoManifestRecord', consolidationBoxes: 'LclConsolidationBox', agentTransactions: 'AgentTransaction', egmFilings: 'EgmFiling', srrs: 'SpecialRateRequest', carrierRates: 'CarrierRate', repositioningMoves: 'RepositioningMove', openingBalances: 'OpeningBalanceEntry', containerControlInvoices: 'ContainerControlInvoice' };
const files = []; const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.tsx?$/.test(e.name) && !/\.test\.|generated/.test(e.name)) files.push(p); }); walk(path.join(root, 'src'));
const clean = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const bodies = {}; const aliases = {};
for (const f of files.sort((a, b) => Number(/src\/types/.test(b)) - Number(/src\/types/.test(a)))) {
  const s = clean(fs.readFileSync(f, 'utf8'));
  for (const m of s.matchAll(/export interface (\w+)(?: extends ([\w, ]+))?\s*\{/g)) { if (bodies[m[1]]) continue; let d = 1, i = m.index + m[0].length; const from = i; while (d && i < s.length) { if (s[i] === '{') d++; if (s[i] === '}') d--; i++; } bodies[m[1]] = { body: s.slice(from, i - 1), ext: (m[2] || '').split(',').map(x => x.trim()).filter(Boolean) }; }
  for (const m of s.matchAll(/export type (\w+)\s*=\s*([^;{]+);/g)) aliases[m[1]] ??= m[2];
}
const fields = body => { const out = []; let d = 0, cur = ''; for (const c of body) { if ('{([<'.includes(c)) d++; if ('})]>'.includes(c)) d--; if ((c === ';' || c === '\n' || c === ',') && d === 0) { if (cur.trim()) out.push(cur.trim()); cur = ''; } else cur += c; }
  if (cur.trim()) out.push(cur.trim()); const joined = []; for (const l of out) { if (/^[|&]/.test(l) && joined.length) joined[joined.length - 1] += ` ${l}`; else joined.push(l); }
  return joined.map(l => l.match(/^(?:readonly\s+)?['"]?([\w$]+)['"]?(\??)\s*:\s*([\s\S]+)$/)).filter(Boolean).map(m => ({ name: m[1], optional: Boolean(m[2]), type: m[3].trim() })); };
const isText = (t, n = 0) => { t = t.replace(/^\|/, '').trim(); if (t === 'string') return true; if (n < 4 && aliases[t]) return isText(aliases[t], n + 1); const parts = t.split('|').map(x => x.trim()).filter(Boolean); return parts.length > 0 && parts.every(p => /^(['"]).*\1$/.test(p) || p === 'string'); };
function shapeOf(typeName, inline, depth = 0) {
  const src = inline !== undefined ? { body: inline, ext: [] } : bodies[typeName]; if (!src || depth > 4) return null;
  const all = [...src.ext.flatMap(e => fields(bodies[e]?.body || '')), ...fields(src.body)]; const t = [], l = [], each = {}, obj = {};
  for (const f of all) {
    const ty = f.type.replace(/^import\([^)]*\)\./, ''); const arr = ty.match(/^(?:Array<([\s\S]+)>|([\s\S]+)\[\])$/);
    if (arr) { if (!f.optional) l.push(f.name); const el = (arr[1] ?? arr[2]).trim().replace(/^import\([^)]*\)\./, ''); const sub = el.startsWith('{') ? shapeOf(null, el.slice(1, -1), depth + 1) : bodies[el] ? shapeOf(el, undefined, depth + 1) : null; if (sub) each[f.name] = sub; continue; }
    if (ty.startsWith('{') && ty.endsWith('}')) { const sub = shapeOf(null, ty.slice(1, -1), depth + 1); if (sub && !f.optional) obj[f.name] = sub; continue; }
    if (f.name !== 'id' && !f.optional && isText(ty)) t.push(f.name);
  }
  const out = {}; if (t.length) out.t = [...new Set(t)]; if (l.length) out.l = [...new Set(l)]; if (Object.keys(each).length) out.each = each; if (Object.keys(obj).length) out.obj = obj; return Object.keys(out).length ? out : null;
}
const shapes = {}; for (const [key, type] of Object.entries(LISTS)) { const s = shapeOf(type); if (!s) { console.error(`No type found for ${key} (${type})`); process.exit(1); } shapes[key] = s; }
const text = `// Written by scripts/build-record-shape.mjs from the record types. Do not edit by hand.\nimport type { RecordShape } from './recordShape';\n\nexport const RECORD_SHAPES: Record<string, RecordShape> = ${JSON.stringify(shapes)};\n`;
const target = path.join(root, 'src/lib/recordShape.generated.ts');
if (process.argv.includes('--check')) { const now = fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replace(/\r\n/g, '\n') : ''; if (now !== text) { console.error('recordShape.generated.ts is out of date: run node scripts/build-record-shape.mjs'); process.exit(1); } console.log('record shapes up to date'); }
else { fs.writeFileSync(target, text); console.log(`${Object.keys(shapes).length} lists, ${text.length} characters`); }
