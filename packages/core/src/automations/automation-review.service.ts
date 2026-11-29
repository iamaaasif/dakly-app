import { Inject, Injectable } from '@nestjs/common';

import type {
  AutomationReviewActionInput,
  AutomationReviewList,
  AutomationReviewResult,
} from '@dakly/contracts/automations';
import type { StoreAccess } from '@dakly/contracts/team';

import { StoresService } from '../stores/stores.service';
import { TeamService } from '../team/team.service';
import { AutomationReviewRepository } from './automation-review.repository';
import { automationError } from './automations.errors';
import { AutomationsRepository } from './automations.repository';

@Injectable()
export class AutomationReviewService {
  constructor(
    @Inject(AutomationsRepository) private readonly workflows: AutomationsRepository,
    @Inject(AutomationReviewRepository) private readonly repository: AutomationReviewRepository,
    @Inject(StoresService) private readonly stores: StoresService,
    @Inject(TeamService) private readonly team: TeamService,
  ) {}

  async list(storeId: string, automationId: string): Promise<AutomationReviewList> {
    await this.findVisible(storeId, automationId);
    const { total, items } = await this.repository.list(storeId, automationId);
    return {
      total,
      items: items.map(({ graph, heldAt, ...item }) => {
        const step = graph.steps[item.stepKey];
        return {
          ...item,
          heldAt: heldAt!.toISOString(),
          text: step?.kind === 'send' ? step.message.text : '',
        };
      }),
    };
  }

  // Sending held messages is an approval, so the shop's approval setting covers it as it
  // covers publishing.
  async approve(
    storeId: string,
    automationId: string,
    input: AutomationReviewActionInput,
    access: StoreAccess,
  ): Promise<AutomationReviewResult> {
    await this.findVisible(storeId, automationId);
    const { onlyOwnersAndAdminsApprove } = await this.stores.sendingSettings(storeId);
    if (onlyOwnersAndAdminsApprove && !this.team.canApproveSends(access))
      throw automationError('AUTOMATION_APPROVAL_DENIED');
    return { count: await this.repository.approve(storeId, automationId, input.runIds) };
  }

  async cancel(
    storeId: string,
    automationId: string,
    input: AutomationReviewActionInput,
  ): Promise<AutomationReviewResult> {
    await this.findVisible(storeId, automationId);
    return { count: await this.repository.cancel(storeId, automationId, input.runIds) };
  }

  private async findVisible(storeId: string, automationId: string) {
    const automation = await this.workflows.find(storeId, automationId);
    if (!automation || automation.status === 'archived')
      throw automationError('AUTOMATION_NOT_FOUND');
  }
}
