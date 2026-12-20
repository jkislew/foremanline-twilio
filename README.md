# 🏗️ ForemanLine — the hands-free site foreman hotline

**Twilio Voice AI Hackathon · Track 1: The Voice AI Agent**

Construction crews work with gloves, dust, and noise — not keyboards. The
paperwork (material deliveries, safety hazards, progress, inspections) still
has to happen, so it happens late, from memory, or not at all. A missed safety
report is not a UX problem; it is how people get hurt.

ForemanLine is a phone number a foreman calls from the scaffold. Twilio
**Conversation Relay** handles speech-to-text, text-to-speech, turn-taking and
barge-in; our server runs a **deterministic, safety-first dialogue**:

- **Safety hazard → P1 escalation.** The agent asks where, whether anyone is
  hurt, reads the report back, and only files after the caller confirms.
  Nothing is filed on a mishearing — the read-back is the safety interlock.
- **Material deliveries, progress, inspections** become structured tickets
  (`FL-1042`) with priority, location and status — visible live on the site
  board (`GET /`) and optionally SMS'd to the site group.
- **Bilingual by ear.** Speak English or Bahasa Indonesia; the agent detects
  the language per utterance and answers in kind — built for Indonesian crews,
  demoable by anyone.
- **Noisy-site fallback.** DTMF works when speech doesn't: press `2` any time
  for a safety hazard, `1` material, `3` progress, `4` inspection, `0` help,
  and `1`/`2` to confirm or reject the read-back.
- **Barge-in safe.** Interruption cancels the current spoken turn
  (generation counter), so stale audio never talks over the caller.
- **Zero paid dependencies.** The brain is deterministic — no LLM key, no
  per-token cost, no hallucinated ticket. An LLM can rephrase small talk, but
  it can never file, lose, or downgrade a safety report.

## How it works

```
Caller ──► Twilio number ──► POST /twiml ──► <Connect><ConversationRelay wss://…/relay>
                                                    │  setup / prompt / interrupt / dtmf
                                                    ▼
                                          src/server.js ──► src/brain.js (dialogue + tickets)
                                                    │  streamed text tokens (sentence chunks)
                                                    ▼
                                          Twilio TTS speaks; ticket appears on GET /
```

## Run it

```bash
npm install
npm test          # 6 dialogue tests, incl. P1 escalation + Indonesian flow
npm start         # PORT=8080; board /, TwiML /twiml, relay wss /relay
```

Deploy anywhere with public `wss://` (a `render.yaml` free-tier blueprint is
included). Then in the Twilio Console, point your number's **Voice webhook**
to `https://<your-host>/twiml` (HTTP POST) and call the number.

Optional SMS summaries: set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`,
`TWILIO_FROM`, `SITE_GROUP_NUMBER` (see `.env.example`). Without them the
agent still works fully; SMS is best-effort only.

## Try saying

- "There's a loose scaffold plank on the third floor, someone could fall."
- "Semen 40 sak sudah datang di gudang." *(40 bags of cement arrived)*
- "Progress: floor two pouring finished."
- "Check ticket FL-1042 status."

## License

MIT — see [LICENSE](LICENSE).
