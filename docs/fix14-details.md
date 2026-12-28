# Fix 14: the long lists

The short version is in the PR description. This file holds everything found, changed and decided.

## 1. Found different from the prompt

1. F4's function list was incomplete: `auth_tenant_id`, `auth_party_id`, `create_own_tenant_for_new_signup`, `stamp_new_account_app_metadata`, `workspace_state_version_guard`, `tenant_audit_events_no_change` and `fix11_users_insert_guard` also exist on live.
2. F6 was half right. The live login has a tenant id in app_metadata, equal to its users row. Only the role differs. The app, SQL and both functions already answered Super Admin.
3. That login was created after the legacy cut-off date.
4. F7 "saves refused" could not be reproduced. Saves work on a copy of the live set-up (see `fix14-sync-map.md`, section 5).
5. `users.role` is text on live, not an enum.
6. There is no `tenants` row with code INMUN1, though a snapshot row exists for it.
7. `public.organizations` had one rule open to everyone. Closed in the fix 14 SQL.
8. The old failing tests of F12 and the qrcode types were already fixed before this round. All tests were also run as if the date were 3, 95 and 400 days later.
9. Live snapshot sizes: Mapstesting 69 KB on disk, demo 88 KB. Both have 24 of the 49 saved lists.
10. 26 tables have protection on and no rule. The app does not use them.
11. The customer accounts ageing in Container Control was not a second calculation. PartyMaster's was, and is replaced.
12. An "Outstanding" tab already existed in Invoicing. The customer report was added on top of it.
13. The free-time clock runs from arrival, so a box still at the port is also in the Free time list, with its stage shown.
14. Sales has no Sailing Hub, so its "sailing this week" lines open the vessel's jobs in the register.
15. The landing page files are not used by the app and hold invented claims. Left alone, nobody sees them.
16. The KPI report groups by booking date and Shipment Margin by ETD month. The Profit report follows the KPI rule and says "Booked".

## 2. Problems found and fixed

**Saving and the database**
- A save of a company with about 2,000 invoices took 15 seconds and the database would soon have refused it. Now 0.5 seconds, same rules (fix 14 SQL).
- Two people adding receipts or charges to the same record lost one side.
- In a company with no saved consolidation box, everything typed in the first box was lost while the screen said "Consignment Added".
- A retried customer SI burned a number.
- Every start sent hundreds of old history rows again.
- Sign-up said "company ready" even when the save was refused; city, state and PIN were asked and dropped.
- The first sign-in on any new browser came back to an empty form.
- One missing text field could take down seven pages.
- Three old database functions had no fixed search path (fix 14 SQL).

**Logins and roles**
- Removed or turned-off logins kept working; now refused by the app, the database and all three functions.
- Deleting a user really deleted the row. Now it is marked.
- `admin-users` never checked that the second copy of the role was written. Now it writes both and reads them back.
- The app gave a staff role from an e-mail ending. Removed.
- Six permissions were checked only on the button, not where the data changes.
- Sales could see outstanding in search. A custom role with Reports but no money right could see profit and GST.
- The customer portal sent the slot operator, staff names, the credit limit and buy prices to the customer's browser.
- Every shared tracking link except one was dead. A customer login was offered a "Copy customer link" button the server refuses.
- "Update Password" said it worked and did nothing.

**Money**
- Opening balances counted only in the statement and could never be paid.
- "Actual" profit was shown with an un-invoiced charge or unapproved bill.
- Cancelled and fully credited jobs counted in the margin.
- New jobs did not keep their own USD rate, so old profit moved with the company rate.
- An Indian customer with no GSTIN or state was billed as if in the firm's own state.
- Picking an export job forced "no GST" for an Indian shipper.
- Every new job's charges were saved as "billed to shipper", so an arrival notice told the importer nothing was payable.
- The over-billing rule refused every detention invoice once the job's normal charges were billed.
- D&D rates for COSCO, Evergreen, Yang Ming, ZIM and HMM never matched a box.
- The credit note print asked the customer to pay.

**Documents**
- IGM put the whole weight and all packages on every box (18,500 KG declared as 37,000 KG). Older IGMs are flagged on screen. **Check any IGM made before this fix.**
- Making one more HBL draft moved the job page, invoice, EGM, GSTR-1, IGM, DO and portal to that draft.
- Editing a Master B/L of a line not in the fixed list silently changed the line to MSC.
- Our own party code was printed as the line's SCAC.
- The SI reader took the HS code as the package count.
- A DO could be issued with a validity already over. An import HBL asked for a VGM.
- The CSN copy left the containers blank and said nothing was left to fix.
- A job was named by its quote or PO reference instead of its job number in 17 screens, in messages to customers and in the portal.

**Invented values removed**
- Made-up container, berth and ETA in WhatsApp messages; an invented delay reason; "Mundra" and ₹14,396 CFS charge; "RTGS / Bank Transfer"; 14 free days; "Weekly" sailing; 30 days transit; ₹15,00,000 credit limit and 5-star rating on a quick-added party; made-up counts on the Container Control tabs.

**Prints**
- Stretched or squeezed to one page, text a few pixels low, two footers, "PAGE 1/1" on two pages, quote total ₹0.00 without a USD rate, rows cut in half on long statements, proprietors and LLPs blocked by a CIN rule.

**Speed**
- Container Control, Dashboard and Invoicing took 5 to 12 seconds for a big company. Now under 1 second.

## 3. What looks different

- **New:** Today on the dashboard; profit strip on the job page; Profit tab in Reports; Outstanding by customer in Invoicing; "8. Free time" tab in Container Control; History in the job's Audit Trail tab; new search window with "Ctrl K" hint and a phone icon; "Open job" in the container window; "Rates, Tally & Import" tab for Finance; "Add the usual charges" in the Charge Master; City and State in Settings.
- **Search and lists:** clear empty messages; long lists show the first 100 rows with "Show more"; line filters list your own lines.
- **Jobs:** job number instead of the reference; "On vessel" until the ETD, then the real sailing date is asked; import jobs say "Arrived" and "DO issued"; "Sailed · LEO date not entered"; a USD rate box on the job form; "D&D billed besides".
- **Forms:** the line and free days are empty until chosen; a question before a second HBL for one job or a second party of the same name; the party form follows the country; the DO asks for a validity from today on; the invoice asks for the customer's state when it is missing.
- **IGM page:** more fields can be corrected, a weight warning, "Lines matched n of m".
- **Messages:** drafts can be edited before opening; the WhatsApp window and Communication Hub are simpler; the fake schedule and bulk-send buttons are gone.
- **Account Settings:** the Alerts tab and the "2FA" line are gone (they did nothing); the Password tab is real.
- **Sign-in:** signed-in people skip the sign-in page; demo quick-login buttons are gone; staff no longer see the company form.
- **Prints:** natural shape, several pages when long with the heading repeated, one footer, clean watermark; the credit note says "Total Amount Credited"; the manifest has its own title.
- **Look:** small text is darker in light mode, phone buttons are a little taller, plain words in menus and headings, browser pop-up boxes replaced by the app's own window, negatives read -₹1,000.00.

## 4. Decisions for Aman

| # | Question | What is built now |
|---|---|---|
| 1 | Press "Approve Formats" in Settings? It removes "DRAFT — CHECK BEFORE FILING" from VGM, EGM and IGM. | Left off until you decide |
| 2 | Make the second copy of your login's role match (operations to super_admin)? | Not changed. One commented line in the fix 14 SQL |
| 3 | Should local charges on import jobs be billed to the importer? | Yes |
| 4 | Should D&D invoices stay outside the 105% over-billing rule? | Yes |
| 5 | Are the SAC codes and GST rates in "Add the usual charges" right? | Draft. Your CA must check |
| 6 | Should GST follow who is billed, not the job's direction? | Yes. An Indian shipper pays GST on export freight; your CA should confirm |
| 7 | Sales does not see buy prices on screen, but the company's data still reaches their browser. Close it at the database? | Left. It needs a larger change to how data is saved |
| 8 | Delete the unused landing page files? | Left in the code, not shown |
| 9 | Turn on "leaked password protection" in Supabase? | Utsav's switch, not in the SQL |
| 10 | Set the paid `GEMINI_API_KEY`? | Off. Free reading works without it |

## 5. Not checked

- The live site after the SQL and deploys. That needs Utsav's run.
- Delivery of the real sign-up e-mail. No mail server ran locally, so the code was read from the local sign-in service.
- Real AI answers. No key is set; the "off" answers were checked.
- A real phone. Phone size was checked in a browser at 390 px.
- Real government portals. The EGM, IGM, CSN, GSTR-1 and e-invoice files were checked against the app's rules, not uploaded.
- The export and import walk-throughs (T2, T3) were driven step by step by hand-run scripts. They are not repeatable tests in the repo.

## 6. Limits to know

- Each save sends the whole company. At 500 jobs and 3,000 invoices that is 8.5 MB and about 3 seconds. It works, but a much bigger company will need a change.
- Running an older SQL file again on live would undo part of fix 14.
