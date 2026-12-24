/**
 * Face vectors for Vita Eye. Production and development call Vita Eye's embed API.
 * Tests keep the local 16×16 RGB descriptor when VITA_EYE_URL is unset.
 */
const sharp = require('sharp');

const SIZE = 16;
const CHANNELS = 3;

const localEmbed = async (buffer) => {
  let pixels;
  try {
    pixels = await sharp(buffer)
      .rotate()
      .resize(SIZE, SIZE, { fit: 'cover' })
      .removeAlpha()
      .raw()
      .toBuffer();
  } catch {
    const err = new Error('Still must be a JPEG, PNG, or WebP photo');
    err.statusCode = 422;
    throw err;
  }
  const need = SIZE * SIZE * CHANNELS;
  if (!pixels || pixels.length < need) {
    const err = new Error('Still must be a JPEG, PNG, or WebP photo');
    err.statusCode = 422;
    throw err;
  }
  const vector = [];
  let sum = 0;
  for (let i = 0; i < need; i += 1) {
    const v = pixels[i] / 255;
    vector.push(Number(v.toFixed(6)));
    sum += v * v;
  }
  const norm = Math.sqrt(sum) || 1;
  return {
    vector: vector.map((v) => Number((v / norm).toFixed(6))),
    modelName: 'local-rgb',
    modelVersion: '16x16',
    provider: 'local',
  };
};

const useLocalFallback = () => process.env.NODE_ENV === 'test'
  && !String(process.env.VITA_EYE_URL || process.env.VITA_EYE_API_URL || '').trim();

const embedStillMeta = async (buffer, mimeType = 'image/jpeg') => {
  if (useLocalFallback()) return localEmbed(buffer);
  const client = require('./vitaEyeClient');
  const form = new FormData();
  form.append('image', new Blob([new Uint8Array(buffer)], { type: mimeType || 'image/jpeg' }), 'face.jpg');
  const result = await client.request('/api/v1/link/embed', {
    method: 'POST',
    timeoutMs: 15000,
    retries: 1,
    body: form,
  });
  const data = result.body?.data || result.body || {};
  const vector = data.embedding;
  if (!Array.isArray(vector) || !vector.length) {
    const err = new Error('Vita Eye did not return a face vector');
    err.statusCode = 422;
    err.code = 'vita_eye_rejected';
    throw err;
  }
  return {
    vector,
    modelName: data.modelName || data.model_name || 'vita-eye',
    modelVersion: data.modelVersion || data.model_version || 'unknown',
    provider: data.provider || 'vita-eye',
    quality: data.quality || null,
  };
};

const embedStill = async (buffer, mimeType) => {
  const meta = await embedStillMeta(buffer, mimeType);
  return meta.vector;
};

const cosine = (a, b) => {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || !a.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += Number(a[i] || 0) * Number(b[i] || 0);
  return sum;
};

const stillJpeg = async (buffer) => {
  try {
    return await sharp(buffer)
      .rotate()
      .resize(640, 640, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 78 })
      .toBuffer();
  } catch {
    const err = new Error('Still must be a JPEG, PNG, or WebP photo');
    err.statusCode = 422;
    throw err;
  }
};

module.exports = {
  embedStill,
  embedStillMeta,
  stillJpeg,
  cosine,
  EMBED_SIZE: SIZE,
  EMBED_DIM: SIZE * SIZE * CHANNELS,
};
