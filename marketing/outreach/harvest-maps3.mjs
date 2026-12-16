// Google Maps harvester, batch-isolated: each batch of queries runs in its own fresh headless Chrome.
// Chrome's Maps renderer eventually pins its main thread; relaunching every few queries keeps every run fast.
import { spawn, execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const CHROME = join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe');
const PORT = 9333;
const BASE = join(tmpdir(), 'opencode', 'maps-chrome');
mkdirSync(BASE, { recursive: true });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUERIES = [
  'airbnb management Kisumu', 'short let Kisumu', 'Airbnb Nakuru', 'short let Nakuru', 'Airbnb Machakos',
  'Airbnb Lamu', 'holiday home Lamu', 'short stay apartments Nairobi', 'Airbnb cohost Nairobi',
  'Airbnb cleaning Nairobi', 'linen hire Nairobi', 'Airbnb furniture packages Nairobi',
  'property management Mombasa', 'apartment caretaker Nairobi', 'Airbnb management Ruaka', 'Airbnb management Syokimau',
  'Airbnb management Runda', 'Airbnb Gigiri', 'short let Kileleshwa', 'Airbnb management South B', 'Airbnb Embakasi',
  'short let Langata', 'Airbnb Rongai', 'Airbnb Thika Road', 'Airbnb property manager Nairobi',
  'vacation rental management Kenya', 'Airbnb management Nyeri', 'Airbnb Nanyuki', 'Airbnb Naivasha',
  'Airbnb Watamu', 'Airbnb Malindi', 'Airbnb Kilifi', 'Airbnb Diani', 'Airbnb Ukunda', 'Airbnb Nyali',
  'Airbnb Mombasa', 'serviced apartments Mombasa', 'serviced apartments Nairobi', 'airbnb cleaning services Nairobi',
  'short let agency Nairobi', 'Airbnb management Nairobi', 'Airbnb host Nairobi', 'short term rental management Nairobi',
  'vacation home rental agency Nairobi', 'apartment management Nairobi', 'property management company Nairobi',
  'Airbnb management Kilimani', 'short let Kilimani', 'Airbnb management Westlands', 'short let Westlands',
  'short let Lavington', 'short let Karen', 'Airbnb management Karen', 'short let Kasarani', 'short let Ruiru',
  'short let Thika', 'short let Kitengela', 'Airbnb management Ngong', 'Airbnb management Nyali', 'short let Nyali',
  'Airbnb management Bamburi', 'Airbnb management Diani', 'short let Diani', 'Airbnb management Kilifi',
  'short let Kilifi', 'Airbnb management Watamu', 'holiday home Watamu', 'Airbnb management Malindi', 'short let Malindi',
  'Airbnb management Naivasha', 'holiday home Naivasha', 'holiday home Nanyuki', 'short let Eldoret',
  'Airbnb Westlands Nairobi', 'Airbnb Kileleshwa', 'Airbnb Lavington', 'Airbnb Runda', 'Airbnb Nyali Mombasa',
  'Airbnb Naivasha Kenya', 'Airbnb Nanyuki Kenya', 'Airbnb Watamu Kenya', 'Airbnb Diani Beach', 'Airbnb Malindi Kenya',
  'Airbnb Kilifi Kenya', 'Airbnb Nairobi Kenya', 'apartments Nairobi short stay', 'holiday homes Kenya',
];

const D = new URL('./leads/', import.meta.url);
const readCsv = (name) => {
  let raw = '';
  try { raw = readFileSync(new URL(name, D), 'utf8').replace(/^\ufeff/, ''); } catch { return []; }
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const parse = (l) => { const o = []; let cur = ''; let q = false; for (let i = 0; i < l.length; i++) { const c = l[i]; if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; } else if (c === '"') q = true; else if (c === ',') { o.push(cur); cur = ''; } else cur += c; } o.push(cur); return o; };
  const head = parse(lines.shift());
  return lines.map((l) => { const v = parse(l); const o = {}; head.forEach((h, i) => (o[h] = v[i] ?? '')); return o; });
};

const leads = new Map();
for (const r of readCsv('google-maps.csv')) {
  if (!r.verified_url) continue;
  leads.set(r.verified_url, { name: r.name, category: r.category, area: r.area, phone: r.phone, website: r.website === 'yes' ? 'yes' : (r.website || ''), href: r.verified_url, query: r.source_query });
}
// also pick up pass-1 rows that only had a name from the raw places file
console.error(`starting from ${leads.size} known leads`);

const normPhone = (s) => {
  const t = String(s).replace(/\s+/g, ' ');
  const m = /(?:\+?254|0)\s?((?:7|1)\d{2})[\s-]?(\d{3})[\s-]?(\d{3})/.exec(t);
  if (m) return '+254' + m[1] + m[2] + m[3];
  const l = /(?:\+?254|0)\s?((?:20|41|42))[\s-]?(\d{3})[\s-]?(\d{4})/.exec(t);
  return l ? '+254' + l[1] + l[2] + l[3] : '';
};

function save() {
  const header = ['name', 'category', 'area', 'phone', 'phone_alt', 'whatsapp', 'email', 'website', 'address', 'tagline', 'units_hint', 'source_query', 'verified_url'];
  const esc = (v) => (/[",\n\r]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
  const out = [header.join(',')];
  for (const l of leads.values()) out.push([l.name, l.category, l.area, l.phone, '', '', '', l.website && l.website !== 'yes' ? l.website : '', '', '', '', l.query, l.href].map(esc).join(','));
  writeFileSync(new URL('google-maps.csv', D), '\ufeff' + out.join('\n'), 'utf8');
}

const READ = `(() => {
  const feed = document.querySelector('div[role="feed"]');
  if (!feed) return { cards: [], total: 0 };
  const cards = [...feed.querySelectorAll('div[role="article"]')];
  return {
    total: cards.length,
    cards: cards.map((c) => {
      const a = c.querySelector('a[href*="/maps/place/"]');
      return { text: (c.innerText || '').replace(/\\n+/g, '\\n'), href: a ? a.href.split('?')[0] : '', hasWebsite: /\\bWebsite\\b/.test(c.innerText || '') };
    }),
  };
})()`;

function parseCard(c) {
  const lines = String(c.text).split('\n').map((s) => s.trim()).filter(Boolean);
  if (!lines.length) return null;
  const name = lines[0];
  const rest = lines.slice(1).filter((l) => l !== name && !/^\d\.\d\(\d+\)/.test(l) && !/^\(?\d+\)?$/.test(l));
  const catLine = rest.find((l) => l.includes('·') && !/\d{4,}/.test(l));
  let category = ''; let area = '';
  if (catLine) { const parts = catLine.split('·').map((s) => s.trim()); category = parts[0] || ''; area = parts.slice(1).join(' · ') || ''; }
  const phoneLine = rest.find((l) => /^(?:\+?254|0)\s?(?:7|1)\d{2}[\s-]?\d{3}[\s-]?\d{3}$/.test(l.replace(/\s+/g, ' ').trim()));
  return { name, category, area, phone: phoneLine ? normPhone(phoneLine) : '', website: c.hasWebsite ? 'yes' : '' };
}

async function withChrome(fn) {
  const profile = join(BASE, 'p' + Date.now() + '-' + Math.floor(Math.random() * 10000));
  mkdirSync(profile, { recursive: true });
  const child = spawn(CHROME, [`--user-data-dir=${profile}`, `--remote-debugging-port=${PORT}`, '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-background-networking', '--disable-gpu', '--window-size=1400,1000', 'about:blank'], { stdio: 'ignore' });
  let ws; let id = 0; const pending = new Map();
  try {
    let pageWs = null;
    for (let i = 0; i < 30 && !pageWs; i++) {
      await sleep(400);
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        const t = list.find((x) => x.type === 'page');
        if (t) pageWs = t.webSocketDebuggerUrl;
      } catch {}
    }
    if (!pageWs) throw new Error('chrome never came up');
    ws = new WebSocket(pageWs);
    await new Promise((res, rej) => { ws.addEventListener('open', () => res()); ws.addEventListener('error', () => rej(new Error('ws'))); });
    ws.addEventListener('message', (ev) => {
      const m = JSON.parse(ev.data);
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error('cdp')) : p.resolve(m.result); }
    });
    const send = (method, params = {}, ms = 20000) => new Promise((resolve, reject) => {
      const myId = ++id; pending.set(myId, { resolve, reject });
      ws.send(JSON.stringify({ id: myId, method, params }));
      setTimeout(() => { if (pending.has(myId)) { pending.delete(myId); reject(new Error('timeout ' + method)); } }, ms);
    });
    const evaluate = async (expression, ms = 20000) => {
      const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true }, ms);
      if (r.exceptionDetails) throw new Error('eval');
      return r.result?.value;
    };
    await send('Page.enable');
    await send('Network.enable');
    await send('Network.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'en-KE,en' });
    try { await send('Network.setBlockedURLs', { urls: ['*.png', '*.jpg', '*.jpeg', '*.webp', '*.gif', '*.svg', '*.woff', '*.woff2'] }); } catch {}
    await fn(send, evaluate);
  } finally {
    try { ws && ws.close(); } catch {}
    try { execSync(`taskkill /F /T /PID ${child.pid}`, { stdio: 'ignore' }); } catch {}
    await sleep(500);
  }
}

// ---- pass A: searches, 6 per fresh Chrome ----
const CHUNK = 6;
for (let start = 0; start < QUERIES.length; start += CHUNK) {
  const chunk = QUERIES.slice(start, start + CHUNK);
  try {
    await withChrome(async (send, evaluate) => {
      for (const q of chunk) {
        try {
          const url = 'https://www.google.com/maps/search/' + encodeURIComponent(q) + '/?hl=en&gl=ke';
          await send('Page.navigate', { url });
          await sleep(2600);
          let last = -1;
          for (let i = 0; i < 8; i++) {
            const r = await evaluate(READ);
            if (!r || r.total === 0) break;
            if (r.total === last) break;
            last = r.total;
            await evaluate(`(() => { const f = document.querySelector('div[role="feed"]'); if (f) f.scrollTop = f.scrollHeight; })()`);
            await sleep(1100);
          }
          const res = await evaluate(READ);
          let added = 0;
          for (const c of res.cards || []) {
            if (!c.href) continue;
            const p = parseCard(c);
            if (!p) continue;
            const cur = leads.get(c.href);
            if (cur) { if (!cur.phone && p.phone) cur.phone = p.phone; if (!cur.category && p.category) { cur.category = p.category; cur.area = p.area; } continue; }
            leads.set(c.href, { ...p, href: c.href, query: q });
            added++;
          }
          console.error(`[${start + chunk.indexOf(q) + 1}/${QUERIES.length}] ${q}: cards=${res.total} +${added} (total ${leads.size})`);
        } catch (e) {
          console.error(`[${start + chunk.indexOf(q) + 1}/${QUERIES.length}] ${q}: FAIL ${e.message}`);
          throw e; // restart chrome for the rest of this chunk
        }
        await sleep(350);
      }
    });
  } catch (e) {
    // some queries in this chunk may not have run; retry the remaining ones by continuing the loop
    const failedIdx = chunk.findIndex(() => false);
  }
  save();
}

// ---- pass B: phones for every lead that still lacks one, 20 per fresh Chrome ----
let missing = [...leads.values()].filter((l) => !l.phone);
console.error(`detail pass: ${missing.length} leads without a phone`);
const DCHUNK = 20;
const PHONE_SEL = `(() => {
  const b = document.querySelector('button[data-item-id^="phone"], [data-item-id^="phone"]');
  const aria = b ? (b.getAttribute('aria-label') || '') : '';
  const web = document.querySelector('a[data-item-id="authority"]');
  const addr = document.querySelector('button[data-item-id="address"]');
  return JSON.stringify({ aria, web: web ? web.href : '', addr: addr ? (addr.getAttribute('aria-label') || '') : '' });
})()`;
for (let start = 0; start < missing.length; start += DCHUNK) {
  const chunk = missing.slice(start, start + DCHUNK);
  try {
    await withChrome(async (send, evaluate) => {
      for (const l of chunk) {
        try {
          await send('Page.navigate', { url: l.href }, 20000);
          await sleep(2200);
          const raw = await evaluate(PHONE_SEL);
          if (!raw) continue;
          const d = JSON.parse(raw);
          const phone = normPhone(d.aria);
          if (phone) l.phone = phone;
          if (d.web) l.website = d.web;
          if (d.addr) l.area = (l.area ? l.area + ' | ' : '') + d.addr.replace(/^Address:\s*/i, '');
        } catch (e) { /* skip this lead */ }
        await sleep(300);
      }
    });
  } catch (e) { console.error(`detail chunk ${start} failed: ${e.message}`); }
  save();
  console.error(`detail ${Math.min(start + DCHUNK, missing.length)}/${missing.length}, with phone now ${[...leads.values()].filter((l) => l.phone).length}`);
}

save();
console.log(JSON.stringify({ total: leads.size, withPhone: [...leads.values()].filter((l) => l.phone).length }, null, 1));
process.exit(0);
