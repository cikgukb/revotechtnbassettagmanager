// Kad ringkas untuk senarai permohonan pembelian. Klik untuk buka butiran.
import { PURCHASE_STATUS_COLOR, PURCHASE_STATUS_LABEL, fmtRM, purchaseNo } from '../../shared/purchases';
import { DEFECT_CATEGORY_INFO, type PurchaseRow } from '../../shared/types';
import { fmtAgo, fmtDateTime } from '../fmt';
import { Badge, Icon } from '../ui';

export function itemSummary(p: PurchaseRow) {
  const names = p.items.map((i) => `${i.part_name} x${i.qty}`);
  return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2} lagi` : names.join(', ');
}

export default function PurchaseList({ rows, onOpen, showPole = true }: { rows: PurchaseRow[]; onOpen: (id: number) => void; showPole?: boolean }) {
  return (
    <ul className="space-y-2" data-testid="purchase-list">
      {rows.map((p) => (
        <li key={p.id}>
          <button type="button" onClick={() => onOpen(p.id)} className="w-full rounded-xl border border-slate-200 bg-white p-3 text-left shadow-sm transition hover:border-navy-600" data-testid="purchase-card">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-x-2 text-sm">
                  <span className="font-mono text-xs font-bold text-slate-500">{purchaseNo(p.id)}</span>
                  {showPole && <span className="font-bold text-navy-800">{p.no_tiang_rondaan}</span>}
                  <span className="text-slate-700">{DEFECT_CATEGORY_INFO[p.category]?.label ?? p.category}</span>
                </div>
                <div className="mt-0.5 truncate text-sm text-slate-600">{itemSummary(p)}</div>
              </div>
              <div className="shrink-0 text-right">
                <div className="text-sm font-bold tabular-nums text-slate-900">{fmtRM(p.total_sen)}</div>
                <Badge color={PURCHASE_STATUS_COLOR[p.status]}>{PURCHASE_STATUS_LABEL[p.status]}</Badge>
              </div>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
              {showPole && <span className="flex items-center gap-1"><Icon name="pin" size={11} />{p.substation_name}</span>}
              <span className="flex items-center gap-1"><Icon name="users" size={11} />{p.team_name ? `Team ${p.team_name}` : 'Belum diagih'}</span>
              <span className="flex items-center gap-1" title={fmtDateTime(p.requested_at)}><Icon name="clock" size={11} />Dimohon {fmtAgo(p.requested_at)} oleh {p.requested_by_name ?? '-'}</span>
              {p.supplier && <span className="flex items-center gap-1"><Icon name="cart" size={11} />{p.supplier}{p.po_no ? ` · PO ${p.po_no}` : ''}</span>}
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}
