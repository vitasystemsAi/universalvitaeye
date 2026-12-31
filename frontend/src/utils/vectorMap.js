/**
 * MapLibre setup shared by the public map and the owner pin.
 * OpenStreetMap data, vector tiles. Import this lazily: the library is large.
 * MapLibre takes [longitude, latitude], the reverse of most of our code.
 */
import {
  AttributionControl, Map, Marker, NavigationControl, setWorkerUrl,
} from 'maplibre-gl';
// ?url copies the file as is. Vite's worker build minifies it again and breaks it.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import 'maplibre-gl/dist/maplibre-gl.css';
import { mapStyleUrl } from './mapConfig';

setWorkerUrl(workerUrl);

export const MAX_ZOOM = 19;

/** onError runs only when the map cannot start, not for a single missing tile. */
export const createMap = ({ container, center, zoom, onLoad, onError, flat = false }) => {
  const map = new Map({
    container,
    style: mapStyleUrl(),
    center,
    zoom,
    maxZoom: MAX_ZOOM,
    attributionControl: false,
    dragRotate: !flat,
    pitchWithRotate: !flat,
    touchPitch: !flat,
  });
  if (flat) {
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
  }
  map.addControl(new AttributionControl({ compact: true }), 'top-left');
  map.addControl(new NavigationControl({ showCompass: !flat, visualizePitch: !flat }), 'top-right');

  let started = false;
  map.once('style.load', () => {
    started = true;
    onLoad?.(map);
  });
  map.on('error', (event) => {
    if (!started) onError?.(event.error);
  });
  return map;
};

export { Marker };
