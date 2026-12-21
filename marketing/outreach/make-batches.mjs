// Split MASTER-leads.csv into opener batches (CSV + one multi-sheet XLSX).
// Allocation is deterministic and based only on data that is actually in the row.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';

const DIR = new URL('./leads/', import.meta.url);
const OUT = new URL('./batches/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const raw = readFileSync(new URL('MASTER-leads.csv', DIR), 'utf8').replace(/^\ufeff/, '');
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
const rows = lines.map((l) => { const v = parse(l); const o = {}; head.forEach((h, i) => (o[h] = v[i] ?? '')); return o; });

const AREAS = ['nairobi','mombasa','diani','nyali','kilimani','westlands','karen','lavington','riverside','parklands','eastleigh','langata','runda','kileleshwa','thika','nakuru','naivasha','kisumu','eldoret','nyeri','malindi','watamu','kilifi','bamburi','shanzu','nanyuki','kericho','kitengela','ngong','ruaka','gigiri','kikuyu','embakasi','ngara','syokimau','machakos','meru','kisii','kakamega','narok','vipingo','mtwapa','bofa','kikambala','kizingo','ruiru','kiamunyi','juja','kahawa','donholm','umoja','buruburu','fedha','tassia','imara daima','kasarani','roysambu','zimmerman','santok','mirema','kitisuru','nyari','ridgeways','muthaiga','spring valley','hurlingham','upper hill','madaraka','nairobi west','plainsview','makadara','milimani','kajiado','isiolo','kitui','kiambu','rongai','ongata rongai','kiserian','limuru','athi river','tuala','mariakani','mazeras','ukunda','msambweni','galu','ramisi','kikambala','mtepeni','mombasa road','waiyaki way','ngong road','thika road','mbagathi','gitanga','argwings kodhek','ojijo','park road','nyayo','muhoho','kibera','kawangware','waithaka','dagoretti','kangemi','kasarani','mwiki','clay city','njiru','kayole','dandora','mathare','pangani','ngararanga','muthaiga','kitisuru','runda','rosslyn','gigiri','village market','two rivers','ruaka','muchatha','ndenderu','banana','karuri','kikuyu','muguga','kikuyu','limuru','tigoni','nyambari','kamangu','gachie','ruiru','juja','thika','kenol','murang','maragua','kandara','makutano','kangema','nyeri','karatina','kerugoya','kutus','sagana','ol kalou','nyahururu','rumuruti','nanyuki','naro moru','isiolo','meru','maua','chuka','embu','kitui','mwingi','wote','makindu','kibwezi','mtito andei','voo','mackinnon road','taveta','voi','wundanyi','mwatate','bungoma','webuye','kakamega','mumias','butere','kisumu','ahero','muhoroni','nyando','kisii','kisumu','homa bay','mbita','bondo','siaya','ugunja','yala','kakamega','busia','bumala','malaba','eldoret','kapsabet','iten','kabiyet','chepkorio','flax','moiben','turbo','webuye','kimilili','kitale','molo','njoro','gilgil','naivasha','kasarani','keringet','bomet','sotik','kericho','litein','kapkatet','awasi','migori','kisii','kilgoris','narok','suswa','mai mahiu','kajiado','kitengela','athi river','machakos','kitui','wote','kikoko','konza','sultan hamud','emali','loitokitok','namanga','magadi','lake magadi'];
const hasArea = (r) => {
  const loc = (r.city + ' ' + r.address + ' ' + r.name).toLowerCase();
  return AREAS.some((a) => new RegExp('\\b' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(loc));
};
const isAgencyLike = (r) => /agency|management|serviced/i.test(r.category) || /agency|management|manages|homes|suites|apartments|residences|residence|hosts/i.test(r.name);

const A = rows.filter((r) => r.tier === 'A').sort((a, b) => a.lead_id.localeCompare(b.lead_id));
const B = rows.filter((r) => r.tier === 'B').sort((a, b) => a.lead_id.localeCompare(b.lead_id));

const batches = [];
const used = new Set();
const available = (pool) => pool.filter((r) => !used.has(r.lead_id));
const take = (pool, n) => {
  const picked = available(pool).slice(0, n);
  picked.forEach((r) => used.add(r.lead_id));
  return picked;
};

// Batch 1 — Opener 1: Tier A, "Airbnb" in name, area visible in row or name.
const b1Pool = A.filter((r) => /airbnb/i.test(r.name) && hasArea(r));
const b1Avail = available(b1Pool).length;
const b1 = take(b1Pool, 100);
batches.push({
  id: 'batch-01', opener: '1-Turnover', file: 'batch-01-opener-1-turnover',
  title: 'Batch 1 — Opener 1 (Turnover question)',
  why: 'Tier A operators with "Airbnb" in the listing name and an area visible in the row or the name. Opener 1 needs only [property], [area] and the Airbnb channel — all verified in the row, nothing else to look up.',
  fill: 'Fill [Name] with the business name (or the person\'s first name only if you know it), [property name] = name, [area] = city/address or the area in the name. "on Airbnb" is backed by the name.',
  rows: b1,
  spare: b1Avail - b1.length,
});

// Batch 2 — Opener 2: remaining Tier A that look like agencies / portfolios. Verify before sending.
const b2Pool = A.filter((r) => isAgencyLike(r));
const b2Avail = available(b2Pool).length;
const b2 = take(b2Pool, 100);
batches.push({
  id: 'batch-02', opener: '2-DoubleBooking', file: 'batch-02-opener-2-double-booking',
  title: 'Batch 2 — Opener 2 (Double booking) — verify first',
  why: 'Remaining Tier A whose name/category suggests more than one unit (homes, apartments, suites, agency, management, hosts). Opener 2 needs a real [number] of places and 2+ channels, which the sheet does not have — so open verified_url for 30 seconds before each send.',
  fill: 'Open verified_url: if the listing shows 2+ channels (Airbnb + Booking.com / own site) send Opener 2 and fill [number] + [area]. If it shows 3+ units on one channel use Opener 5. If neither is visible use Opener 1 (and drop "on Airbnb" unless confirmed). Never guess the number.',
  rows: b2,
  spare: b2Avail - b2.length,
});

// Batch 3 — Opener 3: Tier B property managers / letting agents / consultants / real-estate agencies.
const b3Pool = B.filter((r) => /property management|letting agents|property consultants|Real estate rental|Real estate agency|Real estate agent|Industrial real estate agency/i.test(r.category));
const b3Avail = available(b3Pool).length;
const b3 = take(b3Pool, 100);
batches.push({
  id: 'batch-03', opener: '3-OwnerStatement', file: 'batch-03-opener-3-owner-statement',
  title: 'Batch 3 — Opener 3 (Owner statement)',
  why: 'Tier B property management companies, letting agents, property consultants and real-estate agencies — the businesses that send owner statements. City is present on every row and the opener needs only the business name.',
  fill: 'Fill [Name] with the business name (or the person\'s first name if the listing gives it). No other lookup needed.',
  rows: b3,
  spare: b3Avail - b3.length,
});

// Batch 4 — Opener 7: Tier B channel partners (cleaners, laundry, linen, building maintenance).
const b4Pool = B.filter((r) => /cleaning|Linens|Laundry|building maintenance/i.test(r.category));
const b4Avail = available(b4Pool).length;
const b4 = take(b4Pool, 100);
batches.push({
  id: 'batch-04', opener: '7-ChannelPartner', file: 'batch-04-opener-7-channel-partner',
  title: 'Batch 4 — Opener 7 (Channel partner)',
  why: 'Tier B cleaners, laundry, linen suppliers and building-maintenance firms — the people already inside your ICP\'s daily turnover. They are referral partners, not HostSync customers. 65 exist in the list; this is all of them (not padded with furniture stores, whose wording needs a tweak).',
  fill: 'Fill [Name] with the business name (or owner\'s first name if known). For maintenance firms "chasing cleaners at 10am" still lands — they are in the same turnover.',
  rows: b4,
  spare: b4Avail - b4.length,
});

// Batch 5 — Opener 10: Tier B estate agents / realtors (harder audience; founder tone).
const b5Pool = B.filter((r) => /estate agents|realtors/i.test(r.category));
const b5Avail = available(b5Pool).length;
const b5 = take(b5Pool, 100);
batches.push({
  id: 'batch-05', opener: '10-FounderCard', file: 'batch-05-opener-10-founder-card',
  title: 'Batch 5 — Opener 10 (Founder Card)',
  why: 'Tier B estate agents and realtors — the hardest group to get on the phone. The Founder Card trades the pitch for an honest question, which sorts fit without pressure.',
  fill: 'Fill [Name], [Agency] and [area]. [number] units is NOT in the sheet — if the listing doesn\'t show a number, drop "manages [number] units in [area]" and write "Saw [Agency] in [area]". Keep the one question and the "not sure it\'s a fit" line.',
  rows: b5,
  spare: b5Avail - b5.length,
});

// Batch 6 — remaining Tier A after batches 1 and 2: Opener 1 variant / lookup first.
const b6 = A.filter((r) => !used.has(r.lead_id)).map((r) => {
  const area = hasArea(r);
  return { ...r, fill_note: area ? 'Area visible: use Opener 1 but drop "on Airbnb" unless verified; or Opener 4 if it just went live.' : 'No area in row: open verified_url, find the area, then Opener 1; if no area, skip the row.' };
});
batches.push({
  id: 'batch-06', opener: '1-Turnover / 4-NewListing (check first)', file: 'batch-06-tier-a-leftover',
  title: 'Batch 6 — Tier A leftover (Opener 1 variant, or Opener 4 if new)',
  why: 'Tier A holiday homes, cottages and B&Bs that are not obviously Airbnb-named or portfolio-like. 27 have an area in the row; 41 need the area looked up on verified_url first.',
  fill: 'See fill_note on each row.',
  rows: b6,
  spare: 0,
});

const cols = ['batch', 'opener', 'lead_id', 'tier', 'name', 'category', 'city', 'phone', 'wa_chat_link', 'website', 'address', 'tagline', 'source', 'verified_url', 'fill_note'];
const esc = (v) => (/[",\n\r]/.test(String(v ?? '')) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v ?? ''));
const rowOut = (b, r) => [b.id, b.opener, r.lead_id, r.tier, r.name, r.category, r.city, r.phone, r.wa_chat_link, r.website, r.address, r.tagline, r.source, r.verified_url, r.fill_note ?? b.fill];

const sheets = [];
for (const b of batches) {
  const out = [cols.join(',')];
  for (const r of b.rows) out.push(rowOut(b, r).map(esc).join(','));
  writeFileSync(new URL(b.file + '.csv', OUT), '\ufeff' + out.join('\n'), 'utf8');
  sheets.push({ name: b.id, title: b.title, rows: [cols, ...b.rows.map((r) => rowOut(b, r))] });
  console.log(`${b.id}: ${b.rows.length} rows -> ${b.file}.csv (spare ${b.spare})`);
}

// Leftover tiers summary (not in batch files yet)
const leftB = B.filter((r) => !used.has(r.lead_id));
const leftC = rows.filter((r) => r.tier === 'C');
const leftX = rows.filter((r) => r.tier === 'X');
console.log(`leftover: B ${leftB.length} (estate agents ${leftB.filter((r) => /estate agents|realtors/i.test(r.category)).length}, other ${leftB.filter((r) => !/estate agents|realtors/i.test(r.category)).length}) | C ${leftC.length} | X ${leftX.length}`);

// --- minimal multi-sheet XLSX writer ---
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
const widths = [10, 26, 8, 5, 38, 26, 18, 14, 26, 24, 28, 30, 16, 42, 48];
let sheetXml = '';
const wbSheets = [];
sheets.forEach((sh, si) => {
  let xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>';
  widths.forEach((w, i) => { xml += `<col min="${i + 1}" max="${i + 1}" width="${w}"/>`; });
  xml += '</cols><sheetData>';
  sh.rows.forEach((row, ri) => {
    xml += `<row r="${ri + 1}">`;
    row.forEach((v, ci) => {
      const ref = colName(ci) + (ri + 1);
      xml += `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${xmlEsc(v)}</t></is></c>`;
    });
    xml += '</row>';
  });
  xml += `</sheetData><autoFilter ref="A1:${colName(cols.length - 1)}${sh.rows.length}"/></worksheet>`;
  sheetXml += xml;
  const fname = `xl/worksheets/sheet${si + 1}.xml`;
  wbSheets.push({ name: sh.name, fname, xml });
});
const files = [
  { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + wbSheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('') + '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>' },
  { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
  { name: 'xl/workbook.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + wbSheets.map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') + '</sheets></workbook>' },
  { name: 'xl/_rels/workbook.xml.rels', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + wbSheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('') + `<Relationship Id="rId${wbSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
  { name: 'xl/styles.xml', data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' },
  ...wbSheets.map((s) => ({ name: s.fname, data: s.xml })),
];
writeFileSync(new URL('batches.xlsx', OUT), zip(files));
console.log('wrote batches/batches.xlsx with sheets:', wbSheets.map((s) => s.name).join(', '));

