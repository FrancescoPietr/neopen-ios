// Everything the app shows outside itself, kept up to date together: the widgets (widget.json in the App Group),
// the alerts, and the Live Activity on the lock screen (coming appointments with a countdown, tasks of today).
// Called when the agenda changes, when the app comes back on screen, after the pen wrote something, when settings or
// the look change. Ticks made on the widget (toggles.json) are applied to the vault first.
import { AppState } from "react-native";
import NeoPenBle from "../../modules/neopen-ble";
import { PlannedAlert, ReminderEvent } from "../core/reminders";
import { comingEvents, joinLink, todayTasks, uniqueEvents } from "../core/lockCard";
import { VaultTask, ymd } from "../core/tasks";
import { drawings } from "../ui/theme/drawings";
import { T, theme } from "../ui/theme/theme";
import { CalEvent, agenda } from "./agenda";
import { alerts, eventKey } from "./alerts";

/** I colori della priorità (gli stessi dell'app e dei widget); la 4 (nessuna) resta col colore normale. */
/** The priority colors of the look (Aspetto → Colori), also on the lock screen. */
const PRIORITY_HEX: Record<number, string> = {
  get 1() {
    return T.prio1;
  },
  get 2() {
    return T.prio2;
  },
  get 3() {
    return T.prio3;
  },
};

const taskKey = (t: VaultTask) => `${t.file}|${t.title}|${t.date ?? ""}|${t.time ?? ""}`;
const hm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

let timer: ReturnType<typeof setTimeout> | null = null;
let running: Promise<void> = Promise.resolve();

function look() {
  const pick = (id: string) => drawings.get(id)?.strokes;
  return {
    paper: T.paper,
    ink: T.ink,
    soft: T.inkSoft,
    faint: T.faint,
    line: T.line,
    accent: T.accent,
    red: T.red,
    hand: T.hand,
    profile: drawings.get("rule")?.profile ?? null,
    drawings: Object.fromEntries(["check.empty", "check.done", "today", "dot", "nav.prev", "nav.next", "log", "tab.calendar"].map((id) => [id, pick(id)]).filter(([, v]) => v)),
    ...sketchbook(),
    sheet: T.sheet,
    prio1: T.prio1,
    prio2: T.prio2,
    prio3: T.prio3,
  };
}

/** The sketchbook style, also in the widgets and on the lock screen: paper with its ruling, grain and collage, the pen, the marker. */
function sketchbook() {
  return { sketch: T.sketch, dark: T.dark, pattern: T.look.pattern, rule: T.rule, pen: T.pen, highlight: T.highlight, bg1: T.bg1, bg3: T.bg3 };
}

/** Ticks made on the widget, applied to the vault. */
async function applyWidgetToggles(tasks: VaultTask[]): Promise<boolean> {
  let list: { key: string; done: string }[] = [];
  try {
    list = JSON.parse(NeoPenBle.readShared("toggles.json") ?? "[]");
  } catch {
    list = [];
  }
  if (!list.length) return false;
  NeoPenBle.writeShared("toggles.json", "[]");
  let changed = false;
  // the last tick of each task wins
  const last = new Map(list.map((x) => [x.key, x.done === "1"]));
  for (const [key, done] of last) {
    const t = tasks.find((x) => taskKey(x) === key);
    if (t && t.done !== done) {
      await agenda.toggle(t);
      changed = true;
    }
  }
  return changed;
}

function writeWidgets(tasks: VaultTask[], events: CalEvent[]): void {
  const today = ymd(new Date());
  const horizon = ymd(new Date(Date.now() + 15 * 86_400_000));
  const monthStart = ymd(new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  // quello che è già fatto (attività spuntate, impegni con ✓) non compare: nel widget resta solo quello da fare
  const wanted = tasks.filter((t) => !t.done && (!t.date || t.date <= horizon || (t.date >= monthStart && t.date <= horizon)));
  const data = {
    updated: Date.now(),
    look: look(),
    events: uniqueEvents(events.filter((e) => !/^\s*✓/.test(e.title))).map((e) => ({
      key: eventKey(e),
      title: e.title.replace(/^\s*✓\s*/, ""),
      start: e.start.getTime(),
      end: e.end.getTime(),
      allDay: e.allDay,
      color: e.color,
      done: /^\s*✓/.test(e.title),
      ...(e.join && e.isCall ? { join: joinLink(e.join) } : {}),
    })),
    // days with something to do, for the dots of the month (also months away)
    taskDays: [...new Set(tasks.filter((t) => !t.done && t.date).map((t) => t.date as string))].sort(),
    tasks: wanted.slice(0, 200).map((t) => ({ key: taskKey(t), title: t.title, date: t.date, time: t.time, done: t.done, priority: t.priority })),
  };
  NeoPenBle.writeShared("widget.json", JSON.stringify(data));
  NeoPenBle.reloadWidgets();
}

function baseState() {
  return { paper: T.paper, ink: T.ink, soft: T.inkSoft, accent: T.accent, hand: T.hand, ...sketchbook() };
}

/** One update of the lock screen card at a time: two at once both found no card and both started one. */
let liveQueue: Promise<void> = Promise.resolve();
/** La scheda come è stata mandata l'ultima volta (per i promemoria: in grande per un momento, poi com'era). */
let lastLive: { id: string; json: string; stale: number } | null = null;
let liveOffNoted = false;

function updateLive(tasks: VaultTask[], events: CalEvent[], onScreen: boolean): Promise<void> {
  const next = liveQueue.then(() => updateLiveNow(tasks, events, onScreen)).catch(() => undefined);
  liveQueue = next;
  return next;
}

async function updateLiveNow(tasks: VaultTask[], events: CalEvent[], onScreen: boolean): Promise<void> {
  if (!NeoPenBle.liveEnabled()) {
    if (lastLive !== null || !liveOffNoted) agenda.log("Scheda dello schermo bloccato: le «Attività in tempo reale» di NeoTransfer sono spente nelle Impostazioni di iPhone.");
    liveOffNoted = true;
    lastLive = null;
    return;
  }
  const s = alerts.get();
  const LIVE_TASKS = 24;
  const existing = NeoPenBle.liveList();
  // the two separate ones of the previous version, and the cards iOS ended (after 8 hours) but still shows: away, so
  // there is always one card only
  for (const a of existing) if (a.kind !== "today" || a.state === "ended") await NeoPenBle.liveEnd(a.id, 0);
  // una scheda di prima dell'ultimo riavvio: iOS non la mostra più ma può ancora darla per attiva (aggiornarla non
  // fa comparire niente). Con l'app aperta la si sostituisce con una nuova; in sottofondo non si può crearne una
  // (iOS non lo permette), quindi intanto resta com'è.
  const old = onScreen ? existing.filter((x) => x.kind === "today" && x.state === "old") : [];
  for (const a of old) await NeoPenBle.liveEnd(a.id, 0);
  if (old.length) agenda.log("Scheda dello schermo bloccato: quella di prima del riavvio del telefono non si vedeva più, ne metto una nuova.");
  const live = existing.filter((x) => x.kind === "today" && x.state !== "ended" && !old.includes(x));
  // more than one (an older version, or two started together): the first stays, the others go
  for (const a of live.slice(1)) await NeoPenBle.liveEnd(a.id, 0);
  const cur = live[0];

  // the card shows at most two appointments with tasks: only those carry the link of the call (the data of the card
  // must stay small, iOS refuses a too big one)
  const evs = (s.countdown ? comingEvents(events).slice(0, 5) : []).map((e, i) => (i < 2 ? e : { ...e, join: undefined }));
  const t = s.todayCard ? todayTasks(tasks) : { open: [], done: 0, total: 0 };
  if (!evs.length && !t.open.length) {
    if (cur) await NeoPenBle.liveEnd(cur.id, 0);
    lastLive = null;
    return;
  }
  const subtitle = s.todayCard && t.total ? `${t.done} di ${t.total} fatte` : evs.length === 1 ? "1 impegno" : `${evs.length} impegni`;
  const now = Date.now();
  const state = {
    kind: "today",
    title: "Oggi",
    subtitle,
    start: now,
    end: now,
    color: T.accent,
    // il colore della priorità (come nell'app e nei widget): il cerchio del task sul blocco schermo
    // tutte le attività da fare (le urgenti la scheda le disegna più grandi, le altre piccole su due colonne)
    items: t.open.slice(0, LIVE_TASKS).map((x) => ({
      title: x.title.length > 48 ? `${x.title.slice(0, 47)}…` : x.title,
      time: x.time ?? "",
      done: false,
      ...(PRIORITY_HEX[x.priority] ? { color: PRIORITY_HEX[x.priority], priority: x.priority } : {}),
    })),
    events: evs,
    more: Math.max(0, t.open.length - LIVE_TASKS),
    done: t.done,
    total: t.total,
    ...baseState(),
  };
  // when the next appointment starts or ends, iOS redraws the card
  const stale = evs.map((e) => (e.start > now ? e.start : e.end)).filter((x) => x > now).sort((a, b) => a - b)[0] ?? 0;
  const json = JSON.stringify(state);
  // the card can't be updated any more (ended by iOS meanwhile): a new one in its place, still only one
  const updated = cur ? await NeoPenBle.liveUpdate(cur.id, json, stale) : false;
  if (updated && cur) lastLive = { id: cur.id, json, stale };
  else if (onScreen) {
    const id = await NeoPenBle.liveStart("today", json, stale);
    lastLive = id && !id.startsWith("errore") ? { id, json, stale } : null;
    if (!lastLive) agenda.log(`Scheda dello schermo bloccato: iOS non la fa partire (${id || "nessuna risposta"}). Controlla Impostazioni → NeoTransfer → Attività in tempo reale.`);
  } else lastLive = null;
}

// ---------------------------------------------------------------- promemoria delle attività di oggi

let spotTimer: ReturnType<typeof setTimeout> | null = null;
let refillTimer: ReturnType<typeof setTimeout> | null = null;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Il prossimo promemoria (a orari fissi: dall'ora d'inizio, ogni N minuti; sbloccare il telefono non li sposta).
 * Niente notifica normale: lo fa la scheda sullo schermo bloccato, che si accende e vibra come un avviso, mostra in
 * grande solo l'attività più urgente per qualche secondo (nella Dynamic Island l'isola si allarga), poi torna com'era.
 * Serve che a quell'ora l'app sia sveglia in sottofondo: per questo c'è «Tieni sveglia l'app» (KeepAwake).
 */
/** Nel Registro: una riga per promemoria (mostrato o saltato, e perché), e il prossimo quando cambia. */
let lastNudgeNote = "";
let lastNextTitle = "";
function nudgeNote(m: string, onlyIfNew = false): void {
  if (onlyIfNew && m === lastNudgeNote) return;
  lastNudgeNote = m;
  agenda.log(`Promemoria: ${m}`);
}

function armSpotlight(plan: PlannedAlert[]): void {
  if (spotTimer) clearTimeout(spotTimer);
  if (refillTimer) clearTimeout(refillTimer);
  spotTimer = refillTimer = null;
  const left = plan.filter((a) => a.kind === "nudge" && a.at > Date.now() + 1000);
  const s = alerts.get();
  if (!left.length) {
    if (s.on && s.nudgeEvery > 0) nudgeNote("niente da ricordare (nessuna attività di oggi senza orario ancora da fare, o fuori dalla fascia oraria).", true);
    return;
  }
  const next = left[0];
  // (solo quando cambia l'attività da ricordare, non a ogni scadenza)
  if (next.title !== lastNextTitle) {
    lastNextTitle = next.title;
    nudgeNote(`il prossimo alle ${hm(new Date(next.at))}: «${next.title}».`);
  }
  spotTimer = setTimeout(() => {
    spotTimer = null;
    void spotlight(next, plan);
  }, Math.max(0, next.at - Date.now()));
  // gli orari programmati stanno finendo (l'app è rimasta sveglia a lungo): dopo il prossimo si ricalcolano, con le
  // attività di adesso
  if (left.length < 3) {
    refillTimer = setTimeout(() => {
      refillTimer = null;
      refreshOutputs(0);
    }, Math.max(1000, next.at - Date.now() + 15_000));
  }
}

async function spotlight(a: PlannedAlert, plan: PlannedAlert[]): Promise<void> {
  // in ritardo (l'app dormiva: l'avviso l'ha già fatto), app aperta (le attività sono lì), nessuna scheda: com'è
  const card = lastLive;
  const at = hm(new Date(a.at));
  const skip =
    Date.now() > a.at + 30_000
      ? `quello delle ${at} è saltato: l'app era addormentata (arrivata alle ${hm(new Date())}). Accendi «Tieni sveglia l'app».`
      : AppState.currentState === "active"
        ? `quello delle ${at} non serve: l'app è aperta.`
        : !card
          ? `quello delle ${at} è saltato: non c'è la scheda sullo schermo bloccato (iOS la toglie dopo 8–12 ore: riapri l'app).`
          : typeof NeoPenBle.liveAlert !== "function"
            ? `quello delle ${at} è saltato: serve la versione nuova dell'app.`
            : "";
  if (skip || !card) {
    nudgeNote(skip);
    armSpotlight(plan);
    return;
  }
  const task = NeoPenBle.beginBackgroundTask("promemoria");
  try {
    const big = JSON.stringify({ ...JSON.parse(card.json), spotlight: a.title, spotlightNote: a.body });
    let ok = false;
    liveQueue = liveQueue.then(async () => {
      ok = await NeoPenBle.liveAlert!(card.id, big, card.stale, a.title, a.body);
    }).catch(() => undefined);
    await liveQueue;
    if (!ok) {
      nudgeNote(`quello delle ${at} è saltato: la scheda sullo schermo bloccato non c'è più (riapri l'app).`);
      return;
    }
    nudgeNote(`${at}: «${a.title}» mostrato sulla scheda e nella Dynamic Island.`);
    await wait(10_000);
    liveQueue = liveQueue.then(async () => {
      const now = lastLive;
      if (now) await NeoPenBle.liveUpdate(now.id, now.json, now.stale);
    }).catch(() => undefined);
    await liveQueue;
  } catch {
    /* il prossimo andrà meglio */
  } finally {
    NeoPenBle.endBackgroundTask(task);
    armSpotlight(plan);
  }
}

async function run(onScreen: boolean): Promise<void> {
  let tasks = await agenda.freshTasks();
  if (await applyWidgetToggles(tasks)) tasks = await agenda.freshTasks();
  // the appointments written with the pen are events (in the calendar), not tasks: shown once, as events
  tasks = agenda.visible(tasks);
  // last month, this one and the next (the widget's month can be moved with the arrows)
  const n = new Date();
  const from = new Date(n.getFullYear(), n.getMonth() - 1, 1);
  const to = new Date(Math.max(new Date(n.getFullYear(), n.getMonth() + 2, 1).getTime(), Date.now() + 9 * 86_400_000));
  const events = await agenda.eventsBetween(from, to);
  try {
    writeWidgets(tasks, events);
  } catch {
    /* widgets: next time */
  }
  const remEvents: ReminderEvent[] = events.map((e) => ({ key: eventKey(e), title: e.title, start: e.start.getTime(), end: e.end.getTime(), allDay: e.allDay }));
  const plan = await alerts.schedule(tasks, remEvents);
  try {
    await updateLive(tasks, events, onScreen);
  } catch {
    /* Live Activities: next time */
  }
  armSpotlight(plan);
}

/** Updates widgets, alerts and Live Activities (soon: changes close together are done once). */
export function refreshOutputs(delay = 1200): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    const onScreen = AppState.currentState === "active";
    const task = NeoPenBle.beginBackgroundTask("widget-avvisi");
    running = running
      .then(() => run(onScreen))
      .catch(() => undefined)
      .finally(() => NeoPenBle.endBackgroundTask(task));
  }, delay);
}

/** Started once: follows the agenda, the look, the settings, and the app coming back on screen. */
export function startOutputs(): void {
  // only real changes (the agenda also changes while it loads, and when this file reads it)
  let seen = "";
  agenda.subscribe(() => {
    const a = agenda.getSnapshot();
    const sig = `${a.eventsEpoch}#${a.tasks.length}#${a.tasks.map((t) => `${t.id}${t.done ? 1 : 0}${t.date}${t.time}${t.title}${t.reminders.join()}`).join("|")}`;
    if (sig === seen) return;
    seen = sig;
    refreshOutputs(2500);
  });
  theme.subscribe(() => refreshOutputs(800));
  alerts.subscribe(() => {
    syncKeepAwake();
    refreshOutputs(300);
  });
  AppState.addEventListener("change", (s) => {
    if (s === "active") {
      syncKeepAwake();
      void alerts.ensurePermission(alerts.get().on);
      refreshOutputs(400);
    }
  });
  if (AppState.currentState === "active") void alerts.ensurePermission(alerts.get().on);
  syncKeepAwake();
  refreshOutputs(1500);
}

/**
 * «Tieni sveglia l'app»: acceso solo con i promemoria accesi; si avvia con l'app aperta (iOS non lo permette da
 * addormentata) e resta attivo in sottofondo finché non lo spegni.
 */
function syncKeepAwake(): void {
  try {
    const s = alerts.get();
    if (s.on && s.nudgeEvery > 0 && s.nudgeAwake) {
      if (AppState.currentState === "active") void NeoPenBle.keepAwakeStart?.().catch(() => undefined);
    } else void NeoPenBle.keepAwakeStop?.().catch(() => undefined);
  } catch {
    /* build vecchia */
  }
}
