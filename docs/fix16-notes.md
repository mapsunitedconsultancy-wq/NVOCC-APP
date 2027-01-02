# Fix 16 — working notes (the PR description is built from this file)

## Part 0. Starting point

### 0.1 Branch
- Started from `origin/fix15b-simple-edge` at `6ce98b0` ("Fix 15b T: click-through ...").
- Why: PR 57 (Fix 15b) is still open, not merged. `origin/main` ends at `623966c` "Merge pull request #56".
- So this PR is opened against `fix15b-simple-edge`. After PR 57 is merged, change the base to `main`.

### 0.1 Before any change (run on the start commit)
- `npx tsc --noEmit`: clean.
- `npm run build`: clean (the same chunk-size and one "dynamic import" warning as before).
- Tests, each `src/lib/*.test.ts` and `src/utils/*.test.ts` run one by one: **116 of 117 pass**.
- **Already failing before this round:** `src/lib/fix14-s16.test.ts` ("the map equals the code"). The generated
  `docs/fix14-sync-map.md` is out of date since Fix 15b. Fix 15b left it on purpose (two calls would be marked
  "OK: matches live today" without a live check). Fix 16 leaves it the same way. Utsav: once checked, run
  `npx tsx scripts/build-sync-map.mts`.
- Main bundle before: `index-*.js` 3,157.15 kB (gzip 781.79 kB); `AppContext-*.js` 588.91 kB.

### 0.3 Names found in the code (L4 / L5), and what differs
All names listed in L4 and L5 exist under those names. What is different from the prompt:
- **"Add usual charge heads" already exists** (Fix 14 T5: `USUAL_CHARGES` / `usualChargesMissing` in
  `src/utils/invoiceUtils.ts`, `addUsualCharges` in AppContext), with 10 heads, shown only while the Charge Master
  is empty. Fix 16 builds on it (1.1), it does not make a second one.
- **Invoice quick presets (`QUICK_CHARGE_PRESETS`) already carry no price** (rate 0, no SAC) since Fix 11 F2. Only the
  heads are offered there.
- **Booking wizard presets** (`applyLaneChargeTemplate` in `CreateShipmentModal.tsx`): three presets with invented
  prices; for a new company the prices are already zeroed (`setTemplateLines`), for the demo company they are not.
  Also an invented default line set (`bchg-1..4`) for the demo company.
- **Quote quick chips** (`QUICK_ADD_CHARGE_CHIPS`) and **`BUILTIN_LANE_TEMPLATES`** carry invented buy / sell prices.
- **Archived charge heads** are not in the `chargeMaster` list at all: an archive removes the head from the list and
  keeps it in the deleted-records store (`deletedRecords.chargeMaster`). So "live heads" = the list itself.
- **No "Director" role in the code.** Fixed roles are Super Admin, Operations, Finance, Sales, Customer. "Director"
  exists only as a word in one label (`invoice.overbill`). So `rates.approve` goes to Super Admin by default, and a
  custom role (for example one named "Director") can be given it in Settings > Roles.
- **Charge basis list has no "Per TEU"** (`CHARGE_BASES` in `chargeBasis.ts`). Fix 16 adds it at the end of the list
  (45-foot = 2 TEU through the existing `teuOfEquipment`).
- **`ChargeItem.currency` allows 4 currencies** (INR, USD, EUR, AED), `InvoiceLineItem.currency` 2 (INR, USD), the one
  list `CURRENCIES` in `exchangeRates.ts` has 7.
- **`srrs` is seeded with `MOCK_SRRS` for the demo company only** (through `seed()`), saved, and no screen reads it.
- Pages are not lazy-loaded today except the Owner screen and a few panels. New Fix 16 screens are lazy-loaded.
