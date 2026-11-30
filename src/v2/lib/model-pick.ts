import type { InstalledModel, Project, Provider } from '../../shared/types';
import type { MachineModel } from '../../shared/api';
import { machineModelRows } from '../../shared/model-popup-machines';

// C13 Choose the model for one chat (a project's): where the model comes from and what can be chosen. Pure, no React. Classic's ModelPopup.tsx decides the same
// things; the sentences here are for a person who has never seen a server. A free chat holds no model of its own in classic either (the routing default
// answers it), so everything here is for a chat inside a project.

export type ModelSource = 'local' | 'chatgpt' | 'hosted';

/** The provider a project uses; the legacy 'lemonade' name and no provider at all both mean the built-in local one. */
export function activeProviderId(project: Pick<Project, 'provider'> | null, providers: Provider[]): string {
  const fallback = providers.find((p) => p.isDefault)?.id || 'default';
  return !project || !project.provider || project.provider === 'lemonade' ? fallback : project.provider;
}

/** Where the chosen provider's models come from: this server's own, the person's ChatGPT account, or a hosted service with no list (the model is a name its documentation gives). */
export function modelSource(provider: Provider | undefined): ModelSource {
  if (provider?.kind === 'chatgpt-oauth') return 'chatgpt';
  return !provider || provider.managed || provider.isDefault ? 'local' : 'hosted';
}

/** The name of a provider for a person: the built-in one is "This server". */
export const providerName = (p: Provider) => (p.isDefault || /^lemonade$/i.test(p.label) ? 'This server' : p.label);

/** Models other machines serve, shown after this machine's own (the server decides which names route to a machine, so this shows what it sent). */
export const machineModels = (rows: unknown): MachineModel[] => machineModelRows(rows);

/** Context profile Low or High is offered when the model that will answer has a long-context profile. Local models only. */
export function contextChoiceOffered(args: { source: ModelSource; auto: boolean; project: Pick<Project, 'model'>; roles: (string | undefined)[]; installed: InstalledModel[] }): boolean {
  if (args.source !== 'local') return false;
  const byName = new Map(args.installed.map((m) => [m.name, m]));
  const answering = args.auto ? args.roles : [args.project.model];
  return answering.some((name) => !!name && !!byName.get(name)?.longVariant);
}

export const PICK_WORDS = {
  provider: 'Where the model runs',
  providerHint: 'This server, or a cloud service you added under Integrations.',
  modelId: 'Model name',
  modelIdHint: 'Type the name the service documents for the model you want, for example gpt-5.4.',
  set: 'Use this model',
  context: 'How much it can remember',
  contextLow: 'Standard',
  contextHigh: 'Long',
  contextHint: 'Long lets the model read more of the chat at once, but replies start a little slower. It switches to the model’s long version.',
  contextHintAuto: 'Applies to whichever model answers. Long lets it read more of the chat at once, but replies start a little slower.',
  machine: 'On another machine',
  failed: 'That did not save. Try again.',
  accountLoadFailed: 'Your ChatGPT models could not be loaded. Type the model name instead.',
} as const;

/** The line after "Refresh the list": plain words for what the server did. */
export function refreshWords(outcome: 'wait' | 'empty' | 'updated' | 'failed'): string {
  switch (outcome) {
    case 'updated': return 'The list is up to date.';
    case 'wait': return 'It was refreshed a moment ago. Try again in a few seconds.';
    case 'empty': return 'ChatGPT returned no models, so the list is unchanged.';
    default: return 'The list could not be refreshed. Try again.';
  }
}
