// Pembelian part untuk defect: status, peralihan dan pembantu wang (dikongsi API + UI).
import { type DefectStatus, type SessionUser, type Stage, can } from './types';

export const PURCHASE_STATUS = ['mohon', 'lulus', 'dibeli', 'diterima', 'ditolak', 'batal'] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUS)[number];
export const PURCHASE_STATUS_LABEL: Record<PurchaseStatus, string> = {
  mohon: 'Menunggu kelulusan',
  lulus: 'Diluluskan',
  dibeli: 'Sudah dibeli',
  diterima: 'Part diterima',
  ditolak: 'Ditolak',
  batal: 'Dibatalkan',
};
export const PURCHASE_STATUS_COLOR: Record<PurchaseStatus, string> = {
  mohon: '#f59e0b',
  lulus: '#8b5cf6',
  dibeli: '#3b82f6',
  diterima: '#22c55e',
  ditolak: '#dc2626',
  batal: '#94a3b8',
};
/** Status yang masih "terbuka": defect belum boleh ditanda siap selagi ada permohonan begini. */
export const PURCHASE_PENDING: PurchaseStatus[] = ['mohon', 'lulus', 'dibeli'];
/** Status yang dikira sebagai kos sebenar (wang sudah dibelanjakan). */
export const PURCHASE_SPENT: PurchaseStatus[] = ['dibeli', 'diterima'];

/** Peralihan yang dibenarkan. Apa-apa selain ini ditolak (409). */
export const PURCHASE_ACTIONS = {
  approve: { from: ['mohon'], to: 'lulus', stage: 'PART_LULUS' },
  reject: { from: ['mohon'], to: 'ditolak', stage: 'PART_DITOLAK' },
  buy: { from: ['lulus'], to: 'dibeli', stage: 'PART_DIBELI' },
  receive: { from: ['dibeli'], to: 'diterima', stage: 'PART_DITERIMA' },
  cancel: { from: ['mohon', 'lulus'], to: 'batal', stage: 'PART_BATAL' },
} as const satisfies Record<string, { from: readonly PurchaseStatus[]; to: PurchaseStatus; stage: Stage }>;
export type PurchaseAction = keyof typeof PURCHASE_ACTIONS;

export function nextPurchaseStatus(current: PurchaseStatus, action: PurchaseAction): PurchaseStatus | null {
  const t = PURCHASE_ACTIONS[action];
  return (t.from as readonly PurchaseStatus[]).includes(current) ? t.to : null;
}

type Scope = { zone_id: number; assigned_team_id: number | null };
const inZone = (u: SessionUser, zoneId: number) => u.role === 'super_admin' || (u.zone_id !== null && u.zone_id === zoneId);
/** Sama seperti semakan defect: admin zon, atau operator team yang diagih. */
const onTeam = (u: SessionUser, d: Scope) =>
  inZone(u, d.zone_id) && (u.role === 'super_admin' || u.role === 'admin' || (u.role === 'operator' && u.team_id !== null && u.team_id === d.assigned_team_id));

/** Bolehkah pengguna mohon part untuk defect ini? */
export const canRequestPart = (u: SessionUser | null | undefined, d: Scope & { status: DefectStatus }) =>
  !!u && can(u.role, 'purchase.request') && onTeam(u, d) && (d.status === 'belum' || d.status === 'sedang');

/** Kebenaran setiap tindakan atas satu permohonan. Pelayan kuat kuasa; UI guna untuk sorok butang. */
export function purchasePerms(u: SessionUser, p: Scope & { requested_by: number | null; status: PurchaseStatus }) {
  const zone = inZone(u, p.zone_id);
  const team = onTeam(u, p);
  const approver = can(u.role, 'purchase.approve') && zone;
  return {
    // Pengasingan tugas: pemohon tidak boleh lulus permohonan sendiri (kecuali Super Admin).
    approve: approver && (u.role === 'super_admin' || p.requested_by !== u.id),
    buy: can(u.role, 'purchase.buy') && zone,
    receive: can(u.role, 'purchase.receive') && team,
    // Admin boleh batal semasa mohon/lulus; pemohon hanya semasa masih menunggu kelulusan.
    cancel: approver || (can(u.role, 'purchase.request') && p.requested_by === u.id && p.status === 'mohon'),
    upload: (can(u.role, 'purchase.request') && team) || (can(u.role, 'purchase.buy') && zone),
  };
}

export const PURCHASE_FILE_KINDS = ['sebut_harga', 'po', 'resit', 'lain'] as const;
export type PurchaseFileKind = (typeof PURCHASE_FILE_KINDS)[number];
export const PURCHASE_FILE_KIND_LABEL: Record<PurchaseFileKind, string> = {
  sebut_harga: 'Sebut harga',
  po: 'Pesanan belian (PO)',
  resit: 'Resit / invois',
  lain: 'Lain-lain',
};

export const PART_UNITS = ['unit', 'set', 'meter', 'batang', 'liter', 'kg', 'kotak'] as const;

/** Nombor rujukan yang mudah dibaca, cth. PB-00042. */
export const purchaseNo = (id: number) => `PB-${String(id).padStart(5, '0')}`;

/** Jumlah baris dalam sen. Kuantiti integer x harga sen = integer, tiada pembundaran. */
export const lineTotal = (qty: number, unitPriceSen: number) => qty * unitPriceSen;

/** Tukar teks RM ("12.5", "1,234.50") kepada sen. Pulangkan null jika tidak sah. */
export function parseRM(text: string): number | null {
  const s = text.replace(/[,\s]/g, '').replace(/^RM/i, '');
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [whole, frac = ''] = s.split('.');
  const sen = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return Number.isSafeInteger(sen) ? sen : null;
}

const rm = new Intl.NumberFormat('ms-MY', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fmtRM = (sen: number) => `RM ${rm.format(sen / 100)}`;
/** Nilai RM tanpa simbol, untuk CSV (cth. 1234.50). */
export const senToPlain = (sen: number) => (sen / 100).toFixed(2);
