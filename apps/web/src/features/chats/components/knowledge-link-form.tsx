import { zodResolver } from '@hookform/resolvers/zod';
import { FormProvider, useForm } from 'react-hook-form';
import { z } from 'zod';

import { knowledgeLinkSchema } from '@dakly/contracts/knowledge';
import { Button } from '@dakly/ui/button';
import { Dialog } from '@dakly/ui/dialog';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { useSaveKnowledgeLink } from '../api/knowledge-items';
import { formError } from '@/lib/form-error';

// Owners paste "urbantrend.com.bd/delivery" without the scheme; add it before the shared check.
const linkFormSchema = z.strictObject({
  url: z
    .string()
    .trim()
    .min(1, 'Paste the link to a page.')
    .transform((text) => (/^[a-z][a-z\d+.-]*:/i.test(text) ? text : `https://${text}`))
    .refine(
      (text) => knowledgeLinkSchema.safeParse(text).success,
      'Paste a web link, such as https://yourshop.com',
    ),
});

export function KnowledgeLinkForm({ onDone }: { onDone: () => void }) {
  const form = useForm({ resolver: zodResolver(linkFormSchema), defaultValues: { url: '' } });
  const save = useSaveKnowledgeLink();
  const submit = form.handleSubmit(async ({ url }) => {
    try {
      await save.mutateAsync(url);
      onDone();
    } catch (error) {
      formError(error, form.setError);
    }
  });
  return (
    <Dialog title="Add a website link" open closeDisabled={save.isPending} onClose={onDone}>
      <FormProvider {...form}>
        <form onSubmit={submit} aria-label="Add a website link" className="space-y-3">
          <p className="text-sm text-text-muted">
            Dakly reads this one page and uses it to answer questions about how your shop works.
            Prices, stock and discounts always come from your products, never from the page.
          </p>
          <FormField name="url" label="Page link">
            {(control) => (
              <Input
                {...control}
                autoFocus
                inputMode="url"
                placeholder="e.g. https://yourshop.com/delivery"
                {...form.register('url')}
              />
            )}
          </FormField>
          {form.formState.errors.root ? (
            <p role="alert" className="text-sm text-danger">
              {form.formState.errors.root.message}
            </p>
          ) : null}
          <div className="flex justify-end gap-2 border-t border-border pt-4">
            <Button variant="secondary" onClick={onDone} disabled={save.isPending}>
              Cancel
            </Button>
            <Button type="submit" loading={save.isPending}>
              Add link
            </Button>
          </div>
        </form>
      </FormProvider>
    </Dialog>
  );
}
