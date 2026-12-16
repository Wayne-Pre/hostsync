// Harvest EVERY company profile linked from the BusinessList category pages we touched,
// not just page 1. One row per company, phone required.
import { writeFileSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CATEGORIES = [
  'property-management', 'apartment-rental', 'letting-agents', 'vacation-rentals',
  'rental-property', 'estate-agents', 'realtors', 'cleaning', 'building-maintenance',
  'property-consultants', 'travel-agencies', 'tour-operators', 'hotels',
];
const CITIES = [
  'nairobi', 'mombasa', 'nakuru', 'eldoret', 'nyeri', 'kisumu', 'thika', 'malindi',
  'kilifi', 'naivasha', 'nanyuki', 'kitale', 'kericho', 'machakos', 'ruiru', 'karen',
  'westlands', 'diani', 'ukunda', 'watamu', 'lamu',
];
const PAGES = 6;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#45;/g, '-').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();

async function get(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-KE,en;q=0.9' }, signal: ctl.signal });
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; } finally { clearTimeout(t); }
}

const normPhone = (raw) => {
  const m = /(?:\+?254|0)\s?((?:7|1)\d{2})[\s-]?(\d{3})[\s-]?(\d{3})/.exec(String(raw).replace(/\s+/g, ' '));
  return m ? '+254' + m[1] + m[2] + m[3] : null;
};

// ---- 1. collect profile links ----
const links = new Map(); // key: company path -> { url, category, city, name }
for (const cat of CATEGORIES) {
  for (const city of CITIES) {
    let emptyRun = 0;
    for (let page = 1; page <= PAGES; page++) {
      const url = page === 1
        ? `https://www.businesslist.co.ke/category/${cat}/city:${city}`
        : `https://www.businesslist.co.ke/category/${cat}/${page}/city:${city}`;
      const html = await get(url);
      if (!html) { emptyRun = 2; break; }
      const found = [...html.matchAll(/href="(\/company\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)];
      let fresh = 0;
      for (const m of found) {
        const path = m[1];
        if (links.has(path)) continue;
        links.set(path, { url: 'https://www.businesslist.co.ke' + path, category: cat, city, name: clean(m[2]) });
        fresh++;
      }
      if (!fresh) { emptyRun++; if (emptyRun >= 2) break; } else emptyRun = 0;
      await sleep(160);
    }
  }
}
console.error(`profiles discovered: ${links.size}`);

// ---- 2. read each profile ----
const rows = [];
const seenPhone = new Set();
const seenName = new Set();
let n = 0;

for (const [, l] of links) {
  n++;
  const body = await get(l.url);
  if (!body) continue;
  const text = clean(body);
  const phones = [...new Set((text.match(/(?:\+?254|0)\s?(?:7|1)\d{2}[\s-]?\d{3}[\s-]?\d{3}/g) || []).map(normPhone).filter(Boolean))];
  const waM = /wa\.me\/(\d{9,15})/.exec(body) || /api\.whatsapp\.com\/send\?phone=(\d{9,15})/.exec(body);
  const wa = waM ? normPhone(waM[1]) : '';
  if (!phones.length && !wa) continue;

  const h1 = /<h1[^>]*>([\s\S]*?)<\/h1>/.exec(body);
  const name = clean(h1 ? h1[1] : l.name) || l.name;
  const key = name.toLowerCase();
  if (seenName.has(key)) continue;

  const phone = phones[0] || wa;
  if (!phone || seenPhone.has(phone)) continue;
  seenPhone.add(phone);
  seenName.add(key);

  const mail = /mailto:([^"?']+)/i.exec(body);
  const web = /Website[\s\S]{0,120}?href="(https?:\/\/[^"]+)"/i.exec(body) || /href="(https?:\/\/(?!www\.businesslist)[^"]+)"[^>]*rel="nofollow"/i.exec(body);
  const addr = /<div class="address">([\s\S]*?)<\/div>/.exec(body);
  const tag = /class="tagline"[^>]*>([\s\S]{0,300}?)<\/div>/.exec(body);
  const units = /(\d{1,3})\s*(?:\+)?\s*(?:units|properties|apartments|listings|homes|villas)/i.exec(text);

  rows.push({
    name,
    category: l.category,
    city: l.city,
    phone,
    phone_alt: phones[1] || '',
    whatsapp: wa || '',
    email: mail ? mail[1].trim().toLowerCase() : '',
    website: web ? web[1] : '',
    address: addr ? clean(addr[1]) : '',
    tagline: tag ? clean(tag[1]).slice(0, 140) : '',
    units_hint: units ? units[0].slice(0, 24) : '',
    profile: l.url,
  });
  if (n % 50 === 0) console.error(`read ${n}/${links.size}, kept ${rows.length}`);
  await sleep(120);
}

const header = ['name', 'category', 'city', 'phone', 'phone_alt', 'whatsapp', 'email', 'website', 'address', 'tagline', 'units_hint', 'source', 'verified_url'];
const esc = (v) => (/[",\n]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
const out = [header.join(',')];
for (const r of rows) out.push([r.name, r.category, r.city, r.phone, r.phone_alt, r.whatsapp, r.email, r.website, r.address, r.tagline, r.units_hint, 'businesslist.co.ke', r.profile].map(esc).join(','));

writeFileSync(new URL('./leads/businesslist-full.csv', import.meta.url), '\ufeff' + out.join('\n'), 'utf8');
console.log(JSON.stringify({ profiles: links.size, rows: rows.length, withWeb: rows.filter((r) => r.website).length, withWa: rows.filter((r) => r.whatsapp).length, withEmail: rows.filter((r) => r.email).length }, null, 1));
