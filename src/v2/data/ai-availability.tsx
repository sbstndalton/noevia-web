import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { fetchProviderDrivers, fetchProviderStatus, isNotFoundError } from '../../shared/providers-api';
import { useFeature } from './features';
import { useSession } from './session';

const Ctx = createContext<{ available: boolean; settled: boolean }>({ available: false, settled: false });

/** True only for admins when `aiPane` and `aiProviders` are on and `/api/providers/drivers` + `/status` do not 404. */
export function useAiAvailable(): boolean {
  return useContext(Ctx).available;
}

export function useAiProbeSettled(): boolean {
  return useContext(Ctx).settled;
}

export function AiAvailabilityProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState({ available: false, settled: false });
  const { user } = useSession();
  const isAdmin = user.role === 'admin';
  const aiPane = useFeature('aiPane');
  const aiProviders = useFeature('aiProviders');

  useEffect(() => {
    if (!aiPane.known || !aiProviders.known) return;
    if (!isAdmin || !aiPane.on || !aiProviders.on) {
      setState({ available: false, settled: true });
      return;
    }
    let live = true;
    Promise.all([fetchProviderDrivers(), fetchProviderStatus()])
      .then(() => {
        if (live) setState({ available: true, settled: true });
      })
      .catch((err: unknown) => {
        if (!live) return;
        setState({ available: !isNotFoundError(err) && false, settled: true });
      });
    return () => { live = false; };
  }, [isAdmin, aiPane.known, aiPane.on, aiProviders.known, aiProviders.on]);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const AiAvailabilityOverride = Ctx.Provider;
