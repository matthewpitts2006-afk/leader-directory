// Reads the school website calendars in the Claude app's built-in browser.
// Used by the weekly "School calendar import" Claude task. The task first reads the import
// token from the database (select token from public.school_import_secret) and sets
// globalThis.IMPORT_TOKEN = '<token>' in browser_repl. Then it runs this whole file, again
// and again until it prints DONE (each run stops after ~35 seconds and the next carries on).
// The last run sends the readings to the school-import function, which saves the events.
// Keep SOURCES in step with supabase/functions/school-import/index.ts.
const SOURCES = [
  ['chs.tuscaloosacityschools.com', 42871, 3210], ['nhs.tuscaloosacityschools.com', 36347, 3541],
  ['nms.tuscaloosacityschools.com', 37964, 3650], ['westlawn.tuscaloosacityschools.com', 37197, 5018],
  ['duncanville.tcss.net', 112268, 5721], ['echols.tcss.net', 112286, 5843], ['hillcresthigh.tcss.net', 112306, 6367],
  ['hcms.tcss.net', 112324, 6351], ['tchs.tcss.net', 112438, 7663], ['www.tcss.net', 110071, 8297],
];
const MONTHS_AHEAD = 3;
const FUNCTION_URL = 'https://dadheigbxeexvnldrpvo.supabase.co/functions/v1/school-import';
if (!globalThis.IMPORT_TOKEN) throw new Error('Set globalThis.IMPORT_TOKEN first.');

// Reads one month of a Finalsite calendar grid. Works for both districts' page layouts.
globalThis.parseSchoolMonth = (html, year, month) => {
  const decode = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&#x27;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&ndash;|&mdash;/g, '-').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/\s+/g, ' ').trim();
  const NAMES = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
  const out = [];
  for (const box of html.split(/<div class="fsCalendarDaybox/).slice(1)) {
    if (/^[^>]*fsCalendarOutOfRange/.test(box)) continue;
    let y, m, d;
    const dm = box.match(/data-day="(\d+)"\s+data-year="(\d+)"\s+data-month="(\d+)"/);
    if (dm) { d = +dm[1]; y = +dm[2]; m = +dm[3] + 1; } else {
      const t = box.match(/class="fsCalendarDate"[^>]*>([\s\S]*?)<\/div>/);
      const mt = t && decode(t[1]).toLowerCase().match(/([a-z]+) (\d+)$/);
      if (!mt) continue;
      m = NAMES.indexOf(mt[1]) + 1; d = +mt[2];
      y = year + (m < month - 6 ? 1 : m > month + 6 ? -1 : 0);
    }
    if (m !== month || y !== year) continue;
    const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    for (const p of box.split(/(?=<(?:a|button)[^>]*class="[^"]*fsCalendarEventLink)/).slice(1)) {
      const a = p.match(/^<(?:a|button)([^>]*)>([\s\S]*?)<\/(?:a|button)>/);
      if (!a || /fsReadMoreLink/.test(a[1])) continue;
      const occ = (a[1].match(/data-occur-id="(\d+)"/) || [])[1];
      const title = decode((a[1].match(/title="([^"]*)"/) || [])[1] ?? a[2]);
      if (!occ || !title) continue;
      const rest = p.slice(a[0].length, a[0].length + 3000);
      const st = rest.match(/<time[^>]*datetime="([^"]+)"[^>]*class="fsStartTime"|<time[^>]*class="fsStartTime"[^>]*datetime="([^"]+)"/);
      const loc = rest.match(/class="fsLocation"[^>]*>([\s\S]*?)<\/div>/);
      const cal = rest.match(/id="calendar-\d+-event-\d+-cal-\d+"[^>]*>([\s\S]*?)<\/span>/);
      out.push({ occ, date, title, start: st ? (st[1] || st[2]).slice(11, 16) : null, location: loc ? decode(loc[1]) || null : null, cal: cal ? decode(cal[1]) : null });
    }
  }
  return out;
};

globalThis.SCHOOL_READ ||= {};
globalThis.schoolTab ||= await browser.tabs.create('about:blank');
const began = Date.now();
const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Chicago' }));
const months = [];
for (let i = 0; i <= MONTHS_AHEAD; i++) { const d = new Date(now.getFullYear(), now.getMonth() + i, 1); months.push([d.getFullYear(), d.getMonth() + 1]); }
const jobs = SOURCES.flatMap(([host, el, pid]) => months.map(([y, m]) => ({ host, el, pid, y, m, key: `${host}|${y}-${String(m).padStart(2, '0')}` })));
for (const j of jobs) {
  if (SCHOOL_READ[j.key]) continue;
  if (Date.now() - began > 35000) break;
  const month = `${j.y}-${String(j.m).padStart(2, '0')}`;
  try {
    const res = await schoolTab.page.goto(`https://${j.host}/fs/elements/${j.el}?cal_date=${month}-15&is_draft=false&is_load_more=true&page_id=${j.pid}&parent_id=${j.el}`);
    if (res && !res.ok()) throw new Error(`HTTP ${res.status()}`);
    const html = await schoolTab.page.evaluate(() => document.body.innerHTML);
    if (!/fsCalendarDaybox/.test(html)) throw new Error('the page no longer looks like a calendar');
    SCHOOL_READ[j.key] = { host: j.host, month, ok: true, error: null, events: parseSchoolMonth(html, j.y, j.m) };
  } catch (e) {
    SCHOOL_READ[j.key] = { host: j.host, month, ok: false, error: String(e.message || e).slice(0, 200), events: [] };
  }
}
const done = jobs.filter((j) => SCHOOL_READ[j.key]).length;
if (done < jobs.length) {
  console.log(`MORE: read ${done} of ${jobs.length} pages. Run this script again.`);
} else {
  const pages = jobs.map((j) => SCHOOL_READ[j.key]);
  const failed = pages.filter((r) => !r.ok).map((r) => `${r.host} ${r.month}: ${r.error}`);
  console.log(`Read ${pages.length} pages, ${pages.reduce((n, r) => n + r.events.length, 0)} events, ${failed.length} failed${failed.length ? `\n${failed.join('\n')}` : ''}`);
  // Send from the function's own address, so the browser allows the request.
  await schoolTab.page.goto(FUNCTION_URL);
  const result = await schoolTab.page.evaluate(async ([url, token, pages]) => {
    const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token, pages }) });
    return `${res.status} ${await res.text()}`;
  }, [FUNCTION_URL, globalThis.IMPORT_TOKEN, pages]);
  console.log(`DONE: ${result.slice(0, 1500)}`);
  try { await schoolTab.close(); } catch {}
  delete globalThis.schoolTab;
  globalThis.SCHOOL_READ = {};
}
