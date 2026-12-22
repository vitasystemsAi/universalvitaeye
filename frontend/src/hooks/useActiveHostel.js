import { useEffect, useState } from 'react';
import api, { extractPaginated } from '../services/api';

export const ACTIVE_HOSTEL_KEY = 'vitastay_active_hostel';

/** The one hostel the current screen is allowed to show. Shared across pages. */
export const useActiveHostel = () => {
  const [hostels, setHostels] = useState([]);
  const [hostelId, setHostelId] = useState(() => sessionStorage.getItem(ACTIVE_HOSTEL_KEY) || '');

  useEffect(() => {
    api.get('/hostels', { params: { limit: 100 } })
      .then(({ data }) => {
        const list = extractPaginated(data).data || [];
        setHostels(list);
        setHostelId((current) => {
          const stillValid = list.some((hostel) => String(hostel.id) === String(current));
          return stillValid ? String(current) : (list[0] ? String(list[0].id) : '');
        });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (hostelId) sessionStorage.setItem(ACTIVE_HOSTEL_KEY, String(hostelId));
  }, [hostelId]);

  const hostel = hostels.find((item) => String(item.id) === String(hostelId)) || null;
  return { hostels, hostelId, setHostelId, hostel };
};
