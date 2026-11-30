import { Inject, Injectable } from '@nestjs/common';

import type { CampaignChannelReachResponse } from '@dakly/contracts/campaigns';

import { ContactListService } from '../contacts/contact-list.service';

@Injectable()
export class CampaignChannelReachService {
  constructor(@Inject(ContactListService) private readonly contacts: ContactListService) {}

  async reach(storeId: string): Promise<CampaignChannelReachResponse> {
    const { whatsapp, sms, messenger, instagram } = await this.contacts.consentedCounts(storeId);
    return { whatsapp, sms, messenger, instagram };
  }
}
