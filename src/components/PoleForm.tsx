import { type FormEvent, useState } from 'react';
import {
  ARM_TYPES, type AssetKind, CONTROL_TYPES, LAMP_OWNERS, LAMP_POST_TYPES, LAMP_TYPES, LAMP_WATTS, POLE_MATERIALS, POLE_TYPES, type PoleRow,
} from '../../shared/types';
import { api, errMsg } from '../api';
import { uploadPhotos } from '../photos';
import { useApp } from '../store';
import { Button, ErrorNote, Field, Modal, useToast } from '../ui';
import PhotoInput from './PhotoInput';

interface Props {
  /** Jenis aset untuk pendaftaran baharu. Dalam mod edit, jenis diambil dari aset itu. */
  kind?: AssetKind;
  /** Lokasi awal untuk aset baharu (biasanya tengah peta). */
  initial?: { lat: number; lng: number };
  /** Tiang TNB yang menampung lampu baharu (butang "Pasang lampu" di profil tiang). */
  host?: PoleRow;
  /** Jika diberi, borang dalam mod edit. */
  pole?: PoleRow;
  onClose: () => void;
  onSaved: (id: number) => void;
}

const num = (s: string) => (s.trim() === '' ? null : Number(s));

export default function PoleForm({ kind: kindProp = 'tiang', initial, host, pole, onClose, onSaved }: Props) {
  const { user, meta, touch } = useApp();
  const toast = useToast();
  const editing = !!pole;
  const kind: AssetKind = pole?.asset_kind ?? (host ? 'lampu' : kindProp);
  const lamp = kind === 'lampu';
  const noun = lamp ? 'lampu' : 'tiang';
  const str = (v: string | number | null | undefined) => (v === null || v === undefined ? '' : String(v));
  const [f, setF] = useState({
    substation_id: String(pole?.substation_id ?? host?.substation_id ?? meta.substations[0]?.id ?? ''),
    no_tiang_rondaan: pole?.no_tiang_rondaan ?? '',
    no_tiang_lama: pole?.no_tiang_lama ?? '',
    street: pole?.street ?? host?.street ?? '',
    pole_type: pole?.pole_type ?? (lamp ? (host ? 'Pada tiang TNB' : 'Tiang besi galvani') : 'LV'),
    material: pole?.material ?? 'Konkrit',
    height_m: str(pole ? pole.height_m : lamp ? (host ? 7.5 : 10) : 9),
    install_year: str(pole?.install_year),
    team_id: str(pole?.team_id ?? host?.team_id),
    lat: String(pole?.lat ?? host?.lat ?? initial?.lat.toFixed(6) ?? ''),
    lng: String(pole?.lng ?? host?.lng ?? initial?.lng.toFixed(6) ?? ''),
    notes: pole?.notes ?? '',
    // lampu jalan
    lamp_type: pole?.lamp_type ?? 'LED',
    lamp_watt: str(pole ? pole.lamp_watt : 90),
    owner: pole?.owner ?? 'PBT',
    account_no: pole?.account_no ?? '',
    arm_type: pole?.arm_type ?? 'Lengan tunggal',
    arm_length_m: str(pole ? pole.arm_length_m : host ? 1.5 : 2.5),
    feeder: pole?.feeder ?? '',
    control_type: pole?.control_type ?? 'Photocell',
    host_pole_no: pole?.host_pole_no ?? host?.no_tiang_rondaan ?? '',
  });
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locating, setLocating] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((s) => ({ ...s, [k]: e.target.value }));

  const sub = meta.substations.find((s) => s.id === Number(f.substation_id));
  const teams = meta.teams.filter((t) => !sub || t.zone_id === sub.zone_id);
  const isOperator = user?.role === 'operator';

  function useGps() {
    if (!navigator.geolocation) return setError('Peranti ini tidak menyokong GPS');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setF((s) => ({ ...s, lat: p.coords.latitude.toFixed(7), lng: p.coords.longitude.toFixed(7) }));
        setLocating(false);
        toast(`Lokasi GPS diambil (ketepatan ±${Math.round(p.coords.accuracy)} m)`);
      },
      () => {
        setLocating(false);
        setError('Tidak dapat lokasi GPS. Benarkan akses lokasi atau isi koordinat sendiri');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const lat = Number(f.lat), lng = Number(f.lng);
    if (!f.substation_id) return setError('Sila pilih pencawang');
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || f.lat.trim() === '' || f.lng.trim() === '') return setError('Koordinat tidak sah');
    const body: Record<string, unknown> = {
      substation_id: Number(f.substation_id),
      no_tiang_rondaan: f.no_tiang_rondaan.trim(),
      no_tiang_lama: f.no_tiang_lama.trim() || null,
      street: f.street.trim() || null,
      pole_type: f.pole_type || null,
      material: f.material || null,
      height_m: num(f.height_m),
      install_year: num(f.install_year),
      lat,
      lng,
      notes: f.notes.trim() || null,
    };
    if (lamp) {
      Object.assign(body, {
        material: null,
        no_tiang_lama: null,
        lamp_type: f.lamp_type || null,
        lamp_watt: num(f.lamp_watt),
        owner: f.owner || null,
        account_no: f.account_no.trim() || null,
        arm_type: f.arm_type || null,
        arm_length_m: num(f.arm_length_m),
        feeder: f.feeder.trim() || null,
        control_type: f.control_type || null,
      });
      if (host && !editing) body.host_pole_id = host.id;
      else body.host_pole_no = f.host_pole_no.trim() || null;
    }
    if (!editing) body.asset_kind = kind;
    if (!isOperator) body.team_id = f.team_id ? Number(f.team_id) : null;
    setBusy(true);
    setError(null);
    try {
      let id: number;
      if (editing) {
        await api.patch(`/poles/${pole!.id}`, body);
        id = pole!.id;
      } else {
        id = (await api.post<{ id: number }>('/poles', body)).id;
      }
      const failed = files.length ? await uploadPhotos(files, { pole_id: id, kind: 'profil' }) : 0;
      touch();
      const Noun = lamp ? 'Lampu' : 'Tiang';
      toast(failed ? `${Noun} disimpan, tetapi ${failed} gambar gagal dimuat naik` : editing ? `Maklumat ${noun} dikemas kini` : `${Noun} didaftar dan ditag`, failed ? 'err' : 'ok');
      onSaved(id);
    } catch (err) {
      setError(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  if (!meta.substations.length) {
    return (
      <Modal title={`Daftar ${noun}`} onClose={onClose}>
        <p className="text-sm text-slate-600">Belum ada pencawang dalam zon ini. Minta admin tambah pencawang dahulu (Senarai Tiang → Import, atau Pengguna &amp; Tetapan).</p>
      </Modal>
    );
  }

  return (
    <Modal
      title={editing ? `Edit ${noun} ${pole!.no_tiang_rondaan}` : host ? `Pasang lampu pada tiang ${host.no_tiang_rondaan}` : `Daftar ${lamp ? 'lampu jalan' : 'tiang'} baharu`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>Batal</Button>
          <Button type="submit" form="pole-form" loading={busy}>{editing ? 'Simpan' : `Daftar ${noun}`}</Button>
        </>
      }
    >
      <form id="pole-form" onSubmit={submit} className="grid grid-cols-2 gap-3" data-kind={kind}>
        <div className="col-span-2"><ErrorNote>{error}</ErrorNote></div>
        <Field label={lamp ? 'Pencawang (sumber bekalan)' : 'Pencawang'} className="col-span-2">
          <select className="input" value={f.substation_id} onChange={set('substation_id')} required>
            {meta.substations.map((s) => (
              <option key={s.id} value={s.id}>{s.name} ({s.code})</option>
            ))}
          </select>
        </Field>
        <Field label={lamp ? 'No lampu' : 'No tiang rondaan'}>
          <input className="input" name="no_tiang_rondaan" required maxLength={40} placeholder={lamp ? 'cth. LJ 8/2' : 'cth. N 8/2'} value={f.no_tiang_rondaan} onChange={set('no_tiang_rondaan')} />
        </Field>
        {lamp ? (
          <Field label="Feeder pillar">
            <input className="input" name="feeder" maxLength={60} placeholder="cth. FP JITU125-1" value={f.feeder} onChange={set('feeder')} />
          </Field>
        ) : (
          <Field label="No tiang lama">
            <input className="input" maxLength={40} placeholder="cth. JBT4A 7" value={f.no_tiang_lama} onChange={set('no_tiang_lama')} />
          </Field>
        )}
        <Field label="Nama jalan" className="col-span-2">
          <input className="input" maxLength={120} value={f.street} onChange={set('street')} />
        </Field>
        {lamp ? (
          <>
            <Field label="Jenis lampu">
              <select className="input" name="lamp_type" value={f.lamp_type} onChange={set('lamp_type')}>
                {[...new Set([...LAMP_TYPES, f.lamp_type].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Kuasa (watt)">
              <input className="input" name="lamp_watt" type="number" min="1" max="5000" list="lamp-watts" value={f.lamp_watt} onChange={set('lamp_watt')} />
              <datalist id="lamp-watts">{LAMP_WATTS.map((w) => <option key={w} value={w} />)}</datalist>
            </Field>
            <Field label="Pemilik">
              <select className="input" name="owner" value={f.owner} onChange={set('owner')}>
                {[...new Set([...LAMP_OWNERS, f.owner].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="No akaun / meter">
              <input className="input" name="account_no" maxLength={40} placeholder="cth. 220012345678" value={f.account_no} onChange={set('account_no')} />
            </Field>
            <Field label="Jenis tiang lampu">
              <select className="input" value={f.pole_type} onChange={set('pole_type')}>
                {[...new Set([...LAMP_POST_TYPES, f.pole_type].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="No tiang hos (jika pada tiang TNB)">
              <input className="input" name="host_pole_no" maxLength={40} placeholder="cth. N 8/2" value={f.host_pole_no} onChange={set('host_pole_no')} disabled={!!host && !editing} />
            </Field>
            <Field label="Jenis lengan">
              <select className="input" value={f.arm_type} onChange={set('arm_type')}>
                {[...new Set([...ARM_TYPES, f.arm_type].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Panjang lengan (m)">
              <input className="input" type="number" step="0.1" min="0" max="20" value={f.arm_length_m} onChange={set('arm_length_m')} />
            </Field>
            <Field label="Kawalan">
              <select className="input" value={f.control_type} onChange={set('control_type')}>
                {[...new Set([...CONTROL_TYPES, f.control_type].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          </>
        ) : (
          <>
            <Field label="Jenis tiang">
              <select className="input" value={f.pole_type} onChange={set('pole_type')}>
                {[...new Set([...POLE_TYPES, f.pole_type].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
            <Field label="Bahan">
              <select className="input" value={f.material} onChange={set('material')}>
                {[...new Set([...POLE_MATERIALS, f.material].filter(Boolean))].map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          </>
        )}
        <Field label={lamp ? 'Tinggi pemasangan (m)' : 'Tinggi (m)'}>
          <input className="input" type="number" step="0.1" min="1" max="60" value={f.height_m} onChange={set('height_m')} />
        </Field>
        <Field label="Tahun pasang">
          <input className="input" type="number" min="1950" max="2100" value={f.install_year} onChange={set('install_year')} />
        </Field>
        {!isOperator && (
          <Field label="Team" className="col-span-2">
            <select className="input" value={f.team_id} onChange={set('team_id')}>
              <option value="">Tiada team</option>
              {teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Latitud">
          <input className="input" name="lat" inputMode="decimal" required value={f.lat} onChange={set('lat')} />
        </Field>
        <Field label="Longitud">
          <input className="input" name="lng" inputMode="decimal" required value={f.lng} onChange={set('lng')} />
        </Field>
        <div className="col-span-2 flex items-center justify-between gap-2">
          <span className="text-xs text-slate-500">{editing ? 'Tukar koordinat jika lokasi asal tersasar.' : host ? 'Koordinat diambil dari tiang hos.' : 'Koordinat diambil dari tengah peta. Di site, guna GPS.'}</span>
          <Button variant="secondary" size="sm" icon="locate" loading={locating} onClick={useGps}>Guna GPS</Button>
        </div>
        <Field label="Catatan" className="col-span-2">
          <textarea className="input" rows={2} maxLength={1000} value={f.notes} onChange={set('notes')} />
        </Field>
        <div className="col-span-2">
          <span className="label">Gambar {noun}</span>
          <PhotoInput files={files} onChange={setFiles} max={3} />
        </div>
      </form>
    </Modal>
  );
}
