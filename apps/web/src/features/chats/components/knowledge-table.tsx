import { ArrowDownUp, Pencil, Search, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useState, type ReactNode } from 'react';

import type { KnowledgeItemResponse } from '@dakly/contracts/knowledge';
import { Button } from '@dakly/ui/button';
import { Checkbox } from '@dakly/ui/checkbox';
import { Dialog } from '@dakly/ui/dialog';
import { Input } from '@dakly/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@dakly/ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@dakly/ui/table';

import { knowledgeEditHref } from '../agent-tabs';
import { useDeleteKnowledgeItem } from '../api/knowledge-items';
import {
  knowledgeGroup,
  knowledgePageSize,
  knowledgeSorts,
  knowledgeTitle,
  knowledgeTypeFilters,
  sortLabels,
  typeFilterLabels,
  visibleKnowledge,
  type KnowledgeSort,
  type KnowledgeTypeFilter,
} from '../knowledge-rows';
import { KnowledgeItemStatus } from './knowledge-item-status';
import { formatShortDateTime } from '@/lib/format-date';
import { pluralize } from '@/lib/pluralize';

function useTableView(items: KnowledgeItemResponse[]) {
  const [search, setSearch] = useState('');
  const [type, setType] = useState<KnowledgeTypeFilter>('all');
  const [sort, setSort] = useState<KnowledgeSort>('newest');
  const [page, setPage] = useState(1);
  const rows = visibleKnowledge(items, { search, type, sort });
  const pages = Math.max(1, Math.ceil(rows.length / knowledgePageSize));
  const current = Math.min(page, pages);
  // A new search or type starts from the first page again.
  const restart = <Value,>(set: (value: Value) => void) => {
    return (value: Value) => {
      set(value);
      setPage(1);
    };
  };
  return {
    search,
    type,
    sort,
    rows,
    pages,
    current,
    shown: rows.slice((current - 1) * knowledgePageSize, current * knowledgePageSize),
    setSearch: restart(setSearch),
    setType: restart(setType),
    setSort,
    setPage,
  };
}

export function KnowledgeTable({
  items,
  canEdit,
}: {
  items: KnowledgeItemResponse[];
  canEdit: boolean;
}) {
  const view = useTableView(items);
  const [selected, setSelected] = useState<string[]>([]);
  const [deleting, setDeleting] = useState<KnowledgeItemResponse[]>([]);
  const { shown } = view;
  return (
    <section
      aria-label="Knowledge"
      className="overflow-hidden rounded-lg border border-border bg-surface"
    >
      <Toolbar view={view}>
        {canEdit && selected.length > 0 ? (
          <Button
            variant="danger"
            onClick={() => setDeleting(items.filter((item) => selected.includes(item.id)))}
          >
            Delete {selected.length} selected
          </Button>
        ) : null}
      </Toolbar>
      {view.rows.length === 0 ? (
        <p className="p-6 text-center text-text-muted">No knowledge matches that.</p>
      ) : (
        <KnowledgeRows
          shown={shown}
          canEdit={canEdit}
          selected={selected}
          onSelect={setSelected}
          onDelete={(item) => setDeleting([item])}
        />
      )}
      <Pager view={view} />
      {deleting.length > 0 ? (
        <DeleteDialog
          items={deleting}
          onDeleted={(ids) => setSelected((all) => all.filter((id) => !ids.includes(id)))}
          onDone={() => setDeleting([])}
        />
      ) : null}
    </section>
  );
}

type TableView = ReturnType<typeof useTableView>;

type SelectAllProps = {
  shown: KnowledgeItemResponse[];
  selected: string[];
  onChange: (selected: string[]) => void;
};

function SelectAll({ shown, selected, onChange }: SelectAllProps) {
  return (
    <Checkbox
      aria-label="Select all on this page"
      checked={shown.length > 0 && shown.every((item) => selected.includes(item.id))}
      onCheckedChange={(on) =>
        onChange(
          on === true
            ? [...new Set([...selected, ...shown.map((item) => item.id)])]
            : selected.filter((id) => !shown.some((item) => item.id === id)),
        )
      }
    />
  );
}

function Toolbar({ view, children }: { view: TableView; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border p-3">
      <div className="relative min-w-48 flex-1 md:max-w-80">
        <Search
          aria-hidden="true"
          size={16}
          strokeWidth={1.75}
          className="absolute top-1/2 left-3 -translate-y-1/2 text-text-muted"
        />
        <Input
          type="search"
          aria-label="Search knowledge"
          placeholder="Search knowledge..."
          className="pl-9"
          value={view.search}
          onChange={(event) => view.setSearch(event.target.value)}
        />
      </div>
      <div className="w-40">
        <Select
          value={view.type}
          onValueChange={(next) => view.setType(next as KnowledgeTypeFilter)}
        >
          <SelectTrigger aria-label="Type">
            <SelectValue>Type: {typeFilterLabels[view.type]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {knowledgeTypeFilters.map((name) => (
              <SelectItem key={name} value={name}>
                {typeFilterLabels[name]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="w-52">
        <Select value={view.sort} onValueChange={(next) => view.setSort(next as KnowledgeSort)}>
          <SelectTrigger aria-label="Sort">
            <span className="flex items-center gap-2">
              <ArrowDownUp aria-hidden="true" size={16} strokeWidth={1.75} />
              <SelectValue>Sort: {sortLabels[view.sort]}</SelectValue>
            </span>
          </SelectTrigger>
          <SelectContent>
            {knowledgeSorts.map((name) => (
              <SelectItem key={name} value={name}>
                {sortLabels[name]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {children}
    </div>
  );
}

function Pager({ view }: { view: TableView }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border p-3 text-sm text-text-muted">
      <span>
        Showing {pluralize(view.shown.length, 'item')} of {view.rows.length}
      </span>
      <div className="flex items-center gap-2">
        <Button
          variant="secondary"
          size="sm"
          disabled={view.current === 1}
          onClick={() => view.setPage(view.current - 1)}
        >
          Previous
        </Button>
        <span>
          Page {view.current} of {view.pages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={view.current === view.pages}
          onClick={() => view.setPage(view.current + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}

type KnowledgeRowsProps = {
  shown: KnowledgeItemResponse[];
  canEdit: boolean;
  selected: string[];
  onSelect: (selected: string[]) => void;
  onDelete: (item: KnowledgeItemResponse) => void;
};

function KnowledgeRows({ shown, canEdit, selected, onSelect, onDelete }: KnowledgeRowsProps) {
  const toggle = (id: string, on: boolean) =>
    onSelect(on ? [...selected, id] : selected.filter((each) => each !== id));
  return (
    <Table bare>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            {canEdit ? <SelectAll shown={shown} selected={selected} onChange={onSelect} /> : null}
          </TableHead>
          <TableHead className="uppercase">Title</TableHead>
          <TableHead className="uppercase">Type</TableHead>
          <TableHead className="uppercase">Last updated</TableHead>
          <TableHead className="text-right uppercase">Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {shown.map((item) => (
          <KnowledgeRow
            key={item.id}
            item={item}
            canEdit={canEdit}
            checked={selected.includes(item.id)}
            onCheck={(on) => toggle(item.id, on)}
            onDelete={() => onDelete(item)}
          />
        ))}
      </TableBody>
    </Table>
  );
}

type KnowledgeRowProps = {
  item: KnowledgeItemResponse;
  canEdit: boolean;
  checked: boolean;
  onCheck: (on: boolean) => void;
  onDelete: () => void;
};

function KnowledgeRow({ item, canEdit, checked, onCheck, onDelete }: KnowledgeRowProps) {
  const title = knowledgeTitle(item);
  return (
    <TableRow>
      <TableCell>
        {canEdit ? (
          <Checkbox
            aria-label={`Select ${title}`}
            checked={checked}
            onCheckedChange={(on) => onCheck(on === true)}
          />
        ) : null}
      </TableCell>
      <TableCell className="max-w-80">
        <span className="block truncate font-semibold">{title}</span>
        <KnowledgeItemStatus item={item} />
      </TableCell>
      <TableCell>{typeFilterLabels[knowledgeGroup(item)]}</TableCell>
      <TableCell>{formatShortDateTime(item.updatedAt)}</TableCell>
      <TableCell>
        <div className="flex items-center justify-end gap-1">
          {canEdit && knowledgeGroup(item) === 'answer' ? (
            <Link
              href={knowledgeEditHref(item.id)}
              aria-label={`Edit ${title}`}
              className="flex size-8 items-center justify-center rounded-md text-text-muted hover:bg-surface-muted"
            >
              <Pencil aria-hidden="true" size={16} strokeWidth={1.75} />
            </Link>
          ) : null}
          {canEdit ? (
            <Button
              variant="secondary"
              className="min-h-8 min-w-8 border-0 bg-surface-hover p-0 text-text-muted"
              aria-label={`Delete ${title}`}
              onClick={onDelete}
            >
              <Trash2 aria-hidden="true" size={16} strokeWidth={1.75} />
            </Button>
          ) : null}
        </div>
      </TableCell>
    </TableRow>
  );
}

type DeleteFailure = { item: KnowledgeItemResponse; message: string };

type DeleteDialogProps = {
  items: KnowledgeItemResponse[];
  onDeleted: (ids: string[]) => void;
  onDone: () => void;
};

// A delete that fails keeps the dialog open and says which items stayed and why.
function DeleteDialog({ items, onDeleted, onDone }: DeleteDialogProps) {
  const remove = useDeleteKnowledgeItem();
  const [left, setLeft] = useState(items);
  const [failures, setFailures] = useState<DeleteFailure[]>([]);
  const confirm = async () => {
    const failed: DeleteFailure[] = [];
    const deleted: string[] = [];
    for (const item of left) {
      try {
        await remove.mutateAsync(item.id);
        deleted.push(item.id);
      } catch (error) {
        failed.push({ item, message: error instanceof Error ? error.message : 'It did not work.' });
      }
    }
    onDeleted(deleted);
    if (failed.length === 0) return onDone();
    setLeft(failed.map((failure) => failure.item));
    setFailures(failed);
  };
  return (
    <Dialog
      title={left.length === 1 ? 'Delete this knowledge?' : `Delete ${left.length} items?`}
      open
      closeDisabled={remove.isPending}
      onClose={onDone}
    >
      <p>Dakly will forget what it learned from {left.length === 1 ? 'it' : 'them'}.</p>
      {failures.length > 0 ? (
        <div role="alert" className="space-y-1 text-danger">
          <p className="font-medium">
            {failures.length} of {items.length} could not be deleted:
          </p>
          <ul className="list-disc pl-5 text-sm">
            {failures.map((failure) => (
              <li key={failure.item.id}>
                {knowledgeTitle(failure.item)}: {failure.message}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="flex justify-end gap-2 border-t border-border pt-4">
        <Button variant="secondary" onClick={onDone} disabled={remove.isPending}>
          {failures.length > 0 ? 'Close' : 'Keep it'}
        </Button>
        <Button variant="danger" loading={remove.isPending} onClick={() => void confirm()}>
          {failures.length > 0 ? 'Try again' : 'Delete'}
        </Button>
      </div>
    </Dialog>
  );
}
