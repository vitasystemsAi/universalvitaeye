/**
 * Map of published PGs.
 * MapLibre draws OpenStreetMap data, unless a Google Maps key is set. Pins use
 * the hostel coordinate, or the area when the building coordinate is not on
 * file. PGs that share one area point stay clustered and open as a list.
 */
import { useEffect, useRef, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Box, Button, Typography, alpha } from '@mui/material';
import { setOptions, importLibrary } from '@googlemaps/js-api-loader';
import { MarkerClusterer } from '@googlemaps/markerclusterer';
import { brand } from '../../styles/theme';
import { formatCurrency } from '../../utils/constants';
import { listingCoverSrc, demoImage } from '../../utils/demoImages';
import { googleMapsKey } from '../../utils/mapConfig';

const INDIA_CENTER = { lat: 17.385, lng: 78.4867 };

const SOURCE_ID = 'pgs';

const hasPoint = (pin) => Number.isFinite(pin.latitude) && Number.isFinite(pin.longitude);

const rentLabel = (pin) => (pin.monthly_rent != null ? formatCurrency(pin.monthly_rent) : 'View PG');

const markerButton = (text, label, css, onClick) => {
  const element = document.createElement('button');
  element.type = 'button';
  element.textContent = text;
  element.title = label;
  element.setAttribute('aria-label', label);
  element.style.cssText = `font:700 13px/1 inherit;font-family:inherit;cursor:pointer;box-shadow:0 2px 6px rgba(11,29,58,.35);${css}`;
  element.addEventListener('click', (event) => {
    event.stopPropagation();
    onClick();
  });
  return element;
};

const pinElement = (pin, onClick) => markerButton(
  rentLabel(pin),
  `${pin.name}, ${rentLabel(pin)}${pin.approx ? ', area pin' : ''}`,
  `padding:7px 10px;border-radius:999px;background:#fff;color:${brand.navyDark};border:2px ${pin.approx ? 'dashed' : 'solid'} ${brand.navyDark};`,
  onClick,
);

const clusterElement = (count, onClick) => {
  const size = count < 10 ? 38 : count < 50 ? 46 : 54;
  return markerButton(
    String(count),
    `${count} PGs here`,
    `width:${size}px;height:${size}px;padding:0;border-radius:50%;background:${brand.navyDark};color:#fff;border:3px solid ${brand.teal};`,
    onClick,
  );
};

const SearchMapView = ({ pins = [], loading }) => {
  const mapRef = useRef(null);
  const mapObj = useRef(null);
  const clustererRef = useRef(null);
  const markersRef = useRef([]);
  const [vector, setVector] = useState(null);
  const [group, setGroup] = useState([]);
  const [active, setActive] = useState(null);
  const [mapError, setMapError] = useState('');
  const useGoogle = Boolean(googleMapsKey());

  useEffect(() => {
    if (!useGoogle) return undefined;
    let cancelled = false;
    const key = googleMapsKey();
    if (!key || !mapRef.current) return undefined;

    const boot = async () => {
      try {
        setOptions({ key, v: 'weekly' });
        const mapsLib = await importLibrary('maps');
        const { LatLngBounds } = await importLibrary('core');
        if (cancelled || !mapRef.current) return;

        if (!mapObj.current) {
          mapObj.current = new mapsLib.Map(mapRef.current, {
            center: INDIA_CENTER,
            zoom: 11,
            streetViewControl: false,
            mapTypeControl: false,
            fullscreenControl: true,
          });
        }

        const map = mapObj.current;
        markersRef.current.forEach((marker) => marker.setMap(null));
        markersRef.current = [];
        if (clustererRef.current) {
          clustererRef.current.clearMarkers();
          clustererRef.current.setMap(null);
          clustererRef.current = null;
        }

        const bounds = new LatLngBounds();
        const markers = pins.map((pin) => {
          const position = { lat: pin.latitude, lng: pin.longitude };
          bounds.extend(position);
          const marker = new google.maps.Marker({
            position,
            title: pin.name,
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 8,
              fillColor: brand.teal,
              fillOpacity: 1,
              strokeColor: '#ffffff',
              strokeWeight: 2,
            },
          });
          marker.addListener('click', () => setActive(pin));
          return marker;
        });
        markersRef.current = markers;

        if (markers.length) {
          clustererRef.current = new MarkerClusterer({ map, markers });
          if (markers.length === 1) {
            map.setCenter(bounds.getCenter());
            map.setZoom(14);
          } else {
            map.fitBounds(bounds, 48);
          }
        }
        if (!cancelled) setMapError('');
      } catch (err) {
        if (!cancelled) setMapError(err?.message || 'Could not load Google Maps');
      }
    };

    boot();
    return () => { cancelled = true; };
  }, [pins, useGoogle]);

  useEffect(() => {
    if (useGoogle) return undefined;
    let cancelled = false;
    let map;
    const fail = () => {
      if (!cancelled) setMapError('Could not load the map. Switch to the list to see these PGs.');
    };
    const boot = async () => {
      try {
        const { createMap, Marker, MAX_ZOOM } = await import('../../utils/vectorMap');
        if (cancelled || !mapRef.current) return;
        map = createMap({
          container: mapRef.current,
          center: [INDIA_CENTER.lng, INDIA_CENTER.lat],
          zoom: 11,
          onLoad: () => {
            if (cancelled) return;
            map.addSource(SOURCE_ID, {
              type: 'geojson',
              data: { type: 'FeatureCollection', features: [] },
              cluster: true,
              clusterRadius: 55,
              // Past the map's own limit, so PGs on one point never stack unseen.
              clusterMaxZoom: MAX_ZOOM + 1,
              maxzoom: MAX_ZOOM + 2,
            });
            // Tiles load only for a source that a layer uses. The markers are HTML.
            map.addLayer({
              id: SOURCE_ID, type: 'circle', source: SOURCE_ID, paint: { 'circle-radius': 1, 'circle-opacity': 0 },
            });
            setMapError('');
            setVector({ map, Marker, MAX_ZOOM });
          },
          onError: fail,
        });
      } catch {
        fail();
      }
    };
    boot();
    return () => {
      cancelled = true;
      setVector(null);
      if (map) map.remove();
    };
  }, [useGoogle]);

  useEffect(() => {
    if (!vector) return undefined;
    const { map, Marker, MAX_ZOOM } = vector;
    const source = map.getSource(SOURCE_ID);
    const placed = pins.filter(hasPoint);
    let stopped = false;
    let shown = new Map();

    const openCluster = async (clusterId, count, center) => {
      try {
        const zoom = await source.getClusterExpansionZoom(clusterId);
        if (stopped) return;
        if (zoom <= MAX_ZOOM) {
          map.easeTo({ center, zoom });
          return;
        }
        const leaves = await source.getClusterLeaves(clusterId, count, 0);
        if (stopped) return;
        setActive(null);
        setGroup(leaves.map((leaf) => placed[leaf.properties.index]));
      } catch {
        // The filters changed while this cluster was opening.
      }
    };

    const draw = () => {
      if (!map.isSourceLoaded(SOURCE_ID)) return;
      const next = new Map();
      map.querySourceFeatures(SOURCE_ID).forEach((feature) => {
        const { cluster, cluster_id: clusterId, point_count: count, index } = feature.properties;
        const key = cluster ? `cluster-${clusterId}` : `pin-${index}`;
        if (next.has(key)) return;
        let marker = shown.get(key);
        if (!marker) {
          const point = cluster
            ? feature.geometry.coordinates
            : [placed[index].longitude, placed[index].latitude];
          const element = cluster
            ? clusterElement(count, () => openCluster(clusterId, count, point))
            : pinElement(placed[index], () => { setGroup([]); setActive(placed[index]); });
          marker = new Marker({ element }).setLngLat(point).addTo(map);
        }
        next.set(key, marker);
      });
      shown.forEach((marker, key) => { if (!next.has(key)) marker.remove(); });
      shown = next;
    };

    setActive(null);
    setGroup([]);
    source.setData({
      type: 'FeatureCollection',
      features: placed.map((pin, index) => ({
        type: 'Feature',
        properties: { index },
        geometry: { type: 'Point', coordinates: [pin.longitude, pin.latitude] },
      })),
    });
    map.on('render', draw);

    if (placed.length === 1) {
      map.jumpTo({ center: [placed[0].longitude, placed[0].latitude], zoom: 14 });
    } else if (placed.length > 1) {
      const lngs = placed.map((pin) => pin.longitude);
      const lats = placed.map((pin) => pin.latitude);
      map.fitBounds(
        [[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]],
        { padding: 64, maxZoom: 15, animate: false },
      );
    }

    return () => {
      stopped = true;
      map.off('render', draw);
      shown.forEach((marker) => marker.remove());
    };
  }, [pins, vector]);

  const cover = active ? listingCoverSrc(active) : null;

  return (
    <Box sx={{ position: 'relative', borderRadius: 2.5, overflow: 'hidden', border: `1px solid ${alpha(brand.navy, 0.1)}` }}>
      {mapError && (
        <Box sx={{ p: 2, bgcolor: alpha('#D32F2F', 0.08), color: '#9B1C1C', fontWeight: 600 }}>
          {mapError}
        </Box>
      )}
      <Box
        ref={mapRef}
        sx={{
          width: '100%',
          height: { xs: 420, md: 560 },
          bgcolor: alpha(brand.navy, 0.06),
        }}
      />
      {loading && (
        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', bgcolor: alpha('#fff', 0.5) }}>
          <Typography fontWeight={700} sx={{ color: brand.navy }}>Loading map…</Typography>
        </Box>
      )}
      {!loading && !pins.length && !mapError && (
        <Box sx={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', pointerEvents: 'none' }}>
          <Box sx={{ bgcolor: '#fff', px: 2, py: 1.25, borderRadius: 2, boxShadow: 2 }}>
            <Typography fontWeight={700} sx={{ color: brand.navy }}>No mapped PGs for these filters</Typography>
            <Typography variant="body2" color="text.secondary">
              Pins need latitude/longitude on the hostel. We do not guess coordinates.
            </Typography>
          </Box>
        </Box>
      )}
      {group.length > 0 && (
        <Box
          sx={{
            position: 'absolute',
            left: 12,
            bottom: 12,
            right: { xs: 12, sm: 'auto' },
            width: { sm: 300 },
            maxHeight: 320,
            overflowY: 'auto',
            p: 1.5,
            bgcolor: '#fff',
            borderRadius: 2,
            boxShadow: `0 12px 28px ${alpha(brand.navyDark, 0.22)}`,
            border: `1px solid ${alpha(brand.navy, 0.1)}`,
          }}
        >
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <Typography fontWeight={800} sx={{ color: brand.navy }}>{group.length} PGs at this point</Typography>
            <Button size="small" onClick={() => setGroup([])}>Close</Button>
          </Box>
          {group.map((pin) => (
            <Button
              key={pin.id}
              fullWidth
              onClick={() => { setGroup([]); setActive(pin); }}
              sx={{ justifyContent: 'space-between', textAlign: 'left', gap: 1 }}
            >
              <span>{pin.name}</span>
              <span>{rentLabel(pin)}</span>
            </Button>
          ))}
        </Box>
      )}
      {active && (
        <Box
          sx={{
            position: 'absolute',
            left: 12,
            bottom: 12,
            right: { xs: 12, sm: 'auto' },
            width: { sm: 300 },
            bgcolor: '#fff',
            borderRadius: 2,
            boxShadow: `0 12px 28px ${alpha(brand.navyDark, 0.22)}`,
            overflow: 'hidden',
            border: `1px solid ${alpha(brand.navy, 0.1)}`,
          }}
        >
          <Box
            component="img"
            src={cover}
            alt=""
            onError={(event) => { event.currentTarget.src = demoImage('exterior', active.id); }}
            sx={{ width: '100%', height: 120, objectFit: 'cover', display: 'block' }}
          />
          <Box sx={{ p: 1.5 }}>
            <Typography fontWeight={800} sx={{ color: brand.navy, lineHeight: 1.25 }}>{active.name}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 0.75 }}>
              {[active.area, active.city].filter(Boolean).join(', ') || 'PG & hostel'}
              {active.approx ? ' · area pin, not the building door' : ''}
            </Typography>
            <Typography fontWeight={700} sx={{ color: brand.navy, mb: 1 }}>
              {active.monthly_rent != null ? `From ${formatCurrency(active.monthly_rent)} / mo` : 'See listing'}
              {active.beds_available != null ? ` · ${active.beds_available} beds left` : ''}
            </Typography>
            <Box sx={{ display: 'flex', gap: 1 }}>
              <Button
                component={RouterLink}
                to={`/listings/${encodeURIComponent(active.code || active.id)}`}
                variant="contained"
                size="small"
                sx={{ fontWeight: 700 }}
              >
                View
              </Button>
              <Button size="small" onClick={() => setActive(null)}>Close</Button>
            </Box>
          </Box>
        </Box>
      )}
    </Box>
  );
};

export default SearchMapView;
