import { CirclePlus, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { useController } from 'react-hook-form';

import type { ProductFormValues } from '@dakly/contracts/products';
import { Button } from '@dakly/ui/button';
import { Input } from '@dakly/ui/input';
import { Label } from '@dakly/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';

import { useCreateProductBrand, useCreateProductCategory } from '../api/create-product-list-item';
import { categoryOptions, useProductBrands, useProductCategories } from '../api/get-categories';

const ADD_NEW = '__new__';
const NONE = '__none__';

export function ProductCategoryField({ onPage }: { onPage?: boolean }) {
  const { field } = useController<ProductFormValues, 'categoryId'>({ name: 'categoryId' });
  const { data } = useProductCategories();
  const create = useCreateProductCategory();
  return (
    <ListPicker
      noun="category"
      onPage={onPage}
      options={categoryOptions(data?.items ?? [])}
      value={field.value ?? null}
      onChange={field.onChange}
      pending={create.isPending}
      onCreate={(name, done) =>
        create.mutate({ name, parentId: null }, { onSuccess: ({ id }) => done(id) })
      }
    />
  );
}

export function ProductBrandField({ onPage }: { onPage?: boolean }) {
  const { field } = useController<ProductFormValues, 'brandId'>({ name: 'brandId' });
  const { data } = useProductBrands();
  const create = useCreateProductBrand();
  return (
    <ListPicker
      noun="brand"
      onPage={onPage}
      options={(data?.items ?? []).map(({ id, name }) => ({ value: id, label: name }))}
      value={field.value ?? null}
      onChange={field.onChange}
      pending={create.isPending}
      onCreate={(name, done) => create.mutate({ name }, { onSuccess: ({ id }) => done(id) })}
    />
  );
}

type ListPickerProps = {
  noun: 'category' | 'brand';
  onPage?: boolean;
  options: { value: string; label: string }[];
  value: string | null;
  onChange: (value: string | null) => void;
  pending: boolean;
  onCreate: (name: string, done: (id: string) => void) => void;
};

// A choice from the shop's own list, with a way to add an item without leaving the form.
function ListPicker(props: ListPickerProps) {
  const { noun, onChange, pending, onCreate } = props;
  const id = useId();
  const [name, setName] = useState<string | null>(null);
  if (name !== null)
    return (
      <NewItem
        id={id}
        noun={noun}
        name={name}
        pending={pending}
        onName={setName}
        onCancel={() => setName(null)}
        onAdd={() =>
          onCreate(name.trim(), (created) => {
            onChange(created);
            setName(null);
          })
        }
      />
    );
  return <ListChoice {...props} id={id} onAdd={() => setName('')} />;
}

type ListChoiceProps = Pick<
  ListPickerProps,
  'noun' | 'onPage' | 'options' | 'value' | 'onChange'
> & {
  id: string;
  onAdd: () => void;
};

function ListChoice({ id, noun, onPage, options, value, onChange, onAdd }: ListChoiceProps) {
  const inline = onPage && noun === 'brand';
  let label = noun === 'brand' ? 'Brand' : 'Category';
  if (onPage && noun === 'category') label = 'Categories';
  return (
    <div className={inline ? 'flex min-w-0 items-center gap-2' : 'space-y-1.5'}>
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value ?? NONE}
        onValueChange={(next) => {
          if (next === ADD_NEW) onAdd();
          else onChange(next === NONE ? null : next);
        }}
      >
        <SelectTrigger
          id={id}
          className={
            inline
              ? 'w-auto max-w-full border-transparent bg-transparent px-2 hover:bg-surface-muted'
              : undefined
          }
        >
          <ListChoiceValue noun={noun} showAdd={Boolean(onPage && !value)} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NONE}>No {noun}</SelectItem>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
          <SelectItem value={ADD_NEW}>+ New {noun}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function ListChoiceValue({ noun, showAdd }: { noun: ListPickerProps['noun']; showAdd: boolean }) {
  if (!showAdd) return <SelectValue />;
  return (
    <SelectValue>
      {noun === 'brand' ? (
        <Plus aria-hidden="true" size={18} />
      ) : (
        <span className="inline-flex items-center gap-1.5 rounded-md bg-surface-muted px-2 py-0.5 text-sm">
          <CirclePlus aria-hidden="true" size={15} />
          Add categories
        </span>
      )}
    </SelectValue>
  );
}

type NewItemProps = {
  id: string;
  noun: string;
  name: string;
  pending: boolean;
  onName: (name: string) => void;
  onAdd: () => void;
  onCancel: () => void;
};

// Not a form element: it sits inside the product form, and Enter must not save the product.
function NewItem({ id, noun, name, pending, onName, onAdd, onCancel }: NewItemProps) {
  const canAdd = Boolean(name.trim()) && !pending;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>New {noun}</Label>
      <Input
        id={id}
        autoFocus
        value={name}
        onChange={(event) => onName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          if (canAdd) onAdd();
        }}
      />
      <div className="flex gap-2">
        <Button disabled={!canAdd} onClick={onAdd}>
          Add
        </Button>
        <Button variant="secondary" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
