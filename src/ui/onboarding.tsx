// La prima volta che si apre l'app: cosa fa (quattro pagine) e come prepararla (penna, vault, chiave di Claude,
// calendario, stile). Ogni passo si può saltare; si può rivedere da Impostazioni.
import { ReactNode, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, View } from "react-native";
import { agenda } from "../app/agenda";
import { readJson, writeJson } from "../app/files";
import { model } from "../app/model";
import { PRESETS } from "./theme/colors";
import { StyleChoice, T, theme, themed } from "./theme/theme";
import { Dot, Glyph, HandCheck, HandFrame, HandLine, PaintPatch, Press, Text, TextInput, TwosIn } from "./theme/ui";

const FILE = "introduzione.json";
const listeners = new Set<() => void>();

export const onboarding = {
  done(): boolean {
    return readJson<{ done?: boolean }>(FILE, {}).done === true;
  },
  finish(): void {
    writeJson(FILE, { done: true, at: Date.now() });
  },
  /** Da Impostazioni: la si rivede subito. */
  again(): void {
    writeJson(FILE, { done: false });
    for (const fn of listeners) fn();
  },
  subscribe(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

type Step = { kind: "info"; title: string; lines: { icon: string; text: string; color?: string }[] } | { kind: "pen" | "vault" | "key" | "calendar" | "style" | "end" };

const STEPS: Step[] = [
  {
    kind: "info",
    title: "Scrivi sul taccuino.\nIl telefono fa il resto.",
    lines: [
      { icon: "pen", text: "Togli il tappo e scrivi: la penna si collega da sola, anche con il telefono in tasca." },
      { icon: "note", text: "Le pagine diventano note di Obsidian, con i disegni." },
      { icon: "today", text: "Le attività vanno nel calendario o nella nota del giorno." },
    ],
  },
  {
    kind: "info",
    title: "Come scrivere le attività",
    lines: [
      { icon: "check.empty", text: "Una casella davanti alla riga: è un'attività." },
      { icon: "clock", text: "Con un orario («alle 17») va nel calendario; senza, nella nota del giorno." },
      { icon: "priority", text: "! bassa, !! media, !!! alta: la priorità, col suo colore.", color: "prio1" },
    ],
  },
  {
    kind: "info",
    title: "Correggi sulla carta",
    lines: [
      { icon: "check.done", text: "Spunti la casella: l'attività è fatta, anche nell'app." },
      { icon: "close", text: "Cancelli una riga con un tratto: sparisce anche dal calendario." },
      { icon: "write", text: "Una pagina che comincia con #alfabeto insegna a Claude la tua calligrafia." },
    ],
  },
  {
    kind: "info",
    title: "Sempre sott'occhio",
    lines: [
      { icon: "lock", text: "Sul blocco schermo: gli impegni con il conto alla rovescia e le attività di oggi." },
      { icon: "bell", text: "Avvisi prima degli impegni, widget sulla schermata Home." },
      { icon: "project", text: "Ogni taccuino può avere un nome: Penna → Taccuini." },
    ],
  },
  { kind: "pen" },
  { kind: "vault" },
  { kind: "key" },
  { kind: "calendar" },
  { kind: "style" },
  { kind: "end" },
];

function Big({ children }: { children: ReactNode }) {
  return <Text style={st.big}>{children}</Text>;
}

function Action({ label, onPress, busy, done }: { label: string; onPress: () => void; busy?: boolean; done?: boolean }) {
  return (
    <Press onPress={onPress} disabled={busy}>
      <HandFrame style={st.action} fill={T.sketch ? T.sheet : T.accent + "22"} color={done ? T.green : T.accent} weight={1.4} seed={`act${label}`}>
        {busy ? <ActivityIndicator color={T.accent} /> : done ? <Glyph name="ok" size={20} color={T.green} /> : null}
        <Text style={[st.actionText, done && { color: T.green }]}>{label}</Text>
      </HandFrame>
    </Press>
  );
}

function PenStep() {
  const m = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const searching = m.bleState === "searching";
  return (
    <>
      <Big>Collega la penna</Big>
      <Text style={st.body}>Togli il tappo e tienila vicino al telefono. Serve una volta sola: poi si collega da sola ogni volta che la apri.</Text>
      {m.hasPen ? <Action label={`Collegata: ${m.penName || "Neo Smartpen"}`} onPress={() => {}} done /> : <Action label={searching ? "Cerco la penna…" : "Cerca la penna"} onPress={model.searchPen} busy={searching} />}
      {m.bleState === "bluetoothOff" ? <Text style={[st.body, { color: T.red }]}>Il Bluetooth è spento: accendilo dal Centro di controllo.</Text> : null}
    </>
  );
}

function VaultStep() {
  const a = useSyncExternalStore(agenda.subscribe, agenda.getSnapshot);
  const m = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const no = m.settings.obsidian === false;
  return (
    <>
      <Big>Il vault di Obsidian</Big>
      <Text style={st.body}>Le note, le attività e i nomi dei taccuini stanno lì. Scegli la cartella in File → Sul mio iPhone → Obsidian.</Text>
      {a.vaultName ? (
        <Action label={`Scelto: ${a.vaultName}`} onPress={() => void agenda.pickVault()} done />
      ) : (
        <Action
          label="Scegli la cartella"
          onPress={() => {
            model.update({ obsidian: true });
            void agenda.pickVault();
          }}
        />
      )}
      {a.vaultName ? null : <Action label={no ? "Non uso Obsidian: tutto resta nell'app" : "Non uso Obsidian"} onPress={() => model.update({ obsidian: false })} done={no} />}
    </>
  );
}

function KeyStep() {
  const m = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [key, setKey] = useState(m.settings.testKey ?? "");
  return (
    <>
      <Big>La chiave di Claude</Big>
      <Text style={st.body}>Claude legge la tua scrittura. La chiave si crea su console.anthropic.com e resta solo su questo telefono.</Text>
      <HandFrame style={st.inputBox} fill={T.sketch ? T.sheet : undefined} seed="key">
        <TextInput style={st.input} value={key} onChangeText={setKey} onEndEditing={() => model.update({ testKey: key.trim() })} placeholder="sk-ant-…" autoCapitalize="none" autoCorrect={false} secureTextEntry />
      </HandFrame>
      {m.settings.testKey ? <Text style={[st.body, { color: T.green }]}>Salvata.</Text> : null}
    </>
  );
}

function CalendarStep() {
  const a = useSyncExternalStore(agenda.subscribe, agenda.getSnapshot);
  return (
    <>
      <Big>Il calendario</Big>
      <Text style={st.body}>Gli appuntamenti scritti con la penna finiscono nel calendario dell'iPhone (anche Google, se è collegato lì).</Text>
      {a.calendarAccess === "granted" ? (
        <Action label="Accesso dato" onPress={() => {}} done />
      ) : (
        <Action label="Permetti l'accesso" onPress={() => void agenda.initCalendar(true)} />
      )}
      {a.calendarAccess === "denied" ? <Text style={[st.body, { color: T.red }]}>Negato: puoi darlo in Impostazioni dell'iPhone → NeoTransfer → Calendari.</Text> : null}
    </>
  );
}

function StyleStep() {
  useSyncExternalStore(theme.subscribe, () => theme.version);
  const pick = (v: StyleChoice) => theme.set({ style: v });
  return (
    <>
      <Big>Il tuo stile</Big>
      <Text style={st.body}>Puoi cambiarlo quando vuoi in Penna → Aspetto, con tutti i colori.</Text>
      <View style={st.styles}>
        {(
          [
            ["sketchbook", "Sketchbook", "Carta, collage, fogli e ombre a tratteggio."],
            ["plain", "Plain", "Solo le linee a mano, niente altro."],
          ] as [StyleChoice, string, string][]
        ).map(([v, name, hint]) => (
          <Press key={v} onPress={() => pick(v)} style={{ flex: 1 }}>
            <HandFrame style={st.styleCard} fill={v === "sketchbook" ? T.sheet : undefined} color={theme.look.style === v ? T.accent : undefined} weight={theme.look.style === v ? 1.8 : 1} seed={`sty${v}`}>
              <Text style={st.styleName}>{name}</Text>
              <Text style={st.styleHint}>{hint}</Text>
            </HandFrame>
          </Press>
        ))}
      </View>
      <View style={st.presets}>
        {PRESETS.slice(0, 5).map((p) => (
          <Press key={p.id} onPress={() => theme.usePreset(p.id)} style={st.preset}>
            <Dot size={26} color={p.paper} />
            <Dot size={12} color={p.accent} />
          </Press>
        ))}
      </View>
    </>
  );
}

export function Onboarding({ onDone }: { onDone: () => void }) {
  useSyncExternalStore(theme.subscribe, () => theme.version);
  const [i, setI] = useState(0);
  const step = STEPS[i];
  const last = i === STEPS.length - 1;
  const next = () => (last ? onDone() : setI(i + 1));
  return (
    <View style={{ flex: 1 }}>
      <View style={st.top}>
        <View style={st.dots}>
          {STEPS.map((_, k) => (
            <View key={k} style={{ width: 12, height: 12, alignItems: "center", justifyContent: "center" }}>
              {k === i ? <PaintPatch w={12} h={12} color={T.sketch ? T.highlight : T.accent} seed={`dot${k}`} /> : <Dot size={k < i ? 6 : 4} color={k < i ? T.inkSoft : T.faint} />}
            </View>
          ))}
        </View>
        {!last ? (
          <Press onPress={onDone} hitSlop={12}>
            <Text style={st.skip}>Salta</Text>
          </Press>
        ) : null}
      </View>
      <TwosIn key={i} seed={`ob${i}`}>
        <ScrollView contentContainerStyle={st.page}>
          {step.kind === "info" ? (
            <>
              <Big>{step.title}</Big>
              <HandLine color={T.sketch ? T.pen : T.accent} weight={1.6} seed={`obl${i}`} style={{ width: 120, marginBottom: 14 }} />
              <HandFrame style={st.card} fill={T.sketch ? T.sheet : undefined} tape={T.sketch && i === 0} seed={`obc${i}`}>
                {step.lines.map((l, k) => (
                  <View key={k} style={st.line}>
                    {l.icon === "check.empty" || l.icon === "check.done" ? (
                      <HandCheck done={l.icon === "check.done"} color={T.inkSoft} />
                    ) : (
                      <Glyph name={l.icon} size={26} color={l.color === "prio1" ? T.prio1 : T.sketch ? T.pen : T.accent} />
                    )}
                    <Text style={st.lineText}>{l.text}</Text>
                  </View>
                ))}
              </HandFrame>
            </>
          ) : step.kind === "pen" ? (
            <PenStep />
          ) : step.kind === "vault" ? (
            <VaultStep />
          ) : step.kind === "key" ? (
            <KeyStep />
          ) : step.kind === "calendar" ? (
            <CalendarStep />
          ) : step.kind === "style" ? (
            <StyleStep />
          ) : (
            <>
              <Big>Tutto pronto.</Big>
              <Text style={st.body}>Apri il taccuino e scrivi la prima attività. Quando rimetti il tappo, il telefono la legge e la mette al suo posto.</Text>
              <Text style={st.body}>Puoi rivedere questa introduzione da Penna → Impostazioni.</Text>
            </>
          )}
        </ScrollView>
      </TwosIn>
      <View style={st.bottom}>
        {i > 0 ? (
          <Press onPress={() => setI(i - 1)} hitSlop={10}>
            <Text style={st.back}>Indietro</Text>
          </Press>
        ) : (
          <View />
        )}
        <Press onPress={next}>
          <View style={st.nextBox}>
            <PaintPatch w={150} h={50} color={T.sketch ? T.highlight : T.accent} seed={`next${i}`} style={{ position: "absolute" }} />
            <Text style={[st.nextText, !T.sketch && { color: T.onAccent }]}>{last ? "Comincia" : step.kind === "info" ? "Avanti" : "Fatto, avanti"}</Text>
          </View>
        </Press>
      </View>
    </View>
  );
}

const st = themed(() =>
  StyleSheet.create({
    top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingTop: 10, height: 44 },
    dots: { flexDirection: "row", gap: 6, alignItems: "center" },
    skip: { fontSize: 17, color: T.inkSoft },
    page: { paddingHorizontal: 22, paddingTop: 26, paddingBottom: 40, gap: 12 },
    big: { fontSize: 34, fontWeight: "700", color: T.ink, lineHeight: 40 },
    body: { fontSize: 18, color: T.inkSoft, lineHeight: 25 },
    card: { paddingHorizontal: 16, paddingVertical: 10, gap: 4 },
    line: { flexDirection: "row", gap: 14, alignItems: "center", paddingVertical: 10 },
    lineText: { flex: 1, fontSize: 18, color: T.ink, lineHeight: 24 },
    action: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10, paddingVertical: 16, marginTop: 10 },
    actionText: { fontSize: 19, color: T.accent, fontWeight: "700" },
    inputBox: { marginTop: 10 },
    input: { fontSize: 17, color: T.ink, paddingHorizontal: 14, paddingVertical: 14 },
    styles: { flexDirection: "row", gap: 12, marginTop: 8 },
    styleCard: { padding: 14, minHeight: 120, gap: 6 },
    styleName: { fontSize: 21, fontWeight: "700", color: T.ink },
    styleHint: { fontSize: 15, color: T.inkSoft, lineHeight: 20 },
    presets: { flexDirection: "row", gap: 16, marginTop: 12 },
    preset: { width: 34, height: 34, alignItems: "center", justifyContent: "center" },
    bottom: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 22, paddingBottom: 12, paddingTop: 8 },
    back: { fontSize: 18, color: T.inkSoft },
    nextBox: { width: 150, height: 50, alignItems: "center", justifyContent: "center" },
    nextText: { fontSize: 20, fontWeight: "700", color: T.ink },
  })
);
