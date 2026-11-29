# v2 parity matrix: what the classic UI does that v2 does not yet, 2026-11-29

Branch `v2-novice`, tip `b29e5b2`. Docs only: no code changed, nothing in the classic UI touched. Companion: `v2-classic-removal-plan-2026-11-29.md` (how and when classic is removed) and the earlier `v2-placeholder-audit-2026-11-29.md` and `v2-ia-proposal-2026-11-29.md` (row ids such as AG18 refer to the audit).

## Why this exists

The owner's order: the old (classic) UI is **removed** once v2 does everything it did and replaces it. Deleting needs the owner's explicit yes later. This page is the checklist for "does v2 do everything yet?". Every row says, in plain words, what the owner would lose **if classic were switched off today**.

## How to read it

- **v2 status**: `DONE` works in v2 and matches classic closely enough. `PARTIAL` part of it works. `MISSING` nothing in v2 (grep evidence given). `PLACEHOLDER` v2 shows something that looks real but is sample data (hidden unless an administrator turns on Settings > Advanced > Show unfinished features; those rows are in section L).
- **Status is for a normal user with the unfinished switch off** (the default), at tip `b29e5b2`. Since the audit, the fixes in `b2910dc` to `b29e5b2` hid the fake parts, so some audit rows moved from PLACEHOLDER to MISSING or PARTIAL.
- **Blocks removal?** `YES` classic cannot go until this exists in v2. `NO` can be lost or follow later. `OWNER` it is the owner's call (the owner may say "I do not use that"); until the owner says so it counts as a blocker. Where the feature only exists when a server switch is on, the cell says "if X is on" and the overseer must check that switch on the live server.
- **Size** (agent time, from the brief): S under 2 hours, M half a day, L several days.
- **Backend?** "No" means the route already exists and classic proves it (the route is named). "ui-backend:" means the server (Rust repo, not in this checkout) must do something; the overseer does it. I did not guess server behaviour: every such cell is a "check", not a finding.
- **Evidence.** Classic: `file:line` in this checkout (`src/...`). v2: a file and line, or the grep I ran. All greps: `grep -rniE '<pattern>' src/v2 --include='*.ts' --include='*.tsx'`, run at `b29e5b2`, ignoring the four untracked `*.conflict1` leftover files in `src/v2` (Nextcloud sync conflicts; see the removal plan). A count of `0` means no match.
- Row ids: A shell and entry, B sign-in and accounts, C chat, D projects, E diary, F models and engine (admin), G settings, H other views, I helper modules, K v2 hand-offs to classic, L v2-only placeholders.

## How classic and v2 are built today (so "remove classic" is concrete)

- Classic = `src/App.tsx` (2282 lines, router and shell) + `src/components/**` (12 299 lines in the 76 top-level files, 10 625 more in sub-folders) + 114 classic-only top-level modules + `src/i18n/**` (10 languages) + `src/styles/**` (20 files, 891 KB) + `index.html`, `public/*.js`. Entry `src/main.tsx`; built by `vite.config.ts` to `dist/index.html`.
- v2 = `src/v2/**` (9 574 lines, 78 files). Entry `src/v2/main.tsx` via `ui-v2.html`; built by `vite.v2.config.ts` to `dist/ui-v2.html` and `dist/v2-assets/` (`scripts/build.cjs:44`). Hash routes only: `#/chat`, `#/agents`, `#/projects`, `#/diary`, `#/engine` (`src/v2/shell/routes.ts:5`).
- v2 reaches outside `src/v2` in 29 modules (116 files in total once their own imports are counted). Those stay. The full list is in the removal plan, section B.

---

## A. Entry, routing, shell, device

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| A1 | Links and bookmarks | Every screen has its own web address: `/c/<chat>`, `/p/<project>/<tab>`, `/projects`, `/settings/<page>`, `/customise/<tab>`, `/models/<model>`, `/diary`, `/archived`, `/code`, `/spaces`, `/coworkers` (`src/routes.ts:1-225`, `App.tsx:273-279`). Back/Forward steps through them. | PARTIAL | `src/v2/shell/routes.ts:5-48`: five hash routes, `#/<surface>/<sub>`; chat id rides in the hash (`go('chat', id)`); Settings is a dialog with no address; unknown hash falls back to `#/chat` (`routes.ts:15`). | Every saved or shared old link (a chat, a project, `/models`, `/settings/security`) would open the new-chat screen instead of the thing. No link to one Settings page or one model. | YES | S client (old-path to hash map) | Yes. ui-backend: the server must serve the v2 page for the old paths, then the client maps them (removal plan, stage 1) |
| A2 | Reload | Reload returns to the same chat, project or Settings page and remembers it per account (`src/last-view.ts`, `App.tsx:99,563`); a brand-new chat keeps one id across tabs (`fresh-chat-lease.ts`). | PARTIAL | Hash keeps surface and chat id across reload. `grep -rniE 'lease\|last-view\|readLastPlace' src/v2` = 0. | After reload or sign-in on another device you land on Chat home, not where you were. Two tabs can start the same blank chat. | NO | S | No |
| A3 | Stale page guard | After a deploy, a phone home-screen app or Safari tab is forced to reload when it runs an old build (`src/stale-shell-guard.ts`, called `src/main.tsx:48`, issue #311). | MISSING | `grep -rniE 'stale-shell\|version.json\|__NOEVIA_BUILD__' src/v2` = 0; `vite.v2.config.ts` has no `define` for the build stamp; `scripts/stamp-icons.cjs:50-60` stamps only `index.html` and `manifest.webmanifest`. | A phone that has v2 open could keep showing last week's v2 for days after every fix, with nothing telling it to refresh. | YES | S | No (`/version.json` already written by `scripts/stamp-icons.cjs`). ui-backend: confirm `/version.json` is served `no-store` |
| A4 | Install as an app, icons, no flash | Home-screen install: name, icons, manifest, theme colour, apple-touch icon, dark/light applied before first paint (`index.html:11-20`, `public/manifest.webmanifest`, `public/theme.js`). | MISSING | `ui-v2.html:2-13` has a favicon and theme-color only: no manifest link, no apple-touch icon, no `theme.js`. `grep -rniE 'manifest\|apple-touch' src/v2` = 0; `vite.v2.config.ts:25` `publicDir: false`. | Adding Noevia to a phone home screen from the new default page gives a blank icon and a generic name; page flashes dark before the chosen theme. | YES | S | ui-backend: serve `manifest.webmanifest`, icons at the root as now; check CSP allows them |
| A5 | Phone / desktop override | Settings > Appearance: Auto, Phone layout, Desktop layout (`src/components/LayoutMode.tsx:24`, `public/layout-mode.js`, `public/viewport.js`). | MISSING | `ui-v2.html` loads none of `layout-mode.js`, `viewport.js`. `grep -rniE 'noeviaLayout\|layout-mode\.js\|data-layout' src/v2` = 0 (v2 follows the window width only: `lib/use-mobile.ts`). | Cannot force the desktop layout on a tablet or phone, or preview the phone layout on a computer. | NO | S | No |
| A6 | Native-app sign-in approval page `/device` | `main.tsx:35-48` renders `components/device/DeviceApproval.tsx:18` for the path `/device` (approve a native app's sign-in by code); server answers 404 while the `nativeClientAuth` feature is off. | MISSING | `grep -rniE '/device\|DeviceApproval' src/v2` = 0. | If native apps sign in this way, approving them would stop working. If the feature is off (check) nothing is lost. | YES (if `nativeClientAuth` is on) | S | No. ui-backend: check the feature flag on the live server and that `/device` is served the right page |
| A7 | Keyboard shortcuts | Cmd/Ctrl+K search, Cmd/Ctrl+Shift+O new chat, Cmd/Ctrl+, Settings, Cmd/Ctrl+/ and `?` help dialog, Settings > Keyboard page with the full list (`components/shortcuts/shortcuts.ts:6-11,33`, `useGlobalShortcuts.ts`, `KeyboardSettings.tsx:12`). | PARTIAL | `src/v2/shell/AppShell.tsx:80-95` handles the first three. No help dialog and no list: `grep -rniE 'ShortcutsDialog\|isHelpKey\|Keyboard' src/v2/shell` finds only the three handlers. | The three main shortcuts keep working; nobody can look up the list any more. | NO | S | No |
| A8 | "Cannot reach the model" notice | Banner in chat when the model service or the network is down, with a link to Settings (`ChatView.tsx:738-743`, `App.tsx:531-538` polls `/api/health`, `network-failure-1472`). | PARTIAL | v2 has an Engine status pill (`components/QuickToggles.tsx`) and the Engine telemetry strip (`surfaces/Engine.tsx:489`); no in-chat banner; `grep -rniE 'fetchHealth\|/api/health' src/v2` = 0. | When the model is down, a send fails with an error under the message; there is no banner saying why or where to look. | NO | S | No |
| A9 | Browser notifications | "Reply ready" and "Approval needed" notifications while the tab is in the background (`components/notifications/notify.ts:33`, `App.tsx:1172,1267,1347`); Settings > Notifications (`NotificationSettings.tsx:25`). | DONE | `src/v2/data/use-chat.ts:3` (`notifyIfAway`), `shell/SettingsPanes.tsx:88-120` (device toggle and per-event switches, same account preference). | None. | NO | - | No |
| A10 | Theme saved to the account | Theme, light/dark/system, five palettes, density, chat font, motion; saved to the account so every device matches (`GeneralSettings.tsx:179`, `useAppearance.ts`, `GET/POST /api/profile/appearance`). | PARTIAL | v2 has its own, richer look settings stored only in this browser: `shell/theme.ts:141` (`usePref('appearance')` writes `localStorage`). `grep -rni 'profile/appearance' src/v2` = 0. | The colours the owner chose in classic do not carry to v2, and a v2 choice does not follow to the phone. | NO | S (or accept per-browser) | No (route exists, classic only) |
| A11 | Language and formats | 10 interface languages (en-GB, en-US, de-DE, es-ES, fr-FR, it-IT, nb-NO, nl-NL, pt-BR, sv-SE), dates and numbers follow the chosen language (`src/i18n/core.ts:25`, `personalization/LanguageSettings.tsx:10`, account preference `locale`). | MISSING | v2 text is English written straight into the screens. `grep -rniE 'useT\b\|startInterfaceLanguage\|interfaceLocale' src/v2` = 0; the only `t()` calls are 4 chat keys (`surfaces/Chat.tsx:191-193`, `data/use-chat.ts:227`); dates use the browser locale (`data/workspace.tsx:149`). | Everyone who uses Noevia in German, French, Spanish, Italian, Norwegian, Dutch, Portuguese or Swedish would suddenly see English only. | OWNER (YES if any member needs a non-English screen) | L (about 9 600 lines of screens to extract and 9 translations) | No (the `locale` preference already exists and v2 already saves `sendKey` beside it) |
| A12 | Seasonal logo and tab icon | Logo changes with the season and hemisphere; favicon follows (`logo-appearance.ts`, `favicon.ts`, `logo-calendar.ts`, `hemisphere.ts`). | MISSING | v2 uses a fixed mark: `v2/components/NoeviaMark.tsx`, `v2/assets/favicon.svg`. | The logo stops changing with the seasons. Cosmetic. | NO | S | No |
| A13 | Accessibility | Main landmark, focus handling after dialogs, reduced motion, touch-target size, screen-reader live regions (`qa/main-landmark-553.cjs`, `qa/touch-targets.cjs`, `src/quiet-focus.ts`, `edit-focus.ts`). | PARTIAL | v2 has focus-return (`lib/focus-return.ts`), keyboard radio groups (`lib/radio-keys.ts`), forced-colours outlines, a wired Reduce motion switch (`shell/SettingsDialog.tsx:225-228`). Not tested: screen readers, Safari, real touch (`docs/qa/v2-bugsweep3-2026-11-29.md`, "Not tested"). `grep -rnE 'aria-live' src/v2` = 0. | Probably fine for keyboard and mouse users; unknown for screen-reader and iPhone users until someone tests. | NO (but a gate item) | M (one real-device and screen-reader pass) | No |
| A14 | Phone and tablet layout | Phone drawer and bottom nav, tablet rail (`Sidebar.tsx:749`, `phone.css`). | DONE | `src/v2/shell/AppShell.tsx:98-175` (bottom tabs, history sheet, More drawer); live check at 390 px passed (`scratch-v2-qa/live-pb27/REPORT.md`). | None. | NO | - | No |
| A15 | Session ended handling | A 401 anywhere returns to sign-in; one tab's sign-out or account change is noticed by others (`account-session.ts`, `cross-tab-account-1643`). | PARTIAL | `data/session.tsx:42-45` handles the 401 event. `grep -rniE 'BroadcastChannel\|account-session' src/v2` = 0 (no cross-tab). | Signing out in one tab leaves the other tab looking signed in until its next call. | NO | S | No |
| A16 | Settings search | Search box in Settings that finds a page by task words ("backup", "export") (`SettingsShell.tsx:30-110`, `qa/settings-search-*.cjs`). | MISSING | `shell/SettingsDialog.tsx:30` lists 7 fixed categories; `grep -rniE 'filterGroups\|matchedKeyword' src/v2` = 0. | Harder to find a setting; v2 has fewer pages anyway. | NO | S | No |

## B. Sign-in, accounts, devices

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| B1 | Password sign-in | Username and password (`AuthGate.tsx:171-178`). | DONE | `src/v2/shell/SignIn.tsx:6-43`, `data/session.tsx:50-58`. | None. | NO | - | No |
| B2 | Passkey sign-in | "Use a passkey (recommended)" (`AuthGate.tsx:105-130`; `passkeyLoginOptions`, `passkeyLoginVerify` in `api.ts`). | MISSING | `grep -rniE 'passkeyLogin\|navigator.credentials\|simplewebauthn' src/v2` = 0; `SignIn.tsx:39` sends people to the classic page. | Anyone who signs in with a passkey (the recommended way) could not sign in at all. | YES | M (`@simplewebauthn/browser` is already a dependency; passkeys are tied to the host name, so same site works) | No (routes `/api/auth/login/passkey/*` exist) |
| B3 | First-run setup | Setup wizard for a brand-new server: owner account, address, storage, backups, models, theme (`SetupWizard.tsx:87`, `AuthGate.tsx:157`, `/api/setup/status`, `/api/setup/complete`). | MISSING | `SignIn.tsx:6` says setup is on the classic page; `grep -rniE 'setupStatus\|completeSetup\|/setup' src/v2` = 0. | A fresh install or a rebuilt server from backup could not be set up. The owner's live server is already set up, so this bites on a rebuild, a second server, or recovery. | YES | L | No |
| B4 | Resume onboarding | An invited member who has not finished setup is walked through it (`AuthGate.tsx:158`, `SetupWizard` modes `invited`/`resume`, `profile.onboarded`). | MISSING | `grep -rni 'onboard' src/v2` = 0. | New members skip the guided start; some defaults they would have chosen stay unset. | YES (with B3) | M | No |
| B5 | Accept an invitation | Invitation link `?invite=<token>` creates the account (`AuthGate.tsx:28,88`; `acceptInvitation`). | MISSING | `SignIn.tsx:39` text only; no `invite` handling in `src/v2` code. | Every invitation link the owner sends would stop working. | YES | S | No (`/api/auth/invitations/accept`) |
| B6 | Password recovery | Recovery link `?recovery=<token>` sets a new password (`AuthGate.tsx:29,87`; `completeRecovery`). | MISSING | `grep -rni 'recovery' src/v2` = 0. | A member who forgets the password cannot get back in. | YES | S | No (`/api/auth/recovery/complete`) |
| B7 | "Create a passkey" prompt after sign-in | Offers a passkey right after the first sign-in, "Set up later" remembered (`AuthGate.tsx:161-164`, `passkey-later.ts`). | MISSING | No match in `src/v2`. | Nobody is nudged towards passkeys. | NO | S | No |
| B8 | Add or rename a passkey (Settings > Security) | Add, name and remove passkeys; synced ones labelled (`SettingsView.tsx:124`, `passkeyRegistration*`, `qa/passkey-rename.cjs`). | PARTIAL | Lists and removes: `shell/SettingsPanes.tsx:142-157`. Adding opens the classic page (`SettingsPanes.tsx:157`). | The owner could remove passkeys but never add one. | YES | M (shared with B2) | No |
| B9 | Signed-in devices | List of sign-ins with "this device", sign one out (`SettingsView.tsx:124-221`, `revokeSession`). | DONE | `shell/SettingsPanes.tsx:158-172`. | None. | NO | - | No |
| B10 | Signed-in native apps | Native app sign-ins list and revoke, when native clients are on (`components/device/SignedInDevices.tsx:11`, `SettingsView.tsx:204`, `/api/auth/devices`). | MISSING | `grep -rni 'SignedInDevices\|auth/devices' src/v2` = 0. | Cannot see or revoke native-app sign-ins (if that feature is on). | YES (if native clients on) | S | No |
| B11 | App passwords and "connect a device" | Make and revoke app passwords for WebDAV, Obsidian and diary sync; copyable setup values (`AppPasswords.tsx:7`, `ConnectDevice.tsx:23`, `/api/profile/app-passwords`, `/api/profile/sharing`). | MISSING | `grep -rniE 'app-passwords\|AppPasswords\|profile/sharing' src/v2` = 0. | Cannot connect a phone, Obsidian or a file client to the Diary or files; existing ones keep working until revoked. | YES (if used) | M | No |
| B12 | Profile name, Diary switch, sign out | Display name, Diary on/off, sign out (`GeneralSettings.tsx:146-246`, `SettingsView.tsx:83`). | DONE | `shell/SettingsPanes.tsx:121-175`. | None. | NO | - | No |
| B13 | Account menu | Settings, sign out and shortcuts from one menu (`AccountMenu.tsx`). | DONE | `src/v2/shell/Rail.tsx:376-383` (menu: Settings, "Classic Noevia", Sign out). The "Classic Noevia" item is removed in the plan. | None. | NO | - | No |

## C. Chat

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| C1 | Send, stream, Stop | Streamed reply, Stop, Enter vs Cmd+Enter (`ChatView.tsx:983-1006`, `App.tsx:1086,1207`). | DONE | `v2/components/Composer.tsx:46-123`, `data/use-chat.ts:120-200`; live test passed (PB27). | None. | NO | - | No |
| C2 | Retry and Continue after an interrupted reply | Note plus Retry and Continue buttons (`ChatView.tsx:821-823`, `interrupted-reply.ts`). | DONE | `v2/surfaces/Chat.tsx:186-193`, `data/use-chat.ts:202,227`. | None. | NO | - | No |
| C3 | Regenerate with several answers (1/2, 2/2) | Answer variants kept and switchable (`ChatView.tsx:864`, `transcript-variants.ts`). | DONE | `Chat.tsx:70-77,199`; shared `transcript-variants.ts`. | None. | NO | - | No |
| C4 | Edit a message and re-run (versions) | Edit, save, branches (`ChatView.tsx:886-920`). | DONE | `Chat.tsx:209-230`. | None. | NO | - | No |
| C5 | "Thought for 12 seconds" reasoning panel | Collapsible reasoning (`ChatView.tsx:137`). | DONE | `Chat.tsx:122-137`. | None. | NO | - | No |
| C6 | Tool calls and approvals in the reply | Tool cards with arguments and result; Approve, Allow for this chat, Deny; where the request came from (`ToolCalls.tsx`, `approval-card-provenance-769`). | PARTIAL | Cards and the three answers: `Chat.tsx:84-110`, `data/use-chat.ts:1`. `grep -rni 'provenance' src/v2` = 0 (no "where did this come from" line). | Approving works; the safety line saying which page or document asked for the action is gone. | NO | S | No |
| C7 | Approvals waiting elsewhere or after reload | A banner "approval is waiting in another chat/device"; pending approvals reappear after a reload (`open-approvals.ts`, `ChatView.tsx:934`, `App.tsx:93`, `approval-restore-2936`). | MISSING | `grep -rniE 'open-approvals\|tool-approvals' src/v2` = 0. | A write the assistant asked permission for stays stuck: after a reload or on a second device the question is no longer shown, so the task just waits. | YES | M | No (`GET /api/tool-approvals`) |
| C8 | Local vs cloud routing question | "Keep local" / "Send to cloud" card; the route explanation with scores (`RouteControls.tsx`, `ChatView.tsx:154-176`). | PARTIAL | Card: `Chat.tsx:159-160`, `data/use-chat.ts` (`decideRoute`). The "why was this routed" detail is not shown (`grep -rni 'routeRoleName\|scoresNote' src/v2` = 0). | You can still choose; you cannot see why Noevia picked a route. | NO | S | No |
| C9 | Sources under an answer | Source chips for project answers (`SourceChips.tsx`, `source-chips.ts`). | DONE | `Chat.tsx:175-180`. | None. | NO | - | No |
| C10 | Attach files and images to a message | "+ > Add files", drag and drop, paste, upload progress, size limits, rename-on-conflict, images read by the vision model (`ComposerActions.tsx`, `ChatView.tsx:699-701`, `attached-files.ts`, `turn-images.ts`, `uploadProjectFile`). | MISSING | Disabled and hidden: `Composer.tsx:82` ("Attach files in the classic chat for now", shown only with the unfinished switch); `data/use-chat.ts:140` sends `turnImageIds: []`; `grep -rniE 'attached-files\|turn-images\|onPaste' src/v2` = 0. | You could not ask about a file, a photo or a screenshot. | YES | M to L | No (chat send already takes files; `/api/chat`) |
| C11 | Tools and connectors for a chat or one message | Choose which tools or connectors (Drive, Nextcloud, web) a chat or one message may use; counts; saved with chat or project (`ToolCatalogue.tsx:22`, `ComposerActions.tsx`, `fetchToolboxes`). | PARTIAL | Only the Web chip: `Composer.tsx:96-107`, `data/use-chat.ts:135-139` (`turnBoxesFor` with `web-search`). `grep -rniE 'ToolCatalogue\|fetchToolboxes' src/v2` = 0. | The assistant could search the web but could not be pointed at Google Drive or Nextcloud tools. | YES (if connectors are used) | M | No (`/api/toolboxes`, `/api/toolboxes/permitted`) |
| C12 | Web search chip | On/off per device (`ComposerActions.tsx`). | DONE | `Composer.tsx:96-107`. | None. | NO | - | No |
| C13 | Choose the model for one chat | Pick Auto or a specific local model, a cloud or ChatGPT model, context size, machine, per chat or project (`ModelPopup.tsx:48`, `RoutingModeChoice.tsx`, `ProjectRoutingMode.tsx`). | PARTIAL | `v2/components/ModelPicker.tsx:62-65`: local models only; a free chat says "Choose a model inside a project"; no cloud or provider models, no context size, no machine. | Cannot pick a cloud model (ChatGPT subscription or provider) for a chat, or a specific model outside a project. | YES (if cloud providers are used) | M | No |
| C14 | Thinking effort | Auto / Low / High per chat, project or default (`ReasoningControl.tsx`). | DONE | `ModelPicker.tsx:20-25,75-84`. | None. | NO | - | No |
| C15 | Context meter and Compact | A gauge of how full the model's memory is, with "Compact" (`ChatContext.tsx:22`, `context-meter.ts`, `compaction-line-2137`). | MISSING | `grep -rniE 'context-meter\|ChatContext' src/v2` = 0. | Long chats fill up silently; no warning, no compact button. | NO | M | No |
| C16 | Live stats bar | Tokens per second, first-token time, GPU, MTP acceptance, collapsible (`StatsBar.tsx:80`). | PARTIAL | Per-reply line `Chat.tsx:114-118`; Engine telemetry strip `Engine.tsx:489`. | Less detail on speed. | NO | S | No |
| C17 | Organise chats: suggested project and tags | After a message, chips offer "file in project X, tags a, b"; Accept / Edit / Dismiss; auto-accept setting (`FrameChips.tsx:16`, `chat-frame.ts`, `suggestChatFrame`, flag `chatFraming`). | MISSING | `grep -rniE 'suggestChatFrame\|FrameChips\|chat-frame' src/v2` = 0. The Privacy pane switch "Accept suggested projects and tags" exists (`SettingsPanes.tsx:263`) but nothing in v2 chat uses it. | New chats are not filed or tagged for you; the v2 switch does nothing visible. | NO (if `chatFraming` is on, owner decision) | M | No (`/api/chat-framing/*`) |
| C18 | Chat links and graph | Link chats to each other, "linked from" panel (`ChatLinks.tsx:16`, flag `chatFraming`). | MISSING | `grep -rniE 'ChatLinks\|chat-links' src/v2` = 0. | Cross-links between chats disappear from view. | NO | S | No |
| C19 | Tags in the chat list | Tag tree, filter by tag (`Sidebar.tsx:889`, `chat-organise.ts`). | MISSING | `grep -rniE 'tagTree\|hasTag\|chat-organise' src/v2` = 0. | Cannot browse chats by tag. | NO | S | No |
| C20 | Chat list: pin, rename, export, move, archive, delete | Row menu (`Sidebar.tsx:647-684`). | DONE | `v2/shell/Rail.tsx:161-195,265-269`. | None. | NO | - | No |
| C21 | Archived chats | Archived view, restore, delete (`data/ArchivedChats.tsx:29`). | DONE | `Rail.tsx:206,297,321-323` (switch to Archived, Unarchive, Delete). | None. | NO | - | No |
| C22 | Search | Search chat titles and message text, plus destinations, project files and Space pages (`Sidebar.tsx:777`, `sidebar-search.ts`, `space-page-search.ts`). | PARTIAL | Chats and message text: `Rail.tsx:228` (`searchChatText`). Not destinations, project files, pages. | Search finds chats but not files or pages. | NO | S | No |
| C23 | Drafts kept per chat | A half-typed message survives switching chats and reload (`chat-drafts.ts`, `qa/chatview-draft-persistence`). | MISSING | `Composer.tsx:34` keeps the text in local state only; `grep -rniE 'chat-drafts' src/v2` = 0. | A message typed and not sent is lost when you click another chat. | NO | S | No (`chat-drafts.ts` is shared and tested) |
| C24 | Jump to latest, scroll follow | "Jump to latest" chip (`ChatView.tsx:942`, `useChatScroll.ts`). | DONE | `Chat.tsx:336-345`. | None. | NO | - | No |
| C25 | Markdown, code, tables, math | Rendering incl. KaTeX math (`MathSpan.tsx`, `qa/markdown-fidelity.cjs`). | DONE | v2 reuses classic `MarkdownPreview` from `components/DiaryModal.tsx` (`Chat.tsx:23`). Risk: it is a classic file (see removal plan B). | None, provided that file is moved before deletion. | NO | - | No |
| C26 | Copy a message | Copy button (`ChatView.tsx:273`). | DONE | `Chat.tsx:60-66`. | None. | NO | - | No |
| C27 | Chat or Task mode (start a coding task from chat) | Switch the next message to "Task" (runs on the coding harness in a project repository), with approvals and cancel (`ComposerModeBar.tsx`, `chat-mode.ts`, `App.tsx:1472` `startCowork`, flag `codeHarness`). | MISSING | `data/use-chat.ts:140` always sends `mode: 'chat'`; `grep -rniE 'startCowork\|chat-mode' src/v2` = 0 (one comment hit). | An administrator could no longer start a coding task from a chat. | YES (if the code harness is used) | L | No |
| C28 | Pin a skill to a chat | Choose or auto-pick a skill (`SkillPinPicker.tsx`, `skill-pin-store.ts`). | MISSING | `grep -rni 'skillPin\|SkillPin' src/v2` = 0. | Cannot force a skill; automatic picking continues. | NO | S | No |
| C29 | Two devices, same chat | Another device's save is merged, nothing lost (`transcript-merge.ts`, `history-save-busy-retry`). | DONE | `data/use-chat.ts:78-92` (`mergeTranscripts`). | None. | NO | - | No |
| C30 | Chat title generation, project chats and free chats stored | Title from first message, saved to the right list (`chat-title.ts`, `saveFreeChats`, `saveProjectChats`). | DONE | `data/use-chat.ts:7,102-110`, `data/workspace.tsx`. | None. | NO | - | No |
| C31 | Chat home: "no model installed" help and suggestions | Home greeting, a hint with a link when no model exists (`ChatView.tsx:757-762`, `chat-home.ts`). | PARTIAL | `Chat.tsx:294-309`: greeting and optional starters; no no-model hint. | A new server with no model gives no pointer to add one. | NO | S | No |

## D. Projects

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| D1 | Library: cards, filter, sort, Yours/Archived tabs, pin, archive, restore | `ProjectsView.tsx:47,92-113,144-164`. | PARTIAL | `v2/surfaces/Projects.tsx:55-105`: search and delete only; archived projects are filtered out (`Rail.tsx:134`, `Projects.tsx:58`). `grep -rniE 'archived: *false\|restore' src/v2/surfaces/Projects.tsx` = 0. | Projects already archived in classic vanish from view and cannot be restored; no pin toggle, no sort. | YES | S | No (`PATCH` via `saveProjectConfig`) |
| D2 | Create a project | Name, goal, icon and colour, instructions, files at creation, pull files from storage (`ProjectsView.tsx:246-323`, `ProjectIdentity.tsx`). | PARTIAL | `Projects.tsx:34-70` (name and goal only). | New projects start bare; instructions and files must be added after. | NO | S | No |
| D3 | Edit a project | Name, shared context, instructions, description, thinking effort, default model, upload folder, linked folders (`EditProjectModal.tsx:15-175`). | MISSING | `Projects.tsx:152-154` says "Add them in the classic project page"; only model and effort are saved, from the picker (`ModelPicker.tsx:44-57`). `grep -rniE 'EditProject\|saveProjectConfig' src/v2` finds only the picker. | Instructions cannot be edited or even added; the project's guidance is frozen as it is. | YES | M | No (`saveProjectConfig`, `POST /api/projects/:id/config`) |
| D4 | Project memory | Edit, forget, clear what the assistant remembers for a project (`personalization/MemorySettings.tsx:18`, `memory-edit.ts`, inspector). | PARTIAL | Read-only list: `Projects.tsx:156-163`. | Cannot fix or erase a wrong remembered fact. | YES (privacy) | S | No |
| D5 | Project files: upload, delete, re-read, download original | Multi-file upload with stages, limits, saved-as-copy, delete, original download (`ProjectView.tsx:197-345`, `uploadProjectFile`, `deleteProjectFile`, `contracts/project-limits.json`). | MISSING | `grep -rniE 'uploadProjectFile\|deleteProjectFile' src/v2` = 0; live test: "v2 project cannot get files" (PB27 B6). | Projects could not receive files. Chats in a project could not use new documents. | YES | M to L | No |
| D6 | Folder import and linked folders | Upload a folder with a plan and limits; link storage folders that sync (`folder-import.ts`, `contracts/folder-import.json`, `ProjectView.tsx:234-286`, `FolderPicker.tsx`, `syncProjectSources`). | MISSING | `grep -rniE 'folder-import\|planFolderImport\|syncProjectSources\|FolderPicker' src/v2` = 0. | Cannot import a folder of notes or keep a folder in sync. | YES (if used) | L | No |
| D7 | Sources list with status | Per source: reading, ready, text missing, synced from, delete (`ProjectView.tsx:340-345`, `sources.ts`, `source-status.ts`). | PARTIAL | `Projects.tsx:164-170` lists names only. | Cannot tell which source is unreadable or still reading. | NO | S | No |
| D8 | Project tabs: Research | Deep-research runs and saved reports (`research/ResearchPanel.tsx:13`, `useResearchAccess.ts`). | MISSING | `grep -rniE 'ResearchPanel\|useResearchAccess' src/v2` = 0 (research hits in `mock.ts` are fake). | The research tool disappears (if enabled for this account). | OWNER | L | No |
| D9 | Project tabs: Code | Start code tasks, review the plan, approvals, activity, result (`code/CodePanel.tsx:43`, `code/pipeline.tsx`). | PARTIAL | Agents > Live code tasks lists running tasks with Approve/Deny and Cancel: `surfaces/Agents.tsx:858-906`. Cannot start, review plan or read activity. | Running tasks can be answered; new ones cannot be started or reviewed. | YES (if the code harness is used) | L | No |
| D10 | Project tabs: Browser | A browser task panel with egress status (`browser/BrowserPanel.tsx:22`). | MISSING | `grep -rniE 'BrowserPanel\|useBrowserAccess' src/v2` = 0. | Browser tasks are unavailable (if enabled). | OWNER | M | No |
| D11 | Project skills | Add, enable and review instruction skills for a project (`InstructionSkills.tsx`, `projects.skills.*`). | MISSING | `grep -rniE 'InstructionSkills\|skills' src/v2/surfaces/Projects.tsx` = 0. | Cannot manage a project's skills. | NO | M | No |
| D12 | Project chat list | Chats of a project with delete, counts, "generating" marker, archived count (`ProjectView.tsx:427-455`). | PARTIAL | `Projects.tsx:172-200`: last 8, open only; delete is in the rail. | Fine for daily use. | NO | S | No |
| D13 | Project inspector | Model, routing, instructions, memory, sources beside the chat (`Inspector.tsx:36`). | PARTIAL | Picker in composer; cards on project home. | Less at-a-glance info beside a chat. | NO | S | No |
| D14 | Open a project from the rail | `Sidebar.tsx:862-885` rows open that project. | DONE | `Rail.tsx:134-153` (fixed after the audit). | None. | NO | - | No |
| D15 | Delete a project | Confirm and delete (`Sidebar.tsx:623-635`). | DONE | `Projects.tsx:105-117,140-150`; live test passed. | None. | NO | - | No |

## E. Diary

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| E1 | Read past entries | Month and day reading (`DiaryView.tsx:67`). | DONE | `v2/surfaces/Diary.tsx:55-105` (months from `/api/diary/source`, text from `/api/diary/today?month=`). | None. | NO | - | No |
| E2 | Write today's entry and talk to the diary assistant | Write, save, "reflect", saved through the chat or `local-exchange` (`DiaryView.tsx`, `diary-conversation.ts`, `POST /api/diary/local-exchange`). | MISSING | `Diary.tsx:91,198`: "Writing a new entry is in the classic Diary for now"; the preview's Save is disabled. `grep -rniE 'local-exchange\|diary-conversation' src/v2` = 0. | Cannot write in the Diary at all. | YES | L | No |
| E3 | Calendar, days, search in loaded days | Month calendar with entry dots, next/previous day, search (`DiaryCalendar.tsx:12`, `DiaryLoadedSearch.tsx:8`, `diary-loaded-search.ts`). | PARTIAL | Month chips only (`Diary.tsx:96-103`). | Slower to find a day; no search. | NO | M | No |
| E4 | Agent-read permission | A switch for whether agents may read the Diary this session (`DiaryContextPanel.tsx:13`, `GET/POST /api/diary/context`). | MISSING | `grep -rni 'diary/context' src/v2` = 0 (the preview's "Off" badge is static and hidden). | Cannot change or see whether the assistant may read the Diary. | YES (privacy) | S | No |
| E5 | Diary storage health and import offer | Shows if storage is down or slow, offers import from a folder (`DiaryStorageStatus.tsx:17`, `diary-storage-poll.ts`, `/api/diary/storage-status`, `/api/diary/storage-import`). | MISSING | `grep -rniE 'storage-status\|storage-import' src/v2` = 0. | A Diary that cannot save (Nextcloud down) gives no explanation. | NO | M | No |
| E6 | Markdown workspace: files, editor, links, graph, trash, import, export | Browse and edit the Diary as Markdown files; wikilinks and a local graph; trash; import and export (`DiaryMarkdownWorkspace.tsx:27`, `diary-workspace.ts`, `DiaryWorkspaceTrash.tsx`, `DiaryWorkspaceImport.tsx`, `diary-graph/LocalGraph.tsx`). | MISSING | `grep -rniE 'workspace-export\|workspace-import\|diary-workspace\|LocalGraph' src/v2` = 0. | The file-style Diary, including restoring something deleted, is gone. | YES (if the managed Diary is used) | L | No |
| E7 | Obsidian / WebDAV sharing and connectors | Share the Diary with other apps; connector setup (`DiaryConnectors.tsx:16`, `DiarySharing.tsx:13`, `/api/diary-connector`, `/api/profile/diary-connectors`). | MISSING | `grep -rniE 'diary-connector\|DiarySharing' src/v2` = 0. | Cannot connect a notes app. | YES (if used) | M | No |
| E8 | Diary recovery and "uncertain save" banner | Recovers text after a failed save; says when a save is uncertain (`diary-local-recovery.ts`, `diary-server-recovery.ts`, `qa/diary-uncertain-1422.cjs`). | MISSING | No match in `src/v2` (part of E2). | An entry could be lost after a failed save (once E2 exists without this). | YES (with E2) | M | No |
| E9 | Diary hidden when off | Diary entry hidden for an account with Diary off, notice if unreachable (`DiaryView.tsx:43`). | DONE | `src/v2/lib/unfinished-model.ts:36-38`, `shell/AppShell.tsx`. | None. | NO | - | No |
| E10 | Mirror chats to the Diary | Setting (`PersonalizationSettings.tsx:61`). | DONE | `shell/SettingsPanes.tsx:268-272`. | None. | NO | - | No |

## F. Models and engine (administrators; members see a read-only page)

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| F1 | Installed models list | Table with size, context, roles, status (`models/LibraryTab.tsx:67`). | DONE | `v2/surfaces/Engine.tsx:77-110`. | None. | NO | - | No |
| F2 | Model settings page | Context length, GPU layers, sampling overrides, thinking, MTP, presets, calibration (`models/ConfigureTab.tsx:29`, `MtpControl.tsx`, `SamplingPresetsControl.tsx`). | PARTIAL | `Engine.tsx:308-320` shows name, size, context, status; MTP switch only in Settings > Engine (`SettingsPanes.tsx:322-337`). | Cannot change how a model runs. | YES | L | No |
| F3 | Load, unload, switch model | Start and stop a model (`LibraryTab.tsx`, `/api/models/load`). | MISSING | `grep -rniE 'models/load\|models/unload' src/v2` = 1 (the MTP reload only: `SettingsPanes.tsx:331`). | Cannot load or unload a model. | YES | S | No |
| F4 | Delete a model, clean up missing files | `LibraryTab.tsx`, `delete-model-sequence.ts`, `/api/models/delete`, `/api/models/prune-missing`. | MISSING | `grep -rniE 'models/delete\|prune-missing' src/v2` = 0. | Cannot free disk space from the UI. | YES | S | No |
| F5 | Add a model: find on Hugging Face, fit estimate, download, register a local file | Search, "fits your hardware" guidance, start download, add a file by path (`models/DownloadTab.tsx:23`, `GuidedOptimize.tsx`, `register.ts`, `/api/model-manager/*`, `/api/models/estimate`). | PARTIAL | View and cancel jobs: `Engine.tsx:323-352`. `grep -rniE 'model-manager/search\|models/estimate' src/v2` = 0. | Cannot add or download a model. | YES | M | No |
| F6 | Auto-tune: start, cancel, resume, clear, settings, list untuned | `models/AutoTune.tsx:64`, `/api/models/autotune/*`. | PARTIAL | Read-only status and history: `Engine.tsx:354-397`. | Cannot run or stop a tune. | YES | M | No |
| F7 | Calibration and benchmarks | `NativeCalibration.tsx:12`, `models/BenchmarksTab.tsx`, `EvidenceList.tsx`, `/api/models/calibration`, `/api/models/evidence`. | MISSING | `grep -rniE 'calibration\|models/evidence' src/v2` = 0. | Lose measured-speed evidence views. | NO | M | No |
| F8 | Inference machines: add, test, assign what runs where | Add machines, assign Fast/Smart/Code/Vision/embedding/reranker/decision services (`machines/InferenceMachinesSettings.tsx:94`, `models/ServiceAssignments.tsx`, `/api/models/machines`, `/api/models/assignments`). | PARTIAL | Read-only view: `Engine.tsx:404-433`. | Cannot move a service to another machine. | YES | L | No |
| F9 | Routing: which model is Fast, Smart, Code, Vision; allowed routing modes | `models/RoutingModeSection.tsx`, `setAutoRoles`, `saveAllowedRoutingModes`, `/api/auto-roles`, `/api/routing-mode/allowed`. | PARTIAL | Read-only roles and default mode: `SettingsPanes.tsx:286-305`; `grep -rniE 'setAutoRoles\|routing-mode/allowed' src/v2` = 0. | Cannot reassign roles or restrict cloud use. | YES | M | No |
| F10 | Memory budget, idle unload, preset reload | `ModelsSettings.tsx`, `/api/models/inference-budget`, `/api/models/idle-unload`, `/api/models/presets/reload`. | MISSING | `grep -rniE 'idle-unload\|inference-budget\|presets/reload' src/v2` = 0. | Cannot change how long idle models stay loaded. | NO | S | No |
| F11 | Decision service settings | `features/DecisionServiceSettings.tsx:7`, `/api/admin/decision-settings`. | MISSING | `grep -rni 'decision-settings' src/v2` = 0. | Cannot configure the "which route" decider. | OWNER | S | No |
| F12 | Usage: tokens, replies, streaks, heat map | `UsageView.tsx:58`, `/api/usage`. | PARTIAL | `Engine.tsx:436-480` (tiles and 20-week map). Missing: by-model table, peak hour, tool calls, month browsing, all-accounts view (`/api/usage/aggregate`; `grep -rni 'usage/aggregate' src/v2` = 0). | Less detail; no admin all-accounts view. | NO | S | No |
| F13 | Service status page | Health of services, MCP servers, live engine figures (`SettingsView.tsx` section `status`, `McpStatus.tsx:8`). | PARTIAL | Engine telemetry strip only (`Engine.tsx:489-517`); `grep -rniE 'McpStatus\|mcp-status' src/v2` = 0. | Cannot see which tool servers are connected. | NO | S | No |
| F14 | Members' read-only Models page | Members see what is installed (`models/sections.ts:25-30`). | DONE | `b29e5b2` (Models and Usage tabs, no change links). | None. | NO | - | No |
| F15 | Sampling and MTP switches | `SamplingPresetsControl.tsx`, `MtpControl.tsx`. | DONE | `SettingsPanes.tsx:306-337`. | None. | NO | - | No |

## G. Settings pages

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| G1 | Appearance | Theme, palette, accent, density, fonts, motion (`GeneralSettings.tsx:179`). | PARTIAL | v2 `SettingsDialog.tsx` Appearance and Layout (richer, per browser only). See A10. | Different but not poorer. | NO | - | No |
| G2 | Assistant and style | Response style quick-starts, advanced style, custom instructions, reply language, "what the assistant was told" (`personalization/PersonalizationSettings.tsx:89`, `response-style.ts`, `/api/account/instructions`). | MISSING | `grep -rniE 'account/instructions\|response-style' src/v2` = 0. | The custom instructions the owner wrote cannot be seen or edited; they still apply to every chat. | YES | M | No |
| G3 | Memory (account) | List, edit, forget, clear account memory; project memory shortcuts (`MemorySettings.tsx:18`, `/api/account/memory`). | MISSING | `grep -rni 'account/memory' src/v2` = 0. | Cannot see or erase what the assistant remembers about the person. | YES (privacy) | M | No |
| G4 | Notifications | See A9. | DONE | `SettingsPanes.tsx:88-120`. | None. | NO | - | No |
| G5 | Your data: export, import, retention, archived chats | Export and import conversations; set how long chats are kept; manage archived (`data/DataSettings.tsx:14`, `RetentionSetting.tsx:12`, `/api/export/conversations`, `/api/import/conversations`, `/api/account/retention`). | MISSING | `SettingsPanes.tsx:280` links to the classic page; `grep -rniE 'export/conversations\|import/conversations\|account/retention' src/v2` = 0. | Cannot take your data out, bring it in, or set automatic deletion. | YES | M | No |
| G6 | Usage page | See F12. | PARTIAL | `Engine.tsx:436`. | See F12. | NO | - | No |
| G7 | Account | See B12. | DONE | `SettingsPanes.tsx:121`. | None. | NO | - | No |
| G8 | Security and login | Passkeys, sessions, app passwords, native devices. | PARTIAL | See B8 to B11. | See B8 to B11. | YES | - | No |
| G9 | Diary and storage | Choose or change where files and the Diary live; sign in to Nextcloud; test; pick folder (`StoragePicker.tsx:48`, `StorageChoice.tsx`, `StorageFileBrowser.tsx`, `saveStorage`, `testStorage`, `startNextcloud`, `pollNextcloud`, `connector-address.ts`). | PARTIAL | Read-only: `SettingsPanes.tsx:210-218`; `grep -rniE 'saveStorage\|testStorage\|startNextcloud\|connector-address' src/v2` = 0. The "Sign in again" hint has no button. | If the Nextcloud sign-in expires or the address changes, there is no way to repair it. | YES | L | No |
| G10 | Connected apps (Google Drive, Nextcloud) | Connect, disconnect, per-tool permissions (Allow, Ask, Block), backup copy (`connectors/ConnectorsSettings.tsx:105`, `PermissionControl.tsx`, `/api/connectors/gdrive/*`, `/api/connectors/nextcloud/policy`). | PARTIAL | Status only: `SettingsPanes.tsx:177-203`. | Cannot connect Drive or change what the assistant may do with it. | YES | L | No |
| G11 | Customise: skills, connectors, plugins, tool servers (MCP) | Catalogue, add by URL or key, OAuth, review tools, add to a project (`plugins/PluginsView.tsx:37`, `/api/admin/mcp-directory`, `/api/mcp-keys`, `/api/mcp-oauth`, `/api/plugins/directory`). | MISSING | `grep -rniE 'PluginsView\|mcp-keys\|mcp-oauth\|mcp-directory' src/v2` = 0 (Agents Access "Add an MCP server" is a sample). | Cannot add or manage skills and tool servers. | OWNER (YES if MCP is used) | L | No |
| G12 | AI providers | Add, edit, test, delete OpenAI-compatible providers; ChatGPT device login; NVIDIA hints (`ProviderForm.tsx:73`, `ChatGptConnect.tsx:13`, `createProvider`, `startChatGptLogin`). | PARTIAL | Lists, disconnects ChatGPT: `SettingsPanes.tsx:218-241`; `grep -rniE 'createProvider\|startChatGptLogin\|testProvider' src/v2` = 0. | Cannot add a cloud provider or connect ChatGPT. | YES (if cloud is used) | M | No |
| G13 | Users: members, invitations, recovery links, disable, delete | `SettingsView.tsx:222-340`, `fetchUsers`, `createInvitation`, `createRecovery`, `setUserDisabled`, `deleteUser`. | MISSING | `grep -rniE 'fetchUsers\|createInvitation\|createRecovery\|admin/users' src/v2` = 0 (IA doc: "Members: not in v2"). | The owner could not add or remove a person. | YES | M | No |
| G14 | Features and Experimental switches | Turn deployment features on or off (`features/FeatureSettings.tsx:13`, `/api/admin/features`). | MISSING | v2's own Advanced switch is browser-local (`lib/unfinished.tsx`). `grep -rni 'admin/features' src/v2` = 0. | Cannot turn features such as Spaces, Code or chat organising on or off. | YES | S | No |
| G15 | Web address | Set and remove the public address (`web-address/WebAddressSettings.tsx:25`, `/api/admin/web-address`). | MISSING | `grep -rni 'web-address' src/v2` = 0. | Cannot change the address from the UI (rare). | NO | S | No |
| G16 | Backups | Off-site backup: connect Drive or S3, run, verify, recovery key, restore (`offsite-backup/OffsiteBackupSettings.tsx:51`, `GoogleDriveSetup.tsx`, `/api/admin/offsite-backup/*`). | MISSING | `grep -rni 'offsite-backup' src/v2` = 0. | Cannot see, run or verify backups, or get the recovery key. | YES | M | No |
| G17 | Capabilities report | Which retrieval and tools are available (`GeneralSettings.tsx:154`, `/api/models/capabilities`). | MISSING | `grep -rni 'capabilities' src/v2` = 0. | Lose a status page. | NO | S | No |
| G18 | Settings page links and back behaviour | Deep links, "came from Settings" return (`settings-nav.ts`, `settings-focus.ts`). | MISSING | v2 Settings is a dialog (`SettingsDialog.tsx`). | Settings pages cannot be linked. | NO | S | No |

## H. Other classic views

| ID | Area | Classic feature (evidence) | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| H1 | Spaces | A library of Spaces with pages, editor with autosave and conflict handling, search (`spaces/SpacesView.tsx:21`, `PageEditor.tsx`, `/api/spaces`; shown only when the server has the routes: `App.tsx:857`). | MISSING | `grep -rniE 'spaces-api\|SpacesView\|/api/spaces' src/v2` = 0. | Pages written there are no longer reachable. | OWNER (YES if `/api/spaces` answers on live) | L | ui-backend: check whether `/api/spaces` answers for the owner's account |
| H2 | Coworkers | Named assistants with their own brief, default Space, tools; conversations (`coworkers/CoworkersView.tsx:27`, `CoworkerSettings.tsx`, `/api/specialists`). | MISSING | `grep -rniE 'specialists\|CoworkersView' src/v2` = 0. | Coworkers and their chats are not reachable. | OWNER (YES if `/api/specialists` answers on live) | L | ui-backend: same check for `/api/specialists` |
| H3 | Code workspace (separate mode with sidebar) | Chat/Code switch, coding projects and tasks lists, plugins page (`ModeSwitch.tsx:14`, `CodingWorkspace.tsx`, `Sidebar.tsx:790-846`, flag `codeHarness`). | PARTIAL | Agents > Live code tasks only (`Agents.tsx:897-906`). | See D9 and C27. | YES (if code is used) | L | No |
| H4 | Archived chats page | See C21. | DONE | `Rail.tsx:321`. | None. | NO | - | No |
| H5 | Active code task banner | A banner on every page for a running code task (`code/ActiveCodeTasks.tsx`, `App.tsx:2018`). | PARTIAL | `data/active-tasks.tsx` feeds Agents and the rail badge. | Less visible. | NO | S | No |
| H6 | Unbuilt previews (`FeaturePreview`, `PreviewPanel.tsx`) | Placeholder screens when `previews` is on (`App.tsx:2028`). | n/a | Not a feature; deleted with classic. | None. | NO | - | No |

## I. Helper modules (`src/*.ts`) and whether v2 uses them

A module v2 imports stays (it is "shared"). A module only classic imports goes with classic. Full lists are in the removal plan, section B.

| ID | Module | Used by v2? | What it carries | Matching rows |
|---|---|---|---|---|
| I1 | `chat-export.ts`, `chat-move.ts`, `chat-archive.ts`, `chat-title.ts`, `chat-labels.ts`, `chat-save.ts`, `list-save.ts`, `request-cache.ts` | Yes (`Rail.tsx`, `workspace.tsx`, `use-chat.ts`) | Chat list and history | C20, C21, C29, C30 |
| I2 | `interrupted-reply.ts` | Yes, indirectly (imported by `api.ts:31` and `transcript-variants.ts:14`, which v2 imports) | Retry or continue | C2 |
| I3 | `attached-files.ts`, `turn-images.ts`, `project-files.ts`, `project-limits.ts`, `folder-import.ts`, `sources.ts`, `source-status.ts`, `source-refresh.ts` | No | Uploads and sources | C10, D5, D6, D7 |
| I4 | `diary-data.ts` (shared); `diary-conversation.ts`, `diary-errors.ts`, `diary-extras.ts`, `diary-file-search.ts`, `diary-loaded-search.ts`, `diary-local-graph.ts`, `diary-local-recovery.ts`, `diary-presence.ts`, `diary-server-recovery.ts`, `diary-storage-poll.ts`, `diary-workspace.ts` | `diary-data` only | Diary reading vs writing | E2 to E8 |
| I5 | `connector-address.ts`, `mcp-server-label.ts`, `mcp-summary.ts` | No | Nextcloud and tool-server addresses and labels | G9, G10, G11 |
| I6 | `context-meter.ts`, `stats-anchor.ts`, `stats-engine-text.ts`, `statsbar-visibility.ts`, `reply-telemetry.ts`, `thinking-time.ts` | No | Stats and memory gauge | C15, C16 |
| I7 | `chat-frame.ts`, `chat-organise.ts`, `skill-pin-store.ts`, `sidebar-search.ts`, `sidebar-order.ts`, `space-page-search.ts` | No | Organising and search | C17 to C19, C22, C28 |
| I8 | `open-approvals.ts` | No | Pending approvals | C7 |
| I9 | `appearance.ts`, `useAppearance.ts`, `theme-family.ts`, `fit-to-viewport.ts`, `logo-*.ts`, `favicon.ts`, `hemisphere.ts` | No | Classic look and logo | A5, A10, A12 |
| I10 | `i18n/**` (all 10 languages) | Yes, `src/v2` calls `t()` 5 times | Interface language | A11 |
| I11 | `user-preferences.ts`, `model-reads.ts`, `model-kind.ts`, `model-display-name.ts`, `tool-catalogue.ts`, `tool-call-state.ts`, `transcript-*.ts`, `applied-writes.ts`, `regenerate.ts`, `failure-copy.ts`, `source-chips.ts`, `api.ts`, `types.ts` | Yes | Core of chat | C1 to C14 |
| I12 | `stale-shell-guard.ts`, `routes.ts`, `last-view.ts`, `settings-nav.ts`, `area-gate.ts` | No | Entry and navigation | A1 to A3, G18 |

## K. Places where v2 itself sends the person to classic (dead ends once classic is gone)

These must be rewired to real v2 screens (or removed) before classic is deleted. Each is a user-visible link.

| ID | Where (file:line) | Goes to | Fix |
|---|---|---|---|
| K1 | `shell/SignIn.tsx:39` | `/` (passkey, setup, invitation) | Becomes real with B2 to B6 |
| K2 | `shell/SettingsPanes.tsx:157` | `/settings/security` (add passkey) | B8 |
| K3 | `shell/SettingsPanes.tsx:199` | `/customise/connectors` | G10 |
| K4 | `shell/SettingsPanes.tsx:217` | `/settings/diary` (storage) | G9 |
| K5 | `shell/SettingsPanes.tsx:224,232` | `/settings/providers` | G12 |
| K6 | `shell/SettingsPanes.tsx:280` | `/settings/data` | G5 |
| K7 | `surfaces/Diary.tsx:93` | `/diary` | E2 |
| K8 | `surfaces/Engine.tsx:81,306,316,349,394,431` | `/models` (five links, one helper) | F2 to F9 |
| K9 | `surfaces/Projects.tsx:154` | text "Add them in the classic project page" | D3 |
| K10 | `components/Composer.tsx:82` | text "Attach files in the classic chat" (unfinished switch only) | C10 |
| K11 | `shell/Rail.tsx:382` | `window.location.href = '/'` "Classic Noevia" (becomes a self-loop when v2 is at `/`) | Remove, or point at the opt-out during the soak stage |

Total: 16 user-visible hand-offs in 7 files, counting each link (15 with the unfinished switch off; K10 shows only with it on).

## L. v2-only items that are placeholders (no classic counterpart, hidden by default)

From the audit (`v2-placeholder-audit-2026-11-29.md`). They do not block removal of classic, but must be deleted or built before v2 is called finished. All are behind Settings > Advanced > Show unfinished features.

| ID | Area | What | v2 status | v2 evidence | Impact if classic were removed today | Blocks? | Size | Backend? |
|---|---|---|---|---|---|---|---|---|
| L1 | Agents | Feed, tasks, "while you were away", channels, composer, harness chooser and canned run, run tree (audit AG1 to AG16) | PLACEHOLDER | `surfaces/Agents.tsx`, `data/mock.ts`; hidden by `lib/unfinished-model.ts:33-39` unless `/api/agents/*` answers | None (classic had no Agents). | NO | L to build | ui-backend: `NOEVIA_AGENTS_FEED` switch (noevia#3423, #3424); runs and approvals routes (audit B2 rows) |
| L2 | Agents | Access rules, subscriptions, suggested connectors, "Add an MCP server" (audit AG18 to AG21) | PLACEHOLDER | `Agents.tsx:1234-1292` | None. | NO | Delete or build | ui-backend: audit S3 and S4 |
| L3 | Projects | Vault and Inbox notes (audit PR1, PR2) | PLACEHOLDER | `Projects.tsx:211-427`, `mock.ts:117` | None. | NO | Delete or build | ui-backend: a vault route (none in `api.ts`) |
| L4 | Diary | Calendar and entry preview (audit DI1 to DI3) | PLACEHOLDER | `Diary.tsx:137-206` | None. | NO | Delete after E2 | No |
| L5 | Engine | Sample Downloads, Auto-tune, Machines, Usage, Model card (audit EN1 to EN6) | PLACEHOLDER | `Engine.tsx:37-278`, shown only with the switch | None. | NO | Delete (real versions exist, rows F5, F6, F8, F12) | No |
| L6 | Top bar and Agents | Remote Browser pill, Feed button, inspector tab (audit S1, AG5, AG14) | PLACEHOLDER | `Agents.tsx:198-252`, `QuickToggles.tsx` | None. | NO | Delete or build | ui-backend: a remote-browser container and route |
| L7 | Chat | Interactive cards with a "Preview" badge: answers are not sent to the assistant (audit CH7) | PLACEHOLDER | `genui/Renderer.tsx:259-280` | None. | NO | M | ui-backend: `POST /api/chat/ui-events` (audit B2) |

---

## Counts (computed from the tables above)

131 rows (A to H classic features: 123, plus 7 v2-only placeholders in L, plus 1 "n/a" row, H6).

| Section | Rows | DONE | PARTIAL | MISSING | PLACEHOLDER |
|---|---|---|---|---|---|
| A Entry, routing, shell | 16 | 2 | 7 | 7 | 0 |
| B Sign-in, accounts, devices | 13 | 4 | 1 | 8 | 0 |
| C Chat | 31 | 15 | 7 | 9 | 0 |
| D Projects | 15 | 2 | 7 | 6 | 0 |
| E Diary | 10 | 3 | 1 | 6 | 0 |
| F Models and engine | 15 | 3 | 7 | 5 | 0 |
| G Settings | 18 | 2 | 6 | 10 | 0 |
| H Other views | 6 | 1 | 2 | 2 | 0 (1 n/a) |
| L v2-only placeholders | 7 | 0 | 0 | 0 | 7 |
| **Total** | **131** | **32** | **38** | **53** | **7** (+1 n/a) |

Blocks removal today:

| Verdict | Rows | Meaning |
|---|---|---|
| YES (firm) | 34 | A1 A3 A4 B2 B3 B4 B5 B6 B8 C7 C10 D1 D3 D4 D5 E2 E4 E8 F2 F3 F4 F5 F6 F8 F9 G2 G3 G5 G8 G9 G10 G13 G14 G16. G8 only repeats B8 to B11, so 33 distinct. |
| YES (only if the feature is on for this server or used) | 12 | A6 B10 B11 C11 C13 C27 D6 D9 E6 E7 G12 H3 |
| OWNER (owner decides, counts as a blocker until then) | 7 | A11 languages, D8 research, D10 browser tasks, F11 decision service, G11 Customise, H1 Spaces, H2 Coworkers |
| NO | 78 | Nice to have, or cosmetic, or already DONE |

So **46 of 131 rows are blockers (34 firm, 12 conditional) and 7 more are the owner's call.** Of the 123 classic-feature rows, 32 are fully done in v2 (26 percent) and 38 are partly done.

Rough effort, sequential agent time (S about a quarter day, M half a day, L about three days; agents can work areas in parallel): the 33 firm blockers are about 30 agent-days (11 S, 14 M, 2 M-to-L, 6 L); the 12 conditional ones add about 15; the 7 owner items add about 15 if all are wanted. Plus the test replacement in the removal plan (stage 0).

## Parity blockers, ranked

What must exist in v2 before classic can be removed, most urgent first. Sizes use the brief's scale. A "(if X)" blocker only counts when that feature is switched on for the live server; the overseer confirms each condition first (the checks are in the removal plan, section C).

Package order is also build order: a person who cannot sign in cannot test anything else.

| Rank | Blocker (rows) | Why it is first | Size |
|---|---|---|---|
| 1 | **Get in.** Passkey sign-in (B2), accept invitation (B5), password recovery (B6), add and rename a passkey in Settings (B8) | Without these some people are locked out of v2 entirely | B2 M, B5 S, B6 S, B8 M |
| 2 | **First-run setup and onboarding** (B3, B4) | A rebuilt or second server cannot be set up; new members skip guided start | L |
| 3 | **Be the front door.** Old links redirect (A1), stale-page guard (A3), install icons, manifest, theme before first paint (A4); `/device` page if native sign-in is on (A6) | Needed the moment v2 is served at `/`; all small | A1 S (+ server), A3 S, A4 S, A6 S |
| 4 | **Pending approvals survive reload** (C7) | Safety: an assistant waiting for permission must never be invisible | M |
| 5 | **Projects can hold files and be edited** (D3 edit instructions, D4 memory, D5 file upload, D1 archive and restore; D6 folder import and linked folders if used) | Projects are the core of daily use; archived ones are invisible today | D3 M, D4 S, D5 M-L, D1 S, D6 L |
| 6 | **Chat attachments** (C10) | Cannot ask about a file or photo | M-L |
| 7 | **Diary can be written and is safe** (E2 write and save, E8 recovery, E4 agent-read permission; E6 file workspace and E7 notes-app sharing if used) | Today v2 can only read the Diary | E2 L, E8 M, E4 S, E6 L, E7 M |
| 8 | **Your data and privacy** (G2 assistant and style, G3 memory, G5 export, import, retention) | The person cannot see or erase what is remembered, or take data out | M each |
| 9 | **Connections** (G9 storage sign-in, G10 Drive and Nextcloud, G12 providers and ChatGPT, C11 per-chat tools, C13 cloud model choice, B11 app passwords) | Repairing an expired sign-in and using connectors need these | G9 L, G10 L, G12 M, C11 M, C13 M, B11 M |
| 10 | **Administration** (G13 members, G14 feature switches, G16 backups; F3 load and unload, F4 delete, F5 download, F6 auto-tune start, F8 machines, F9 routing, F2 model settings) | The owner runs the server from these pages | G13 M, G14 S, G16 M, F3 S, F4 S, F5 M, F6 M, F8 L, F9 M, F2 L |
| 11 | **Code tasks, if used** (C27 start from chat, D9 and H3 plan review and activity) | Only if the code harness is on | L (one build covers C27, D9, H3) |
| 12 | **Owner decisions** (A11 ten languages L, D8 research L, D10 browser M, F11 decision service S, G11 Customise L, H1 Spaces L, H2 Coworkers L) | The owner may waive any of them by saying he does not use it | as listed |
| 13 | **Replace the tests** (not a feature row): v2 has 4 unit-test files and no browser tests in CI; classic has 352 unit-test files and 383 browser scripts | Deleting classic deletes its safety net; v2 needs its own before then | L (see removal plan, stage 0) |

What the owner can say to shorten this list: "I do not use Spaces, Coworkers, Customise, Code, Research or the browser tool" (removes ranks 11 and 12 except languages), and "English only is fine" (removes the language item).
