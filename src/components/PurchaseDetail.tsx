// Butiran satu permohonan pembelian: item, langkah, maklumat PO, lampiran dan tindakan ikut role.
import { useState } from 'react';
import {
  PURCHASE_STATUS_COLOR, PURCHASE_STATUS_LABEL, type PurchaseAction, type PurchaseStatus, fmtRM, purchaseNo, purchasePerms,
} from '../../shared/purchases';
import { DEFECT_CATEGORY_INFO, type PurchaseRow, can } from '../../shared/types';
import { api, errMsg } from '../api';
import { fmtDate, fmtDateTime } from '../fmt';
import { Link } from '../router';
import { useApp, useFetch } from '../store';
import { Badge, Button, ErrorNote, Field, Icon, Loading, Modal, useToast } from '../ui';
import { FileList } from './PurchaseFiles';

const STEPS: { status: PurchaseStatus; label: string }[] = [
  { status: 'mohon', label: 'Mohon' },
  { status: 'lulus', label: 'Lulus' },
  { status: 'dibeli', label: 'Dibeli' },
  { status: 'diterima', label: 'Diterima' },
];
const ORDER: Record<PurchaseStatus, number> = { mohon: 0, lulus: 1, dibeli: 2, diterima: 3, ditolak: 1, batal: -1 };

type Dialog = null | PurchaseAction;
const today = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);

export default function PurchaseDetail({ id, onClose }: { id: number; onClose: () => void }) {
  const { user, touch } = useApp();
  const toast = useToast();
  const { data, error } = useFetch<PurchaseRow>(`/purchases/${id}`);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [note, setNote] = useState('');
  const [buy, setBuy] = useState({ supplier: '', po_no: '', po_date: today() });
  const [busy, setBusy] = useState(false);
  const [actError, setActError] = useState<string | null>(null);

  if (!data || data.id !== id) {
    return <Modal title={purchaseNo(id)} onClose={onClose}>{error ? <ErrorNote>{error}</ErrorNote> : <Loading />}</Modal>;
  }
  const p = data;
  const perm = user ? purchasePerms(user, p) : null;
  const closed = p.status === 'ditolak' || p.status === 'batal';

  async function run(action: PurchaseAction) {
    setBusy(true);
    setActError(null);
    try {
      const body = action === 'buy' ? { ...buy, supplier: buy.supplier.trim(), po_no: buy.po_no.trim(), po_date: buy.po_date || null, note: note.trim() || null } : { note: note.trim() || null };
      await api.post(`/purchases/${p.id}/${action}`, body);
      touch();
      const msg: Record<PurchaseAction, string> = {
        approve: 'Permohonan diluluskan', reject: 'Permohonan ditolak', buy: 'Pembelian direkod', receive: 'Part ditanda diterima', cancel: 'Permohonan dibatalkan',
      };
      toast(msg[action]);
      setDialog(null);
      setNote('');
    } catch (e) {
      setActError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  const quick = (action: PurchaseAction) => {
    setNote('');
    setActError(null);
    setDialog(action);
  };

  const actions = perm && (
    <>
      {p.status === 'mohon' && perm.approve && (
        <>
          <Button variant="success" icon="check" onClick={() => quick('approve')} data-testid="purchase-approve">Lulus</Button>
          <Button variant="secondary" icon="x" onClick={() => quick('reject')} data-testid="purchase-reject">Tolak</Button>
        </>
      )}
      {p.status === 'mohon' && !perm.approve && can(user?.role, 'purchase.approve') && p.requested_by === user?.id && <span className="text-[11px] text-slate-500">Perlu diluluskan oleh admin lain</span>}
      {p.status === 'lulus' && perm.buy && <Button icon="cart" onClick={() => quick('buy')} data-testid="purchase-buy">Rekod pembelian</Button>}
      {p.status === 'dibeli' && perm.receive && <Button variant="success" icon="check" onClick={() => quick('receive')} data-testid="purchase-receive">Tanda diterima</Button>}
      {(p.status === 'mohon' || p.status === 'lulus') && perm.cancel && <Button variant="ghost" icon="x" className="text-red-600" onClick={() => quick('cancel')} data-testid="purchase-cancel">Batal</Button>}
    </>
  );

  const step = ORDER[p.status];
  const info: [string, React.ReactNode][] = [
    ['Tiang', <Link key="t" to={`/tiang/${p.pole_id}`} className="font-semibold text-navy-800 hover:underline">{p.no_tiang_rondaan}</Link>],
    ['Pencawang', p.substation_name],
    ['Defect', DEFECT_CATEGORY_INFO[p.category]?.label ?? p.category],
    ['Team', p.team_name ?? 'Belum diagih'],
    ['Dimohon', `${fmtDateTime(p.requested_at)} oleh ${p.requested_by_name ?? '-'}`],
  ];
  if (p.decided_at) info.push([p.status === 'ditolak' ? 'Ditolak' : 'Diluluskan', `${fmtDateTime(p.decided_at)} oleh ${p.decided_by_name ?? '-'}`]);
  if (p.supplier) info.push(['Pembekal', p.supplier]);
  if (p.po_no) info.push(['No PO', `${p.po_no}${p.po_date ? ` (${fmtDate(p.po_date)})` : ''}`]);
  if (p.purchased_at) info.push(['Dibeli', `${fmtDateTime(p.purchased_at)} oleh ${p.purchased_by_name ?? '-'}`]);
  if (p.received_at) info.push(['Diterima', `${fmtDateTime(p.received_at)} oleh ${p.received_by_name ?? '-'}`]);
  if (p.cancelled_at) info.push(['Dibatalkan', `${fmtDateTime(p.cancelled_at)} oleh ${p.cancelled_by_name ?? '-'}`]);

  return (
    <>
      <Modal title={`Permohonan ${purchaseNo(p.id)}`} onClose={onClose} wide footer={actions}>
        <div className="space-y-4" data-testid="purchase-detail">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge color={PURCHASE_STATUS_COLOR[p.status]}>{PURCHASE_STATUS_LABEL[p.status]}</Badge>
            <span className="text-xl font-bold tabular-nums text-slate-900">{fmtRM(p.total_sen)}</span>
          </div>

          {/* Langkah aliran */}
          {!closed && (
            <ol className="grid grid-cols-4 gap-1" aria-label="Langkah pembelian">
              {STEPS.map((s, i) => (
                <li key={s.status} className="flex flex-col items-center gap-1 text-center" aria-current={i === step ? 'step' : undefined}>
                  <span className={`flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${i < step || (i === step && i === 3) ? 'bg-emerald-600 text-white' : i === step ? 'text-white' : 'bg-slate-100 text-slate-400'}`} style={i === step && i < 3 ? { backgroundColor: PURCHASE_STATUS_COLOR[p.status] } : undefined}>
                    {i < step || (i === step && i === 3) ? <Icon name="check" size={12} /> : i + 1}
                  </span>
                  <span className={`text-[11px] ${i === step ? 'font-bold text-slate-900' : 'text-slate-500'}`}>{s.label}</span>
                </li>
              ))}
            </ol>
          )}
          {closed && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
              <b>{PURCHASE_STATUS_LABEL[p.status]}.</b> {p.status === 'ditolak' ? p.decision_note : p.cancel_note}
            </div>
          )}

          <div className="scroll-thin -mx-4 overflow-x-auto">
            <table className="w-full">
              <thead className="border-y border-slate-200 bg-slate-50">
                <tr><th className="th">Part</th><th className="th text-right">Kuantiti</th><th className="th text-right">Harga seunit</th><th className="th text-right">Jumlah</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {p.items.map((it) => (
                  <tr key={it.id}>
                    <td className="td"><span className="font-medium text-slate-900">{it.part_name}</span> <span className="text-xs text-slate-500">{it.part_code}</span></td>
                    <td className="td text-right tabular-nums">{it.qty} {it.unit}</td>
                    <td className="td text-right tabular-nums">{fmtRM(it.unit_price_sen)}</td>
                    <td className="td text-right font-semibold tabular-nums text-slate-900">{fmtRM(it.line_total_sen)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-slate-200">
                <tr><td className="td font-semibold" colSpan={3}>Jumlah</td><td className="td text-right font-bold tabular-nums text-slate-900">{fmtRM(p.total_sen)}</td></tr>
              </tfoot>
            </table>
          </div>

          <dl className="divide-y divide-slate-100">
            {info.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[34%_1fr] gap-2 py-1.5 text-sm">
                <dt className="text-slate-500">{k}</dt>
                <dd className="text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>
          {p.note && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900"><b>Justifikasi:</b> {p.note}</p>}
          {p.decision_note && p.status !== 'ditolak' && <p className="text-sm text-slate-700"><b>Catatan kelulusan:</b> {p.decision_note}</p>}
          {p.received_note && <p className="text-sm text-slate-700"><b>Catatan terima:</b> {p.received_note}</p>}

          <div>
            <h3 className="mb-1.5 text-sm font-bold text-slate-900">Lampiran</h3>
            <FileList purchaseId={p.id} files={p.files ?? []} canUpload={!!perm?.upload && !closed} canDelete={can(user?.role, 'purchase.approve')} />
          </div>
        </div>
      </Modal>

      {dialog && (
        <Modal
          title={{ approve: 'Lulus permohonan', reject: 'Tolak permohonan', buy: 'Rekod pembelian', receive: 'Tanda part diterima', cancel: 'Batal permohonan' }[dialog]}
          onClose={() => setDialog(null)}
          footer={
            <>
              <Button variant="secondary" onClick={() => setDialog(null)}>Kembali</Button>
              <Button
                variant={dialog === 'reject' || dialog === 'cancel' ? 'danger' : dialog === 'buy' ? 'primary' : 'success'}
                loading={busy}
                disabled={((dialog === 'reject' || dialog === 'cancel') && !note.trim()) || (dialog === 'buy' && (buy.supplier.trim().length < 2 || !buy.po_no.trim()))}
                onClick={() => run(dialog)}
                data-testid="purchase-confirm"
              >
                Sahkan
              </Button>
            </>
          }
        >
          <div className="space-y-3">
            <ErrorNote>{actError}</ErrorNote>
            {dialog === 'approve' && <p className="text-sm text-slate-700">Lulus pembelian {p.items.length} item berjumlah <b>{fmtRM(p.total_sen)}</b>?</p>}
            {dialog === 'buy' && (
              <>
                <Field label="Pembekal"><input className="input" required maxLength={120} value={buy.supplier} onChange={(e) => setBuy({ ...buy, supplier: e.target.value })} autoFocus data-testid="buy-supplier" /></Field>
                <div className="grid grid-cols-2 gap-3">
                  <Field label="No PO"><input className="input" required maxLength={60} value={buy.po_no} onChange={(e) => setBuy({ ...buy, po_no: e.target.value })} data-testid="buy-po" /></Field>
                  <Field label="Tarikh PO"><input className="input" type="date" value={buy.po_date} onChange={(e) => setBuy({ ...buy, po_date: e.target.value })} /></Field>
                </div>
                <p className="text-xs text-slate-500">Muat naik PO atau resit dalam bahagian Lampiran selepas ini.</p>
              </>
            )}
            <Field
              label={dialog === 'reject' || dialog === 'cancel' ? 'Sebab (wajib)' : 'Catatan (pilihan)'}
              hint={dialog === 'receive' ? 'cth. kuantiti diterima lengkap, keadaan baik' : undefined}
            >
              <textarea className="input" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} autoFocus={dialog !== 'buy'} data-testid="purchase-note" />
            </Field>
          </div>
        </Modal>
      )}
    </>
  );
}
