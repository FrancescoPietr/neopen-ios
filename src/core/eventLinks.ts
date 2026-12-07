// The links of a calendar event: the call to join (Google Meet, Zoom, Teams, …) and the place to open in the maps.
// The iPhone calendar has no field for the call: Google, Outlook & co. put it in the URL, in the place or in the notes.

/** Hosts of video calls: a link to one of these, wherever it is in the event, is "the call". */
const CALL_HOSTS = [
  "meet.google.com",
  "zoom.us",
  "zoomgov.com",
  "teams.microsoft.com",
  "teams.live.com",
  "webex.com",
  "whereby.com",
  "gotomeeting.com",
  "meet.goto.com",
  "app.gotomeeting.com",
  "facetime.apple.com",
  "meet.jit.si",
  "chime.aws",
  "bluejeans.com",
  "discord.gg",
  "discord.com",
  "join.skype.com",
  "skype.com",
  "around.co",
  "livestorm.co",
  "meet.lync.com",
];

/** Words that are a call, not a place ("Google Meet", "Microsoft Teams Meeting", "Zoom"): not opened in the maps. */
const CALL_WORDS = /^(?:google\s*meet|meet|zoom(?:\s*meeting)?|microsoft\s*teams(?:\s*meeting)?|teams(?:\s*meeting)?|webex|facetime|skype|online|videochiamata|video\s*call|chiamata|call|virtuale|virtual)$/i;

const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'`]+|\b(?:meet\.google\.com|[\w-]+\.zoom\.us|zoom\.us|teams\.microsoft\.com|teams\.live\.com|facetime\.apple\.com)\/[^\s<>"'`]+/gi;

/** The links written in a text, cleaned of the punctuation around them ("(https://…)." → "https://…"). */
export function linksIn(text: string | null | undefined): string[] {
  if (!text) return [];
  const out: string[] = [];
  for (const m of text.matchAll(URL_RE)) {
    let u = m[0].replace(/[).,;:!?\]}>»”’]+$/, "");
    // a closing bracket that belongs to the link (wikipedia-like) stays
    if (/\([^)]*$/.test(u) && m[0].charAt(u.length) === ")") u += ")";
    if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
    if (!out.includes(u)) out.push(u);
  }
  return out;
}

function host(u: string): string {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return "";
  }
}

/** Is it the link of a video call? */
export function isCallLink(u: string): boolean {
  const h = host(u);
  return !!h && CALL_HOSTS.some((c) => h === c || h.endsWith(`.${c}`));
}

export interface EventLinks {
  /** The call to join (or, without one, the link of the event itself), null if none. */
  join: string | null;
  /** True when `join` is a video call (button "Partecipa"); false for another link (button "Apri il link"). */
  isCall: boolean;
  /** The place to open in the maps (an address, not a link and not "Google Meet"), null if none. */
  place: string | null;
  /** The other links of the event (notes), without the one above. */
  others: string[];
}

/**
 * Where the call is: first a video call link in the URL of the event, then in the place, then in the notes; without a
 * call, the URL of the event or a link written as the place. The notes can hold many links (documents, …): only a call
 * is taken from there, the rest stays among the "others".
 */
export function eventLinks(e: { url?: string | null; location?: string | null; notes?: string | null }): EventLinks {
  const fromUrl = linksIn(e.url ?? "");
  if (e.url && !fromUrl.length && /^[a-z][\w+.-]*:\/\//i.test(e.url.trim())) fromUrl.push(e.url.trim());
  const fromPlace = linksIn(e.location);
  const fromNotes = linksIn(e.notes);
  const all = [...fromUrl, ...fromPlace, ...fromNotes].filter((u, i, a) => a.indexOf(u) === i);
  const call = all.find(isCallLink) ?? null;
  const join = call ?? fromUrl[0] ?? fromPlace[0] ?? null;

  // the place: what is written as the place, without its links and without the name of a call service
  let place = (e.location ?? "").replace(URL_RE, " ").replace(/\s+/g, " ").trim();
  place = place.replace(/^[\s,;:–—-]+|[\s,;:–—-]+$/g, "");
  if (!place || CALL_WORDS.test(place) || !/[\p{L}\d]/u.test(place)) place = "";

  return { join, isCall: !!call, place: place || null, others: all.filter((u) => u !== join) };
}

/** Short name of a link for a button: "meet.google.com" → "Google Meet". */
export function linkLabel(u: string): string {
  const h = host(u).replace(/^www\./, "");
  if (h === "meet.google.com") return "Google Meet";
  if (h.endsWith("zoom.us") || h.endsWith("zoomgov.com")) return "Zoom";
  if (h.startsWith("teams.")) return "Microsoft Teams";
  if (h.endsWith("webex.com")) return "Webex";
  if (h === "facetime.apple.com") return "FaceTime";
  if (h.endsWith("whereby.com")) return "Whereby";
  if (h === "meet.jit.si") return "Jitsi";
  if (h.includes("discord")) return "Discord";
  if (h.includes("skype")) return "Skype";
  return h || u;
}
