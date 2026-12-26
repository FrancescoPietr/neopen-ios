// Building blocks that follow the look: texts in the chosen handwriting and colors, and everything that would be a
// perfect digital shape (lines, boxes, circles, check boxes, switches, dots) drawn as if with a pen.
import { createContext, ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Animated, Image, LayoutChangeEvent, PanResponder, Pressable, PressableProps, StyleProp, StyleSheet, Text as RNText, TextInput as RNTextInput, TextInputProps, TextProps, TextStyle, View, ViewStyle, useWindowDimensions } from "react-native";
import Svg, { Circle, ClipPath, Defs, G, Line, Path, Pattern, Rect } from "react-native-svg";
import { ELEMENT } from "./catalog";
import { drawings } from "./drawings";
import { drawnPath, drawnPathIn, dryStreaks, hatchShadow, profileLine, roughBlob, roughCircle, roughLine, roughPatch, roughRect, strokesPath } from "./rough";
import { T, theme } from "./theme";

/** A hand line between two points: yours (drawn with the pen) if there is one, else the app's. */
function line(x1: number, y1: number, x2: number, y2: number, seed: string, amp: number): string {
  const prof = drawings.get("rule")?.profile;
  return prof?.length ? profileLine(x1, y1, x2, y2, prof, seed) : roughLine(x1, y1, x2, y2, seed, amp);
}

// ---------------------------------------------------------------- texts

const InText = createContext(false);

/** The hand font has no "·", "–", "—": they become its "•" and "-". */
function swapMissing(children: ReactNode): ReactNode {
  if (!T.hand) return children;
  const fix = (x: string) => x.replace(/·/g, "•").replace(/[–—]/g, "-");
  if (typeof children === "string") return fix(children);
  if (Array.isArray(children)) return children.map((c) => (typeof c === "string" ? fix(c) : c));
  return children;
}

function adapt(style: StyleProp<TextStyle>, nested: boolean): TextStyle {
  const flat = (StyleSheet.flatten(style) ?? {}) as TextStyle;
  const out: { -readonly [K in keyof TextStyle]: TextStyle[K] } = nested ? { ...flat } : { color: T.ink, ...flat };
  if (!nested || flat.fontSize) out.fontSize = (flat.fontSize ?? 15) * T.textScale;
  if (flat.lineHeight) out.lineHeight = flat.lineHeight * T.textScale;
  if (T.fontFamily) {
    out.fontFamily = T.fontFamily;
    const w = Number(flat.fontWeight ?? 400);
    delete out.fontWeight;
    delete out.fontVariant;
    // the handwriting has no bold: a heavier stroke (the text drawn twice, a hair apart)
    if (w >= 600) {
      out.textShadowColor = (out.color as string) ?? T.ink;
      out.textShadowOffset = { width: 0.55, height: 0 };
      out.textShadowRadius = 0.01;
    }
  }
  return out;
}

export function Text({ style, children, ...rest }: TextProps) {
  const nested = useContext(InText);
  return (
    <InText.Provider value={true}>
      <RNText {...rest} style={adapt(style, nested)}>
        {swapMissing(children)}
      </RNText>
    </InText.Provider>
  );
}

export function TextInput({ style, placeholderTextColor, ...rest }: TextInputProps) {
  return <RNTextInput {...rest} placeholderTextColor={placeholderTextColor ?? T.faint} selectionColor={T.accent} style={adapt(style, false)} />;
}

// ---------------------------------------------------------------- animation "on twos"

/** Hand-made animation: 12 drawings a second (every frame held for two of a film's 24), never smooth. */
export const TWOS_MS = 83;

/**
 * Plays `frames` drawings, one every 83 ms, each time `trigger` changes (and once at the start if `onMount`).
 * Returns the drawing on screen (0…frames-1) or -1 when still.
 */
export function useTwos(trigger: unknown, frames: number, onMount = false): number {
  const [frame, setFrame] = useState(onMount ? 0 : -1);
  const first = useRef(true);
  useEffect(() => {
    if (first.current && !onMount) {
      first.current = false;
      return;
    }
    first.current = false;
    let i = 0;
    setFrame(0);
    const t = setInterval(() => {
      i++;
      if (i >= frames) {
        clearInterval(t);
        setFrame(-1);
      } else setFrame(i);
    }, TWOS_MS);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger]);
  return frame;
}

/** A screen (or a card) that arrives as if put down on the desk: 4 drawings, a little turned, then still. */
/**
 * Pull-to-refresh that spins only when you pull. Tied to the agenda's "loading" instead, the spinner also appeared on
 * the automatic re-reads (pen, calendar, back to the app) and pushed the whole page down by itself every so often.
 */
export function usePull(run: () => Promise<unknown>): { refreshing: boolean; onRefresh: () => void } {
  const [refreshing, setRefreshing] = useState(false);
  const busy = useRef(false);
  const onRefresh = () => {
    if (busy.current) return;
    busy.current = true;
    setRefreshing(true);
    void run()
      .catch(() => undefined)
      .finally(() => {
        busy.current = false;
        setRefreshing(false);
      });
  };
  return { refreshing, onRefresh };
}

export function TwosIn({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle>; seed?: string }) {
  // (le pagine si aprono ferme: niente movimento all'apertura, sembrava un caricamento)
  return <View style={[{ flex: 1 }, style]}>{children}</View>;
}

/** A button pressed like a rubber stamp: it sinks and turns a hair, then comes back in two drawings. */
export function Press({ style, children, ...rest }: PressableProps & { style?: StyleProp<ViewStyle>; children?: ReactNode }) {
  const [down, setDown] = useState(false);
  const back = useTwos(down, 2);
  const tilt = useRef((Math.random() - 0.5) * 1.6).current;
  const pose = down
    ? { transform: [{ scale: 0.96 }, { rotate: `${tilt}deg` }] }
    : back === 0
      ? { transform: [{ scale: 1.02 }, { rotate: `${-tilt / 2}deg` }] }
      : null;
  return (
    <Pressable {...rest} onPressIn={(e) => (setDown(true), rest.onPressIn?.(e))} onPressOut={(e) => (setDown(false), rest.onPressOut?.(e))} style={[style, pose]}>
      {children}
    </Pressable>
  );
}

// ---------------------------------------------------------------- size of a view

function useSize(): [{ w: number; h: number }, (e: LayoutChangeEvent) => void] {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 0.5 || Math.abs(height - size.h) > 0.5) setSize({ w: width, h: height });
  };
  return [size, onLayout];
}

/** A seed fixed for the life of the element (each line wobbles its own way, always the same). */
function useSeed(given?: string): string {
  const r = useRef(given ?? Math.random().toString(36).slice(2, 8));
  return r.current;
}

const strokeW = (size: number) => Math.max(1.5, size * 0.075);

// ---------------------------------------------------------------- drawings

/** An element of the catalogue (icons, arrows…), hand-drawn. */
export function Glyph({ name, size = 22, color, weight = 1, style }: { name: string; size?: number; color?: string; weight?: number; style?: StyleProp<ViewStyle> }) {
  const el = ELEMENT.get(name);
  const v = theme.version;
  const d = useMemo(() => {
    const drawn = drawings.get(name);
    if (drawn?.strokes.length) return drawnPath(drawn.strokes, size);
    return el ? strokesPath(el.strokes, name, size) : "";
  }, [name, size, el, v]);
  if (!el || !d) return null;
  const sw = strokeW(size) * weight;
  return (
    <View style={[{ width: size, height: size }, style]} pointerEvents="none">
      <Svg width={size} height={size} viewBox={`${-sw} ${-sw} ${size + 2 * sw} ${size + 2 * sw}`}>
        <Path d={d} stroke={color ?? T.ink} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
    </View>
  );
}

/** A horizontal line drawn by hand, as wide as its place. */
export function HandLine({ color, weight = 1, style, seed }: { color?: string; weight?: number; style?: StyleProp<ViewStyle>; seed?: string }) {
  const [size, onLayout] = useSize();
  const s = useSeed(seed);
  const d = useMemo(() => (size.w ? line(1, 3, size.w - 1, 3, s, Math.min(1.4, size.w / 160)) : ""), [size.w, s, theme.version]);
  return (
    <View style={[{ height: 6 }, style]} onLayout={onLayout} pointerEvents="none">
      {d ? (
        <Svg width={size.w} height={6}>
          <Path d={d} stroke={color ?? T.line} strokeWidth={1.3 * weight} strokeLinecap="round" fill="none" />
        </Svg>
      ) : null}
    </View>
  );
}

/** A short vertical stroke (the color of an event's calendar), as tall as its place. */
export function HandBar({ color, style }: { color: string; style?: StyleProp<ViewStyle> }) {
  const [size, onLayout] = useSize();
  const s = useSeed();
  const d = useMemo(() => (size.h ? line(3, 2, 3, size.h - 2, s, 0.7) : ""), [size.h, s, theme.version]);
  return (
    <View style={[{ width: 6, alignSelf: "stretch" }, style]} onLayout={onLayout} pointerEvents="none">
      {d ? (
        <Svg width={6} height={size.h}>
          <Path d={d} stroke={color} strokeWidth={3.2} strokeLinecap="round" fill="none" />
        </Svg>
      ) : null}
    </View>
  );
}

/** The line under a row of a list (instead of the thin digital border). */
export function RowLine({ left = 16 }: { left?: number }) {
  return <HandLine style={{ position: "absolute", left, right: 8, bottom: -3 }} />;
}

/** A patch of paint with dry-brush streaks (the paper shows through): highlights, priorities, the open tab. */
export function PaintPatch({ w, h, color, seed, style, jitter = 4 }: { w: number; h: number; color: string; seed: string; style?: StyleProp<ViewStyle>; jitter?: number }) {
  const shape = useMemo(() => (T.sketch ? roughPatch(1, 1, w - 2, h - 2, seed, jitter) : roughBlob(w / 2, h / 2, Math.min(w, h) / 2 - 1, seed, 0.06)), [w, h, seed, jitter, theme.version]);
  const streaks = useMemo(() => (T.sketch ? dryStreaks(0, 0, w, h, seed, 0.9) : ""), [w, h, seed, theme.version]);
  const id = `pp${seed.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <Svg width={w} height={h} style={style} pointerEvents="none">
      <Defs>
        <ClipPath id={id}>
          <Path d={shape} />
        </ClipPath>
      </Defs>
      <Path d={shape} fill={color} />
      {streaks ? (
        <G clipPath={`url(#${id})`}>
          <Path d={streaks} stroke={T.paper} strokeWidth={1.1} strokeLinecap="round" opacity={0.55} />
        </G>
      ) : null}
    </Svg>
  );
}

/**
 * A box drawn by hand around its content (cards, buttons). `fill` = the paper inside.
 * Sketchbook: the pen goes round twice (the corners cross), the inside is a piece of paper with uneven edges, a hatched
 * shadow outside on bigger boxes, and a strip of tape if asked. The lines "boil" for a moment when the box appears.
 */
export function HandFrame({ children, style, color, fill, weight = 1, seed, shadow, tape }: { children?: ReactNode; style?: StyleProp<ViewStyle>; color?: string; fill?: string; weight?: number; seed?: string; shadow?: boolean; tape?: boolean }) {
  const [size, onLayout] = useSize();
  const s = useSeed(seed);
  const sk = T.sketch;
  const k = s;
  const d = useMemo(() => {
    if (!size.w) return "";
    const amp = Math.min(1.5, Math.max(0.6, size.w / 200));
    const prof = drawings.get("rule")?.profile;
    return sk ? roughRect(size.w, size.h, k, 2, amp * 1.4, prof) + roughRect(size.w, size.h, k + "2", 3.5, amp * 1.6, prof) : roughRect(size.w, size.h, k, 2, amp, prof);
  }, [size.w, size.h, k, sk, theme.version]);
  const big = size.w >= 160 && size.h >= 56;
  const withShadow = sk && (shadow ?? (big && !!fill));
  const sh = useMemo(() => (withShadow && size.w ? hatchShadow(size.w, size.h, s) : ""), [withShadow, size.w, size.h, s, theme.version]);
  const sheet = useMemo(() => (sk && fill && size.w ? roughPatch(2, 2, size.w - 4, size.h - 4, s + "sh", Math.min(6, size.w / 30)) : ""), [sk, fill, size.w, size.h, s, theme.version]);
  const tp = useMemo(() => (sk && tape && size.w ? roughPatch(size.w - 74, -9, 56, 18, s + "tp", 3) : ""), [sk, tape, size.w, s, theme.version]);
  const lineColor = color ?? (sk ? T.pen : T.line);
  return (
    <View style={[style, { backgroundColor: undefined }]} onLayout={onLayout}>
      {fill && !sk ? <View style={[StyleSheet.absoluteFill, { backgroundColor: fill, margin: 3, borderRadius: 4 }]} pointerEvents="none" /> : null}
      {sheet ? (
        <Svg width={size.w} height={size.h} style={StyleSheet.absoluteFill} pointerEvents="none">
          <Path d={sheet} fill={fill} />
        </Svg>
      ) : null}
      {children}
      {d ? (
        <Svg width={size.w + 10} height={size.h + 12} style={{ position: "absolute", left: 0, top: tp ? -10 : 0 }} pointerEvents="none">
          <G transform={tp ? "translate(0 10)" : undefined}>
            {sh ? <Path d={sh} stroke={T.pen} strokeWidth={1} strokeLinecap="round" opacity={0.45} fill="none" /> : null}
            <Path d={d} stroke={lineColor} strokeWidth={(sk ? 1.4 : 1.5) * weight} strokeLinecap="round" fill="none" opacity={sk ? 0.9 : 1} />
            {tp ? <Path d={tp} fill={T.highlight} opacity={0.5} /> : null}
          </G>
        </Svg>
      ) : null}
    </View>
  );
}

/** The check box of a task: a circle drawn with the pen; ticked = a tick that goes past the circle. */
export function HandCheck({ done, color, size = 24, onPress, paint }: { done: boolean; color: string; size?: number; onPress?: () => void; paint?: string }) {
  const s = useSeed();
  const drawTick = useTwos(done, 4);
  const sk = T.sketch;
  const ring2 = useMemo(() => (sk ? roughCircle(size / 2 + 0.6, size / 2 + 0.4, size / 2 - 2.6, size / 2 - 3.4, s + "2", 0.08, -1.2) : ""), [sk, size, s, theme.version]);
  const blob = useMemo(() => (sk && paint ? roughPatch(size / 2 - 6, size / 2 - 5, 12, 11, s + "p", 2.5) : ""), [sk, paint, size, s, theme.version]);
  const circle = useMemo(() => {
    const drawn = drawings.get("check.empty");
    return drawn?.strokes.length ? drawnPathIn(drawn.strokes, size, size, 1.5) : roughCircle(size / 2, size / 2, size / 2 - 3, size / 2 - 3, s, 0.07);
  }, [size, s, theme.version]);
  const tick = useMemo(() => {
    const drawn = drawings.get("check.done");
    return drawn?.strokes.length ? drawnPath(drawn.strokes, size) : strokesPath(ELEMENT.get("check.done")!.strokes, "tick" + s, size);
  }, [size, s, theme.version]);
  return (
    <Pressable onPress={onPress} hitSlop={10} style={{ width: size, height: size }}>
      <Svg width={size + 6} height={size + 6} viewBox={`-3 -3 ${size + 6} ${size + 6}`} style={{ position: "absolute", left: -3, top: -3 }}>
        {blob && !done ? <Path d={blob} fill={paint} opacity={0.85} /> : null}
        <Path d={circle} stroke={done ? T.faint : color} strokeWidth={1.8} strokeLinecap="round" fill="none" />
        {ring2 && !done ? <Path d={ring2} stroke={color} strokeWidth={1.1} strokeLinecap="round" fill="none" opacity={0.7} /> : null}
        {done ? (
          // the tick is drawn on twos: a third, two thirds, all of it
          <Path d={tick} stroke={T.ink} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" fill="none" strokeDasharray={drawTick >= 0 ? "60 200" : undefined} strokeDashoffset={drawTick >= 0 ? [52, 38, 22, 8][drawTick] : undefined} />
        ) : null}
      </Svg>
    </Pressable>
  );
}

/** A circle drawn around something (the number of today). */
export function HandRing({ size, color, weight = 1 }: { size: number; color?: string; weight?: number }) {
  const s = useSeed();
  const d = useMemo(() => {
    const drawn = drawings.get("today");
    return drawn?.strokes.length ? drawnPathIn(drawn.strokes, size, size, 2) : roughCircle(size / 2, size / 2, size / 2 - 3, size / 2 - 4, s, 0.06, 0.5);
  }, [size, s, theme.version]);
  return (
    <Svg width={size} height={size} style={{ position: "absolute" }} pointerEvents="none">
      <Path d={d} stroke={color ?? T.accent} strokeWidth={2.2 * weight} strokeLinecap="round" fill="none" />
    </Svg>
  );
}

/** A small blob of ink (the dot of a busy day). */
export function Dot({ size = 7, color }: { size?: number; color?: string }) {
  const s = useSeed();
  const drawn = drawings.get("dot");
  const d = useMemo(
    () => (drawn?.strokes.length ? drawnPathIn(drawn.strokes, size + 2, size + 2, size / 3 + 1) : roughBlob(size / 2 + 1, size / 2 + 1, size / 2, s, 0.12)),
    [size, s, theme.version]
  );
  return (
    <Svg width={size + 2} height={size + 2} pointerEvents="none">
      {drawn?.strokes.length ? (
        <Path d={d} stroke={color ?? T.ink} strokeWidth={(size * 2) / 3} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      ) : (
        <Path d={d} fill={color ?? T.ink} />
      )}
    </Svg>
  );
}

/** On/off drawn by hand: a long loop with a blob inside, on the right and colored when on. */
export function HandSwitch({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  const s = useSeed();
  const W = 52;
  const H = 30;
  const loop = useMemo(() => roughCircle(W / 2, H / 2, W / 2 - 3, H / 2 - 3, s, 0.04, 0.3), [s]);
  const knob = useMemo(() => roughBlob(value ? W - 15 : 15, H / 2, 9, s + (value ? "1" : "0"), 0.1), [value, s]);
  return (
    <Pressable onPress={() => onChange(!value)} hitSlop={8} style={{ width: W, height: H }}>
      <Svg width={W} height={H}>
        <Path d={loop} stroke={value ? T.accent : T.line} strokeWidth={1.8} strokeLinecap="round" fill="none" />
        <Path d={knob} fill={value ? T.accent : T.faint} />
      </Svg>
    </Pressable>
  );
}

/** A straight line with a blob at the start (the time "now" in a day). */
export function NowMark({ color }: { color?: string }) {
  const [size, onLayout] = useSize();
  const s = useSeed();
  const d = useMemo(() => (size.w ? line(8, 5, size.w - 2, 5, s, 0.8) : ""), [size.w, s, theme.version]);
  const blob = useMemo(() => roughBlob(5, 5, 4, s), [s]);
  return (
    <View style={{ height: 10, flex: 1 }} onLayout={onLayout} pointerEvents="none">
      {d ? (
        <Svg width={size.w} height={10}>
          <Path d={blob} fill={color ?? T.accent} />
          <Path d={d} stroke={color ?? T.accent} strokeWidth={2} strokeLinecap="round" fill="none" />
        </Svg>
      ) : null}
    </View>
  );
}

// ---------------------------------------------------------------- layout

/** Spacing used everywhere, so screens line up: side margin, small gap, gap between sections. */
export const SPACE = { side: 16, gap: 8, section: 20 };

/** The bar to go back, the same on every screen: "‹ Where you go back to" on the left, an optional title. */
/** The way back of the pages on screen, the last opened on top (each BackBar puts its own). */
const backStack: { current: () => void }[] = [];

/** Chi è aperto sopra tutto (la pagina grande di un taccuino) spegne il gesto «indietro» dal bordo finché c'è. */
let backBlocked = 0;
export function useBlockEdgeBack() {
  useEffect(() => {
    backBlocked++;
    return () => {
      backBlocked--;
    };
  }, []);
}

/**
 * Swipe from the left edge to the right: back to the page before (like the "‹" at the top). Only from the first
 * few points of the screen, so the swipes inside the pages (days, months) keep working. The page follows the finger.
 */
export function EdgeSwipeBack({ children }: { children: ReactNode }) {
  const tx = useRef(new Animated.Value(0)).current;
  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_e, g) => backBlocked === 0 && backStack.length > 0 && g.x0 < 30 && g.dx > 8 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderMove: (_e, g) => tx.setValue(Math.max(0, Math.min(g.dx, 160)) * 0.45),
      onPanResponderRelease: (_e, g) => {
        if (g.dx > 70 || (g.dx > 30 && g.vx > 0.5)) backStack[backStack.length - 1]?.current();
        Animated.timing(tx, { toValue: 0, duration: 160, useNativeDriver: true }).start();
      },
      onPanResponderTerminate: () => Animated.timing(tx, { toValue: 0, duration: 160, useNativeDriver: true }).start(),
      onPanResponderTerminationRequest: () => false,
    })
  ).current;
  return (
    <Animated.View style={{ flex: 1, transform: [{ translateX: tx }] }} {...pan.panHandlers}>
      {children}
    </Animated.View>
  );
}

export function BackBar({ label, onPress, title, right }: { label: string; onPress: () => void; title?: string; right?: ReactNode }) {
  const back = useRef(onPress);
  back.current = onPress;
  useEffect(() => {
    const entry = { current: () => back.current() };
    backStack.push(entry);
    return () => {
      const i = backStack.indexOf(entry);
      if (i >= 0) backStack.splice(i, 1);
    };
  }, []);
  return (
    <View style={{ height: 44, flexDirection: "row", alignItems: "center", paddingHorizontal: SPACE.side }}>
      <Pressable onPress={onPress} hitSlop={12} style={{ flexDirection: "row", alignItems: "center", gap: 4, flex: 1 }}>
        <Glyph name="nav.back" size={18} color={T.accent} weight={1.2} />
        <Text style={{ fontSize: 18, color: T.accent }}>{label}</Text>
      </Pressable>
      {title ? <Text style={{ fontSize: 19, fontWeight: "700", color: T.ink }}>{title}</Text> : null}
      <View style={{ flex: 1, alignItems: "flex-end" }}>{right}</View>
    </View>
  );
}

/**
 * The top of every page, always the same: big title (underlined twice by hand in the sketchbook), a line under it
 * (date, status) and, on the right, the page's own button.
 */
export function PageHeader({ title, subtitle, right, inset = true }: { title: string; subtitle?: string; right?: ReactNode; inset?: boolean }) {
  return (
    <View style={{ paddingHorizontal: inset ? SPACE.side : 0, paddingTop: SPACE.gap * 3, paddingBottom: SPACE.gap * 1.5 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: SPACE.gap * 2 }}>
        {/* su uno schermo più stretto il titolo si rimpicciolisce invece di finire con «…» */}
        <Text style={{ flex: 1, fontSize: 36, fontWeight: "700", color: T.ink }} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
          {title}
        </Text>
        {right}
      </View>
      <View style={{ width: Math.min(200, 40 + title.length * 15), marginTop: -2 }}>
        <HandLine color={T.sketch ? T.pen : T.accent} weight={1.5} seed={`ph1${title}`} />
        {T.sketch ? <HandLine color={T.pen} weight={1} seed={`ph2${title}`} style={{ marginTop: -3, marginLeft: 8 }} /> : null}
      </View>
      {subtitle ? <Text style={{ fontSize: 17, color: T.inkSoft, marginTop: 4 }}>{subtitle}</Text> : null}
    </View>
  );
}

// ---------------------------------------------------------------- paper

/** The background of the screens: the paper color with its ruling (dots, lines, squares or nothing). */
export function Paper({ children, style }: { children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  const pattern = T.look.pattern;
  const G = 24;
  // the ruling as big as the screen, drawn again when it changes size (with "100%" it stayed as big as the closed
  // Duo: opened, the right half had no dots)
  const { width: W, height: H } = useWindowDimensions();
  return (
    <View style={[{ flex: 1, backgroundColor: T.paper }, style]}>
      {T.sketch ? <Collage /> : null}
      {pattern !== "liscio" ? (
        <Svg key={`${W}x${H}`} width={W} height={H} style={{ position: "absolute", left: 0, top: 0 }} pointerEvents="none">
          <Defs>
            <Pattern id="ruling" x="0" y="0" width={G} height={G} patternUnits="userSpaceOnUse">
              {pattern === "puntini" ? <Circle cx={G / 2} cy={G / 2} r={1.1} fill={T.rule} /> : null}
              {pattern === "righe" ? <Line x1="0" y1={G - 0.5} x2={G} y2={G - 0.5} stroke={T.rule} strokeWidth={1} /> : null}
              {pattern === "quadretti" ? <Path d={`M0 ${G - 0.5}H${G}M${G - 0.5} 0V${G}`} stroke={T.rule} strokeWidth={0.8} /> : null}
            </Pattern>
          </Defs>
          <Rect x="0" y="0" width={W} height={H} fill="url(#ruling)" />
        </Svg>
      ) : null}
      {T.sketch ? <Image source={GRAIN} resizeMode="repeat" style={[StyleSheet.absoluteFill, { opacity: T.dark ? 0.35 : 0.75 }]} pointerEvents="none" /> : null}
      {children}
    </View>
  );
}

const GRAIN = require("../../../assets/paper-grain.png");

/**
 * Behind everything, in the sketchbook style: a few big shapes of paint, faded, on a diagonal (top right, middle left,
 * bottom left) so they frame the column of content without competing with it, one long pen line and the pencil margin.
 */
function Collage() {
  const { width: W, height: H } = useWindowDimensions();
  const v = theme.version;
  const shapes = useMemo(
    () => [
      { d: roughPatch(W * 0.62, -40, W * 0.55, H * 0.2, "c1", 18), c: T.bg1, st: dryStreaks(W * 0.62, -40, W * 0.55, H * 0.2, "c1", 0.6) },
      { d: roughPatch(-60, H * 0.7, W * 0.45, H * 0.22, "c3", 20), c: T.bg3, st: dryStreaks(-60, H * 0.7, W * 0.45, H * 0.22, "c3", 0.6) },
    ],
    [W, H, v]
  );
  const lines = useMemo(() => roughLine(10, 0, 12, H, "cl2", 1.5), [W, H, v]);
  return (
    <Svg width={W} height={H} style={StyleSheet.absoluteFill} pointerEvents="none">
      <G opacity={T.dark ? 0.24 : 0.26}>
        {shapes.map((x, i) => (
          <G key={i}>
            <Path d={x.d} fill={x.c} />
            <Path d={x.st} stroke={T.paper} strokeWidth={1.2} strokeLinecap="round" opacity={0.6} />
          </G>
        ))}
      </G>
      <Path d={lines} stroke={T.pen} strokeWidth={1.4} strokeLinecap="round" fill="none" opacity={0.22} />
    </Svg>
  );
}
