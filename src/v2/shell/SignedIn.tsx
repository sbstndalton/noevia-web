import { AppShell } from './AppShell';
import { WorkspaceProvider } from '../data/workspace';
import { ActiveTasksProvider } from '../data/active-tasks';
import { UnfinishedProvider } from '../lib/unfinished';
import { AgentsAvailabilityProvider } from '../data/agents-availability';
import { AreasProvider } from '../data/areas';

/** The signed-in app: the shared lists and switches the shell reads, then the shell. One module, so main.tsx fetches all of it in one chunk once the person is signed in
 *  (the sign-in page itself needs none of it). */
export function SignedInApp() {
  return (
    <UnfinishedProvider>
      <WorkspaceProvider>
        <ActiveTasksProvider>
          <AgentsAvailabilityProvider>
            <AreasProvider>
              <AppShell />
            </AreasProvider>
          </AgentsAvailabilityProvider>
        </ActiveTasksProvider>
      </WorkspaceProvider>
    </UnfinishedProvider>
  );
}
