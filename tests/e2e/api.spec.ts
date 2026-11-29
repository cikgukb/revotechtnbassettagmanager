import { expect, test } from '@playwright/test';
import { TINY_JPEG, anon, apiAs } from './helpers';

const uniq = (p: string) => `${p} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;

test.describe('pengesahan & kawalan akses', () => {
  test('tanpa sesi ditolak; origin asing ditolak', async ({ playwright }) => {
    const a = await anon(playwright);
    expect((await a.get('/api/poles/geo')).status()).toBe(401);
    expect((await a.get('/api/auth/me')).status()).toBe(401);
    const bad = await playwright.request.newContext({ baseURL: 'http://localhost:8788', extraHTTPHeaders: { Origin: 'https://jahat.example' } });
    expect((await bad.post('/api/auth/login', { data: { username: 'superadmin', password: 'x' } })).status()).toBe(403);
    const none = await playwright.request.newContext({ baseURL: 'http://localhost:8788' });
    expect((await none.post('/api/auth/login', { data: { username: 'superadmin', password: 'x' } })).status()).toBe(403);
  });

  test('akaun dikunci selepas 5 cubaan salah', async ({ playwright }) => {
    const a = await anon(playwright);
    for (let i = 0; i < 5; i++) expect((await a.post('/api/auth/login', { data: { username: 'kunci.ujian', password: 'salah' } })).status()).toBe(401);
    expect((await a.post('/api/auth/login', { data: { username: 'kunci.ujian', password: 'salah' } })).status()).toBe(429);
  });

  test('matriks role dikuatkuasakan di pelayan', async ({ playwright }) => {
    const viewer = await apiAs(playwright, 'viewer.sa');
    const op = await apiAs(playwright, 'op.alpha');
    const admin = await apiAs(playwright, 'admin.sa');
    const sub = (await (await viewer.get('/api/meta')).json()).substations[0];
    const pole = { substation_id: sub.id, no_tiang_rondaan: uniq('RBAC'), lat: 3.03, lng: 101.53 };

    expect((await viewer.post('/api/poles', { data: pole })).status()).toBe(403);
    expect((await viewer.post('/api/import', { data: { rows: [{}] } })).status()).toBe(403);
    expect((await viewer.get('/api/export.csv')).status()).toBe(200);
    expect((await op.get('/api/export.csv')).status()).toBe(403);
    for (const ctx of [viewer, op, admin]) {
      expect((await ctx.get('/api/admin/users')).status()).toBe(403);
      expect((await ctx.get('/api/admin/audit')).status()).toBe(403);
      expect((await ctx.post('/api/admin/users', { data: { username: 'x.y.z', name: 'X', role: 'super_admin', password: 'Sementara#12345' } })).status()).toBe(403);
      expect((await ctx.post('/api/admin/sample', { data: { step: 0 } })).status()).toBe(403);
    }
    const created = await op.post('/api/poles', { data: pole });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    expect((await op.patch(`/api/poles/${id}`, { data: { street: 'x' } })).status()).toBe(403);
    expect((await op.delete(`/api/poles/${id}`)).status()).toBe(403);
    expect((await admin.patch(`/api/poles/${id}`, { data: { street: 'Jalan Ujian' } })).status()).toBe(200);
    expect((await op.post('/api/poles', { data: pole })).status()).toBe(409); // no tiang berganda
    expect((await admin.delete(`/api/poles/${id}`)).status()).toBe(200);
    expect((await viewer.get(`/api/poles/${id}`)).status()).toBe(404);
  });

  test('operator hanya boleh ubah tiang team sendiri', async ({ playwright }) => {
    const alpha = await apiAs(playwright, 'op.alpha');
    const bravo = await apiAs(playwright, 'op.bravo');
    const sub = (await (await alpha.get('/api/meta')).json()).substations[0];
    // Walaupun klien hantar team lain, tiang didaftar atas team operator itu sendiri.
    const { id } = await (await alpha.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: uniq('TEAM'), lat: 3.03, lng: 101.53, team_id: 2 } })).json();
    const profile = await (await bravo.get(`/api/poles/${id}`)).json();
    expect(profile.pole.team_name).toBe('ALPHA');
    expect((await bravo.post(`/api/poles/${id}/rondaan`, { data: { defects: [] } })).status()).toBe(403);
    expect((await alpha.post(`/api/poles/${id}/rondaan`, { data: { defects: [] } })).status()).toBe(201);
  });

  test('pengguna baharu wajib tukar kata laluan; zon lain tak nampak data; role tak boleh dinaikkan sendiri', async ({ playwright }) => {
    const superAdmin = await apiAs(playwright, 'superadmin');
    const meta = await (await superAdmin.get('/api/meta')).json();
    const klu = meta.zones.find((z: { name: string }) => z.name === 'KL UTARA');
    const username = `admin.klu${Date.now().toString(36)}`;
    const temp = 'Sementara#12345';
    expect((await superAdmin.post('/api/admin/users', { data: { username, name: 'Admin KL Utara', role: 'admin', zone_id: klu.id, password: 'lemah' } })).status()).toBe(400);
    const made = await superAdmin.post('/api/admin/users', { data: { username, name: 'Admin KL Utara', role: 'admin', zone_id: klu.id, password: temp } });
    expect(made.status()).toBe(201);
    const userId = (await made.json()).id;

    const u = await apiAs(playwright, username, temp);
    const gated = await u.get('/api/poles/geo');
    expect(gated.status()).toBe(403);
    expect((await gated.json()).error).toBe('must_change_password');
    expect((await u.post('/api/auth/password', { data: { current: temp, next: 'Baharu#1234567' } })).status()).toBe(200);

    // Admin zon KL UTARA tidak nampak apa-apa dari SHAH ALAM.
    expect((await (await u.get('/api/poles/geo')).json()).poles).toHaveLength(0);
    const shahAlamPole = (await (await superAdmin.get('/api/poles?limit=1')).json()).rows[0];
    expect((await u.get(`/api/poles/${shahAlamPole.id}`)).status()).toBe(404);
    expect((await u.post(`/api/poles/${shahAlamPole.id}/rondaan`, { data: { defects: [] } })).status()).toBe(404);
    expect((await u.get(`/api/poles/schematic?substation_id=${shahAlamPole.substation_id}`)).status()).toBe(404);
    expect((await u.patch(`/api/admin/users/${userId}`, { data: { role: 'super_admin' } })).status()).toBe(403);

    // Tukar role membatalkan sesi sedia ada serta-merta.
    expect((await superAdmin.patch(`/api/admin/users/${userId}`, { data: { role: 'viewer' } })).status()).toBe(200);
    expect((await u.get('/api/auth/me')).status()).toBe(401);
  });

  test('Super Admin terakhir tidak boleh dibuang', async ({ playwright }) => {
    const superAdmin = await apiAs(playwright, 'superadmin');
    const me = (await (await superAdmin.get('/api/auth/me')).json()).user;
    expect((await superAdmin.patch(`/api/admin/users/${me.id}`, { data: { role: 'admin', zone_id: 1 } })).status()).toBe(409);
    expect((await superAdmin.patch(`/api/admin/users/${me.id}`, { data: { active: false } })).status()).toBe(409);
    expect((await superAdmin.get('/api/auth/me')).status()).toBe(200);
  });
});

test.describe('kitar hayat tiang', () => {
  test('daftar -> rondaan -> defect -> mula -> siap -> sahkan, dengan peralihan haram ditolak', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const bravo = await apiAs(playwright, 'op.bravo');
    const admin = await apiAs(playwright, 'admin.sa');
    const admin2 = await apiAs(playwright, 'admin2.sa');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const sub = (await (await op.get('/api/meta')).json()).substations[0];
    const status = async (id: number) => (await (await viewer.get(`/api/poles/${id}`)).json()).pole.status;

    const { id, tag_code } = await (await op.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: uniq('HAYAT'), lat: 3.0301, lng: 101.5301 } })).json();
    expect(tag_code).toMatch(/^RV-[A-Z0-9]{8}$/);
    expect(await status(id)).toBe('baru');
    expect((await (await viewer.get(`/api/poles/tag/${tag_code}`)).json()).id).toBe(id);

    const rondaan = await op.post(`/api/poles/${id}/rondaan`, { data: { note: 'ujian', defects: [{ category: 'TIANG_CONDONG', severity: 'tinggi' }] } });
    expect(rondaan.status()).toBe(201);
    const defectId = (await rondaan.json()).defect_ids[0];
    expect(await status(id)).toBe('defect');
    // Kategori yang masih terbuka tidak diganda.
    expect((await (await op.post(`/api/poles/${id}/rondaan`, { data: { defects: [{ category: 'TIANG_CONDONG' }] } })).json()).skipped).toBe(1);

    expect((await viewer.post(`/api/defects/${defectId}/start`, { data: {} })).status()).toBe(403);
    expect((await bravo.post(`/api/defects/${defectId}/start`, { data: {} })).status()).toBe(403);
    expect((await op.post(`/api/defects/${defectId}/complete`, { data: {} })).status()).toBe(409);
    expect((await admin.post(`/api/defects/${defectId}/verify`, { data: {} })).status()).toBe(409);

    expect((await op.post(`/api/defects/${defectId}/start`, { data: {} })).status()).toBe(200);
    expect(await status(id)).toBe('sedang');
    expect((await op.post(`/api/defects/${defectId}/complete`, { data: { note: 'tiang ditegakkan' } })).status()).toBe(200);
    expect(await status(id)).toBe('selesai');
    expect((await op.post(`/api/defects/${defectId}/verify`, { data: {} })).status()).toBe(403);
    expect((await admin.post(`/api/defects/${defectId}/reject`, { data: {} })).status()).toBe(400); // sebab wajib
    expect((await admin.post(`/api/defects/${defectId}/verify`, { data: {} })).status()).toBe(200);
    expect(await status(id)).toBe('ok');

    const profile = await (await viewer.get(`/api/poles/${id}`)).json();
    expect(profile.pole.open_defects).toBe(0);
    expect(profile.pole.total_defects).toBe(1);
    expect(profile.events.map((e: { stage: string }) => e.stage).reverse()).toEqual(['DAFTAR', 'RONDAAN', 'DEFECT', 'RONDAAN', 'SEDANG', 'SELESAI', 'DISAHKAN']);

    // Pengasingan tugas: admin yang siapkan kerja tak boleh sahkan kerja sendiri.
    const d2 = (await (await admin.post(`/api/poles/${id}/rondaan`, { data: { defects: [{ category: 'IKLAN_HARAM' }] } })).json()).defect_ids[0];
    await admin.post(`/api/defects/${d2}/start`, { data: {} });
    await admin.post(`/api/defects/${d2}/complete`, { data: {} });
    expect((await admin.post(`/api/defects/${d2}/verify`, { data: {} })).status()).toBe(403);
    expect((await admin2.post(`/api/defects/${d2}/reject`, { data: { note: 'iklan masih ada' } })).status()).toBe(200);
    expect(await status(id)).toBe('sedang');
  });

  test('gambar: jenis fail disemak, akses ikut zon', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const sub = (await (await op.get('/api/meta')).json()).substations[0];
    const { id } = await (await op.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: uniq('FOTO'), lat: 3.03, lng: 101.53 } })).json();
    const form = (buffer: Buffer, name = 'a.jpg') => ({ multipart: { file: { name, mimeType: 'image/jpeg', buffer }, pole_id: String(id), kind: 'profil' } });

    expect((await viewer.post('/api/photos', form(TINY_JPEG))).status()).toBe(403);
    expect((await op.post('/api/photos', form(Buffer.from('<script>alert(1)</script>')))).status()).toBe(415);
    const up = await op.post('/api/photos', form(TINY_JPEG));
    expect(up.status()).toBe(201);
    const photoId = (await up.json()).id;

    const got = await viewer.get(`/api/photos/${photoId}`);
    expect(got.status()).toBe(200);
    expect(got.headers()['content-type']).toBe('image/jpeg');
    expect(got.headers()['x-content-type-options']).toBe('nosniff');
    expect((await (await anon(playwright)).get(`/api/photos/${photoId}`)).status()).toBe(401);
    expect((await (await viewer.get(`/api/poles/${id}`)).json()).pole.photo_id).toBe(photoId);

    // Pengguna zon lain: 404, sama seperti gambar yang tidak wujud.
    const superAdmin = await apiAs(playwright, 'superadmin');
    const klu = (await (await superAdmin.get('/api/meta')).json()).zones.find((z: { name: string }) => z.name === 'KL UTARA');
    const username = `viewer.klu${Date.now().toString(36)}`;
    await superAdmin.post('/api/admin/users', { data: { username, name: 'Viewer KLU', role: 'viewer', zone_id: klu.id, password: 'Sementara#12345' } });
    const other = await apiAs(playwright, username, 'Sementara#12345');
    await other.post('/api/auth/password', { data: { current: 'Sementara#12345', next: 'Baharu#1234567' } });
    expect((await other.get(`/api/photos/${photoId}`)).status()).toBe(404);
    expect((await other.get('/api/photos/99999999')).status()).toBe(404);
  });
});

test.describe('lampu jalan', () => {
  test('daftar lampu pada tiang, rondaan padam -> peta gelap -> baiki -> menyala; kategori salah dan no berganda ditolak', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const admin = await apiAs(playwright, 'admin.sa');
    const admin2 = await apiAs(playwright, 'admin2.sa');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const sub = (await (await op.get('/api/meta')).json()).substations[0];
    const poleNo = uniq('HOS');
    const host = (await (await op.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: poleNo, lat: 3.0311, lng: 101.5311 } })).json()).id;

    const lampNo = uniq('LJ');
    const created = await op.post('/api/poles', {
      data: {
        asset_kind: 'lampu', substation_id: sub.id, no_tiang_rondaan: lampNo, host_pole_no: poleNo, lat: 3.03111, lng: 101.53111,
        lamp_type: 'LED', lamp_watt: 120, owner: 'PBT', account_no: '220099887766', arm_type: 'Lengan tunggal', arm_length_m: 1.5, feeder: 'FP UJI-1', control_type: 'Photocell',
      },
    });
    expect(created.status()).toBe(201);
    const id = (await created.json()).id;
    const profile = await (await viewer.get(`/api/poles/${id}`)).json();
    expect(profile.pole).toMatchObject({ asset_kind: 'lampu', host_pole_id: host, host_pole_no: poleNo, lamp_watt: 120, owner: 'PBT', feeder: 'FP UJI-1', status: 'baru' });
    expect((await (await viewer.get(`/api/poles/${host}`)).json()).lamps).toEqual([expect.objectContaining({ id, no_tiang_rondaan: lampNo })]);

    // Nombor sama dengan tiang dalam pencawang yang sama ditolak; tiang hos yang tiada ditolak.
    expect((await op.post('/api/poles', { data: { asset_kind: 'lampu', substation_id: sub.id, no_tiang_rondaan: poleNo, lat: 3.03, lng: 101.53 } })).status()).toBe(409);
    expect((await op.post('/api/poles', { data: { asset_kind: 'lampu', substation_id: sub.id, no_tiang_rondaan: uniq('LJ'), host_pole_no: 'TIADA-99', lat: 3.03, lng: 101.53 } })).status()).toBe(400);
    // Defect tiang tidak sah untuk lampu, dan sebaliknya.
    expect((await op.post(`/api/poles/${id}/rondaan`, { data: { defects: [{ category: 'PENGALIR_MIDSPAN' }] } })).status()).toBe(400);
    expect((await op.post(`/api/poles/${host}/rondaan`, { data: { defects: [{ category: 'LAMPU_PADAM' }] } })).status()).toBe(400);

    const geoRow = async () => ((await (await viewer.get('/api/poles/geo')).json()).poles as unknown[][]).find((r) => r[0] === id)!;
    expect(await geoRow()).toEqual(expect.arrayContaining([id]));
    expect((await geoRow()).slice(8)).toEqual([1, 1, host]); // lampu, menyala, tiang hos

    const r = await (await op.post(`/api/poles/${id}/rondaan`, { data: { note: 'Rondaan malam', defects: [{ category: 'LAMPU_PADAM', severity: 'tinggi' }] } })).json();
    const defectId = r.defect_ids[0];
    expect((await geoRow())[9]).toBe(0); // padam
    const p2 = await (await viewer.get(`/api/poles/${id}`)).json();
    expect(p2.pole.status).toBe('defect');
    expect(p2.defects[0]).toMatchObject({ category: 'LAMPU_PADAM', task_type: 'LAMPU' });
    expect((await (await viewer.get('/api/stats')).json()).lamps.out).toBeGreaterThan(0);

    await op.post(`/api/defects/${defectId}/start`, { data: {} });
    expect((await geoRow())[9]).toBe(0);
    await op.post(`/api/defects/${defectId}/complete`, { data: { note: 'Tukar mentol LED' } });
    expect((await geoRow())[9]).toBe(1); // dibaiki, menyala semula
    expect((await admin.post(`/api/defects/${defectId}/verify`, { data: {} })).status()).toBe(200);
    expect((await (await viewer.get(`/api/poles/${id}`)).json()).pole.status).toBe('ok');

    // Edit lampu: jenis aset tidak boleh ditukar; tiang hos boleh dibuang.
    expect((await admin.patch(`/api/poles/${id}`, { data: { lamp_watt: 90, host_pole_no: null } })).status()).toBe(200);
    const p3 = (await (await viewer.get(`/api/poles/${id}`)).json()).pole;
    expect(p3).toMatchObject({ lamp_watt: 90, host_pole_id: null, asset_kind: 'lampu' });
    await admin.patch(`/api/poles/${id}`, { data: { host_pole_id: host } });
    // Padam tiang hos: lampu kekal, pautan dibuang.
    expect((await admin2.delete(`/api/poles/${host}`)).status()).toBe(200);
    expect((await (await viewer.get(`/api/poles/${id}`)).json()).pole).toMatchObject({ host_pole_id: null, asset_kind: 'lampu' });
  });
});

test.describe('alat ganti', () => {
  test('mohon -> lulus (stok ditolak, kos dibekukan); pengasingan tugas, stok tak cukup dan zon dikuatkuasakan', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const bravo = await apiAs(playwright, 'op.bravo');
    const admin = await apiAs(playwright, 'admin.sa');
    const admin2 = await apiAs(playwright, 'admin2.sa');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const sku = `UJI-${Date.now().toString(36).toUpperCase()}`;

    // Katalog: hanya admin boleh tambah; SKU berganda ditolak.
    const product = { sku, name: 'Set stay wire ujian', unit: 'set', unit_price: 100, min_stock: 3, stock: 5, categories: ['TIANG_CONDONG'] };
    expect((await op.post('/api/stock/products', { data: product })).status()).toBe(403);
    const created = await admin.post('/api/stock/products', { data: product });
    expect(created.status()).toBe(201);
    const pid = (await created.json()).id;
    expect((await admin.post('/api/stock/products', { data: product })).status()).toBe(409);

    // Defect tiang condong pada tiang team ALPHA.
    const sub = (await (await op.get('/api/meta')).json()).substations[0];
    const pole = (await (await op.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: uniq('STOK'), lat: 3.0321, lng: 101.5321 } })).json()).id;
    const defect = (await (await op.post(`/api/poles/${pole}/rondaan`, { data: { defects: [{ category: 'TIANG_CONDONG' }] } })).json()).defect_ids[0];

    const ask = (ctx: typeof op, qty: number, extra: object = {}) => ctx.post('/api/stock/requests', { data: { defect_id: defect, items: [{ product_id: pid, qty }], ...extra } });
    expect((await ask(viewer, 1)).status()).toBe(403);
    expect((await ask(bravo, 1)).status()).toBe(403); // bukan tugasan team BRAVO
    const r1 = await ask(op, 3, { note: 'Ganti stay putus' });
    expect(r1.status()).toBe(201);
    const req1 = (await r1.json()).ids[0];
    const req2 = (await (await ask(admin, 4)).json()).ids[0];

    expect((await op.post(`/api/stock/requests/${req1}/approve`, { data: {} })).status()).toBe(403);
    expect((await admin.post(`/api/stock/requests/${req2}/approve`, { data: {} })).status()).toBe(403); // permohonan sendiri
    expect((await admin2.post(`/api/stock/requests/${req1}/approve`, { data: {} })).status()).toBe(200);
    expect((await admin2.post(`/api/stock/requests/${req1}/approve`, { data: {} })).status()).toBe(409); // sudah lulus
    const stockOf = async () => (await (await viewer.get(`/api/stock/products?q=${sku}`)).json()).rows[0];
    expect(await stockOf()).toMatchObject({ stock: 2, reserved: 4 });

    // Stok tidak cukup untuk 4 unit: ditolak, tiada perubahan. Selepas terima stok, boleh diluluskan.
    expect((await admin2.post(`/api/stock/requests/${req2}/approve`, { data: {} })).status()).toBe(409);
    expect((await admin.post(`/api/stock/products/${pid}/adjust`, { data: { delta: -10, note: 'kiraan' } })).status()).toBe(409);
    expect((await admin.post(`/api/stock/products/${pid}/receive`, { data: { qty: 10, unit_price: 120, ref: 'PO-123' } })).status()).toBe(200);
    expect((await admin2.post(`/api/stock/requests/${req2}/approve`, { data: {} })).status()).toBe(200);
    expect(await stockOf()).toMatchObject({ stock: 8, reserved: 0, unit_price: 120 });

    // Tolak perlu sebab; batal oleh pemohon.
    const req3 = (await (await ask(op, 1)).json()).ids[0];
    expect((await admin.post(`/api/stock/requests/${req3}/reject`, { data: {} })).status()).toBe(400);
    expect((await admin.post(`/api/stock/requests/${req3}/reject`, { data: { note: 'Guna stok lama' } })).status()).toBe(200);
    const req4 = (await (await ask(op, 1)).json()).ids[0];
    expect((await op.post(`/api/stock/requests/${req4}/cancel`, { data: {} })).status()).toBe(200);

    // Profil: harga dibekukan semasa lulus (100 untuk yang pertama, 120 selepas harga baharu), timeline direkod.
    const profile = await (await viewer.get(`/api/poles/${pole}`)).json();
    const byId = Object.fromEntries(profile.materials.map((m: { id: number }) => [m.id, m]));
    expect(byId[req1]).toMatchObject({ status: 'lulus', qty: 3, unit_price: 100, requested_by_name: expect.any(String) });
    expect(byId[req2]).toMatchObject({ status: 'lulus', qty: 4, unit_price: 120 });
    expect(byId[req3]).toMatchObject({ status: 'ditolak', decision_note: 'Guna stok lama' });
    expect(byId[req4]).toMatchObject({ status: 'batal' });
    const stages = profile.events.map((e: { stage: string }) => e.stage);
    expect(stages.filter((s: string) => s === 'BAHAN_LULUS')).toHaveLength(2);
    expect(stages).toContain('BAHAN_TOLAK');

    const moves = (await (await viewer.get(`/api/stock/moves?product_id=${pid}`)).json()).rows.map((m: { kind: string; delta: number }) => [m.kind, m.delta]);
    expect(moves).toEqual([['keluar', -4], ['terima', 10], ['keluar', -3], ['terima', 5]]);
    expect((await (await viewer.get('/api/stats')).json()).stock.cost_30d).toBeGreaterThanOrEqual(3 * 100 + 4 * 120);

    // Defect yang sudah ditutup tidak boleh dimohon bahan.
    await op.post(`/api/defects/${defect}/start`, { data: {} });
    await op.post(`/api/defects/${defect}/complete`, { data: {} });
    await admin.post(`/api/defects/${defect}/verify`, { data: {} });
    expect((await ask(op, 1)).status()).toBe(409);

    // Zon lain tidak nampak produk ini dan tidak boleh sentuhnya.
    const superAdmin = await apiAs(playwright, 'superadmin');
    const klu = (await (await superAdmin.get('/api/meta')).json()).zones.find((z: { name: string }) => z.name === 'KL UTARA');
    const username = `admin.klu${Date.now().toString(36)}`;
    await superAdmin.post('/api/admin/users', { data: { username, name: 'Admin KLU', role: 'admin', zone_id: klu.id, password: 'Sementara#12345' } });
    const other = await apiAs(playwright, username, 'Sementara#12345');
    await other.post('/api/auth/password', { data: { current: 'Sementara#12345', next: 'Baharu#1234567' } });
    expect((await (await other.get(`/api/stock/products?q=${sku}`)).json()).rows).toHaveLength(0);
    expect((await other.post(`/api/stock/products/${pid}/receive`, { data: { qty: 1 } })).status()).toBe(404);
    expect((await other.post('/api/stock/requests', { data: { defect_id: defect, items: [{ product_id: pid, qty: 1 }] } })).status()).toBe(404);
  });
});

test.describe('data', () => {
  test('import: semakan dahulu, kemudian import; ulang import tidak mengganda', async ({ playwright }) => {
    const admin = await apiAs(playwright, 'admin.sa');
    const kod = `IMP${Date.now().toString(36).toUpperCase()}`;
    const row = (no: string, extra: object = {}) => ({ pencawang: 'PE UJIAN IMPORT', kod, team: 'ECHO', no_rondaan: no, lat: 3.05, lng: 101.52, defects: [], ...extra });
    const rows = [row('N 1', { defects: ['TIANG_REPUT'] }), row('N 2'), row('N 2'), { ...row('N 3'), lat: 999 }];

    const dry = await (await admin.post('/api/import', { data: { dry_run: true, rows } })).json();
    expect(dry).toMatchObject({ inserted: 2, updated: 0, errors: 2 });
    expect(dry.new_substations).toHaveLength(1);
    expect((await (await admin.get(`/api/poles?q=${kod}`)).json()).total).toBe(0); // semakan tidak menulis apa-apa

    const done = await (await admin.post('/api/import', { data: { dry_run: false, rows } })).json();
    expect(done).toMatchObject({ inserted: 2, updated: 0, errors: 2 });
    const list = (await (await admin.get(`/api/poles?q=${kod}`)).json()).rows;
    expect(list).toHaveLength(2);
    expect(list.find((p: { no_tiang_rondaan: string }) => p.no_tiang_rondaan === 'N 1')).toMatchObject({ status: 'defect', open_defects: 1, team_name: 'ECHO' });
    expect(list.find((p: { no_tiang_rondaan: string }) => p.no_tiang_rondaan === 'N 2')).toMatchObject({ status: 'baru', open_defects: 0 });

    const again = await (await admin.post('/api/import', { data: { dry_run: false, rows } })).json();
    expect(again).toMatchObject({ inserted: 0, updated: 2 });
    expect((await (await admin.get(`/api/poles?q=${kod}`)).json()).total).toBe(2);
  });

  test('eksport CSV dan statistik sepadan dengan data', async ({ playwright }) => {
    const viewer = await apiAs(playwright, 'viewer.sa');
    const csv = await (await viewer.get('/api/export.csv')).text();
    const lines = csv.trim().split('\r\n');
    expect(lines[0]).toContain('NAMA PENCAWANG,MAINHEAD,TEAM,FUNCTIONAL LOCATION,KOD PENCAWANG,No Tiang RONDAAN');
    const stats = await (await viewer.get('/api/stats')).json();
    const geo = await (await viewer.get('/api/poles/geo')).json();
    // Payload peta mengandungi tiang (indeks jenis 0) dan lampu jalan (1); statistik mengira berasingan.
    const poles = geo.poles.filter((r: unknown[]) => r[8] === 0).length;
    const lamps = geo.poles.filter((r: unknown[]) => r[8] === 1).length;
    expect(stats.total_poles).toBe(poles);
    expect(stats.lamps.total).toBe(lamps);
    expect(stats.lamps.out).toBe(geo.poles.filter((r: unknown[]) => r[8] === 1 && r[9] === 0).length);
    expect(lines.length - 1).toBe(poles);
    expect(stats.total_poles).toBeGreaterThan(1000);
    expect(lamps).toBeGreaterThan(300);

    const lampCsv = (await (await viewer.get('/api/export.csv?kind=lampu')).text()).trim().split('\r\n');
    expect(lampCsv[0]).toContain('NAMA PENCAWANG,MAINHEAD,TEAM,FUNCTIONAL LOCATION,KOD PENCAWANG,FEEDER PILLAR,No LAMPU,No TIANG HOS');
    expect(lampCsv[0]).toContain('STATUS,TAG,MENYALA,');
    expect(lampCsv[0]).toContain('LAMPU - Padam/Berkelip,LAMPU - Menyala Siang');
    expect(lampCsv[0]).not.toContain('PENGALIR');
    expect(lampCsv.length - 1).toBe(lamps);
  });

  test('import lampu jalan: dipaut ke tiang hos; no yang dipakai tiang ditolak', async ({ playwright }) => {
    const admin = await apiAs(playwright, 'admin.sa');
    const kod = `LJI${Date.now().toString(36).toUpperCase()}`;
    // Tiang hos diimport dahulu.
    await admin.post('/api/import', { data: { dry_run: false, rows: [{ pencawang: 'PE UJIAN LAMPU', kod, no_rondaan: 'N 1', lat: 3.05, lng: 101.52, defects: [] }] } });
    const lamp = (no: string, extra: object = {}) => ({ pencawang: 'PE UJIAN LAMPU', kod, no_rondaan: no, lat: 3.05001, lng: 101.52001, defects: [], lamp_type: 'LED', lamp_watt: 90, owner: 'PBT', ...extra });
    const rows = [
      lamp('LJ 1', { host_no: 'N 1', feeder: 'FP 1', defects: ['LAMPU_PADAM'] }),
      lamp('LJ 2'),
      lamp('N 1'), // no sudah dipakai oleh tiang
      lamp('LJ 3', { host_no: 'N 99' }), // tiang hos tiada
      lamp('LJ 4', { defects: ['PENGALIR_MIDSPAN'] }), // defect tiang, bukan lampu
    ];
    const done = await (await admin.post('/api/import', { data: { kind: 'lampu', dry_run: false, rows } })).json();
    expect(done).toMatchObject({ inserted: 2, updated: 0, errors: 3 });
    const msgs = done.results.filter((r: { action: string }) => r.action === 'ralat').map((r: { message: string }) => r.message).join(' | ');
    expect(msgs).toContain('sudah digunakan oleh tiang');
    expect(msgs).toContain('N 99');
    expect(msgs).toContain('tidak sah untuk lampu');

    const list = (await (await admin.get(`/api/poles?q=${kod}&kind=lampu`)).json()).rows;
    expect(list).toHaveLength(2);
    const lj1 = list.find((r: { no_tiang_rondaan: string }) => r.no_tiang_rondaan === 'LJ 1');
    expect(lj1).toMatchObject({ asset_kind: 'lampu', host_pole_no: 'N 1', feeder: 'FP 1', lamp_watt: 90, status: 'defect', lit: 0 });
    const board = await (await admin.get('/api/defects/board?task_type=LAMPU')).json();
    expect(board.columns.belum.some((d: { pole_id: number }) => d.pole_id === lj1.id)).toBe(true);
    expect((await (await admin.get(`/api/poles?q=${kod}&kind=tiang`)).json()).total).toBe(1);
    // Ulang import: dikemas kini, tidak diganda.
    const again = await (await admin.post('/api/import', { data: { kind: 'lampu', dry_run: false, rows: rows.slice(0, 2) } })).json();
    expect(again).toMatchObject({ inserted: 0, updated: 2 });
  });

  test('lakaran PE: semua tiang pencawang dengan sambungan tiang sebelum', async ({ playwright }) => {
    const viewer = await apiAs(playwright, 'viewer.sa');
    const sub = (await (await viewer.get('/api/meta')).json()).substations[0];
    const res = await viewer.get(`/api/poles/schematic?substation_id=${sub.id}`);
    expect(res.status()).toBe(200);
    const data = await res.json();
    expect(data.substation).toMatchObject({ id: sub.id, code: sub.code });
    expect(data.substation.zone_id).toBeUndefined();
    // Lakaran rangkaian melukis tiang sahaja (indeks jenis 0); lampu jalan tidak dimasukkan.
    const geo = (await (await viewer.get('/api/poles/geo')).json()).poles.filter((r: unknown[]) => r[5] === sub.id && r[8] === 0);
    expect(data.poles).toHaveLength(geo.length);
    expect(data.poles.some((p: { prev: number | null }) => p.prev !== null)).toBe(true);
    expect((await viewer.get('/api/poles/schematic?substation_id=999999')).status()).toBe(404);
    expect((await viewer.get('/api/poles/schematic')).status()).toBe(400);
  });
});
