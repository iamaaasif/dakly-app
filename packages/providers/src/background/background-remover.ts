// How much of each pixel of a photo belongs to the product, 0 for background to 255 for product.
// The pixels themselves stay with the caller, so the product is never redrawn.
export type ForegroundMask = { width: number; height: number; alpha: Uint8Array };

export type BackgroundRemover = {
  // Undefined when the bytes are not an image that can be read.
  foregroundMask(image: Uint8Array): Promise<ForegroundMask | undefined>;
};
