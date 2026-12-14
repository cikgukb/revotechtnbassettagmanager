import { expect, test } from '@playwright/test';
import { PASSWORD, TINY_PNG, apiAs, stubTiles, uiLogin, waitForMap } from './helpers';

type Pt = { id: number; lat: number; lng: number; s: number; no: string };

test.beforeEach(async ({ page }) => {
  await stubTiles(page);
});

test('log masuk salah ditolak; betul masuk ke peta', async ({ page }) => {
  await uiLogin(page, 'viewer.sa', 'salah-sama-sekali');
  await expect(page.getByRole('alert')).toContainText('salah');
  await page.fill('input[type=password]', PASSWORD);
  await page.click('button[type=submit]');
  await waitForMap(page, 1000);
  await expect(page.getByTestId('pole-total')).toContainText('tiang');
});

test('panel peta boleh dilipat tanpa hilang tapisan dan peta boleh diputar 360°', async ({ page }) => {
  await uiLogin(page, 'admin.sa');
  await waitForMap(page, 1000);
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const search = page.getByLabel('Cari tiang atau lampu');
  await page.getByTestId('filter-problem').click();
  await search.fill('A');
  await button('Kecilkan carian dan tapisan').click();
  await expect(search).toBeHidden();
  await expect(page.getByTestId('pole-total')).toBeHidden();
  await button('Buka carian dan tapisan').click();
  await expect(search).toHaveValue('A');
  await expect(page.getByTestId('filter-problem')).toHaveAttribute('aria-pressed', 'true');
  const north = button('Kembali ke utara');
  await north.click();
  await expect(north).toHaveText('0°');
  await page.evaluate(() => {
    const w = window as any;
    w.angles = [];
    w.__poleMap.map.on('rotate', () => w.angles.push(w.__poleMap.map.getBearing()));
  });
  for (let i = 1; i <= 12; i++) {
    await button('Putar kanan 30°').click();
    await expect(north).toHaveText((30 * i) % 360 + '°');
  }
  expect(await page.evaluate(() => (window as any).angles.some((a: number) => a > 1 && a < 29))).toBe(true);
  await button('Putar kanan 30°').evaluate((el) => {
    for (let i = 0; i < 9; i++) (el as HTMLButtonElement).click();
  });
  await expect(north).toHaveText('270°');
  await north.click();
  await expect(north).toHaveText('0°');
  await page.setViewportSize({ width: 320, height: 680 });
  await button('Kecilkan carian dan tapisan').click();
  await button('Putar kiri 30°').click();
  await expect(north).toHaveText('330°');
  await north.click();
  await expect(north).toHaveText('0°');
  await button('Buka carian dan tapisan').click();
  await expect(search).toBeVisible();
});

test('peta 3D: kluster, klik tiang buka profil yang betul, tapis bermasalah', async ({ page }) => {
  await uiLogin(page, 'viewer.sa');
  await waitForMap(page, 1000);
  expect(await page.evaluate(() => !!document.createElement('canvas').getContext('webgl2'))).toBe(true);
  // Viewer tiada butang daftar tiang.
  await expect(page.getByTestId('add-pole')).toHaveCount(0);

  const settle = () => page.waitForTimeout(1500);
  // Zum jauh: tiang dikumpul dalam kluster.
  await page.evaluate(() => (window as any).__poleMap.map.jumpTo({ zoom: 12.5, pitch: 0, bearing: 0 }));
  await settle();
  expect(await page.evaluate(() => (window as any).__poleMap.map.queryRenderedFeatures({ layers: ['cluster'] }).length)).toBeGreaterThan(0);

  // Zum dekat pada satu tiang bermasalah: tiang 3D dilukis, dan klik membuka profil tiang itu.
  const target: Pt = await page.evaluate(() => {
    const pm = (window as any).__poleMap;
    const p = [...pm.all.values()].find((x: any) => x.s === 2 && x.k === 0);
    pm.map.jumpTo({ center: [p.lng, p.lat], zoom: 18.4, pitch: 60, bearing: -20 });
    return p;
  });
  await settle();
  expect(await page.evaluate(() => (window as any).__poleMap.map.queryRenderedFeatures({ layers: ['poles-3d'] }).length)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as any).__poleMap.map.queryRenderedFeatures({ layers: ['beacon'] }).length)).toBeGreaterThan(0);
  const pt = await page.evaluate((p) => {
    const q = (window as any).__poleMap.map.project([p.lng, p.lat]);
    const r = document.querySelector('[data-testid=map]')!.getBoundingClientRect();
    return { x: r.left + q.x, y: r.top + q.y };
  }, target);
  await page.mouse.click(pt.x, pt.y);
  await expect(page.getByTestId('pole-no')).toHaveText(target.no);
  await expect(page).toHaveURL(new RegExp(`tiang=${target.id}`));
  await expect(page.getByTestId('pole-profile')).toContainText('Belum disenggara');
  // Tab Stages menunjukkan timeline; tab Tag QR menjana kod QR.
  await page.getByRole('tab', { name: /Stages/ }).click();
  await expect(page.getByTestId('timeline')).toContainText('Defect dilapor');
  await page.getByRole('tab', { name: 'Tag QR' }).click();
  await expect(page.getByTestId('qr-image')).toBeVisible();
  // Viewer tiada butang tindakan.
  await expect(page.getByTestId('btn-rondaan')).toHaveCount(0);
  await page.getByTestId('profile-close').click();

  // Tapisan "bermasalah sahaja" mengurangkan tiang yang dilukis kepada yang berstatus 2..4.
  const problem = await page.evaluate(() => [...(window as any).__poleMap.all.values()].filter((x: any) => x.s >= 2).length);
  await page.getByTestId('filter-problem').click();
  await expect.poll(() => page.evaluate(() => (window as any).__poleMap.visibleCount)).toBe(problem);
});

test('layer lampu jalan: togol, kesan cahaya, klik lampu buka profil lampu', async ({ page }) => {
  await uiLogin(page, 'viewer.sa');
  await waitForMap(page, 1000);
  await expect(page.getByTestId('lamp-total')).toContainText('lampu');
  const settle = () => page.waitForTimeout(1500);
  const count = () => page.evaluate(() => (window as any).__poleMap.visibleCount as number);
  const lamps = await page.evaluate(() => [...(window as any).__poleMap.all.values()].filter((x: any) => x.k === 1).length);
  const all = await count();
  expect(lamps).toBeGreaterThan(300);

  // Matikan layer lampu: hanya tiang dipapar. Hidupkan semula.
  await page.getByTestId('layer-lampu').click();
  await expect.poll(count).toBe(all - lamps);
  await page.getByTestId('layer-tiang').click();
  await expect.poll(count).toBe(0);
  await page.getByTestId('layer-lampu').click();
  await expect.poll(count).toBe(lamps);

  // Zum dekat pada lampu yang padam dan berdiri sendiri: lantern 3D, cahaya lampu lain, dan klik buka profil lampu.
  const target: Pt = await page.evaluate(() => {
    const pm = (window as any).__poleMap;
    const lit = [...pm.all.values()].filter((x: any) => x.k === 1 && x.lit && x.host === null);
    const p = [...pm.all.values()].find((x: any) => x.k === 1 && !x.lit && x.host === null) ?? lit[0];
    pm.map.jumpTo({ center: [p.lng, p.lat], zoom: 18.6, pitch: 0, bearing: 0 });
    return p;
  });
  await settle();
  const rendered = (layer: string) => page.evaluate((l) => (window as any).__poleMap.map.queryRenderedFeatures({ layers: [l] }).length, layer);
  await expect.poll(() => rendered('lamp-pt')).toBeGreaterThan(0);
  await expect.poll(() => rendered('poles-3d')).toBeGreaterThan(0);
  // Zum keluar sedikit supaya beberapa lampu menyala masuk paparan; kemudian togol kesan cahaya.
  await page.evaluate(() => (window as any).__poleMap.map.setZoom(16.5));
  await settle();
  await expect.poll(() => rendered('lamp-glow')).toBeGreaterThan(0);
  await page.getByTestId('toggle-glow').click();
  await expect.poll(() => rendered('lamp-glow')).toBe(0);
  await page.getByTestId('toggle-glow').click();

  await page.evaluate((p) => (window as any).__poleMap.map.jumpTo({ center: [p.lng, p.lat], zoom: 18.6 }), target);
  await settle();
  const pt = await page.evaluate((p) => {
    const q = (window as any).__poleMap.map.project([p.lng, p.lat]);
    const r = document.querySelector('[data-testid=map]')!.getBoundingClientRect();
    return { x: r.left + q.x, y: r.top + q.y };
  }, target);
  await page.mouse.click(pt.x, pt.y);
  await expect(page.getByTestId('pole-no')).toHaveText(target.no);
  await expect(page.getByTestId('pole-profile')).toHaveAttribute('data-kind', 'lampu');
  await expect(page.getByTestId('lamp-lit')).toHaveText((await page.evaluate((id) => (window as any).__poleMap.get(id).lit, target.id)) ? 'Menyala' : 'Padam');
  await expect(page.getByTestId('pole-profile')).toContainText('Feeder pillar');

  // Senarai lampu jalan dan dashboard.
  await page.goto('/tiang?jenis=lampu');
  await expect(page.getByText(/lampu sepadan/)).toBeVisible();
  await expect(page.getByTestId('poles-table')).toContainText('Menyala');
  await page.goto('/dashboard');
  await expect(page.getByTestId('lamp-section')).toContainText('Lampu padam');
});

test('alat ganti: operator mohon bahan dari profil, admin lulus di halaman Alat Ganti', async ({ browser, playwright }) => {
  // Defect baharu pada tiang team ALPHA (dicipta melalui API supaya ujian bebas dari data contoh).
  const op = await apiAs(playwright, 'op.alpha');
  const sub = (await (await op.get('/api/meta')).json()).substations[0];
  const no = `ALAT ${Date.now().toString(36)}`;
  const pole = (await (await op.post('/api/poles', { data: { substation_id: sub.id, no_tiang_rondaan: no, lat: 3.0331, lng: 101.5331 } })).json()).id;
  await op.post(`/api/poles/${pole}/rondaan`, { data: { defects: [{ category: 'TIANG_NOMBOR' }] } });

  const opCtx = await browser.newContext();
  const page = await opCtx.newPage();
  await stubTiles(page);
  await uiLogin(page, 'op.alpha');
  await page.waitForSelector('[data-testid=map] canvas');
  await page.goto(`/tiang/${pole}`);
  await page.getByRole('tab', { name: /Defect/ }).click();
  await page.getByTestId('material-request').click();
  // Produk yang sesuai dengan defect "Nombor Pudar" dicadangkan dahulu.
  await expect(page.getByTestId('product-option').first()).toContainText('Dicadang');
  await page.getByTestId('qty-TG-NOM').fill('2');
  await page.getByTestId('material-submit').click();
  await expect(page.getByTestId('defect-materials')).toContainText('Menunggu kelulusan');
  // Operator tiada butang lulus.
  await expect(page.getByTestId('material-approve')).toHaveCount(0);
  await opCtx.close();

  const adminCtx = await browser.newContext();
  const admin = await adminCtx.newPage();
  await stubTiles(admin);
  await uiLogin(admin, 'admin.sa');
  await admin.waitForSelector('[data-testid=map] canvas');
  await admin.goto('/stok');
  await expect(admin.getByTestId('products-table')).toContainText('TG-NOM');
  const before = await (await (await apiAs(playwright, 'viewer.sa')).get('/api/stock/products?q=TG-NOM')).json();
  await admin.getByRole('tab', { name: /Permohonan/ }).click();
  const line = admin.getByTestId('material-line').filter({ hasText: no });
  await expect(line).toContainText('Pelekat nombor tiang');
  await line.getByTestId('material-approve').click();
  await expect(admin.getByText('Bahan diluluskan dan stok ditolak')).toBeVisible();
  const after = await (await (await apiAs(playwright, 'viewer.sa')).get('/api/stock/products?q=TG-NOM')).json();
  expect(after.rows[0].stock).toBe(before.rows[0].stock - 2);
  await admin.getByRole('tab', { name: /Pergerakan/ }).click();
  await expect(admin.getByTestId('moves-table')).toContainText('Keluar (permohonan)');
  await adminCtx.close();
});

test('operator di telefon: daftar tiang dengan GPS, rondaan dengan defect dan gambar', async ({ browser, playwright }) => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: { latitude: 3.0277, longitude: 101.5355 }, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  await stubTiles(page);
  await uiLogin(page, 'op.alpha');
  await waitForMap(page, 1000);
  const no = `UI ${Date.now().toString(36)}`;

  await page.getByTestId('add-pole').click();
  await page.fill('input[name=no_tiang_rondaan]', no);
  await page.getByRole('button', { name: 'Guna GPS' }).click();
  await expect(page.locator('input[name=lat]')).toHaveValue('3.0277000');
  await expect(page.locator('input[name=lng]')).toHaveValue('101.5355000');
  await page.getByRole('button', { name: 'Daftar tiang', exact: true }).last().click();

  await expect(page.getByTestId('pole-no')).toHaveText(no);
  await expect(page.getByTestId('pole-profile')).toContainText('Belum dironda');

  await page.getByTestId('btn-rondaan').click();
  await page.getByTestId('defect-TIANG_CONDONG').check();
  await page.getByTestId('photo-input').setInputFiles({ name: 'tiang.png', mimeType: 'image/png', buffer: TINY_PNG });
  await page.getByTestId('rondaan-submit').click();
  await expect(page.getByTestId('pole-profile')).toContainText('Belum disenggara');

  // Sahkan di pelayan: defect wujud, gambar tersimpan dan dipaut pada stage rondaan.
  const api = await apiAs(playwright, 'viewer.sa');
  const row = (await (await api.get(`/api/poles?q=${encodeURIComponent(no)}`)).json()).rows[0];
  expect(row).toMatchObject({ status: 'defect', team_name: 'ALPHA', lat: 3.0277, lng: 101.5355 });
  const profile = await (await api.get(`/api/poles/${row.id}`)).json();
  expect(profile.defects).toHaveLength(1);
  expect(profile.photos).toHaveLength(1);
  expect(profile.photos[0]).toMatchObject({ kind: 'sebelum' });
  expect(profile.photos[0].stage_event_id).toBeTruthy();
  expect((await api.get(`/api/photos/${profile.photos[0].id}?thumb=1`)).headers()['content-type']).toBe('image/jpeg');

  // Operator memulakan dan menyiapkan kerja dari profil.
  await page.getByRole('tab', { name: /Defect/ }).click();
  await page.getByTestId('defect-start').click();
  await expect(page.getByTestId('defect-card')).toContainText('Sedang disenggara');
  await page.getByTestId('defect-complete').click();
  await page.getByTestId('complete-submit').click();
  await expect(page.getByTestId('defect-card')).toContainText('Senggaraan selesai');
  // Operator tidak boleh sahkan.
  await expect(page.getByTestId('defect-verify')).toHaveCount(0);
  await ctx.close();
});

test('Super Admin cipta pengguna; pengguna baharu dipaksa tukar kata laluan', async ({ page }) => {
  const username = `ui.viewer${Date.now().toString(36)}`;
  await uiLogin(page, 'superadmin');
  await waitForMap(page, 1);
  await page.goto('/pengguna');
  await page.getByTestId('user-add').click();
  await page.fill('input[name=name]', 'Viewer Ujian UI');
  await page.fill('input[name=username]', username);
  await page.selectOption('select[name=role]', 'viewer');
  await page.selectOption('select[name=zone]', { label: 'SHAH ALAM' });
  await page.fill('input[name=password]', 'Sementara#12345');
  await page.getByRole('button', { name: 'Simpan' }).click();
  await expect(page.getByTestId('users-table')).toContainText(username);
  await page.getByRole('button', { name: 'Log keluar' }).first().click();

  await uiLogin(page, username, 'Sementara#12345');
  await expect(page.getByText('Wajib sebelum guna sistem')).toBeVisible();
  const pw = page.locator('input[type=password]');
  await pw.nth(0).fill('Sementara#12345');
  await pw.nth(1).fill('Baharu#1234567');
  await pw.nth(2).fill('Baharu#1234567');
  await page.getByRole('button', { name: 'Tukar kata laluan' }).click();
  await waitForMap(page, 1000);
  // Viewer tidak nampak menu Super Admin, dan laluan terus pun ditolak.
  await expect(page.getByRole('link', { name: /Pengguna/ })).toHaveCount(0);
  await page.goto('/pengguna');
  await expect(page.getByText('Halaman tidak dijumpai')).toBeVisible();
});

test('dashboard, senarai dan tag QR memaparkan data sebenar', async ({ page, playwright }) => {
  const api = await apiAs(playwright, 'admin.sa');
  const stats = await (await api.get('/api/stats')).json();
  await uiLogin(page, 'admin.sa');
  await waitForMap(page, 1000);

  await page.goto('/dashboard');
  await expect(page.getByTestId('dashboard')).toContainText(new Intl.NumberFormat('ms-MY').format(stats.total_poles));
  const t1Belum = stats.tasks.find((t: { task_type: string; status: string }) => t.task_type === 'T1' && t.status === 'belum')?.n ?? 0;
  await expect(page.getByTestId('task-table').locator('tbody tr').first().locator('td').nth(1)).toHaveText(String(t1Belum));

  await page.goto('/tiang');
  await expect(page.getByTestId('poles-table').locator('tbody tr')).toHaveCount(50);
  await page.getByLabel('Status').selectOption('problem');
  await expect(page.getByText(/tiang sepadan/)).not.toContainText(new Intl.NumberFormat('ms-MY').format(stats.total_poles));

  await page.goto('/tugasan');
  await expect(page.getByTestId('col-belum').getByTestId('task-card').first()).toBeVisible();

  // Pautan dalam tag QR terus ke profil tiang.
  const pole = (await (await api.get('/api/poles?limit=1')).json()).rows[0];
  await page.goto(`/t/${pole.tag_code}`);
  await expect(page).toHaveURL(new RegExp(`/tiang/${pole.id}$`));
  await expect(page.getByTestId('pole-no')).toHaveText(pole.no_tiang_rondaan);
});

test('import Excel melalui wizard: semak, import, dan baris ralat dilaporkan', async ({ page, playwright }) => {
  await uiLogin(page, 'admin.sa');
  await waitForMap(page, 1000);
  await page.goto('/tiang');
  await page.getByTestId('import-open').click();
  await page.getByTestId('import-file').setInputFiles('tests/e2e/fixtures/savr-sample.xlsx');
  const summary = page.getByTestId('import-summary');
  // 3 baris sah, 1 baris tanpa koordinat.
  await expect(summary).toContainText('Akan ditambah');
  await expect(summary).toContainText('Baris 5: Koordinat');
  await expect(summary).toContainText('PE UJIAN EXCEL (XLS1)');
  await page.getByTestId('import-commit').click();
  await expect(summary).toContainText('Ditambah');

  const api = await apiAs(playwright, 'viewer.sa');
  const rows = (await (await api.get('/api/poles?q=XLS1')).json()).rows as { no_tiang_rondaan: string; status: string; last_rondaan_at: string | null; lat: number }[];
  expect(rows.map((r) => r.no_tiang_rondaan).sort()).toEqual(['N 1', 'N 2', 'N 2/S1']);
  expect(rows.find((r) => r.no_tiang_rondaan === 'N 1')).toMatchObject({ status: 'defect', lat: 3.0601 });
  // Tarikh teks "20/11/2026, 09:17:00 am" dibaca sebagai waktu Malaysia.
  expect(rows.find((r) => r.no_tiang_rondaan === 'N 2')).toMatchObject({ status: 'ok', last_rondaan_at: '2026-11-20T01:17:00.000Z' });
  expect(rows.find((r) => r.no_tiang_rondaan === 'N 2/S1')).toMatchObject({ status: 'defect', lat: 3.0605 });
});

test('lakaran PE: lukisan dijana, tukar pencawang, klik tiang buka profil', async ({ page }) => {
  await uiLogin(page, 'viewer.sa');
  await page.getByRole('link', { name: 'Lakaran PE' }).first().click();
  const sheet = page.locator('svg[aria-label^="Lakaran rangkaian tiang"]');
  await expect(sheet).toBeVisible();
  expect(await sheet.locator('circle[r="4.5"]').count()).toBeGreaterThan(10);
  await expect(sheet).toContainText('KOD PENCAWANG');
  const select = page.getByTestId('lakaran-pe');
  const second = await select.locator('option').nth(1).getAttribute('value');
  await select.selectOption(second!);
  await expect(page).toHaveURL(new RegExp(`/lakaran\\?pe=${second}$`));
  const label = (await sheet.locator('g[style*="cursor"] text').first().textContent())!;
  await sheet.locator('g[style*="cursor"]').first().click();
  await expect(page).toHaveURL(/\/tiang\/\d+$/);
  await expect(page.getByText(label, { exact: true }).first()).toBeVisible();
});
