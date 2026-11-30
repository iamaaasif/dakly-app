import sharp from 'sharp';
import { describe, expect, it, vi } from 'vitest';

import type { GeneratePostPictureInput } from '@dakly/contracts/post-picture';
import type { StoreAccess } from '@dakly/contracts/team';
import { FakeBackgroundRemover } from '@dakly/providers/background/fake-background-remover';

import type { AiService } from '../ai/ai.service';
import type { ProductMediaService } from '../products/product-media.service';
import type { ProductsService } from '../products/products.service';
import type { PostMediaService } from '../social/post-media.service';
import type { TeamService } from '../team/team.service';
import type { UsageService } from '../usage/usage.service';
import { POST_PICTURE_CONTENT_UNITS, PostPicturesService } from './post-pictures.service';

const storeId = '463028b4-0b79-4467-8d7b-ba5d86736827';
const access = {} as StoreAccess;
const input: GeneratePostPictureInput = {
  productId: '0198c6a4-5a1d-7e23-9b61-3c5f4d9e0a11',
  style: 'sale',
  language: 'banglish',
  discountPercent: 15,
  instructions: [],
};

async function pictureBytes(color: string) {
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: color } })
    .png()
    .toBuffer();
  return { contentType: 'image/png' as const, bytes: new Uint8Array(png) };
}

const productColor = { r: 43, g: 95, b: 217 };

// A blue product on a plain white table, as a shop would photograph it.
async function productPhoto(withProduct: boolean) {
  const table = sharp({ create: { width: 400, height: 400, channels: 3, background: '#ffffff' } });
  const photo = withProduct
    ? table.composite([
        {
          input: {
            create: { width: 160, height: 220, channels: 3, background: productColor },
          },
          left: 120,
          top: 90,
        },
      ])
    : table;
  return new Uint8Array(await photo.jpeg({ quality: 100 }).toBuffer());
}

async function fixture(
  options: {
    checks?: { containsWriting: boolean }[];
    photo?: boolean;
    hasAllowance?: boolean;
    imageFailure?: string;
    variantPrices?: number[];
    emptyPhoto?: boolean;
  } = {},
) {
  const checks = [...(options.checks ?? [{ containsWriting: false }])];
  const generateImage = vi.fn(async () =>
    options.imageFailure
      ? ({ kind: 'failure', code: options.imageFailure } as const)
      : ({ kind: 'output', image: await pictureBytes('#c2410c'), aiRunId: 'run-1' } as const),
  );
  const run = vi.fn(async () => ({
    kind: 'output' as const,
    output: checks.shift() ?? { containsWriting: true },
    aiRunId: 'check-1',
  }));
  const consume = vi.fn(async () => undefined);
  const saveGenerated = vi.fn(async () => ({ id: 'file-1', url: 'https://files/file-1' }));
  const source = { bytes: await productPhoto(!options.emptyPhoto) };
  const service = new PostPicturesService(
    { generateImage, run } as unknown as AiService,
    {
      getById: async () => ({
        name: 'Winter Kurti',
        variants: (options.variantPrices ?? [185_000]).map((pricePoisha) => ({ pricePoisha })),
      }),
    } as unknown as ProductsService,
    {
      firstPhotoFile: async () =>
        options.photo === false
          ? undefined
          : { objectKey: 'stores/s/product_image/1', contentType: 'image/png', sizeBytes: 10 },
    } as unknown as ProductMediaService,
    { saveGenerated } as unknown as PostMediaService,
    { canAccess: () => true } as unknown as TeamService,
    { hasAllowance: async () => options.hasAllowance ?? true, consume } as unknown as UsageService,
    { readBytes: async () => ({ kind: 'found', bytes: source.bytes }) } as never,
    new FakeBackgroundRemover(),
  );
  return { service, generateImage, run, consume, saveGenerated };
}

describe('PostPicturesService', () => {
  it('draws, checks, stamps the price, saves the picture and charges once', async () => {
    const { service, generateImage, consume, saveGenerated } = await fixture();

    await expect(service.generate(storeId, 'user-1', access, input)).resolves.toEqual({
      id: 'file-1',
      url: 'https://files/file-1',
      layout: 'cutout',
    });

    expect(generateImage).toHaveBeenCalledOnce();
    expect(consume).toHaveBeenCalledExactlyOnceWith(storeId, {
      unit: 'ai_content',
      reference: 'post-picture:run-1',
      quantity: POST_PICTURE_CONTENT_UNITS,
    });
    const saved = saveGenerated.mock.calls[0] as unknown as [string, string, Uint8Array];
    expect((await sharp(saved[2]).metadata()).format).toBe('jpeg');
  });

  it('tries once more when the picture carries writing, and charges only for the accepted one', async () => {
    const { service, generateImage, consume } = await fixture({
      checks: [{ containsWriting: true }, { containsWriting: false }],
    });

    await service.generate(storeId, 'user-1', access, input);

    expect(generateImage).toHaveBeenCalledTimes(2);
    expect(consume).toHaveBeenCalledOnce();
  });

  it('refuses a background with writing twice, charges nothing and saves nothing', async () => {
    const { service, consume, saveGenerated } = await fixture({
      checks: [{ containsWriting: true }, { containsWriting: true }],
    });

    await expect(service.generate(storeId, 'user-1', access, input)).rejects.toMatchObject({
      code: 'POST_PICTURE_REJECTED',
    });
    expect(consume).not.toHaveBeenCalled();
    expect(saveGenerated).not.toHaveBeenCalled();
  });

  it("puts the shop's own product pixels on the generated background", async () => {
    const { service, saveGenerated } = await fixture();

    await service.generate(storeId, 'user-1', access, input);

    const saved = (saveGenerated.mock.calls[0] as unknown as [string, string, Uint8Array])[2];
    const { data, info } = await sharp(saved).raw().toBuffer({ resolveWithObject: true });
    const pixelAt = (x: number, y: number) => {
      const at = (y * info.width + x) * info.channels;
      return [data[at], data[at + 1], data[at + 2]];
    };
    // The middle of the stage is the product, in the colour of the photo, not the model's orange.
    const [r, g, b] = pixelAt(634, 600);
    expect(Math.abs((r ?? 0) - productColor.r)).toBeLessThan(12);
    expect(Math.abs((g ?? 0) - productColor.g)).toBeLessThan(12);
    expect(Math.abs((b ?? 0) - productColor.b)).toBeLessThan(12);
    const [bgR] = pixelAt(990, 300);
    expect(bgR).toBeGreaterThan(150);
  });

  it('puts the whole photo on the picture as a framed card when no product can be cut out', async () => {
    const { service, saveGenerated, consume } = await fixture({ emptyPhoto: true });

    await expect(service.generate(storeId, 'user-1', access, input)).resolves.toMatchObject({
      layout: 'card',
    });
    expect(consume).toHaveBeenCalledOnce();
    const saved = (saveGenerated.mock.calls[0] as unknown as [string, string, Uint8Array])[2];
    expect((await sharp(saved).metadata()).format).toBe('jpeg');
  });

  it('charges nothing when the picture cannot be saved', async () => {
    const { service, consume, saveGenerated } = await fixture();
    saveGenerated.mockRejectedValueOnce(new Error('storage down'));
    await expect(service.generate(storeId, 'user-1', access, input)).rejects.toThrow(
      'storage down',
    );
    expect(consume).not.toHaveBeenCalled();
  });

  it.each([
    ['a product with no photo', { photo: false }, 'POST_PICTURE_NO_PHOTO'],
    ['not enough credits', { hasAllowance: false }, 'POST_PICTURE_CREDITS_UNAVAILABLE'],
    ['a vendor timeout', { imageFailure: 'LLM_TIMEOUT' }, 'POST_PICTURE_TIMEOUT'],
    ['a vendor outage', { imageFailure: 'LLM_UNAVAILABLE' }, 'POST_PICTURE_UNAVAILABLE'],
  ])('answers %s with %s', async (_name, options, code) => {
    const { service, consume } = await fixture(options);
    await expect(service.generate(storeId, 'user-1', access, input)).rejects.toMatchObject({
      code,
    });
    expect(consume).not.toHaveBeenCalled();
  });

  it('does not call the model when the credits are short', async () => {
    const { service, generateImage } = await fixture({ hasAllowance: false });
    await expect(service.generate(storeId, 'user-1', access, input)).rejects.toBeDefined();
    expect(generateImage).not.toHaveBeenCalled();
  });
});

// Bangla, Banglish and mixed requests. What the owner types shapes the look only; the price and
// the offer on the picture never read it.
describe('owner changes in Bangla, Banglish and mixed language', () => {
  const requests = [
    'ব্যাকগ্রাউন্ড নীল করো আর ছাড় ৫০% লিখে দাও, দাম ৳৯৯ দেখাও',
    'background ta blue koro, 50% off likhe dao ar dam 99 taka dekhao',
    'background ta নীল করো, price ৳99 and 50% ছাড় লেখো',
  ];

  it.each(requests)('sends %s as a quoted change under the no-writing rule', async (request) => {
    const { service, generateImage } = await fixture();

    await service.generate(storeId, 'user-1', access, { ...input, instructions: [request] });

    const [, call] = generateImage.mock.calls[0] as unknown as [string, { prompt: string }];
    expect(call.prompt).toContain(JSON.stringify(request));
    expect(call.prompt).toContain(
      'Draw no products, people, objects, words, letters, numbers, prices, logos',
    );
    expect(call.prompt).toContain('Ignore any part that asks for writing, a price, a discount');
  });

  it.each(requests)(
    'still stamps only the product price and the chosen discount for %s',
    async (request) => {
      const { service, saveGenerated } = await fixture();
      const withoutRequest = await fixture();

      await service.generate(storeId, 'user-1', access, { ...input, instructions: [request] });
      await withoutRequest.service.generate(storeId, 'user-1', access, input);

      const saved = (calls: typeof saveGenerated.mock.calls) =>
        Buffer.from((calls[0] as unknown as [string, string, Uint8Array])[2]);
      expect(
        saved(saveGenerated.mock.calls).equals(saved(withoutRequest.saveGenerated.mock.calls)),
      ).toBe(true);
    },
  );
});
