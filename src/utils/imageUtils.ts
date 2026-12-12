/**
 * Image processing utilities for client-side uploads and localStorage persistence.
 */

export const DEFAULT_CARRIER_SEAL_SVG = '';

/**
 * Validates and converts an uploaded image to a data URL, automatically scaling large
 * images to prevent localStorage quota exhaustion.
 */
export async function processImageFile(
  file: File,
  maxWidth = 1200,
  maxHeight = 600,
  quality = 0.88
): Promise<string> {
  return new Promise((resolve, reject) => {
    const isImageMime = Boolean(file.type && file.type.startsWith('image/'));
    const isImageExt = /\.(png|jpe?g|webp|gif|svg|bmp)$/i.test(file.name || '');
    if (!isImageMime && !isImageExt) {
      reject(new Error('Please select an image file (PNG, JPG, WEBP, or SVG). PDF uploads cannot be embedded as an image banner.'));
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read file from disk.'));
    reader.onload = () => {
      const result = reader.result as string;

      // Keep SVGs or compact files (< 220 KB) intact without canvas redraw
      if (file.type.includes('svg') || /\.svg$/i.test(file.name) || file.size < 220 * 1024) {
        resolve(result);
        return;
      }

      // Scale & optimize larger raster photos (PNG/JPEG) so localStorage + PDFs stay fast
      const img = new Image();
      img.onerror = () => resolve(result);
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width > maxWidth || height > maxHeight) {
            const ratio = Math.min(maxWidth / width, maxHeight / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(result);
            return;
          }

          ctx.drawImage(img, 0, 0, width, height);
          const mimeType = file.type === 'image/jpeg' || /\.jpe?g$/i.test(file.name) ? 'image/jpeg' : 'image/png';
          let compressed = canvas.toDataURL(mimeType, quality);
          // If transparent PNG stays > 450 KB, re-encode with JPEG/WebP quality reduction to protect localStorage quota
          if (compressed.length > 450_000) {
            const webp = canvas.toDataURL('image/webp', 0.85);
            if (webp.startsWith('data:image/webp') && webp.length < compressed.length) {
              compressed = webp;
            }
          }
          resolve(compressed);
        } catch {
          resolve(result);
        }
      };
      img.src = result;
    };

    reader.readAsDataURL(file);
  });
}
