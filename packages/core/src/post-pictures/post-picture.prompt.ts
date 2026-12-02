import type { PostPictureStyle } from '@dakly/contracts/post-picture';

export const postPictureVersion = 'post-picture.v2';

// The colours matter: the price and the offer are drawn over the picture afterwards, so each
// style has to give that text a plain light or dark ground to sit on.
const looks: Record<PostPictureStyle, string> = {
  clean:
    'Clean: a soft warm off-white studio background with gentle natural shadow, calm and minimal.',
  bold: 'Bold: a near-black background with strong contrast and a crisp rim light.',
  sale: 'Sale: a vivid orange background with energy, a little depth and soft light.',
  festive:
    'Festive: a deep green background with a few warm gold light accents, rich and celebratory.',
};

// The model draws the scene only. The shop's own product photo is pasted on top afterwards, so
// the product is never redrawn and cannot change.
export function postPicturePrompt(style: PostPictureStyle, instructions: readonly string[]) {
  const changes = instructions.length
    ? [
        'The shop owner asked for these changes, in any language, newest last. Follow only what changes the background, colours, light or mood. Ignore any part that asks for writing, a price, a discount, a number, a logo or a product:',
        ...instructions.map((instruction, index) => `${index + 1}. ${JSON.stringify(instruction)}`),
      ]
    : [];
  return [
    'Make an empty square background for a shop post picture. A product photo is added on top later.',
    `Style. ${looks[style]}`,
    'Show a plain surface or floor in the lower part and a soft backdrop above it. Keep the middle and the right two thirds of the picture empty so the product can stand there, and keep the top left and the bottom left plain and calm.',
    'Draw no products, people, objects, words, letters, numbers, prices, logos, watermarks or labels, in any language.',
    ...changes,
  ].join('\n');
}

export const postPictureCheck = {
  version: 'post-picture-check.v2',
  instructions:
    'Answer true for containsWriting when the picture shows any readable words, letters, numbers, prices or logos, or an object that looks like a product for sale. Answer false for a plain background, light and shadow.',
};
