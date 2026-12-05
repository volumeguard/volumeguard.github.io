---
title: Getting started
description: Download the zip, load it in Chrome or Edge in six steps, and set your level.
order: 2
group: Start here
---

# Getting started

Volume Guard is not in the Chrome Web Store yet, so you add it to your browser from a zip file. There is nothing to build or install first, and it takes about a minute. You only do it once.

## What you need

- Chrome or Microsoft Edge, version 114 or newer.
- The [volumeguard.zip](https://volumeguard.github.io/releases/volumeguard.zip) file.

## 1. Install it

<!--install-steps-->

> Keep the unzipped `volumeguard` folder where it is. The browser loads the extension from that folder, so if you move or delete it, the extension stops working.

## 2. Set your level

1. Open a page with a video and press play.
2. Click the Volume Guard icon. The popup opens.
3. Turn the dial (or use the slider) to the level you want, or pick **Night**, **Normal** or **Cinema**.

![The Volume Guard popup with the Normal preset: a target dial at 68 percent, live meters for incoming and balanced sound, and preset buttons](/img/popup/popup-normal.webp)

The status line tells you what is happening right now: **On target**, **Taming a loud scene**, **Lifting a quiet scene** or **Waiting for sound**. The two meters show the sound coming in and the balanced sound going out.

## 3. Keep it on for a site

By default Volume Guard runs on the tab where you opened the popup. To have it start by itself every time you visit a site, turn on **Always on for this site** in the popup. Your browser asks for permission for that one site only. You can remove it again in the settings page.

## Everyday controls

| Control | What it does |
| --- | --- |
| Master switch (top of the popup) | Turns Volume Guard on or off everywhere |
| **Pause for 15 min** | Leaves the sound untouched for 15 minutes, then resumes |
| <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>V</kbd> | Turns it on or off from any page (you can change the shortcut) |
| Settings (slider icon) | Reaction speed, boost and reduction limits, limiter, theme and your site list |

![The popup while paused for 15 minutes](/img/popup/popup-paused.webp)

## If a video is copy-protected

Some streaming sites protect their video so that no extension can adjust it directly. Volume Guard notices this before it touches anything and leaves the sound exactly as it was. The popup then offers [Compatibility mode](/docs/compatibility-mode), which is experimental.

## Updating

1. [Download the latest zip](https://volumeguard.github.io/releases/volumeguard.zip) and unzip it.
2. Copy its contents over your existing `volumeguard` folder, replacing the old files.
3. Open `chrome://extensions` (Edge: `edge://extensions`) and press the reload button on the Volume Guard card.
