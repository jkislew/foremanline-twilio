// ForemanLine brain: deterministic, safety-first dialogue for construction crews.
// Works with zero paid services. An optional LLM (see llm.js) only rephrases
// free-form small talk; ticket creation, safety escalation and read-back
// confirmation are always deterministic so a hallucination can never file,
// lose, or downgrade a safety report.

const ID_WORDS = /\b(saya|tolong|bahan|semen|besi|pasir|bata|datang|sudah|belum|bahaya|jatuh|listrik|perancah|selesai|lantai|besok|hari ini|jadwal|periksa|cek|status|ya|tidak|terima kasih|halo|pagi|mandor|proyek|gudang|truk|kirim)\b/i;

const INTENTS = [
  { type: 'safety', priority: 'P1', re: /\b(bahaya|jatuh|terjatuh|listrik|kabel|perancah|scaffold|api|kebakaran|cedera|terluka|roboh|danger|fall|fell|electric|fire|injur\w*|collapse|unsafe|hazard)\b/i },
  { type: 'material', priority: 'P3', re: /\b(semen|besi|pasir|bata|material|bahan|truk|kirim|datang|delivery|delivered|cement|steel|sand|brick|truck|arrived)\b/i },
  { type: 'inspection', priority: 'P3', re: /\b(inspek\w*|periksa|cek|jadwal|schedule|inspection|check)\b/i },
  { type: 'progress', priority: 'P4', re: /\b(selesai|progres|lantai|cor|pengecoran|done|finished|progress|poured|floor)\b/i },
  { type: 'status', priority: 'P4', re: /\b(status|tiket|ticket)\b.*\b(fl[-\s]?\d+)?/i },
];

const T = {
  en: {
    askLocation: (type) => type === 'safety'
      ? 'Safety first. I am opening an urgent report. Where exactly is the hazard — which floor or area? And is anyone hurt?'
      : 'Got it. Which floor or area is this for?',
    confirm: (d) => `Let me read that back. ${d.type} report, priority ${d.priority}: "${d.details}" at ${d.location}. Say yes to file it, or no to change it.`,
    filed: (t) => `Filed. Your ticket is ${t.id}, priority ${t.priority}. ${t.priority === 'P1' ? 'The safety officer is being alerted now. Keep people away from the area.' : 'I sent the summary to the site group.'} Anything else?`,
    cancelled: 'Okay, discarded. What would you like to report instead?',
    help: 'You can say: material delivery, safety hazard, progress update, schedule an inspection, or check a ticket status. Hands stay on the work — just talk.',
    unknown: 'I can log a material delivery, a safety hazard, a progress update, or an inspection. Which one is it?',
    statusFound: (t) => `Ticket ${t.id}: ${t.type}, priority ${t.priority}, status ${t.status}. ${t.details} at ${t.location}.`,
    statusMissing: (id) => `I cannot find ticket ${id}. Please check the number and say it again slowly.`,
    bye: 'Stay safe out there. ForemanLine out.',
  },
  id: {
    askLocation: (type) => type === 'safety'
      ? 'Keselamatan dulu. Saya buka laporan darurat. Bahayanya di mana persisnya — lantai atau area mana? Ada yang terluka?'
      : 'Siap, dicatat. Ini untuk lantai atau area mana?',
    confirm: (d) => `Saya ulangi ya. Laporan ${d.type}, prioritas ${d.priority}: "${d.details}" di ${d.location}. Bilang ya untuk simpan, atau tidak untuk ubah.`,
    filed: (t) => `Tersimpan. Tiket Anda ${t.id}, prioritas ${t.priority}. ${t.priority === 'P1' ? 'Petugas K3 sedang dihubungi sekarang. Jauhkan orang dari area itu.' : 'Ringkasan sudah dikirim ke grup proyek.'} Ada lagi?`,
    cancelled: 'Oke, dibatalkan. Mau lapor apa sebagai gantinya?',
    help: 'Anda bisa bilang: kiriman material, bahaya keselamatan, laporan progres, jadwal inspeksi, atau cek status tiket. Tangan tetap kerja — cukup bicara.',
    unknown: 'Saya bisa catat kiriman material, bahaya keselamatan, progres, atau inspeksi. Yang mana?',
    statusFound: (t) => `Tiket ${t.id}: ${t.type}, prioritas ${t.priority}, status ${t.status}. ${t.details} di ${t.location}.`,
    statusMissing: (id) => `Tiket ${id} tidak ketemu. Coba sebutkan nomornya lagi pelan-pelan.`,
    bye: 'Hati-hati di lapangan. ForemanLine selesai.',
  },
};

export class TicketStore {
  constructor(seed = []) { this.tickets = new Map(seed.map(t => [t.id, t])); this.seq = 1042; }
  create(draft, from) {
    const id = `FL-${this.seq++}`;
    const ticket = { id, ...draft, from: from || 'unknown', status: draft.priority === 'P1' ? 'escalated' : 'open', createdAt: new Date().toISOString() };
    this.tickets.set(id, ticket);
    return ticket;
  }
  get(id) { return this.tickets.get(String(id).toUpperCase().replace(/\s/g, '')); }
  list() { return [...this.tickets.values()]; }
}

export function detectLang(text, fallback = 'en') { return ID_WORDS.test(text || '') ? 'id' : fallback; }

export class Session {
  constructor(store, { from = '', onTicket = null } = {}) {
    this.store = store; this.from = from; this.onTicket = onTicket;
    this.lang = 'en'; this.draft = null; this.stage = 'idle'; this.turns = [];
  }
  // Returns { text, end } — text is spoken by Twilio TTS.
  handle(raw) {
    const text = String(raw || '').trim();
    this.lang = detectLang(text, this.lang);
    const t = T[this.lang];
    this.turns.push(text);
    if (!text) return { text: t.help };

    if (/\b(bye|goodbye|selesai|sudah itu saja|terima kasih|thanks|thank you)\b/i.test(text) && this.stage === 'idle')
      return { text: t.bye, end: true };
    if (/\b(help|bantuan|bisa apa|menu)\b/i.test(text) && this.stage === 'idle')
      return { text: t.help };

    if (this.stage === 'awaitLocation') {
      this.draft.location = text;
      this.stage = 'awaitConfirm';
      return { text: t.confirm(this.draft) };
    }
    if (this.stage === 'awaitConfirm') {
      if (/^\s*(ya|yes|yep|betul|benar|ok|oke|file|save|simpan)\b/i.test(text)) {
        const ticket = this.store.create(this.draft, this.from);
        this.draft = null; this.stage = 'idle';
        if (this.onTicket) { try { this.onTicket(ticket); } catch { /* SMS is best-effort */ } }
        return { text: t.filed(ticket), ticket };
      }
      if (/^\s*(tidak|no|nope|batal|cancel|ubah|change)\b/i.test(text)) {
        this.draft = null; this.stage = 'idle';
        return { text: t.cancelled };
      }
      return { text: t.confirm(this.draft) };
    }

    const statusMatch = text.match(/\bFL[-\s]?(\d{3,})\b/i);
    if (statusMatch && /\b(status|cek|check|tiket|ticket)\b/i.test(text)) {
      const ticket = this.store.get(`FL-${statusMatch[1]}`);
      return { text: ticket ? t.statusFound(ticket) : t.statusMissing(`FL-${statusMatch[1]}`) };
    }

    const intent = INTENTS.find(i => i.type !== 'status' && i.re.test(text));
    if (intent) {
      this.draft = { type: intent.type, priority: intent.priority, details: text, location: '' };
      this.stage = 'awaitLocation';
      return { text: t.askLocation(intent.type) };
    }
    return { text: t.unknown };
  }
  // DTMF fallback for noisy sites: 1 material, 2 safety, 3 progress, 4 inspection, 0 help.
  handleDtmf(digit) {
    const map = { '1': 'material delivery', '2': 'safety hazard', '3': 'progress update', '4': 'schedule inspection' };
    if (digit === '0') return { text: T[this.lang].help };
    if (map[digit] && this.stage === 'idle') return this.handle(map[digit]);
    if (this.stage === 'awaitConfirm') return this.handle(digit === '1' ? 'yes' : digit === '2' ? 'no' : '');
    return { text: T[this.lang].help };
  }
}
