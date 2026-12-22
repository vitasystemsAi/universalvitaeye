/**
 * Put sample photos back where demo rows point, and unpublish uploads whose files are gone.
 * Safe to re-run.
 */
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { PropertyMedia, sequelize } = require('../models');
const media = require('../services/mediaStorage');
const { refreshListingProjection } = require('../services/listingProjection');
const { connectRds } = require('../services/rdsConnection');

const demoDir = path.resolve(__dirname, '../../frontend/public/images/demo');

const demoSource = (publicPath) => {
  const base = path.basename(publicPath).replace(/_thumb(?=\.[^.]+$)/, '');
  const names = [base.replace(/^demo-/, ''), base];
  return names
    .map((name) => path.join(demoDir, name))
    .find((src) => fs.existsSync(src)) || null;
};

const run = async () => {
  const rows = await PropertyMedia.findAll({ paranoid: false });
  const hostels = new Set();
  let restored = 0;
  let unpublished = 0;

  for (const row of rows) {
    if (row.deletedAt) continue;
    const fileAbs = media.absoluteFromPublic(row.file_path);
    if (!fileAbs) continue;

    if (!fs.existsSync(fileAbs)) {
      const src = demoSource(row.file_path);
      if (!src) {
        if (row.is_published) {
          await row.update({ is_published: false });
          hostels.add(row.hostel_id);
          unpublished += 1;
        }
        continue;
      }
      fs.mkdirSync(path.dirname(fileAbs), { recursive: true });
      fs.copyFileSync(src, fileAbs);
      restored += 1;
    }

    const isPano = row.category === 'panorama_360' || row.capture_kind === 'panorama_360';
    const thumbAbs = media.absoluteFromPublic(row.thumb_path);
    if (thumbAbs && fs.existsSync(thumbAbs)) continue;
    const thumb = isPano ? await media.writePanoPreview(fileAbs) : await media.writeThumbnail(fileAbs);
    if (thumb.thumbPath && thumb.thumbPath !== row.thumb_path) {
      await row.update({
        thumb_path: thumb.thumbPath,
        width: thumb.width || row.width,
        height: thumb.height || row.height,
      });
    }
    hostels.add(row.hostel_id);
  }

  for (const id of hostels) {
    await refreshListingProjection(id);
  }

  let rdsRestored = 0;
  const remote = await connectRds().catch(() => null);
  if (remote) {
    const projections = await remote.ListingProjection.findAll({
      attributes: ['cover_url', 'cover_thumb_url'],
    });
    const paths = new Set();
    projections.forEach((row) => {
      [row.cover_url, row.cover_thumb_url].forEach((pub) => {
        if (pub) paths.add(pub);
      });
    });
    for (const pub of paths) {
      const abs = media.absoluteFromPublic(pub);
      if (!abs || fs.existsSync(abs)) continue;
      const src = demoSource(pub);
      if (!src) continue;
      const originalAbs = abs.replace(/_thumb(?=\.[^.]+$)/, '');
      fs.mkdirSync(path.dirname(originalAbs), { recursive: true });
      if (!fs.existsSync(originalAbs)) fs.copyFileSync(src, originalAbs);
      await media.writeThumbnail(originalAbs);
      rdsRestored += 1;
    }
  }

  console.log(JSON.stringify({ restored, unpublished, rdsRestored, hostels: [...hostels] }));
};

run()
  .then(() => sequelize.close())
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
