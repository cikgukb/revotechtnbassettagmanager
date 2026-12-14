// Jenis & pemalar yang dikongsi antara Worker (API) dan SPA.
import type { PurchaseFileKind, PurchaseStatus } from './purchases';

export const ROLES = ['super_admin', 'admin', 'operator', 'viewer'] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  operator: 'Operator',
  viewer: 'Viewer',
};
export const ROLE_DESC: Record<Role, string> = {
  super_admin: 'Kawal pengguna, role, zon dan semua data',
  admin: 'Urus data zon sendiri, agih tugasan dan sahkan siap',
  operator: 'Kerja di site: daftar tiang, rondaan, senggaraan',
  viewer: 'Lihat sahaja: peta, dashboard, profil dan laporan',
};

// Status tiang (cache, dikira dari defect). Susunan = indeks dalam payload peta.
export const POLE_STATUS = ['baru', 'ok', 'defect', 'sedang', 'selesai'] as const;
export type PoleStatus = (typeof POLE_STATUS)[number];
export const POLE_STATUS_LABEL: Record<PoleStatus, string> = {
  baru: 'Belum dironda',
  ok: 'Baik',
  defect: 'Belum disenggara',
  sedang: 'Sedang disenggara',
  selesai: 'Selesai, tunggu pengesahan',
};
export const POLE_STATUS_COLOR: Record<PoleStatus, string> = {
  baru: '#94a3b8',
  ok: '#22c55e',
  defect: '#ef4444',
  sedang: '#f59e0b',
  selesai: '#3b82f6',
};
export const PROBLEM_STATUSES: PoleStatus[] = ['defect', 'sedang', 'selesai'];

export const DEFECT_STATUS = ['belum', 'sedang', 'selesai', 'disahkan'] as const;
export type DefectStatus = (typeof DEFECT_STATUS)[number];
export const DEFECT_STATUS_LABEL: Record<DefectStatus, string> = {
  belum: 'Belum disenggara',
  sedang: 'Sedang disenggara',
  selesai: 'Senggaraan selesai',
  disahkan: 'Disahkan',
};
export const DEFECT_STATUS_COLOR: Record<DefectStatus, string> = {
  belum: '#ef4444',
  sedang: '#f59e0b',
  selesai: '#3b82f6',
  disahkan: '#22c55e',
};

// ---- Jenis aset: tiang TNB dan lampu jalan. Susunan = indeks dalam payload peta. ----
export const ASSET_KINDS = ['tiang', 'lampu'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];
export const ASSET_KIND_LABEL: Record<AssetKind, string> = { tiang: 'Tiang', lampu: 'Lampu jalan' };
/** Kata nama ringkas untuk ayat, cth. "Daftar tiang" / "Daftar lampu". */
export const ASSET_NOUN: Record<AssetKind, string> = { tiang: 'tiang', lampu: 'lampu' };

export const TASK_TYPES = ['T1', 'T2', 'RENTIS', 'CAT', 'LAMPU'] as const;
export type TaskType = (typeof TASK_TYPES)[number];
export const TASK_TYPE_LABEL: Record<TaskType, string> = {
  T1: 'Senggaraan T1',
  T2: 'Senggaraan T2',
  RENTIS: 'Rentis',
  CAT: 'Cat Tiang',
  LAMPU: 'Lampu Jalan',
};

export const DEFECT_CATEGORIES = [
  'TIANG_REPUT',
  'TIANG_CONDONG',
  'TIANG_NOMBOR',
  'PENGALIR_MIDSPAN',
  'PENGALIR_KAWASAN',
  'IKLAN_HARAM',
  'LAMPU_PADAM',
  'LAMPU_SIANG',
  'LAMPU_LANTERN',
  'LAMPU_KABEL',
  'LAIN',
  'TIANG_PATAH',
  'SUHU',
] as const;
export type DefectCategory = (typeof DEFECT_CATEGORIES)[number];
export const DEFECT_CATEGORY_INFO: Record<DefectCategory, { label: string; task: TaskType; kinds: readonly AssetKind[] }> = {
  TIANG_PATAH: { label: 'Tiang: Patah', task: 'T1', kinds: ['tiang', 'lampu'] },
  SUHU: { label: 'Anomali suhu', task: 'T2', kinds: ['tiang', 'lampu'] },
  TIANG_REPUT: { label: 'Tiang: Reput/Retak', task: 'T1', kinds: ['tiang', 'lampu'] },
  TIANG_CONDONG: { label: 'Tiang: Condong', task: 'T1', kinds: ['tiang', 'lampu'] },
  TIANG_NOMBOR: { label: 'Tiang: Nombor Pudar', task: 'CAT', kinds: ['tiang'] },
  PENGALIR_MIDSPAN: { label: 'Pengalir: Mid-Span', task: 'T2', kinds: ['tiang'] },
  PENGALIR_KAWASAN: { label: 'Pengalir: Kawasan (pokok/semak)', task: 'RENTIS', kinds: ['tiang'] },
  IKLAN_HARAM: { label: 'Iklan Haram', task: 'T2', kinds: ['tiang', 'lampu'] },
  LAMPU_PADAM: { label: 'Lampu: Padam / Berkelip', task: 'LAMPU', kinds: ['lampu'] },
  LAMPU_SIANG: { label: 'Lampu: Menyala Siang', task: 'LAMPU', kinds: ['lampu'] },
  LAMPU_LANTERN: { label: 'Lampu: Lantern / Lengan Rosak', task: 'LAMPU', kinds: ['lampu'] },
  LAMPU_KABEL: { label: 'Lampu: Kabel / Pendawaian', task: 'LAMPU', kinds: ['lampu'] },
  LAIN: { label: 'Lain-lain', task: 'T2', kinds: ['tiang', 'lampu'] },
};
/** Kategori defect yang sah untuk satu jenis aset (susunan kekal). */
export const categoriesFor = (kind: AssetKind): DefectCategory[] => DEFECT_CATEGORIES.filter((c) => DEFECT_CATEGORY_INFO[c].kinds.includes(kind));
/** Jenis tugasan untuk defect: semua kerja pada lampu jalan masuk papan "Lampu Jalan". */
export const defectTask = (category: DefectCategory, kind: AssetKind): TaskType => (kind === 'lampu' ? 'LAMPU' : DEFECT_CATEGORY_INFO[category].task);
/** Defect yang menyebabkan lampu tidak menyala pada waktu malam (untuk kesan cahaya di peta). */
export const LAMP_OUT_CATEGORIES: DefectCategory[] = ['LAMPU_PADAM'];

export const SEVERITIES = ['rendah', 'sederhana', 'tinggi'] as const;
export type Severity = (typeof SEVERITIES)[number];
export const SEVERITY_LABEL: Record<Severity, string> = { rendah: 'Rendah', sederhana: 'Sederhana', tinggi: 'Tinggi' };

// Peristiwa dalam log kitar hayat.
export const STAGES = [
  'DAFTAR', 'RONDAAN', 'DEFECT', 'AGIH', 'SEDANG', 'SELESAI', 'DISAHKAN', 'DITOLAK', 'KEMASKINI',
  'BAHAN_MOHON', 'BAHAN_LULUS', 'BAHAN_TOLAK',
  'PART_MOHON', 'PART_LULUS', 'PART_DITOLAK', 'PART_DIBELI', 'PART_DITERIMA', 'PART_BATAL',
] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<Stage, string> = {
  DAFTAR: 'Aset didaftar & ditag',
  RONDAAN: 'Rondaan dibuat',
  DEFECT: 'Defect dilapor',
  AGIH: 'Tugasan diagih',
  SEDANG: 'Senggaraan dimulakan',
  SELESAI: 'Senggaraan selesai',
  DISAHKAN: 'Disahkan admin',
  DITOLAK: 'Ditolak, perlu dibaiki semula',
  KEMASKINI: 'Maklumat dikemas kini',
  BAHAN_MOHON: 'Bahan dimohon',
  BAHAN_LULUS: 'Bahan diluluskan & dikeluarkan',
  BAHAN_TOLAK: 'Permohonan bahan ditolak',
  PART_MOHON: 'Part dimohon',
  PART_LULUS: 'Pembelian part diluluskan',
  PART_DITOLAK: 'Pembelian part ditolak',
  PART_DIBELI: 'Part dibeli',
  PART_DITERIMA: 'Part diterima',
  PART_BATAL: 'Permohonan part dibatalkan',
};

// Enam langkah utama pada "stepper" profil tiang.
export const STEPS = ['Daftar / Tag', 'Rondaan', 'Defect dilapor', 'Sedang disenggara', 'Selesai', 'Disahkan'] as const;

export const PHOTO_KINDS = ['profil', 'rondaan', 'sebelum', 'selepas'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const PHOTO_KIND_LABEL: Record<PhotoKind, string> = {
  profil: 'Profil',
  rondaan: 'Rondaan',
  sebelum: 'Sebelum',
  selepas: 'Selepas',
};

export const POLE_TYPES = ['LV', 'LV + Lampu Jalan', 'Servis', '11kV', 'Stay'] as const;
export const POLE_MATERIALS = ['Konkrit', 'Spun', 'Kayu', 'Besi'] as const;

// ---- Atribut lampu jalan ----
export const LAMP_TYPES = ['LED', 'SON (Sodium)', 'Metal Halide', 'Merkuri', 'LED Solar'] as const;
export const LAMP_WATTS = [30, 40, 60, 70, 90, 120, 150, 250, 400] as const;
export const LAMP_OWNERS = ['PBT', 'TNB', 'JKR', 'LLM', 'Swasta'] as const;
export const LAMP_POST_TYPES = ['Pada tiang TNB', 'Tiang besi galvani', 'Tiang oktagon', 'Tiang konkrit', 'Tiang hiasan'] as const;
export const ARM_TYPES = ['Lengan tunggal', 'Lengan berkembar', 'Post-top (tanpa lengan)', 'Pada dinding'] as const;
export const CONTROL_TYPES = ['Photocell', 'Timer', 'Smart controller', 'Manual'] as const;

// ---- Kebenaran (digunakan oleh UI untuk sorok butang dan oleh API untuk kuat kuasa) ----
export const PERMS = {
  'pole.create': ['super_admin', 'admin', 'operator'],
  'pole.edit': ['super_admin', 'admin'],
  'pole.delete': ['super_admin', 'admin'],
  'rondaan.create': ['super_admin', 'admin', 'operator'],
  'defect.assign': ['super_admin', 'admin'],
  'defect.work': ['super_admin', 'admin', 'operator'],
  'defect.verify': ['super_admin', 'admin'],
  'photo.upload': ['super_admin', 'admin', 'operator'],
  'photo.delete': ['super_admin', 'admin'],
  'data.import': ['super_admin', 'admin'],
  'data.export': ['super_admin', 'admin', 'viewer'],
  'master.manage': ['super_admin', 'admin'],
  'user.manage': ['super_admin'],
  'audit.view': ['super_admin'],
  'sample.manage': ['super_admin'],
  // Alat ganti & stok
  'stock.request': ['super_admin', 'admin', 'operator'],
  'stock.approve': ['super_admin', 'admin'],
  'product.manage': ['super_admin', 'admin'],
  'part.manage': ['super_admin', 'admin'],
  'purchase.request': ['super_admin', 'admin', 'operator'],
  'purchase.approve': ['super_admin', 'admin'],
  'purchase.buy': ['super_admin', 'admin'],
  'purchase.receive': ['super_admin', 'admin', 'operator'],
} as const satisfies Record<string, readonly Role[]>;
export type Perm = keyof typeof PERMS;
export const can = (role: Role | undefined | null, perm: Perm): boolean =>
  !!role && (PERMS[perm] as readonly Role[]).includes(role);

// ---- Bentuk data API ----
export interface SessionUser {
  id: number;
  username: string;
  name: string;
  role: Role;
  zone_id: number | null;
  team_id: number | null;
  must_change_password: boolean;
}

export interface Zone { id: number; name: string }
export interface Team { id: number; zone_id: number; name: string }
export interface Substation {
  id: number; zone_id: number; name: string; code: string;
  functional_location: string | null; lat: number | null; lng: number | null;
}
export interface Meta { zones: Zone[]; teams: Team[]; substations: Substation[] }

/**
 * Baris padat untuk peta: [id, lat, lng, indeks status, no tiang/lampu, id pencawang, id tiang sebelum, id team,
 * indeks jenis aset (0 tiang, 1 lampu), lampu menyala (1/0; 0 untuk tiang), id tiang hos (lampu sahaja)]
 */
export type GeoRow = [number, number, number, number, string, number, number | null, number | null, number, number, number | null];

export interface PoleRow {
  id: number; tag_code: string; zone_id: number; substation_id: number; team_id: number | null;
  no_tiang_rondaan: string; no_tiang_lama: string | null; street: string | null;
  pole_type: string | null; material: string | null; height_m: number | null; install_year: number | null;
  lat: number; lng: number; prev_pole_id: number | null; status: PoleStatus;
  open_defects: number; total_defects: number; last_rondaan_at: string | null; photo_id: number | null;
  notes: string | null; created_by_name: string | null; created_at: string; updated_at: string;
  substation_name: string; substation_code: string; functional_location: string | null;
  zone_name: string; team_name: string | null;
  asset_kind: AssetKind;
  // lampu jalan (null untuk tiang)
  lamp_type: string | null; lamp_watt: number | null; owner: string | null; account_no: string | null;
  arm_type: string | null; arm_length_m: number | null; feeder: string | null; control_type: string | null;
  host_pole_id: number | null; host_pole_no: string | null;
  /** Lampu menyala (1/0). Hanya dalam senarai, bukan profil. */
  lit?: number;
}

/** Ringkasan lampu yang dipasang pada satu tiang (untuk profil tiang). */
export interface AttachedLamp { id: number; no_tiang_rondaan: string; status: PoleStatus; lamp_type: string | null; lamp_watt: number | null }

export interface DefectRow {
  id: number; pole_id: number; zone_id: number; category: DefectCategory; task_type: TaskType;
  severity: Severity; description: string | null; status: DefectStatus;
  assigned_team_id: number | null; team_name: string | null;
  reported_by_name: string | null; reported_at: string;
  started_at: string | null; completed_by: number | null; completed_by_name: string | null; completed_at: string | null;
  verified_by_name: string | null; verified_at: string | null;
  /** Bilangan permohonan part yang belum selesai (mohon / lulus / dibeli). */
  pending_parts: number;
  // medan gabungan untuk papan tugasan
  no_tiang_rondaan?: string; street?: string | null; substation_name?: string; pole_team_id?: number | null; asset_kind?: AssetKind;
}

export interface StageEvent {
  id: number; pole_id: number; defect_id: number | null; stage: Stage;
  actor_name: string | null; note: string | null; at: string;
  no_tiang_rondaan?: string;
}

export interface PhotoRow {
  id: number; pole_id: number; defect_id: number | null; stage_event_id: number | null;
  kind: PhotoKind; uploaded_by_name: string | null; created_at: string;
}

export interface PoleProfile {
  pole: PoleRow;
  defects: DefectRow[];
  events: StageEvent[];
  photos: PhotoRow[];
  /** Lampu jalan yang dipasang pada tiang ini (kosong untuk lampu). */
  lamps: AttachedLamp[];
  /** Permohonan bahan / alat ganti untuk defect aset ini. */
  materials: MaterialRequestRow[];
  purchases: PurchaseRow[];
}

// ---- Alat ganti & stok ----
export const REQUEST_STATUS = ['mohon', 'lulus', 'ditolak', 'batal'] as const;
export type RequestStatus = (typeof REQUEST_STATUS)[number];
export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = { mohon: 'Menunggu kelulusan', lulus: 'Diluluskan', ditolak: 'Ditolak', batal: 'Dibatalkan' };
export const REQUEST_STATUS_COLOR: Record<RequestStatus, string> = { mohon: '#f59e0b', lulus: '#22c55e', ditolak: '#ef4444', batal: '#94a3b8' };
export const PRODUCT_UNITS = ['unit', 'set', 'meter', 'liter', 'tin', 'pek', 'kg', 'roll'] as const;
export const MOVE_KIND_LABEL = { terima: 'Terima (pembelian)', keluar: 'Keluar (permohonan)', laras: 'Pelarasan' } as const;
export type MoveKind = keyof typeof MOVE_KIND_LABEL;

export interface ProductRow {
  id: number; zone_id: number; zone_name?: string; sku: string; name: string; unit: string; unit_price: number;
  stock: number; min_stock: number; categories: DefectCategory[]; supplier: string | null; active: number;
  /** Bilangan dalam permohonan yang menunggu kelulusan. */
  reserved: number;
}

export interface MaterialRequestRow {
  id: number; zone_id: number; defect_id: number; pole_id: number; product_id: number; qty: number; unit_price: number | null;
  status: RequestStatus; note: string | null; requested_by: number | null; requested_by_name: string | null; requested_at: string;
  decided_by_name: string | null; decided_at: string | null; decision_note: string | null;
  product_name: string; sku: string; unit: string; catalog_price: number; stock: number;
  category: DefectCategory; no_tiang_rondaan: string; asset_kind: AssetKind; assigned_team_id: number | null;
}

export interface StockMoveRow {
  id: number; product_id: number; delta: number; kind: MoveKind; request_id: number | null; unit_price: number | null;
  ref: string | null; note: string | null; actor_name: string | null; at: string; sku: string; product_name: string; unit: string;
}

// ---- Pembelian part ----
export interface PartRow {
  id: number; zone_id: number; code: string; name: string; unit: string; unit_price_sen: number;
  active: number; created_at: string; updated_at: string;
}

export interface PurchaseItem {
  id: number; purchase_id: number; part_id: number | null; part_code: string; part_name: string; unit: string;
  qty: number; unit_price_sen: number; line_total_sen: number;
}

export interface PurchaseFile {
  id: number; purchase_id: number; kind: PurchaseFileKind; content_type: string; size: number;
  filename: string | null; uploaded_by_name: string | null; created_at: string;
}

export interface PurchaseRow {
  id: number; defect_id: number; pole_id: number; zone_id: number; status: PurchaseStatus; note: string | null; total_sen: number;
  requested_by: number | null; requested_by_name: string | null; requested_at: string;
  decided_by_name: string | null; decided_at: string | null; decision_note: string | null;
  supplier: string | null; po_no: string | null; po_date: string | null; purchased_by_name: string | null; purchased_at: string | null;
  received_by_name: string | null; received_at: string | null; received_note: string | null;
  cancelled_by_name: string | null; cancelled_at: string | null; cancel_note: string | null;
  // medan gabungan
  no_tiang_rondaan: string; substation_name: string; zone_name: string; category: DefectCategory;
  defect_status: DefectStatus; assigned_team_id: number | null; team_name: string | null;
  items: PurchaseItem[]; files?: PurchaseFile[];
}

export interface PurchaseStats {
  by_status: { status: PurchaseStatus; n: number; total_sen: number }[];
  monthly: { month: string; total_sen: number; n: number }[];
  categories: { category: DefectCategory; total_sen: number; n: number }[];
  substations: { id: number; name: string; code: string; total_sen: number; n: number }[];
  top_parts: { part_code: string; part_name: string; unit: string; qty: number; total_sen: number }[];
}

export interface UserRow {
  id: number; username: string; name: string; role: Role;
  zone_id: number | null; team_id: number | null; zone_name: string | null; team_name: string | null;
  active: number; must_change_password: number; created_at: string; last_login_at: string | null;
}

export interface Stats {
  /** Tiang sahaja (lampu jalan dikira berasingan di `lamps`). */
  poles: Record<PoleStatus, number>;
  total_poles: number;
  lamps: {
    status: Record<PoleStatus, number>;
    total: number;
    /** Lampu yang tidak menyala (defect padam belum siap). */
    out: number;
    by_type: { lamp_type: string; n: number; watt: number }[];
    by_owner: { owner: string; n: number }[];
  };
  tasks: { task_type: TaskType; status: DefectStatus; n: number }[];
  categories: { category: DefectCategory; n: number; open: number }[];
  teams: { team_id: number | null; team_name: string; poles: number; dironda: number; open_defects: number; closed_defects: number }[];
  substations: { id: number; name: string; code: string; poles: number; problem: number; dironda: number }[];
  daily: { day: string; rondaan: number; siap: number }[];
  stock: { pending: number; low: number; cost_30d: number; products: number };
  recent: StageEvent[];
}
