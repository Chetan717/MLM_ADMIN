-- Independent of tasks. Apply once to the existing mlmlive-tasks D1 database.
CREATE TABLE IF NOT EXISTS admin_activity (
  id INTEGER PRIMARY KEY,
  owner TEXT NOT NULL,
  actor TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_role TEXT NOT NULL,
  logged_at INTEGER NOT NULL,
  event_id TEXT NOT NULL,
  event TEXT NOT NULL,
  section TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  amount INTEGER NOT NULL DEFAULT 1,
  UNIQUE(owner,actor,event_id)
);
CREATE INDEX IF NOT EXISTS activity_feed ON admin_activity(owner,logged_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS activity_by_actor ON admin_activity(owner,actor,logged_at DESC,id DESC);
CREATE TABLE IF NOT EXISTS activity_people (
  owner TEXT NOT NULL, actor TEXT NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL,
  PRIMARY KEY (owner, actor)
) WITHOUT ROWID;
