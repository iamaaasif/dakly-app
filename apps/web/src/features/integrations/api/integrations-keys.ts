export const integrationsKeys = {
  all: ['integrations'] as const,
  connections: (tag: string | undefined) => ['integrations', 'connections', tag] as const,
  website: (tag: string | undefined) => ['integrations', 'website', tag] as const,
  whatsappSignup: (tag: string | undefined) => ['integrations', 'whatsapp-signup', tag] as const,
  smsSenders: (tag: string | undefined) => ['integrations', 'sms-senders', tag] as const,
};
