const ROOM_TOKEN = /^(?:G[1-9]\d*|\d{3,4})$/i;

export const cleanTenantName = (fullName, roomNumber) => {
  let name = String(fullName || '').replace(/\s+/g, ' ').trim();
  if (!name) return '';
  const room = String(roomNumber || '').trim();
  if (room) {
    const suffix = new RegExp(`\\s+${room.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
    name = name.replace(suffix, '').trim();
  }
  const parts = name.split(' ');
  if (parts.length > 1 && ROOM_TOKEN.test(parts[parts.length - 1])) {
    parts.pop();
    name = parts.join(' ').trim();
  }
  return name;
};

export const displayTenantName = (fullName, roomNumber) => {
  const clean = cleanTenantName(fullName, roomNumber) || 'Resident';
  const room = String(roomNumber || '').trim();
  return room ? `${clean} ${room}` : clean;
};

export const tenantDisplayName = (row) => displayTenantName(
  row?.full_name || `${row?.user?.first_name || ''} ${row?.user?.last_name || ''}`.trim(),
  row?.room?.room_number,
);
