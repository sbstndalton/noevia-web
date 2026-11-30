// The two pure address rules of the /device page that the first paint needs. No words, so no translation area is imported here;
// the page's own words (lib/device-model.ts, which re-exports these) load with the page.

/** The page is for the address /device (and /device/). */
export const isDevicePath = (pathname: string) => /^\/device\/?$/.test(pathname);

/** The code a link carries (`?code=`), read once; the page only ever looks it up, it never approves from the link. */
export const codeFromSearch = (search: string) => new URLSearchParams(search).get('code') ?? '';
