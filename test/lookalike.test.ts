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
