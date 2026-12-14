import type { AssetKind, DefectCategory, Severity } from './types';
export const chunkSize = 8 * 1024 * 1024;
export const droneCategories = [
  'TIANG_REPUT',
  'TIANG_CONDONG',
  'TIANG_PATAH',
  'LAMPU_PADAM',
  'LAMPU_LANTERN',
  'LAMPU_KABEL',
  'PENGALIR_MIDSPAN',
  'PENGALIR_KAWASAN',
  'SUHU',
] as const;
export interface Asset {
  is_sample: number;
  inspected?: number;
  id: number;
  label: string;
  lat: number;
  lng: number;
  asset_kind: AssetKind;
  team_id: number | null;
}
export interface Fleet {
  id: number;
  name: string;
  model: string;
  camera: string;
}
export interface Pilot {
  id: number;
  name: string;
  team_id: number;
  registered: number;
}
export interface Mission {
  id: number;
  area: string;
  flight_at: string;
  pilot: string;
  drone: string;
  total: number;
  inspected: number;
  pending: number;
  confirmed: number;
  files: number;
}
export interface Overview {
  missions: Mission[];
  drones: Fleet[];
  pilots: Pilot[];
  assets: Asset[];
  ai: boolean;
}
export interface Media {
  id: number;
  name: string;
  kind: string;
  mime: string;
  size: number;
  captured: string;
  lat: number | null;
  lng: number | null;
  night: number;
  ready: number;
  state: string;
  progress: number;
  version: string;
  error: string;
  assessment: string;
}
export interface Finding {
  id: number;
  media_id: number;
  pole_id: number | null;
  category: DefectCategory;
  severity: Severity;
  confidence: number | null;
  box: string | null;
  seconds: number;
  status: string;
  reason: string;
  defect_id: number | null;
  work: string | null;
}
export type Point = [number, number, string];
export interface Detail {
  assets: Asset[];
  media: Media[];
  findings: Finding[];
  points: Point[];
}
export function position(file: Media, points: Point[], seconds = 0) {
  const time = Date.parse(file.captured) + seconds * 1000;
  const gps = points.reduce<Point | undefined>(
    (best, p) => (Math.abs(Date.parse(p[2]) - time) < (best ? Math.abs(Date.parse(best[2]) - time) : 30001) ? p : best),
    undefined,
  );
  if (gps && (seconds > 0 || file.lat === null)) return { lat: gps[1], lng: gps[0] };
  return file.lat === null || file.lng === null ? null : { lat: file.lat, lng: file.lng };
}
