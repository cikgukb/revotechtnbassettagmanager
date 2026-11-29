// Pembelian Part: senarai permohonan ikut status, dan katalog part zon.
import { type FormEvent, useEffect, useState } from 'react';
import { PART_UNITS, PURCHASE_STATUS, PURCHASE_STATUS_COLOR, PURCHASE_STATUS_LABEL, type PurchaseStatus, fmtRM, parseRM } from '../../shared/purchases';
import { type PartRow, type PurchaseRow, can } from '../../shared/types';
import PurchaseDetail from '../components/PurchaseDetail';
import PurchaseList from '../components/PurchaseList';
import { api, errMsg } from '../api';
import { fmtNum } from '../fmt';
import { useLocation } from '../router';
import { useApp, useFetch } from '../store';
import { Button, Empty, ErrorNote, Field, Icon, Loading, Modal, PageHeader, Tabs, useToast } from '../ui';

type Tab = 'permohonan' | 'katalog';
type Filter = 'aktif' | PurchaseStatus | '';
interface ListRes { counts: { status: PurchaseStatus; n: number; total_sen: number }[]; total: number; rows: PurchaseRow[] }

export default function PurchasesPage() {
  const { query } = useLocation();
  const [tab, setTab] = useState<Tab>(query.get('tab') === 'katalog' ? 'katalog' : 'permohonan');
  const { user } = useApp();
  return (
    <div className="p-4 md:p-6">
      <PageHeader
        title="Pembelian Part"
        subtitle="Part untuk membaiki defect: mohon, lulus, beli, terima"
        actions={can(user?.role, 'data.export') && <a href="/api/purchases/export.csv" className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"><Icon name="download" size={16} /> Eksport CSV</a>}
      />
      <div className="card">
        <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ id: 'permohonan', label: 'Permohonan' }, { id: 'katalog', label: 'Katalog part' }]} />
        <div className="p-4">{tab === 'permohonan' ? <Requests /> : <Catalog />}</div>
      </div>
    </div>
  );
}

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'aktif', label: 'Belum selesai' },
  ...PURCHASE_STATUS.map((s) => ({ id: s as Filter, label: PURCHASE_STATUS_LABEL[s] })),
  { id: '', label: 'Semua' },
];

function Requests() {
  const { user, meta } = useApp();
  const [filter, setFilter] = useState<Filter>('aktif');
  const [q, setQ] = useState('');
  const [team, setTeam] = useState(user?.role === 'operator' && user.team_id ? String(user.team_id) : '');
  const [limit, setLimit] = useState(30);
  const [open, setOpen] = useState<number | null>(null);
  const params = new URLSearchParams({ limit: String(limit) });
  if (filter) params.set('status', filter);
  if (q.trim()) params.set('q', q.trim());
  if (team) params.set('team_id', team);
  const { data, error, loading } = useFetch<ListRes>(`/purchases?${params}`);
  const count = (f: Filter) => {
    if (!data) return undefined;
    if (f === '') return data.counts.reduce((a, c) => a + c.n, 0);
    if (f === 'aktif') return data.counts.filter((c) => c.status === 'mohon' || c.status === 'lulus' || c.status === 'dibeli').reduce((a, c) => a + c.n, 0);
    return data.counts.find((c) => c.status === f)?.n ?? 0;
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-1">
        {FILTERS.map((f) => (
          <button key={f.id || 'semua'} type="button" aria-pressed={filter === f.id} onClick={() => { setFilter(f.id); setLimit(30); }} className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition ${filter === f.id ? 'bg-navy-800 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>
            {f.id && f.id !== 'aktif' && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: PURCHASE_STATUS_COLOR[f.id] }} />}
            {f.label}
            {count(f.id) !== undefined && <span className="tabular-nums opacity-70">{fmtNum(count(f.id)!)}</span>}
          </button>
        ))}
      </div>
      <div className="mb-3 flex flex-wrap gap-2">
        <div className="relative min-w-48 flex-1">
          <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Cari no tiang, PB-, pembekal atau no PO" aria-label="Cari permohonan" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <select className="input w-auto" aria-label="Team" value={team} onChange={(e) => setTeam(e.target.value)}>
          <option value="">Semua team</option>
          {meta.teams.map((t) => <option key={t.id} value={t.id}>Team {t.name}</option>)}
        </select>
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!data && loading && <Loading />}
      {data && data.rows.length === 0 && <Empty icon="cart" title="Tiada permohonan" hint="Permohonan part dibuat dari kad defect (Profil tiang → Defect, atau papan Tugasan)." />}
      {data && data.rows.length > 0 && (
        <>
          <PurchaseList rows={data.rows} onOpen={setOpen} />
          {data.total > data.rows.length && (
            <div className="mt-3 text-center">
              <Button variant="secondary" loading={loading} onClick={() => setLimit((l) => Math.min(l + 30, 100))} disabled={limit >= 100}>
                {limit >= 100 ? `Menunjukkan 100 daripada ${fmtNum(data.total)}. Guna tapisan` : `Papar lagi (${fmtNum(data.total - data.rows.length)} lagi)`}
              </Button>
            </div>
          )}
        </>
      )}
      {open !== null && <PurchaseDetail id={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

// ---------------- Katalog part ----------------
function Catalog() {
  const { user, meta } = useApp();
  const manage = can(user?.role, 'part.manage');
  const [zone, setZone] = useState(user?.role === 'super_admin' ? String(meta.zones[0]?.id ?? '') : String(user?.zone_id ?? ''));
  const [q, setQ] = useState('');
  const [editing, setEditing] = useState<PartRow | 'new' | null>(null);
  useEffect(() => {
    if (!zone && meta.zones.length) setZone(String(meta.zones[0].id));
  }, [zone, meta.zones]);
  const path = zone ? `/parts?zone_id=${zone}${manage ? '&all=1' : ''}` : null;
  const { data, error, loading } = useFetch<{ parts: PartRow[] }>(path);
  const term = q.trim().toLowerCase();
  const rows = (data?.parts ?? []).filter((p) => !term || p.name.toLowerCase().includes(term) || p.code.toLowerCase().includes(term));

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {user?.role === 'super_admin' && (
          <select className="input w-auto" aria-label="Zon katalog" value={zone} onChange={(e) => setZone(e.target.value)}>
            {meta.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
        )}
        <div className="relative min-w-48 flex-1">
          <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Cari kod atau nama part" aria-label="Cari part" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {manage && zone && <Button icon="plus" onClick={() => setEditing('new')} data-testid="part-add">Tambah part</Button>}
      </div>
      <ErrorNote>{error}</ErrorNote>
      {!data && loading && <Loading />}
      {data && rows.length === 0 && <Empty icon="cart" title={term ? 'Tiada part sepadan' : 'Katalog masih kosong'} hint={manage ? 'Tambah part yang selalu digunakan untuk membaiki defect.' : undefined} />}
      {rows.length > 0 && (
        <div className="scroll-thin overflow-x-auto">
          <table className="w-full" data-testid="parts-table">
            <thead className="border-b border-slate-200 bg-slate-50">
              <tr><th className="th">Kod</th><th className="th">Nama part</th><th className="th">Unit</th><th className="th text-right">Harga seunit</th><th className="th">Status</th>{manage && <th className="th" />}</tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((p) => (
                <tr key={p.id} className={p.active ? '' : 'opacity-50'}>
                  <td className="td font-mono text-xs">{p.code}</td>
                  <td className="td font-medium text-slate-900">{p.name}</td>
                  <td className="td">{p.unit}</td>
                  <td className="td text-right tabular-nums">{fmtRM(p.unit_price_sen)}</td>
                  <td className="td">{p.active ? 'Aktif' : 'Tidak aktif'}</td>
                  {manage && <td className="td"><Button size="sm" variant="ghost" icon="edit" onClick={() => setEditing(p)}>Edit</Button></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editing && <PartForm target={editing === 'new' ? null : editing} zoneId={Number(zone)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function PartForm({ target, zoneId, onClose }: { target: PartRow | null; zoneId: number; onClose: () => void }) {
  const { touch } = useApp();
  const toast = useToast();
  const [f, setF] = useState({
    code: target?.code ?? '', name: target?.name ?? '', unit: target?.unit ?? 'unit',
    price: target ? (target.unit_price_sen / 100).toFixed(2) : '', active: target ? !!target.active : true,
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const sen = parseRM(f.price);
    if (sen === null) return setError('Harga tidak sah. Contoh: 12.50');
    setBusy(true);
    setError(null);
    const body = { code: f.code.trim(), name: f.name.trim(), unit: f.unit.trim(), unit_price_sen: sen, active: f.active };
    try {
      if (target) await api.patch(`/parts/${target.id}`, body);
      else await api.post('/parts', { ...body, zone_id: zoneId });
      touch();
      toast(target ? 'Part dikemas kini' : 'Part ditambah ke katalog');
      onClose();
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={target ? `Edit ${target.code}` : 'Tambah part'} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Batal</Button><Button type="submit" form="part-form" loading={busy} data-testid="part-save">Simpan</Button></>}>
      <form id="part-form" onSubmit={submit} className="space-y-3">
        <ErrorNote>{error}</ErrorNote>
        <div className="grid grid-cols-[1fr_2fr] gap-3">
          <Field label="Kod"><input className="input uppercase" name="code" required maxLength={40} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
          <Field label="Nama part"><input className="input" name="name" required minLength={2} maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Unit">
            <input className="input" name="unit" list="part-units" required maxLength={20} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value })} />
            <datalist id="part-units">{PART_UNITS.map((u) => <option key={u} value={u} />)}</datalist>
          </Field>
          <Field label="Harga seunit (RM)"><input className="input text-right" name="price" inputMode="decimal" required placeholder="0.00" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} /></Field>
        </div>
        {target && <p className="text-xs text-slate-500">Tukar harga hanya memberi kesan kepada permohonan baharu. Permohonan lama kekal dengan harga asal.</p>}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-4 w-4 accent-navy-800" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />
          Aktif (boleh dipilih dalam permohonan baharu)
        </label>
      </form>
    </Modal>
  );
}
