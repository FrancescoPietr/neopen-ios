import assert from "node:assert/strict";
import { test } from "node:test";
import { eventLinks, linkLabel, linksIn } from "../src/core/eventLinks";

test("Google Meet nelle note (evento di Google Calendar)", () => {
  const l = eventLinks({
    url: null,
    location: null,
    notes: "Partecipa con Google Meet: https://meet.google.com/abc-defg-hij\nOppure chiama: +1 555 0100\nDoc: https://docs.google.com/document/d/x",
  });
  assert.equal(l.join, "https://meet.google.com/abc-defg-hij");
  assert.equal(l.isCall, true);
  assert.equal(l.place, null);
  assert.deepEqual(l.others, ["https://docs.google.com/document/d/x"]);
});

test("Zoom come luogo, senza indirizzo", () => {
  const l = eventLinks({ location: "https://us02web.zoom.us/j/123456?pwd=abc", notes: "" });
  assert.equal(l.join, "https://us02web.zoom.us/j/123456?pwd=abc");
  assert.equal(l.isCall, true);
  assert.equal(l.place, null);
});

test("Teams: il nome del servizio come luogo non è un indirizzo", () => {
  const l = eventLinks({ location: "Microsoft Teams Meeting", notes: "Join: <https://teams.microsoft.com/l/meetup-join/19%3ameeting>" });
  assert.equal(l.join, "https://teams.microsoft.com/l/meetup-join/19%3ameeting");
  assert.equal(l.place, null);
});

test("indirizzo e chiamata insieme", () => {
  const l = eventLinks({ location: "Via Roma 1, Milano", notes: "meet.google.com/xyz-abcd-efg" });
  assert.equal(l.join, "https://meet.google.com/xyz-abcd-efg");
  assert.equal(l.place, "Via Roma 1, Milano");
});

test("solo un indirizzo", () => {
  const l = eventLinks({ location: "Golden Gate Bridge, San Francisco", notes: "porta la giacca" });
  assert.equal(l.join, null);
  assert.equal(l.place, "Golden Gate Bridge, San Francisco");
});

test("link dell'evento che non è una chiamata", () => {
  const l = eventLinks({ url: "https://example.com/evento", location: "", notes: "" });
  assert.equal(l.join, "https://example.com/evento");
  assert.equal(l.isCall, false);
});

test("niente link nelle note normali come pulsante", () => {
  const l = eventLinks({ notes: "vedi https://example.com/menu." });
  assert.equal(l.join, null);
  assert.deepEqual(l.others, ["https://example.com/menu"]);
});

test("punteggiatura attorno ai link", () => {
  assert.deepEqual(linksIn("(https://a.com/x), www.b.it."), ["https://a.com/x", "https://www.b.it"]);
  assert.equal(linkLabel("https://meet.google.com/a"), "Google Meet");
});

test("la scheda: link della chiamata che riapre l'app", async () => {
  const { comingEvents } = await import("../src/core/lockCard");
  const now = new Date(2026, 11, 7, 10).getTime();
  const [e] = comingEvents([{ title: "Riunione", start: new Date(2026, 11, 7, 11), end: new Date(2026, 11, 7, 12), allDay: false, color: "#000", join: "https://meet.google.com/a-b-c", isCall: true }], now);
  assert.equal(e.join, "neotransfer://partecipa?u=https%3A%2F%2Fmeet.google.com%2Fa-b-c");
});
