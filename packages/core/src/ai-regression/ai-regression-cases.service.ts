import { Inject, Injectable } from '@nestjs/common';

import type {
  AiRegressionCaseFilter,
  AiRegressionExportCase,
  AiRegressionCaseItem,
  AiRegressionCaseList,
  DecideAiRegressionCaseInput,
} from '@dakly/contracts/ai-regression-cases';
import type { AuditEntry } from '@dakly/contracts/audit';

import { AuditService } from '../audit/audit.service';
import { Clock } from '../platform/clock';
import { StoreTransaction } from '../platform/database/store-transaction';
import { aiRegressionError } from './ai-regression-cases.errors';
import { AiRegressionCasesRepository } from './ai-regression-cases.repository';
import { detectQuestionLanguage } from './detect-question-language';
import { redactPersonalData } from './redact-personal-data';

type Actor = Extract<AuditEntry['actor'], { kind: 'user' }>;

export type RatedBadReply = {
  messageId: string;
  question: string;
  customerName: string | null;
  ratingReason: string;
};

@Injectable()
export class AiRegressionCasesService {
  constructor(
    @Inject(AiRegressionCasesRepository) private readonly repository: AiRegressionCasesRepository,
    @Inject(StoreTransaction) private readonly transaction: StoreTransaction,
    @Inject(Clock) private readonly clock: Clock,
    @Inject(AuditService) private readonly audit: AuditService,
  ) {}

  // The owner decides the right outcome. Until then the case expects what the rating says: a person
  // should have taken over, or the AI should have answered without a wrong price.
  async proposeFromBadRating(storeId: string, reply: RatedBadReply) {
    const question = redactPersonalData(
      reply.question,
      reply.customerName ? [reply.customerName] : [],
    );
    await this.repository.addPending(storeId, {
      messageId: reply.messageId,
      question,
      language: detectQuestionLanguage(question),
      expectedHandover: reply.ratingReason === 'should_have_handed_over' ? 'other' : null,
      ratingReason: reply.ratingReason,
    });
  }

  withdrawPending(storeId: string, messageId: string) {
    return this.repository.removePending(storeId, messageId);
  }

  async list(storeId: string, { status }: AiRegressionCaseFilter): Promise<AiRegressionCaseList> {
    const rows = await this.repository.list(storeId, status);
    return {
      items: rows.map((row): AiRegressionCaseItem => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        decidedAt: row.decidedAt?.toISOString() ?? null,
      })),
    };
  }

  decide(storeId: string, actor: Actor, caseId: string, input: DecideAiRegressionCaseInput) {
    return this.transaction.run(storeId, async () => {
      const decided = await this.repository.decide(storeId, caseId, {
        ...input,
        // The owner may paste a name or number while editing, so the saved text is cleaned again.
        question: redactPersonalData(input.question),
        userId: actor.userId,
        now: this.clock.now(),
      });
      if (!decided) throw aiRegressionError('AI_REGRESSION_CASE_NOT_FOUND');
      await this.audit.record(storeId, {
        actor,
        action: `ai_regression_case.${input.status}`,
        entityType: 'ai_regression_case',
        entityId: caseId,
        after: { state: input.status },
      });
    });
  }

  // The approved cases in the golden set's own shape, for `pnpm eval:models --cases-file`.
  async exportApproved(storeId: string): Promise<AiRegressionExportCase[]> {
    const rows = await this.repository.list(storeId, 'approved');
    return rows.map((row) => ({
      id: `regression-${row.id}`,
      language: row.language,
      question: row.question,
      expectedHandover: row.expectedHandover,
      allowedAmountsTaka: row.allowedAmountsTaka,
    }));
  }
}
