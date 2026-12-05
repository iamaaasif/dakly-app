'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useFormContext, useWatch } from 'react-hook-form';

import type {
  AnnouncementPlanChoices,
  ScheduleAnnouncementInput,
} from '@dakly/contracts/admin-announcements';
import type { AdminShopListResponse } from '@dakly/contracts/admin-shops';
import { Button } from '@dakly/ui/button';
import { FormField } from '@dakly/ui/form-field';
import { Input } from '@dakly/ui/input';

import { adminApi } from '@/lib/api-client';
import { shopsKeys } from '@/lib/shops-keys';
import { ListSkeleton } from '@/platform/layout/staff-skeleton';

export const announcementSelectClass =
  'min-h-10 w-full rounded-md border border-input-border bg-surface px-3 py-2 text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:bg-surface-muted aria-invalid:border-danger';

export function AnnouncementAudienceFields() {
  const { control, register } = useFormContext<ScheduleAnnouncementInput>();
  const kind = useWatch({ control, name: 'audience.kind' });
  return (
    <>
      <FormField name="audience.kind" label="Audience">
        {(label) => (
          <select {...label} {...register('audience.kind')} className={announcementSelectClass}>
            <option value="all">All shops</option>
            <option value="plan">Shops on a plan</option>
            <option value="shops">Selected shops</option>
          </select>
        )}
      </FormField>
      {kind === 'plan' ? <AnnouncementPlanField /> : null}
      {kind === 'shops' ? <AnnouncementShopsField /> : null}
    </>
  );
}

export function useAnnouncementPlans() {
  return useQuery({
    queryKey: ['announcement-plans'],
    queryFn: () => adminApi<AnnouncementPlanChoices>('announcements/plans'),
  });
}

function AnnouncementPlanField() {
  const { register } = useFormContext<ScheduleAnnouncementInput>();
  const plans = useAnnouncementPlans();
  if (plans.isPending) return <ListSkeleton label="Loading plans…" />;
  if (plans.isError)
    return (
      <Button variant="secondary" onClick={() => plans.refetch()}>
        Retry plans
      </Button>
    );
  if (!plans.data.plans.length) return <p>No plans are available.</p>;
  return (
    <FormField name="audience.planId" label="Plan">
      {(label) => (
        <select {...label} {...register('audience.planId')} className={announcementSelectClass}>
          <option value="">Choose a plan</option>
          {plans.data.plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name}
            </option>
          ))}
        </select>
      )}
    </FormField>
  );
}

function AnnouncementShopsField() {
  const { control } = useFormContext<ScheduleAnnouncementInput>();
  const [search, setSearch] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const shops = useAnnouncementShops(search.trim());
  return (
    <Controller
      name="audience.storeIds"
      control={control}
      defaultValue={[]}
      render={({ field }) => (
        <FormField name={field.name} label="Find shops">
          {(label) => (
            <div className="space-y-2">
              <Input
                {...label}
                ref={field.ref}
                value={search}
                maxLength={100}
                onChange={(event) => setSearch(event.target.value)}
              />
              <SelectedShops
                ids={field.value}
                names={names}
                onRemove={(id) => field.onChange(field.value.filter((value) => value !== id))}
              />
              {shops.isPending ? <ListSkeleton label="Loading shops…" /> : null}
              {shops.isError ? (
                <Button variant="secondary" onClick={() => shops.refetch()}>
                  Retry shops
                </Button>
              ) : null}
              {shops.data ? (
                <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2">
                  {shops.data.rows.map((shop) => (
                    <li key={shop.storeId}>
                      <Button
                        variant="secondary"
                        disabled={field.value.includes(shop.storeId) || field.value.length >= 100}
                        onClick={() => {
                          setNames((previous) => ({ ...previous, [shop.storeId]: shop.name }));
                          field.onChange([...field.value, shop.storeId]);
                        }}
                      >
                        Add {shop.name}
                      </Button>
                    </li>
                  ))}
                  {!shops.data.rows.length ? <li>No shops match the search.</li> : null}
                </ul>
              ) : null}
            </div>
          )}
        </FormField>
      )}
    />
  );
}

function SelectedShops({
  ids,
  names,
  onRemove,
}: {
  ids: string[];
  names: Record<string, string>;
  onRemove: (id: string) => void;
}) {
  return (
    <ul className="flex flex-wrap gap-2">
      {ids.map((id) => (
        <li key={id}>
          <Button variant="secondary" onClick={() => onRemove(id)}>
            Remove {names[id] ?? id}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function useAnnouncementShops(search: string) {
  const query = new URLSearchParams(search ? { search } : {}).toString();
  return useQuery({
    queryKey: [...shopsKeys.list(query), false],
    queryFn: () => adminApi<AdminShopListResponse>(`stores?${query}`),
  });
}
