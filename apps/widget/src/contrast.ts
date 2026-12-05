function luminance(hex: string): number {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

// Text on the shop's colour: white on dark colours, near black on light ones (WCAG luminance).
export function readableOn(hex: string): string {
  return luminance(hex) > 0.4 ? '#111827' : '#ffffff';
}

// The shop's colour as text or an outline on white: a pale colour is darkened until it reaches
// the 4.5:1 ratio that WCAG asks of body text, and a dark one is left as it is.
export function readableOnWhite(hex: string): string {
  let current = hex;
  for (let step = 1; step <= 20 && 1.05 / (luminance(current) + 0.05) < 4.5; step += 1) {
    const keep = 1 - step * 0.05;
    const channels = [1, 3, 5].map((at) =>
      Math.round(parseInt(hex.slice(at, at + 2), 16) * keep)
        .toString(16)
        .padStart(2, '0'),
    );
    current = `#${channels.join('')}`;
  }
  return current;
}
