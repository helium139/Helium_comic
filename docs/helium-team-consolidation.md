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
