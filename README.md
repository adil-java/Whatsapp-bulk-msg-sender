<p align="center">
  <img src="build/icon.png" alt="WhatsApp Campaign icon" width="96">
</p>

<h1 align="center">WhatsApp Campaign</h1>

<p align="center">
  A desktop app for Windows and macOS that sends personalised WhatsApp messages to a list of contacts,
  one at a time, with safe pacing, scheduling and a daily limit.
</p>

<p align="center">
  <a href="https://github.com/adil-java/Whatsapp-bulk-msg-sender/releases/latest"><b>Download for Windows or macOS</b></a>
  ·
  <a href="#how-to-use-it">How to use it</a>
  ·
  <a href="#faq">FAQ</a>
  ·
  <a href="#run-or-build-from-source">Build from source</a>
</p>

![WhatsApp Campaign: contacts, message and sending options](docs/screenshots/overview.png)

WhatsApp Campaign links to your own WhatsApp account (the same way WhatsApp Web does) and sends a message to each contact on your list: appointment reminders, notices, follow-ups. Import contacts from a CSV or Google Contacts export, write the message once with `{recipient name}` in it, and the app sends each person their own copy with random gaps between messages. Everything runs on your computer; nothing is uploaded to a server.

> [!IMPORTANT]
> Send only to people who agreed to hear from you. WhatsApp does not allow automated messaging from personal accounts, and accounts that send unwanted messages get restricted or banned. The pacing and limits below lower that risk but cannot remove it. For business messaging at scale, use the official [WhatsApp Business Platform](https://business.whatsapp.com/products/business-platform).

## Features

- **Link with a QR code or a phone number code**, like WhatsApp Web. The login is kept, so you link once.
- **Contacts from a CSV** (Google Contacts export or `name,phone` columns), or type numbers directly. Fix or remove numbers before sending.
- **Personalised messages** with `{recipient name}`, plus up to 5 files for everyone (image, PDF, Office document, video and more) and an optional personal file for each contact, such as their own invoice or certificate.
- **Safe pacing:** a gap of 10–300 seconds between messages with random extra time, a longer rest after every batch, and a daily limit across all campaigns.
- **Scheduling:** pick a date and time, and edit or cancel it before it starts.
- **Campaign queue:** press Send while a campaign is still running and the new one waits its turn.
- **Edit before sending:** change the message, fix a number or remove a contact for anything not sent yet, or cancel the rest.
- **Live progress** for every campaign: sent, waiting, failed (with the reason) and removed.
- **Private and local:** the app and its WhatsApp connection run only on your computer.

## Download

Get the latest version from the **[Releases page](https://github.com/adil-java/Whatsapp-bulk-msg-sender/releases/latest)**, under **Assets**. (The "Source code" files there are the code, not the app.)

| System | File | Requirements |
| --- | --- | --- |
| Windows 10 / 11 (64-bit) | `WhatsApp-Campaign-<version>-win-x64.exe` | Microsoft Edge (built in) or Google Chrome |
| macOS 12 or newer | `WhatsApp-Campaign-<version>-mac-x64.dmg` | Google Chrome or Microsoft Edge. Intel build; runs on Apple Silicon through Rosetta |

`SHA256SUMS.txt` lists the fingerprint of each file, so you can check your download.

### Installing

**Windows:** run the `.exe`. It installs for your user only and needs no admin rights. Because the app is not code-signed yet, Windows shows *"Windows protected your PC"*: click **More info → Run anyway**.

**macOS:** open the `.dmg` and drag **WhatsApp Campaign** to **Applications**. The first time you open it, macOS blocks it because it is not signed: go to **System Settings → Privacy & Security** and click **Open Anyway**.

### Updates

From version 1.0.4 the app checks this page for new versions at startup and every 6 hours. You can also check yourself: **Help → Check for Updates…** on Windows, **WhatsApp Campaign → Check for Updates…** on macOS.

- **Windows** downloads and installs the update in the app, then restarts it. Your WhatsApp login stays linked.
- **macOS** opens the download page, because macOS only lets signed apps update themselves. Install the new `.dmg` over the old app.

Versions 1.0.3 and older do not check, so install 1.0.4 by hand once.

## How to use it

### 1. Link your WhatsApp

Choose **QR code** or **Phone number code** and click **Connect WhatsApp**.

| QR code | Phone number code |
| --- | --- |
| ![Linking with a QR code](docs/screenshots/connect-qr.png) | ![Linking with a phone number code](docs/screenshots/connect-code.png) |

- **QR code:** on your phone open WhatsApp → **Linked devices** → **Link a device**, and scan the code.
- **Phone number code:** enter your number with its country code. On your phone open **Linked devices** → **Link a device** → **Link with phone number instead**, and type the 8-character code.

The app appears in your phone's Linked devices list as your browser and system, for example *Edge (Windows)*. To unlink, click **Disconnect & Log out** or remove it from the phone.

### 2. Create a campaign

![The three steps of a new campaign](docs/screenshots/new-campaign.png)

1. **Recipients:** click **Upload CSV**, add contacts one by one, or switch to **Type numbers**. Numbers without a country code use your own account's country.
2. **Message:** write the text. **Insert {recipient name}** puts each contact's name in their copy. Under **Files** you can add up to 5 files for everyone. The message goes as the caption of the first file:

   | Files | Sent as | Up to |
   | --- | --- | --- |
   | JPG, PNG, WebP | Photo | 5 MB |
   | MP4 | Video | 16 MB |
   | PDF, Word (DOC, DOCX), Excel (XLS, XLSX), PowerPoint (PPT, PPTX), TXT, CSV, ZIP | Document | 16 MB |
   | MP3, M4A, OGG | Document (audio file) | 16 MB |

   The app checks that each file's contents match its extension, so a renamed file of another kind is refused.

   **A personal file for each contact:** tick the box and choose the folder (or the files) holding each contact's own file. The app matches them in this order:

   1. the file named in the contact's `file` column in the CSV, for example `invoice-ali.pdf`;
   2. the contact's phone number in the file name, for example `923001234567.pdf` or `03001234567.pdf`;
   3. the contact's name as the file name, for example `Ali Khan.pdf` or `ali_khan.pdf`.

   Before you send, the app shows how many contacts have their file, who gets which file, and any problem marked ✗: a contact with no file, with several possible files, or sharing a file with another contact. Fix the file names or remove those contacts first. The personal file goes before the files for everyone.

   Every file is sent as its own WhatsApp message, so a contact with 3 files counts as 3 messages towards the daily limit.
3. **Sending:** set the gap between messages, choose **Send now** or **Schedule**, and confirm that everyone agreed to receive your messages.

The button shows how many contacts the campaign has and about how long it will take. If the campaign is larger than what is left of today's limit, the app warns you first.

CSV example:

```csv
name,phone,file
Ali Khan,03001234567,invoice-ali.pdf
Sara Ahmed,+92 312-1234567,invoice-sara.pdf
```

The `file` column is optional (`filename`, `attachment` and `document` also work).

The importer also reads Google Contacts exports (`First Name`, `Last Name`, `Phone 1 - Value`, …) and common spreadsheet formats such as `9.23001234567E+11`.

### 3. Follow the progress

![Campaign progress with queued and sending campaigns](docs/screenshots/campaigns.png)

Each campaign shows how many messages are sent, waiting, failed or removed, and when the next one goes out. While a message is still **waiting** you can:

- **Edit message:** the new text goes to everyone not sent yet.
- **Edit** a contact's name or number, or **Remove** them.
- **Cancel remaining** to stop the rest of the campaign.

A message that is already sending or sent cannot be changed. If you press **Send** while another campaign is running, the new one shows **QUEUED** and starts as soon as the earlier one finishes.

### 4. Schedule for later

![Scheduled campaigns](docs/screenshots/scheduled.png)

Scheduled campaigns can be edited (message, date and time) or cancelled until they start. They go out only while the app is open, and the computer is kept awake while campaigns are sending or scheduled.

## Sending limits

| Setting | Default | What it does |
| --- | --- | --- |
| Gap between messages | 15 s (10–300) | Minimum wait after each message, plus up to 50% random extra. Set per campaign. |
| `BATCH_SIZE` | 10 | Messages sent before a longer rest. |
| `BATCH_PAUSE_SECONDS` | 120 | Length of that rest; the actual rest is randomly 1–2 times this. |
| `DAILY_MESSAGE_LIMIT` | 100 | Most messages in any 24 hours, across all campaigns. |
| `MAX_RECIPIENTS` | no limit | Optional cap on contacts per campaign. |
| `WHATSAPP_ON_QUIT` | `ask` | On quit, `ask` whether to stay linked to WhatsApp, always `stay` linked, or always `logout`. "Don't ask again" in the question sets it. |
| `WHATSAPP_WEB_VERSION` | `pinned` | Which WhatsApp Web the app runs; see [When WhatsApp changes](#when-whatsapp-changes). |

In the desktop app these live in `settings.json` in the app's data folder; restart the app after changing them.

- Windows: `%APPDATA%\whatsapp-campaign\settings.json`
- macOS: `~/Library/Application Support/whatsapp-campaign/settings.json`

The daily limit is a rolling 24 hours, not a midnight reset: each message stops counting 24 hours after it was sent. The count is saved, so restarting the app does not reset it. When the limit is reached, the rest of the campaign is marked failed with the time sending can resume.

## When WhatsApp changes

The app works through WhatsApp Web, which WhatsApp changes without notice. A change can stop linking or sending until the app is updated; this affects every tool of this kind.

To keep such changes from reaching you, each release runs the WhatsApp Web version it was tested with (`WHATSAPP_WEB_VERSION` set to `pinned`). The app downloads that version once from the [wa-version archive](https://github.com/wppconnect-team/wa-version) and uses it only if its SHA-256 fingerprint matches the one in the app. WhatsApp accepts a version for about two months, so after 55 days, or whenever the download fails, the app uses the live WhatsApp Web instead.

If linking or sending stops working, check for an update first. Until one is out you can change `WHATSAPP_WEB_VERSION` in `settings.json` and restart the app:

- `latest` runs whatever WhatsApp serves today.
- A version number from the archive, such as `2.3000.1060814934-alpha`, runs that version. Versions you choose are not fingerprint-checked.

If WhatsApp does not finish linking within two minutes of the scan, the app tries once more with the saved login, then stops with a message instead of waiting forever.

## FAQ

**Is my data sent anywhere?**
No. Contacts, messages and the WhatsApp login stay on your computer. The app talks only to WhatsApp, through the same connection WhatsApp Web uses.

**What happens when I close the app?**
When WhatsApp is linked, the app asks whether to stay linked or log out. Log out removes this computer from Linked devices on your phone and deletes the login from the computer; stay linked lets the app open connected next time. Either way the hidden Chrome is closed, so it uses no memory once the app has quit. On macOS the red button only hides the window so campaigns keep going; quit with Cmd+Q. With the window hidden and nothing sending or scheduled, the app closes Chrome after 5 minutes and reconnects when you open the window again.

The daily count is kept. Campaign results, queued campaigns and schedules are cleared, and messages not sent yet will not go out. Keep the app open until your campaigns finish.

**Why does a number fail with "not registered on WhatsApp"?**
That number has no WhatsApp account, or it is missing its country code. Fix it in the contact list and send again.

**Can I send more than 100 messages a day?**
Yes, by raising `DAILY_MESSAGE_LIMIT`. Larger volumes from a personal account raise the risk of WhatsApp restricting it.

**I cannot uninstall version 1.0.0 on Windows ("Installer integrity check has failed").**
Install version 1.0.2 or newer over it, then uninstall normally from **Settings → Apps**.

**Linking stays on "Authenticating with WhatsApp…" (versions 1.0.3 and older).**
WhatsApp changed WhatsApp Web in late 2026, and older versions cannot finish linking. Install 1.0.4 or newer and link again.

**Where is my data stored?**
In `%APPDATA%\whatsapp-campaign` on Windows and `~/Library/Application Support/whatsapp-campaign` on macOS. Delete that folder after uninstalling to remove everything, including the WhatsApp login.

## Privacy and security

- The app's built-in server listens only on `127.0.0.1` on a random port. It accepts requests only from the app's own window, which carries a new random key on every launch, and it checks the Host header against DNS rebinding.
- The app refuses to start with debugging flags. Electron's run-as-node, `NODE_OPTIONS` and inspector switches are turned off.
- Links open only over https, in your normal browser. The app asks for no camera, microphone, location or notification permissions.
- The browser that runs WhatsApp keeps its sandbox and never receives the app's key.
- The web version (below) requires a password, uses signed, http-only session cookies, and limits login attempts.

## Run or build from source

Requirements: [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone https://github.com/adil-java/Whatsapp-bulk-msg-sender.git
cd Whatsapp-bulk-msg-sender
npm install
```

**Web version** (in your browser): copy `.env.example` to `.env`, set `APP_PASSWORD` and a long random `AUTH_SECRET`, then:

```bash
npm run dev        # http://localhost:3000
```

**Desktop app:**

```bash
npm run desktop:build && npm run desktop   # run it
npm run desktop:package                    # build the macOS .dmg
npm run desktop:package:win                # build the Windows .exe (works from macOS too)
```

Installers are written to `dist-desktop/`.

**Checks:**

```bash
npm run typecheck && npm run lint && npm test
```

### How it is built

- [Next.js](https://nextjs.org/) and React for the interface and its API.
- [whatsapp-web.js](https://github.com/wwebjs/whatsapp-web.js), which drives WhatsApp Web in a hidden Chrome or Edge. `patches/` holds fixes applied to it on install (with patch-package) until they are released upstream.
- [Electron](https://www.electronjs.org/) and electron-builder for the desktop app and installers.

| Folder | Contents |
| --- | --- |
| `app/` | Pages and API routes (`/api/send`, `/api/schedule`, `/api/whatsapp/*`) |
| `components/` | Interface: connection, campaign form, campaign list, scheduled list |
| `lib/` | Sending queue and pacing, campaigns, scheduler, CSV and phone parsing, WhatsApp provider |
| `electron/` | Desktop app: starts the server, secures the window |
| `build/` | App icon and Windows installer script |
| `patches/` | Fixes to whatsapp-web.js for WhatsApp Web's newer login page |

If Chrome fails to start in development after an interrupted install, delete the version folder in `~/.cache/puppeteer/chrome/` and run `npx puppeteer browsers install chrome`.

## Disclaimer

This project is not affiliated with, endorsed by or connected to WhatsApp or Meta. "WhatsApp" is a trademark of its owner. Use it at your own risk and in line with WhatsApp's terms and the messaging laws where you and your contacts live.
