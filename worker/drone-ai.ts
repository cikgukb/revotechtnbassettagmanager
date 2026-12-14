import { Hono } from 'hono';
import { z } from 'zod';
import { type Env, type AppEnv, now, forbidden, bad, notFound, readJson } from './lib';
import { droneCategories } from '../shared/drone';
import { SEVERITIES } from '../shared/types';

export async function enqueue(env: Env, media: number, retry = false) {
  const state = env.DRONE_QUEUE ? 'queued' : 'ready';
  const res = await env.DB.prepare(
    `INSERT INTO drone_analysis_jobs(media_id,state,updated) VALUES(?,?,?)
 ON CONFLICT(media_id) DO UPDATE SET state=excluded.state,updated=excluded.updated,attempts=0,error=NULL,progress=0
 WHERE ? AND (state='failed' OR (state='queued' AND updated<?)) RETURNING id`,
  )
    .bind(media, state, now(), Number(retry), new Date(Date.now() - 120000).toISOString())
    .first<{ id: number }>();
  if (res && env.DRONE_QUEUE) {
    try {
      await env.DRONE_QUEUE.send(res.id);
    } catch {
      await env.DB.prepare(
        "UPDATE drone_analysis_jobs SET state='failed',error='Queue gagal' WHERE id=? AND state='queued'",
      )
        .bind(res.id)
        .run();
    }
  }
}
export async function dispatch(batch: MessageBatch<number>, env: Env) {
  for (const msg of batch.messages) {
    await env.DB.prepare("UPDATE drone_analysis_jobs SET state='ready',updated=? WHERE id=? AND state='queued'")
      .bind(now(), msg.body)
      .run();
    msg.ack();
  }
}
export const processor = new Hono<AppEnv>();
processor.use('*', async (c, next) => {
  const key = c.env.DRONE_AI_TOKEN;
  if (!key || key.length < 32 || c.req.header('authorization') !== 'Bearer ' + key) throw forbidden();
  await next();
});
processor.post('/claim', async (c) => {
  const db = c.env.DB,
    lease = crypto.randomUUID();
  const cutoff = new Date(Date.now() - 900000).toISOString();
  await db
    .prepare(
      "UPDATE drone_analysis_jobs SET state='failed',error='Pemproses terputus',lease=NULL WHERE state='running' AND updated<? AND attempts>=3",
    )
    .bind(cutoff)
    .run();
  const row = await db
    .prepare(
      `UPDATE drone_analysis_jobs SET state='running',attempts=attempts+1,lease=?,updated=?,progress=0,error=NULL
 WHERE id=(SELECT id FROM drone_analysis_jobs WHERE state='ready' OR (state='running' AND updated<?) ORDER BY updated LIMIT 1) RETURNING media_id`,
    )
    .bind(lease, now(), cutoff)
    .first();
  if (!row) return c.json(null);
  const file = await db.prepare('SELECT kind,night,mime FROM drone_media WHERE id=?').bind(row.media_id).first();
  return c.json({ ...file, lease });
});
processor.get('/:lease', async (c) => {
  const file = await c.env.DB.prepare(
    "SELECT object_key FROM drone_media r JOIN drone_analysis_jobs j ON j.media_id=r.id WHERE j.lease=? AND j.state='running'",
  )
    .bind(c.req.param('lease'))
    .first<{ object_key: string }>();
  if (!file) throw notFound();
  const object = await c.env.PHOTOS.get(file.object_key);
  if (!object) throw notFound();
  return new Response(object.body);
});
const ratio = z.number().min(0).max(1);
const report = z.discriminatedUnion('type', [
  z.object({ type: z.literal('progress'), progress: z.number().int().min(0).max(99) }),
  z.object({ type: z.literal('error'), error: z.string().max(300) }),
  z.object({
    type: z.literal('done'),
    version: z.string().min(1).max(150),
    assessment: z.string().max(1000),
    findings: z
      .array(
        z.object({
          category: z.enum(droneCategories),
          severity: z.enum(SEVERITIES),
          seconds: z.number().nonnegative(),
          confidence: ratio,
          temperature: z.number().optional(),
          box: z.tuple([ratio, ratio, ratio, ratio]).refine(([x, y, r, b]) => x < r && y < b),
        }),
      )
      .max(1000),
  }),
]);
processor.post('/:lease', async (c) => {
  const db = c.env.DB,
    lease = c.req.param('lease');
  const parsed = report.safeParse(await readJson(c));
  if (!parsed.success) throw bad('Laporan tidak sah');
  const d = parsed.data;
  if (d.type === 'progress')
    await db
      .prepare('UPDATE drone_analysis_jobs SET progress=?,updated=? WHERE lease=?')
      .bind(d.progress, now(), lease)
      .run();
  if (d.type === 'error')
    await db
      .prepare(
        "UPDATE drone_analysis_jobs SET error=?,state=CASE WHEN attempts>=3 THEN 'failed' ELSE 'ready' END,lease=NULL,updated=? WHERE lease=?",
      )
      .bind(d.error, now(), lease)
      .run();
  if (d.type === 'done') {
    const file = await db
      .prepare('SELECT kind,night FROM drone_media r JOIN drone_analysis_jobs j ON j.media_id=r.id WHERE lease=?')
      .bind(lease)
      .first();
    if (!file) throw notFound();
    if (
      d.findings.some(
        (f) =>
          (f.category === 'SUHU') !== (file.kind === 'thermal') ||
          (f.category === 'SUHU' && f.temperature === undefined) ||
          (f.category === 'LAMPU_PADAM' && !file.night),
      )
    )
      throw bad('Bukti tidak sesuai');
    await db.batch([
      db
        .prepare(
          `INSERT INTO drone_findings(media_id,category,severity,seconds,confidence,box,original,reason)
 SELECT media_id,value->>'category',value->>'severity',value->>'seconds',value->>'confidence',value->>'box',value,CASE WHEN value->>'temperature' IS NOT NULL THEN 'Suhu maksimum dalam kotak '||(value->>'temperature')||' °C' END FROM drone_analysis_jobs,json_each(?) WHERE lease=?`,
        )
        .bind(JSON.stringify(d.findings), lease),
      db
        .prepare(
          "UPDATE drone_analysis_jobs SET state='done',version=?,assessment=?,progress=100,lease=NULL,updated=? WHERE lease=?",
        )
        .bind(d.version, d.assessment, now(), lease),
    ]);
  }
  return c.json({ ok: true });
});
