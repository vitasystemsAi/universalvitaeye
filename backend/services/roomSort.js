const { literal } = require('sequelize');

/** Letter prefix first (G1, G2, G10), then purely numeric room numbers. */
const naturalSql = (column) => ([
  [literal(`CASE WHEN ${column} REGEXP '^[0-9]' THEN 1 ELSE 0 END`), 'ASC'],
  [literal(`IFNULL(REGEXP_SUBSTR(${column}, '^[^0-9]*'), '')`), 'ASC'],
  [literal(`CAST(IFNULL(REGEXP_SUBSTR(${column}, '[0-9]+'), '0') AS UNSIGNED)`), 'ASC'],
  [literal(column), 'ASC'],
]);

const roomRank = (value) => {
  const text = String(value || '');
  const match = text.match(/^(\D*)(\d*)/);
  return [
    /^\d/.test(text) ? 1 : 0,
    (match?.[1] || '').toUpperCase(),
    Number(match?.[2] || 0),
    text.toUpperCase(),
  ];
};

const compareRoomNumbers = (left, right) => {
  const a = roomRank(left);
  const b = roomRank(right);
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] < b[i]) return -1;
    if (a[i] > b[i]) return 1;
  }
  return 0;
};

module.exports = { naturalSql, compareRoomNumbers };
