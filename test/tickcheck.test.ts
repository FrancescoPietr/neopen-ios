// Le spunte che Claude legge nella pagina intera devono avere un segno vero sulla loro casella.
import assert from "node:assert/strict";
import { test } from "node:test";
import { unbackedChecks } from "../plugin/src/transcribe/ticks";

const stroke = (xy: number[][], t = 1) => ({ t, tip: 0, color: 0, pts: xy.flatMap(([x, y]) => [x, y, 500]) });
const square = (x: number, y: number, s = 2) => stroke([[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]);
const box = (x: number, y: number) => ({ x0: x, y0: y, x1: x + 2, y1: y + 2, strokes: [square(x, y)] });
const score = (a: string, b: string) => {
  const x = a.toLowerCase().replace(/[^a-z0-9]/g, "");
  const y = b.toLowerCase().replace(/[^a-z0-9]/g, "");
  return x === y ? 2 : x.includes(y) || y.includes(x) ? 1 : 0;
};

test("tick check: the long arm of a tick on the row below does not tick the task above (Alberto / Siamo Zeta, 31/12)", () => {
  const zeta = box(6, 20);
  const alberto = box(6, 26);
  // la V sulla casella di Alberto, col braccio che sale fino alla casella di Siamo Zeta
  const v = stroke([[6.3, 26.8], [7, 27.8], [8, 26], [9, 23]], 2);
  const ticks = [{ box: alberto, index: 1, strokes: [v] }];
  const taskOf = (b: typeof zeta) => (b === zeta ? "fare preventivo x Siamo Zeta" : b === alberto ? "Inviare proxy ad Alberto" : null);
  const r = unbackedChecks(["fare preventivo x Siamo Zeta", "Inviare proxy ad Alberto"], [zeta, alberto], ticks, [v], taskOf, score);
  assert.deepEqual(r.keep, ["Inviare proxy ad Alberto"]);
  assert.deepEqual(r.dropped, ["fare preventivo x Siamo Zeta"]);
});

test("tick check: a real mark on the box stays ticked even if the measured ticks missed it; unknown tasks stay as they are", () => {
  const zeta = box(6, 20);
  const alberto = box(6, 26);
  // una X grande sulla casella di Siamo Zeta che la misura delle spunte non ha preso
  const x = stroke([[5.5, 19.5], [9, 23]], 3);
  const taskOf = (b: typeof zeta) => (b === zeta ? "fare preventivo x Siamo Zeta" : "Inviare proxy ad Alberto");
  const r = unbackedChecks(["fare preventivo x Siamo Zeta", "un task senza casella"], [zeta, alberto], [], [x], taskOf, score);
  assert.deepEqual(r.keep, ["fare preventivo x Siamo Zeta", "un task senza casella"]);
  assert.deepEqual(r.dropped, []);
  // senza righe registrate (nessun task per le caselle): niente da verificare, tutto resta
  assert.deepEqual(unbackedChecks(["qualcosa"], [zeta], [], [], () => null, score).keep, ["qualcosa"]);
  // nessun segno nuovo vicino alla casella: Claude si è sbagliato
  assert.deepEqual(unbackedChecks(["Inviare proxy ad Alberto"], [zeta, alberto], [], [], taskOf, score).dropped, ["Inviare proxy ad Alberto"]);
});
