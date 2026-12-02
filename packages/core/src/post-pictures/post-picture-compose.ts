import sharp from 'sharp';

const SIZE = 1024;
// Where the photo stands: the middle and right of the picture, clear of the offer at the top left
// and the price at the bottom left.
const STAGE = { left: 300, top: 150, width: 668, height: 724 };
const FRAME = 14;

// Puts the shop's own photo, whole, on the generated background as a framed card with round corners
// and a soft shadow. The photo is only scaled, so the product cannot change.
export async function composeCard(background: Uint8Array, photo: Uint8Array): Promise<Uint8Array> {
  const { data, info } = await sharp(photo)
    .resize(STAGE.width - FRAME * 2, STAGE.height - FRAME * 2, { fit: 'inside' })
    .extend({ top: FRAME, bottom: FRAME, left: FRAME, right: FRAME, background: '#ffffff' })
    .png()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const corners = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="${width}" height="${height}" rx="24"/></svg>`;
  const card = await sharp(data)
    .composite([{ input: Buffer.from(corners), blend: 'dest-in' }])
    .png()
    .toBuffer();
  const left = STAGE.left + Math.round((STAGE.width - width) / 2);
  const top = STAGE.top + STAGE.height - height;
  const picture = await sharp(background)
    .resize(SIZE, SIZE, { fit: 'cover' })
    .composite([
      { input: await softShadow(card, { width, height }), left: left + 10, top: top + 18 },
      { input: card, left, top },
    ])
    .png()
    .toBuffer();
  return new Uint8Array(picture);
}

// A dark, blurred copy of the card's own outline, so it does not float on the background.
async function softShadow(card: Buffer, { width, height }: { width: number; height: number }) {
  const outline = await sharp(card)
    .ensureAlpha()
    .extractChannel(3)
    .linear(0.25)
    .blur(14)
    .raw()
    .toBuffer();
  const rgba = Buffer.alloc(width * height * 4);
  for (let pixel = 0; pixel < width * height; pixel += 1) rgba[pixel * 4 + 3] = outline[pixel] ?? 0;
  return sharp(rgba, { raw: { width, height, channels: 4 } })
    .png()
    .toBuffer();
}
