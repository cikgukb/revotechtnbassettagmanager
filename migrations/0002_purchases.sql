-- Pembelian part untuk defect: katalog part (ikut zon), permohonan, item dan lampiran.
-- Wang disimpan dalam sen (INTEGER) supaya tiada ralat pembundaran nombor perpuluhan.

CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  code TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'unit',
  unit_price_sen INTEGER NOT NULL CHECK (unit_price_sen >= 0),
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (zone_id, code)
);

-- Aliran: mohon -> lulus -> dibeli -> diterima; atau mohon -> ditolak; mohon/lulus -> batal.
CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  defect_id INTEGER NOT NULL REFERENCES defects(id),
  pole_id INTEGER NOT NULL REFERENCES poles(id),
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  status TEXT NOT NULL DEFAULT 'mohon' CHECK (status IN ('mohon', 'lulus', 'ditolak', 'dibeli', 'diterima', 'batal')),
  note TEXT,
  total_sen INTEGER NOT NULL DEFAULT 0,
  requested_by INTEGER,
  requested_by_name TEXT,
  requested_at TEXT NOT NULL,
  decided_by INTEGER,
  decided_by_name TEXT,
  decided_at TEXT,
  decision_note TEXT,
  supplier TEXT,
  po_no TEXT,
  po_date TEXT,
  purchased_by INTEGER,
  purchased_by_name TEXT,
  purchased_at TEXT,
  received_by INTEGER,
  received_by_name TEXT,
  received_at TEXT,
  received_note TEXT,
  cancelled_by_name TEXT,
  cancelled_at TEXT,
  cancel_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_purchases_defect ON purchases(defect_id, status);
CREATE INDEX IF NOT EXISTS idx_purchases_pole ON purchases(pole_id);
CREATE INDEX IF NOT EXISTS idx_purchases_zone ON purchases(zone_id, status);

-- Item disalin dari katalog semasa permohonan (harga & nama kekal walaupun katalog berubah kemudian).
CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  part_id INTEGER REFERENCES parts(id),
  part_code TEXT NOT NULL,
  part_name TEXT NOT NULL,
  unit TEXT NOT NULL,
  qty INTEGER NOT NULL CHECK (qty > 0),
  unit_price_sen INTEGER NOT NULL CHECK (unit_price_sen >= 0),
  line_total_sen INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);

-- Lampiran (sebut harga, PO, resit): gambar atau PDF dalam R2.
CREATE TABLE IF NOT EXISTS purchase_files (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  kind TEXT NOT NULL CHECK (kind IN ('sebut_harga', 'po', 'resit', 'lain')),
  r2_key TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  filename TEXT,
  uploaded_by INTEGER,
  uploaded_by_name TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_purchase_files_purchase ON purchase_files(purchase_id);
