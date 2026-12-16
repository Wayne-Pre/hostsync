// Enrich BusinessList leads: open each company page, pull website, WhatsApp, email, extra phones.
// Priority categories first (short-let / property ops), then the rest if time allows.
import { readFileSync, writeFileSync } from 'node:fs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const PRIORITY = ['vacation-rentals', 'rental-property', 'apartment-rental', 'property-management', 'letting-agents', 'cleaning', 'property-consultants', 'building-maintenance', 'realtors', 'estate-agents'];

const inPath = new URL('./leads/businesslist.csv', import.meta.url);
const raw = readFileSync(inPath, 'utf8').replace(/^\ufeff/, '');
const lines = raw.split(/\r?\n/).filter(Boolean);
const header = lines.shift().split(',');
const idx = (k) => header.indexOf(k);
const rows = lines.map((l) => {
  // naive CSV parse (fields are quoted where needed)
  const out = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < l.length; i++) {
    const c = l[i];
    if (q) {
      if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 14000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-KE,en;q=0.9' }, signal: ctl.signal });
    if (!r.ok) return null;
    return { finalUrl: r.url, body: await r.text() };
  } catch { return null; } finally { clearTimeout(t); }
}

const clean = (s) => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#45;/g, '-').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
const normPhone = (raw) => {
  const m = /(?:\+?254|0)\s?((?:7|1)\d{2})[\s-]?(\d{3})[\s-]?(\d{3})/.exec(String(raw).replace(/\s+/g, ' '));
  return m ? '+254' + m[1] + m[2] + m[3] : null;
};

// collect detail URLs from the list pages again (the CSV kept only the category page)
const detailMap = new Map();
const listUrls = [...new Set(rows.map((r) => r[idx('verified_url')]).filter(Boolean))];
console.error(`list pages to re-scan for detail links: ${listUrls.length}`);
for (const lu of listUrls) {
  const r = await get(lu);
  if (!r) continue;
  for (const m of r.body.matchAll(/href="(\/company\/[^"]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const name = clean(m[2]);
    if (name && !detailMap.has(name.toLowerCase())) detailMap.set(name.toLowerCase(), 'https://www.businesslist.co.ke' + m[1]);
  }
  await sleep(200);
}
console.error(`detail links collected: ${detailMap.size}`);

const order = [...rows.keys()].sort((a, b) => PRIORITY.indexOf(rows[a][idx('category')]) - PRIORITY.indexOf(rows[b][idx('category')]));

let done = 0;
let enriched = 0;
for (const i of order) {
  const row = rows[i];
  const name = row[idx('name')];
  const url = detailMap.get(name.toLowerCase());
  if (!url) continue;
  const page = await get(url);
  done++;
  if (!page) continue;
  const text = clean(page.body);
  const row2 = [...row];

  const wa = /wa\.me\/(\d{9,15})/.exec(page.body) || /api\.whatsapp\.com\/send\?phone=(\d{9,15})/.exec(page.body);
  if (wa) {
    const n = normPhone(wa[1]);
    if (n) row2[idx('whatsapp')] = n;
  }
  const mailto = /mailto:([^"?']+)/i.exec(page.body);
  if (mailto) row2[idx('email')] = mailto[1].trim().toLowerCase();

  const allPhones = [...new Set((text.match(/(?:\+?254|0)\s?(?:7|1)\d{2}[\s-]?\d{3}[\s-]?\d{3}/g) || []).map(normPhone).filter(Boolean))];
  if (allPhones.length > 1 && !row2[idx('phone_alt')]) row2[idx('phone_alt')] = allPhones.find((p) => p !== row2[idx('phone')]) || '';

  // website: labelled "Website" in the profile block
  const webM = /Website[\s\S]{0,80}?href="(https?:\/\/[^"]+)"/i.exec(page.body) || /href="(https?:\/\/(?!www\.businesslist)[^"]+)"[^>]*rel="nofollow"/i.exec(page.body);
  if (webM) row2[idx('website')] = webM[1];

  const units = /(\d{1,3})\s*(?:\+)?\s*(?:units|properties|apartments|listings|homes|villas)/i.exec(text);
  if (units) row2[idx('units_hint')] = units[0].slice(0, 24);

  // replace the broken tagline with a clean sliver of the profile description
  const tag = /class="tagline"[^>]*>([\s\S]{0,300}?)<\/div>/.exec(page.body);
  if (tag) row2[idx('tagline')] = clean(tag[1]).slice(0, 140);

  if (row2[idx('website')] || row2[idx('whatsapp')] || row2[idx('email')] || row2[idx('phone_alt')]) enriched++;
  rows[i] = row2;
  if (done % 25 === 0) console.error(`enriched ${done}, with extra data ${enriched}`);
  await sleep(180);
}

const esc = (v) => (/[",\n]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
const out = [header.join(',')];
for (const r of rows) out.push(r.map(esc).join(','));
writeFileSync(new URL('./leads/businesslist-enriched.csv', import.meta.url), '\ufeff' + out.join('\n'), 'utf8');
console.log(JSON.stringify({ rows: rows.length, pagesRead: done, enriched }, null, 1));
