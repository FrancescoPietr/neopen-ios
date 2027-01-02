// Progetti: i progetti che hai creato (nome + tag), salvati nell'app, e il documento di ciascuno costruito dalle note
// del vault (quelle già lette per le attività) e dalle righe di carta del plugin (data e riquadro di ogni riga).
// Legge e basta: non scrive nel vault e non tocca il resto dell'app.
import NeoPenBle from "../../modules/neopen-ble";
import {
  NoteFile,
  ProjectDef,
  ProjectDoc,
  RowRef,
  buildProject,
  keyOf,
  similarTags,
  suggestTags,
  tagFor,
} from "../core/projects";
import { agenda } from "./agenda";
import { readJson, writeJson } from "./files";

const FILE = "progetti.json";

interface Saved {
  projects: ProjectDef[];
  /** Il documento si legge scritto a mano (i tratti della penna) invece che col testo digitale. */
  hand: boolean;
}

const plain = (t: string) => t.trim().replace(/^#+/, "").toLowerCase();

class Projects {
  private saved: Saved = readJson<Saved>(FILE, { projects: [], hand: false });
  private rows: Record<string, RowRef[]> = {};
  private rowsRead = 0;
  private reading = false;
  private docs = new Map<string, { sig: string; doc: ProjectDoc }>();
  private listeners = new Set<() => void>();
  private ver = 0;

  constructor() {
    // le note cambiano (lette di nuovo dall'agenda): i documenti si rifanno alla prossima lettura
    agenda.subscribe(() => this.emit());
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  version = () => this.ver;

  private emit(): void {
    this.ver++;
    for (const fn of this.listeners) fn();
  }

  private save(): void {
    try {
      writeJson(FILE, this.saved);
    } catch {
      /* resta in memoria fino al prossimo salvataggio */
    }
    this.emit();
  }

  list(): ProjectDef[] {
    return this.saved.projects;
  }

  get(id: string): ProjectDef | null {
    return this.saved.projects.find((p) => p.id === id) ?? null;
  }

  hand(): boolean {
    return !!this.saved.hand;
  }

  setHand(v: boolean): void {
    this.saved = { ...this.saved, hand: v };
    this.save();
  }

  /** Nuovo progetto: il nome, e i tag che lo riconoscono (di base, il nome come tag). */
  create(name: string, tags: string[]): ProjectDef {
    const clean = [...new Set(tags.map(plain).filter(Boolean))];
    const def: ProjectDef = {
      id: `p${Date.now().toString(36)}`,
      name: name.trim(),
      tags: clean.length ? clean : [tagFor(name)],
      created: Date.now(),
    };
    this.saved = { ...this.saved, projects: [...this.saved.projects, def] };
    this.save();
    return def;
  }

  update(
    id: string,
    patch: Partial<Pick<ProjectDef, "name" | "tags" | "order">>,
  ): void {
    this.saved = {
      ...this.saved,
      projects: this.saved.projects.map((p) =>
        p.id === id
          ? {
              ...p,
              ...patch,
              ...(patch.tags
                ? { tags: [...new Set(patch.tags.map(plain).filter(Boolean))] }
                : {}),
            }
          : p,
      ),
    };
    this.docs.delete(id);
    this.save();
  }

  remove(id: string): void {
    this.saved = {
      ...this.saved,
      projects: this.saved.projects.filter((p) => p.id !== id),
    };
    this.docs.delete(id);
    this.save();
  }

  /** L'ordine scelto a mano: delle sezioni, delle schede di una sezione o dei frammenti di una sezione/scheda. */
  setOrder(
    id: string,
    kind: "sections" | "cards" | "fragments",
    scope: string,
    keys: string[],
  ): void {
    const p = this.get(id);
    if (!p) return;
    const o = p.order ?? {};
    const order =
      kind === "sections"
        ? { ...o, sections: keys }
        : kind === "cards"
          ? { ...o, cards: { ...(o.cards ?? {}), [scope]: keys } }
          : { ...o, fragments: { ...(o.fragments ?? {}), [scope]: keys } };
    this.update(id, { order });
  }

  /** Torna all'ordine di scrittura (dimentica l'ordine scelto a mano). */
  resetOrder(id: string): void {
    this.update(id, { order: {} });
  }

  // ---------------------------------------------------------------- dalle note

  private notes(): NoteFile[] {
    return agenda.vaultNotes();
  }

  private inTemplates = (path: string) => {
    const folder = agenda.templatesFolderPath();
    return !!folder && (path === folder || path.startsWith(`${folder}/`));
  };

  /** I titoli dei template (es. «Corpo:»): struttura della nota, non sezioni di un progetto. */
  private templateHeadings(files: NoteFile[]): string[] {
    const out = new Set<string>();
    for (const f of files) {
      if (!this.inTemplates(f.path)) continue;
      for (const m of f.text.matchAll(/^#{1,6}\s+(.+)$/gm))
        out.add(keyOf(m[1]));
    }
    return [...out];
  }

  /** Le righe di carta del plugin (testo, riquadro e ora di ogni riga trascritta): rilette al massimo ogni 30 secondi. */
  private refreshRows(): void {
    if (this.reading || Date.now() - this.rowsRead < 30_000) return;
    this.reading = true;
    void (async () => {
      try {
        const data = JSON.parse(
          (await NeoPenBle.readVaultFile(
            ".obsidian/plugins/neo-pen/data.json",
          )) ?? "{}",
        );
        this.rows =
          data && typeof data.lineRows === "object" && data.lineRows
            ? (data.lineRows as Record<string, RowRef[]>)
            : {};
      } catch {
        /* senza righe: le date sono quelle delle note */
      }
      this.rowsRead = Date.now();
      this.reading = false;
      this.docs.clear();
      this.emit();
    })();
  }

  /** Il documento di un progetto (rifatto solo se le note, le righe o il progetto sono cambiati). */
  doc(id: string): ProjectDoc | null {
    const def = this.get(id);
    if (!def) return null;
    this.refreshRows();
    const files = this.notes();
    let sig = `${files.length}|${this.rowsRead}|${JSON.stringify(def)}`;
    let m = 0;
    for (const f of files) m = (m + f.mtime) % 1e15;
    sig += `|${m}`;
    const hit = this.docs.get(id);
    if (hit && hit.sig === sig) return hit.doc;
    const doc = buildProject(def, files, {
      skipHeadings: this.templateHeadings(files),
      rows: this.rows,
      skipPaths: this.inTemplates,
    });
    this.docs.set(id, { sig, doc });
    return doc;
  }

  /** I tag delle note che somigliano a quelli del progetto (per capire come è stato letto un tag scritto a mano). */
  similar(id: string): { tag: string; notes: number }[] {
    const def = this.get(id);
    if (!def) return [];
    return similarTags(
      this.notes().filter((f) => !this.inTemplates(f.path)),
      def,
    );
  }

  /** I tag del vault che potrebbero diventare progetti (senza quelli dei template e dell'app). */
  suggestions(): { tag: string; notes: number }[] {
    const files = this.notes().filter((f) => !this.inTemplates(f.path));
    return suggestTags(
      files,
      [...agenda.templateTagList(), "neopen", "task", "tasks"],
      this.saved.projects,
    ).slice(0, 12);
  }
}

export const projects = new Projects();
