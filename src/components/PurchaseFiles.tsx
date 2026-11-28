// Lampiran pembelian: sebut harga, PO, resit (PDF atau gambar, maks 5MB setiap satu).
import { useRef, useState } from 'react';
import { PURCHASE_FILE_KINDS, PURCHASE_FILE_KIND_LABEL, type PurchaseFileKind } from '../../shared/purchases';
import type { PurchaseFile } from '../../shared/types';
import { api, errMsg } from '../api';
import { fmtDateTime } from '../fmt';
import { useApp } from '../store';
import { Button, Icon, useToast } from '../ui';

const MAX = 5 * 1024 * 1024;
const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';
export const fileUrl = (id: number) => `/api/purchases/files/${id}`;

export async function uploadPurchaseFiles(purchaseId: number, files: File[], kind: PurchaseFileKind): Promise<number> {
  let failed = 0;
  for (const f of files) {
    const form = new FormData();
    form.set('file', f, f.name);
    form.set('kind', kind);
    try {
      await api.upload(`/purchases/${purchaseId}/files`, form);
    } catch {
      failed++;
    }
  }
  return failed;
}

const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Pemilih fail ringkas (tidak memampatkan gambar: resit mesti kekal boleh dibaca). */
export function FilePicker({ files, onChange, max = 5 }: { files: File[]; onChange: (f: File[]) => void; max?: number }) {
  const ref = useRef<HTMLInputElement>(null);
  const toast = useToast();
  return (
    <div className="space-y-1.5">
      {files.map((f, i) => (
        <div key={`${f.name}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">
          <Icon name={f.type === 'application/pdf' ? 'file' : 'image'} size={16} className="text-slate-400" />
          <span className="min-w-0 flex-1 truncate">{f.name}</span>
          <span className="text-[11px] text-slate-500">{kb(f.size)}</span>
          <button type="button" aria-label="Buang fail" onClick={() => onChange(files.filter((_, j) => j !== i))} className="rounded p-1 text-slate-400 hover:bg-slate-100"><Icon name="x" size={14} /></button>
        </div>
      ))}
      {files.length < max && <Button size="sm" variant="secondary" icon="upload" onClick={() => ref.current?.click()}>Pilih fail (PDF / gambar)</Button>}
      <input
        ref={ref}
        type="file"
        accept={ACCEPT}
        multiple
        hidden
        data-testid="purchase-file-input"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          const big = picked.filter((f) => f.size > MAX);
          if (big.length) toast(`${big.length} fail melebihi 5MB dan tidak ditambah`, 'err');
          onChange([...files, ...picked.filter((f) => f.size <= MAX)].slice(0, max));
          e.target.value = '';
        }}
      />
    </div>
  );
}

/** Senarai lampiran + muat naik (jika dibenarkan). */
export function FileList({ purchaseId, files, canUpload, canDelete }: { purchaseId: number; files: PurchaseFile[]; canUpload: boolean; canDelete: boolean }) {
  const { touch } = useApp();
  const toast = useToast();
  const [picked, setPicked] = useState<File[]>([]);
  const [kind, setKind] = useState<PurchaseFileKind>('resit');
  const [busy, setBusy] = useState(false);

  async function upload() {
    setBusy(true);
    const failed = await uploadPurchaseFiles(purchaseId, picked, kind);
    setBusy(false);
    setPicked([]);
    touch();
    toast(failed ? `${failed} fail gagal dimuat naik` : 'Lampiran dimuat naik', failed ? 'err' : 'ok');
  }
  async function remove(f: PurchaseFile) {
    try {
      await api.del(`/purchases/files/${f.id}`);
      touch();
      toast('Lampiran dipadam');
    } catch (e) {
      toast(errMsg(e), 'err');
    }
  }

  return (
    <div className="space-y-2">
      {files.length === 0 && <p className="text-sm text-slate-500">Tiada lampiran.</p>}
      <ul className="space-y-1.5" data-testid="purchase-files">
        {files.map((f) => (
          <li key={f.id} className="flex items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm">
            <Icon name={f.content_type === 'application/pdf' ? 'file' : 'image'} size={16} className="text-slate-400" />
            <a href={fileUrl(f.id)} target="_blank" rel="noopener noreferrer" className="min-w-0 flex-1 truncate font-medium text-navy-800 hover:underline">{f.filename ?? `Lampiran ${f.id}`}</a>
            <span className="hidden text-[11px] text-slate-500 sm:inline">{PURCHASE_FILE_KIND_LABEL[f.kind]} · {fmtDateTime(f.created_at)} · {f.uploaded_by_name ?? '-'}</span>
            {canDelete && <button type="button" aria-label="Padam lampiran" onClick={() => remove(f)} className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"><Icon name="trash" size={14} /></button>}
          </li>
        ))}
      </ul>
      {canUpload && (
        <div className="rounded-lg border border-dashed border-slate-300 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto" aria-label="Jenis lampiran" value={kind} onChange={(e) => setKind(e.target.value as PurchaseFileKind)}>
              {PURCHASE_FILE_KINDS.map((k) => <option key={k} value={k}>{PURCHASE_FILE_KIND_LABEL[k]}</option>)}
            </select>
            {picked.length > 0 && <Button size="sm" icon="upload" loading={busy} onClick={upload}>Muat naik {picked.length} fail</Button>}
          </div>
          <div className="mt-2"><FilePicker files={picked} onChange={setPicked} /></div>
        </div>
      )}
    </div>
  );
}
