-- Additive migration for mlmlive-tasks. Never alter the task tables.
CREATE TABLE IF NOT EXISTS mon_days (
  day TEXT PRIMARY KEY, writes INTEGER NOT NULL DEFAULT 0,
  downloads INTEGER NOT NULL DEFAULT 0, removed INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mon_activity (
  day TEXT NOT NULL, kind TEXT NOT NULL, event TEXT NOT NULL, at INTEGER NOT NULL,
  actor TEXT NOT NULL, label TEXT NOT NULL, company TEXT NOT NULL,
  design TEXT NOT NULL, title TEXT NOT NULL, category TEXT NOT NULL,
  PRIMARY KEY(day,kind,event)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS mon_removed (
  event TEXT PRIMARY KEY, day TEXT NOT NULL, at INTEGER NOT NULL,
  label TEXT NOT NULL, suffix TEXT NOT NULL, cleanup INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mon_removed_date ON mon_removed(day,event);
CREATE TABLE IF NOT EXISTS mon_cache (
  name TEXT PRIMARY KEY, at INTEGER NOT NULL, data TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mon_orders (
  ref TEXT PRIMARY KEY, day TEXT NOT NULL, at INTEGER NOT NULL, company TEXT NOT NULL,
  plan TEXT NOT NULL, status TEXT NOT NULL, paise INTEGER NOT NULL, refreshed INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS mon_orders_date ON mon_orders(day,ref);
CREATE TABLE IF NOT EXISTS mon_resolved (event TEXT PRIMARY KEY, at INTEGER NOT NULL);
CREATE TRIGGER IF NOT EXISTS mon_count_event AFTER INSERT ON mon_activity BEGIN
  INSERT INTO mon_days(day,writes,downloads) VALUES(NEW.day,1,NEW.kind='download')
  ON CONFLICT(day) DO UPDATE SET writes=writes+1, downloads=downloads+excluded.downloads;
END;
CREATE TRIGGER IF NOT EXISTS mon_count_delete AFTER INSERT ON mon_removed BEGIN
  INSERT INTO mon_days(day,removed) VALUES(NEW.day,1)
  ON CONFLICT(day) DO UPDATE SET removed=removed+1;
END;
INSERT OR IGNORE INTO mon_cache(name,at,data) VALUES('start',unixepoch()*1000,'{}');
