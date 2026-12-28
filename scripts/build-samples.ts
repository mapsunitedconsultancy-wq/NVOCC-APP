/**
 * Fix 13 Q7: makes the made-up demo files in public/samples (run: npx tsx scripts/build-samples.ts).
 * Every name, number and code in them is invented; the container numbers only carry a correct check digit.
 * The dates below are fixed: change them here and run it again when they have passed.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { jsPDF } from 'jspdf';
import { calculateISO6346CheckDigit } from '../src/lib/iso6346';
import { buildXlsxBytes, type XlsxCell } from '../src/utils/xlsxExporter';

const DIR = new URL('../public/samples/', import.meta.url).pathname;
mkdirSync(DIR, { recursive: true });
const box = (first10: string) => first10 + calculateISO6346CheckDigit(first10);
export const SAMPLE_BOXES = [box('DEMU100200'), box('DEMU100201')];

const booking = [
  ['SAMPLE LINE', 'BOOKING CONFIRMATION'],
  ['Booking No', 'SMPL7001234'], ['Booking Date', '02-Jan-2027'], ['Carrier', 'Sample Line'], ['Booking Party', 'Demo Logistics'],
  ['Vessel', 'SAMPLE STAR'], ['Voyage', '012W'], ['Service', 'Sample Gulf Express'],
  ['Place of Receipt', 'Mundra'], ['Port of Loading', 'Mundra (INMUN)'], ['Port of Discharge', 'Jebel Ali (AEJEA)'], ['Final Destination', 'Jebel Ali (AEJEA)'],
  ['ETD', '25-Jan-2027'], ['ETA', '30-Jan-2027'],
  ['Equipment', '2 x 40HC'], ['Commodity', 'CERAMIC TILES'],
  ['Empty Pick-up Depot', 'Sample Empty Yard, Mundra'], ['Empty Pick-up Valid Till', '18-Jan-2027'], ['Gate-in Terminal', 'Sample Terminal, Mundra'],
  ['SI Cut-off', '21-Jan-2027 17:00'], ['VGM Cut-off', '22-Jan-2027 12:00'], ['Gate-in Cut-off', '23-Jan-2027 18:00'], ['Customs Cut-off', '23-Jan-2027 12:00'],
  ['Free Days at POL', '5 days'], ['Free Days at POD', '14 days'],
  ['Remarks', 'Subject to space and equipment. Sample document, not a real booking.'],
];
const doc = new jsPDF({ unit: 'pt', format: 'a4' });
doc.setFontSize(18); doc.text(booking[0][0], 50, 60);
doc.setFontSize(12); doc.text(booking[0][1], 50, 82);
doc.setFontSize(10);
booking.slice(1).forEach(([k, v], i) => { doc.text(`${k}: ${v}`, 50, 120 + i * 22); });
writeFileSync(`${DIR}sample-line-booking.pdf`, Buffer.from(doc.output('arraybuffer')));

const sheet = (name: string, rows: Array<Array<string | number>>, widths: Record<number, number>) => {
  const cells: XlsxCell[] = [];
  rows.forEach((r, i) => r.forEach((value, c) => { if (value !== '') cells.push({ row: i + 1, col: c + 1, value, isNumber: typeof value === 'number' }); }));
  return buildXlsxBytes({ sheetName: name, cells, colWidths: widths });
};
writeFileSync(`${DIR}sample-shipper-si.xlsx`, sheet('SI', [
  ['Shipper', 'DEMO EXPORTS PVT LTD'], ['Shipper Address', '1 Sample Road, Demo Nagar, Gujarat, India'],
  ['Consignee', 'DEMO TRADING LLC'], ['Consignee Address', '2 Sample Street, Dubai, UAE'],
  ['Notify Party', 'DEMO TRADING LLC'], ['Notify Address', '2 Sample Street, Dubai, UAE'],
  ['Booking No', 'SMPL7001234'], ['Vessel', 'SAMPLE STAR'], ['Voyage', '012W'],
  ['POL', 'Mundra'], ['POD', 'Jebel Ali'], ['Place of Delivery', 'Jebel Ali'],
  ['Marks', 'DEMO / DUBAI'], ['Cargo Description', 'CERAMIC TILES'], ['HS Code', '69072100'],
  ['Freight', 'Prepaid'], ['Originals', '3'], ['B/L Type', 'Original'],
  ['Invoice No', 'DEMO/INV/001'],
  ['Container', 'Seal', 'Type', 'Packages', 'Gross Weight', 'CBM'],
  [SAMPLE_BOXES[0], 'DEMOSL01', '40HC', '1200 CARTONS', '26100 KG', '58 CBM'],
  [SAMPLE_BOXES[1], 'DEMOSL02', '40HC', '1180 CARTONS', '25800 KG', '57 CBM'],
], { 1: 22, 2: 44, 3: 12, 4: 18, 5: 16, 6: 12 }));

// E2: both shapes of a line's rate sheet
writeFileSync(`${DIR}sample-rate-sheet-columns.xlsx`, sheet('Sample Line', [
  ['SAMPLE LINE - rates ex India (made-up)'], [],
  ['POL', 'POD', 'Via', '20GP', '40GP', '40HC', 'BAF', 'Currency', 'Valid From', 'Valid To', 'Transit', 'Free Days POL', 'Free Days POD', 'Service'],
  ['INMUN', 'AEJEA', '', 450, 700, 720, 90, 'USD', '01-Dec-2026', '31-Mar-2027', 5, 5, 14, 'Gulf Express'],
  ['INNSA', 'AEJEA', '', 430, 680, 700, 90, 'USD', '01-Dec-2026', '31-Mar-2027', 6, 5, 14, 'Gulf Express'],
  ['INMUN', 'SGSIN', '', 300, 480, 500, 120, 'USD', '01-Dec-2026', '31-Mar-2027', 12, 5, 10, 'Asia Loop'],
  ['INMUN', 'NLRTM', 'AEJEA', 1250, 1950, 2050, 210, 'USD', '01-Dec-2026', '31-Mar-2027', 26, 5, 10, 'Europe Loop'],
], { 1: 10, 2: 10, 14: 16 }));
writeFileSync(`${DIR}sample-rate-sheet-rows.xlsx`, sheet('Demo Carrier', [
  ['Port of Loading', 'Port of Discharge', 'Equipment', 'Ocean Freight', 'BAF', 'PSS', 'Currency', 'Validity', 'Transit Days', 'Free Days Destination', 'Service', 'Contract No'],
  ['Mundra', 'Jebel Ali', "20'GP", 470, 80, 0, 'USD', '01-Dec-2026 to 31-Mar-2027', 4, 10, 'Demo Direct', 'DEMO-Q1'],
  ['Mundra', 'Jebel Ali', "40'HC", 690, 80, 25, 'USD', '01-Dec-2026 to 31-Mar-2027', 4, 10, 'Demo Direct', 'DEMO-Q1'],
  ['Mundra', 'Singapore', "40'HC", 540, 100, 0, 'USD', '01-Dec-2026 to 31-Mar-2027', 11, 7, 'Demo Direct', 'DEMO-Q1'],
  ['Mundra', 'Rotterdam', "40'HC", 1980, 230, 50, 'USD', '01-Dec-2026 to 31-Mar-2027', 24, 7, 'Demo Europe', 'DEMO-Q1'],
], { 1: 18, 2: 18, 8: 28 }));
writeFileSync(`${DIR}README.txt`, 'Made-up sample files for trying the app. Every company, vessel, number and price in them is invented.\nMade by scripts/build-samples.ts.\n');
console.log('samples written', SAMPLE_BOXES);
