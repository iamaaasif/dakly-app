import { Inject, Injectable } from '@nestjs/common';

import { renderTemplateBody, templateSendProblem } from './template-send-rules';
import {
  templateComponentsSchema,
  WhatsAppTemplatesRepository,
} from './whatsapp-templates.repository';

export type TemplateForSend = {
  name: string;
  language: string;
  // The body with its variables filled in, which is what the chat history shows.
  renderBody: (values: string[]) => string;
};

// What a workflow step needs from a template: whether it can be sent and with what name. The
// template screen's own service talks to Meta and stays out of the worker.
@Injectable()
export class WhatsAppTemplateLookupService {
  constructor(
    @Inject(WhatsAppTemplatesRepository) private readonly repository: WhatsAppTemplatesRepository,
  ) {}

  async check(
    storeId: string,
    templateId: string,
    step: { category: 'transactional' | 'marketing'; variableCount: number },
  ): Promise<{ problem: string } | { template: TemplateForSend }> {
    const row = await this.repository.find(storeId, templateId);
    if (!row) return { problem: 'The WhatsApp template was deleted' };
    const components = templateComponentsSchema.parse(row.components);
    const problem = templateSendProblem(
      { ...row, components },
      { stepCategory: step.category, variableCount: step.variableCount },
    );
    if (problem) return { problem };
    return {
      template: {
        name: row.name,
        language: row.language,
        renderBody: (values) => renderTemplateBody(components.body, values),
      },
    };
  }
}
