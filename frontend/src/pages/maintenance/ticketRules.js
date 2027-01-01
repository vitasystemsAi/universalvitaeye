/** Words and allowed steps for a ticket. The server checks the same rules again. */
export const STAGE_LABELS = {
  new: 'New', assigned: 'Given to staff', working: 'Work started', check: 'Done, needs a check', done: 'Finished', dropped: 'Not done',
};
export const STAGE_COLORS = { new: 'error', assigned: 'info', working: 'warning', check: 'secondary', done: 'success', dropped: 'default' };

export const STAGE_FILTERS = [
  ['open', 'All open'], ['new', 'New'], ['assigned', 'Given to staff'], ['working', 'Work started'],
  ['check', 'Needs a check'], ['overdue', 'Late'], ['done', 'Finished'], ['dropped', 'Not done'], ['all', 'Everything'],
];

/** Where a ticket lands after a step, so the list can show it before the server answers. */
export const stageAfter = (status) => ({
  in_progress: 'working', resolved: 'check', completed: 'done', closed: 'done', rejected: 'dropped', cancelled: 'dropped',
}[status]);

const isOpen = (stage) => ['new', 'assigned', 'working'].includes(stage);

/** Buttons for one ticket: { status, label, note } where note asks for words first. */
export const stepsFor = (ticket, canManage) => {
  const { stage, kind } = ticket;
  if (ticket.read_only) return [];
  const issue = kind === 'issue';
  const steps = [];
  if (stage === 'new' || stage === 'assigned') steps.push({ status: 'in_progress', label: 'Start work' });
  if (isOpen(stage)) steps.push({ status: issue ? 'resolved' : 'completed', label: 'Mark done', color: 'success', note: issue ? 'What was done (optional)' : null, cost: !issue && canManage });
  if (!canManage) return steps;
  if (stage === 'check') {
    steps.push({ status: 'closed', label: 'Checked, it is fixed', color: 'success' });
    steps.push({ status: 'in_progress', label: 'Not fixed', color: 'warning', note: 'What is still wrong (optional)' });
  }
  if (isOpen(stage)) {
    steps.push(issue
      ? { status: 'rejected', label: 'Reject', color: 'error', note: 'Reason (the tenant will see it)', needsNote: true }
      : { status: 'cancelled', label: 'Cancel job', color: 'error' });
  }
  if (['done', 'dropped'].includes(stage) && !(stage === 'done' && Number(ticket.cost) > 0)) {
    steps.push({ status: 'in_progress', label: 'Open again' });
  }
  return steps;
};
