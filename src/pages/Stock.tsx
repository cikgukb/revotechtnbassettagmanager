// Alat ganti: katalog produk & stok, permohonan bahan dari defect, dan lejar pergerakan stok.
import { useMemo, useState } from 'react';
import {
  DEFECT_CATEGORIES, DEFECT_CATEGORY_INFO, type DefectCategory, MOVE_KIND_LABEL, type MaterialRequestRow, PRODUCT_UNITS, type ProductRow,
  REQUEST_STATUS, REQUEST_STATUS_COLOR, REQUEST_STATUS_LABEL, type RequestStatus, type StockMoveRow, can,
} from '../../shared/types';
import { api, errMsg } from '../api';
import { RequestLine } from '../components/Materials';
import { fmtDateTime, fmtNum, fmtQty, fmtRM } from '../fmt';
import { Link } from '../router';
import { useApp, useFetch } from '../store';
import { Badge, Button, Empty, ErrorNote, Field, Icon, Loading, Modal, PageHeader, Tabs, useToast } from '../ui';

type Tab = 'katalog' | 'permohonan' | 'lejar';

export default function StockPage() {
  const { user, meta } = useApp();
  const [tab, setTab] = useState<Tab>('katalog');
  const [q, setQ] = useState('');
  const [lowOnly, setLowOnly] = useState(false);
  const [status, setStatus] = useState<RequestStatus | ''>('mohon');
  const [editing, setEditing] = useState<ProductRow | 'new' | null>(null);
  const [moving, setMoving] = useState<{ p: ProductRow; kind: 'receive' | 'adjust' } | null>(null);
  const manage = can(user?.role, 'product.manage');

  const products = useFetch<{ rows: ProductRow[] }>(`/stock/products?active=all${lowOnly ? '&low=1' : ''}`, [lowOnly]);
  const pending = useFetch<{ rows: MaterialRequestRow[] }>('/stock/requests?status=mohon');
  const requests = useFetch<{ rows: MaterialRequestRow[] }>(tab === 'permohonan' ? `/stock/requests${status ? `?status=${status}` : ''}` : null, [status, tab]);
  const moves = useFetch<{ rows: StockMoveRow[] }>(tab === 'lejar' ? '/stock/moves' : null, [tab]);

  const rows = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (products.data?.rows ?? []).filter((p) => !term || `${p.sku} ${p.name} ${p.supplier ?? ''}`.toLowerCase().includes(term));
  }, [products.data, q]);
  const all = products.data?.rows ?? [];
  const low = all.filter((p) => p.active && p.stock <= p.min_stock).length;
  const value = all.reduce((a, p) => a + p.stock * p.unit_price, 0);
  const multiZone = meta.zones.length > 1 && user?.role === 'super_admin';

  return (
    <div className="p-4 md:p-6">
      <PageHeader
        title="Alat Ganti & Stok"
        subtitle="Katalog bahan, permohonan dari defect, dan lejar stok"
        actions={manage && <Button icon="plus" onClick={() => setEditing('new')} data-testid="product-add">Tambah produk</Button>}
      />

      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Produk aktif" value={fmtNum(all.filter((p) => p.active).length)} />
        <Tile label="Stok rendah" value={fmtNum(low)} warn={low > 0} testId="tile-low" />
        <Tile label="Menunggu kelulusan" value={fmtNum(pending.data?.rows.length ?? 0)} warn={(pending.data?.rows.length ?? 0) > 0} testId="tile-pending" />
        <Tile label="Nilai stok" value={fmtRM(value)} />
      </div>

      <div className="card overflow-hidden">
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          tabs={[
            { id: 'katalog', label: 'Katalog & stok', count: all.length },
            { id: 'permohonan', label: 'Permohonan', count: pending.data?.rows.length },
            { id: 'lejar', label: 'Pergerakan stok' },
          ]}
        />

        {tab === 'katalog' && (
          <div>
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
              <div className="relative min-w-48 flex-1">
                <Icon name="search" size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input className="input pl-9" placeholder="Cari SKU, nama, pembekal…" aria-label="Cari produk" value={q} onChange={(e) => setQ(e.target.value)} />
              </div>
              <label className="flex items-center gap-2 text-sm text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-red-600" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} /> Stok rendah sahaja
              </label>
            </div>
            <ErrorNote>{products.error}</ErrorNote>
            {!products.data ? (
              <Loading />
            ) : rows.length === 0 ? (
              <Empty icon="tool" title="Tiada produk" hint={manage ? 'Tambah produk alat ganti untuk mula merekod stok.' : 'Katalog zon ini masih kosong.'} />
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full" data-testid="products-table">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      {['SKU', 'Produk', 'Sesuai untuk defect', 'Harga', 'Stok', 'Min', 'Pembekal', ...(multiZone ? ['Zon'] : []), ''].map((h) => <th key={h} className="th">{h}</th>)}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.map((p) => {
                      const isLow = p.stock <= p.min_stock;
                      return (
                        <tr key={p.id} className={p.active ? '' : 'opacity-50'} data-testid="product-row">
                          <td className="td font-mono text-xs">{p.sku}</td>
                          <td className="td font-semibold text-slate-900">{p.name}{!p.active && <span className="ml-1 text-xs font-normal text-slate-500">(tidak aktif)</span>}</td>
                          <td className="td max-w-64">
                            <div className="flex flex-wrap gap-1">
                              {p.categories.map((c) => <span key={c} className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-700">{DEFECT_CATEGORY_INFO[c].label}</span>)}
                            </div>
                          </td>
                          <td className="td whitespace-nowrap">{fmtRM(p.unit_price)}<span className="text-xs text-slate-500">/{p.unit}</span></td>
                          <td className="td whitespace-nowrap">
                            <span className={`font-bold tabular-nums ${isLow ? 'text-red-600' : 'text-slate-900'}`}>{fmtQty(p.stock)}</span> <span className="text-xs text-slate-500">{p.unit}</span>
                            {isLow && <Badge color="#ef4444" className="ml-1">Rendah</Badge>}
                            {p.reserved > 0 && <div className="text-[10px] text-amber-600">{fmtQty(p.reserved)} menunggu kelulusan</div>}
                          </td>
                          <td className="td tabular-nums">{fmtQty(p.min_stock)}</td>
                          <td className="td max-w-48 truncate text-sm">{p.supplier ?? '-'}</td>
                          {multiZone && <td className="td text-sm">{p.zone_name}</td>}
                          <td className="td whitespace-nowrap">
                            {manage && (
                              <div className="flex gap-1">
                                <Button size="sm" variant="secondary" icon="download" onClick={() => setMoving({ p, kind: 'receive' })} data-testid="product-receive">Terima</Button>
                                <Button size="sm" variant="ghost" onClick={() => setMoving({ p, kind: 'adjust' })}>Laras</Button>
                                <Button size="sm" variant="ghost" icon="edit" aria-label={`Edit ${p.name}`} onClick={() => setEditing(p)} />
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {tab === 'permohonan' && (
          <div className="p-3">
            <div className="mb-3 flex flex-wrap gap-1">
              {[['', 'Semua'] as const, ...REQUEST_STATUS.map((s) => [s, REQUEST_STATUS_LABEL[s]] as const)].map(([v, label]) => (
                <button key={v} type="button" aria-pressed={status === v} onClick={() => setStatus(v)} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${status === v ? 'bg-navy-800 text-white' : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'}`}>
                  {v && <span className="mr-1 inline-block h-2 w-2 rounded-full" style={{ backgroundColor: REQUEST_STATUS_COLOR[v] }} />}
                  {label}
                </button>
              ))}
            </div>
            <ErrorNote>{requests.error}</ErrorNote>
            {!requests.data ? (
              <Loading />
            ) : requests.data.rows.length === 0 ? (
              <Empty icon="check" title="Tiada permohonan" />
            ) : (
              <div role="list" className="space-y-2" data-testid="requests-list">
                {requests.data.rows.map((r) => (
                  <div key={r.id}>
                    <RequestLine r={r} showAsset />
                    <Link to={`/tiang/${r.pole_id}`} className="ml-2.5 text-[11px] font-semibold text-navy-700 underline">Buka profil {r.no_tiang_rondaan}</Link>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'lejar' && (
          <div>
            <ErrorNote>{moves.error}</ErrorNote>
            {!moves.data ? (
              <Loading />
            ) : moves.data.rows.length === 0 ? (
              <Empty icon="list" title="Belum ada pergerakan stok" />
            ) : (
              <div className="scroll-thin overflow-x-auto">
                <table className="w-full" data-testid="moves-table">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>{['Masa', 'Produk', 'Jenis', 'Kuantiti', 'Harga', 'Rujukan / catatan', 'Oleh'].map((h) => <th key={h} className="th">{h}</th>)}</tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {moves.data.rows.map((m) => (
                      <tr key={m.id}>
                        <td className="td whitespace-nowrap text-sm">{fmtDateTime(m.at)}</td>
                        <td className="td text-sm"><span className="font-mono text-xs text-slate-500">{m.sku}</span> {m.product_name}</td>
                        <td className="td text-sm">{MOVE_KIND_LABEL[m.kind]}</td>
                        <td className={`td whitespace-nowrap font-bold tabular-nums ${m.delta < 0 ? 'text-red-600' : 'text-emerald-600'}`}>{m.delta > 0 ? '+' : ''}{fmtQty(m.delta)} <span className="text-xs font-normal text-slate-500">{m.unit}</span></td>
                        <td className="td whitespace-nowrap text-sm">{fmtRM(m.unit_price)}</td>
                        <td className="td max-w-64 truncate text-sm">{[m.ref, m.note].filter(Boolean).join(' · ') || '-'}</td>
                        <td className="td text-sm">{m.actor_name ?? '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {editing && <ProductForm product={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
      {moving && <MoveForm product={moving.p} kind={moving.kind} onClose={() => setMoving(null)} />}
    </div>
  );
}

function Tile({ label, value, warn, testId }: { label: string; value: string; warn?: boolean; testId?: string }) {
  return (
    <div className="card p-4" data-testid={testId}>
      <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${warn ? 'text-red-600' : 'text-slate-900'}`}>{value}</div>
    </div>
  );
}

const num = (s: string) => (s.trim() === '' ? undefined : Number(s));

function ProductForm({ product, onClose }: { product: ProductRow | null; onClose: () => void }) {
  const { user, meta, touch } = useApp();
  const toast = useToast();
  const [f, setF] = useState({
    zone_id: String(user?.zone_id ?? meta.zones[0]?.id ?? ''),
    sku: product?.sku ?? '',
    name: product?.name ?? '',
    unit: product?.unit ?? 'unit',
    unit_price: String(product?.unit_price ?? ''),
    min_stock: String(product?.min_stock ?? ''),
    stock: '',
    supplier: product?.supplier ?? '',
    active: product ? !!product.active : true,
  });
  const [cats, setCats] = useState<Set<DefectCategory>>(new Set(product?.categories ?? []));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  async function submit() {
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> = {
      sku: f.sku.trim(), name: f.name.trim(), unit: f.unit.trim() || 'unit', unit_price: num(f.unit_price) ?? 0, min_stock: num(f.min_stock) ?? 0,
      categories: [...cats], supplier: f.supplier.trim() || null, active: f.active,
    };
    try {
      if (product) await api.patch(`/stock/products/${product.id}`, body);
      else await api.post('/stock/products', { ...body, stock: num(f.stock) ?? 0, zone_id: user?.role === 'super_admin' ? Number(f.zone_id) : undefined });
      touch();
      toast(product ? 'Produk dikemas kini' : 'Produk ditambah');
      onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title={product ? `Edit ${product.sku}` : 'Tambah produk alat ganti'} onClose={onClose} wide footer={<><Button variant="secondary" onClick={onClose}>Batal</Button><Button loading={busy} onClick={submit} disabled={!f.sku.trim() || !f.name.trim()} data-testid="product-save">Simpan</Button></>}>
      <div className="grid grid-cols-2 gap-3">
        <div className="col-span-2"><ErrorNote>{error}</ErrorNote></div>
        {!product && user?.role === 'super_admin' && (
          <Field label="Zon (stor)" className="col-span-2">
            <select className="input" value={f.zone_id} onChange={set('zone_id')}>{meta.zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}</select>
          </Field>
        )}
        <Field label="SKU"><input className="input" name="sku" maxLength={40} value={f.sku} onChange={set('sku')} placeholder="cth. LJ-LED90" /></Field>
        <Field label="Unit">
          <input className="input" name="unit" list="units" maxLength={20} value={f.unit} onChange={set('unit')} />
          <datalist id="units">{PRODUCT_UNITS.map((u) => <option key={u} value={u} />)}</datalist>
        </Field>
        <Field label="Nama produk" className="col-span-2"><input className="input" name="name" maxLength={120} value={f.name} onChange={set('name')} /></Field>
        <Field label="Harga seunit (RM)"><input className="input" name="unit_price" type="number" min="0" step="0.01" value={f.unit_price} onChange={set('unit_price')} /></Field>
        <Field label="Stok minimum (amaran)"><input className="input" name="min_stock" type="number" min="0" step="any" value={f.min_stock} onChange={set('min_stock')} /></Field>
        {!product && <Field label="Stok awal"><input className="input" name="stock" type="number" min="0" step="any" value={f.stock} onChange={set('stock')} /></Field>}
        <Field label="Pembekal" className={product ? 'col-span-2' : ''}><input className="input" maxLength={120} value={f.supplier} onChange={set('supplier')} /></Field>
        <div className="col-span-2">
          <span className="label">Sesuai untuk defect (dicadangkan semasa mohon bahan)</span>
          <div className="grid gap-1 sm:grid-cols-2">
            {DEFECT_CATEGORIES.map((c) => (
              <label key={c} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">
                <input type="checkbox" className="h-4 w-4" checked={cats.has(c)} onChange={() => setCats((s) => { const n = new Set(s); if (n.has(c)) n.delete(c); else n.add(c); return n; })} />
                {DEFECT_CATEGORY_INFO[c].label}
              </label>
            ))}
          </div>
        </div>
        {product && (
          <label className="col-span-2 flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="h-4 w-4" checked={f.active} onChange={(e) => setF((s) => ({ ...s, active: e.target.checked }))} /> Aktif (boleh dimohon)
          </label>
        )}
      </div>
    </Modal>
  );
}

function MoveForm({ product, kind, onClose }: { product: ProductRow; kind: 'receive' | 'adjust'; onClose: () => void }) {
  const { touch } = useApp();
  const toast = useToast();
  const receive = kind === 'receive';
  const [qty, setQty] = useState('');
  const [price, setPrice] = useState(String(product.unit_price));
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      if (receive) await api.post(`/stock/products/${product.id}/receive`, { qty: Number(qty), unit_price: num(price) ?? null, ref: ref.trim() || null, note: note.trim() || null });
      else await api.post(`/stock/products/${product.id}/adjust`, { delta: Number(qty), note: note.trim() });
      touch();
      toast(receive ? `Stok ${product.sku} ditambah` : `Stok ${product.sku} dilaras`);
      onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const ok = receive ? Number(qty) > 0 : Number(qty) !== 0 && qty.trim() !== '' && note.trim() !== '';

  return (
    <Modal title={`${receive ? 'Terima stok' : 'Laras stok'}: ${product.name}`} onClose={onClose} footer={<><Button variant="secondary" onClick={onClose}>Batal</Button><Button loading={busy} disabled={!ok} onClick={submit} data-testid="move-save">Simpan</Button></>}>
      <div className="space-y-3">
        <ErrorNote>{error}</ErrorNote>
        <p className="text-sm text-slate-600">Stok semasa: <b>{fmtQty(product.stock)} {product.unit}</b></p>
        <Field label={receive ? `Kuantiti diterima (${product.unit})` : `Pelarasan (+ tambah / - kurang, ${product.unit})`}>
          <input className="input" name="qty" type="number" step="any" min={receive ? '0' : undefined} value={qty} onChange={(e) => setQty(e.target.value)} autoFocus />
        </Field>
        {receive && (
          <>
            <Field label="Harga seunit (RM)" hint="Harga katalog dikemas kini kepada harga ini"><input className="input" type="number" min="0" step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
            <Field label="No PO / invois / DO"><input className="input" name="ref" maxLength={60} value={ref} onChange={(e) => setRef(e.target.value)} /></Field>
          </>
        )}
        <Field label={receive ? 'Catatan (pilihan)' : 'Sebab pelarasan'}><input className="input" name="note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
