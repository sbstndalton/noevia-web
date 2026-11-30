import { useEffect, useRef, useState } from 'react';
import { plainError } from '../lib/errors';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '../components/ui/alert-dialog';
import { applyZip, exportWorkspace, previewZip, type ZipPreview } from '../data/diary-api';
import { saveBlob } from '../lib/download';
import { plural, sizeText } from '../lib/diary-storage-model';

const isPreview = (v: unknown): v is ZipPreview => !!v && typeof v === 'object' && typeof (v as ZipPreview).fingerprint === 'string';

/**
 * Export the whole Diary as a ZIP, and import such a ZIP into a NEW folder under Imports (app-managed storage). An import
 * is looked at first (what it would add, and any clash), and it never touches a file that is already there.
 */
export function DiaryTransfer({ open, onOpenChange, managed, onImported }: { open: boolean; onOpenChange: (open: boolean) => void; managed: boolean; onImported: () => void }) {
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState('');
  const [exportError, setExportError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState<ZipPreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [ask, setAsk] = useState(false);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);
  const reset = () => { setPreview(null); setError(''); setStatus(''); };

  const download = async () => {
    setExporting(true); setExportError(''); setExportStatus('Reading and checking your files…');
    try {
      const blob = await exportWorkspace();
      saveBlob(blob, 'noevia-diary.zip');
      if (live.current) setExportStatus('The download is ready. Check your browser’s downloads.');
    } catch (e) { if (live.current) { setExportStatus(''); setExportError(plainError(e, 'Could not export your Diary. Nothing was changed. Try again.')); } }
    finally { if (live.current) setExporting(false); }
  };

  const look = async () => {
    if (!file || !name.trim()) return;
    setBusy(true); setError(''); setStatus('Uploading and checking the ZIP…');
    try {
      const p = await previewZip(file, name.trim());
      if (!live.current) return;
      if (isPreview(p)) { setPreview(p); setStatus('This is what would be added. Check it, then import.'); }
      else { setStatus(`This ZIP was already imported into “${p.destination}”. Nothing was changed.`); onImported(); }
    } catch (e) { if (live.current) { setStatus(''); setError(plainError(e, 'Could not check that ZIP. Nothing was imported. Try again.')); } }
    finally { if (live.current) setBusy(false); }
  };
  const apply = async () => {
    if (!file || !preview) return;
    setBusy(true); setError(''); setStatus('Importing into the new folder…');
    try {
      const r = await applyZip(file, name.trim(), preview.fingerprint);
      if (!live.current) return;
      setPreview(null); setFile(null); setName('');
      setStatus(`Imported ${plural(r.fileCount, 'file', 'files')} into “${r.destination}”.`);
      onImported();
    } catch (e) { if (live.current) { setStatus(''); setError(plainError(e, 'The import did not finish. Existing files are unchanged. Try the same file and folder name again.')); } }
    finally { if (live.current) setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-sheet overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Import and export</DialogTitle>
          <DialogDescription>Take a copy of your whole Diary, or bring one in from a ZIP.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-6 text-sm">
          <section aria-label="Export" className="flex flex-col items-start gap-2">
            <h3 className="font-medium text-fg">Export your Diary</h3>
            <p className="text-fg-muted">Downloads every stored file, including attachments and empty folders, with a checksum list. Text you have not saved is not included.</p>
            <Button size="sm" variant="outline" disabled={exporting} onClick={() => void download()}>{exporting ? 'Preparing the ZIP…' : 'Download a ZIP'}</Button>
            {exportStatus && <p role="status" className="text-fg-muted">{exportStatus}</p>}
            {exportError && <p role="alert" className="text-danger">{exportError}</p>}
          </section>

          <section aria-label="Import" className="flex flex-col items-start gap-2">
            <h3 className="font-medium text-fg">Import a ZIP</h3>
            {!managed ? <p className="text-fg-muted">Importing a ZIP works once your Diary is saved in Noevia’s own storage.</p> : (
              <>
                <p className="text-fg-muted">The files go into a new folder under Imports. Nothing already in your Diary is changed or replaced. A ZIP can be up to 32 MB.</p>
                <label htmlFor="diary-zip" className="text-fg">ZIP file</label>
                <input id="diary-zip" type="file" accept=".zip,application/zip" disabled={busy} className="max-w-full text-fg-muted" onChange={(e) => { setFile(e.target.files?.[0] ?? null); reset(); }} />
                <label htmlFor="diary-zip-name" className="text-fg">New folder name</label>
                <Input id="diary-zip-name" value={name} maxLength={100} disabled={busy} onChange={(e) => { setName(e.target.value); reset(); }} />
                <Button size="sm" variant="outline" disabled={busy || !file || !name.trim()} onClick={() => void look()}>{busy && !preview ? 'Checking…' : 'Check the ZIP'}</Button>
                {status && <p role="status" className="text-fg-muted">{status}</p>}
                {error && <p role="alert" className="text-danger">{error}</p>}
                {preview && (
                  <div className="flex w-full flex-col gap-2 rounded-md border border-border p-3">
                    <p className="text-fg"><strong>{preview.destination}</strong><br />{plural(preview.fileCount, 'file', 'files')} · {plural(preview.directories.length, 'folder', 'folders')} · {sizeText(preview.bytes)}</p>
                    {preview.duplicates.length > 0 && <p className="text-fg-muted">{plural(preview.duplicates.length, 'file has', 'files have')} the same text as something already in your Diary. They are still copied into the new folder.</p>}
                    {preview.conflicts.length > 0 && <p role="alert" className="text-danger">That folder name is already taken. Choose a new folder name.</p>}
                    <details className="text-fg-muted">
                      <summary className="cursor-pointer text-fg">See the files</summary>
                      <ul className="mt-2 max-h-40 list-none overflow-y-auto break-all text-xs">
                        {preview.directories.slice(0, 100).map((p) => <li key={`${p}/`}>{p}/</li>)}
                        {preview.files.slice(0, 200).map((p) => <li key={p}>{p}</li>)}
                        {preview.files.length > 200 && <li>…and {preview.files.length - 200} more.</li>}
                      </ul>
                    </details>
                    <Button size="sm" disabled={busy || preview.conflicts.length > 0} onClick={() => setAsk(true)}>Import into the new folder</Button>
                  </div>
                )}
              </>
            )}
          </section>
        </div>
      </DialogContent>
      <AlertDialog open={ask} onOpenChange={(o) => { if (!o) setAsk(false); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Import into “{preview?.destination}”?</AlertDialogTitle>
            <AlertDialogDescription>{preview ? `${plural(preview.fileCount, 'file', 'files')} are added to a new folder. Nothing already in your Diary is changed. You can move them to Trash afterwards if you change your mind.` : ''}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Not now</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setAsk(false); void apply(); }}>Import</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
