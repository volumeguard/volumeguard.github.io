# Google Stitch Design Prompt — Volume Guard (Smart Volume Control Browser Extension)

## Product overview
Design the UI for **Volume Guard**, a browser extension (Chrome/Edge popup, ~360 × 600 px) for movie and TV series viewers. Problem: in movies, songs and action scenes get much louder through editing, while dialogue scenes are much quieter, forcing viewers to constantly adjust volume by hand. Volume Guard lets the user set a **target volume** before watching. It then monitors the audio of the playing video and automatically lowers the volume when a scene gets louder and raises it when a scene gets quieter, so the loudness always stays at the user's chosen level.

## Design style
- Modern, minimal, cinematic. Dark-first theme (near-black background, e.g. #0F1115) with a light theme variant.
- Accent color: electric violet/indigo (#7C5CFF) with a warm amber (#FFB020) used only for "loud scene detected" states and a teal/green (#2DD4BF) for "stabilized / on target".
- Rounded cards (16px radius), soft shadows, subtle glassmorphism, generous spacing.
- Typography: Inter or similar clean sans-serif; large numerals for volume values.
- Smooth, tasteful micro-interactions (animated level meter, glowing dial). Accessible contrast (WCAG AA), large touch targets, keyboard-friendly.

## Screens to design

### 1. Main popup (primary screen)
- Header: logo + "Volume Guard" wordmark, master On/Off toggle, settings (gear) icon.
- Status chip showing the detected video source (e.g. "Netflix — Playing", or "No video detected" empty state).
- **Hero control:** a large circular dial/slider to set the **Target Volume** (0–100%) with a big numeric readout in the center.
- **Live level visualization:** a real-time horizontal or waveform meter that shows the *incoming* (original) loudness versus the *output* (corrected) loudness, with the target level drawn as a horizontal line. Show the two lines converging to demonstrate the correction.
- **Live action indicator:** a small badge that changes state: "Stable ✓" (teal), "Loud scene — lowering ↓" (amber), "Quiet scene — raising ↑" (blue/violet), with the current gain adjustment (e.g. "−6 dB").
- Quick presets as pill buttons: Night (quiet), Normal, Cinema, Custom.
- Footer: a "Pause correction" button and a link to Advanced settings.

### 2. Advanced settings screen
- **Sensitivity / Reaction speed** slider (Smooth ↔ Instant) with a short helper text.
- **Max boost** and **Max reduction** limits (dB sliders) to protect ears and avoid noise amplification.
- **Dialogue boost** toggle (favors speech clarity).
- **Loud-scene limiter** strength (Low / Medium / High).
- Per-site rules: list of sites (YouTube, Netflix, Prime Video, Hotstar, etc.) with individual toggles and saved target volumes.
- Keyboard shortcut customization and theme switch (Dark / Light / System).

### 3. First-run onboarding (3 short steps)
- Step 1: illustration showing a volume spike versus a calm line → "Never touch the volume knob again."
- Step 2: "Set your volume once" with a demo dial.
- Step 3: "Play a video and let Volume Guard do the rest" with permission explanation and a "Get started" button.

### 4. Empty / edge states
- No video detected, site not supported, audio blocked by DRM, extension paused, and error states, each with a friendly illustration and one clear action.

### 5. In-page floating mini widget (optional overlay)
- A small, draggable, semi-transparent pill over the video player showing the target volume, the status icon, and a quick on/off toggle; it expands on hover to reveal a mini slider.

## Content & tone
Friendly, concise, reassuring. Example microcopy: "Set it once. Watch in peace.", "Loud scene detected — lowering volume", "Back on target".

## Deliverables
Design all screens for both dark and light themes, with component states (default, hover, active, disabled), a consistent design system (colors, type scale, spacing, icons), and a responsive layout for the popup width. Provide a cohesive, polished look suitable for a Chrome Web Store listing.
