// Zero-Playwright Pure-CDP Facade (ADR-0005).
// Backwards-compatible re-export layer bridging the physically separated:
// - `enterprise-runtime/auth-b-login.ts` (lean everyday Auth-B SSO login & Windows lock-safe profile cleanup)
// - `workshop-plugin/cdp-explorer.ts` (Workshop-only L0/L1/L2 CDP browser exploration)
//
// Everyday `@worknerve/dsh-plugin` runtime modules import `enterprise-runtime/auth-b-login.ts`
// directly so L0/L1/L2 exploration lives exclusively inside `@worknerve/dsh-workshop-plugin`.

export {
  detectLocalBrowserExecutable,
  isBrowserProfileTombstoned,
  launchInteractiveAuthBLogin,
  purgeBrowserProfileSafe,
  purgeBrowserProfileSafeSync,
  resolveBrowserProfileDir,
  sanitizeBrowserProfileSubject,
  silentRefreshBrowserCookies,
  sweepInactiveBrowserProfiles,
  type AuthBCapturedHostCookies,
  type AuthBLoginOptions,
  type AuthBLoginResult,
  type BrowserProfilePurgeResult,
  type BrowserProfileSweepResult
} from './enterprise-runtime/auth-b-login.ts';

export {
  exploreTargetWithCdp,
  exploreTargetWithCdp as runCdpBrowserProbe,
  summarizeWorkshopPortalProbe,
  type CdpBlockedMutation,
  type CdpBrowserProbeOptions,
  type CdpBrowserProbeResult,
  type CdpCapturedHostCookies,
  type CdpObservedRequest,
  type CdpProbedEndpoint,
  type WorkshopPortalProbeInput
} from './workshop-plugin/cdp-explorer.ts';
