-- Additive. Apply through the existing D1 release process after approval.
-- A roster entry grants no permissions and never changes Firebase claims.
CREATE TABLE IF NOT EXISTS cms_team_members (
    team_id TEXT NOT NULL,
    uid TEXT NOT NULL REFERENCES access_rows(uid),
    PRIMARY KEY (team_id, uid)
) WITHOUT ROWID;
