# Fix 14: sales-ready check

Checked on 28-Dec-2026 on a local copy of the app and database with made-up companies. "FIXED" means it failed first and passes now.

| # | Check | Where | Result |
|---|---|---|---|
| 1 | Every button does something real, or is off with a reason | All 30 pages, pressed one by one as Super Admin, Ops, Finance, Sales, a custom role and a Customer (`scripts/e2e/walk.mjs --press`) | FIXED. Removed or made real: "Update Password", alert switches, "2FA enabled", the message schedule and bulk-send buttons, made-up counts on the Container Control tabs |
| 2 | No "coming soon", "lorem", "TODO", "dummy", "AI OCR", fake integration or fake number | All visible text in `src/` | FIXED. Sample data shows only in the demo company |
| 3 | No jargon headings | Pages, menus, sign-in, sign-up, prints, message templates | FIXED ("Command", "Drilldown", "Resend SMTP Delivery" and others) |
| 4 | Spelling and capitals | Pages, prints and templates of the six features and of the export and import flow; a word search over the rest | FIXED |
| 5 | Prints open, look right without a logo, Indian formats, clean page breaks | Quote, HBL, MBL, invoice, credit note, receipt, statement (also 11 pages long), DO, arrival notice, IGM, EGM, VGM, DGD, CSN, booking confirmation, lorry receipt, cargo and consolidation manifest, agent statement | FIXED. Stretched pages, text cut at the page end, two footers, a credit note that asked for payment, a CSN with no boxes |
| 6 | DSR Excel | Customer DSR in Reports and in the portal (`scripts/e2e/r1-dsr.mts`): same jobs in both, no other customer, no buy price | PASS |
| 7 | Long lists have search or filter, and a clean empty message | Every list; a new company with no data | FIXED. Eight pages showed a bare table |
| 8 | ₹ with Indian commas, dates 28-Dec-2026, times IST | Pages, prints, Excel | FIXED |
| 9 | Sign-in and sign-up pages claim only what is real | `/login`, `/register` | FIXED. The old landing page files hold invented claims but are not used by the app, so nobody sees them |
| 10 | No company sees another company's data | Two companies in the local database, app and server rules | PASS |
| 11 | A Customer cannot reach a staff page by typing the address | All 30 addresses as the Customer login | PASS. Lands on the customer portal |
| 12 | No red console error, no failed request | Every page and button above | FIXED. 45 findings at the start (7 were crashes), 0 on the final code (30 addresses, 4,707 button presses; the custom role was walked a few small fixes earlier, 820 presses, also 0) |
| 13 | Phone (390 px) and laptop (1440 px), dark and light | 26 screens in all four combinations (`scripts/e2e/t7-screens.mts`) | FIXED. Pale text in light mode, buttons too small to tap |
| 14 | Big company: 500 jobs, 2,000 boxes, 3,000 invoices, 300 parties | Every main page under 1 second; search 12 to 60 ms per key | FIXED. Three pages took 5 to 12 seconds |

## The first 60 seconds of a demo

Timed on the built app with `scripts/e2e/r1-first-minute.mts`. No step is over 1 second.

| Step | Time |
|---|---|
| Sign-in page | 0.49 s |
| Sign in, Today is drawn | 0.94 s |
| Ctrl+K, "msku 1000000" typed with a space | 0.16 s |
| Enter opens the container | 0.19 s |
| "Open job": the job page with its profit strip | 0.13 s |
| Its history | 0.84 s |
| The House B/L print opens | 0.09 s |

## Good to know before a demo

- VGM, EGM and IGM prints say "DRAFT — CHECK BEFORE FILING" until you press "Approve Formats" in Settings. This is on purpose.
- Upload the logo, seal and signature again in Settings (fix 11 moved them). Prints are clean without them.
- "Add the usual charges" fills SAC codes and GST rates as a draft. Your CA must check them.
- A PDF of a very long statement (170 lines) takes several seconds to make. A normal invoice takes about three.
