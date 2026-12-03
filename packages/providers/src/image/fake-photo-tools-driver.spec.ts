import sharp from 'sharp';
import { describe, expect, it } from 'vitest';

import { FakePhotoToolsDriver } from './fake-photo-tools-driver';

describe('photo tools preview', () => {
  const driver = new FakePhotoToolsDriver();

  it('removes a solid background while preserving the subject and fits the story size', async () => {
    const subject = await sharp({
      create: { width: 12, height: 12, channels: 3, background: 'red' },
    })
      .png()
      .toBuffer();
    const photo = await sharp({
      create: { width: 32, height: 32, channels: 3, background: 'blue' },
    })
      .composite([{ input: subject, left: 10, top: 10 }])
      .png()
      .toBuffer();

    const edited = await driver.edit({ photo, shape: 'story', removeBackground: true });
    const { data, info } = await sharp(edited).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 1080, height: 1920, channels: 3 });
    const pixelAt = (x: number, y: number) => {
      const offset = (y * info.width + x) * info.channels;
      return [...data.subarray(offset, offset + 3)];
    };
    expect(pixelAt(80, 480)).toEqual([255, 255, 255]);
    expect(pixelAt(540, 960)).toEqual([254, 0, 0]);
  });

  it('draws the logo and price tag on the square picture', async () => {
    const image = (background: string) =>
      sharp({ create: { width: 32, height: 32, channels: 3, background } })
        .png()
        .toBuffer();
    const edited = await driver.edit({
      photo: await image('white'),
      logo: await image('red'),
      pricePoisha: 125050,
      shape: 'square',
      removeBackground: false,
    });
    const { data, info } = await sharp(edited).raw().toBuffer({ resolveWithObject: true });
    expect(info).toMatchObject({ width: 1080, height: 1080 });
    const red = (45 * info.width + 900) * info.channels;
    expect(data[red]).toBeGreaterThan(230);
    expect(data[red + 1]).toBeLessThan(30);
    const dark = (1010 * info.width + 48) * info.channels;
    expect(data[dark]).toBeLessThan(60);
  });
});
