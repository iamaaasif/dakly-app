import { z } from 'zod';

import { postLanguages } from './social';

export const postPictureStyles = ['clean', 'bold', 'sale', 'festive'] as const;
export const postPictureInstructionMaxLength = 300;
export const postPictureInstructionLimit = 5;

// The price and the discount on the picture come from the product and from this discount, which
// the owner chose in step 1. Nothing the owner types can change them.
export const generatePostPictureSchema = z.strictObject({
  productId: z.uuid(),
  style: z.enum(postPictureStyles),
  language: z.enum(postLanguages),
  discountPercent: z.number().int().min(1).max(90).nullable(),
  // Changes the owner asked for so far, in any language; the newest is last.
  instructions: z
    .array(z.string().trim().min(1).max(postPictureInstructionMaxLength))
    .max(postPictureInstructionLimit)
    .default([]),
});

export type PostPictureStyle = (typeof postPictureStyles)[number];
export type GeneratePostPictureInput = z.infer<typeof generatePostPictureSchema>;
// A card means the product could not be cut out of its photo, so the whole photo sits on the
// picture in a frame.
export type PostPictureResponse = { id: string; url: string; layout: 'cutout' | 'card' };
