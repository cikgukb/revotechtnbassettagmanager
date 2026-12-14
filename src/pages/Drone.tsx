import { useState, useEffect, useRef, type FormEvent } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useApp } from '../store';
import { api, errMsg } from '../api';
import { useLocation, Link, navigate } from '../router';
import { DEFECT_CATEGORY_INFO, SEVERITIES } from '../../shared/types';
import {
  type Detail,
  type Finding,
  type Media,
  type Mission,
  type Overview,
  droneCategories,
  position,
} from '../../shared/drone';
import { FlightMap, Preview, track, upload, UploadForm } from './DroneMedia';
import './drone.css';

const tabs = [
  'Dashboard',
  'Misi penerbangan',
  'Peta 3D',
  'Galeri',
  'Pemeriksaan AI',
  'Pengesahan',
  'Laporan',
  'Pengurusan',
];
const statuses: Record<string, string> = {
  pending: 'Menunggu semakan',
  confirmed: 'Disahkan',
  rejected: 'Ditolak',
  reinspect: 'Periksa semula',
  queued: 'Dalam barisan',
  ready: 'Menunggu pemproses',
  running: 'Menganalisis',
  done: 'Selesai',
  failed: 'Gagal',
};
const time = (iso: string) => new Date(iso).toLocaleString('ms-MY');
const values = (e: FormEvent<HTMLFormElement>) => {
  e.preventDefault();
  return Object.fromEntries(new FormData(e.currentTarget));
};
type Action = (path: string, data: unknown) => void;
export default function Drone() {
  const { user, meta, touch } = useApp(),
    { query } = useLocation();
  const admin = ['super_admin', 'admin'].includes(user!.role),
    write = user!.role !== 'viewer';
  const zone = Number(query.get('zone')) || user!.zone_id || meta.zones[0]?.id;
  const selected = Number(query.get('mission'));
  const [tab, setTab] = useState(selected ? 6 : 0);
  const [info, setInfo] = useState<Overview>();
  const [loaded, setDetail] = useState<Detail & { mid: number }>();
  const [rev, reload] = useState(0),
    [busy, setBusy] = useState(''),
    [error, setError] = useState('');
  const mission = info?.missions.find((x) => x.id === selected) ?? info?.missions[0];
  const mid = mission?.id;
  const detail = loaded?.mid === mid ? loaded : undefined;
  const base = '/drone/' + mid;
  const guard = useRef(false);
  useEffect(() => {
    if (!zone) return;
    let active = true;
    setInfo(undefined);
    setDetail(undefined);
    api
      .get<Overview>('/drone?zone=' + zone)
      .then((result) => {
        if (active) setInfo(result);
      })
      .catch((e) => {
        if (active) setError(errMsg(e));
      });
    return () => {
      active = false;
    };
  }, [zone, rev]);
  useEffect(() => {
    if (!mid) return;
    let active = true,
      timer: number;
    setDetail(undefined);
    async function refresh() {
      try {
        const data = await api.get<Detail>('/drone/' + mid);
        if (!active) return;
        setDetail({ ...data, mid: mid! });
        if (data.media.some((f) => f.state === 'done'))
          api
            .get<Overview>('/drone?zone=' + zone)
            .then((result) => {
              if (active) setInfo(result);
            })
            .catch((e) => {
              if (active) setError(errMsg(e));
            });
        if (data.media.some((f) => ['running', 'ready', 'queued'].includes(f.state)))
          timer = window.setTimeout(refresh, 6000);
      } catch (e) {
        if (active) setError(errMsg(e));
      }
    }
    refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [mid, rev]);
  function open(id: number, index: number) {
    navigate('/drone?zone=' + zone + '&mission=' + id);
    setTab(index);
  }
  async function run(task: () => Promise<unknown>) {
    if (guard.current) return;
    guard.current = true;
    setBusy('Menyimpan…');
    setError('');
    try {
      await task();
      reload((x) => x + 1);
      touch();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      guard.current = false;
      setBusy('');
    }
  }
  const send: Action = (path, data) =>
    run(async () => {
      const result = await api.post<{ id: number }>('/drone/' + path, data);
      if (path === 'missions') open(result.id, 3);
    });
  const total = (field: 'inspected' | 'total' | 'confirmed' | 'pending') =>
    info!.missions.reduce((sum, m) => sum + m[field], 0);
  return (
    <section className="drone mx-auto max-w-7xl space-y-4 p-4 md:p-7 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-navy-900">Pemeriksaan Drone</h1>
        <select
          className="no-print"
          aria-label="Zon"
          value={zone ?? ''}
          disabled={!!busy}
          onChange={(e) => {
            navigate('/drone?zone=' + e.target.value);
            setTab(0);
            setError('');
          }}
        >
          {meta.zones.map((z) => (
            <option value={z.id} key={z.id}>
              {z.name}
            </option>
          ))}
        </select>
      </div>
      <nav className="no-print flex gap-1 overflow-x-auto border-b border-slate-300">
        {tabs.map(
          (label, i) =>
            (i !== 7 || admin) &&
            (i !== 5 || admin) &&
            (i !== 4 || write) &&
            (i !== 3 || write) && (
              <button disabled={!!busy} key={label} aria-current={tab === i} onClick={() => setTab(i)}>
                {label}
              </button>
            ),
        )}
      </nav>
      {error && (
        <div role="alert" className="sticky top-0 z-20 rounded bg-red-100 p-3 text-red-900">
          {error}
        </div>
      )}
      {busy && (
        <div role="status" className="sticky top-0 z-20 bg-amber-100 p-3">
          {busy}
        </div>
      )}
      {!zone ? (
        <p>Daftar zon di Pengguna & Tetapan dahulu.</p>
      ) : !info ? (
        <p>Memuatkan…</p>
      ) : (
        <fieldset className="min-w-0 space-y-4" disabled={!!busy}>
          {tab === 0 && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {[
                ['Misi', info.missions.length],
                ['Aset diperiksa', total('inspected') + ' / ' + total('total')],
                ['Menunggu semakan', total('pending')],
                ['Disahkan', total('confirmed')],
              ].map(([name, n], i) => (
                <div key={name} className={'rounded-xl p-5 ' + (i === 0 ? 'bg-navy-900 text-white' : 'card')}>
                  <span>{name}</span>
                  <div className={'mt-2 text-3xl font-bold ' + (i === 0 ? 'text-volt-400' : '')}>{n}</div>
                </div>
              ))}
            </div>
          )}
          {tab === 7 && <Management info={info} zone={zone} send={send} />}
          {tab === 1 && admin && <Create info={info} zone={zone} send={send} manage={() => setTab(7)} />}
          {tab <= 1 && (
            <div className="card divide-y divide-slate-200">
              <div className="flex items-center justify-between p-4">
                <h3>Senarai misi</h3>
                {tab === 0 && admin && <button onClick={() => setTab(1)}>+ Misi baharu</button>}
              </div>
              {!mission && (
                <p className="p-5">
                  Belum ada misi untuk zon ini.{admin && ' Daftarkan drone dan juruterbang di Pengurusan.'}
                </p>
              )}
              {info.missions.map((m) => (
                <button className="mission" key={m.id} onClick={() => open(m.id, 2)}>
                  <span>
                    <strong>
                      #{m.id} · {m.area}
                    </strong>
                    <small>{time(m.flight_at)}</small>
                  </span>
                  <span>
                    {m.pilot}
                    <small>{m.drone}</small>
                  </span>
                  <span>
                    {m.inspected} / {m.total} aset<small>{m.files} rakaman</small>
                  </span>
                  <span>{m.pending} perlu disemak →</span>
                </button>
              ))}
            </div>
          )}
          {tab >= 2 &&
            tab <= 6 &&
            (!mission ? (
              <p>Sila pilih atau daftar misi dahulu.</p>
            ) : (
              <>
                <div className="no-print flex flex-wrap items-center gap-3">
                  <select aria-label="Pilih misi" value={mid} onChange={(e) => open(Number(e.target.value), tab)}>
                    {info.missions.map((m) => (
                      <option key={m.id} value={m.id}>
                        #{m.id} · {m.area} · {time(m.flight_at)}
                      </option>
                    ))}
                  </select>
                  <span>
                    {mission.pilot} · {mission.drone}
                  </span>
                </div>
                {detail && (
                  <div key={mid} className="space-y-4">
                    {detail.assets.some((a) => a.is_sample) && (
                      <p className="rounded-lg bg-amber-100 p-3">Misi ini melibatkan aset contoh.</p>
                    )}
                    {tab === 2 && (
                      <>
                        <FlightMap data={detail} />
                        {write && (
                          <label className="block card p-4">
                            Import atau ganti laluan GPX atau CSV (lng,lat,time dalam ISO 8601)
                            <input
                              type="file"
                              accept=".gpx,.csv"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                if (f) run(async () => api.post(base + '/track', await track(f)));
                              }}
                            />
                          </label>
                        )}
                        <div className="card p-4">
                          <h3>Senarai semak aset</h3>
                          {detail.assets.map((a) => (
                            <div
                              key={a.id}
                              className="flex items-center justify-between border-b border-slate-100 py-2"
                            >
                              <Link to={'/tiang/' + a.id}>{a.label}</Link>
                              <label>
                                <input
                                  type="checkbox"
                                  disabled={!admin}
                                  checked={!!a.inspected}
                                  onChange={(e) => send(mid + '/coverage', { asset: a.id, checked: e.target.checked })}
                                />{' '}
                                Diperiksa
                              </label>
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                    {tab === 3 && <UploadForm send={(form) => run(() => upload(mission.id, form, setBusy))} />}
                    {(tab === 3 || tab === 4) && (
                      <>
                        {tab === 4 && !info.ai && (
                          <p className="rounded-lg bg-amber-100 p-4">
                            Pemproses AI belum dikonfigurasi. Semakan manual tersedia dalam Galeri.
                          </p>
                        )}
                        {!detail.media.length && <p>Belum ada rakaman.</p>}
                        <div className="grid gap-4 lg:grid-cols-2">
                          {detail.media.map((file) => (
                            <article className="card p-4 space-y-3 min-w-0" key={file.id}>
                              {file.ready ? (
                                <Preview mid={mission.id} file={file} />
                              ) : (
                                <strong>{file.name} · Muat naik belum lengkap</strong>
                              )}
                              <p>
                                {time(file.captured)} · {(file.size / 1048576).toFixed(1)} MB ·{' '}
                                {file.kind === 'thermal'
                                  ? 'Terma · semak bacaan dalam fail asal'
                                  : file.night
                                    ? 'Malam'
                                    : 'Siang'}
                              </p>
                              {tab === 4 ? (
                                <>
                                  <h3>
                                    {statuses[file.state] ?? 'Tidak Dapat Dinilai'} {file.state && file.progress + '%'}
                                  </h3>
                                  <p>
                                    {file.version} {file.assessment} {file.error}
                                  </p>
                                  {info.ai &&
                                    !!file.ready &&
                                    (!file.state || ['failed', 'queued'].includes(file.state)) && (
                                      <button onClick={() => send(mid + '/media/' + file.id + '/analyse', {})}>
                                        Jalankan analisis
                                      </button>
                                    )}
                                  {detail.findings
                                    .filter((f) => f.media_id === file.id && f.confidence !== null)
                                    .map((f) => (
                                      <Summary key={f.id} f={f} file={file} data={detail} mid={mission.id} />
                                    ))}
                                </>
                              ) : (
                                !!file.ready && (
                                  <details>
                                    <summary className="cursor-pointer font-semibold">+ Catat penemuan manual</summary>
                                    <Review file={file} data={detail} send={send} mid={mission.id} />
                                  </details>
                                )
                              )}
                            </article>
                          ))}
                        </div>
                      </>
                    )}
                    {tab === 5 && (
                      <>
                        {!detail.findings.length && <p>Belum ada penemuan.</p>}
                        {detail.findings.map((f) => {
                          const file = detail.media.find((r) => r.id === f.media_id)!;
                          return (
                            <article key={f.id} className="card grid gap-4 p-4 lg:grid-cols-2">
                              <Summary f={f} file={file} data={detail} mid={mission.id} />
                              {f.status === 'pending' && (
                                <Review f={f} file={file} data={detail} mid={mission.id} send={send} />
                              )}
                            </article>
                          );
                        })}
                      </>
                    )}
                    {tab === 6 && <Report data={detail} mission={mission} />}
                  </div>
                )}
              </>
            ))}
        </fieldset>
      )}
    </section>
  );
}
function Management({ info, zone, send }: { info: Overview; zone: number; send: Action }) {
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <form className="card space-y-3 p-5" onSubmit={(e) => send('fleet', { ...values(e), zone })}>
        <h3>Daftar drone</h3>
        {['Nama / nombor siri', 'Model', 'Kamera'].map((s, i) => (
          <label key={s}>
            {s}
            <input name={['name', 'model', 'camera'][i]} required maxLength={160} />
          </label>
        ))}
        <button>Daftar drone</button>
        {info.drones.map((d) => (
          <p key={d.id}>
            {d.name} · {d.model} · {d.camera}
          </p>
        ))}
      </form>
      <div className="card p-5 space-y-3">
        <h3>Juruterbang</h3>
        <p>Pilih Operator aktif daripada pasukan zon ini.</p>
        {info.pilots.map((p) => (
          <div key={p.id} className="flex justify-between items-center gap-3">
            {p.name}
            {p.registered ? (
              <strong className="text-emerald-700">Berdaftar</strong>
            ) : (
              <button onClick={() => send('pilot', { zone, user: p.id })}>Daftar juruterbang</button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
function Create({ info, zone, send, manage }: { info: Overview; zone: number; send: Action; manage: () => void }) {
  const pilots = info.pilots.filter((p) => p.registered);
  const [pilot, setPilot] = useState(pilots[0]?.id);
  const [search, setSearch] = useState('');
  const [picked, pick] = useState<number[]>([]);
  const [examples, setExamples] = useState(false);
  if (!pilots.length || !info.drones.length) return <button onClick={manage}>Daftar drone dan juruterbang</button>;
  const team = pilots.find((p) => p.id === pilot)?.team_id;
  const assets = info.assets.filter(
    (a) =>
      !!a.is_sample === examples &&
      (!a.team_id || a.team_id === team) &&
      a.label.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <form
      className="card p-5 space-y-4"
      onSubmit={(e) => {
        const d = values(e);
        send('missions', {
          zone,
          pilot,
          assets: picked,
          area: d.area,
          drone: Number(d.drone),
          flight_at: new Date(String(d.time)).toISOString(),
        });
      }}
    >
      <h3>Misi baharu</h3>
      {info.assets.some((a) => a.is_sample) && (
        <label>
          <input
            type="checkbox"
            checked={examples}
            onChange={(e) => {
              setExamples(e.target.checked);
              pick([]);
            }}
          />{' '}
          Gunakan aset contoh untuk latihan
        </label>
      )}
      {!examples && !info.assets.some((a) => !a.is_sample) && (
        <p>Daftar atau import aset sebenar di Senarai Tiang untuk memulakan misi operasi.</p>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Kawasan
          <input name="area" required maxLength={160} />
        </label>
        <label>
          Tarikh dan masa penerbangan
          <input name="time" type="datetime-local" required />
        </label>
        <label>
          Drone
          <select name="drone">
            {info.drones.map((d) => (
              <option value={d.id} key={d.id}>
                {d.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Juruterbang
          <select
            value={pilot}
            onChange={(e) => {
              setPilot(Number(e.target.value));
              pick([]);
            }}
          >
            {pilots.map((p) => (
              <option value={p.id} key={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <input
        type="search"
        placeholder="Cari pencawang, nombor tiang atau lampu"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => pick([...new Set([...picked, ...assets.map((a) => a.id)])])}>
          Pilih hasil carian ({assets.length})
        </button>
        <button type="button" onClick={() => pick([])}>
          Kosongkan pilihan
        </button>
      </div>
      {picked.length > 2000 && <p>Had 2,000 aset setiap misi.</p>}
      <div className="max-h-52 overflow-auto">
        {assets.map((a) => (
          <label className="block py-1" key={a.id}>
            <input
              type="checkbox"
              checked={picked.includes(a.id)}
              onChange={(e) => pick(e.target.checked ? [...picked, a.id] : picked.filter((i) => i !== a.id))}
            />{' '}
            {a.label}
          </label>
        ))}
      </div>
      <button disabled={!picked.length || picked.length > 2000}>Cipta misi · {picked.length} aset</button>
    </form>
  );
}

type Props = { f?: Finding; file: Media; mid: number; data: Detail };
function Summary({ f, file, mid, data }: Props & { f: Finding }) {
  const gps = position(file, data.points, f.seconds);
  return (
    <div className="space-y-2 min-w-0">
      <Preview mid={mid} file={file} finding={f} />
      <h3>
        #{f.id} · {DEFECT_CATEGORY_INFO[f.category].label}
      </h3>
      <p>
        {statuses[f.status]} · {f.severity} ·{' '}
        {f.confidence === null ? 'Manual' : 'AI ' + Math.round(f.confidence * 100) + '%'}
      </p>
      <p>
        {time(new Date(Date.parse(file.captured) + f.seconds * 1000).toISOString())} ·{' '}
        {gps ? gps.lat.toFixed(6) + ', ' + gps.lng.toFixed(6) : 'Tiada GPS'}
      </p>
      <p>
        {data.assets.find((a) => a.id === f.pole_id)?.label} {f.reason}{' '}
        {f.defect_id && ' · Tugasan #' + f.defect_id + ' · ' + f.work}
      </p>
    </div>
  );
}
function Review({ f, file, mid, data, send }: Props & { send: Action }) {
  const [category, setCategory] = useState<(typeof droneCategories)[number]>(
    (f?.category as (typeof droneCategories)[number]) ?? (file.kind === 'thermal' ? 'SUHU' : 'TIANG_REPUT'),
  );
  const [status, setStatus] = useState('confirmed');
  const gps = position(file, data.points, f?.seconds);
  const distance = (a: Detail['assets'][number]) =>
    gps ? Math.hypot((a.lng - gps.lng) * Math.cos((gps.lat * Math.PI) / 180), a.lat - gps.lat) * 111320 : 0;
  const assets = data.assets
    .filter((a) => DEFECT_CATEGORY_INFO[category].kinds.includes(a.asset_kind))
    .sort((a, b) => distance(a) - distance(b));
  const invalid = (category === 'SUHU' && file.kind !== 'thermal') || (category === 'LAMPU_PADAM' && !file.night);
  return (
    <form
      className="space-y-3 py-3"
      onSubmit={(e) => {
        const d = values(e);
        const common = { asset: Number(d.asset), category, severity: d.severity };
        if (f) send(mid + '/review/' + f.id, { ...common, status, reason: d.note });
        else
          send(mid + '/media/' + file.id + '/findings', { ...common, note: d.note, seconds: Number(d.seconds ?? 0) });
      }}
    >
      {f && (
        <label>
          Keputusan
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="confirmed">Sahkan dan pautkan tugasan</option>
            <option value="rejected">Tolak</option>
            <option value="reinspect">Tidak Dapat Dinilai · Periksa semula</option>
          </select>
        </label>
      )}
      {status === 'confirmed' && (
        <>
          <label>
            Kategori
            <select value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
              {droneCategories.map((k) => (
                <option value={k} key={k}>
                  {DEFECT_CATEGORY_INFO[k].label}
                </option>
              ))}
            </select>
          </label>
          {invalid && (
            <p>Tidak Dapat Dinilai · {category === 'SUHU' ? 'Perlu TIFF radiometrik' : 'Perlu rakaman malam'}</p>
          )}
          <label>
            Aset {gps && '· Mengikut jarak GPS kamera'}
            <select name="asset" key={category} required defaultValue={f?.pole_id ?? ''}>
              <option value="">Pilih aset</option>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} {gps && '· ' + Math.round(distance(a)) + ' m'}
                </option>
              ))}
            </select>
          </label>
          <label>
            Keutamaan
            <select name="severity" defaultValue={f?.severity ?? 'sederhana'}>
              {SEVERITIES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {!f && file.kind === 'video' && (
            <label>
              Saat dalam video
              <input type="number" name="seconds" min={0} step="any" defaultValue={0} />
            </label>
          )}
        </>
      )}
      <label>
        Catatan / sebab
        <input name="note" required={!f || status !== 'confirmed'} maxLength={160} defaultValue={f?.reason ?? ''} />
      </label>
      <button disabled={invalid && status === 'confirmed'}>{f ? 'Simpan keputusan' : 'Hantar untuk semakan'}</button>
    </form>
  );
}
function Report({ data, mission: m }: { data: Detail; mission: Mission }) {
  const [error, setError] = useState('');
  const title = 'Laporan misi #' + m.id + ' · ' + m.area;
  const description = [
    time(m.flight_at),
    m.drone,
    m.pilot,
    m.inspected + ' / ' + m.total + ' aset diperiksa',
    m.files + ' rakaman',
  ];
  const rows = [
    ['Penemuan', 'Aset', 'Bukti', 'Masa / GPS', 'Keutamaan', 'Keputusan', 'Tugasan', 'Catatan'],
    ...data.findings.map((f) => {
      const file = data.media.find((r) => r.id === f.media_id)!;
      const gps = position(file, data.points, f.seconds);
      return [
        '#' + f.id + ' ' + DEFECT_CATEGORY_INFO[f.category].label,
        data.assets.find((a) => a.id === f.pole_id)?.label ?? '—',
        file.name + ' · ' + (f.confidence === null ? 'Manual' : Math.round(f.confidence * 100) + '% ' + file.version),
        time(new Date(Date.parse(file.captured) + f.seconds * 1000).toISOString()) +
          (gps ? ' ' + gps.lat + ', ' + gps.lng : ''),
        f.severity,
        statuses[f.status],
        f.defect_id ? '#' + f.defect_id + ' ' + f.work : '—',
        f.reason ?? '',
      ];
    }),
  ];
  const assets = [
    ['Aset', 'Liputan', 'Latitud', 'Longitud'],
    ...data.assets.map((a) => [a.label, a.inspected ? 'Diperiksa' : 'Dirancang', String(a.lat), String(a.lng)]),
  ];
  async function excel() {
    const { default: write } = await import('write-excel-file/browser');
    await write([[title], description, [], ...rows, [], ...assets], {
      columns: rows[0].map(() => ({ width: 30 })),
    }).toFile('Revotech-Drone-' + m.id + '.xlsx');
  }
  return (
    <article className="card space-y-4 p-4">
      <h3>{title}</h3>
      <p>{description.join(' · ')}</p>
      <div className="flex gap-2 no-print">
        <button onClick={() => window.print()}>Cetak / PDF</button>
        <button onClick={() => excel().catch((e) => setError(errMsg(e)))}>Excel</button>
        {error}
      </div>
      {[rows, assets].map((table) => (
        <div key={table[0][0]} className="overflow-auto print-full">
          <table>
            <thead>
              <tr>
                {table[0].map((s) => (
                  <th key={s}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {table.slice(1).map((row, i) => (
                <tr key={i}>
                  {row.map((s, j) => (
                    <td className="break-words" key={j}>
                      {s}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
    </article>
  );
}
