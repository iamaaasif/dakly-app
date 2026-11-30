import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { FileStorageModule } from '../platform/file-storage/file-storage.module';
import { ProductsModule } from '../products/products.module';
import { SocialModule } from '../social/social.module';
import { TeamModule } from '../team/team.module';
import { UsageModule } from '../usage/usage.module';
import { BACKGROUND_REMOVER, createBackgroundRemover } from './background-remover.provider';
import { PostPicturesController } from './post-pictures.controller';
import { PostPicturesService } from './post-pictures.service';

@Module({
  imports: [AiModule, FileStorageModule, ProductsModule, SocialModule, TeamModule, UsageModule],
  controllers: [PostPicturesController],
  providers: [
    PostPicturesService,
    { provide: BACKGROUND_REMOVER, useFactory: createBackgroundRemover },
  ],
})
export class PostPicturesModule {}
