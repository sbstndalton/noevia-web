import { useRef, useState } from 'react';
import { planFolderImport, uploadProjectFile } from '../../api';
import { fileToBase64 } from '../../sources';
import { uploadTakenNames, uploadUnderFreeName } from '../../project-files';
import { fileProblem, stageText, uploadFailureMessage, uploadOutcome } from '../lib/projects-model';
import type { Project } from '../../types';

// Adding files to a project from the v2 screens. The server work is classic's own: uploadProjectFile (progress,
// busy retries, the stored copy), uploadUnderFreeName (a taken name is saved as a numbered copy, never over the
// original) and the same size limit (sources.ts uploadLimit). This hook only keeps the plain-words progress rows.

export interface UploadApi { upload: typeof uploadProjectFile; plan: typeof planFolderImport }
export const realUploadApi: UploadApi = { upload: uploadProjectFile, plan: planFolderImport };

export interface UploadRow { id: number; name: string; stage: string; percent?: number; done: boolean; failed: boolean }

export function useProjectUploads(project: Project | null, onChanged: () => void | Promise<void>, api: UploadApi = realUploadApi) {
  const [rows, setRows] = useState<UploadRow[]>([]);
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const latest = useRef(project);
  latest.current = project;
  const next = useRef(1);

  const start = (names: string[]): number[] => {
    const ids = names.map(() => next.current++);
    setRows(names.map((name, i) => ({ id: ids[i], name, stage: 'Waiting', done: false, failed: false })));
    return ids;
  };
  const patch = (id: number, value: Partial<UploadRow>) => setRows((list) => list.map((r) => (r.id === id ? { ...r, ...value } : r)));

  /** Adds the chosen files one after another. A file that cannot go says why and the rest carry on. */
  const addFiles = async (files: File[]): Promise<void> => {
    const target = latest.current;
    if (!target || !files.length || working.current) return;
    working.current = true; setBusy(true);
    const ids = start(files.map((f) => f.name));
    // The names already taken, plus the ones this batch is given, so two files in one go cannot collide.
    const taken = uploadTakenNames(target);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const id = ids[i];
        const problem = fileProblem(file);
        if (problem) { patch(id, { stage: problem, done: true, failed: true }); continue; }
        try {
          patch(id, { stage: 'Reading the file' });
          const dataBase64 = await fileToBase64(file);
          const { name, result } = await uploadUnderFreeName(file.name, taken, (candidate) =>
            api.upload(target.id, { name: candidate, dataBase64 }, (value) => patch(id, { stage: stageText(value), percent: value.percent })));
          taken.push({ name });
          const outcome = uploadOutcome(result, name, file.name);
          patch(id, { stage: outcome.text, percent: outcome.failed ? undefined : 100, done: true, failed: outcome.failed });
          await onChanged();
        } catch (err) {
          patch(id, { stage: uploadFailureMessage(err), percent: undefined, done: true, failed: true });
        }
      }
    } finally { working.current = false; setBusy(false); }
  };

  return { rows, busy, addFiles, clear: () => setRows([]) };
}
