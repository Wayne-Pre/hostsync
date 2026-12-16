// Merge every source into one master spreadsheet (CSV + XLSX).
// Every row: a real business, a real phone number, and the URL it was verified on.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

const D = new URL('./leads/', import.meta.url);
const readCsv = (name) => {
  let raw = '';
  try { raw = readFileSync(new URL(name, D), 'utf8').replace(/^\ufeff/, ''); } catch { return []; }
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const parse = (l) => {
    const out = []; let cur = ''; let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
      else if (c === '"') q = true;
      else if (c === ',') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out;
  };
  const head = parse(lines.shift());
  return lines.map((l) => { const v = parse(l); const o = {}; head.forEach((h, i) => (o[h] = v[i] ?? '')); return o; });
};

const normPhone = (raw) => {
  const s = String(raw || '').replace(/\s+/g, ' ');
  const m = /(?:\+?254|0)\s?((?:7|1)\d{2})[\s-]?(\d{3})[\s-]?(\d{3})/.exec(s);
  if (m) return '+254' + m[1] + m[2] + m[3];
  const l = /(?:\+?254|0)\s?((?:20|41|42))[\s-]?(\d{3})[\s-]?(\d{4})/.exec(s);
  if (l) return '+254' + l[1] + l[2] + l[3];
  const d = s.replace(/[^\d]/g, '');
  if (/^254(7|1)\d{8}$/.test(d)) return '+' + d;
  if (/^0(7|1)\d{8}$/.test(d)) return '+254' + d.slice(1);
  return '';
};

const unesc = (s) => String(s || '').replace(/&#40;/g, '(').replace(/&#41;/g, ')').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&#45;/g, '-').replace(/&quot;/g, '"');
const cleanName = (n) => unesc(n).replace(/\s*-\s*[A-Za-z ]+,\s*Kenya\s*$/i, '').replace(/\s*\|\s*.*$/, '').replace(/\s+/g, ' ').trim();
const cleanWeb = (w) => (/woomar|businesslist/i.test(w) ? '' : w);

const SHORTLET = /airbnb|short[ -]?let|short[ -]?stay|vacation (home|rental|rentals|apartment|apartments)|holiday (home|homes|rental|rentals|apartment|apartments|cottage|cottages|house|houses)|serviced (apartment|apartments|accommodation)|furnished (apartment|apartments|building|unit|units)|bed ?& ?breakfast|\bb&b\b|\bbnb\b|staycation|co-?host|homestay|holiday apartment|studio apartment/i;
const NONFIT = /logistics|transport|packaging|pest control|financial|software|adventure tours|travel &|design solutions|business growth|microfinance|sacco|insurance|energy solutions|bank\b|fintech|AI real estate platform|marketing agency/i;
const PARTNER = /clean|linen|laundry|housekeep|furniture|furnish|maintenance|letting|estate agent|realtor|property|apartment|real estate|accommodation|valuers?\b|valuation|property consultant/i;

const byPhone = new Map();
const add = (r) => {
  const phone = normPhone(r.phone);
  if (!phone) return;
  const key = phone.replace('+254', '');
  const core = cleanName(r.name);
  const row = {
    name: core,
    category: r.category || '',
    city: r.city || '',
    phone,
    phone_alt: normPhone((r.phone_alt || '').split(/[;,]/)[0]) || '',
    whatsapp: r.whatsapp || '',
    email: r.email || '',
    website: cleanWeb(r.website || ''),
    address: r.address || '',
    tagline: unesc(r.tagline || ''),
    units_hint: r.units_hint || '',
    source: r.source || '',
    verified_url: r.verified_url || '',
  };
  const existing = byPhone.get(key);
  if (!existing) { byPhone.set(key, row); return; }
  for (const k of Object.keys(row)) {
    if (!existing[k] && row[k]) existing[k] = row[k];
    else if (k === 'tagline' && row.tagline.length > existing.tagline.length) existing.tagline = row.tagline;
  }
};

// 1. BusinessList full profiles (phone-verified)
for (const r of readCsv('businesslist-full.csv')) {
  add({
    name: r.name, category: (r.category || '').replace(/-/g, ' '), city: r.city, phone: r.phone, phone_alt: r.phone_alt,
    whatsapp: r.whatsapp || '', email: r.email || '', website: r.website || '', address: r.address || '',
    tagline: r.tagline || '', units_hint: r.units_hint || '', source: 'BusinessList.co.ke', verified_url: r.verified_url || r.profile || '',
  });
}
// 2. Google Places local listings
for (const r of readCsv('google-places.csv')) {
  add({
    name: r.name, category: r.category || '', city: r.city || '', phone: r.phone, phone_alt: '', whatsapp: '',
    email: '', website: '', address: '', tagline: '', units_hint: '', source: 'Google Places',
    verified_url: r.verified_url || '',
  });
}
// 3. Google Maps listings
const uncontacted = [];
for (const r of readCsv('google-maps.csv')) {
  if (!r.phone) {
    if (r.name && r.verified_url) uncontacted.push({ name: r.name, category: r.category || '', area: r.area || '', website: r.website && r.website !== 'yes' ? r.website : '', source_query: r.source_query || '', verified_url: r.verified_url });
    continue;
  }
  add({
    name: r.name, category: r.category || '', city: r.area || '', phone: r.phone, phone_alt: '', whatsapp: '',
    email: '', website: r.website && r.website !== 'yes' ? r.website : '', address: r.area || '', tagline: '',
    units_hint: '', source: 'Google Maps', verified_url: r.verified_url || '',
  });
}
{
  const hdr = ['name', 'category', 'area', 'website', 'source_query', 'verified_url'];
  const escU = (v) => (/[",\n\r]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
  const lines = [hdr.join(',')];
  for (const r of uncontacted) lines.push([r.name, r.category, r.area, r.website, r.source_query, r.verified_url].map(escU).join(','));
  writeFileSync(new URL('google-maps-uncontacted.csv', D), '\ufeff' + lines.join('\n'), 'utf8');
}

const fixTxt = (s) => String(s || '').replace(/[?\uFFFD]/g, '').replace(/^[\s·•\-|,]+/, '').replace(/\s+/g, ' ').trim().slice(0, 70);
const rows = [...byPhone.values()].map((r) => {
  r.name = fixTxt(r.name) || r.name;
  r.city = fixTxt(r.city);
  r.address = fixTxt(r.address);
  const hay = `${r.name} ${r.category} ${r.tagline}`;
  let tier = 'C';
  let why = '';
  if (NONFIT.test(hay) && !SHORTLET.test(r.category)) {
    tier = 'X';
    why = 'Excluded — not a property / short-let business (directory mis-tag)';
  } else if (SHORTLET.test(hay)) {
    tier = 'A';
    why = 'Core ICP — short-let / Airbnb operator or manager';
  } else if (/clean|linen|laundry|housekeep|furniture|furnish/i.test(hay)) {
    tier = 'B';
    why = 'Channel partner — cleaner / linen / furnishing supplier inside the ICP\'s daily operations';
  } else if (PARTNER.test(hay)) {
    tier = 'B';
    why = 'Property manager / agency / referral partner';
  } else {
    tier = 'C';
    why = /hotel|hostel|tour|travel/i.test(r.category) ? 'Adjacent — hospitality operator' : 'Lower priority — verify fit';
  }
  const mobile = /^\+254(7|1)/.test(r.phone) ? 'yes' : 'no';
  const wa_link = mobile === 'yes' ? 'https://wa.me/' + r.phone.replace('+', '') : '';
  return { ...r, tier, why, mobile, wa_link };
});

const tierRank = { A: 0, B: 1, C: 2, X: 3 };
rows.sort((a, b) => tierRank[a.tier] - tierRank[b.tier] || a.name.localeCompare(b.name));

const header = ['lead_id', 'tier', 'name', 'category', 'city', 'phone', 'wa_chat_link', 'phone_alt', 'whatsapp_verified', 'email', 'website', 'address', 'units_hint', 'why_it_fits', 'tagline', 'source', 'verified_url'];
const out = [header.join(',')];
const esc = (v) => (/[",\n\r]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
rows.forEach((r, i) => { r.lead_id = 'L' + String(i + 1).padStart(4, '0'); });
for (const r of rows) {
  out.push([r.lead_id, r.tier, r.name, r.category, r.city, r.phone, r.wa_link, r.phone_alt, r.whatsapp, r.email, r.website, r.address, r.units_hint, r.why, r.tagline, r.source, r.verified_url].map(esc).join(','));
}
writeFileSync(new URL('MASTER-leads.csv', D), '\ufeff' + out.join('\n'), 'utf8');

// --- minimal XLSX writer (deflated zip) ---
const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
const crc32 = (buf) => { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const zip = (files) => {
  const parts = []; const central = []; let offset = 0;
  for (const f of files) {
    const name = Buffer.from(f.name, 'utf8');
    const data = Buffer.from(f.data, 'utf8');
    const comp = deflateRawSync(data);
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26); local.writeUInt16LE(0, 28);
    parts.push(local, name, comp);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(0x0800, 8); cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(comp.length, 20); cd.writeUInt32LE(data.length, 24);
    cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(offset, 42);
    central.push(cd, name);
    offset += local.length + name.length + comp.length;
  }
  const centralBuf = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, centralBuf, end]);
};
const xmlEsc = (s) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const colName = (i) => { let s = ''; let n = i + 1; while (n) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
const sheetRows = [header, ...rows.map((r) => [r.lead_id, r.tier, r.name, r.category, r.city, r.phone, r.wa_link, r.phone_alt, r.whatsapp, r.email, r.website, r.address, r.units_hint, r.why, r.tagline, r.source, r.verified_url])];
let sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols><col min="1" max="1" width="8"/><col min="2" max="2" width="6"/><col min="3" max="3" width="40"/><col min="4" max="4" width="30"/><col min="5" max="5" width="18"/><col min="6" max="6" width="15"/><col min="7" max="7" width="26"/><col min="8" max="8" width="15"/><col min="9" max="9" width="15"/><col min="10" max="10" width="24"/><col min="11" max="11" width="30"/><col min="12" max="12" width="32"/><col min="13" max="13" width="14"/><col min="14" max="14" width="48"/><col min="15" max="15" width="42"/><col min="16" max="16" width="18"/><col min="17" max="17" width="46"/></cols><sheetData>';
sheetRows.forEach((row, ri) => {
  sheet += `<row r="${ri + 1}">`;
  row.forEach((v, ci) => {
    const ref = colName(ci) + (ri + 1);
    const style = ri === 0 ? ' s="1"' : '';
    sheet += `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
  });
  sheet += '</row>';
});
sheet += '</sheetData><autoFilter ref="A1:Q' + sheetRows.length + '"/></worksheet>';
const files = [
  { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
  { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
  { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Leads" sheetId="1" r:id="rId1"/></sheets></workbook>' },
  { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>' },
  { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
  { name: 'xl/worksheets/sheet1.xml', data: sheet },
];
writeFileSync(new URL('MASTER-leads.xlsx', D), zip(files));

const tally = { total: rows.length };
for (const r of rows) tally[r.tier] = (tally[r.tier] || 0) + 1;
tally.A_mobile = rows.filter((r) => r.tier === 'A' && r.mobile === 'yes').length;
tally.B_mobile = rows.filter((r) => r.tier === 'B' && r.mobile === 'yes').length;
tally.withWebsite = rows.filter((r) => r.website).length;
tally.withAlt = rows.filter((r) => r.phone_alt).length;
console.log(JSON.stringify(tally, null, 1));
