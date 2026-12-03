import { describe, expect, it } from 'vitest';

import type { PhotoToolsInput } from '@dakly/contracts/social';
import type { StoreAccess } from '@dakly/contracts/team';

import { PhotoToolsService } from './photo-tools.service';

const input: PhotoToolsInput = {
  photoId: '5dc38d3e-f1b0-4dc9-9583-8ac7a4ba6352',
  shape: 'square',
  removeBackground: false,
};
const access = {} as StoreAccess;
const edited = { id: 'edited', url: 'https://files.example.test/edited' };

function service(
  options: {
    disabled?: boolean;
    canViewProducts?: boolean;
    readiness?: string[];
    prices?: number[];
  } = {},
) {
  const prices: (number | undefined)[] = [];
  const photo = { id: input.photoId, purpose: 'post_media', objectKey: 'original' };
  const result = new PhotoToolsService(
    options.disabled
      ? null
      : {
          edit: async ({ pricePoisha }) => {
            prices.push(pricePoisha);
            return new Uint8Array([1]);
          },
        },
    {
      listPostMedia: async (storeId: string) => (storeId === 'own' ? [photo] : []),
    } as never,
    { now: () => new Date('2026-12-03T05:00:00Z') },
    { readBytes: async () => ({ kind: 'found', bytes: new Uint8Array([1]) }) } as never,
    { saveGenerated: async () => edited } as never,
    {
      getById: async () => ({
        readiness: options.readiness ?? [],
        variants: (options.prices ?? [125050]).map((pricePoisha) => ({ pricePoisha })),
      }),
    } as never,
    { canAccess: () => options.canViewProducts ?? true } as never,
  );
  return { result, prices };
}

describe('PhotoToolsService', () => {
  it('rejects direct requests while the preview flag is off', async () => {
    const { result } = service({ disabled: true });
    expect(result.enabled()).toBe(false);
    await expect(result.edit('own', 'user', access, input)).rejects.toMatchObject({
      code: 'POST_PHOTO_TOOLS_DISABLED',
    });
  });

  it('rejects a photo outside the shop and a missing uploaded logo', async () => {
    const { result } = service();
    await expect(result.edit('other', 'user', access, input)).rejects.toMatchObject({
      code: 'POST_MEDIA_NOT_FOUND',
    });
    await expect(
      result.edit('own', 'user', access, { ...input, logoFileId: 'missing' }),
    ).rejects.toMatchObject({
      code: 'POST_MEDIA_NOT_FOUND',
    });
  });

  it('draws the saved product price for someone who can view the product', async () => {
    const { result, prices } = service();
    await expect(
      result.edit('own', 'user', access, { ...input, priceProductId: 'product' }),
    ).resolves.toEqual(edited);
    expect(prices).toEqual([125050]);
    await expect(
      service({ canViewProducts: false }).result.edit('own', 'user', access, {
        ...input,
        priceProductId: 'product',
      }),
    ).rejects.toMatchObject({ code: 'PERMISSION_DENIED' });
  });

  it.each([
    { readiness: ['out_of_stock'] },
    { readiness: ['hidden'] },
    { prices: [125050, 155050] },
  ])('rejects a price tag without one available product price (%o)', async (options) => {
    const { result } = service(options);
    await expect(
      result.edit('own', 'user', access, { ...input, priceProductId: 'product' }),
    ).rejects.toMatchObject({ code: 'POST_PHOTO_TOOLS_PRICE_UNAVAILABLE' });
  });
});
