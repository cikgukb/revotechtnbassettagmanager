// Alat ganti: katalog produk ikut zon, lejar stok, dan permohonan bahan dari defect
// (Operator/Admin mohon -> Admin lain luluskan -> stok ditolak dan kos direkod).
import { Hono } from 'hono';
import { z } from 'zod';
import {
  DEFECT_CATEGORIES, DEFECT_CATEGORY_INFO, type MaterialRequestRow, REQUEST_STATUS, type ProductRow, type SessionUser,
  type StockMoveRow,
} from '../../shared/types';
import { type AppEnv, HttpError, auditStmt, bad, bumpRev, forbidden, inZone, intParam, notFound, now, readJson, requirePerm, zoneScope } from '../lib';
import { canWorkDefect } from './defects';

const stock = new Hono<AppEnv>();

const text = (max: number) => z.string().trim().max(max).nullish();
const qty = z.number().positive().max(100000);
const firstIssue = (e: z.ZodError) => `Medan ${e.issues[0].path.join('.') || 'data'} tidak sah`;
const isUnique = (e: unknown) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message);
const isStockCheck = (e: unknown) => e instanceof Error && /CHECK constraint failed/i.test(e.message);
const round = (n: number) => Math.round(n * 1000) / 1000;

const PRODUCT_SELECT = `
SELECT p.id, p.zone_id, z.name AS zone_name, p.sku, p.name, p.unit, p.unit_price, p.stock, p.min_stock, p.categories, p.supplier, p.active,
       COALESCE((SELECT SUM(r.qty) FROM material_requests r WHERE r.product_id = p.id AND r.status = 'mohon'), 0) AS reserved
FROM products p JOIN zones z ON z.id = p.zone_id`;

const REQUEST_SELECT = `
SELECT r.id, r.zone_id, r.defect_id, r.pole_id, r.product_id, r.qty, r.unit_price, r.status, r.note, r.requested_by, r.requested_by_name,
       r.requested_at, r.decided_by_name, r.decided_at, r.decision_note,
       pr.name AS product_name, pr.sku, pr.unit, pr.unit_price AS catalog_price, pr.stock,
       d.category, d.assigned_team_id, po.no_tiang_rondaan, po.asset_kind
FROM material_requests r
JOIN products pr ON pr.id = r.product_id
JOIN defects d ON d.id = r.defect_id
JOIN poles po ON po.id = r.pole_id`;

const parseProduct = (r: Record<string, unknown>): ProductRow => {
  let categories: ProductRow['categories'] = [];
  try {
    const v = JSON.parse(String(r.categories ?? '[]'));
    if (Array.isArray(v)) categories = v.filter((c) => (DEFECT_CATEGORIES as readonly string[]).includes(c));
  } catch {
    categories = [];
  }
  return { ...(r as unknown as ProductRow), categories };
};

async function loadProduct(db: D1Database, u: SessionUser, id: number) {
  const p = await db.prepare('SELECT id, zone_id, name, sku, unit, unit_price, stock, active FROM products WHERE id = ?').bind(id).first<{
    id: number; zone_id: number; name: string; sku: string; unit: string; unit_price: number; stock: number; active: number;
  }>();
  if (!p || !inZone(u, p.zone_id)) throw notFound('Produk tidak dijumpai');
  return p;
}

/** Semua permohonan bahan untuk satu aset (profil). Pemanggil sudah menyemak skop zon aset itu. */
export async function requestsForPole(db: D1Database, poleId: number): Promise<MaterialRequestRow[]> {
  const res = await db.prepare(`${REQUEST_SELECT} WHERE r.pole_id = ? ORDER BY r.requested_at DESC, r.id DESC`).bind(poleId).all<MaterialRequestRow>();
  return res.results;
}

// ---------------------------------------------------------------------------------------------
// Katalog
// ---------------------------------------------------------------------------------------------
stock.get('/products', async (c) => {
  const u = c.get('user');
  const q = c.req.query();
  const sc = zoneScope(u, 'p.zone_id');
  const where = [sc.sql];
  const args: unknown[] = [...sc.args];
  if (q.zone_id) {
    where.push('p.zone_id = ?');
    args.push(intParam(q.zone_id, 'zone_id'));
  }
  if (q.active !== 'all') where.push('p.active = 1');
  if (q.q?.trim()) {
    const like = `%${q.q.trim()}%`;
    where.push('(p.sku LIKE ? OR p.name LIKE ? OR p.supplier LIKE ?)');
    args.push(like, like, like);
  }
  if (q.low === '1') where.push('p.stock <= p.min_stock');
  const rows = await c.env.DB.prepare(`${PRODUCT_SELECT} WHERE ${where.join(' AND ')} ORDER BY p.sku LIMIT 1000`).bind(...args).all<Record<string, unknown>>();
  return c.json({ rows: rows.results.map(parseProduct) });
});

const ProductBody = z.object({
  zone_id: z.number().int().positive().optional(),
  sku: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  unit: z.string().trim().min(1).max(20).default('unit'),
  unit_price: z.number().min(0).max(10_000_000).default(0),
  min_stock: z.number().min(0).max(1_000_000).default(0),
  categories: z.array(z.enum(DEFECT_CATEGORIES)).max(DEFECT_CATEGORIES.length).default([]),
  supplier: text(120),
  active: z.boolean().optional(),
  /** Stok awal semasa produk dicipta (direkod sebagai "terima"). */
  stock: z.number().min(0).max(1_000_000).optional(),
});

stock.post('/products', requirePerm('product.manage'), async (c) => {
  const u = c.get('user');
  const parsed = ProductBody.safeParse(await readJson(c));
  if (!parsed.success) throw bad(firstIssue(parsed.error));
  const b = parsed.data;
  // Admin sentiasa dalam zon sendiri; hanya Super Admin pilih zon.
  const zoneId = u.role === 'super_admin' ? b.zone_id : u.zone_id;
  if (!zoneId) throw bad('Sila pilih zon');
  const db = c.env.DB;
  if (!(await db.prepare('SELECT id FROM zones WHERE id = ?').bind(zoneId).first())) throw notFound('Zon tidak dijumpai');
  const t = now();
  const initial = round(b.stock ?? 0);
  try {
    const row = await db
      .prepare(
        `INSERT INTO products (zone_id, sku, name, unit, unit_price, stock, min_stock, categories, supplier, active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
      )
      .bind(zoneId, b.sku, b.name, b.unit, b.unit_price, initial, b.min_stock, JSON.stringify(b.categories), b.supplier ?? null, b.active === false ? 0 : 1, t, t)
      .first<{ id: number }>();
    const id = row!.id;
    const stmts = [auditStmt(db, u, 'product.create', 'product', id, { sku: b.sku, stock: initial })];
    if (initial > 0) {
      stmts.push(
        db
          .prepare("INSERT INTO stock_moves (zone_id, product_id, delta, kind, unit_price, note, actor_id, actor_name, at) VALUES (?, ?, ?, 'terima', ?, 'Stok awal', ?, ?, ?)")
          .bind(zoneId, id, initial, b.unit_price, u.id, u.name, t),
      );
    }
    await db.batch(stmts);
    return c.json({ id }, 201);
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'duplicate', 'SKU ini sudah wujud dalam zon tersebut');
    throw e;
  }
});

stock.patch('/products/:id', requirePerm('product.manage'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const p = await loadProduct(db, u, intParam(c.req.param('id')));
  // Stok tidak boleh diubah terus: guna terima / laras supaya lejar kekal lengkap.
  const parsed = ProductBody.omit({ zone_id: true, stock: true }).partial().safeParse(await readJson(c));
  if (!parsed.success) throw bad(firstIssue(parsed.error));
  const b = parsed.data;
  const sets: string[] = [];
  const args: unknown[] = [];
  for (const k of ['sku', 'name', 'unit', 'unit_price', 'min_stock', 'supplier'] as const) {
    if (b[k] !== undefined) {
      sets.push(`${k} = ?`);
      args.push(b[k] ?? null);
    }
  }
  if (b.categories !== undefined) {
    sets.push('categories = ?');
    args.push(JSON.stringify(b.categories));
  }
  if (b.active !== undefined) {
    sets.push('active = ?');
    args.push(b.active ? 1 : 0);
  }
  if (!sets.length) throw bad('Tiada perubahan');
  try {
    await db.batch([
      db.prepare(`UPDATE products SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...args, now(), p.id),
      auditStmt(db, u, 'product.update', 'product', p.id, b),
    ]);
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'duplicate', 'SKU ini sudah wujud dalam zon tersebut');
    throw e;
  }
  return c.json({ ok: true });
});

// ---- Terima stok (pembelian sampai) ----
const ReceiveBody = z.object({ qty, unit_price: z.number().min(0).max(10_000_000).nullish(), ref: text(60), note: text(500) });

stock.post('/products/:id/receive', requirePerm('product.manage'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const p = await loadProduct(db, u, intParam(c.req.param('id')));
  const parsed = ReceiveBody.safeParse(await readJson(c));
  if (!parsed.success) throw bad(firstIssue(parsed.error));
  const b = parsed.data;
  const q = round(b.qty);
  const t = now();
  const price = b.unit_price ?? p.unit_price;
  await db.batch([
    db.prepare('UPDATE products SET stock = stock + ?, unit_price = ?, updated_at = ? WHERE id = ?').bind(q, price, t, p.id),
    db
      .prepare("INSERT INTO stock_moves (zone_id, product_id, delta, kind, unit_price, ref, note, actor_id, actor_name, at) VALUES (?, ?, ?, 'terima', ?, ?, ?, ?, ?, ?)")
      .bind(p.zone_id, p.id, q, price, b.ref ?? null, b.note ?? null, u.id, u.name, t),
    auditStmt(db, u, 'stock.receive', 'product', p.id, { qty: q, ref: b.ref ?? null }),
  ]);
  return c.json({ ok: true });
});

// ---- Pelarasan (kiraan stok fizikal, rosak, hilang) ----
const AdjustBody = z.object({ delta: z.number().min(-100000).max(100000).refine((v) => v !== 0), note: z.string().trim().min(1).max(500) });

stock.post('/products/:id/adjust', requirePerm('product.manage'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const p = await loadProduct(db, u, intParam(c.req.param('id')));
  const parsed = AdjustBody.safeParse(await readJson(c));
  if (!parsed.success) throw bad('Nyatakan jumlah pelarasan (bukan sifar) dan sebabnya');
  const d = round(parsed.data.delta);
  const t = now();
  try {
    await db.batch([
      db.prepare('UPDATE products SET stock = stock + ?, updated_at = ? WHERE id = ?').bind(d, t, p.id),
      db
        .prepare("INSERT INTO stock_moves (zone_id, product_id, delta, kind, unit_price, note, actor_id, actor_name, at) VALUES (?, ?, ?, 'laras', ?, ?, ?, ?, ?)")
        .bind(p.zone_id, p.id, d, p.unit_price, parsed.data.note, u.id, u.name, t),
      auditStmt(db, u, 'stock.adjust', 'product', p.id, { delta: d, note: parsed.data.note }),
    ]);
  } catch (e) {
    if (isStockCheck(e)) throw new HttpError(409, 'insufficient', `Stok tidak boleh negatif (stok semasa ${p.stock} ${p.unit})`);
    throw e;
  }
  return c.json({ ok: true });
});

stock.get('/moves', async (c) => {
  const u = c.get('user');
  const q = c.req.query();
  const sc = zoneScope(u, 'm.zone_id');
  const where = [sc.sql];
  const args: unknown[] = [...sc.args];
  if (q.product_id) {
    where.push('m.product_id = ?');
    args.push(intParam(q.product_id, 'product_id'));
  }
  const rows = await c.env.DB.prepare(
    `SELECT m.id, m.product_id, m.delta, m.kind, m.request_id, m.unit_price, m.ref, m.note, m.actor_name, m.at, p.sku, p.name AS product_name, p.unit
     FROM stock_moves m JOIN products p ON p.id = m.product_id WHERE ${where.join(' AND ')} ORDER BY m.at DESC, m.id DESC LIMIT 300`,
  )
    .bind(...args)
    .all<StockMoveRow>();
  return c.json({ rows: rows.results });
});

// ---------------------------------------------------------------------------------------------
// Permohonan bahan
// ---------------------------------------------------------------------------------------------
stock.get('/requests', async (c) => {
  const u = c.get('user');
  const q = c.req.query();
  const sc = zoneScope(u, 'r.zone_id');
  const where = ['po.deleted_at IS NULL', sc.sql];
  const args: unknown[] = [...sc.args];
  if (q.status && (REQUEST_STATUS as readonly string[]).includes(q.status)) {
    where.push('r.status = ?');
    args.push(q.status);
  }
  if (q.defect_id) {
    where.push('r.defect_id = ?');
    args.push(intParam(q.defect_id, 'defect_id'));
  }
  const rows = await c.env.DB.prepare(`${REQUEST_SELECT} WHERE ${where.join(' AND ')} ORDER BY r.requested_at DESC, r.id DESC LIMIT 300`)
    .bind(...args)
    .all<MaterialRequestRow>();
  return c.json({ rows: rows.results });
});

const RequestBody = z.object({
  defect_id: z.number().int().positive(),
  items: z.array(z.object({ product_id: z.number().int().positive(), qty })).min(1).max(10),
  note: text(500),
});

stock.post('/requests', requirePerm('stock.request'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const parsed = RequestBody.safeParse(await readJson(c));
  if (!parsed.success) throw bad(firstIssue(parsed.error));
  const b = parsed.data;
  const d = await db
    .prepare('SELECT d.id, d.pole_id, d.zone_id, d.status, d.assigned_team_id, d.category FROM defects d JOIN poles p ON p.id = d.pole_id WHERE d.id = ? AND p.deleted_at IS NULL')
    .bind(b.defect_id)
    .first<{ id: number; pole_id: number; zone_id: number; status: string; assigned_team_id: number | null; category: string }>();
  if (!d || !inZone(u, d.zone_id)) throw notFound('Defect tidak dijumpai');
  if (!canWorkDefect(u, d)) throw forbidden('Tugasan ini bukan untuk team anda');
  if (d.status === 'disahkan') throw new HttpError(409, 'closed', 'Defect ini sudah ditutup');

  const ids = [...new Set(b.items.map((i) => i.product_id))];
  if (ids.length !== b.items.length) throw bad('Produk yang sama disenarai dua kali');
  const prods = await db
    .prepare(`SELECT id, zone_id, name, unit, active FROM products WHERE id IN (${ids.map(() => '?').join(',')})`)
    .bind(...ids)
    .all<{ id: number; zone_id: number; name: string; unit: string; active: number }>();
  const byId = new Map(prods.results.map((p) => [p.id, p]));
  for (const i of b.items) {
    const p = byId.get(i.product_id);
    // Produk mesti dari stor zon yang sama dengan defect.
    if (!p || p.zone_id !== d.zone_id) throw bad('Produk tidak sah untuk zon ini');
    if (!p.active) throw bad(`Produk "${p.name}" tidak aktif`);
  }
  const t = now();
  const summary = b.items.map((i) => `${round(i.qty)} ${byId.get(i.product_id)!.unit} ${byId.get(i.product_id)!.name}`).join(', ');
  const res = await db.batch([
    ...b.items.map((i) =>
      db
        .prepare(
          `INSERT INTO material_requests (zone_id, defect_id, pole_id, product_id, qty, status, note, requested_by, requested_by_name, requested_at)
           VALUES (?, ?, ?, ?, ?, 'mohon', ?, ?, ?, ?) RETURNING id`,
        )
        .bind(d.zone_id, d.id, d.pole_id, i.product_id, round(i.qty), b.note ?? null, u.id, u.name, t),
    ),
    db
      .prepare("INSERT INTO stage_events (pole_id, zone_id, defect_id, stage, actor_id, actor_name, note, at) VALUES (?, ?, ?, 'BAHAN_MOHON', ?, ?, ?, ?)")
      .bind(d.pole_id, d.zone_id, d.id, u.id, u.name, `${DEFECT_CATEGORY_INFO[d.category as keyof typeof DEFECT_CATEGORY_INFO]?.label ?? d.category}: ${summary}`, t),
    bumpRev(db, d.zone_id),
    auditStmt(db, u, 'stock.request', 'defect', d.id, { items: b.items }),
  ]);
  const requestIds = res.slice(0, b.items.length).map((r) => (r.results[0] as { id: number }).id);
  return c.json({ ids: requestIds }, 201);
});

async function loadRequest(db: D1Database, u: SessionUser, id: number) {
  const r = await db
    .prepare(
      `SELECT r.id, r.zone_id, r.defect_id, r.pole_id, r.product_id, r.qty, r.status, r.requested_by, pr.name AS product_name, pr.unit, pr.stock
       FROM material_requests r JOIN products pr ON pr.id = r.product_id JOIN poles po ON po.id = r.pole_id
       WHERE r.id = ? AND po.deleted_at IS NULL`,
    )
    .bind(id)
    .first<{ id: number; zone_id: number; defect_id: number; pole_id: number; product_id: number; qty: number; status: string; requested_by: number | null; product_name: string; unit: string; stock: number }>();
  if (!r || !inZone(u, r.zone_id)) throw notFound('Permohonan tidak dijumpai');
  return r;
}

const NoteBody = z.object({ note: z.string().trim().max(500).nullish() });
async function readNote(c: Parameters<typeof readJson>[0]) {
  const p = NoteBody.safeParse(await readJson(c));
  if (!p.success) throw bad('Catatan tidak sah');
  return p.data.note || null;
}
const stale = () => new HttpError(409, 'bad_transition', 'Status permohonan sudah berubah. Muat semula dan cuba lagi');

// ---- Lulus: stok ditolak, harga dibekukan, lejar & stage direkod (satu transaksi) ----
stock.post('/requests/:id/approve', requirePerm('stock.approve'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const r = await loadRequest(db, u, intParam(c.req.param('id')));
  const note = await readNote(c);
  if (r.status !== 'mohon') throw stale();
  // Pengasingan tugas: pemohon tidak meluluskan permohonan sendiri.
  if (u.role !== 'super_admin' && r.requested_by === u.id) throw forbidden('Anda tidak boleh meluluskan permohonan anda sendiri');
  if (r.stock < r.qty) throw new HttpError(409, 'insufficient', `Stok tidak mencukupi: ada ${r.stock} ${r.unit}, perlu ${r.qty} ${r.unit}`);
  const t = now();
  // Langkah selepas UPDATE pertama hanya berlaku jika permohonan ini benar-benar bertukar kepada 'lulus' oleh panggilan ini.
  const mine = 'EXISTS (SELECT 1 FROM material_requests WHERE id = ? AND status = \'lulus\' AND decided_by = ? AND decided_at = ?)';
  try {
    const res = await db.batch([
      db
        .prepare(
          `UPDATE material_requests SET status = 'lulus', unit_price = (SELECT unit_price FROM products WHERE id = material_requests.product_id),
             decided_by = ?, decided_by_name = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'mohon'`,
        )
        .bind(u.id, u.name, t, note, r.id),
      db.prepare(`UPDATE products SET stock = stock - ?, updated_at = ? WHERE id = ? AND ${mine}`).bind(r.qty, t, r.product_id, r.id, u.id, t),
      db
        .prepare(
          `INSERT INTO stock_moves (zone_id, product_id, delta, kind, request_id, unit_price, ref, note, actor_id, actor_name, at)
           SELECT ?, ?, ?, 'keluar', ?, (SELECT unit_price FROM material_requests WHERE id = ?), ?, ?, ?, ?, ? WHERE ${mine}`,
        )
        .bind(r.zone_id, r.product_id, -r.qty, r.id, r.id, `PB-${r.id}`, note, u.id, u.name, t, r.id, u.id, t),
      db
        .prepare(`INSERT INTO stage_events (pole_id, zone_id, defect_id, stage, actor_id, actor_name, note, at) SELECT ?, ?, ?, 'BAHAN_LULUS', ?, ?, ?, ? WHERE ${mine}`)
        .bind(r.pole_id, r.zone_id, r.defect_id, u.id, u.name, `${r.qty} ${r.unit} ${r.product_name}`, t, r.id, u.id, t),
      bumpRev(db, r.zone_id),
      auditStmt(db, u, 'stock.approve', 'material_request', r.id, { qty: r.qty, product_id: r.product_id }),
    ]);
    if (!res[0].meta.changes) throw stale();
  } catch (e) {
    if (isStockCheck(e)) throw new HttpError(409, 'insufficient', 'Stok tidak mencukupi. Terima stok baharu dahulu');
    throw e;
  }
  return c.json({ ok: true, status: 'lulus' });
});

stock.post('/requests/:id/reject', requirePerm('stock.approve'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const r = await loadRequest(db, u, intParam(c.req.param('id')));
  const note = await readNote(c);
  if (!note) throw bad('Sila nyatakan sebab ditolak');
  if (r.status !== 'mohon') throw stale();
  const t = now();
  const res = await db.batch([
    db
      .prepare("UPDATE material_requests SET status = 'ditolak', decided_by = ?, decided_by_name = ?, decided_at = ?, decision_note = ? WHERE id = ? AND status = 'mohon'")
      .bind(u.id, u.name, t, note, r.id),
    db
      .prepare("INSERT INTO stage_events (pole_id, zone_id, defect_id, stage, actor_id, actor_name, note, at) VALUES (?, ?, ?, 'BAHAN_TOLAK', ?, ?, ?, ?)")
      .bind(r.pole_id, r.zone_id, r.defect_id, u.id, u.name, `${r.product_name}: ${note}`, t),
    bumpRev(db, r.zone_id),
    auditStmt(db, u, 'stock.reject', 'material_request', r.id, { note }),
  ]);
  if (!res[0].meta.changes) throw stale();
  return c.json({ ok: true, status: 'ditolak' });
});

// ---- Batal: oleh pemohon sendiri, atau admin, selagi belum diputuskan ----
stock.post('/requests/:id/cancel', requirePerm('stock.request'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const r = await loadRequest(db, u, intParam(c.req.param('id')));
  if (r.requested_by !== u.id && u.role !== 'admin' && u.role !== 'super_admin') throw forbidden('Hanya pemohon atau admin boleh membatalkan');
  if (r.status !== 'mohon') throw stale();
  const t = now();
  const res = await db.batch([
    db.prepare("UPDATE material_requests SET status = 'batal', decided_by = ?, decided_by_name = ?, decided_at = ? WHERE id = ? AND status = 'mohon'").bind(u.id, u.name, t, r.id),
    bumpRev(db, r.zone_id),
    auditStmt(db, u, 'stock.cancel', 'material_request', r.id),
  ]);
  if (!res[0].meta.changes) throw stale();
  return c.json({ ok: true, status: 'batal' });
});

export default stock;
