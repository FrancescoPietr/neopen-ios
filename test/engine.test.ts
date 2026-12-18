// The Obsidian plugin's engine running "on the phone" (as in the app): a small invented vault on disk, a fake Claude.
(globalThis as { window?: unknown }).window ??= globalThis;
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { transcribePages } from "../plugin/src/phone/engine";
import { App, TFile } from "../plugin/src/phone/obsidian";
import { SoftCanvas } from "../plugin/src/phone/canvas";
import { fillTemplate } from "../src/core/penInbox";
import { NodeVaultIO } from "./vaultFs";

const at = (d: number, h: number, m = 0) => new Date(2026, 9, d, h, m).getTime();

/** A stroke that looks like handwriting (a zig-zag word) on line `row`, from x. */
function word(t: number, x: number, row: number): { t: number; tip: number; color: number; pts: number[] } {
  const pts: number[] = [];
  for (let i = 0; i < 12; i++) pts.push(x + i * 0.6, 20 + row * 6 + (i % 2 ? 1.6 : 0), 500);
  return { t, tip: 0, color: 0, pts };
}

function page(day: number, rows: number) {
  const strokes = [];
  for (let r = 0; r < rows; r++) for (let w = 0; w < 4; w++) strokes.push(word(at(day, 9, 30) + r * 10_000 + w * 1000, 10 + w * 9, r));
  return strokes;
}

function vault(): { root: string; io: NodeVaultIO } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "vault-"));
  const io = new NodeVaultIO(root);
  io.write(".obsidian/core-plugins.json", JSON.stringify({ "daily-notes": true, templates: false }));
  io.write(".obsidian/daily-notes.json", JSON.stringify({ folder: "Daily", template: "Templates/Giorno.md" }));
  io.write(".obsidian/community-plugins.json", JSON.stringify(["templater-obsidian", "neo-pen"]));
  io.write(".obsidian/plugins/templater-obsidian/data.json", JSON.stringify({ templates_folder: "Templates" }));
  io.write(
    ".obsidian/plugins/neo-pen/data.json",
    JSON.stringify({
      apiKey: "chiave-di-prova",
      notesFolder: "Me",
      notebookFolder: "Taccuino {{inizio}}",
      rules: [{ tags: ["task", "tasks"], action: "daily", template: "", folder: "", title: "", heading: "### Attività", drawing: false, calendar: false }],
      settingsVersion: 13,
      pageIndex: {},
      pageNotes: {},
    })
  );
  io.write("Templates/Giorno.md", '<%* const d = moment(); -%>\n---\ndate: <% d.format("YYYY-MM-DD") %>\n---\n# <% d.locale("it").format("dddd") %>\n');
  return { root, io };
}

function options(io: NodeVaultIO, answer: object, calls: { n: number }, log: string[] = []) {
  return {
    io,
    vaultName: "Prova",
    deviceId: "app-telefono",
    log: (m: string) => log.push(m),
    templater: (c: string, f: { basename: string }) => fillTemplate(c, /^\d{4}-\d{2}-\d{2}$/.test(f.basename) ? f.basename : "2026-10-26", f.basename),
    request: async (r?: { body?: string }) => {
      // the second look at the meaning of the words (text only): no fixes, and it is not a transcription
      if (String(r?.body ?? "").includes("CONTEXT CHECK"))
        return { status: 200, text: JSON.stringify({ content: [{ type: "text", text: '{"fixes":[]}' }], usage: { input_tokens: 10, output_tokens: 5 } }) };
      calls.n++;
      return { status: 200, text: JSON.stringify({ content: [{ type: "text", text: JSON.stringify(answer) }], usage: { input_tokens: 1000, output_tokens: 100 } }) };
    },
  };
}

const answer = (lines: string[], extra: object = {}) => ({
  lines,
  tags: ["task"],
  page_tag: "task",
  page_title: "",
  new_titles: [],
  title_tags: [],
  corrections: [],
  checked_tasks: [],
  deleted_text: [],
  arrows: [],
  replies: [],
  drawings: [],
  continues_last_line: false,
  ...extra,
});

const key = (n: number) => ({ section: 3, owner: 27, note: 746, page: n });

test("engine: a #task page goes to the daily note, taking over the line the phone had put there", async () => {
  const { io } = vault();
  io.write("Daily/2026-10-26.md", "# lunedì\n\n### Attività\n\n- [ ] comprare il pane ^penna-abc123\n");
  const calls = { n: 0 };
  const log: string[] = [];
  const r = await transcribePages(options(io, answer(["[ ] chiamare Marco", "[ ] comprare il pane"]), calls, log), [{ key: key(20), strokes: page(26, 2) }]);
  assert.equal(r.status, "ok", log.join("\n"));
  assert.equal(calls.n, 1);
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.equal(daily.match(/comprare il pane/g)?.length, 1, daily);
  assert.match(daily, /- \[ \] chiamare Marco/);
  assert.doesNotMatch(daily, /\^penna-/);
  const s = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  assert.equal(s.pageNotes["3_27_746_20"].path, "Daily/2026-10-26.md");
  assert.ok(s.pageIndex["3_27_746_20"].done >= at(26, 9, 30));
  const saved = JSON.parse(io.read("NeoPen/_pagine/3_27_746_20.json")!);
  assert.ok(saved.strokes.every((st: { tx?: number }) => st.tx), "strokes marked as transcribed");
  // nothing new: nothing to do, no call to Claude
  const again = await transcribePages(options(io, answer([]), calls), [{ key: key(20), strokes: page(26, 2) }]);
  assert.equal(again.status, "nothing");
  assert.equal(calls.n, 1);
});

test("engine: a new daily note starts from the template (Templater commands run)", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const r = await transcribePages(options(io, answer(["[ ] dentista"]), calls), [{ key: key(21), strokes: page(27, 1) }]);
  assert.equal(r.status, "ok");
  const daily = io.read("Daily/2026-10-27.md")!;
  assert.doesNotMatch(daily, /<%/);
  assert.match(daily, /^---\ndate: 2026-10-27\n/);
  assert.match(daily, /# martedì/);
  assert.match(daily, /### Attività[\s\S]*- \[ \] dentista/);
});

test("engine: waits when another device is transcribing; needs the plugin's settings and key", async () => {
  const { io } = vault();
  io.write("NeoPen/_turno.json", JSON.stringify({ device: "obsidian-iphone", until: Date.now() + 60_000 }));
  const calls = { n: 0 };
  const busy = await transcribePages(options(io, answer(["[ ] x"]), calls), [{ key: key(22), strokes: page(26, 1) }]);
  assert.deepEqual(busy, { status: "busy", device: "obsidian-iphone" });
  assert.equal(calls.n, 0);
  const empty = new NodeVaultIO(fs.mkdtempSync(path.join(os.tmpdir(), "vuoto-")));
  assert.equal((await transcribePages(options(empty, answer([]), calls), [{ key: key(22), strokes: page(26, 1) }])).status, "no-settings");
});

test("phone Obsidian: rename updates the links, properties are written as YAML", async () => {
  const { io } = vault();
  io.write("Me/Idea.md", "---\ntags:\n  - prova\n---\ntesto\n");
  io.write("Me/Altra.md", "vedi [[Idea]] e ![[Idea|qui]]\n");
  const app = new App(io, "Prova");
  const f = app.vault.getAbstractFileByPath("Me/Idea.md") as TFile;
  await app.fileManager.processFrontMatter(f, (fm) => fm.tags.push("nuovo"));
  assert.equal(io.read("Me/Idea.md"), "---\ntags:\n  - prova\n  - nuovo\n---\ntesto\n");
  await app.fileManager.renameFile(f, "Me/Idea bella.md");
  assert.equal(io.read("Me/Altra.md"), "vedi [[Idea bella]] e ![[Idea bella|qui]]\n");
  assert.equal(app.vault.getAbstractFileByPath("Me/Idea.md"), null);
  assert.ok(app.vault.getAbstractFileByPath("Me/Idea bella.md") instanceof TFile);
  await assert.rejects(app.vault.create("Me/Altra.md", "x"));
});

test("phone canvas: draws strokes into a real PNG", () => {
  const c = new SoftCanvas(40, 20);
  const ctx = c.getContext();
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(5, 10);
  ctx.lineTo(35, 10);
  ctx.stroke();
  assert.equal(c.data[(10 * 40 + 20) * 3], 0, "black in the middle of the line");
  assert.equal(c.data[(2 * 40 + 20) * 3], 255, "white away from it");
  const png = c.png();
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
});

test("engine: a time written inside the line makes it an appointment ('andare a mangiare alle 12:00')", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const log: string[] = [];
  const r = await transcribePages(options(io, answer(["[ ] andare a mangiare alle 12:00", "[ ] Andare 13:30 in palestra", "[ ] guardare minuto 1:26"]), calls, log), [{ key: key(23), strokes: page(26, 3) }]);
  assert.equal(r.status, "ok", log.join("\n"));
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.match(daily, /- \[ \] 12:00 andare a mangiare/, daily);
  assert.match(daily, /- \[ \] 13:30 Andare in palestra/, daily);
  assert.match(daily, /- \[ \] guardare minuto 1:26/, daily);
});

test("engine: a box or a time added later to a line already written updates that line (no second copy)", async () => {
  const { io } = vault();
  const answers = [answer(["mangia", "[ ] 23:00 lavoro"]), answer(["[ ] mangia alle 23:00"])];
  let n = 0;
  const log: string[] = [];
  const opts = {
    ...options(io, {}, { n: 0 }, log),
    request: async () => ({ status: 200, text: JSON.stringify({ content: [{ type: "text", text: JSON.stringify(answers[Math.min(n++, 1)]) }], usage: { input_tokens: 1, output_tokens: 1 } }) }),
  };
  const first = page(26, 2);
  assert.equal((await transcribePages(opts, [{ key: key(24), strokes: first }])).status, "ok", log.join("\n"));
  const more = [...first, word(at(26, 10), 30, 0), word(at(26, 10) + 1000, 39, 0)];
  assert.equal((await transcribePages(opts, [{ key: key(24), strokes: more }])).status, "ok", log.join("\n"));
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.match(daily, /- \[ \] 23:00 mangia\n/, daily);
  assert.doesNotMatch(daily, /^mangia$/m, daily);
  assert.equal(daily.match(/mangia/g)?.length, 1, daily);
});

test("engine: lines written today into yesterday's daily note (the page started yesterday) are for today", async () => {
  const { io } = vault();
  const answers = [answer(["[ ] dormire"]), answer(["[ ] 09:00 viaggiare", "[ ] esportare"])];
  let n = 0;
  const log: string[] = [];
  const opts = {
    ...options(io, {}, { n: 0 }, log),
    request: async () => ({ status: 200, text: JSON.stringify({ content: [{ type: "text", text: JSON.stringify(answers[Math.min(n++, answers.length - 1)]) }], usage: { input_tokens: 1, output_tokens: 1 } }) }),
  };
  const first = [word(at(26, 23, 16), 10, 0), word(at(26, 23, 16) + 1000, 19, 0)];
  assert.equal((await transcribePages(opts, [{ key: key(25), strokes: first }])).status, "ok", log.join("\n"));
  const more = [...first, word(at(27, 1, 18), 10, 2), word(at(27, 1, 18) + 1000, 19, 2)];
  assert.equal((await transcribePages(opts, [{ key: key(25), strokes: more }])).status, "ok", log.join("\n"));
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.match(daily, /- \[ \] dormire\n/, daily);
  assert.doesNotMatch(daily, /viaggiare|esportare/, daily);
  // scritte il 27: nella nota del 27, senza data (sono di quel giorno)
  const today = io.read("Daily/2026-10-27.md")!;
  assert.match(today, /- \[ \] 09:00 viaggiare\n/, today);
  assert.match(today, /- \[ \] esportare\n/, today);
  // altre righe lo stesso giorno: nello stesso blocco della nota del 27, non in uno nuovo
  answers.push(answer(["[ ] cucinare"]));
  n = 2;
  const third = [...more, word(at(27, 8, 5), 10, 4), word(at(27, 8, 5) + 1000, 19, 4)];
  assert.equal((await transcribePages(opts, [{ key: key(25), strokes: third }])).status, "ok", log.join("\n"));
  const again = io.read("Daily/2026-10-27.md")!;
  assert.match(again, /- \[ \] esportare\n- \[ \] cucinare/, again);
  assert.equal(again.match(/<!-- neopen:testo:/g)?.length, 1, again);
  assert.doesNotMatch(io.read("Daily/2026-10-26.md")!, /cucinare/);
  const s = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  assert.equal(s.daySegments["3_27_746_25"].length, 1);
});

test("engine: each line's writing time comes from the pen strokes inside it", async () => {
  const { timesOfLines } = await import("../plugin/src/transcribe/Transcriber");
  const strokes = [word(at(26, 23), 10, 0), word(at(26, 23) + 1000, 19, 0), word(at(27, 8), 10, 2), word(at(27, 8) + 1000, 19, 2)];
  const box = (row: number) => ({ minX: 9, minY: 19 + row * 6, maxX: 27, maxY: 23 + row * 6 });
  const t = timesOfLines([box(0), null, box(2)], strokes, 0);
  assert.equal(new Date(t[0]).getDate(), 26);
  assert.equal(new Date(t[1]).getDate(), 26, "no box: the line before");
  assert.equal(new Date(t[2]).getDate(), 27);
});

test("engine: settings overwritten by an old copy: the page finds its note again, and a tick finds its task", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const log: string[] = [];
  const first = page(26, 2);
  assert.equal((await transcribePages(options(io, answer(["[ ] fare set-up video", "[ ] volo per SF"]), calls, log), [{ key: key(22), strokes: first }])).status, "ok", log.join("\n"));
  // Obsidian on the PC saves its old copy: page 22 is forgotten
  const s = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  delete s.pageNotes["3_27_746_22"];
  io.write(".obsidian/plugins/neo-pen/data.json", JSON.stringify(s));
  // a tick on the page (same day): no new note, the task in the daily note is ticked
  const tick = [...first, word(at(26, 9, 50), 9, 0)];
  const r = await transcribePages(options(io, answer([], { checked_tasks: ["fare set-up video"] }), calls, log), [{ key: key(22), strokes: tick }]);
  assert.equal(r.status, "ok", log.join("\n"));
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.match(daily, /- \[x\] fare set-up video/, daily + "\n" + log.join("\n"));
  assert.ok(!fs.existsSync(path.join((io as any).root ?? "", "Me")) || !log.some((m) => /Creata la nota "/.test(m)), log.join("\n"));
  const after = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  assert.equal(after.pageNotes["3_27_746_22"].path, "Daily/2026-10-26.md");
});

test("engine: «task» read as the page title is the #task tag", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const log: string[] = [];
  const r = await transcribePages(options(io, answer(["[ ] chiamare"], { page_title: "task", page_tag: "" }), calls, log), [{ key: key(23), strokes: page(26, 1) }]);
  assert.equal(r.status, "ok", log.join("\n"));
  assert.match(io.read("Daily/2026-10-26.md") ?? "", /- \[ \] chiamare/, log.join("\n"));
  assert.ok(!log.some((m) => /Creata la nota "/.test(m)), log.join("\n"));
});

test("priority written with exclamation marks", async () => {
  const { bangPriority } = await import("../plugin/src/transcribe/claude");
  assert.equal(bangPriority("!!! chiamare Marco"), "chiamare Marco 🔺");
  assert.equal(bangPriority("chiamare Marco !!"), "chiamare Marco ⏫");
  assert.equal(bangPriority("chiamare Marco!"), "chiamare Marco 🔼");
  assert.equal(bangPriority("09:00 dentista !! 📅 2026-11-30"), "09:00 dentista 📅 2026-11-30 ⏫");
  assert.equal(bangPriority("fare la spesa"), "fare la spesa");
  // i punti esclamativi sulla carta decidono anche se la riga aveva già una priorità
  assert.equal(bangPriority("già 🔺 !"), "già 🔼");
  const { withPriority, priorityLevel } = await import("../plugin/src/transcribe/claude");
  assert.equal(withPriority("chiamare 🔼 📅 2026-12-20", 3), "chiamare 📅 2026-12-20 🔺");
  assert.equal(priorityLevel("chiamare ⏫"), 2);
});

test("handwriting from the app: info, options, add a written page as sample, remove it (only those keys change)", async () => {
  const { handwritingInfo, setHandwriting, addHandwritingSample, removeHandwritingSample } = await import("../plugin/src/phone/engine");
  const { io } = vault();
  const before = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  const info = handwritingInfo(io)!;
  assert.equal(info.refs.length, 0);
  assert.equal(info.enabled, true);
  assert.equal(info.max, 6, "all the samples (up to 6) unless chosen");
  assert.ok(info.scheme.length >= 8 && info.how.length >= 2);
  setHandwriting(io, { lang: "it", max: 9, enabled: false });
  const after = handwritingInfo(io)!;
  assert.equal(after.lang, "it");
  assert.equal(after.max, 6, "clamped to 1–6");
  assert.equal(after.enabled, false);
  assert.ok(after.scheme.some((s) => s.items.some((i) => i.includes("vituperabile"))));
  const strokes = [];
  for (let i = 0; i < 6; i++) strokes.push({ t: 1_780_000_000_000 + i, tip: 0, color: 0, pts: [100 + i * 20, 100, 500, 110 + i * 20, 130, 500, 120 + i * 20, 100, 500] });
  assert.equal(addHandwritingSample(io, { key: { section: 3, owner: 27, note: 746, page: 30 }, strokes }), true);
  const withRef = handwritingInfo(io)!;
  assert.deepEqual(withRef.refs.map((r) => r.id), ["3_27_746_30"]);
  const png = io.readBinary(withRef.refs[0].path)!;
  assert.deepEqual([...png.slice(1, 4)], [0x50, 0x4e, 0x47], "a real PNG in _alfabeto");
  removeHandwritingSample(io, "3_27_746_30");
  assert.equal(handwritingInfo(io)!.refs.length, 0);
  assert.equal(io.stat(withRef.refs[0].path), null);
  const disk = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  assert.equal(disk.apiKey, before.apiKey, "the rest of the settings untouched");
  assert.deepEqual(disk.rules, before.rules);
});

test("exclamation marks are priority, never text: app parser and quick-read daily lines", async () => {
  const { parseTaskLine, splitBangs } = await import("../src/core/tasks");
  const { addToDaily } = await import("../src/core/penInbox");
  assert.deepEqual(splitBangs("capire video prodotto !!!"), { text: "capire video prodotto", priority: 1 });
  assert.deepEqual(splitBangs("capire video prodotto!!!"), { text: "capire video prodotto", priority: 1 });
  assert.deepEqual(splitBangs("!! chiamare Marco"), { text: "chiamare Marco", priority: 2 });
  assert.equal(splitBangs("niente qui"), null);
  const t = parseTaskLine("- [ ] Guazola video Joseph !")!;
  assert.equal(t.title, "Guazola video Joseph");
  assert.equal(t.priority, 3);
  const out = addToDaily(null, [{ title: "capire video prodotto!!!", date: "" }], "2026-12-05", null);
  assert.ok(out.includes("capire video prodotto 🔺"), out);
  assert.ok(!out.includes("!!!"));
});

test("a retraced line is recognised (new ink on top of the old one), new writing is not", async () => {
  const { retracedShare } = await import("../plugin/src/transcribe/Transcriber");
  const line = (y: number, dx = 0) => ({ t: 1, tip: 0, color: 0, pts: Array.from({ length: 30 }, (_, i) => [10 + i * 0.3 + dx, y + Math.sin(i) * 0.3, 500]).flat() });
  assert.ok(retracedShare([line(20, 0.05)], [line(20)], 2) > 0.9);
  assert.ok(retracedShare([line(20, 15)], [line(20)], 2) < 0.1);
});

test("rename a notebook from the app: folder, base-title notes and links follow; handwritten titles stay", async () => {
  const { setNotebookName, notebookNames } = await import("../plugin/src/phone/engine");
  const { io } = vault();
  const data = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  data.notebooks = { "3_27_746": { start: "2026-10-17", path: "Me/Taccuino 17-10-2026" } };
  data.defaultTitle = "Quaderno {{quaderno}} - pagina {{pagina}}"; // salvato da una versione vecchia
  data.pageNotes = {
    "3_27_746_22": { path: "Me/Taccuino 17-10-2026/Quaderno 746 - pagina 22.md", drawing: false, auto: true },
    "3_27_746_17": { path: "Me/Taccuino 17-10-2026/Cortometraggio.md", drawing: false, title: "Cortometraggio" },
    "3_27_745_2": { path: "Me/Quaderno 745 - pagina 2.md", drawing: false, auto: true },
  };
  io.write(".obsidian/plugins/neo-pen/data.json", JSON.stringify(data));
  io.write("Me/Taccuino 17-10-2026/Quaderno 746 - pagina 22.md", "testo\n");
  io.write("Me/Taccuino 17-10-2026/Cortometraggio.md", "idea\n");
  io.write("Me/Quaderno 745 - pagina 2.md", "altro\n");
  io.write("Daily/2026-11-14.md", "### Attività\n- [ ] vedi [[Quaderno 746 - pagina 22]]\n");
  const logs: string[] = [];
  const n = await setNotebookName({ io, log: (m) => logs.push(m) }, "3_27_746", "Lavoro");
  assert.ok(n >= 2, logs.join("\n"));
  assert.ok(io.stat("Me/Lavoro/Lavoro - pagina 22.md"), "note renamed inside the renamed folder");
  assert.ok(io.stat("Me/Lavoro/Cortometraggio.md"), "handwritten title kept");
  assert.ok(io.stat("Me/Quaderno 745 - pagina 2.md"), "other notebook untouched");
  assert.ok(io.read("Daily/2026-11-14.md")!.includes("[[Lavoro - pagina 22]]"), io.read("Daily/2026-11-14.md")!);
  const after = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  assert.equal(after.pageNotes["3_27_746_22"].path, "Me/Lavoro/Lavoro - pagina 22.md");
  assert.equal(after.notebooks["3_27_746"].path, "Me/Lavoro");
  assert.deepEqual(after.notebookNamesApplied, { "3_27_746": "Lavoro" });
  assert.deepEqual(notebookNames(io), { "3_27_746": "Lavoro" });
  // back to the base name
  await setNotebookName({ io, log: () => {} }, "3_27_746", "");
  assert.ok(io.stat("Me/Taccuino 17-10-2026/Quaderno 746 - pagina 22.md"));
  assert.ok(io.read("Daily/2026-11-14.md")!.includes("[[Quaderno 746 - pagina 22]]"));
});

test("engine: a word read letter by letter but meaningless in the sentence is fixed by its meaning", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const log: string[] = [];
  const opts = options(io, answer(["[ ] volere il Golden Gate Bridge", "[ ] chiamare Marco"]), calls, log);
  const base = opts.request;
  opts.request = async (r?: { body?: string }) => {
    if (String(r?.body ?? "").includes("CONTEXT CHECK"))
      return {
        status: 200,
        // the second fix is not a look-alike word (a different name): refused
        text: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ fixes: [{ line: 0, from: "volere", to: "vedere" }, { line: 1, from: "Marco", to: "Luca" }] }) }], usage: { input_tokens: 10, output_tokens: 5 } }),
      };
    return base(r);
  };
  const r = await transcribePages(opts, [{ key: key(30), strokes: page(26, 2) }]);
  assert.equal(r.status, "ok", log.join("\n"));
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.match(daily, /- \[ \] vedere il Golden Gate Bridge/, daily);
  assert.match(daily, /- \[ \] chiamare Marco/);
  assert.ok(log.some((l) => l.includes("«volere» → «vedere»")), log.join("\n"));
});

test("engine: the stroke reading reaches Claude as a hint; when it fails, the page is transcribed as before", async () => {
  // readings arrive in the prompt
  {
    const { io } = vault();
    const calls = { n: 0 };
    const log: string[] = [];
    const bodies: string[] = [];
    const opts = options(io, answer(["[ ] vedere il Golden Gate Bridge", "[ ] chiamare Marco"]), calls, log) as ReturnType<typeof options> & { inkReader?: unknown };
    const base = opts.request;
    opts.request = async (r?: { body?: string }) => {
      bodies.push(String(r?.body ?? ""));
      return base(r);
    };
    const seen: { rows: number; lang: string }[] = [];
    opts.inkReader = async (rows: { strokes: number[][] }[], lang: { lang: string }) => {
      seen.push({ rows: rows.length, lang: lang.lang });
      return { status: "ok", rows: [["vedere il Golden Gate Bridge", "volere il Golden Gate Bridge"], ["chiamare Marco"]] };
    };
    const r = await transcribePages(opts as never, [{ key: key(30), strokes: page(26, 2) }]);
    assert.equal(r.status, "ok", log.join("\n"));
    assert.equal(seen[0]?.rows, 2);
    const main = bodies.find((b) => b.includes("STROKE RECOGNIZER"));
    assert.ok(main, "hint missing");
    assert.ok(main!.includes("vedere il Golden Gate Bridge | volere il Golden Gate Bridge"));
    assert.ok(log.some((l) => l.startsWith("Lettura dai tratti: 2 righe")), log.join("\n"));
    assert.match(io.read("Daily/2026-10-26.md")!, /- \[ \] vedere il Golden Gate Bridge/);
  }
  // reader broken, or model still downloading: same transcription, no hint
  for (const reader of [
    async () => {
      throw new Error("modulo rotto");
    },
    async () => ({ status: "downloading", rows: [] }),
  ]) {
    const { io } = vault();
    const calls = { n: 0 };
    const log: string[] = [];
    const bodies: string[] = [];
    const opts = options(io, answer(["[ ] chiamare Marco"]), calls, log) as ReturnType<typeof options> & { inkReader?: unknown };
    const base = opts.request;
    opts.request = async (r?: { body?: string }) => {
      bodies.push(String(r?.body ?? ""));
      return base(r);
    };
    opts.inkReader = reader;
    const r = await transcribePages(opts as never, [{ key: key(30), strokes: page(26, 1) }]);
    assert.equal(r.status, "ok", log.join("\n"));
    assert.ok(!bodies.some((b) => b.includes("STROKE RECOGNIZER")));
    assert.ok(log.some((l) => /Lettura dai tratti/.test(l)), log.join("\n"));
    assert.match(io.read("Daily/2026-10-26.md")!, /- \[ \] chiamare Marco/);
  }
});

test("engine: a word corrected by hand in the note is learned and told to Claude next time", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const log: string[] = [];
  const bodies: string[] = [];
  const opts = options(io, answer(["[ ] volere il Golden Gate Bridge", "[ ] chiamare Marco"], { line_boxes: [[10, 10, 300, 40], [10, 60, 300, 90]] }), calls, log);
  const base = opts.request;
  opts.request = async (r?: { body?: string }) => {
    bodies.push(String(r?.body ?? ""));
    return base(r);
  };
  const first = await transcribePages(opts, [{ key: key(30), strokes: page(26, 2) }]);
  assert.equal(first.status, "ok", log.join("\n"));
  const path = "Daily/2026-10-26.md";
  io.write(path, io.read(path)!.replace("volere il Golden", "vedere il Golden"));
  bodies.length = 0;
  // more writing on the same page, a bit later
  const more = page(26, 3);
  const r = await transcribePages(opts, [{ key: key(30), strokes: more }]);
  assert.equal(r.status, "ok", log.join("\n"));
  assert.ok(log.some((l) => l.includes("Imparato dalle tue correzioni: «volere» → «vedere»")), log.join("\n"));
  assert.ok(bodies.some((b) => b.includes("volere → vedere")), "not in the prompt");
  const data = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  assert.equal(data.learned.volere.to, "vedere");
});

test("engine: image and pen movement disagree on a word → re-read enlarged; still unsure → highlighted", async () => {
  for (const [said, expect] of [
    ["vedere", /- \[ \] vedere il Golden Gate Bridge/],
    ["?", /- \[ \] ==volere== il Golden Gate Bridge/],
  ] as const) {
    const { io } = vault();
    const calls = { n: 0 };
    const log: string[] = [];
    const opts = options(io, answer(["[ ] volere il Golden Gate Bridge", "[ ] chiamare Marco"]), calls, log) as ReturnType<typeof options> & { inkReader?: unknown };
    const base = opts.request;
    let zoomImages = 0;
    opts.request = async (r?: { body?: string }) => {
      const body = String(r?.body ?? "");
      if (body.includes("ZOOM CHECK")) {
        zoomImages = (body.match(/"type":"image"/g) ?? []).length;
        return { status: 200, text: JSON.stringify({ content: [{ type: "text", text: JSON.stringify({ answers: [{ i: 0, word: said }] }) }], usage: { input_tokens: 10, output_tokens: 5 } }) };
      }
      return base(r);
    };
    opts.inkReader = async () => ({ status: "ok", rows: [["vedere il Golden Gate Bridge"], ["chiamare Marco"]] });
    const r = await transcribePages(opts as never, [{ key: key(30), strokes: page(26, 2) }]);
    assert.equal(r.status, "ok", log.join("\n"));
    assert.equal(zoomImages, 1, log.join("\n"));
    const daily = io.read("Daily/2026-10-26.md")!;
    assert.match(daily, expect, daily);
    assert.match(daily, /- \[ \] chiamare Marco/);
  }
});

test("engine: a diagram tagged #diagramma comes as Mermaid and a formula as LaTeX, intact in the note", async () => {
  const { io } = vault();
  const calls = { n: 0 };
  const log: string[] = [];
  const mermaid = "```mermaid\nflowchart TD\n  A[Idea] --> B[Prova]\n  B -->|ok| C[Lancio]\n```";
  const opts = options(io, answer(["[ ] studiare $$ E = mc^2 $$", mermaid, "[ ] chiamare Marco"]), calls, log);
  const r = await transcribePages(opts, [{ key: key(30), strokes: page(26, 3) }]);
  assert.equal(r.status, "ok", log.join("\n"));
  const daily = io.read("Daily/2026-10-26.md")!;
  assert.ok(daily.includes(mermaid), daily);
  assert.ok(daily.includes("$$ E = mc^2 $$"), daily);
  assert.match(daily, /- \[ \] chiamare Marco/);
});

test("engine: diagrams become Mermaid only with the switch on (off = sketches stay drawings)", async () => {
  for (const on of [false, true]) {
    const { io } = vault();
    const p = ".obsidian/plugins/neo-pen/data.json";
    if (on) io.write(p, JSON.stringify({ ...JSON.parse(io.read(p)!), diagramsAsMermaid: true }));
    const calls = { n: 0 };
    const log: string[] = [];
    const bodies: string[] = [];
    const opts = options(io, answer(["[ ] chiamare Marco"]), calls, log);
    const base = opts.request;
    opts.request = async (r?: { body?: string }) => {
      bodies.push(String(r?.body ?? ""));
      return base(r);
    };
    assert.equal((await transcribePages(opts, [{ key: key(30), strokes: page(26, 1) }])).status, "ok", log.join("\n"));
    const main = bodies.find((b) => b.includes("You transcribe handwritten"))!;
    assert.equal(main.includes("DIAGRAM AS MERMAID"), on);
  }
});

test("engine: a word that makes no sense is re-read enlarged with the samples (even without the stroke reading)", async () => {
  for (const [said, expect] of [
    ["girarli", /ricevere feedbacks da Joseph e girarli a Davide/],
    ["?", /ricevere feedbacks da Joseph e ==gina== a Davide/],
  ] as const) {
    const { io } = vault();
    const calls = { n: 0 };
    const log: string[] = [];
    const opts = options(io, answer(["[ ] farsi pagare ola LW", "[ ] ricevere feedbacks da Joseph e gina a Davide"], { line_boxes: [[10, 10, 300, 40], [10, 60, 300, 90]] }), calls, log);
    const base = opts.request;
    let zoomBody = "";
    opts.request = async (r?: { body?: string }) => {
      const body = String(r?.body ?? "");
      const reply = (o: unknown) => ({ status: 200, text: JSON.stringify({ content: [{ type: "text", text: JSON.stringify(o) }], usage: { input_tokens: 10, output_tokens: 5 } }) });
      if (body.includes("CONTEXT CHECK")) return reply({ fixes: [{ line: 0, from: "ola", to: "da" }], doubts: [{ line: 1, word: "gina", options: ["girarli"] }] });
      if (body.includes("ZOOM CHECK")) {
        zoomBody = body;
        return reply({ answers: [{ i: 0, word: said }] });
      }
      return base(r);
    };
    const r = await transcribePages(opts, [{ key: key(30), strokes: page(26, 2) }]);
    assert.equal(r.status, "ok", log.join("\n"));
    const asked = JSON.stringify(JSON.parse(zoomBody).messages[0].content.filter((c: { type: string }) => c.type === "text"));
    assert.ok(asked.includes('\\"gina\\" — or \\"girarli\\"'), asked);
    const daily = io.read("Daily/2026-10-26.md")!;
    assert.match(daily, /farsi pagare da LW/, daily);
    assert.match(daily, expect, daily);
  }
});


test("engine: exclamation marks added later next to a written task change its priority (also on the second row of a task)", async () => {
  // the second task goes on two rows ("ricevere feedbacks da Joseph e girarli / a Davide"), "!!" after "Davide";
  // with the rows recorded as now (top and bottom of the line) and as before this version (only the middle)
  for (const old of [false, true]) {
    const { io } = vault();
    const calls = { n: 0 };
    const log: string[] = [];
    // pixel boxes of the rendered page (1 unit = 24 px, origin at 8.5/18.5): row r is at y 20 + 6r
    const px = (row0: number, row1: number) => [36, (20 + 6 * row0 - 18.5) * 24, 516, (21.6 + 6 * row1 - 18.5) * 24];
    const opts = options(io, answer(["[ ] chiamare Marco", "[ ] ricevere feedbacks da Joseph e girarli a Davide"], { line_boxes: [px(0, 0), px(1, 2)] }), calls, log);
    // short "words" (letters as tall as they are wide), six per row
    const w = (t0: number, x: number, row: number) => {
      const pts: number[] = [];
      for (let i = 0; i < 6; i++) pts.push(x + i * 0.5, 20 + row * 6 + (i % 2 ? 1.6 : 0), 500);
      return { t: t0, tip: 0, color: 0, pts };
    };
    const first = [];
    for (let r = 0; r < 3; r++) for (let k = 0; k < (r === 2 ? 2 : 6); k++) first.push(w(at(26, 9, 30) + r * 10_000 + k * 1000, 10 + k * 3.5, r));
    assert.equal((await transcribePages(opts, [{ key: key(30), strokes: first }])).status, "ok", log.join("\n"));
    if (old) {
      const p = ".obsidian/plugins/neo-pen/data.json";
      const d = JSON.parse(io.read(p)!);
      for (const r of d.lineRows["3_27_746_30"]) {
        delete r.y0;
        delete r.y1;
      }
      io.write(p, JSON.stringify(d));
    }
    const before = calls.n;
    // two hours later: "!!" after "a Davide" (third row)
    const t = at(26, 11, 30);
    const bar = (x: number, k: number) => ({ t: t + k, tip: 0, color: 0, pts: [x, 31.7, 500, x + 0.02, 32.2, 500, x + 0.03, 32.7, 500, x + 0.04, 33.1, 500] });
    const dot = (x: number, k: number) => ({ t: t + k, tip: 0, color: 0, pts: [x + 0.03, 33.5, 400] });
    const bangs = [bar(16, 0), dot(16, 300), bar(16.7, 600), dot(16.7, 900)];
    const r = await transcribePages(opts, [{ key: key(30), strokes: [...first, ...bangs] }]);
    assert.equal(r.status, "ok", log.join("\n"));
    const daily = io.read("Daily/2026-10-26.md")!;
    assert.match(daily, /- \[ \] ricevere feedbacks da Joseph e girarli a Davide ⏫/, `${old ? "old rows" : "new rows"}\n` + daily + "\n" + log.join("\n"));
    assert.match(daily, /- \[ \] chiamare Marco\n/, daily);
    assert.equal(calls.n, before, "no new reading of the page for a priority");
    assert.ok(log.some((l) => l.startsWith("Priorità scritta sulla carta (!!)")), log.join("\n"));
  }
});

test("engine: a #tag with a template, read after the note was made (title first, tag later): the note is remade with the template", async () => {
  const { io } = vault();
  io.write("Templates/Taccuino.md", "---\ncssclasses:\n  - page-manila\n---\n## Corpo:\n\n");
  const log: string[] = [];
  const calls = { n: 0 };
  const opts = options(io, answer(["Montare Launch Video"], { tags: [], page_tag: "", page_title: "Cato" }), calls, log);
  const w = (t0: number, x: number, row: number) => {
    const pts: number[] = [];
    for (let i = 0; i < 6; i++) pts.push(x + i * 0.5, 20 + row * 6 + (i % 2 ? 1.6 : 0), 500);
    return { t: t0, tip: 0, color: 0, pts };
  };
  const first = [w(at(26, 9), 10, 0), w(at(26, 9) + 1000, 14, 0)];
  assert.equal((await transcribePages(opts, [{ key: key(25), strokes: first }])).status, "ok", log.join("\n"));
  const later = options(io, answer(["Devo: trovare musica"], { tags: ["taccuino"], page_tag: "taccuino", page_title: "Cato" }), calls, log);
  const r = await transcribePages(later, [{ key: key(25), strokes: [...first, w(at(27, 9), 10, 1), w(at(27, 9) + 1000, 14, 1)] }]);
  assert.equal(r.status, "ok", log.join("\n"));
  const data = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  const note = io.read(data.pageNotes["3_27_746_25"].path)!;
  assert.match(note, /cssclasses:\n {2}- page-manila/, note + "\n" + log.join("\n"));
  assert.match(note, /## Corpo:/);
  assert.match(note, /Montare Launch Video\nDevo: trovare musica/, note);
  assert.ok(!log.some((l) => l.includes("non riesco a spostarla")), log.join("\n"));
  assert.ok(data.pageNotes["3_27_746_25"].path.endsWith("/Cato.md"), data.pageNotes["3_27_746_25"].path);
});

test("engine: a #tag written alone at the bottom, with title and text arriving hours later: the tag goes to the new part (template), not to the part above", async () => {
  const { io } = vault();
  io.write("Templates/Giochi.md", "---\ncssclasses:\n  - giochi\n---\nCorpo:\n\n");
  const log: string[] = [];
  const calls = { n: 0 };
  const w = (t0: number, x: number, row: number) => {
    const pts: number[] = [];
    for (let i = 0; i < 6; i++) pts.push(x + i * 0.5, 20 + row * 6 + (i % 2 ? 1.6 : 0), 500);
    return { t: t0, tip: 0, color: 0, pts };
  };
  const px = (row: number) => [36, (20 + 6 * row - 18.5) * 24, 516, (21.6 + 6 * row - 18.5) * 24];
  const run = (lines: string[], boxes: number[][], extra: object, strokes: ReturnType<typeof w>[]) =>
    transcribePages(options(io, answer(lines, { tags: [], page_tag: "", page_title: "Cato", line_boxes: boxes, ...extra }), calls, log), [{ key: key(25), strokes }]);
  const a = [w(at(26, 9), 10, 0), w(at(26, 9) + 1000, 14, 0), w(at(26, 9) + 2000, 10, 1), w(at(26, 9) + 3000, 14, 1)];
  assert.equal((await run(["Montare video", "Devo: trovare musica"], [px(0), px(1)], {}, a)).status, "ok", log.join("\n"));
  // an hour later: only "#giochi" under it
  const b = [w(at(26, 10), 10, 3), w(at(26, 10) + 1000, 14, 3)];
  assert.equal((await run(["#giochi →"], [px(3)], { tags: ["giochi"] }, [...a, ...b])).status, "ok", log.join("\n"));
  const data1 = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  const cato = data1.pageNotes["3_27_746_25"].path;
  // (the fake answer's pixel boxes don't follow the page image: put the tag row where its strokes are, as Claude does)
  const tagRow = data1.lineRows["3_27_746_25"].find((r: { text: string }) => r.text.includes("giochi"));
  Object.assign(tagRow, { y: 38.8, y0: 38, y1: 39.6 });
  io.write(".obsidian/plugins/neo-pen/data.json", JSON.stringify(data1));
  assert.match(io.read(cato)!, /#giochi/, "the lone tag is written for now\n" + io.read(cato) + "\n" + log.join("\n"));
  // three hours later: the title and the text under the tag
  const c = [w(at(26, 13), 10, 4), w(at(26, 13) + 1000, 14, 4), w(at(26, 13) + 2000, 10, 5), w(at(26, 13) + 3000, 14, 5)];
  const r = await run(["== tastiera #giochi", "stampato con filamento metallico scuro."], [px(4), px(5)], { title_tags: [{ title: "tastiera", tag: "giochi" }] }, [...a, ...b, ...c]);
  assert.equal(r.status, "ok", log.join("\n"));
  const catoNow = io.read(cato)!;
  assert.ok(!/#giochi/.test(catoNow), catoNow + "\n" + log.join("\n"));
  assert.ok(!/- giochi/.test(catoNow), "tag gone from the properties too\n" + catoNow);
  assert.match(catoNow, /Montare video\nDevo: trovare musica/);
  const data = JSON.parse(io.read(".obsidian/plugins/neo-pen/data.json")!);
  const other = Object.entries(data.pageNotes as Record<string, { path: string }>).find(([k]) => k.startsWith("3_27_746_25~"));
  assert.ok(other, JSON.stringify(data.pageNotes) + "\n" + log.join("\n"));
  const note = io.read(other![1].path)!;
  assert.match(note, /cssclasses:\n {2}- giochi/, note + "\n" + log.join("\n"));
  assert.match(note, /stampato con filamento metallico scuro\./, note);
  assert.ok(log.some((l) => l.includes("era la testata della parte nuova")), log.join("\n"));
});
