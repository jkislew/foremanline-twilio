// ForemanLine — Twilio Conversation Relay server.
// POST /twiml   -> TwiML that connects the call to Conversation Relay (wss)
// WS   /relay   -> setup/prompt/interrupt/dtmf in, streamed text tokens out
// GET  /        -> live ticket board (judges can watch tickets appear)
// GET  /health  -> ok
import http from 'node:http';
import { WebSocketServer } from 'ws';
import { Session, TicketStore } from './brain.js';

const PORT = process.env.PORT || 8080;
const store = new TicketStore([
  { id: 'FL-1001', type: 'material', priority: 'P3', details: '40 bags of cement delivered', location: 'warehouse', status: 'open', createdAt: new Date().toISOString() },
]);

// Optional SMS summary to the site group. Guarded: no creds, no send, no cost.
async function smsSummary(ticket) {
  const { TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM, SITE_GROUP_NUMBER } = process.env;
  if (!TWILIO_ACCOUNT_SID || !TWILIO_AUTH_TOKEN || !TWILIO_FROM || !SITE_GROUP_NUMBER) return;
  const body = new URLSearchParams({
    From: TWILIO_FROM, To: SITE_GROUP_NUMBER,
    Body: `[ForemanLine ${ticket.id} ${ticket.priority}] ${ticket.type}: ${ticket.details} @ ${ticket.location}`,
  });
  await fetch(`https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: 'Basic ' + Buffer.from(`${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`).toString('base64') },
    body,
  }).catch(() => {});
}

const esc = (s) => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

function board() {
  const rows = store.list().slice().reverse().map(t =>
    `<tr class="${t.priority === 'P1' ? 'p1' : ''}"><td>${esc(t.id)}</td><td>${esc(t.priority)}</td><td>${esc(t.type)}</td><td>${esc(t.details)}</td><td>${esc(t.location)}</td><td>${esc(t.status)}</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>ForemanLine — live site board</title>
<style>body{font-family:system-ui;margin:2rem;background:#101418;color:#e8eef4}table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #2a343f;padding:.5rem;text-align:left}.p1{color:#ffb3ab;font-weight:600}h1{font-size:1.4rem}</style>
<h1>🏗️ ForemanLine — live site board</h1><p>Call the number, talk hands-free (English or Bahasa Indonesia), watch the ticket land here.</p>
<table><tr><th>Ticket</th><th>Priority</th><th>Type</th><th>Details</th><th>Location</th><th>Status</th></tr>${rows}</table>
<script>setTimeout(()=>location.reload(),5000)</script>`;
}

const server = http.createServer((req, res) => {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (req.url === '/health') { res.end('ok'); return; }
  if (req.url === '/twiml' || req.url === '/voice') {
    res.writeHead(200, { 'Content-Type': 'text/xml' });
    res.end(`<?xml version="1.0" encoding="UTF-8"?>
<Response><Connect><ConversationRelay url="wss://${host}/relay" language="en-US" ttsProvider="Google" voice="Google.en-US-Neural2-F" transcriptionProvider="google" interruptible="any" dtmfDetection="true" welcomeGreeting="ForemanLine here. Hands on the work, I will do the paperwork. Material, safety, progress, or inspection — what is happening on site? Press 2 any time for a safety hazard." /></Connect></Response>`);
    return;
  }
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end(board());
});

const wss = new WebSocketServer({ server, path: '/relay' });
wss.on('connection', (ws) => {
  let session = new Session(store, { onTicket: smsSummary });
  let generation = 0; // barge-in guard: stale turns never speak
  const speak = async (text, end) => {
    const gen = ++generation;
    // Stream sentence-by-sentence so TTS starts fast and interruption is clean.
    const chunks = text.match(/[^.!?]+[.!?]+\s*/g) || [text];
    for (let i = 0; i < chunks.length; i++) {
      if (gen !== generation || ws.readyState !== ws.OPEN) return;
      ws.send(JSON.stringify({ type: 'text', token: chunks[i], last: i === chunks.length - 1, interruptible: true }));
      await new Promise(r => setTimeout(r, 60));
    }
    if (end && ws.readyState === ws.OPEN) ws.send(JSON.stringify({ type: 'end', handoffData: JSON.stringify({ reason: 'caller done' }) }));
  };
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'setup') {
      session = new Session(store, { from: msg.from || '', onTicket: smsSummary });
    } else if (msg.type === 'prompt' && msg.last !== false) {
      const reply = session.handle(msg.voicePrompt || '');
      speak(reply.text, reply.end);
    } else if (msg.type === 'dtmf') {
      const reply = session.handleDtmf(msg.digit);
      speak(reply.text, reply.end);
    } else if (msg.type === 'interrupt') {
      generation++; // caller barged in: drop the rest of this turn
    }
  });
});

server.listen(PORT, () => console.log(`ForemanLine listening on :${PORT} (board /, twiml /twiml, relay wss /relay)`));
