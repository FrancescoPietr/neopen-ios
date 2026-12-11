// Lettura dai tratti (sul telefono, con il riconoscitore della scrittura di iOS): la penna sa come si è mosso il
// pennino, tratto dopo tratto. Un riconoscitore che legge il movimento distingue meglio lettere che nell'immagine si
// somigliano (una «d» chiusa e una «l», «rn» e «m»). Le sue letture arrivano a Claude come suggerimento: per ogni riga
// di scrittura nuova le alternative più probabili; l'immagine resta quella che decide.
// Se il riconoscitore non c'è, non è pronto o sbaglia, non cambia niente: Claude legge l'immagine come sempre.

import { Stroke } from "../types";
import { B, bounds, letterHeight } from "./ticks";
import { wordFixes } from "./learn";

/** Una riga da leggere: i tratti in ordine di scrittura, come [x, y, t, x, y, t, …] (t in millisecondi). */
export interface InkRow {
  strokes: number[][];
  width: number;
  height: number;
  /** Il testo appena prima (al massimo 20 caratteri): aiuta a leggere la prima parola. */
  preContext: string;
}

export type InkStatus = "ok" | "downloading" | "unsupported" | "error";

export interface InkReading {
  status: InkStatus;
  /** Per ogni riga le letture, la prima la più probabile (vuoto = nessuna lettura). */
  rows: string[][];
  error?: string;
}

/** Legge le righe (lo fa l'app sul telefono). `lang` = lingua della calligrafia ("it", "en", …), `setting` = come è scelta. */
export type InkReader = (rows: InkRow[], lang: { lang: string; setting?: string }) => Promise<InkReading>;

const ink = (s: Stroke) => s.tip !== 1 && s.pts.length >= 3;

/**
 * Le righe di scrittura tra i tratti dati, dall'alto in basso (e da sinistra a destra quando due scritte stanno sulla
 * stessa riga ma lontane). Si lasciano fuori i tratti grandi o lunghi (disegni, riquadri, frecce lunghe).
 */
export function inkRows(strokes: Stroke[], all: Stroke[]): Stroke[][] {
  const H = letterHeight(all.filter(ink));
  const items = strokes
    .filter(ink)
    .map((s) => ({ s, b: bounds([s]) }))
    .filter(({ b }) => b.y1 - b.y0 < 2.6 * H && b.x1 - b.x0 < 14 * H)
    .map((it) => ({ ...it, c: (it.b.y0 + it.b.y1) / 2 }))
    .sort((a, b) => a.c - b.c);
  const rows: { yc: number; n: number; items: typeof items }[] = [];
  for (const it of items) {
    const r = rows.find((r) => Math.abs(r.yc - it.c) < 0.6 * H);
    if (r) {
      r.items.push(it);
      r.yc = (r.yc * r.n + it.c) / (r.n + 1);
      r.n++;
    } else rows.push({ yc: it.c, n: 1, items: [it] });
  }
  rows.sort((a, b) => a.yc - b.yc);
  const out: Stroke[][] = [];
  for (const r of rows) {
    // due scritte sulla stessa riga ma lontane (due colonne): due letture
    const byX = [...r.items].sort((a, b) => a.b.x0 - b.b.x0);
    let part: typeof items = [];
    let right = -Infinity;
    for (const it of byX) {
      if (part.length && it.b.x0 - right > 5 * H) {
        out.push(part.map((p) => p.s));
        part = [];
      }
      part.push(it);
      right = Math.max(right, it.b.x1);
    }
    if (part.length) out.push(part.map((p) => p.s));
  }
  // in ordine di scrittura dentro la riga (il riconoscitore guarda anche l'ordine dei tratti)
  return out.map((row) => [...row].sort((a, b) => a.t - b.t)).slice(0, 40);
}

/** Millisecondi tra un punto e l'altro (la penna campiona circa 100 volte al secondo). */
const STEP_MS = 9;

/**
 * Una riga per il riconoscitore. Il tratto ha solo l'ora in cui il pennino tocca la carta: i tempi dei punti si
 * distribuiscono lungo il tratto, senza superare l'inizio del tratto dopo. Coordinate in centesimi di unità Ncode,
 * dall'angolo della riga.
 */
export function inkPayload(row: Stroke[], preContext = ""): InkRow {
  const b: B = bounds(row);
  const t0 = row.length ? row[0].t : 0;
  const strokes = row.map((s, i) => {
    const n = Math.floor(s.pts.length / 3);
    const next = row[i + 1]?.t;
    const room = next !== undefined && next > s.t ? next - s.t - 15 : Infinity;
    const step = n > 1 ? Math.max(1, Math.min(STEP_MS, room / (n - 1))) : STEP_MS;
    const flat: number[] = [];
    for (let k = 0; k < n; k++) {
      flat.push(Math.round((s.pts[k * 3] - b.x0) * 100), Math.round((s.pts[k * 3 + 1] - b.y0) * 100), Math.round(s.t - t0 + k * step));
    }
    return flat;
  });
  return {
    strokes,
    width: Math.max(1, Math.round((b.x1 - b.x0) * 100)),
    height: Math.max(1, Math.round((b.y1 - b.y0) * 100)),
    preContext: preContext.replace(/\s+/g, " ").slice(-20),
  };
}

/** Il suggerimento per Claude (vuoto se non c'è nessuna lettura utile). */
export function inkHint(rows: string[][]): string {
  const useful = rows
    .map((alts) => [...new Set(alts.map((a) => a.replace(/\s+/g, " ").trim()).filter(Boolean))].slice(0, 3))
    .filter((alts) => alts.length);
  if (!useful.length) return "";
  return (
    ` STROKE RECOGNIZER: an on-device handwriting recognizer read the NEW writing from the pen movement (not from the image), row by row from the top; alternatives are separated by " | ", the first is the most likely:\n` +
    useful.map((alts, i) => `${i + 1}. ${alts.join(" | ")}`).join("\n") +
    `\nUse these readings only to decide between letters or words that look alike in the image (for example "volere" or "vedere", "rn" or "m", "cl" or "d"). The IMAGE decides: when the recognizer clearly disagrees with what is written, follow the image. The recognizer is often wrong on names, numbers, symbols and drawings, and it does not know about boxes, arrows or underlines; ignore rows that are clearly a drawing or a mark.`
  );
}

/** Le letture prima di tutto, con un tempo massimo: se il riconoscitore è lento o sbaglia, si va avanti senza. */
export async function readInk(
  reader: InkReader,
  rows: Stroke[][],
  lang: { lang: string; setting?: string },
  previousText: string,
  timeoutMs = 8000
): Promise<InkReading> {
  if (!rows.length) return { status: "ok", rows: [] };
  const payload = rows.map((r, i) => inkPayload(r, i === 0 ? previousText : ""));
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      reader(payload, lang),
      new Promise<InkReading>((resolve) => {
        timer = setTimeout(() => resolve({ status: "error", rows: [], error: "troppo lenta" }), timeoutMs);
      }),
    ]);
  } catch (e) {
    return { status: "error", rows: [], error: String((e as Error)?.message ?? e) };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Una parola dove Claude (dall'immagine) e il riconoscitore (dal movimento) leggono due parole simili ma diverse. */
export interface InkDoubt {
  /** Indice nella lista delle righe date. */
  line: number;
  /** Riga del riconoscitore (indice in `readings`). */
  row: number;
  word: string;
  alt: string;
}

const lw = (t: string) => t.toLowerCase().split(/[^\p{L}\p{N}']+/u).filter(Boolean);

/**
 * I dubbi: per ogni riga trascritta, la riga del riconoscitore con più parole in comune; dove le due letture
 * differiscono per una parola letta in un altro modo (stesse lettere a parte quelle che si somigliano), è un dubbio.
 */
export function findDoubts(lines: string[], readings: string[][], max = 4): InkDoubt[] {
  const out: InkDoubt[] = [];
  const tops = readings.map((alts) => alts[0] ?? "");
  lines.forEach((line, li) => {
    const words = new Set(lw(line));
    if (!words.size) return;
    let best = -1;
    let score = 0;
    tops.forEach((t, ri) => {
      const common = lw(t).filter((w) => words.has(w)).length;
      if (common > score) {
        best = ri;
        score = common;
      }
    });
    if (best < 0) return;
    for (const f of wordFixes(line, tops[best])) if (out.length < max && !out.some((d) => d.line === li && d.word === f.from)) out.push({ line: li, row: best, word: f.from, alt: f.to });
  });
  return out;
}

/** Evidenzia la parola nella riga (==parola==, come in Obsidian); null se non c'è. */
export function markWord(line: string, word: string): string | null {
  if (line.includes(`==${word}==`)) return line;
  const esc = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^\\p{L}\\p{N}=])(${esc})(?=$|[^\\p{L}\\p{N}=])`, "u");
  const m = re.exec(line);
  if (!m) return null;
  const at = m.index + m[1].length;
  return `${line.slice(0, at)}==${m[2]}==${line.slice(at + m[2].length)}`;
}
