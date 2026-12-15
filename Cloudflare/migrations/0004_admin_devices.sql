-- One current approval and presence record for each account/browser pair.
CREATE TABLE IF NOT EXISTS admin_devices (
 id INTEGER PRIMARY KEY,
 owner TEXT NOT NULL, actor TEXT NOT NULL, device TEXT NOT NULL,
 name TEXT NOT NULL, role TEXT NOT NULL, label TEXT NOT NULL,
 access TEXT NOT NULL DEFAULT 'pending' CHECK(access IN ('pending','allowed','denied')),
 requested INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1,
 uid TEXT, expires INTEGER, online INTEGER, seen INTEGER, offline INTEGER,
 UNIQUE(owner,actor,device)
);
CREATE INDEX IF NOT EXISTS admin_device_list ON admin_devices(owner,id DESC);
CREATE INDEX IF NOT EXISTS admin_device_access ON admin_devices(owner,access,id DESC);
