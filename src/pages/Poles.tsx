import { useEffect, useState } from 'react';
import { type AssetKind, POLE_STATUS, POLE_STATUS_COLOR, POLE_STATUS_LABEL, type PoleRow, can } from '../../shared/types';
import ImportWizard from '../components/ImportWizard';
import PoleForm from '../components/PoleForm';
import { fmtDateTime, fmtNum } from '../fmt';
import { Link, navigate, useLocation } from '../router';
import { useApp, useFetch } from '../store';
import { Badge, Button, Empty, ErrorNote, Icon, Loading, PageHeader } from '../ui';

const PAGE = 50;

type Col = { h: string; cell: (r: PoleRow) => React.ReactNode; className?: string };
const DefectCount = ({ n }: { n: number }) =>
  n > 0 ? <span className="inline-flex items-center gap-1 font-semibold text-red-600"><span className="h-2 w-2 rounded-full bg-red-500" />{n}</span> : <span className="text-slate-400">0</span>;
const statusCell = (r: PoleRow) => <Badge color={POLE_STATUS_COLOR[r.status]}>{POLE_STATUS_LABEL[r.status]}</Badge>;

const POLE_COLS: Col[] = [
  { h: 'No tiang rondaan', cell: (r) => r.no_tiang_rondaan, className: 'font-semibold text-slate-900' },
  { h: 'Status', cell: statusCell },
  { h: 'Pencawang', cell: (r) => r.substation_name },
  { h: 'Kod', cell: (r) => r.substation_code },
  { h: 'Functional location', cell: (r) => r.functional_location ?? '-', className: 'font-mono text-xs' },
  { h: 'Team', cell: (r) => r.team_name ?? '-' },
  { h: 'No tiang lama', cell: (r) => r.no_tiang_lama ?? '-' },
  { h: 'Jalan', cell: (r) => r.street ?? '-', className: 'max-w-48 truncate' },
  { h: 'Defect', cell: (r) => <DefectCount n={r.open_defects} /> },
  { h: 'Rondaan terakhir', cell: (r) => fmtDateTime(r.last_rondaan_at) },
];
const LAMP_COLS: Col[] = [
  { h: 'No lampu', cell: (r) => r.no_tiang_rondaan, className: 'font-semibold text-slate-900' },
  { h: 'Status', cell: statusCell },
  {
    h: 'Menyala',
    cell: (r) => (r.lit ? <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600"><Icon name="bulb" size={14} /> Ya</span> : <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500"><Icon name="bulb" size={14} /> Padam</span>),
  },
  { h: 'Jenis lampu', cell: (r) => [r.lamp_type, r.lamp_watt ? `${r.lamp_watt} W` : null].filter(Boolean).join(' · ') || '-' },
  { h: 'Pemilik', cell: (r) => r.owner ?? '-' },
  { h: 'Pencawang', cell: (r) => r.substation_name },
  { h: 'Feeder', cell: (r) => r.feeder ?? '-' },
  { h: 'Tiang hos', cell: (r) => r.host_pole_no ?? <span className="text-slate-400">{r.pole_type ?? 'Sendiri'}</span> },
  { h: 'Jalan', cell: (r) => r.street ?? '-', className: 'max-w-48 truncate' },
  { h: 'Team', cell: (r) => r.team_name ?? '-' },
  { h: 'Defect', cell: (r) => <DefectCount n={r.open_defects} /> },
  { h: 'Rondaan terakhir', cell: (r) => fmtDateTime(r.last_rondaan_at) },
];

export default function PolesPage() {
  const { user, meta } = useApp();
  const { query } = useLocation();
  const kind: AssetKind = query.get('jenis') === 'lampu' ? 'lampu' : 'tiang';
  const lamp = kind === 'lampu';
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [status, setStatus] = useState('');
  const [substation, setSubstation] = useState('');
  const [team, setTeam] = useState('');
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setTerm(q.trim()), 300);
    return () => clearTimeout(t);
  }, [q]);
  useEffect(() => setPage(0), [term, status, substation, team, kind]);
  useEffect(() => setStatus(''), [kind]);

  const params = new URLSearchParams({ limit: String(PAGE), offset: String(page * PAGE), kind });
  if (term) params.set('q', term);
  if (status === 'problem') params.set('problem', '1');
  else if (status === 'out') params.set('out', '1');
  else if (status) params.set('status', status);
  if (substation) params.set('substation_id', substation);
  if (team) params.set('team_id', team);
  const { data, error, loading } = useFetch<{ total: number; rows: PoleRow[] }>(`/poles?${params}`);
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const cols = lamp ? LAMP_COLS : POLE_COLS;

  return (
    <div className="p-4 md:p-6">
      <PageHeader
        title={lamp ? 'Senarai Lampu Jalan' : 'Senarai Tiang'}
        subtitle={data ? `${fmtNum(data.total)} ${lamp ? 'lampu' : 'tiang'} sepadan` : 'Memuatkan…'}
        actions={
          <>
            {can(user?.role, 'data.export') && (
              <a href={`/api/export.csv?kind=${kind}`} className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50" data-testid="export-csv">
                <Icon name="download" size={16} /> Eksport CSV
              </a>
            )}
            {can(user?.role, 'data.import') && <Button variant="secondary" icon="upload" onClick={() => setImporting(true)} data-testid="import-open">Import</Button>}
            {can(user?.role, 'pole.create') && <Button icon="plus" onClick={() => setAdding(true)} data-testid="list-add">Daftar {lamp ? 'lampu' : 'tiang'}</Button>}
          </>
        }
      />

      <div className="mb-3 flex gap-1" role="tablist" aria-label="Jenis aset">
        {(['tiang', 'lampu'] as AssetKind[]).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} data-testid={`kind-${k}`} onClick={() => navigate(k === 'lampu' ? '/tiang?jenis=lampu' : '/tiang', true)} className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${kind === k ? 'bg-navy-800 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>
            <Icon name={k === 'lampu' ? 'lamp' : 'bolt'} size={15} /> {k === 'lampu' ? 'Lampu jalan' : 'Tiang'}
          </button>
        ))}
      </div>

      <div className="card mb-3 grid grid-cols-2 gap-2 p-3 md:grid-cols-[1fr_auto_auto_auto]">
        <div className="relative col-span-2 md:col-span-1">
          <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder={lamp ? 'Cari no lampu, tag, jalan, feeder, no akaun…' : 'Cari no tiang, tag, jalan, pencawang…'} aria-label="Cari" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input" aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Semua status</option>
          <option value="problem">Bermasalah sahaja</option>
          {lamp && <option value="out">Padam sahaja</option>}
          {POLE_STATUS.map((s) => <option key={s} value={s}>{POLE_STATUS_LABEL[s]}</option>)}
        </select>
        <select className="input" aria-label="Pencawang" value={substation} onChange={(e) => setSubstation(e.target.value)}>
          <option value="">Semua pencawang</option>
          {meta.substations.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
        <select className="input" aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">Semua team</option>
          {meta.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </div>

      <ErrorNote>{error}</ErrorNote>
      <div className="card overflow-hidden">
        {!data && loading ? (
          <Loading />
        ) : data && data.rows.length === 0 ? (
          <Empty icon={lamp ? 'lamp' : 'list'} title={`Tiada ${lamp ? 'lampu' : 'tiang'} dijumpai`} hint={`Ubah tapisan, daftar ${lamp ? 'lampu' : 'tiang'} baharu, atau import dari Excel/CSV.`} />
        ) : (
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full" data-testid="poles-table">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  {[...cols.map((c) => c.h), ''].map((h) => <th key={h} className="th">{h}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data?.rows.map((r) => (
                  <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/tiang/${r.id}`)}>
                    {cols.map((c) => <td key={c.h} className={`td ${c.className ?? ''}`}>{c.cell(r)}</td>)}
                    <td className="td" onClick={(e) => e.stopPropagation()}>
                      <Link to={`/?tiang=${r.id}`} title="Lihat di peta 3D" aria-label={`Lihat ${r.no_tiang_rondaan} di peta`} className="inline-flex rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-navy-800"><Icon name="cube" size={16} /></Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.total > PAGE && (
          <div className="flex items-center justify-between border-t border-slate-200 px-3 py-2 text-sm text-slate-600">
            <span>Halaman {page + 1} / {pages}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 0} onClick={() => setPage((p) => p - 1)}>Sebelum</Button>
              <Button size="sm" variant="secondary" disabled={page + 1 >= pages} onClick={() => setPage((p) => p + 1)}>Seterusnya</Button>
            </div>
          </div>
        )}
      </div>

      {adding && <PoleForm kind={kind} initial={meta.substations[0]?.lat && meta.substations[0]?.lng ? { lat: meta.substations[0].lat, lng: meta.substations[0].lng } : undefined} onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); navigate(`/tiang/${id}`); }} />}
      {importing && <ImportWizard kind={kind} onClose={() => setImporting(false)} />}
    </div>
  );
}
