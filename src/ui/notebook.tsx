// Un taccuino aperto: tutte le pagine che hai scritto, come fogli di carta (ridisegnate dai tratti della penna).
// Tocchi una pagina e la vedi grande: la ingrandisci con due dita, scorri alle altre, apri la sua nota in Obsidian.
// Il nome del taccuino si cambia da qui («Rinomina»).
import { useEffect, useMemo, useState } from "react";
import { Alert, FlatList, Linking, Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { agenda } from "../app/agenda";
import { model } from "../app/model";
import { notebooks } from "../app/pageNotes";
import { PageRecord, notebookId, notebookLabel, pageId } from "../core/models";
import { T, themed } from "./theme/theme";
import { BackBar, Glyph, HandFrame, PageHeader, Press, Text } from "./theme/ui";

/** Il colore della carta e dell'inchiostro delle pagine: come il foglio vero, qualunque sia l'aspetto dell'app. */
const PAPER = "#FBF8F0";
const INK = "#1E1F26";

/** Chiede il nuovo nome del taccuino (vuoto = nome di base) e rinomina note e cartella. */
export function askNotebookName(nb: string, label: string, current: string, run: (name: string) => void) {
  Alert.prompt(
    "Nome del taccuino",
    `Lo usano le note («${label} - pagina 3» diventa «Nome - pagina 3»), la sua cartella in Obsidian e l'app. Le note già fatte si rinominano, con i collegamenti aggiornati. Vuoto = nome di base.`,
    [
      { text: "Annulla", style: "cancel" },
      { text: "Salva", onPress: (v?: string) => run(v ?? "") },
    ],
    "plain-text",
    current
  );
}

/** Lo spazio del foglio: lo stesso per tutte le pagine del taccuino (così ogni pagina mostra la scrittura dov'è davvero). */
interface Frame {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ink = (r: PageRecord) => r.strokes.filter((s) => s.tip !== 1 && s.pts.length >= 3);

function frameOf(pages: PageRecord[]): Frame {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of pages)
    for (const s of ink(r))
      for (let i = 0; i + 1 < s.pts.length; i += 3) {
        const x = s.pts[i];
        const y = s.pts[i + 1];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
  if (!Number.isFinite(x0)) return { x: 0, y: 0, w: 60, h: 85 };
  const m = 3;
  const x = Math.max(0, x0 - m);
  const y = Math.max(0, y0 - m);
  let w = x1 + m - x;
  let h = y1 + m - y;
  // un foglio, non una striscia: almeno in proporzione da quaderno
  if (h < w * 1.25) h = w * 1.25;
  if (w < h / 1.6) w = h / 1.6;
  return { x, y, w, h };
}

/** I tratti della pagina come percorsi SVG (uno per colore). */
function pagePaths(r: PageRecord): { d: string; color: string }[] {
  const by = new Map<string, string[]>();
  for (const s of ink(r)) {
    const rgb = s.color & 0xffffff;
    // il nero (o quasi) della penna è l'inchiostro del foglio
    const color = rgb === 0 || ((rgb >> 16) & 255) + ((rgb >> 8) & 255) + (rgb & 255) < 90 ? INK : `#${rgb.toString(16).padStart(6, "0")}`;
    const parts: string[] = [];
    for (let i = 0; i + 1 < s.pts.length; i += 3) parts.push(`${i ? "L" : "M"}${s.pts[i].toFixed(2)} ${s.pts[i + 1].toFixed(2)}`);
    if (s.pts.length === 3) parts.push(`L${(s.pts[0] + 0.05).toFixed(2)} ${s.pts[1].toFixed(2)}`);
    const list = by.get(color) ?? [];
    list.push(parts.join(""));
    by.set(color, list);
  }
  return [...by.entries()].map(([color, list]) => ({ color, d: list.join("") }));
}

/** Una pagina disegnata come foglio di carta, larga `width`. */
function Sheet({ rec, frame, width, weight = 0.22 }: { rec: PageRecord; frame: Frame; width: number; weight?: number }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const paths = useMemo(() => pagePaths(rec), [rec, rec.strokes.length]);
  const height = Math.round((width * frame.h) / frame.w);
  return (
    <Svg width={width} height={height} viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`} style={{ backgroundColor: PAPER }}>
      {paths.map((p) => (
        <Path key={p.color} d={p.d} stroke={p.color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
}

const day = (ms: number) => (ms ? new Date(ms).toLocaleDateString("it-IT", { day: "numeric", month: "short" }) : "");

/** Le pagine del taccuino, aggiornate mentre scrivi. */
function usePages(nb: string): PageRecord[] {
  const [tick, setTick] = useState(0);
  useEffect(() => model.store.subscribe(() => setTick((n) => n + 1)), []);
  return useMemo(
    () => [...model.store.pages.values()].filter((r) => notebookId(r.key) === nb && ink(r).length).sort((a, b) => a.key.page - b.key.page),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [nb, tick]
  );
}

export function NotebookScreen({ nb, onClose }: { nb: string; onClose: () => void }) {
  const pages = usePages(nb);
  const frame = useMemo(() => frameOf(pages), [pages]);
  const { width } = useWindowDimensions();
  const cols = width > 700 ? 4 : width > 500 ? 3 : 2;
  const gap = 14;
  const thumb = Math.floor((Math.min(width, 1000) - 32 - gap * (cols - 1)) / cols);
  const [open, setOpen] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const key = pages[0]?.key ?? { section: 0, owner: 0, note: Number(nb.split("_")[2] ?? 0) };
  const label = notebookLabel(key);
  const named = label !== `Quaderno ${key.note}`;
  const rename = () =>
    askNotebookName(nb, label, named ? label : "", async (name) => {
      setBusy(true);
      setMsg(await model.renameNotebook(nb, name));
      setBusy(false);
    });

  return (
    <View style={{ flex: 1 }}>
      <BackBar
        label="Penna"
        onPress={onClose}
        right={
          <Pressable onPress={rename} disabled={busy} hitSlop={10} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Glyph name="label" size={18} color={T.accent} />
            <Text style={{ fontSize: 17, color: T.accent }}>Rinomina</Text>
          </Pressable>
        }
      />
      <FlatList
        key={cols}
        data={pages}
        numColumns={cols}
        keyExtractor={(r) => pageId(r.key)}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 40 }}
        columnWrapperStyle={cols > 1 ? { gap } : undefined}
        ListHeaderComponent={
          <View>
            <PageHeader title={label} subtitle={`${named ? `n. ${key.note} · ` : ""}${pages.length} ${pages.length === 1 ? "pagina" : "pagine"}`} inset={false} />
            {busy ? <Text style={st.note}>Rinomino le note…</Text> : msg ? <Text style={st.note}>{msg}</Text> : null}
          </View>
        }
        ListEmptyComponent={<Text style={st.note}>Nessuna pagina scritta in questo taccuino.</Text>}
        renderItem={({ item, index }) => (
          <Press onPress={() => setOpen(index)} style={{ width: thumb, marginBottom: gap + 4 }}>
            <HandFrame style={{ padding: 3 }} seed={`pg${pageId(item.key)}`} fill={PAPER}>
              <Sheet rec={item} frame={frame} width={thumb - 8} weight={0.32} />
            </HandFrame>
            <Text style={st.caption} numberOfLines={1}>
              Pagina {item.key.page}
              <Text style={st.captionSoft}> · {day(item.updated)}</Text>
            </Text>
          </Press>
        )}
      />
      {open !== null && pages.length ? <PageViewer pages={pages} frame={frame} start={Math.min(open, pages.length - 1)} onClose={() => setOpen(null)} /> : null}
    </View>
  );
}

/** Una pagina grande: scorri alle altre, ingrandisci con due dita, apri la nota. */
function PageViewer({ pages, frame, start, onClose }: { pages: PageRecord[]; frame: Frame; start: number; onClose: () => void }) {
  const { width, height } = useWindowDimensions();
  const [at, setAt] = useState(start);
  const notes = useMemo(() => notebooks.notePaths(), []);
  const rec = pages[at] ?? pages[0];
  const path = rec ? notes[pageId(rec.key)] : undefined;
  const sheetW = Math.min(width - 24, ((height - 190) * frame.w) / frame.h);
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: T.paper }} edges={["top", "bottom"]}>
        <View style={st.viewerBar}>
          <Pressable onPress={onClose} hitSlop={12} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Glyph name="close" size={18} color={T.accent} />
            <Text style={{ fontSize: 17, color: T.accent }}>Chiudi</Text>
          </Pressable>
          <Text style={{ fontSize: 17, color: T.inkSoft }}>
            {at + 1} di {pages.length}
          </Text>
        </View>
        <FlatList
          data={pages}
          horizontal
          pagingEnabled
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(r) => pageId(r.key)}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setAt(Math.max(0, Math.min(pages.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))))}
          renderItem={({ item }) => (
            <ScrollView style={{ width }} contentContainerStyle={{ alignItems: "center", justifyContent: "center", flexGrow: 1 }} maximumZoomScale={5} minimumZoomScale={1} centerContent bouncesZoom showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
              <View style={st.paper}>
                <Sheet rec={item} frame={frame} width={sheetW} />
              </View>
            </ScrollView>
          )}
        />
        <View style={st.viewerFoot}>
          <Text style={{ fontSize: 17, color: T.ink, flex: 1 }} numberOfLines={1}>
            Pagina {rec?.key.page}
            <Text style={{ color: T.inkSoft }}> · {rec ? day(rec.updated) : ""}</Text>
          </Text>
          {path ? (
            <Pressable onPress={() => Linking.openURL(agenda.obsidianLink(path)).catch(() => undefined)} hitSlop={10} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Glyph name="note" size={18} color={T.accent} />
              <Text style={{ fontSize: 17, color: T.accent }}>Apri la nota</Text>
            </Pressable>
          ) : null}
        </View>
      </SafeAreaView>
    </Modal>
  );
}

const st = themed(() => StyleSheet.create({
  note: { fontSize: 15, color: T.inkSoft, marginBottom: 12 },
  caption: { fontSize: 15, color: T.ink, marginTop: 6, marginLeft: 4 },
  captionSoft: { color: T.inkSoft },
  viewerBar: { height: 48, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  viewerFoot: { minHeight: 52, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  paper: { shadowColor: "#000", shadowOpacity: 0.25, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } },
}));
