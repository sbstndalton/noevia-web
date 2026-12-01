// sbstndalton/noevia#2960, ported from the classic client (noevia#3458): Stop in the tab that runs a reply reaches the server like a
// closed tab, and a reply waits on its open approval card after its client goes away. A card still open when Stop is pressed would stay
// listed for up to five minutes, and another tab of the chat could show a card whose approval runs nothing. So Stop declines the cards
// the streaming reply waits on, before the request is aborted.
import type { Message } from './types';

/** Approval ids this tab declined on Stop. Ids are unique per request and the set lives only as long as the page.
 *  A card whose id is here can no longer be approved, even by a click that was already on its way. */
export const declinedOnStop = new Set<string>();

/** The approval ids the given reply still waits on: pending calls with an id this tab has not already declined. */
export function waitingApprovalIds(reply: Pick<Message, 'toolCalls'> | undefined): string[] {
  const ids: string[] = [];
  for (const call of reply?.toolCalls ?? []) {
    if (call.status === 'pending' && call.approvalId && !declinedOnStop.has(call.approvalId) && !ids.includes(call.approvalId)) ids.push(call.approvalId);
  }
  return ids;
}

/** Stop was pressed: decline every card the reply waits on and return their ids. Only the one reply given is looked at, never other
 *  chats or earlier replies. A failed post changes nothing (the server's own timeout still ends the question), so it is not shown. */
export function declineOnStop(reply: Pick<Message, 'toolCalls'> | undefined, deny: (approvalId: string) => Promise<unknown>): string[] {
  const ids = waitingApprovalIds(reply);
  for (const id of ids) {
    declinedOnStop.add(id);
    // The post starts now, before the caller aborts; its outcome is not waited for and a failure is swallowed.
    try { void Promise.resolve(deny(id)).catch(() => undefined); } catch { /* a post that cannot even start changes nothing either */ }
  }
  return ids;
}
