import React, { useEffect, useMemo, useState } from 'react';
import { getLoadedFullPorts, loadFullPortList, onFullPortsLoaded, portCoordinates } from '../../lib/fullLists';
import { MAP_H, MAP_W, geometryPath, lanePath, project } from '../../lib/laneMap';
import { formatDateStandard } from '../../utils/systemClock';

/**
 * Fix 10 D6: the one job's lane on the world map (POL → POD), with the LAST KNOWN POSITION the user typed.
 * No API, no invented position (R-f / R-c): a position shows only when the user typed a lat/long or a port, and it
 * carries the date it was true. Reuses the offline world shapes and UN/LOCODE port coordinates from the fix-9 map.
 */
let worldCache: string[] | null = null;
let worldLoad: Promise<string[]> | null = null;
function loadWorld(): Promise<string[]> {
  if (worldCache) return Promise.resolve(worldCache);
  if (!worldLoad) {
    worldLoad = Promise.all([
      import('world-atlas/countries-110m.json?url').then(m => fetch(m.default)).then(r => r.json()),
      import('topojson-client'),
    ]).then(([topo, tc]: [any, any]) => {
      const fc = tc.feature(topo, topo.objects.countries);
      worldCache = (fc.features || []).map((f: any) => geometryPath(f.geometry)).filter(Boolean);
      return worldCache!;
    }).catch(() => { worldLoad = null; return []; });
  }
  return worldLoad;
}

export interface JobTrackingMapJob {
  jobType?: string;
  polCode?: string; polName?: string;
  podCode?: string; podName?: string;
  fpodCode?: string; fpodName?: string;
  lastKnownPosition?: { lat?: number; lng?: number; portCode?: string; portName?: string; asOf?: string; note?: string };
}

export const JobTrackingMap: React.FC<{ job: JobTrackingMapJob; providerConnected?: boolean }> = ({ job, providerConnected = false }) => {
  const [world, setWorld] = useState<string[] | null>(worldCache);
  const [, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    loadWorld().then(w => { if (alive) setWorld(w); });
    void loadFullPortList();
    const off = onFullPortsLoaded(() => setTick(t => t + 1));
    return () => { alive = false; off(); };
  }, []);

  const laneColour = job.jobType === 'Import' ? '#38BDF8' : job.jobType === 'Cross-trade' ? '#A78BFA' : '#E88B2A';

  const geo = useMemo(() => {
    const list = getLoadedFullPorts();
    const coord = (code?: string) => (code ? portCoordinates(code, list) : null);
    const a = coord(job.polCode);
    const b = coord(job.fpodCode || job.podCode);
    const missing: string[] = [];
    if (!a) missing.push(job.polName || job.polCode || 'POL');
    if (!b) missing.push(job.fpodName || job.podName || job.fpodCode || job.podCode || 'POD');

    // last known position: lat/long if typed, else the typed port's coordinates
    let pos: [number, number] | null = null;
    const lkp = job.lastKnownPosition;
    if (lkp) {
      if (typeof lkp.lat === 'number' && typeof lkp.lng === 'number' && !isNaN(lkp.lat) && !isNaN(lkp.lng)) {
        pos = project(lkp.lng, lkp.lat);
      } else if (lkp.portCode) {
        const c = coord(lkp.portCode);
        if (c) pos = c;
      }
    }
    return { a, b, missing, pos };
  }, [job.polCode, job.podCode, job.fpodCode, job.lastKnownPosition, world]);

  const lkp = job.lastKnownPosition;
  const hasPos = Boolean(geo.pos);

  return (
    <div className="space-y-2" data-job-map>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold text-[#A8A299] uppercase">Lane &amp; last known position</span>
        <span className="px-2 py-0.5 rounded text-[9px] font-bold border bg-slate-800 text-slate-300 border-slate-600" data-job-map-status>
          {providerConnected ? 'Live tracking on' : 'Tracking: Not connected'}
        </span>
      </div>
      <div className="rounded-lg overflow-hidden border border-[#26395A] bg-[#0A1628]">
        <svg viewBox={`0 0 ${MAP_W} ${MAP_H}`} className="w-full h-auto" role="img" aria-label="Job lane map">
          <rect width={MAP_W} height={MAP_H} fill="#0A1628" />
          {(world || []).map((d, i) => <path key={i} d={d} fill="#16263F" stroke="#26395A" strokeWidth={0.4} />)}
          {geo.a && geo.b && <path d={lanePath(geo.a, geo.b)} fill="none" stroke={laneColour} strokeWidth={2} strokeLinecap="round" opacity={0.9} />}
          {geo.a && <circle cx={geo.a[0]} cy={geo.a[1]} r={4} fill={laneColour} />}
          {geo.b && <circle cx={geo.b[0]} cy={geo.b[1]} r={4} fill={laneColour} />}
          {geo.pos && (
            <g data-job-map-position>
              <circle cx={geo.pos[0]} cy={geo.pos[1]} r={6} fill="#FBBF24" stroke="#0A1628" strokeWidth={1.5} />
              <circle cx={geo.pos[0]} cy={geo.pos[1]} r={11} fill="none" stroke="#FBBF24" strokeWidth={1} opacity={0.5} />
            </g>
          )}
        </svg>
      </div>
      <div className="text-[10px] text-[#A8A299] space-y-0.5">
        <p><span className="inline-block w-2 h-2 rounded-full align-middle mr-1" style={{ background: laneColour }} /> {job.polName || job.polCode || '—'} → {job.fpodName || job.podName || job.fpodCode || job.podCode || '—'}</p>
        {hasPos
          ? <p data-job-map-pos-label><span className="inline-block w-2 h-2 rounded-full align-middle mr-1 bg-amber-400" /> Last known: {lkp?.portName || lkp?.portCode || (typeof lkp?.lat === 'number' ? `${lkp?.lat?.toFixed(2)}, ${lkp?.lng?.toFixed(2)}` : '—')}{lkp?.asOf ? ` · as of ${formatDateStandard(lkp.asOf)}` : ''}{lkp?.note ? ` · ${lkp.note}` : ''}</p>
          : <p data-job-map-no-pos className="text-[#6E6A64]">No position typed yet. Enter the last known port or lat/long on the job to show it here.{!providerConnected ? ' A live provider can be connected later (Settings → Integrations).' : ''}</p>}
        {geo.missing.length > 0 && <p className="text-[#6E6A64]">Not placed (no coordinates): {geo.missing.join(', ')}.</p>}
      </div>
    </div>
  );
};
