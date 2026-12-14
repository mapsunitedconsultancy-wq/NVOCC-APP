import { getStoredWorkspaceOwner } from '../lib/tenantWorkspace';
import { supabase, isSupabaseConfigured } from './supabase';

export interface WorkspaceSnapshot {
  shipments?: any[];
  hbls?: any[];
  mbls?: any[];
  invoices?: any[];
  vendorBills?: any[];
  salesQuotations?: any[];
  parties?: any[];
  managedContainers?: any[];
  vgmDeclarations?: any[];
  dgShipments?: any[];
  chaJobs?: any[];
  igmRecords?: any[];
  shippingInstructions?: any[];
  deliveryOrders?: any[];
  arrivalNotices?: any[];
  approvalRequests?: any[];
  auditLogs?: any[];
  sailings?: any[];
  consolidations?: any[];
  documents?: any[];
  communications?: any[];
  chargeMaster?: any[];
  numberingConfig?: any;
  updatedAt?: string;
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isUuid(val?: string | null): boolean {
  return Boolean(val && UUID_REGEX.test(val.trim()));
}

/**
 * Loads the persisted multi-module workspace snapshot for the tenant from Supabase
 * (`tenant_workspace_state` table), returning null cleanly if offline or not yet initialized.
 */
export async function fetchWorkspaceSnapshotFromSupabase(tenantKey: string): Promise<WorkspaceSnapshot | null> {
  if (!isSupabaseConfigured || !supabase || !tenantKey) return null;
  try {
    const { data, error } = await supabase
      .from('tenant_workspace_state')
      .select('payload, updated_at')
      .eq('tenant_id', tenantKey)
      .maybeSingle();

    if (error || !data || !data.payload || typeof data.payload !== 'object') {
      return null;
    }
    return {
      ...(data.payload as WorkspaceSnapshot),
      updatedAt: data.updated_at || (data.payload as WorkspaceSnapshot).updatedAt,
    };
  } catch {
    return null;
  }
}

/**
 * Saves the multi-module workspace snapshot for the tenant to Supabase (`tenant_workspace_state`)
 * so every module (CHA, DG, VGM, SI, LCL, Vault, Quotes, Shipments, HBL, MBL, Invoices, Bills, Approvals, Audit)
 * survives page reloads and shares state across sessions.
 */
export async function saveWorkspaceSnapshotToSupabase(tenantKey: string, snapshot: WorkspaceSnapshot): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !tenantKey) return false;
  try {
    const { error } = await supabase
      .from('tenant_workspace_state')
      .upsert(
        {
          tenant_id: tenantKey,
          payload: snapshot,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'tenant_id' }
      );
    return !error;
  } catch {
    return false;
  }
}

/**
 * Persists an audit trail entry into Supabase (`audit_log` or `audit_logs`) with before/after snapshots.
 */
export async function writeAuditLogToSupabase(params: {
  tenantId?: string;
  userId?: string;
  userName?: string;
  userRole?: string;
  module: string;
  entityId: string;
  action: string;
  details: string;
  oldValue?: string;
  newValue?: string;
}): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;
  try {
    const safeTenantUuid = isUuid(params.tenantId) ? params.tenantId : undefined;
    const safeActorUuid = isUuid(params.userId) ? params.userId : undefined;

    // 1. Primary canonical table (`audit_log` from supabase_master_setup.sql)
    if (safeTenantUuid) {
      const { error } = await supabase.from('audit_log').insert({
        tenant_id: safeTenantUuid,
        entity_table: params.module,
        entity_id: params.entityId,
        action: params.action.slice(0, 16),
        before_snapshot: params.oldValue ? { summary: params.oldValue } : null,
        after_snapshot: { summary: params.newValue || params.details, action: params.action, user: params.userName },
        actor_id: safeActorUuid || null,
        actor_role: params.userRole || null,
      });
      if (!error) return;
    }

    // 2. Fallback compatible table (`audit_logs` from migration scripts)
    await supabase.from('audit_logs').insert({
      tenant_id: params.tenantId || getStoredWorkspaceOwner(),
      table_name: params.module,
      record_id: params.entityId,
      action: params.action,
      user_id: safeActorUuid || null,
      old_row: params.oldValue ? { value: params.oldValue } : null,
      new_row: { value: params.newValue || params.details, actor: params.userName },
    });
  } catch {
    // Non-blocking audit telemetry fallback
  }
}

/**
 * Calls server-side atomic Postgres RPC `allocate_doc_number` when available
 * so financial year sequences (e.g. MAPS/26-27/0001, MAPS/26-27/CN/0001) remain gapless across users.
 */
export async function allocateDocNumberRpc(
  tenantKey: string,
  docType: 'INVOICE' | 'CREDIT_NOTE' | 'CN' | 'HBL' | 'DO' | 'QUOTE',
  fy: string,
  prefix: string
): Promise<string | null> {
  if (!isSupabaseConfigured || !supabase || !tenantKey) return null;
  try {
    const { data, error } = await supabase.rpc('allocate_doc_number', {
      p_tenant_id: tenantKey,
      p_doc_type: docType,
      p_fy: fy,
      p_prefix: prefix,
    });
    if (error || typeof data !== 'string' || !data.trim()) return null;
    return data.trim();
  } catch {
    return null;
  }
}

/**
 * Upserts a Party record into Supabase `parties` when normalized columns/UUIDs match.
 */
export async function syncPartyToSupabase(tenantId: string | undefined, party: any): Promise<void> {
  if (!isSupabaseConfigured || !supabase || !party?.id) return;
  try {
    await supabase.from('parties').upsert({
      id: party.id,
      tenant_id: tenantId || getStoredWorkspaceOwner(),
      name: party.name,
      party_code: party.code,
      legal_name: party.name,
      gstin: party.gstin || null,
      pan: party.pan || null,
      iec: party.iec || null,
      is_self: Boolean(party.isSelf),
      deleted_at: party.deleted_at || null,
    });
  } catch {
    // Workspace snapshot backup retains full party JSON
  }
}
