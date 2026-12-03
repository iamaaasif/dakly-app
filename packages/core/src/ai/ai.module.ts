import { Module } from '@nestjs/common';

import { FakeImageDriver } from '@dakly/providers/image/fake-image-driver';
import type { ImageDriver } from '@dakly/providers/image/image-driver';
import { OpenAiImageDriver } from '@dakly/providers/image/openai/openai-image-driver';
import { FakeLlmDriver } from '@dakly/providers/llm/fake-llm-driver';
import type { LlmDriver } from '@dakly/providers/llm/llm-driver';
import { OpenAiLlmDriver } from '@dakly/providers/llm/openai/openai-llm-driver';

import { AiRateModule } from '../ai-rate/ai-rate.module';
import { CacheModule } from '../platform/cache/cache.module';
import { ClockModule } from '../platform/clock.module';
import { loadEnv } from '../platform/config/env';
import { StoresModule } from '../stores/stores.module';
import { UsageModule } from '../usage/usage.module';
import { AiGate } from './ai-gate';
import { AiRunsRepository } from './ai-runs.repository';
import { AiRunsService } from './ai-runs.service';
import { AI_CONFIG, IMAGE_DRIVER, LLM_DRIVER, loadAiConfig } from './ai.config';
import { aiError } from './ai.errors';
import { AiService } from './ai.service';

@Module({
  imports: [AiRateModule, CacheModule, ClockModule, UsageModule, StoresModule],
  providers: [
    AiGate,
    AiRunsRepository,
    AiRunsService,
    AiService,
    { provide: AI_CONFIG, useFactory: loadAiConfig },
    {
      provide: IMAGE_DRIVER,
      useFactory: (): ImageDriver => {
        const env = loadEnv();
        if (env.LLM_DRIVER === 'openai' && env.OPENAI_API_KEY)
          return new OpenAiImageDriver(env.OPENAI_API_KEY);
        if (env.NODE_ENV === 'production') throw aiError('AI_DRIVER_REQUIRED');
        return new FakeImageDriver();
      },
    },
    {
      provide: LLM_DRIVER,
      useFactory: (): LlmDriver => {
        const env = loadEnv();
        if (env.LLM_DRIVER === 'openai' && env.OPENAI_API_KEY)
          return new OpenAiLlmDriver(env.OPENAI_API_KEY);
        if (env.NODE_ENV === 'production') throw aiError('AI_DRIVER_REQUIRED');
        return new FakeLlmDriver([]);
      },
    },
  ],
  exports: [AiService, AiRunsService],
})
export class AiModule {}
