// Edge Function: calendar-feed
// A leader's personal calendar subscription (an .ics feed) for iPhone, Google
// Calendar or Outlook. The phone's calendar app fetches this address every few
// hours with the leader's private token, so it works without signing in.
//
// What a feed holds: school events at the leader's own schools (all schools when
// they have no single school), plus scheduled events at those schools, at their
// own group, or that they are assigned to. Canceled events are left out. The feed
// stops working when the account is removed or the leader makes a new link.
//
// Deploy with "Verify JWT" turned OFF; the token in the address is the check.
import { createClient } from "npm:@supabase/supabase-js@2";

const HIGH = ["Central High", "Northridge High", "Hillcrest High", "Tuscaloosa County High"];
const SCHOOLS = ["Westlawn Middle", "Northridge Middle", "Duncanville Middle", "Echols Middle", "Hillcrest Middle", ...HIGH];

const text = (s: unknown) => String(s ?? "").replace(/\\/g, "\\\\").replace(/([;,])/g, "\\$1").replace(/\r?\n/g, "\\n");
const fold = (line: string) => (line.match(/.{1,73}/gu) || [""]).join("\r\n ");
const compact = (iso: string) => iso.replaceAll("-", "");
const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
// "6:00 PM", "18:00" -> minutes after midnight, or null.
function parseTime(t: unknown): number | null {
  const m = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(String(t ?? ""));
  if (!m) return null;
  let h = Number(m[1]);
  const ap = (m[3] || "").toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  return h * 60 + Number(m[2]);
}
const clock = (mins: number) => `${String(Math.floor(mins / 60)).padStart(2, "0")}${String(mins % 60).padStart(2, "0")}00`;

type Item = { uid: string; date: string; end: string; start: number | null; minutes: number; title: string; location?: string; description?: string };

function vevent(it: Item, stamp: string): string[] {
  const allDay = it.start == null;
  const endMins = allDay ? 0 : Math.min(it.start! + it.minutes, 23 * 60 + 59);
  return [
    "BEGIN:VEVENT",
    `UID:${it.uid}@leader-directory`,
    `DTSTAMP:${stamp}`,
    allDay ? `DTSTART;VALUE=DATE:${compact(it.date)}` : `DTSTART;TZID=America/Chicago:${compact(it.date)}T${clock(it.start!)}`,
    allDay ? `DTEND;VALUE=DATE:${compact(addDays(it.end, 1))}` : `DTEND;TZID=America/Chicago:${compact(it.date)}T${clock(endMins)}`,
    `SUMMARY:${text(it.title)}`,
    it.location ? `LOCATION:${text(it.location)}` : "",
    it.description ? `DESCRIPTION:${text(it.description)}` : "",
    "END:VEVENT",
  ];
}

Deno.serve(async (req) => {
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Use GET.", { status: 405 });
  const token = new URL(req.url).searchParams.get("token") || "";
  if (!/^[0-9a-f-]{36}$/i.test(token)) return new Response("This calendar link is not valid.", { status: 404 });
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: feed } = await db.from("calendar_feeds").select("email").eq("token", token).maybeSingle();
  const email = String(feed?.email || "").toLowerCase();
  const { data: allowed } = email ? await db.from("allowed_emails").select("email").ilike("email", email).maybeSingle() : { data: null };
  if (!allowed) return new Response("This calendar link is no longer active. Make a new one in the Leader Directory under More.", { status: 404 });

  const since = addDays(new Date().toISOString().slice(0, 10), -30);
  const [{ data: leaders }, { data: events }, { data: visits }] = await Promise.all([
    db.from("leaders").select("id, name, email, assignment"),
    db.from("school_events").select("*").gte("end_date", since),
    db.from("visits").select("*").gte("date", since),
  ]);
  const me = (leaders || []).find((l) => String(l.email || "").toLowerCase() === email);
  const mine = !me ? [] : SCHOOLS.includes(me.assignment) ? [me.assignment] : me.assignment === "High School Team" ? HIGH : [];
  const inMine = (schools: string[]) => !mine.length || schools.some((s) => mine.includes(s));
  const nameOf = new Map((leaders || []).map((l) => [l.id, l.name]));

  const items: Item[] = [];
  for (const e of events || []) {
    const schools = String(e.schools || "").split("|").map((s: string) => s.trim()).filter(Boolean);
    if (!inMine(schools)) continue;
    items.push({
      uid: `event-${e.id}`, date: e.date, end: e.end_date || e.date, start: parseTime(e.time), minutes: 120,
      title: e.title, location: e.location || "",
      description: [e.category, schools.join(", "), e.note, e.source].filter(Boolean).join("\n"),
    });
  }
  for (const v of visits || []) {
    if (v.status === "canceled") continue;
    const assigned = me && (v.leader_ids || []).includes(me.id);
    if (!assigned && !(me && v.school === me.assignment) && !inMine([v.school])) continue;
    const start = parseTime(v.time);
    const end = parseTime(v.end_time);
    const who = (v.leader_ids || []).map((id: string) => nameOf.get(id)).filter(Boolean);
    items.push({
      uid: `visit-${v.id}`, date: v.date, end: v.date, start, minutes: start != null && end != null && end > start ? end - start : 60,
      title: `${v.type === "Other" && v.custom_name ? v.custom_name : v.type} · ${v.school}`, location: v.school,
      description: [who.length ? `Leaders: ${who.join(", ")}` : "No leaders assigned yet", v.notes].filter(Boolean).join("\n"),
    });
  }

  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const lines = [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Leader Directory//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:Leader Directory", "X-WR-TIMEZONE:America/Chicago", "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H",
    "BEGIN:VTIMEZONE", "TZID:America/Chicago",
    "BEGIN:DAYLIGHT", "TZOFFSETFROM:-0600", "TZOFFSETTO:-0500", "TZNAME:CDT", "DTSTART:19700308T020000", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=2SU", "END:DAYLIGHT",
    "BEGIN:STANDARD", "TZOFFSETFROM:-0500", "TZOFFSETTO:-0600", "TZNAME:CST", "DTSTART:19701101T020000", "RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU", "END:STANDARD",
    "END:VTIMEZONE",
    ...items.flatMap((it) => vevent(it, stamp)),
    "END:VCALENDAR",
  ];
  const body = lines.filter(Boolean).map(fold).join("\r\n") + "\r\n";
  return new Response(req.method === "HEAD" ? null : body, {
    headers: { "Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=900" },
  });
});
