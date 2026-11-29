-- Lampu jalan sebagai aset tersendiri.
-- Lampu disimpan dalam jadual `poles` (jadual aset) dengan asset_kind = 'lampu', supaya tag QR, profil,
-- defect, stages, gambar, skop zon dan audit berfungsi sama seperti tiang. Lampu boleh dipautkan ke tiang
-- TNB yang menampungnya (host_pole_id), atau berdiri sendiri (tiang lampu PBT).

ALTER TABLE poles ADD COLUMN asset_kind TEXT NOT NULL DEFAULT 'tiang' CHECK (asset_kind IN ('tiang', 'lampu'));
ALTER TABLE poles ADD COLUMN lamp_type TEXT;
ALTER TABLE poles ADD COLUMN lamp_watt INTEGER;
ALTER TABLE poles ADD COLUMN owner TEXT;
ALTER TABLE poles ADD COLUMN account_no TEXT;
ALTER TABLE poles ADD COLUMN arm_type TEXT;
ALTER TABLE poles ADD COLUMN arm_length_m REAL;
ALTER TABLE poles ADD COLUMN feeder TEXT;
ALTER TABLE poles ADD COLUMN control_type TEXT;
ALTER TABLE poles ADD COLUMN host_pole_id INTEGER;
CREATE INDEX IF NOT EXISTS idx_poles_kind ON poles(zone_id, asset_kind, deleted_at);
CREATE INDEX IF NOT EXISTS idx_poles_host ON poles(host_pole_id);

-- Jenis tugasan baharu 'LAMPU'. SQLite tidak boleh ubah CHECK, jadi jadual defects dibina semula.
-- Tiada jadual lain yang merujuk defects dengan kunci asing, jadi DROP selamat.
PRAGMA defer_foreign_keys = on;

CREATE TABLE defects_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  pole_id INTEGER NOT NULL REFERENCES poles(id),
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  category TEXT NOT NULL,
  task_type TEXT NOT NULL CHECK (task_type IN ('T1', 'T2', 'RENTIS', 'CAT', 'LAMPU')),
  severity TEXT NOT NULL DEFAULT 'sederhana' CHECK (severity IN ('rendah', 'sederhana', 'tinggi')),
  description TEXT,
  status TEXT NOT NULL DEFAULT 'belum' CHECK (status IN ('belum', 'sedang', 'selesai', 'disahkan')),
  assigned_team_id INTEGER REFERENCES teams(id),
  reported_by INTEGER,
  reported_by_name TEXT,
  reported_at TEXT NOT NULL,
  started_by INTEGER,
  started_at TEXT,
  completed_by INTEGER,
  completed_by_name TEXT,
  completed_at TEXT,
  verified_by INTEGER,
  verified_by_name TEXT,
  verified_at TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0
);

INSERT INTO defects_new (id, ref, pole_id, zone_id, category, task_type, severity, description, status, assigned_team_id,
  reported_by, reported_by_name, reported_at, started_by, started_at, completed_by, completed_by_name, completed_at,
  verified_by, verified_by_name, verified_at, is_sample)
SELECT id, ref, pole_id, zone_id, category, task_type, severity, description, status, assigned_team_id,
  reported_by, reported_by_name, reported_at, started_by, started_at, completed_by, completed_by_name, completed_at,
  verified_by, verified_by_name, verified_at, is_sample
FROM defects;

DROP TABLE defects;
ALTER TABLE defects_new RENAME TO defects;
CREATE INDEX IF NOT EXISTS idx_defects_pole ON defects(pole_id);
CREATE INDEX IF NOT EXISTS idx_defects_zone ON defects(zone_id, status);

PRAGMA defer_foreign_keys = off;
