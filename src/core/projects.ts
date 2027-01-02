// Progetti: tutte le note di uno stesso soggetto (un film, un caso, una tesi…) raccolte in un unico documento
// ordinato, senza riassumere niente. Fase 1: il progetto lo riconosce un tag; sezioni e schede sono i titoli che
// scrivi tu (## Personaggi, ### Mario). Sezioni e schede con lo stesso nome, in note diverse e a mesi di distanza,
// si uniscono: la scheda di Mario è una sola, con tutto quello che hai scritto su di lui in ordine di scrittura.
// Codice puro (niente React Native): si prova con `npm test`.

/** Un progetto come lo definisci tu: nome, tag che lo riconoscono, e l'ordine che hai scelto a mano. */
export interface ProjectDef {
  id: string;
  name: string;
  /** Senza «#», minuscoli. Vale anche un tag annidato: «titanic/personaggi» (e la seconda parte dice la sezione). */
  tags: string[];
  created: number;
  /** Ordine scelto a mano (chiavi): sezioni, schede per sezione, frammenti per scheda. Il resto segue in ordine di scrittura. */
  order?: {
    sections?: string[];
    cards?: Record<string, string[]>;
    fragments?: Record<string, string[]>;
  };
}

export interface NoteFile {
  path: string;
  text: string;
  mtime: number;
}

/** Dove sta sulla carta una riga trascritta (da `lineRows` del plugin, unità Ncode). */
export interface RowRef {
  text: string;
  y: number;
  y0?: number;
  y1?: number;
  x0: number;
  x1: number;
  at?: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Un pezzo di nota (un paragrafo), parola per parola. */
export interface Fragment {
  /** Stabile finché il testo e la nota non cambiano (serve all'ordine scelto a mano). */
  id: string;
  path: string;
  /** Il testo così com'è nella nota (righe Markdown), senza i segni interni dell'app. */
  text: string;
  /** Quando l'hai scritto (ms): dalla carta se si sa, altrimenti la data della nota. */
  at: number;
  /** Vero se la data viene dalla carta (riga trascritta), falso se è quella della nota. */
  exact: boolean;
  /** Le pagine di carta da cui viene, con il riquadro delle righe (per mostrarlo scritto a mano). */
  pages: { pid: string; box: Box }[];
  /** «disegno» per un blocco di disegno della penna. */
  kind: "testo" | "disegno";
}

export interface Card {
  key: string;
  title: string;
  fragments: Fragment[];
}

export interface Section {
  key: string;
  title: string;
  /** Frammenti della sezione fuori da qualunque scheda. */
  loose: Fragment[];
  cards: Card[];
}

export interface ProjectDoc {
  project: ProjectDef;
  /** Tag scritti in modo simile a quelli del progetto (es. «contenti» per «contenuti», letto così dalla carta), compresi. */
  variants: string[];
  sections: Section[];
  notes: string[];
  fragments: number;
  first: number;
  last: number;
}

/** La sezione dei frammenti scritti senza nessun titolo sopra. */
export const NO_SECTION = "__appunti";
export const NO_SECTION_TITLE = "Appunti";

// ---------------------------------------------------------------- testo

const strip = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** «Personaggi:», «personaggio», «PERSONAGGI» → la stessa chiave (singolare e plurale insieme). */
export function keyOf(title: string): string {
  return strip(title)
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) =>
      w.length > 3 ? w.replace(/[aeiou]+$/, "").replace(/h$/, "") : w,
    )
    .join(" ");
}

const cleanTitle = (t: string) =>
  t
    .replace(/<!--.*?-->/g, "")
    .replace(/[:：]\s*$/, "")
    .replace(/\s+/g, " ")
    .trim();

/** I tag di una nota: quelli del frontmatter e quelli scritti nel testo, senza «#», minuscoli. */
export function noteTags(text: string): string[] {
  const out = new Set<string>();
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (fm) {
    const lines = fm[1].split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^(tags?)\s*:\s*(.*)$/i.exec(lines[i]);
      if (!m) continue;
      const inline = m[2].trim();
      if (inline) {
        for (const t of inline.replace(/^\[|\]$/g, "").split(/[,\s]+/))
          if (t) out.add(t.replace(/^["'#]+|["']+$/g, "").toLowerCase());
      } else {
        for (let j = i + 1; j < lines.length && /^\s*-\s+/.test(lines[j]); j++)
          out.add(
            lines[j]
              .replace(/^\s*-\s+/, "")
              .replace(/^["'#]+|["']+$/g, "")
              .trim()
              .toLowerCase(),
          );
      }
    }
  }
  const body = fm ? text.slice(fm[0].length) : text;
  let fence = false;
  for (const line of body.split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    if (fence || /^\s*#{1,6}\s/.test(line)) continue;
    // (anche «\#tag», col # protetto)
    for (const m of line.matchAll(/(?:^|[\s(]|\\)#([\p{L}\p{N}_\-/]+)/gu))
      if (/\p{L}/u.test(m[1])) out.add(m[1].toLowerCase());
  }
  out.delete("");
  return [...out];
}

function distance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = cur;
  }
  return prev[b.length];
}

/**
 * Un tag scritto quasi uguale (una lettera di differenza, due per i tag lunghi): la scrittura veloce letta un po'
 * diversa («contenti» per «contenuti»). Solo per tag di almeno 6 lettere: quelli corti si confondono tra loro.
 */
export function nearTag(a: string, b: string): boolean {
  if (a === b) return false;
  const n = Math.min(a.length, b.length);
  if (n < 6 || Math.abs(a.length - b.length) > 2) return false;
  return distance(a, b) <= (n >= 10 ? 2 : 1);
}

/** Il progetto (e la sezione detta dal tag annidato) di una nota, o null; `variant` se il tag era scritto in modo simile. */
function matchProject(
  tags: string[],
  def: ProjectDef,
): { section: string | null; variant: string | null } | null {
  let hit = false;
  let section: string | null = null;
  let variant: string | null = null;
  for (const t of tags) {
    const [root, ...rest] = t.split("/");
    for (const p of def.tags) {
      const [proot, ...psub] = p.split("/");
      if (t === p) hit = true;
      else if (t.startsWith(`${p}/`)) {
        hit = true;
        section =
          section ??
          t
            .slice(p.length + 1)
            .split("/")[0]
            .replace(/[-_]+/g, " ");
      } else if (!psub.length && nearTag(root, proot)) {
        hit = true;
        variant = variant ?? root;
        if (rest.length) section = section ?? rest[0].replace(/[-_]+/g, " ");
      }
    }
  }
  return hit ? { section, variant } : null;
}

/** Data della nota: dal nome (2026-12-21), dal frontmatter (created/data/date), altrimenti l'ultima modifica. */
export function noteDate(n: NoteFile): number {
  const name = /(\d{4})-(\d{2})-(\d{2})/.exec(n.path.split("/").pop() ?? "");
  if (name) return new Date(+name[1], +name[2] - 1, +name[3], 12).getTime();
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(n.text);
  const d =
    fm &&
    /^(?:created|creata|data|date)\s*:\s*["']?(\d{4})-(\d{2})-(\d{2})/im.exec(
      fm[1],
    );
  if (d) return new Date(+d[1], +d[2] - 1, +d[3], 12).getTime();
  return n.mtime;
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

const loose = (s: string) => strip(s).replace(/[^\p{L}\p{N}]+/gu, "");

function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++)
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = cur;
  }
  return 1 - prev[b.length] / Math.max(a.length, b.length);
}

/** La riga di carta di una riga di nota (il testo può essere stato corretto dopo: basta che si somigli). */
function findRow(
  line: string,
  rows: RowRef[],
  used: Set<RowRef>,
): RowRef | null {
  const l = loose(line.replace(/^\s*(?:[-*+]\s+(?:\[.\]\s*)?|\d+[.)]\s+)/, ""));
  if (l.length < 2) return null;
  let best: RowRef | null = null;
  let score = 0;
  for (const r of rows) {
    if (used.has(r)) continue;
    const t = loose(r.text);
    const s =
      t === l
        ? 1
        : t.length >= 6 && (t.includes(l) || l.includes(t))
          ? 0.9
          : similarity(l, t);
    if (s > score) {
      score = s;
      best = r;
    }
  }
  return score >= 0.6 ? best : null;
}

// ---------------------------------------------------------------- una nota in frammenti

interface Piece {
  section: string | null;
  card: string | null;
  fragment: Fragment;
}

const MARKER =
  /^\s*<!--\s*(\/?)neopen:testo(?::(\d+_\d+_\d+_\d+)(?:~\d+)?)?\s*-->\s*$/;

/**
 * Divide una nota in frammenti (paragrafi) con la sezione e la scheda in cui stanno.
 * Il primo livello di titolo usato nella nota è la sezione, quello sotto la scheda; il titolo # in cima è il titolo
 * della nota. I titoli dei template (es. «Corpo:») non contano.
 */
export function notePieces(
  n: NoteFile,
  opts: {
    skipHeadings: Set<string>;
    rows: Record<string, RowRef[]>;
    dropTags: string[];
    defaultSection: string | null;
  },
): Piece[] {
  const fm = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(n.text);
  const lines = (fm ? n.text.slice(fm[0].length) : n.text).split(/\r?\n/);
  const date = noteDate(n);
  const out: Piece[] = [];
  const levels: number[] = [];
  let section: string | null = opts.defaultSection;
  let card: string | null = null;
  let pid: string | null = null;
  let buf: { text: string; pid: string | null }[] = [];
  let fence: string | null = null;
  let drawing = false;
  const used = new Set<RowRef>();
  // il tag del progetto scritto nel testo se ne va, con lo spazio davanti (il resto della riga resta com'è)
  const dropTag = (s: string) => {
    let t = s;
    for (const tag of opts.dropTags) {
      const re = new RegExp(
        `(^|\\s+)\\\\?#${tag.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}(?:/[\\p{L}\\p{N}_\\-/]+)?(?=$|[\\s.,;:!?)])`,
        "giu",
      );
      t = t.replace(re, "");
    }
    // (il rientro della riga resta; lo spazio rimasto dove c'era il tag a inizio riga no)
    const indent = /^\s*/.exec(s)?.[0] ?? "";
    return (indent + t.trimStart()).replace(/\s+$/, "");
  };

  const flush = () => {
    const keep = buf.filter((l) => l.text.trim());
    buf = [];
    if (!keep.length) return;
    const text = keep
      .map((l) => l.text)
      .join("\n")
      .replace(/^\n+|\n+$/g, "");
    if (!text.trim()) return;
    const boxes = new Map<string, Box>();
    let at = Infinity;
    for (const l of keep) {
      if (!l.pid) continue;
      const row = findRow(l.text, opts.rows[l.pid] ?? [], used);
      if (!row) continue;
      used.add(row);
      if (row.at) at = Math.min(at, row.at);
      const b: Box = {
        x0: row.x0,
        x1: row.x1,
        y0: row.y0 ?? row.y - 1.5,
        y1: row.y1 ?? row.y + 1.5,
      };
      const cur = boxes.get(l.pid);
      boxes.set(
        l.pid,
        cur
          ? {
              x0: Math.min(cur.x0, b.x0),
              y0: Math.min(cur.y0, b.y0),
              x1: Math.max(cur.x1, b.x1),
              y1: Math.max(cur.y1, b.y1),
            }
          : b,
      );
    }
    const exact = Number.isFinite(at);
    out.push({
      section,
      card,
      fragment: {
        id: hash(`${n.path}|${text}`),
        path: n.path,
        text,
        at: exact ? at : date,
        exact,
        pages: [...boxes.entries()].map(([p, box]) => ({ pid: p, box })),
        kind: drawing ? "disegno" : "testo",
      },
    });
    drawing = false;
  };

  for (const raw of lines) {
    const mk = MARKER.exec(raw);
    if (mk) {
      flush();
      pid = mk[1] ? null : (mk[2] ?? null);
      continue;
    }
    if (fence) {
      buf.push({ text: raw, pid });
      if (raw.trim().startsWith(fence)) {
        fence = null;
        flush();
      }
      continue;
    }
    const f = /^\s*(```+|~~~+)\s*([\w-]*)/.exec(raw);
    if (f) {
      flush();
      fence = f[1];
      drawing = /^neopen-disegno/.test(f[2]);
      buf.push({ text: raw, pid });
      continue;
    }
    if (/^\s*%%.*%%\s*$/.test(raw) || /^\s*<!--.*-->\s*$/.test(raw)) continue;
    const h = /^(#{1,6})\s+(.*)$/.exec(raw);
    if (h) {
      flush();
      const level = h[1].length;
      const title = cleanTitle(dropTag(h[2]));
      if (level === 1 || !title || opts.skipHeadings.has(keyOf(title)))
        continue;
      if (!levels.length || level < levels[0])
        levels.splice(0, levels.length, level);
      if (level === levels[0]) {
        section = title;
        card = null;
      } else card = title;
      continue;
    }
    if (!raw.trim()) {
      flush();
      continue;
    }
    const text = dropTag(raw);
    if (!text.trim()) continue; // una riga con solo il tag del progetto
    buf.push({ text, pid });
  }
  flush();
  return out;
}

// ---------------------------------------------------------------- il documento del progetto

function ordered<T>(
  items: T[],
  keyOfItem: (t: T) => string,
  chosen: string[] | undefined,
): T[] {
  if (!chosen?.length) return items;
  const pos = new Map(chosen.map((k, i) => [k, i]));
  const head = items
    .filter((t) => pos.has(keyOfItem(t)))
    .sort(
      (a, b) => (pos.get(keyOfItem(a)) ?? 0) - (pos.get(keyOfItem(b)) ?? 0),
    );
  return [...head, ...items.filter((t) => !pos.has(keyOfItem(t)))];
}

const firstAt = (f: Fragment[]) =>
  f.reduce((m, x) => Math.min(m, x.at), Infinity);

/**
 * Il documento di un progetto: le sue note divise in frammenti, messi nella loro sezione e scheda (unite per nome),
 * in ordine di scrittura o nell'ordine scelto a mano. Niente riassunti: ogni frammento è il testo che hai scritto.
 */
export function buildProject(
  def: ProjectDef,
  files: NoteFile[],
  opts: {
    skipHeadings?: Iterable<string>;
    rows?: Record<string, RowRef[]>;
    skipPaths?: (path: string) => boolean;
  } = {},
): ProjectDoc {
  const skip = new Set([...(opts.skipHeadings ?? [])].map(keyOf));
  // (il nome di sezioni e schede è quello con cui le hai scritte la prima volta)
  type Gathered = {
    title: string;
    titleAt: number;
    loose: Fragment[];
    cards: Map<string, Card & { titleAt: number }>;
  };
  const sections = new Map<string, Gathered>();
  const notes: string[] = [];
  const variants = new Set<string>();
  // stessa data (stessa nota): nell'ordine in cui sono scritti
  const seq = new Map<Fragment, number>();
  for (const n of files) {
    if (opts.skipPaths?.(n.path)) continue;
    const m = matchProject(noteTags(n.text), def);
    if (!m) continue;
    notes.push(n.path);
    if (m.variant) variants.add(m.variant);
    for (const p of notePieces(n, {
      skipHeadings: skip,
      rows: opts.rows ?? {},
      dropTags: [...def.tags, ...(m.variant ? [m.variant] : [])],
      defaultSection: m.section,
    })) {
      const sk = p.section ? keyOf(p.section) || NO_SECTION : NO_SECTION;
      const at = p.fragment.at;
      const sec: Gathered = sections.get(sk) ?? {
        title: "",
        titleAt: Infinity,
        loose: [],
        cards: new Map(),
      };
      if (at < sec.titleAt) {
        sec.title =
          sk === NO_SECTION ? NO_SECTION_TITLE : capital(p.section ?? "");
        sec.titleAt = at;
      }
      sections.set(sk, sec);
      if (p.card) {
        const ck = keyOf(p.card) || p.card;
        const c = sec.cards.get(ck) ?? {
          key: ck,
          title: p.card,
          titleAt: Infinity,
          fragments: [],
        };
        if (at < c.titleAt) {
          c.title = p.card;
          c.titleAt = at;
        }
        c.fragments.push(p.fragment);
        sec.cards.set(ck, c);
      } else sec.loose.push(p.fragment);
      seq.set(p.fragment, seq.size);
    }
  }
  const o = def.order ?? {};
  const byTime = (a: Fragment, b: Fragment) =>
    a.at - b.at ||
    a.path.localeCompare(b.path) ||
    (seq.get(a) ?? 0) - (seq.get(b) ?? 0);
  let all: Section[] = [...sections.entries()].map(([key, s]) => {
    const cards = [...s.cards.values()]
      .map((c) => ({
        key: c.key,
        title: c.title,
        fragments: ordered(
          [...c.fragments].sort(byTime),
          (f) => f.id,
          o.fragments?.[`${key}/${c.key}`],
        ),
      }))
      .sort((a, b) => firstAt(a.fragments) - firstAt(b.fragments));
    return {
      key,
      title: s.title,
      loose: ordered(
        [...s.loose].sort(byTime),
        (f) => f.id,
        o.fragments?.[key],
      ),
      cards: ordered(cards, (c) => c.key, o.cards?.[key]),
    };
  });
  // in ordine di scrittura (la prima cosa scritta in ognuna); gli appunti senza titolo in fondo
  all.sort(
    (a, b) =>
      (a.key === NO_SECTION ? 1 : 0) - (b.key === NO_SECTION ? 1 : 0) ||
      firstAt([...a.loose, ...a.cards.flatMap((c) => c.fragments)]) -
        firstAt([...b.loose, ...b.cards.flatMap((c) => c.fragments)]),
  );
  all = ordered(all, (s) => s.key, o.sections);
  const frags = all.flatMap((s) => [
    ...s.loose,
    ...s.cards.flatMap((c) => c.fragments),
  ]);
  return {
    project: def,
    variants: [...variants].sort(),
    sections: all,
    notes,
    fragments: frags.length,
    first: frags.length ? Math.min(...frags.map((f) => f.at)) : 0,
    last: frags.length ? Math.max(...frags.map((f) => f.at)) : 0,
  };
}

const capital = (s: string) =>
  s ? s[0].toLocaleUpperCase("it-IT") + s.slice(1) : s;

/**
 * I tag del vault che potrebbero essere progetti (con quante note li usano), dal più usato: senza i tag dei
 * template, quelli dell'app e quelli già usati da un progetto.
 */
export function suggestTags(
  files: NoteFile[],
  exclude: Iterable<string>,
  projects: ProjectDef[],
): { tag: string; notes: number }[] {
  const no = new Set(
    [...exclude].map((t) => t.toLowerCase().replace(/^#/, "")),
  );
  for (const p of projects) for (const t of p.tags) no.add(t);
  const count = new Map<string, number>();
  for (const n of files) {
    const roots = new Set(noteTags(n.text).map((t) => t.split("/")[0]));
    for (const t of roots)
      if (!no.has(t)) count.set(t, (count.get(t) ?? 0) + 1);
  }
  return [...count.entries()]
    .map(([tag, notes]) => ({ tag, notes }))
    .sort((a, b) => b.notes - a.notes || a.tag.localeCompare(b.tag));
}

/** I tag del vault che somigliano a quelli del progetto ma non abbastanza da entrarci (per capire come è stato letto un tag). */
export function similarTags(
  files: NoteFile[],
  def: ProjectDef,
): { tag: string; notes: number }[] {
  const count = new Map<string, number>();
  for (const n of files)
    for (const t of new Set(noteTags(n.text).map((x) => x.split("/")[0])))
      for (const p of def.tags) {
        const pr = p.split("/")[0];
        if (t === pr || nearTag(t, pr)) continue;
        const close =
          (t.length >= 4 && (pr.startsWith(t) || t.startsWith(pr))) ||
          distance(t, pr) <= Math.max(2, Math.floor(pr.length / 3));
        if (close) count.set(t, (count.get(t) ?? 0) + 1);
      }
  return [...count.entries()]
    .map(([tag, notes]) => ({ tag, notes }))
    .sort((a, b) => b.notes - a.notes)
    .slice(0, 8);
}

/** Il tag di base per un nome di progetto: «Il mio film» → «il-mio-film». */
export function tagFor(name: string): string {
  return strip(name)
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

/** Sposta una chiave di un posto in su (-1) o in giù (+1) nell'ordine mostrato, e restituisce l'ordine da salvare. */
export function moveKey(shown: string[], key: string, by: -1 | 1): string[] {
  const list = [...shown];
  const i = list.indexOf(key);
  const j = i + by;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}
