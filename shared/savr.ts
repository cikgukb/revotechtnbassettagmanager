// Format lajur "SENARAI TIANG SAVR" (tiang) dan "SENARAI LAMPU JALAN" (lampu) untuk import & eksport CSV/Excel.
import { type AssetKind, type DefectCategory, categoriesFor } from './types';

export interface ImportRowInput {
  pencawang: string;
  kod: string;
  functional_location?: string | null;
  team?: string | null;
  no_rondaan: string;
  no_lama?: string | null;
  street?: string | null;
  pole_type?: string | null;
  material?: string | null;
  height_m?: number | null;
  install_year?: number | null;
  lat: number;
  lng: number;
  rondaan_at?: string | null;
  defects: DefectCategory[];
  // lampu jalan sahaja
  host_no?: string | null;
  feeder?: string | null;
  lamp_type?: string | null;
  lamp_watt?: number | null;
  owner?: string | null;
  account_no?: string | null;
  arm_type?: string | null;
  arm_length_m?: number | null;
  control_type?: string | null;
}

type TextKey =
  | 'pencawang' | 'kod' | 'functional_location' | 'team' | 'no_rondaan' | 'no_lama' | 'street' | 'pole_type' | 'material'
  | 'host_no' | 'feeder' | 'lamp_type' | 'owner' | 'account_no' | 'arm_type' | 'control_type';

type Column = { key: string; header: string; aliases?: string[] };
const DATE_COL: Column = { key: 'rondaan_at', header: 'DATE / TIME', aliases: ['DATE/TIME', 'TARIKH', 'DATE TIME', 'TARIKH RONDAAN'] };
const GEO_COLS: Column[] = [
  { key: 'lat', header: 'LATITUDE', aliases: ['LAT'] },
  { key: 'lng', header: 'LONGITUDE', aliases: ['LONG', 'LNG', 'LON'] },
  { key: 'latlng', header: 'LOKASI', aliases: ['LATLONG', 'LAT LONG', 'GPS', 'KOORDINAT', 'LOCATION'] },
];

export const SAVR_COLUMNS: Column[] = [
  { key: 'pencawang', header: 'NAMA PENCAWANG', aliases: ['PENCAWANG', 'NAMA PE'] },
  { key: 'mainhead', header: 'MAINHEAD' },
  { key: 'team', header: 'TEAM', aliases: ['PASUKAN'] },
  { key: 'functional_location', header: 'FUNCTIONAL LOCATION', aliases: ['FUNC LOC', 'FLOC'] },
  { key: 'kod', header: 'KOD PENCAWANG', aliases: ['KOD PE', 'KOD'] },
  { key: 'no_rondaan', header: 'No Tiang RONDAAN', aliases: ['NO TIANG', 'NO TIANG BARU'] },
  { key: 'no_lama', header: 'No Tiang LAMA' },
  DATE_COL,
  { key: 'street', header: 'NAMA JALAN', aliases: ['JALAN'] },
  { key: 'pole_type', header: 'JENIS TIANG', aliases: ['JENIS'] },
  { key: 'material', header: 'BAHAN' },
  { key: 'height_m', header: 'TINGGI (m)', aliases: ['TINGGI'] },
  { key: 'install_year', header: 'TAHUN PASANG', aliases: ['TAHUN'] },
  ...GEO_COLS,
];

/** Lajur senarai lampu jalan. Pencawang = sumber bekalan; No TIANG HOS memautkan lampu ke tiang TNB (pilihan). */
export const LAMP_COLUMNS: Column[] = [
  { key: 'pencawang', header: 'NAMA PENCAWANG', aliases: ['PENCAWANG', 'NAMA PE', 'SUMBER BEKALAN'] },
  { key: 'mainhead', header: 'MAINHEAD' },
  { key: 'team', header: 'TEAM', aliases: ['PASUKAN'] },
  { key: 'functional_location', header: 'FUNCTIONAL LOCATION', aliases: ['FUNC LOC', 'FLOC'] },
  { key: 'kod', header: 'KOD PENCAWANG', aliases: ['KOD PE', 'KOD'] },
  { key: 'feeder', header: 'FEEDER PILLAR', aliases: ['FEEDER', 'FP', 'PILLAR'] },
  { key: 'no_rondaan', header: 'No LAMPU', aliases: ['NO LAMPU JALAN', 'NO LJ', 'NO TIANG LAMPU'] },
  { key: 'host_no', header: 'No TIANG HOS', aliases: ['TIANG HOS', 'NO TIANG', 'NO TIANG RONDAAN'] },
  DATE_COL,
  { key: 'street', header: 'NAMA JALAN', aliases: ['JALAN'] },
  { key: 'pole_type', header: 'JENIS TIANG LAMPU', aliases: ['JENIS TIANG'] },
  { key: 'lamp_type', header: 'JENIS LAMPU', aliases: ['JENIS LAMPU JALAN', 'LAMPU'] },
  { key: 'lamp_watt', header: 'WATT', aliases: ['KUASA', 'KUASA W', 'WATT W'] },
  { key: 'owner', header: 'PEMILIK', aliases: ['OWNER'] },
  { key: 'account_no', header: 'NO AKAUN', aliases: ['NO AKAUN TNB', 'NO METER', 'AKAUN'] },
  { key: 'arm_type', header: 'JENIS LENGAN', aliases: ['LENGAN'] },
  { key: 'arm_length_m', header: 'PANJANG LENGAN (m)', aliases: ['PANJANG LENGAN'] },
  { key: 'height_m', header: 'TINGGI (m)', aliases: ['TINGGI', 'TINGGI PEMASANGAN'] },
  { key: 'control_type', header: 'KAWALAN', aliases: ['KAWALAN LAMPU', 'PHOTOCELL'] },
  { key: 'install_year', header: 'TAHUN PASANG', aliases: ['TAHUN'] },
  ...GEO_COLS,
];

export const columnsFor = (kind: AssetKind) => (kind === 'lampu' ? LAMP_COLUMNS : SAVR_COLUMNS);

export const DEFECT_COLUMNS: Record<DefectCategory, string> = {
  TIANG_REPUT: 'TIANG - Reput/Retak',
  TIANG_CONDONG: 'TIANG - Condong',
  TIANG_NOMBOR: 'TIANG - Nombor Pudar',
  PENGALIR_MIDSPAN: 'PENGALIR - Mid-Span',
  PENGALIR_KAWASAN: 'PENGALIR - Kawasan',
  IKLAN_HARAM: 'IKLAN HARAM',
  LAMPU_PADAM: 'LAMPU - Padam/Berkelip',
  LAMPU_SIANG: 'LAMPU - Menyala Siang',
  LAMPU_LANTERN: 'LAMPU - Lantern/Lengan Rosak',
  LAMPU_KABEL: 'LAMPU - Kabel/Pendawaian',
  LAIN: 'LAIN-LAIN',
  TIANG_PATAH: 'TIANG - Patah',
  SUHU: 'Anomali Suhu',
};
/** Tajuk lajur defect untuk satu jenis aset, ikut susunan kategori. */
export const defectHeadersFor = (kind: AssetKind) => categoriesFor(kind).map((c) => DEFECT_COLUMNS[c]);

/** Samakan tajuk lajur: huruf besar, buang simbol, satu ruang. */
export const normHeader = (h: string) => String(h ?? '').toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();

function headerMap(cols: Column[]) {
  const m = new Map<string, string>();
  for (const col of cols) {
    m.set(normHeader(col.header), col.key);
    for (const a of col.aliases ?? []) if (!m.has(normHeader(a))) m.set(normHeader(a), col.key);
  }
  return m;
}
const HEADER_TO_KEY: Record<AssetKind, Map<string, string>> = { tiang: headerMap(SAVR_COLUMNS), lampu: headerMap(LAMP_COLUMNS) };
const DEFECT_HEADER_TO_CAT: Record<AssetKind, Map<string, DefectCategory>> = { tiang: new Map(), lampu: new Map() };
for (const kind of ['tiang', 'lampu'] as const) {
  for (const cat of categoriesFor(kind)) DEFECT_HEADER_TO_CAT[kind].set(normHeader(DEFECT_COLUMNS[cat]), cat);
}

const str = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
};
const num = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const s = str(v);
  if (s === null) return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};

/** Terima "29/12/2023, 04:46:42 pm", "29/12/2023 16:46", ISO, atau objek Date; anggap waktu Malaysia (UTC+8). */
export function parseSavrDate(v: unknown): string | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString();
  const s = str(v);
  if (!s) return null;
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:[,\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([ap]m)?)?$/i);
  if (m) {
    let h = Number(m[4] ?? 0);
    const ap = m[7]?.toLowerCase();
    if (ap === 'pm' && h < 12) h += 12;
    if (ap === 'am' && h === 12) h = 0;
    const utc = Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]), h - 8, Number(m[5] ?? 0), Number(m[6] ?? 0));
    return Number.isNaN(utc) ? null : new Date(utc).toISOString();
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/**
 * Tukar satu baris mentah (tajuk lajur -> nilai) kepada bentuk import.
 * Pulangkan `error` jika medan wajib tiada, supaya pengguna nampak baris mana yang bermasalah.
 */
export function mapSavrRow(raw: Record<string, unknown>, kind: AssetKind = 'tiang'): { row?: ImportRowInput; error?: string } {
  const out: Record<string, unknown> = {};
  const defects: DefectCategory[] = [];
  const keys = HEADER_TO_KEY[kind];
  const cats = DEFECT_HEADER_TO_CAT[kind];
  for (const [header, value] of Object.entries(raw)) {
    const h = normHeader(header);
    const key = keys.get(h);
    if (key) {
      // Tajuk utama didahulukan; alias tidak menimpa nilai yang sudah ada.
      if (out[key] === undefined || str(out[key]) === null) out[key] = value;
      continue;
    }
    const cat = cats.get(h) ?? [...cats.entries()].find(([k]) => h.startsWith(k))?.[1];
    if (cat) {
      const n = num(value);
      if (n !== null && n > 0 && !defects.includes(cat)) defects.push(cat);
    }
  }
  let lat = num(out.lat);
  let lng = num(out.lng);
  if ((lat === null || lng === null) && str(out.latlng)) {
    const parts = String(out.latlng).split(/[,;\s]+/).filter(Boolean).map(Number);
    if (parts.length >= 2 && parts.every(Number.isFinite)) [lat, lng] = parts;
  }
  const text = (k: TextKey) => str(out[k]);
  const pencawang = text('pencawang');
  const kod = text('kod');
  const noRondaan = text('no_rondaan');
  if (!pencawang) return { error: 'NAMA PENCAWANG kosong' };
  if (!kod) return { error: 'KOD PENCAWANG kosong' };
  if (!noRondaan) return { error: kind === 'lampu' ? 'No LAMPU kosong' : 'No Tiang RONDAAN kosong' };
  if (lat === null || lng === null) return { error: 'Koordinat (LATITUDE / LONGITUDE) tiada' };
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return { error: 'Koordinat di luar julat' };
  const year = num(out.install_year);
  const watt = num(out.lamp_watt);
  const lampFields: Partial<ImportRowInput> =
    kind === 'lampu'
      ? {
          host_no: text('host_no'),
          feeder: text('feeder'),
          lamp_type: text('lamp_type'),
          lamp_watt: watt === null ? null : Math.round(watt),
          owner: text('owner'),
          account_no: text('account_no'),
          arm_type: text('arm_type'),
          arm_length_m: num(out.arm_length_m),
          control_type: text('control_type'),
        }
      : {};
  return {
    row: {
      pencawang,
      kod,
      functional_location: text('functional_location'),
      team: text('team'),
      no_rondaan: noRondaan,
      no_lama: text('no_lama'),
      street: text('street'),
      pole_type: text('pole_type'),
      material: text('material'),
      height_m: num(out.height_m),
      install_year: year === null ? null : Math.round(year),
      lat,
      lng,
      rondaan_at: parseSavrDate(out.rondaan_at),
      defects,
      ...lampFields,
    },
  };
}

/** Sel CSV yang selamat: petik bila perlu, dan neutralkan formula (=, +, -, @) supaya Excel tak jalankannya. */
export function csvCell(v: unknown): string {
  if (v === null || v === undefined) return '';
  let s = String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export const toCsv = (rows: unknown[][]): string => rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
