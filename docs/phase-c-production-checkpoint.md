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

## Live Chat UI/UX refinement — review pending

- Branch: `feat/live-chat-ui-polish`, based on latest `origin/main`.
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
  identity/order. This is the only Worker code change and is a functional
  dependency of the UI; there are no Durable Object, binding, migration,
  storage, D1, R2, or resource changes.
- Frontend asset URLs use `?v=20261202b` to avoid the previous stale-cache
  issue.
- Local chat regression tests: 6/6 pass. The Miniflare/WebSocket integration
  test is optional and was skipped because `HELIUM_WRANGLER_MODULES` is not
  configured in this worktree.
- Local browser preview with an intercepted fixture WebSocket verified three
  rendered rows with one grouped continuation, hidden own-message reporting,
  accessible report action and success feedback, empty/valid/over-limit
  composer states, and a mobile composer aligned to the viewport bottom. The
  local homepage preview appeared after Admin's Picks with no report controls
  or composer. No ad requests were observed on the local `/chat/` preview.
- Desktop (1280×800) and mobile (390×844) screenshots were captured from the
  local fixture preview only. This branch has not been deployed; production
  WebSocket/reporting, ad-network behavior, and post-deploy screenshots remain
  pending release approval and live verification. Do not request owner
  acceptance until those checks pass.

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

## Owner acceptance pending

- Reconfirm realtime homepage/dedicated-page propagation after the UI release.
- Confirm CMS moderation with an authorized Global Admin session.
- Confirm automatic Team Leader avatar fallback when a real assigned leader exists.
- Confirm ad-free network behavior in Chrome DevTools on `/chat/`.
