'use client';

import dynamic from 'next/dynamic';
import type { LocationMapProps } from './LocationMapView';

/** Leaflet touches `window` on import, so it is only ever loaded in the browser. */
export const LocationMap = dynamic<LocationMapProps>(() => import('./LocationMapView'), {
  ssr: false,
  loading: () => <div className="h-[204px] animate-pulse rounded-card bg-brand-50" role="status" aria-label="Đang tải bản đồ" />,
});
export type { LocationMapProps, LocationMapMarker, LatLng } from './LocationMapView';
