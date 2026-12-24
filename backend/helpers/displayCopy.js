const leftoverQa = (value) => {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return false;
  if (text === 'finished the testing') return true;
  if (/^test(\s+test)*$/.test(text)) return true;
  if (text.includes('make test')) return true;
  return false;
};

const visibleNote = (notes) => {
  const text = String(notes || '').trim();
  if (!text || leftoverQa(text)) return null;
  return text;
};

const visibleOverrideReason = (reason) => {
  const text = String(reason || '').trim();
  if (!text || leftoverQa(text)) return null;
  return text;
};

module.exports = {
  leftoverQa,
  visibleNote,
  visibleOverrideReason,
};
