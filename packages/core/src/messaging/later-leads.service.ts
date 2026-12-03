import { Inject, Injectable } from '@nestjs/common';

import { LaterLeadsRepository, type LaterLeadSchedule } from './later-leads.repository';

@Injectable()
export class LaterLeadsService {
  constructor(@Inject(LaterLeadsRepository) private readonly leads: LaterLeadsRepository) {}

  record(storeId: string, id: string, schedule: LaterLeadSchedule) {
    return this.leads.record(storeId, id, schedule);
  }

  due(storeId: string, id: string, now: Date) {
    return this.leads.due(storeId, id, now);
  }

  finish(storeId: string, id: string, messageId: string, now: Date) {
    return this.leads.finish(storeId, id, messageId, now);
  }

  isCurrent(storeId: string, id: string, messageId: string) {
    return this.leads.stillCurrent(storeId, id, [messageId, '']);
  }

  dueIds(now: Date) {
    return this.leads.dueIds(now);
  }
}
