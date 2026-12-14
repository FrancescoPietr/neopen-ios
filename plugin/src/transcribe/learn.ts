// Imparare dalle tue correzioni. Quando correggi a mano nella nota una parola letta male ("volere" → "vedere",
// "Bianchl" → "Bianchi"), la prossima trascrizione lo sa: le correzioni arrivano a Claude come "letture sbagliate
// già corrette da chi scrive" e le parole giuste diventano parole conosciute. Si impara solo da cambi piccoli dentro
// una parola (una lettura sbagliata), non da frasi riscritte o parole cambiate del tutto (lì hai cambiato idea).

import { looksAlike } from "./lookalike";

/** Parola letta male (minuscola) → la parola giusta, quante volte e l'ultima volta. */
export type Learned = Record<string, { to: string; n: number; at: number }>;

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function levenshtein(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0];
    d[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = d[j];
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return d[b.length];
}

/** Una lettura sbagliata della stessa parola scritta (non un'altra parola). */
export function isMisreading(from: string, to: string): boolean {
  // sigle in maiuscolo ("LU" → "LW"): stessa lunghezza, una lettera diversa
  if (/^\p{Lu}{2,5}$/u.test(from) && /^\p{Lu}{2,5}$/u.test(to) && from.length === to.length) {
    return [...from].filter((c, i) => c !== to[i]).length === 1;
  }
  const a = plain(from);
  const b = plain(to);
  if (a === b || a.length < 3 || b.length < 3) return false;
  if (!/^[\p{L}']+$/u.test(a) || !/^[\p{L}']+$/u.test(b)) return false;
  if (looksAlike(from, to)) return true;
  const dist = levenshtein(a, b);
  return dist <= Math.max(1, Math.floor(Math.min(a.length, b.length) * 0.34)) && a[0] === b[0];
}

const words = (line: string) =>
  line
    .replace(/^\s*(- \[[ xX]\]\s*|#{1,6}\s+|-\s+)/, "")
    .split(/[^\p{L}\p{N}']+/u)
    .filter(Boolean);

/**
 * Le parole corrette tra la riga trascritta e la riga com'è ora. Le parole si allineano (quelle uguali restano
 * ferme); un pezzo cambiato conta solo se ha lo stesso numero di parole prima e dopo, e ogni coppia è una lettura
 * sbagliata. Righe troppo diverse (riscritte) non insegnano niente.
 */
export function wordFixes(before: string, after: string): { from: string; to: string }[] {
  const a = words(before);
  const b = words(after);
  if (!a.length || !b.length || a.join(" ") === b.join(" ")) return [];
  // parole in comune (LCS)
  const L = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  if (L[0][0] < Math.min(a.length, b.length) * 0.5 && Math.min(a.length, b.length) > 2) return [];
  const out: { from: string; to: string }[] = [];
  let i = 0;
  let j = 0;
  let ga: string[] = [];
  let gb: string[] = [];
  const flush = () => {
    if (ga.length && ga.length === gb.length) ga.forEach((w, k) => isMisreading(w, gb[k]) && out.push({ from: w, to: gb[k] }));
    ga = [];
    gb = [];
  };
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush();
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && L[i + 1][j] >= L[i][j + 1])) ga.push(a[i++]);
    else gb.push(b[j++]);
  }
  flush();
  return out;
}

/** La riga della nota che è la stessa riga trascritta, corretta (la più simile; nessuna se è ancora uguale o sparita). */
export function correctedLine(before: string, noteLines: string[]): string | null {
  const key = (l: string) => words(l).join(" ").toLowerCase();
  const k = key(before);
  if (!k) return null;
  if (noteLines.some((l) => key(l) === k)) return null;
  let best: string | null = null;
  let bestFixes = 0;
  for (const l of noteLines) {
    const f = wordFixes(before, l).length;
    if (f > bestFixes) {
      best = l;
      bestFixes = f;
    }
  }
  return best;
}

/** Segna le correzioni imparate. Restituisce quelle nuove (per il registro). */
export function remember(learned: Learned, fixes: { from: string; to: string }[], now = Date.now()): { from: string; to: string }[] {
  const fresh: { from: string; to: string }[] = [];
  for (const f of fixes) {
    const k = f.from.toLowerCase();
    const cur = learned[k];
    if (cur && cur.to === f.to) {
      cur.n++;
      cur.at = now;
    } else {
      learned[k] = { to: f.to, n: 1, at: now };
      fresh.push(f);
    }
  }
  // un elenco che non cresce per sempre: le 200 più usate e recenti
  const keys = Object.keys(learned);
  if (keys.length > 200)
    keys
      .sort((x, y) => learned[y].n - learned[x].n || learned[y].at - learned[x].at)
      .slice(200)
      .forEach((k) => delete learned[k]);
  return fresh;
}

/** Il pezzo per Claude (insieme alle parole frequenti). */
export function learnedText(learned: Learned | undefined, max = 40): string {
  if (!learned) return "";
  const list = Object.entries(learned)
    .sort(([, x], [, y]) => y.n - x.n || y.at - x.at)
    .slice(0, max);
  if (!list.length) return "";
  return `Misreadings the author corrected by hand in earlier notes (written → correct): ${list.map(([from, v]) => `${from} → ${v.to}`).join("; ")}. When the handwriting could be either, prefer the corrected word.`;
}
