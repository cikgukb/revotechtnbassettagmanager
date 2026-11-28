import { describe, expect, it } from 'vitest';
import { validateStyleMin } from '@maplibre/maplibre-gl-style-spec';
import { hashPassword, newTagCode, passwordProblem, verifyPassword } from '../../shared/password';
import { SAMPLE_GROUPS, samplePoles } from '../../shared/sample';
import { csvCell, mapSavrRow, parseSavrDate, toCsv } from '../../shared/savr';
import { canRequestPart, fmtRM, lineTotal, nextPurchaseStatus, parseRM, purchaseNo, purchasePerms } from '../../shared/purchases';
import { nextDefectStatus, poleStatusFrom, poleStep } from '../../shared/stages';
import { PERMS, can } from '../../shared/types';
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
