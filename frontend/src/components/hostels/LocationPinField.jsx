/**
 * Owner pin for a branch. Seekers see this point on the public map.
 */
import { useEffect, useRef, useState } from 'react';
import { Box, Button, Typography, alpha } from '@mui/material';
import { useSnackbar } from 'notistack';
import api, { extractData, getErrorMessage } from '../../services/api';
import { brand } from '../../styles/theme';

const pinCss = `width:22px;height:22px;box-sizing:border-box;border-radius:50%;cursor:grab;background:${brand.teal};border:3px solid ${brand.navyDark};box-shadow:0 1px 4px rgba(11,29,58,.4)`;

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
  const [locating, setLocating] = useState(false);
  const [ready, setReady] = useState(false);
  const [mapFailed, setMapFailed] = useState(false);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const hasPin = latitude !== '' && longitude !== ''
    && Number.isFinite(Number(latitude)) && Number.isFinite(Number(longitude));

  useEffect(() => {
    let cancelled = false;
    let map;
    const fail = () => {
      if (!cancelled) setMapFailed(true);
    };
    const boot = async () => {
      try {
        const { createMap, Marker } = await import('../../utils/vectorMap');
        if (cancelled || !mapNode.current) return;
        map = createMap({
          container: mapNode.current,
          center: hasPin ? [Number(longitude), Number(latitude)] : [78.4867, 17.385],
          zoom: hasPin ? 16 : 12,
          flat: true,
          onLoad: () => { if (!cancelled) setMapFailed(false); },
          onError: fail,
        });
        let marker = null;
        const report = ({ lat, lng }) => onChangeRef.current(Number(lat.toFixed(6)), Number(lng.toFixed(6)));
        const place = (lat, lng) => {
          if (marker) {
            marker.setLngLat([lng, lat]);
            return;
          }
          const element = document.createElement('div');
          element.style.cssText = pinCss;
          element.setAttribute('aria-label', 'PG location pin');
          // A press on the pin is not a click on the map under it.
          element.addEventListener('click', (event) => event.stopPropagation());
          marker = new Marker({ element, draggable: true }).setLngLat([lng, lat]).addTo(map);
          marker.on('dragend', () => report(marker.getLngLat()));
        };
        map.on('click', (event) => {
          place(event.lngLat.lat, event.lngLat.lng);
          report(event.lngLat);
        });
        mapApi.current = { map, place };
        setReady(true);
      } catch {
        fail();
      }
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
    const { map, place } = mapApi.current;
    place(Number(latitude), Number(longitude));
    map.easeTo({ center: [Number(longitude), Number(latitude)], zoom: Math.max(map.getZoom(), 16) });
  }, [ready, latitude, longitude, hasPin]);

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      enqueueSnackbar('This browser cannot read the current location. Drag the pin instead.', { variant: 'warning' });
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        onChange(Number(position.coords.latitude.toFixed(6)), Number(position.coords.longitude.toFixed(6)));
        setLocating(false);
      },
      () => {
        enqueueSnackbar('Allow location access, or drag the pin to the PG door.', { variant: 'warning' });
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 },
    );
  };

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
      <Box sx={{ display: 'flex', flexDirection: { xs: 'column', md: 'row' }, justifyContent: 'space-between', alignItems: { xs: 'flex-start', md: 'center' }, gap: 1, mb: 1 }}>
        <Box>
          <Typography fontWeight={700} sx={{ color: brand.navy }}>PG location</Typography>
          <Typography variant="body2" color="text.secondary">
            Use current location to drop the pin at this PG. Drag it if the door is a few steps away.
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, flexShrink: { xs: 1, md: 0 } }}>
          <Button type="button" variant="contained" size="small" disabled={locating} onClick={useMyLocation}>
            {locating ? 'Locating…' : 'Use current location'}
          </Button>
          <Button type="button" variant="outlined" size="small" disabled={finding} onClick={findAddress}>
            {finding ? 'Finding…' : 'Find address'}
          </Button>
        </Box>
      </Box>
      {mapFailed && (
        <Typography variant="body2" role="alert" sx={{ mb: 1, color: '#9B1C1C', fontWeight: 600 }}>
          The map could not load. Use current location or Find address to set the pin.
        </Typography>
      )}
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
