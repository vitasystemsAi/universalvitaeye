/** Shrinks a chosen picture in the browser so it can be stored with the message itself. */

const MAX_EDGE = 1200;
/** Kept under the limit the server checks (700,000 characters once encoded). */
const MAX_BYTES = 500 * 1024;
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const toDataUrl = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read that picture'));
    reader.readAsDataURL(blob);
  });

const encode = (canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> =>
  new Promise((resolve) => canvas.toBlob(resolve, type, quality));

export async function preparePopupImage(file: File): Promise<string> {
  if (!TYPES.includes(file.type)) throw new Error('Use a JPG, PNG, WebP or GIF picture.');
  if (file.type === 'image/gif') {
    // Redrawing a GIF would keep only its first frame.
    if (file.size > MAX_BYTES) throw new Error('A moving GIF must be 500 KB or smaller.');
    return toDataUrl(file);
  }
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Could not read that picture');
  });
  for (const edge of [MAX_EDGE, 900, 640]) {
    const scale = Math.min(1, edge / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) break;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.86, 0.7]) {
      let blob = await encode(canvas, 'image/webp', quality);
      // Safari cannot write WebP and hands back a large PNG instead.
      if (blob?.type !== 'image/webp') blob = await encode(canvas, 'image/jpeg', quality);
      if (blob && blob.size <= MAX_BYTES) return toDataUrl(blob);
    }
  }
  throw new Error('That picture is too large. Try a smaller one.');
}
