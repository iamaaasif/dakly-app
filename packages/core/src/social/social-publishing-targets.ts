import type { MetaPostingAccount } from '@dakly/providers/social/meta-publishing-driver';

import type { SocialRepository } from './social.repository';

export type JobTarget = Parameters<SocialRepository['findPublishTarget']>[1];
export type PendingPost = NonNullable<Awaited<ReturnType<SocialRepository['findPublishTarget']>>>;
export type PublishingTarget = PendingPost['target'];
export type Changes = Parameters<SocialRepository['updatePublishTarget']>[2];
export type AccountKind = 'facebook_page' | 'instagram';
export type PostingAuthorization = {
  account: MetaPostingAccount;
  kind: AccountKind;
  verifyToken: () => Promise<void>;
};
