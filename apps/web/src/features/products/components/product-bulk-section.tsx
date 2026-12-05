import dynamic from 'next/dynamic';

import { type useBulkSelection } from '../use-bulk-selection';
import { ProductBulkBar } from './product-bulk-bar';
import { ProductBulkUndo } from './product-bulk-undo';

const ProductBulkPanel = dynamic(() =>
  import('./product-bulk-panel').then((m) => m.ProductBulkPanel),
);

export function ProductBulkSection({ bulk }: { bulk: ReturnType<typeof useBulkSelection> }) {
  const { selected, editing, clear } = bulk;
  if (!bulk.selection) return null;
  return (
    <>
      <ProductBulkUndo />
      {selected.size ? (
        <ProductBulkBar count={selected.size} onEdit={bulk.startEditing} onClear={clear} />
      ) : null}
      {editing && selected.size ? (
        <ProductBulkPanel
          products={[...selected.values()]}
          preset={editing.preset}
          onClose={clear}
        />
      ) : null}
    </>
  );
}
