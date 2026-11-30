'use client';
import { zodResolver } from '@hookform/resolvers/zod';
import { ChevronRight } from 'lucide-react';
import { useForm } from 'react-hook-form';

import { Button } from '@dakly/ui/button';

import { useCreateFirstShop } from '../api/create-first-shop';
import { firstShopInput } from '../first-shop';
import { authButtonClass } from './auth-control-class';
import { BusinessFields, businessSchema } from './sign-up-business-step';
import { formError } from '@/lib/form-error';

// The account already exists from Google, so this step only creates the first shop.
export function GoogleBusinessStep({ name }: { name: string }) {
  const form = useForm({
    resolver: zodResolver(businessSchema),
    defaultValues: { name, businessName: '', websiteUrl: '' },
  });
  const createShop = useCreateFirstShop();
  const errors = form.formState.errors;
  return (
    <form
      method="post"
      className="space-y-5.5"
      onSubmit={form.handleSubmit(async ({ businessName, websiteUrl, offering }) => {
        try {
          await createShop.mutateAsync(
            firstShopInput({ businessName, websiteUrl: websiteUrl || undefined, offering }),
          );
          window.location.replace('/dashboard');
        } catch (error) {
          formError(error, form.setError);
        }
      })}
    >
      <BusinessFields form={form} showPhone={false} nameLocked />
      {errors.root ? (
        <p role="alert" className="text-danger">
          {errors.root.message}
        </p>
      ) : null}
      <Button
        type="submit"
        loading={createShop.isPending || form.formState.isSubmitSuccessful}
        className={authButtonClass}
      >
        Create a free account
        <ChevronRight aria-hidden="true" size={16} />
      </Button>
      <p className="text-center text-sm text-text-muted">
        You can change these details any time in Settings.
      </p>
    </form>
  );
}
