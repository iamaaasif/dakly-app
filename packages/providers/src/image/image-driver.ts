export type ImageRequest = {
  model: string;
  prompt: string;
  timeoutMs: number;
  signal?: AbortSignal;
};

export type ImageResult = {
  model: string;
  image: { contentType: 'image/png'; bytes: Uint8Array };
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
};

// A square picture drawn from words only. Vendor failures use the same codes as the text driver,
// so the AI gate counts them the same way.
export type ImageDriver = {
  generate(request: ImageRequest): Promise<ImageResult>;
};
