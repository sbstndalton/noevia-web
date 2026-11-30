import { isDisplayableRoutingDecision } from '../../shared/current-routing';
import type { RoutingDecision } from '../../shared/types';

// C8 Why Auto picked this model. Classic's RoutingDetails (ChatView.tsx) shows the same facts in the engine's words ("local logit", "decision service",
// "uncalibrated preferences"); this says them for a person who has never heard of a router. The decision comes from the server on the reply
// (`routingDecision`); the same guard classic uses (isDisplayableRoutingDecision) decides whether there is anything to show, so a record saved by
// an older build, hand-edited, or merged from another device never crashes the chat: it just shows nothing. Pure, no React.

const ROLE_NAME: Record<string, string> = { fast: 'Fast', smart: 'Smart', code: 'Code' };
const ROLE_FOR: Record<string, string> = {
  fast: 'greetings, thanks and short factual answers',
  smart: 'explaining, comparing, planning, reasoning or writing more than a sentence',
  code: 'programming, regular expressions, errors and software',
};
const WHY: Record<string, string> = {
  disabled: 'that check is switched off',
  'no-backend': 'the checking service was not available',
  'missing-roles': 'no model was set for that kind of question',
  deadline: 'the check took too long',
  'no-backend-answered': 'the checking service did not answer',
  'low-confidence': 'it was not sure enough',
  rejected: 'its answer could not be used',
};
const CAUSE: Record<string, string> = {
  'http-503': 'the service was busy or restarting',
  deadline: 'there was no answer in time',
  network: 'the service could not be reached',
  benched: 'it is paused after repeated delays',
  'http-422': 'the message was too long for it to check',
};

export interface RouteFacts {
  /** The collapsed line: "Why Smart?". */
  label: string;
  /** What happened, in a sentence. */
  summary: string;
  /** Set when Noevia first leaned one way and used another. */
  lean: string | null;
  options: { id: string; name: string; for: string; score: string; chosen: boolean }[];
  /** How long the check took, when the server said. */
  took: string | null;
  note: string;
}

const roleName = (id: string) => ROLE_NAME[id] ?? id;

/** The facts of one reply's routing, or null when there is nothing to show. */
export function routeFacts(decision: unknown): RouteFacts | null {
  if (!isDisplayableRoutingDecision(decision)) return null;
  const d: RoutingDecision = decision;
  const used = roleName(d.effectiveRole);
  let summary: string;
  if (d.status === 'accepted') {
    summary = `Noevia read your message and judged it a ${used} question, so ${used} handled it.`;
  } else {
    const why = WHY[d.fallbackReason ?? ''] ?? 'it could not decide';
    const cause = d.fallbackCause && d.fallbackCause !== d.fallbackReason ? CAUSE[d.fallbackCause] : undefined;
    summary = `Noevia could not decide, because ${why}${cause ? ` (${cause})` : ''}, so it used ${used}.`;
  }
  const leaned = typeof d.selectedRole === 'string' && ROLE_NAME[d.selectedRole] && d.selectedRole !== d.effectiveRole ? d.selectedRole : null;
  const scores = d.scores && typeof d.scores === 'object' ? d.scores : {};
  const options = d.offered.slice(0, 3).filter((o) => o && ROLE_NAME[o.id]).map((o) => ({
    id: o.id,
    name: roleName(o.id),
    for: ROLE_FOR[o.id],
    score: Object.hasOwn(scores, o.id) && Number.isFinite(scores[o.id]) ? (Math.round(scores[o.id] * 100) / 100).toString() : '—',
    chosen: o.id === d.effectiveRole,
  }));
  return {
    label: `Why ${used}?`,
    summary,
    lean: leaned ? `It first leaned towards ${roleName(leaned)} but used ${used}.` : null,
    options,
    took: Number.isFinite(d.latencyMs) && d.latencyMs !== null ? `${Math.max(1, Math.round(d.latencyMs))} ms` : null,
    note: 'A higher number means a closer match. They are rough guesses made in a moment, not a promise that the choice was the best one.',
  };
}
