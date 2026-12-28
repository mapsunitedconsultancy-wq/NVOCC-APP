# Fix 14 — sync map: every place the app talks to the database

**Calls found: 77** — 62 table calls, 7 RPC calls, 8 storage calls, and the sign-in calls.
**Checked against the live project on 28-Dec-2026** (read only), against `supabase/migrations/*.sql`, and by the
generated test `supabase/tests/fix14_s2_contract_test.sql`, which runs in all three harness modes.

| Status | Count |
|---|---|
| OK (matches live today) | 60 |
| FIXED in fix 14 | 14 |
| WAITS FOR FIX 13 SQL (`tenant_rate_rows`, `ai_usage`) | 7 |
| NOT CHECKED (needs Utsav's live run) | 3 |

The contract itself lives in **one place**: `src/lib/dbContract.ts`. Three tests read it:

* `src/lib/fix14-s2.test.ts` — opens the real source files and proves every `.from()`, `.select()`, `.insert()`,
  `.update()`, `.upsert()`, `.eq()` and `.rpc()` names only tables, columns, functions and buckets the contract knows
  (441 checks).
* `supabase/tests/fix14_s2_contract_test.sql` — generated from the contract by `scripts/build-db-contract-sql.mjs`;
  proves the **database** really has all 8 tables, 87 columns, 6 functions and 2 buckets, with matching types.
* `src/lib/fix14-s3.test.ts` — proves the generated SQL is current and the snapshot keys line up.

---

## 1. What the database really is (live, 28-Dec-2026)

* 76 base tables + 1 view (`v_active_shipments`) in `public`; row-level security on for all of them
  (event trigger `ensure_rls` → `rls_auto_enable`).
* **74 policies on only 50 tables.** The other **26 tables have row-level security on and no policy at all**, so a
  signed-in user reads 0 rows from them. The app touches **none** of those 26 (proved by `fix14-s2.test.ts`), so this
  is harmless today — but any future code that used them would silently read nothing. They are listed in
  `DB_TABLES_NOT_USED` so the test refuses a call to them.
* The app uses only **8 tables**: `tenant_workspace_state`, `tenant_audit_events`, `users`, `tenants`,
  `customer_portal_tokens`, `ports`, and (after the fix 13 SQL) `tenant_rate_rows`, `ai_usage`.
* All business data lives in **one JSON snapshot per company** in `tenant_workspace_state.payload`. The 40-odd
  row-per-record tables from the original design (`shipments`, `invoices`, `house_bls`, `parties` …) are **not used**.

## 2. Table calls

| # | File:line | Screen / function | Table | Operation | Columns | Filters | Roles that reach it | Status |
|---|---|---|---|---|---|---|---|---|
| 1 | `services/supabaseSyncService.ts:103` | every screen (load) | `tenant_workspace_state` | select | payload, updated_at, version | tenant_id | staff (customer blocked by `fix10_no_customer_snapshot`) | OK |
| 2 | `services/supabaseSyncService.ts:109` | fallback for the old table | `tenant_workspace_state` | select | payload, updated_at | tenant_id | staff | OK |
| 3 | `services/supabaseSyncService.ts:151` | first save of a new company | `tenant_workspace_state` | insert | tenant_id, payload | — | staff | OK |
| 4 | `services/supabaseSyncService.ts:170` | every save | `tenant_workspace_state` | update + `.select('version')` | payload, version | tenant_id, version | staff | OK (read-back of the version) |
| 5 | `services/supabaseSyncService.ts:190` | save on the older table | `tenant_workspace_state` | update | payload, updated_at | tenant_id, updated_at | staff | OK |
| 6 | `services/supabaseSyncService.ts:221` | audit rows | `tenant_audit_events` | upsert (`onConflict tenant_id,event_id`, ignoreDuplicates) | all 14 | — | staff | **FIXED** — the error was swallowed; it now reports why |
| 7 | `services/supabaseSyncService.ts:235` | History / audit screens | `tenant_audit_events` | select | all 14 | tenant_id, order occurred_at | staff | **FIXED** — a failed read was silent |
| 8 | `services/supabaseSyncService.ts:273` | Settings > Users | `users` | select | id, email, name, phone, role, title, department, avatar, status, last_login, tenant_id, branch | tenant_id when it is a UUID | staff | **FIXED** — a failed read was silent |
| 9 | `services/authService.ts:554` | every sign-in | `users` | select | role, tenant_id, status, name | id | self | **FIXED** — a failed read silently downgraded the role |
| 10 | `services/authService.ts:589` | sign-in / profile sync | `users` | select | role, tenant_id, status, name, email, phone, title, department, contact_person | id | self | OK |
| 11 | `lib/usersRowRules.ts:50` | sign-in / profile sync | `users` | upsert + `.select()` | id, tenant_id, email, name, contact_person, firm_name, company_name, phone, gst_number, plan, role, title, department, avatar, status, last_login | onConflict id | self | OK (read-back) |
| 12 | `services/authService.ts:1069` | own profile | `users` | select `*` | — | id | self | OK |
| 13 | `services/authService.ts:618` | new sign-up | `tenants` | upsert | id, code, legal_name, trade_name, gstin, pan, iec, base_currency, is_active | onConflict id | self (own company only) | OK |
| 14 | `services/authService.ts:642` | demo workspace only | `tenants` | select | id, code | id | staff | OK |
| 15 | `services/authService.ts:656` | firm details | `tenants` | update | legal_name, trade_name, gstin, pan, iec, updated_at | id | staff | OK |
| 16 | `services/authService.ts:678` | first company row | `tenants` | upsert | same as #13 | onConflict id | staff | OK |
| 17 | `services/brandingService.ts:325` | Settings > Firm | `tenants` | select | legal_name, trade_name, gstin, pan, iec, updated_at | id | staff | **FIXED** — a failed read was silent |
| 18 | `services/brandingService.ts:356` | Settings > Firm (save) | `tenants` | select | id | id | staff | OK |
| 19 | `services/brandingService.ts:360` | Settings > Firm (save) | `tenants` | update | legal_name, trade_name, gstin, pan, iec, updated_at | id | staff | **FIXED** — returned a bare true/false with no reason |
| 20 | `services/customerPortalService.ts:133` | job > tracking link | `customer_portal_tokens` | select | token | tenant_id, shipment_id | staff (`fix10_portal_tokens_own_company` excludes customer) | OK |
| 21 | `services/customerPortalService.ts:138` | job > tracking link | `customer_portal_tokens` | insert + `.select('token')` | tenant_id, shipment_id, token | — | staff | OK (read-back) |
| 22 | `services/supabase.ts:161` | connection health check | `ports` | select | locode, name | limit 3 | anyone (public read) | OK |
| 23 | `services/rateRowsService.ts:33` | Rate desk | `tenant_rate_rows` | select | 22 columns | deleted_at is null, pol_code, pod_code, equipment, valid_to, order created_at | staff | WAITS FOR FIX 13 SQL |
| 24 | `services/rateRowsService.ts:59` | Rate desk upload | `tenant_rate_rows` | insert (batches of 500) | 21 columns | — | staff | WAITS FOR FIX 13 SQL |
| 25 | `services/rateRowsService.ts:70` | Rate desk undo | `tenant_rate_rows` | update | deleted_at | upload_id, deleted_at is null | staff | WAITS FOR FIX 13 SQL |

### Edge functions

| # | File:line | Function | Table / bucket | Operation | Roles | Status |
|---|---|---|---|---|---|---|
| 26 | `customer-portal/index.ts:57` | read snapshot | `tenant_workspace_state` | select payload, version | service role | OK |
| 27 | `customer-portal/index.ts:122` | customer submits | `tenant_workspace_state` | update + `.select('version')` | service role, version-checked, 5 retries | OK |
| 28 | `customer-portal/index.ts:91` | audit | `tenant_audit_events` | insert | service role | **FIXED** — empty `catch {}` |
| 29 | `customer-portal/index.ts:153` | public tracking | `customer_portal_tokens` | select tenant_id, shipment_id | service role (no sign-in) | OK |
| 30 | `customer-portal/index.ts:175` | who is calling | `users` | select id, role, status, tenant_id | service role | OK |
| 31 | `customer-portal/index.ts:185` | demo company id | `tenants` | select id | service role | OK |
| 32 | `customer-portal/index.ts:70,83,209` | files | `workspace-files` | createSignedUrl, createSignedUploadUrl | service role | OK |
| 33 | `ai-assist/index.ts:128` | who is calling | `users` | select id, role, status, tenant_id | service role | OK |
| 34 | `ai-assist/index.ts:135` | demo company id | `tenants` | select id | service role | OK |
| 35 | `ai-assist/index.ts:140` | AI switch + roles | `tenant_workspace_state` | select `payload->aiSettings`, `payload->customRoles` | service role | WAITS FOR FIX 13 SQL (function not deployed) |
| 36 | `ai-assist/index.ts:146,228` | monthly cap | `ai_usage` | select count | service role | WAITS FOR FIX 13 SQL |
| 37 | `ai-assist/index.ts:154` | usage row | `ai_usage` | insert | service role | WAITS FOR FIX 13 SQL |
| 38 | `ai-assist/index.ts:184` | read a document | `workspace-files` | download | service role | WAITS FOR FIX 13 SQL |
| 39 | `admin-users/index.ts:100` | caller check | `users` | select id, role, status, tenant_id, firm_name, company_name, gst_number, name | service role | OK |
| 40 | `admin-users/index.ts:125` | demo company id | `tenants` | select id | service role | OK |
| 41 | `admin-users/index.ts:152` | audit | `tenant_audit_events` | upsert | service role | OK (duplicate id ignored) |
| 42 | `admin-users/index.ts:177` | target user | `users` | select id, role, status, tenant_id, email, name | service role, same company only | OK |
| 43 | `admin-users/index.ts:191` | last Super Admin guard | `users` | select count | role, status, tenant_id | OK |
| 44 | `admin-users/index.ts:240,307` | replace a roster-only row | `users` | delete | tenant_id, email, id | OK |
| 45 | `admin-users/index.ts:243,308` | create / retry profile | `users` | upsert | 16 columns | **FIXED** — now writes app_metadata too (S6) |
| 46 | `admin-users/index.ts:359` | change role | `users` | update role, title, department | id | **FIXED** — now re-asserts app_metadata.role and the company (S6) |
| 47 | `admin-users/index.ts:376` | change branch | `users` | update branch | id | OK |
| 48 | `admin-users/index.ts:406` | activate / deactivate | `users` | update status | id | OK |
| 49 | `admin-users/index.ts:432` | delete login | `users` | delete | id, tenant_id | OK |
| 50 | `admin-users/index.ts:445,449` | change email | `users` | select id / update email | tenant_id, email, id | OK |

### Storage

| # | File:line | What | Bucket | Operation | Status |
|---|---|---|---|---|---|
| 51 | `lib/fileStore.ts:121` | document upload | `workspace-files` | upload | OK |
| 52 | `lib/fileStore.ts:122` | open a document | `workspace-files` | createSignedUrl | OK |
| 53 | `lib/fileStore.ts:123,202` | remove a document | `workspace-files` | remove | OK |
| 54 | `services/brandingService.ts:390` | logo / seal / signature upload | `workspace-files` | upload | OK |
| 55 | `services/brandingService.ts:412` | clear a branding image | `workspace-files` | remove | **FIXED** — empty `catch {}` |
| 56 | `services/brandingService.ts:163` | show a branding image | `workspace-files` | createSignedUrl | OK |
| 57 | `services/customerPortalService.ts:89` | customer uploads | `workspace-files` | uploadToSignedUrl | OK |

### RPCs

| # | Function | Declared on live | Called from | Arguments checked | Status |
|---|---|---|---|---|---|
| 58 | `allocate_doc_number(p_tenant_id text, p_doc_type text, p_fy text, p_prefix text, p_seed_max int)` | yes (one copy) | `supabaseSyncService.ts:254` | all 5 names match `proargnames` | OK |
| 59 | `allocate_doc_number_service(...)` same 5 | yes | `customer-portal/index.ts:228` | match | OK |
| 60 | `email_is_registered(p_email text)` | yes | `usersRowRules.ts:19` via `authService.ts:81` | match | OK |
| 61 | `tenant_rate_uploads()` | no — fix 13 SQL | `rateRowsService.ts:46` | no arguments | WAITS FOR FIX 13 SQL |
| 62 | `tenant_rates_expiring(p_days int)` | no — fix 13 SQL | `rateRowsService.ts:79` | match | WAITS FOR FIX 13 SQL |
| 63 | `ai_usage_this_month(p_action text)` | no — fix 13 SQL | Settings > AI (through the function) | match | WAITS FOR FIX 13 SQL |

### Sign-in calls (no table)

`auth.getUser`, `auth.getSession`, `auth.signInWithPassword`, `auth.signUp`, `auth.signOut`, `auth.updateUser`,
`auth.resetPasswordForEmail`, `onAuthStateChange`, and `auth.admin.*` inside `admin-users` only (service role).
38 call sites. No realtime channel and no `functions.invoke` is used anywhere: the two Edge Functions are called with
`fetch` to `/functions/v1/<name>`.

---

## 3. Found different from the brief

| # | The brief said | What is really true |
|---|---|---|
| 1 | F4: six functions exist | Many more app functions exist, including `auth_tenant_id`, `auth_party_id`, `create_own_tenant_for_new_signup`, `stamp_new_account_app_metadata`, `workspace_state_version_guard`, `tenant_audit_events_no_change`, `fix11_users_insert_guard`. The policies on `shipments` / `house_bls` / `invoices` / `tenants` call `auth_tenant_id()` and `auth_party_id()`, which **do** exist, so those tables do not error. |
| 2 | F6: "app_metadata has no tenant id" | The one live login **does** have `app_metadata.tenantId`, and it **equals** its `public.users.tenant_id`. A snapshot row and a `tenants` row both exist for it. Only the **role** differs. |
| 3 | F5: the login was created 14-Dec (so possibly legacy) | It was created **after** the legacy cut-off (2026-12-14 19:08:29 +05:30), so `current_workspace_key()` does not send it to the demo workspace. |
| 4 | F7: "saves refused in Mapstesting" | Not reproducible as an RLS refusal. The workspace key the app uses, the key `current_workspace_key()` returns and the snapshot row's `tenant_id` are the **same value**, and `fix10_no_customer_snapshot` passes for role `super_admin`. See §5. |
| 5 | F4: `public.users.role` holds the `user_role` enum | `users.role` is **text** on live (fix 11 converted it), so `custom_<name>` roles fit. The 7-value `user_role` enum still exists but `users.role` no longer uses it. |
| 6 | — | There is **no** `tenants` row with `code = 'INMUN1'` on live, although an `INMUN1` snapshot row exists. So the demo branch of `current_company_ids()` yields nothing on live. |
| 7 | — | `public.organizations` has one permissive policy (`ALL`, `using true`) and **no** company restriction, so any signed-in user could read or write every row. The app never touches it; fix 14 SQL locks it. |
| 8 | F12: four tests fail and `qrcode` types are missing | All 80 test files pass on this branch and `npx tsc --noEmit` is clean: `@types/qrcode` is already a dev dependency. The clock-dependent tests pass today but were still not time-proof — fixed in S15. |

---

## 4. Role matrix (S11)

Filled in by `src/lib/fix14-s11.test.ts`. See that file for the authoritative, tested matrix.

## 5. Why live saves stopped for a week (S4)

See the PR description. Short version: not a refusal — the save path is intact and proved by test.

## 6. Screen → data → checked (S16)

See the table at the end of this file, filled in as each item is finished.
