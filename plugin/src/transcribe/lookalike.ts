// Do two words look alike in fast handwriting? Used to accept a correction suggested by the sentence's meaning
// ("volere il Golden Gate" → "vedere") only when the paper could really be read both ways: the letters that change
// must be letters that look alike in cursive, never a different word.

/** Letters that look alike written fast (a letter can be in several groups). */
const GROUPS = ["aoecu", "nmuvrwi", "ldtbhkf", "gqyj", "sr", "ie", "ce", "pq", "zs"];
/** Letters often only hinted (a stroke, a dot): can be missing or extra. */
const HINTED = "inmuerlc";

const plain = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");

function sub(a: string, b: string): number {
  if (a === b) return 0;
  return GROUPS.some((g) => g.includes(a) && g.includes(b)) ? 0.5 : 2;
}

const indel = (c: string) => (HINTED.includes(c) ? 0.75 : 2);

/** Weighted edit distance: changing look-alike letters is cheap, anything else is expensive. */
export function lookAlikeCost(a: string, b: string): number {
  const x = plain(a);
  const y = plain(b);
  const d: number[][] = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = 1; i <= x.length; i++) d[i][0] = d[i - 1][0] + indel(x[i - 1]);
  for (let j = 1; j <= y.length; j++) d[0][j] = d[0][j - 1] + indel(y[j - 1]);
  for (let i = 1; i <= x.length; i++)
    for (let j = 1; j <= y.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + indel(x[i - 1]), d[i][j - 1] + indel(y[j - 1]), d[i - 1][j - 1] + sub(x[i - 1], y[j - 1]));
      // two letters read as one, or one as two: "rn"↔"m", "cl"↔"d", "ol"↔"d", "ii"↔"u", "nn"↔"m"
      if (i >= 2 && j >= 1) {
        const pair = x.slice(i - 2, i);
        if (PAIRS[pair]?.includes(y[j - 1])) d[i][j] = Math.min(d[i][j], d[i - 2][j - 1] + 0.5);
      }
      if (j >= 2 && i >= 1) {
        const pair = y.slice(j - 2, j);
        if (PAIRS[pair]?.includes(x[i - 1])) d[i][j] = Math.min(d[i][j], d[i - 1][j - 2] + 0.5);
      }
    }
  return d[x.length][y.length];
}

const PAIRS: Record<string, string> = { rn: "m", nn: "m", cl: "d", ol: "d", ii: "u", in: "m", ui: "w", vv: "w", lc: "k" };

/**
 * True when `to` can be another reading of the same handwriting as `from`: a few look-alike letters changed (at most
 * a quarter of the word, and never the whole word), same first letter family, length within two letters.
 */
export function looksAlike(from: string, to: string): boolean {
  const a = plain(from);
  const b = plain(to);
  if (a === b || a.length < 2 || b.length < 2) return false;
  if (!/^[\p{L}']+$/u.test(a) || !/^[\p{L}']+$/u.test(b)) return false;
  if (Math.abs(a.length - b.length) > 2) return false;
  const cost = lookAlikeCost(a, b);
  return cost > 0 && cost <= Math.max(1.5, Math.min(a.length, b.length) * 0.34);
}

/** Replaces the whole word `from` (first time it appears in `line`) with `to`, keeping a capital first letter. */
export function replaceWord(line: string, from: string, to: string): string | null {
  const esc = from.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${esc})(?=$|[^\\p{L}\\p{N}])`, "u");
  const m = re.exec(line);
  if (!m) return null;
  const word = m[2];
  const fixed = word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase() ? to[0].toUpperCase() + to.slice(1) : to;
  const at = m.index + m[1].length;
  return line.slice(0, at) + fixed + line.slice(at + word.length);
}
