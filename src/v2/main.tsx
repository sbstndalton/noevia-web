import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './tokens.css';
import './markdown.css';
import { AppShell } from './shell/AppShell';
import { SignIn } from './shell/SignIn';
import { PasskeyOffer, SetupWizard } from './shell/SetupWizard';
import { SessionGate } from './data/session';
import { WorkspaceProvider } from './data/workspace';
import { ActiveTasksProvider } from './data/active-tasks';
import { UnfinishedProvider } from './lib/unfinished';
import { AgentsAvailabilityProvider } from './data/agents-availability';
import { checkStaleShell } from '../stale-shell-guard';
import { startSeason } from './lib/season';

// The address the page was opened with, before the session code takes a one-time ?invite= or ?recovery= off it: a reload for a newer build comes back to it.
const openedWith = window.location.href;
// A phone's home-screen app, or a tab left open over a deploy, reloads once when it runs an older build than the server serves (#311).
void checkStaleShell({ href: openedWith });
// The logo and the tab icon follow the season (shared calendar and hemisphere rules).
startSeason();

// Noevia UI v2: a separate entry (ui-v2.html) served beside the legacy client. Phase 2 signs in
// with the same session as the legacy UI and reads and writes the same chats (see data/).
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SessionGate signIn={(p) => <SignIn {...p} />} guided={(p) => (p.mode === 'passkey' && p.user
      ? <PasskeyOffer user={p.user} onFinished={p.onFinished} />
      : p.mode !== 'passkey' && <SetupWizard key={p.user?.id ?? 'first-run'} {...p} mode={p.mode} initialUser={p.user} />)}>
      <UnfinishedProvider>
        <WorkspaceProvider>
          <ActiveTasksProvider>
            <AgentsAvailabilityProvider>
              <AppShell />
            </AgentsAvailabilityProvider>
          </ActiveTasksProvider>
        </WorkspaceProvider>
      </UnfinishedProvider>
    </SessionGate>
  </StrictMode>,
);
