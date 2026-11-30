import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { drawOverlay, overlayText } from './post-picture-overlay';

describe('overlayText', () => {
  it('states the discounted price in whole taka and the old price, from the product and the chosen discount', () => {
    expect(
      overlayText({
        language: 'english',
        name: 'Winter Kurti',
        pricePoisha: 185_000,
        discountPercent: 15,
      }),
    ).toEqual({
      headline: '15% OFF',
      name: 'Winter Kurti',
      price: '৳1,573',
      oldPrice: '৳1,850',
    });
  });

  it('writes Bangla digits and the Bangla word for off when the post is in Bangla', () => {
    expect(
      overlayText({
        language: 'bangla',
        name: 'শীতের কুর্তি',
        pricePoisha: 185_000,
        discountPercent: 15,
      }),
    ).toEqual({ headline: '১৫% ছাড়', name: 'শীতের কুর্তি', price: '৳১,৫৭৩', oldPrice: '৳১,৮৫০' });
  });

  it('keeps Latin digits and the English offer for Banglish', () => {
    expect(
      overlayText({
        language: 'banglish',
        name: 'Panjabi',
        pricePoisha: 99_000,
        discountPercent: 10,
      }).headline,
    ).toBe('10% OFF');
  });

  it('shows the plain price and no offer when no discount was chosen', () => {
    expect(
      overlayText({
        language: 'english',
        name: 'Saree',
        pricePoisha: 250_000,
        discountPercent: null,
      }),
    ).toEqual({ headline: undefined, name: 'Saree', price: '৳2,500' });
  });

  it('draws no price for a product that has no single price', () => {
    const text = overlayText({
      language: 'english',
      name: 'Saree',
      pricePoisha: undefined,
      discountPercent: 20,
    });
    expect(text).toEqual({ headline: '20% OFF', name: 'Saree' });
  });

  it('shortens a long product name', () => {
    const { name } = overlayText({
      language: 'english',
      name: 'Premium hand embroidered winter collection kurti set',
      pricePoisha: undefined,
      discountPercent: null,
    });
    expect(name).toHaveLength(28);
    expect(name.endsWith('…')).toBe(true);
  });
});

describe('drawOverlay', () => {
  it('returns a square JPEG with the text drawn on the picture', async () => {
    const plain = await sharp({
      create: { width: 1024, height: 1024, channels: 3, background: '#f4efe8' },
    })
      .png()
      .toBuffer();

    const picture = await drawOverlay(plain, 'clean', {
      headline: '15% OFF',
      name: 'Winter Kurti',
      price: '৳1,573',
      oldPrice: '৳1,850',
    });

    const info = await sharp(picture).metadata();
    expect([info.format, info.width, info.height]).toEqual(['jpeg', 1024, 1024]);
    expect(Buffer.compare(Buffer.from(picture), plain)).not.toBe(0);
    const { channels } = await sharp(picture).stats();
    expect(channels[0]?.min).toBeLessThan(200);
  });
});
