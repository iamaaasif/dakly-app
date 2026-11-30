import sharp from 'sharp';

import { toBanglaDigits } from '@dakly/contracts/digits';
import { formatMoney } from '@dakly/contracts/money';
import type { GeneratePostPictureInput, PostPictureStyle } from '@dakly/contracts/post-picture';

const SIZE = 1024;
const MARGIN = 56;
const NAME_MAX_CHARACTERS = 28;

// The plate sits behind the text, so an owner's colour request cannot make it unreadable.
type Look = { text: string; badge: string; badgeText: string; oldPrice: string; plate: string };
const looks: Record<PostPictureStyle, Look> = {
  clean: {
    text: '#1f1b16',
    badge: '#1f1b16',
    badgeText: '#ffffff',
    oldPrice: '#6b645c',
    plate: 'rgba(255,255,255,0.78)',
  },
  bold: {
    text: '#ffffff',
    badge: '#f26a1b',
    badgeText: '#ffffff',
    oldPrice: '#b8b2aa',
    plate: 'rgba(0,0,0,0.55)',
  },
  sale: {
    text: '#ffffff',
    badge: '#ffffff',
    badgeText: '#c2410c',
    oldPrice: '#ffe2cf',
    plate: 'rgba(124,45,18,0.6)',
  },
  festive: {
    text: '#f5e6b8',
    badge: '#f5e6b8',
    badgeText: '#12372d',
    oldPrice: '#b9c9bd',
    plate: 'rgba(11,42,34,0.6)',
  },
};

export type OverlayText = {
  headline?: string;
  name: string;
  price?: string;
  oldPrice?: string;
};

// Every number comes from the product and from the discount the owner chose. When a product has
// no single price, no price is drawn rather than a guessed one.
export function overlayText(input: {
  language: GeneratePostPictureInput['language'];
  name: string;
  pricePoisha: number | undefined;
  discountPercent: number | null;
}): OverlayText {
  const digits = input.language === 'bangla' ? toBanglaDigits : (text: string) => text;
  const { pricePoisha, discountPercent } = input;
  const shortName =
    input.name.length > NAME_MAX_CHARACTERS
      ? `${input.name.slice(0, NAME_MAX_CHARACTERS - 1).trimEnd()}…`
      : input.name;
  const headline =
    discountPercent === null
      ? undefined
      : digits(input.language === 'bangla' ? `${discountPercent}% ছাড়` : `${discountPercent}% OFF`);
  if (pricePoisha === undefined) return { headline, name: shortName };
  if (discountPercent === null)
    return { headline, name: shortName, price: digits(formatMoney(pricePoisha)) };
  // Whole taka, the same rounding the caption writer accepts for a discounted price.
  const offered = Math.round((pricePoisha * (100 - discountPercent)) / 10_000) * 100;
  return {
    headline,
    name: shortName,
    price: digits(formatMoney(offered)),
    oldPrice: digits(formatMoney(pricePoisha)),
  };
}

const escapeMarkup = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function renderText(markup: string, size: number, bold: boolean) {
  const { data, info } = await sharp({
    text: {
      text: markup,
      font: `Noto Sans Bengali${bold ? ' Bold' : ''} ${size}`,
      rgba: true,
      dpi: 72,
    },
  })
    .png()
    .toBuffer({ resolveWithObject: true });
  return { input: data, width: info.width, height: info.height };
}

const PLATE_PADDING = 16;
function plate(color: string, area: { left: number; top: number; width: number; height: number }) {
  const { left, top, width, height } = area;
  const box = {
    left: Math.max(0, left - PLATE_PADDING),
    top: Math.max(0, top - PLATE_PADDING / 2),
    width: width + PLATE_PADDING * 2,
    height: height + PLATE_PADDING,
  };
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${box.width}" height="${box.height}"><rect width="${box.width}" height="${box.height}" rx="16" fill="${color}"/></svg>`;
  return { input: Buffer.from(svg), left: box.left, top: box.top };
}

const colored = (color: string, text: string) =>
  `<span foreground="${color}">${escapeMarkup(text)}</span>`;

// Draws the offer, the name and the price over the picture the model made. The model never sees
// these words, so it cannot misspell them or change a number.
export async function drawOverlay(
  picture: Uint8Array,
  style: PostPictureStyle,
  text: OverlayText,
): Promise<Uint8Array> {
  const look = looks[style];
  const layers: sharp.OverlayOptions[] = [];
  const headline = text.headline
    ? await renderText(colored(look.text, text.headline), 64, true)
    : undefined;
  const name = await renderText(colored(look.text, text.name), 30, false);
  const nameTop = MARGIN + (headline ? headline.height + 8 : 0);
  layers.push(
    plate(look.plate, {
      left: MARGIN,
      top: MARGIN,
      width: Math.max(headline?.width ?? 0, name.width),
      height: nameTop - MARGIN + name.height,
    }),
  );
  if (headline) layers.push({ input: headline.input, left: MARGIN, top: MARGIN });
  layers.push({ input: name.input, left: MARGIN, top: nameTop });

  if (text.price) {
    const price = await renderText(colored(look.badgeText, text.price), 52, true);
    const old = text.oldPrice
      ? await renderText(`<s>${colored(look.oldPrice, text.oldPrice)}</s>`, 30, false)
      : undefined;
    const padding = 22;
    const badgeWidth = price.width + padding * 2;
    const badgeHeight = price.height + padding;
    const badgeTop = SIZE - MARGIN - badgeHeight;
    const badge = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${badgeWidth}" height="${badgeHeight}"><rect width="${badgeWidth}" height="${badgeHeight}" rx="16" fill="${look.badge}"/></svg>`,
    );
    layers.push(
      { input: badge, left: MARGIN, top: badgeTop },
      { input: price.input, left: MARGIN + padding, top: badgeTop + Math.round(padding / 2) },
    );
    if (old) {
      const left = MARGIN + badgeWidth + 16 + PLATE_PADDING;
      const oldTop = badgeTop + badgeHeight - old.height - 8;
      layers.push(plate(look.plate, { left, top: oldTop, width: old.width, height: old.height }), {
        input: old.input,
        left,
        top: oldTop,
      });
    }
  }

  const result = await sharp(picture)
    .resize(SIZE, SIZE, { fit: 'cover' })
    .composite(layers)
    .jpeg({ quality: 88 })
    .toBuffer();
  return new Uint8Array(result);
}
