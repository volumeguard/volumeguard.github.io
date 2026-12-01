# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Current state

The extension is implemented in `volcon/` (the git clone, branch `main`): a Manifest V3 Chrome/Edge extension, v0.1.0. **Read `volcon/CLAUDE.md` for commands, architecture and constraints.** The workspace root `c:\20300\github\volconex` is not a git repo; run git and npm commands inside `volcon/`.

Workspace root files: `idea.md` (product brief), `plan.md` (development plan: security, UX, performance, conventions, roadmap), `identity.md` (name, description, store copy), `stitchdesign.md` (the prompt used for Google Stitch), `logo.png` (6 logo concepts), `volumeguard_logo.png` (chosen logo). Design source: Stitch project "Browser Extension Design" (`589269071911317798`), reachable through the `stitch` MCP server.

## Product intent (from idea.md)

A browser extension that normalizes perceived volume while watching movies/TV. The user sets a target volume before playback. During playback the extension automatically lowers volume when a scene (song, action sequence) gets louder due to editing, and raises it when volume drops (e.g. quiet dialogue), keeping output matched to the user's target level.

Implemented as a content script that routes media elements through Web Audio (see `volcon/docs/adr/0001-architecture.md`). DRM-protected / cross-origin streams cannot use that path, so the popup offers an experimental **compatibility mode** (`chrome.tabCapture` + offscreen document, optional permissions). It is covered by automated tests except Chrome's real capture handoff; verify on real sites with `volcon/docs/qa.md`.
