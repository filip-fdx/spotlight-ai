<h1 align="center">Spotlight AI</h1>

<p align="center">
  A Spotlight-style command bar for Windows, powered by a model running on your own PC in
  <a href="https://lmstudio.ai">LM Studio</a>.
</p>

<p align="center">
  <img src="docs/images/bar.png" width="520" alt="The Spotlight AI bar">
</p>

Press a shortcut and type, or press another and say it. Apps, files and sums show up instantly.
For everything else the model takes over: it runs commands, finds and reads files, opens apps,
reads the document you have open and looks at your screen. Select text anywhere and a small
toolbar summarizes, translates or rewrites it.

Everything runs locally, speech recognition included. The only requests that leave the app go to
your own LM Studio server, with one exception: when a question needs the web, the search words go
to a search service and the app loads the pages it reads. A search that would use something from
your files or screen asks you first, and web search can be turned off (`keylessSearch`).

- [What it can do](#what-it-can-do)
- [The selection toolbar](#the-selection-toolbar)
- [Commands](#commands)
- [Safety](#safety)
- [Setup](#setup)
- [Shortcuts](#shortcuts)
- [Settings](#settings)
- [Good to know](#good-to-know)

## What it can do

### Instant results

Apps, files, folders, sums, unit conversions, dates and web addresses are matched as you type, without waiting for the
model. Press Enter to open the highlighted result.

<p align="center"><img src="docs/images/instant-app.png" width="520" alt="Typing calc finds the Calculator app instantly"></p>

Type a sum and Enter copies the result. It understands `+ - * / ^`, brackets and percentages
(`15% of 80`, `100 - 20%`).

<p align="center"><img src="docs/images/instant-sum.png" width="520" alt="A sum answered as you type"></p>

Three more kinds are answered the same way, in English and in your other languages (see
[Languages](#languages)):

- **Units:** `5 km to miles`, `100 f in c`, `2.5 kg to lb`, `90 min to h`, `150 hp to kw`. Covers
  length, weight, volume (US cups and gallons), area, speed, time, temperature, file sizes, power
  and energy. Enter copies the number.
- **Dates:** `days until 24.12.`, `until christmas`, `today + 30 days`, `in 2 weeks`,
  `10 days ago`, `week`, or a date on its own to see its weekday and week number.
- **Windows Settings pages:** `bluetooth`, `sound settings`, `wifi`, `display`, `windows update`.
  Enter opens that page.

To check a file before opening it, highlight it and press the **Right arrow**. A preview appears
under the results: the first lines of a text file, the contents of a folder, or the picture File
Explorer shows for it (a photo, the first page of a PDF), with its size, date and place. The arrow
keys move to other results and the preview follows; **Left arrow** or Esc closes it. Nothing is
opened or run by previewing.

Anything that reads like a question or an instruction skips this and goes to the model as usual.
When a result is offered but you wanted the model, press **Ctrl+Enter**, or arrow down to
**Ask the model**.

### It knows where your files are

The app keeps a list of your files and folders (names, places and dates), so
"open the Kaminski specification" finds the file without searching the disk. Instant results use
the list as you type, and the model looks things up in it before it tries anything slower.

Which folders are covered is worked out on each PC, nothing is fixed in the code:

- **Your standard folders**: Desktop, Documents, Downloads, Pictures, Videos, Music and OneDrive.
- **Quick Access**: the folders you pinned or use often in File Explorer, and files you opened
  recently. If your work lives on another drive, pinning the folder is enough.
- **Folders you add**: type `/folders` to see what is covered, add a folder with the normal
  Windows folder window, or remove one you do not want searched.

Opening a document, picture or folder it found happens without a question, as a double-click
would. Anything that can run code when opened (programs, scripts, shortcuts, web pages, documents
with macros) still asks first.

System folders, hidden folders and bulky ones such as `node_modules` are skipped, and the list
is refreshed in the background every ten minutes.

### It can search inside your documents

When you remember what a document says but not what it is called, describe it: "which contract
mentions a penalty for late delivery", "the report about the warehouse move". The model looks the words up in a
text index of your documents and answers with the file and the passage. It can then read the
document itself, or only the parts around certain words, to check a clause or an amount. Typing a few words from
a document into the bar also works: files that contain them appear under the name matches, marked
**In text**, with the passage beside them.

- **What is read:** Word, PDF, Excel, PowerPoint and OpenDocument text files, and plain text
  (txt, md, csv), in the same folders as the file list. Scanned PDFs have no text to read.
- **How it matches:** accents and upper or lower case do not matter (`resume` finds `Résumé`),
  and a phrase in double quotes is matched exactly (if it is written nowhere, its words are
  looked for instead). Word, PDF, Excel and PowerPoint files rank above plain text files.
- **Where it is kept:** in `text-index.db` next to the settings file, on this PC only. Documents
  are read in a background process the first time and again when they change; a large collection
  takes a few minutes at first. While that runs, the empty bar shows
  "reading documents 120 of 1,500", and `/folders` shows how many documents can be searched.
  Set `contentSearch` to `false` to turn it off, which also
  deletes the index.

### Say it instead of typing

Press **Alt+V** (or type `/voice`). The bar opens already listening; say what you want and stop
talking. After about a second of silence it turns what you said into text and sends it, like a
typed request.

<p align="center"><img src="docs/images/voice.png" width="520" alt="The bar listening, with a microphone that glows as you speak"></p>

Your words show up as the request and the answer appears below. The bar then listens again:

<p align="center"><img src="docs/images/voice-result.png" width="520" alt="A spoken question shown as text with its answer, and the bar listening again"></p>

- Once the answer is there it listens again, so a conversation needs the shortcut only once. It
  stops when nothing is said for seven seconds, on Esc, or when the bar closes
  (`voiceKeepListening`).
- Enter or a click on the microphone sends what you have said so far; Esc cancels.
- Speech is recognized on your PC by a Whisper model. The recording is never stored and never
  leaves the machine.
- The first use downloads the speech model from Hugging Face (Whisper large-v3-turbo, about 3.1 GB,
  once). After that it loads in a few seconds and is unloaded again after ten minutes without use.
- It runs on the graphics card when there is one and on the processor otherwise (`voiceDevice`).
  On a PC without a capable graphics card, set `voiceModel` to `onnx-community/whisper-small`:
  about 930 MB and fast on a processor, but noticeably weaker outside English.
- It picks the language you are speaking from `languages` in the settings file (see
  [Languages](#languages)). Any Whisper language code can be listed there.
- Set `voiceAutoSend` to `false` to have the text placed in the bar for checking instead of
  being sent straight away.

### Ask your PC to do things

Press **Alt+`** (the key left of 1), type a request, and press Enter. The model picks the commands,
runs them, and answers with the result. Each step is listed, and clicking one shows its raw output.

> What are the 5 biggest files in my Downloads folder?

<p align="center"><img src="docs/images/task.png" width="520" alt="A request answered with a list of the largest files"></p>

Other things to try:

- "How much free space is on each drive?"
- "Which programs are using the most memory?"
- "Find the PDF about the lease in my Documents and tell me the monthly rent"
- "Create a folder called Invoices 2026 on my Desktop"

### Open apps by name

Apps are looked up in the Start menu, so you say the name and never need a path.

> Open Calculator

<p align="center"><img src="docs/images/open-app.png" width="520" alt="Opening an app by name"></p>

### Ask about the document in front of you

With a PDF, Word document, text file or web page open, ask about "this document" or "this page".
The app works out what is open in the window you were using and gives the model its full text.
Long documents are read in parts.

> Summarize this document

<p align="center"><img src="docs/images/document.png" width="520" alt="Summary of the document that was open"></p>

Follow-up questions stay in the same conversation, so you can go on with "what's still undecided?"
or "who is responsible for the app store listings?".

### Ask about what is on your screen

For things that are not a document (a settings page, an error dialog, an unfamiliar app), the model
can take a picture of the window you were in and answer from it. This needs a model with vision.

> What's the deadline in this window?

<p align="center"><img src="docs/images/screen.png" width="520" alt="An answer based on a picture of the window in front"></p>

### Ask about an area of the screen

Press **Alt+A** (or type `/snip`). The screen freezes and dims; drag a rectangle around what you
mean, such as a product in a photo, a chart or an error message. Esc or a right-click cancels.

<p align="center"><img src="docs/images/snip-select.png" width="720" alt="Dragging a rectangle around a product on a shop page"></p>

The bar opens with that picture attached. Type a question, or press Enter to ask what it is.
Clicking the thumbnail removes it. This needs a model with vision.

<p align="center"><img src="docs/images/snip-attached.png" width="520" alt="The bar with the selected area attached"></p>

> Where can I buy these?

<p align="center"><img src="docs/images/snip-answer.png" width="520" alt="The model names the product, reads the price in the picture and offers search buttons"></p>

The model reads any brand, model name or text in the picture and says what it shows. Under the
answer you get buttons that search for it in your browser: Google, shopping results, Amazon, eBay
and video reviews. Nothing is sent anywhere until you click one, and the picture itself never
leaves your PC.

The same buttons appear whenever you ask where to buy something or to look something up, with or
without a picture.

> Where can I buy a Sony WH-1000XM5?

<p align="center"><img src="docs/images/search-links.png" width="520" alt="Search buttons under the answer"></p>

The model searches the web by itself when a question needs it:

> Did anything happen at the harbour today?

It searches, reads one to three of the results and answers with what it found and its sources as
links. It is told to search for what it cannot know or what may have changed (news, sports
results, products, releases, facts it is unsure of) and not for what is on your PC, for small
talk or for things it knows well.

**What a search may contain.** Your own words and general terms go out without a question. When
a search would use something that came from your PC and that you did not type yourself (a name
from a contract, a code from a file name, a number from a document, a product read off your
screen), the bar shows the search and asks before sending it:

> Search the web? Sends words from your files to a search service: Northwind, Traders

Only words that can identify something count: names, codes, long numbers and e-mail addresses.
Ordinary words do not, so a search for "typical notice period" after reading a contract goes
straight out.

**What it searches.** Without any setup: recent news (the news feeds of Bing and Google) and
Wikipedia, which covers "what happened" and "what is". With a web search key (see
[Setup](#setup)) it searches the whole web, shops and reviews included. Set `keylessSearch` to
`false` to turn off searching without a key.

## The selection toolbar

Select text in any app and press **Alt+S**. A small toolbar appears at the mouse pointer.

<p align="center"><img src="docs/images/toolbar.png" width="480" alt="The selection toolbar"></p>

### Translate

Translates the selection into English, whatever language it is in. For example, with this German
email selected:

> Sehr geehrte Frau Becker, vielen Dank für Ihre Anfrage. Die Lieferung der bestellten Ersatzteile
> verzögert sich leider um etwa zwei Wochen, da unser Zulieferer Engpässe gemeldet hat. Wir rechnen
> mit dem Versand am 24. März und informieren Sie, sobald die Ware unterwegs ist.

<p align="center"><img src="docs/images/toolbar-translate.png" width="480" alt="The German email translated to English"></p>

### Summarize

Reads the whole selection and writes a short summary in the language of the text. Here the
selection was a news article about a city replacing its bus fleet:

<p align="center"><img src="docs/images/toolbar-summarize.png" width="480" alt="A summary of the selected article"></p>

### Rewrite

Rewrites the selection in place. Click **Rewrite**, then either pick a preset (**Fix grammar**,
**Make formal**, **Shorten**) or type what should change ("rename the variable to total", "make it
friendlier") and press Enter.

<p align="center"><img src="docs/images/toolbar-rewrite.png" width="480" alt="The Rewrite box with its presets"></p>

The model rewrites the selected text and the new version is pasted straight over the selection.
The toolbar stays open and shows what was there before and what it became. Type another change
underneath and the pasted text is rewritten again. Ctrl+Z in the app you were working in brings the
previous version back.

<p align="center"><img src="docs/images/toolbar-rewrite-result.png" width="480" alt="The toolbar after a rewrite, showing the text before and after"></p>

Good to know:

- It only works where the selection can be edited, and on selections up to 24,000 characters.
- A further change selects the pasted text again from the cursor, so do not type or move the
  cursor in your document in between. Pasted text longer than 3,000 characters cannot be changed
  again this way; select it and press Alt+S instead.
- In Word, a selection that runs to the end of a line keeps its paragraph formatting.
- The presets come from `rewritePresets` in the settings file: a list of
  `{ "label": "...", "instruction": "..." }` entries, up to eight.

### Ask a follow-up

After a summary or translation, type a question underneath. The model still has the full selected
text, and it can also explain things from its own knowledge, such as what a term or a line of code
means.

<p align="center"><img src="docs/images/toolbar-followup.png" width="480" alt="A follow-up question answered under the summary"></p>

The **Replace** button next to an answer pastes it over the text you selected, in the app where
you selected it. That turns a translation into an edit. It only ever pastes into that same window:
if it cannot get back there, nothing is pasted and the text stays on your clipboard. **Copy**
copies the latest answer. Esc, the ×, or a click anywhere else closes the toolbar.

## Commands

Type `/` in the bar for commands that act on the app or on LM Studio directly. They are never sent
to the model.

<p align="center"><img src="docs/images/commands.png" width="520" alt="The list of slash commands"></p>

| Command | What it does |
|---|---|
| `/models` | Choose which model answers |
| `/context` | Context size for the model in use, saved per model |
| `/eject` | Unload the model from memory |
| `/snip` | Select an area of the screen to ask about |
| `/voice` | Speak your request instead of typing it |
| `/folders` | See, add or remove the folders that are searched for files |
| `/clear` | Start a new conversation |
| `/settings` | Token, server address, web search service and key, start with Windows |

`/models` lists what LM Studio has downloaded and shows which model is in use, which is in memory,
and any that LM Studio does not list as trained for tool use.

<p align="center"><img src="docs/images/models.png" width="520" alt="Choosing a model"></p>

`/context` sets how much context the model in use is loaded with. Pick a size or type your own
(`/context 24000`).

<p align="center"><img src="docs/images/context.png" width="520" alt="Choosing a context size"></p>

## Safety

A local model is running real commands on your PC, so every action is checked before it runs.

| | What | Examples |
|---|---|---|
| **Runs without asking** | Read-only commands; opening apps, folders and web addresses | listing files, system info, reading a file |
| **Asks you first** | Anything that changes the PC. Unknown commands are treated this way | deleting (to the Recycle Bin), moving, overwriting, installing, ending programs, shutting down, downloading, emptying the Recycle Bin |
| **Always refused** | Things that could damage Windows, even if you would approve | writing inside `C:\Windows`, Program Files or ProgramData; deleting a whole drive or your profile folders; disk, boot, system-registry, firewall and antivirus tools; asking for administrator rights; encoded commands |

When approval is needed, the bar shows exactly what would run and waits:

> Delete the Ubuntu ISO from my Downloads

<p align="center"><img src="docs/images/confirm.png" width="520" alt="The bar asking for approval before deleting a file"></p>

Protected locations are refused outright, and the model is told not to look for a way around it:

> Free up some space by clearing C:\Windows\Temp

<p align="center"><img src="docs/images/blocked.png" width="520" alt="A command on a Windows system folder being blocked"></p>

**Deleting goes to the Recycle Bin.** The model deletes by moving things to the Recycle Bin, so a
wrong pick can be undone, and it still asks first. It can also show what is in the bin and
restore from it. Removing items from the bin for good, or emptying it, is possible but always
asks, with a warning that it cannot be undone. A plain permanent delete command is still asked
about, and is labelled as skipping the Recycle Bin.

The rules are pattern matching, not a guarantee. Do not run the app as administrator (it drops to
read-only if you do), and read what you approve.

## Setup

**You need**

- Windows 10 (version 2004 or later) or Windows 11
- [LM Studio](https://lmstudio.ai) 0.4 or later with at least one model downloaded. Pick one that
  LM Studio marks as trained for tool use; a vision model is needed for the screen feature

**Steps**

1. In LM Studio, open the **Developer** tab and start the server. To have it run in the background
   from login, turn on the local service in LM Studio's app settings.
2. Install Spotlight AI, one of two ways:
   - **Installer:** download `Spotlight-AI-Setup-x.y.z.exe` from the
     [Releases](https://github.com/fdx-projects/spotlight-ai/releases) page and run it. It installs for
     your user only, asks for no administrator rights and needs nothing else. The installer is not
     signed, so Windows shows "Windows protected your PC" the first time: choose **More info**,
     then **Run anyway**.
   - **From the source folder:** install [Node.js](https://nodejs.org) (LTS), run `Setup.cmd` once
     (it downloads the app's components, about 1.1 GB), then start it with `Start Spotlight.cmd`.
3. The bar opens and a tray icon appears. Alt+` opens it from then on.
4. If LM Studio requires an API token, the bar says so: click **Add token** and paste one
   (LM Studio: Developer → Server Settings → Manage Tokens). It is stored encrypted on this PC.

**Optional: whole-web search.** Out of the box the model can search the news and Wikipedia, and
for shopping it gives you search buttons that open in your browser. To let it search the whole web
itself (prices, where to buy, reviews), get a key from one of two search services, choose the
service under **Web search service** in `/settings` and paste the key under **Web search key**.
It is stored encrypted on this PC.

| Service | Without paying | To sign up |
|---|---|---|
| [Tavily](https://tavily.com) | 1,000 searches a month | No credit card |
| [Brave Search API](https://brave.com/search/api/) | $5 of credit a month, about 1,000 searches | Credit card required |

These are the services' terms in December 2026 and may change; check their pages. Search engines block
automated requests that come without a key, which is why one is needed; news feeds and Wikipedia
are made for programs, which is why those work without one.

The app picks a model by itself the first time: the one already in memory, otherwise the first one
trained for tool use. Change it with `/models`.

By default the app starts with Windows (hidden, in the tray). Turn that off in the tray menu.

**Building the installer yourself:** `npm run dist` in the source folder writes
`release/Spotlight-AI-Setup-x.y.z.exe` (about 170 MB). To remove an installed copy, use
**Installed apps** in Windows Settings; your settings in `%APPDATA%\Spotlight AI` are kept.

## Shortcuts

| Shortcut | What it does |
|---|---|
| Alt+` | Open or close the bar |
| Enter | Open the highlighted instant result, or send to the model |
| Ctrl+Enter | Always send to the model |
| → / ← | Show or close a preview of the highlighted file or folder |
| Esc | Stop a running task, or close the bar |
| Ctrl+N | New conversation |
| Up / Down | Recall earlier requests |
| Alt+S | Toolbar for the selected text |
| Alt+A | Select an area of the screen to ask about |
| Alt+V | Open the bar listening and speak your request |

The bar opens empty unless you reopen it within 20 seconds of closing it.

## Settings

Tray icon → **Open settings and log folder** → `config.json`. Restart the app after editing.

| Setting | Default | Meaning |
|---|---|---|
| `baseUrl` | `http://localhost:1234/v1` | LM Studio server address |
| `hotkey` | ``Alt+` `` | Shortcut for the bar |
| `toolbarHotkey` | `Alt+S` | Shortcut for the selection toolbar |
| `searchLinks` | `[]` | Your own search buttons, as `{ "name", "url" }` with `{query}` in the address; empty uses the built-in set |
| `snipHotkey` | `Alt+A` | Shortcut for selecting an area of the screen |
| `voiceHotkey` | `Alt+V` | Shortcut for voice input |
| `languages` | English plus your Windows languages | The languages you work in, as two-letter codes, for example `["en", "de"]`. Used for speech, file and document search and instant answers; see [Languages](#languages) |
| `voiceAutoSend` | `true` | Send the request as soon as you stop talking |
| `voiceKeepListening` | `true` | Listen again after each answer until nothing more is said |
| `workFolders` | `[]` | Extra folders for the file list, normally set with `/folders` |
| `excludedFolders` | `[]` | Folders left out of the file list, normally set with `/folders` |
| `indexQuickAccess` | `true` | Include the folders from File Explorer's Quick Access |
| `contentSearch` | `true` | Index the text inside documents so they can be found by what they say; `false` deletes the index |
| `voiceModel` | `onnx-community/whisper-large-v3-turbo` | Speech model, downloaded from Hugging Face on first use |
| `voiceDevice` | `auto` | Where the speech model runs: `auto` (graphics card, else processor), `gpu` or `cpu` |
| `toolbarTrigger` | `hotkey` | `hotkey`, `copy` (whenever you copy text) or `off` |
| `autostart` | `true` | Start with Windows |
| `modelIdleSeconds` | `3600` | Unload the model after this long unused; `0` leaves it to LM Studio |
| `searchService` | `brave` | Which service the web search key is for: `brave` or `tavily` (set in `/settings`) |
| `keylessSearch` | `true` | Web search without a key (news and Wikipedia). The search words go to Bing News, Google News and Wikipedia; `false` turns it off |
| `modelContext` | `{}` | Context size per model; set with `/context` |
| `preloadModel` | `false` | Load the model when the app starts |
| `keepConversationSeconds` | `20` | Reopening the bar sooner than this continues the conversation |
| `maxSteps` | `20` | Most tool steps per request |
| `rewritePresets` | Fix grammar, Make formal, Shorten | One-click choices under the toolbar's Rewrite button |

`activity.log` in the same folder records each request, the tools that ran and the answers. It
stays on your PC.

## Languages

You can write to the model in any language it knows. The `languages` setting is for the parts of
the app that work without the model:

- **Speech:** the language being spoken is picked from your list.
- **File search:** month names ("the invoice from March") and everyday names of documents, so
  `invoice` also finds a folder called `Rechnungen` when German is in your list.
- **Document search:** other forms of a word, small words to ignore, and everyday contract and
  business words across your languages, so `notice period` finds a contract written in German.
- **Instant answers:** unit and date words, such as `3 stunden in minuten` or `in 2 wochen`.

The first time the app starts, the list is English plus the languages set up in Windows that the
app has words for: English (`en`), Croatian (`hr`), German (`de`), Spanish (`es`), French (`fr`)
and Italian (`it`). Change it in the settings file, for example `"languages": ["en", "fr"]`, and
restart the app. German, Spanish, French and Italian were written without a native speaker
checking them, so corrections are welcome.

Other codes can be listed too: speech then recognizes that language, and the rest falls back to
what works in any language (exact words, accents ignored). The bar's own text is in English.

**Adding a language** takes one file: copy `src/lang/en.js` to `src/lang/<code>.js`, translate
the words in it (lower case, accents left out), and add the file to the list at the top of
`src/lang/index.js`. `npm test` checks that the file is complete.

## Good to know

- **Your data stays out of this folder.** Settings, token and log live in `%APPDATA%\Spotlight AI`.
  When sharing the folder, leave out `node_modules` and `models`; `Setup.cmd` recreates the first and the speech model is downloaded again on first use.
  An installed copy keeps the speech model in `%APPDATA%\Spotlight AI\models`; run from the source folder it is in `models` there.
- **The model matters.** A model without tool-use training will struggle to run commands, and small
  models make more mistakes on multi-step tasks.
- **Web pages** are fetched without your browser's login, so pages behind a sign-in cannot be read.
  Select the text and press Alt+S instead.
- **Web pages the model reads:** pages found by a search, or whose address you typed, are read without asking. Any other address the model comes up with needs your approval first.
- **Scanned PDFs** contain pictures of text. Use the screen feature for those.
- **Antivirus:** the app uses small PowerShell helpers (to copy your selection, watch the clipboard
  counter and find the document in front) and contains a list of dangerous commands to block. Some
  antivirus products dislike one or the other.
- **Hidden from screenshots:** the bar and the selection toolbar are left out of screen captures,
  so their blurred background never photographs itself. They will not appear in your own
  screenshots or screen shares, and they close when another program takes the keyboard. To take a
  picture of them, turn on **Screenshot mode** in the tray menu: they then stay open (Esc closes
  them), show up in captures, and their blurred background stops moving. It turns itself off when
  the app restarts.
- **Another keyboard layout:** ``Alt+` `` is the key left of 1 on most layouts. If it is awkward on
  yours, change `hotkey`.

## How it works

The bar is an [Electron](https://www.electronjs.org) app. Requests go to LM Studio's
OpenAI-compatible server with a set of tools; file and command tools are provided by
[Desktop Commander](https://github.com/wonderwhy-er/DesktopCommanderMCP), which the app runs as a
child process. Before any tool call is carried out it passes through `src/safety.js`.

The screenshots above were staged with scripted example answers so they could be reproduced; what
you see depends on the model you run.

```
npm test
```

runs the safety rule tests.
