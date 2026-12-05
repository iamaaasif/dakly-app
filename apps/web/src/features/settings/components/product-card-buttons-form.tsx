import { zodResolver } from '@hookform/resolvers/zod';
import { useForm, type UseFormReturn } from 'react-hook-form';

import {
  buildProductCardElement,
  defaultProductCardButtons,
  productCardButtonLabelLimit,
  productCardButtonsSchema,
  type ProductCardButtons,
} from '@dakly/contracts/product-card';
import { Button } from '@dakly/ui/button';
import { Card } from '@dakly/ui/card';
import { Input } from '@dakly/ui/input';

import { useChangeSettings } from '../api/change-settings';
import { ProductCardPreview } from '@/components/product-card-preview';
import { formError } from '@/lib/form-error';

const actions = ['order', 'sizes', 'human'] as const;

const example = {
  productId: 'preview',
  name: 'Sample product',
  variants: [
    { id: 'm', title: 'M', pricePoisha: 125000, inStock: true },
    { id: 'l', title: 'L', pricePoisha: 125000, inStock: true },
  ],
};

export function ProductCardButtonsForm({
  settings,
  editable,
}: {
  settings: ProductCardButtons;
  editable: boolean;
}) {
  const form = useForm({
    resolver: zodResolver(productCardButtonsSchema),
    defaultValues: settings,
  });
  const change = useChangeSettings();
  const card = buildProductCardElement({ ...example, buttonSettings: form.watch() });
  const submit = form.handleSubmit(async (productCardButtons) => {
    try {
      const saved = await change.mutateAsync({ productCardButtons });
      form.reset(saved.productCardButtons);
    } catch (error) {
      formError(error, form.setError);
    }
  });
  return (
    <Card>
      <section aria-labelledby="product-card-buttons" className="space-y-4">
        <h2 id="product-card-buttons" className="text-base font-semibold">
          Product card buttons
        </h2>
        <div className="grid items-start gap-4 sm:grid-cols-2">
          <form onSubmit={submit} className="space-y-3">
            <ButtonFields form={form} disabled={!editable || change.isPending} />
            {form.formState.errors.root?.server?.message ? (
              <p role="alert" className="text-sm text-danger">
                {form.formState.errors.root.server.message}
              </p>
            ) : null}
            {change.isSuccess && !form.formState.isDirty ? (
              <p role="status">Button settings saved.</p>
            ) : null}
            {editable ? (
              <Button type="submit" loading={change.isPending} disabled={!form.formState.isDirty}>
                Save buttons
              </Button>
            ) : null}
          </form>
          <ProductCardPreview
            name={example.name}
            card={card}
            note={
              card.buttons.length
                ? 'Preview for an in-stock product with two sizes.'
                : 'Chat sends product details without buttons.'
            }
          />
        </div>
      </section>
    </Card>
  );
}

function ButtonFields({
  form,
  disabled,
}: {
  form: UseFormReturn<ProductCardButtons>;
  disabled: boolean;
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3">
      {actions.map((action) => {
        const { label } = defaultProductCardButtons[action];
        const error = form.formState.errors[action]?.label?.message;
        return (
          <div key={action} className="space-y-1">
            <label className="flex min-h-8 items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="size-4 accent-action"
                {...form.register(`${action}.enabled`)}
              />
              Show {label}
            </label>
            <Input
              aria-label={`${label} button label`}
              aria-invalid={Boolean(error)}
              maxLength={productCardButtonLabelLimit}
              placeholder={label}
              {...form.register(`${action}.label`)}
            />
            {error ? (
              <p role="alert" className="text-sm text-danger">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
    </fieldset>
  );
}
