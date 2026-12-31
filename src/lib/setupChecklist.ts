/**
 * Fix 15b E4: "Your company is 60% ready". The steps a new company does before its first print and job, each read from
 * the company's own records with the rules the app already has (needsCin / validateCIN, the primary bank account, the
 * Company exchange rate). Each step opens the exact Settings tab or page. Pure; computed, never stored.
 */
import { needsCin, getPrimaryBankAccount } from './tenantPrintGate';
import { validateCIN } from './firmChecks';
import { parseManifestDate, formatDocDate } from './manifestDocs';

type Rec = Record<string, any>;
const s = (v: unknown) => String(v ?? '').trim();
const live = (r: Rec) => Boolean(r) && !r.deleted_at && !r.deletedAt;

export interface SetupStep { id: string; label: string; done: boolean; warn?: string; openView: string; openTab?: string }
export interface SetupChecklist { steps: SetupStep[]; percent: number; doneCount: number }

const DAY = 86400000;
export function setupChecklist(st: { firm: Rec; chargeMaster: Rec[]; exchangeRates: Rec[]; parties: Rec[]; sailings: Rec[]; shipments: Rec[] }, now: Date): SetupChecklist {
  const f = st.firm || {};
  const steps: SetupStep[] = [];
  const add = (id: string, label: string, done: boolean, openView: string, openTab?: string, warn?: string) => steps.push({ id, label, done, openView, ...(openTab ? { openTab } : {}), ...(warn ? { warn } : {}) });

  add('company', 'Company name, address, GSTIN and PAN', Boolean(s(f.legalName || f.tradeName) && s(f.registeredAddress) && s(f.gstin) && s(f.pan)), 'settings', 'firm');
  if (needsCin(f as any)) add('cin', 'CIN', Boolean(s(f.cin)) && validateCIN(f.cin).isValid, 'settings', 'firm');
  add('iec', 'IEC', Boolean(s(f.iec)), 'settings', 'firm');
  // MTO: number and an end date not passed; a warning 60 days before it ends
  const mtoEnd = parseManifestDate(s(f.mtoExpiryDate));
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const left = mtoEnd ? Math.floor((Date.UTC(mtoEnd.getFullYear(), mtoEnd.getMonth(), mtoEnd.getDate()) - today) / DAY) : null;
  const mtoWarn = !s(f.mtoRegistrationNumber) || left === null ? undefined : left < 0 ? `MTO registration ended ${formatDocDate(mtoEnd!)}` : left <= 60 ? `MTO registration ends ${formatDocDate(mtoEnd!)}` : undefined;
  add('mto', 'MTO registration number and end date', Boolean(s(f.mtoRegistrationNumber)) && left !== null && left >= 0, 'settings', 'firm', mtoWarn);
  add('bank', 'Primary bank account', Boolean(getPrimaryBankAccount(f as any)), 'settings', 'bank');
  add('logo', 'Logo', Boolean(s(f.logoPath) || s(f.logoUrl)), 'settings', 'branding');
  add('seal', 'Company seal', Boolean(s(f.sealPath) || s(f.sealUrl)), 'settings', 'branding');
  add('signature', 'Signature', Boolean(s(f.signaturePath) || s(f.signatureUrl)), 'settings', 'branding');
  const withSac = (st.chargeMaster || []).filter(m => live(m) && !m.archived && /^99\d{4}$/.test(s(m.sacCode))).length;
  add('charges', `At least 5 charge heads with SAC (${Math.min(withSac, 5)} of 5)`, withSac >= 5, 'settings', 'charges');
  const recentUsd = (st.exchangeRates || []).some(r => live(r) && s(r.currency).toUpperCase() === 'USD' && s(r.type) === 'Company' && Number(r.rate) > 0 &&
    (() => { const d = parseManifestDate(s(r.date)); if (!d) return false; const age = (today - Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())) / DAY; return age >= 0 && age <= 7; })());
  add('rate', 'A USD Company exchange rate in the last 7 days', recentUsd, 'settings', 'rates');
  const parties = (st.parties || []).filter(live);
  add('customer', 'At least one customer', parties.some(p => p.type === 'Shipper' || p.type === 'Consignee'), 'party_master');
  add('line', 'At least one shipping line', parties.some(p => p.type === 'Carrier'), 'party_master');
  add('sailing', 'At least one sailing', (st.sailings || []).some(live), 'sailing_hub');
  add('job', 'Your first job', (st.shipments || []).some(live), 'shipments');

  const doneCount = steps.filter(x => x.done).length;
  return { steps, doneCount, percent: steps.length ? Math.round((100 * doneCount) / steps.length) : 0 };
}
