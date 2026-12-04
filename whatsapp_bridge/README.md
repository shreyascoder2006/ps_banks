# Aurus on WhatsApp

Customers and branch staff message a WhatsApp number and get answers from Ask Aurus,
the same chatbot as the console: written answers from the bank knowledge base, EMI / FD / RD
calculations, live customer data for staff numbers, and the local Ollama model for anything else.
Voice notes are transcribed and PDFs are read.

```
WhatsApp  <->  whatsapp_bridge (Node, this folder)  <->  Aurus backend (FastAPI :8000)  <->  Ollama
                 only moves messages                    decides every answer
```

The bridge links to an ordinary WhatsApp account as a **linked device**, the same way WhatsApp
Web does, using the open-source [Baileys](https://github.com/WhiskeySockets/Baileys) library.

> **Use a spare number for demos.** Baileys is an unofficial client. WhatsApp's terms do not
> allow automated use of personal accounts, and numbers that send a lot of automated messages
> can be restricted or banned. For a production bank channel use the official WhatsApp Business
> Platform (Cloud API); the backend's `/whatsapp/incoming` endpoint would stay the same.

## Morning setup (about 10 minutes)

You need Node 20 or newer, the Aurus backend, and Ollama with the `aurus` model
(`ollama\setup.ps1` on Windows, `bash ollama/setup.sh` elsewhere).

1. **Install** (once):

   ```bash
   cd whatsapp_bridge
   npm install
   cp .env.example .env
   ```

2. **Set a shared token** (optional on one laptop, recommended): put the same random value in
   `whatsapp_bridge/.env` as `BRIDGE_TOKEN` and in `backend/.env` as `WHATSAPP_BRIDGE_TOKEN`.
   To give your own number staff answers, add it to `WHATSAPP_STAFF_NUMBERS` in `backend/.env`.
   Restart the backend after changing its `.env`.

3. **Start the backend** (`uvicorn app.main:app --port 8000` in `backend/`), then the bridge:

   ```bash
   npm start
   ```

4. **Link with a code** (once). Pick one:
   - Console: open **WhatsApp Bot** in the sidebar, enter the number of the phone you will link
     (`919876543210`, `+91 98765 43210` or just `9876543210`: a bare 10-digit number gets `91`)
     and press **Get code**.
   - Terminal: stop the bridge and run `npm run pair -- 919876543210`.
   - `.env`: set `PAIR_PHONE=919876543210` and start the bridge; one code is printed per start.

   On that phone, tap the WhatsApp notification **Enter code to link new device**, or open
   **WhatsApp > Settings > Linked devices > Link a device > Link with phone number instead**, then
   type the 8-character code within about five minutes (the console counts down). The terminal
   says `WhatsApp connected` and the console's WhatsApp Bot page turns green. The session is
   saved in `auth_session/`, so you only link once.

   Each code request opens a fresh connection, so a code always gets its full five minutes, and
   a code that runs out disappears from the console instead of staying on screen.

   Code refused, or no code option on your phone? Choose **Scan a QR** on the WhatsApp Bot page
   (or start the bridge without `PAIR_PHONE` and scan the QR it prints) and scan it from
   **Linked devices > Link a device**.

5. **Test it** from a *different* phone: send "hi", then "my debit card is stolen", then
   "EMI for 20 lakh at 8.5% for 20 years", then a voice note. Messages you send to yourself are
   ignored on purpose.

## Keep it running

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs     # from the repo root: backend + bridge, restarted if they stop
pm2 logs aurus-whatsapp
```

## What it does with each message

- Answers one-to-one chats only (set `ANSWER_GROUPS=true` for groups); ignores status updates,
  reactions, stickers and its own messages.
- Answers each message once, even if WhatsApp delivers it again after a reconnect, and answers
  messages from one chat in order.
- Shows "typing..." while working. Rule and knowledge-base answers come back at once; questions
  that need the model get "Got it, looking that up for you..." first and the answer a few
  seconds later.
- Voice notes and PDFs up to 8 MB are passed to the backend; images get a polite note that only
  text, voice notes and PDFs are read.
- If the backend is down, the customer gets one "offline for a moment" message (at most one per
  chat every 10 minutes), and the bridge keeps running.
- Reconnects by itself with back-off. If WhatsApp logs the device out, the old session is moved
  to `auth_session.logged-out-*` and the bridge waits to be linked again. While unlinked it keeps
  a fresh login offer ready, so a code or QR can be asked for at any time.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `backend rejected the bridge token` | `BRIDGE_TOKEN` and `WHATSAPP_BRIDGE_TOKEN` differ; make them equal and restart both. |
| Console says the bridge is not reachable | Start it with `npm start` in this folder (port 3100). |
| `could not listen on 127.0.0.1:3100` | Another bridge is already running: `pm2 stop aurus-whatsapp` or close the other window. |
| `Another copy of this bridge ... took over` | Two bridges share one `auth_session`; run only one. |
| Code goes to the wrong phone, or no notification arrives | The number needs its country code. `9876543210` alone is read as +98 (Iran) unless `DEFAULT_COUNTRY_CODE` adds `91`; the console shows which number the code is for. |
| "Incorrect code" or the code stopped working | The code was older than about five minutes, or a newer code replaced it (only the latest works). Press **New code** and type it straight away. |
| "Couldn't link device. Try again later" | WhatsApp is limiting link attempts on that phone. Wait 10-30 minutes before asking for another code, or use **Scan a QR**. |
| Still fails after an earlier half-finished try | Stop the bridge, delete the `auth_session` folder, start it again and ask for a new code. (The bridge already discards unfinished pairings by itself.) |
| Answers to open questions are slow | The first model answer loads the model (up to a minute on a laptop CPU); later ones take seconds. |
| Hindi or Marathi shows as `?` in logs on Windows | Set `PYTHONUTF8=1` before starting the backend (the pm2 config does this). |

Tests: `npm test` (fake WhatsApp socket; no network).
