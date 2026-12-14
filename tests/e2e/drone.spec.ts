import { test, expect } from '@playwright/test';
import { apiAs, stubTiles, uiLogin } from './helpers';
import { chunkSize, type Overview, type Detail } from '../../shared/drone';

test('Misi drone, sambung R2, kawalan akses dan pengesahan serentak', async ({ playwright, page }) => {
  const admin = await apiAs(playwright, 'admin.sa');
  const op = await apiAs(playwright, 'op.alpha');
  const other = await apiAs(playwright, 'op.bravo');
  const viewer = await apiAs(playwright, 'viewer.sa');
  const zone = (await (await admin.get('/api/meta')).json()).zones[0].id;
  const root = '/api/drone';
  const info: Overview = await (await admin.get(root + '?zone=' + zone)).json();
  const pilot = info.pilots.find((p) => p.name.includes('Alpha'))!;
  const asset = info.assets.find((a) => a.team_id === pilot.team_id && a.asset_kind === 'tiang')!.id;
  const post = async (path: string, data: object, client = admin) => {
    const response = await client.post(root + path, { data });
    expect(response.ok(), path + ' ' + (await response.text())).toBeTruthy();
    return response.json();
  };
  expect((await admin.get(root + '?zone=99999')).status()).toBe(404);
  await post('/pilot', { zone, user: pilot.id });
  const drone = (await post('/fleet', { zone, name: 'Ujian', model: 'Model ujian', camera: 'RGB' })).id;
  const flight_at = new Date().toISOString();
  const mid = (await post('/missions', { zone, pilot: pilot.id, area: 'Misi E2E', flight_at, assets: [asset], drone }))
    .id;
  const base = '/' + mid;
  expect((await other.get(root + base)).status()).toBe(404);
  expect((await viewer.post(root + base + '/upload', { data: {} })).status()).toBe(403);
  await post(
    base + '/track',
    [
      [101, 3, flight_at],
      [101.1, 3.1, flight_at],
    ],
    op,
  );
  const file = {
    name: 'test.jpg',
    mime: 'image/jpeg',
    size: chunkSize + 1,
    captured: flight_at,
    night: false,
    lat: null,
    lng: null,
    fingerprint: 'a'.repeat(64),
  };
  const rid = (await post(base + '/upload', file, op)).id;
  const media = base + '/media/' + rid;
  const bytes = Buffer.alloc(chunkSize);
  bytes.set([255, 216, 255]);
  expect((await op.put(root + media + '/1', { data: bytes })).status()).toBe(200);
  expect((await post(base + '/upload', file, op)).parts).toEqual([1]);
  expect((await op.put(root + media + '/2', { data: Buffer.alloc(1) })).status()).toBe(200);
  await post(media + '/finish', {}, op);
  expect((await op.get(root + media, { headers: { Range: 'bytes=0-99' } })).status()).toBe(206);
  const processor = '/api/drone-processor/';
  expect((await op.post(processor + 'claim', { data: {} })).status()).toBe(403);
  const headers = { Authorization: 'Bearer local-test-only-drone-processor-token' };
  let lease = '';
  await expect
    .poll(
      async () => {
        const job = await (await admin.post(processor + 'claim', { headers, data: {} })).json();
        lease = job?.lease;
        return !!lease;
      },
      { timeout: 15000 },
    )
    .toBe(true);
  expect((await admin.get(processor + lease, { headers })).status()).toBe(200);
  const report = {
    type: 'done',
    version: 'test-only',
    assessment: 'ujian',
    findings: [
      { category: 'TIANG_PATAH', confidence: 0.91, severity: 'tinggi', seconds: 0, box: [0.1, 0.2, 0.6, 0.7] },
    ],
  };
  expect((await admin.post(processor + lease, { headers, data: report })).status()).toBe(200);
  expect((await admin.post(processor + lease, { headers, data: report })).status()).toBe(404);
  const ai: Detail = await (await admin.get(root + base)).json();
  expect(ai.findings[0].confidence).toBe(0.91);
  expect(JSON.parse(ai.findings[0].box!)).toEqual(report.findings[0].box);
  await post(base + '/review/' + ai.findings[0].id, { status: 'rejected', reason: 'Ujian' });
  const form = { asset, category: 'TIANG_PATAH', severity: 'tinggi', seconds: 0, note: 'Ujian' };
  const ids = await Promise.all([0, 1].map(async () => (await post(media + '/findings', form, op)).id));
  const review = base + '/review/';
  const data = { ...form, status: 'confirmed', reason: 'Semakan' };
  expect((await op.post(root + review + ids[0], { data })).status()).toBe(403);
  await Promise.all(ids.map((id) => post(review + id, data)));
  expect((await admin.post(root + review + ids[0], { data })).status()).toBe(409);
  const result: Detail = await (await admin.get(root + base)).json();
  expect(result.findings[0].defect_id).toBeTruthy();
  expect(result.findings[0].defect_id).toBe(result.findings[1].defect_id);
  expect(result.assets[0].inspected).toBe(1);
  await stubTiles(page);
  await uiLogin(page, 'admin.sa');
  await page.getByText('Pemeriksaan Drone').first().click();
  await expect(page.getByText(/Misi E2E/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Laporan', exact: true }).click();
  await expect(page.getByText(/Laporan misi/)).toBeVisible();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Excel' }).click();
  expect((await download).suggestedFilename()).toContain('.xlsx');
  await page.getByRole('button', { name: 'Galeri', exact: true }).click();
  const png = await page.screenshot();
  await page.locator('input[name=file]').setInputFiles({ name: 'foto.png', mimeType: 'image/png', buffer: png });
  await expect(page.locator('input[name=captured]')).not.toHaveValue('');
  await page.getByRole('button', { name: 'Muat naik', exact: true }).click();
  await expect(page.getByText('foto.png', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Peta 3D', exact: true }).click();
  await expect(page.locator('.maplibregl-marker').first()).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText('Senarai semak aset')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
