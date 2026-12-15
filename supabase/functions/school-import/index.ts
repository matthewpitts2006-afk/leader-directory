// Edge Function: school-import
// Saves school website events into school_events, once a week.
//
// The school websites refuse requests from servers, so the pages are read in a normal
// browser on an admin's computer by a weekly Claude task (see tools/read-school-calendars.js).
// That script sends what it read here, with the token from school_import_secret. This
// function saves the readings in school_import_pages and turns them into school events.
// Each website event is saved with a source_key; the next run updates it if the school
// changed it and removes it if the school deleted it. Events people added by hand have
// no source_key and are never changed or removed.
//
// Deploy with "Verify JWT" turned OFF. New readings need the token; a call without one
// only re-applies the latest saved readings. A run is refused if one started in the last
// two minutes.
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
// How old a reading may be before it counts as missing.
const MAX_AGE_HOURS = 72;

// Awareness months and weeks, and calendar observances, are left out.
const SKIP = /(\bmonth|\bweek)\s*$|^(daylight saving|valentine|st\.? patrick|new year'?s eve|halloween|groundhog)/i;

// Sorts a website event into one of the app's types.
const DAY_OFF = /\b(no school|schools? closed|closed|holidays|holiday break|winter break|spring break|fall break|thanksgiving break|pd day|professional development day|teacher work ?day|staff planning|employees return|students? (out|off|do not report)|presidents?'?s? day|labor day|memorial day|thanksgiving|martin luther king|mlk|good friday|new year'?s day)\b/i;
function category(title: string, cal: string | null): string {
  if (/e-?learning/i.test(title)) return "E-Learning Day";
  if (/early (release|dismissal)|half day|1\/2 day/i.test(title)) return "Half Day / Early Release";
  // Long titles are usually spirit days ("...as we head into winter break!"), not days off.
  if (cal === "Holidays" || (DAY_OFF.test(title) && title.length <= 70)) return "No School";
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

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Use POST." }, 405);
  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // New readings from the weekly browser task.
  if (Array.isArray(body?.pages)) {
    const { data: secret } = await db.from("school_import_secret").select("token").eq("id", 1).maybeSingle();
    if (!secret || String(body.token || "") !== secret.token) return json({ error: "Not allowed." }, 403);
    const hosts = new Set(SOURCES.map((s) => s.host));
    const clean = (v: unknown, n: number) => (v == null ? null : String(v).slice(0, n));
    const rows = body.pages.filter((p: any) => hosts.has(p?.host) && /^\d{4}-\d{2}$/.test(p?.month)).slice(0, 200).map((p: any) => ({
      host: p.host, month: p.month, ok: p.ok === true, error: clean(p.error, 300), read_at: new Date().toISOString(),
      events: (Array.isArray(p.events) ? p.events : []).slice(0, 500).map((e: any) => ({
        occ: clean(e.occ, 20), date: clean(e.date, 10), title: clean(e.title, 300), start: clean(e.start, 5), location: clean(e.location, 300), cal: clean(e.cal, 100),
      })).filter((e: Found) => e.occ && /^\d{4}-\d{2}-\d{2}$/.test(e.date) && e.title),
    }));
    const { error } = await db.from("school_import_pages").upsert(rows, { onConflict: "host,month" });
    if (error) return json({ error: error.message }, 500);
  }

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

  // Use the latest reading of every school calendar page. The same event can show on
  // several school pages, and a several-day event shows once per day: merge both, by
  // district and title, into runs of days in a row.
  const problems: string[] = [];
  type Hit = { date: string; start: string | null; location: string | null; cal: string | null; schools: Set<string>; link: string };
  const byTitle = new Map<string, { group: string; title: string; hits: Map<string, Hit> }>();
  const { data: pages, error: pErr } = await db.from("school_import_pages").select("*");
  if (pErr) return json({ error: pErr.message }, 500);
  for (const src of SOURCES) for (const [y, m] of months) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    const page = (pages || []).find((p) => p.host === src.host && p.month === month);
    if (!page) { problems.push(`${src.host} ${month}: not read yet`); continue; }
    if (!page.ok) { problems.push(`${src.host} ${month}: ${page.error || "could not be read"}`); continue; }
    if (Date.now() - new Date(page.read_at).getTime() > MAX_AGE_HOURS * 3600e3) { problems.push(`${src.host} ${month}: last read ${String(page.read_at).slice(0, 10)}`); continue; }
    for (const f of (page.events || []) as Found[]) {
      if (SKIP.test(f.title)) continue;
      if (src.daysOffOnly && category(f.title, f.cal) === "School Calendar") continue;
      const tkey = `${src.group}:${norm(f.title)}`;
      const t = byTitle.get(tkey) || { group: src.group, title: f.title, hits: new Map() };
      const hit = t.hits.get(f.date) || { date: f.date, start: f.start, location: f.location, cal: f.cal, schools: new Set(), link: src.link };
      src.schools.forEach((s) => hit.schools.add(s));
      if (src.schools.length === 1) hit.link = src.link;
      t.hits.set(f.date, hit);
      byTitle.set(tkey, t);
    }
  }
  const nextDay = (iso: string) => new Date(Date.parse(`${iso}T12:00:00Z`) + 864e5).toISOString().slice(0, 10);
  const merged: { key: string; dates: string[]; title: string; start: string | null; location: string | null; cal: string | null; schools: Set<string>; link: string }[] = [];
  for (const t of byTitle.values()) {
    const hits = [...t.hits.values()].sort((a, b) => a.date.localeCompare(b.date));
    for (const h of hits) {
      const last = merged.at(-1);
      // Days in a row (a timed event on each day stays separate).
      if (last && last.title === t.title && last.key.startsWith(`${t.group}:`) && !h.start && !last.start &&
          nextDay(last.dates.at(-1)!) === h.date && [...h.schools].join() === [...last.schools].join()) {
        last.dates.push(h.date);
      } else {
        merged.push({ key: `${t.group}:${norm(t.title).replace(/ /g, "-").slice(0, 80)}:${h.date}${h.start ? `T${h.start}` : ""}`, dates: [h.date], title: t.title, start: h.start, location: h.location, cal: h.cal, schools: h.schools, link: h.link });
      }
    }
  }

  // Events people already added by hand win: skip a school when a hand-added event on the
  // same day has the same title, or both are days off.
  const { data: existing, error: exErr } = await db.from("school_events").select("*").lte("date", windowEnd).gte("end_date", windowStart);
  if (exErr) return json({ error: exErr.message }, 500);
  const byHand = (existing || []).filter((e) => !e.source_key);
  const imported = new Map((existing || []).filter((e) => e.source_key).map((e) => [e.source_key, e]));

  const rows = [];
  for (const it of merged) {
    const dates = it.dates;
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
    // Remove imported events the schools took down, but only when every page was read
    // this week, so a website that was down doesn't wipe its events.
    if (!problems.length) {
      const keep = new Set(rows.map((r) => r.source_key));
      const gone = [...imported.values()].filter((e) => !keep.has(e.source_key) && (e.end_date || e.date) >= windowStart).map((e) => e.id);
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
