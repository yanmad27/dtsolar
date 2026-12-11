// @vitest-environment jsdom
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import L from 'leaflet';
import { StrictMode } from 'react';
import { Modal } from '../overlay/dialog';
import MapView from './LocationMapView';
import { LocationMap as DynamicMap } from './LocationMap';

let maps: L.Map[] = [];
let markers: L.Marker[] = [];
beforeEach(() => {
  maps = [];
  markers = [];
  // No network in tests: the OSM tile layer is replaced by an empty layer group.
  vi.spyOn(L, 'tileLayer').mockImplementation((() => L.layerGroup()) as unknown as typeof L.tileLayer);
  const mapFn = L.map;
  vi.spyOn(L, 'map').mockImplementation(((...a: Parameters<typeof L.map>) => {
    const m = mapFn(...a);
    maps.push(m);
    return m;
  }) as typeof L.map);
  const mk = L.marker;
  vi.spyOn(L, 'marker').mockImplementation(((...a: Parameters<typeof L.marker>) => {
    const m = mk(...a);
    markers.push(m);
    return m;
  }) as typeof L.marker);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const pos = { lat: 10.65, lng: 106.2, label: 'NM ĐMT Long An 2' };

describe('LocationMap', () => {
  it('renders controls, address and the pin label', () => {
    render(<MapView marker={pos} address="Xã Tân Lập, Huyện Thủ Thừa" addressAction={<a href="#e">Chỉnh sửa</a>} />);
    expect(screen.getByRole('button', { name: 'Phóng to' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Thu nhỏ' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Toàn màn hình' })).toBeTruthy();
    expect(screen.getByText('Xã Tân Lập, Huyện Thủ Thừa')).toBeTruthy();
    expect(screen.getByText('Chỉnh sửa')).toBeTruthy();
    expect((markers[0].getTooltip()?.getContent() as HTMLElement).textContent).toBe('NM ĐMT Long An 2');
    expect(document.querySelector('.dtsolar-map-pin svg')).toBeTruthy();
  });

  it('follows a controlled position change', () => {
    const { rerender } = render(<MapView marker={pos} />);
    rerender(<MapView marker={{ ...pos, lat: 10.7, lng: 106.3 }} />);
    expect(markers).toHaveLength(1);
    expect(markers[0].getLatLng()).toMatchObject({ lat: 10.7, lng: 106.3 });
  });

  it('emits lat/lng on click and drag when draggable, not otherwise', () => {
    const onChange = vi.fn();
    const { rerender } = render(<MapView marker={pos} onChange={onChange} />);
    act(() => void maps[0].fire('click', { latlng: L.latLng(11, 107) }));
    expect(onChange).not.toHaveBeenCalled();

    rerender(<MapView marker={pos} draggable />);
    act(() => void maps[0].fire('click', { latlng: L.latLng(11, 107) }));
    expect(onChange).not.toHaveBeenCalled();
    expect(markers[0].dragging?.enabled()).toBe(false);

    rerender(<MapView marker={pos} draggable onChange={onChange} />);
    expect(markers[0].dragging?.enabled()).toBe(true);
    act(() => void maps[0].fire('click', { latlng: L.latLng(11, 107) }));
    expect(onChange).toHaveBeenLastCalledWith({ lat: 11, lng: 107 });

    markers[0].setLatLng([10.9, 106.9]);
    act(() => void markers[0].fire('dragend'));
    expect(onChange).toHaveBeenLastCalledWith({ lat: 10.9, lng: 106.9 });
    // Rejected drag: the controlled position wins.
    expect(markers[0].getLatLng()).toMatchObject({ lat: 10.65, lng: 106.2 });
  });

  it('renders a label with markup literally', () => {
    const evil = '<img src=x onerror=alert(1)>';
    render(<MapView marker={{ ...pos, label: evil }} />);
    const tip = document.querySelector('.dtsolar-map-label') as HTMLElement;
    expect(tip.querySelector('img')).toBeNull();
    expect(tip.textContent).toBe(evil);
  });

  it('survives StrictMode remount and disposes on unmount', () => {
    const { unmount } = render(<StrictMode><MapView marker={pos} /></StrictMode>);
    expect(document.querySelectorAll('.dtsolar-map-pin')).toHaveLength(1);
    const spies = maps.map((m) => vi.spyOn(m, 'remove'));
    unmount();
    expect(spies.some((s) => s.mock.calls.length > 0)).toBe(true);
    expect(document.querySelector('.leaflet-container')).toBeNull();
  });

  it('renders with no callbacks and no marker', () => {
    render(<MapView />);
    expect(markers).toHaveLength(0);
    expect(screen.getByTestId('map-canvas')).toBeTruthy();
  });

  it('toggles fullscreen', () => {
    render(<MapView marker={pos} />);
    document.body.style.overflow = 'auto';
    const btn = screen.getByRole('button', { name: 'Toàn màn hình' });
    btn.focus();
    fireEvent.click(btn);
    const dlg = screen.getByRole('dialog');
    expect(dlg.className).toContain('fixed');
    expect(dlg.className).not.toContain('relative');
    expect(document.body.style.overflow).toBe('hidden');
    expect(dlg.contains(document.activeElement)).toBe(true);
    // Tab from the last control wraps inside.
    const ctrls = dlg.querySelectorAll('button');
    (ctrls[ctrls.length - 1] as HTMLElement).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(dlg.contains(document.activeElement)).toBe(true);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Toàn màn hình' }).closest('.dtsolar-map > div')!.className).toContain('relative');
    expect(document.body.style.overflow).toBe('auto');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Toàn màn hình' }));
  });

  it('loads through the client-only dynamic wrapper', async () => {
    render(<DynamicMap marker={pos} address="Địa chỉ" />);
    expect(await screen.findByRole('button', { name: 'Phóng to' })).toBeTruthy();
  });

  it('Escape in fullscreen inside a Modal exits fullscreen only', () => {
    const onClose = vi.fn();
    render(
      <Modal open onClose={onClose} title="Vị trí">
        <MapView marker={pos} />
      </Modal>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Toàn màn hình' }));
    const dlg = screen.getByRole('dialog', { name: 'Bản đồ toàn màn hình' });
    const focused = document.activeElement as HTMLElement;
    expect(dlg.contains(focused)).toBe(true);
    fireEvent.keyDown(focused, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Bản đồ toàn màn hình' })).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(0);
    // A second Escape (no fullscreen) now reaches the Modal.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('arrow keys on the focused canvas pan the map', () => {
    render(<MapView marker={pos} />);
    const spy = vi.spyOn(maps[0], 'panBy');
    const canvas = screen.getByTestId('map-canvas');
    canvas.focus();
    expect(document.activeElement).toBe(canvas);
    fireEvent.keyDown(canvas, { keyCode: 39, key: 'ArrowRight' });
    expect(spy).toHaveBeenCalled();
  });
});
