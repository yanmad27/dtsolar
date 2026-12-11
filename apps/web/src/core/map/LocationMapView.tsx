'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import L from 'leaflet';
import { Expand, MapPin, Minimize, Minus, Plus } from 'lucide-react';
import 'leaflet/dist/leaflet.css';
import './map.css';
import { cn } from '../cn';
import { dialogKey, lockScroll, tabbables } from '../overlay/dialog';

export interface LatLng {
  lat: number;
  lng: number;
}
export interface LocationMapMarker extends LatLng {
  label?: string;
}
export interface LocationMapProps {
  /** Initial view centre; defaults to the marker, then Vietnam. Not re-applied on re-render. */
  center?: LatLng;
  zoom?: number;
  /** Controlled pin position. Moving it (prop change) re-centres the map. */
  marker?: LocationMapMarker;
  /** Pin can be dragged and a map click requests a move. Only active together with `onChange`. */
  draggable?: boolean;
  /** Called with the requested position after a click or drag; the caller updates `marker`. */
  onChange?: (pos: LatLng) => void;
  /** Address text shown under the map (caller-supplied; no geocoding here). */
  address?: string;
  /** Slot at the right of the address line, e.g. a "Chỉnh sửa" link. */
  addressAction?: ReactNode;
  /** Map area height in px. */
  height?: number;
  className?: string;
}

export const DEFAULT_CENTER: LatLng = { lat: 10.8231, lng: 106.6297 };
const OSM_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors';

const PIN_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="40" viewBox="0 0 32 40"><path d="M16 1C8.3 1 2 7.1 2 14.7 2 25 16 39 16 39s14-14 14-24.3C30 7.1 23.7 1 16 1z" fill="#16a34a" stroke="#fff" stroke-width="2"/><circle cx="16" cy="14.5" r="5.5" fill="#fff"/></svg>';

const pinIcon = () =>
  L.divIcon({ className: 'dtsolar-map-pin', html: PIN_SVG, iconSize: [32, 40], iconAnchor: [16, 39] });

const ctrlBtn =
  'flex h-8 w-8 items-center justify-center bg-white text-ink hover:bg-brand-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-600';

export default function LocationMapView({
  center, zoom = 13, marker, draggable = false, onChange, address, addressAction, height = 204, className,
}: LocationMapProps) {
  const host = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const [full, setFull] = useState(false);

  // Create the map once.
  useEffect(() => {
    if (!host.current) return;
    const start = center ?? marker ?? DEFAULT_CENTER;
    const map = L.map(host.current, { zoomControl: false, attributionControl: true }).setView([start.lat, start.lng], zoom);
    map.attributionControl.setPrefix(false);
    L.tileLayer(OSM_URL, { maxZoom: 19, attribution: ATTRIBUTION }).addTo(map);
    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pin follows the controlled `marker` prop; editing needs both `draggable` and `onChange`.
  const editable = draggable && !!onChange;
  const lat = marker?.lat;
  const lng = marker?.lng;
  const label = marker?.label;
  const posRef = useRef<{ lat: number; lng: number } | null>(null);
  posRef.current = lat === undefined || lng === undefined ? null : { lat, lng };
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (lat === undefined || lng === undefined) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }
    let m = markerRef.current;
    if (!m) {
      const created = L.marker([lat, lng], { icon: pinIcon(), keyboard: false }).addTo(map);
      created.on('dragend', () => {
        const p = created.getLatLng();
        onChangeRef.current?.({ lat: p.lat, lng: p.lng });
        // Controlled: snap back; a changed `marker` prop moves it again.
        const c = posRef.current;
        if (c) created.setLatLng([c.lat, c.lng]);
      });
      markerRef.current = m = created;
    } else {
      m.setLatLng([lat, lng]);
    }
    if (label) {
      // Text node, never innerHTML: labels are user-controlled.
      const el = document.createElement('span');
      el.textContent = label;
      if (m.getTooltip()) m.setTooltipContent(el);
      else m.bindTooltip(el, { permanent: true, direction: 'bottom', offset: [0, 2], className: 'dtsolar-map-label' });
    } else m.unbindTooltip();
    if (editable) m.dragging?.enable();
    else m.dragging?.disable();
    if (!map.getBounds().contains([lat, lng])) map.panTo([lat, lng]);
  }, [lat, lng, label, editable]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !editable) return;
    const click = (e: L.LeafletMouseEvent) => onChangeRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng });
    map.on('click', click);
    return () => {
      map.off('click', click);
    };
  }, [editable]);

  // Fullscreen is modal: lock scroll, trap focus, Escape exits, restore both on exit/unmount.
  const shell = useRef<HTMLDivElement>(null);
  // Handled on the shell itself so a parent Modal/Drawer never sees Escape/Tab from inside fullscreen.
  const onShellKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!full || !shell.current) return;
    if (e.key === 'Escape' || e.key === 'Tab') e.stopPropagation();
    const next = dialogKey(e, tabbables(shell.current), document.activeElement as HTMLElement | null, () => setFull(false));
    next?.focus();
  };
  useEffect(() => {
    mapRef.current?.invalidateSize();
    if (!full) return;
    const prev = document.activeElement as HTMLElement | null;
    const unlock = lockScroll();
    const node = shell.current;
    if (node) (tabbables(node)[0] ?? node).focus();
    return () => {
      unlock();
      prev?.focus?.();
    };
  }, [full]);

  return (
    <div className={cn('dtsolar-map', className)}>
      <div
        ref={shell}
        onKeyDown={onShellKey}
        tabIndex={-1}
        {...(full ? { role: 'dialog', 'aria-modal': true, 'aria-label': 'Bản đồ toàn màn hình' } : {})}
        className={cn('overflow-hidden', full ? 'fixed inset-0 z-50 bg-white' : 'relative rounded-card')}
        style={full ? undefined : { height }}
      >
        <div ref={host} data-testid="map-canvas" className="h-full w-full" />
        <div className="absolute right-2 top-2 z-[1000] flex flex-col gap-2">
          <div className="overflow-hidden rounded-control border border-line shadow-card">
            <button type="button" aria-label="Phóng to" className={ctrlBtn} onClick={() => mapRef.current?.zoomIn()}>
              <Plus size={16} aria-hidden />
            </button>
            <button type="button" aria-label="Thu nhỏ" className={cn(ctrlBtn, 'border-t border-line')} onClick={() => mapRef.current?.zoomOut()}>
              <Minus size={16} aria-hidden />
            </button>
          </div>
          <button
            type="button"
            aria-label={full ? 'Thoát toàn màn hình' : 'Toàn màn hình'}
            aria-pressed={full}
            className={cn(ctrlBtn, 'rounded-control border border-line shadow-card')}
            onClick={() => setFull((v) => !v)}
          >
            {full ? <Minimize size={16} aria-hidden /> : <Expand size={16} aria-hidden />}
          </button>
        </div>
      </div>
      {(address || addressAction) && (
        <div className="mt-3 flex items-center justify-between gap-3 text-sm">
          <span className="flex min-w-0 items-center gap-2 text-ink">
            <MapPin size={16} className="shrink-0 text-muted" aria-hidden />
            <span className="truncate">{address}</span>
          </span>
          {addressAction && <span className="shrink-0 font-medium text-brand-600">{addressAction}</span>}
        </div>
      )}
    </div>
  );
}
