// Edge Function: school-import
// Copies events from the public school website calendars into school_events, once a
// week (see cron.sql) or when an admin presses "Import now" under More.
//
// Both districts run Finalsite websites. Their calendar subscription files come back
// empty, so this reads the calendar pages themselves, one month at a time, for this
// month and the next three. Each website event is saved with a source_key; the next run
// updates it if the school changed it and removes it if the school deleted it. Events
// people added by hand have no source_key and are never changed or removed.
//
// Deploy with "Verify JWT" turned OFF so the weekly job can call it. Anyone calling it
// can only make it re-read the public school websites; a run is refused if one started
// in the last two minutes.
import { createClient } from "npm:@supabase/supabase-js@2";

type Source = { host: string; element: number; page: number; schools: string[]; group: string; link: string; daysOffOnly?: boolean };
const CITY = ".tuscaloosacityschools.com";
const COUNTY_SCHOOLS = ["Duncanville Middle", "Echols Middle", "Hillcrest Middle", "Hillcrest High", "Tuscaloosa County High"];
const SOURCES: Source[] = [
  // City schools: each school's calendar page shows the school's events and the district's.
  { host: "chs" + CITY, element: 42871, page: 3210, schools: ["Central High"], group: "city", link: "https://chs.tuscaloosacityschools.com/calendar" },
  { host: "nhs" + CITY, element: 36347, page: 3541, schools: ["Northridge High"], group: "city", link: "https://nhs.tuscaloosacityschools.com/calendar111111" },
  { host: "nms" + CITY, element: 37964, page: 3650, schools: ["Northridge Middle"], group: "city", link: "https://nms.tuscaloosacityschools.com/calendar8" },
  { host: "westlawn" + CITY, element: 37197, page: 5018, schools: ["Westlawn Middle"], group: "city", link: "https://westlawn.tuscaloosacityschools.com/calendaraa" },
  // County schools: each school's own calendar.
  { host: "duncanville.tcss.net", element: 112268, page: 5721, schools: ["Duncanville Middle"], group: "county", link: "https://duncanville.tcss.net/calendars" },
  { host: "echols.tcss.net", element: 112286, page: 5843, schools: ["Echols Middle"], group: "county", link: "https://echols.tcss.net/calendars" },
  { host: "hillcresthigh.tcss.net", element: 112306, page: 6367, schools: ["Hillcrest High"], group: "county", link: "https://hillcresthigh.tcss.net/calendars" },
  { host: "hcms.tcss.net", element: 112324, page: 6351, schools: ["Hillcrest Middle"], group: "county", link: "https://hcms.tcss.net/calendars" },
  { host: "tchs.tcss.net", element: 112438, page: 7663, schools: ["Tuscaloosa County High"], group: "county", link: "https://tchs.tcss.net/calendars" },
  // County district calendar: only holidays and days students are out, for every county school.
  { host: "www.tcss.net", element: 110071, page: 8297, schools: COUNTY_SCHOOLS, group: "county", link: "https://www.tcss.net/calendars", daysOffOnly: true },
];
const MONTHS_AHEAD = 3;

type Found = { occ: string; date: string; title: string; start: string | null; location: string | null; cal: string | null };

const MONTH_NAMES = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const decode = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#39;|&#x27;|&apos;|&rsquo;|&lsquo;/g, "'")
  .replace(/&quot;|&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ")
  .replace(/&ndash;|&mdash;/g, "-").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/\s+/g, " ").trim();

// Reads one month of a Finalsite calendar grid. Works for both districts' page layouts.
export function parseMonth(html: string, year: number, month: number): Found[] {
  const out: Found[] = [];
  for (const box of html.split(/<div class="fsCalendarDaybox/).slice(1)) {
    if (/^[^>]*fsCalendarOutOfRange/.test(box)) continue;
    let y: number, m: number, d: number;
    const dm = box.match(/data-day="(\d+)"\s+data-year="(\d+)"\s+data-month="(\d+)"/);
    if (dm) { d = +dm[1]; y = +dm[2]; m = +dm[3] + 1; } else {
      const t = box.match(/class="fsCalendarDate"[^>]*>([\s\S]*?)<\/div>/);
      const mt = t && decode(t[1]).toLowerCase().match(/([a-z]+) (\d+)$/);
      if (!mt) continue;
      m = MONTH_NAMES.indexOf(mt[1]) + 1; d = +mt[2];
      y = year + (m < month - 6 ? 1 : m > month + 6 ? -1 : 0);
    }
    if (m !== month || y !== year) continue;
    const date = `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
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
}

// Sorts a website event into one of the app's types.
const DAY_OFF = /\b(no school|schools? closed|closed|holidays|holiday break|winter break|spring break|fall break|thanksgiving break|pd day|professional development day|teacher work ?day|staff planning|students? (out|off|do not report))\b/i;
function category(title: string, cal: string | null): string {
  if (/e-?learning/i.test(title)) return "E-Learning Day";
  if (/early (release|dismissal)|half day|1\/2 day/i.test(title)) return "Half Day / Early Release";
  if (DAY_OFF.test(title) || cal === "Holidays") return "No School";
  if (/basketball/i.test(title)) return "Basketball";
  return "School Calendar";
}
const clock12 = (hhmm: string | null) => {
  if (!hhmm) return null;
  const [h, m] = hhmm.split(":").map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
};
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function fetchMonth(src: Source, year: number, month: number): Promise<Found[]> {
  const cal = `${year}-${String(month).padStart(2, "0")}-15`;
  const url = `https://${src.host}/fs/elements/${src.element}?cal_date=${cal}&is_draft=false&is_load_more=true&page_id=${src.page}&parent_id=${src.element}`;
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; LeaderDirectoryCalendarImport/1.0)", "Accept": "text/html" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${src.host} ${cal}: HTTP ${res.status}`);
  const html = await res.text();
  if (!/fsCalendarDaybox/.test(html)) throw new Error(`${src.host} ${cal}: the page no longer looks like a calendar`);
  return parseMonth(html, year, month);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  if (!dry) {
    const { data: last } = await db.from("import_runs").select("started_at").order("started_at", { ascending: false }).limit(1).maybeSingle();
    if (last && Date.now() - new Date(last.started_at).getTime() < 120000) return json({ error: "An import just ran. Try again in a couple of minutes." }, 429);
  }
  const { data: run } = dry ? { data: null } : await db.from("import_runs").insert({}).select("id").single();

  // This month and the next few, in Central time.
  const now = new Date(new Date().toLocaleString("en-US", { timeZone: "America/Chicago" }));
  const months: [number, number][] = [];
  for (let i = 0; i <= MONTHS_AHEAD; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    months.push([d.getFullYear(), d.getMonth() + 1]);
  }
  const windowStart = `${months[0][0]}-${String(months[0][1]).padStart(2, "0")}-01`;
  const lastM = months.at(-1)!;
  const windowEnd = new Date(Date.UTC(lastM[0], lastM[1], 0)).toISOString().slice(0, 10);

  // Read every school calendar one page at a time, with a pause between pages, so the
  // import is light on the school websites. One event can show on several school pages;
  // merge them.
  const problems: string[] = [];
  const merged = new Map<string, { key: string; dates: Set<string>; title: string; start: string | null; location: string | null; cal: string | null; schools: Set<string>; link: string }>();
  for (const src of SOURCES) for (const [y, m] of months) {
    await new Promise((r) => setTimeout(r, 1500));
    let found: Found[];
    try { found = await fetchMonth(src, y, m); } catch (e) { problems.push(String((e as Error).message || e)); continue; }
    for (const f of found) {
      if (src.daysOffOnly && category(f.title, f.cal) === "School Calendar") continue;
      const key = `${src.group}:${f.occ}`;
      const cur = merged.get(key) || { key, dates: new Set(), title: f.title, start: f.start, location: f.location, cal: f.cal, schools: new Set(), link: src.link };
      cur.dates.add(f.date);
      src.schools.forEach((s) => cur.schools.add(s));
      if (src.schools.length === 1) cur.link = src.link;
      merged.set(key, cur);
    }
  }

  // Events people already added by hand win: skip a school when a hand-added event on the
  // same day has the same title, or both are days off.
  const { data: existing, error: exErr } = await db.from("school_events").select("*").lte("date", windowEnd).gte("end_date", windowStart);
  if (exErr) return json({ error: exErr.message }, 500);
  const byHand = (existing || []).filter((e) => !e.source_key);
  const imported = new Map((existing || []).filter((e) => e.source_key).map((e) => [e.source_key, e]));

  const rows = [];
  for (const it of merged.values()) {
    const dates = [...it.dates].sort();
    const cat = category(it.title, it.cal);
    const schools = [...it.schools].filter((s) => !byHand.some((h) =>
      String(h.schools || "").split("|").map((x: string) => x.trim()).includes(s) &&
      h.date <= dates.at(-1)! && (h.end_date || h.date) >= dates[0] &&
      (norm(h.title) === norm(it.title) || (cat === "No School" && h.category === "No School"))));
    if (!schools.length) continue;
    const district = it.key.startsWith("city:") ? "City" : "County";
    rows.push({
      source_key: it.key, date: dates[0], end_date: dates.at(-1)!, title: it.title, category: cat,
      schools: schools.join("|"), district, time: clock12(it.start), location: it.location,
      note: "Imported from the school website. Changes made here are replaced by the next weekly import.",
      source: it.link,
    });
  }

  let added = 0, updated = 0, removed = 0;
  const FIELDS = ["date", "end_date", "title", "category", "schools", "district", "time", "location", "note", "source"] as const;
  const stamp = new Date().toISOString();
  if (!dry) {
    for (const r of rows) {
      const old = imported.get(r.source_key);
      if (!old) {
        const { error } = await db.from("school_events").insert({ ...r, imported_at: stamp, created_by: null });
        if (error) problems.push(`Saving "${r.title}": ${error.message}`); else added++;
      } else if (FIELDS.some((f) => (old[f] ?? null) !== (r[f] ?? null))) {
        const { error } = await db.from("school_events").update({ ...r, imported_at: stamp }).eq("id", old.id);
        if (error) problems.push(`Updating "${r.title}": ${error.message}`); else updated++;
      }
    }
    // Remove imported events the schools took down, but only when every page was read,
    // so a website that is down for the day doesn't wipe its events.
    if (!problems.length) {
      const keep = new Set(rows.map((r) => r.source_key));
      const gone = [...imported.values()].filter((e) => !keep.has(e.source_key) && e.date >= windowStart).map((e) => e.id);
      if (gone.length) {
        const { error } = await db.from("school_events").delete().in("id", gone);
        if (error) problems.push(`Removing old events: ${error.message}`); else removed = gone.length;
      }
    }
    await db.from("import_runs").update({
      finished_at: new Date().toISOString(), ok: !problems.length, added, updated, removed, found: rows.length,
      problems: problems.length ? problems.slice(0, 20).join("\n") : null,
    }).eq("id", run!.id);
  }
  return json({ ok: !problems.length, found: rows.length, added, updated, removed, problems, window: [windowStart, windowEnd], ...(dry ? { rows } : {}) });
});
