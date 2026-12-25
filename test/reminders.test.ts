import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_REMINDERS, planAlerts } from "../src/core/reminders";
import { parseTasks, formatTaskLine, toggleLines } from "../src/core/tasks";

const now = new Date(2026, 9, 26, 8, 0).getTime(); // lun 26/10 08:00
const tasks = parseTasks(
  [
    "- [ ] 18:00 Palestra",
    "- [ ] completare App",
    "- [ ] chiamare Marco ⏰ 2026-10-26 10:30 ⏰ 2026-10-27 9:00",
    "- [x] fatto ✅ 2026-10-26",
  ].join("\n"),
  { path: "Daily/2026-10-26.md", dailyDate: "2026-10-26" }
);

test("⏰ on a task line is read and written back", () => {
  const t = tasks.find((x) => x.title === "chiamare Marco")!;
  assert.deepEqual(t.reminders, ["2026-10-26 10:30", "2026-10-27 09:00"]);
  assert.equal(formatTaskLine({ ...t, done: false }, "", true), "- [ ] chiamare Marco ⏰ 2026-10-26 10:30 ⏰ 2026-10-27 09:00");
  const rec = parseTasks("- [ ] palestra 🔁 every day ⏰ 2026-10-26 07:00 📅 2026-10-26", { path: "x.md" })[0];
  assert.equal(rec.recurrence, "every day");
  assert.match(toggleLines(rec, "2026-10-26")[0], /⏰ 2026-10-27 07:00 📅 2026-10-27$/);
});

test("alerts: events before, timed tasks at the time, own times, one summary of the day", () => {
  const events = [
    { key: "e1", title: "Dentista", start: new Date(2026, 9, 26, 15, 0).getTime(), end: new Date(2026, 9, 26, 16, 0).getTime(), allDay: false },
    { key: "e2", title: "Compleanno", start: new Date(2026, 9, 27).getTime(), end: new Date(2026, 9, 28).getTime(), allDay: true },
    { key: "e3", title: "Riunione", start: new Date(2026, 9, 26, 11, 0).getTime(), end: new Date(2026, 9, 26, 12, 0).getTime(), allDay: false },
  ];
  const a = planAlerts(tasks, events, DEFAULT_REMINDERS, { e3: [60, 0] }, now);
  const at = (x: (typeof a)[number]) => new Date(x.at).toTimeString().slice(0, 5) + " " + x.title;
  assert.deepEqual(a.filter((x) => new Date(x.at).getDate() === 26).map(at), [
    "09:00 Oggi hai 1 attività",
    "10:00 Riunione",
    "10:30 chiamare Marco",
    "11:00 Riunione",
    "14:45 Dentista",
    "18:00 Palestra",
  ]);
  assert.equal(a.find((x) => x.title === "Dentista")!.body, "tra 15 min · 15:00–16:00");
  assert.ok(a.some((x) => x.title === "chiamare Marco" && new Date(x.at).getDate() === 27));
  // ids change only when the alert changes
  assert.equal(planAlerts(tasks, events, DEFAULT_REMINDERS, { e3: [60, 0] }, now)[0].id, a[0].id);
  assert.deepEqual(planAlerts(tasks, events, { ...DEFAULT_REMINDERS, on: false }, {}, now), []);
});

test("nudges: every N minutes in the hours chosen, the most urgent task as title, nothing when all is done", async () => {
  const { planNudges, urgentOrder } = await import("../src/core/reminders");
  const list = parseTasks(
    [
      "- [ ] comprare regalo Amedeo 📅 2026-10-26",
      "- [ ] comprare regalo Nene ⏫ 📅 2026-10-26",
      "- [ ] inviare preventivo 🔼 📅 2026-10-25",
      "- [ ] 18:00 palestra 📅 2026-10-26",
      "- [x] fatto 📅 2026-10-26",
      "- [ ] domani 📅 2026-10-27",
    ].join("\n"),
    { path: "@app/Attività.md" }
  );
  assert.deepEqual(urgentOrder(list, "2026-10-26").map((t) => t.title), ["comprare regalo Nene", "inviare preventivo", "comprare regalo Amedeo"]);
  const at10 = new Date(2026, 9, 26, 10, 10).getTime();
  const n = planNudges(list, { nudgeEvery: 60, nudgeFrom: 9, nudgeTo: 12 }, at10);
  // today 11:00 and 12:00, tomorrow 9..12 (the late ones are still there tomorrow)
  assert.deepEqual(n.map((x) => new Date(x.at).toTimeString().slice(0, 5) + " " + x.ref), [
    "11:00 2026-10-26",
    "12:00 2026-10-26",
    "09:00 2026-10-27",
    "10:00 2026-10-27",
    "11:00 2026-10-27",
    "12:00 2026-10-27",
    "09:00 2026-10-28",
    "10:00 2026-10-28",
    "11:00 2026-10-28",
    "12:00 2026-10-28",
  ]);
  assert.equal(n[0].title, "comprare regalo Nene");
  assert.equal(n[0].body, "!! · e altre 2 da fare oggi");
  assert.ok(n.every((x) => x.kind === "nudge" && x.id.startsWith("np-")));
  assert.equal(planNudges(list, { nudgeEvery: 15, nudgeFrom: 9, nudgeTo: 21 }, at10, 24).length, 24, "at most the limit");
  assert.deepEqual(planNudges(list, { nudgeEvery: 0, nudgeFrom: 9, nudgeTo: 21 }, at10), [], "off");
  assert.deepEqual(planNudges(list.map((t) => ({ ...t, done: true })), { nudgeEvery: 30, nudgeFrom: 9, nudgeTo: 21 }, at10), [], "all done");
});

test("nudges: hours written with minutes (7:30 → 22:15), from midnight to 23:59", async () => {
  const { planNudges } = await import("../src/core/reminders");
  const list = parseTasks("- [ ] comprare il pane 📅 2026-10-26", { path: "@app/Attività.md" });
  const early = new Date(2026, 9, 26, 0, 0).getTime() - 60_000;
  const times = (from: number, to: number, every: number) =>
    planNudges(list, { nudgeEvery: every, nudgeFrom: from, nudgeTo: to }, early, 200).filter((x) => x.ref === "2026-10-26").map((x) => new Date(x.at).toTimeString().slice(0, 5));
  assert.deepEqual(times(7.5, 22.25, 180), ["07:30", "10:30", "13:30", "16:30", "19:30"]);
  const all = times(0, 23 + 59 / 60, 60);
  assert.equal(all[0], "00:00");
  assert.equal(all[all.length - 1], "23:00");
  assert.equal(all.length, 24);
});
