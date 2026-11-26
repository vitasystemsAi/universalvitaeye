/**
 * Owner pin for a branch. Seekers see this point on the public map.
 */
import { useEffect, useRef, useState } from 'react';
import { Box, Button, Typography, alpha } from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { brand } from '../../styles/theme';

const pinHtml = `<div style="width:18px;height:18px;border-radius:50%;background:${brand.teal};border:2px solid ${brand.navyDark};box-shadow:0 1px 4px rgba(11,29,58,.4)"></div>`;

const LocationPinField = ({
  latitude,
  longitude,
  address,
  area,
  city,
  state,
  onChange,
}) => {
  const mapNode = useRef(null);
  const mapApi = useRef(null);
  const { enqueueSnackbar } = useSnackbar();
  const [finding, setFinding] = useState(false);
  const [ready, setReady] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hasPin = latitude !== '' && longitude !== ''
    && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));

  useEffect(() => {
    let cancelled = false;
    let map;
    const boot = async () => {
      const leaflet = await import('leaflet');
      await import('leaflet/dist/leaflet.css');
      const L = leaflet.default || leaflet;
      if (cancelled || !mapNode.current) return;
      const start = hasPin
        ? [Number(latitude), Number(longitude)]
        : [17.385, 78.4867];
      map = L.map(mapNode.current).setView(start, hasPin ? 16 : 12);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap',
      }).addTo(map);
      const place = (lat, lng, zoom) => {
        if (!mapApi.current.marker) {
          mapApi.current.marker = L.marker([lat, lng], {
            draggable: true,
            icon: L.divIcon({ html: pinHtml, className: '', iconSize: [18, 18], iconAnchor: [9, 9] }),
          }).addTo(map);
          mapApi.current.marker.on('dragend', () => {
            const point = mapApi.current.marker.getLatLng();
            onChangeRef.current(Number(point.lat.toFixed(6)), Number(point.lng.toFixed(6)));
          });
        } else {
          mapApi.current.marker.setLatLng([lat, lng]);
        }
        if (zoom) map.setView([lat, lng], zoom);
      };
      map.on('click', (event) => {
        place(event.latlng.lat, event.latlng.lng, 16);
        onChangeRef.current(Number(event.latlng.lat.toFixed(6)), Number(event.latlng.lng.toFixed(6)));
      });
      mapApi.current = { map, place, marker: null };
      if (hasPin) place(Number(latitude), Number(longitude));
      if (!cancelled) setReady(true);
    };
    boot();
    return () => {
      cancelled = true;
      if (map) map.remove();
      mapApi.current = null;
    };
  }, []);

  useEffect(() => {
    if (!ready || !mapApi.current?.place || !hasPin) return;
    mapApi.current.place(Number(latitude), Number(longitude), 16);
  }, [ready, latitude, longitude, hasPin]);

  const findAddress = async () => {
    setFinding(true);
    try {
      const { data } = await api.get('/hostels/locate', {
        params: { address, area, city, state },
      });
      const point = extractData(data);
      if (!point?.latitude) {
        enqueueSnackbar('No place matched that address. Drop the pin on the map.', { variant: 'warning' });
        return;
      }
      onChange(Number(point.latitude), Number(point.longitude));
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setFinding(false);
    }
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 1 }}>
        <Box>
          <Typography fontWeight={700} sx={{ color: brand.navy }}>PG location</Typography>
          <Typography variant="body2" color="text.secondary">
            {hasPin
              ? 'Seekers see this pin when they open the map. Drag it if the door is nearby.'
              : 'Click the map to drop the pin. Seekers see this point on the map.'}
          </Typography>
        </Box>
        <Button variant="outlined" size="small" disabled={finding} onClick={findAddress} sx={{ flexShrink: 0 }}>
          {finding ? 'Finding…' : 'Find address'}
        </Button>
      </Box>
      <Box
        ref={mapNode}
        sx={{
          height: 320,
          borderRadius: 2,
          overflow: 'hidden',
          border: `1px solid ${alpha(brand.navy, 0.12)}`,
        }}
      />
    </Box>
  );
};

export default LocationPinField;
