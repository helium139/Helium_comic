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

- Confirm real authenticated sending and realtime homepage/dedicated-page propagation.
- Confirm CMS moderation with an authorized Global Admin session.
- Confirm automatic Team Leader avatar fallback when a real assigned leader exists.
- Confirm ad-free network behavior in Chrome DevTools on `/chat/`.
