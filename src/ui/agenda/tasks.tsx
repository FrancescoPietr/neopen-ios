// "Attività" (Todoist): only tasks: late, today, the next days, later, without a date.
// Filters (priority, without a date, added in the app, done, labels) in a menu.
import { useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from "react-native";
import { Glyph, HandFrame, PageHeader, PaintPatch, Press, SPACE, Text, usePull } from "../theme/ui";
import { T, themed } from "../theme/theme";
import { agenda, isAppTask } from "../../app/agenda";
import { byDateTime, labels, overdue } from "../../core/taskStore";
import { Priority, VaultTask, addDays, parseYmd } from "../../core/tasks";
import { C, Empty, JoinButton, PRIORITY_COLOR, PlaceLink, SectionHeader, Sheet, TaskRow, hm, today, useAgenda } from "./common";

const cap = (x: string) => x.replace(/^\p{L}/u, (c) => c.toUpperCase());
const WD = ["domenica", "lunedì", "martedì", "mercoledì", "giovedì", "venerdì", "sabato"];
const MO = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio", "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const longDate = (d: string) => {
  const x = parseYmd(d);
  return `${WD[x.getDay()]} ${x.getDate()} ${MO[x.getMonth()]}`;
};

function Planned({ onTask }: { onTask: (t: VaultTask) => void }) {
  const a = useAgenda();
  const t = today();
  const horizon = addDays(t, 14);
  const late = overdue(a.tasks, t);
  const todays = a.tasks.filter((x) => x.date === t && (!x.done || x.doneDate === t)).sort((x, y) => Number(x.done) - Number(y.done) || byDateTime(x, y));
  const open = a.tasks.filter((x) => !x.done);
  const next = open.filter((x) => x.date && x.date > t && x.date <= horizon).sort(byDateTime);
  const later = open.filter((x) => x.date && x.date > horizon).sort(byDateTime);
  const undated = open.filter((x) => !x.date).sort(byDateTime);
  const [showUndated, setShowUndated] = useState(true);
  // quello che è già fatto oggi non resta in mezzo: si apre a richiesta
  const [showDone, setShowDone] = useState(false);
  const doneToday = todays.filter((x) => x.done);
  const openToday = todays.filter((x) => !x.done);
  const byDay = new Map<string, VaultTask[]>();
  for (const x of next) byDay.set(x.date!, [...(byDay.get(x.date!) ?? []), x]);
  const todo = todays.filter((x) => !x.done).length;

  return (
    <>
      {late.length ? (
        <Sheet seed="late">
          <SectionHeader title="In ritardo" color={C.red} right={String(late.length)} />
          {late.map((x) => (
            <TaskRow key={x.id} task={x} showDate onPress={() => onTask(x)} />
          ))}
        </Sheet>
      ) : null}

      <Sheet seed="today">
        <SectionHeader title={`Oggi · ${longDate(t)}`} right={todo ? `${todo} da fare` : undefined} />
        {openToday.length ? openToday.map((x) => <TaskRow key={x.id} task={x} onPress={() => onTask(x)} />) : <Text style={st.free}>{doneToday.length ? "Tutto fatto per oggi." : "Niente per oggi."}</Text>}
        {doneToday.length ? (
          <Pressable onPress={() => setShowDone(!showDone)} style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingVertical: 8 }}>
            <Text style={{ flex: 1, color: C.sub }}>{doneToday.length === 1 ? "1 fatta" : `${doneToday.length} fatte`}</Text>
            <Glyph name={showDone ? "nav.down" : "nav.next"} size={14} color={C.sub} />
          </Pressable>
        ) : null}
        {showDone ? doneToday.map((x) => <TaskRow key={x.id} task={x} onPress={() => onTask(x)} />) : null}
      </Sheet>

      {[...byDay.entries()].map(([d, list]) => (
        <Sheet key={d} seed={`d${d}`}>
          <SectionHeader title={d === addDays(t, 1) ? `Domani · ${longDate(d)}` : cap(longDate(d))} right={String(list.length)} />
          {list.map((x) => (
            <TaskRow key={x.id} task={x} onPress={() => onTask(x)} />
          ))}
        </Sheet>
      ))}

      {later.length ? (
        <Sheet seed="later">
          <SectionHeader title="Più avanti" right={String(later.length)} />
          {later.map((x) => (
            <TaskRow key={x.id} task={x} showDate onPress={() => onTask(x)} />
          ))}
        </Sheet>
      ) : null}

      {undated.length ? (
        <Sheet seed="undated">
          <Pressable onPress={() => setShowUndated(!showUndated)} style={{ flexDirection: "row", alignItems: "flex-end" }}>
            <View style={{ flex: 1 }}>
              <SectionHeader title="Senza data" right={String(undated.length)} />
            </View>
            <Glyph name={showUndated ? "nav.down" : "nav.next"} size={14} color={C.sub} style={{ marginRight: 16, marginBottom: 8 }} />
          </Pressable>
          {showUndated
            ? undated.map((x) => (
                <TaskRow key={x.id} task={x} onPress={() => onTask(x)} />
              ))
            : null}
        </Sheet>
      ) : null}
      {!late.length && !todays.length && !next.length && !later.length && !undated.length ? <Empty text="Nessuna attività. Tocca + per aggiungerne una." /> : null}
    </>
  );
}

// ---------------------------------------------------------------- the top of the day

/** How much of today is done: a bar drawn by hand that fills as you tick. */
function TodayBar() {
  const a = useAgenda();
  const t = today();
  const todays = a.tasks.filter((x) => x.date === t && (!x.done || x.doneDate === t));
  const done = todays.filter((x) => x.done).length;
  if (!todays.length) return null;
  const w = 120;
  return (
    <View style={st.bar}>
      <Text style={st.barText}>
        {done} di {todays.length} fatte oggi
      </Text>
      <HandFrame style={{ width: w, height: 16 }} seed="todaybar" shadow={false}>
        {done ? <PaintPatch w={Math.max(10, ((w - 6) * done) / todays.length)} h={10} color={T.sketch ? T.highlight : T.accent} seed="todayfill" style={{ position: "absolute", left: 3, top: 3 }} /> : null}
      </HandFrame>
    </View>
  );
}

/** The next appointment of today, pinned on top: what, when, how long until it starts. */
function NextEvent() {
  const a = useAgenda();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const tm = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tm);
  }, []);
  // read again when the calendar changes (otherwise the card stayed with the old events, or disappeared)
  useEffect(() => {
    const d = new Date();
    void agenda.loadEvents(new Date(d.getFullYear(), d.getMonth(), d.getDate()), new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
  }, [a.eventsEpoch, a.calendarAccess, a.calendars.length, today()]);
  const ev = (a.events[today()] ?? []).filter((e) => !e.allDay && e.end.getTime() > now).sort((x, y) => x.start.getTime() - y.start.getTime())[0];
  if (!ev) return null;
  const mins = Math.round((ev.start.getTime() - now) / 60_000);
  const when = mins <= 0 ? "adesso" : mins < 60 ? `tra ${mins} min` : `tra ${Math.floor(mins / 60)} h ${String(mins % 60).padStart(2, "0")}`;
  const cal = a.calendars.find((c) => c.id === ev.calendarId)?.title;
  return (
    <View style={{ paddingHorizontal: SPACE.side, marginTop: SPACE.gap }}>
      <Text style={st.kicker}>PROSSIMO IMPEGNO</Text>
      <HandFrame fill={T.sketch ? T.sheet : undefined} tape={T.sketch} seed="next" style={st.next}>
        <View style={{ width: 12, alignSelf: "stretch" }}>
          <PaintPatch w={12} h={56} color={ev.color} seed="nextbar" jitter={2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={st.nextTitle} numberOfLines={2}>
            {ev.title}
          </Text>
          <Text style={st.nextMeta}>
            {hm(ev.start)}
            {cal ? ` · ${cal}` : ""}
          </Text>
          {ev.place ? <PlaceLink place={ev.place} /> : null}
        </View>
        <View style={{ alignItems: "flex-end", gap: 8 }}>
          <Text style={[st.nextWhen, mins <= 15 && { color: C.red }]}>{when}</Text>
          {ev.join ? <JoinButton ev={ev} /> : null}
        </View>
      </HandFrame>
    </View>
  );
}

// ---------------------------------------------------------------- filters (in a menu)

type Filter = { kind: "all" } | { kind: "priority"; p: Priority } | { kind: "nodate" } | { kind: "app" } | { kind: "done" } | { kind: "label"; name: string };

const filterName = (f: Filter): string =>
  f.kind === "all" ? "Tutte" : f.kind === "priority" ? `Priorità ${f.p}` : f.kind === "nodate" ? "Senza data" : f.kind === "app" ? "Aggiunte nell'app" : f.kind === "done" ? "Completate" : `#${f.name}`;

function applyFilter(tasks: VaultTask[], f: Filter): VaultTask[] {
  switch (f.kind) {
    case "priority":
      return tasks.filter((t) => !t.done && t.priority === f.p).sort(byDateTime);
    case "nodate":
      return tasks.filter((t) => !t.done && !t.date).sort(byDateTime);
    case "app":
      return tasks.filter((t) => !t.done && isAppTask(t)).sort(byDateTime);
    case "done":
      return tasks.filter((t) => t.done).sort((x, y) => (y.doneDate ?? "").localeCompare(x.doneDate ?? "")).slice(0, 150);
    case "label":
      return tasks.filter((t) => !t.done && t.labels.includes(f.name)).sort(byDateTime);
    default:
      return tasks;
  }
}

function FilterMenu({ value, onPick, onClose }: { value: Filter; onPick: (f: Filter) => void; onClose: () => void }) {
  const a = useAgenda();
  const open = a.tasks.filter((t) => !t.done);
  const items: { f: Filter; icon: string; color?: string; count?: number }[] = [
    { f: { kind: "all" }, icon: "tab.tasks" },
    ...([1, 2, 3] as Priority[]).map((p) => ({ f: { kind: "priority", p } as Filter, icon: "priority", color: PRIORITY_COLOR[p], count: open.filter((t) => t.priority === p).length })),
    { f: { kind: "nodate" }, icon: "nodate", count: open.filter((t) => !t.date).length },
    { f: { kind: "app" }, icon: "add", count: open.filter(isAppTask).length },
    { f: { kind: "done" }, icon: "completed", color: C.green },
    ...labels(a.tasks).map((l) => ({ f: { kind: "label", name: l.name } as Filter, icon: "label", count: l.open })),
  ];
  return (
    <>
      <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
      <HandFrame style={st.menu} fill={C.bg} color={C.text} weight={1.2} seed="menu">
        <ScrollView style={{ maxHeight: 420 }}>
          {items.map(({ f, icon, color, count }) => {
            const on = filterName(f) === filterName(value);
            return (
              <Pressable key={filterName(f)} onPress={() => onPick(f)} style={({ pressed }) => [st.menuItem, pressed && { backgroundColor: C.line }]}>
                <Glyph name={icon} size={18} color={color ?? C.sub} />
                <Text style={[st.menuText, on && { fontWeight: "700", color: C.accent }]}>{filterName(f)}</Text>
                {count ? <Text style={st.menuCount}>{count}</Text> : null}
              </Pressable>
            );
          })}
        </ScrollView>
      </HandFrame>
    </>
  );
}

export function TasksScreen({ onTask }: { onTask: (t: VaultTask) => void }) {
  const a = useAgenda();
  const pull = usePull(() => agenda.reloadAll());
  const [filter, setFilter] = useState<Filter>({ kind: "all" });
  const [menu, setMenu] = useState(false);
  const list = filter.kind === "all" ? [] : applyFilter(a.tasks, filter);
  return (
    <View style={{ flex: 1 }}>
      <PageHeader
        title="Attività"
        subtitle={cap(longDate(today()))}
        right={
          <Press onPress={() => setMenu(!menu)} hitSlop={10}>
            <HandFrame style={st.filterBtn} color={filter.kind === "all" ? undefined : C.accent} seed="filtro">
              <Glyph name="filter" size={16} color={filter.kind === "all" ? C.sub : C.accent} />
              <Text style={[st.filterText, filter.kind !== "all" && { color: C.accent }]}>Filtri</Text>
            </HandFrame>
          </Press>
        }
      />
      {filter.kind !== "all" ? (
        <View style={st.activeRow}>
          <Pressable onPress={() => setFilter({ kind: "all" })} hitSlop={6}>
            <HandFrame style={st.activeChip} color={C.accent} fill={C.accent + "22"} seed="attivo">
              <Text style={st.activeText}>{filterName(filter)}</Text>
              <Glyph name="close" size={11} color={C.accent} weight={1.3} />
            </HandFrame>
          </Pressable>
        </View>
      ) : null}
      <ScrollView refreshControl={<RefreshControl {...pull} />} contentContainerStyle={{ paddingBottom: 140 }}>
        {filter.kind === "all" ? (
          <>
            {/* solo attività: gli impegni (anche il prossimo) stanno nel Calendario */}
            <TodayBar />
            <Planned onTask={onTask} />
          </>
        ) : list.length ? list.map((x) => <TaskRow key={x.id} task={x} showDate onPress={() => onTask(x)} />) : <Empty text="Nessuna attività." />}
      </ScrollView>
      {menu ? (
        <FilterMenu
          value={filter}
          onClose={() => setMenu(false)}
          onPick={(f) => {
            setFilter(f);
            setMenu(false);
          }}
        />
      ) : null}
    </View>
  );
}

const st = themed(() => StyleSheet.create({
  bar: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: SPACE.side, paddingBottom: SPACE.gap },
  barText: { flex: 1, fontSize: 16, color: C.sub },
  kicker: { fontSize: 13, letterSpacing: 1.5, color: C.sub, marginBottom: 6 },
  next: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 14, paddingHorizontal: 14 },
  nextTitle: { fontSize: 21, fontWeight: "700", color: C.text },
  nextMeta: { fontSize: 15, color: C.sub, marginTop: 2 },
  nextWhen: { fontSize: 16, fontWeight: "700", color: C.accent },
  filterBtn: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, paddingVertical: 7 },
  filterText: { fontSize: 16, color: C.sub },
  activeRow: { flexDirection: "row", paddingHorizontal: SPACE.side, paddingBottom: SPACE.gap },
  activeChip: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 5 },
  activeText: { fontSize: 15, color: C.accent },
  menu: { position: "absolute", top: 104, right: SPACE.side, width: 240, paddingVertical: 4 },
  menuItem: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 14, paddingVertical: 10 },
  menuText: { flex: 1, fontSize: 16, color: C.text },
  menuCount: { fontSize: 14, color: C.sub },
  free: { color: C.faint, paddingHorizontal: 16, paddingVertical: 10, fontSize: 16 },
}));
