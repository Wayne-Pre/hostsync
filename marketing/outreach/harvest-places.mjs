// Google Places (udm=local) harvester — names, category, and phone numbers shown in the listing itself.
import { writeFileSync } from 'node:fs';

const PORT = 9222;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36';

const QUERIES = [
  'property management company nairobi', 'short let management nairobi', 'airbnb management nairobi',
  'apartment management nairobi', 'serviced apartments nairobi', 'holiday home management nairobi',
  'caretaking services nairobi', 'airbnb cleaning services nairobi', 'commercial cleaning services nairobi',
  'linen supply nairobi', 'furniture packages nairobi', 'letting agents nairobi',
  'property management mombasa', 'airbnb management mombasa', 'short let mombasa',
  'airbnb management diani', 'short let diani', 'property management nyali',
  'holiday home management kilifi', 'airbnb management watamu', 'villa management malindi',
  'airbnb management naivasha', 'holiday home management nanyuki', 'property management kisumu',
  'airbnb management nakuru', 'short let eldoret', 'property management thika',
  'airbnb management karen', 'short let kilimani', 'airbnb management westlands',
  'property management lavington', 'airbnb management ruiru', 'apartment cleaning nairobi',
];

const PHONE = /(?:\+?254[\s.-]?(?:7\d{2}|1\d{2})[\s.-]?\d{3}[\s.-]?\d{3})|(?:\b0(?:7\d{2}|1\d{2})[\s.-]?\d{3}[\s.-]?\d{3}\b)|(?:\b0(?:20|41|42)[\s.-]?\d{3}[\s.-]?\d{4}\b)/;
const RATING = /^\d\.\d\(\d+\)/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const targets = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await new Promise((res, rej) => { ws.addEventListener('open', () => res()); ws.addEventListener('error', () => rej(new Error('ws'))); });
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const myId = ++id; pending.set(myId, { resolve, reject });
  ws.send(JSON.stringify({ id: myId, method, params }));
  setTimeout(() => { if (pending.has(myId)) { pending.delete(myId); reject(new Error('timeout ' + method)); } }, 40000);
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true });
  if (r.exceptionDetails) throw new Error('eval');
  return r.result?.value;
};
await send('Page.enable');
await send('Network.enable');
await send('Network.setUserAgentOverride', { userAgent: UA, acceptLanguage: 'en-KE,en' });

const norm = (p) => {
  let d = p.replace(/[^\d]/g, '');
  if (d.startsWith('254')) d = d.slice(3); else if (d.startsWith('0')) d = d.slice(1);
  return /^(7|1)\d{8}$/.test(d) ? '+254' + d : null;
};

const leads = [];
const seenPhone = new Set();
const seenName = new Set();

for (const q of QUERIES) {
  const url = 'https://www.google.com/search?q=' + encodeURIComponent(q) + '&udm=local&num=20&hl=en&gl=ke';
  try {
    await send('Page.navigate', { url });
    const start = Date.now();
    while (Date.now() - start < 18000) {
      try { if (await evaluate('document.readyState') === 'complete') break; } catch {}
      await sleep(400);
    }
    await sleep(2200);
    const text = await evaluate(`(() => { const m = document.querySelector('#search') || document.body; return m.innerText || ''; })()`);
    const lines = String(text).split('\n').map((s) => s.trim()).filter(Boolean);
    let current = null;
    let added = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (RATING.test(line)) {
        const name = current;
        const category = line.replace(/^\d\.\d\(\d+\)\s*[·•]?\s*/, '');
        const next = lines[i + 1] || '';
        const phoneLine = PHONE.test(next) ? next : (PHONE.test(lines[i + 2] || '') ? lines[i + 2] : '');
        if (name && phoneLine) {
          const phone = norm(phoneLine);
          if (phone && !seenPhone.has(phone) && !seenName.has(name.toLowerCase())) {
            seenPhone.add(phone); seenName.add(name.toLowerCase());
            leads.push({ name, category, phone, city: q.split(' ').pop(), query: q });
            added++;
          }
        }
        current = null;
      } else if (line.length > 4 && line.length < 120 && !PHONE.test(line) && !/^(Website|Directions|Call|Save|Open|Closes|Online|Sponsored|Search Results|Filters|More places|See all|Add|Send|Privacy|Terms|Help|Sign in)/i.test(line)) {
        current = line;
      }
    }
    console.error(`[${q}] +${added}`);
  } catch (e) {
    console.error(`[${q}] FAIL ${e.message}`);
  }
  await sleep(900);
}

const csv = ['name,category,city,phone,phone_alt,email,whatsapp,website,units_hint,source_query,verified_url'];
const esc = (v) => /[",\n]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? '');
for (const l of leads) {
  csv.push([l.name, l.category, l.city, l.phone, '', '', '', '', '', l.query, 'https://www.google.com/search?q=' + encodeURIComponent(l.query) + '&udm=local'].map(esc).join(','));
}
writeFileSync(new URL('./leads/google-places.csv', import.meta.url), '\ufeff' + csv.join('\n'), 'utf8');
console.log(JSON.stringify({ leads: leads.length, sample: leads.slice(0, 8) }, null, 1).slice(0, 2500));
process.exit(0);
