const RATIO = 16 / 9;

/**
 * Splits the camera area into equal boxes that fill it completely: two cameras get half each.
 * The split chosen is the one that shows a whole 16:9 picture largest inside its box.
 */
export function splitEvenly(count: number, width: number, height: number, gap: number) {
  const n = Math.max(1, count);
  let best = { columns: 1, rows: n, picture: 0 };
  for (let columns = 1; columns <= n; columns += 1) {
    const rows = Math.ceil(n / columns);
    const picture = Math.min((width - gap * (columns - 1)) / columns, ((height - gap * (rows - 1)) / rows) * RATIO);
    if (picture > best.picture) best = { columns, rows, picture };
  }
  return { columns: best.columns, rows: best.rows };
}
