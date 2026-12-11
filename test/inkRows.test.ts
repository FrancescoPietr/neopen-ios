import assert from "node:assert/strict";
import { test } from "node:test";
import { findDoubts, inkHint, inkPayload, inkRows, markWord, readInk } from "../plugin/src/transcribe/inkRows";

type S = { t: number; tip: number; color: number; pts: number[] };
function word(t: number, x: number, y: number, n = 12): S {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) pts.push(x + i * 0.6, y + (i % 2 ? 1.6 : 0), 500);
  return { t, tip: 0, color: 0, pts };
}

test("righe: dall'alto in basso, due colonne lontane separate, tratti grandi fuori", () => {
  const a1 = word(1000, 10, 20), a2 = word(2000, 19, 20.3);
  const b1 = word(3000, 10, 26);
  const far = word(4000, 60, 26);
  const box: S = { t: 5000, tip: 0, color: 0, pts: [5, 40, 500, 40, 40, 500, 40, 70, 500, 5, 70, 500] };
  const all = [a1, a2, b1, far, box];
  const rows = inkRows([b1, far, a2, a1, box], all);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], [a1, a2]);
  assert.deepEqual(rows[1], [b1]);
  assert.deepEqual(rows[2], [far]);
});

test("tempi dei punti: crescono e non superano il tratto dopo", () => {
  const a = word(1000, 10, 20), b = word(1050, 19, 20);
  const p = inkPayload([a, b], "una frase molto lunga prima di tutto");
  assert.equal(p.preContext.length, 20);
  const ta = p.strokes[0].filter((_, i) => i % 3 === 2);
  assert.equal(ta[0], 0);
  for (let i = 1; i < ta.length; i++) assert.ok(ta[i] > ta[i - 1]);
  assert.ok(ta[ta.length - 1] < 50, String(ta));
  assert.equal(p.strokes[1][2], 50);
  assert.equal(p.strokes[0][0], 0);
  assert.ok(p.width > 0 && p.height > 0);
});

test("suggerimento: alternative senza doppioni, niente se vuoto", () => {
  assert.equal(inkHint([[], [""]]), "");
  const h = inkHint([["vedere il ponte", "vedere il ponte", "volere il ponte"], ["chiamare Marco"]]);
  assert.match(h, /1\. vedere il ponte \| volere il ponte\n2\. chiamare Marco/);
  assert.match(h, /The IMAGE decides/);
});

test("lettore lento o che sbaglia: si va avanti senza", async () => {
  const rows = [[word(1, 10, 20)]];
  const slow = await readInk(() => new Promise(() => undefined), rows, { lang: "it" }, "", 30);
  assert.equal(slow.status, "error");
  const bad = await readInk(async () => {
    throw new Error("rotto");
  }, rows, { lang: "it" }, "");
  assert.equal(bad.status, "error");
  assert.equal(bad.error, "rotto");
  const none = await readInk(async () => ({ status: "ok", rows: [["x"]] }), [], { lang: "it" }, "");
  assert.deepEqual(none.rows, []);
});


test("dubbi: parola simile ma diversa tra immagine e movimento", () => {
  const d = findDoubts(["volere il Golden Gate Bridge", "chiamare Marco"], [["chiamare Marco"], ["vedere il Golden Gate Bridge", "volere il Golden"]]);
  assert.deepEqual(d, [{ line: 0, row: 1, word: "volere", alt: "vedere" }]);
  // parole diverse del tutto o righe uguali: nessun dubbio
  assert.deepEqual(findDoubts(["chiamare Marco"], [["chiamare Luca"]]), []);
  assert.deepEqual(findDoubts(["chiamare Marco"], [["chiamare Marco"]]), []);
});

test("evidenziare una parola", () => {
  assert.equal(markWord("volere il ponte", "volere"), "==volere== il ponte");
  assert.equal(markWord("==volere== il ponte", "volere"), "==volere== il ponte");
  assert.equal(markWord("svolere", "volere"), null);
});
