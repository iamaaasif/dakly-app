import type * as Ort from 'onnxruntime-node';
import sharp from 'sharp';

import type { BackgroundRemover, ForegroundMask } from '../background-remover';

const MODEL_SIDE = 320;
const MEAN = [0.485, 0.456, 0.406];
const DEVIATION = [0.229, 0.224, 0.225];

type Runtime = typeof Ort;
type Session = Ort.InferenceSession;

// U2-Net (the small u2netp file, Apache 2.0) run on this machine, so a shop's photos go to no
// outside service. The model is loaded once, on the first photo.
export class U2NetBackgroundRemover implements BackgroundRemover {
  private session: Promise<{ runtime: Runtime; session: Session }> | undefined;

  constructor(private readonly modelPath: string) {}

  async foregroundMask(image: Uint8Array): Promise<ForegroundMask | undefined> {
    let size: { width: number; height: number };
    let input: Float32Array;
    try {
      const { width, height } = await sharp(image).metadata();
      if (!width || !height) return undefined;
      size = { width, height };
      input = await modelInput(image);
    } catch {
      return undefined;
    }
    const { runtime, session } = await this.load();
    const tensor = new runtime.Tensor('float32', input, [1, 3, MODEL_SIDE, MODEL_SIDE]);
    const outputs = await session.run({ [session.inputNames[0] ?? 'input']: tensor });
    const first = outputs[session.outputNames[0] ?? ''];
    if (!first || !(first.data instanceof Float32Array)) return undefined;
    return { ...size, alpha: await upscaled(first.data, size) };
  }

  private load() {
    this.session ??= (async () => {
      const runtime = await import('onnxruntime-node');
      return { runtime, session: await runtime.InferenceSession.create(this.modelPath) };
    })();
    return this.session;
  }
}

async function modelInput(image: Uint8Array): Promise<Float32Array> {
  const { data } = await sharp(image)
    .resize(MODEL_SIDE, MODEL_SIDE, { fit: 'fill' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const pixels = MODEL_SIDE * MODEL_SIDE;
  const input = new Float32Array(3 * pixels);
  for (let pixel = 0; pixel < pixels; pixel += 1)
    for (let channel = 0; channel < 3; channel += 1)
      input[channel * pixels + pixel] =
        ((data[pixel * 3 + channel] ?? 0) / 255 - (MEAN[channel] ?? 0)) / (DEVIATION[channel] ?? 1);
  return input;
}

// The model's numbers have no fixed range, so they are stretched to 0 to 255 first.
async function upscaled(scores: ArrayLike<number>, size: { width: number; height: number }) {
  let low = Infinity;
  let high = -Infinity;
  for (let index = 0; index < scores.length; index += 1) {
    low = Math.min(low, scores[index] ?? 0);
    high = Math.max(high, scores[index] ?? 0);
  }
  const small = Buffer.alloc(MODEL_SIDE * MODEL_SIDE);
  for (let index = 0; index < small.length; index += 1)
    small[index] = Math.round((255 * ((scores[index] ?? 0) - low)) / (high - low || 1));
  const large = await sharp(small, { raw: { width: MODEL_SIDE, height: MODEL_SIDE, channels: 1 } })
    .resize(size.width, size.height)
    .toColourspace('b-w')
    .raw()
    .toBuffer();
  return new Uint8Array(large);
}
