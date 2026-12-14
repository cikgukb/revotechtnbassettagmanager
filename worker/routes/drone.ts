import { Hono } from 'hono';
import { z } from 'zod';
import {
  type AppEnv,
  type Ctx,
  bad,
  forbidden,
  notFound,
  readJson,
  intParam,
  inZone,
  now,
  auditStmt,
  bumpRev,
  HttpError,
} from '../lib';
import { DEFECT_CATEGORY_INFO, SEVERITIES, defectTask, type AssetKind } from '../../shared/types';
import { droneCategories, chunkSize } from '../../shared/drone';
import { recomputePoleSql } from '../../shared/stages';
import { enqueue } from '../drone-ai';

const api = new Hono<AppEnv>();
export default api;
const id = z.number().int().positive();
const label = z.string().trim().min(1).max(160);
const lat = z.number().min(-90).max(90);
const lng = z.number().min(-180).max(180);
const date = z.iso.datetime();
const conflict = () => new HttpError(409, 'changed', 'Rekod sudah berubah atau wujud. Muat semula.');
async function input<T>(c: Ctx, schema: z.ZodType<T>) {
  const parsed = schema.safeParse(await readJson(c));
  if (!parsed.success) throw bad('Semak medan ' + parsed.error.issues[0].path.join('.'));
  return parsed.data;
}
function admin(c: Ctx) {
  const user = c.get('user');
  if (user.role !== 'super_admin' && user.role !== 'admin') throw forbidden();
  return user;
}
function zone(c: Ctx, n: number) {
  if (!inZone(c.get('user'), n)) throw notFound();
  return n;
}
async function mission(c: Ctx, write = false) {
  const user = c.get('user');
  const row = await c.env.DB.prepare('SELECT id,zone_id,team_id FROM drone_missions WHERE id=?')
    .bind(intParam(c.req.param('mid')))
    .first<{ id: number; zone_id: number; team_id: number }>();
  if (!row || !inZone(user, row.zone_id) || (user.role === 'operator' && user.team_id !== row.team_id))
    throw notFound();
  if (write && user.role === 'viewer') throw forbidden();
  return row;
}
const assetFields =
  "p.id,p.team_id,p.lat,p.lng,p.asset_kind,p.is_sample,s.name||' / '||p.no_tiang_rondaan||' · '||p.asset_kind||CASE WHEN p.is_sample=1 THEN ' (contoh)' ELSE '' END AS label";
const assetJoin = ' FROM poles p JOIN substations s ON s.id=p.substation_id ';
api.get('/', async (c) => {
  const user = c.get('user'),
    db = c.env.DB;
  const zid = zone(c, intParam(c.req.query('zone')));
  const team = user.role === 'operator' ? (user.team_id ?? -1) : 0;
  const [missions, drones, pilots, assets] = await db.batch([
    db
      .prepare(
        `SELECT m.id,m.area,m.flight_at,m.pilot,d.name drone,
 (SELECT count(*) FROM drone_mission_assets WHERE mission_id=m.id) total,
 (SELECT count(*) FROM drone_mission_assets WHERE mission_id=m.id AND inspected=1) inspected,
 (SELECT count(*) FROM drone_media WHERE mission_id=m.id AND ready=1) files,
 count(CASE WHEN f.status='pending' THEN 1 END) pending,
 count(CASE WHEN f.status='confirmed' THEN 1 END) confirmed
 FROM drone_missions m JOIN drones d ON d.id=m.drone_id
 LEFT JOIN drone_media r ON r.mission_id=m.id LEFT JOIN drone_findings f ON f.media_id=r.id
 WHERE m.zone_id=? AND (?=0 OR m.team_id=?) GROUP BY m.id ORDER BY m.flight_at DESC`,
      )
      .bind(zid, team, team),
    db.prepare('SELECT * FROM drones WHERE zone_id=?').bind(zid),
    db
      .prepare(
        "SELECT id,name,team_id,user_id IS NOT NULL registered FROM users LEFT JOIN drone_pilots ON user_id=id WHERE active=1 AND role='operator' AND zone_id=? AND ?=1",
      )
      .bind(zid, Number(['admin', 'super_admin'].includes(user.role))),
    db
      .prepare(
        'SELECT ' + assetFields + assetJoin + 'WHERE p.deleted_at IS NULL AND p.zone_id=? AND ?=1 ORDER BY label',
      )
      .bind(zid, Number(['admin', 'super_admin'].includes(user.role))),
  ]);
  return c.json({
    missions: missions.results,
    drones: drones.results,
    pilots: pilots.results,
    assets: assets.results,
    ai: (c.env.DRONE_AI_TOKEN?.length ?? 0) >= 32,
  });
});
api.post('/fleet', async (c) => {
  const user = admin(c);
  const d = await input(c, z.object({ zone: id, name: label, model: label, camera: label }));
  const db = c.env.DB;
  const [result] = await db.batch([
    db
      .prepare('INSERT OR IGNORE INTO drones(zone_id,name,model,camera) VALUES(?,?,?,?)')
      .bind(zone(c, d.zone), d.name, d.model, d.camera),
    auditStmt(db, user, 'drone.register', 'zone', d.zone, d),
  ]);
  if (!result.meta.changes) throw conflict();
  return c.json({ id: result.meta.last_row_id });
});
api.post('/pilot', async (c) => {
  const user = admin(c),
    db = c.env.DB;
  const d = await input(c, z.object({ zone: id, user: id }));
  await db.batch([
    db
      .prepare(
        "INSERT OR IGNORE INTO drone_pilots SELECT id FROM users WHERE active=1 AND role='operator' AND zone_id=? AND id=?",
      )
      .bind(zone(c, d.zone), d.user),
    auditStmt(db, user, 'drone.pilot', 'user', d.user),
  ]);
  return c.json({ ok: true });
});
api.post('/missions', async (c) => {
  const user = admin(c),
    db = c.env.DB;
  const d = await input(
    c,
    z.object({ zone: id, drone: id, pilot: id, area: label, flight_at: date, assets: z.array(id).min(1).max(2000) }),
  );
  const ids = JSON.stringify(d.assets);
  const row = await db
    .prepare(
      `SELECT u.team_id,u.name FROM users u JOIN drone_pilots ON user_id=u.id JOIN drones d ON d.zone_id=u.zone_id
 WHERE d.id=? AND u.zone_id=? AND u.id=? AND u.active=1 AND u.role='operator' AND u.team_id IS NOT NULL
 AND (SELECT count(*) FROM poles WHERE deleted_at IS NULL AND zone_id=u.zone_id AND (team_id=u.team_id OR team_id IS NULL) AND id IN (SELECT value FROM json_each(?)) HAVING count(DISTINCT is_sample)=1)=?`,
    )
    .bind(d.drone, zone(c, d.zone), d.pilot, ids, d.assets.length)
    .first<{ team_id: number; name: string }>();
  if (!row) throw bad('Semak zon, pasukan, juruterbang dan aset');
  const [res] = await db.batch([
    db
      .prepare(
        'INSERT INTO drone_missions(zone_id,team_id,drone_id,pilot,pilot_id,area,flight_at,created_by,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
      )
      .bind(d.zone, row.team_id, d.drone, row.name, d.pilot, d.area, d.flight_at, user.id, now()),
    db
      .prepare(
        'INSERT INTO drone_mission_assets(mission_id,pole_id) SELECT (SELECT max(id) FROM drone_missions),value FROM json_each(?)',
      )
      .bind(ids),
    auditStmt(db, user, 'drone.mission', 'zone', d.zone, { area: d.area }),
  ]);
  return c.json({ id: res.meta.last_row_id });
});
api.get('/history/:id', async (c) => {
  const u = c.get('user');
  return c.json(
    (
      await c.env.DB.prepare(
        `SELECT m.id,m.zone_id,m.area,m.flight_at,a.inspected FROM drone_missions m JOIN drone_mission_assets a ON a.mission_id=m.id JOIN poles p ON a.pole_id=p.id AND p.zone_id=m.zone_id WHERE a.pole_id=? AND (? OR m.zone_id=?) AND (? OR m.team_id=?) ORDER BY flight_at DESC`,
      )
        .bind(
          intParam(c.req.param('id')),
          Number(u.role === 'super_admin'),
          u.zone_id,
          Number(u.role !== 'operator'),
          u.team_id,
        )
        .all()
    ).results,
  );
});
api.get('/:mid', async (c) => {
  const m = await mission(c),
    db = c.env.DB;
  const [assets, media, findings, tracks] = await db.batch([
    db
      .prepare(
        'SELECT ' +
          assetFields +
          ',a.inspected' +
          assetJoin +
          'JOIN drone_mission_assets a ON a.pole_id=p.id WHERE a.mission_id=? AND p.deleted_at IS NULL AND p.zone_id=?',
      )
      .bind(m.id, m.zone_id),
    db
      .prepare(
        'SELECT r.id,r.name,r.kind,r.size,r.mime,r.captured,r.lat,r.lng,r.night,r.ready,j.state,j.progress,j.error,j.version,j.assessment FROM drone_media r LEFT JOIN drone_analysis_jobs j ON j.media_id=r.id WHERE r.mission_id=? ORDER BY r.id DESC',
      )
      .bind(m.id),
    db
      .prepare(
        'SELECT f.*,d.status work FROM drone_findings f JOIN drone_media r ON r.id=f.media_id LEFT JOIN defects d ON d.id=f.defect_id WHERE r.mission_id=? ORDER BY f.id DESC',
      )
      .bind(m.id),
    db.prepare('SELECT points FROM drone_flight_tracks WHERE mission_id=?').bind(m.id),
  ]);
  return c.json({
    assets: assets.results,
    media: media.results,
    findings: findings.results,
    points: JSON.parse(String((tracks.results[0] as { points: string })?.points ?? '[]')),
  });
});
api.post('/:mid/track', async (c) => {
  const m = await mission(c, true);
  const points = await input(
    c,
    z
      .array(z.tuple([lng, lat, date]))
      .min(2)
      .max(25000),
  );
  await c.env.DB.prepare('INSERT OR REPLACE INTO drone_flight_tracks VALUES(?,?)')
    .bind(m.id, JSON.stringify(points.sort((a, b) => Date.parse(a[2]) - Date.parse(b[2]))))
    .run();
  return c.json({ ok: true });
});
api.post('/:mid/coverage', async (c) => {
  const user = admin(c),
    m = await mission(c, true),
    db = c.env.DB;
  const d = await input(c, z.object({ asset: id, checked: z.boolean() }));
  await db.batch([
    db
      .prepare('UPDATE drone_mission_assets SET inspected=? WHERE mission_id=? AND pole_id=?')
      .bind(Number(d.checked), m.id, d.asset),
    auditStmt(db, user, 'drone.coverage', 'mission', m.id, d),
  ]);
  return c.json({ ok: true });
});

const formats = ['image/jpeg', 'image/png', 'image/webp', 'video/mp4', 'video/quicktime', 'image/tiff'] as const;
api.post('/:mid/upload', async (c) => {
  const m = await mission(c, true),
    db = c.env.DB,
    bucket = c.env.PHOTOS;
  const d = await input(
    c,
    z.object({
      name: label,
      mime: z.enum(formats),
      size: id.max(20 * 1024 ** 3),
      captured: date,
      lat: lat.nullable(),
      lng: lng.nullable(),
      night: z.boolean(),
      fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  );
  const find = () =>
    db
      .prepare('SELECT id,ready FROM drone_media WHERE mission_id=? AND fingerprint=?')
      .bind(m.id, d.fingerprint)
      .first<{ id: number; ready: number }>();
  let row = await find();
  if (!row) {
    const key = 'drone/' + m.zone_id + '/' + crypto.randomUUID();
    const upload = await bucket.createMultipartUpload(key, { httpMetadata: { contentType: d.mime } });
    const kind = d.mime === 'image/tiff' ? 'thermal' : d.mime.startsWith('video') ? 'video' : 'photo';
    try {
      const res = await db
        .prepare(
          'INSERT OR IGNORE INTO drone_media(mission_id,name,kind,mime,size,captured,lat,lng,night,fingerprint,object_key,upload_id,uploader) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
        )
        .bind(
          m.id,
          d.name,
          kind,
          d.mime,
          d.size,
          d.captured,
          d.lat,
          d.lng,
          Number(d.night),
          d.fingerprint,
          key,
          upload.uploadId,
          c.get('user').id,
        )
        .run();
      if (!res.meta.changes) await upload.abort();
    } catch (e) {
      await upload.abort();
      throw e;
    }
    row = await find();
  }
  if (!row) throw conflict();
  const parts = await db.prepare('SELECT part FROM drone_parts WHERE media_id=?').bind(row.id).all();
  return c.json({ ...row, parts: parts.results.map((p) => p.part) });
});
async function media(c: Ctx, write = false) {
  const m = await mission(c, write);
  const r = await c.env.DB.prepare('SELECT * FROM drone_media WHERE id=? AND mission_id=?')
    .bind(intParam(c.req.param('rid')), m.id)
    .first<{
      id: number;
      size: number;
      object_key: string;
      upload_id: string;
      ready: number;
      mime: string;
      night: number;
      kind: string;
    }>();
  if (!r) throw notFound();
  return r;
}
function sniff(b: Uint8Array, mime: string) {
  const prefix = String.fromCharCode(...b.slice(0, 12));
  switch (mime) {
    case 'image/jpeg':
      return b[0] === 255 && b[1] === 216 && b[2] === 255;
    case 'image/png':
      return b[0] === 137 && prefix.slice(1, 4) === 'PNG';
    case 'image/webp':
      return prefix.startsWith('RIFF') && prefix.endsWith('WEBP');
    case 'image/tiff':
      return prefix.startsWith('II*\0') || prefix.startsWith('MM\0*');
    default:
      return prefix.slice(4, 8) === 'ftyp';
  }
}
api.put('/:mid/media/:rid/:part', async (c) => {
  const r = await media(c, true),
    part = intParam(c.req.param('part'));
  const expected = Math.min(chunkSize, r.size - (part - 1) * chunkSize);
  if (r.ready || expected <= 0 || Number(c.req.header('content-length')) !== expected)
    throw bad('Saiz bahagian tidak sah');
  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (part === 1 && !sniff(bytes, r.mime)) throw bad('Format rakaman tidak sepadan');
  const result = await c.env.PHOTOS.resumeMultipartUpload(r.object_key, r.upload_id).uploadPart(part, bytes);
  await c.env.DB.prepare('INSERT OR REPLACE INTO drone_parts VALUES(?,?,?)').bind(r.id, part, result.etag).run();
  return c.json({ ok: true });
});
api.post('/:mid/media/:rid/finish', async (c) => {
  const r = await media(c, true),
    db = c.env.DB,
    bucket = c.env.PHOTOS;
  if (!r.ready) {
    const parts = await db
      .prepare('SELECT part partNumber,etag FROM drone_parts WHERE media_id=? ORDER BY part')
      .bind(r.id)
      .all<R2UploadedPart>();
    if (parts.results.length !== Math.ceil(r.size / chunkSize)) throw bad('Rakaman belum lengkap');
    if (!(await bucket.head(r.object_key)))
      await bucket.resumeMultipartUpload(r.object_key, r.upload_id).complete(parts.results);
    await db.prepare('UPDATE drone_media SET ready=1 WHERE id=?').bind(r.id).run();
  }
  if ((c.env.DRONE_AI_TOKEN?.length ?? 0) >= 32) await enqueue(c.env, r.id);
  return c.json({ ok: true });
});
api.get('/:mid/media/:rid', async (c) => {
  if (c.get('user').role === 'viewer') throw forbidden();
  const r = await media(c);
  if (!r.ready) throw notFound();
  const object = await c.env.PHOTOS.get(r.object_key, { range: c.req.raw.headers });
  if (!object) throw notFound();
  const headers = new Headers({
    'content-type': r.mime,
    'accept-ranges': 'bytes',
    'cache-control': 'private, no-store',
  });
  const range = object.range;
  if (range && 'offset' in range && range.offset !== undefined && range.length) {
    headers.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${object.size}`);
    headers.set('content-length', String(range.length));
    return new Response(object.body, { status: 206, headers });
  }
  return new Response(object.body, { headers });
});
api.post('/:mid/media/:rid/analyse', async (c) => {
  const r = await media(c, true);
  if (!r.ready || (c.env.DRONE_AI_TOKEN?.length ?? 0) < 32) throw bad('Pemproses AI belum tersedia');
  await enqueue(c.env, r.id, true);
  return c.json({ ok: true });
});
const decision = z.object({ category: z.enum(droneCategories), severity: z.enum(SEVERITIES), asset: id });
api.post('/:mid/media/:rid/findings', async (c) => {
  const r = await media(c, true);
  if (!r.ready) throw bad('Rakaman belum lengkap');
  const d = await input(c, decision.extend({ seconds: z.number().min(0), note: label }));
  await validateAsset(c, d.asset, d.category);
  const result = await c.env.DB.prepare(
    'INSERT INTO drone_findings(media_id,pole_id,category,severity,seconds,original,reason,created_by) VALUES(?,?,?,?,?,?,?,?)',
  )
    .bind(r.id, d.asset, d.category, d.severity, d.seconds, JSON.stringify(d), d.note, c.get('user').id)
    .run();
  return c.json({ id: result.meta.last_row_id });
});
async function validateAsset(c: Ctx, asset: number, category: (typeof droneCategories)[number]) {
  const m = await mission(c, true);
  const p = await c.env.DB.prepare(
    'SELECT p.asset_kind,p.team_id,p.is_sample FROM poles p JOIN drone_mission_assets a ON a.pole_id=p.id WHERE a.mission_id=? AND p.id=? AND p.deleted_at IS NULL AND p.zone_id=?',
  )
    .bind(m.id, asset, m.zone_id)
    .first<{ asset_kind: AssetKind; team_id: number | null; is_sample: number }>();
  if (!p || !DEFECT_CATEGORY_INFO[category].kinds.includes(p.asset_kind)) throw bad('Kategori atau aset tidak sepadan');
  return p;
}
api.post('/:mid/review/:fid', async (c) => {
  const user = admin(c),
    m = await mission(c, true),
    db = c.env.DB,
    fid = intParam(c.req.param('fid'));
  const d = await input(
    c,
    z.union([
      decision.extend({ status: z.literal('confirmed'), reason: z.string().trim().max(500) }),
      z.object({ status: z.enum(['rejected', 'reinspect']), reason: label }),
    ]),
  );
  const file = await db
    .prepare(
      'SELECT r.kind,r.night,f.status FROM drone_findings f JOIN drone_media r ON r.id=f.media_id WHERE f.id=? AND r.mission_id=?',
    )
    .bind(fid, m.id)
    .first();
  if (!file) throw notFound();
  if (file.status !== 'pending') throw conflict();
  const t = now(),
    stmts: D1PreparedStatement[] = [];
  if (d.status === 'confirmed') {
    const p = await validateAsset(c, d.asset, d.category);
    if ((d.category === 'SUHU' && file.kind !== 'thermal') || (d.category === 'LAMPU_PADAM' && !file.night))
      throw bad('Bukti terma atau rakaman malam diperlukan');
    const ref = crypto.randomUUID();
    stmts.push(
      db
        .prepare(
          `INSERT INTO defects(ref,pole_id,zone_id,category,task_type,severity,description,assigned_team_id,reported_by,reported_by_name,reported_at,is_sample)
 SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM drone_findings WHERE id=? AND status='pending')
 AND NOT EXISTS(SELECT 1 FROM defects WHERE pole_id=? AND category=? AND status!='disahkan')`,
        )
        .bind(
          ref,
          d.asset,
          m.zone_id,
          d.category,
          defectTask(d.category, p.asset_kind),
          d.severity,
          'Drone #' + m.id + ' / ' + fid + ' ' + d.reason,
          p.team_id ?? m.team_id,
          user.id,
          user.name,
          t,
          p.is_sample,
          fid,
          d.asset,
          d.category,
        ),
      db
        .prepare(
          "INSERT INTO stage_events(pole_id,zone_id,defect_id,stage,actor_id,actor_name,note,at) SELECT pole_id,zone_id,id,'DEFECT',?,?,description,? FROM defects WHERE ref=?",
        )
        .bind(user.id, user.name, t, ref),
      db
        .prepare(
          `UPDATE drone_findings SET status='confirmed',pole_id=?,category=?,severity=?,reason=?,reviewer=?,reviewed_at=?,defect_id=(SELECT id FROM defects WHERE pole_id=? AND category=? AND status!='disahkan' ORDER BY id LIMIT 1) WHERE id=? AND status='pending'`,
        )
        .bind(d.asset, d.category, d.severity, d.reason, user.id, t, d.asset, d.category, fid),
      db
        .prepare(
          "UPDATE drone_mission_assets SET inspected=1 WHERE mission_id=? AND pole_id=(SELECT pole_id FROM drone_findings WHERE id=? AND status='confirmed')",
        )
        .bind(m.id, fid),
      db.prepare(recomputePoleSql('id=?2')).bind(t, d.asset),
      bumpRev(db, m.zone_id),
    );
  } else
    stmts.push(
      db
        .prepare("UPDATE drone_findings SET status=?,reason=?,reviewer=?,reviewed_at=? WHERE id=? AND status='pending'")
        .bind(d.status, d.reason, user.id, t, fid),
    );
  const results = await db.batch([...stmts, auditStmt(db, user, 'drone.review', 'finding', fid, d)]);
  if (!results[d.status === 'confirmed' ? 2 : 0].meta.changes) throw conflict();
  return c.json({ ok: true });
});
