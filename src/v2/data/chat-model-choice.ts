import { useCallback, useEffect, useState } from 'react';
import { choiceOf, clearedFields, metaFields, sameChoice, type ChatModelChoice } from '../lib/chat-model-choice';
import { useFeature } from './features';
import { useWorkspace, type ChatRow } from './workspace';

/** #223 The model choice of the open chat (a free chat, or a project chat: PR B). It holds one only where the server says it honours it (`perChatModel`) and the
 *  caller says the chat may (`ready`); otherwise `choice` is null and `enabled` is false, so the picker stays as it was and no request carries the fields.
 *  A pick on a chat the server already lists is saved on it at once; a pick on a new chat is kept here and saved with its first message (use-chat.ts), so nothing
 *  is written for a chat that is never sent. `clear` takes the chat's own choice away: it follows its project (or the default) again. Neither ever touches
 *  the project's own saved settings. */
export function useChatModelChoice(chatId: string, row: ChatRow | null, ready: boolean): { enabled: boolean; choice: ChatModelChoice | null; choose: (choice: ChatModelChoice) => void; clear: () => void } {
  const { patchChat } = useWorkspace();
  const flag = useFeature('perChatModel').on;
  const enabled = flag && ready;
  const [pick, setPick] = useState<{ chatId: string; choice: ChatModelChoice | null } | null>(null);
  const saved = choiceOf(row);
  // The saved copy catches up with the pick (or another device changed it): the saved one is the truth again.
  const savedKey = saved ? `${saved.routing}:${saved.routing === 'manual' ? saved.model : ''}` : '';
  useEffect(() => { if (pick && (pick.chatId !== chatId || sameChoice(saved, pick.choice))) setPick(null); }, [chatId, pick, savedKey]);
  const choice = !enabled ? null : pick && pick.chatId === chatId ? pick.choice : saved;
  const choose = useCallback((next: ChatModelChoice) => {
    setPick({ chatId, choice: next });
    if (row) void patchChat(row, metaFields(next, row)).catch(() => undefined);
  }, [chatId, patchChat, row]);
  const clear = useCallback(() => {
    setPick({ chatId, choice: null });
    if (row && choiceOf(row)) void patchChat(row, clearedFields()).catch(() => undefined);
  }, [chatId, patchChat, row]);
  return { enabled, choice, choose, clear };
}
