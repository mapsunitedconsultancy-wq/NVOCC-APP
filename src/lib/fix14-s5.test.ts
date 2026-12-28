/** Fix 14 S5: "saved" is said only when the server's answer proves it. Fix 14 S13: no private field leaves through the portal. */
import assert from 'node:assert';
import { proveVersion, proveRowCount, proveIdsPresent, proveUpload, proveFields } from '../services/writeProof';
import { buildCustomerPortalSlice, stripPrivateFields } from './customerPortalScope';

let n = 0; const ok = (name: string, cond: unknown) => { assert.ok(cond, name); n++; };
ok('the expected version is proof', proveVersion('5', '5') === null);
ok('another version is not', proveVersion('5', '7')?.code === 'version_moved');
ok('no version is not', Boolean(proveVersion('5', undefined as any)));
ok('all rows back is proof', proveRowCount(500, 500, 'the rates') === null);
ok('one row short is not', Boolean(proveRowCount(500, 499, 'the rates')));
ok('every id found is proof', proveIdsPresent(['a', 'b'], ['b', 'a', 'c'], 'the history') === null);
ok('a missing id is not', Boolean(proveIdsPresent(['a', 'b'], ['a'], 'the history')));
ok('the same size is proof', proveUpload(120, 120, 'bl.pdf') === null);
ok('a cut-off file is not, and the message names it', /bl\.pdf/.test(proveUpload(120, 60, 'bl.pdf')?.message || ''));
ok('the same fields are proof', proveFields({ name: 'A', city: null }, { name: 'A', city: null, extra: 1 }, 'the company', []) === null);
ok('a field the server did not take is not', Boolean(proveFields({ name: 'A' }, { name: 'B' }, 'the company', [])));
for (const p of [proveVersion('5', '7'), proveRowCount(2, 1, 'the rates'), proveUpload(2, 1, 'x.pdf')]) ok('the message is plain English', p!.message.length > 20 && !/undefined|null|PGRST|\[object/.test(p!.message));

const slice = buildCustomerPortalSlice({
  parties: [{ id: 'P1', name: 'Us', creditLimitINR: 500000, creditTermsDays: 30 }],
  shipments: [{ id: 'J1', shipperId: 'P1', vesselName: 'V', charges: [{ id: 'c', chargeName: 'Freight', buyRate: 7, amount: 9 }, { id: 'd', isCost: true, amount: 5 }] }],
  hbls: [{ id: 'h', shipmentId: 'J1', hblNumber: 'H1', slotOperatorName: 'SECRET', cancelledBy: 'SECRET' }],
  sailings: [{ id: 's', vesselName: 'V', slotOperatorName: 'SECRET', cutoffHistory: [{ by: 'SECRET' }] }],
  managedContainers: [{ id: 'b', shipmentId: 'J1', containerNumber: 'MSKU1234565', leaseCostUSD: 44, buyRateUSD: 44 }],
  invoices: [{ id: 'i', invoiceNumber: 'X/1', billToPartyId: 'P1', status: 'Issued', grandTotal: 118, items: [{ description: 'Freight', amount: 100, costINR: 44 }] }],
}, 'P1');
const text = JSON.stringify(slice);
ok('no private name or price goes out on any record', !/SECRET|buyRate|slotOperator|cutoffHistory|leaseCost|costINR|creditLimit/.test(text));
ok('what the customer needs still goes out', slice.shipments[0].charges.length === 1 && slice.shipments[0].charges[0].amount === 9 && slice.hbls[0].hblNumber === 'H1' && slice.invoices[0].grandTotal === 118 && slice.parties[0].creditTermsDays === 30 && slice.managedContainers.length === 1);
ok('ordinary words are left alone', JSON.stringify(stripPrivateFields({ customsStatus: 1, costumes: 0, consignee: 2, marksAndNumbers: 3, buyerName: 4 })).replace(/[{}]/g, '').split(',').length === 5);
console.log(`fix14-s5: ${n} checks passed`);
