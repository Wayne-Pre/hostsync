// Google Maps harvester via CDP (maps.google.com is not rate-limited like google.com/search).
// For each query: load the results feed, scroll to load every card, read name/category/area/phone/website.
import { writeFileSync } from 'node:fs';

const PORT = 9222;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUERIES = [
  'short let agency Nairobi', 'airbnb management Nairobi', 'airbnb host Nairobi', 'short term rental management Nairobi',
  'serviced apartments Nairobi', 'vacation home rental agency Nairobi', 'apartment management Nairobi',
  'property management company Nairobi', 'Airbnb management Kilimani', 'short let Kilimani', 'Airbnb management Westlands',
  'short let Westlands', 'short let Kileleshwa', 'Airbnb management Kileleshwa', 'short let Lavington',
  'short let Karen', 'Airbnb management Karen', 'short let Kasarani', 'short let Ruaka', 'Airbnb management Ruiru',
  'short let Thika', 'short let Syokimau', 'short let Kitengela', 'Airbnb management Ngong',
  'airbnb management Mombasa', 'short let Mombasa', 'Airbnb management Nyali', 'short let Nyali',
  'Airbnb management Bamburi', 'short let Nyali Mombasa', 'Airbnb management Diani', 'short let Diani',
  'Airbnb management Ukunda', 'Airbnb management Kilifi', 'short let Kilifi', 'Airbnb management Watamu',
  'holiday home Watamu', 'Airbnb management Malindi', 'short let Malindi', 'Airbnb management Naivasha',
  'holiday home Naivasha', 'Airbnb Nanyuki', 'holiday home Nanyuki', 'Airbnb Kisumu', 'short let Kisumu',
  'Airbnb Nakuru', 'short let Nakuru', 'short let Eldoret', 'Airbnb Nyeri', 'holiday home Nyeri',
  'Airbnb Machakos', 'short let Machakos', 'Airbnb Lamu', 'holiday home Lamu', 'short stay apartments Nairobi',
  'Airbnb cohost Nairobi', 'Airbnb cleaning Nairobi', 'linen hire Nairobi', 'Airbnb furniture packages Nairobi',
];

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'page' && !t.url.includes('/sorry/')) || targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await new Promise((res, rej) => { ws.addEventListener('open', () => res()); ws.addEventListener('error', () => rej(new Error('ws'))); });
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error('cdp')) : p.resolve(m.result); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const myId = ++id; pending.set(myId, { resolve, reject });
  ws.send(JSON.stringify({ id: myId, method, params }));
  setTimeout(() => { if (pending.has(myId)) { pending.delete(myId); reject(new Error('timeout ' + method)); } }, 30000);
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('eval: ' + (r.exceptionDetails.exception?.description || '').slice(0, 120));
  return r.result?.value;
};
await send('Page.enable');
await send('Network.enable');
await send('Network.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'en-KE,en' });

const normPhone = (s) => {
  const m = /(?:\+?254|0)\s?((?:7|1)\d{2})[\s-]?(\d{3})[\s-]?(\d{3})/.exec(String(s).replace(/\s+/g, ' '));
  if (m) return '+254' + m[1] + m[2] + m[3];
  const l = /(?:\+?254|0)\s?((?:20|41|42))[\s-]?(\d{3})[\s-]?(\d{4})/.exec(String(s).replace(/\s+/g, ' '));
  return l ? '+254' + l[1] + l[2] + l[3] : '';
};

const READ = `(() => {
  const feed = document.querySelector('div[role="feed"]');
  if (!feed) return { cards: [], total: 0 };
  const cards = [...feed.querySelectorAll('div[role="article"]')];
  const out = cards.map((c) => {
    const a = c.querySelector('a[href*="/maps/place/"]');
    return {
      text: (c.innerText || '').replace(/\\n+/g, '\\n'),
      href: a ? a.href : '',
      hasWebsite: !!c.querySelector('a[data-value="Website"], a[aria-label^="Visit"]') || /\\bWebsite\\b/.test(c.innerText || ''),
    };
  });
  return { cards: out, total: cards.length, scrollHeight: feed.scrollHeight, scrollTop: feed.scrollTop };
})()`;

const leads = [];
const seen = new Set();

for (const q of QUERIES) {
  const url = 'https://www.google.com/maps/search/' + encodeURIComponent(q) + '/?hl=en&gl=ke';
  try {
    await send('Page.navigate', { url });
    await sleep(4200);
    let last = 0;
    for (let i = 0; i < 9; i++) {
      const r = await evaluate(READ);
      last = r.total;
      if (last >= 120) break;
      await evaluate(`(() => { const f = document.querySelector('div[role="feed"]'); if (f) f.scrollTop = f.scrollHeight; })()`);
      await sleep(1500);
      const r2 = await evaluate(READ);
      if (r2.total === last) break;
    }
    const res = await evaluate(READ);
    let added = 0;
    for (const c of res.cards) {
      const lines = String(c.text).split('\n').map((s) => s.trim()).filter(Boolean);
      if (!lines.length) continue;
      const name = lines[0];
      // drop duplicate name line and rating lines
      const rest = lines.slice(1).filter((l) => l !== name && !/^\d\.\d\(\d+\)/.test(l) && !/^\(?\d+\)?$/.test(l));
      const catLine = rest.find((l) => l.includes('·') && !/\d{4,}/.test(l));
      let category = '';
      let area = '';
      if (catLine) {
        const parts = catLine.split('·').map((s) => s.trim());
        category = parts[0] || '';
        area = parts.slice(1).join(' · ') || '';
      }
      const phoneLine = rest.find((l) => /^(?:\+?254|0)\s?(?:7|1)\d{2}[\s-]?\d{3}[\s-]?\d{3}$/.test(l.replace(/\s+/g, ' ').trim()));
      const phone = phoneLine ? normPhone(phoneLine) : '';
      const key = (phone || name.toLowerCase() + '|' + area).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      leads.push({
        name,
        category,
        area,
        phone,
        website: c.hasWebsite ? 'yes' : '',
        href: c.href.split('?')[0],
        query: q,
      });
      added++;
    }
    console.error(`[${q}] cards=${res.total} +${added} (total ${leads.length})`);
  } catch (e) {
    console.error(`[${q}] FAIL ${e.message}`);
  }
  await sleep(1200);
}

const header = ['name', 'category', 'area', 'phone', 'phone_alt', 'whatsapp', 'email', 'website', 'address', 'tagline', 'units_hint', 'source_query', 'verified_url'];
const esc = (v) => (/[",\n\r]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
const out = [header.join(',')];
for (const l of leads) {
  out.push([l.name, l.category, l.area, l.phone, '', '', '', '', '', '', '', l.query, l.href].map(esc).join(','));
}
writeFileSync(new URL('./leads/google-maps.csv', import.meta.url), '\ufeff' + out.join('\n'), 'utf8');
console.log(JSON.stringify({ leads: leads.length, withPhone: leads.filter((l) => l.phone).length, sample: leads.slice(0, 5) }, null, 1).slice(0, 2500));
process.exit(0);
