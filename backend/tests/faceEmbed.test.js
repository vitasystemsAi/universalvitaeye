const sharp = require('sharp');
const { embedStillMeta } = require('../services/faceEmbed');

describe('faceEmbed', () => {
  it('keeps the local descriptor in tests when Vita Eye URL is unset', async () => {
    delete process.env.VITA_EYE_URL;
    delete process.env.VITA_EYE_API_URL;
    const jpeg = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 40, g: 80, b: 120 } },
    }).jpeg().toBuffer();
    const meta = await embedStillMeta(jpeg, 'image/jpeg');
    expect(meta.provider).toBe('local');
    expect(meta.modelName).toBe('local-rgb');
    expect(meta.modelVersion).toBe('16x16');
    expect(meta.vector).toHaveLength(768);
  });
});
