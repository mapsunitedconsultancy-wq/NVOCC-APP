import { hblsOfJob } from '../../lib/jobHbl';
import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { PACKAGE_KINDS, PACKAGE_KIND_OTHER, canonicalPackageKind, formatPackages, kindSelectState } from '../../lib/packageKind';

/**
 * Round 11c fix 5 (E1 / E2): the job's and the HBL's cargo particulars in ONE place: packages, package kind,
 * "Uses of Product" and "Used in which product". Saving writes the job and every HBL of that job, so the Cargo Manifest,
 * the HBL and the IGM all read the same values.
 */
export const CargoParticularsEditor: React.FC<{ shipmentId: string; focusUses?: boolean }> = ({ shipmentId, focusUses }) => {
  const { shipments, hbls, updateShipment, updateHBL, showToast, currentUser } = useApp();
  const job = shipments.find(s => s.id === shipmentId);
  const jobHbls = hblsOfJob(hbls, job);
  const firstHbl = jobHbls[0];
  const usesRef = useRef<HTMLInputElement>(null);

  const initKind = kindSelectState(job?.packageType || firstHbl?.containers?.[0]?.packageDescription);
  const [count, setCount] = useState<number>(Number(job?.packagesCount) || 0);
  const [kindSel, setKindSel] = useState(initKind.select);
  const [kindOther, setKindOther] = useState(initKind.other);
  const [uses, setUses] = useState<string>(job?.usesOfProduct || firstHbl?.usesOfProduct || '');
  const [usedIn, setUsedIn] = useState<string>((job?.usedInIndustry || firstHbl?.usedInIndustry || '').replace(/^-$/, ''));

  useEffect(() => {
    if (focusUses && usesRef.current) {
      usesRef.current.scrollIntoView({ block: 'center', behavior: 'smooth' });
      usesRef.current.focus();
    }
  }, [focusUses]);

  if (!job) return null;
  const kind = kindSel === PACKAGE_KIND_OTHER ? kindOther.trim() : kindSel;

  const save = () => {
    if (!kind) { showToast('error', 'Package kind needed', 'Choose the package kind (Drums, Bags, Cartons ...).'); return; }
    updateShipment(job.id, { packagesCount: count, packageType: kind, usesOfProduct: uses.trim(), usedInIndustry: usedIn.trim() } as any);
    const upperKind = (canonicalPackageKind(kind) || 'Packages').toUpperCase();
    jobHbls.forEach(h => {
      const patch: Record<string, any> = { usesOfProduct: uses.trim().toUpperCase(), usedInIndustry: usedIn.trim().toUpperCase() };
      if (h.containers?.length) patch.containers = h.containers.map(c => ({ ...c, packageDescription: upperKind }));
      if (jobHbls.length === 1) patch.packageCountAndType = formatPackages(count, kind).toUpperCase();
      updateHBL(h.id, patch);
    });
    showToast('success', 'Cargo particulars saved', 'The job and its house B/L now carry the same packages, kind and uses of product.');
  };

  const field = 'w-full bg-[#16263F] border border-[#26395A] rounded-lg p-2 text-[#F4EFE6]';
  return (
    <div className="pt-2 border-t border-[#1C2D4A] space-y-2" data-cargo-particulars>
      <span className="text-[10px] text-[#6E6A64] uppercase block">Cargo particulars (job and house B/L)</span>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Packages</span>
          <input type="number" min={0} value={count} onChange={e => setCount(Number(e.target.value))} className={`${field} font-mono`} />
        </label>
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Package kind *</span>
          <select value={kindSel} onChange={e => setKindSel(e.target.value)} className={field}>
            <option value="">Select kind…</option>
            {PACKAGE_KINDS.map(k => <option key={k} value={k}>{k}</option>)}
            <option value={PACKAGE_KIND_OTHER}>{PACKAGE_KIND_OTHER}</option>
          </select>
          {kindSel === PACKAGE_KIND_OTHER && (
            <input type="text" value={kindOther} onChange={e => setKindOther(e.target.value)} placeholder="Type the package kind" className={`${field} mt-1`} />
          )}
        </label>
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Uses of Product</span>
          <input id="cargo-uses-of-product" ref={usesRef} type="text" value={uses} onChange={e => setUses(e.target.value)} className={field} />
        </label>
        <label className="block">
          <span className="text-[#A8A299] block mb-0.5">Used in which product</span>
          <input id="cargo-used-in" type="text" value={usedIn} onChange={e => setUsedIn(e.target.value)} className={field} />
        </label>
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={save} className="px-3 py-1.5 rounded-lg bg-[#E88B2A] text-[#0A1628] font-bold text-xs">Save cargo particulars</button>
      </div>
    </div>
  );
};
