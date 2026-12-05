import { PanelLeftOpen, PanelLeftClose } from 'lucide-react';

export function CollapseNavigation({
  collapsed,
  onCollapse,
}: {
  collapsed?: boolean;
  onCollapse: () => void;
}) {
  return (
    <button
      type="button"
      className="grid size-10 shrink-0 place-items-center rounded-md text-text-muted hover:bg-surface-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus max-md:size-11"
      onClick={onCollapse}
      aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}
      title={collapsed ? 'Expand navigation' : undefined}
      aria-expanded={!collapsed}
    >
      {collapsed ? (
        <PanelLeftOpen aria-hidden="true" size={20} strokeWidth={1.75} className="shrink-0" />
      ) : (
        <PanelLeftClose aria-hidden="true" size={20} strokeWidth={1.75} className="shrink-0" />
      )}
    </button>
  );
}
