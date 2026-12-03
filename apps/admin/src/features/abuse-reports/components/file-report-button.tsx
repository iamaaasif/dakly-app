'use client';
import { useState } from 'react';

import { Button } from '@dakly/ui/button';

import { FileReportDialog } from './file-report-dialog';

export function FileReportButton({ storeId }: { storeId: string }) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setSaved(false);
          setOpen(true);
        }}
      >
        File abuse report
      </Button>
      {saved ? (
        <p role="status" className="text-sm text-success">
          Report filed.
        </p>
      ) : null}
      {open ? (
        <FileReportDialog
          storeId={storeId}
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            setSaved(true);
          }}
        />
      ) : null}
    </>
  );
}
