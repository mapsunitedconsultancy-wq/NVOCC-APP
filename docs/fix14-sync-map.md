# Fix 14 — sync map: every place the app talks to the database

<!-- GENERATED summary -->
**Calls found: 119** (50 table, 5 database function, 14 files, 4 server function, 46 sign-in).

| Status | Count |
|---|---|
| OK: matches live today | 71 |
| FIXED in fix 14 | 35 |
| WAITS FOR FIX 13 SQL (and the `ai-assist` deploy) | 13 |
<!-- END summary -->

Checked against the live project on 28-Dec-2026 (read only), against `supabase/migrations/*.sql`, and by the generated
test `supabase/tests/fix14_s2_contract_test.sql`, which runs in all three harness modes. The tables below are written by
`npx tsx scripts/build-sync-map.mts` from the code itself. Not checked: how the live site behaves after Utsav has run the
SQL and deployed the functions (everything was proved on a local copy of the same set-up).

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

## 2. Every call

No realtime channel and no `functions.invoke` is used: the three Edge Functions are called with `fetch`.

<!-- GENERATED calls -->
| # | Place | In | Kind | Name | What | Columns / arguments | Filters | Who can reach it | Status |
|---|---|---|---|---|---|---|---|---|---|
| 1 | `context/AppContext.tsx:1977` | logout | sign-in | `auth.startAutoRefresh` | call | — | — | staff | OK |
| 2 | `context/AppContext.tsx:2004` | logout | sign-in | `auth.onAuthStateChange` | call | — | — | staff | OK |
| 3 | `context/AppContext.tsx:2034` | logout | sign-in | `auth.startAutoRefresh` | call | — | — | staff | OK |
| 4 | `context/AppContext.tsx:2037` | logout | sign-in | `auth.stopAutoRefresh` | call | — | — | staff | OK |
| 5 | `context/AppContext.tsx:2058` | logout | sign-in | `auth.stopAutoRefresh` | call | — | — | staff | OK |
| 6 | `lib/fileStore.ts:124` | defaultClient | files | `workspace-files` | upload | — | — | staff | OK |
| 7 | `lib/fileStore.ts:125` | defaultClient | files | `workspace-files` | createSignedUrl | — | — | staff | OK |
| 8 | `lib/fileStore.ts:126` | defaultClient | files | `workspace-files` | remove | — | — | staff | OK |
| 9 | `lib/fileStore.ts:129` | defaultClient | files | `workspace-files` | list | — | — | staff | OK |
| 10 | `lib/usersRowRules.ts:50` | upsertUsersRowOnce | table | `users` | upsert + read back | the row built in upsertUsersRowOnce | — | the person signing in | FIXED: read back after the write |
| 11 | `pages/auth/RegisterPage.tsx:519` | handleSaveFirmDetails | sign-in | `auth.getSession` | call | — | — | the person signing in | OK |
| 12 | `services/adminUserService.ts:31` | callAdmin | sign-in | `auth.getSession` | call | — | — | Super Admin | OK |
| 13 | `services/adminUserService.ts:41` | callAdmin | server function | `admin-users` | call | — | — | Super Admin | OK |
| 14 | `services/aiAssistService.ts:32` | callAi | sign-in | `auth.getSession` | call | — | — | staff | OK |
| 15 | `services/aiAssistService.ts:35` | callAi | server function | `ai-assist` | call | — | — | staff | OK |
| 16 | `services/authService.ts:82` | checkIfUserAlreadyExists | database function | `email_is_registered` | call | p_email,text | — | the person signing in | OK |
| 17 | `services/authService.ts:218` | sendRegistrationEmailOtp | sign-in | `auth.signInWithOtp` | call | — | — | the person signing in | OK |
| 18 | `services/authService.ts:283` | verifyRegistrationEmailOtp | sign-in | `auth.verifyOtp` | call | — | — | the person signing in | OK |
| 19 | `services/authService.ts:290` | verifyRegistrationEmailOtp | sign-in | `auth.verifyOtp` | call | — | — | the person signing in | OK |
| 20 | `services/authService.ts:386` | setUserPassword | sign-in | `auth.updateUser` | call | — | — | the person signing in | OK |
| 21 | `services/authService.ts:488` | saveFirmDetails | sign-in | `auth.getUser` | call | — | — | the person signing in | OK |
| 22 | `services/authService.ts:512` | saveFirmDetails | sign-in | `auth.updateUser` | call | — | — | the person signing in | OK |
| 23 | `services/authService.ts:550` | loadTrustedAuthUser | table | `users` | select | role, tenant_id, status, deleted_at, name | id | the person signing in | FIXED: a failed read silently lowered the role; removed logins are refused |
| 24 | `services/authService.ts:607` | syncUserToDatabase | table | `users` | select | role, tenant_id, status, deleted_at, name, email, phone, title, department, contact_person | id | the person signing in | FIXED: a failed read silently lowered the role; removed logins are refused |
| 25 | `services/authService.ts:637` | syncUserToDatabase | table | `tenants` | upsert | id, code, legal_name, trade_name, gstin, pan, iec, base_currency, is_active | — | the person signing in | OK |
| 26 | `services/authService.ts:662` | syncUserToDatabase | table | `tenants` | select | id, code | id | the person signing in | OK |
| 27 | `services/authService.ts:676` | syncUserToDatabase | table | `tenants` | update | legal_name, trade_name, gstin, pan, iec, updated_at | id | the person signing in | OK |
| 28 | `services/authService.ts:698` | syncUserToDatabase | table | `tenants` | upsert | id, code, legal_name, trade_name, gstin, pan, iec, base_currency, is_active | — | the person signing in | OK |
| 29 | `services/authService.ts:794` | loginWithEmailPassword | sign-in | `auth.signInWithPassword` | call | — | — | the person signing in | OK |
| 30 | `services/authService.ts:904` | sendPasswordResetOtp | sign-in | `auth.resetPasswordForEmail` | call | — | — | the person signing in | OK |
| 31 | `services/authService.ts:949` | verifyPasswordResetOtp | sign-in | `auth.verifyOtp` | call | — | — | the person signing in | OK |
| 32 | `services/authService.ts:956` | verifyPasswordResetOtp | sign-in | `auth.verifyOtp` | call | — | — | the person signing in | OK |
| 33 | `services/authService.ts:990` | updatePasswordAfterReset | sign-in | `auth.updateUser` | call | — | — | the person signing in | OK |
| 34 | `services/authService.ts:999` | updatePasswordAfterReset | sign-in | `auth.getSession` | call | — | — | the person signing in | OK |
| 35 | `services/authService.ts:1021` | changeOwnPassword | sign-in | `auth.updateUser` | call | — | — | the person signing in | FIXED: new: "Update Password" did nothing before |
| 36 | `services/authService.ts:1036` | signOutUser | sign-in | `auth.signOut` | call | — | — | the person signing in | OK |
| 37 | `services/authService.ts:1103` | getMe | sign-in | `auth.getUser` | call | — | — | the person signing in | OK |
| 38 | `services/authService.ts:1109` | getMe | table | `users` | select | * | id | the person signing in | FIXED: a failed read silently lowered the role; removed logins are refused |
| 39 | `services/authService.ts:1147` | updateProfile | sign-in | `auth.getUser` | call | — | — | the person signing in | OK |
| 40 | `services/authService.ts:1158` | updateProfile | sign-in | `auth.updateUser` | call | — | — | the person signing in | OK |
| 41 | `services/brandingService.ts:165` | fetchMissingFirmImages | files | `workspace-files / firm-branding` | createSignedUrl | — | — | staff; saving needs settings right | FIXED: the upload is looked up after saving; a failed clean-up is reported |
| 42 | `services/brandingService.ts:327` | readFirmIdentityFromTenants | table | `tenants` | select | legal_name, trade_name, gstin, pan, iec, updated_at | — | staff; saving needs settings right | FIXED: a failed read or save gave no reason |
| 43 | `services/brandingService.ts:382` | saveFirmIdentityToSupabase | table | `tenants` | select | id | — | staff; saving needs settings right | FIXED: a failed read or save gave no reason |
| 44 | `services/brandingService.ts:392` | saveFirmIdentityToSupabase | table | `tenants` | update + read back | updated_at | id | staff; saving needs settings right | FIXED: a failed read or save gave no reason |
| 45 | `services/brandingService.ts:438` | uploadBrandingAsset | files | `workspace-files` | upload | — | — | staff; saving needs settings right | FIXED: the upload is looked up after saving; a failed clean-up is reported |
| 46 | `services/brandingService.ts:448` | uploadBrandingAsset | files | `workspace-files` | list | — | — | staff; saving needs settings right | FIXED: the upload is looked up after saving; a failed clean-up is reported |
| 47 | `services/brandingService.ts:478` | removeBrandingAsset | files | `workspace-files` | remove | — | — | staff; saving needs settings right | FIXED: the upload is looked up after saving; a failed clean-up is reported |
| 48 | `services/customerPortalService.ts:56` | callPortal | sign-in | `auth.getSession` | call | — | — | customer; staff for the link | OK |
| 49 | `services/customerPortalService.ts:59` | callPortal | server function | `customer-portal` | call | — | — | customer; staff for the link | OK |
| 50 | `services/customerPortalService.ts:85` | uploadPortalFile | files | `workspace-files` | uploadToSignedUrl | — | — | customer; staff for the link | OK |
| 51 | `services/customerPortalService.ts:109` | fetchPublicTracking | server function | `customer-portal` | call | — | — | customer; staff for the link | OK |
| 52 | `services/customerPortalService.ts:129` | createOrGetTrackingToken | table | `customer_portal_tokens` | select | token | tenant_id, shipment_id | customer; staff for the link | OK |
| 53 | `services/customerPortalService.ts:136` | createOrGetTrackingToken | table | `customer_portal_tokens` | insert + read back | tenant_id, token, shipment_id | — | customer; staff for the link | OK |
| 54 | `services/rateRowsService.ts:34` | searchRates | table | `tenant_rate_rows` | select | the row built in searchRates | deleted_at, pol_code, pod_code, equipment, valid_to | staff with Quotations | WAITS FOR FIX 13 SQL |
| 55 | `services/rateRowsService.ts:47` | listUploads | database function | `tenant_rate_uploads` | call | — | — | staff with Quotations | WAITS FOR FIX 13 SQL |
| 56 | `services/rateRowsService.ts:64` | insertUpload | table | `tenant_rate_rows` | insert + read back | id | — | staff with Quotations | WAITS FOR FIX 13 SQL |
| 57 | `services/rateRowsService.ts:80` | softDeleteUpload | table | `tenant_rate_rows` | update | deleted_at | upload_id, deleted_at | staff with Quotations | WAITS FOR FIX 13 SQL |
| 58 | `services/rateRowsService.ts:89` | expiringRates | database function | `tenant_rates_expiring` | call | p_days | — | staff with Quotations | WAITS FOR FIX 13 SQL |
| 59 | `services/supabase.ts:39` | checkPassword | sign-in | `auth.signInWithPassword` | call | — | — | the person signing in | OK |
| 60 | `services/supabase.ts:41` | checkPassword | sign-in | `auth.signOut` | call | — | — | the person signing in | OK |
| 61 | `services/supabase.ts:109` | ensureFreshSupabaseSession | sign-in | `auth.getSession` | call | — | — | the person signing in | OK |
| 62 | `services/supabase.ts:116` | ensureFreshSupabaseSession | sign-in | `auth.refreshSession` | call | — | — | the person signing in | OK |
| 63 | `services/supabase.ts:134` | ensureFreshSupabaseSession | sign-in | `auth.refreshSession` | call | — | — | the person signing in | OK |
| 64 | `services/supabase.ts:173` | testSupabaseConnection | table | `ports` | select | locode, name | — | the person signing in | OK |
| 65 | `services/supabaseSyncService.ts:105` | loadWorkspaceState | table | `tenant_workspace_state` | select | payload, updated_at | tenant_id | staff | OK |
| 66 | `services/supabaseSyncService.ts:111` | loadWorkspaceState | table | `tenant_workspace_state` | select | payload, updated_at | tenant_id | staff | OK |
| 67 | `services/supabaseSyncService.ts:153` | saveWorkspaceStateChecked | table | `tenant_workspace_state` | insert + read back | tenant_id, payload, version | — | staff | OK |
| 68 | `services/supabaseSyncService.ts:177` | saveWorkspaceStateChecked | table | `tenant_workspace_state` | update + read back | payload, version | tenant_id, version | staff | OK |
| 69 | `services/supabaseSyncService.ts:201` | saveWorkspaceStateChecked | table | `tenant_workspace_state` | update + read back | payload, updated_at | tenant_id, updated_at | staff | OK |
| 70 | `services/supabaseSyncService.ts:238` | insertAuditEvents | table | `tenant_audit_events` | upsert | tenant_id | — | staff | FIXED: a refused or failed history read or write was silent |
| 71 | `services/supabaseSyncService.ts:247` | insertAuditEvents | table | `tenant_audit_events` | select | event_id | tenant_id, event_id | staff | FIXED: a refused or failed history read or write was silent |
| 72 | `services/supabaseSyncService.ts:292` | fetchAuditEvents | table | `tenant_audit_events` | select | the row built in fetchAuditEvents | tenant_id | staff | FIXED: a refused or failed history read or write was silent |
| 73 | `services/supabaseSyncService.ts:306` | base | table | `tenant_audit_events` | select | the row built in base | tenant_id | staff | FIXED: a refused or failed history read or write was silent |
| 74 | `services/supabaseSyncService.ts:329` | callAllocateDocNumber | database function | `allocate_doc_number` | call | p_tenant_id,text, p_doc_type,text, p_fy,text, p_prefix,text, p_seed_max,int | — | staff | OK |
| 75 | `services/supabaseSyncService.ts:352` | fetchTenantUsers | table | `users` | select | id, email, name, phone, role, title, department, avatar, status, last_login, tenant_id, branch, deleted_at | deleted_at | staff | FIXED: a failed read was silent; removed logins are left out |
| 76 | `admin-users/index.ts:87` | who is asking | sign-in | `auth.getUser` | call | — | — | Super Admin | OK |
| 77 | `admin-users/index.ts:100` | who is asking | table | `users` | select | id, role, status, deleted_at, tenant_id, firm_name, company_name, gst_number, name | id | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 78 | `admin-users/index.ts:127` | who is asking | table | `tenants` | select | id | code | Super Admin | OK |
| 79 | `admin-users/index.ts:154` | writeAudit | table | `tenant_audit_events` | upsert | id, tenant_id, event_id, occurred_at, ts_label, user_name, user_id, user_role, action, module, entity_id, details, old_value, new_value, source | — | Super Admin | OK |
| 80 | `admin-users/index.ts:181` | loadSameCompanyTarget | table | `users` | select | id, role, status, deleted_at, tenant_id, email, name | id | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 81 | `admin-users/index.ts:201` | activeSuperAdminCount | table | `users` | count | id | role, status, deleted_at, tenant_id | Super Admin | OK |
| 82 | `admin-users/index.ts:213` | saveUserRow | table | `users` | update + read back | the row built in saveUserRow | id, tenant_id | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 83 | `admin-users/index.ts:224` | markOldRowsRemoved | table | `users` | update | status, deleted_at | tenant_id, email, id, deleted_at | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 84 | `admin-users/index.ts:244` | create (action) | sign-in | `auth.admin.createUser` | call | — | — | Super Admin | OK |
| 85 | `admin-users/index.ts:280` | create (action) | table | `users` | upsert + read back | id, tenant_id, email, name, phone, role, title, department, avatar, status, last_login, branch, firm_name, company_name, gst_number, contact_person | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 86 | `admin-users/index.ts:314` | list_incomplete (action) | sign-in | `auth.admin.listUsers` | call | — | — | Super Admin | OK |
| 87 | `admin-users/index.ts:319` | list_incomplete (action) | table | `users` | select | id | id | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 88 | `admin-users/index.ts:336` | retry_profile (action) | sign-in | `auth.admin.getUserById` | call | — | — | Super Admin | OK |
| 89 | `admin-users/index.ts:348` | retry_profile (action) | table | `users` | upsert + read back | id, tenant_id, email, name, phone, role, title, department, avatar, status, last_login, branch, firm_name, company_name, gst_number, contact_person | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 90 | `admin-users/index.ts:377` | reset_password (action) | sign-in | `auth.admin.getUserById` | call | — | — | Super Admin | OK |
| 91 | `admin-users/index.ts:381` | reset_password (action) | sign-in | `auth.admin.updateUserById` | call | — | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 92 | `admin-users/index.ts:404` | update_role (action) | sign-in | `auth.admin.getUserById` | call | — | — | Super Admin | OK |
| 93 | `admin-users/index.ts:406` | update_role (action) | sign-in | `auth.admin.updateUserById` | call | — | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 94 | `admin-users/index.ts:431` | update_branch (action) | sign-in | `auth.admin.getUserById` | call | — | — | Super Admin | OK |
| 95 | `admin-users/index.ts:433` | update_branch (action) | sign-in | `auth.admin.updateUserById` | call | — | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 96 | `admin-users/index.ts:456` | set_active (action) | sign-in | `auth.admin.updateUserById` | call | — | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 97 | `admin-users/index.ts:482` | delete_user (action) | sign-in | `auth.admin.deleteUser` | call | — | — | Super Admin | OK |
| 98 | `admin-users/index.ts:505` | update_email (action) | table | `users` | select | id | tenant_id, email, id, deleted_at | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 99 | `admin-users/index.ts:508` | update_email (action) | sign-in | `auth.admin.updateUserById` | call | — | — | Super Admin | FIXED: writes the users row and the login mark together and checks both; a removed login is kept, marked deleted |
| 100 | `ai-assist/index.ts:125` | who is asking | sign-in | `auth.getUser` | call | — | — | staff | WAITS FOR FIX 13 SQL |
| 101 | `ai-assist/index.ts:128` | who is asking | table | `users` | select | id, role, status, deleted_at, tenant_id | id | staff | WAITS FOR FIX 13 SQL |
| 102 | `ai-assist/index.ts:138` | who is asking | table | `tenants` | select | id | code | staff | WAITS FOR FIX 13 SQL |
| 103 | `ai-assist/index.ts:143` | who is asking | table | `tenant_workspace_state` | select | ai:payload->aiSettings, roles:payload->customRoles | tenant_id | staff | WAITS FOR FIX 13 SQL |
| 104 | `ai-assist/index.ts:149` | usedThisMonth | table | `ai_usage` | count | id | tenant_id, action, created_at, ok.eq.true,input_tokens.not.is.null | staff | WAITS FOR FIX 13 SQL |
| 105 | `ai-assist/index.ts:157` | logUse | table | `ai_usage` | insert | id, tenant_id, user_id, action, doc_kind, model, input_tokens, output_tokens, ok, question_start | — | staff | WAITS FOR FIX 13 SQL |
| 106 | `ai-assist/index.ts:187` | read_document (action) | files | `workspace-files` | download | — | — | staff | WAITS FOR FIX 13 SQL |
| 107 | `ai-assist/index.ts:231` | ask (action) | table | `ai_usage` | count | id | tenant_id, action, created_at | staff | WAITS FOR FIX 13 SQL |
| 108 | `customer-portal/index.ts:57` | readSnapshot | table | `tenant_workspace_state` | select | payload, version | tenant_id | customer (own records), public link | FIXED: a failed read looked like an empty company |
| 109 | `customer-portal/index.ts:72` | signFiles | files | `workspace-files` | createSignedUrl | — | — | customer (own records), public link | OK |
| 110 | `customer-portal/index.ts:85` | portalFirmProfile | files | `workspace-files` | createSignedUrl | — | — | customer (own records), public link | OK |
| 111 | `customer-portal/index.ts:93` | writeAudit | table | `tenant_audit_events` | insert | tenant_id, event_id, user_name, user_id, user_role, action, module, entity_id, details, source | — | customer (own records), public link | FIXED: an empty catch hid a lost history line |
| 112 | `customer-portal/index.ts:129` | appendWithRetry | table | `tenant_workspace_state` | update + read back | payload, updated_at, version | tenant_id, version | customer (own records), public link | OK |
| 113 | `customer-portal/index.ts:169` | track (action) | table | `customer_portal_tokens` | select | tenant_id, shipment_id | token | customer (own records), public link | OK |
| 114 | `customer-portal/index.ts:188` | track (action) | sign-in | `auth.getUser` | call | — | — | customer (own records), public link | OK |
| 115 | `customer-portal/index.ts:193` | track (action) | table | `users` | select | id, role, status, deleted_at, tenant_id | id | customer (own records), public link | FIXED: a failed read of the login was ignored |
| 116 | `customer-portal/index.ts:207` | track (action) | table | `tenants` | select | id | code | customer (own records), public link | OK |
| 117 | `customer-portal/index.ts:231` | upload_url (action) | files | `workspace-files` | createSignedUploadUrl | — | — | customer (own records), public link | OK |
| 118 | `customer-portal/index.ts:246` | submit_document (action) | files | `workspace-files` | list | — | — | customer (own records), public link | FIXED: new: the server checks that the uploaded file is really there |
| 119 | `customer-portal/index.ts:268` | submit_document (action) | database function | `allocate_doc_number_service` | call | p_tenant_id, p_doc_type, p_fy, p_prefix, p_seed_max | — | customer (own records), public link | FIXED: a retried or refused SI used up a number |
<!-- END calls -->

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

Expected, from the one rights file (`src/utils/rbac.ts`), and tested by `src/lib/fix14-s11.test.ts`. "Seen" is the page walk
of every role on the running app (`scripts/e2e/walk.mjs`): each login could open exactly the pages marked Yes, and typing the
address of any other page led back to its own first page.

| Page | Super Admin | Ops | Finance | Sales | Custom (Night desk) | Customer |
|---|---|---|---|---|---|---|
| dashboard | Yes | Yes | Yes | Yes | Yes |  |
| sailing_hub | Yes | Yes |  |  |  |  |
| shipments | Yes | Yes |  | Yes | Yes |  |
| shipping_instructions | Yes | Yes |  | Yes |  |  |
| hbl | Yes | Yes |  |  |  |  |
| mbl | Yes | Yes |  |  |  |  |
| delivery_orders | Yes | Yes | Yes |  |  |  |
| consolidation | Yes | Yes |  |  |  |  |
| export_manifest | Yes | Yes |  |  |  |  |
| import_manifest | Yes | Yes |  |  |  |  |
| arrival_notices | Yes | Yes | Yes |  |  |  |
| tdr | Yes | Yes |  |  |  |  |
| cargo_manifest | Yes | Yes |  |  |  |  |
| cha_tracker | Yes | Yes |  |  |  |  |
| dangerous_goods | Yes | Yes |  |  |  |  |
| vgm | Yes | Yes |  |  |  |  |
| container_control | Yes | Yes | Yes |  | Yes |  |
| trucking_jobs | Yes | Yes |  |  |  |  |
| quotation_pipeline | Yes |  |  | Yes |  |  |
| invoicing | Yes |  | Yes |  | Yes |  |
| payables | Yes |  | Yes |  |  |  |
| agent_accounting | Yes |  | Yes |  |  |  |
| crm | Yes |  | Yes | Yes |  |  |
| vault | Yes | Yes | Yes |  |  |  |
| communication | Yes | Yes |  | Yes |  |  |
| reports | Yes |  | Yes |  |  |  |
| intelligence | Yes |  |  |  |  |  |
| settings | Yes |  |  |  |  |  |
| customer_portal | Yes |  |  |  |  | Yes |
| tracking_hub | Yes | Yes |  | Yes |  | Yes |

| Action | Super Admin | Ops | Finance | Sales | Custom (Night desk) | Customer |
|---|---|---|---|---|---|---|
| Issue HBL final | Yes | Yes |  |  |  |  |
| Amend an issued HBL | Yes | Yes |  |  |  |  |
| Cancel an HBL | Yes | Yes |  |  |  |  |
| Edit an MBL | Yes | Yes |  |  |  |  |
| Cancel an MBL | Yes | Yes |  |  |  |  |
| Release a Delivery Order | Yes | Yes |  |  | Yes |  |
| Waive a DO release check | Yes |  | Yes |  |  |  |
| Issue an invoice | Yes |  | Yes |  |  |  |
| Cancel an invoice | Yes |  | Yes |  |  |  |
| Record a payment receipt | Yes |  | Yes |  |  |  |
| Reverse a payment receipt | Yes |  | Yes |  |  |  |
| Create a credit note | Yes |  | Yes |  |  |  |
| Pay a vendor bill | Yes |  | Yes |  |  |  |
| Delete a vendor bill | Yes |  | Yes |  |  |  |
| Archive a party | Yes |  |  |  |  |  |
| Settle an agent wire | Yes |  | Yes |  |  |  |
| Approve / reject requests | Yes |  |  |  |  |  |
| Create a D&D invoice | Yes |  | Yes |  |  |  |
| Delete a document | Yes | Yes |  |  |  |  |
| Edit message templates | Yes | Yes |  |  |  |  |
| Change company settings | Yes |  |  |  |  |  |
| Manage users and roles | Yes |  |  |  |  |  |
| Wipe sample data | Yes |  |  |  |  |  |
| Set exchange rates | Yes |  | Yes |  |  |  |
| Record a slot / co-loading purchase | Yes | Yes | Yes |  |  |  |
| Edit the Tally ledger mapping | Yes |  | Yes |  |  |  |
| Import records from a spreadsheet | Yes | Yes | Yes |  |  |  |
| Move a job's status back (with a reason) | Yes | Yes |  |  |  |  |
| Move an export past the LEO / VGM / container-number gates (with a reason) | Yes |  |  |  |  |  |
| Save an MBL that still has open issues (with a reason) | Yes |  |  |  |  |  |
| Change a VGM status (sent to line, rejected) | Yes | Yes |  |  |  |  |
| Extend a Delivery Order's validity | Yes |  | Yes |  |  |  |
| Approve or dispute a vendor bill | Yes |  | Yes |  |  |  |
| Release a credit hold | Yes |  | Yes |  |  |  |
| Issue an invoice over 105% of the planned revenue (Director) | Yes |  |  |  |  |  |
| See cost, margin and revenue figures | Yes |  | Yes |  | Yes |  |
| See full phone numbers and emails of parties | Yes | Yes |  |  |  |  |
| Create a credit note over ₹25,000 without an approval | Yes |  |  |  |  |  |
| Change the Cargo Manifest cargo text (with a reason) | Yes |  |  |  |  |  |
| Amend an HBL after the original is released or surrendered (with a reason) | Yes |  |  |  |  |  |
| Delete a job | Yes |  |  |  |  |  |
| Back-date a quotation | Yes |  |  |  |  |  |

## 5. Why live saves stopped for a week (S4)

Nothing was being refused. The key the app saves under, the key the database works out for the login and the key on the stored
row are the same, and the same set-up on a local copy saves, reads back and counts the version up by one. The last save was
simply the last edit anybody made. One real risk was found while proving it: the database's invoice-number check slowed down
with the square of the number of invoices, so a company with about 2,000 invoices could not have saved anything. Fixed in the
fix 14 SQL (part 2b): 15 seconds became half a second.

## 6. Security check of the live project (S13, read only)

| What Supabase or we checked | Result |
|---|---|
| Can a visitor who is not signed in read `users`? | No: no policy lets `anon` read it |
| Can a new sign-up join another company? | No: the company comes from the server's own mark, never from the browser (SQL tests A1, S6, fix 12) |
| Files of one company | Folder per company in the private bucket `workspace-files`; tested with two companies |
| Old public bucket `firm-branding` | 3 files, all logo images; the app no longer writes there |
| Secrets in the built site | None (`GEMINI`, `AIza`, `service_role`: 0 hits) |
| `public.organizations` open to every login | **Fixed in fix 14 SQL** (part 2) |
| 3 owner-rights functions without a fixed search path | **Fixed in fix 14 SQL** (part 2c) |
| 14 more functions without a fixed search path | Left: they run with the caller's own rights, so there is nothing to gain by misleading them |
| Owner-rights functions callable by signed-in people or visitors (9 / 8) | Left: `current_*`, `auth_*` answer only about the caller and the access rules need them; `email_is_registered` is used by the sign-up form; `allocate_doc_number` checks the company itself; two are trigger functions that cannot be called directly |
| 26 tables with row security and no policy | Left: closed to everybody, and the app uses none of them |
| 3 extensions in `public` | Left: moving them could break indexes, no gain |
| Leaked-password check is off | Left: a switch in the Supabase dashboard (Authentication > Passwords), paid plan only |
| Performance: 131 foreign keys without index, 5 + 8 policy hints, 2 unused indexes | Left: all on tables the app does not use, or with one row per company |

## 7. Screen → data → checked (S16)

Read from the code: the company data each page and its parts take, and the save functions they can call. Every save goes through
the one snapshot save (section 2) and is read back by its version.

<!-- GENERATED screens -->
| Screen | Address | Roles | Company data it reads | Saves through | Checked how |
|---|---|---|---|---|---|
| dashboard | /dashboard | Admin, Ops, Finance, Sales | firmProfile, shipments, mbls, hbls, sailings, invoices, openingBalances, vendorBills, managedContainers, ddTariffs, shippingInstructions, deliveryOrders, vgmDeclarations, egmFilings, exchangeRates, agentTransactions, chaJobs, aiReads, dgShipments, communications, cutoffSettings, salesQuotations | — | fix14-n6, s8, s10; scripts/e2e/n6-today; page walk, all roles |
| shipments | /shipments | Admin, Ops, Sales | shipments, chaJobs, parties, firmProfile, hbls, deliveryOrders, igmRecords, vgmDeclarations, vendorBills, invoices, documents, managedContainers, mbls, arrivalNotices, dgShipments, truckingTrips, communications, sailings, ddTariffs, exchangeRates, agentTransactions, shippingInstructions, aiReads, chargeMaster, waOptOuts, waTemplates, customPorts, aiSettings, cutoffSettings | updateShipment, recordJobLeo, updateHBL, addDocument, addAuditLog, updateSailing, setWaOptOuts, updateShippingInstruction, logDrafts, addAiRead, markDraftOpened | fix14-n2, n5, t2; e2e n2, n5; page walk, all roles |
| hbl | /hbl | Admin, Ops | hbls, mbls, shipments, vgmDeclarations, deliveryOrders, invoices, openingBalances, firmProfile, parties, waOptOuts, waTemplates, shippingInstructions, chaJobs, managedContainers, aiReads | addAuditLog, updateHBL, amendHBL, cancelHBL, updateShipment, setWaOptOuts, updateShippingInstruction, logDrafts | fix14-t2; r1-prints; page walk, all roles |
| mbl | /mbl | Admin, Ops | mbls, hbls, firmProfile, deliveryOrders, shipments, invoices, exchangeRates, customPorts, parties, aiSettings, shippingInstructions, vgmDeclarations, chaJobs, managedContainers, aiReads, waOptOuts, waTemplates | updateMBL, addAuditLog, cancelMBL, addMBL, addAiRead, updateShipment, updateShippingInstruction, updateHBL, logDrafts, setWaOptOuts | fix14-t2; fix13-b; page walk, all roles |
| delivery_orders | /delivery-orders | Admin, Ops, Finance | deliveryOrders, firmProfile, approvalRequests, shipments, managedContainers, ddTariffs, invoices, sailings, parties, waOptOuts, waTemplates | updateDeliveryOrder, addAuditLog, createApprovalRequest, setWaOptOuts | fix14-t3; page walk, all roles |
| consolidation | /consolidation | Admin, Ops | hbls, shipments, parties, mbls, sailings, consolidationBoxes, customPorts | addAuditLog, setConsolidationBoxes, updateHBL | round11c5; fix14-s8; page walk, all roles |
| container_control | /container-control | Admin, Ops, Finance | managedContainers, containerControlInvoices, shipments, mbls, hbls, vgmDeclarations, sailings, deliveryOrders, ddTariffs, firmProfile, invoices, parties, dgShipments, waOptOuts, waTemplates, chargeMaster, repositioningMoves, communications | updateContainerStage, saveCfsChargeToShipment, markContainerInvoicePaid, saveDdTariff, updateFirmDetails, recordContainerEir, setWaOptOuts, addContainer, addRepositioningMove, updateContainerDetails, logDrafts, markDraftOpened | fix14-n4, t6; e2e n4; page walk, all roles |
| quotation_pipeline | /pipeline | Admin, Sales | salesQuotations, shipments, invoices, parties, sailings, firmProfile, approvalRequests, customPorts, exchangeRates, quoteLaneTemplates, chargeMaster, ddTariffs, waOptOuts, waTemplates, carrierRates, quoteMarginRules, rateSheetMappings, aiSettings | addSalesQuotation, updateSalesQuotation, addParty, addDgShipment, createApprovalRequest, setQuoteLaneTemplates, setWaOptOuts, addAuditLog, saveRateSheetMapping | fix13-e; e2e s12-before-sql; page walk, all roles |
| invoicing | /invoicing | Admin, Finance | invoices, openingBalances, firmProfile, parties, chargeMaster, vendorBills, waOptOuts, waTemplates, shipments, communications, exchangeRates, ddTariffs | recordPayment, reversePayment, cancelInvoice, createCreditNote, updateInvoice, addAuditLog, setWaOptOuts, logDrafts, markDraftOpened, addExchangeRates, updateFirmDetails, importRecords | fix14-n3, s8, t5; e2e n3; page walk, all roles |
| agent_accounting | /accounting | Admin, Finance | parties, agentTransactions, invoices, exchangeRates | addAgentTransaction | r1-prints; page walk, all roles |
| crm | /parties | Admin, Finance, Sales | parties, invoices, openingBalances, vendorBills, chaJobs, truckingTrips, agentTransactions, firmProfile | addParty, updateParty, restoreParty | fix14-s8, n3, t2; page walk, all roles |
| vault | /documents | Admin, Ops, Finance | documents, shipments, hbls, mbls, deliveryOrders, invoices, arrivalNotices, vgmDeclarations, dgShipments, truckingTrips, aiSettings | addDocument, updateDocument, addAuditLog | fix14-s5 (upload read back); page walk, all roles |
| customer_portal | /customer-portal | Admin, Customer | shipments, hbls, invoices, documents, shippingInstructions, parties, firmProfile, customerPartyLinks, mbls, sailings, managedContainers, deliveryOrders, arrivalNotices, vgmDeclarations, chaJobs, dgShipments, ddTariffs | addDocument, addShippingInstruction | local_stack_test (own records only); fix13-f; page walk, all roles |
| communication | /communication | Admin, Ops, Sales | communications, shipments, invoices, parties, firmProfile, waTemplates, waRules, waOptOuts | saveWaTemplate, setWaRule, setWaOptOuts, logDrafts, markDraftOpened | fix14-s14; page walk, all roles |
| reports | /reports | Admin, Finance | shipments, invoices, vendorBills, firmProfile, managedContainers, parties, mbls, hbls, sailings, chaJobs, salesQuotations, exchangeRates, agentTransactions, vgmDeclarations, deliveryOrders, communications, waOptOuts | logDrafts, markDraftOpened | fix14-n2, s8; e2e n2; page walk, all roles |
| settings | /settings | Admin | firmProfile, branchOffices, numberingConfig, shipments, hbls, invoices, deliveryOrders, chargeMaster, customRoles, approvalRequests, parties, customerPartyLinks, exchangeRates, customPorts, ddTariffs, openingBalances, aiSettings, cutoffSettings, sailings, quoteMarginRules | updateFirmDetails, saveCompanyNow, setBranchOfficeActive, setCompanySeal, updateNumberingConfig, addUsualCharges, addChargeMasterItem, updateChargeMasterItem, createUserWithLogin, createLoginForUser, setUserActive, deleteUser, approveUserRequest, rejectUserRequest and 12 more | fix14-s6 SQL, t5; local_stack_test; page walk, all roles |
| intelligence | /intelligence | Admin | shipments, sailings, invoices, openingBalances, vendorBills, firmProfile, managedContainers, ddTariffs, mbls, hbls, vgmDeclarations, exchangeRates, agentTransactions, deliveryOrders | — | fix14-s8, s10; page walk, all roles |
| export_manifest | /export-manifest | Admin, Ops | egmFilings, sailings, hbls, shipments, vgmDeclarations, chaJobs, firmProfile | setEgmFilings, addAuditLog, recordEgmFiled | fix14-s14; r1-prints; page walk, all roles |
| import_manifest | /import-manifest | Admin, Ops | parties, igmRecords, mbls, hbls, shipments, arrivalNotices, firmProfile, customPorts, numberingConfig, managedContainers, sailings, deliveryOrders, invoices, ddTariffs | addIgmRecord, addSuggestedIgmLine, updateIgmConsignment, setIgmFile, addDeliveryOrder, addAuditLog | fix14-t3; page walk, all roles |
| shipping_instructions | /shipping-instructions | Admin, Ops, Sales | shippingInstructions, shipments, hbls, customPorts, aiSettings | addShippingInstruction, updateShippingInstruction, convertSiToHblDraft, addAuditLog, addAiRead | fix14-t2; fix13-a; page walk, all roles |
| cha_tracker | /cha-tracker | Admin, Ops | chaJobs, shipments, hbls, vendorBills, sailings, mbls | addChaJob, updateChaJob, setSelectedSailingId | fix14-links; page walk, all roles |
| trucking_jobs | /trucking | Admin, Ops | truckingTrips, shipments, parties, firmProfile | addTruckingTrip, updateTruckingTrip, setTripPod | r1-prints; page walk, all roles |
| dangerous_goods | /dangerous-goods | Admin, Ops | dgShipments, hbls, shipments, mbls, managedContainers, parties, firmProfile, numberingConfig, vgmDeclarations, approvalRequests | addDgShipment, updateDgShipment, createApprovalRequest, addAuditLog | r1-prints; page walk, all roles |
| vgm | /vgm | Admin, Ops | vgmDeclarations, shipments, sailings, parties, firmProfile | addVgmDeclaration, updateVgmDeclaration, addAuditLog | fix13-b; r1-prints; page walk, all roles |
| payables | /payables | Admin, Finance | vendorBills, shipments, invoices, exchangeRates, parties, firmProfile, hbls, mbls, agentTransactions, openingBalances, aiSettings | addVendorBill, updateVendorBill, recordVendorPayment, reverseVendorPayment, approveVendorBill, disputeVendorBill, cancelVendorBill, deleteVendorBill, addAiRead | fix14-n2, s8; page walk, all roles |
| sailing_hub | /sailing-hub | Admin, Ops | sailings, hbls, mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, firmProfile, parties, salesQuotations, customPorts, shippingInstructions, managedContainers, aiReads, waTemplates, communications, cutoffSettings, waOptOuts | addSailing, updateSailing, setSelectedSailingId, addAuditLog, updateShipment, addSuggestedSailing, updateShippingInstruction, updateHBL, logDrafts, markDraftOpened | fix13-c; fix14-n6; page walk, all roles |
| tdr | /tdr | Admin, Ops | sailings, hbls, mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, parties, salesQuotations, firmProfile | setSelectedSailingId, addAuditLog | fix14-s8 (TEU); page walk, all roles |
| arrival_notices | /arrival-notices | Admin, Ops, Finance | arrivalNotices, arrivalNoticeClauses, igmRecords, hbls, invoices, mbls, chargeMaster, shipments, ddTariffs, managedContainers, sailings, exchangeRates, firmProfile, parties | addArrivalNotice, updateArrivalNotice, updateArrivalNoticeClauses, addAuditLog | fix14-t3; page walk, all roles |
| cargo_manifest | /cargo-manifest | Admin, Ops | sailings, hbls, mbls, shipments, vgmDeclarations, dgShipments, chaJobs, approvalRequests, parties, firmProfile, cargoManifests | setSelectedSailingId, addAuditLog, saveManifestOverride | fix13-d (CSN); r1-prints; page walk, all roles |
| tracking_hub | /tracking | Admin, Ops, Sales, Customer | shipments, hbls, mbls, vgmDeclarations, sailings, managedContainers, deliveryOrders | — | fix14-links; page walk, all roles |
<!-- END screens -->

Prints and exports read the same company data as the screen they are opened from. All were opened as PDF or Excel with made-up
data (`scripts/e2e/r1-prints.mts`, `n2`, `n3`): quotation, booking confirmation, HBL, MBL, delivery order, arrival notice, IGM,
EGM, VGM, DG declaration, lorry receipt, tax invoice, receipt, statements, Profit and Outstanding Excel.
