import { ChatRowsLoading } from '@/features/chats/components/chat-rows-loading';

// Shown at once on navigation, so the click feels instant while the page loads.
export default function ChatsLoading() {
  return (
    <main data-full-width className="min-h-0 flex-1 bg-surface lg:max-w-85">
      <ChatRowsLoading />
    </main>
  );
}
