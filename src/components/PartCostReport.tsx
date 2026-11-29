// Laporan kos pembelian part di Dashboard. Kos sebenar = permohonan yang sudah dibeli atau diterima.
import type { ReactNode } from 'react';
import { PURCHASE_STATUS_COLOR, fmtRM } from '../../shared/purchases';
import { DEFECT_CATEGORY_INFO, type PurchaseStats } from '../../shared/types';
import { fmtNum } from '../fmt';
import { Link } from '../router';
import { useFetch } from '../store';
import { Empty } from '../ui';

// Sama seperti carta magnitud lain di Dashboard: satu warna untuk semua bar bilangan/nilai.
const INK = '#1a3a66';
const MONTH = new Intl.DateTimeFormat('ms-MY', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** Enam bulan terakhir (waktu Malaysia), bulan tanpa pembelian diisi 0. */
function months(rows: PurchaseStats['monthly']) {
  const map = new Map(rows.map((r) => [r.month, r]));
  const my = new Date(Date.now() + 8 * 3600_000);
  const out: { month: string; label: string; total_sen: number; n: number }[] = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(my.getUTCFullYear(), my.getUTCMonth() - i, 1));
    const key = d.toISOString().slice(0, 7);
    out.push({ month: key, label: MONTH.format(d), total_sen: map.get(key)?.total_sen ?? 0, n: map.get(key)?.n ?? 0 });
  }
  return out;
}

export default function PartCostReport() {
  const { data } = useFetch<PurchaseStats>('/purchases/stats');
  if (!data) return null;
  const st = (s: string) => data.by_status.find((x) => x.status === s) ?? { n: 0, total_sen: 0 };
  const spent = st('dibeli').total_sen + st('diterima').total_sen;
  const all = data.by_status.reduce((a, x) => a + x.n, 0);
  const month = months(data.monthly);

  return (
    <section className="mt-6" data-testid="part-cost">
      <div className="mb-3 flex items-end justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">Kos pembelian part</h2>
          <p className="text-xs text-slate-500">Kos sebenar dikira dari permohonan yang sudah dibeli atau diterima</p>
        </div>
        <Link to="/pembelian" className="no-print text-sm font-semibold text-navy-700 hover:underline">Lihat permohonan</Link>
      </div>
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Kos sebenar" value={fmtRM(spent)} sub={`${fmtNum(st('dibeli').n + st('diterima').n)} pembelian`} />
        <Tile label="Diluluskan, belum dibeli" value={fmtRM(st('lulus').total_sen)} sub={`${fmtNum(st('lulus').n)} permohonan`} dot={PURCHASE_STATUS_COLOR.lulus} />
        <Tile label="Menunggu kelulusan" value={fmtNum(st('mohon').n)} sub={fmtRM(st('mohon').total_sen)} dot={PURCHASE_STATUS_COLOR.mohon} />
        <Tile label="Dibeli, belum diterima" value={fmtNum(st('dibeli').n)} sub={fmtRM(st('dibeli').total_sen)} dot={PURCHASE_STATUS_COLOR.dibeli} />
      </div>

      {all === 0 ? (
        <div className="card"><Empty icon="cart" title="Belum ada pembelian part" hint="Permohonan part dibuat dari kad defect." /></div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Kos sebulan" subtitle="Enam bulan terakhir, ikut tarikh beli">
            <Bars rows={month.map((m) => ({ key: m.month, label: m.label, value: m.total_sen, note: `${fmtNum(m.n)} pembelian` }))} />
          </Card>
          <Card title="Kos mengikut kategori defect" subtitle="Jumlah sejak mula">
            {data.categories.length === 0 ? <Empty icon="cart" title="Belum ada pembelian" /> : (
              <Bars rows={data.categories.map((c) => ({ key: c.category, label: DEFECT_CATEGORY_INFO[c.category]?.label ?? c.category, value: c.total_sen, note: `${fmtNum(c.n)} pembelian` }))} />
            )}
          </Card>
          <Card title="Pencawang dengan kos tertinggi" subtitle="10 teratas">
            <Table head={['Pencawang', 'Pembelian', 'Kos']} rows={data.substations.map((s) => [<span key="n" className="font-medium text-slate-900">{s.name} <span className="text-xs font-normal text-slate-500">({s.code})</span></span>, fmtNum(s.n), fmtRM(s.total_sen)])} />
          </Card>
          <Card title="Part paling banyak kos" subtitle="10 teratas">
            <Table head={['Part', 'Kuantiti', 'Kos']} rows={data.top_parts.map((p) => [<span key="n" className="font-medium text-slate-900">{p.part_name} <span className="text-xs font-normal text-slate-500">{p.part_code}</span></span>, `${fmtNum(p.qty)} ${p.unit}`, fmtRM(p.total_sen)])} />
          </Card>
        </div>
      )}
    </section>
  );
}

function Card({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <section className="card p-4">
      <h3 className="text-sm font-bold text-slate-900">{title}</h3>
      {subtitle && <p className="mb-3 text-xs text-slate-500">{subtitle}</p>}
      {children}
    </section>
  );
}

function Tile({ label, value, sub, dot }: { label: string; value: string; sub: string; dot?: string }) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
        {dot && <span className="h-2 w-2 rounded-full" style={{ backgroundColor: dot }} />}
        {label}
      </div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900">{value}</div>
      <div className="text-xs text-slate-500">{sub}</div>
    </div>
  );
}

/** Bar mendatar satu siri; nilai ditulis di hujung setiap bar, butiran dalam tooltip. */
function Bars({ rows }: { rows: { key: string; label: string; value: number; note: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  return (
    <div className="space-y-2">
      {rows.map((r) => (
        <div key={r.key} className="group relative grid grid-cols-[minmax(0,11rem)_1fr] items-center gap-2" tabIndex={0} aria-label={`${r.label}: ${fmtRM(r.value)}, ${r.note}`}>
          <span className="truncate text-sm text-slate-700">{r.label}</span>
          <div className="flex items-center gap-2">
            <div className="h-3 rounded-r" style={{ width: `${r.value ? Math.max(2, (r.value / max) * 70) : 0}%`, backgroundColor: INK }} />
            <span className="whitespace-nowrap text-xs tabular-nums text-slate-900">{fmtRM(r.value)}</span>
          </div>
          <span className="pointer-events-none absolute bottom-full left-1/3 z-10 mb-1 hidden whitespace-nowrap rounded-md bg-navy-950 px-2 py-1 text-[11px] text-white shadow-lg group-hover:block group-focus:block">
            {r.label}: <b>{fmtRM(r.value)}</b> · {r.note}
          </span>
        </div>
      ))}
    </div>
  );
}

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  if (!rows.length) return <Empty icon="cart" title="Belum ada pembelian" />;
  return (
    <div className="scroll-thin -mx-4 overflow-x-auto">
      <table className="w-full">
        <thead className="border-y border-slate-200 bg-slate-50">
          <tr>{head.map((h, i) => <th key={h} className={`th ${i ? 'text-right' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={`td ${j ? 'text-right tabular-nums' : ''}`}>{c}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}
