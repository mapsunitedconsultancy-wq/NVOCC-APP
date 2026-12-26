/**
 * Fix 10 D20: empty container planner. Per port / depot and size:
 *  - in stock: free empties (import returns held in a depot),
 *  - expected empties: import boxes arrived but not yet returned (to come back soon),
 *  - expected needs: export bookings that have no container assigned yet,
 *  - planned in / out: boxes a planned repositioning move brings to / takes from the location,
 *  - surplus (+) / short (−): inStock + expectedEmpties + plannedIn − plannedOut − expectedNeeds.
 * Reads the SAME fleet rows and empty-stock rule as Container Control. Invents nothing (R-c): a box with no
 * depot/port shows under "Not set", a booking with no size under "Not set".
 */
import type { ManagedContainer } from '../data/container-control/types';
import { Shipment } from '../types';
import { buildEmptyStock } from './emptyStock';
import { cfsLocationForJob } from './containerFleet';

export interface RepositioningMove {
  id: string;
  fromDepot: string;
  toDepot: string;
  sizeType: string;
  boxes: number;
  date?: string;
  costINR?: number;
  reference?: string;
  /** Fix 11 E9: set by "Mark move done": the boxes moved, when and by whom (the boxes' depot is then the new one) */
  doneAt?: string;
  doneBy?: string;
  containerNumbers?: string[];
}

/**
 * Fix 11 E9: the empty boxes a planned move can take: free empties of that size held at the "from" depot, longest idle
 * first (the same Empty stock list the screen shows).
 */
export function boxesForMove(move: RepositioningMove, fleet: Rec[], today: Date): Rec[] {
  const key = (v: unknown) => norm(v).toUpperCase();
  const want = key(move.sizeType);
  const from = key(move.fromDepot);
  const stock = buildEmptyStock(fleet as any[], today).filter(r => key(r.depot) === from && key(r.sizeType) === want);
  return stock.map(r => (fleet || []).find(f => String(f.id) === r.rowId)).filter(Boolean) as Rec[];
}

export interface PlannerRow {
  location: string;
  sizeType: string;
  inStock: number;
  expectedEmpties: number;
  expectedNeeds: number;
  plannedIn: number;
  plannedOut: number;
  surplus: number; // positive = spare, negative = short
}

const NOT_SET = 'Not set';
type Rec = Record<string, any>;
const norm = (s: unknown) => String(s ?? '').trim();
const up = (s: unknown) => norm(s).toUpperCase();
const keyOf = (loc: string, size: string) => `${up(loc)}|||${up(size)}`;

const IMPORT_HELD_STAGES = new Set(['ARRIVED', 'DISCHARGED', 'AT CFS', 'DELIVERED', 'GATED OUT', 'AT DESTINATION CFS']);

export function buildEmptyPlanner(
  fleet: ManagedContainer[],
  shipments: Shipment[],
  moves: RepositioningMove[],
  today: Date,
): PlannerRow[] {
  const map = new Map<string, PlannerRow>();
  const ensure = (loc: string, size: string): PlannerRow => {
    const location = norm(loc) || NOT_SET;
    const sizeType = norm(size) || NOT_SET;
    const k = keyOf(location, sizeType);
    let r = map.get(k);
    if (!r) { r = { location, sizeType, inStock: 0, expectedEmpties: 0, expectedNeeds: 0, plannedIn: 0, plannedOut: 0, surplus: 0 }; map.set(k, r); }
    return r;
  };

  // In stock: free empties = import returns held in a depot.
  const stock = buildEmptyStock(fleet as any[], today).filter(r => r.side === 'Import return');
  for (const r of stock) ensure(r.depot, r.sizeType).inStock += 1;

  // Expected empties: import boxes arrived but not yet returned.
  for (const row of fleet || []) {
    if (up((row as any).direction) !== 'IMPORT') continue;
    const stage = up((row as any).currentStage);
    if (stage === 'EMPTY RETURNED') continue;
    if (!IMPORT_HELD_STAGES.has(stage)) continue;
    const loc = norm((row as any).depotName) || cfsLocationForJob(row as any) || norm((row as any).podName);
    ensure(loc, (row as any).equipmentType).expectedEmpties += 1;
  }

  // Expected needs: export bookings without a box.
  for (const s of shipments || []) {
    if (up(s.status) === 'CANCELLED') continue;
    if (s.jobType !== 'Export') continue;
    const loc = norm(s.polName) || norm(s.placeOfReceipt);
    const unassigned = (s.containers || []).filter(c => !norm(c.containerNumber));
    if (s.containers && s.containers.length > 0) {
      for (const c of unassigned) ensure(loc, c.equipmentType).expectedNeeds += 1;
    } else if (Number((s as any).containerCount) > 0) {
      ensure(loc, NOT_SET).expectedNeeds += Number((s as any).containerCount);
    }
  }

  // Planned repositioning moves (a move marked done is already in the stock at its new depot).
  for (const m of moves || []) {
    if (m.doneAt) continue;
    const n = Number(m.boxes) || 0;
    if (n <= 0) continue;
    ensure(m.toDepot, m.sizeType).plannedIn += n;
    ensure(m.fromDepot, m.sizeType).plannedOut += n;
  }

  for (const r of map.values()) {
    r.surplus = r.inStock + r.expectedEmpties + r.plannedIn - r.plannedOut - r.expectedNeeds;
  }

  return Array.from(map.values()).sort((a, b) =>
    a.location === b.location ? a.sizeType.localeCompare(b.sizeType) : a.location.localeCompare(b.location),
  );
}
