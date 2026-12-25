// Screens (UI in Italian: the app is for Francesco).
import { inkAvailable, livePreview, warmInk } from "../app/inkReader";
import { NotebookScreen, askNotebookName } from "./notebook";
import * as Clipboard from "expo-clipboard";
import * as Sharing from "expo-sharing";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { Dot, Glyph, HandFrame, HandLine, HandSwitch, PageHeader, PaintPatch, Press, RowLine, Text, TextInput } from "./theme/ui";
import { T, themed } from "./theme/theme";
import { agenda } from "../app/agenda";
import { model, Snapshot } from "../app/model";
import { handwriting, HandwritingInfo, transcription } from "../app/pageNotes";
import { onboarding } from "./onboarding";
import { notebookId, notebookLabel, pageId } from "../core/models";

export const useModel = (): Snapshot => useSyncExternalStore(model.subscribe, model.getSnapshot);

/** Colors of the current look. */
const C = {
  get bg() {
    return T.paper;
  },
  get card() {
    return T.card;
  },
  get text() {
    return T.ink;
  },
  get sub() {
    return T.inkSoft;
  },
  get line() {
    return T.line;
  },
  get blue() {
    return T.accent;
  },
  get green() {
    return T.green;
  },
  get orange() {
    return T.orange;
  },
  get red() {
    return T.red;
  },
  get gray() {
    return T.faint;
  },
};

// ---------------------------------------------------------------- building blocks

function Section({ title, footer, children }: { title?: string; footer?: string; children: React.ReactNode }) {
  return (
    <View style={s.section}>
      {title ? <SectionTitle title={title} /> : null}
      <HandFrame style={s.card} fill={T.sketch ? T.sheet : undefined}>{children}</HandFrame>
      {footer ? <Text style={s.footer}>{footer}</Text> : null}
    </View>
  );
}

/** The title of a section, the same on every page: bold, underlined by hand. */
function SectionTitle({ title }: { title: string }) {
  return (
    <View style={{ marginBottom: 8, marginLeft: 2 }}>
      <Text style={s.sectionTitle}>{title}</Text>
      <View style={{ width: Math.min(200, 24 + title.length * 9) }}>
        <HandLine color={T.sketch ? T.pen : T.line} weight={1.3} seed={`st${title}`} />
      </View>
    </View>
  );
}

function Row({ label, value, color }: { label: string; value?: string; color?: string }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, color ? { color } : null]}>{label}</Text>
      {value !== undefined ? <Text style={s.rowValue}>{value}</Text> : null}
      <RowLine />
    </View>
  );
}

function Button({ label, onPress, disabled, color = C.blue, busy }: { label: string; onPress: () => void; disabled?: boolean; color?: string; busy?: boolean }) {
  return (
    <Press onPress={onPress} disabled={disabled || busy} style={s.row}>
      {busy ? <ActivityIndicator color={C.blue} /> : <Text style={[s.button, { color: disabled ? C.gray : color }]}>{label}</Text>}
      <RowLine />
    </Press>
  );
}

function IconButton({ icon, label, onPress }: { icon: string; label: string; onPress: () => void }) {
  return (
    <Press onPress={onPress} style={[s.row, { gap: 12 }]}>
      <Glyph name={icon} size={22} color={T.sketch ? T.pen : C.blue} />
      <Text style={[s.button, { color: C.text, flex: 1 }]}>{label}</Text>
      <Glyph name="nav.next" size={14} color={C.gray} />
      <RowLine />
    </Press>
  );
}

function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={s.row}>
      <Text style={[s.rowLabel, { flex: 1 }]}>{label}</Text>
      <HandSwitch value={value} onChange={onChange} />
      <RowLine />
    </View>
  );
}

const time = (d: Date) => d.toLocaleTimeString("it-IT", { hour: "2-digit", minute: "2-digit" });

// ---------------------------------------------------------------- status

function status(m: Snapshot): { title: string; detail: string; color: string; symbol: string } {
  switch (m.bleState) {
    case "bluetoothOff":
      return { title: "Bluetooth spento", detail: "Accendilo dal Centro di Controllo.", color: C.red, symbol: "error" };
    case "unauthorized":
      return { title: "Bluetooth non permesso", detail: "Impostazioni → Neo Pen → Bluetooth.", color: C.red, symbol: "error" };
    case "starting":
      return { title: "Avvio…", detail: "", color: C.gray, symbol: "wait" };
    case "noPen":
      return { title: "Nessuna penna", detail: "Tocca «Collega la penna» con il tappo tolto.", color: C.orange, symbol: "question" };
    case "searching":
      return { title: "Cerco la penna…", detail: "Togli il tappo e tienila vicina.", color: C.blue, symbol: "search" };
    case "waiting":
      return { title: "In attesa della penna", detail: "Togli il tappo: si collega da sola, anche con l'app chiusa.", color: C.gray, symbol: "pen" };
    case "connecting":
      return { title: "Mi collego…", detail: "", color: C.blue, symbol: "link" };
    case "ready":
      switch (m.phase.kind) {
        case "handshake":
          return { title: "Penna accesa", detail: "Mi presento alla penna…", color: C.blue, symbol: "pen" };
        case "syncing":
          return { title: "Scarico la memoria", detail: `Pagina ${Math.min(m.phase.done + 1, m.phase.total)} di ${m.phase.total}`, color: C.blue, symbol: "download" };
        case "listening":
          return { title: "Scrivi pure", detail: "Ogni tratto arriva subito sul telefono.", color: C.green, symbol: "write" };
        case "needsPassword":
          return { title: "Serve la password", detail: "Scrivila nelle impostazioni.", color: C.orange, symbol: "lock" };
        default:
          return { title: "Penna collegata", detail: "", color: C.green, symbol: "ok" };
      }
  }
}

function StatusCard({ m }: { m: Snapshot }) {
  const st = status(m);
  return (
    <HandFrame style={s.status} color={st.color} weight={1.3} fill={T.sketch ? T.sheet : undefined}>
      <View style={s.badge}>
        <Glyph name={st.symbol} size={40} color={st.color} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={s.statusTitle}>{st.title}</Text>
        {st.detail ? <Text style={s.statusDetail}>{st.detail}</Text> : null}
        {m.phase.kind === "syncing" ? (
          <View style={s.progress}>
            <View style={[s.progressFill, { width: `${Math.round((m.phase.done / Math.max(1, m.phase.total)) * 100)}%` }]} />
          </View>
        ) : null}
      </View>
      {m.hasPen && m.battery !== null ? <Battery level={m.battery} /> : null}
    </HandFrame>
  );
}

/** The battery of the pen, drawn: a box filled with marker up to the level ("in carica" over 100). */
function Battery({ level }: { level: number }) {
  const charging = level > 100;
  const pct = charging ? 100 : Math.max(0, Math.min(100, level));
  const color = charging ? T.green : pct <= 20 ? T.red : T.sketch ? T.bg3 : T.green;
  return (
    <View style={{ alignItems: "center", gap: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <HandFrame style={{ width: 50, height: 24 }} seed="batt" shadow={false}>
          {pct > 3 ? <PaintPatch w={Math.max(6, (44 * pct) / 100)} h={16} color={color} seed="battfill" jitter={2} style={{ position: "absolute", left: 3, top: 4 }} /> : null}
        </HandFrame>
        <View style={{ width: 4, height: 10, backgroundColor: T.pen, borderRadius: 2, marginLeft: 1 }} />
      </View>
      <Text style={{ fontSize: 14, color: C.sub }}>{charging ? "in carica" : `${pct}%`}</Text>
    </View>
  );
}

// ---------------------------------------------------------------- home

export function HomeScreen({ go }: { go: (screen: "settings" | "log" | "look" | "alerts") => void }) {
  const m = useModel();
  const [nb, setNb] = useState<string | null>(null);
  if (nb) return <NotebookScreen nb={nb} onClose={() => setNb(null)} />;
  return (
    <ScrollView style={s.screen} contentContainerStyle={[s.content, { paddingTop: 0 }]}>
      <PageHeader title="Penna" subtitle={m.hasPen ? m.penName || "Neo Smartpen" : "Nessuna penna collegata"} inset={false} />
      <StatusCard m={m} />
      <LivePreview />

      {!m.configured ? (
        <Section footer="Serve una volta sola: indirizzo e chiave sono nella nota «Collegamento iPhone» in Obsidian.">
          <Button label="Collega lo script del PC" color={C.orange} onPress={() => go("settings")} />
        </Section>
      ) : null}

      {!m.hasPen ? (
        <Section>
          {m.bleState === "searching" ? (
            <>
              <View style={s.row}>
                <ActivityIndicator />
                <Text style={[s.rowLabel, { marginLeft: 10 }]}>Cerco la penna… togli il tappo</Text>
              </View>
              <Button label="Annulla" onPress={model.stopSearch} />
            </>
          ) : (
            <Button label="Collega la penna" onPress={model.searchPen} disabled={m.bleState === "bluetoothOff" || m.bleState === "unauthorized"} />
          )}
        </Section>
      ) : null}

      <Notebooks onOpen={setNb} />

      <Section title="Pagine" footer="Le pagine vanno anche allo script Google: se il PC ha Obsidian aperto le prende lui; altrimenti le note le scrive il telefono (Impostazioni → Pagine → note di Obsidian).">
        <Row label="Pagine sul telefono" value={String(m.pagesCount)} />
        <Row label="Da inviare al PC" value={String(m.pendingCount)} />
        {m.lastUpload ? <Row label="Ultimo invio" value={time(m.lastUpload)} /> : null}
        {m.uploadError ? <Row label={m.uploadError} color={C.red} /> : null}
        <Button label={m.uploading ? "Invio in corso…" : "Invia ora"} onPress={model.sendNow} disabled={m.uploading || !m.configured} />
      </Section>

      <Section title="Altro">
        <IconButton icon="bell" label="Avvisi e schermata di blocco" onPress={() => go("alerts")} />
        <IconButton icon="palette" label="Aspetto" onPress={() => go("look")} />
        <IconButton icon="settings" label="Impostazioni" onPress={() => go("settings")} />
        <IconButton icon="log" label="Registro" onPress={() => go("log")} />
      </Section>
    </ScrollView>
  );
}

/** I taccuini che hai usato (dalle pagine sul telefono), ognuno col suo nome: toccandolo lo rinomini. */
/** Schemi come diagrammi (impostazione del plugin nel vault: vale anche per Obsidian). */
function DiagramsChoice() {
  const [opt, setOpt] = useState(() => transcription.options());
  const [err, setErr] = useState("");
  return (
    <Section
      title="Schemi e mappe"
      footer={
        opt
          ? "Spento: schemi e mappe restano disegni, come su uno sketchbook. Acceso: uno schema con #diagramma scritto accanto diventa un diagramma ordinato e modificabile (Mermaid); senza il tag resta comunque un disegno. Vale anche per Obsidian."
          : "Scegli prima la cartella del vault (qui sotto): l'impostazione sta nel plugin Neo Pen."
      }
    >
      <Toggle
        label="Schemi come diagrammi"
        value={!!opt?.diagrams}
        onChange={(v) => {
          if (!opt) return;
          try {
            transcription.set({ diagrams: v });
            setOpt({ ...opt, diagrams: v });
            setErr("");
          } catch (e) {
            setErr(String((e as Error)?.message ?? e));
          }
        }}
      />
      {err ? <Row label={err} color={C.red} /> : null}
    </Section>
  );
}

/** Anteprima mentre scrivi: le ultime righe lette dal telefono dal movimento della penna (Lettura dai tratti). */
function LivePreview() {
  const [live, setLive] = useState<{ page: string; rows: string[] } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let alive = true;
    let busy = false;
    const read = () => {
      if (busy) {
        timer = setTimeout(read, 500);
        return;
      }
      busy = true;
      livePreview()
        .then((r) => alive && setLive(r))
        .catch(() => alive && setLive(null))
        .finally(() => (busy = false));
    };
    const later = (ms: number) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(read, ms);
    };
    const off = model.store.subscribe(() => later(700));
    // si spegne da sola quando non scrivi più
    const tick = setInterval(() => later(0), 60_000);
    later(0);
    return () => {
      alive = false;
      off();
      clearInterval(tick);
      if (timer) clearTimeout(timer);
    };
  }, []);
  if (!live) return null;
  return (
    <Section title={`Stai scrivendo · ${live.page}`} footer="Anteprima letta dal telefono mentre scrivi. La nota la scrive Claude quando smetti, guardando anche l'immagine.">
      {live.rows.map((t, i) => (
        <View key={i} style={s.row}>
          <Text style={[s.rowLabel, { flex: 1 }]}>{t}</Text>
          <RowLine />
        </View>
      ))}
    </Section>
  );
}

function Notebooks({ onOpen }: { onOpen: (nb: string) => void }) {
  const m = useModel();
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const list = useMemo(() => {
    const by = new Map<string, { key: { section: number; owner: number; note: number }; pages: number; last: number }>();
    for (const r of model.store.pages.values()) {
      const id = notebookId(r.key);
      const e = by.get(id) ?? { key: { section: r.key.section, owner: r.key.owner, note: r.key.note }, pages: 0, last: 0 };
      e.pages++;
      e.last = Math.max(e.last, r.updated);
      by.set(id, e);
    }
    return [...by.entries()].sort((a, b) => b[1].last - a[1].last);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.pagesCount, m.settings.notebookNames]);
  if (!list.length) return null;
  const rename = (id: string, label: string, current: string) =>
    askNotebookName(id, label, current, async (name) => {
      setBusy(true);
      setMsg(await model.renameNotebook(id, name));
      setBusy(false);
    });
  const colors = [T.prio1, T.prio3, T.highlight, T.bg3, T.prio2, T.bg2];
  return (
    <View style={s.section}>
      <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
        <View style={{ flex: 1 }}>
          <SectionTitle title="Taccuini" />
        </View>
        <Text style={[s.footer, { marginTop: 4 }]}>tocca per sfogliare</Text>
      </View>
      <View style={s.covers}>
        {list.map(([id, e], i) => {
          const label = notebookLabel(e.key);
          const named = label !== `Quaderno ${e.key.note}`;
          return <Cover key={id} id={id} label={label} sub={`${named ? `n. ${e.key.note} · ` : ""}${e.pages} ${e.pages === 1 ? "pagina" : "pagine"}`} color={colors[i % colors.length]} busy={busy} onPress={() => onOpen(id)} onLongPress={() => rename(id, label, named ? label : "")} />;
        })}
      </View>
      {busy ? <Text style={s.footer}>Rinomino le note…</Text> : msg ? <Text style={s.footer}>{msg}</Text> : null}
    </View>
  );
}

/** A notebook as its cover: painted, with the spine and a label with its name. */
function Cover({ id, label, sub, color, busy, onPress, onLongPress }: { id: string; label: string; sub: string; color: string; busy: boolean; onPress: () => void; onLongPress?: () => void }) {
  const { width } = useWindowDimensions();
  const w = Math.floor((Math.min(width, 620) - 32 - 16) / 2);
  const h = Math.round(w * 0.86);
  return (
    <Press onPress={onPress} onLongPress={onLongPress} disabled={busy}>
      <HandFrame style={{ width: w, height: h }} seed={`cov${id}`} shadow={T.sketch}>
        <PaintPatch w={w - 4} h={h - 4} color={color} seed={`covp${id}`} jitter={4} style={{ position: "absolute", left: 2, top: 2 }} />
        <View style={{ position: "absolute", left: 12, top: 4, bottom: 4, width: 1.5, backgroundColor: T.pen, opacity: 0.6 }} />
        <HandFrame style={{ position: "absolute", left: 22, right: 12, top: h * 0.22, paddingHorizontal: 10, paddingVertical: 8 }} fill={T.sheet} seed={`covl${id}`} shadow={false}>
          <Text style={{ fontSize: 19, fontWeight: "700", color: T.ink }} numberOfLines={2}>
            {label}
          </Text>
          <Text style={{ fontSize: 13, color: T.inkSoft, marginTop: 2 }}>{sub}</Text>
        </HandFrame>
      </HandFrame>
    </Press>
  );
}

// ---------------------------------------------------------------- settings

/** Which iPhone calendar gets the events written with the pen. */
function PenCalendar({ value }: { value: string[] }) {
  const a = useSyncExternalStore(agenda.subscribe, agenda.getSnapshot);
  const cals = a.calendars.filter((c) => c.writable);
  if (a.calendarAccess !== "granted") {
    return (
      <Section title="Calendari degli eventi dalla penna" footer="Serve l'accesso al calendario dell'iPhone.">
        <Button label="Consenti l'accesso al calendario" onPress={() => void agenda.initCalendar(true)} />
      </Section>
    );
  }
  const chosen = value.filter((id) => cals.some((c) => c.id === id));
  const toggle = (id: string) => model.update({ penCalendars: chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id] });
  const row = (key: string, label: string, on: boolean, onPress: () => void, color?: string) => (
    <Pressable key={key} onPress={onPress} style={({ pressed }) => [s.row, { gap: 10 }, pressed && { backgroundColor: C.line }]}>
      {color ? <Dot size={10} color={color} /> : <View style={{ width: 12 }} />}
      <Text style={[s.rowLabel, { flex: 1 }]}>{label}</Text>
      {on ? <Glyph name="check.done" size={18} color={C.blue} weight={1.2} /> : null}
      <RowLine />
    </Pressable>
  );
  return (
    <Section
      title="Calendari degli eventi dalla penna"
      footer="Puoi sceglierne più di uno: ogni evento scritto con la penna va in tutti quelli spuntati (nell'app lo vedi una volta sola). Nessuno spuntato = il calendario predefinito dell'iPhone. Il calendario Google c'è se è aggiunto all'iPhone (Impostazioni → Calendario → Account)."
    >
      {row("default", "Calendario predefinito dell'iPhone", !chosen.length, () => model.update({ penCalendars: [] }))}
      {cals.map((c) => row(c.id, c.title, chosen.includes(c.id), () => toggle(c.id), c.color))}
    </Section>
  );
}

/** Where the addresses of the events open (the calls open in their own app: Meet, Zoom, Teams, …). */
function MapsChoice({ value }: { value: "apple" | "google" | undefined }) {
  const row = (v: "apple" | "google", label: string) => (
    <Pressable key={v} onPress={() => model.update({ mapsApp: v })} style={({ pressed }) => [s.row, { gap: 10 }, pressed && { backgroundColor: C.line }]}>
      <Text style={[s.rowLabel, { flex: 1 }]}>{label}</Text>
      {(value ?? "apple") === v ? <Glyph name="check.done" size={18} color={C.blue} weight={1.2} /> : null}
      <RowLine />
    </Pressable>
  );
  return (
    <Section title="Indirizzi degli eventi" footer="Tocchi l'indirizzo di un evento e si apre qui. Le videochiamate (Meet, Zoom, Teams…) si aprono nella loro app.">
      {row("apple", "Mappe di Apple")}
      {row("google", "Google Maps")}
    </Section>
  );
}

/**
 * Le impostazioni dentro la penna: come risultavano l'ultima volta che si è collegata, e due interruttori. Un cambio
 * va alla penna subito se è collegata, altrimenti alla connessione dopo; poi la penna rimanda le sue impostazioni e
 * si vede se l'ha tenuto.
 */
function PenOptions() {
  const m = useModel();
  const st = m.settings;
  const info = st.penInfo;
  const [msg, setMsg] = useState<string | null>(null);
  const set = (kind: "autoPowerOn" | "offlineData" | "capPowerOff", on: boolean) => {
    setMsg(model.setPenOption(kind, on) ? "Mandato alla penna: qui sotto vedi se l'ha tenuto." : "La penna non è collegata: togli il tappo, aspetta che si colleghi e riprova.");
  };
  const seen = info ? new Date(info.at).toLocaleString("it-IT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <Section
      title="Impostazioni della penna"
      footer={
        "L'app legge queste impostazioni dalla penna e non le cambia mai da sola: si cambiano solo da qui, a mano, con la penna collegata.\n" +
        "Accensione quando scrivi: la penna spenta si accende appena la punta preme sul foglio (è l'impostazione che NeoLAB chiama «accensione automatica»).\n" +
        "Accensione e spegnimento col tappo: togli il tappo e si accende, lo rimetti e si spegne. Sono la stessa impostazione della penna: non si separano.\n" +
        "Memoria: la penna salva quello che scrivi quando il telefono non c'è.\n" +
        (seen ? `Come risultava la penna l'ultima volta che si è collegata (${seen}).` : "La penna non si è ancora collegata con questa versione: i valori arrivano alla prossima connessione.")
      }
    >
      <Toggle label="Accensione quando scrivi" value={info?.autoPowerOn ?? true} onChange={(v) => set("autoPowerOn", v)} />
      <Toggle label="Accensione e spegnimento col tappo" value={info?.capPowerOff ?? true} onChange={(v) => set("capPowerOff", v)} />
      <Toggle label="Memoria della penna" value={info?.offlineData ?? true} onChange={(v) => set("offlineData", v)} />
      <Pressable
        onPress={() =>
          Alert.alert("Spegnimento automatico", "Dopo quanti minuti senza scrivere la penna si spegne da sola (anche se dimentichi il tappo).", [
            ...[5, 10, 20, 30].map((min) => ({
              text: `${min} minuti`,
              onPress: () => setMsg(model.setPenShutdown(min) ? "Mandato alla penna: qui sotto vedi se l'ha tenuto." : "La penna non è collegata: togli il tappo, aspetta che si colleghi e riprova."),
            })),
            { text: "Annulla", style: "cancel" as const },
          ])
        }
        style={({ pressed }) => pressed && { backgroundColor: C.line }}
      >
        <Row label="Spegnimento automatico" value={info ? `dopo ${info.autoShutdown} min` : "—"} />
      </Pressable>
      {info ? (
        <>
          <Row label="Batteria" value={info.battery > 100 ? "in carica" : `${info.battery}%`} />
        </>
      ) : null}
      {msg ? <Text style={s.note}>{msg}</Text> : null}
    </Section>
  );
}

// ---------------------------------------------------------------- la tua calligrafia

const sampleLabel = (id: string) => {
  const p = id.split("_").map(Number);
  return p.length >= 4 ? `${notebookLabel({ section: p[0], owner: p[1], note: p[2] })} · pag. ${p[3]}` : id;
};

/** Le pagine #alfabeto (campioni della tua scrittura che Claude guarda a ogni trascrizione): come in Obsidian. */
function Handwriting() {
  const m = useModel();
  const [tick, setTick] = useState(0);
  const [scheme, setScheme] = useState(false);
  const [picking, setPicking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const vault = model.vaultName();
  const { info, error } = useMemo((): { info: HandwritingInfo | null; error: string | null } => {
    try {
      return { info: handwriting.info(), error: null };
    } catch (e) {
      return { info: null, error: e instanceof Error ? e.message : String(e) };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, vault, m.settings]);
  const images = useMemo(() => {
    const out = new Map<string, string | null>();
    for (const r of info?.refs ?? []) out.set(r.id, handwriting.image(r.path));
    return out;
  }, [info]);
  const refresh = () => setTick((t) => t + 1);
  const run = (what: () => void, done?: string) => {
    try {
      what();
      setMsg(done ?? null);
    } catch (e) {
      setMsg(`Non riesco: ${e instanceof Error ? e.message : String(e)}`);
    }
    refresh();
  };

  const footer =
    "Per leggere meglio la tua scrittura (soprattutto il corsivo e i numeri), Claude guarda alcune pagine in cui hai scritto lettere, numeri e parole secondo uno schema. " +
    "Scrivi quelle pagine con la penna cominciando con #alfabeto in alto: non diventano note, ma campioni della tua calligrafia (vale sia per il telefono sia per Obsidian).";

  if (!vault || !info) {
    return (
      <Section title="La tua calligrafia" footer={footer}>
        <Text style={s.note}>
          {!vault ? "Scegli prima la cartella del vault (qui sopra): i campioni stanno lì, insieme alle impostazioni del plugin." : error ? `Non riesco a leggere le impostazioni del plugin: ${error}` : "Nel vault non trovo le impostazioni del plugin Neo Pen (.obsidian/plugins/neo-pen)."}
        </Text>
      </Section>
    );
  }

  const langName = info.lang === "auto" ? `Automatica (${info.langs.find((l) => l.code === info.resolved)?.name ?? info.resolved})` : info.langs.find((l) => l.code === info.lang)?.name ?? info.lang;
  const chooseLang = () =>
    Alert.alert("Lingua delle frasi di riferimento", "Le due frasi da copiare nello schema e gli accenti cambiano con la lingua in cui scrivi.", [
      { text: "Automatica", onPress: () => run(() => handwriting.set({ lang: "auto" })) },
      ...info.langs.map((l) => ({ text: l.name, onPress: () => run(() => handwriting.set({ lang: l.code })) })),
      { text: "Annulla", style: "cancel" as const },
    ]);
  const chooseMax = () =>
    Alert.alert("Quante pagine di campioni", "Claude guarda le ultime pagine scritte, fino a questo numero. Ogni pagina aggiunge un po' di costo a ogni trascrizione.", [
      ...[1, 2, 3, 4, 5, 6].map((n) => ({ text: String(n), onPress: () => run(() => handwriting.set({ max: n })) })),
      { text: "Annulla", style: "cancel" as const },
    ]);
  const remove = (id: string) =>
    Alert.alert("Togliere questo campione?", `${sampleLabel(id)} non verrà più mandata a Claude come esempio della tua scrittura.`, [
      { text: "Annulla", style: "cancel" },
      { text: "Togli", style: "destructive", onPress: () => run(() => handwriting.remove(id), "Campione tolto.") },
    ]);
  const used = new Set(info.refs.map((r) => r.id));
  const pages = [...model.store.pages.values()]
    .filter((r) => r.strokes.length && !used.has(pageId(r.key)))
    .sort((a, b) => b.updated - a.updated)
    .slice(0, 40);
  const add = (r: (typeof pages)[number]) =>
    Alert.alert("Usarla come campione?", `${sampleLabel(pageId(r.key))} diventa un esempio della tua scrittura e non verrà più trascritta come nota.`, [
      { text: "Annulla", style: "cancel" },
      {
        text: "Usala",
        onPress: () => {
          setPicking(false);
          run(() => {
            if (!handwriting.add({ key: r.key, strokes: [...r.strokes] })) throw new Error("la pagina è vuota");
          }, `${sampleLabel(pageId(r.key))}: aggiunta ai campioni.`);
        },
      },
    ]);

  return (
    <Section title="La tua calligrafia" footer={footer}>
      <IconButton icon="write" label="Apri lo schema da scrivere" onPress={() => setScheme(true)} />
      <Toggle label="Usa i campioni" value={info.enabled} onChange={(v) => run(() => handwriting.set({ enabled: v }))} />
      <Pressable onPress={chooseMax} style={({ pressed }) => pressed && { backgroundColor: C.line }}>
        <Row label="Pagine da usare" value={String(info.max)} />
      </Pressable>
      <Pressable onPress={chooseLang} style={({ pressed }) => pressed && { backgroundColor: C.line }}>
        <Row label="Lingua delle frasi" value={langName} />
      </Pressable>
      {info.refs.length ? (
        <ScrollView horizontal contentContainerStyle={{ padding: 12, gap: 12 }} showsHorizontalScrollIndicator={false}>
          {[...info.refs].reverse().map((r) => {
            const b64 = images.get(r.id);
            return (
              <Pressable key={r.id} onPress={() => remove(r.id)} style={{ width: 120, opacity: r.used ? 1 : 0.45 }}>
                <View style={{ width: 120, height: 160, backgroundColor: "#fff", borderRadius: 6, overflow: "hidden", borderWidth: 1, borderColor: C.line }}>
                  {b64 ? <Image source={{ uri: `data:image/png;base64,${b64}` }} style={{ width: "100%", height: "100%" }} resizeMode="contain" /> : null}
                </View>
                <Text style={{ fontSize: 13, color: C.sub, marginTop: 4 }}>{sampleLabel(r.id) + (r.used ? "" : " · non usata")}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : (
        <Text style={s.note}>Nessun campione per ora: scrivi una pagina che comincia con #alfabeto.</Text>
      )}
      {info.refs.length ? <Text style={s.note}>Tocca un campione per toglierlo. {info.refs.some((r) => !r.used) ? `Vengono usate le ultime ${info.max}.` : ""}</Text> : null}
      <Button label={picking ? "Chiudi l'elenco delle pagine" : "Aggiungi una pagina già scritta"} onPress={() => setPicking(!picking)} />
      {picking
        ? pages.length
          ? pages.map((r) => (
              <Pressable key={pageId(r.key)} onPress={() => add(r)} style={({ pressed }) => [pressed && { backgroundColor: C.line }]}>
                <Row label={sampleLabel(pageId(r.key))} value={`${r.strokes.length} tratti`} />
              </Pressable>
            ))
          : <Text style={s.note}>Sul telefono non ci sono altre pagine.</Text>
        : null}
      {msg ? <Text style={s.note}>{msg}</Text> : null}

      <Modal visible={scheme} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setScheme(false)}>
        <ScrollView style={{ flex: 1, backgroundColor: C.bg }} contentContainerStyle={{ padding: 20, paddingBottom: 60 }}>
          <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
            <Text style={{ fontSize: 26, fontWeight: "700", color: C.text, flex: 1 }}>Schema per la tua calligrafia</Text>
            <Pressable onPress={() => setScheme(false)} hitSlop={12}>
              <Text style={{ fontSize: 18, color: C.blue }}>Chiudi</Text>
            </Pressable>
          </View>
          {info.how.map((h, i) => (
            <Text key={i} style={{ fontSize: 15, color: C.sub, marginBottom: 6, lineHeight: 21 }}>
              • {h}
            </Text>
          ))}
          {info.scheme.map((sec, i) => (
            <View key={i} style={{ marginTop: 18 }}>
              <Text style={{ fontSize: 19, fontWeight: "700", color: C.text, marginBottom: 6 }}>
                {i + 1}. {sec.title}
              </Text>
              {sec.items.map((it, j) => (
                <Text key={j} style={{ fontSize: 17, color: C.text, marginBottom: 6, lineHeight: 24 }} selectable>
                  {it}
                </Text>
              ))}
            </View>
          ))}
        </ScrollView>
      </Modal>
    </Section>
  );
}

export function SettingsScreen() {
  const m = useModel();
  const st = m.settings;
  const [result, setResult] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [vaultName, setVaultName] = useState<string | null>(() => model.vaultName());

  const paste = async () => {
    const text = await Clipboard.getStringAsync();
    setResult(model.pasteConfig(text) ? "Incollati dagli appunti." : "Negli appunti non trovo indirizzo o chiave.");
  };

  const test = async () => {
    setTesting(true);
    setResult(await model.testScript());
    setTesting(false);
  };

  return (
    <ScrollView style={s.screen} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      <Section
        title="Obsidian"
        footer={
          st.obsidian === false
            ? "Senza Obsidian: le attività scritte con la penna finiscono in Attività, qui nell'app; gli appuntamenti con l'orario nel calendario dell'iPhone. Le impostazioni di Obsidian non si vedono."
            : "Note, attività scritte con la penna e nomi dei taccuini stanno nel vault di Obsidian. Se non usi Obsidian, spegni: tutto resta nell'app."
        }
      >
        <Toggle
          label="Uso Obsidian"
          value={st.obsidian !== false}
          onChange={(v) => {
            model.update({ obsidian: v });
            if (v && !vaultName)
              void model.pickVault().then((n) => {
                if (n) setVaultName(n);
              });
          }}
        />
      </Section>

      {st.obsidian !== false ? (
        <>
      <Section
        title="Script del PC"
        footer="In Obsidian: Impostazioni → Neo Pen → «Lettura dall'iPhone» → «Crea la nota». Copia la nota e tocca «Incolla»."
      >
        <Button label="Incolla dalla nota «Collegamento iPhone»" onPress={paste} />
        <TextInput
          style={[s.input, s.mono]}
          value={st.scriptURL}
          onChangeText={(v) => model.update({ scriptURL: v })}
          placeholder="https://script.google.com/…/exec"
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          multiline
        />
        <TextInput
          style={s.input}
          value={st.secret}
          onChangeText={(v) => model.update({ secret: v })}
          placeholder="Chiave segreta"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        <Button label="Prova lo script" onPress={test} disabled={!m.configured} busy={testing} />
        {result ? <Text style={s.note}>{result}</Text> : null}
      </Section>

        </>
      ) : null}

      <Section
        title="Penna"
        footer={
          "Tempo reale: mentre la penna è collegata ogni tratto arriva subito (la penna allora non lo salva in memoria: lo salva il telefono).\n" +
          "Svuota la penna: la memoria della penna si cancella dopo che le pagine sono sul telefono, così ogni collegamento scarica solo le novità.\n" +
          "Valgono dal collegamento successivo."
        }
      >
        <Toggle label="Tratti in tempo reale" value={st.live} onChange={(v) => model.update({ live: v })} />
        <Toggle label="Svuota la penna dopo lo scaricamento" value={st.deleteAfterDownload} onChange={(v) => model.update({ deleteAfterDownload: v })} />
        <TextInput
          style={s.input}
          value={st.penPassword}
          onChangeText={(v) => model.update({ penPassword: v })}
          placeholder="Password della penna (se ce l'ha)"
          keyboardType="number-pad"
          secureTextEntry
        />
      </Section>

      <PenOptions />

      {st.obsidian !== false ? <Handwriting /> : null}

      <Section
        title="Penna → calendario e attività"
        footer={
          "Quando smetti di scrivere (penna spenta, o 2 minuti senza tratti) il telefono legge i tratti nuovi con Claude, anche a telefono bloccato e PC spento: " +
          (st.obsidian === false
            ? "le attività con un orario diventano eventi nel calendario dell'iPhone, le altre vanno in Attività, qui nell'app. La chiave resta solo su questo telefono."
            : "le attività con un orario diventano eventi nel calendario dell'iPhone, le altre vanno nella nota del giorno del vault (sezione «Attività»). " +
              "Quando Obsidian trascrive la pagina prende il posto di queste righe, senza doppioni. La chiave resta solo su questo telefono.\n" +
              "Con «Pagine → note di Obsidian» attivo questa lettura veloce si ferma: attività e appuntamenti arrivano dalle note, come nel plugin.")
        }
      >
        <TextInput
          style={[s.input, s.mono]}
          value={st.testKey}
          onChangeText={(v) => model.update({ testKey: v })}
          placeholder="Chiave di Claude (sk-ant-…)"
          autoCapitalize="none"
          autoCorrect={false}
          secureTextEntry
        />
        <Toggle label="Penna → calendario e attività" value={st.phoneEvents} onChange={(v) => model.update({ phoneEvents: v })} />
        <Button
          label="Recupera tutto quello che hai già scritto"
          disabled={!st.phoneEvents || !st.testKey.trim()}
          onPress={() =>
            Alert.alert(
              "Recuperare le cose vecchie?",
              "Rileggo tutte le pagine sul telefono, giorno per giorno, e aggiungo al calendario e alle attività quello che manca (quello che c'è già non si raddoppia). Ci vuole qualche minuto.",
              [
                { text: "Annulla", style: "cancel" },
                { text: "Recupera", onPress: model.recoverAll },
              ]
            )
          }
        />
        <Button label="Prova Claude a telefono bloccato" onPress={model.testClaude} disabled={!st.testKey.trim()} />
      </Section>

      {st.obsidian !== false ? (
        <>
      <Section
        title="Pagine → note di Obsidian"
        footer={
          "Quando smetti di scrivere il telefono trascrive la pagina e scrive la sua nota nel vault, come il plugin Neo Pen in Obsidian " +
          "(stesse regole dei #tag, template, cartella del taccuino, disegni), anche con Obsidian chiuso e il telefono bloccato. " +
          "Usa le impostazioni e la chiave di Claude del plugin. Trascrive solo il telefono: Obsidian (PC o iPhone) lo sa e non rifà le pagine, " +
          "le note gli arrivano con la sincronizzazione.\n" +
          "Il calendario segue le note: un'attività con l'orario diventa un evento (anche se l'orario lo scrivi dopo, accanto); " +
          "cancellata sulla carta, l'evento sparisce; orario o data corretti, l'evento si sposta."
        }
      >
        <Toggle label="Pagine → note di Obsidian" value={st.pageNotes} onChange={(v) => model.update({ pageNotes: v })} />
      </Section>

      <Section
        title="Lettura dai tratti"
        footer={
          inkAvailable()
            ? "Oltre all'immagine della pagina, il telefono legge la scrittura dal movimento della penna (sul telefono, senza internet) e passa a Claude le parole possibili: " +
              "aiuta con le lettere che si somigliano. Decide sempre l'immagine. La prima volta scarica il modello della lingua (circa 20 MB). " +
              "Se qualcosa non va, spegnila: la trascrizione torna esattamente com'era prima."
            : "Non disponibile in questa versione dell'app."
        }
      >
        <Toggle
          label="Lettura dai tratti"
          value={inkAvailable() && st.inkReading !== false}
          onChange={(v) => {
            model.update({ inkReading: v });
            if (v) setTimeout(warmInk, 0);
          }}
        />
      </Section>

      <DiagramsChoice />
        </>
      ) : null}

      <PenCalendar value={st.penCalendars} />

      <MapsChoice value={st.mapsApp} />

      {st.obsidian !== false ? (
        <Section
        title="Cartella del vault"
        footer="La cartella del tuo vault in File → Sul mio iPhone → Obsidian: lì l'app legge e scrive le attività."
      >
        <Row label="Cartella" value={vaultName ?? "non scelta"} />
        <Button
          label="Scegli la cartella del vault"
          onPress={async () => {
            const n = await model.pickVault();
            if (n) setVaultName(n);
          }}
        />
        <Button label="Prova scrittura adesso" onPress={() => model.vaultTest()} disabled={!vaultName} />
      </Section>
      ) : null}

      <Section>
        {st.obsidian !== false ? <Button
          label="Rimanda tutte le pagine al PC"
          onPress={() =>
            Alert.alert("Rimandare tutte le pagine al PC?", undefined, [
              { text: "Annulla", style: "cancel" },
              { text: "Rimanda tutte", onPress: model.resendAll },
            ])
          }
        /> : null}
        {m.hasPen ? (
          <Button
            label="Dimentica la penna"
            color={C.red}
            onPress={() =>
              Alert.alert("Dimenticare la penna?", "Per usarla di nuovo dovrai ricollegarla. Le pagine sul telefono restano.", [
                { text: "Annulla", style: "cancel" },
                { text: "Dimentica", style: "destructive", onPress: model.forgetPen },
              ])
            }
          />
        ) : null}
      </Section>
          <Section footer="Le pagine che spiegano l'app e la preparano (penna, vault, chiave, calendario, stile).">
        <Button label="Rivedi l'introduzione" onPress={() => onboarding.again()} />
      </Section>
</ScrollView>
  );
}

// ---------------------------------------------------------------- log

export function LogScreen() {
  const m = useModel();
  const share = async () => {
    if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(model.logPath, { mimeType: "text/plain", UTI: "public.plain-text" });
  };
  return (
    <View style={s.screen}>
      <FlatList
        data={[...m.log].reverse()}
        keyExtractor={(l) => String(l.id)}
        contentContainerStyle={s.content}
        ListHeaderComponent={
          <Section>
            <Button label="Condividi il registro" onPress={share} />
          </Section>
        }
        renderItem={({ item }) => (
          <View style={s.logLine}>
            <Text style={s.logTime}>{item.time.toLocaleTimeString("it-IT")}</Text>
            <Text style={s.logText}>{item.text}</Text>
            <RowLine left={0} />
          </View>
        )}
      />
    </View>
  );
}

const s = themed(() => StyleSheet.create({
  screen: { flex: 1 },
  content: { padding: 16, paddingBottom: 40 },
  largeTitle: { fontSize: 38, fontWeight: "700", color: C.text, marginBottom: 12 },
  section: { marginBottom: 24 },
  sectionTitle: { fontSize: 20, fontWeight: "700", color: C.text },
  covers: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  footer: { fontSize: 14, color: C.sub, marginHorizontal: 12, marginTop: 6, lineHeight: 19 },
  card: { paddingVertical: 3 },
  row: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, flexDirection: "row", alignItems: "center" },
  rowLabel: { fontSize: 18, color: C.text },
  rowValue: { fontSize: 18, color: C.sub, marginLeft: "auto" },
  button: { fontSize: 18 },
  input: { fontSize: 17, color: C.text, paddingHorizontal: 16, paddingVertical: 12 },
  mono: { fontFamily: "Menlo", fontSize: 13 },
  note: { fontSize: 13, color: C.sub, paddingHorizontal: 16, paddingVertical: 10 },
  status: { flexDirection: "row", alignItems: "center", padding: 16, marginBottom: 24, gap: 14 },
  badge: { width: 52, height: 52, alignItems: "center", justifyContent: "center" },
  statusTitle: { fontSize: 20, fontWeight: "700", color: C.text },
  statusDetail: { fontSize: 16, color: C.sub, marginTop: 2 },
  progress: { height: 4, backgroundColor: C.line, borderRadius: 2, marginTop: 8, overflow: "hidden" },
  progressFill: { height: 4, backgroundColor: C.blue },
  logLine: { paddingVertical: 6 },
  logTime: { fontSize: 11, color: C.sub },
  logText: { fontSize: 14, color: C.text },
}));
