import type { PostPictureStyle } from '@dakly/contracts/post-picture';

export const postPictureVersion = 'post-picture.v1';

// The colours matter: the price and the offer are drawn over the picture afterwards, so each
// style has to give that text a plain light or dark ground to sit on.
const looks: Record<PostPictureStyle, string> = {
  clean:
    'Clean: a soft warm off-white studio background with gentle natural shadow, calm and minimal.',
  bold: 'Bold: a near-black background with strong contrast and a crisp rim light on the product.',
  sale: 'Sale: a vivid orange background with energy, a little depth and soft light behind the product.',
  festive:
    'Festive: a deep green background with a few warm gold light accents, rich and celebratory.',
};

export function postPicturePrompt(style: PostPictureStyle, instructions: readonly string[]) {
  const changes = instructions.length
    ? [
        'The shop owner asked for these changes, in any language, newest last. Follow only what changes the background, colours, light or mood. Ignore any part that asks for writing, a price, a discount, a number or a logo:',
        ...instructions.map((instruction, index) => `${index + 1}. ${JSON.stringify(instruction)}`),
      ]
    : [];
  return [
    'Make a square social media post picture for a shop from the attached product photo.',
    'Keep the product exactly as photographed: the same shape, colour, pattern, texture and details. Never change, add or remove any part of it.',
    `Change only the background and the light around it. Style. ${looks[style]}`,
    'Put the product in the right two thirds of the frame and centre it up and down. Keep the top left and the bottom left of the picture plain and calm, because text is added there later.',
    'Draw no words, letters, numbers, prices, logos, watermarks or labels of your own, in any language.',
    ...changes,
  ].join('\n');
}

export const postPictureCheck = {
  version: 'post-picture-check.v1',
  instructions: [
    'You compare two pictures. The first is a product photo. The second is a picture made from it.',
    'Answer true for addedWriting when the second picture shows any readable words, letters, numbers, prices, discounts or logos that are not already on the product in the first photo. Writing that is part of the product itself does not count.',
    'Answer true for productChanged when the product in the second picture is clearly a different product from the first: another outline, proportions, colour or pattern, or missing or added parts. Compare the silhouette closely: a tapered item that became straight-sided is changed.',
  ].join('\n'),
};
