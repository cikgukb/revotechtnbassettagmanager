import { useEffect, useRef, useState } from 'react';
import { chunkSize, position, type Detail, type Finding, type Media, type Point } from '../../shared/drone';
import { api, errMsg } from '../api';
import { SATELLITE } from '../map/style';
import { DEFECT_CATEGORY_INFO } from '../../shared/types';

export async function upload(mid: number, form: FormData, progress: (message: string) => void) {
  const file = form.get('file') as File;
  const path = '/drone/' + mid;
  const count = Math.ceil(file.size / chunkSize);
  if (!count || file.size > 20 * 1024 ** 3) throw Error('Pilih fail sehingga 20 GB');
  const part = (i: number) => file.slice(i * chunkSize, (i + 1) * chunkSize);
  const hashes = new Uint8Array(count * 32);
  for (let i = 0; i < count; i++) {
    progress('Menyemak fail ' + (i + 1) + ' / ' + count);
    hashes.set(new Uint8Array(await crypto.subtle.digest('SHA-256', await part(i).arrayBuffer())), i * 32);
  }
  const fingerprint = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', hashes)), (n) =>
    n.toString(16).padStart(2, '0'),
  ).join('');
  const result = await api.post<{ id: number; ready: number; parts: number[] }>(path + '/upload', {
    fingerprint,
    name: file.name,
    size: file.size,
    mime: /\.tiff?$/i.test(file.name) ? 'image/tiff' : file.type,
    captured: new Date(String(form.get('captured'))).toISOString(),
    night: form.has('night'),
    lat: form.get('lat') ? Number(form.get('lat')) : null,
    lng: form.get('lng') ? Number(form.get('lng')) : null,
  });
  if (result.ready) throw Error('Rakaman ini sudah berada dalam galeri misi.');
  const base = path + '/media/' + result.id;
  for (let i = 0; i < count; i++) {
    if (result.parts.includes(i + 1)) continue;
    progress('Memuat naik ' + (i + 1) + ' / ' + count);
    const r = await fetch('/api' + base + '/' + (i + 1), { method: 'PUT', body: part(i) });
    if (!r.ok) throw Error((await r.json()).message);
  }
  await api.post(base + '/finish');
}
export function UploadForm({ send }: { send: (data: FormData) => void }) {
  const [coords, setCoords] = useState({ lat: '', lng: '', time: '' });
  const serial = useRef(0);
  async function select(file?: File) {
    const n = ++serial.current;
    setCoords({ lat: '', lng: '', time: '' });
    if (!file) return;
    const meta = await import('exifr')
      .then((m) =>
        m.parse(file, [
          'latitude',
          'longitude',
          'GPSLatitude',
          'GPSLatitudeRef',
          'GPSLongitude',
          'GPSLongitudeRef',
          'DateTimeOriginal',
        ]),
      )
      .catch(() => null);
    if (serial.current !== n) return;
    const date = meta?.DateTimeOriginal instanceof Date ? meta.DateTimeOriginal : new Date(file.lastModified);
    setCoords({
      lat: String(meta?.latitude ?? ''),
      lng: String(meta?.longitude ?? ''),
      time: new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19),
    });
  }
  return (
    <form
      className="card p-4 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        send(new FormData(e.currentTarget));
      }}
    >
      <h3>Muat naik atau sambung rakaman</h3>
      <input
        type="file"
        name="file"
        required
        accept=".jpeg,.jpg,.png,.webp,.tif,.tiff,.mp4,.mov"
        onChange={(e) => select(e.target.files?.[0])}
      />
      <p>
        JPEG, PNG, WebP, MP4, MOV atau TIFF radiometrik satu saluran (Float32 Celsius, ImageDescription unit=Celsius).
        Pilih semula fail yang sama untuk menyambung. Semak masa rakaman dan GPS sebelum menghantar.
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <label>
          Masa rakaman
          <input
            type="datetime-local"
            step="1"
            required
            name="captured"
            value={coords.time}
            onChange={(e) => setCoords({ ...coords, time: e.target.value })}
          />
        </label>
        <label>
          Latitud
          <input
            name="lat"
            type="number"
            step="any"
            required={!!coords.lng}
            value={coords.lat}
            onChange={(e) => setCoords({ ...coords, lat: e.target.value })}
          />
        </label>
        <label>
          Longitud
          <input
            name="lng"
            type="number"
            step="any"
            required={!!coords.lat}
            value={coords.lng}
            onChange={(e) => setCoords({ ...coords, lng: e.target.value })}
          />
        </label>
      </div>
      <label>
        <input type="checkbox" name="night" /> Rakaman malam
      </label>{' '}
      <button>Muat naik</button>
    </form>
  );
}
export async function track(file: File) {
  const text = await file.text();
  let points: Point[];
  if (file.name.toLowerCase().endsWith('.gpx')) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    points = Array.from(doc.querySelectorAll('trkpt'), (p) => [
      Number(p.getAttribute('lon')),
      Number(p.getAttribute('lat')),
      new Date(p.querySelector('time')?.textContent ?? '').toISOString(),
    ]);
  } else {
    const { default: Papa } = await import('papaparse');
    const rows = Papa.parse<{ lng: string; lat: string; time: string }>(text, {
      header: true,
      skipEmptyLines: true,
    }).data;
    points = rows.map((r) => [parseFloat(r.lng), parseFloat(r.lat), new Date(r.time).toISOString()]);
  }
  if (points.length < 2 || points.length > 25000 || points.some((p) => !Number.isFinite(p[0] + p[1])))
    throw Error('Log memerlukan 2 hingga 25,000 titik GPS yang sah');
  return points;
}
function Thermal({ url }: { url: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const canvas = ref.current!;
    async function draw() {
      const { fromUrl } = await import('geotiff');
      const image = await (await fromUrl(url)).getImage();
      const w = image.getWidth(),
        h = image.getHeight();
      if (w * h > 16000000 || image.getSamplesPerPixel() !== 1)
        throw Error('TIFF satu saluran sehingga 16 MP diperlukan');
      canvas.width = w;
      canvas.height = h;
      const data = await image.readRasters({ samples: [0], interleave: true });
      let min = Infinity,
        max = -Infinity;
      for (const v of data) {
        if (Number.isFinite(v)) {
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      }
      const ctx = canvas.getContext('2d')!,
        pixels = ctx.createImageData(w, h);
      data.forEach((v, i) => {
        const t = (v - min) / (max - min || 1);
        pixels.data.set([255 * t, 255 * t * t, 130 * (1 - t), 255], 4 * i);
      });
      ctx.putImageData(pixels, 0, 0);
    }
    draw().catch((e) => setError(errMsg(e)));
  }, [url]);
  return error ? <p>{error}</p> : <canvas className="w-full" ref={ref} />;
}
export function Preview({ mid, file, finding }: { mid: number; file: Media; finding?: Finding }) {
  const url = '/api/drone/' + mid + '/media/' + file.id;
  const b = finding?.box ? JSON.parse(finding.box) : null;
  const [at, setAt] = useState(finding?.seconds ?? 0);
  return (
    <div>
      <div className="relative mx-auto max-w-xl">
        {file.kind === 'thermal' ? (
          <Thermal url={url} />
        ) : file.kind === 'video' ? (
          <video
            className="w-full"
            controls
            preload="metadata"
            src={url}
            onLoadedMetadata={(e) => {
              if (finding) e.currentTarget.currentTime = finding.seconds;
            }}
            onTimeUpdate={(e) => setAt(e.currentTarget.currentTime)}
          />
        ) : (
          <img className="w-full" loading="lazy" src={url} alt={file.name} />
        )}
        {b && Math.abs(at - finding!.seconds) < 0.15 && (
          <div
            className="absolute pointer-events-none border-[3px] border-amber-400"
            style={{
              left: b[0] * 100 + '%',
              top: b[1] * 100 + '%',
              width: (b[2] - b[0]) * 100 + '%',
              height: (b[3] - b[1]) * 100 + '%',
            }}
          />
        )}
      </div>
      <a download={file.name} className="underline break-all" href={url}>
        {file.name}
      </a>
    </div>
  );
}
export function FlightMap({ data }: { data: Detail }) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let dispose = () => {},
      active = true;
    async function show() {
      const { Map, Marker, Popup, LngLatBounds, NavigationControl } = await import('maplibre-gl');
      if (!active) return;
      const map = new Map({
        container: ref.current!,
        style: {
          version: 8,
          sources: { aerial: { type: 'raster', tileSize: 256, ...SATELLITE } },
          layers: [{ id: 'base', type: 'raster', source: 'aerial' }],
        },
        pitch: 48,
      });
      dispose = () => map.remove();
      map.addControl(new NavigationControl());
      const bounds = new LngLatBounds();
      function marker(lng: number, lat: number, label: string, color: string) {
        bounds.extend([lng, lat]);
        new Marker({ color, scale: 0.65 }).setLngLat([lng, lat]).setPopup(new Popup().setText(label)).addTo(map);
      }
      for (const a of data.assets) marker(a.lng, a.lat, a.label, a.inspected ? '#059669' : '#2272ba');
      for (const f of data.findings) {
        if (f.status === 'rejected') continue;
        const pos = position(
          data.media.find((r) => r.id === f.media_id)!,
          data.points,
          f.seconds,
        );
        const asset = data.assets.find((a) => a.id === f.pole_id);
        const p = f.status === 'confirmed' ? (asset ?? pos) : (pos ?? asset);
        if (p) marker(p.lng, p.lat, DEFECT_CATEGORY_INFO[f.category].label + ' · #' + f.id, '#dc2626');
      }
      const coords = data.points.map(([x, y]) => {
        bounds.extend([x, y]);
        return [x, y];
      });
      if (!bounds.isEmpty()) map.fitBounds(bounds, { duration: 0, padding: 60, maxZoom: 18, pitch: 48 });
      map.on('load', () => {
        if (coords.length > 1) {
          map.addSource('track', { type: 'geojson', data: { type: 'LineString', coordinates: coords } });
          map.addLayer({
            id: 'route',
            type: 'line',
            source: 'track',
            paint: { 'line-color': '#fbbf24', 'line-width': 4 },
          });
        }
      });
    }
    show().catch((e) => setError(errMsg(e)));
    return () => {
      active = false;
      dispose();
    };
  }, [data]);
  return (
    <div className="card overflow-hidden">
      <div className="h-[55vh]" ref={ref} />
      <p className="p-3">
        {error || 'Biru · Dirancang　 Hijau · Diperiksa　 Merah · Penemuan　 Kuning · Laluan GPS'} ({data.points.length}{' '}
        titik)
      </p>
    </div>
  );
}
