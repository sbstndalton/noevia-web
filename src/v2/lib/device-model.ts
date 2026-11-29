// A6 native-app sign-in approval page: rules and wording, pure. The calls are classic's own components/device/device-api.ts.
import { DeviceApiError } from '../../components/device/device-api';

/** The page is for the address /device (and /device/). */
export const isDevicePath = (pathname: string) => /^\/device\/?$/.test(pathname);

/** The code a link carries (`?code=`), read once; the page only ever looks it up, it never approves from the link. */
export const codeFromSearch = (search: string) => new URLSearchParams(search).get('code') ?? '';

/** Why a lookup or an approval did not work, in plain words, from the refusal's status. The server's own text is not shown. */
export function deviceProblem(e: unknown): string {
  const status = e instanceof DeviceApiError ? e.status : 0;
  if (status === 404 || status === 400) return 'That code was not recognised, or it has run out. Check the code your app is showing and try again.';
  if (status === 429) return 'Too many tries. Wait a minute and try again.';
  return 'Something went wrong. Try again.';
}

export const CODE_LETTERS = 8;
/** The code is eight letters, shown as two groups of four. */
export const codeComplete = (code: string) => code.replace('-', '').length === CODE_LETTERS;

export const DEVICE_TEXT = {
  title: 'Approve a sign-in',
  intro: 'An app on another device asked to sign in to your Noevia. Type the code it is showing to continue.',
  compare: 'Check that this code is the one your app is showing. If it is not, choose Deny.',
  warning: 'Only approve this if you started the sign-in yourself, on an app you trust. Approving lets that app use your account until you sign it out in Settings > Devices.',
  notOn: 'Signing in apps is not turned on for this server, so there is nothing to approve here.',
} as const;
