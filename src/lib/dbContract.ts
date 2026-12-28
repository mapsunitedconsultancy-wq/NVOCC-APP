/**
 * Fix 14 S2: THE contract between this app and the database.
 *
 * Every table, column, RPC and storage bucket the app touches is listed here ONCE, with the type the code expects.
 * Three things are checked against this one list, so the front end and the back end can never drift apart again:
 *
 *   1. src/lib/fix14-s2.test.ts  — reads the real source files and proves every `.from(...).select(...)`, insert,
 *      update and `.rpc(...)` in src/ and supabase/functions/ only names columns that are in this contract.
 *   2. supabase/tests/fix14_s2_contract_test.sql — generated from this file by scripts/build-db-contract-sql.mjs
 *      and run by supabase/tests/run_migrations_twice.sh (off / on / live): it proves the DATABASE really has every
 *      table, column, type, RPC and bucket listed here.
 *   3. src/lib/fix14-s1.test.ts — proves docs/fix14-sync-map.md lists the same calls (no call goes undocumented).
 *
 * A new database call therefore fails the tests until it is added here AND the database really has it.
 *
 * `since` says when the object exists:
 *   'live'  — already on the live project (read 28-Dec-2026)
 *   'fix13' — created by supabase/migrations/20261228000001_fix13_impress.sql (NOT on live until Utsav runs it)
 *   'fix14' — created by supabase/migrations/20261228000002_fix14_sync.sql
 */

export type DbSince = 'live' | 'fix13' | 'fix14';

/** Type families. The code only cares about the family, not the exact Postgres type (varchar vs text vs bpchar). */
export type TypeFamily = 'text' | 'uuid' | 'int' | 'numeric' | 'bool' | 'json' | 'timestamp' | 'date';

/** Which Postgres udt_name values count as each family. */
export const TYPE_FAMILIES: Record<TypeFamily, readonly string[]> = {
  text: ['text', 'varchar', 'bpchar', 'name', 'citext'],
  uuid: ['uuid'],
  int: ['int2', 'int4', 'int8'],
  numeric: ['numeric', 'float4', 'float8'],
  bool: ['bool'],
  json: ['json', 'jsonb'],
  timestamp: ['timestamptz', 'timestamp'],
  date: ['date'],
};

export function familyOf(udtName: string): TypeFamily | null {
  const u = String(udtName || '').toLowerCase();
  for (const [family, names] of Object.entries(TYPE_FAMILIES)) {
    if ((names as readonly string[]).includes(u)) return family as TypeFamily;
  }
  return null;
}

export interface TableContract {
  since: DbSince;
  /** column name -> the type family the code expects */
  columns: Record<string, TypeFamily>;
  /** Plain-English note for the sync map. */
  note: string;
}

/**
 * Only the columns the app actually reads or writes are listed. A live table may have more columns; that is fine and
 * the SQL test does not complain about them. What it refuses is a column the CODE uses that the DATABASE lacks.
 */
export const DB_TABLES: Record<string, TableContract> = {
  tenant_workspace_state: {
    since: 'live',
    note: 'The one company snapshot (all business data as JSON), saved with a version compare-and-swap.',
    columns: {
      tenant_id: 'text',
      payload: 'json',
      updated_at: 'timestamp',
      version: 'int',
    },
  },
  tenant_audit_events: {
    since: 'live',
    note: 'Insert-only change history. Never updated, never deleted (database triggers refuse both).',
    columns: {
      id: 'uuid',
      tenant_id: 'text',
      event_id: 'text',
      occurred_at: 'timestamp',
      ts_label: 'text',
      user_name: 'text',
      user_id: 'text',
      user_role: 'text',
      action: 'text',
      module: 'text',
      entity_id: 'text',
      details: 'text',
      old_value: 'text',
      new_value: 'text',
      source: 'text',
      created_at: 'timestamp',
    },
  },
  users: {
    since: 'live',
    note: 'The company roster. Role and company are trusted from here first (then app_metadata).',
    columns: {
      id: 'uuid',
      tenant_id: 'uuid',
      email: 'text',
      name: 'text',
      phone: 'text',
      role: 'text',
      title: 'text',
      department: 'text',
      avatar: 'text',
      status: 'text',
      // Fix 14 S6: set when a Super Admin removed the login. The column was always here; until fix 14 nothing read it,
      // so a removed login kept working and still showed in Settings > Users.
      deleted_at: 'timestamp',
      last_login: 'timestamp',
      branch: 'text',
      firm_name: 'text',
      company_name: 'text',
      gst_number: 'text',
      contact_person: 'text',
      plan: 'text',
    },
  },
  tenants: {
    since: 'live',
    note: 'One row per company: legal name, trade name and the tax numbers printed on documents.',
    columns: {
      id: 'uuid',
      code: 'text',
      legal_name: 'text',
      trade_name: 'text',
      gstin: 'text',
      pan: 'text',
      iec: 'text',
      base_currency: 'text',
      is_active: 'bool',
      updated_at: 'timestamp',
    },
  },
  customer_portal_tokens: {
    since: 'live',
    note: 'One public tracking token per job, minted by staff and read by the no-sign-in tracking page.',
    columns: {
      tenant_id: 'text',
      token: 'text',
      shipment_id: 'text',
    },
  },
  ports: {
    since: 'live',
    note: 'Read-only reference list of ports (public read). Used only by the connection health check.',
    columns: {
      locode: 'text',
      name: 'text',
    },
  },
  tenant_rate_rows: {
    since: 'fix13',
    note: 'The lines\u2019 rate sheets for the Rate desk. Rows are only marked deleted, never removed.',
    columns: {
      id: 'uuid',
      tenant_id: 'text',
      upload_id: 'uuid',
      carrier_name: 'text',
      carrier_scac: 'text',
      pol_code: 'text',
      pod_code: 'text',
      via_code: 'text',
      equipment: 'text',
      currency: 'text',
      base_freight: 'numeric',
      surcharges: 'json',
      all_in: 'numeric',
      valid_from: 'date',
      valid_to: 'date',
      transit_days: 'int',
      free_days_pol: 'int',
      free_days_pod: 'int',
      service: 'text',
      contract_ref: 'text',
      remarks: 'text',
      source_file: 'text',
      created_at: 'timestamp',
      deleted_at: 'timestamp',
    },
  },
  ai_usage: {
    since: 'fix13',
    note: 'One row per AI call, so the monthly cap is counted on the server. The browser can only read it.',
    columns: {
      id: 'uuid',
      tenant_id: 'text',
      user_id: 'uuid',
      action: 'text',
      doc_kind: 'text',
      model: 'text',
      input_tokens: 'int',
      output_tokens: 'int',
      ok: 'bool',
      question_start: 'bool',
      created_at: 'timestamp',
    },
  },
};

export interface RpcContract {
  since: DbSince;
  /** argument name -> type family, in the order the function declares them */
  args: Array<[string, TypeFamily]>;
  returns: TypeFamily | 'setof' | 'void';
  note: string;
}

export const DB_RPCS: Record<string, RpcContract> = {
  allocate_doc_number: {
    since: 'live',
    args: [['p_tenant_id', 'text'], ['p_doc_type', 'text'], ['p_fy', 'text'], ['p_prefix', 'text'], ['p_seed_max', 'int']],
    returns: 'int',
    note: 'The company\u2019s server counter: the next running number of a document series. Never a browser counter.',
  },
  allocate_doc_number_service: {
    since: 'live',
    args: [['p_tenant_id', 'text'], ['p_doc_type', 'text'], ['p_fy', 'text'], ['p_prefix', 'text'], ['p_seed_max', 'int']],
    returns: 'int',
    note: 'The same counter for the Edge Functions (service role), used for a customer\u2019s SI number.',
  },
  email_is_registered: {
    since: 'live',
    args: [['p_email', 'text']],
    returns: 'bool',
    note: '"Is this email already registered?" as a yes / no question, so signed-out visitors read no login rows.',
  },
  tenant_rate_uploads: {
    since: 'fix13',
    args: [],
    returns: 'setof',
    note: 'One row per uploaded rate sheet of this company (for the Rate desk\u2019s upload list).',
  },
  tenant_rates_expiring: {
    since: 'fix13',
    args: [['p_days', 'int']],
    returns: 'setof',
    note: 'Rates ending within N days, per line.',
  },
  ai_usage_this_month: {
    since: 'fix13',
    args: [['p_action', 'text']],
    returns: 'int',
    note: 'This company\u2019s AI calls this month (IST), for the usage counter in Settings > AI.',
  },
};

export interface BucketContract {
  since: DbSince;
  isPublic: boolean;
  note: string;
}

export const DB_BUCKETS: Record<string, BucketContract> = {
  'workspace-files': {
    since: 'live',
    isPublic: false,
    note: 'Every company file (documents, branding images), in a folder per company. Private: links are signed.',
  },
  'firm-branding': {
    since: 'live',
    isPublic: true,
    note: 'Older public bucket. Read-only now: fix 11 moved branding images into workspace-files.',
  },
};

/** Tables the app must NEVER touch (they have row-level security on with no policy, so they always read empty). */
export const DB_TABLES_NOT_USED: readonly string[] = [
  'bl_amendments', 'cfs_charges', 'cfs_facilities', 'consolidation_items', 'container_events', 'credit_profiles',
  'dd_tracking', 'do_containers', 'egm_lines', 'eir_records', 'hs_codes', 'igm_lines', 'invoice_lines',
  'party_bank_accounts', 'party_contacts', 'payments', 'quotation_lines', 'rate_surcharges', 'reefer_logs',
  'sac_codes', 'shipment_charges', 'shipment_events', 'shipment_parties', 'shipping_bills', 'un_dangerous_goods',
  'vessels',
  // These hold the OLD row-per-record design. All business data lives in the snapshot, so the app uses none of them.
  'advance_filings', 'agent_ledger_entries', 'agent_settlements', 'ai_insights', 'approval_requests', 'approval_rules',
  'audit_log', 'bl_templates', 'branches', 'cha_jobs', 'commission_rules', 'consolidations', 'container_types',
  'containers', 'currencies', 'dd_slabs', 'delivery_orders', 'dg_declarations', 'document_counters', 'documents',
  'egm_filings', 'fx_rates', 'house_bls', 'igm_records', 'insurance_policies', 'integration_logs', 'invoices',
  'lc_records', 'master_bls', 'message_templates', 'messages', 'number_series', 'organizations', 'outbox', 'parties',
  'quotations', 'rate_cards', 'shipments', 'shipping_instructions', 'shipping_lines', 'tenant_doc_counters',
  'transporter_rate_cards', 'trucking_trips', 'webhook_endpoints',
];

/** Every table name the contract knows about. */
export const CONTRACT_TABLE_NAMES: readonly string[] = Object.keys(DB_TABLES);

/** True when `udtName` is acceptable for the family the contract asks for. */
export function typeMatches(family: TypeFamily, udtName: string): boolean {
  return familyOf(udtName) === family;
}

/** The objects that exist once a given set of migrations has been run. */
export function objectsAvailable(after: DbSince): { tables: string[]; rpcs: string[] } {
  const rank: Record<DbSince, number> = { live: 0, fix13: 1, fix14: 2 };
  const max = rank[after];
  return {
    tables: Object.entries(DB_TABLES).filter(([, t]) => rank[t.since] <= max).map(([n]) => n),
    rpcs: Object.entries(DB_RPCS).filter(([, r]) => rank[r.since] <= max).map(([n]) => n),
  };
}
