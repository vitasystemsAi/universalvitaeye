import { useEffect, useState } from 'react';
import { useSnackbar } from 'notistack';
import api, { extractPaginated, getErrorMessage } from '../../services/api';
import { displayEmail } from '../../utils/constants';
import RoomBlueprintDialog from './RoomBlueprintDialog';

const ChangeBedDialog = ({ tenant, open, onClose, onDone }) => {
  const { enqueueSnackbar } = useSnackbar();
  const [rooms, setRooms] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !tenant?.hostel_id) return undefined;
    let active = true;
    api.get('/rooms', { params: { hostelId: tenant.hostel_id, limit: 200 } })
      .then(({ data }) => {
        if (active) setRooms(extractPaginated(data).data || []);
      })
      .catch((err) => enqueueSnackbar(getErrorMessage(err), { variant: 'error' }));
    return () => { active = false; };
  }, [open, tenant, enqueueSnackbar]);

  const confirm = async (room, bed) => {
    if (!tenant || saving) return;
    if (Number(bed.id) === Number(tenant.bed_id)) {
      onClose();
      return;
    }
    setSaving(true);
    try {
      await api.put(`/tenants/${tenant.id}`, {
        full_name: tenant.full_name || `${tenant.user?.first_name || ''} ${tenant.user?.last_name || ''}`.trim(),
        phone: tenant.user?.phone || '',
        email: displayEmail(tenant.user?.email) || tenant.user?.email || '',
        hostel_id: tenant.hostel_id,
        room_id: room.id,
        bed_id: bed.id,
      }, { params: { hostelId: tenant.hostel_id, source: tenant.source || 'branch' } });
      enqueueSnackbar(`Moved to room ${room.room_number}, bed ${bed.bed_number}`, { variant: 'success' });
      onDone?.();
      onClose();
    } catch (err) {
      enqueueSnackbar(getErrorMessage(err), { variant: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <RoomBlueprintDialog
      open={open}
      onClose={onClose}
      rooms={rooms}
      roomTypeLabel={tenant?.hostel?.name || 'this PG'}
      hostelName={tenant?.hostel?.name}
      selectedBedId={tenant?.bed_id}
      allowBedId={tenant?.bed_id}
      onConfirm={confirm}
    />
  );
};

export default ChangeBedDialog;
