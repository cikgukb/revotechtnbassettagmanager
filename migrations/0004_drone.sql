CREATE TABLE drones (
 id INTEGER PRIMARY KEY, zone_id INTEGER NOT NULL REFERENCES zones(id),
 name TEXT NOT NULL, model TEXT NOT NULL, camera TEXT NOT NULL, UNIQUE(zone_id,name)
);
CREATE TABLE drone_pilots (
 user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
);
CREATE TABLE drone_missions (
 id INTEGER PRIMARY KEY, zone_id INTEGER NOT NULL REFERENCES zones(id),
 team_id INTEGER NOT NULL REFERENCES teams(id), drone_id INTEGER NOT NULL REFERENCES drones(id),
 pilot TEXT NOT NULL, pilot_id INTEGER NOT NULL, area TEXT NOT NULL, flight_at TEXT NOT NULL,
 created_by INTEGER NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX missions_zone ON drone_missions(zone_id, team_id);
CREATE TABLE drone_mission_assets (
 mission_id INTEGER NOT NULL REFERENCES drone_missions(id), pole_id INTEGER NOT NULL REFERENCES poles(id) ON DELETE CASCADE,
 inspected INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(mission_id,pole_id)
);
CREATE INDEX mission_history ON drone_mission_assets(pole_id);
CREATE TABLE drone_media (
 id INTEGER PRIMARY KEY, mission_id INTEGER NOT NULL REFERENCES drone_missions(id),
 name TEXT NOT NULL, kind TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL,
 captured TEXT NOT NULL, lat REAL, lng REAL, night INTEGER NOT NULL, fingerprint TEXT NOT NULL,
 object_key TEXT NOT NULL UNIQUE, upload_id TEXT NOT NULL, ready INTEGER NOT NULL DEFAULT 0,
 uploader INTEGER NOT NULL, UNIQUE(mission_id,fingerprint)
);
CREATE TABLE drone_parts (
 media_id INTEGER NOT NULL REFERENCES drone_media(id), part INTEGER NOT NULL, etag TEXT NOT NULL,
 PRIMARY KEY(media_id,part)
);
CREATE TABLE drone_flight_tracks (
 mission_id INTEGER PRIMARY KEY REFERENCES drone_missions(id), points TEXT NOT NULL
);
CREATE TABLE drone_analysis_jobs (
 id INTEGER PRIMARY KEY, media_id INTEGER NOT NULL UNIQUE REFERENCES drone_media(id),
 state TEXT NOT NULL, progress INTEGER DEFAULT 0, version TEXT, error TEXT,
 attempts INTEGER DEFAULT 0, lease TEXT, updated TEXT NOT NULL, assessment TEXT
);
CREATE TABLE drone_findings (
 id INTEGER PRIMARY KEY, media_id INTEGER NOT NULL REFERENCES drone_media(id),
 pole_id INTEGER REFERENCES poles(id) ON DELETE SET NULL, category TEXT NOT NULL, severity TEXT NOT NULL,
 confidence REAL, box TEXT, seconds REAL DEFAULT 0, original TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending', reason TEXT, reviewer INTEGER, reviewed_at TEXT,
 defect_id INTEGER REFERENCES defects(id) ON DELETE SET NULL, created_by INTEGER
);
CREATE INDEX findings_media ON drone_findings(media_id);
