import assert from "node:assert/strict";
import { test } from "node:test";
import { Learned, correctedLine, isMisreading, learnedText, remember, wordFixes } from "../plugin/src/transcribe/learn";

test("letture sbagliate sì, parole cambiate no", () => {
  assert.ok(isMisreading("volere", "vedere"));
  assert.ok(isMisreading("Bianchl", "Bianchi"));
  assert.ok(isMisreading("dentistu", "dentista"));
  assert.equal(isMisreading("Marco", "Luca"), false);
  assert.equal(isMisreading("12", "13"), false);
  assert.equal(isMisreading("il", "lo"), false);
  assert.equal(isMisreading("pane", "vino"), false);
  // sigle: una lettera diversa sì, due no
  assert.ok(isMisreading("LU", "LW"));
  assert.equal(isMisreading("LU", "XY"), false);
});

test("parole corrette in una riga", () => {
  assert.deepEqual(wordFixes("- [ ] volere il Golden Gate", "- [x] vedere il Golden Gate"), [{ from: "volere", to: "vedere" }]);
  assert.deepEqual(wordFixes("chiamare Bianchl domani", "chiamare Bianchi domani 📅 2026-10-27"), [{ from: "Bianchl", to: "Bianchi" }]);
  // riga riscritta: niente
  assert.deepEqual(wordFixes("comprare il pane", "andare in palestra stasera"), []);
  // parola cambiata del tutto: niente
  assert.deepEqual(wordFixes("chiamare Marco", "chiamare Luca"), []);
});

test("la riga corretta nella nota", () => {
  const lines = ["- [ ] comprare il latte", "- [ ] vedere il Golden Gate", "Note varie"];
  assert.equal(correctedLine("- [ ] volere il Golden Gate", lines), "- [ ] vedere il Golden Gate");
  assert.equal(correctedLine("- [ ] comprare il latte", lines), null);
  assert.equal(correctedLine("- [ ] riga sparita del tutto", lines), null);
});

test("si ricorda, conta e lo dice a Claude", () => {
  const l: Learned = {};
  assert.equal(remember(l, [{ from: "volere", to: "vedere" }], 1).length, 1);
  assert.equal(remember(l, [{ from: "Volere", to: "vedere" }], 2).length, 0);
  assert.equal(l.volere.n, 2);
  assert.match(learnedText(l), /volere → vedere/);
  assert.equal(learnedText({}), "");
});
