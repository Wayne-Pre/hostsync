// BusinessList Kenya directory harvester — real businesses, real phone numbers, city by city.
import { writeFileSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const CATEGORIES = [
  'property-management', 'apartment-rental', 'letting-agents', 'vacation-rentals',
  'rental-property', 'estate-agents', 'realtors', 'cleaning', 'building-maintenance',
  'property-consultants',
];
const CITIES = [
  'nairobi', 'mombasa', 'nakuru', 'eldoret', 'nyeri', 'kisumu', 'thika', 'malindi',
  'kilifi', 'naivasha', 'nanyuki', 'kitale', 'kericho', 'machakos', 'ruiru',
];
const MAX_PAGES = 4;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-KE,en;q=0.9' }, signal: ctl.signal });
    if (!r.ok) return null;
    return await r.text();
  } catch { return null; } finally { clearTimeout(t); }
}

const clean = (s) =>
  String(s || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#45;/g, '-')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();

function normPhone(raw) {
  const m = /(?:\+?254|0)\s?((?:7|1)\d{2})[\s-]?(\d{3})[\s-]?(\d{3})/.exec(String(raw).replace(/\s+/g, ' '));
  if (!m) return null;
  return '+254' + m[1] + m[2] + m[3];
}

const rows = [];
const seenPhone = new Set();
const seenNameCity = new Set();

for (const cat of CATEGORIES) {
  for (const city of CITIES) {
    for (let page = 1; page <= MAX_PAGES; page++) {
      const url = page === 1
        ? `https://www.businesslist.co.ke/category/${cat}/city:${city}`
        : `https://www.businesslist.co.ke/category/${cat}/${page}/city:${city}`;
      const html = await get(url);
      if (!html) { break; }
      const blocks = html.split('<div class="company').slice(1);
      if (!blocks.length) break;

      let added = 0;
      for (const b of blocks) {
        const nameM = /<h3><a href="([^"]*)"[^>]*>([\s\S]*?)<\/a><\/h3>/.exec(b);
        if (!nameM) continue;
        const name = clean(nameM[2]);
        if (!name) continue;
        const addrM = /<div class="address">([\s\S]*?)<\/div>/.exec(b);
        const address = addrM ? clean(addrM[1]) : '';
        const phoneM = /fa-phone[\s\S]{0,240}?<b>([^<]+)<\/b>/.exec(b);
        const phone = phoneM ? normPhone(phoneM[1]) : null;
        const kicker = /class="tagline"[\s\S]*?<\/div>/.exec(b);
        const tagline = kicker ? clean(kicker[0]) : '';
        const webM = /href="(https?:\/\/[^"]+)"[^>]*class="[^"]*(?:url|web)/.exec(b);
        const key = name.toLowerCase() + '|' + city;
        if (!phone || seenPhone.has(phone) || seenNameCity.has(key)) continue;
        seenPhone.add(phone);
        seenNameCity.add(key);
        rows.push({
          name,
          category: cat,
          city,
          address,
          phone,
          website: webM ? webM[1] : '',
          tagline: tagline.slice(0, 120),
          source: url,
        });
        added++;
      }
      console.error(`[${cat}/${city} p${page}] +${added}`);
      if (blocks.length < 10) break;
      await sleep(250);
    }
  }
}

const header = ['name', 'category', 'city', 'phone', 'phone_alt', 'email', 'whatsapp', 'website', 'address', 'tagline', 'units_hint', 'source_query', 'verified_url'];
const esc = (v) => /[",\n]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? '');
const lines = [header.join(',')];
for (const r of rows) {
  lines.push([r.name, r.category, r.city, r.phone, '', '', '', r.website, r.address, r.tagline, '', r.category, r.source].map(esc).join(','));
}
writeFileSync(new URL('./leads/businesslist.csv', import.meta.url), '\ufeff' + lines.join('\n'), 'utf8');
console.log(JSON.stringify({ leads: rows.length, sample: rows.slice(0, 5) }, null, 1).slice(0, 2000));
