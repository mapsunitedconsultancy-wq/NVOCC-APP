/**
 * Fix 9 C16 (X5): empty container stock, read from the SAME container rows as the fleet table (buildActiveFleetContainers,
 * with the stage the EIR means), never a second list.
 *
 *  - Import side: the box's last event is the empty return (stage EMPTY RETURNED / EIR In after the full gate-out).
 *  - Export side: the empty was picked up and is not stuffed yet (stage EMPTY PICKED UP).
 *  - A container number counts once: the row with the latest event wins, so a box returned on an import and then picked up
 *    for an export shows only its latest state.
 *  - Ownership (SOC / COC / Leased), depot and condition are optional fields on the container record; nothing is invented
 *    ("Depot not set", "—").
 */
type Rec = Record<string, any>;

export const OWNERSHIP_OPTIONS = ['SOC', 'COC', 'Leased'] as const;
export const CONDITION_OPTIONS = ['Sound', 'Damaged'] as const;
export const DEPOT_NOT_SET = 'Depot not set';

export interface EmptyStockRow {
  rowId: string;
  containerNumber: string;
  sizeType: string;
  side: 'Import return' | 'Export pick-up';
  ownership: string;
  depot: string;
  depotSet: boolean;
  sinceIso: string;
  daysIdle: number | null;
  condition: string;
  lastJob: string;
}

const normBox = (s: unknown) => String(s ?? '').replace(/\s+/g, '').toUpperCase();
const isoOf = (v: unknown): string => {
  const s = String(v ?? '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(s);
  return s && !Number.isNaN(d.getTime()) ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '';
};
const dayDiff = (fromIso: string, today: Date): number => {
  const [y, m, d] = fromIso.split('-').map(Number);
  return Math.round((Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(y, m - 1, d)) / 86_400_000);
};

/** The latest dated event on the row (stage history or EIR), ISO; '' when nothing is dated. */
export function lastEventIso(row: Rec): string {
  const dates = [
    ...(row.stageHistory || []).map((h: Rec) => isoOf(h.timestamp)),
    ...(row.eirLog || []).map((e: Rec) => isoOf(e.date)),
  ].filter(Boolean).sort();
  return dates.pop() || '';
}

/** Is this row an empty box in stock, and since when? */
export function emptyStateOf(row: Rec): { empty: boolean; side: EmptyStockRow['side'] | null; sinceIso: string } {
  const stage = String(row.currentStage || '').toUpperCase();
  const stageDate = (wanted: string) =>
    (row.stageHistory || []).filter((h: Rec) => String(h.stage).toUpperCase() === wanted).map((h: Rec) => isoOf(h.timestamp)).filter(Boolean).sort().pop() || '';
  const eirDate = (dir: 'IN' | 'OUT') => (row.eirLog || []).filter((e: Rec) => e.direction === dir).map((e: Rec) => isoOf(e.date)).filter(Boolean).sort().pop() || '';
  if (row.direction === 'Import' && stage === 'EMPTY RETURNED') {
    return { empty: true, side: 'Import return', sinceIso: stageDate('EMPTY RETURNED') || eirDate('IN') };
  }
  if (row.direction === 'Export' && stage === 'EMPTY PICKED UP') {
    return { empty: true, side: 'Export pick-up', sinceIso: stageDate('EMPTY PICKED UP') || eirDate('OUT') };
  }
  return { empty: false, side: null, sinceIso: '' };
}

/** The empty stock from the fleet rows of every job (one row per container number, its latest state). */
export function buildEmptyStock(rows: Rec[], today: Date): EmptyStockRow[] {
  const latest = new Map<string, Rec>();
  for (const r of rows || []) {
    const key = normBox(r.containerNumber);
    if (!key) continue;
    const prev = latest.get(key);
    if (!prev || lastEventIso(r) > lastEventIso(prev)) latest.set(key, r);
  }
  const out: EmptyStockRow[] = [];
  for (const r of latest.values()) {
    const st = emptyStateOf(r);
    if (!st.empty || !st.side) continue;
    const lastEirIn = [...(r.eirLog || [])].reverse().find((e: Rec) => e.direction === 'IN' && String(e.condition || '').trim());
    const depot = String(r.depotName || '').trim();
    out.push({
      rowId: String(r.id),
      containerNumber: String(r.containerNumber),
      sizeType: String(r.equipmentType || '—'),
      side: st.side,
      ownership: String(r.ownership || '').trim() || '—',
      depot: depot || DEPOT_NOT_SET,
      depotSet: Boolean(depot),
      sinceIso: st.sinceIso,
      daysIdle: st.sinceIso ? Math.max(0, dayDiff(st.sinceIso, today)) : null,
      condition: String(r.condition || '').trim() || (lastEirIn ? `EIR: ${String(lastEirIn.condition).trim()}` : '—'),
      lastJob: String(r.shipmentId || '—'),
    });
  }
  return out.sort((a, b) => (b.daysIdle ?? -1) - (a.daysIdle ?? -1));
}

export interface EmptyStockFilter { depot?: string; sizeType?: string; ownership?: string; side?: string; q?: string }

export function filterEmptyStock(rows: EmptyStockRow[], f: EmptyStockFilter): EmptyStockRow[] {
  const q = String(f.q || '').trim().toUpperCase();
  return rows.filter(r =>
    (!f.depot || r.depot === f.depot) &&
    (!f.sizeType || r.sizeType === f.sizeType) &&
    (!f.ownership || r.ownership === f.ownership) &&
    (!f.side || r.side === f.side) &&
    (!q || r.containerNumber.toUpperCase().includes(q) || r.lastJob.toUpperCase().includes(q)));
}

/** Totals by depot and by size / type. */
export function emptyStockTotals(rows: EmptyStockRow[]): { byDepot: Array<{ key: string; count: number }>; bySize: Array<{ key: string; count: number }> } {
  const count = (pick: (r: EmptyStockRow) => string) => {
    const m = new Map<string, number>();
    rows.forEach(r => m.set(pick(r), (m.get(pick(r)) || 0) + 1));
    return [...m.entries()].map(([key, c]) => ({ key, count: c })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  };
  return { byDepot: count(r => r.depot), bySize: count(r => r.sizeType) };
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function emptyStockCsv(rows: EmptyStockRow[], fmt: (iso: string) => string): string {
  const head = ['Container', 'Size / type', 'Side', 'Ownership', 'Depot', 'Since', 'Days idle', 'Condition', 'Last job'];
  const lines = rows.map(r => [r.containerNumber, r.sizeType, r.side, r.ownership, r.depot, r.sinceIso ? fmt(r.sinceIso) : '—', r.daysIdle ?? '—', r.condition, r.lastJob].map(csvCell).join(','));
  return [head.join(','), ...lines].join('\n');
}
