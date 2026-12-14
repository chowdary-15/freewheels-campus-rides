// Turns a chosen/captured image into a compressed JPEG data URL.
// KYC documents are sent to OUR backend, which stores them privately - they are never
// uploaded to a public third-party URL from the browser.

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image. Please try another file.'));
    img.src = src;
  });

export async function fileToDataUrl(file, { maxSide = 1600, quality = 0.85 } = {}) {
  if (!file || !String(file.type).startsWith('image/')) {
    throw new Error('Please choose an image file (PNG, JPG or WEBP).');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImage(objectUrl);
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
