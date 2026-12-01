import { Inject, Injectable } from '@nestjs/common';

import { renderTemplateBody } from '@dakly/contracts/whatsapp-templates';

import { templateSendProblem } from './template-send-rules';
import {
  templateComponentsSchema,
  WhatsAppTemplatesRepository,
} from './whatsapp-templates.repository';

export type TemplateForSend = {
  templateId: string;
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
    step: {
      category: 'transactional' | 'marketing';
      variableCount: number;
      connectionId?: string;
    },
  ): Promise<{ problem: string } | { template: TemplateForSend }> {
    const row = await this.repository.find(storeId, templateId);
    if (!row || (step.connectionId && row.channelConnectionId !== step.connectionId))
      return { problem: 'The WhatsApp template is not on this WhatsApp number' };
    const components = templateComponentsSchema.parse(row.components);
    const problem = templateSendProblem(
      { ...row, components },
      { stepCategory: step.category, variableCount: step.variableCount },
    );
    if (problem) return { problem };
    return {
      template: {
        templateId: row.id,
        name: row.name,
        language: row.language,
        renderBody: (values) => renderTemplateBody(components.body, values),
      },
    };
  }
}
