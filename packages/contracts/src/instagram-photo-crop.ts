export const centeredPhotoPosition = 50;

// Instagram feed photos must be between 4:5 and 1.91:1.
export function instagramPhotoCrop(
  width: number,
  height: number,
  position = centeredPhotoPosition,
) {
  const cropWidth = Math.min(width, Math.max(1, Math.floor((height * 191) / 100)));
  const cropHeight = Math.min(height, Math.max(1, Math.floor((width * 5) / 4)));
  if (cropWidth === width && cropHeight === height) return null;

  return {
    left: Math.floor(((width - cropWidth) * position) / 100),
    top: Math.floor(((height - cropHeight) * position) / 100),
    width: cropWidth,
    height: cropHeight,
  };
}
