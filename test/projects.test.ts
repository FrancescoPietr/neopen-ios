import assert from "node:assert/strict";
import { test } from "node:test";
import {
  NO_SECTION,
  NoteFile,
  ProjectDef,
  buildProject,
  keyOf,
  moveKey,
  noteTags,
  suggestTags,
  tagFor,
} from "../src/core/projects";

const titanic: ProjectDef = {
  id: "p1",
  name: "Titanic",
  tags: ["titanic"],
  created: 0,
};
const day = (y: number, m: number, d: number) =>
  new Date(y, m - 1, d, 12).getTime();
const note = (path: string, text: string, mtime = 0): NoteFile => ({
  path,
  text,
  mtime,
});

test("projects: keys join singular and plural, case and colons", () => {
  assert.equal(keyOf("Personaggi:"), keyOf("personaggio"));
  assert.equal(keyOf("Luoghi"), keyOf("luogo"));
  assert.equal(keyOf("SCENE"), keyOf("Scena"));
  assert.equal(keyOf("Dialoghi"), keyOf("dialogo"));
  assert.notEqual(keyOf("Mario"), keyOf("Maria Rossi"));
  assert.equal(tagFor("Il mio Film à"), "il-mio-film-a");
});

test("projects: tags from frontmatter (list and inline) and from the text, not from headings or code", () => {
  const t = noteTags(
    [
      "---",
      "tags:",
      "  - neopen",
      "  - Titanic",
      "cssclasses: [a]",
      "---",
      "# Titolo",
      "idea #titanic/personaggi e #2026 no",
      "```",
      "#codice",
      "```",
    ].join("\n"),
  );
  assert.deepEqual(
    t.sort(),
    ["neopen", "titanic", "titanic/personaggi"].sort(),
  );
  assert.deepEqual(noteTags("---\ntags: [titanic, film]\n---\ntesto").sort(), [
    "film",
    "titanic",
  ]);
});

test("projects: a character written about months apart is one card, in order of writing (no duplicates)", () => {
  const a = note(
    "Titanic/2026-05-03.md",
    [
      "---",
      "tags: [titanic]",
      "---",
      "## Personaggi",
      "### Mario",
      "Mario è violento.",
      "",
      "### Rosa",
      "Rosa canta.",
      "",
      "## Luoghi",
      "La nave.",
    ].join("\n"),
  );
  const b = note(
    "Idee/2026-12-21.md",
    [
      "#titanic",
      "## personaggio",
      "### mario",
      "Ha un cane che odia il mare.",
    ].join("\n"),
  );
  const other = note(
    "Altro/2026-12-22.md",
    "## Personaggi\n### Mario\nNon è di questo progetto.",
  );
  const doc = buildProject(titanic, [b, other, a]);
  assert.deepEqual(doc.notes.sort(), [
    "Idee/2026-12-21.md",
    "Titanic/2026-05-03.md",
  ]);
  assert.deepEqual(
    doc.sections.map((s) => s.title),
    ["Personaggi", "Luoghi"],
  );
  const pers = doc.sections[0];
  assert.deepEqual(
    pers.cards.map((c) => c.title),
    ["Mario", "Rosa"],
  );
  assert.deepEqual(
    pers.cards[0].fragments.map((f) => f.text),
    ["Mario è violento.", "Ha un cane che odia il mare."],
  );
  assert.equal(pers.cards[0].fragments[0].at, day(2026, 5, 3));
  assert.equal(doc.fragments, 4);
  // the tag line itself is not a fragment
  assert.ok(
    doc.sections.every((s) =>
      [...s.loose, ...s.cards.flatMap((c) => c.fragments)].every(
        (f) => !/#titanic/.test(f.text),
      ),
    ),
  );
});

test("projects: template headings don't count; a nested tag gives the section; untitled text goes to Appunti at the end", () => {
  const a = note(
    "N/2026-06-01.md",
    [
      "---",
      "tags: [titanic/luoghi]",
      "---",
      "## Corpo:",
      "Il ponte di prima classe.",
      "",
      "La sala macchine #titanic.",
    ].join("\n"),
  );
  const b = note(
    "N/2026-06-02.md",
    ["#titanic", "Un'idea senza titolo."].join("\n"),
  );
  const c = note(
    "N/2026-06-03.md",
    ["#titanic", "## Scene", "Il varo."].join("\n"),
  );
  const doc = buildProject(titanic, [a, b, c], { skipHeadings: ["Corpo"] });
  assert.deepEqual(
    doc.sections.map((s) => s.title),
    ["Luoghi", "Scene", "Appunti"],
  );
  assert.deepEqual(
    doc.sections[0].loose.map((f) => f.text),
    ["Il ponte di prima classe.", "La sala macchine."],
  );
  assert.equal(doc.sections[2].key, NO_SECTION);
});

test("projects: a fragment written with the pen takes its date and its box from the paper", () => {
  const text = [
    "#titanic",
    "## Personaggi",
    "<!-- neopen:testo:3_27_746_26 -->",
    "Mario è violento",
    "e beve troppo",
    "<!-- /neopen:testo:3_27_746_26 -->",
  ].join("\n");
  const rows = {
    "3_27_746_26": [
      {
        text: "Mario e violento",
        y: 20,
        y0: 19,
        y1: 21,
        x0: 5,
        x1: 40,
        at: 1000,
      },
      {
        text: "e beve troppo",
        y: 24,
        y0: 23,
        y1: 25.5,
        x0: 5,
        x1: 30,
        at: 2000,
      },
      { text: "altra riga", y: 40, x0: 5, x1: 30, at: 3000 },
    ],
  };
  const doc = buildProject(titanic, [note("N/x.md", text, 99)], { rows });
  const f = doc.sections[0].loose[0];
  assert.equal(f.text, "Mario è violento\ne beve troppo");
  assert.equal(f.exact, true);
  assert.equal(f.at, 1000);
  assert.deepEqual(f.pages, [
    { pid: "3_27_746_26", box: { x0: 5, y0: 19, x1: 40, y1: 25.5 } },
  ]);
  // without rows: the note's date
  const plain = buildProject(titanic, [note("N/x.md", text, 99)]).sections[0]
    .loose[0];
  assert.equal(plain.exact, false);
  assert.equal(plain.at, 99);
});

test("projects: drawings are fragments of their own; the order chosen by hand wins", () => {
  const text = [
    "#titanic",
    "## Scene",
    "Prima scena.",
    "```neopen-disegno",
    "file: x.svg",
    "```",
    "Seconda scena.",
  ].join("\n");
  const doc = buildProject(titanic, [note("N/2026-01-01.md", text)]);
  const frags = doc.sections[0].loose;
  assert.deepEqual(
    frags.map((f) => f.kind),
    ["testo", "disegno", "testo"],
  );
  const reordered = buildProject(
    {
      ...titanic,
      order: {
        fragments: { [doc.sections[0].key]: [frags[2].id, frags[0].id] },
      },
    },
    [note("N/2026-01-01.md", text)],
  );
  assert.deepEqual(
    reordered.sections[0].loose.map((f) => f.text.split("\n")[0]),
    ["Seconda scena.", "Prima scena.", "```neopen-disegno"],
  );
  assert.deepEqual(moveKey(["a", "b", "c"], "c", -1), ["a", "c", "b"]);
  assert.deepEqual(moveKey(["a", "b"], "a", -1), ["a", "b"]);
});

test("projects: suggested tags leave out templates, app tags and tags already used by a project", () => {
  const files = [
    note("a.md", "#titanic #taccuino"),
    note("b.md", "---\ntags: [neopen, causa-rossi]\n---\n#causa-rossi/fatti"),
    note("c.md", "#causa-rossi #idee"),
  ];
  assert.deepEqual(suggestTags(files, ["taccuino", "neopen"], [titanic]), [
    { tag: "causa-rossi", notes: 2 },
    { tag: "idee", notes: 1 },
  ]);
});

test("projects: a tag read a bit differently from the handwriting still counts (#Contenti/Instagram → Contenuti, section Instagram)", async () => {
  const { nearTag, similarTags } = await import("../src/core/projects");
  assert.equal(nearTag("contenti", "contenuti"), true);
  assert.equal(nearTag("idea", "idee"), false, "short tags are not mixed up");
  assert.equal(nearTag("contenuti", "contenuti"), false);
  const contenuti: ProjectDef = { id: "c", name: "Contenuti", tags: ["contenuti"], created: 0 };
  const page = note(
    "Me/Instagram.md",
    ["---", "tags:", "  - neopen", "  - contenti/instagram", "---", "Fare video dove ogni giorno provo una cosa della mia pagina dei salvati Instagram.", "", "\\#Contenuti", "", "Cose da fare x Instagram"].join("\n"),
    day(2027, 1, 2)
  );
  const doc = buildProject(contenuti, [page]);
  assert.deepEqual(doc.variants, ["contenti"]);
  assert.deepEqual(doc.sections.map((s) => s.title), ["Instagram"]);
  assert.deepEqual(doc.sections[0].loose.map((f) => f.text), ["Fare video dove ogni giorno provo una cosa della mia pagina dei salvati Instagram.", "Cose da fare x Instagram"]);
  // «\#contenuti» protetto nel testo conta come tag
  assert.ok(noteTags("\\#Contenuti e basta").includes("contenuti"));
  // a tag that is only somewhat similar is shown as a hint, not included
  assert.deepEqual(similarTags([note("a.md", "#contenu"), note("b.md", "#contenuti")], contenuti), [{ tag: "contenu", notes: 1 }]);
});
