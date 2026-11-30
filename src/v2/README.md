# Noevia UI v2: Phase 1 shell

The five-surface shell from the UI council (OPUS-DESIGN-SPEC, NEON-ARCHITECTURE-PLAN Phase 1):
Chat, Agents, Projects, Diary and Engine. It uses static preview data from `data/mock.ts` and
makes no API calls.

- `npm run dev` serves it at http://localhost:5174/ (and /ui-v2.html) (there is a hash route per surface: `#/agents`, `#/engine`…).
- `npm run build` writes `dist/` (`ui-v2.html`, the same page as `index.html`, `v2-assets/`), and `npm run preview` serves that build.
- `npm run lint:v2` enforces the spec's ⚙ rules: one token file, no literals, arbitrary values,
  z-index, hand-rolled overlays, blur/glass, `transition: all` or `100vh`.

**Build:** `vite.v2.config.ts` is the only Vite config (the classic client was removed). Tailwind reaches only `src/v2` (`tokens.css` imports it with
`source("./")`).

**Layout:** `tokens.css` holds every value. `components/ui/` holds the shadcn-style primitives (Radix and
Vaul). `shell/` holds the rail, the topbar and inspector layout, the mobile tab bar and the settings
dialog. `surfaces/` holds one file per surface.
