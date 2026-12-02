export type MetaPostingAccount = { accountId: string; accessToken: string };

export type MetaPost = {
  kind: 'post' | 'story';
  caption: string;
  linkUrl: string | null;
  photoUrls: string[];
};

export type InstagramContainerState = 'processing' | 'ready' | 'published' | 'failed';

// A count Meta does not report for this kind of post is null.
export type MetaPostMetrics = {
  reach: number | null;
  reactions: number | null;
  comments: number | null;
  shares: number | null;
  // Set when Meta rejected the insights request, so a wrong metric name shows up in the logs.
  rejectedInsights: string | null;
};

export type MetaPostRef = {
  kind: 'facebook_page' | 'instagram';
  externalPostId: string;
  isStory: boolean;
};

export type MetaPublishingDriver = {
  uploadFacebookPhotos(account: MetaPostingAccount, photoUrls: string[]): Promise<string[]>;
  publishFacebook(account: MetaPostingAccount, post: MetaPost, photoIds: string[]): Promise<string>;
  createInstagramContainer(account: MetaPostingAccount, post: MetaPost): Promise<string>;
  instagramContainerState(
    account: MetaPostingAccount,
    containerId: string,
  ): Promise<InstagramContainerState>;
  publishInstagram(account: MetaPostingAccount, containerId: string): Promise<string>;
  comment(account: MetaPostingAccount, postId: string, message: string): Promise<void>;
  postMetrics(account: MetaPostingAccount, post: MetaPostRef): Promise<MetaPostMetrics>;
  // Null when Meta gives no follower count for the account.
  accountFollowers(account: MetaPostingAccount): Promise<number | null>;
  // Null when Meta gives no address for the post.
  postPermalink(account: MetaPostingAccount, post: MetaPostRef): Promise<string | null>;
};

const messages = {
  auth_error: 'Meta rejected the account token',
  rejected: 'Meta rejected the request',
  retryable: 'Meta asked to retry the request',
  unavailable: 'Meta did not confirm the result',
};

export type MetaErrorDetail = { code: number; subcode: number | null; message: string };

export class MetaPublishingError extends Error {
  // Meta's own reason, kept off `message` so it never reaches an API response.
  constructor(
    readonly code: keyof typeof messages,
    readonly detail: MetaErrorDetail | null = null,
  ) {
    super(messages[code]);
  }
}
