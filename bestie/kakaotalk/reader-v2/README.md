# P4-B — isolated first increment

Base P3 independent QA: fbea21083d049f0188eff3932bba891562adbbb1. Accepted P4-A UI: 99273d8992b49b16114f96f48ab197738c411883 (main). No main or P2/P3 edits.

This increment implements the pure P2 projection adapter only. It is not a complete reader and does not publish data. The adapter accepts the exact P3 projection() shape and keeps stable IDs as strings. Scope 2/3 interpretation follows the native audit, provisionally. Type 1 text and type 0 system classification are provisional; all other types are conservative placeholders. Feed type codes have not been validated; no join/leave labels are invented. No real artist author ID is assumed; configure a reviewed native author ID privately. Unknown timestamps are blank; legacy views and mappings remain separate for later display and bookmark migration. Not-observed is not a proven deletion; formal withdrawal display requires validation. Raw system payload is not displayed. The adapter retains the current reply target and original preview separately. Time zone Asia/Taipei.

Tests: `node reader-v2/tests/adapter.test.mjs` from bestie/kakaotalk. Twelve equivalent synthetic assertions ran successfully in the JS authoring environment. Actual Node/browser/SQLCipher regressions are pending. Next: encrypted persistent cache with atomic revision commits and rollback checks, UI binding from the approved baseline, offline shell, real data semantics and mobile QA. No plaintext messages or keys persisted by this adapter.

## Cipher cache increment

`cache.mjs` imports the frozen P3 protocol unchanged. IndexedDB stores a single atomic record per dataset (authenticated envelope plus ciphertext blocks, no key or decoded message content). A compare-and-swap rejects concurrent writes against a changed digest. Every new session reauthenticates and decrypts the cached chain, and verifies remote freshness against the authenticated cached manifest and the most recent in-memory state. Missing/corrupt blocks may be repaired without accepting a rollback; unauthenticated cache metadata must not be silently reset. Quota/network/authentication failure retains an already verified snapshot. Cache cap: 64 MiB ciphertext plus manifest, not a promise of browser storage availability. No service worker or offline app shell yet; this is data caching only. Same-origin HTTPS source, no credentials, redirects or referrer. Key supplied by the future reader controller; no persistent key storage. A first visit or complete eviction still lacks a trusted freshness baseline, and P3 shared-key HMAC does not authenticate a unique publisher; P4-C must address publisher trust.

Run `node reader-v2/tests/cache.test.mjs` with Node 24 and Web Crypto/CompressionStream. This test uses actual P3 encrypted checkpoint/delta, fake cache/source and verifies offline re-open, quota failure, rollback, wrong key. It is authored but not executed here; real IndexedDB, Safari, multi-tab, corruption and offline-shell regressions remain mandatory before acceptance.

## Controller increment

Added UI-neutral controller and fragment unlock parser; no actual UI binding yet. Projection validation precedes cache commit and cached display. Keep authenticated in-memory freshness floor even after storage eviction; skip redundant same-release cache writes. Arrival counting uses stable IDs, same generation and chronological tail; P2 projection lacks historical event flags, so late historical imports beyond the tail cannot be distinguished reliably. Do not treat arrival counts as fully validated live notifications. Added regression assertions, not executed in this environment. The controller is not a deployed reader.

## UI integration draft

Copied approved preview HTML and exact background blobs into reader-v2, removed synthetic messages and simulation, connected controller, isolated preferences by dataset, and added stable-ID indexing and scroll anchoring. The UI is not deployed. No reviewed special author ID configured yet, so special collection remains empty until configuration. Legacy records are retained by adapter but not rendered; missing reply targets, unknown type semantics, and thread/main navigation require further work. No offline shell yet. Browser and Node execution not performed in this connector environment. Do not merge or deploy this draft.

## Offline shell draft

Added a versioned, scope-specific service worker with an exact shell URL allowlist. Snapshot requests are not intercepted; ciphertext remains in IndexedDB. Navigation to the reader uses the cached static shell, never a query-keyed cache entry. Full preset backgrounds are cached on demand. No skipWaiting; new shell activates when old clients close. Update VERSION on each shell release. First install requires network; offline reload requires the original unlock link and an intact verified cache. This draft has not been browser-tested. Also fixed main/thread navigation for scope 3 and unresolved reply placeholders. No actual artist ID configured and legacy display still pending. Do not deploy until QA and P4-C publisher authentication.

## Hosting portability requirement

User confirmed only the visible reader URL must omit the personal GitHub account name; discovering the GitHub data origin through developer tools is acceptable. No reverse proxy required. Frontend and encrypted data hosting are independent. Set DATA_BASE in deployment.mjs to a deployment-controlled HTTPS directory with manifest.json and blocks/. No URL-query override, no credentials, no referrer, no redirects. Cross-origin host must permit CORS; actual deployed headers remain to be tested. Keep the P3 protocol module in its existing sibling path when packaging the frontend (reader-v2/ and snapshot-v2/protocol.mjs). Each origin has independent bookmarks/preferences/cache; migration not automatic. No private data or production URL configured in this draft. Test separate HTTPS origins and offline reopening before deployment.

## Reviewed historical display

Render only P2-visible reviewed history, with explicit historical label, no guessed native author identity, no invented time and no live-arrival count. Unknown native message types no longer expose raw payload in search/results. Deployment supports a reviewed dataset-to-native-author mapping; actual ID remains unconfigured. Historical bookmark migration and browser tests remain pending. No production changes.
