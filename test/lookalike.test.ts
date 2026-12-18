import assert from "node:assert/strict";
import { test } from "node:test";
import { looksAlike, replaceWord } from "../plugin/src/transcribe/lookalike";

test("letture che la calligrafia rende possibili", () => {
  assert.ok(looksAlike("volere", "vedere"));
  assert.ok(looksAlike("rnangiare", "mangiare"));
  assert.ok(looksAlike("clentista", "dentista"));
  assert.ok(looksAlike("conprare", "comprare"));
  assert.ok(looksAlike("chiarnare", "chiamare"));
  assert.ok(looksAlike("palestro", "palestra"));
});

test("parole diverse non si toccano", () => {
  assert.equal(looksAlike("casa", "cane"), false);
  assert.equal(looksAlike("Marco", "Luca"), false);
  assert.equal(looksAlike("pane", "vino"), false);
  assert.equal(looksAlike("vedere", "vedere"), false);
  assert.equal(looksAlike("12:00", "13:00"), false);
  assert.equal(looksAlike("il", "lo"), false);
});

test("sostituzione della parola intera", () => {
  assert.equal(replaceWord("volere il Golden Gate", "volere", "vedere"), "vedere il Golden Gate");
  assert.equal(replaceWord("Volere il ponte", "Volere", "vedere"), "Vedere il ponte");
  assert.equal(replaceWord("svolere", "volere", "vedere"), null);
});

import { sampleMax } from "../plugin/src/transcribe/samples";

test("pagine campione: tutte (fino a 6) se non hai scelto, altrimenti quelle scelte", () => {
  assert.equal(sampleMax({ handwritingMax: 4 }), 6);
  assert.equal(sampleMax({ handwritingMax: 3, handwritingMaxSet: true }), 3);
  assert.equal(sampleMax({ handwritingMax: 9, handwritingMaxSet: true }), 6);
});

test("«ola» è «da» scritto in fretta", () => {
  assert.ok(looksAlike("ola", "da"));
});

import { bangMarks } from "../plugin/src/transcribe/rowEdits";

test("punti esclamativi riconosciuti dai tratti (solo quelli)", () => {
  const st = (pts: number[]) => ({ t: 0, tip: 0, color: 0, pts });
  const bar = (x: number) => st([x, 0, 500, x, 0.6, 500, x + 0.02, 1.2, 500]);
  const dot = (x: number) => st([x, 1.6, 400]);
  assert.equal(bangMarks([bar(0), dot(0)], 1.6), 1);
  assert.equal(bangMarks([bar(0), dot(0), bar(0.6), dot(0.6), bar(1.2), dot(1.2)], 1.6), 3);
  // una lettera non è un punto esclamativo
  assert.equal(bangMarks([st([0, 0, 500, 1, 1.2, 500, 2, 0, 500])], 1.6), 0);
  assert.equal(bangMarks([bar(0), dot(0), st([3, 0, 500, 4, 1, 500, 5, 0, 500])], 1.6), 0);
});

import { reconstructRecord } from "../plugin/src/transcribe/drawingUpdate";

test("un disegno ritagliato dalla pagina (coordinate della pagina) si ritrova dai tratti", () => {
  const st = (t: number, x: number, y: number) => ({ t, tip: 0, color: 0, pts: [x, y, 500, x + 1, y + 1, 500] });
  const page = [st(1, 10, 10), st(2, 12, 11), st(3, 30, 40), st(4, 31, 41)];
  // l'SVG ha solo i tratti 3 e 4, con le coordinate della pagina ×10 e la tela ritagliata
  const svg = `<svg viewBox="290 390 30 30"><g><path d="M300.00 400.00L310.00 410.00"/>\n<path d="M310.00 410.00L320.00 420.00"/></g></svg>`;
  const rec = reconstructRecord(svg, NaN, page)!;
  assert.deepEqual(rec.strokes, [3, 4]);
  assert.deepEqual(rec.canvas, { ox: 29, oy: 39, W: 3, H: 3 });
});
