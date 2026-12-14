// Penjana data contoh: tiang diletak sepanjang jalan sebenar Seksyen 25, Shah Alam
// (geometri jalan dari OpenStreetMap). Semua nama pencawang, nombor tiang dan defect adalah REKAAN.
import streetData from './sample-streets.json';
import type { DefectCategory, DefectStatus, Severity } from './types';

export interface SampleGroup { name: string; code: string; fl: string; lat: number; lng: number; team: string }
interface Street { n: string; g: number; p: [number, number][] }

const data = streetData as unknown as { source: string; groups: SampleGroup[]; streets: Street[] };

export const SAMPLE_ZONE = 'SHAH ALAM';
export const SAMPLE_TEAMS = ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'];

/** Katalog part contoh untuk demo pembelian. Harga ialah rekaan, bukan harga pasaran sebenar. */
export const SAMPLE_PARTS: { code: string; name: string; unit: string; price_sen: number }[] = [
  { code: 'TNG-SPUN-9', name: 'Tiang spun konkrit 9m', unit: 'batang', price_sen: 85000 },
  { code: 'TNG-KONK-7.5', name: 'Tiang konkrit 7.5m', unit: 'batang', price_sen: 62000 },
  { code: 'ABC-3X95', name: 'Kabel ABC 3x95mm + 70mm', unit: 'meter', price_sen: 2850 },
  { code: 'ABC-4X16', name: 'Kabel servis ABC 4x16mm', unit: 'meter', price_sen: 680 },
  { code: 'CLAMP-SUSP', name: 'Suspension clamp ABC', unit: 'unit', price_sen: 3500 },
  { code: 'CLAMP-DEAD', name: 'Dead-end clamp ABC', unit: 'unit', price_sen: 4200 },
  { code: 'CONN-PIERCE', name: 'Piercing connector', unit: 'unit', price_sen: 1850 },
  { code: 'STAY-SET', name: 'Set stay lengkap', unit: 'set', price_sen: 18000 },
  { code: 'CAT-PUTIH', name: 'Cat tiang putih', unit: 'liter', price_sen: 3200 },
  { code: 'LBL-NOMBOR', name: 'Label nombor tiang', unit: 'set', price_sen: 1200 },
];
export const SAMPLE_GROUPS: SampleGroup[] = data.groups;
export const SAMPLE_SOURCE = data.source;

export interface SampleDefect { category: DefectCategory; severity: Severity; status: DefectStatus; reportedAt: string; startedAt?: string; completedAt?: string; verifiedAt?: string }
export interface SamplePole {
  no: string; lama: string | null; street: string; lat: number; lng: number;
  /** indeks tiang sebelum dalam senarai yang sama (untuk lukis pengalir), atau -1 */
  prev: number;
  type: string; material: string; height: number; year: number;
  createdAt: string; rondaanAt: string | null; defects: SampleDefect[];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const M_PER_DEG = 111320;
const SPACING_M = 36;
const SIDE_OFFSET_M = 3.2;

/** Titik setiap `spacing` meter sepanjang garisan jalan, dianjak ke tepi jalan (`side` 1 = kanan, -1 = kiri). */
function walk(line: [number, number][], side = 1, spacing = SPACING_M, start = 14): [number, number][] {
  const k = Math.cos((line[0][1] * Math.PI) / 180);
  const out: [number, number][] = [];
  let next = start;
  let travelled = 0;
  for (let i = 1; i < line.length; i++) {
    const ax = line[i - 1][0] * M_PER_DEG * k, ay = line[i - 1][1] * M_PER_DEG;
    const bx = line[i][0] * M_PER_DEG * k, by = line[i][1] * M_PER_DEG;
    const seg = Math.hypot(bx - ax, by - ay);
    if (seg === 0) continue;
    const ux = (bx - ax) / seg, uy = (by - ay) / seg;
    while (next <= travelled + seg) {
      const d = next - travelled;
      const x = ax + ux * d + uy * SIDE_OFFSET_M * side;
      const y = ay + uy * d - ux * SIDE_OFFSET_M * side;
      out.push([+(x / (M_PER_DEG * k)).toFixed(7), +(y / M_PER_DEG).toFixed(7)]);
      next += spacing;
    }
    travelled += seg;
  }
  return out;
}

const CATS: [DefectCategory, number][] = [
  ['TIANG_NOMBOR', 0.28], ['PENGALIR_KAWASAN', 0.24], ['TIANG_CONDONG', 0.15], ['TIANG_REPUT', 0.11], ['PENGALIR_MIDSPAN', 0.11], ['IKLAN_HARAM', 0.11],
];
const STATUSES: [DefectStatus, number][] = [['belum', 0.5], ['sedang', 0.14], ['selesai', 0.14], ['disahkan', 0.22]];
function pick<T>(rnd: () => number, table: [T, number][]): T {
  let r = rnd();
  for (const [v, w] of table) {
    if (r < w) return v;
    r -= w;
  }
  return table[table.length - 1][0];
}

// Peratus tiang yang sudah dironda bagi setiap pencawang: menunjukkan kemajuan kerja yang berbeza.
const PROGRESS = [1, 1, 1, 0.95, 1, 0.7, 0.4, 0.12];

/**
 * Jana tiang untuk satu pencawang contoh. Deterministik: indeks kumpulan yang sama memberi tiang yang sama.
 * `nowMs` hanya menentukan tarikh, supaya data sentiasa nampak baru.
 */
export function samplePoles(group: number, nowMs: number): SamplePole[] {
  const rnd = mulberry32(7919 + group * 104729);
  const g = SAMPLE_GROUPS[group];
  const lines = data.streets.filter((s) => s.g === group);
  const prefix = g.code.replace(/[^A-Z]/g, '').slice(0, 3);
  const out: SamplePole[] = [];
  const progress = PROGRESS[group] ?? 1;
  // Rondaan kumpulan ini bermula beberapa hari lepas, 9 pagi waktu Malaysia, satu tiang setiap ~2 minit.
  const dayStart = Math.floor((nowMs + 8 * 3600_000) / 86400_000) * 86400_000 - 8 * 3600_000;
  let clock = dayStart - (16 - group * 2) * 86400_000 + 9 * 3600_000;
  let oldNo = 1;
  let n = 0;

  lines.forEach((line, li) => {
    const pts = walk(line.p);
    let svc = 0;
    let sub = 0;
    pts.forEach((pt, pi) => {
      const service = pi > 0 && rnd() < 0.14;
      let no: string;
      if (pi === 0) no = `N ${li + 1}`;
      else if (service) no = `N ${li + 1}/S${++svc}`;
      else no = `N ${li + 1}/${++sub}`;
      const inspected = n / Math.max(1, countPoles(lines)) < progress;
      let rondaanAt: string | null = null;
      if (inspected) {
        clock += 90_000 + Math.floor(rnd() * 90_000);
        // Lepas 5 petang, sambung esok pagi.
        const local = new Date(clock + 8 * 3600_000);
        if (local.getUTCHours() >= 17) clock += (24 - local.getUTCHours() + 9) * 3600_000 - local.getUTCMinutes() * 60_000;
        if (clock > nowMs - 600_000) clock = nowMs - 600_000 - Math.floor(rnd() * 3600_000);
        rondaanAt = new Date(clock).toISOString();
      }
      const defects: SampleDefect[] = [];
      if (rondaanAt && rnd() < 0.17) {
        const count = rnd() < 0.15 ? 2 : 1;
        const used = new Set<DefectCategory>();
        for (let d = 0; d < count; d++) {
          const category = pick(rnd, CATS);
          if (used.has(category)) continue;
          used.add(category);
          const status = pick(rnd, STATUSES);
          const sev: Severity = category === 'TIANG_REPUT' || category === 'TIANG_CONDONG' ? (rnd() < 0.6 ? 'tinggi' : 'sederhana') : rnd() < 0.5 ? 'sederhana' : 'rendah';
          const t0 = Date.parse(rondaanAt);
          const cap = (ms: number) => new Date(Math.min(ms, nowMs - 60_000)).toISOString();
          const def: SampleDefect = { category, severity: sev, status, reportedAt: rondaanAt };
          if (status !== 'belum') def.startedAt = cap(t0 + (1 + rnd() * 2) * 86400_000);
          if (status === 'selesai' || status === 'disahkan') def.completedAt = cap(Date.parse(def.startedAt!) + (2 + rnd() * 6) * 3600_000);
          if (status === 'disahkan') def.verifiedAt = cap(Date.parse(def.completedAt!) + (4 + rnd() * 20) * 3600_000);
          defects.push(def);
        }
      }
      const created = rondaanAt ? Date.parse(rondaanAt) - 60_000 : dayStart - 20 * 86400_000 + n * 60_000;
      out.push({
        no,
        lama: service ? 'SERVICE' : `${prefix}${1 + (li % 9)}${'AB'[li % 2]} ${oldNo++}`,
        street: line.n,
        lng: pt[0],
        lat: pt[1],
        prev: pi > 0 ? out.length - 1 : -1,
        type: service ? 'Servis' : rnd() < 0.3 ? 'LV + Lampu Jalan' : 'LV',
        material: rnd() < 0.72 ? 'Konkrit' : rnd() < 0.7 ? 'Spun' : 'Kayu',
        height: service ? 7.5 : rnd() < 0.8 ? 9 : 10,
        year: 1992 + Math.floor(rnd() * 28),
        createdAt: new Date(created).toISOString(),
        rondaanAt,
        defects,
      });
      n++;
    });
  });
  return out;
}

const countCache = new Map<Street[], number>();
function countPoles(lines: Street[]): number {
  let c = countCache.get(lines);
  if (c === undefined) {
    c = lines.reduce((s, l) => s + walk(l.p).length, 0);
    countCache.set(lines, c);
  }
  return c;
}

// ---------------------------------------------------------------------------------------------
// Lampu jalan contoh: lampu pada tiang TNB jenis "LV + Lampu Jalan", ditambah tiang lampu PBT
// berdiri sendiri di seberang jalan pada sebahagian jalan. Semua nombor, akaun dan defect REKAAN.
// ---------------------------------------------------------------------------------------------
export interface SampleLamp {
  no: string; street: string; lat: number; lng: number;
  /** indeks tiang hos dalam senarai samplePoles(), atau -1 untuk tiang lampu sendiri */
  host: number;
  postType: string; lampType: string; watt: number; owner: string; account: string;
  arm: string; armLength: number; height: number; control: string; feeder: string; year: number;
  createdAt: string; rondaanAt: string | null; defects: SampleDefect[];
}

const LAMP_CATS: [DefectCategory, number][] = [
  ['LAMPU_PADAM', 0.45], ['LAMPU_LANTERN', 0.2], ['LAMPU_SIANG', 0.15], ['LAMPU_KABEL', 0.12], ['IKLAN_HARAM', 0.08],
];
const LAMP_SPEC: [string, number[], number][] = [['LED', [60, 90, 120], 0.55], ['SON (Sodium)', [70, 150], 0.35], ['Metal Halide', [150, 250], 0.1]];
const STANDALONE_SPACING_M = 70;

/** Anjak titik `m` meter ke arah (dx, dy) yang dinormalkan, dalam meter tempatan. */
function nudge(lng: number, lat: number, dx: number, dy: number, m: number): [number, number] {
  const k = Math.cos((lat * Math.PI) / 180);
  const len = Math.hypot(dx, dy) || 1;
  return [+(lng + ((dx / len) * m) / (M_PER_DEG * k)).toFixed(7), +(lat + ((dy / len) * m) / M_PER_DEG).toFixed(7)];
}

/**
 * Jana lampu jalan untuk satu pencawang contoh. Deterministik dan tidak mengubah tiang contoh
 * (guna penjana rawak berasingan). `poles` ialah hasil samplePoles() untuk kumpulan yang sama.
 */
export function sampleLamps(group: number, nowMs: number, poles: SamplePole[] = samplePoles(group, nowMs)): SampleLamp[] {
  const rnd = mulberry32(31337 + group * 7907);
  const g = SAMPLE_GROUPS[group];
  const lines = data.streets.filter((s) => s.g === group);
  const out: SampleLamp[] = [];
  const progress = PROGRESS[group] ?? 1;
  const dayStart = Math.floor((nowMs + 8 * 3600_000) / 86400_000) * 86400_000 - 8 * 3600_000;
  const account = (fp: number) => `22${String(1000000 + ((group * 37 + fp * 101) % 9000000)).padStart(8, '0')}`;
  // Rondaan lampu dibuat waktu malam (8 malam hingga 11.30 malam waktu Malaysia).
  let night = dayStart - (12 - group) * 86400_000 + 20 * 3600_000;
  const nightAt = () => {
    night += 60_000 + Math.floor(rnd() * 60_000);
    const local = new Date(night + 8 * 3600_000);
    if (local.getUTCHours() === 23 && local.getUTCMinutes() >= 30) night += 20.5 * 3600_000;
    if (night > nowMs - 600_000) night = nowMs - 600_000 - Math.floor(rnd() * 3600_000);
    return new Date(night).toISOString();
  };
  const spec = () => {
    let r = rnd();
    for (const [type, watts, w] of LAMP_SPEC) {
      if (r < w) return { type, watt: watts[Math.floor(rnd() * watts.length)] };
      r -= w;
    }
    return { type: 'LED', watt: 90 };
  };
  const defectsFor = (rondaanAt: string | null): SampleDefect[] => {
    if (!rondaanAt || rnd() >= 0.2) return [];
    const category = pick(rnd, LAMP_CATS);
    const status = pick(rnd, STATUSES);
    const t0 = Date.parse(rondaanAt);
    const cap = (ms: number) => new Date(Math.min(ms, nowMs - 60_000)).toISOString();
    const def: SampleDefect = { category, severity: category === 'LAMPU_KABEL' ? 'tinggi' : rnd() < 0.5 ? 'sederhana' : 'rendah', status, reportedAt: rondaanAt };
    if (status !== 'belum') def.startedAt = cap(t0 + (0.5 + rnd() * 2) * 86400_000);
    if (status === 'selesai' || status === 'disahkan') def.completedAt = cap(Date.parse(def.startedAt!) + (1 + rnd() * 4) * 3600_000);
    if (status === 'disahkan') def.verifiedAt = cap(Date.parse(def.completedAt!) + (4 + rnd() * 20) * 3600_000);
    return [def];
  };

  // 1) Lampu pada tiang TNB: lantern tergantung ~1.5 m ke arah jalan dari tiang hos.
  const hosts = poles.map((p, i) => ({ p, i })).filter(({ p }) => p.type === 'LV + Lampu Jalan');
  const total = hosts.length + lines.reduce((n, l, li) => n + (li % 5 === 0 ? walk(l.p, -1, STANDALONE_SPACING_M, 30).length : 0), 0);
  hosts.forEach(({ p, i }) => {
    const nextIdx = poles.findIndex((q) => q.prev === i);
    const a = p.prev >= 0 ? poles[p.prev] : p;
    const b = p.prev >= 0 ? p : nextIdx >= 0 ? poles[nextIdx] : p;
    const k = Math.cos((p.lat * Math.PI) / 180);
    const ux = (b.lng - a.lng) * k, uy = b.lat - a.lat;
    // Tiang di sebelah kanan jalan, jadi arah ke tengah jalan ialah (-uy, ux).
    const [lng, lat] = ux || uy ? nudge(p.lng, p.lat, -uy, ux, 1.5) : [p.lng, p.lat];
    const inspected = out.length / Math.max(1, total) < progress;
    const rondaanAt = inspected ? nightAt() : null;
    const s = spec();
    const fp = 1 + (out.length % 3);
    out.push({
      no: `LJ ${p.no.replace(/^N\s*/, '')}`,
      street: p.street, lat, lng, host: i,
      postType: 'Pada tiang TNB', lampType: s.type, watt: s.watt,
      owner: rnd() < 0.85 ? 'PBT' : 'TNB', account: account(fp),
      arm: 'Lengan tunggal', armLength: rnd() < 0.6 ? 1.5 : 2, height: 7.5,
      control: rnd() < 0.8 ? 'Photocell' : 'Timer', feeder: `FP ${g.code}-${fp}`,
      year: Math.max(p.year, 2000 + Math.floor(rnd() * 24)),
      createdAt: new Date(Date.parse(p.createdAt) + 30_000).toISOString(),
      rondaanAt, defects: defectsFor(rondaanAt),
    });
  });

  // 2) Tiang lampu PBT berdiri sendiri di seberang jalan, pada satu daripada lima jalan.
  lines.forEach((line, li) => {
    if (li % 5 !== 0) return;
    walk(line.p, -1, STANDALONE_SPACING_M, 30).forEach((pt, pi) => {
      const inspected = out.length / Math.max(1, total) < progress;
      const rondaanAt = inspected ? nightAt() : null;
      const led = rnd() < 0.7;
      const fp = 4 + (li % 2);
      out.push({
        no: `LJP ${li + 1}/${pi + 1}`,
        street: line.n, lng: pt[0], lat: pt[1], host: -1,
        postType: rnd() < 0.6 ? 'Tiang besi galvani' : 'Tiang oktagon',
        lampType: led ? 'LED' : 'SON (Sodium)', watt: led ? (rnd() < 0.5 ? 90 : 120) : 150,
        owner: 'PBT', account: account(fp),
        arm: rnd() < 0.7 ? 'Lengan tunggal' : 'Lengan berkembar', armLength: 2.5, height: 10,
        control: rnd() < 0.75 ? 'Photocell' : 'Smart controller', feeder: `FP ${g.code}-${fp}`,
        year: 2008 + Math.floor(rnd() * 17),
        createdAt: new Date(dayStart - 19 * 86400_000 + out.length * 60_000).toISOString(),
        rondaanAt, defects: defectsFor(rondaanAt),
      });
    });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Katalog alat ganti contoh (harga anggaran, REKAAN). `use` = kuantiti biasa untuk satu kerja.
// ---------------------------------------------------------------------------------------------
export interface SampleProduct {
  sku: string; name: string; unit: string; price: number; stock: number; min: number;
  categories: DefectCategory[]; use: number; supplier: string;
}
export const SAMPLE_PRODUCTS: SampleProduct[] = [
  { sku: 'LJ-LED90', name: 'Lantern LED 90W', unit: 'unit', price: 680, stock: 40, min: 10, categories: ['LAMPU_PADAM'], use: 1, supplier: 'Syarikat Lampu Jaya (contoh)' },
  { sku: 'LJ-LED120', name: 'Lantern LED 120W', unit: 'unit', price: 820, stock: 12, min: 8, categories: ['LAMPU_PADAM'], use: 1, supplier: 'Syarikat Lampu Jaya (contoh)' },
  { sku: 'LJ-SON150', name: 'Mentol SON 150W', unit: 'unit', price: 45, stock: 60, min: 20, categories: ['LAMPU_PADAM'], use: 1, supplier: 'Elektrik Maju (contoh)' },
  { sku: 'LJ-DRV100', name: 'Driver LED 100W', unit: 'unit', price: 210, stock: 30, min: 10, categories: ['LAMPU_PADAM'], use: 1, supplier: 'Syarikat Lampu Jaya (contoh)' },
  { sku: 'LJ-PC10', name: 'Photocell 10A', unit: 'unit', price: 38, stock: 80, min: 25, categories: ['LAMPU_SIANG', 'LAMPU_PADAM'], use: 1, supplier: 'Elektrik Maju (contoh)' },
  { sku: 'LJ-TMR', name: 'Timer digital lampu jalan', unit: 'unit', price: 120, stock: 6, min: 5, categories: ['LAMPU_SIANG'], use: 1, supplier: 'Elektrik Maju (contoh)' },
  { sku: 'LJ-KNP', name: 'Kanopi / kanta lantern', unit: 'unit', price: 95, stock: 20, min: 6, categories: ['LAMPU_LANTERN'], use: 1, supplier: 'Syarikat Lampu Jaya (contoh)' },
  { sku: 'LJ-ARM15', name: 'Lengan lampu galvani 1.5 m', unit: 'unit', price: 260, stock: 12, min: 4, categories: ['LAMPU_LANTERN'], use: 1, supplier: 'Besi Galvani Sdn Bhd (contoh)' },
  { sku: 'LJ-KBL4', name: 'Kabel 2C 4mm²', unit: 'meter', price: 6.5, stock: 1500, min: 300, categories: ['LAMPU_KABEL'], use: 15, supplier: 'Kabel Nusantara (contoh)' },
  { sku: 'LJ-FUS6', name: 'Fius 6A + pemegang', unit: 'set', price: 12, stock: 100, min: 30, categories: ['LAMPU_KABEL', 'SUHU'], use: 1, supplier: 'Elektrik Maju (contoh)' },
  { sku: 'TG-CAT5', name: 'Cat tiang (5 liter)', unit: 'tin', price: 145, stock: 60, min: 15, categories: ['TIANG_NOMBOR'], use: 1, supplier: 'Cat Warna (contoh)' },
  { sku: 'TG-NOM', name: 'Pelekat nombor tiang', unit: 'set', price: 8, stock: 400, min: 100, categories: ['TIANG_NOMBOR'], use: 1, supplier: 'Cetak Pantas (contoh)' },
  { sku: 'TG-STAY', name: 'Set stay wire', unit: 'set', price: 160, stock: 40, min: 10, categories: ['TIANG_CONDONG'], use: 1, supplier: 'Besi Galvani Sdn Bhd (contoh)' },
  { sku: 'TG-K9', name: 'Tiang konkrit 9 m', unit: 'unit', price: 1450, stock: 40, min: 5, categories: ['TIANG_REPUT', 'TIANG_PATAH'], use: 1, supplier: 'Konkrit Utama (contoh)' },
  { sku: 'TG-CLIP', name: 'Klip penggantung ABC', unit: 'unit', price: 22, stock: 200, min: 50, categories: ['PENGALIR_MIDSPAN'], use: 2, supplier: 'Kabel Nusantara (contoh)' },
  { sku: 'TG-ABC95', name: 'Kabel ABC 3x95+70 mm²', unit: 'meter', price: 28, stock: 1200, min: 200, categories: ['PENGALIR_MIDSPAN'], use: 40, supplier: 'Kabel Nusantara (contoh)' },
  { sku: 'TG-RENTIS', name: 'Set mata & rantai gergaji', unit: 'set', price: 85, stock: 25, min: 8, categories: ['PENGALIR_KAWASAN'], use: 1, supplier: 'Alat Kebun (contoh)' },
  { sku: 'UM-PEMBERSIH', name: 'Pengikis & pembersih iklan', unit: 'pek', price: 15, stock: 50, min: 10, categories: ['IKLAN_HARAM', 'LAIN'], use: 1, supplier: 'Cetak Pantas (contoh)' },
];
