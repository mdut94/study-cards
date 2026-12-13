# Study Cards

A flashcard app for Android, built as a web app you install from Chrome. You take a photo of your notes or pick a PDF, and the app writes flashcards from it. You check and edit the cards, then study them with spaced repetition, the way AnkiDroid does it (Again / Hard / Good / Easy).

## How it fits together

```
 Phone (the app, hosted free on GitHub Pages)
   │  photos / PDF
   ▼
 Cloudflare Worker  ──►  Claude API (reads the notes, writes the cards)
   ◄── cards (JSON) ──
```

- **The app** (`index.html`, `css/`, `js/`) runs on the phone. Decks and cards are saved **on the phone only**.
- **The Worker** (`worker/worker.js`) is a small piece of code on Cloudflare. It keeps the Claude API key secret, so the key never sits inside the app where anyone could copy it.

| File | What it does |
|---|---|
| `js/app.js` | All the screens: home, upload, check cards, deck, study, settings |
| `js/srs.js` | The spaced-repetition scheduler, which decides when each card comes back |
| `js/db.js` | Saves decks and cards on the phone (IndexedDB) |
| `js/ai.js` | Shrinks photos and sends notes to the Worker |
| `sw.js` | Lets the app open without internet |
| `worker/worker.js` | The card generator (runs on Cloudflare, not on GitHub Pages) |

---

## Setup (about 30 minutes, one time only)

The websites below change their menus now and then, so a button might have a slightly different name.

### 1. Put the code on GitHub

1. Open this folder in VS Code.
2. In the **Source Control** panel (the branch icon on the left), click **Publish to GitHub**. Choose a **public** repository called `study-cards`. GitHub Pages is free for public repositories.

   The API key is *not* in this code, so a public repo is safe.

### 2. Turn on GitHub Pages (this hosts the app)

1. On GitHub, open the repo, then go to **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**, then select the `main` branch and the `/ (root)` folder. Click **Save**.
3. After a minute or two, the app is live at `https://YOUR-GITHUB-USERNAME.github.io/study-cards/`.

### 3. Get a Claude API key

1. Go to <https://console.anthropic.com> and sign up.
2. Under **Billing**, add a small amount of credit. You pay as you go, and turning a page of notes into cards usually costs very little.
3. Go to **API Keys**, then **Create Key**. Copy the key (it starts with `sk-ant-`) and keep it private.

### 4. Create the Cloudflare Worker (the card generator)

1. Sign up for free at <https://dash.cloudflare.com>.
2. Go to **Workers & Pages → Create → Create Worker**. Name it `study-cards` and click **Deploy**.
3. Click **Edit code**. Delete everything in the editor, paste in all of `worker/worker.js`, and click **Deploy**.
4. Go back to the worker and open **Settings → Variables and Secrets**. Add these:

   | Name | Type | Value |
   |---|---|---|
   | `ANTHROPIC_API_KEY` | Secret | the key from step 3 |
   | `ACCESS_CODE` | Secret | a password you make up, e.g. `blue-tiger-42` |
   | `ALLOWED_ORIGIN` | Text | `https://YOUR-GITHUB-USERNAME.github.io` (no `/study-cards` at the end) |

5. Copy the worker's address. It looks like `https://study-cards.YOUR-NAME.workers.dev`, and put it in `DEFAULT_WORKER_URL` at the top of `js/ai.js`, so the app uses it without anyone typing it in.

The access code stops strangers from using your worker and spending your API credit.

### 5. Install it on her phone

1. On the Android phone, open `https://YOUR-GITHUB-USERNAME.github.io/study-cards/` in **Chrome**.
2. Tap **⋮ → Add to Home screen** (or **Install app**). It will then open like a normal app.
3. Send her the **setup link**: `https://YOUR-GITHUB-USERNAME.github.io/study-cards/?code=YOUR-ACCESS-CODE`. Opening it once saves the access code on her phone and then removes it from the address bar.
   (Or: in the app, tap the ⚙️ gear icon, type the **access code**, tap **Test**, and then tap **Save**.)

Done. Tap **Cards from notes** and try it with a page of notes.

---

## Making changes later

1. Edit the files in VS Code. To try them on your computer, install the **Live Server** extension, right-click `index.html`, and choose **Open with Live Server**.
2. **Important:** open `sw.js` and bump `VERSION` (`'v1'` → `'v2'`). Otherwise phones keep the old version.
3. Commit and push (Source Control → ✓ Commit → Sync). GitHub Pages updates in about a minute.
4. On the phone, close the app and open it again, twice. The new version loads.

If you change `worker/worker.js`, paste it into the Cloudflare editor again and click **Deploy**.

## Good to know

- **Cards are saved on the phone only.** Use **Settings → Save backup** now and then. The backup can be restored on a new phone with **Restore backup**.
- The app shows up to **20 new cards per deck per day**. To change that, edit `newPerDay` in `js/srs.js`.
- To use a cheaper or a different Claude model, add a `MODEL` text variable to the worker (for example `claude-haiku-5-5`).

## Ideas for next features

- Fill-in-the-blank (cloze) cards
- A streak or stats screen
- Exporting a deck to Anki
- Images on cards (e.g. a diagram cropped from the notes)
- Syncing between devices
