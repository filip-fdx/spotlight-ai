# LM Spotlight

A Spotlight-style command bar for Windows that gets things done on your PC through a local model in
[LM Studio](https://lmstudio.ai). Press a shortcut, type what you want, and the model runs commands,
reads files, opens apps, looks at your screen or reads the document you have open.

Everything runs on your own machine. Nothing is sent anywhere except to your LM Studio server.

## What you need

- Windows 10 (version 2004 or later) or Windows 11
- [LM Studio](https://lmstudio.ai) 0.4 or later, with at least one model downloaded.
  Pick one that LM Studio marks as trained for tool use; a vision model is needed for "look at my screen".
- [Node.js](https://nodejs.org) (LTS), only for the one-time setup

## Setup

1. In LM Studio, open the **Developer** tab and start the server. To have it run in the background
   from login, turn on the local service in LM Studio's app settings.
2. Run `Setup.cmd` in this folder once. It downloads the app's components (about 600 MB).
3. Run `Start Spotlight.cmd`. The bar opens and a tray icon appears.
4. If LM Studio requires an API token, the bar says so: click **Add token** and paste one
   (LM Studio: Developer → Server Settings → Manage Tokens). It is stored encrypted on this PC.

The app picks a model by itself the first time: the one already in memory, otherwise the first one
trained for tool use. Change it with `/models`.

When sharing this folder, leave out `node_modules`; `Setup.cmd` recreates it. Your settings, token and
log are not in this folder (they live in `%APPDATA%\LM Spotlight`), so they are not shared.

## Using it

| Shortcut | What it does |
|---|---|
| Alt+` (the key left of 1) | Open or close the bar |
| Enter / Esc | Send / stop, or close |
| Ctrl+N | New conversation |
| Up | Recall earlier requests |
| Alt+S on selected text | Toolbar with **Summarize** and **Translate** (to English), with follow-up questions |

Things to try: "open Visual Studio Code", "what are the 5 biggest files in Downloads",
"summarize this document" (with a PDF, Word file or web page in front), "where do I click next?".

### Commands

Type `/` in the bar.

| Command | What it does |
|---|---|
| `/models` | Choose which model answers |
| `/context` | Context size for the model in use (saved per model) |
| `/eject` | Unload the model from memory |
| `/clear` | Start a new conversation |
| `/settings` | Token, server address, start with Windows |

## Safety

Every action the model wants to take is checked before it runs:

- **Runs without asking:** read-only commands, opening apps, folders and web addresses.
- **Asks you first:** anything that changes the PC (deleting, moving, overwriting, installing, ending
  programs, shutting down, downloading). Unknown commands are treated this way.
- **Always refused:** writing inside Windows, Program Files or ProgramData; deleting a whole drive or
  your profile folders; disk, boot, system-registry, firewall and antivirus tools; asking for
  administrator rights; encoded commands.

The rules are pattern matching, not a guarantee. Do not run the app as administrator (it drops to
read-only if you do), and read what you approve.

## Settings

Tray icon → **Open settings and log folder** → `config.json`. Restart the app after editing.

| Setting | Default | Meaning |
|---|---|---|
| `baseUrl` | `http://localhost:1234/v1` | LM Studio server address |
| `hotkey` | ``Alt+` `` | Shortcut for the bar |
| `toolbarHotkey` | `Alt+S` | Shortcut for the selection toolbar |
| `toolbarTrigger` | `hotkey` | `hotkey`, `copy` (whenever you copy text) or `off` |
| `autostart` | `true` | Start with Windows (also in the tray menu) |
| `modelIdleSeconds` | `600` | Unload the model after this long unused; `0` leaves it to LM Studio |
| `modelContext` | `{}` | Context size per model; set with `/context` |
| `preloadModel` | `false` | Load the model when the app starts |
| `keepConversationSeconds` | `20` | Reopening the bar sooner than this continues the conversation |
| `maxSteps` | `20` | Most tool steps per request |

`activity.log` in the same folder records each request, the tools that ran and the answers. It stays
on your PC.

## Good to know

- **Antivirus:** the app uses small PowerShell helpers (to copy your selection, watch the clipboard
  counter and find the document in front) and contains a list of dangerous commands to block. Some
  antivirus products dislike one or the other.
- **Hidden from screenshots:** the bar is left out of screen captures, so its blurred background never
  photographs itself. It will not appear in your own screenshots or screen shares.
- **Web pages** are fetched without your browser's login, so pages behind a sign-in cannot be read.
  Select the text and press Alt+S instead.
- **Another keyboard layout:** ``Alt+` `` is the key left of 1 on most layouts. If it is awkward on
  yours, change `hotkey`.

## Running the tests

```
npm test
```
