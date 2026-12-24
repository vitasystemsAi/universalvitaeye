import { useEffect, useRef, useState } from 'react';
import api, { extractData } from '../services/api';

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli',
  'Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
];

export const useIndiaPlaces = ({ watch, setValue, getValues }) => {
  const state = watch('state');
  const city = watch('city');
  const [cities, setCities] = useState([]);
  const [areas, setAreas] = useState([]);
  const [loadingCities, setLoadingCities] = useState(false);
  const citiesRef = useRef([]);
  citiesRef.current = cities;

  useEffect(() => {
    if (!state) {
      setCities([]);
      return undefined;
    }
    let cancelled = false;
    setLoadingCities(true);
    api.get('/hostels/places/cities', { params: { state } })
      .then(({ data }) => {
        if (!cancelled) setCities(extractData(data) || []);
      })
      .catch(() => {
        if (!cancelled) setCities([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingCities(false);
      });
    return () => { cancelled = true; };
  }, [state]);

  const onPincodeBlur = async (event) => {
    const pin = String(event.target.value || '').trim();
    if (!/^\d{6}$/.test(pin)) return;
    try {
      const { data } = await api.get(`/hostels/places/pincode/${pin}`);
      const place = extractData(data);
      if (!place) return;
      const current = getValues();
      const offices = Array.isArray(place.areas) ? place.areas : [];
      setAreas(offices);
      const knownCity = citiesRef.current.some((item) => item.toLowerCase() === String(current.city || '').trim().toLowerCase());
      if (!String(current.state || '').trim() && place.state) {
        setValue('state', place.state, { shouldDirty: true, shouldValidate: true });
      }
      if ((!String(current.city || '').trim() || !knownCity) && place.city) {
        setValue('city', place.city, { shouldDirty: true, shouldValidate: true });
      }
      if (offices.length) {
        const currentArea = String(current.area || '').trim();
        const areaIsOfficial = offices.some((office) => office.toLowerCase() === currentArea.toLowerCase());
        if (!areaIsOfficial) {
          const address = String(current.address || '').toLowerCase();
          const named = offices.find((office) => address.includes(office.toLowerCase()));
          const chosen = named || (offices.length === 1 ? offices[0] : '');
          if (chosen) setValue('area', chosen, { shouldDirty: true, shouldValidate: true });
        }
      }
    } catch {
      // A typed area, city, or state stays as the user left it.
    }
  };

  const cityOptions = city && !cities.includes(city) ? [city, ...cities] : cities;
  return { cities: cityOptions, areas, loadingCities, onPincodeBlur };
};
