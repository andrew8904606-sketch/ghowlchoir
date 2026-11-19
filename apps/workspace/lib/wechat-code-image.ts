import jsQR from "jsqr";

export function decodeWechatCodeImage({ data, width, height }: ImageData): string | null {
  const decoded = jsQR(data, width, height, { inversionAttempts: "attemptBoth" });
  if (decoded) return decoded.data;

  // WeChat can draw light, rounded modules on a dark background. Sample their
  // centers and restore square modules with a quiet zone before decoding.
  function brightness(x: number, y: number) {
    const offset = (y * width + x) * 4;
    return (data[offset] + data[offset + 1] + data[offset + 2]) / 3;
  }
  const background = (brightness(0, 0) + brightness(width - 1, 0) +
    brightness(0, height - 1) + brightness(width - 1, height - 1)) / 4;
  const isModule = (x: number, y: number) => Math.abs(brightness(x, y) - background) > 100;
  let left = width, top = height, right = -1, bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!isModule(x, y)) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  }
  const codeWidth = right - left + 1, codeHeight = bottom - top + 1;
  if (Math.min(codeWidth, codeHeight) < 100 || Math.abs(codeWidth / codeHeight - 1) > 0.12) return null;

  for (let size = 21; size <= 97; size += 4) {
    const sample = (x: number, y: number) => isModule(
      Math.floor(left + (x + 0.5) * codeWidth / size),
      Math.floor(top + (y + 0.5) * codeHeight / size),
    );
    if (!sample(3, 3) || sample(1, 1) || !sample(size - 4, 3) || !sample(3, size - 4)) continue;

    const scale = 4, padding = 4;
    const pixels = (size + padding * 2) * scale;
    const squares = new Uint8ClampedArray(pixels * pixels * 4).fill(255);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!sample(x, y)) continue;
        const row = (y + padding) * scale, column = (x + padding) * scale;
        for (let dy = 0; dy < scale; dy++) {
          const start = ((row + dy) * pixels + column) * 4;
          squares.fill(0, start, start + scale * 4);
        }
      }
    }
    const normalized = jsQR(squares, pixels, pixels, { inversionAttempts: "dontInvert" });
    if (normalized) return normalized.data;
  }
  return null;
}

export async function readWechatCodeImage(file: File) {
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    const scale = Math.min(1, 1200 / Math.max(image.naturalHeight, image.naturalWidth));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return decodeWechatCodeImage(context.getImageData(0, 0, canvas.width, canvas.height));
  } finally {
    URL.revokeObjectURL(src);
  }
}
