# Phase C — Production checkpoint

## Release state

- Phase C implementation: `6d0bdc7e19cfeb249be7aff58350015b9fd0a95d`
- Implementation PR: #20, merged `de045efb2bbb2672d7d062faa6994d4995a7bd0a`
- Deployment config PR: #21, merged
- Activation PR: #22, merged
- Production Worker: `helium-cms`
- Active CMS version: `55441054-0c46-4088-a1d4-38d41d38639d`
- Ledger Worker: `helium-view-ledger-prod`
- Production D1: `37756c1c-480d-4bd3-86c3-2883109bd005`
- Dedicated page: `https://heliumtg.com/chat/`

## Durable Object

- Class: `CommunityRoom`
- Binding: `CHAT_ROOM`
- Migration tag: `community-chat-v1`
- Migration: `new_sqlite_classes = ["CommunityRoom"]`
- SQLite namespace count: 1
- Namespace script: `helium-cms`

The migration was applied once during the first disabled-backend deployment. The
activated redeployment reused the same migration and did not create another namespace.

## Feature and retention

- Feature flag: `CHAT_ENABLED=true`
- Visible history: 30 messages
- SQLite history retention: 24 hours, 1500 rows
- Audit retention: 3000 rows or 30 days
- Report retention: 5000 rows or 7 days
- Maximum message length: 300 characters
- Send interval: 2 seconds
- Maximum sends: 20 per minute
- Duplicate rejection: enforced by nonce and sender/text window

## Verification

- Local chat and authorization tests: 45/45 pass
- CMS `/status`: 200
- Anonymous moderation: 401
- WebSocket handshake: 101 Switching Protocols
- Anonymous WebSocket history: empty history frame in isolated verification
- No duplicate Durable Object namespace
- Dedicated chat HTML contains no ad-loader or ad-network match
- Homepage HTML retains its existing `al5sm.com/tag.min.js` ad loader
- Homepage and dedicated-page frontend assets deployed successfully

## P0 frontend activation history

- The original frontend gate `COMMUNITY_ENABLED=false` hid the homepage panel
  and prevented client initialization while the Worker kill switch remained
  `CHAT_ENABLED=true`.
- PR #24 (`5335621876f15dcbd0b0796bb5a7994a83fcb7e7`) enabled the frontend,
  added the empty-feed state, and allowed anonymous read-only access.
- Chrome's 10-minute cache could continue loading the old stable module URLs.
  PR #25 (`84e65f271883aed6d8f34ed626e7edff8cf55ae4`) added versioned asset
  URLs. Pages deployment run [46886076675](https://github.com/helium139/Helium_comic/actions/runs/46886076675)
  succeeded; the ledger deploy was skipped and the Worker version did not
  change.
- On 2026-12-02 the owner confirmed real production message sending is accepted.
  No fake public messages were sent during later UI checks.

## Live Chat UI/UX refinement — released

- PR #26 was merged on 2026-12-02. Reviewed commit:
  `f4ec3fa4f62fdb0eca4ec055a7a3afb285146653`; merge commit:
  `132ba46f52c3cec4e2af74b7c6484c780608c849`.
- The Worker change was deployed before Pages. Active `helium-cms` version:
  `7db8845f-a5fb-4ab6-aebc-bb9cce1e4384`. The existing
  `CommunityRoom`, `CHAT_ROOM`, R2 binding, `community-chat-v1` migration,
  and `CHAT_ENABLED=true` configuration were retained; no migration was
  replayed and no namespace was created.
- The separate `helium-view-ledger-prod` remained on version
  `0a8623ba-9162-4da7-9a61-f770756de5b7`; its D1 binding and monthly Cron
  configuration were not part of this deployment.
- Pages deployment run
  [46913794457](https://github.com/helium139/Helium_comic/actions/runs/46913794457)
  succeeded on merge commit `132ba46f52c3cec4e2af74b7c6484c780608c849`.
- Production homepage and `/chat/` serve the cache-busted assets
  `community-chat.mjs?v=20261202b` and
  `community-chat.css?v=20261202b` (dedicated page).
- Compact 30px avatars, metadata-once grouping for consecutive matching sender
  hashes within two minutes, bounded scrolling preview, responsive full-height
  room layout, empty/offline/reconnecting states, emoji insertion, and a
  300-character counter were added. The rolling 30-message window and message
  ordering remain unchanged.
- Replaced message-level Report buttons with a keyboard/touch-accessible
  overflow disclosure containing “Báo cáo tin nhắn”. The homepage preview has
  no report controls. Reporting remains the existing authenticated WebSocket
  action.
- To hide report actions on the authenticated user's own messages, the existing
  `authenticated` WebSocket event now returns that socket's existing
  pseudonymous sender hash. It does not expose a Firebase UID or change message
  identity/order. Review confirmed the response contains no raw UID, email, or
  credential. This is the only Worker code change and is a functional
  dependency of the UI.
- Frontend asset URLs use `?v=20261202b` to avoid the previous stale-cache
  issue.
- Local chat and authorization regression tests: 47 pass. The previously
  skipped Miniflare/WebSocket integration test ran using the existing cached
  Wrangler/Miniflare installation: 1/1 pass; no staging resources were created.
- Local browser preview with an intercepted fixture WebSocket verified three
  rendered rows with one grouped continuation, hidden own-message reporting,
  accessible report action and success feedback, empty/valid/over-limit
  composer states, and a mobile composer aligned to the viewport bottom. The
  local homepage preview appeared after Admin's Picks with no report controls
  or composer. No ad requests were observed on the local `/chat/` preview.
- Production verification after deployment:
  - Foreground Chrome `/chat/` loaded the new UI after refresh, displayed
    `Đã kết nối`, existing production messages in grouped compact rows, the
    authenticated composer, emoji control, `0/300` counter, and disabled Send
    while empty. No large Report buttons appeared; overflow controls were
    present on other users' messages and absent on the authenticated user's
    grouped messages.
  - The production homepage rendered Live Chat directly below Admin's Picks,
    with a connected status, current messages, a `Tham gia chat` link, and no
    composer or moderation controls.
  - At a 390×844 mobile viewport, `/chat/` connected, showed the unauthenticated
    login prompt, had no horizontal overflow, and did not display `Chat chưa
    mở.`. The production `/chat/` browser request monitor recorded no matching
    advertising requests.
  - Production desktop `/chat/`, homepage preview, and mobile `/chat/`
    screenshots were captured during browser verification.
- Remaining verification limits: no message or report was submitted, so a new
  realtime send/broadcast and report submission were not exercised in
  production. Production already contained real messages, so its empty-feed
  state was not observed. Mobile verification used an unauthenticated viewport;
  physical virtual-keyboard behavior with an authenticated composer remains
  unverified. The local fixture tests cover those UI states without creating
  public messages or reports.

## Rollback

Set `CHAT_ENABLED=false` in the canonical Worker configuration and redeploy
`helium-cms`. The existing Durable Object namespace, R2 bucket, ledger binding,
and D1 authority must be preserved.

## Cost assumptions

Codex's documented monthly estimate assumes 30 days, remaining Workers Paid
allowances, 300-byte fan-out payload estimates, 20 ms/connection and
10/20/60 ms per-message duration estimates. Low and medium usage are estimated
at $0 incremental; the high-use model is $0.16 for Durable Object requests,
subject to included allowance consumption and actual account usage.

## Outstanding owner acceptance

- Confirm realtime send/broadcast and report submission during normal production
  use; no test message or report was created for release verification.
- Confirm CMS moderation with an authorized Global Admin session.
- Confirm automatic Team Leader avatar fallback when a real assigned leader exists.
- Recheck the empty-feed state only if production naturally has no messages.
- Verify the authenticated composer above the virtual keyboard on a physical
  mobile device.

## P0 chapter image upload regression — 2026-12-02

- Root cause: the `R2_PUBLIC_URL` Worker variable disappeared in deployment
  `42d64c43-3e7e-4900-9bae-d0b844c198c4` after the Phase C Wrangler config
  omitted it. Version `7b135ebf-3b5b-4e19-a237-849ca813f022` had the binding;
  versions `55441054-0c46-4088-a1d4-38d41d38639d` and active
  `7db8845f-a5fb-4ab6-aebc-bb9cce1e4384` do not. The `/upload` handler
  dereferences `env.R2_PUBLIC_URL.replace(...)` after `BUCKET.put`, producing
  the caught `TypeError` and generic HTTP 500. The write-before-validation
  order could leave an orphan R2 object.
- Reproduction: Wrangler tail at `2026-12-02 18:51:23` recorded a POST to
  `/upload` and `errorType: TypeError`. The browser returned
  `{"success":false,"error":"CMS operation failed","message":"CMS operation failed"}`.
  Existing Worker logging intentionally omits the exception message/stack; the
  pretty tail output did not include a request ID.
- Hotfix commit: `e7beccdf` on
  `hotfix/chapter-upload-r2-public-url`; PR #28.
- Files changed: `worker/source/wrangler.toml`,
  `worker/source/worker.js`, `admin/api/upload.js`, and
  `scripts/test-worker-authorization.mjs`.
- Local verification: Worker authorization suite 42/42 passed; Wrangler
  4.170.0 production config dry-run passed and retained `BUCKET`, `CHAT_ROOM`,
  chat vars, and the migration.
- Production release: the owner approved deployment on 2026-12-02. Wrangler
  4.170.0 deployed version
  `98e32e3e-867f-49de-98b3-3752790528ec`; Wrangler reports it serving 100% of
  `helium-cms` traffic. Production `/status` returned HTTP 200.
- Active version configuration was checked without exposing secret values:
  `R2_PUBLIC_URL` matches the host used by the live
  `https://heliumtg.com/assets/data/data.json` catalogue, and a production
  WebP image at that host returned HTTP 200. `BUCKET` remains bound to
  `helium-comic`; `CHAT_ROOM` and `CHAT_ENABLED=true` remain configured.
  `community-chat-v1` remains in the Wrangler config; the ledger Worker was
  not redeployed.
- The previous failed upload may have left an R2 object: the old handler
  performed `BUCKET.put` before the missing-URL dereference. Wrangler 4.170.0
  has get/put/delete commands but no object-list command; bucket info reported
  19,513 objects, which cannot identify objects under the test manga prefix.
  Do not delete objects without confirming their keys belong to the test manga.
- Owner's single production retest: Tail recorded `/upload` HTTP 200 in
  8,123 ms (Ray `a63c1383a8d305e6`), followed by `/new-chapter` HTTP 503 in
  30,312 ms (Ray `a63c13b7c93805e6`).
- Timeout diagnosis: the Tail log only records
  `route: /new-chapter, operation: request, outcome: timeout`. The common
  catch maps every `TimeoutError` to “Image storage timed out”; it does not
  log the `bounded()` operation label. The code has both GitHub response-body
  and R2 read/body/metadata/write/verification timeouts in this flow, so the
  exact timed-out operation cannot be determined from this request's logs.
- Partial state: the authoritative CMS `/mangas` response and the live
  production catalogue both still show `system-test-temporary` with zero
  published chapters. GitHub history has no new `data.json` commit. Thus no
  partial chapter catalogue update is visible. The `/upload` 200 confirms
  that its R2 write returned successfully, but Tail does not capture its
  response body/key.
- R2 state: bucket info returned 19,513 objects before and after the attempt;
  this aggregate cannot identify the uploaded source or any partial promotion.
  Wrangler has no object-list command, so no test-prefix object was deleted.
  Do not retry or remove R2 data until the exact uploaded key/URL and partial
  promotion state are established.
- The version-filtered POST Tail was stopped after capturing these requests.
  The test manga remains with zero published chapters. Upload URL reachability,
  exact timeout operation, object-level partial state, and cleanup remain
  pending. Disable the website chatbox only after upload verification, per the
  owner's separate request; no chatbox change has been deployed.
- The owner could not recover the upload response URL from Network and could
  not provide an R2 prefix listing. No retry was performed.
- Diagnostic follow-up commit `673c0598` adds only fixed `timeoutOperation`
  labels to timeout logs and passes the existing R2 timeout setting into both
  new-chapter promotion branches; production defaults remain 30 seconds.
  Worker authorization suite: 43/43 passed. Wrangler 4.170.0 dry-run passed.
- The owner approved this diagnostic release. Active version is now
  `60e65260-80fc-462d-b5b3-c4f5467749dc` at 100% traffic. `/status` returns
  HTTP 200; version details confirm the production R2 URL, `BUCKET` binding,
  `CHAT_ROOM`, and `CHAT_ENABLED=true` remain intact.
- The owner prepared `SYSTEM TEST - TEMPORARY`, Chap 1, with one selected
  `1_01.jpg` test image (0.21 MB). One `Upload Chapter` click was performed.
  The page remained at 0% / `Đang chuẩn bị...`, retained the selected image,
  and showed no success or error. Tail was attached after the click and saw
  only the scheduled Alarm, so it cannot establish whether the upload request
  was sent; no POST result or image URL was verified. Tail is stopped. Do not
  retry or clean up without fresh owner approval and a known object key. Leave
  chatbox changes pending until an actual upload and its public image URL are
  verified. A read-only production GET `/mangas` returned HTTP 200 and still
  showed an empty `chapters` array for `system-test-temporary`.
- Diagnostic follow-up (2026-12-02, no further Upload): `wrangler deployments status --name helium-cms`
  reconfirmed version
  `60e65260-80fc-462d-b5b3-c4f5467749dc` at 100%. Cloudflare Observability
  Events for the last hour showed 0 success, 0 error, and no events, so it
  did not expose a historical trace for the prior click. Wrangler Tail is
  live-only.
- R2 bucket info now reports 19,514 objects, versus the previous checkpoint's
  19,513. This aggregate increase is consistent with a new object but cannot
  attribute it to the test; no object key or URL is known. The upload code
  creates a random key under `system-test-temporary/chap1/`; Wrangler 4.170.0
  supports get/put/delete but has no object-list command. No object was read
  or deleted.
- A new Tail was armed with the POST method filter and version filter
  `60e65260-80fc-462d-b5b3-c4f5467749dc`; Cloudflare accepted it (HTTP 200)
  and its WebSocket returned pongs. It covers POSTs to both `/upload` and
  `/new-chapter` on that Worker version; no request has been sent to it yet.
  Any additional Upload requires fresh owner approval.
