import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, buttonVariants } from '../components/ui/button';
import { Input } from '../components/ui/input';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { isResident, isSleeping } from '../../shared/model-residency';
import { isSystemModel } from '../../shared/model-system';
import { bytesToModelSizeGB, formatModelSizeGB } from '../../shared/model-size';
import { notifyModelsChanged } from '../../shared/models-changed';
import { appLocale } from '../../shared/user-preferences';
import type { InstalledModel } from '../../shared/types';
import {
  ModelOpError, deleteKind, deleteModel, fetchBudget, fetchIdle, fetchModelFiles, fileForModel, loadOrUnload, pruneMissing,
  reloadPresets, roleLabel, rolesHeldBy, saveBudget, saveIdle, serviceIsReleasing, whileServiceHolds, type BudgetInfo, type DeleteKind, type IdleInfo, type ModelFile,
} from '../data/engine-admin';
import { plainError } from '../lib/errors';

// F3 Load and unload, F4 Delete and clean up missing files, F10 memory budget, idle unload and reload of model settings.
// Administrator-only: the Engine surface mounts these only for an administrator, and the server refuses everyone else. Every
// destructive step is confirmed with what it does and that it cannot be undone. Server words are never shown: a refusal the
// server labels with a stable code reads as a fixed sentence below, everything else goes through plainError's fallback.

export type Notice = { ok: boolean; text: string };

/** A refusal in plain words: the codes classic words, then plainError's fixed fallback. */
export function modelErrorText(e: unknown, fallback: string, name: string): string {
  const err = e as Partial<ModelOpError> | null;
  if (err?.code === 'model_in_use') return `${name} is answering a request. Try again when it is idle.`;
  if (err?.code && ['inference_queue_timeout', 'inference_queue_full', 'gate_busy', 'engine_busy'].includes(err.code)) return 'The local model is busy with another request. Try again when it has finished.';
  if (err?.code === 'engine_unavailable') return 'The engine is not available right now. Try again in a moment.';
  if (err?.code === 'engine_switch_stuck') return 'The engine is still switching models. Try again in a moment.';
  if (err?.errorId === 'modelInUse') return 'A service still uses this model, so it cannot be deleted yet. Pick a different model for that service first.';
  return plainError(e, fallback);
}

const gbText = (g: number | null | undefined) => formatModelSizeGB(g, appLocale());

// ---------- One model: Load, Unload, Delete ----------

export function ModelAdminControls({ model, onChanged, onNotice }: { model: InstalledModel; onChanged: () => void; onNotice: (n: Notice) => void }) {
  const [busy, setBusy] = useState<'' | 'load' | 'unload'>('');
  const busyNow = useRef(false);
  const [inUse, setInUse] = useState<{ canForce: boolean } | null>(null);
  const [error, setError] = useState('');
  const [deleting, setDeleting] = useState(false);
  const system = isSystemModel(model.name);
  const missing = model.missingFile === true;
  const protectedModel = !system && model.sidecarProtected === true;
  // Laya and the models a live service runs are run by their own services: the engine's Load and Unload would duplicate or break them.
  const engineControls = !system && !protectedModel && !missing && !model.servedElsewhere;
  const resident = isResident(model);
  const verb = resident ? 'unload' : 'load';

  // Model changed under the card (a different one is picked): nothing from the last one stays on screen.
  useEffect(() => { setInUse(null); setError(''); }, [model.name]);

  const run = async (v: 'load' | 'unload', force = false) => {
    if (busyNow.current) return;
    busyNow.current = true; setBusy(v); setError('');
    try {
      const r = await loadOrUnload(v, model.name, force);
      if (r.kind === 'in-use') { setInUse({ canForce: r.canForce }); return; }
      setInUse(null);
      onNotice({ ok: true, text: v === 'load' ? `${model.name} is loading. It is ready when it shows as loaded.` : `${model.name} was unloaded. It loads again the next time it is needed.` });
      notifyModelsChanged(); onChanged();
    } catch (e) {
      setError(modelErrorText(e, v === 'load' ? `${model.name} could not be loaded. Try again.` : `${model.name} could not be unloaded. Try again.`, model.name));
    } finally { busyNow.current = false; setBusy(''); }
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {engineControls && (
          <Button variant="outline" disabled={!!busy} aria-label={`${resident ? 'Unload' : 'Load'} ${model.name}`} onClick={() => void run(verb)}>
            {busy ? 'Working…' : resident ? 'Unload' : 'Load'}
          </Button>
        )}
        <Button variant="outline" className="border-danger text-danger hover:bg-hover" disabled={!!busy} aria-label={`Delete ${model.name}`} onClick={() => setDeleting(true)}>Delete</Button>
      </div>
      {isSleeping(model) && <p className="text-xs text-fg-subtle">Asleep after being idle. It wakes by itself on the next message.</p>}
      {system && <p className="text-xs text-fg-subtle">Noevia uses this model itself to route messages, so it is not loaded or unloaded by hand.</p>}
      {protectedModel && <p className="text-xs text-fg-subtle">A background service (such as Diary search) runs this model, so it is not loaded or unloaded by hand.</p>}
      {missing && <p className="text-xs text-warning">The file for this model is gone from the disk, so it cannot be loaded.</p>}
      {inUse && (
        <div role="group" aria-label={`${model.name} is busy`} className="flex flex-col gap-2 rounded-lg border border-warning p-3">
          <p role="status" className="text-xs text-fg-muted">{inUse.canForce ? `${model.name} is answering a request right now. You can wait for it to finish, or unload it anyway, which stops that reply part-way.` : `${model.name} is answering a request right now, so it cannot be unloaded yet. Try again when it has finished.`}</p>
          <div className="flex flex-wrap gap-2">
            {inUse.canForce && <Button variant="destructive" disabled={!!busy} onClick={() => void run('unload', true)}>{busy ? 'Working…' : 'Unload anyway'}</Button>}
            <Button variant="ghost" disabled={!!busy} onClick={() => setInUse(null)}>{inUse.canForce ? 'Keep it loaded' : 'Close'}</Button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {deleting && (
        <DeleteModelDialog
          model={model}
          system={system}
          onClose={() => setDeleting(false)}
          onDone={(n) => { setDeleting(false); onNotice(n); notifyModelsChanged(); onChanged(); }}
        />
      )}
    </div>
  );
}

function DeleteModelDialog({ model, system, onClose, onDone }: { model: InstalledModel; system: boolean; onClose: () => void; onDone: (n: Notice) => void }) {
  const [kind, setKind] = useState<DeleteKind>(() => deleteKind(model, system));
  const [scan, setScan] = useState<{ state: 'loading' } | { state: 'ready'; file: ModelFile | undefined } | { state: 'failed' }>({ state: 'loading' });
  const [removeSettings, setRemoveSettings] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // The chat and vision roles this model holds (they are cleared with it), the service that may still hold it, and the wait for it to let go.
  const [held, setHeld] = useState<{ state: 'loading' } | { state: 'ready'; roles: string[] } | { state: 'failed' }>({ state: 'loading' });
  const [releasing, setReleasing] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  // The folder scan names the file (and its saved settings). Without it classic deletes by the model's name; so does this.
  useEffect(() => {
    if (kind !== 'normal') return;
    let on = true;
    fetchModelFiles().then((files) => { if (on) setScan({ state: 'ready', file: fileForModel(files, model.name) }); }).catch(() => { if (on) setScan({ state: 'failed' }); });
    return () => { on = false; };
  }, [kind, model.name]);

  useEffect(() => {
    if (kind === 'inuse') return;
    let on = true;
    rolesHeldBy(model.name).then((roles) => { if (on) setHeld({ state: 'ready', roles }); }).catch(() => { if (on) setHeld({ state: 'failed' }); });
    return () => { on = false; };
  }, [kind, model.name]);
  // A model a live service is named for may only be held for a few seconds: when no service names it any more, Delete waits and retries.
  useEffect(() => {
    if (kind !== 'inuse') { setReleasing(false); return; }
    let on = true;
    void serviceIsReleasing(model.name).then((r) => { if (on) setReleasing(r); });
    return () => { on = false; };
  }, [kind, model.name]);

  const file = scan.state === 'ready' ? scan.file : undefined;
  const freed = (file ? gbText(bytesToModelSizeGB(file.bytes)) : null) ?? gbText(model.sizeGB);
  const checking = (kind === 'normal' && scan.state === 'loading') || (kind !== 'inuse' && held.state === 'loading');
  const roles = held.state === 'ready' ? held.roles : [];
  // A folder-configured model is deleted file by file, so its saved settings are a separate choice; any other is deleted by name and the server removes both.
  const folderPath = !!file && (model.canDelete === false || model.source === 'preset');

  const confirm = async () => {
    const asked: DeleteKind = kind;
    if ((asked === 'inuse' && !releasing) || busy) return;
    setBusy(true); setError('');
    // Both the first try and a retry go the way a normal delete does.
    const attempt = () => deleteModel(model, asked === 'inuse' ? 'normal' : asked, file, removeSettings);
    const keepWaiting = (tried: number) => whileServiceHolds(attempt, () => !live.current, () => { if (live.current) setWaiting(true); }, tried);
    try {
      let out;
      try { out = asked === 'inuse' ? await keepWaiting(0) : await attempt(); } catch (e) {
        // The server still holds the model for a service. If no service names it any more it lets go in a few seconds: wait and try again.
        if (asked !== 'inuse' && (e as { errorId?: string })?.errorId === 'modelInUse' && await serviceIsReleasing(model.name)) out = await keepWaiting(1);
        else throw e;
      }
      const cleared = out.rolesCleared?.length ? ` ${out.rolesCleared.map(roleLabel).join(', ')} ${out.rolesCleared.length === 1 ? 'was' : 'were'} cleared from auto-routing, which will pick another model.` : '';
      onDone({ ok: true, text: `${model.name} was deleted.${out.settingsCleanupFailed ? ' Its saved settings could not be cleaned up; they are harmless but still listed.' : ''}${cleared}` });
    } catch (e) {
      const id = (e as { errorId?: string })?.errorId;
      // A refusal that changes what the confirm should say moves to that confirm, as in classic.
      if (id === 'modelInUse') { setKind('inuse'); return; }
      if (id === 'systemModel' && asked !== 'system') { setKind('system'); return; }
      if (live.current) setError(modelErrorText(e, `${model.name} could not be deleted. Nothing was removed. Try again.`, model.name));
    } finally { if (live.current) { setBusy(false); setWaiting(false); } }
  };

  const title = kind === 'missing' ? `Remove ${model.name} from the list?` : kind === 'inuse' && !releasing ? `${model.name} is in use` : `Delete ${model.name}?`;
  return (
    <AlertDialog open onOpenChange={(o) => { if (!o && (!busy || waiting)) onClose(); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {kind === 'missing' && 'Its file is already gone from the disk, so nothing is freed. This only removes the leftover entry from the list. It cannot be undone.'}
            {kind === 'system' && 'Noevia uses this model itself to check messages before they are sent (auto routing). Without it, messages that need that check stay on this server. It will be deleted from the disk and cannot be undone.'}
            {kind === 'inuse' && !releasing && 'A background service (such as Diary search) is using this model right now, so it cannot be deleted yet. Choose a different model for that service first, then come back and delete this one.'}
            {kind === 'inuse' && releasing && 'A background service has just stopped using this model but may hold it for a few more seconds. Delete waits for it to let go. This permanently deletes the downloaded files from this server\'s disk and cannot be undone.'}
            {kind === 'normal' && `This permanently deletes ${file ? `the file ${file.name}${file.projector ? ' and its vision file' : ''}` : 'the downloaded files'} from this server's disk${freed ? ` and frees about ${freed}` : ''}. It cannot be undone. To use ${model.name} again, you would have to download it again.`}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {kind === 'normal' && file && folderPath && file.sections.length > 0 && (
          <label className="flex min-w-0 items-start gap-2 text-xs text-fg-muted">
            <input type="checkbox" className="mt-0.5 shrink-0" checked={removeSettings} disabled={busy} onChange={(e) => setRemoveSettings(e.target.checked)} />
            <span className="min-w-0 break-words">Also remove its saved settings ({file.sections.join(', ')})</span>
          </label>
        )}
        {kind === 'normal' && scan.state === 'failed' && <p className="text-xs text-fg-subtle">The file list could not be read, so the exact file is not named here. The model's files will still be deleted.</p>}
        {kind !== 'inuse' && roles.length > 0 && (
          <p role="note" className="rounded-md border border-warning px-3 py-2 text-sm text-warning">
            Noevia currently uses {model.name} for {roles.join(' and ')}. If you delete it, {roles.length === 1 ? 'that role is' : 'those roles are'} cleared and auto-routing will pick another model for {roles.length === 1 ? 'it' : 'them'}.
          </p>
        )}
        {kind !== 'inuse' && held.state === 'failed' && <p className="text-xs text-fg-subtle">Noevia could not check whether {model.name} is chosen for Fast, Smart, Vision, Code or Creative. If it is, that role is cleared and auto-routing picks another model.</p>}
        {waiting && <p role="status" className="text-sm text-fg-muted">Waiting for the service to let go of this model...</p>}
        {error && <p role="alert" className="text-xs text-danger">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy && !waiting}>{kind === 'inuse' && !releasing ? 'Close' : waiting ? 'Stop waiting' : 'Keep it'}</AlertDialogCancel>
          {(kind !== 'inuse' || releasing) && (
            <AlertDialogAction
              className={buttonVariants({ variant: 'destructive' })}
              disabled={busy || checking}
              onClick={(e) => { e.preventDefault(); void confirm(); }}
            >
              {busy ? 'Deleting…' : kind === 'missing' ? 'Remove from list' : 'Delete for good'}
            </AlertDialogAction>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

// ---------- Clean up missing files ----------

/** The models the list still shows although their file is gone, and the button that removes those entries. */
export function CleanUpMissing({ models, onChanged, onNotice }: { models: InstalledModel[]; onChanged: () => void; onNotice: (n: Notice) => void }) {
  const leftover = models.filter((x) => x.missingFile === true);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (leftover.length === 0) return null;
  const run = async () => {
    setBusy(true); setError('');
    try {
      const r = await pruneMissing();
      setOpen(false);
      if (r.removed.length) {
        onNotice({ ok: true, text: `Removed ${r.removed.length === 1 ? '1 entry' : `${r.removed.length} entries`} whose file was gone.${r.kept.length ? ` ${r.kept.length === 1 ? '1 was' : `${r.kept.length} were`} kept because the model service still sees the file.` : ''}` });
        notifyModelsChanged(); onChanged();
      } else onNotice({ ok: false, text: 'Nothing was removed: the model service still sees these files, or could not be reached.' });
    } catch (e) {
      setError((e as { code?: string })?.code === 'scanUntrusted' ? 'The model folder looks unavailable, so nothing was removed.' : plainError(e, 'The leftovers could not be cleaned up. Nothing was removed. Try again.'));
    } finally { setBusy(false); }
  };
  const names = leftover.map((x) => x.name).join(', ');
  return (
    <div role="status" className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warning px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 basis-56 break-words text-fg-muted">{leftover.length === 1 ? '1 model is listed but its file is gone from the disk' : `${leftover.length} models are listed but their files are gone from the disk`}: {names}.</span>
      <Button size="sm" variant="secondary" onClick={() => { setError(''); setOpen(true); }}>Clean up missing files</Button>
      {error && !open && <span role="alert" className="basis-full text-xs text-danger">{error}</span>}
      <AlertDialog open={open} onOpenChange={(o) => { if (!busy) setOpen(o); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {leftover.length === 1 ? '1 leftover entry' : `${leftover.length} leftover entries`}?</AlertDialogTitle>
            <AlertDialogDescription className="break-words">
              Noevia will drop {names} from the model list, together with their saved settings, because their files are already gone. Nothing else on the disk is touched. This cannot be undone; to use them again you would have to download them again.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {error && <p role="alert" className="text-xs text-danger">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Keep them</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} disabled={busy} onClick={(e) => { e.preventDefault(); void run(); }}>{busy ? 'Removing…' : 'Remove entries'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// ---------- Memory budget, idle unload, reload settings ----------

const IDLE_CHOICES = [300, 600, 900, 1800, 3600, 7200, 14400, 28800, 43200, 86400, 0];
const idleLabel = (seconds: number) => seconds === 0 ? 'Never'
  : seconds % 3600 === 0 ? `${seconds / 3600} ${seconds === 3600 ? 'hour' : 'hours'}`
  : `${Math.round(seconds / 60)} minutes`;
const gib = (n: number) => `${Number(n.toFixed(1))} GiB`;
const validBudget = (raw: string, info: BudgetInfo) => {
  const v = Number(raw.replace(',', '.'));
  return raw.trim() !== '' && Number.isFinite(v) && v >= info.minGib && v <= info.maxGib && Math.round(v * 10) / 10 === v ? v : null;
};

/** Reading and writing one of these controls: a failed read keeps a sentence and Try again; a hidden control (404 or 403) shows nothing. */
function useControl<T>(read: () => Promise<T | null>, failed: string) {
  const [info, setInfo] = useState<T | null>(null);
  const [hidden, setHidden] = useState(false);
  const [error, setError] = useState('');
  const asked = useRef(0);
  const load = useCallback(() => {
    const mine = ++asked.current;
    read().then((v) => { if (mine !== asked.current) return; if (v === null) setHidden(true); else { setInfo(v); setError(''); } })
      .catch(() => { if (mine === asked.current) setError(failed); });
  }, [read, failed]);
  useEffect(() => { load(); return () => { asked.current += 1; }; }, [load]);
  return { info, hidden, error, load };
}

function BudgetSection() {
  const { info, hidden, error: loadError, load } = useControl<BudgetInfo>(fetchBudget, 'The memory budget could not be loaded. Try again.');
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState('');
  useEffect(() => { if (info) setDraft(String(info.budgetGib)); }, [info]);
  if (hidden) return null;
  const value = info ? validBudget(draft, info) : null;
  const problem = info && value === null ? `Use a number from ${gib(info.minGib)} to ${gib(info.maxGib)}, with at most one decimal.` : '';
  const save = async () => {
    if (!info || value === null || busy) return;
    setBusy(true); setError(''); setSaved('');
    try { await saveBudget(value); setSaved(`Saved. The budget is now ${gib(value)}.`); load(); }
    catch (e) {
      const err = e as ModelOpError & { min?: number; max?: number };
      setError(err.errorId === 'invalidBudget' ? `That number is not allowed. Use ${gib(err.min ?? info.minGib)} to ${gib(err.max ?? info.maxGib)}.` : 'That did not save. The budget is unchanged.');
    } finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="v2-budget-title" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
      <h3 id="v2-budget-title" className="text-sm font-medium text-fg">Memory budget</h3>
      <p className="text-xs text-fg-subtle">Noevia runs one model at a time, and only loads a model whose memory estimate fits in this budget. Raise it only if the machine really has that much free memory.</p>
      {!info && !loadError && <p role="status" className="text-xs text-fg-subtle">Loading…</p>}
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </div>
      )}
      {info && (
        <>
          <p className="text-sm text-fg">Now: <strong className="font-medium">{gib(info.budgetGib)}</strong> <span className="text-xs text-fg-subtle">({info.source === 'admin' ? `set by an administrator; the server's own first value was ${gib(info.defaultGib)}` : 'the value the server was installed with'})</span></p>
          {info.limited && <p className="text-xs text-warning">The machine has less free memory than this, so the engine is using a lower figure for now.</p>}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-0 flex-col gap-1 text-xs text-fg-muted">
              New budget (GiB)
              <Input type="number" inputMode="decimal" min={info.minGib} max={info.maxGib} step={0.1} value={draft} disabled={busy} className="w-32" aria-invalid={problem ? true : undefined} aria-describedby={problem ? 'v2-budget-problem' : undefined} onChange={(e) => { setDraft(e.target.value); setSaved(''); }} />
            </label>
            <Button disabled={busy || value === null || draft === String(info.budgetGib)} onClick={() => void save()}>{busy ? 'Saving…' : 'Save budget'}</Button>
          </div>
          <p className="text-xs text-fg-subtle">Allowed: {gib(info.minGib)} to {gib(info.maxGib)}.</p>
          <p id="v2-budget-problem" aria-live="polite" className={problem ? 'text-xs text-danger' : 'sr-only'}>{problem}</p>
        </>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {saved && <p role="status" className="text-xs text-fg-muted">{saved}</p>}
    </section>
  );
}

type Reloader = {
  busy: boolean; loaded: string[] | null; message: Notice | null;
  run: (unload: boolean) => Promise<void>; askUnload: () => void; confirming: boolean; closeConfirm: () => void;
};

/** One shared "make the engine read its settings again" path, for the Reload button and for "Apply now" after an idle change. */
function useReloader(onApplied: () => void): Reloader {
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState<string[] | null>(null);
  const [message, setMessage] = useState<Notice | null>(null);
  const [confirming, setConfirming] = useState(false);
  const busyNow = useRef(false);
  const run = async (unload: boolean) => {
    if (busyNow.current) return;
    busyNow.current = true; setBusy(true); setMessage(null);
    try {
      const r = await reloadPresets(unload);
      if (r.kind === 'loaded') { setLoaded(r.loaded); setMessage({ ok: true, text: `The settings are saved. ${r.loaded.join(', ')} ${r.loaded.length === 1 ? 'is loaded right now and keeps' : 'are loaded right now and keep'} the old settings until unloaded.` }); return; }
      setLoaded(null);
      setMessage({ ok: true, text: unload && r.unloaded.length ? `Applied. ${r.unloaded.join(', ')} ${r.unloaded.length === 1 ? 'was' : 'were'} unloaded and will start again with the new settings on the next message.` : 'Applied. The engine has read the model settings again.' });
      notifyModelsChanged(); onApplied();
    } catch (e) { setMessage({ ok: false, text: plainError(e, 'The engine could not reload the settings. Nothing changed. Try again.') }); }
    finally { busyNow.current = false; setBusy(false); setConfirming(false); }
  };
  return { busy, loaded, message, run, askUnload: () => setConfirming(true), confirming, closeConfirm: () => setConfirming(false) };
}

function IdleSection({ reloader }: { reloader: Reloader }) {
  const { info, hidden, error: loadError, load } = useControl<IdleInfo>(fetchIdle, 'The idle time could not be loaded. Try again.');
  const [draft, setDraft] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [savedHere, setSavedHere] = useState(false);
  useEffect(() => { if (info) setDraft(info.seconds); }, [info]);
  if (hidden) return null;
  const choices = info && !IDLE_CHOICES.includes(info.seconds) ? [...IDLE_CHOICES.slice(0, -1), info.seconds].sort((a, b) => a - b).concat(0) : IDLE_CHOICES;
  const send = async (seconds: number | null) => {
    setBusy(true); setError(''); setStatus('');
    try {
      const r = await saveIdle(seconds);
      if (r.applyFailed) setError('Saved, but the engine could not apply it yet. Use "Apply now" below.');
      else if (r.applied) setStatus('Saved and applied.');
      else setStatus('Saved. It takes effect the next time the engine reloads its settings.');
      setSavedHere(seconds !== null);
      load();
    } catch (e) {
      const id = (e as ModelOpError).errorId;
      setError(id === 'idleUnloadInvalid' ? 'That time is not allowed. Pick one from the list.' : id === 'idleUnloadBusy' ? 'A model is busy right now, so the change could not be applied. Try again when it is idle.' : 'That did not save. The idle time is unchanged.');
    } finally { setBusy(false); }
  };
  const pending = !!info && info.applied === false && draft === info.seconds && (info.source === 'setting' || savedHere);
  const source = !info ? '' : info.source === 'setting' ? `Set by an administrator. The server's own value is ${idleLabel(info.fallbackSeconds ?? info.defaultSeconds)}.` : info.source === 'env' ? 'The value the server was installed with.' : "The server's default.";
  return (
    <section aria-labelledby="v2-idle-title" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
      <h3 id="v2-idle-title" className="text-sm font-medium text-fg">Unload idle models</h3>
      <p className="text-xs text-fg-subtle">A model nobody has used for a while is put to sleep to free memory; it wakes by itself on the next message, after a few seconds.</p>
      {!info && !loadError && <p role="status" className="text-xs text-fg-subtle">Loading…</p>}
      {loadError && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-xs text-danger">{loadError}</p>
          <Button size="sm" variant="outline" onClick={load}>Try again</Button>
        </div>
      )}
      {info && draft !== null && (
        <>
          <p className="text-sm text-fg">Now: <strong className="font-medium">{info.seconds === 0 ? 'Never unloaded' : `After ${idleLabel(info.seconds)} idle`}</strong></p>
          <p className="text-xs text-fg-subtle">{source}</p>
          <label className="flex min-w-0 flex-col gap-1 text-xs text-fg-muted">
            Unload an idle model after
            <select
              value={String(draft)}
              disabled={busy}
              onChange={(e) => { setDraft(Number(e.target.value)); setStatus(''); }}
              className="min-h-touch w-full max-w-xs rounded-md border border-border bg-elevated px-2 text-sm text-fg outline-none focus-visible:border-brand"
            >
              {choices.map((s) => <option key={s} value={String(s)}>{idleLabel(s)}{s === info.defaultSeconds ? ' (default)' : ''}</option>)}
            </select>
          </label>
          {draft === 0 && <p role="note" className="text-xs text-warning">A model that is never unloaded keeps using memory until you unload it or the server restarts.</p>}
          {pending && <p className="text-xs text-warning">Saved, but the engine has not picked it up yet. It takes effect after the engine next reloads its settings. "Apply now" does that straight away, and unloads any loaded model first.</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || draft === info.seconds} onClick={() => void send(draft)}>{busy ? 'Saving…' : 'Save idle time'}</Button>
            {info.source === 'setting' && <Button variant="ghost" disabled={busy} onClick={() => void send(null)}>Back to the server's value</Button>}
            {pending && <Button variant="outline" disabled={busy || reloader.busy} onClick={reloader.askUnload}>Apply now</Button>}
          </div>
        </>
      )}
      {error && <p role="alert" className="text-xs text-danger">{error}</p>}
      {status && !pending && <p role="status" className="text-xs text-fg-muted">{status}</p>}
    </section>
  );
}

/** The three controls in one block under the model list. Administrators only (the parent decides). */
export function MemoryAndIdle({ onChanged }: { onChanged: () => void }) {
  const reloader = useReloader(onChanged);
  return (
    <section aria-label="Memory and idle settings" className="mt-6 flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-medium text-fg">Memory and idle settings</h2>
        <p className="text-xs text-fg-subtle">These apply to everyone on this server.</p>
      </div>
      <BudgetSection />
      <IdleSection reloader={reloader} />
      <section aria-labelledby="v2-reload-title" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-3">
        <h3 id="v2-reload-title" className="text-sm font-medium text-fg">Model settings</h3>
        <p className="text-xs text-fg-subtle">If you changed a model's settings or added a model file by hand, make the engine read them again. Models that are loaded keep running with their old settings until they are unloaded.</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={reloader.busy} onClick={() => void reloader.run(false)}>{reloader.busy ? 'Reloading…' : 'Reload model settings'}</Button>
          {reloader.loaded && <Button variant="outline" className="border-danger text-danger hover:bg-hover" disabled={reloader.busy} onClick={reloader.askUnload}>Unload them and apply</Button>}
        </div>
        {reloader.message && <p role={reloader.message.ok ? 'status' : 'alert'} className={reloader.message.ok ? 'text-xs text-fg-muted' : 'text-xs text-danger'}>{reloader.message.text}</p>}
      </section>
      <AlertDialog open={reloader.confirming} onOpenChange={(o) => { if (!o && !reloader.busy) reloader.closeConfirm(); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unload the loaded models and apply?</AlertDialogTitle>
            <AlertDialogDescription>
              Any model that is loaded right now is unloaded so the new settings can take effect. A reply that is being written may stop part-way. The models load again the next time they are needed, after a few seconds.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reloader.busy}>Not now</AlertDialogCancel>
            <AlertDialogAction className={buttonVariants({ variant: 'destructive' })} disabled={reloader.busy} onClick={(e) => { e.preventDefault(); void reloader.run(true); }}>{reloader.busy ? 'Applying…' : 'Unload and apply'}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
