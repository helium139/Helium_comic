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

## Temporary frontend shutdown — 2026-12-02

- PR #29 merged as `b33ecfeeda174b11a8ad25a2c7d2a3e5a4306c2e`.
- Pages deployment run
  [46940796296](https://github.com/helium139/Helium_comic/actions/runs/46940796296)
  succeeded. No CMS or ledger Worker was deployed.
- The frontend `COMMUNITY_ENABLED` flag is `false`. The homepage preview and
  dedicated `/chat/` root are hidden. Cache-busted module URLs use
  `?v=20261202c`.
- Production browser checks after deployment confirmed the homepage and
  `/chat/` widgets are hidden and make no `/community/*` or CMS Worker
  requests. The Melting Chocolate reader loaded all 26 chapter images, has no
  chat root, and made no chat API requests.
- The CMS `/status` endpoint returned HTTP 200. Local chat, comments, and CMS
  upload/authorization regression tests passed 50/50. No Worker code, comment
  code, R2 binding, Durable Object binding, or migration was modified.
- The Worker-side `CHAT_ENABLED=true` gate is intentionally unchanged. The
  frontend no longer calls the chat API, but the API itself is not disabled
  for other direct clients.
- To re-enable the UI, set `COMMUNITY_ENABLED=true` and deploy Pages. Bump all
  community module/config query versions to a new value at the same time to
  invalidate cached disabled modules. No Worker redeploy is needed while
  `CHAT_ENABLED` remains true.
