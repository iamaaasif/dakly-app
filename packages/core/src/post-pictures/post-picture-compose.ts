import sharp from 'sharp';

import type { ForegroundMask } from '@dakly/providers/background/background-remover';

const SIZE = 1024;
// Where the product stands: the middle and right of the picture, clear of the offer at the top
// left and the price at the bottom left.
const STAGE = { left: 300, top: 150, width: 668, height: 724 };
const MIN_COVERAGE = 0.03;
const MAX_COVERAGE = 0.9;
const SHADOW_OPACITY = 0.18;

// The edge of the model's mask is soft; this firms it up without moving it much.
const firm = (alpha: number) => {
  const t = Math.min(1, Math.max(0, (alpha - 90) / 90));
  return Math.round(255 * t * t * (3 - 2 * t));
};

export type ProductCutOut = {
  alpha: Uint8Array;
  width: number;
  height: number;
  bounds: { left: number; top: number; width: number; height: number };
};

// Undefined when the mask finds no product, or finds nearly the whole photo, which means it could
// not tell the product from its background.
export function usableCutOut(mask: ForegroundMask): ProductCutOut | undefined {
  const alpha = Uint8Array.from(mask.alpha, firm);
  const bounds = boundsOf(alpha, mask);
  const coverage = alpha.filter((value) => value > 127).length / alpha.length;
  if (!bounds || coverage < MIN_COVERAGE || coverage > MAX_COVERAGE) return undefined;
  return { alpha, width: mask.width, height: mask.height, bounds };
}

// Puts the shop's own photo, cut out along the mask, on the generated background. Every product
// pixel is a pixel of the photo, only scaled.
export async function composeProduct(
  background: Uint8Array,
  photo: Uint8Array,
  { alpha: firmed, width, height, bounds }: ProductCutOut,
): Promise<Uint8Array> {
  const inner = await pulledIn(firmed, { width, height });
  const { data } = await sharp(photo)
    .resize(width, height, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const rgba = Buffer.alloc(width * height * 4);
  for (let pixel = 0; pixel < firmed.length; pixel += 1) {
    rgba.set(data.subarray(pixel * 3, pixel * 3 + 3), pixel * 4);
    rgba[pixel * 4 + 3] = inner[pixel] ?? 0;
  }
  const cutOut = await sharp(rgba, { raw: { width, height, channels: 4 } })
    .extract(bounds)
    .resize(STAGE.width, STAGE.height, { fit: 'inside' })
    .png()
    .toBuffer({ resolveWithObject: true });

  const left = STAGE.left + Math.round((STAGE.width - cutOut.info.width) / 2);
  const top = STAGE.top + STAGE.height - cutOut.info.height;
  const shadow = await softShadow(cutOut.data, cutOut.info);
  const result = await sharp(background)
    .resize(SIZE, SIZE, { fit: 'cover' })
    .composite([
      { input: shadow, left: left + 10, top: top + 18 },
      { input: cutOut.data, left, top },
    ])
    .png()
    .toBuffer();
  return new Uint8Array(result);
}

// Blurring and firming again moves the edge about a pixel inward, which hides the pale rim of the
// photo's old background that a soft mask leaves around the product.
async function pulledIn(alpha: Uint8Array, { width, height }: { width: number; height: number }) {
  const blurred = await sharp(alpha, { raw: { width, height, channels: 1 } })
    .blur(1.5)
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  return Uint8Array.from(blurred, (value) => {
    const t = Math.min(1, Math.max(0, (value - 130) / 80));
    return Math.round(255 * t * t * (3 - 2 * t));
  });
}

function boundsOf(alpha: Uint8Array, { width, height }: ForegroundMask) {
  let [minX, minY, maxX, maxY] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1)
      if ((alpha[y * width + x] ?? 0) > 127) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
  return maxX < 0
    ? undefined
    : { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

// A dark, blurred copy of the product's own outline, so it does not float on the background.
async function softShadow(cutOut: Buffer, { width, height }: { width: number; height: number }) {
  const outline = await sharp(cutOut)
    .ensureAlpha()
    .extractChannel(3)
    .linear(SHADOW_OPACITY)
    .blur(14)
    .raw()
    .toBuffer();
  const rgba = Buffer.alloc(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) rgba[pixel * 4 + 3] = outline[pixel] ?? 0;
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}
