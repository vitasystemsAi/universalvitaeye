const ROOM_TOKEN = /^(?:G[1-9]\d*|\d{3,4})$/i;

const cleanTenantName = (fullName, roomNumber) => {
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

const displayTenantName = (fullName, roomNumber) => {
  const clean = cleanTenantName(fullName, roomNumber) || 'Resident';
  const room = String(roomNumber || '').trim();
  return room ? `${clean} ${room}` : clean;
};

const stampDisplayName = (row) => {
  if (!row || typeof row !== 'object') return row;
  const roomNumber = row.room?.room_number || row.room_number || '';
  row.full_name = cleanTenantName(row.full_name, roomNumber) || row.full_name;
  row.display_name = displayTenantName(row.full_name, roomNumber);
  return row;
};

module.exports = {
  cleanTenantName,
  displayTenantName,
  stampDisplayName,
};
