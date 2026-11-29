import { type APIRequestContext, expect, test } from '@playwright/test';
import { TINY_JPEG, apiAs, stubTiles, uiLogin } from './helpers';

const uniq = (p: string) => `${p} ${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const PDF = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n');

/** Tiang baharu team ALPHA dengan satu defect terbuka. */
async function poleWithDefect(op: APIRequestContext, category = 'TIANG_CONDONG') {
  const sub = (await (await op.get('/api/meta')).json()).substations[0];
  const { id } = await (await op.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: uniq('PART'), lat: 3.031, lng: 101.531 } })).json();
  const defectId = (await (await op.post(`/api/poles/${id}/rondaan`, { data: { defects: [{ category }] } })).json()).defect_ids[0];
  return { poleId: id as number, defectId: defectId as number };
}

test.describe('pembelian part', () => {
  test('katalog: hanya admin urus, ikut zon', async ({ playwright }) => {
    const admin = await apiAs(playwright, 'admin.sa');
    const op = await apiAs(playwright, 'op.alpha');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const code = `UJI-${Date.now().toString(36).toUpperCase()}`;
    const body = { code, name: 'Part ujian', unit: 'unit', unit_price_sen: 1250 };
    expect((await viewer.post('/api/parts', { data: body })).status()).toBe(403);
    expect((await op.post('/api/parts', { data: body })).status()).toBe(403);
    expect((await admin.post('/api/parts', { data: { ...body, unit_price_sen: -1 } })).status()).toBe(400);
    const made = await admin.post('/api/parts', { data: { ...body, zone_id: 999 } }); // zon klien diabaikan untuk admin
    expect(made.status()).toBe(201);
    const { id } = await made.json();
    expect((await admin.post('/api/parts', { data: body })).status()).toBe(409);
    expect((await (await op.get('/api/parts')).json()).parts.some((p: { id: number }) => p.id === id)).toBe(true);
    expect((await admin.patch(`/api/parts/${id}`, { data: { active: false } })).status()).toBe(200);
    expect((await (await op.get('/api/parts')).json()).parts.some((p: { id: number }) => p.id === id)).toBe(false);
    expect((await (await admin.get('/api/parts?all=1')).json()).parts.some((p: { id: number }) => p.id === id)).toBe(true);
  });

  test('mohon -> lulus -> beli -> terima; defect tak boleh siap selagi part belum diterima', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const bravo = await apiAs(playwright, 'op.bravo');
    const admin = await apiAs(playwright, 'admin.sa');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const { poleId, defectId } = await poleWithDefect(op);
    const parts = (await (await op.get('/api/parts')).json()).parts as { id: number; code: string; unit_price_sen: number }[];
    const [a, b] = parts;
    expect(a && b).toBeTruthy();

    const req = { defect_id: defectId, note: 'tiang perlu diganti', items: [{ part_id: a.id, qty: 2 }, { part_id: b.id, qty: 3 }, { part_id: a.id, qty: 1, unit_price_sen: 1 }] };
    expect((await viewer.post('/api/purchases', { data: req })).status()).toBe(403);
    expect((await bravo.post('/api/purchases', { data: req })).status()).toBe(403); // bukan team bravo
    expect((await op.post('/api/purchases', { data: { ...req, items: [] } })).status()).toBe(400);
    const created = await op.post('/api/purchases', { data: req });
    expect(created.status()).toBe(201);
    const { id, total_sen } = await created.json();
    // Harga dari katalog pelayan; part sama digabung (2 + 1).
    expect(total_sen).toBe(3 * a.unit_price_sen + 3 * b.unit_price_sen);

    await op.post(`/api/defects/${defectId}/start`, { data: {} });
    const blocked = await op.post(`/api/defects/${defectId}/complete`, { data: {} });
    expect(blocked.status()).toBe(409);
    expect((await blocked.json()).error).toBe('parts_pending');

    expect((await op.post(`/api/purchases/${id}/approve`, { data: {} })).status()).toBe(403);
    expect((await admin.post(`/api/purchases/${id}/buy`, { data: { supplier: 'X Sdn Bhd', po_no: '1' } })).status()).toBe(409); // belum lulus
    expect((await admin.post(`/api/purchases/${id}/approve`, { data: { note: 'ok' } })).status()).toBe(200);
    expect((await admin.post(`/api/purchases/${id}/approve`, { data: {} })).status()).toBe(409);
    expect((await op.post(`/api/purchases/${id}/cancel`, { data: { note: 'x' } })).status()).toBe(403); // pemohon tak boleh batal selepas lulus
    expect((await admin.post(`/api/purchases/${id}/buy`, { data: { supplier: 'X' } })).status()).toBe(400);
    expect((await admin.post(`/api/purchases/${id}/buy`, { data: { supplier: 'Elektrik Jaya Sdn Bhd', po_no: 'PO-2026-001', po_date: '2026-11-28' } })).status()).toBe(200);
    expect((await bravo.post(`/api/purchases/${id}/receive`, { data: {} })).status()).toBe(403);
    expect((await op.post(`/api/purchases/${id}/receive`, { data: { note: 'lengkap' } })).status()).toBe(200);

    expect((await op.post(`/api/defects/${defectId}/complete`, { data: {} })).status()).toBe(200);

    const detail = await (await viewer.get(`/api/purchases/${id}`)).json();
    expect(detail).toMatchObject({ status: 'diterima', supplier: 'Elektrik Jaya Sdn Bhd', po_no: 'PO-2026-001', received_by_name: 'Operator Alpha', total_sen });
    expect(detail.items).toHaveLength(2);
    const profile = await (await viewer.get(`/api/poles/${poleId}`)).json();
    expect(profile.purchases.map((p: { id: number }) => p.id)).toEqual([id]);
    const stages = profile.events.map((e: { stage: string }) => e.stage);
    for (const s of ['PART_MOHON', 'PART_LULUS', 'PART_DIBELI', 'PART_DITERIMA']) expect(stages).toContain(s);

    const stats = await (await viewer.get('/api/purchases/stats')).json();
    expect(stats.by_status.find((s: { status: string }) => s.status === 'diterima').total_sen).toBeGreaterThanOrEqual(total_sen);
    expect(stats.monthly.reduce((x: number, m: { total_sen: number }) => x + m.total_sen, 0)).toBeGreaterThanOrEqual(total_sen);
    const csv = await (await viewer.get('/api/purchases/export.csv')).text();
    expect(csv).toContain(`PB-${String(id).padStart(5, '0')}`);
    expect((await op.get('/api/purchases/export.csv')).status()).toBe(403);
  });

  test('pengasingan tugas, tolak & batal, defect ditutup', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const admin = await apiAs(playwright, 'admin.sa');
    const admin2 = await apiAs(playwright, 'admin2.sa');
    const { defectId } = await poleWithDefect(op, 'IKLAN_HARAM');
    const part = (await (await op.get('/api/parts')).json()).parts[0];
    const mk = async (ctx: APIRequestContext) => (await (await ctx.post('/api/purchases', { data: { defect_id: defectId, items: [{ part_id: part.id, qty: 1 }] } })).json()).id as number;

    const own = await mk(admin);
    const self = await admin.post(`/api/purchases/${own}/approve`, { data: {} });
    expect(self.status()).toBe(403);
    expect((await self.json()).message).toContain('sendiri');
    expect((await admin2.post(`/api/purchases/${own}/reject`, { data: {} })).status()).toBe(400); // sebab wajib
    expect((await admin2.post(`/api/purchases/${own}/reject`, { data: { note: 'harga terlalu tinggi' } })).status()).toBe(200);

    const mine = await mk(op);
    expect((await op.post(`/api/purchases/${mine}/cancel`, { data: { note: 'salah pilih part' } })).status()).toBe(200);
    expect((await op.post(`/api/purchases/${mine}/receive`, { data: {} })).status()).toBe(409);

    // Ditolak & dibatalkan tidak menyekat kerja siap.
    await op.post(`/api/defects/${defectId}/start`, { data: {} });
    expect((await op.post(`/api/defects/${defectId}/complete`, { data: {} })).status()).toBe(200);
    expect((await op.post('/api/purchases', { data: { defect_id: defectId, items: [{ part_id: part.id, qty: 1 }] } })).status()).toBe(409);
  });

  test('lampiran: jenis fail disemak, PDF dimuat turun, akses ikut zon', async ({ playwright }) => {
    const op = await apiAs(playwright, 'op.alpha');
    const bravo = await apiAs(playwright, 'op.bravo');
    const viewer = await apiAs(playwright, 'viewer.sa');
    const { defectId } = await poleWithDefect(op, 'PENGALIR_MIDSPAN');
    const part = (await (await op.get('/api/parts')).json()).parts[0];
    const { id } = await (await op.post('/api/purchases', { data: { defect_id: defectId, items: [{ part_id: part.id, qty: 4 }] } })).json();
    const form = (buffer: Buffer, name: string, kind = 'sebut_harga') => ({ multipart: { file: { name, mimeType: 'application/octet-stream', buffer }, kind } });

    expect((await viewer.post(`/api/purchases/${id}/files`, form(PDF, 'a.pdf'))).status()).toBe(403);
    expect((await bravo.post(`/api/purchases/${id}/files`, form(PDF, 'a.pdf'))).status()).toBe(403);
    expect((await op.post(`/api/purchases/${id}/files`, form(Buffer.from('<html><script>1</script>'), 'x.pdf'))).status()).toBe(415);
    expect((await op.post(`/api/purchases/${id}/files`, form(PDF, 'a.pdf', 'jahat'))).status()).toBe(400);
    const up = await op.post(`/api/purchases/${id}/files`, form(PDF, 'sebut harga <1>.pdf'));
    expect(up.status()).toBe(201);
    expect((await op.post(`/api/purchases/${id}/files`, form(TINY_JPEG, 'resit.jpg', 'resit'))).status()).toBe(201);
    const fileId = (await up.json()).id;

    const got = await viewer.get(`/api/purchases/files/${fileId}`);
    expect(got.status()).toBe(200);
    expect(got.headers()['content-type']).toBe('application/pdf');
    expect(got.headers()['content-disposition']).toMatch(/^attachment; filename="sebut harga _1_.pdf"$/);
    const detail = await (await viewer.get(`/api/purchases/${id}`)).json();
    expect(detail.files.map((f: { kind: string }) => f.kind)).toEqual(['sebut_harga', 'resit']);

    const superAdmin = await apiAs(playwright, 'superadmin');
    const klu = (await (await superAdmin.get('/api/meta')).json()).zones.find((z: { name: string }) => z.name === 'KL UTARA');
    const username = `viewer.part${Date.now().toString(36)}`;
    await superAdmin.post('/api/admin/users', { data: { username, name: 'Viewer KLU', role: 'viewer', zone_id: klu.id, password: 'Sementara#12345' } });
    const other = await apiAs(playwright, username, 'Sementara#12345');
    await other.post('/api/auth/password', { data: { current: 'Sementara#12345', next: 'Baharu#1234567' } });
    expect((await other.get(`/api/purchases/files/${fileId}`)).status()).toBe(404);
    expect((await other.get(`/api/purchases/${id}`)).status()).toBe(404);
    expect((await (await other.get('/api/purchases')).json()).total).toBe(0);
  });

  test('UI: operator mohon part dari profil tiang; admin lulus di halaman Pembelian Part', async ({ browser, playwright }) => {
    const opApi = await apiAs(playwright, 'op.alpha');
    const { poleId, defectId } = await poleWithDefect(opApi, 'TIANG_REPUT');

    const opPage = await browser.newPage();
    await stubTiles(opPage);
    await uiLogin(opPage, 'op.alpha');
    await opPage.goto(`/tiang/${poleId}`);
    await opPage.getByRole('tab', { name: /Defect/ }).click();
    await opPage.getByTestId('defect-request-part').click();
    const form = opPage.getByTestId('purchase-form');
    await form.getByTestId('purchase-part').first().selectOption({ index: 1 });
    await form.getByTestId('purchase-qty').first().fill('2');
    await expect(form.getByTestId('purchase-total')).not.toHaveText('RM 0.00');
    await opPage.getByTestId('purchase-submit').click();
    await expect(opPage.getByText(/dihantar untuk kelulusan/)).toBeVisible();
    await expect(opPage.getByTestId('parts-pending')).toContainText('Menunggu part (1)');
    await opPage.close();

    const purchase = (await (await opApi.get(`/api/purchases?defect_id=${defectId}`)).json()).rows[0];
    const page = await browser.newPage();
    await stubTiles(page);
    await uiLogin(page, 'admin.sa');
    await page.goto('/pembelian');
    await page.getByLabel('Cari permohonan').fill(`PB-${String(purchase.id).padStart(5, '0')}`);
    await page.getByTestId('purchase-card').first().click();
    await page.getByTestId('purchase-approve').click();
    await page.getByTestId('purchase-confirm').click();
    await expect(page.getByText('Permohonan diluluskan')).toBeVisible();
    await page.getByTestId('purchase-buy').click();
    await page.getByTestId('buy-supplier').fill('Kedai Elektrik Ujian');
    await page.getByTestId('buy-po').fill('PO-UI-1');
    await page.getByTestId('purchase-confirm').click();
    await expect(page.getByTestId('purchase-detail')).toContainText('Kedai Elektrik Ujian');

    await page.goto('/dashboard');
    await expect(page.getByTestId('part-cost')).toContainText('Kos sebenar');
    await page.close();
  });
});
