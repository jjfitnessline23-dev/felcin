// Client-side helper for the real-time image moderation gate.
//
// Downscales the picked File to a small JPEG (so the payload stays well under
// Vercel's request-body limit and HEIC/large photos are normalized) and asks
// /api/moderate-image (Claude vision) whether it is safe to publish.
//
// Returns { allowed: boolean, reason: string }. Fails OPEN on any client/network
// error so a moderation outage or an undecodable file never blocks a legit upload
// — the server function is the real gate.

const MAX_DIM = 1024;
const JPEG_QUALITY = 0.8;

async function fileToModerationBase64(file) {
  const dataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error || new Error('read failed'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('decode failed'));
    image.src = dataUrl;
  });

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (!width || !height) throw new Error('no dimensions');

  if (width > MAX_DIM || height > MAX_DIM) {
    const scale = Math.min(MAX_DIM / width, MAX_DIM / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, width, height);
  const jpeg = canvas.toDataURL('image/jpeg', JPEG_QUALITY);
  return jpeg.split(',')[1] || ''; // strip the "data:image/jpeg;base64," prefix
}

export async function moderateImage(file) {
  try {
    const imageBase64 = await fileToModerationBase64(file);
    if (!imageBase64) return { allowed: true, reason: '' };

    const resp = await fetch('/api/moderate-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64 }),
    });
    if (!resp.ok) return { allowed: true, reason: '' }; // fail open
    const data = await resp.json();
    return {
      allowed: data.allowed !== false,
      reason: data.reason || 'This image can’t be used here. Please choose another.',
    };
  } catch {
    return { allowed: true, reason: '' }; // fail open on any client/network error
  }
}
