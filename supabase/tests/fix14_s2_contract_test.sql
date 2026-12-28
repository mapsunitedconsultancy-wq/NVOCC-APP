-- Fix 14 S2: the database really has every table, column, type, function and bucket the app uses.
--
-- GENERATED FILE — do not edit by hand.
--   source: src/lib/dbContract.ts
--   build:  node scripts/build-db-contract-sql.mjs
-- src/lib/fix14-s3.test.ts fails if this file is not what the contract would produce, so the two cannot drift.
--
-- Test only. Never run on the real project. Run by supabase/tests/run_migrations_twice.sh (off | on | live).

do $contract$
declare
  missing text[] := array[]::text[];
  wrong   text[] := array[]::text[];
  got     text;
begin

  -- tenant_workspace_state (live)
  if to_regclass('public.tenant_workspace_state') is null then
    missing := missing || 'table tenant_workspace_state'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_workspace_state' and column_name = 'tenant_id';
    if got is null then missing := missing || 'column tenant_workspace_state.tenant_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_workspace_state.tenant_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_workspace_state' and column_name = 'payload';
    if got is null then missing := missing || 'column tenant_workspace_state.payload'::text;
    elsif got not in ('json', 'jsonb') then
      wrong := wrong || ('tenant_workspace_state.payload is ' || got || ', expected json (json/jsonb)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_workspace_state' and column_name = 'updated_at';
    if got is null then missing := missing || 'column tenant_workspace_state.updated_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('tenant_workspace_state.updated_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_workspace_state' and column_name = 'version';
    if got is null then missing := missing || 'column tenant_workspace_state.version'::text;
    elsif got not in ('int2', 'int4', 'int8') then
      wrong := wrong || ('tenant_workspace_state.version is ' || got || ', expected int (int2/int4/int8)')::text;
    end if;
  end if;

  -- tenant_audit_events (live)
  if to_regclass('public.tenant_audit_events') is null then
    missing := missing || 'table tenant_audit_events'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'id';
    if got is null then missing := missing || 'column tenant_audit_events.id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('tenant_audit_events.id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'tenant_id';
    if got is null then missing := missing || 'column tenant_audit_events.tenant_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.tenant_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'event_id';
    if got is null then missing := missing || 'column tenant_audit_events.event_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.event_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'occurred_at';
    if got is null then missing := missing || 'column tenant_audit_events.occurred_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('tenant_audit_events.occurred_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'ts_label';
    if got is null then missing := missing || 'column tenant_audit_events.ts_label'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.ts_label is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'user_name';
    if got is null then missing := missing || 'column tenant_audit_events.user_name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.user_name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'user_id';
    if got is null then missing := missing || 'column tenant_audit_events.user_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.user_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'user_role';
    if got is null then missing := missing || 'column tenant_audit_events.user_role'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.user_role is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'action';
    if got is null then missing := missing || 'column tenant_audit_events.action'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.action is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'module';
    if got is null then missing := missing || 'column tenant_audit_events.module'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.module is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'entity_id';
    if got is null then missing := missing || 'column tenant_audit_events.entity_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.entity_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'details';
    if got is null then missing := missing || 'column tenant_audit_events.details'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.details is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'old_value';
    if got is null then missing := missing || 'column tenant_audit_events.old_value'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.old_value is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'new_value';
    if got is null then missing := missing || 'column tenant_audit_events.new_value'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.new_value is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'source';
    if got is null then missing := missing || 'column tenant_audit_events.source'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_audit_events.source is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_audit_events' and column_name = 'created_at';
    if got is null then missing := missing || 'column tenant_audit_events.created_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('tenant_audit_events.created_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
  end if;

  -- users (live)
  if to_regclass('public.users') is null then
    missing := missing || 'table users'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'id';
    if got is null then missing := missing || 'column users.id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('users.id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'tenant_id';
    if got is null then missing := missing || 'column users.tenant_id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('users.tenant_id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'email';
    if got is null then missing := missing || 'column users.email'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.email is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'name';
    if got is null then missing := missing || 'column users.name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'phone';
    if got is null then missing := missing || 'column users.phone'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.phone is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'role';
    if got is null then missing := missing || 'column users.role'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.role is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'title';
    if got is null then missing := missing || 'column users.title'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.title is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'department';
    if got is null then missing := missing || 'column users.department'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.department is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'avatar';
    if got is null then missing := missing || 'column users.avatar'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.avatar is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'status';
    if got is null then missing := missing || 'column users.status'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.status is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'deleted_at';
    if got is null then missing := missing || 'column users.deleted_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('users.deleted_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'last_login';
    if got is null then missing := missing || 'column users.last_login'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('users.last_login is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'branch';
    if got is null then missing := missing || 'column users.branch'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.branch is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'firm_name';
    if got is null then missing := missing || 'column users.firm_name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.firm_name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'company_name';
    if got is null then missing := missing || 'column users.company_name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.company_name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'gst_number';
    if got is null then missing := missing || 'column users.gst_number'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.gst_number is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'contact_person';
    if got is null then missing := missing || 'column users.contact_person'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.contact_person is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'users' and column_name = 'plan';
    if got is null then missing := missing || 'column users.plan'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('users.plan is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
  end if;

  -- tenants (live)
  if to_regclass('public.tenants') is null then
    missing := missing || 'table tenants'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'id';
    if got is null then missing := missing || 'column tenants.id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('tenants.id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'code';
    if got is null then missing := missing || 'column tenants.code'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.code is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'legal_name';
    if got is null then missing := missing || 'column tenants.legal_name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.legal_name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'trade_name';
    if got is null then missing := missing || 'column tenants.trade_name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.trade_name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'gstin';
    if got is null then missing := missing || 'column tenants.gstin'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.gstin is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'pan';
    if got is null then missing := missing || 'column tenants.pan'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.pan is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'iec';
    if got is null then missing := missing || 'column tenants.iec'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.iec is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'base_currency';
    if got is null then missing := missing || 'column tenants.base_currency'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenants.base_currency is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'is_active';
    if got is null then missing := missing || 'column tenants.is_active'::text;
    elsif got not in ('bool') then
      wrong := wrong || ('tenants.is_active is ' || got || ', expected bool (bool)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenants' and column_name = 'updated_at';
    if got is null then missing := missing || 'column tenants.updated_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('tenants.updated_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
  end if;

  -- customer_portal_tokens (live)
  if to_regclass('public.customer_portal_tokens') is null then
    missing := missing || 'table customer_portal_tokens'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'customer_portal_tokens' and column_name = 'tenant_id';
    if got is null then missing := missing || 'column customer_portal_tokens.tenant_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('customer_portal_tokens.tenant_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'customer_portal_tokens' and column_name = 'token';
    if got is null then missing := missing || 'column customer_portal_tokens.token'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('customer_portal_tokens.token is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'customer_portal_tokens' and column_name = 'shipment_id';
    if got is null then missing := missing || 'column customer_portal_tokens.shipment_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('customer_portal_tokens.shipment_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
  end if;

  -- ports (live)
  if to_regclass('public.ports') is null then
    missing := missing || 'table ports'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ports' and column_name = 'locode';
    if got is null then missing := missing || 'column ports.locode'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('ports.locode is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ports' and column_name = 'name';
    if got is null then missing := missing || 'column ports.name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('ports.name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
  end if;

  -- tenant_rate_rows (fix13)
  if to_regclass('public.tenant_rate_rows') is null then
    missing := missing || 'table tenant_rate_rows'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'id';
    if got is null then missing := missing || 'column tenant_rate_rows.id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('tenant_rate_rows.id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'tenant_id';
    if got is null then missing := missing || 'column tenant_rate_rows.tenant_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.tenant_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'upload_id';
    if got is null then missing := missing || 'column tenant_rate_rows.upload_id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('tenant_rate_rows.upload_id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'carrier_name';
    if got is null then missing := missing || 'column tenant_rate_rows.carrier_name'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.carrier_name is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'carrier_scac';
    if got is null then missing := missing || 'column tenant_rate_rows.carrier_scac'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.carrier_scac is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'pol_code';
    if got is null then missing := missing || 'column tenant_rate_rows.pol_code'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.pol_code is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'pod_code';
    if got is null then missing := missing || 'column tenant_rate_rows.pod_code'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.pod_code is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'via_code';
    if got is null then missing := missing || 'column tenant_rate_rows.via_code'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.via_code is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'equipment';
    if got is null then missing := missing || 'column tenant_rate_rows.equipment'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.equipment is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'currency';
    if got is null then missing := missing || 'column tenant_rate_rows.currency'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.currency is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'base_freight';
    if got is null then missing := missing || 'column tenant_rate_rows.base_freight'::text;
    elsif got not in ('numeric', 'float4', 'float8') then
      wrong := wrong || ('tenant_rate_rows.base_freight is ' || got || ', expected numeric (numeric/float4/float8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'surcharges';
    if got is null then missing := missing || 'column tenant_rate_rows.surcharges'::text;
    elsif got not in ('json', 'jsonb') then
      wrong := wrong || ('tenant_rate_rows.surcharges is ' || got || ', expected json (json/jsonb)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'all_in';
    if got is null then missing := missing || 'column tenant_rate_rows.all_in'::text;
    elsif got not in ('numeric', 'float4', 'float8') then
      wrong := wrong || ('tenant_rate_rows.all_in is ' || got || ', expected numeric (numeric/float4/float8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'valid_from';
    if got is null then missing := missing || 'column tenant_rate_rows.valid_from'::text;
    elsif got not in ('date') then
      wrong := wrong || ('tenant_rate_rows.valid_from is ' || got || ', expected date (date)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'valid_to';
    if got is null then missing := missing || 'column tenant_rate_rows.valid_to'::text;
    elsif got not in ('date') then
      wrong := wrong || ('tenant_rate_rows.valid_to is ' || got || ', expected date (date)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'transit_days';
    if got is null then missing := missing || 'column tenant_rate_rows.transit_days'::text;
    elsif got not in ('int2', 'int4', 'int8') then
      wrong := wrong || ('tenant_rate_rows.transit_days is ' || got || ', expected int (int2/int4/int8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'free_days_pol';
    if got is null then missing := missing || 'column tenant_rate_rows.free_days_pol'::text;
    elsif got not in ('int2', 'int4', 'int8') then
      wrong := wrong || ('tenant_rate_rows.free_days_pol is ' || got || ', expected int (int2/int4/int8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'free_days_pod';
    if got is null then missing := missing || 'column tenant_rate_rows.free_days_pod'::text;
    elsif got not in ('int2', 'int4', 'int8') then
      wrong := wrong || ('tenant_rate_rows.free_days_pod is ' || got || ', expected int (int2/int4/int8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'service';
    if got is null then missing := missing || 'column tenant_rate_rows.service'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.service is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'contract_ref';
    if got is null then missing := missing || 'column tenant_rate_rows.contract_ref'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.contract_ref is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'remarks';
    if got is null then missing := missing || 'column tenant_rate_rows.remarks'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.remarks is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'source_file';
    if got is null then missing := missing || 'column tenant_rate_rows.source_file'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('tenant_rate_rows.source_file is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'created_at';
    if got is null then missing := missing || 'column tenant_rate_rows.created_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('tenant_rate_rows.created_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'tenant_rate_rows' and column_name = 'deleted_at';
    if got is null then missing := missing || 'column tenant_rate_rows.deleted_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('tenant_rate_rows.deleted_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
  end if;

  -- ai_usage (fix13)
  if to_regclass('public.ai_usage') is null then
    missing := missing || 'table ai_usage'::text;
  else
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'id';
    if got is null then missing := missing || 'column ai_usage.id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('ai_usage.id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'tenant_id';
    if got is null then missing := missing || 'column ai_usage.tenant_id'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('ai_usage.tenant_id is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'user_id';
    if got is null then missing := missing || 'column ai_usage.user_id'::text;
    elsif got not in ('uuid') then
      wrong := wrong || ('ai_usage.user_id is ' || got || ', expected uuid (uuid)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'action';
    if got is null then missing := missing || 'column ai_usage.action'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('ai_usage.action is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'doc_kind';
    if got is null then missing := missing || 'column ai_usage.doc_kind'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('ai_usage.doc_kind is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'model';
    if got is null then missing := missing || 'column ai_usage.model'::text;
    elsif got not in ('text', 'varchar', 'bpchar', 'name', 'citext') then
      wrong := wrong || ('ai_usage.model is ' || got || ', expected text (text/varchar/bpchar/name/citext)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'input_tokens';
    if got is null then missing := missing || 'column ai_usage.input_tokens'::text;
    elsif got not in ('int2', 'int4', 'int8') then
      wrong := wrong || ('ai_usage.input_tokens is ' || got || ', expected int (int2/int4/int8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'output_tokens';
    if got is null then missing := missing || 'column ai_usage.output_tokens'::text;
    elsif got not in ('int2', 'int4', 'int8') then
      wrong := wrong || ('ai_usage.output_tokens is ' || got || ', expected int (int2/int4/int8)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'ok';
    if got is null then missing := missing || 'column ai_usage.ok'::text;
    elsif got not in ('bool') then
      wrong := wrong || ('ai_usage.ok is ' || got || ', expected bool (bool)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'question_start';
    if got is null then missing := missing || 'column ai_usage.question_start'::text;
    elsif got not in ('bool') then
      wrong := wrong || ('ai_usage.question_start is ' || got || ', expected bool (bool)')::text;
    end if;
    select udt_name into got from information_schema.columns
      where table_schema = 'public' and table_name = 'ai_usage' and column_name = 'created_at';
    if got is null then missing := missing || 'column ai_usage.created_at'::text;
    elsif got not in ('timestamptz', 'timestamp') then
      wrong := wrong || ('ai_usage.created_at is ' || got || ', expected timestamp (timestamptz/timestamp)')::text;
    end if;
  end if;

  -- function allocate_doc_number(no arguments) (live)
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'allocate_doc_number'
  ) then
    missing := missing || 'function allocate_doc_number'::text;
  end if;

  -- function allocate_doc_number_service(no arguments) (live)
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'allocate_doc_number_service'
  ) then
    missing := missing || 'function allocate_doc_number_service'::text;
  end if;

  -- function email_is_registered(no arguments) (live)
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'email_is_registered'
  ) then
    missing := missing || 'function email_is_registered'::text;
  end if;

  -- function tenant_rate_uploads(no arguments) (fix13)
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'tenant_rate_uploads'
  ) then
    missing := missing || 'function tenant_rate_uploads'::text;
  end if;

  -- function tenant_rates_expiring(no arguments) (fix13)
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'tenant_rates_expiring'
  ) then
    missing := missing || 'function tenant_rates_expiring'::text;
  end if;

  -- function ai_usage_this_month(no arguments) (fix13)
  if not exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'ai_usage_this_month'
  ) then
    missing := missing || 'function ai_usage_this_month'::text;
  end if;

  -- storage buckets
  if to_regclass('storage.buckets') is not null then
    if not exists (select 1 from storage.buckets where id = 'workspace-files') then
      missing := missing || 'bucket workspace-files'::text;
    else
      select (case when public then 'public' else 'private' end) into got from storage.buckets where id = 'workspace-files';
      if got <> 'private' then
        wrong := wrong || ('bucket workspace-files is ' || got || ', expected private')::text;
      end if;
    end if;
    if not exists (select 1 from storage.buckets where id = 'firm-branding') then
      missing := missing || 'bucket firm-branding'::text;
    else
      select (case when public then 'public' else 'private' end) into got from storage.buckets where id = 'firm-branding';
      if got <> 'public' then
        wrong := wrong || ('bucket firm-branding is ' || got || ', expected public')::text;
      end if;
    end if;
  end if;

  if array_length(missing, 1) is not null then
    raise exception 'Fix 14 S2: the database is missing %', array_to_string(missing, '; ');
  end if;
  if array_length(wrong, 1) is not null then
    raise exception 'Fix 14 S2: wrong types — %', array_to_string(wrong, '; ');
  end if;

  raise notice 'Fix 14 S2 OK: 8 tables, 88 columns, 6 functions, 2 buckets match the app contract.';
end $contract$;
\echo ok - Fix 14 S2 contract: 8 tables, 88 columns, 6 functions, 2 buckets match the app
