/**
 * Fix 13 A4 (AI switched off): the same field list as the AI reading, filled by fixed rules from the TEXT of a file (text
 * PDF, Excel, CSV, e-mail). Free, in the browser, nothing sent anywhere. It builds on the SI text parser the app already
 * has (extractSiFull) and adds "Label: value" lines for the fields that parser does not know (cut-offs, depot, bill
 * totals...). A value printed after its own label is "sure"; one the general parser picked out needs a look.
 * Nothing is guessed: a field with no label in the text stays "not found".
 */
import { AI_KINDS, isoFromWritten, type AiDocKind, type AiField, type AiFieldDef, type AiFields, type AiRow } from '../../supabase/functions/_shared/aiSchemas';
import { extractSiFull } from './siFull';

const NONE: AiField = { value: null, confidence: 'low', foundText: '' };

/** The words documents print for each field (tried in order, at the start of a line or after a gap). */
const LABELS: Partial<Record<AiDocKind, Record<string, string[]>>> = {
  booking_confirmation: {
    bookingNo: ['booking (?:no|number|ref(?:erence)?)\\.?', 'bkg (?:no|number|ref)\\.?', 'carrier booking(?: no| number)?\\.?'],
    carrier: ['carrier(?: name)?', 'shipping line', 'line'],
    vessel: ['vessel ?(?:/|&|and) ?voy(?:age)?(?: no)?\\.?', 'vessel name', '(?:mother |ocean )?vessel'],
    voyage: ['voyage(?: no| number)?\\.?', 'voy(?:\\.| no)?\\.?'],
    service: ['service(?: name)?'],
    placeOfReceipt: ['place of receipt', 'receipt'],
    pol: ['port of loading(?: \\(pol\\))?', 'load(?:ing)? port', 'pol'],
    pod: ['port of discharge(?: \\(pod\\))?', 'discharge port', 'pod'],
    fpod: ['final (?:port|destination)(?: \\(fpod\\))?', 'place of delivery', 'fpod'],
    etd: ['etd(?: [a-z]+)?', 'estimated (?:time of )?departure'],
    eta: ['eta(?: [a-z]+)?', 'estimated (?:time of )?arrival'],
    commodity: ['commodity', 'cargo(?: description)?'],
    emptyPickupDepot: ['empty pick[- ]?up (?:depot|location|yard)', 'empty depot', 'pick[- ]?up depot'],
    emptyPickupValidTill: ['empty pick[- ]?up (?:valid(?:ity)?(?: till| until)?|till|until)', 'empty release valid(?:ity)?(?: till)?'],
    gateInTerminal: ['gate[- ]?in terminal', 'load(?:ing)? terminal', 'terminal'],
    siCutoff: ['(?:si|shipping instructions?|documentation|doc(?:ument)?s?) cut[- ]?off', 'si closing'],
    vgmCutoff: ['vgm cut[- ]?off', 'vgm closing'],
    gateCutoff: ['(?:gate[- ]?in|gate|cy|cargo|port|yard)(?: \\(cy\\))? cut[- ]?off', 'gate closing', 'cy closing'],
    equipment: ['equipment(?: type)?'],
    customsCutoff: ['(?:customs|leo|shipping bill|sb)(?: clearance| doc(?:ument)?s?)? cut[- ]?off'],
    freeDaysPol: ['free days (?:at )?(?:pol|origin|load(?:ing)? port)', 'origin free (?:days|time)'],
    freeDaysPod: ['free days (?:at )?(?:pod|destination|discharge port)', 'destination free (?:days|time)'],
    bookingDate: ['booking date', 'date of booking'],
    bookingParty: ['booking party', 'booked by', 'customer'],
    remarks: ['remarks?', 'notes?'],
  },
  shipping_instruction: {
    shipperAddress: ['shipper address'],
    consigneeAddress: ['consignee address'],
    notifyAddress: ['notify(?: party)? address'],
    consigneeIec: ['consignee iec'],
    shipperInvoiceNo: ['(?:shipper |commercial )?invoice (?:no|number)\\.?'],
    shippingBillNo: ['(?:shipping bill|sb) (?:no|number)\\.?'],
    shippingBillDate: ['(?:shipping bill|sb) date'],
    vessel: ['vessel ?(?:/|&|and) ?voy(?:age)?(?: no)?\\.?', 'vessel name', 'vessel'],
    voyage: ['voyage(?: no| number)?\\.?', 'voy(?: no)?\\.?'],
    blType: ['(?:b/?l|bill of lading) type', 'type of b/?l'],
    pol: ['port of loading(?: \\(pol\\))?', 'load(?:ing)? port', 'pol'],
    pod: ['port of discharge(?: \\(pod\\))?', 'discharge port', 'pod'],
    fpod: ['final (?:port|destination)(?: \\(fpod\\))?', 'place of delivery', 'fpod'],
  },
  carrier_mbl: {
    mblNo: ['(?:mbl|master b/?l|b/?l|bill of lading|sea waybill)(?: no| number)\\.?', 'mbl'],
    carrier: ['carrier(?: name)?', 'shipping line'],
    bookingNo: ['booking (?:no|number|ref(?:erence)?)\\.?'],
    vessel: ['vessel ?(?:/|&|and) ?voy(?:age)?(?: no)?\\.?', 'vessel name', '(?:ocean )?vessel'],
    voyage: ['voyage(?: no| number)?\\.?', 'voy(?: no)?\\.?'],
    totalWeightKg: ['total (?:gross )?weight(?: \\(kgs?\\))?', 'gross weight(?: \\(kgs?\\))?'],
    placeOfIssue: ['place of issue'],
    pol: ['port of loading(?: \\(pol\\))?', 'load(?:ing)? port', 'pol'],
    pod: ['port of discharge(?: \\(pod\\))?', 'discharge port', 'pod'],
    dateOfIssue: ['date of issue', 'issue date'],
  },
  vendor_invoice: {
    vendorName: ['vendor(?: name)?', 'supplier(?: name)?', 'issued by', 'from'],
    vendorGstin: ['(?:vendor|supplier|our) gst(?:in| no)?\\.?', 'gstin(?: no)?\\.?'],
    invoiceNo: ['(?:tax )?(?:invoice|bill) (?:no|number)\\.?'],
    invoiceDate: ['(?:invoice|bill) date', 'dated'],
    dueDate: ['due date', 'payment due(?: by| date)?'],
    currency: ['currency'],
    taxableTotal: ['taxable (?:value|amount|total)', 'sub ?total', 'total before gst'],
    gstTotal: ['(?:total )?(?:gst|tax)(?: amount| total)?'],
    grandTotal: ['(?:grand|invoice) total', 'total (?:amount|payable|incl[a-z.]* gst)', 'amount payable'],
    bookingRef: ['booking (?:no|number|ref(?:erence)?)\\.?'],
    blRef: ['(?:mbl|hbl|b/?l|bill of lading)(?: no| number)\\.?'],
    containerRef: ['container (?:no|number)s?\\.?'],
    jobRef: ['(?:job|our ref(?:erence)?)(?: no| number)?\\.?'],
  },
};

const numberIn = (t: string): number | null => {
  const m = /-?\d[\d,]*(?:\.\d+)?/.exec(String(t).replace(/(\d)\s+(?=\d{3}\b)/g, '$1'));
  if (!m) return null;
  const v = Number(m[0].replace(/,/g, ''));
  return Number.isFinite(v) ? v : null;
};

/** One line holding several "Label: value" pairs becomes one line per pair. */
function segments(kind: AiDocKind, lines: string[]): string[] {
  const all = Object.values(LABELS[kind] || {}).flat();
  if (all.length === 0) return lines;
  const re = new RegExp(`(?<![A-Za-z])(?:${all.join('|')})\\s*[:=]`, 'gi');
  return lines.flatMap(line => {
    const at = Array.from(line.matchAll(re)).map(m => m.index!).filter(i => i > 0);
    if (at.length === 0) return [line];
    return [0, ...at].map((from, i, arr) => line.slice(from, arr[i + 1] ?? line.length).trim()).filter(Boolean);
  });
}

/** The value printed after one of the labels ("Label: value" or "Label - value"), and the words it came from. */
function labelled(lines: string[], labels: string[]): { value: string; line: string } | null {
  for (const label of labels) {
    const re = new RegExp(`^${label}\\s*(?::|=|\\s-\\s)\\s*(.+)$`, 'i');
    for (const line of lines) {
      const v = re.exec(line)?.[1]?.split(/\s*[|;]\s*/)[0]?.trim();
      if (v && !/^[-—–:]+$/.test(v) && !/^(n\/?a|nil|tba|tbc)$/i.test(v)) return { value: v, line: line.trim() };
    }
  }
  return null;
}

function toField(def: AiFieldDef, hit: { value: string; line: string } | null, confidence: AiField['confidence'] = 'high'): AiField {
  if (!hit) return { ...NONE };
  if (def.type === 'number') {
    const v = numberIn(hit.value);
    return v === null ? { ...NONE } : { value: v, confidence, foundText: hit.line };
  }
  if (def.type === 'date' || def.type === 'datetime') {
    const iso = isoFromWritten(hit.value);
    return iso ? { value: def.type === 'date' ? iso.slice(0, 10) : iso, confidence, foundText: hit.line } : { value: hit.value, confidence: 'low', foundText: hit.line };
  }
  if (def.options) {
    const o = def.options.find(x => hit.value.toLowerCase().includes(x.toLowerCase()));
    return o ? { value: o, confidence, foundText: hit.line } : { ...NONE };
  }
  return { value: hit.value, confidence, foundText: hit.line };
}

/** "2 x 40HC, 1 x 20GP" -> rows */
export function equipmentRowsFrom(text: string): Array<{ type: string; count: number; found: string }> {
  const out: Array<{ type: string; count: number; found: string }> = [];
  for (const m of String(text || '').matchAll(/(\d{1,3})\s*(?:x|\*|×)\s*((?:20|40|45)\s*['’]?\s*(?:GP|DV|DC|ST|HC|HQ|RF|RH|RE|OT|FR|TK|FT)?)(?![0-9])/gi)) {
    out.push({ count: Number(m[1]), type: m[2].replace(/[\s'’]/g, '').toUpperCase(), found: m[0] });
  }
  return out;
}

export function freeReadFields(kind: AiDocKind, text: string): AiFields {
  const def = AI_KINDS[kind];
  const lines = segments(kind, String(text || '').split(/\r?\n/).map(l => l.trim()).filter(Boolean));
  const out: AiRow = {};
  for (const f of def.fields) out[f.key] = toField(f, labelled(lines, LABELS[kind]?.[f.key] || []));
  for (const l of def.lists) out[l.key] = [];
  if (kind === 'rate_sheet') return out;

  // the app's own SI parser fills what has no plain label line ("sure" stays for labelled values only)
  const full = extractSiFull(text);
  const p: any = full.parsedData;
  const put = (key: string, value: unknown, confidence: AiField['confidence'] = 'medium') => {
    const cur = out[key] as AiField;
    if (!cur || cur.value !== null || value === undefined || value === null || String(value).trim() === '' || value === 0) return;
    const words = String(value);
    const line = lines.find(l => l.toLowerCase().includes(words.toLowerCase().slice(0, 24))) || '';
    out[key] = { value: value as any, confidence: line ? confidence : 'low', foundText: line };
  };
  const [vessel, voyage] = String(p.vesselVoyage || '').split(/\s*\/\s*|\s+voy(?:age)?\.?\s*/i).map((x: string) => x?.trim());
  // "Vessel: SAMPLE STAR / 012W" on one line is two fields
  const vf = out.vessel as AiField | undefined;
  if (vf && typeof vf.value === 'string' && /\s*\/\s*|\s+voy(?:age)?\.?\s+/i.test(vf.value)) {
    const [a, b] = vf.value.split(/\s*\/\s*|\s+voy(?:age)?\.?\s+/i);
    out.vessel = { ...vf, value: a.trim() };
    if (b && (out.voyage as AiField)?.value === null) out.voyage = { ...vf, value: b.trim() };
  }
  if ('vessel' in out) put('vessel', vessel);
  if ('voyage' in out) put('voyage', voyage);
  if ('pol' in out) put('pol', p.pol, 'high');
  if ('pod' in out) put('pod', p.pod, 'high');
  if (kind === 'booking_confirmation') {
    put('commodity', p.cargoDescription);
    const eq = labelled(lines, ['equipment(?: type)?', 'containers?', 'qty ?/ ?type']);
    const rows = equipmentRowsFrom(eq?.value || text);
    out.equipment = rows.map(r => ({
      type: { value: r.type, confidence: eq ? 'high' : 'medium', foundText: eq?.line || r.found },
      count: { value: r.count, confidence: eq ? 'high' : 'medium', foundText: eq?.line || r.found },
    } as AiRow));
  }
  // a booking number can look like a container number (4 letters + 7 digits): it is not a box
  const bkg = () => String((out.bookingNo as AiField)?.value ?? '').replace(/\W/g, '').toUpperCase();
  const boxes = (withKind: boolean): AiRow[] => (p.containerLines || []).filter((c: any) => c.containerNumber !== bkg()).map((c: any): AiRow => {
    const at = lines.find(l => l.toUpperCase().includes(c.containerNumber)) || c.containerNumber;
    const cell = (v: unknown): AiField => (v ? { value: v as any, confidence: 'high', foundText: at } : { ...NONE });
    return {
      number: cell(c.containerNumber), seal: cell(c.sealNumber), type: cell(c.sizeType), packages: cell(c.packages),
      ...(withKind ? { packageKind: cell(c.packageKind), netKg: { ...NONE }, cbm: cell(c.cbm) } : {}),
      grossKg: cell(c.grossKg),
    };
  });
  if (kind === 'shipping_instruction') {
    const known = full.report.fields;
    put('shipperName', p.shipperName, 'high'); put('consigneeName', p.consigneeName, 'high'); put('notifyName', p.notifyParty, 'high');
    put('shipperIec', known.shipperIec?.value); put('gstin', known.shipperGstin?.value);
    put('bookingNo', p.bookingNo, 'high'); put('fpod', p.placeOfDelivery);
    put('marks', p.marksAndNumbers, 'high'); put('cargoDescription', p.cargoDescription, 'high'); put('hsCodes', p.hsCode, 'high');
    // Fix 14 T2: a value beside its own label ("Freight: Prepaid", "Originals: 3") is sure, and its own line is quoted
    const beside = (key: string, value: unknown, labels: string[]) => {
      const hit = labelled(lines, labels);
      if (value && hit && String(hit.value).toLowerCase().includes(String(value).toLowerCase()) && (out[key] as AiField)?.value === null) out[key] = { value: value as any, confidence: 'high', foundText: hit.line };
      else put(key, value);
    };
    beside('freightTerms', p.freightTerms, ['freight(?: terms?)?']); beside('originals', p.originalBls, ['(?:no\\.? of )?originals?(?: b/?ls?)?']);
    out.containers = boxes(true);
  }
  if (kind === 'carrier_mbl') {
    put('shipper', p.shipperName, 'high'); put('consignee', p.consigneeName, 'high'); put('notify', p.notifyParty, 'high');
    put('freightTerms', p.freightTerms); put('totalWeightKg', p.grossWeightKg); put('bookingNo', p.bookingNo);
    out.containers = boxes(false);
  }
  if (kind === 'vendor_invoice' && (out.containerRef as AiField).value === null && p.containers?.length) put('containerRef', p.containers[0].containerNumber);
  return out;
}
