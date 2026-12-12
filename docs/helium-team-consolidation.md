# HeliumTG team consolidation

This release keeps the existing `heliumtg` ID. Current ownership and historical attribution are independent. Catalogue comics, chapter IDs, asset keys, user IDs and immutable reporting identifiers stay stable.

## Read-only baseline

Production website and CMS catalogues checked on December 12, 2026 both list 48 HeliumTG comics, 708 chapters and 20,680 declared image pages. The public team registry had six active entries.

| Team ID | Comics | Chapters | D1 view events | D1 saved-report team rows | D1 saved-report manga rows |
| --- | ---: | ---: | ---: | ---: | ---: |
| heliumtg | 48 | 708 | 177567 | 2 | 82 |
| testteam | 0 | 0 | 1 | 2 | 0 |
| testeam2 | 0 | 0 | 0 | 2 | 0 |
| te-t | 0 | 0 | 0 | 2 | 0 |
| te-t-thu | 0 | 0 | 0 | 2 | 0 |
| chapter-1 | 0 | 0 | 0 | 2 | 0 |

The production D1 authority query found zero rows with a current or pending team assignment. Report counts are entries in stored D1 snapshots. This baseline does not count legacy Firestore rows, Firebase custom claims, unreferenced R2 objects or external report exports. The release does not mutate those records.

## Approved rollout

1. Pause catalogue and staff edits during the cutover. Recheck the live CMS branch, the checked-in catalogue, D1 current/pending staff assignments and Firebase staff claims or mirrors. Save the exact Git catalogue and registry revisions and a protected backup of any identity records that would be touched. If an obsolete team has a leader, resolve that user's intended role with the owner using the existing authority workflow before registry removal. Never silently promote an obsolete team leader to control all HeliumTG comics.
2. Run `node scripts/prepare-team-consolidation.mjs <fresh-input-directory> <new-output-directory>`. The helper creates an inventory, output files and byte-for-byte copies of both inputs under `backup/`. It rejects unresolved ownership and has no network access. Run it twice on successive outputs and compare the resulting catalogue and registry. The reviewed baseline needs only the registry change. If ownership has changed since review, review both files and land them in the same catalogue commit.
3. Before release, retain the previous deployed Pages revision and Worker version. Record the approved D1 point-in-time recovery bookmark and protected backups for any separately approved identity changes. The registry migration requires no D1 SQL writes, Firestore writes or R2 deletions. Leave immutable events, aggregate keys, reports and exports in place. Old session attribution expires through the existing lifecycle.
4. After approval, roll out catalogue and Worker changes together. Verify the public profile and CMS selectors show only HeliumTG, every comic resolves to it, and `/new-team` cannot recreate a retired team. Compare comic/chapter counts, deep-compare all catalogue fields except the two ownership fields, and check sample existing image URLs and user interactions. Compare historical report hashes and aggregate counts against the baseline. The live view totals can increase through normal traffic.

## Rollback

Restore only the registry and any ownership fields changed during the release, using the backed-up inputs and matching each changed record against the migration output first. Keep intervening catalogue edits. Roll back the Worker and Pages to the compatible deployment pair. Reverse separately approved identity changes through the same authority workflow using the backup. Historical D1 events and reports, R2 images and user records need no rollback because this release leaves them untouched.

## CMS upload hotfix and verification

The December production hotfix is part of the checked-in CMS Worker source and `worker/source/wrangler.toml`. Keep the explicit HTTPS `R2_PUBLIC_URL` variable in that config. It is the same public host already used by the live catalogue. The GitHub owner, repository, branch and token remain Worker secrets. Use CMS regression tests when changing the config or publishing code, and do not print resolved secret values.

The Worker validates its public URL and R2 binding before invoking any of the four upload writes. Configuration failures return a JSON 503. Operation labels distinguish direct R2 uploads from publish promotion failures without including object keys, credentials or exception bodies. The direct PUT limit is 30 seconds. A timeout does not cancel an in-flight R2 PUT, so inspect the affected prefix before retrying or cleaning up. The CMS client preserves the Worker error text and status.

Run the automatic tests with `node --test scripts/test-worker-authorization.mjs scripts/test-cms-auth.mjs`. For isolated end-to-end testing, point `CMS_STAGE_MINIFLARE` to an installed Miniflare module and add `--test-name-pattern "isolated Miniflare"` to the Worker suite. The test uses an in-memory R2 bucket, locally signed fixture JWTs, and an in-memory GitHub Contents API stub. It verifies both registry versions, reads the uploaded PNG back through the staging public route, publishes it, and empties the bucket before disposing of local workerd. It does not depend on production credentials or deploy a remote Worker.

## Deployment and rollback order

1. After approval, pause CMS catalogue, team and staff edits. Refresh the catalogue and permission inventory and the rollback references. Verify there are no obsolete-team assignments and no ownership changes since the reviewed baseline.
2. Run `npx --yes wrangler@4.170.0 deploy --dry-run --name helium-cms --config worker/source/wrangler.toml` from the exact reviewed revision and verify the binding list. Use the same reviewed command without `--dry-run` and with `--keep-vars` for the approved CMS deployment. Deploy while the old registry is still live. The single-team guard activates once the registry contains only HeliumTG.
3. Squash merge the approved PR, wait for the Pages deployment, then check CMS access, a small upload on a designated test manga, the live team selectors, pagination, and report hashes before resuming edits. Keep the optional ledger Worker deployment in the Pages workflow disabled.
4. For a CMS failure, pause edits and run `npx --yes wrangler@4.170.0 rollback 60e65260-80fc-462d-b5b3-c4f5467749dc --name helium-cms` if that verified version is still the agreed rollback point. Revert the release commit on main and wait for Pages to republish the restored site and registry. Preserve changes made after release. The known-good Pages reference at review was `fc3c5a2045f9d14b17d608bf9fe128984ccacd0e`. No routine D1 restore or object deletion is needed.
