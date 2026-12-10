import type Phaser from 'phaser';

export function visibleBounds(frame: Phaser.Textures.Frame) {
  const { cutWidth: width, cutHeight: height, cutX, cutY } = frame;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context || frame.source.image instanceof Uint8Array)
    return { width: 1, height: 1, originX: 0.5, originY: 0.5 };
  context.drawImage(frame.source.image, cutX, cutY, width, height, 0, 0, width, height);
  const pixels = context.getImageData(0, 0, width, height).data;
  let left = width,
    right = -1,
    top = height,
    bottom = -1;
  for (let y = 0; y < height; y += 3) {
    for (let x = 0; x < width; x += 3) {
      if (pixels[4 * (y * width + x) + 3] < 96) continue;
      left = Math.min(x, left);
      right = Math.max(x, right);
      top = Math.min(y, top);
      bottom = Math.max(y, bottom);
    }
  }
  if (right <= left || bottom <= top) return { width: 1, height: 1, originX: 0.5, originY: 0.5 };
  const extent = Math.max(right - left + 3, bottom - top + 3);
  return {
    width: width / extent,
    height: height / extent,
    originX: (right + left) / (2 * width),
    originY: (top + bottom) / (2 * height),
  };
}
