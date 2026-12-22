const KEY = 'vitastay_legal_choice';

export const readLegalChoice = () => {
  try {
    const value = localStorage.getItem(KEY);
    return value === 'accepted' || value === 'rejected' ? value : null;
  } catch {
    return null;
  }
};

export const saveLegalChoice = (value) => {
  localStorage.setItem(KEY, value);
  window.dispatchEvent(new Event('vitastay-legal'));
};

export const openLegalChoice = () => {
  window.dispatchEvent(new Event('vitastay-legal-open'));
};
