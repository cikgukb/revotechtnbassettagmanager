// Pembelian part untuk defect: katalog part (ikut zon) dan aliran Mohon -> Lulus -> Dibeli -> Diterima.
import { Hono } from 'hono';
import { z } from 'zod';
import { randomToken } from '../../shared/password';
import {
  PURCHASE_ACTIONS, PURCHASE_FILE_KINDS, PURCHASE_FILE_KIND_LABEL, PURCHASE_PENDING, PURCHASE_SPENT, PURCHASE_STATUS,
  PURCHASE_STATUS_LABEL, type PurchaseAction, purchasePerms, type PurchaseFileKind, type PurchaseStatus, fmtRM, lineTotal, purchaseNo, senToPlain,
} from '../../shared/purchases';
import { toCsv } from '../../shared/savr';
import {
  DEFECT_CATEGORY_INFO, type DefectCategory, type DefectStatus, type PartRow, type PurchaseFile, type PurchaseItem,
  type PurchaseRow, type PurchaseStats, type SessionUser, can,
} from '../../shared/types';
import {
  type AppEnv, type Ctx, HttpError, auditStmt, bad, bumpRev, eventStmt, forbidden, inZone, intParam, notFound, now, readJson,
  requirePerm, zoneScope,
} from '../lib';
import { canWorkDefect } from './defects';

const MAX_PRICE_SEN = 100_000_000; // RM 1 juta seunit
const MAX_FILE = 5 * 1024 * 1024;
const MAX_FILES = 10;
const isUnique = (e: unknown) => e instanceof Error && /UNIQUE constraint failed/i.test(e.message);
const text = (max: number) => z.string().trim().max(max).nullish();
const inList = (list: readonly string[], v: string | undefined): v is string => !!v && list.includes(v);
const sqlList = (list: readonly string[]) => list.map((s) => `'${s}'`).join(', ');

// =====================================================================
// Katalog part
// =====================================================================
export const parts = new Hono<AppEnv>();

parts.get('/', async (c) => {
  const u = c.get('user');
  const q = c.req.query();
  const sc = zoneScope(u);
  const where = [sc.sql];
  const args: unknown[] = [...sc.args];
  if (q.zone_id) {
    where.push('zone_id = ?');
    args.push(intParam(q.zone_id, 'zone_id'));
  }
  // Part tidak aktif hanya dipapar kepada pengurus katalog.
  if (!(q.all === '1' && can(u.role, 'part.manage'))) where.push('active = 1');
  const rows = await c.env.DB.prepare(
    `SELECT id, zone_id, code, name, unit, unit_price_sen, active, created_at, updated_at FROM parts WHERE ${where.join(' AND ')} ORDER BY active DESC, name`,
  )
    .bind(...args)
    .all<PartRow>();
  return c.json({ parts: rows.results });
});

const PartBody = z.object({
  zone_id: z.number().int().positive().optional(),
  code: z.string().trim().min(1).max(40),
  name: z.string().trim().min(2).max(120),
  unit: z.string().trim().min(1).max(20),
  unit_price_sen: z.number().int().min(0).max(MAX_PRICE_SEN),
  active: z.boolean().optional(),
});

parts.post('/', requirePerm('part.manage'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const parsed = PartBody.safeParse(await readJson(c));
  if (!parsed.success) throw bad('Kod, nama, unit dan harga part diperlukan');
  const b = parsed.data;
  // Admin sentiasa urus katalog zon sendiri; nilai zon dari klien hanya untuk Super Admin.
  const zoneId = u.role === 'super_admin' ? b.zone_id : u.zone_id;
  if (!zoneId) throw bad('Sila pilih zon');
  if (!(await db.prepare('SELECT id FROM zones WHERE id = ?').bind(zoneId).first())) throw bad('Zon tidak sah');
  const t = now();
  try {
    const row = await db
      .prepare('INSERT INTO parts (zone_id, code, name, unit, unit_price_sen, active, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING id')
      .bind(zoneId, b.code.toUpperCase(), b.name, b.unit.toLowerCase(), b.unit_price_sen, b.active === false ? 0 : 1, t, t)
      .first<{ id: number }>();
    await auditStmt(db, u, 'part.create', 'part', row!.id, { zone_id: zoneId, code: b.code, price: b.unit_price_sen }).run();
    return c.json({ id: row!.id }, 201);
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'duplicate', 'Kod part ini sudah wujud dalam zon tersebut');
    throw e;
  }
});

parts.patch('/:id', requirePerm('part.manage'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const id = intParam(c.req.param('id'));
  const parsed = PartBody.omit({ zone_id: true }).partial().safeParse(await readJson(c));
  if (!parsed.success) throw bad('Data part tidak sah');
  const part = await db.prepare('SELECT zone_id FROM parts WHERE id = ?').bind(id).first<{ zone_id: number }>();
  if (!part || !inZone(u, part.zone_id)) throw notFound('Part tidak dijumpai');
  const b = parsed.data;
  const sets: string[] = [];
  const args: unknown[] = [];
  if (b.code !== undefined) sets.push('code = ?'), args.push(b.code.toUpperCase());
  if (b.name !== undefined) sets.push('name = ?'), args.push(b.name);
  if (b.unit !== undefined) sets.push('unit = ?'), args.push(b.unit.toLowerCase());
  if (b.unit_price_sen !== undefined) sets.push('unit_price_sen = ?'), args.push(b.unit_price_sen);
  if (b.active !== undefined) sets.push('active = ?'), args.push(b.active ? 1 : 0);
  if (!sets.length) throw bad('Tiada perubahan');
  try {
    await db.batch([
      db.prepare(`UPDATE parts SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`).bind(...args, now(), id),
      auditStmt(db, u, 'part.update', 'part', id, b),
    ]);
  } catch (e) {
    if (isUnique(e)) throw new HttpError(409, 'duplicate', 'Kod part ini sudah wujud dalam zon tersebut');
    throw e;
  }
  return c.json({ ok: true });
});

// =====================================================================
// Permohonan pembelian
// =====================================================================
const purchases = new Hono<AppEnv>();

export const PURCHASE_SELECT = `
SELECT pu.id, pu.defect_id, pu.pole_id, pu.zone_id, pu.status, pu.note, pu.total_sen,
       pu.requested_by, pu.requested_by_name, pu.requested_at, pu.decided_by_name, pu.decided_at, pu.decision_note,
       pu.supplier, pu.po_no, pu.po_date, pu.purchased_by_name, pu.purchased_at,
       pu.received_by_name, pu.received_at, pu.received_note, pu.cancelled_by_name, pu.cancelled_at, pu.cancel_note,
       p.no_tiang_rondaan, s.name AS substation_name, z.name AS zone_name, d.category, d.status AS defect_status,
       d.assigned_team_id, t.name AS team_name
FROM purchases pu
JOIN defects d ON d.id = pu.defect_id
JOIN poles p ON p.id = pu.pole_id
JOIN substations s ON s.id = p.substation_id
JOIN zones z ON z.id = pu.zone_id
LEFT JOIN teams t ON t.id = d.assigned_team_id`;

const ITEM_COLS = 'id, purchase_id, part_id, part_code, part_name, unit, qty, unit_price_sen, line_total_sen';
const FILE_COLS = 'id, purchase_id, kind, content_type, size, filename, uploaded_by_name, created_at';

/** Lekatkan item kepada setiap permohonan (satu pertanyaan untuk semua). */
export async function withItems(db: D1Database, rows: Omit<PurchaseRow, 'items'>[]): Promise<PurchaseRow[]> {
  if (!rows.length) return [];
  const items = await db
    .prepare(`SELECT ${ITEM_COLS} FROM purchase_items WHERE purchase_id IN (SELECT value FROM json_each(?)) ORDER BY id`)
    .bind(JSON.stringify(rows.map((r) => r.id)))
    .all<PurchaseItem>();
  const by = new Map<number, PurchaseItem[]>();
  for (const it of items.results) by.set(it.purchase_id, [...(by.get(it.purchase_id) ?? []), it]);
  return rows.map((r) => ({ ...r, items: by.get(r.id) ?? [] }));
}

interface PurchaseCtx {
  id: number; status: PurchaseStatus; zone_id: number; pole_id: number; defect_id: number; requested_by: number | null;
  total_sen: number; assigned_team_id: number | null;
}
async function loadPurchase(db: D1Database, u: SessionUser, id: number): Promise<PurchaseCtx> {
  const p = await db
    .prepare(
      `SELECT pu.id, pu.status, pu.zone_id, pu.pole_id, pu.defect_id, pu.requested_by, pu.total_sen, d.assigned_team_id
       FROM purchases pu JOIN defects d ON d.id = pu.defect_id JOIN poles p ON p.id = pu.pole_id
       WHERE pu.id = ? AND p.deleted_at IS NULL`,
    )
    .bind(id)
    .first<PurchaseCtx>();
  // Di luar zon = 404, sama seperti tidak wujud.
  if (!p || !inZone(u, p.zone_id)) throw notFound('Permohonan tidak dijumpai');
  return p;
}

// ---- Senarai ----
purchases.get('/', async (c) => {
  const u = c.get('user');
  const q = c.req.query();
  const sc = zoneScope(u, 'pu.zone_id');
  const base = ['p.deleted_at IS NULL', sc.sql];
  const args: unknown[] = [...sc.args];
  if (q.pole_id) base.push('pu.pole_id = ?'), args.push(intParam(q.pole_id, 'pole_id'));
  if (q.defect_id) base.push('pu.defect_id = ?'), args.push(intParam(q.defect_id, 'defect_id'));
  if (q.team_id) base.push('d.assigned_team_id = ?'), args.push(intParam(q.team_id, 'team_id'));
  if (q.q?.trim()) {
    const like = `%${q.q.trim()}%`;
    base.push("(p.no_tiang_rondaan LIKE ? OR pu.supplier LIKE ? OR pu.po_no LIKE ? OR printf('PB-%05d', pu.id) LIKE ?)");
    args.push(like, like, like, like);
  }
  const where = [...base];
  const wargs = [...args];
  if (q.status === 'aktif') where.push(`pu.status IN (${sqlList(PURCHASE_PENDING)})`);
  else if (inList(PURCHASE_STATUS, q.status)) where.push('pu.status = ?'), wargs.push(q.status);
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 100);
  const offset = Math.max(Number(q.offset) || 0, 0);
  const db = c.env.DB;
  const from = 'FROM purchases pu JOIN defects d ON d.id = pu.defect_id JOIN poles p ON p.id = pu.pole_id';
  const [counts, total, rows] = await db.batch([
    db.prepare(`SELECT pu.status, COUNT(*) AS n, COALESCE(SUM(pu.total_sen), 0) AS total_sen ${from} WHERE ${base.join(' AND ')} GROUP BY pu.status`).bind(...args),
    db.prepare(`SELECT COUNT(*) AS n ${from} WHERE ${where.join(' AND ')}`).bind(...wargs),
    db.prepare(`${PURCHASE_SELECT} WHERE ${where.join(' AND ')} ORDER BY pu.id DESC LIMIT ? OFFSET ?`).bind(...wargs, limit, offset),
  ]);
  return c.json({
    counts: counts.results as { status: PurchaseStatus; n: number; total_sen: number }[],
    total: (total.results[0] as { n: number }).n,
    rows: await withItems(db, rows.results as Omit<PurchaseRow, 'items'>[]),
  });
});

// ---- Laporan kos ----
purchases.get('/stats', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const sc = zoneScope(u, 'pu.zone_id');
  const spent = `pu.status IN (${sqlList(PURCHASE_SPENT)})`;
  const from = 'FROM purchases pu JOIN defects d ON d.id = pu.defect_id JOIN poles p ON p.id = pu.pole_id';
  const w = `p.deleted_at IS NULL AND ${sc.sql}`;
  // Enam bulan terakhir, ikut waktu Malaysia (UTC+8).
  const my = new Date(Date.now() + 8 * 3600_000);
  const since = new Date(Date.UTC(my.getUTCFullYear(), my.getUTCMonth() - 5, 1)).toISOString().slice(0, 7);
  const res = await db.batch([
    db.prepare(`SELECT pu.status, COUNT(*) AS n, COALESCE(SUM(pu.total_sen), 0) AS total_sen ${from} WHERE ${w} GROUP BY pu.status`).bind(...sc.args),
    db.prepare(
      `SELECT strftime('%Y-%m', pu.purchased_at, '+8 hours') AS month, SUM(pu.total_sen) AS total_sen, COUNT(*) AS n
       ${from} WHERE ${w} AND ${spent} AND strftime('%Y-%m', pu.purchased_at, '+8 hours') >= ? GROUP BY month ORDER BY month`,
    ).bind(...sc.args, since),
    db.prepare(`SELECT d.category, SUM(pu.total_sen) AS total_sen, COUNT(*) AS n ${from} WHERE ${w} AND ${spent} GROUP BY d.category ORDER BY total_sen DESC`).bind(...sc.args),
    db.prepare(
      `SELECT s.id, s.name, s.code, SUM(pu.total_sen) AS total_sen, COUNT(*) AS n
       ${from} JOIN substations s ON s.id = p.substation_id WHERE ${w} AND ${spent} GROUP BY s.id ORDER BY total_sen DESC LIMIT 10`,
    ).bind(...sc.args),
    db.prepare(
      `SELECT i.part_code, i.part_name, i.unit, SUM(i.qty) AS qty, SUM(i.line_total_sen) AS total_sen
       FROM purchase_items i JOIN purchases pu ON pu.id = i.purchase_id JOIN poles p ON p.id = pu.pole_id
       WHERE ${w} AND ${spent} GROUP BY i.part_code, i.part_name, i.unit ORDER BY total_sen DESC LIMIT 10`,
    ).bind(...sc.args),
  ]);
  const stats: PurchaseStats = {
    by_status: res[0].results as PurchaseStats['by_status'],
    monthly: res[1].results as PurchaseStats['monthly'],
    categories: res[2].results as PurchaseStats['categories'],
    substations: res[3].results as PurchaseStats['substations'],
    top_parts: res[4].results as PurchaseStats['top_parts'],
  };
  return c.json(stats);
});

// ---- Eksport CSV (satu baris setiap item) ----
purchases.get('/export.csv', requirePerm('data.export'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const sc = zoneScope(u, 'pu.zone_id');
  const rows = await db
    .prepare(
      `SELECT pu.id, pu.status, pu.requested_at, pu.requested_by_name, pu.decided_by_name, pu.supplier, pu.po_no, pu.po_date,
              pu.purchased_at, pu.received_at, z.name AS zone_name, s.name AS substation_name, p.no_tiang_rondaan, d.category,
              t.name AS team_name, i.part_code, i.part_name, i.unit, i.qty, i.unit_price_sen, i.line_total_sen
       FROM purchase_items i
       JOIN purchases pu ON pu.id = i.purchase_id
       JOIN defects d ON d.id = pu.defect_id
       JOIN poles p ON p.id = pu.pole_id
       JOIN substations s ON s.id = p.substation_id
       JOIN zones z ON z.id = pu.zone_id
       LEFT JOIN teams t ON t.id = d.assigned_team_id
       WHERE p.deleted_at IS NULL AND ${sc.sql} ORDER BY pu.id, i.id LIMIT 50000`,
    )
    .bind(...sc.args)
    .all<Record<string, string | number | null>>();
  const header = [
    'NO PERMOHONAN', 'STATUS', 'TARIKH MOHON', 'PEMOHON', 'DILULUS OLEH', 'ZON', 'PENCAWANG', 'NO TIANG', 'DEFECT', 'TEAM',
    'KOD PART', 'NAMA PART', 'UNIT', 'KUANTITI', 'HARGA SEUNIT (RM)', 'JUMLAH (RM)', 'PEMBEKAL', 'NO PO', 'TARIKH PO', 'TARIKH BELI', 'TARIKH TERIMA',
  ];
  const out = rows.results.map((r) => [
    purchaseNo(r.id as number), PURCHASE_STATUS_LABEL[r.status as PurchaseStatus], r.requested_at, r.requested_by_name, r.decided_by_name,
    r.zone_name, r.substation_name, r.no_tiang_rondaan, DEFECT_CATEGORY_INFO[r.category as DefectCategory]?.label ?? r.category, r.team_name,
    r.part_code, r.part_name, r.unit, r.qty, senToPlain(r.unit_price_sen as number), senToPlain(r.line_total_sen as number),
    r.supplier, r.po_no, r.po_date, r.purchased_at, r.received_at,
  ]);
  await auditStmt(db, u, 'purchase.export', 'purchase', null, { rows: out.length }).run();
  const day = new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
  return new Response('﻿' + toCsv([header, ...out]), {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="pembelian-part-${day}.csv"`,
      'cache-control': 'no-store',
    },
  });
});

// ---- Lampiran: muat turun / padam ----
interface FileDb { id: number; purchase_id: number; r2_key: string; content_type: string; filename: string | null; uploaded_by: number | null; zone_id: number }
async function loadFile(db: D1Database, u: SessionUser, id: number): Promise<FileDb> {
  const f = await db
    .prepare('SELECT f.id, f.purchase_id, f.r2_key, f.content_type, f.filename, f.uploaded_by, pu.zone_id FROM purchase_files f JOIN purchases pu ON pu.id = f.purchase_id WHERE f.id = ?')
    .bind(id)
    .first<FileDb>();
  if (!f || !inZone(u, f.zone_id)) throw notFound('Lampiran tidak dijumpai');
  return f;
}

purchases.get('/files/:fid', async (c) => {
  const f = await loadFile(c.env.DB, c.get('user'), intParam(c.req.param('fid'), 'fid'));
  const obj = await c.env.PHOTOS.get(f.r2_key);
  if (!obj) throw notFound('Lampiran tidak dijumpai');
  const isPdf = f.content_type === 'application/pdf';
  const name = (f.filename ?? `lampiran-${f.id}`).replace(/[^\w.\- ]/g, '_');
  return new Response(obj.body, {
    headers: {
      'content-type': f.content_type,
      'content-length': String(obj.size),
      'cache-control': 'private, max-age=86400',
      'x-content-type-options': 'nosniff',
      // PDF dimuat turun (bukan dibuka dalam origin kita); gambar dipapar terus.
      'content-disposition': isPdf ? `attachment; filename="${name}"` : 'inline',
      'content-security-policy': "sandbox; default-src 'none'; img-src 'self'",
    },
  });
});

purchases.delete('/files/:fid', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const f = await loadFile(db, u, intParam(c.req.param('fid'), 'fid'));
  const allowed = (can(u.role, 'purchase.approve') && inZone(u, f.zone_id)) || (f.uploaded_by !== null && f.uploaded_by === u.id);
  if (!allowed) throw forbidden();
  await db.batch([
    db.prepare('DELETE FROM purchase_files WHERE id = ?').bind(f.id),
    auditStmt(db, u, 'purchase.file_delete', 'purchase', f.purchase_id, { file_id: f.id }),
  ]);
  await c.env.PHOTOS.delete(f.r2_key);
  return c.json({ ok: true });
});

// ---- Butiran ----
purchases.get('/:id', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const id = intParam(c.req.param('id'));
  await loadPurchase(db, u, id);
  const [row, files] = await db.batch([
    db.prepare(`${PURCHASE_SELECT} WHERE pu.id = ?`).bind(id),
    db.prepare(`SELECT ${FILE_COLS} FROM purchase_files WHERE purchase_id = ? ORDER BY id`).bind(id),
  ]);
  const [full] = await withItems(db, row.results as Omit<PurchaseRow, 'items'>[]);
  return c.json({ ...full, files: files.results as PurchaseFile[] });
});

// ---- Mohon part untuk defect ----
const CreateBody = z.object({
  defect_id: z.number().int().positive(),
  note: text(1000),
  items: z.array(z.object({ part_id: z.number().int().positive(), qty: z.number().int().min(1).max(10_000) })).min(1).max(20),
});

purchases.post('/', requirePerm('purchase.request'), async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const parsed = CreateBody.safeParse(await readJson(c));
  if (!parsed.success) throw bad('Pilih sekurang-kurangnya satu part dengan kuantiti yang sah');
  const b = parsed.data;
  const d = await db
    .prepare('SELECT d.id, d.pole_id, d.zone_id, d.status, d.assigned_team_id FROM defects d JOIN poles p ON p.id = d.pole_id WHERE d.id = ? AND p.deleted_at IS NULL')
    .bind(b.defect_id)
    .first<{ id: number; pole_id: number; zone_id: number; status: DefectStatus; assigned_team_id: number | null }>();
  if (!d || !inZone(u, d.zone_id)) throw notFound('Defect tidak dijumpai');
  if (!canWorkDefect(u, d)) throw forbidden('Tugasan ini bukan untuk team anda');
  if (d.status !== 'belum' && d.status !== 'sedang') throw new HttpError(409, 'closed', 'Part hanya boleh dimohon untuk defect yang belum siap');

  // Gabung part yang sama; harga & nama diambil dari katalog pelayan, bukan dari klien.
  const qty = new Map<number, number>();
  for (const it of b.items) qty.set(it.part_id, (qty.get(it.part_id) ?? 0) + it.qty);
  const found = await db
    .prepare('SELECT id, zone_id, code, name, unit, unit_price_sen, active FROM parts WHERE id IN (SELECT value FROM json_each(?))')
    .bind(JSON.stringify([...qty.keys()]))
    .all<PartRow>();
  const byId = new Map(found.results.map((p) => [p.id, p]));
  const lines = [...qty].map(([partId, n]) => {
    const p = byId.get(partId);
    if (!p || p.zone_id !== d.zone_id || !p.active) throw bad('Ada part yang tidak sah atau tidak aktif untuk zon ini');
    if (n > 10_000) throw bad('Kuantiti terlalu besar');
    return { p, n, total: lineTotal(n, p.unit_price_sen) };
  });
  const total = lines.reduce((a, l) => a + l.total, 0);

  const ref = randomToken(12);
  const t = now();
  const idOf = '(SELECT id FROM purchases WHERE ref = ?)';
  const res = await db.batch([
    db
      .prepare(
        `INSERT INTO purchases (ref, defect_id, pole_id, zone_id, status, note, total_sen, requested_by, requested_by_name, requested_at)
         VALUES (?, ?, ?, ?, 'mohon', ?, ?, ?, ?, ?) RETURNING id`,
      )
      .bind(ref, d.id, d.pole_id, d.zone_id, b.note || null, total, u.id, u.name, t),
    ...lines.map((l) =>
      db
        .prepare(
          `INSERT INTO purchase_items (purchase_id, part_id, part_code, part_name, unit, qty, unit_price_sen, line_total_sen)
           VALUES (${idOf}, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(ref, l.p.id, l.p.code, l.p.name, l.p.unit, l.n, l.p.unit_price_sen, l.total),
    ),
    db
      .prepare(
        `INSERT INTO stage_events (pole_id, zone_id, defect_id, stage, actor_id, actor_name, note, at)
         VALUES (?, ?, ?, 'PART_MOHON', ?, ?, (SELECT printf('PB-%05d', id) FROM purchases WHERE ref = ?) || ?, ?)`,
      )
      .bind(d.pole_id, d.zone_id, d.id, u.id, u.name, ref, `: ${lines.length} item, ${fmtRM(total)}`, t),
    db.prepare('UPDATE poles SET updated_at = ? WHERE id = ?').bind(t, d.pole_id),
    bumpRev(db, d.zone_id),
    auditStmt(db, u, 'purchase.create', 'defect', d.id, { ref, total_sen: total, items: lines.map((l) => [l.p.code, l.n]) }),
  ]);
  return c.json({ id: (res[0].results[0] as { id: number }).id, total_sen: total }, 201);
});

// ---- Peralihan status ----
const NoteBody = z.object({ note: text(1000) });
const BuyBody = z.object({
  supplier: z.string().trim().min(2).max(120),
  po_no: z.string().trim().min(1).max(60),
  po_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish(),
  note: text(1000),
});

async function act(c: Ctx, action: PurchaseAction) {
  const u = c.get('user');
  const db = c.env.DB;
  const p = await loadPurchase(db, u, intParam(c.req.param('id')));
  const tr = PURCHASE_ACTIONS[action];
  const body = await readJson(c);
  const perm = purchasePerms(u, p);
  const allowed: Record<PurchaseAction, boolean> = {
    approve: perm.approve, reject: perm.approve, buy: perm.buy, receive: perm.receive, cancel: perm.cancel,
  };
  if (!allowed[action]) {
    if ((action === 'approve' || action === 'reject') && p.requested_by === u.id && can(u.role, 'purchase.approve')) {
      throw forbidden('Anda tidak boleh lulus atau tolak permohonan anda sendiri');
    }
    throw forbidden();
  }
  if (!(tr.from as readonly PurchaseStatus[]).includes(p.status)) {
    throw new HttpError(409, 'bad_transition', 'Status permohonan sudah berubah. Muat semula dan cuba lagi');
  }

  const t = now();
  let sql: string;
  let args: unknown[];
  let note: string | null;
  if (action === 'buy') {
    const b = BuyBody.safeParse(body);
    if (!b.success) throw bad('Nama pembekal dan nombor PO diperlukan');
    sql = 'supplier = ?, po_no = ?, po_date = ?, purchased_by = ?, purchased_by_name = ?, purchased_at = ?';
    args = [b.data.supplier, b.data.po_no, b.data.po_date ?? null, u.id, u.name, t];
    note = `${b.data.supplier}, PO ${b.data.po_no}${b.data.note ? `. ${b.data.note}` : ''}`;
  } else {
    const b = NoteBody.safeParse(body);
    if (!b.success) throw bad('Catatan tidak sah');
    note = b.data.note || null;
    if ((action === 'reject' || action === 'cancel') && !note) throw bad('Sila nyatakan sebab');
    const sets: Record<Exclude<PurchaseAction, 'buy'>, { sql: string; args: unknown[] }> = {
      approve: { sql: 'decided_by = ?, decided_by_name = ?, decided_at = ?, decision_note = ?', args: [u.id, u.name, t, note] },
      reject: { sql: 'decided_by = ?, decided_by_name = ?, decided_at = ?, decision_note = ?', args: [u.id, u.name, t, note] },
      receive: { sql: 'received_by = ?, received_by_name = ?, received_at = ?, received_note = ?', args: [u.id, u.name, t, note] },
      cancel: { sql: 'cancelled_by_name = ?, cancelled_at = ?, cancel_note = ?', args: [u.name, t, note] },
    };
    ({ sql, args } = sets[action]);
  }

  // Semakan status dalam UPDATE yang sama: dua permintaan serentak tak boleh sama-sama lulus.
  const res = await db.prepare(`UPDATE purchases SET status = ?, ${sql} WHERE id = ? AND status = ?`).bind(tr.to, ...args, p.id, p.status).run();
  if (!res.meta.changes) throw new HttpError(409, 'bad_transition', 'Status permohonan sudah berubah. Muat semula dan cuba lagi');
  await db.batch([
    eventStmt(db, { pole_id: p.pole_id, zone_id: p.zone_id, defect_id: p.defect_id, stage: tr.stage, user: u, note: `${purchaseNo(p.id)}${note ? `: ${note}` : ''}`, at: t }),
    db.prepare('UPDATE poles SET updated_at = ? WHERE id = ?').bind(t, p.pole_id),
    bumpRev(db, p.zone_id),
    auditStmt(db, u, `purchase.${action}`, 'purchase', p.id, note ? { note } : undefined),
  ]);
  return c.json({ status: tr.to });
}

for (const action of Object.keys(PURCHASE_ACTIONS) as PurchaseAction[]) {
  purchases.post(`/:id/${action}`, async (c) => act(c, action));
}

// ---- Muat naik lampiran (sebut harga / PO / resit) ----
function sniff(b: Uint8Array): { type: string; ext: string } | null {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { type: 'image/jpeg', ext: 'jpg' };
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { type: 'image/png', ext: 'png' };
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50)
    return { type: 'image/webp', ext: 'webp' };
  if (b.length > 5 && b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46 && b[4] === 0x2d) return { type: 'application/pdf', ext: 'pdf' };
  return null;
}

purchases.post('/:id/files', async (c) => {
  const u = c.get('user');
  const db = c.env.DB;
  const p = await loadPurchase(db, u, intParam(c.req.param('id')));
  if (!purchasePerms(u, p).upload) throw forbidden();
  if (p.status === 'ditolak' || p.status === 'batal') throw new HttpError(409, 'closed', 'Permohonan ini sudah ditutup');
  let form: FormData;
  try {
    form = await c.req.formData();
  } catch {
    throw bad('Borang muat naik tidak sah');
  }
  const file = form.get('file');
  const kind = String(form.get('kind') ?? '') as PurchaseFileKind;
  if (!(file instanceof File)) throw bad('Fail diperlukan');
  if (!(PURCHASE_FILE_KINDS as readonly string[]).includes(kind)) throw bad('Jenis lampiran tidak sah');
  if (file.size > MAX_FILE) throw new HttpError(413, 'too_large', 'Fail melebihi 5MB');
  const count = await db.prepare('SELECT COUNT(*) AS n FROM purchase_files WHERE purchase_id = ?').bind(p.id).first<{ n: number }>();
  if ((count?.n ?? 0) >= MAX_FILES) throw bad(`Maksimum ${MAX_FILES} lampiran setiap permohonan`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const info = sniff(bytes);
  if (!info) throw new HttpError(415, 'bad_type', 'Hanya PDF atau gambar JPEG, PNG, WebP dibenarkan');

  const key = `purchases/${p.zone_id}/${p.id}/${crypto.randomUUID()}.${info.ext}`;
  await c.env.PHOTOS.put(key, bytes, { httpMetadata: { contentType: info.type } });
  const filename = (file.name || `lampiran.${info.ext}`).replace(/[^\w.\- ]/g, '_').slice(0, 100);
  const t = now();
  const row = await db
    .prepare(
      `INSERT INTO purchase_files (purchase_id, kind, r2_key, content_type, size, filename, uploaded_by, uploaded_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(p.id, kind, key, info.type, bytes.length, filename, u.id, u.name, t)
    .first<{ id: number }>();
  await auditStmt(db, u, 'purchase.file_upload', 'purchase', p.id, { file_id: row!.id, kind: PURCHASE_FILE_KIND_LABEL[kind] }).run();
  return c.json({ id: row!.id }, 201);
});

export default purchases;
