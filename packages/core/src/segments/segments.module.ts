import { Module } from '@nestjs/common';

import { AiModule } from '../ai/ai.module';
import { ContactsModule } from '../contacts/contacts.module';
import { ClockModule } from '../platform/clock.module';
import { OutboxModule } from '../platform/outbox/outbox.module';
import { HandPickedSegmentsService } from './hand-picked-segments.service';
import { SegmentRuleSuggestionService } from './segment-rule-suggestion.service';
import { SegmentsController } from './segments.controller';
import { SegmentsRepository } from './segments.repository';
import { SegmentsService } from './segments.service';

@Module({
  imports: [AiModule, ClockModule, ContactsModule, OutboxModule],
  controllers: [SegmentsController],
  providers: [
    SegmentsRepository,
    SegmentsService,
    HandPickedSegmentsService,
    SegmentRuleSuggestionService,
  ],
  exports: [SegmentsService],
})
export class SegmentsModule {}
