import type { ReactNode } from 'react';
import { fetchResearch } from '../../shared/research-api';
import { fetchBrowser } from '../../shared/browser-api';
import { fetchCode } from '../../shared/code/api';
import type { Project } from '../../shared/types';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Column } from '../shell/SurfaceLayout';
import { goPath, useHashParts } from '../shell/routes';
import { useProjectGate, type GateAccess } from '../data/project-gate';
import { Later, lazyNamed } from '../shell/lazy';

// Each of these tabs is fetched when its tab is first opened.
const ResearchTab = lazyNamed(() => import('./ProjectResearch'), 'ResearchTab');
const BrowserTab = lazyNamed(() => import('./ProjectBrowser'), 'BrowserTab');
const CodeTab = lazyNamed(() => import('./ProjectCode'), 'CodeTab');

export type ProjectTab = 'overview' | 'research' | 'browser' | 'code';

/** The tabs a project shows. Overview is always there. Research, Browser and Code appear only once their own access check has said yes
 *  (feature switch on, an administrator, the server answered); a tab the address asks for before that is held on Overview, then opens. */
export function useProjectTabs(project: Project): { tabs: { id: ProjectTab; label: string }[]; active: ProjectTab; panel: (id: ProjectTab) => ReactNode } {
  const research = useProjectGate('deepResearch', project.id, fetchResearch);
  const browser = useProjectGate('browserExecutor', project.id, fetchBrowser);
  const code = useProjectGate('codeHarness', project.id, fetchCode);
  const parts = useHashParts();
  const requested = parts[1] as ProjectTab | undefined;
  const allowed: Record<Exclude<ProjectTab, 'overview'>, GateAccess> = { research: research.access, browser: browser.access, code: code.access };
  const tabs: { id: ProjectTab; label: string }[] = [{ id: 'overview', label: 'Overview' }];
  if (allowed.research === 'allowed') tabs.push({ id: 'research', label: 'Research' });
  if (allowed.browser === 'allowed') tabs.push({ id: 'browser', label: 'Browser' });
  if (allowed.code === 'allowed') tabs.push({ id: 'code', label: 'Code' });
  const active = tabs.some((t) => t.id === requested) ? (requested as ProjectTab) : 'overview';
  const panel = (id: ProjectTab): ReactNode => {
    if (id === 'research' && research.data) return <Later><ResearchTab key={project.id} project={project} initial={research.data} /></Later>;
    if (id === 'browser' && browser.data) return <Later><BrowserTab key={project.id} project={project} initial={browser.data} /></Later>;
    if (id === 'code' && code.data) return <Later><CodeTab key={project.id} project={project} initial={code.data} /></Later>;
    return null;
  };
  return { tabs, active, panel };
}

/** The project page with its tabs. With no gated tab on offer it is the plain overview, exactly as before. */
export function ProjectTabsHost({ project, overview }: { project: Project; overview: ReactNode }) {
  const { tabs, active, panel } = useProjectTabs(project);
  if (tabs.length === 1) return <>{overview}</>;
  return (
    <Tabs value={active} onValueChange={(v) => goPath('projects', project.id, v === 'overview' ? '' : v)} className="gap-0">
      <Column width="page" className="min-w-0 pt-6">
        <TabsList aria-label="Project sections" className="max-w-full overflow-x-auto">
          {tabs.map((t) => <TabsTrigger key={t.id} value={t.id}>{t.label}</TabsTrigger>)}
        </TabsList>
      </Column>
      <TabsContent value="overview" className="min-w-0">{overview}</TabsContent>
      {tabs.filter((t) => t.id !== 'overview').map((t) => (
        <TabsContent key={t.id} value={t.id} className="min-w-0">
          <Column width="page" className="py-6">{panel(t.id)}</Column>
        </TabsContent>
      ))}
    </Tabs>
  );
}
