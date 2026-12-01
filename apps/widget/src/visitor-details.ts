import type { WebsiteChatIdentifyInput } from '@dakly/contracts/website-chat';

const MAX_NAME = 60;
const MAX_EMAIL = 254;
const MAX_PHONE = 20;

function text(value: unknown, max: number) {
  return typeof value === 'string' && value.trim() && value.trim().length <= max
    ? value.trim()
    : undefined;
}

// What a shop's page may pass. A field that is not plain text of a sane size is dropped here so one
// wrong field does not cost the rest; the server checks again and has the final say.
export function parseVisitorDetails(raw: unknown): WebsiteChatIdentifyInput | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const source = raw as Record<string, unknown>;
  const name = text(source.name, MAX_NAME);
  const email = text(source.email, MAX_EMAIL);
  const phone = text(source.phone, MAX_PHONE);
  const details = {
    ...(name ? { name } : {}),
    ...(email?.includes('@') ? { email } : {}),
    ...(phone ? { phone } : {}),
  };
  return Object.keys(details).length > 0 ? details : undefined;
}

// The one-line API on the shop's page, in the style of a command queue:
//   window.dakly = window.dakly || []; dakly.push(['identify', { name, email, phone }]);
// Lines pushed before the widget loaded run first; later ones run as they are pushed.
export function installCommands(
  target: { dakly?: unknown[] },
  identify: (details: WebsiteChatIdentifyInput) => void,
) {
  const run = (command: unknown) => {
    if (!Array.isArray(command) || command[0] !== 'identify') return;
    const details = parseVisitorDetails(command[1]);
    if (details) identify(details);
  };
  const queue = Array.isArray(target.dakly) ? target.dakly : [];
  target.dakly = queue;
  for (const command of queue.splice(0)) run(command);
  queue.push = (...commands: unknown[]) => {
    commands.forEach(run);
    return queue.length;
  };
}
