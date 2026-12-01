const round2 = (n) => Math.round((Number(n) || 0) * 100) / 100;

/** Allocates each payment row to rent or deposit based on `allocate_to` ('deposit' | 'rent' | 'auto'). */
const splitRegistrationCash = (payments, rentAmount, depositAmount) => {
  let rentLeft = round2(rentAmount);
  let depositLeft = round2(depositAmount);
  const rows = [];
  for (const payment of payments) {
    let left = round2(payment.amount);
    if (payment.allocate_to === 'deposit') {
      const depositPart = Math.min(left, Math.max(0, depositLeft));
      depositLeft = round2(depositLeft - depositPart);
      left = round2(left - depositPart);
      const rentPart = Math.min(left, Math.max(0, rentLeft));
      rentLeft = round2(rentLeft - rentPart);
      if (depositPart > 0) rows.push({ ...payment, amount: depositPart, category: 'deposit' });
      if (rentPart > 0) rows.push({ ...payment, amount: rentPart, category: 'rent' });
    } else {
      const rentPart = Math.min(left, Math.max(0, rentLeft));
      rentLeft = round2(rentLeft - rentPart);
      left = round2(left - rentPart);
      const depositPart = Math.min(left, Math.max(0, depositLeft));
      depositLeft = round2(depositLeft - depositPart);
      if (rentPart > 0) rows.push({ ...payment, amount: rentPart, category: 'rent' });
      if (depositPart > 0) rows.push({ ...payment, amount: depositPart, category: 'deposit' });
    }
  }
  return rows;
};

module.exports = { splitRegistrationCash };
