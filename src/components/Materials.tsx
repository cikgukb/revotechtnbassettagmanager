// Alat ganti pada defect: senarai permohonan bahan, butang lulus/tolak/batal, dan borang mohon bahan.
import { useEffect, useMemo, useState } from 'react';
import {
  DEFECT_CATEGORY_INFO, type DefectRow, type MaterialRequestRow, type ProductRow, REQUEST_STATUS_COLOR, REQUEST_STATUS_LABEL, type SessionUser, can,
} from '../../shared/types';
import { api, errMsg } from '../api';
import { fmtAgo, fmtQty, fmtRM } from '../fmt';
import { useApp } from '../store';
import { Badge, Button, ErrorNote, Field, Icon, Loading, Modal, useToast } from '../ui';
import { canWorkDefect } from './DefectActions';

const inZone = (u: SessionUser | null | undefined, zoneId: number) => !!u && (u.role === 'super_admin' || u.zone_id === zoneId);
/** Cerminan semakan pelayan untuk butang lulus/tolak. */
export const canDecide = (u: SessionUser | null | undefined, r: { zone_id: number; requested_by: number | null }) =>
  !!u && can(u.role, 'stock.approve') && inZone(u, r.zone_id) && (u.role === 'super_admin' || r.requested_by !== u.id);
export const canCancel = (u: SessionUser | null | undefined, r: { zone_id: number; requested_by: number | null }) =>
  !!u && inZone(u, r.zone_id) && (r.requested_by === u.id || u.role === 'admin' || u.role === 'super_admin');

export const requestCost = (r: Pick<MaterialRequestRow, 'qty' | 'unit_price' | 'catalog_price' | 'status'>) => r.qty * (r.status === 'lulus' ? r.unit_price ?? 0 : r.catalog_price);

/** Satu baris permohonan dengan tindakan ikut role. Digunakan di profil aset dan halaman Alat Ganti. */
export function RequestLine({ r, showAsset = false }: { r: MaterialRequestRow; showAsset?: boolean }) {
  const { user, touch } = useApp();
  const toast = useToast();
  const [dialog, setDialog] = useState<null | 'reject'>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(path: string, body: object, msg: string) {
    setBusy(true);
    setError(null);
    try {
      await api.post(`/stock/requests/${r.id}/${path}`, body);
      touch();
      toast(msg);
      setDialog(null);
    } catch (e) {
      if (dialog) setError(errMsg(e));
      else toast(errMsg(e), 'err');
    } finally {
      setBusy(false);
    }
  }
  const pending = r.status === 'mohon';
  const decide = pending && canDecide(user, r);
  const short = pending && r.stock < r.qty;

  return (
    <div role="listitem" className="rounded-lg border border-slate-200 bg-white px-2.5 py-2" data-testid="material-line">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900">
            {fmtQty(r.qty)} {r.unit} · {r.product_name}
          </div>
          <div className="text-[11px] text-slate-500">
            {showAsset && <>{r.asset_kind === 'lampu' ? 'Lampu' : 'Tiang'} {r.no_tiang_rondaan} · {DEFECT_CATEGORY_INFO[r.category]?.label ?? r.category} · </>}
            {r.sku} · {fmtRM(requestCost(r))} · {r.requested_by_name ?? '-'} {fmtAgo(r.requested_at)}
          </div>
          {r.note && <div className="text-xs text-slate-600">{r.note}</div>}
          {r.decision_note && <div className="text-xs text-slate-600">{r.status === 'ditolak' ? 'Sebab: ' : 'Catatan: '}{r.decision_note}</div>}
          {short && <div className="text-[11px] font-semibold text-red-600">Stok tidak mencukupi (ada {fmtQty(r.stock)} {r.unit})</div>}
        </div>
        <Badge color={REQUEST_STATUS_COLOR[r.status]}>{REQUEST_STATUS_LABEL[r.status]}</Badge>
      </div>
      {pending && (decide || canCancel(user, r)) && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {decide && <Button size="sm" variant="success" icon="check" loading={busy && !dialog} disabled={short} onClick={() => act('approve', {}, 'Bahan diluluskan dan stok ditolak')} data-testid="material-approve">Lulus</Button>}
          {decide && <Button size="sm" variant="secondary" icon="x" onClick={() => setDialog('reject')} data-testid="material-reject">Tolak</Button>}
          {!decide && can(user?.role, 'stock.approve') && r.requested_by === user?.id && <span className="self-center text-[11px] text-slate-500">Perlu diluluskan oleh admin lain</span>}
          {canCancel(user, r) && <Button size="sm" variant="ghost" onClick={() => act('cancel', {}, 'Permohonan dibatalkan')}>Batal</Button>}
        </div>
      )}
      {dialog === 'reject' && (
        <Modal title="Tolak permohonan bahan" onClose={() => setDialog(null)} footer={<><Button variant="secondary" onClick={() => setDialog(null)}>Batal</Button><Button variant="danger" loading={busy} disabled={!note.trim()} onClick={() => act('reject', { note: note.trim() }, 'Permohonan ditolak')}>Tolak</Button></>}>
          <div className="space-y-3">
            <ErrorNote>{error}</ErrorNote>
            <Field label="Sebab ditolak"><textarea className="input" rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} autoFocus /></Field>
          </div>
        </Modal>
      )}
    </div>
  );
}

/** Bahagian "Alat ganti" dalam kad defect. */
export default function DefectMaterials({ defect, requests }: { defect: DefectRow; requests: MaterialRequestRow[] }) {
  const { user } = useApp();
  const [open, setOpen] = useState(false);
  const mine = requests.filter((r) => r.defect_id === defect.id);
  const cost = mine.filter((r) => r.status === 'lulus').reduce((a, r) => a + requestCost(r), 0);
  const canRequest = can(user?.role, 'stock.request') && canWorkDefect(user, defect) && defect.status !== 'disahkan';
  if (!mine.length && !canRequest) return null;
  return (
    <div className="mt-2 rounded-lg bg-slate-50 p-2" data-testid="defect-materials">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-slate-500"><Icon name="tool" size={12} /> Alat ganti</span>
        {cost > 0 && <span className="text-[11px] text-slate-600">Kos: <b>{fmtRM(cost)}</b></span>}
      </div>
      {mine.length > 0 && <div role="list" className="space-y-1.5">{mine.map((r) => <RequestLine key={r.id} r={r} />)}</div>}
      {canRequest && <Button size="sm" variant="secondary" icon="plus" className="mt-1.5" onClick={() => setOpen(true)} data-testid="material-request">Mohon bahan</Button>}
      {open && <RequestForm defect={defect} onClose={() => setOpen(false)} />}
    </div>
  );
}

function RequestForm({ defect, onClose }: { defect: DefectRow; onClose: () => void }) {
  const { touch } = useApp();
  const toast = useToast();
  const [products, setProducts] = useState<ProductRow[] | null>(null);
  const [q, setQ] = useState('');
  const [picked, setPicked] = useState<Record<number, string>>({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.get<{ rows: ProductRow[] }>(`/stock/products?zone_id=${defect.zone_id}`).then((r) => setProducts(r.rows), (e) => setError(errMsg(e)));
  }, [defect.zone_id]);

  // Produk yang sesuai dengan kategori defect dipapar dahulu.
  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    const rows = (products ?? []).filter((p) => !term || `${p.sku} ${p.name}`.toLowerCase().includes(term));
    const fit = (p: ProductRow) => p.categories.includes(defect.category);
    return [...rows.filter(fit), ...rows.filter((p) => !fit(p))];
  }, [products, q, defect.category]);
  const items = Object.entries(picked).map(([id, v]) => ({ product_id: Number(id), qty: Number(v) })).filter((i) => i.qty > 0);
  const total = items.reduce((a, i) => a + i.qty * (products?.find((p) => p.id === i.product_id)?.unit_price ?? 0), 0);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await api.post('/stock/requests', { defect_id: defect.id, items, note: note.trim() || null });
      touch();
      toast(`Permohonan ${items.length} bahan dihantar untuk kelulusan`);
      onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title={`Mohon bahan: ${DEFECT_CATEGORY_INFO[defect.category]?.label ?? defect.category}`}
      onClose={onClose}
      wide
      footer={
        <>
          <span className="mr-auto text-sm text-slate-600">{items.length} item · anggaran {fmtRM(total)}</span>
          <Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button icon="check" loading={busy} disabled={!items.length} onClick={submit} data-testid="material-submit">Hantar permohonan</Button>
        </>
      }
    >
      <div className="space-y-3">
        <ErrorNote>{error}</ErrorNote>
        <input className="input" placeholder="Cari SKU atau nama produk…" aria-label="Cari produk" value={q} onChange={(e) => setQ(e.target.value)} />
        {!products ? (
          <Loading />
        ) : list.length === 0 ? (
          <p className="text-sm text-slate-500">Tiada produk dalam katalog zon ini. Minta admin tambah di halaman Alat Ganti.</p>
        ) : (
          <ul className="scroll-thin max-h-[45dvh] divide-y divide-slate-100 overflow-y-auto rounded-lg border border-slate-200">
            {list.map((p) => {
              const fit = p.categories.includes(defect.category);
              const free = p.stock - p.reserved;
              return (
                <li key={p.id} className={`flex items-center gap-3 px-3 py-2 ${picked[p.id] ? 'bg-amber-50' : ''}`} data-testid="product-option">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900">
                      {p.name} {fit && <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">Dicadang</span>}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {p.sku} · {fmtRM(p.unit_price)}/{p.unit} · stok {fmtQty(p.stock)} {p.unit}
                      {p.reserved > 0 && ` (${fmtQty(free)} belum ditempah)`}
                    </div>
                  </div>
                  <input
                    className="input w-24"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    aria-label={`Kuantiti ${p.name}`}
                    placeholder="0"
                    value={picked[p.id] ?? ''}
                    onChange={(e) => setPicked((s) => ({ ...s, [p.id]: e.target.value }))}
                    data-testid={`qty-${p.sku}`}
                  />
                </li>
              );
            })}
          </ul>
        )}
        <Field label="Catatan (pilihan)"><input className="input" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}
