# WhatsApp Campaign

A local-only Next.js demo that connects through WhatsApp Web, sends sequential reminders to consenting recipients, and keeps campaign and schedule state in memory.

## Run locally

1. Copy `.env.example` to `.env.local` and adjust the demo limits if needed.
2. Run `npm install`.
3. Run `npm run dev` and open `http://localhost:3000`.
4. Select **Connect WhatsApp**, then scan the QR code from WhatsApp → Linked Devices.

## CSV recipients

Upload a Google Contacts CSV directly. The importer recognizes `Name` or combines `First Name`, `Middle Name`, and `Last Name`, then reads every `Phone <number> - Value` column. Other Google Contacts columns are safely ignored. It also accepts simple CSV files with `name` and `phone` columns; `number`, `mobile`, and `whatsapp` are supported aliases.

```csv
name,phone
Ali Khan,03001234567
Sara Ahmed,+92 312-1234567
```

CSV phone numbers are normalized and displayed in an editable **Imported contacts** table. Names and numbers can be corrected, removed, or added before sending. Add `{recipient name}` to the message to personalize each recipient's copy from the CSV name; the earlier `{{name}}` tag remains supported.

Phone numbers from any country are accepted with or without a country code. The CSV importer removes visual formatting such as spaces, dashes, and parentheses, but does not add or require a country code.

Common spreadsheet representations are accepted, including full-precision scientific notation (`9.23192900498E+11`), text formulas (`="+92…"`), apostrophe-prefixed text, and integer values ending in `.0`. Shortened scientific values such as `9.23313E+11` are rejected because the original trailing phone digits are no longer present and cannot be recovered safely.

When sending a local number, the app automatically tries the country calling code of the connected WhatsApp account. No country selection is required.

The WhatsApp session is stored under `sessions/` and is ignored by Git. Scheduling is deliberately in-memory: pending schedules disappear if the server stops.

If Puppeteer reports a missing Chrome framework after an interrupted install, remove its named version folder and matching ZIP from `~/.cache/puppeteer/chrome/`, then run `npx puppeteer browsers install chrome` again. Restart the development server after the browser install completes.

## Sending safeguards

All campaigns, including scheduled ones, share one sending queue, so two campaigns never send at the same time.

- **Gap between messages:** at least the campaign delay (10 to 300 seconds, default 15), counted from when the previous message finished, plus up to 50% random extra.
- **Rest after each batch:** after `BATCH_SIZE` messages (default 10), a random rest of `BATCH_PAUSE_SECONDS` to twice that (default 2 to 4 minutes).
- **Daily limit:** at most `DAILY_MESSAGE_LIMIT` messages (default 100) in any rolling 24 hours. When it is reached, the rest of the campaign is marked failed with the time sending can resume. The count is kept in `sessions/send-history.json`, so it survives a restart.
- **Consent:** every send or schedule requires confirming that all recipients agreed to receive the messages.

These settings lower the chance of the account being restricted, but they do not make automated sending through WhatsApp Web allowed under WhatsApp's Terms of Service. For compliant business messaging, use the official WhatsApp Business Platform (Cloud API) with opted-in recipients and approved message templates.

Use this demo only with recipients who expect and consent to the messages. It does not include bulk-send or restriction-bypass features.

## Desktop app (macOS and Windows)

The desktop app runs the same app and its WhatsApp backend on your computer; nothing is hosted.

- **Windows:** run `WhatsApp-Campaign-<version>-win-x64.exe`. It installs for your user only, with no admin rights. Google Chrome or Microsoft Edge must be installed.
- **macOS (12 or newer):** open `WhatsApp-Campaign-<version>-mac-x64.dmg` and drag the app to Applications. Google Chrome or Microsoft Edge must be installed. The app is not code-signed: after the first blocked open, go to System Settings → Privacy & Security and click **Open Anyway**.
- Link WhatsApp with a **QR code** or a **phone number code** (WhatsApp → Linked devices → Link with phone number instead).
- Sending limits live in `settings.json` in the app's data folder (`%APPDATA%\whatsapp-campaign` on Windows, `~/Library/Application Support/whatsapp-campaign` on macOS).

Security: the backend listens only on `127.0.0.1` on a random port and accepts only the app's own window (a random key per launch, plus a Host check). The app refuses to start with debugging flags, Electron's run-as-node and inspector switches are disabled, links open only over https in your normal browser, and Chrome never receives the app's key.

Build it yourself:

```bash
npm install
npm run desktop:package       # macOS
npm run desktop:package:win   # Windows (can be built from macOS)
```
