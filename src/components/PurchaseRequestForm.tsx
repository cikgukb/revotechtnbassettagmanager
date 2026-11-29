// Borang mohon part untuk satu defect: pilih dari katalog zon, kuantiti, catatan dan sebut harga (pilihan).
import { useState } from 'react';
import { fmtRM, lineTotal, purchaseNo } from '../../shared/purchases';
import { DEFECT_CATEGORY_INFO, type DefectRow, type PartRow } from '../../shared/types';
import { api, errMsg } from '../api';
import { useApp, useFetch } from '../store';
import { Button, Empty, ErrorNote, Field, Icon, Loading, Modal, useToast } from '../ui';
import { FilePicker, uploadPurchaseFiles } from './PurchaseFiles';

interface Line { key: number; part_id: string; qty: string }
let seq = 0;
const blank = (): Line => ({ key: ++seq, part_id: '', qty: '1' });

export default function PurchaseRequestForm({ defect, poleNo, onClose }: { defect: Pick<DefectRow, 'id' | 'zone_id' | 'category'>; poleNo?: string; onClose: () => void }) {
  const { touch } = useApp();
  const toast = useToast();
  const { data, error: loadError } = useFetch<{ parts: PartRow[] }>(`/parts?zone_id=${defect.zone_id}`);
  const [lines, setLines] = useState<Line[]>([blank()]);
  const [note, setNote] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const parts = data?.parts ?? [];
  const byId = new Map(parts.map((p) => [String(p.id), p]));
  const qtyOf = (l: Line) => (/^\d+$/.test(l.qty) ? Number(l.qty) : 0);
  const filled = lines.filter((l) => byId.has(l.part_id) && qtyOf(l) > 0);
  const total = filled.reduce((a, l) => a + lineTotal(qtyOf(l), byId.get(l.part_id)!.unit_price_sen), 0);
  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  async function submit() {
    if (!filled.length) return setError('Pilih sekurang-kurangnya satu part dengan kuantiti');
    if (lines.some((l) => l.part_id && (qtyOf(l) < 1 || qtyOf(l) > 10000))) return setError('Kuantiti mesti nombor bulat 1 hingga 10,000');
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ id: number }>('/purchases', {
        defect_id: defect.id,
        note: note.trim() || null,
        items: filled.map((l) => ({ part_id: Number(l.part_id), qty: qtyOf(l) })),
      });
      const failed = files.length ? await uploadPurchaseFiles(r.id, files, 'sebut_harga') : 0;
      touch();
      toast(failed ? `${purchaseNo(r.id)} dihantar, tetapi ${failed} lampiran gagal dimuat naik` : `${purchaseNo(r.id)} dihantar untuk kelulusan`, failed ? 'err' : 'ok');
      onClose();
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      title="Mohon pembelian part"
      onClose={onClose}
      wide
      footer={<><Button variant="secondary" onClick={onClose}>Batal</Button><Button icon="cart" loading={busy} disabled={!filled.length} onClick={submit} data-testid="purchase-submit">Hantar permohonan</Button></>}
    >
      <div className="space-y-4" data-testid="purchase-form">
        <p className="text-sm text-slate-600">
          Untuk defect <b>{DEFECT_CATEGORY_INFO[defect.category]?.label ?? defect.category}</b>{poleNo && <> di tiang <b>{poleNo}</b></>}. Admin akan lulus atau tolak permohonan ini.
        </p>
        <ErrorNote>{error ?? loadError}</ErrorNote>
        {!data && !loadError && <Loading label="Memuatkan katalog part…" />}
        {data && parts.length === 0 && <Empty icon="cart" title="Katalog part zon ini masih kosong" hint="Minta admin tambah part di Pembelian Part → Katalog part." />}
        {parts.length > 0 && (
          <div>
            <span className="label">Part diperlukan</span>
            <div className="space-y-2">
              {lines.map((l, i) => {
                const p = byId.get(l.part_id);
                return (
                  <div key={l.key} className="grid grid-cols-[1fr_5.5rem_auto] items-center gap-2 sm:grid-cols-[1fr_6rem_7.5rem_auto]">
                    <select className="input" aria-label={`Part ${i + 1}`} value={l.part_id} onChange={(e) => set(l.key, { part_id: e.target.value })} data-testid="purchase-part">
                      <option value="">Pilih part</option>
                      {parts.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.code}) · {fmtRM(x.unit_price_sen)}/{x.unit}</option>)}
                    </select>
                    <input className="input text-right" aria-label={`Kuantiti ${i + 1}`} inputMode="numeric" value={l.qty} onChange={(e) => set(l.key, { qty: e.target.value.replace(/\D/g, '').slice(0, 5) })} data-testid="purchase-qty" />
                    <span className="hidden text-right text-sm font-semibold tabular-nums text-slate-900 sm:block">{p && qtyOf(l) ? fmtRM(lineTotal(qtyOf(l), p.unit_price_sen)) : '-'}</span>
                    <button type="button" aria-label="Buang baris" disabled={lines.length === 1} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-30">
                      <Icon name="trash" size={16} />
                    </button>
                  </div>
                );
              })}
            </div>
            {lines.length < 20 && <Button size="sm" variant="ghost" icon="plus" className="mt-2" onClick={() => setLines((ls) => [...ls, blank()])}>Tambah part</Button>}
            <div className="mt-3 flex items-baseline justify-between rounded-lg bg-slate-50 px-3 py-2">
              <span className="text-sm text-slate-600">Anggaran jumlah ({filled.length} item)</span>
              <span className="text-lg font-bold tabular-nums text-slate-900" data-testid="purchase-total">{fmtRM(total)}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-500">Harga ikut katalog semasa dan disimpan bersama permohonan.</p>
          </div>
        )}
        <Field label="Justifikasi / catatan"><textarea className="input" rows={2} maxLength={1000} placeholder="Kenapa part ini diperlukan" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        <div>
          <span className="label">Sebut harga (pilihan)</span>
          <FilePicker files={files} onChange={setFiles} />
        </div>
      </div>
    </Modal>
  );
}
