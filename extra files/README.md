# Volume Guard workspace

Volume Guard is a browser extension that keeps movie and TV volume at the level you choose: it lowers loud scenes (songs, action) and raises quiet dialogue, automatically. This folder holds the whole project. It is not a git repository itself; it contains two.

## Repositories

| Folder                  | What it is                                                          | Remote                    |
| ----------------------- | ------------------------------------------------------------------- | ------------------------- |
| [volcon/](volcon/)       | The Chrome/Edge extension (TypeScript, Manifest V3). Start here.    | `masumhasan/volcon`       |
| [webpage/](webpage/)     | The marketing website, `volumeguard.github.io` (planning stage).    | `volumeguard/volumeguard.github.io` |

Run git and npm commands inside those folders, not here.

## Files in this folder

| File                                      | Purpose                                                                  |
| ----------------------------------------- | ------------------------------------------------------------------------ |
| [idea.md](idea.md)                         | The original problem and idea                                            |
| [plan.md](plan.md)                         | Development plan: security, UX, performance, conventions, roadmap        |
| [identity.md](identity.md)                 | Name, description, short description and tagline                         |
| [stitchdesign.md](stitchdesign.md)         | The design prompt used for Google Stitch                                 |
| [CLAUDE.md](CLAUDE.md)                     | Guidance for Claude Code in this workspace                               |
| [volumeguard_logo.png](volumeguard_logo.png) | The chosen logo                                                        |
| [logo.png](logo.png)                       | Six early logo concepts                                                  |

The UI design lives in the Stitch project "Browser Extension Design" (id `589269071911317798`).

## Getting started

```bash
cd volcon
npm install
npm run build
```

Then load `volcon/dist` as an unpacked extension in Chrome or Edge. Full instructions, commands and architecture are in [volcon/README.md](volcon/README.md) and [volcon/CLAUDE.md](volcon/CLAUDE.md).

## Where things stand

- The extension works for ordinary web video. An experimental Compatibility mode targets DRM-protected sites such as Netflix, and still needs hands-on testing; see [volcon/docs/qa.md](volcon/docs/qa.md).
- Not built yet: the in-page floating widget, onboarding, Firefox and Safari support, the store listing, and the website.
