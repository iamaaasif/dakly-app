import { saveCustomerDetailsTool } from '@dakly/contracts/ai-agent-tools';

// The name a run gave to save_customer_details, kept beside the tool result so the score can read it.
export function savedNameArgument(argumentsJson: string) {
  const parsed = saveCustomerDetailsTool.input.safeParse(JSON.parse(argumentsJson) as unknown);
  return parsed.success ? parsed.data.name : null;
}

export function savedNameOf(toolResults: object[]) {
  const saved = toolResults.findLast((result) => 'savedName' in result);
  return saved && 'savedName' in saved ? { savedName: saved.savedName as string | null } : {};
}
