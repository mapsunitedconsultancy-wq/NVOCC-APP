import React, { useEffect, useMemo, useState } from 'react';
import type { TradeLaneRow } from '../../lib/dashboardMetrics';
import { getLoadedFullPorts, loadFullPortList, onFullPortsLoaded, portCoordinates } from '../../lib/fullLists';
import { LANE_COLOURS, MAP_H, MAP_W, geometryPath, lanePath, laneWidth, project } from '../../lib/laneMap';
import { formatDateStandard } from '../../utils/systemClock';

/**
 * Fix 9 C1: world map of the company's active trade lanes. Works offline: the country shapes (Natural Earth
 * 1:110m via world-atlas) and the port positions (UN/LOCODE) are part of the app and load only when the map opens.
 * A port without a known position is listed under the map, never placed at a guessed spot.
 */
let worldCache: string[] | null = null;
let worldLoad: Promise<string[]> | null = null;

function loadWorld(): Promise<string[]> {
  if (worldCache) return Promise.resolve(worldCache);
  if (!worldLoad) {
    worldLoad = Promise.all([
      import('world-atlas/countries-110m.json?url').then(m => fetch(m.default)).then(r => r.json()),
      import('topojson-client'),
    ]).then(([topo, tc]) => {
      const fc = tc.feature(topo, topo.objects.countries);
      worldCache = (fc.features || []).map((f: any) => geometryPath(f.geometry)).filter(Boolean);
      return worldCache!;
    }).catch(() => { worldLoad = null; return []; });
  }
  return worldLoad;
}

const fmt = (raw: string) => (raw ? formatDateStandard(raw) : '—');

export const LaneMap: React.FC<{ lanes: TradeLaneRow[]; onPickLane: (key: string) => void }> = ({ lanes, onPickLane }) => {
  const [world, setWorld] = useState<string[] | null>(worldCache);
  const [portsTick, setPortsTick] = useState(0);
  const [hover, setHover] = useState<TradeLaneRow | null>(null);

  useEffect(() => {
    let alive = true;
    loadWorld().then(w => { if (alive) setWorld(w); });
    void loadFullPortList();
    const off = onFullPortsLoaded(() => setPortsTick(t => t + 1));
    return () => { alive = false; off(); };
  }, []);

  const placed = useMemo(() => {
    const list = getLoadedFullPorts();
    const coord = (code: string) => (code ? portCoordinates(code, list) : null);
    const missing = new Map<string, string>();
    const drawn: Array<{ lane: TradeLaneRow; a: [number, number]; b: [number, number] }> = [];
    for (const lane of lanes) {
      const a = coord(lane.polCode);
      const b = coord(lane.podCode);
      if (!a) missing.set(lane.polCode || lane.polName, lane.polCode ? `${lane.polName} (${lane.polCode})` : lane.polName);
      if (!b) missing.set(lane.podCode || lane.podName, lane.podCode ? `${lane.podName} (${lane.podCode})` : lane.podName);
      if (a && b) drawn.push({ lane, a, b });
    }
    const dots = new Map<string, { name: string; at: [number, number] }>();
    for (const d of drawn) {
      dots.set(d.lane.polCode, { name: d.lane.polName, at: d.a });
      dots.set(d.lane.podCode, { name: d.lane.podName, at: d.b });
    }
    // A port that is on the map through one lane is not "missing" because another lane could not be drawn.
    for (const code of dots.keys()) missing.delete(code);
    return { drawn, dots: Array.from(dots.entries()), missing: Array.from(missing.values()), loaded: Boolean(list) };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lanes, portsTick]);

  const maxTeu = Math.max(0, ...lanes.map(l => l.teu));

  if (lanes.length === 0) {
    return <p className="text-[#6E6A64] py-6 text-center" data-lane-map-empty>No active lanes yet</p>;
  }

  return (
    <div className="space-y-2" data-lane-map>
      <div className="relative rounded-lg border border-[#26395A] bg-[#0A1628] overflow-hidden">
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="w-full h-auto block" role="img" aria-label="World map of active trade lanes">
          <rect x={0} y={0} width={MAP_W} height={MAP_H} fill="#0A1628" pointerEvents="none" />
          {(world || []).map((d, i) => (
            <path key={i} d={d} fill="#16263F" stroke="#26395A" strokeWidth={0.5} pointerEvents="none" />
          ))}
          {placed.drawn.map(({ lane, a, b }) => (
            <path
              key={lane.key}
              d={lanePath(a, b)}
              fill="none"
              stroke={LANE_COLOURS[lane.direction] || LANE_COLOURS.Export}
              strokeOpacity={hover && hover.key !== lane.key ? 0.35 : 0.9}
              strokeWidth={laneWidth(lane.teu, maxTeu)}
              strokeLinecap="round"
              className="cursor-pointer"
              onMouseEnter={() => setHover(lane)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onPickLane(lane.key)}
              data-lane={lane.key}
            >
              <title>{`${lane.polName} → ${lane.podName}: ${lane.jobs} job(s), ${lane.teu} TEU`}</title>
            </path>
          ))}
          {(() => {
            // C1: keep port-code labels from overlapping. Place each label to the upper-right of its dot; if that
            // box collides with one already placed, try below; if still colliding, hide the label (the dot keeps a
            // hover title so the port is never lost). Nothing is invented — only the placement changes.
            const takenRects: Array<[number, number, number, number]> = [];
            const collides = (r: [number, number, number, number]) =>
              takenRects.some(t => !(r[0] > t[2] || r[2] < t[0] || r[1] > t[3] || r[3] < t[1]));
            return placed.dots.map(([code, p]) => {
              const [x, y] = project(p.at[1], p.at[0]);
              const w = String(code).length * 5.4;
              const candidates: Array<[number, number]> = [[x + 5, y - 4], [x + 5, y + 9], [x - 5 - w, y - 4], [x - 5 - w, y + 9]];
              let labelPos: [number, number] | null = null;
              for (const [lx, ly] of candidates) {
                const rect: [number, number, number, number] = [lx, ly - 8, lx + w, ly + 2];
                if (!collides(rect)) { takenRects.push(rect); labelPos = [lx, ly]; break; }
              }
              return (
                <g key={code}>
                  <circle cx={x} cy={y} r={3.5} fill="#F4EFE6" stroke="#0A1628" strokeWidth={1} />
                  {labelPos && <text x={labelPos[0]} y={labelPos[1]} fontSize={9} fill="#D9D4C9">{code}</text>}
                  <title>{code}</title>
                </g>
              );
            });
          })()}
        </svg>
        {!world && <p className="absolute inset-x-0 top-2 text-center text-[10px] text-[#A8A299]">Loading map…</p>}
        {hover && (
          <div className="absolute left-2 bottom-2 rounded-lg border border-[#26395A] bg-[#0F1D33]/95 px-3 py-2 text-[11px] text-[#D9D4C9] space-y-0.5" data-lane-hover>
            <p className="font-bold text-[#F4EFE6]">{hover.polName} → {hover.podName}</p>
            <p>{hover.direction} · {hover.jobs} {hover.jobs === 1 ? 'job' : 'jobs'} · {hover.teu} TEU</p>
            <p>Next ETD {fmt(hover.nextEtd)} · Next ETA {fmt(hover.nextEta)}</p>
            <p className="text-[#A8A299]">Click the line to filter the list to this lane.</p>
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-[10px] text-[#A8A299]">
        <span className="flex items-center gap-1"><span className="inline-block w-4 h-1 rounded" style={{ background: LANE_COLOURS.Export }} /> Export</span>
        <span className="flex items-center gap-1"><span className="inline-block w-4 h-1 rounded" style={{ background: LANE_COLOURS.Import }} /> Import</span>
        <span className="flex items-center gap-1"><span className="inline-block w-4 h-1 rounded" style={{ background: LANE_COLOURS['Cross-trade'] }} /> Cross-trade</span>
        <span>Line thickness = TEU</span>
      </div>
      {placed.loaded && placed.missing.length > 0 && (
        <p className="text-[10px] text-amber-300" data-not-on-map>
          Not on map: {placed.missing.join(', ')} (no known position for this port)
        </p>
      )}
    </div>
  );
};

export default LaneMap;
