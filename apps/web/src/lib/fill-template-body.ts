// The template body with each value in place; a value not filled in yet leaves {{n}} showing.
export function fillTemplateBody(body: string, values: (string | undefined)[]): string {
  return body.replace(/\{\{(\d+)\}\}/g, (placeholder, number: string) => {
    return values[Number(number) - 1]?.trim() || placeholder;
  });
}
