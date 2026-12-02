import { adProductsVersion } from './ad-context';
import { productsInChatVersion } from './chat-memory';
import { whatsappTextOnlyV1 } from './prompts/whatsapp-text-only.v1';

// A run that was shown the products block records its version with the reply prompt's.
export function promptWith(
  prompt: { version: string; instructions: string },
  inChat: object | undefined,
  ad: object | undefined,
  channel: string | undefined,
) {
  const whatsapp = channel === 'whatsapp';
  const parts = [
    prompt.version,
    ...(inChat ? [productsInChatVersion] : []),
    ...(ad ? [adProductsVersion] : []),
    ...(whatsapp ? [whatsappTextOnlyV1.version] : []),
  ];
  const instructions = whatsapp
    ? `${prompt.instructions}\n${whatsappTextOnlyV1.instructions}`
    : prompt.instructions;
  return { ...prompt, instructions, version: parts.join('+') };
}
