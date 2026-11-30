import { TabCount, Tabs, TabsList, TabsTrigger } from '@dakly/ui/tabs';

import type { MyPostsTab } from '../use-my-posts-params';

type MyPostsTabsProps = {
  tab: MyPostsTab;
  counts: Record<MyPostsTab, number>;
  onTab: (tab: MyPostsTab) => void;
};

const tabs = [
  { value: 'published', label: 'Published' },
  { value: 'draft', label: 'Drafts' },
  { value: 'calendar', label: 'Calendar' },
] as const;

export function MyPostsTabs({ tab, counts, onTab }: MyPostsTabsProps) {
  return (
    <Tabs value={tab} onValueChange={(value) => onTab(value as MyPostsTab)}>
      <TabsList aria-label="My posts" className="gap-0 px-2 md:gap-1 md:px-4">
        {tabs.map(({ value, label }) => (
          <TabsTrigger key={value} value={value}>
            {label}
            <TabCount>{counts[value]}</TabCount>
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
}
