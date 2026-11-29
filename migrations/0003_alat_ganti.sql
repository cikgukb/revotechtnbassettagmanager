-- Katalog alat ganti, stok dan permohonan bahan untuk defect (tiang dan lampu jalan).
-- Hanya jadual baharu: tiada perubahan pada jadual sedia ada.

-- Katalog ikut zon (setiap zon ada stor sendiri). Stok tidak boleh negatif: CHECK ini juga
-- menjadi pengawal atomik semasa permohonan diluluskan (batch dibatalkan jika stok tak cukup).
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  sku TEXT NOT NULL COLLATE NOCASE,
  name TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'unit',
  unit_price REAL NOT NULL DEFAULT 0 CHECK (unit_price >= 0),
  stock REAL NOT NULL DEFAULT 0 CHECK (stock >= 0),
  min_stock REAL NOT NULL DEFAULT 0 CHECK (min_stock >= 0),
  -- Senarai JSON kategori defect yang sesuai, cth. ["LAMPU_PADAM"]; untuk cadangan produk.
  categories TEXT NOT NULL DEFAULT '[]',
  supplier TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  is_sample INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (zone_id, sku)
);
CREATE INDEX IF NOT EXISTS idx_products_zone ON products(zone_id, active);

-- Permohonan bahan: dibuat dari defect oleh team yang mengerjakannya, diluluskan oleh admin lain.
CREATE TABLE IF NOT EXISTS material_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  defect_id INTEGER NOT NULL REFERENCES defects(id),
  pole_id INTEGER NOT NULL REFERENCES poles(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  qty REAL NOT NULL CHECK (qty > 0),
  -- Harga seunit dibekukan semasa kelulusan, supaya kos lama tidak berubah bila harga katalog berubah.
  unit_price REAL,
  status TEXT NOT NULL DEFAULT 'mohon' CHECK (status IN ('mohon', 'lulus', 'ditolak', 'batal')),
  note TEXT,
  requested_by INTEGER,
  requested_by_name TEXT,
  requested_at TEXT NOT NULL,
  decided_by INTEGER,
  decided_by_name TEXT,
  decided_at TEXT,
  decision_note TEXT,
  is_sample INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_mreq_zone ON material_requests(zone_id, status);
CREATE INDEX IF NOT EXISTS idx_mreq_defect ON material_requests(defect_id);
CREATE INDEX IF NOT EXISTS idx_mreq_pole ON material_requests(pole_id);

-- Lejar stok (append-only): terima (pembelian), keluar (permohonan lulus), laras (kiraan stok).
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  zone_id INTEGER NOT NULL REFERENCES zones(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  delta REAL NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('terima', 'keluar', 'laras')),
  request_id INTEGER,
  unit_price REAL,
  ref TEXT,
  note TEXT,
  actor_id INTEGER,
  actor_name TEXT,
  at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_moves_product ON stock_moves(product_id, at);
CREATE INDEX IF NOT EXISTS idx_moves_zone ON stock_moves(zone_id, at);
