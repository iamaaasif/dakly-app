import { useState } from 'react';

import type { ConversationResponse } from '@dakly/contracts/chats';
import type { ConfirmProductPhotoInput } from '@dakly/contracts/products';

import { useAddNote, useSendReply } from '../api/conversation-thread';
import { replyWindow } from '../reply-window';

export const conversationReplyMaxLength = 2000;

export type ComposerMode = 'reply' | 'note';
export type AttachedPhoto = { name: string; upload: ConfirmProductPhotoInput };

// Each tab keeps its own draft, and a reply can carry one photo. A failed send puts both back.
export function useComposerDrafts(id: string, conversation: ConversationResponse | undefined) {
  const [mode, setMode] = useState<ComposerMode>('reply');
  const [drafts, setDrafts] = useState({ reply: '', note: '' });
  const [photo, setPhoto] = useState<AttachedPhoto>();
  const sendReply = useSendReply(id);
  const addNote = useAddNote(id);
  const window = replyWindow(conversation ?? { channel: 'messenger', windowExpiresAt: null });
  const replyOpen = window.state === 'open' || window.state === 'human-agent';
  const sending = mode === 'reply' ? sendReply : addNote;
  const blocked = mode === 'reply' && !replyOpen;
  const attached = mode === 'reply' ? photo : undefined;
  const changeDraft = (target: ComposerMode, change: (draft: string) => string) =>
    setDrafts((previous) => ({ ...previous, [target]: change(previous[target]) }));

  function quoteReply(body: string) {
    const quoted = body
      .split('\n')
      .map((line) => '> ' + line)
      .join('\n');
    setMode('reply');
    changeDraft('reply', (draft) => {
      const room = conversationReplyMaxLength - draft.length - 2;
      return room > 2 ? quoted.slice(0, room).trimEnd() + '\n\n' + draft : draft;
    });
  }

  function send() {
    const body = drafts[mode].trim();
    if ((!body && !attached) || blocked || sending.isPending) return;
    const target = mode;
    const restoreText = () => changeDraft(target, () => body);
    changeDraft(target, () => '');
    if (target === 'note') return addNote.mutate(body, { onError: restoreText });
    setPhoto(undefined);
    sendReply.mutate(
      { body, photo: attached?.upload },
      {
        onError: () => {
          restoreText();
          setPhoto(attached);
        },
      },
    );
  }

  return {
    mode,
    setMode,
    text: drafts[mode],
    replyText: drafts.reply,
    changeDraft,
    photo: attached,
    setPhoto,
    send,
    quoteReply,
    sending,
    sendReply,
    blocked,
    replyOpen,
    window,
  };
}
