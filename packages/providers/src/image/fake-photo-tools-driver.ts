import sharp from 'sharp';

import { formatMoney } from '@dakly/contracts/money';

import type { PhotoToolsDriver, PhotoToolsRequest } from './photo-tools-driver';

const width = 1080;
const margin = 36;
const logoSize = 176;
const limitInputPixels = 25_000_000;

export class FakePhotoToolsDriver implements PhotoToolsDriver {
  async edit({ photo, shape, removeBackground, logo, pricePoisha }: PhotoToolsRequest) {
    const height = shape === 'story' ? 1920 : width;
    const resized = await sharp(photo, { limitInputPixels })
      .rotate()
      .resize(width, height, { fit: 'inside' })
      .png()
      .toBuffer();
    const subject = removeBackground ? await removeSolidBackground(resized) : resized;
    const layers: sharp.OverlayOptions[] = [{ input: subject, gravity: 'centre' }];
    if (logo) layers.push(await logoLayer(logo));
    if (pricePoisha !== undefined) layers.push(priceLayer(pricePoisha, height));
    return sharp({ create: { width, height, channels: 3, background: 'white' } })
      .composite(layers)
      .jpeg({ quality: 86 })
      .toBuffer();
  }
}

// The preview uses the top-left color as a solid background sample. A vendor can replace this
// with subject segmentation for patterned or uneven backgrounds.
async function removeSolidBackground(photo: Buffer) {
  const { data, info } = await sharp(photo)
    .toColourspace('srgb')
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const red = data.readUInt8(0);
  const green = data.readUInt8(1);
  const blue = data.readUInt8(2);
  const tolerance = 16;
  for (let offset = 0; offset < data.length; offset += 4) {
    if (
      Math.abs(data.readUInt8(offset) - red) <= tolerance &&
      Math.abs(data.readUInt8(offset + 1) - green) <= tolerance &&
      Math.abs(data.readUInt8(offset + 2) - blue) <= tolerance
    ) {
      data[offset + 3] = 0;
    }
  }
  return sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

async function logoLayer(logo: Uint8Array): Promise<sharp.OverlayOptions> {
  const { data, info } = await sharp(logo, { limitInputPixels })
    .rotate()
    .resize(logoSize, logoSize, { fit: 'inside' })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, top: margin, left: width - margin - info.width };
}

function priceLayer(pricePoisha: number, height: number): sharp.OverlayOptions {
  const price = formatMoney(pricePoisha);
  const labelWidth = price.length * 29 + 40;
  const labelHeight = 66;
  const input = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${labelWidth}" height="${labelHeight}">` +
      `<rect width="100%" height="100%" rx="12" fill="#191919"/>` +
      `<text x="20" y="48" fill="white" font-family="Noto Sans Bengali,sans-serif" font-size="42">${price}</text></svg>`,
  );
  return { input, left: margin, top: height - margin - labelHeight };
}
