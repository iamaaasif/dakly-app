import 'reflect-metadata';

import { describe, expect, it } from 'vitest';

import { FakeSmsDriver } from '@dakly/providers/sms/fake-sms-driver';

import { DueRemindersService } from '../due-book/due-reminders.service';
import { PaymentsService } from '../payments/payments.service';
import { SmsSendersService } from '../sms-senders/sms-senders.service';
import { SmsService } from './sms.service';

describe('release 1 SMS', () => {
  it('refuses delivery before the driver can send a message', async () => {
    const driver = new FakeSmsDriver();
    const sms = new SmsService(driver);

    await expect(
      sms.send({ to: '01712345678', text: 'Your order is ready.' }),
    ).rejects.toMatchObject({
      code: 'SMS_COMING_SOON',
    });
    expect(driver.messages).toEqual([]);
  });
});

describe('release 1 SMS requests', () => {
  it('refuses a sender registration before reading its documents', async () => {
    const senders = new SmsSendersService(null!, null!, null!, null!, null!);

    await expect(
      senders.request(
        'shop',
        { senderName: 'DHAKA', tradeLicenceFileId: 'trade', nidFileId: 'nid' },
        { kind: 'user', userId: 'owner' },
      ),
    ).rejects.toMatchObject({ code: 'SMS_COMING_SOON' });
  });

  it('refuses individual and overdue reminders before queueing', async () => {
    const reminders = new DueRemindersService(
      null!,
      null!,
      null!,
      null!,
      null!,
      null!,
      null!,
      null!,
    );
    await expect(reminders.remind('shop', 'customer', 'owner')).rejects.toMatchObject({
      code: 'SMS_COMING_SOON',
    });
    await expect(reminders.remindOverdue('shop', 'owner')).rejects.toMatchObject({
      code: 'SMS_COMING_SOON',
    });
  });

  it('refuses an SMS pack before persisting a payment intent', async () => {
    const payments = new PaymentsService(null!, null!, null!, null!, null!);
    await expect(
      payments.create('shop', {
        flow: 'billing',
        purpose: 'sms_pack',
        gateway: 'nagad',
        amountPoisha: 10000,
        expiresAt: new Date('2027-01-01'),
      }),
    ).rejects.toMatchObject({ code: 'SMS_COMING_SOON' });
  });
});
