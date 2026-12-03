import { releaseOneMessagingChannels } from '@dakly/contracts/channels';

export const smsAvailable = releaseOneMessagingChannels.includes('sms');
