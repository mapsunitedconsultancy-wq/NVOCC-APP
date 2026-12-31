/**
 * Fix 9 E16: the rate a Quick Add line starts with: the job's own charge for that service (its unit rate), else the
 * Charge Master default rate, else empty (0 is shown as an empty box). Nothing is invented.
 */
type Rec = Record<string, any>;

const MATCHERS: Array<{ test: RegExp; charge: RegExp }> = [
  { test: /ocean freight/i, charge: /ocean freight|^oft$|\bo\/?f\b/i },
  { test: /\bBAF\b|bunker/i, charge: /\bBAF\b|bunker/i },
  { test: /terminal handling|\bTHC\b/i, charge: /\bTHC\b|terminal handling/i },
  { test: /documentation|\bdoc\b|\bBL fee/i, charge: /documentation|\bdoc\b|b\/l fee|bl fee/i },
  { test: /seal/i, charge: /seal/i },
  { test: /transport/i, charge: /transport|trucking|haulage|drayage/i },
  { test: /CFS/i, charge: /\bCFS\b|stuffing/i },
];

const norm = (v: unknown) => String(v ?? '').trim();

export function quickAddRate(
  description: string,
  job: Rec | undefined,
  chargeMaster: Rec[] = []
): { rate: number; currency?: 'INR' | 'USD'; source: 'job' | 'charge master' | 'none' } {
  const m = MATCHERS.find(x => x.test.test(description));
  if (!m) return { rate: 0, source: 'none' };
  const jobCharge = ((job?.charges || []) as Rec[]).find(c => !c.isCost && m.charge.test(`${norm(c.chargeName)} ${norm(c.chargeCode)}`));
  if (jobCharge) {
    const qty = Number(jobCharge.quantity) > 0 ? Number(jobCharge.quantity) : 1;
    const unit = Number(jobCharge.unitRate) > 0 ? Number(jobCharge.unitRate) : Number(jobCharge.amount) / qty;
    const ccy = norm(jobCharge.sellCurrency || jobCharge.currency).toUpperCase();
    if (unit > 0 && (ccy === 'INR' || ccy === 'USD')) return { rate: Math.round(unit * 100) / 100, currency: ccy as 'INR' | 'USD', source: 'job' };
  }
  const master = (chargeMaster || []).find(c => !c.deleted_at && m.charge.test(`${norm(c.name)} ${norm(c.code)}`));
  // Fix 15b A7: an invoice line is INR or USD; a default rate in another currency is never put on it as rupees
  const masterCcy = String(master?.defaultCurrency || 'INR').toUpperCase();
  if (master && Number(master.defaultRate) > 0 && (masterCcy === 'INR' || masterCcy === 'USD')) {
    return { rate: Number(master.defaultRate), currency: masterCcy as 'INR' | 'USD', source: 'charge master' };
  }
  return { rate: 0, source: 'none' };
}
