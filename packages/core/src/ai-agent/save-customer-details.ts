import { saveCustomerDetailsTool } from '@dakly/contracts/ai-agent-tools';
import { ownNameSchema } from '@dakly/contracts/contact-name';

import type { ContactIdentitiesService } from '../contacts/contact-identities.service';
import type { ContactMatchSuggestionsService } from '../contacts/contact-match-suggestions.service';
import type { ToolScope } from './tool-scope';

// Website visitors only: the model's tool list leaves it out for other channels, and this check
// holds even if a call arrives anyway. The contact comes from the scope, never from an argument.
export async function saveCustomerDetails(
  services: { identities: ContactIdentitiesService; phones: ContactMatchSuggestionsService },
  { storeId, contactId, chat }: ToolScope,
  raw: unknown,
) {
  const { name, phone } = saveCustomerDetailsTool.input.parse(raw);
  if (chat?.channel !== 'website') return { error: 'NOT_A_WEBSITE_CHAT' };
  const ownName = name === null ? undefined : ownNameSchema.safeParse(name);
  if (ownName && !ownName.success) return { error: 'INVALID_ARGUMENTS' };
  if (ownName?.success) await services.identities.recordOwnName(storeId, contactId, ownName.data);
  if (phone)
    await services.phones.captureOwnPhone(storeId, {
      contactId,
      phone,
      conversationId: chat.conversationId,
    });
  // The answer never says whether the profile already had a name or another profile has the number.
  return { saved: true };
}
