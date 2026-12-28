/**
 * Fix 10 A3: LCL consolidation boxes used to live only in ConsolidationPage local state, so they never reached a
 * second browser. The type and the seed records are lifted here so both AppContext (the synced owner of the list)
 * and ConsolidationPage can share them.
 */
export interface LclBoxItem {
  id: string;
  hbl: string;
  shipper: string;
  consigneeName?: string;
  consigneeAddress?: string;
  cbm: number;
  weight: number;
  pkgs: string;
  dest: string;
}

export interface LclConsolidationBox {
  id: string;
  containerNumber: string;
  equipmentType: "20'GP" | "40'HC";
  portOfLoading: string;
  portOfDischarge: string;
  sealNumber: string;
  mblNumber: string;
  sharedFreightUSD?: number;
  status?: 'DRAFT' | 'ISSUED';
  issuedAt?: string;
  items: LclBoxItem[];
}

/** One empty box for every company except the demo company (which keeps its sample consolidation). */
export const BLANK_LCL_BOX: LclConsolidationBox = {
  id: 'lcl-box-1',
  containerNumber: '',
  equipmentType: "40'HC",
  portOfLoading: '',
  portOfDischarge: '',
  sealNumber: '',
  mblNumber: '',
  status: 'DRAFT',
  items: [],
};

export const DEMO_LCL_BOXES: LclConsolidationBox[] = [
  {
    id: 'lcl-box-1',
    containerNumber: 'GESU5522039',
    equipmentType: "40'HC",
    portOfLoading: 'Mundra (INMUN)',
    portOfDischarge: 'Jebel Ali (AEJEA)',
    sealNumber: 'KL889102',
    mblNumber: 'MSCU-LCL-JEA-2026',
    status: 'DRAFT',
    items: [
      { id: '1', hbl: 'MAPS-HBL-240315-01', shipper: 'Krishna Ceramics', consigneeName: 'Al Faraj Trading LLC', consigneeAddress: 'Jebel Ali Free Zone JA-2, Warehouse 14, Dubai, UAE', cbm: 24.5, weight: 9800, pkgs: '450 Bags Tiles', dest: 'Jebel Ali (AEJEA)' },
      { id: '2', hbl: 'MAPS-HBL-240316-01', shipper: 'Pragati Ceramics', consigneeName: 'Al Maya Trading Group LLC', consigneeAddress: 'Al Quoz Industrial 3, Dubai, UAE', cbm: 22.0, weight: 8900, pkgs: '380 Cartons Wall Tiles', dest: 'Jebel Ali (AEJEA)' },
      { id: '3', hbl: 'MAPS-HBL-240318-01', shipper: 'Saurashtra Minerals', consigneeName: 'Middle East Industrial Clays FZE', consigneeAddress: 'Jebel Ali Industrial Area, Dubai, UAE', cbm: 18.0, weight: 7400, pkgs: '12 Jumbo Bags Clay', dest: 'Jebel Ali (AEJEA)' },
    ],
  },
];

/** Initial LCL box list for a company: its saved list, else one blank box (demo company keeps its sample). */
export function seedLclBoxes(isNewTenant: boolean): LclConsolidationBox[] {
  return isNewTenant ? [BLANK_LCL_BOX] : DEMO_LCL_BOXES;
}

/** Fix 14 T1: change one box. A company with no saved box yet works in the blank first box; its first change saves that box (it used to be lost). */
export function changeLclBox(saved: LclConsolidationBox[], shown: LclConsolidationBox, change: (b: LclConsolidationBox) => LclConsolidationBox): LclConsolidationBox[] {
  return saved.some(b => b.id === shown.id) ? saved.map(b => (b.id === shown.id ? change(b) : b)) : [...saved, change({ ...shown, items: [...(shown.items || [])] })];
}
