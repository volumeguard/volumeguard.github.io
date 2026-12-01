# Volume Guard — Development Plan

Written for: you, as the developer building the extension. Inputs: [idea.md](idea.md), [identity.md](identity.md), the Stitch designs (project `589269071911317798`), [volumeguard_logo.png](volumeguard_logo.png).

## 1. Product in one paragraph

The user sets a **target volume** once. While a movie/series plays in the browser, Volume Guard measures the loudness of the media audio and continuously adjusts a gain stage so that loud scenes (songs, action) are pulled down and quiet scenes (dialogue) are lifted toward that target. Everything runs locally in the browser. No account, no server, no data leaves the device.

**Non-goals (v1):** system-wide audio, equalizer/enhancement, recording, cloud sync, analytics, a backend of any kind.

> The installed `backend-dev-guidelines` skill does not apply to this project (no server). Revisit it only if a backend is ever added.

## 2. Key decisions (proposed — confirm before Phase 1)

| # | Decision | Proposal | Why |
|---|---|---|---|
| D1 | Target browsers v1 | Chrome + Edge (Chromium, Manifest V3). Firefox later. | One codebase, largest audience. |
| D2 | Audio approach | Content script → Web Audio graph on each `<video>`/`<audio>` element | No extra permissions, per-element control, works offline. Alternative `chrome.tabCapture` + offscreen document is the fallback (see Risks). |
| D3 | Language / tooling | TypeScript (strict), Vite-based extension build (WXT recommended), Vitest, Playwright | Typed messaging, fast builds, real-browser E2E. |
| D4 | UI | Popup + options page in Preact (or plain Web Components); in-page widget in vanilla TS inside a Shadow DOM | Small bundle; widget must not depend on a framework. |
| D5 | "Target volume" meaning | Slider 0–100 maps to a **target loudness** (about −40 to −14 LUFS-style units), applied on top of the player's own volume slider | Keeps the player's controls working; avoids fighting the user. |
| D6 | Runtime dependencies | Zero if possible (a tiny schema validator is the only candidate) | Supply-chain risk and bundle size. |
| D7 | Repo | Work in `volcon/` (the git clone); rename the GitHub repo to `volume-guard` if desired | Name alignment with [identity.md](identity.md). |

## 3. Architecture

```
┌────────────────────────── Browser tab (each frame) ───────────────────────────┐
│ Content script (isolated world)                                               │
│   MediaDiscovery ──► MediaController (one per element, WeakMap)               │
│                         source → K-weight filters → Analyser ──► LoudnessMeter │
│                         source → GainNode(correction) → Limiter → destination │
│                         GainController (pure DSP: target, ballistics, limits)  │
│   Widget (Shadow DOM) ◄──► message bus                                        │
└───────────────▲───────────────────────────────────────────────────────────────┘
                │ typed, validated messages (chrome.runtime / tabs)
┌───────────────┴──────────┐   ┌──────────────────┐   ┌────────────────────────┐
│ Service worker (MV3)     │   │ Popup (360×600)  │   │ Options page           │
│ settings, per-site rules,│   │ dial, live meter │   │ limits, sites, shortcuts│
│ badge, shortcuts         │   │ status, presets  │   │ theme, about/privacy    │
└──────────────────────────┘   └──────────────────┘   └────────────────────────┘
          chrome.storage.sync (settings)   chrome.storage.session (ephemeral state)
```

### 3.1 DSP design (the core of the product)

1. **Measure:** apply K-weighting (high-shelf + high-pass `BiquadFilterNode`s) and compute mean-square energy over a ~400 ms momentary window and a ~3 s short-term window. Report as LUFS-like dB. Use an absolute gate (about −60) so silence and room tone are never "boosted".
2. **Decide (pure function, no Web Audio):**
   `desiredGain = clamp(target − smoothedLoudness, −maxReduction, +maxBoost)`
   - **Attack** (getting louder): fast, about 80–150 ms, so loud scenes are pulled down quickly.
   - **Release** (getting quieter): slow, about 1–2 s, so dialogue pauses do not "pump" the volume.
   - **Dialogue hold:** short hysteresis band (about ±1.5 dB) so tiny changes do not move the gain.
   - **Slew limit:** maximum dB-per-second change so corrections never sound like jumps.
3. **Apply:** `GainNode.gain.setTargetAtTime(...)` for click-free transitions.
4. **Protect:** a limiter/compressor after the gain stage (fast attack, high ratio, ceiling near −1 dBFS) catches the transient before the meter reacts. Defaults: max boost +6 dB, max reduction −24 dB.
5. **No lookahead.** A delay would desync audio from video, so a very short overshoot at a sudden loud cut is unavoidable; the limiter covers it. Document this limit in the UI help text.

Where the loop runs (decide in the Phase 0 spike):
- **A. AudioWorklet**: off the main thread, best performance; may be blocked by a page's CSP.
- **B. AnalyserNode + timer in the content script**: simpler and CSP-proof. Chrome does not throttle timers on tabs that are playing audio, so this is viable. Prefer B unless the spike shows a measurable main-thread cost.

### 3.2 Folder structure (proposal)

```
src/
  background/        service worker entry, settings service, shortcuts, badge
  content/           entry, media-discovery, media-controller, widget/
  dsp/               pure TypeScript: loudness, gain-controller, presets (no DOM, no Web Audio)
  ui/                popup/, options/, shared components, design tokens
  shared/            messages.ts (discriminated unions), schema.ts, storage.ts, constants.ts
  _locales/en/       messages.json (chrome.i18n)
tests/
  unit/              dsp + shared
  e2e/               Playwright with the built extension loaded
  fixtures/          synthetic audio pages (loud/quiet tones, speech + music mixes)
docs/adr/            architecture decision records
```

`dsp/` must not import anything from the browser. That keeps the hardest logic fully unit-testable.

## 4. Security plan

**Threat model.** The extension runs inside every video page, so the page is hostile input. Main risks: over-broad permissions, a page tricking the extension, malicious or buggy dependencies, a compromised store account, and loud-audio ear damage from a bug.

### 4.1 Permissions and exposure
- Manifest V3 only. No `<all_urls>` host permission granted at install.
- Request the minimum: `storage`, `activeTab`, `scripting`, `commands`. Add `optional_host_permissions: ["*://*/*"]` and ask per site with `chrome.permissions.request` the first time the user enables a site; register content scripts only for granted origins.
- No `tabs`, `webRequest`, `cookies`, `history`, or `downloads` permissions. No remote code, no `eval`, no inline scripts; keep the default strict extension CSP.
- No network access from the extension at all in v1 (no analytics, no telemetry, no remote config, no fonts or images fetched from CDNs; bundle Inter locally).
- Publish a short privacy policy: "audio is analyzed locally and never stored or transmitted".

### 4.2 Content-script hardening
- Isolated world only; never inject into the `MAIN` world and expose no `window` API to the page.
- Treat all page events as untrusted: ignore synthetic events (`event.isTrusted`) for widget actions.
- Widget lives in a **closed Shadow DOM**; use `textContent` / `createElement`, never `innerHTML` with dynamic data. Style with our own CSS only.
- Never read or send page content, URLs beyond the hostname used for per-site rules, or media metadata beyond what the UI needs.
- Handle `<video>` inside iframes, shadow roots, and `about:blank` frames without widening permissions.

### 4.3 Messaging and storage
- Every message is a member of a typed discriminated union and is validated at the boundary (schema check, unknown fields rejected). Reject messages where `sender.id !== chrome.runtime.id`.
- Settings are validated on read with safe defaults and a `schemaVersion` with explicit migrations. Corrupt data resets to defaults instead of crashing.
- Per-site rules key on hostname only. Respect `chrome.storage.sync` limits (about 8 KB per item, limited write rate): debounce writes.

### 4.4 Safety behavior ("fail safe")
- If the audio graph cannot be built, or the media outputs silence because it is cross-origin without CORS or DRM-protected, **do not mute or alter playback**: show the "audio blocked" state and leave the player untouched.
- `createMediaElementSource` can be called only once per element and cannot be undone. On any later error, switch the existing graph to a **passthrough** (gain 1.0, limiter bypassed), never leave it half-configured.
- Hearing protection: hard cap on boost (default +6 dB, user max +12 dB with a warning), output limiter always on, a slew limit, and an emergency rule: if the output peak passes a safety threshold, attenuate immediately.
- A global **Off / Bypass** switch always restores the untouched signal path.

### 4.5 Supply chain and release
- Commit the lockfile; pin exact versions; run `npm audit` and an outdated-dependency check in CI; review any new dependency (size, maintainers, install scripts). Prefer zero runtime dependencies.
- Enable 2FA on the Chrome Web Store developer account and the GitHub account; protect `main` with required checks; build release zips only from CI with provenance.
- Add a `SECURITY.md` with a reporting address. Keep a short threat-model note in `docs/`.
- Before every release run the checklist: permissions diff vs. last release, no new network calls, CSP unchanged, bundle contains no `eval`/`new Function`.

## 5. UX plan

Source of truth: the Stitch project (popup, settings, onboarding, in-page widget, states). Pull the HTML/screens via the Stitch MCP when building each screen and extract tokens (colors, type scale, radii, spacing) into `ui/tokens.css`.

### 5.1 Principles
1. **Set once, forget it.** The first-run flow ends in under 30 seconds with a working default.
2. **Always explain what it is doing.** Live badge: *Stable ✓ / Loud scene — lowering ↓ / Quiet scene — raising ↑* with the current dB offset.
3. **Never surprise the user.** Smooth changes, visible bypass, an obvious off switch, no sound jumps when toggling.
4. **Honest limits.** Clear states for no video, unsupported site, DRM/CORS blocked, paused, and error, each with one clear action.

### 5.2 Screens and flows
| Surface | Key requirements |
|---|---|
| Popup (360 × 600) | Target-volume dial with big numeric readout; live input-vs-output meter with the target line; status badge; presets (Night / Normal / Cinema / Custom); master toggle; "Compare" (A/B bypass) button. |
| Options page | Reaction speed, max boost / max reduction, dialogue boost, limiter strength, per-site rules, shortcuts, theme (Dark / Light / System), reset to defaults, privacy note. |
| Onboarding (3 steps) | Value in one sentence, set the dial, play a video; explain the permission being requested and why, in plain language. |
| In-page widget | Small draggable pill: target, status icon, on/off; expands on hover/focus; remembers position per site; can be hidden. |
| Toolbar icon | Badge state: on, off, working, blocked. |
| Keyboard | `commands` shortcut to toggle (suggest Alt+Shift+V), arrow keys on the dial, full tab order. |

### 5.3 Accessibility and i18n
- WCAG 2.1 AA contrast in both themes; dial exposed as a real slider (`role="slider"`, `aria-valuenow/min/max/text`); status changes announced politely (`aria-live="polite"`) but not spammed.
- Respect `prefers-reduced-motion` and `prefers-color-scheme`; targets at least 44 px in the widget.
- All user-visible strings via `chrome.i18n` from day one (English first); no string concatenation for sentences; test with a long-text pseudo-locale.

### 5.4 UI implementation notes
- Use the installed `modern-web-guidance` skill for HTML/CSS/JS UI work (search before writing UI code) and `ui-taste` for the final polish pass; keep Stitch tokens as the visual authority.
- Performance of the visuals: animate only `transform`/`opacity`; the live meter draws on a canvas only while the popup is open and stops when it is hidden.

## 6. Performance plan

**Budgets** (measure on a mid-range laptop, 1080p stream):

| Metric | Budget |
|---|---|
| Added CPU while playing | under 2% of one core on average |
| Memory per tab | under 20 MB |
| Reaction to a loud cut | gain correction starts within 150 ms |
| Content script size | under 30 KB gzipped (widget lazy-loaded) |
| Popup first paint | under 150 ms |
| Page impact | no added long tasks; no measurable change in the page's INP |

**Tactics**
- Inject nothing until media exists on a permitted site; discover media with a debounced `MutationObserver` plus `play` events, not polling.
- Do analysis only while media is playing: stop the meter on `pause`/`ended`, `suspend()` the `AudioContext` when idle, resume on a user gesture (autoplay policy).
- One shared `AudioContext` per frame; one controller per element tracked in a `WeakMap` so removed elements are garbage-collected; clean up listeners on teardown.
- Compute with preallocated `Float32Array`s; no allocation in the analysis loop; analysis tick about 20–30 Hz, UI updates throttled to about 10–15 Hz.
- Service worker stays stateless (it is killed at will): keep state in `storage.session`; no long timers.
- Keep the widget and options code out of the content bundle (dynamic import).
- Track bundle size in CI (`size-limit`) and fail on regressions.

## 7. Code-writing conventions

**Language and style**
- TypeScript `strict` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`; no `any` (use `unknown` and narrow); no non-null `!` without a comment.
- ESLint (flat config, `typescript-eslint` strict) + Prettier; CI fails on warnings. Named exports only; no default exports; no barrel files that hide dependencies.
- Naming: files `kebab-case.ts`; types/classes/components `PascalCase`; functions/variables `camelCase`; constants `UPPER_SNAKE_CASE`; booleans read as questions (`isPlaying`, `hasAudio`); units in names (`attackMs`, `gainDb`, `targetLufs`).
- Small modules with one responsibility; functions under about 40 lines; early returns over nesting; comments explain *why*, not *what*. JSDoc on exported functions and on every DSP formula with its units.

**Design rules**
- `dsp/` is pure: no DOM, no Web Audio, no `Date.now()` (inject time). It takes numbers in and returns numbers out.
- Errors are values at boundaries: use a small `Result<T, E>` type for operations that can fail (graph creation, storage read, message parse); no silent `catch {}`; log through one `logger` (levels, off in production by default, never logs page URLs or content).
- All cross-context communication goes through `shared/messages.ts` (typed union + validator); no stringly-typed messages.
- Settings go through one `SettingsService`; nothing else touches `chrome.storage` directly.
- State machine for each media controller (`idle → armed → running → blocked | error`) instead of scattered booleans.
- No magic numbers: tunables live in `dsp/constants.ts` with a unit and rationale.

**Git and process**
- Conventional Commits (`feat:`, `fix:`, `perf:`, `refactor:`, `test:`, `docs:`, `chore:`); short-lived branches off `main`; squash merges; PR template with a security/permissions/perf checklist.
- Semantic Versioning with a `CHANGELOG.md`; ADRs in `docs/adr/` for D1–D7 and any later architecture change.
- Definition of done for every PR: types clean, lint clean, tests added/updated, no new permission, size budget held, docs/strings updated.

## 8. Testing strategy

| Level | What | Tool |
|---|---|---|
| Unit | Loudness math, gain controller (attack/release/clamp/gate), settings migration, message validators | Vitest |
| DSP behavior | Feed synthetic signals through the real graph with `OfflineAudioContext`: quiet dialogue-like tone then a loud burst; assert output converges to the target within ±2 dB and never exceeds the ceiling | Vitest + offline audio |
| Component | Popup/options rendering, a11y roles, keyboard use | Vitest + Testing Library, axe |
| E2E | Load the built extension in Chromium, open local fixture pages (loud/quiet video, iframe, shadow DOM, dynamic `<video>`), toggle via popup and shortcut | Playwright |
| Manual matrix | YouTube, Netflix, Prime Video, Hotstar, Disney+, Vimeo, local file; Chrome and Edge; Windows (primary) | Checklist in `docs/qa.md` |
| Safety | Cross-origin/no-CORS media, DRM media, and graph failure must leave audio untouched | E2E + manual |
| Perf | CPU/memory/long-task profiles against the budgets in section 6 | Chrome Performance panel |

CI (GitHub Actions): install with lockfile → typecheck → lint → unit → build → size-limit → E2E → `npm audit` → upload the zip artifact.

## 9. Roadmap

| Phase | Goal | Deliverables | Exit criteria |
|---|---|---|---|
| **0. Feasibility spike** (1–2 days) | Prove the audio approach before building around it | Throwaway extension that attaches a gain + analyser to media on YouTube, Netflix, Prime, Hotstar, a local file | Written findings for: DRM/EME audio, cross-origin/CORS silence, AudioWorklet vs timer under page CSP, per-site result table. Decide D2 and the loop location. |
| **1. Foundation** | Project skeleton and quality gates | Repo layout, TS/ESLint/Prettier, Vitest, Playwright, CI, manifest with minimal permissions, ADRs for D1–D7, `SECURITY.md` | CI green on an empty feature; extension loads unpacked. |
| **2. DSP engine** | The core algorithm, no UI | `dsp/` modules with full unit tests; offline convergence tests | Synthetic loud/quiet signals converge to target within ±2 dB; no clipping; attack/release meet the spec. |
| **3. Media integration** | Make it work on real pages | Media discovery, controller state machine, passthrough fallback, blocked-state detection, per-element cleanup | Works on the Phase 0 sites that can work; fail-safe verified where they cannot. |
| **4. Popup + settings** | The main experience | Popup from the Stitch design, settings service, presets, master toggle, badge, shortcut | Set target → audio levels out; state survives restart; a11y checks pass. |
| **5. Options + per-site + widget** | Control and polish | Options page, per-site rules with runtime permission request, in-page widget, onboarding | A new user reaches a working setup in under 30 s; permissions requested only when needed. |
| **6. Hardening** | Security and performance pass | Permission/CSP audit, threat-model review, fuzzed message validators, perf profiling against budgets, long-run (2 h movie) soak test, memory leak check | All budgets met; no high/medium findings open; soak test shows stable memory. |
| **7. Release** | Chrome Web Store + Edge Add-ons | Icons (16/32/48/128 from [volumeguard_logo.png](volumeguard_logo.png), with a simplified small-size mark), screenshots from the Stitch designs, store listing and privacy policy from [identity.md](identity.md), single-purpose statement, permission justifications | Store review passed; version 1.0.0 tagged. |
| **8. Later** | Growth | Firefox (MV2/MV3 differences), Safari, localization (more languages), tuning from feedback, optional dialogue-focused detection | Based on feedback; any telemetry must be opt-in and reviewed against section 4. |

## 10. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| DRM/EME streams output silence to Web Audio | Core sites (Netflix, Prime) might be unsupported | Phase 0 checks this first. Fallback options: `tabCapture` through an offscreen document, or an honest "not supported on this site" state. Never mute the user's audio. |
| Cross-origin media without CORS gives silence in a media-element source | Some sites break | Detect silence-with-playback and bypass the graph; show the blocked state. |
| `createMediaElementSource` is one-way per element | Cannot undo after attaching | Always keep a passthrough path; attach only after the user enabled the site; reuse the same node. |
| Reaction latency (no lookahead) | Short loud bursts get through | Limiter with fast attack; tune attack time; set expectations in the UI. |
| Pumping or breathing artifacts | Annoying audio | Slow release, hysteresis, gate, slew limit; extensive A/B listening on real clips. |
| Per-site breakage as sites change players | Ongoing maintenance | Generic media discovery, no site-specific selectors; E2E fixtures plus the manual matrix before each release. |
| Store rejection for permissions | Release delay | Minimal permissions, runtime host requests, clear justifications, privacy policy. |
| Ear damage from a bug or high boost | User harm | Boost cap, limiter, emergency attenuation, tested ceiling. |

## 11. Open questions for you

1. Browsers for v1: Chrome and Edge only, or Firefox too?
2. Which sites matter most (this decides the Phase 0 test matrix and the DRM question)?
3. Should "target volume" be a loudness target (proposed) or a simple ceiling plus floor?
4. Do you want to keep both the mobile-size and desktop-size Stitch screens, or only the 360 px popup set?
5. Final name and repo name: "Volume Guard" in the repo (currently the folder is `volcon`)?

## 12. Immediate next steps

1. Confirm the decisions in section 2 and the answers to section 11.
2. Run the Phase 0 spike and record the findings in `docs/adr/0001-audio-approach.md`.
3. Scaffold the project (Phase 1) in `volcon/` and open the first PR with CI green.
