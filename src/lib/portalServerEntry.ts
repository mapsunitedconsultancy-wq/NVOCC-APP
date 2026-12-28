/**
 * Fix 11 A7/A8: the code the customer-portal Edge Function runs, re-exported from the app's own modules.
 * scripts/build-portal-scope.mjs bundles THIS file into supabase/functions/_shared/portalScope.bundle.js;
 * src/lib/fix11-a.test.ts checks the committed bundle is exactly what the bundler makes from the current source.
 * Edit the source files, then run `node scripts/build-portal-scope.mjs` and commit the bundle.
 */
export { buildCustomerPortalSlice } from './portalDsr';
export {
  publicTrackingForSnapshot,
  appendCustomerSubmission,
  partyIdForCustomer,
  jobBelongsToParty,
  PORTAL_UPLOAD_SOURCE,
} from './customerPortalScope';
export { planSeries } from './docNumbers';
