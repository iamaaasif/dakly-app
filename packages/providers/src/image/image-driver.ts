export type ImageEditRequest = {
  model: string;
  prompt: string;
  image: { contentType: string; bytes: Uint8Array };
  timeoutMs: number;
  signal?: AbortSignal;
};

export type ImageEditResult = {
  model: string;
  image: { contentType: 'image/png'; bytes: Uint8Array };
  usage: { inputTokens: number; cachedInputTokens: number; outputTokens: number };
};

// A square picture drawn from a photo. Vendor failures use the same codes as the text driver, so
// the AI gate counts them the same way.
export type ImageDriver = {
  edit(request: ImageEditRequest): Promise<ImageEditResult>;
};
