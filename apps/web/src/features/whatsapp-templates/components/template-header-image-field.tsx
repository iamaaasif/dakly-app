import { ImagePlus } from 'lucide-react';
import { useRef, useState } from 'react';

import { templateHeaderImageSchema } from '@dakly/contracts/whatsapp-templates';
import { Button } from '@dakly/ui/button';

// Meta wants a sample picture to review; it is uploaded when the template is sent.
export function HeaderImageField({
  file,
  onChange,
}: {
  file: File | null;
  onChange: (file: File | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2">
      <p className="text-sm font-medium">
        Header picture <span className="font-normal text-text-muted">(optional)</span>
      </p>
      <p className="text-xs text-text-muted">
        A JPEG or PNG up to 5 MB shown above the message. Campaigns send their own picture in its
        place.
      </p>
      <input
        ref={input}
        type="file"
        accept="image/jpeg,image/png"
        aria-label="Header picture"
        className="sr-only"
        tabIndex={-1}
        onChange={(event) => {
          const chosen = event.target.files?.[0];
          event.target.value = '';
          if (!chosen) return;
          const parsed = templateHeaderImageSchema.safeParse({
            contentType: chosen.type,
            sizeBytes: chosen.size,
          });
          setError(parsed.success ? null : 'Choose a JPEG or PNG picture up to 5 MB.');
          if (parsed.success) onChange(chosen);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => input.current?.click()}>
          <ImagePlus aria-hidden="true" size={16} /> {file ? 'Change picture' : 'Add picture'}
        </Button>
        {file ? (
          <>
            <span className="min-w-0 truncate text-sm">{file.name}</span>
            <Button variant="secondary" onClick={() => onChange(null)}>
              Remove picture
            </Button>
          </>
        ) : null}
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}
