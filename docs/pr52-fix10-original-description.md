# PR #52 — fix 10, original description (moved here from the PR description in fix 12)

The PR description became longer than GitHub allows (65,536 characters) once fix 12 was added, so this part moved here unchanged.


> **Read with fix 11:** the SQL steps below are replaced by step 1 at the top. Fix 10 said round8 and round8c were safe to run again; fix 11 found they were not (A2, A3) and fixed both files on this branch.

## SQL FOR UTSAV TO RUN  (updated 26 Dec — 22P02 enum error fixed)

**The earlier error is fixed.** `fix10.sql` failed in the Supabase SQL editor with
`ERROR: 22P02: invalid input value for enum user_role: ""` on the line that builds
`public.current_user_role()`. Cause: `coalesce(u.role, '')` made Postgres force the empty-string
fallback into the `user_role` enum. Fixed by casting the enum to text first — `coalesce(u.role::text, '')`.
The same defensive cast was applied in `20261216000001_round11_fix1_trusted_identity.sql` (backfill). No other
SQL file had the problem.

**All of these files are now safe to run again** (nothing is dropped or duplicated on a second run:
`create or replace`, `if not exists`, `drop policy if exists` before each `create policy`, guarded triggers).
Part of `fix10.sql` may have run before the error last time — **just run the whole file again**, it is harmless.

**Run order in the Supabase SQL editor** (skip any you have already run cleanly — re-running is safe anyway):
1. `supabase/migrations/20261214000001_round8_new_signup_own_tenant.sql`
2. `supabase/migrations/20261215000001_round8c_company_isolation_rls.sql`
3. `supabase/migrations/20261215000002_round11a_user_admin.sql`
4. `supabase/migrations/20261216000001_round11_fix1_trusted_identity.sql`
5. `supabase/migrations/20261217000001_round11c_data_safety.sql`
6. `supabase/migrations/20261223000001_fix9_files.sql`
7. `supabase/migrations/20261226000001_fix10.sql`  ← the one that was failing; now passes

Then deploy the D12 edge function:
```
supabase functions deploy customer-portal --no-verify-jwt
```
(If `admin-users` was changed in an earlier round and not yet redeployed, deploy it too:
`supabase functions deploy admin-users --no-verify-jwt`.)

**Proof it runs:** the whole chain was run on a local PostgreSQL 16 shadow database (Supabase-shaped base schema:
`auth`/`storage` schemas, the `user_role` enum, `public.users`/`tenants`/`tenant_workspace_state`). On the **old**
`fix10.sql` it reproduced the exact `22P02 … user_role: ""`. With the fix, the full chain ran clean **on a fresh
database (pass 1) and again on a second pass (pass 2), both with zero errors**, and `current_user_role()` evaluates
at runtime (returns `''` when the person has no users row, `'customer'` for a customer login) with no error.

`fix10.sql` still deletes nothing and adds only access rules + one new table; RLS like the other company tables.

---

### Branch note
Developed on **`claude/bold-babbage-aolfov`** (this session's assigned branch) instead of `fix10-complete`, as the prompt allows. One PR, **do not merge** — Utsav reviews, runs the SQL + edge deploy, checks the Vercel vars, then merges.

### Vercel / Supabase settings for Utsav (A9)
- In Vercel, confirm **`VITE_SUPABASE_URL`** and **`VITE_SUPABASE_ANON_KEY`** exist. `vite.config.ts` now exposes **only** `VITE_*` to the browser bundle (was `['VITE_','SUPABASE_','APP_']`).
- If `SUPABASE_SERVICE_ROLE_KEY` or `SUPABASE_JWT_SECRET` was ever set as a build var, **rotate them** in Supabase (they must never be in a browser build).
- `vercel.json` now sends security headers: `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`. Build tested locally.

### New npm packages
**None added.** D10/D13 use `read-excel-file` and D8 uses `pdfjs-dist` — both were already in `package.json`. No other dependency changed, upgraded or removed.

### Build (E1)
`npm run build` succeeds. Main bundle ≈ **3.97 MB** (gzip ≈ 1.01 MB), essentially the same as fix 9's 3.8 MB. The heavy new work is already lazy-loaded in its own chunks: **Excel** (`read-excel-file/browser`, dynamic import), **PDF reading** (`pdfjs-dist`, ~434 KB chunk), and the **world map** (world-atlas/topojson, as before). The KPI dashboard (D18) uses CSS bars, not a charting library, so there is nothing to split there.

### Tests (E1)
`npx tsc --noEmit` clean. 37 new `src/lib/fix10-*.test.ts` files, all green. Regression suites still green: round11c5 (60), round11c4 (55), fix9-c (64), fix9-d (24).
**Known pre-existing failures left alone (as the prompt says):** `auditSuite.test.ts` "not ok 10 — Port Cutoff countdown" (clock-dependent) and `round11c.test.ts` "not ok 51 — F9 packages with unit".

---

## PART A — MUST FIX
- **A1** Fixed — save baseline now built from the same stripped snapshot the screen gets, so hidden demo records can't trigger "Save refused: would drop lists". `fix10-a.test.ts`.
- **A2** Fixed — firm profile moved into the company snapshot (`firmProfile`), read/written by every login; one-time copy from the signed-in user's metadata when empty; GST split uses the company GSTIN. `fix10-a2.test.ts`.
- **A3** Fixed — LCL boxes, agent transactions, EGM filings, arrival-notice clauses, SRRs/carrier rates/old quotes, WhatsApp opt-outs, quote lane templates, trucking trips now sync. `maps_egm_filings` removed from the storage clean-up. `fix10-a3.test.ts`.
- **A4** Fixed — reload on focus + every 45s idle; on a stale refusal this browser's changed records are re-applied by id so nothing new is lost. `fix10-a4.test.ts`.
- **A5** Fixed — USD 84.25 silent default removed everywhere; documents take the company rate for their date (D1), saving blocked with a message when no rate exists; saved documents keep their own rate. `fix10-a5.test.ts`.
- **A6** Fixed — credit-note dialog (amount ≤ open-to-credit, required reason, date); blocked when fully credited; partials allowed; invoice shows Credited / Partly credited incl. the portal. `fix10-a6.test.ts`.
- **A7** Fixed — WhatsApp share no longer fills `+91 98250 12345`; number comes from the party; "Open in WhatsApp" disabled until a number is present.
- **A8** Fixed — `maps_local_credentials` writes and the offline-login fallback removed; key deleted at app start; user-record console print removed. `fix10-a8a9.test.ts`.
- **A9** Fixed — `envPrefix: ['VITE_']`; security headers in `vercel.json`. See the Vercel note above. `fix10-a8a9.test.ts`.
- **A10** Fixed (wording) — EGM/IGM headers & prints now say "Reference copy (SCMTR: SDM / SAM filed on ICEGATE 2.0)". The CSN feature itself is D2.
- **A11** Fixed — hazardous quote DG stub carries only what was typed, "Not set" for the rest (no UN 1823 / SG35 / fake phone).
- **A12** Fixed — a Customer login is tied to a `partyId` (Settings > Users); portal matching is by partyId only, never by name. `fix10-a12.test.ts`. Full server scope is D12.

## PART B — SHOULD FIX
- **B1** Built — GST type suggested from company state + bill-to state/country, with the existing buttons as override and a confirm-on-mismatch warning; a company with no GSTIN can't issue (no '24'/'Gujarat' fallback). DRAFT until CA approves.
- **B2** Fixed — invoice print uses the saved grandTotal & roundOff, never re-rounds. `fix10-b2.test.ts`.
- **B3** Fixed — statement PDF in Indian ₹ format, no ORIGINAL watermark, logo + signatory block. `fix10-b3.test.ts`.
- **B4** Built — vendor-bill bill/due date pickers; Pay only after approval; TDS by section & deductee type with editable %. DRAFT. `fix10-b4.test.ts`.
- **B5** Fixed — new quotes carry only typed lines/terms (no auto ₹4,500 fee, no "+10 days", no "TO ORDER", no invented credit terms); margin shows "Buy rate missing". `fix10-b5.test.ts`.
- **B6** Fixed — real Draft save; "+ New Invoice" disabled with reason for roles that can't issue. `fix10-b6.test.ts`.
- **B7** Fixed — Super Admin can decide a "Requires FINANCE" request when there is no active Finance user; DO-release toast wording matched. `fix10-b7.test.ts`.
- **B8** Fixed — D&D invoices match by container **and** shipmentId. `fix10-b8.test.ts`.
- **B9** Fixed — payment text counts TDS as settled. `fix10-b9.test.ts`.
- **B10** Fixed — planned costs with no vendor bill show "Estimate" / "Margin (estimated)" and can be cleared. `fix10-b10.test.ts`.
- **B11** Fixed — one shown-status function (`trackingOf`) across Shipments, DSR, job page and public tracker, using the EIR gate-out date.
- **B12** Fixed — stage changes, EIR, DO, arrival, gate-out write timeline events with real dates; carrier in the text comes from the job/MBL.
- **B13** Fixed — import "Designated CFS" comes from POD/DO/arrival, not POL; import containers don't show "No VGM declaration".
- **B14** Fixed — one "pre-sail on a departed voyage" count for Dashboard & Intelligence; job-ahead-of-box handled by D7.
- **B15** Fixed — import POL never defaulted to INMUN; EGM picker / quote sailing list show only export voyages from company ports; EGM & Cargo Manifest CSV never write INMUN when POL missing; HBL numbers from an SI use the job's 5-letter codes.
- **B16** Fixed — IGM: one row per vessel/voyage; inbound includes ETA-passed, no-arrival vessels.
- **B17** Fixed — arrival-notice free days use the same `resolveFreeDays` as Container Control.
- **B18** Fixed — Cargo Manifest Slot Operator reads the sailing's slot operator.
- **B19** Fixed — carrier/port name map so "Maersk"/"Maersk Line" etc. are one entry (display only).
- **B20** Fixed — removed Vault "AI OCR" claims, IGM "AI OCR", SI "AI Parser", sidebar "IRN/EWB"/"OCR" badges, "via AiSensy". Where D8/D9 add the real thing the wording follows what is built.
- **B21** Fixed — Invoicing 0% banner is demo-company only, no person's name.
- **B22** Fixed — portal UPI QR uses the real `UpiQr`, hidden when UPI not set.
- **B23** Built (now works, D12) — public tracking uses an **opaque per-job token** resolved server-side; shows milestones only to an outsider.
- **B24** Fixed — Subscription tab and "Save Approval Policy" hidden.
- **B25** Fixed — no carrier preselected; carrier labels show the real SCAC.
- **B26** Fixed — job numbers from a company series; existing numbers unchanged.
- **B27** Fixed — fix-9 leftovers completed (Uses of Product / HS warning use the full HS file; GSTR-1 uses `shippingBillOf`; branches edit/deactivate). `fix10-b.test.ts`.
- **B28** Fixed — D&D WhatsApp preview picks the template that fits the box (overdue / 24h / 48h / 72h, import vs export).

## PART C — SMALL FIXES
All addressed across commits `14104a4`, `ea3e588` (`fix10-c.test.ts`):
C1 readability/tab-wrap, C2 display name + "Your name", C3 Branding preview opens an invoice, C4 EGM ATD from sailing, C5 SI inbox date+time, C6 old receipts show "—", C7 dead fake-value code deleted, C8 `numberToWordsINR` negatives & 100cr+, C9 no INMUN1 default / empty SAC / state-based jurisdiction, C10 lane templates per company + CSV quote-escape + replaced POD removed from Storage, C11 invoice series by FY of the date, C12 audit log lazy-loads 200 then rest, C13 DO "Valid Till" DD-MMM-YYYY + deliver-before-arrival confirm.

## PART D — NEW FEATURES (all 20 Built)
- **D1** Exchange Rates tab (date/currency/rate/type, "use for" rule, copy-yesterday, shows which rate each doc used). Feeds A5.
- **D2** SCMTR / CSN pack on the HBL + per-voyage Excel+JSON with checks (HBL≠MBL, IEC, weights) + ETA-72h badge. DRAFT. `fix10-d2.test.ts`.
- **D3** Tally export (TallyPrime XML: sales/purchase/receipt/payment vouchers + ledger masters; Settings > Tally mapping). DRAFT. `fix10-d3.test.ts`.
- **D4** GST per charge line (SAC, rate, RCM, with/without ITC, exempt/zero-rated); invoice & quote lines inherit; GSTR-1 uses them. DRAFT defaults. `fix10-d4.test.ts`.
- **D5** WhatsApp "ready to switch on" — provider/number/status, editable templates, opt-out list, event→template rules, draft in Communication Hub "To send", `sendWhatsApp` stub that never calls out. `fix10-d5d11.test.ts`.
- **D6** Live tracking "ready to switch on" — adapter stub (`fetchContainerEvents`/`fetchVesselPosition`, Not connected), job-lane map with the **typed** last-known position (never an API position), Settings > Tracking. `fix10-d6.test.ts`.
- **D7** Auto status ("Mark sailed?/arrived?", "Mark all on this voyage sailed") + "My tasks today" card on the Dashboard (SIs, VGM, CSN, EGM/SDM, B/Ls, invoices to raise, DOs, payments, D&D to bill, idle boxes). `fix10-d7.test.ts`.
- **D8** Real document reading in the Vault — reads a text PDF/Excel in the browser, lists fields found/not-found, "Accept"; a scan says "type the fields". No AI. `fix10-d8.test.ts`.
- **D9** E-invoice & e-way bill "ready to switch on" — Settings toggle + GSP name (Not connected); invoice IRN/Ack/Ack-date/signed-QR; "Download e-invoice JSON (INV-01)"; signed QR prints; "e-way bill JSON" from a trucking trip. DRAFT. Stub only. `fix10-d9.test.ts`.
- **D10** Spreadsheet import (parties / charges / D&D tariffs / opening balances) with templates, per-row errors, dup-by-key, audited; Container Control bulk import now reads .xlsx too. `fix10-d10.test.ts`.
- **D11** Email drafts on quote / arrival notice / invoice / DO / statement / D&D — builds subject+body+PDF, opens a ready `mailto` or copies the text, logged in the Hub. No sending. `fix10-d5d11.test.ts`.
- **D12** Server-scoped customer portal — migration (RLS blocks a Customer login from the whole-company snapshot; `customer_portal_tokens`) + `customer-portal` edge function (own-party slice; public tracking by token) + client that loads the slice for a Customer login and never saves. `fix10-d12.test.ts`.
- **D13** Bank statement matching — upload CSV/XLSX, map columns, suggest by invoice-ref / amount+party / unique amount, confirm each → receipt (with TDS); unmatched stay listed. `fix10-d13.test.ts`.
- **D14** MTO registration (number + expiry on Settings, printed on the HBL, 30-day warning, blocks "Issue final HBL" after expiry). `fix10-d14.test.ts`.
- **D15** Port / e-DO export (DPD flag on the DO + "Export for port portal" file). `fix10-d15.test.ts`.
- **D16** Mobile (390px): drawer sidebar + body overflow guard + tables scroll in their card; Approvals modal is phone-friendly (approve/reject + reason). `fix10-d16.test.ts`.
- **D17** Signatory name/designation + signature & seal images on HBL/DO/invoice/statement/quote; "Digitally generated on <date> by <user>". `fix10-d17.test.ts`.
- **D18** KPI dashboard (Reports > KPIs) per month/salesperson/customer: TEU, jobs, revenue, margin, D&D billed/collected, overdue, avg days to collect, quote win-rate; CSV export. `fix10-d18.test.ts`.
- **D19** Slot / co-loading purchases on job & MBL; cost flows into job P&L; MBL shows slots bought vs used. `fix10-d19.test.ts`.
- **D20** Empty-container planner (Container Control > Planner) — in stock / expected in / expected need / surplus-short per depot & size; planned repositioning move shows in the fleet. `fix10-d20.test.ts`.

## DRAFT marks added (R-m)
IGM/EGM "Reference copy (SCMTR…)" (A10), D2 CSN pack, D3 Tally export, D4 GST defaults (Super-Admin approve to clear), D9 e-invoice & e-way bill JSON, B1 GST place-of-supply rules, B4 TDS defaults. Each carries "DRAFT: check with your customs broker / CA" until Super Admin approves the format.

## Honest limits that remain
1. **D12 is verified only after Utsav deploys it.** The party-scope logic is unit-tested (`fix10-d12.test.ts`, 27 checks), but the live RLS block and the `customer-portal` edge function only take effect once the migration is run and the function is deployed. Until then, do not hand out Customer logins — a Customer login needs both pieces live to load any data. Staff logins are untouched.
2. **Paid services are stubs by design (R-f):** D5 (WhatsApp), D6 (tracking), D9 (e-invoice/e-way). They never call an API; everything "sends" only as a draft, a file, or a `wa.me`/`mailto` the user clicks. No API key is stored in the browser or the snapshot.

## Noticed, not changed
- The main JS bundle is ~3.97 MB; pages (not just libs) are statically imported, which is the app's existing structure. Route-level code-splitting of whole pages would cut it further but is a broad refactor outside this prompt's scope (R-h).
- The fix-9 Storage path (`workspaceKey/module/recordId/file`) does not encode the party, so D12 reads customer files through the edge function rather than a per-party Storage RLS policy; a future per-party path prefix would allow a tighter Storage rule.

---

## Screens to check by hand (Part E / re-audit checklist)
Mapstesting after merge **and a hard refresh**, logged in as **Amandana3094** AND as **Director**, plus one new company made from sign-up.

**Musts**
1. Create a TEST quote, press F5, open a second browser: the quote is there; Settings > Audit Log has no "Save refused".
2. Log in as Amandana3094: Settings > Bank Accounts shows the HDFC bank; quote, HBL, DO, invoice and credit note PDFs open; the statement shows "Pay to" with the bank.
3. Add an LCL box, an agent entry, an EGM filing and a trucking trip; open a second browser: all four are there.
4. Two browsers, two users: each creates an invoice at the same time; both invoices stay.
5. New quote / invoice / vendor bill shows today's USD rate from Settings > Exchange Rates; with no rate, save is blocked with the message.
6. Credit note: dialog asks amount and reason; a second full credit note on the same invoice is blocked; the portal shows "Credited".
7. HBL WhatsApp: number is the party's or blank, never +91 98250 12345.
8. Browser storage after sign-up has no maps_local_credentials; the live JS has no service_role text.
9. EGM/IGM headers say "Reference copy (SCMTR …)".
10. Hazardous RFQ with only the class typed: no UN 1823, SG35 or phone on the DG record.

**Should**
11. Invoice to Schelde Chemie NV (Belgium): GST suggestion follows the place-of-supply rule and warns on override; DRAFT note shown.
12. Vendor bill: dates typed, TDS 194C 1% for an individual; Pay hidden until approved.
13. New RFQ: only typed lines; no ₹4,500 fee; no 15 days credit; margin "Buy rate missing".
14. MT-263475: Gated out on job page, Shipments, DSR, Dashboard, tracker; timeline has arrival, DO, gate-out with dates and Hapag-Lloyd; CFS is Mundra.
15. EGM picker and quote sailing list: no import voyages; BERLIN EXPRESS 051E shows "POL missing".
16. IGM: BUDAPEST EXPRESS once; arrival notice free days = Container Control.
17. No "AI OCR", "IRN / EWB", "AiSensy" text anywhere unless D8 / D9 are really built.
18. Statement PDF: ₹1,02,965.00 format in every cell; no ORIGINAL watermark; logo and signature.

**Features**
19. Settings > Exchange Rates: add USD 91 for today; new documents use it.
20. HBL: CSN fields; vessel "CSN pack" Excel and JSON download; checks flag a missing IEC; CSN due badge ETA - 72 h; DRAFT mark.
21. Tally export for December: XML opens; totals match Invoicing.
22. Charge Master: SAC, GST rate, RCM, ITC option per charge; invoice lines take them.
23. WhatsApp settings "Not connected"; an invoice issue creates a draft in "To send"; Open in WhatsApp opens wa.me with the party number; nothing sent automatically.
24. Job map shows lane and last typed position; tracking settings "Not connected".
25. A job past its voyage ETD shows "Mark sailed?"; "My tasks today" lists SIs, VGM, CSN, invoices to raise, DOs, D&D to bill; each opens its screen.
26. Upload a text PDF MBL to the Vault: fields found are listed for accept; a scan says "type the fields".
27. E-invoice switch on: invoice shows IRN fields; e-invoice JSON downloads; DRAFT mark.
28. Import parties and opening balances from the Excel template; errors shown per row; no duplicates.
29. Email draft for an invoice: PDF + mailto ready; logged.
30. Customer login (party Tapi Chem): sees only Tapi Chem jobs, invoices, files; a direct API read of the company snapshot is refused; public tracking link shows milestones only to an outsider. **(needs the D12 migration + edge function deployed first.)**
31. Bank statement CSV: matches suggested by UTR/amount; confirming one records a receipt.
32. MTO number and expiry print on the HBL; expired MTO blocks Issue final with reason.
33. DO: DPD flag; "Export for port portal" file downloads.
34. Phone width (390 px): Dashboard, Shipments, Container Control, Invoicing, Approvals usable.
35. HBL / invoice print show signatory, signature and seal.
36. Reports > KPIs: per month and salesperson; CSV export.
37. Job with a slot bought: cost in P&L; MBL shows slots bought vs used.
38. Empty stock > Planner: surplus/short per depot and size; a planned move shows in the fleet list.

**Sync and backend**
39. After each save above: F5 and a second browser show the same.
40. Browser console open while clicking every menu and tab: no red errors.

**New company**
41. Sign up a new company: every feature shows its empty state, no Mapstesting data, series start at 0001 with its own prefix, no INMUN1, no 84.25, no sample rates.

---

