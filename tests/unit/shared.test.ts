import { describe, expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { hashPassword, newTagCode, passwordProblem, verifyPassword } from '../../shared/password';
import { SAMPLE_GROUPS, SAMPLE_PRODUCTS, sampleLamps, samplePoles } from '../../shared/sample';
import { csvCell, defectHeadersFor, mapSavrRow, parseSavrDate, toCsv } from '../../shared/savr';
import { feederOf, feeders, joinList, layoutSchematic, niceScale, numberingExample, poleKind, segHitsBox } from '../../shared/schematic';
import { canRequestPart, fmtRM, lineTotal, nextPurchaseStatus, parseRM, purchaseNo, purchasePerms } from '../../shared/purchases';
import { nextDefectStatus, poleStatusFrom, poleStep } from '../../shared/stages';
import { DEFECT_CATEGORIES, PERMS, can, categoriesFor, defectTask } from '../../shared/types';
import { ngon, rect, ribbon } from '../../src/map/geometry';
import { buildStyle } from '../../src/map/style';

describe('kata laluan', () => {
  it('hash boleh disahkan dan garam berbeza setiap kali', async () => {
    const a = await hashPassword('Rahsia#12345', 1000);
    const b = await hashPassword('Rahsia#12345', 1000);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^pbkdf2\$sha256\$1000\$/);
    expect(await verifyPassword('Rahsia#12345', a)).toBe(true);
    expect(await verifyPassword('rahsia#12345', a)).toBe(false);
  });
  it('hash rosak atau iterasi melampau ditolak tanpa ralat', async () => {
    for (const bad of ['', 'abc', 'pbkdf2$sha256$x$a$b', 'pbkdf2$sha256$99999999$AAAA$AAAA', 'md5$sha256$1000$AAAA$AAAA']) {
      expect(await verifyPassword('apa-apa', bad)).toBe(false);
    }
  });
  it('polisi kata laluan', () => {
    expect(passwordProblem('pendek1')).toBeTruthy();
    expect(passwordProblem('tiadanombordisini')).toBeTruthy();
    expect(passwordProblem('1234567890123')).toBeTruthy();
    expect(passwordProblem('Sementara#12345')).toBeNull();
  });
  it('kod tag ikut format', () => {
    expect(newTagCode()).toMatch(/^RV-[A-HJ-NP-Z2-9]{8}$/);
  });
});

describe('stages', () => {
  it('hanya peralihan sah dibenarkan', () => {
    expect(nextDefectStatus('belum', 'start')).toBe('sedang');
    expect(nextDefectStatus('sedang', 'complete')).toBe('selesai');
    expect(nextDefectStatus('selesai', 'verify')).toBe('disahkan');
    expect(nextDefectStatus('selesai', 'reject')).toBe('sedang');
    expect(nextDefectStatus('belum', 'complete')).toBeNull();
    expect(nextDefectStatus('belum', 'verify')).toBeNull();
    expect(nextDefectStatus('disahkan', 'start')).toBeNull();
    expect(nextDefectStatus('sedang', 'verify')).toBeNull();
  });
  it('status tiang: defect paling teruk menang', () => {
    expect(poleStatusFrom([], false)).toBe('baru');
    expect(poleStatusFrom([], true)).toBe('ok');
    expect(poleStatusFrom(['disahkan'], true)).toBe('ok');
    expect(poleStatusFrom(['disahkan', 'selesai'], true)).toBe('selesai');
    expect(poleStatusFrom(['selesai', 'sedang'], true)).toBe('sedang');
    expect(poleStatusFrom(['sedang', 'belum', 'disahkan'], true)).toBe('defect');
  });
  it('langkah stepper', () => {
    expect(poleStep({ status: 'baru', total_defects: 0, last_rondaan_at: null })).toBe(1);
    expect(poleStep({ status: 'ok', total_defects: 0, last_rondaan_at: 'x' })).toBe(2);
    expect(poleStep({ status: 'defect', total_defects: 1, last_rondaan_at: 'x' })).toBe(3);
    expect(poleStep({ status: 'sedang', total_defects: 1, last_rondaan_at: 'x' })).toBe(4);
    expect(poleStep({ status: 'selesai', total_defects: 1, last_rondaan_at: 'x' })).toBe(5);
    expect(poleStep({ status: 'ok', total_defects: 1, last_rondaan_at: 'x' })).toBe(6);
  });
});

describe('kebenaran', () => {
  it('viewer tidak boleh menulis apa-apa; hanya super admin urus pengguna', () => {
    const writes = (Object.keys(PERMS) as (keyof typeof PERMS)[]).filter((p) => p !== 'data.export');
    for (const p of writes) expect(can('viewer', p), p).toBe(false);
    expect(can('viewer', 'data.export')).toBe(true);
    for (const role of ['admin', 'operator', 'viewer'] as const) {
      expect(can(role, 'user.manage')).toBe(false);
      expect(can(role, 'audit.view')).toBe(false);
    }
    expect(can('operator', 'defect.verify')).toBe(false);
    expect(can('operator', 'pole.edit')).toBe(false);
    expect(can(null, 'pole.create')).toBe(false);
  });
});

describe('format SAVR', () => {
  it('memetakan tajuk lajur sebenar dan lajur defect', () => {
    const r = mapSavrRow({
      'NAMA PENCAWANG': 'PE KG BARU', MAINHEAD: 'SHAH ALAM', TEAM: 'ALPHA', 'FUNCTIONAL LOCATION': 'BSAM/PCE/J00001', 'KOD PENCAWANG': 'KB1',
      'No Tiang RONDAAN': 'N 8/2', 'No Tiang LAMA': 'JBT4A 7', 'DATE / TIME': '29/12/2023, 04:46:42 pm', LATITUDE: '3.0731', LONGITUDE: 101.5183,
      'TIANG - Reput/Retak': '', 'TIANG - Condong': 1, 'PENGALIR - Kawasan': '2',
    });
    expect(r.error).toBeUndefined();
    expect(r.row).toMatchObject({ pencawang: 'PE KG BARU', kod: 'KB1', team: 'ALPHA', no_rondaan: 'N 8/2', no_lama: 'JBT4A 7', lat: 3.0731, lng: 101.5183 });
    expect(r.row!.defects).toEqual(['TIANG_CONDONG', 'PENGALIR_KAWASAN']);
    expect(r.row!.rondaan_at).toBe('2023-12-29T08:46:42.000Z'); // 4:46 petang waktu Malaysia
  });
  it('menerima satu lajur koordinat gabungan dan melaporkan medan yang tiada', () => {
    expect(mapSavrRow({ 'NAMA PENCAWANG': 'A', 'KOD PENCAWANG': 'B', 'No Tiang RONDAAN': 'N 1', LOKASI: '3.05, 101.52' }).row).toMatchObject({ lat: 3.05, lng: 101.52 });
    expect(mapSavrRow({ 'NAMA PENCAWANG': 'A', 'KOD PENCAWANG': 'B', 'No Tiang RONDAAN': 'N 1' }).error).toMatch(/Koordinat/);
    expect(mapSavrRow({ 'KOD PENCAWANG': 'B', 'No Tiang RONDAAN': 'N 1', LATITUDE: 3, LONGITUDE: 101 }).error).toMatch(/PENCAWANG/);
    expect(mapSavrRow({ 'NAMA PENCAWANG': 'A', 'KOD PENCAWANG': 'B', 'No Tiang RONDAAN': 'N 1', LATITUDE: 300, LONGITUDE: 101 }).error).toMatch(/julat/);
  });
  it('tarikh', () => {
    expect(parseSavrDate('18/12/2023, 02:08:53 pm')).toBe('2023-12-18T06:08:53.000Z');
    expect(parseSavrDate('01/01/2024 00:30')).toBe('2023-12-31T16:30:00.000Z');
    expect(parseSavrDate('bukan tarikh')).toBeNull();
    expect(parseSavrDate('')).toBeNull();
  });
  it('CSV: petikan dan formula dineutralkan', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('kata "x"')).toBe('"kata ""x"""');
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)");
    expect(csvCell('@cmd')).toBe("'@cmd");
    expect(csvCell(-5)).toBe('-5'); // nombor negatif sebenar tidak diubah
    expect(csvCell(null)).toBe('');
    expect(toCsv([['a', 1], ['b', null]])).toBe('a,1\r\nb,');
  });
});

describe('data contoh', () => {
  it('deterministik, nombor tiang unik bagi setiap pencawang, dalam kawasan Shah Alam', () => {
    const now = Date.UTC(2026, 10, 26);
    let total = 0;
    SAMPLE_GROUPS.forEach((_, g) => {
      const a = samplePoles(g, now);
      const b = samplePoles(g, now);
      expect(a).toEqual(b);
      expect(new Set(a.map((p) => p.no)).size).toBe(a.length);
      for (const p of a) {
        expect(p.lat).toBeGreaterThan(3.0);
        expect(p.lat).toBeLessThan(3.06);
        expect(p.lng).toBeGreaterThan(101.5);
        expect(p.lng).toBeLessThan(101.57);
        expect(p.prev).toBeLessThan(a.length);
        if (p.rondaanAt) expect(Date.parse(p.rondaanAt)).toBeLessThanOrEqual(now);
        if (!p.rondaanAt) expect(p.defects).toHaveLength(0);
      }
      total += a.length;
    });
    expect(total).toBeGreaterThan(1200);
    expect(total).toBeLessThan(1800);
  });
});

describe('lampu jalan', () => {
  it('kategori defect diasing ikut jenis aset; kerja lampu masuk papan LAMPU', () => {
    const tiang = categoriesFor('tiang');
    const lampu = categoriesFor('lampu');
    expect(tiang).not.toContain('LAMPU_PADAM');
    expect(tiang).toEqual(['TIANG_REPUT', 'TIANG_CONDONG', 'TIANG_NOMBOR', 'PENGALIR_MIDSPAN', 'PENGALIR_KAWASAN', 'IKLAN_HARAM', 'LAIN', 'TIANG_PATAH', 'SUHU']);
    expect(lampu).toEqual(expect.arrayContaining(['LAMPU_PADAM', 'LAMPU_SIANG', 'LAMPU_LANTERN', 'LAMPU_KABEL', 'LAIN']));
    expect(lampu).not.toContain('PENGALIR_MIDSPAN');
    expect(new Set([...tiang, ...lampu])).toEqual(new Set(DEFECT_CATEGORIES));
    expect(defectTask('TIANG_CONDONG', 'tiang')).toBe('T1');
    expect(defectTask('TIANG_CONDONG', 'lampu')).toBe('LAMPU');
    expect(defectTask('LAMPU_PADAM', 'lampu')).toBe('LAMPU');
    // Lajur baharu mengikut lajur SAVR sedia ada.
    expect(defectHeadersFor('tiang')).toEqual(['TIANG - Reput/Retak', 'TIANG - Condong', 'TIANG - Nombor Pudar', 'PENGALIR - Mid-Span', 'PENGALIR - Kawasan', 'IKLAN HARAM', 'LAIN-LAIN', 'TIANG - Patah', 'Anomali Suhu']);
  });

  it('baris import lampu: atribut lampu, tiang hos dan defect lampu dibaca; defect tiang diabaikan', () => {
    const r = mapSavrRow(
      {
        'NAMA PENCAWANG': 'PE JITU 125', 'KOD PENCAWANG': 'JITU125', 'FEEDER PILLAR': 'FP JITU125-1', 'No LAMPU': 'LJ 4/2', 'No TIANG HOS': 'N 4/2',
        'JENIS LAMPU': 'LED', WATT: '90', PEMILIK: 'PBT', 'NO AKAUN': '220012345678', 'JENIS LENGAN': 'Lengan tunggal', 'PANJANG LENGAN (m)': '1,5',
        'TINGGI (m)': 7.5, KAWALAN: 'Photocell', LATITUDE: 3.03, LONGITUDE: 101.53,
        'LAMPU - Padam/Berkelip': 1, 'LAMPU - Menyala Siang': '', 'PENGALIR - Mid-Span': 1,
      },
      'lampu',
    );
    expect(r.row).toMatchObject({
      kod: 'JITU125', no_rondaan: 'LJ 4/2', host_no: 'N 4/2', feeder: 'FP JITU125-1', lamp_type: 'LED', lamp_watt: 90, owner: 'PBT',
      account_no: '220012345678', arm_type: 'Lengan tunggal', arm_length_m: 1.5, height_m: 7.5, control_type: 'Photocell', defects: ['LAMPU_PADAM'],
    });
    expect(mapSavrRow({ 'NAMA PENCAWANG': 'A', 'KOD PENCAWANG': 'B', LATITUDE: 3, LONGITUDE: 101 }, 'lampu').error).toMatch(/No LAMPU/);
    // Fail tiang tidak membaca lajur lampu.
    expect(mapSavrRow({ 'NAMA PENCAWANG': 'A', 'KOD PENCAWANG': 'B', 'No Tiang RONDAAN': 'N 1', LATITUDE: 3, LONGITUDE: 101, WATT: 90 }).row).not.toHaveProperty('lamp_watt');
  });

  it('data contoh lampu: deterministik, no unik (termasuk berbanding tiang), hos sah, tiang contoh tidak berubah', () => {
    const now = Date.UTC(2026, 10, 26);
    let total = 0;
    let attached = 0;
    SAMPLE_GROUPS.forEach((_, g) => {
      const poles = samplePoles(g, now);
      const lamps = sampleLamps(g, now, poles);
      expect(sampleLamps(g, now)).toEqual(lamps);
      expect(samplePoles(g, now)).toEqual(poles);
      const nos = new Set(poles.map((p) => p.no));
      for (const l of lamps) {
        expect(nos.has(l.no)).toBe(false);
        nos.add(l.no);
        if (l.host >= 0) {
          attached++;
          expect(poles[l.host].type).toBe('LV + Lampu Jalan');
          // Lantern tergantung dekat tiang hos.
          const dLat = (l.lat - poles[l.host].lat) * 111320;
          const dLng = (l.lng - poles[l.host].lng) * 111320 * Math.cos((l.lat * Math.PI) / 180);
          expect(Math.hypot(dLat, dLng)).toBeLessThan(3);
        }
        if (!l.rondaanAt) expect(l.defects).toHaveLength(0);
        for (const d of l.defects) expect(categoriesFor('lampu')).toContain(d.category);
      }
      total += lamps.length;
    });
    expect(total).toBeGreaterThan(300);
    expect(attached).toBeGreaterThan(total / 2);
  });
});

describe('alat ganti', () => {
  it('katalog contoh: SKU unik, nilai sah, dan setiap kategori defect ada produk dicadang', () => {
    expect(new Set(SAMPLE_PRODUCTS.map((p) => p.sku)).size).toBe(SAMPLE_PRODUCTS.length);
    for (const p of SAMPLE_PRODUCTS) {
      expect(p.price).toBeGreaterThan(0);
      expect(p.stock).toBeGreaterThanOrEqual(0);
      expect(p.use).toBeGreaterThan(0);
      expect(p.categories.length).toBeGreaterThan(0);
    }
    for (const c of DEFECT_CATEGORIES) expect(SAMPLE_PRODUCTS.some((p) => p.categories.includes(c)), c).toBe(true);
    // Sekurang-kurangnya satu produk bermula di bawah paras minimum selepas penggunaan, untuk menunjukkan amaran stok rendah.
    expect(SAMPLE_PRODUCTS.some((p) => p.stock - p.min <= 2)).toBe(true);
  });
  it('kebenaran: operator mohon, hanya admin lulus dan urus katalog, viewer lihat sahaja', () => {
    expect(can('operator', 'stock.request')).toBe(true);
    expect(can('operator', 'stock.approve')).toBe(false);
    expect(can('operator', 'product.manage')).toBe(false);
    expect(can('admin', 'stock.approve')).toBe(true);
    expect(can('viewer', 'stock.request')).toBe(false);
  });
});

describe('peta', () => {
  it('gaya peta sah mengikut spesifikasi MapLibre', () => {
    const errors = validateStyleMin(buildStyle() as never);
    expect(errors.map((e) => e.message)).toEqual([]);
  });
  it('poligon tertutup', () => {
    for (const ring of [ngon(101.5, 3, 1, 8), rect(101.5, 3, 2, 0.3, 0.4), ribbon([101.5, 3], [101.5003, 3.0002], 0.2)]) {
      expect(ring[0]).toEqual(ring[ring.length - 1]);
      expect(ring.length).toBeGreaterThanOrEqual(5);
    }
  });
});

describe('lakaran PE', () => {
  const sub = { id: 1, name: 'PE KG BAHAGIA', code: 'IPH00207', functional_location: null, lat: 4.815381, lng: 101.085224 };
  const pole = (id: number, no: string, prev: number | null, dLat: number, dLng: number, height: number | null = 10, type: string | null = 'LV') =>
    ({ id, no, prev, lat: sub.lat + dLat, lng: sub.lng + dLng, type, height, status: 'ok' as const, open: id === 3 ? 1 : 0 });
  const poles = [
    pole(1, 'CDE 1', null, 0.0003, -0.0003),
    pole(2, 'CDE 2', 1, 0.0008, -0.0008, 9),
    pole(3, 'A 1', null, 0.0004, 0.0001, 7.5),
    pole(4, 'A 2', 3, 0.0012, 0.0006, null, 'Servis'),
    pole(5, 'CE 22', 99, 0.01, -0.01, null, null),
  ];
  const box = { x: 0, y: 0, w: 1000, h: 600 };

  it('feeder, senarai dan contoh penomboran', () => {
    expect(feederOf('CE 22')).toBe('CE');
    expect(feederOf('a 9/1')).toBe('A');
    expect(feederOf('12')).toBeNull();
    expect(feeders(poles)).toEqual(['A', 'CDE', 'CE']);
    expect(joinList(['A', 'B', 'C', 'CDE'])).toBe('A, B, C & CDE');
    expect(joinList([])).toBe('-');
    expect(numberingExample(poles)).toEqual({ feeder: 'CDE', no: '1' });
  });
  it('jenis tiang ikut tinggi', () => {
    expect(poleKind({ type: 'LV', height: 10 })).toBe('p10');
    expect(poleKind({ type: 'LV', height: 9 })).toBe('p9');
    expect(poleKind({ type: 'LV', height: 7.5 })).toBe('p75');
    expect(poleKind({ type: 'Servis', height: null })).toBe('p75');
    expect(poleKind({ type: null, height: null })).toBe('lain');
  });
  it('susun atur: semua tiang dalam kotak, utara ke atas, sambung ke tiang sebelum dan PE', () => {
    const l = layoutSchematic({ substation: sub, poles }, box);
    expect(l.nodes).toHaveLength(5);
    for (const n of l.nodes) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x).toBeLessThanOrEqual(1000);
      expect(n.y).toBeGreaterThanOrEqual(0);
      expect(n.y).toBeLessThanOrEqual(600);
    }
    const y = (id: number) => l.nodes.find((n) => n.id === id)!.y;
    expect(y(5)).toBeLessThan(y(1)); // lebih utara = lebih atas
    // 2 sambungan tiang sebelum (prev 99 tiada) + 2 tiang akar dekat PE
    expect(l.edges).toHaveLength(4);
    expect(l.edges.filter((e) => e.service)).toHaveLength(1);
    expect(l.pe).not.toBeNull();
  });
  it('tiada tiang: susun atur kosong', () => {
    expect(layoutSchematic({ substation: { ...sub, lat: null, lng: null }, poles: [] }, box).nodes).toEqual([]);
  });
  it('segmen memotong kotak dan skala bulat', () => {
    expect(segHitsBox({ x1: 0, y1: 0, x2: 10, y2: 10, service: false }, { x: 4, y: 4, w: 2, h: 2 })).toBe(true);
    expect(segHitsBox({ x1: 0, y1: 0, x2: 10, y2: 0, service: false }, { x: 4, y: 4, w: 2, h: 2 })).toBe(false);
    expect(niceScale(1, 220).meters).toBe(200);
    expect(niceScale(0.5, 220).meters).toBe(100);
  });
});

describe('pembelian part', () => {
  const u = (role: 'super_admin' | 'admin' | 'operator' | 'viewer', id = 1, team_id: number | null = null) =>
    ({ id, username: 'x', name: 'X', role, zone_id: role === 'super_admin' ? null : 1, team_id, must_change_password: false });
  const p = { zone_id: 1, assigned_team_id: 5, requested_by: 9, status: 'mohon' as const };

  it('hanya peralihan sah dibenarkan', () => {
    expect(nextPurchaseStatus('mohon', 'approve')).toBe('lulus');
    expect(nextPurchaseStatus('mohon', 'reject')).toBe('ditolak');
    expect(nextPurchaseStatus('lulus', 'buy')).toBe('dibeli');
    expect(nextPurchaseStatus('dibeli', 'receive')).toBe('diterima');
    expect(nextPurchaseStatus('lulus', 'cancel')).toBe('batal');
    expect(nextPurchaseStatus('mohon', 'buy')).toBeNull();
    expect(nextPurchaseStatus('dibeli', 'cancel')).toBeNull();
    expect(nextPurchaseStatus('diterima', 'receive')).toBeNull();
    expect(nextPurchaseStatus('ditolak', 'approve')).toBeNull();
  });
  it('wang dalam sen: huraian dan format', () => {
    expect(parseRM('12.5')).toBe(1250);
    expect(parseRM('RM 1,234.05')).toBe(123405);
    expect(parseRM('0')).toBe(0);
    for (const bad of ['', '-1', '1.234', 'abc', '1e5']) expect(parseRM(bad)).toBeNull();
    expect(lineTotal(3, 2850)).toBe(8550);
    expect(fmtRM(123405)).toMatch(/^RM 1.234,05$|^RM 1,234\.05$/);
    expect(purchaseNo(42)).toBe('PB-00042');
  });
  it('kebenaran: pengasingan tugas, team dan zon', () => {
    expect(purchasePerms(u('admin', 2), p).approve).toBe(true);
    expect(purchasePerms(u('admin', 9), p).approve).toBe(false); // pemohon sendiri
    expect(purchasePerms(u('super_admin', 9), p).approve).toBe(true);
    expect(purchasePerms(u('operator', 3, 5), p).approve).toBe(false);
    expect(purchasePerms(u('operator', 3, 5), p).receive).toBe(true);
    expect(purchasePerms(u('operator', 3, 6), p).receive).toBe(false); // team lain
    expect(purchasePerms(u('operator', 9, 5), p).cancel).toBe(true);
    expect(purchasePerms(u('operator', 9, 5), { ...p, status: 'lulus' }).cancel).toBe(false);
    expect(purchasePerms(u('viewer', 4), p)).toEqual({ approve: false, buy: false, receive: false, cancel: false, upload: false });
    expect(purchasePerms({ ...u('admin', 2), zone_id: 2 }, p).buy).toBe(false); // zon lain
    expect(canRequestPart(u('operator', 3, 5), { zone_id: 1, assigned_team_id: 5, status: 'sedang' })).toBe(true);
    expect(canRequestPart(u('operator', 3, 5), { zone_id: 1, assigned_team_id: 5, status: 'selesai' })).toBe(false);
    expect(canRequestPart(u('viewer', 4), { zone_id: 1, assigned_team_id: 5, status: 'belum' })).toBe(false);
  });
});
