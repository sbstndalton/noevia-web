import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { ADVANCED, ADVANCED_DEFAULT, isDefaultStyle, styleLines, type Advanced, type AdvancedKey, type Preset } from '../../response-style';
import { fetchInstructions, saveInstructions, type AccountInstructions } from '../data/account-data';
import { plainError } from '../lib/errors';
import { cn } from '../lib/utils';
import { Choice, Section } from './SettingsPanes';

// G2 Assistant and style: how the assistant answers this person in every chat (GET and PUT /api/account/instructions,
// classic's PersonalizationSettings and its response-style.ts, which also builds what the model is told). For every
// member. The page shows exactly what is saved on the server, keeps the person's edits as a draft, says when the draft
// differs, and saves only on Save. While the saved record is unknown (load failed) nothing can be saved, so a failed
// read can never overwrite instructions the person wrote.

const QUICK_START: readonly { id: Preset; label: string; hint: string }[] = [
  { id: 'default', label: 'Default', hint: 'The assistant decides' },
  { id: 'concise', label: 'Concise', hint: 'Short, direct answers' },
  { id: 'detailed', label: 'Detailed', hint: 'Thorough explanations' },
];
const ADVANCED_KEYS = Object.keys(ADVANCED) as AdvancedKey[];
const LANGUAGES = ['English', 'British English', 'American English', 'Norwegian', 'Swedish', 'Danish', 'German', 'French', 'Spanish', 'Italian', 'Dutch', 'Portuguese', 'Polish', 'Japanese', 'Chinese'];
const LOAD_FAILED = 'Your answer settings could not be loaded. Try again.';
const SAVE_FAILED = 'That did not save. Your settings are unchanged on the server. Try again.';

interface Draft { text: string; style: Preset; advanced: Advanced; language: string }
const draftOf = (s: AccountInstructions): Draft => ({ text: s.text, style: s.style, advanced: { ...s.advanced }, language: s.language });

/** True when the draft differs from what is saved: the "unsaved changes" state (text and language compare trimmed, as classic does). */
export function isDirty(saved: AccountInstructions, d: Draft): boolean {
  return d.text.trim() !== saved.text || d.style !== saved.style || d.language.trim() !== saved.language || ADVANCED_KEYS.some((k) => d.advanced[k] !== saved.advanced[k]);
}

export function AssistantPane() {
  const [saved, setSaved] = useState<AccountInstructions | null>(null);
  const [draft, setDraft] = useState<Draft>({ text: '', style: 'default', advanced: { ...ADVANCED_DEFAULT }, language: '' });
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const asked = useRef(0);

  const load = useCallback(async () => {
    const mine = ++asked.current;
    setLoading(true);
    try {
      const s = await fetchInstructions();
      if (mine === asked.current) { setSaved(s); setDraft(draftOf(s)); setLoadError(''); }
    } catch (e) {
      if (mine === asked.current) setLoadError(plainError(e, LOAD_FAILED));
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); return () => { asked.current += 1; }; }, [load]);

  const change = (patch: Partial<Draft>) => { setMessage(null); setDraft((d) => ({ ...d, ...patch })); };
  const dirty = saved !== null && isDirty(saved, draft);
  const max = saved?.maxChars ?? 4000;
  const disabled = saved === null || busy;

  const save = async () => {
    if (!saved || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const next = await saveInstructions({ text: draft.text, style: draft.style, advanced: draft.advanced, language: draft.language });
      // What the server kept (it may trim or cap) is what the page shows from now on.
      setSaved(next);
      setDraft(draftOf(next));
      setMessage({ ok: true, text: next.text || !isDefaultStyle(next) ? 'Saved. New messages use these settings.' : 'Saved. The assistant gets no custom instructions.' });
    } catch (e) {
      setMessage({ ok: false, text: plainError(e, SAVE_FAILED) });
    } finally { setBusy(false); }
  };

  // What the assistant is told right now: the saved record, built by the same function that builds it for the model.
  const told = saved ? [...styleLines(saved), saved.text.trim()].filter(Boolean) : [];
  const styleIsDefault = isDefaultStyle(draft);
  const advancedSet = ADVANCED_KEYS.filter((k) => draft.advanced[k] !== 'auto').length;

  return (
    <>
      {loading && !saved && <p role="status" className="text-xs text-fg-subtle">Loading…</p>}
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="secondary" disabled={loading} onClick={() => void load()}>Try again</Button>
        </div>
      )}

      <Section title="Answer style" hint="How the assistant answers you in every chat. The Diary keeps its own style.">
        <div role="radiogroup" aria-label="Answer style" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {QUICK_START.map((o) => (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={draft.style === o.id}
              disabled={disabled}
              onClick={() => change({ style: o.id })}
              className={cn(
                'flex flex-col gap-0.5 rounded-lg border p-3 text-left transition-colors duration-fast hover:bg-hover disabled:opacity-50',
                draft.style === o.id ? 'border-brand' : 'border-border',
              )}
            >
              <span className="text-sm font-medium text-fg">{o.label}</span>
              <span className="text-xs text-fg-subtle">{o.hint}</span>
            </button>
          ))}
        </div>
        <details className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-3" open={advancedSet > 0 || undefined}>
          <summary className="cursor-pointer text-sm text-fg">More controls{advancedSet ? ` · ${advancedSet} set` : ''}</summary>
          <div className="mt-3 flex flex-col gap-3">
            {ADVANCED_KEYS.map((k) => (
              <Choice key={k} label={ADVANCED[k].label} value={draft.advanced[k]} disabled={disabled}
                options={ADVANCED[k].options.map(([id, label]) => [id, label] as const)}
                onChange={(v) => change({ advanced: { ...draft.advanced, [k]: v } })} />
            ))}
          </div>
        </details>
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-fg-muted">Reply language</span>
          <Input value={draft.language} maxLength={40} list="v2-reply-languages" placeholder="Match my message" disabled={disabled} onChange={(e) => change({ language: e.target.value })} />
          <datalist id="v2-reply-languages">{LANGUAGES.map((l) => <option key={l} value={l} />)}</datalist>
          <span className="text-xs text-fg-subtle">The language replies use by default. If you write in another language, or ask for one, that wins. Leave it empty to match your message. This is separate from the language of the buttons and menus.</span>
        </label>
        <Button variant="ghost" size="sm" className="self-start" disabled={disabled || styleIsDefault}
          onClick={() => change({ style: 'default', advanced: { ...ADVANCED_DEFAULT }, language: '' })}>Put style back to default</Button>
      </Section>

      <Section title="Your own instructions" hint="Rules for how to respond, for example units or spelling. They apply to every chat. Facts about you belong in Memory.">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="text-xs text-fg-muted">Custom instructions</span>
          <Textarea
            className="min-h-32 resize-y rounded-md border border-border p-3 text-sm focus-visible:border-brand"
            value={draft.text}
            maxLength={max}
            rows={6}
            disabled={disabled}
            placeholder="Prefer metric units. Use British spelling."
            onChange={(e) => change({ text: e.target.value })}
          />
          <span className="text-xs text-fg-subtle">{draft.text.length} of {max} characters</span>
        </label>
      </Section>

      <Section title="What the assistant is told right now" hint="This is what is saved on the server, word for word. Changes you have not saved are not in it.">
        <div aria-live="polite" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
          {!saved
            ? <p className="text-xs text-fg-subtle">Not loaded yet.</p>
            : told.length
              ? <ul className="flex list-disc flex-col gap-1 pl-4 text-sm text-fg">{told.map((line, i) => <li key={i}>{line}</li>)}</ul>
              : <p className="text-sm text-fg-muted">Nothing. The assistant uses its own defaults.</p>}
        </div>
        <p className="text-xs text-fg-subtle">If a message asks for something specific, such as an exact format, that comes first. Then the project&apos;s instructions. Then these.</p>
      </Section>

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
        <Button variant="brand" disabled={!dirty || busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save'}</Button>
        <Button variant="ghost" disabled={!dirty || busy} onClick={() => { if (saved) { setDraft(draftOf(saved)); setMessage(null); } }}>Discard changes</Button>
        {dirty && <span role="status" className="text-xs text-warning">You have changes that are not saved yet.</span>}
      </div>
      {message && <p role={message.ok ? 'status' : 'alert'} className={message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{message.text}</p>}
    </>
  );
}
