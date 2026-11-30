import type { BackgroundRemover } from '@dakly/providers/background/background-remover';
import { FakeBackgroundRemover } from '@dakly/providers/background/fake-background-remover';
import { U2NetBackgroundRemover } from '@dakly/providers/background/onnx/u2net-background-remover';

import { loadEnv } from '../platform/config/env';

export const BACKGROUND_REMOVER = Symbol('BACKGROUND_REMOVER');

export function createBackgroundRemover(): BackgroundRemover {
  const env = loadEnv();
  if (env.BACKGROUND_REMOVER_MODEL_PATH)
    return new U2NetBackgroundRemover(env.BACKGROUND_REMOVER_MODEL_PATH);
  if (env.NODE_ENV === 'production')
    throw new Error('BACKGROUND_REMOVER_MODEL_PATH is required in production');
  return new FakeBackgroundRemover();
}
