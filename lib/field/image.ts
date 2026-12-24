/**
 * Shrinks a camera photo before it's stored/uploaded. A phone photo is often
 * 4–8 MB; a 1280px JPEG at ~72% quality is ~150–300 KB, which matters when
 * you're queueing dozens offline and syncing over mobile data.
 */
export async function compressImage(file: File, maxSide = 1280, quality = 0.72): Promise<Blob> {
  const { bitmap, cleanup } = await loadBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not process the photo.");
  ctx.drawImage(bitmap as CanvasImageSource, 0, 0, w, h);
  cleanup();

  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Could not process the photo."))), "image/jpeg", quality);
  });
}

type Bitmap = { width: number; height: number } & object;

async function loadBitmap(file: File): Promise<{ bitmap: Bitmap; cleanup: () => void }> {
  // createImageBitmap also applies the EXIF orientation in modern browsers.
  if (typeof createImageBitmap === "function") {
    try {
      const bm = await createImageBitmap(file, { imageOrientation: "from-image" } as ImageBitmapOptions);
      return { bitmap: bm, cleanup: () => bm.close() };
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
  return { bitmap: img as unknown as Bitmap, cleanup: () => URL.revokeObjectURL(url) };
}
