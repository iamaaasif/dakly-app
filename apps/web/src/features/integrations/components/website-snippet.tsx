import { useState } from 'react';

import { Button } from '@dakly/ui/button';

// The script is served from this site and calls the API through the same address.
export function snippetFor(siteKey: string, origin: string) {
  return `<script src="${origin}/widget.js" data-site-key="${siteKey}" data-api="${origin}/api" async></script>`;
}

export function WebsiteSnippet({ siteKey }: { siteKey: string }) {
  const [copied, setCopied] = useState(false);
  const snippet = snippetFor(siteKey, window.location.origin);
  return (
    <div className="space-y-2">
      <p className="text-sm">
        Paste this just before the closing <code>&lt;/body&gt;</code> tag of every page where you
        want the chat. This key is shown once; if you lose it, make a new one.
      </p>
      <pre className="overflow-x-auto rounded-md border border-border bg-surface-muted p-3 text-xs">
        <code>{snippet}</code>
      </pre>
      <Button
        variant="secondary"
        onClick={() => {
          void navigator.clipboard.writeText(snippet).then(() => setCopied(true));
        }}
      >
        {copied ? 'Copied' : 'Copy code'}
      </Button>
    </div>
  );
}
