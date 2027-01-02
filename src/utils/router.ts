export interface RouteInfo {
  view: string;
  param?: string;
}

export const VIEW_TO_PATH: Record<string, string> = {
  dashboard: '/dashboard',
  owner: '/owner', // Fix 15b O1
  shipments: '/shipments',
  hbl: '/hbl',
  mbl: '/mbl',
  delivery_orders: '/delivery-orders',
  consolidation: '/consolidation',
  container_control: '/container-control',
  quotation_pipeline: '/pipeline',
  tariff: '/tariff', // Fix 16 1.2
  rate_requests: '/rate-requests', // Fix 16 2.2
  invoicing: '/invoicing',
  agent_accounting: '/accounting',
  crm: '/parties',
  vault: '/documents', // Links appear as /documents
  customer_portal: '/customer-portal',
  communication: '/communication',
  reports: '/reports',
  settings: '/settings',
  intelligence: '/intelligence',
  export_manifest: '/export-manifest',
  import_manifest: '/import-manifest',
  shipping_instructions: '/shipping-instructions',
  cha_tracker: '/cha-tracker',
  trucking_jobs: '/trucking',
  dangerous_goods: '/dangerous-goods',
  vgm: '/vgm',
  payables: '/payables',
  sailing_hub: '/sailing-hub',
  tdr: '/tdr',
  arrival_notices: '/arrival-notices',
  cargo_manifest: '/cargo-manifest',
  tracking_hub: '/tracking',
  public_tracking: '/track',
  ccontrol_public: '/ccontrol',
  login: '/login',
  register: '/register',
};

export const PATH_TO_VIEW: Record<string, string> = {
  '/dashboard': 'dashboard',
  '/owner': 'owner', // Fix 15b O1
  '/command-center': 'dashboard',
  '/shipments': 'shipments',
  '/hbl': 'hbl',
  '/mbl': 'mbl',
  '/delivery-order': 'delivery_orders',
  '/delivery-orders': 'delivery_orders',
  '/delivery_orders': 'delivery_orders',
  '/consolidation': 'consolidation',
  '/lcl-consolidation': 'consolidation',
  '/container-control': 'container_control',
  '/container_control': 'container_control',
  '/equipment': 'container_control',
  '/pipeline': 'quotation_pipeline',
  '/tariff': 'tariff', // Fix 16 1.2
  '/rate-requests': 'rate_requests', // Fix 16 2.2
  '/quotation-pipeline': 'quotation_pipeline',
  '/quotation_pipeline': 'quotation_pipeline',
  '/invoicing': 'invoicing',
  '/invoices': 'invoicing',
  '/billing': 'invoicing',
  '/accounting': 'agent_accounting',
  '/agent-accounting': 'agent_accounting',
  '/agent_accounting': 'agent_accounting',
  '/parties': 'crm',
  '/crm': 'crm',
  '/documents': 'vault', // Links appear as /documents
  '/vault': 'vault',
  '/customer-portal': 'customer_portal',
  '/customer_portal': 'customer_portal',
  '/communication': 'communication',
  '/reports': 'reports',
  '/settings': 'settings',
  '/intelligence': 'intelligence',
  '/corridor-intelligence': 'intelligence',
  '/export-manifest': 'export_manifest',
  '/export_manifest': 'export_manifest',
  '/egm': 'export_manifest',
  '/import-manifest': 'import_manifest',
  '/import_manifest': 'import_manifest',
  '/igm': 'import_manifest',
  '/shipping-instructions': 'shipping_instructions',
  '/shipping_instructions': 'shipping_instructions',
  '/cha-tracker': 'cha_tracker',
  '/cha_tracker': 'cha_tracker',
  '/customs': 'cha_tracker',
  '/trucking': 'trucking_jobs',
  '/trucking-jobs': 'trucking_jobs',
  '/trucking_jobs': 'trucking_jobs',
  '/dangerous-goods': 'dangerous_goods',
  '/dangerous_goods': 'dangerous_goods',
  '/vgm': 'vgm',
  '/vgm-control': 'vgm',
  '/payables': 'payables',
  '/vendor-payables': 'payables',
  '/vendor-bills': 'payables',
  '/sailing-hub': 'sailing_hub',
  '/sailing-schedule': 'sailing_hub',
  '/vessels': 'sailing_hub',
  '/tdr': 'tdr',
  '/tdr-onboard': 'tdr',
  '/onboard-list': 'tdr',
  '/arrival-notices': 'arrival_notices',
  '/arrival-notice': 'arrival_notices',
  '/cargo-manifest': 'cargo_manifest',
  '/containers': 'container_control',
  '/document-vault': 'vault',
  '/quotations': 'quotation_pipeline',
  '/track': 'tracking_hub',
  '/tracking': 'tracking_hub',
  '/public-tracking': 'tracking_hub',
  '/public_tracking': 'tracking_hub',
  '/ccontrol': 'ccontrol_public',
  '/login': 'login',
  '/register': 'register',
  '/landing': 'login',
  '/landing_page': 'login',
  '/': 'login',
};

/** 'filter:' and 'tab:' say how to show a page; anything else is the record that gets its own address. */
const isRecord = (param?: string): param is string => Boolean(param) && !/^(filter|tab):/.test(param!);

/**
 * Returns the URL path string for a given view and optional param
 */
export function getPathForView(view: string, param?: string): string {
  // Parameterized routes
  if (view === 'shipments' && isRecord(param)) {
    return `/shipments/${encodeURIComponent(param)}`;
  }
  if (view === 'hbl' && isRecord(param)) {
    return `/hbl/${encodeURIComponent(param)}`;
  }
  if (view === 'delivery_orders' && isRecord(param)) {
    return `/delivery-orders/${encodeURIComponent(param)}`;
  }
  if (view === 'mbl' && isRecord(param)) {
    return `/mbl/${encodeURIComponent(param)}`;
  }
  if (view === 'invoicing' && isRecord(param)) {
    return `/invoices/${encodeURIComponent(param)}`;
  }
  if (view === 'crm' && isRecord(param)) {
    return `/crm/${encodeURIComponent(param)}`;
  }
  if (view === 'cha_tracker' && isRecord(param)) {
    return `/customs/${encodeURIComponent(param)}`;
  }
  if (view === 'quotation_pipeline' && isRecord(param)) {
    return `/quotes/${encodeURIComponent(param)}`;
  }
  if (view === 'public_tracking' && param) {
    return `/tracking/${encodeURIComponent(param)}`;
  }
  if (view === 'ccontrol_public' && param) {
    return `/ccontrol/${encodeURIComponent(param)}`;
  }

  return VIEW_TO_PATH[view] || '/login';
}

/**
 * Resolves view and param from browser pathname
 */
export function getViewForPath(pathname: string): RouteInfo {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';

  // Check sub-routes: /shipments/:id
  const shipmentMatch = cleanPath.match(/^\/shipments\/(.+)$/);
  if (shipmentMatch) {
    return { view: 'shipments', param: decodeURIComponent(shipmentMatch[1]) };
  }

  // Check sub-routes: /hbl/:id
  const hblMatch = cleanPath.match(/^\/hbl\/(.+)$/i);
  if (hblMatch) {
    return { view: 'hbl', param: decodeURIComponent(hblMatch[1]) };
  }

  // Check sub-routes: /delivery-orders/:id or /delivery_orders/:id
  const doMatch = cleanPath.match(/^\/(?:delivery-orders|delivery_orders)\/(.+)$/i);
  if (doMatch) {
    return { view: 'delivery_orders', param: decodeURIComponent(doMatch[1]) };
  }

  // Check sub-routes: /mbl/:id
  const mblMatch = cleanPath.match(/^\/mbl\/(.+)$/i);
  if (mblMatch) {
    return { view: 'mbl', param: decodeURIComponent(mblMatch[1]) };
  }

  // Check sub-routes: /invoices/:id, /invoicing/:id, /billing/:id
  const invoiceMatch = cleanPath.match(/^\/(?:invoices|invoicing|billing)\/(.+)$/i);
  if (invoiceMatch) {
    return { view: 'invoicing', param: decodeURIComponent(invoiceMatch[1]) };
  }

  // Check sub-routes: /crm/:id or /parties/:id
  const crmMatch = cleanPath.match(/^\/(?:crm|parties)\/(.+)$/i);
  if (crmMatch) {
    return { view: 'crm', param: decodeURIComponent(crmMatch[1]) };
  }

  // Check sub-routes: /customs/:id, /cha-tracker/:id, /cha_tracker/:id
  const customsMatch = cleanPath.match(/^\/(?:customs|cha-tracker|cha_tracker)\/(.+)$/i);
  if (customsMatch) {
    return { view: 'cha_tracker', param: decodeURIComponent(customsMatch[1]) };
  }

  // Check sub-routes: /quotes/:id or /quotations/:id
  const quoteMatch = cleanPath.match(/^\/(?:quotes|quotations|pipeline)\/(.+)$/i);
  if (quoteMatch) {
    return { view: 'quotation_pipeline', param: decodeURIComponent(quoteMatch[1]) };
  }

  // Check sub-routes: /track/:id or /tracking/:id
  const trackMatch = cleanPath.match(/^\/(?:track|tracking)\/(.+)$/);
  if (trackMatch) {
    return { view: 'public_tracking', param: decodeURIComponent(trackMatch[1]) };
  }

  // Check sub-routes: /ccontrol/:container
  const ccontrolMatch = cleanPath.match(/^\/ccontrol\/(.+)$/);
  if (ccontrolMatch) {
    return { view: 'ccontrol_public', param: decodeURIComponent(ccontrolMatch[1]) };
  }

  const directView = PATH_TO_VIEW[cleanPath.toLowerCase()];
  if (directView) {
    return { view: directView };
  }

  // Round 11c fix 2 (Part 2.7): root resolves to login; any other unmapped
  // path resolves to 'not_found' so a signed-in user sees a 404, not the sign-in form.
  if (cleanPath === '/' || cleanPath === '') {
    return { view: 'login' };
  }
  return { view: 'not_found' };
}

