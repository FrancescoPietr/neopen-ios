// Un taccuino aperto: tutte le pagine che hai scritto, come fogli di carta (ridisegnate dai tratti della penna).
// Tocchi una pagina e la vedi grande: la ingrandisci con due dita, scorri alle altre, apri la sua nota in Obsidian.
// Il nome del taccuino si cambia da qui («Rinomina»).
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { Alert, Animated, FlatList, Linking, Modal, Pressable, ScrollView, StatusBar, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Svg, { Path } from "react-native-svg";
import { agenda } from "../app/agenda";
import { model } from "../app/model";
import { notebooks } from "../app/pageNotes";
import { PageRecord, notebookId, notebookLabel, pageId } from "../core/models";
import { T, themed } from "./theme/theme";
import { BackBar, Glyph, HandFrame, PageHeader, Press, Text, useBlockEdgeBack } from "./theme/ui";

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

/** Il colore con cui si disegna un tratto sul foglio: nero, bianco e grigi della penna sono l'inchiostro del foglio
 *  (un tratto bianco su carta chiara sparirebbe); i colori veri (rosso, blu…) restano, se abbastanza scuri da vedersi. */
function inkColor(color: number): string {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  const grey = Math.max(r, g, b) - Math.min(r, g, b) < 70;
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 200;
  return grey || light ? INK : `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** Quanto semplificare i tratti: le miniature non hanno bisogno di ogni punto della penna. */
type Detail = "thumb" | "full";
const EPS: Record<Detail, number> = { thumb: 0.25, full: 0.05 };

/** I percorsi già calcolati (ricalcolarli a ogni apertura era il rallentamento): si rifanno solo se la pagina cambia. */
const pathCache = new Map<string, { sig: number; paths: { d: string; color: string }[] }>();

/** I tratti della pagina come percorsi SVG (uno per colore), con i punti troppo vicini tolti. */
function pagePaths(r: PageRecord, detail: Detail): { d: string; color: string }[] {
  const strokes = ink(r);
  let sig = strokes.length * 100003;
  for (const s of strokes) sig += s.pts.length;
  const id = `${pageId(r.key)}|${detail}`;
  const hit = pathCache.get(id);
  if (hit && hit.sig === sig) return hit.paths;
  const e2 = EPS[detail] * EPS[detail];
  const digits = detail === "thumb" ? 1 : 2;
  const by = new Map<string, string[]>();
  for (const s of strokes) {
    const color = inkColor(s.color);
    const parts: string[] = [];
    let lx = 0;
    let ly = 0;
    for (let i = 0; i + 1 < s.pts.length; i += 3) {
      const x = s.pts[i];
      const y = s.pts[i + 1];
      const end = i + 4 >= s.pts.length;
      if (i && !end && (x - lx) * (x - lx) + (y - ly) * (y - ly) < e2) continue;
      parts.push(`${i ? "L" : "M"}${x.toFixed(digits)} ${y.toFixed(digits)}`);
      lx = x;
      ly = y;
    }
    if (s.pts.length === 3) parts.push(`L${(s.pts[0] + 0.05).toFixed(digits)} ${s.pts[1].toFixed(digits)}`);
    const list = by.get(color) ?? [];
    list.push(parts.join(""));
    by.set(color, list);
  }
  const paths = [...by.entries()].map(([color, list]) => ({ color, d: list.join("") }));
  pathCache.set(id, { sig, paths });
  return paths;
}

/** Una pagina disegnata come foglio di carta, larga `width`. */
const Sheet = memo(function Sheet({ rec, frame, width, weight = 0.22, detail = "full" }: { rec: PageRecord; frame: Frame; width: number; weight?: number; detail?: Detail }) {
  const paths = pagePaths(rec, detail);
  const height = Math.round((width * frame.h) / frame.w);
  return (
    <Svg width={width} height={height} viewBox={`${frame.x} ${frame.y} ${frame.w} ${frame.h}`} style={{ backgroundColor: PAPER }}>
      {paths.map((p) => (
        <Path key={p.color} d={p.d} stroke={p.color} strokeWidth={weight} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ))}
    </Svg>
  );
});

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
        initialNumToRender={cols * 2}
        maxToRenderPerBatch={cols * 2}
        windowSize={5}
        removeClippedSubviews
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
              <Sheet rec={item} frame={frame} width={thumb - 8} weight={0.32} detail="thumb" />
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

const BAR = 52;

/**
 * Una pagina grande: scorri alle altre, ingrandisci con due dita, apri la nota. Un tocco sulla pagina fa sparire
 * tutta l'interfaccia (e la pagina riempie lo schermo), un altro tocco la riporta. Qui dentro il gesto «indietro»
 * dal bordo è spento: scorrere da sinistra a destra va alla pagina prima, non fuori dal taccuino.
 */
function PageViewer({ pages, frame, start, onClose }: { pages: PageRecord[]; frame: Frame; start: number; onClose: () => void }) {
  useBlockEdgeBack();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [at, setAt] = useState(start);
  const [chrome, setChrome] = useState(true);
  const [ready, setReady] = useState(false);
  const fade = useRef(new Animated.Value(1)).current;
  const notes = useMemo(() => notebooks.notePaths(), []);
  const rec = pages[at] ?? pages[0];
  const path = rec ? notes[pageId(rec.key)] : undefined;

  // la pagina si disegna una volta sola, a schermo intero; con l'interfaccia visibile la si rimpicciolisce (resta nitida)
  const fullW = Math.floor(Math.min(width, (height * frame.w) / frame.h));
  const fullH = Math.round((fullW * frame.h) / frame.w);
  const freeH = height - insets.top - insets.bottom - 2 * BAR;
  const small = Math.min(1, Math.min(width - 24, (freeH * frame.w) / frame.h) / fullW);
  const scale = fade.interpolate({ inputRange: [0, 1], outputRange: [1, small] });

  // si disegna dopo l'animazione di apertura: così si apre fluido
  useEffect(() => {
    const h = setTimeout(() => setReady(true), 350);
    return () => clearTimeout(h);
  }, []);

  const toggle = () => {
    const next = !chrome;
    setChrome(next);
    Animated.timing(fade, { toValue: next ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <StatusBar hidden={!chrome} animated />
      <View style={{ flex: 1, backgroundColor: T.paper }}>
        <FlatList
          data={pages}
          horizontal
          pagingEnabled
          initialScrollIndex={start}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          keyExtractor={(r) => pageId(r.key)}
          showsHorizontalScrollIndicator={false}
          initialNumToRender={1}
          maxToRenderPerBatch={1}
          windowSize={3}
          extraData={`${at}|${ready}`}
          onMomentumScrollEnd={(e) => setAt(Math.max(0, Math.min(pages.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))))}
          renderItem={({ item, index }) => (
            <ScrollView style={{ width, height }} maximumZoomScale={5} minimumZoomScale={1} bouncesZoom showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false}>
              <Pressable onPress={toggle} style={{ width, height, alignItems: "center", justifyContent: "center" }}>
                <Animated.View style={{ transform: [{ scale }] }}>
                  {ready && Math.abs(index - at) <= 1 ? <Sheet rec={item} frame={frame} width={fullW} /> : <View style={{ width: fullW, height: fullH, backgroundColor: PAPER }} />}
                </Animated.View>
              </Pressable>
            </ScrollView>
          )}
        />
        <Animated.View pointerEvents={chrome ? "box-none" : "none"} style={[st.viewerBar, { top: insets.top, opacity: fade }]}>
          <Pressable onPress={onClose} disabled={!chrome} hitSlop={12} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Glyph name="close" size={18} color={T.accent} />
            <Text style={{ fontSize: 17, color: T.accent }}>Chiudi</Text>
          </Pressable>
          <Text style={{ fontSize: 17, color: T.inkSoft }}>
            {at + 1} di {pages.length}
          </Text>
        </Animated.View>
        <Animated.View pointerEvents={chrome ? "box-none" : "none"} style={[st.viewerFoot, { bottom: insets.bottom, opacity: fade }]}>
          <Text style={{ fontSize: 17, color: T.ink, flex: 1 }} numberOfLines={1}>
            Pagina {rec?.key.page}
            <Text style={{ color: T.inkSoft }}> · {rec ? day(rec.updated) : ""}</Text>
          </Text>
          {path ? (
            <Pressable onPress={() => Linking.openURL(agenda.obsidianLink(path)).catch(() => undefined)} disabled={!chrome} hitSlop={10} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Glyph name="note" size={18} color={T.accent} />
              <Text style={{ fontSize: 17, color: T.accent }}>Apri la nota</Text>
            </Pressable>
          ) : null}
        </Animated.View>
      </View>
    </Modal>
  );
}

const st = themed(() => StyleSheet.create({
  note: { fontSize: 15, color: T.inkSoft, marginBottom: 12 },
  caption: { fontSize: 15, color: T.ink, marginTop: 6, marginLeft: 4 },
  captionSoft: { color: T.inkSoft },
  viewerBar: { position: "absolute", left: 0, right: 0, height: BAR, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  viewerFoot: { position: "absolute", left: 0, right: 0, height: BAR, paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
}));
