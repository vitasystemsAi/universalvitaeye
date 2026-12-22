import { getMediaUrl } from './constants';

export const DEMO_BASE = '/images/demo';

/** Stand-in photographs used until a PG uploads its own. Credits live in the public footer. */
const STAND_IN = {
  exterior: ['exterior-1.jpg'],
  interior: ['room-1.jpg', 'room-3.jpg'],
  room: ['room-1.jpg', 'room-2.jpg', 'room-3.jpg', 'room-4.jpg'],
  floor: ['room-1.jpg', 'room-4.jpg'],
  panorama: ['room-3.jpg'],
};

export const DEMO_PACK = {
  exterior: [{ file: 'exterior-1.jpg', caption: 'Building' }],
  interior: [
    { file: 'room-1.jpg', caption: 'Shared room' },
    { file: 'room-3.jpg', caption: 'Double room' },
  ],
  room: [
    { file: 'room-1.jpg', caption: 'Shared room' },
    { file: 'room-2.jpg', caption: 'Single room' },
    { file: 'room-3.jpg', caption: 'Double room' },
    { file: 'room-4.jpg', caption: 'Dormitory' },
  ],
  floor: [
    { file: 'room-1.jpg', caption: 'Shared room' },
    { file: 'room-4.jpg', caption: 'Dormitory' },
  ],
  panorama: [{ file: 'room-3.jpg', caption: 'Double room' }],
};

export const demoFileUrl = (file) => `${DEMO_BASE}/${file}`;

export const demoImage = (kind = 'exterior', seed = 0) => {
  const list = STAND_IN[kind]?.length ? STAND_IN[kind] : STAND_IN.exterior;
  const index = Math.abs(Number(seed) || 0) % list.length;
  return demoFileUrl(list[index]);
};

export const useStandIn = (event, kind = 'exterior', seed = 0) => {
  const img = event.currentTarget;
  if (img.dataset.fallback === '1') return;
  img.dataset.fallback = '1';
  img.src = demoImage(kind, seed);
};

export const listingCoverSrc = (item) => (
  getMediaUrl(item?.cover_thumb_url || item?.cover_url || item?.logo)
  || demoImage('exterior', item?.id || item?.code)
);

export const hostelLogoSrc = (hostel) => (
  getMediaUrl(hostel?.logo) || demoImage('exterior', hostel?.id)
);

export const personPhotoSrc = (photo) => getMediaUrl(photo) || '';

export const fetchDemoFile = async (file) => {
  const res = await fetch(demoFileUrl(file));
  if (!res.ok) throw new Error(`Could not load sample ${file}`);
  const blob = await res.blob();
  const type = blob.type || 'image/jpeg';
  return new File([blob], file, { type, lastModified: Date.now() });
};
