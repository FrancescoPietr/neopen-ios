// Progetti: l'elenco dei tuoi progetti e, per ognuno, il documento unico in cui stanno tutte le sue note, ordinate
// per sezione e scheda, parola per parola (niente riassunti). Si legge col testo digitale o scritto a mano (i tratti
// della penna, ritagliati riga per riga). L'ordine è quello di scrittura, e lo puoi cambiare a mano («Ordina»).
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  Alert,
  Linking,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import Svg, { Path } from "react-native-svg";
import { agenda } from "../app/agenda";
import { model } from "../app/model";
import { projects } from "../app/projects";
import {
  Box,
  Card,
  Fragment,
  ProjectDef,
  ProjectDoc,
  Section,
  moveKey,
  tagFor,
} from "../core/projects";
import { Empty, SectionHeader, Segmented, Sheet } from "./agenda/common";
import { T, themed } from "./theme/theme";
import {
  BackBar,
  Glyph,
  HandFrame,
  HandLine,
  PageHeader,
  Press,
  SPACE,
  Text,
  TextInput,
  usePull,
} from "./theme/ui";

/** Carta e inchiostro dei ritagli scritti a mano: come il foglio vero (come nel Libro). */
const PAPER = "#FBF8F0";
const INK = "#1E1F26";

function useProjects(): number {
  return useSyncExternalStore(projects.subscribe, projects.version);
}

const shortDate = (ms: number) =>
  ms
    ? new Date(ms).toLocaleDateString("it-IT", {
        day: "numeric",
        month: "short",
        year:
          new Date(ms).getFullYear() === new Date().getFullYear()
            ? undefined
            : "numeric",
      })
    : "";

const noteName = (path: string) =>
  (path.split("/").pop() ?? path).replace(/\.md$/i, "");

// ---------------------------------------------------------------- elenco

export function ProjectsScreen() {
  useProjects();
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<ProjectDef | "new" | null>(null);
  const pull = usePull(() => agenda.reloadAll());
  const list = projects.list();

  if (open && projects.get(open))
    return (
      <ProjectView
        id={open}
        onBack={() => setOpen(null)}
        onEdit={(p) => setEditing(p)}
        editor={editing}
        closeEditor={() => setEditing(null)}
      />
    );

  return (
    <View style={{ flex: 1 }}>
      <PageHeader
        title="Progetti"
        subtitle={
          list.length
            ? `${list.length} ${list.length === 1 ? "progetto" : "progetti"}`
            : "Le note di uno stesso soggetto, in un unico documento"
        }
        right={
          <Press onPress={() => setEditing("new")} hitSlop={10}>
            <HandFrame style={st.addBtn} seed="nuovoprogetto">
              <Glyph name="add" size={14} color={T.accent} weight={1.4} />
              <Text style={st.addText}>Nuovo</Text>
            </HandFrame>
          </Press>
        }
      />
      <ScrollView
        refreshControl={<RefreshControl {...pull} />}
        contentContainerStyle={{ paddingBottom: 140 }}
      >
        {list.length ? (
          list.map((p) => (
            <ProjectCard key={p.id} def={p} onPress={() => setOpen(p.id)} />
          ))
        ) : (
          <Intro />
        )}
      </ScrollView>
      <ProjectEditor
        value={editing}
        onClose={() => setEditing(null)}
        onCreated={(id) => setOpen(id)}
      />
    </View>
  );
}

function Intro() {
  return (
    <Sheet seed="introprogetti">
      <View style={{ padding: 16, gap: 10 }}>
        <Text style={st.introTitle}>Come funziona</Text>
        <Text style={st.introText}>
          Crea un progetto (per esempio «Titanic») con il suo tag. Tutte le note
          con #titanic, scritte oggi o mesi fa, finiscono in un unico documento
          ordinato.
        </Text>
        <Text style={st.introText}>
          I titoli che scrivi fanno da sezioni e schede: «## Personaggi» e sotto
          «### Mario». Quello che scrivi su Mario in note diverse resta tutto
          nella sua scheda, in ordine di scrittura.
        </Text>
        <Text style={st.introText}>
          Un tag come #titanic/luoghi mette la nota direttamente nella sezione
          «Luoghi».
        </Text>
      </View>
    </Sheet>
  );
}

function ProjectCard({
  def,
  onPress,
}: {
  def: ProjectDef;
  onPress: () => void;
}) {
  const doc = projects.doc(def.id);
  const sections = doc?.sections.map((s) => s.title) ?? [];
  return (
    <Press onPress={onPress}>
      <Sheet seed={`prj${def.id}`}>
        <View style={{ padding: 14, gap: 4 }}>
          <View
            style={{ flexDirection: "row", alignItems: "baseline", gap: 8 }}
          >
            <Text style={st.cardName} numberOfLines={1}>
              {def.name}
            </Text>
            <Text style={st.cardTag} numberOfLines={1}>
              {def.tags.map((t) => `#${t}`).join("  ")}
            </Text>
          </View>
          <Text style={st.cardMeta}>
            {doc && doc.fragments
              ? `${doc.fragments} ${doc.fragments === 1 ? "frammento" : "frammenti"} da ${doc.notes.length} ${doc.notes.length === 1 ? "nota" : "note"}${doc.first ? ` · dal ${shortDate(doc.first)} al ${shortDate(doc.last)}` : ""}`
              : `Ancora nessuna nota con ${def.tags.map((t) => `#${t}`).join(" o ")}.`}
          </Text>
          {sections.length ? (
            <Text style={st.cardSections} numberOfLines={2}>
              {sections.join(" · ")}
            </Text>
          ) : null}
        </View>
      </Sheet>
    </Press>
  );
}

// ---------------------------------------------------------------- nuovo / modifica

function ProjectEditor({
  value,
  onClose,
  onCreated,
}: {
  value: ProjectDef | "new" | null;
  onClose: () => void;
  onCreated?: (id: string) => void;
}) {
  const editing = value && value !== "new" ? value : null;
  const [name, setName] = useState("");
  const [tags, setTags] = useState("");
  const [tagsTouched, setTagsTouched] = useState(false);
  useEffect(() => {
    if (!value) return;
    setName(editing?.name ?? "");
    setTags(editing ? editing.tags.map((t) => `#${t}`).join(" ") : "");
    setTagsTouched(!!editing);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  const suggestions = useMemo(
    () => (value === "new" ? projects.suggestions() : []),
    [value],
  );
  const tagList = tags
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#+/, "").toLowerCase())
    .filter(Boolean);
  const shownTags = tagsTouched ? tagList : name.trim() ? [tagFor(name)] : [];
  const canSave = !!name.trim() && shownTags.length > 0;
  const save = () => {
    if (!canSave) return;
    if (editing)
      projects.update(editing.id, { name: name.trim(), tags: shownTags });
    else onCreated?.(projects.create(name, shownTags).id);
    onClose();
  };
  const remove = () =>
    editing &&
    Alert.alert(
      `Togliere «${editing.name}»?`,
      "Si toglie solo il progetto dall'app: le note restano tutte nel vault, così come sono.",
      [
        { text: "Annulla", style: "cancel" },
        {
          text: "Togli",
          style: "destructive",
          onPress: () => {
            projects.remove(editing.id);
            onClose();
          },
        },
      ],
    );
  return (
    <Modal
      visible={!!value}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <View style={st.modal}>
        <View style={st.modalBar}>
          <Pressable onPress={onClose} hitSlop={12} style={st.modalSide}>
            <Text style={st.modalBtn} numberOfLines={1}>
              Chiudi
            </Text>
          </Pressable>
          <Text
            style={st.modalTitle}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.6}
          >
            {editing ? "Modifica progetto" : "Nuovo progetto"}
          </Text>
          <Pressable
            onPress={save}
            disabled={!canSave}
            hitSlop={12}
            style={[st.modalSide, { alignItems: "flex-end" }]}
          >
            <Text
              style={[
                st.modalBtn,
                { fontWeight: "700" },
                !canSave && { color: T.faint },
              ]}
              numberOfLines={1}
            >
              {editing ? "Salva" : "Crea"}
            </Text>
          </Pressable>
        </View>
        <ScrollView
          contentContainerStyle={{ padding: 16, gap: 14 }}
          keyboardShouldPersistTaps="handled"
        >
          <View style={{ gap: 6 }}>
            <Text style={st.label}>Nome</Text>
            <HandFrame style={st.field} seed="pnome">
              <TextInput
                style={st.input}
                value={name}
                onChangeText={setName}
                placeholder="es. Titanic"
                autoFocus={!editing}
                returnKeyType="done"
              />
            </HandFrame>
          </View>
          <View style={{ gap: 6 }}>
            <Text style={st.label}>Tag che lo riconoscono</Text>
            <HandFrame style={st.field} seed="ptag">
              <TextInput
                style={st.input}
                value={
                  tagsTouched ? tags : shownTags.map((t) => `#${t}`).join(" ")
                }
                onChangeText={(v) => {
                  setTagsTouched(true);
                  setTags(v);
                }}
                placeholder="#titanic"
                autoCapitalize="none"
                autoCorrect={false}
                returnKeyType="done"
              />
            </HandFrame>
            <Text style={st.hint}>
              Le note con uno di questi tag fanno parte del progetto. Più tag
              separati da uno spazio.
            </Text>
          </View>
          {suggestions.length ? (
            <View style={{ gap: 8 }}>
              <Text style={st.label}>Tag che usi già</Text>
              <View style={st.chips}>
                {suggestions.map((s) => (
                  <Pressable
                    key={s.tag}
                    onPress={() => {
                      if (!name.trim())
                        setName(
                          s.tag
                            .replace(/[-_]+/g, " ")
                            .replace(/^./, (c) => c.toLocaleUpperCase("it-IT")),
                        );
                      setTagsTouched(true);
                      setTags(`#${s.tag}`);
                    }}
                  >
                    <HandFrame style={st.chip} seed={`sg${s.tag}`}>
                      <Text style={st.chipText}>
                        #{s.tag}{" "}
                        <Text style={{ color: T.faint }}>{s.notes}</Text>
                      </Text>
                    </HandFrame>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : null}
          {editing ? (
            <Pressable onPress={remove} style={{ paddingVertical: 14 }}>
              <Text style={{ fontSize: 17, color: T.red }}>
                Togli il progetto
              </Text>
            </Pressable>
          ) : null}
        </ScrollView>
      </View>
    </Modal>
  );
}

// ---------------------------------------------------------------- il documento del progetto

function ProjectView({
  id,
  onBack,
  onEdit,
  editor,
  closeEditor,
}: {
  id: string;
  onBack: () => void;
  onEdit: (p: ProjectDef) => void;
  editor: ProjectDef | "new" | null;
  closeEditor: () => void;
}) {
  useProjects();
  // i ritagli scritti a mano si aggiornano mentre scrivi
  const [, setInk] = useState(0);
  useEffect(() => model.store.subscribe(() => setInk((n) => n + 1)), []);
  const pull = usePull(() => agenda.reloadAll());
  const [ordering, setOrdering] = useState(false);
  const def = projects.get(id);
  const doc = projects.doc(id);
  const hand = projects.hand();
  if (!def || !doc) return null;
  const custom = !!(
    def.order &&
    (def.order.sections?.length ||
      Object.keys(def.order.cards ?? {}).length ||
      Object.keys(def.order.fragments ?? {}).length)
  );
  return (
    <View style={{ flex: 1 }}>
      <BackBar
        label="Progetti"
        onPress={onBack}
        right={
          <Pressable onPress={() => onEdit(def)} hitSlop={10}>
            <Text style={{ fontSize: 17, color: T.accent }}>Modifica</Text>
          </Pressable>
        }
      />
      <ScrollView
        refreshControl={<RefreshControl {...pull} />}
        contentContainerStyle={{ paddingBottom: 140 }}
      >
        <View style={{ paddingHorizontal: SPACE.side, gap: 4 }}>
          <Text style={st.docTitle}>{def.name}</Text>
          <Text style={st.docMeta}>
            {def.tags.map((t) => `#${t}`).join("  ")}
            {doc.variants.length
              ? ` (e ${doc.variants.map((t) => `#${t}`).join(" ")}, scritto in modo simile)`
              : ""}
            {doc.fragments
              ? ` · ${doc.fragments} ${doc.fragments === 1 ? "frammento" : "frammenti"} da ${doc.notes.length} ${doc.notes.length === 1 ? "nota" : "note"}`
              : ""}
          </Text>
        </View>
        <Segmented
          value={hand ? "mano" : "digitale"}
          options={[
            { value: "digitale", label: "Testo" },
            { value: "mano", label: "Scritto a mano" },
          ]}
          onChange={(v) => projects.setHand(v === "mano")}
        />
        {doc.fragments ? (
          <View style={st.orderRow}>
            <Pressable onPress={() => setOrdering(!ordering)} hitSlop={8}>
              <Text style={[st.orderBtn, ordering && { fontWeight: "700" }]}>
                {ordering ? "Fatto" : "Ordina"}
              </Text>
            </Pressable>
            {ordering && custom ? (
              <Pressable
                onPress={() =>
                  Alert.alert(
                    "Tornare all'ordine di scrittura?",
                    "Dimentica l'ordine che hai scelto a mano.",
                    [
                      { text: "Annulla", style: "cancel" },
                      { text: "Torna", onPress: () => projects.resetOrder(id) },
                    ],
                  )
                }
                hitSlop={8}
              >
                <Text style={st.orderBtn}>Ordine di scrittura</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
        {doc.fragments ? (
          doc.sections.map((s) => (
            <SectionView
              key={s.key}
              doc={doc}
              section={s}
              hand={hand}
              ordering={ordering}
            />
          ))
        ) : (
          <>
            <Empty
              text={`Ancora nessuna nota con ${def.tags.map((t) => `#${t}`).join(" o ")}. Scrivilo su una pagina (o nel frontmatter di una nota) e la nota entra nel progetto.`}
            />
            <SimilarTags def={def} />
          </>
        )}
      </ScrollView>
      <ProjectEditor
        value={editor}
        onClose={() => {
          closeEditor();
          if (!projects.get(id)) onBack();
        }}
      />
    </View>
  );
}

/** I tag simili trovati nelle note (es. un tag scritto a mano letto un po' diverso): con un tocco entrano nel progetto. */
function SimilarTags({ def }: { def: ProjectDef }) {
  const list = projects.similar(def.id);
  if (!list.length) return null;
  return (
    <View style={{ paddingHorizontal: SPACE.side, gap: 8 }}>
      <Text style={st.docMeta}>
        Nelle note ci sono tag simili (forse scritti o letti in modo diverso).
        Toccane uno per metterlo nel progetto:
      </Text>
      <View style={st.chips}>
        {list.map((s) => (
          <Pressable
            key={s.tag}
            onPress={() =>
              projects.update(def.id, { tags: [...def.tags, s.tag] })
            }
          >
            <HandFrame style={st.chip} seed={`sim${s.tag}`}>
              <Text style={st.chipText}>
                #{s.tag} <Text style={{ color: T.faint }}>{s.notes}</Text>
              </Text>
            </HandFrame>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

function Arrows({ onUp, onDown }: { onUp?: () => void; onDown?: () => void }) {
  return (
    <View style={{ flexDirection: "row", gap: 14 }}>
      <Pressable
        onPress={onUp}
        disabled={!onUp}
        hitSlop={8}
        style={{ opacity: onUp ? 1 : 0.25, transform: [{ rotate: "180deg" }] }}
      >
        <Glyph name="nav.down" size={16} color={T.accent} weight={1.3} />
      </Pressable>
      <Pressable
        onPress={onDown}
        disabled={!onDown}
        hitSlop={8}
        style={{ opacity: onDown ? 1 : 0.25 }}
      >
        <Glyph name="nav.down" size={16} color={T.accent} weight={1.3} />
      </Pressable>
    </View>
  );
}

/** Frecce per spostare `key` nella lista `keys` (che si salva come ordine scelto a mano). */
function mover(
  keys: string[],
  key: string,
  save: (keys: string[]) => void,
): { onUp?: () => void; onDown?: () => void } {
  const i = keys.indexOf(key);
  return {
    onUp: i > 0 ? () => save(moveKey(keys, key, -1)) : undefined,
    onDown:
      i >= 0 && i < keys.length - 1
        ? () => save(moveKey(keys, key, 1))
        : undefined,
  };
}

function SectionView({
  doc,
  section,
  hand,
  ordering,
}: {
  doc: ProjectDoc;
  section: Section;
  hand: boolean;
  ordering: boolean;
}) {
  const id = doc.project.id;
  const count =
    section.loose.length +
    section.cards.reduce((n, c) => n + c.fragments.length, 0);
  const sectionKeys = doc.sections.map((s) => s.key);
  return (
    <Sheet seed={`sec${id}${section.key}`}>
      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <SectionHeader
            title={section.title}
            right={ordering ? undefined : String(count)}
          />
        </View>
        {ordering ? (
          <View style={{ paddingRight: 16, paddingTop: 10 }}>
            <Arrows
              {...mover(sectionKeys, section.key, (k) =>
                projects.setOrder(id, "sections", "", k),
              )}
            />
          </View>
        ) : null}
      </View>
      <FragmentList
        fragments={section.loose}
        hand={hand}
        ordering={ordering}
        save={(k) => projects.setOrder(id, "fragments", section.key, k)}
      />
      {section.cards.map((c) => (
        <CardView
          key={c.key}
          doc={doc}
          section={section}
          card={c}
          hand={hand}
          ordering={ordering}
        />
      ))}
    </Sheet>
  );
}

function CardView({
  doc,
  section,
  card,
  hand,
  ordering,
}: {
  doc: ProjectDoc;
  section: Section;
  card: Card;
  hand: boolean;
  ordering: boolean;
}) {
  const id = doc.project.id;
  const cardKeys = section.cards.map((c) => c.key);
  return (
    <View style={{ marginTop: 6 }}>
      <View style={st.cardHead}>
        <View style={{ flex: 1 }}>
          <Text style={st.cardTitle}>{card.title}</Text>
          <View style={{ width: Math.min(180, 20 + card.title.length * 8) }}>
            <HandLine
              color={T.sketch ? T.pen : T.line}
              weight={1}
              seed={`ct${card.key}`}
            />
          </View>
        </View>
        {ordering ? (
          <Arrows
            {...mover(cardKeys, card.key, (k) =>
              projects.setOrder(id, "cards", section.key, k),
            )}
          />
        ) : (
          <Text style={st.cardCount}>{card.fragments.length}</Text>
        )}
      </View>
      <FragmentList
        fragments={card.fragments}
        hand={hand}
        ordering={ordering}
        save={(k) =>
          projects.setOrder(id, "fragments", `${section.key}/${card.key}`, k)
        }
      />
    </View>
  );
}

function FragmentList({
  fragments,
  hand,
  ordering,
  save,
}: {
  fragments: Fragment[];
  hand: boolean;
  ordering: boolean;
  save: (keys: string[]) => void;
}) {
  const keys = fragments.map((f) => f.id);
  return (
    <>
      {fragments.map((f) => (
        <FragmentView
          key={f.id}
          f={f}
          hand={hand}
          arrows={ordering ? mover(keys, f.id, save) : null}
        />
      ))}
    </>
  );
}

/** Le righe Markdown come si leggono: caselle e punti elenco al posto dei segni. Il testo resta quello scritto. */
function readable(text: string): string {
  return text
    .split("\n")
    .map((l) =>
      l
        .replace(/^(\s*)[-*+]\s+\[[xX]\]\s*/, "$1☑ ")
        .replace(/^(\s*)[-*+]\s+\[[ ]\]\s*/, "$1☐ ")
        .replace(/^(\s*)[-*+]\s+/, "$1• ")
        .replace(/\*\*(.+?)\*\*/g, "$1"),
    )
    .join("\n");
}

function FragmentView({
  f,
  hand,
  arrows,
}: {
  f: Fragment;
  hand: boolean;
  arrows: { onUp?: () => void; onDown?: () => void } | null;
}) {
  const { width } = useWindowDimensions();
  // larghezza utile dentro il foglio della sezione (schermi larghi: come un telefono, in mezzo)
  const inner = Math.min(width, 640) - 2 * 16 - 2 * 16;
  const crops = f.pages.filter((p) => model.store.pages.has(p.pid));
  const showHand = (hand || f.kind === "disegno") && crops.length > 0;
  const open = () =>
    Linking.openURL(agenda.obsidianLink(f.path)).catch(() => undefined);
  return (
    <View style={st.fragment}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1, gap: 6 }}>
          {showHand ? (
            crops.map((p) => (
              <HandCrop
                key={p.pid}
                pid={p.pid}
                box={p.box}
                width={arrows ? inner - 60 : inner}
              />
            ))
          ) : f.kind === "disegno" ? (
            <Text style={st.drawingText}>Disegno (aprilo nella nota)</Text>
          ) : (
            <Text style={st.fragmentText} selectable>
              {readable(f.text)}
            </Text>
          )}
        </View>
        {arrows ? <Arrows {...arrows} /> : null}
      </View>
      <Pressable onPress={open} hitSlop={6}>
        <Text style={st.fragmentMeta} numberOfLines={1}>
          {shortDate(f.at)}
          {f.exact ? "" : " (data della nota)"} · {noteName(f.path)}
        </Text>
      </Pressable>
    </View>
  );
}

// ---------------------------------------------------------------- scritto a mano

/** Il colore di un tratto sul foglio: nero, bianco e grigi sono inchiostro; i colori veri restano. */
function inkColor(color: number): string {
  const r = (color >> 16) & 255;
  const g = (color >> 8) & 255;
  const b = color & 255;
  const grey = Math.max(r, g, b) - Math.min(r, g, b) < 70;
  const light = 0.299 * r + 0.587 * g + 0.114 * b > 200;
  return grey || light
    ? INK
    : `#${(color & 0xffffff).toString(16).padStart(6, "0")}`;
}

/** Il pezzo di pagina di un frammento, ridisegnato dai tratti della penna. */
function HandCrop({
  pid,
  box,
  width,
}: {
  pid: string;
  box: Box;
  width: number;
}) {
  const rec = model.store.pages.get(pid);
  const pad = 0.8;
  const v = {
    x: box.x0 - pad,
    y: box.y0 - pad,
    w: Math.max(4, box.x1 - box.x0 + 2 * pad),
    h: Math.max(2, box.y1 - box.y0 + 2 * pad),
  };
  const paths = useMemo(() => {
    const by = new Map<string, string[]>();
    for (const s of rec?.strokes ?? []) {
      if (s.tip === 1 || s.pts.length < 3) continue;
      // un tratto che passa nel riquadro (anche solo in parte: le lettere alte escono un po' dalla riga)
      let inside = false;
      for (let i = 0; i + 1 < s.pts.length && !inside; i += 3)
        inside =
          s.pts[i] >= v.x &&
          s.pts[i] <= v.x + v.w &&
          s.pts[i + 1] >= v.y &&
          s.pts[i + 1] <= v.y + v.h;
      if (!inside) continue;
      const parts: string[] = [];
      for (let i = 0; i + 1 < s.pts.length; i += 3)
        parts.push(
          `${i ? "L" : "M"}${s.pts[i].toFixed(2)} ${s.pts[i + 1].toFixed(2)}`,
        );
      if (s.pts.length === 3)
        parts.push(`L${(s.pts[0] + 0.05).toFixed(2)} ${s.pts[1].toFixed(2)}`);
      const c = inkColor(s.color);
      by.set(c, [...(by.get(c) ?? []), parts.join("")]);
    }
    return [...by.entries()].map(([color, list]) => ({
      color,
      d: list.join(""),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec, rec?.strokes.length, pid, box.x0, box.y0, box.x1, box.y1]);
  const height = Math.max(24, Math.round((width * v.h) / v.w));
  return (
    <Svg
      width={width}
      height={height}
      viewBox={`${v.x} ${v.y} ${v.w} ${v.h}`}
      preserveAspectRatio="xMinYMid meet"
      style={{ backgroundColor: PAPER, borderRadius: 6 }}
    >
      {paths.map((p) => (
        <Path
          key={p.color}
          d={p.d}
          stroke={p.color}
          strokeWidth={0.22}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      ))}
    </Svg>
  );
}

const st = themed(() =>
  StyleSheet.create({
    addBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 5,
    },
    addText: { fontSize: 15, color: T.accent },
    introTitle: { fontSize: 18, fontWeight: "700", color: T.ink },
    introText: { fontSize: 16, color: T.inkSoft, lineHeight: 22 },
    cardName: { fontSize: 22, fontWeight: "700", color: T.ink, flexShrink: 1 },
    cardTag: { fontSize: 14, color: T.accent, flexShrink: 1 },
    cardMeta: { fontSize: 14, color: T.inkSoft },
    cardSections: { fontSize: 14, color: T.faint },
    docTitle: { fontSize: 30, fontWeight: "700", color: T.ink },
    docMeta: { fontSize: 14, color: T.inkSoft },
    orderRow: {
      flexDirection: "row",
      gap: 18,
      paddingHorizontal: SPACE.side,
      paddingTop: 4,
    },
    orderBtn: { fontSize: 16, color: T.accent },
    cardHead: {
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      paddingTop: 8,
      paddingBottom: 2,
    },
    cardTitle: { fontSize: 17, fontWeight: "700", color: T.ink },
    cardCount: { fontSize: 13, color: T.inkSoft },
    fragment: { paddingHorizontal: 16, paddingVertical: 8, gap: 4 },
    fragmentText: { fontSize: 17, color: T.ink, lineHeight: 24 },
    drawingText: { fontSize: 15, color: T.inkSoft, fontStyle: "italic" },
    fragmentMeta: { fontSize: 13, color: T.faint },
    modal: { flex: 1, backgroundColor: T.paper },
    modalBar: {
      height: 52,
      flexDirection: "row",
      alignItems: "center",
      paddingHorizontal: 16,
      gap: 12,
    },
    modalSide: { flexShrink: 0, minWidth: 60 },
    modalBtn: { fontSize: 18, color: T.accent },
    modalTitle: {
      flex: 1,
      fontSize: 19,
      fontWeight: "700",
      color: T.ink,
      textAlign: "center",
    },
    label: { fontSize: 15, color: T.inkSoft },
    field: { paddingHorizontal: 12, paddingVertical: 4 },
    input: { fontSize: 18, color: T.ink, paddingVertical: 8 },
    hint: { fontSize: 13, color: T.faint },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { paddingHorizontal: 10, paddingVertical: 5 },
    chipText: { fontSize: 15, color: T.ink },
  }),
);
