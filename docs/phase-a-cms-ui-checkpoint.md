# Phase A — CMS UI UX checkpoint

## Completed
- Team Leader Manga Manager: team perspective selector removed; fixed team context with team name/avatar.
- Team Leader Dashboard: team filter removed; dashboard scope remains team-specific.
- Team create form: name required, description optional, avatar file upload, no active toggle.
- Team active toggle: existing-team edit only, with confirmation and explicit public/Leader behavior note.
- Existing team cards: manual avatar, or current Leader profile avatar fallback, or default fallback.
- Team Leader assignment UI: modal and email lookup; no manual UID entry.
- Public inactive team detail: not exposed.
- Team avatar upload: Admin-only, validated R2 upload, public key/URL returned for team registry save.
- Existing authorization remains server-enforced.

## Verification
- Phase A team/Authority/Worker suite: 56 tests passed.
- Team avatar upload test: Admin allowed, Team Leader denied.
- Team Leader scope and cross-team denial tests pass.
- Worker and frontend syntax checks pass.

## Not changed
- No Live Chat.
- No DevTools deterrent.
- No migration, Billing, Cron, D1, report or credential changes.

## Remaining approval
- Commit this branch.
- Deploy only CMS/frontend assets and CMS/Authority Worker changes after review.
