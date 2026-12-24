/** Active hostels are on the public site. Pending, rejected, and on-hold stay off it. */
export const seekerListingState = (row) => {
  if (row?.status === 'pending_approval') {
    return {
      key: 'inactive',
      label: 'Waiting for approval',
      hint: 'Approve this branch. It stays off search until it is Active.',
    };
  }
  const planStatus = String(row?.plan_status || 'comp').toLowerCase();
  if (row?.status !== 'active' || planStatus === 'lapsed' || planStatus === 'pending') {
    return {
      key: 'inactive',
      label: 'Not listed',
      hint: 'Set the hostel to Active. A lapsed plan stays off search.',
    };
  }
  const plan = String(row?.plan || 'regular').toLowerCase();
  const marketplace = (plan === 'silver' || plan === 'gold') && planStatus !== 'lapsed';
  if (!marketplace) {
    return {
      key: 'inactive',
      label: 'Not listed',
      hint: 'Assign Silver or Gold before seekers can find this PG.',
    };
  }
  if (row?.listing_published === false || row?.listing_published === 0) {
    return {
      key: 'draft',
      label: 'Hidden / Draft',
      hint: 'Listing is hidden from seekers. Complete the checklist and publish.',
    };
  }
  return {
    key: 'live',
    label: 'Live for seekers',
    hint: 'This hostel is on the public site and can take a booking request.',
  };
};
