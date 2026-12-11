// Lettura dai tratti: il riconoscitore della scrittura del telefono (ML Kit, offline) legge le righe nuove dal
// movimento della penna e le sue letture vanno a Claude come suggerimento (plugin/src/transcribe/inkRows.ts).
// Si spegne in Impostazioni → Trascrizione. Senza il modulo nativo (build vecchia), con il modello non ancora scaricato
// o con un errore, la trascrizione legge solo l'immagine, come prima.
import NeoPenInk from "../../modules/neopen-ink";
import { InkReader, InkReading, inkRows, readInk } from "../../plugin/src/transcribe/inkRows";
import { keyLabel } from "../core/models";
import { model } from "./model";

/** La lingua del telefono ("it-IT" → "it-IT"), per la calligrafia in "automatico". */
function deviceLocale(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().locale || "it-IT";
  } catch {
    return "it-IT";
  }
}

/** Il tag per il riconoscitore: la lingua scelta per la calligrafia, o quella del telefono se è "automatico". */
function tagFor(lang: { lang: string; setting?: string }): string {
  if (!lang.setting || lang.setting === "auto") return deviceLocale();
  return lang.setting;
}

export function inkAvailable(): boolean {
  return !!NeoPenInk;
}

export function inkEnabled(): boolean {
  return inkAvailable() && model.getSnapshot().settings.inkReading !== false;
}

/** Scarica in anticipo il modello della lingua del telefono (una volta sola), così la prima pagina ha già le letture. */
export function warmInk(): void {
  if (!inkEnabled()) return;
  NeoPenInk!.prepare(deviceLocale()).catch(() => undefined);
}

export const inkReader: InkReader = async (rows, lang): Promise<InkReading> => {
  if (!NeoPenInk) return { status: "unsupported", rows: [] };
  const tag = tagFor(lang);
  const state = await NeoPenInk.prepare(tag);
  if (state !== "ready") return { status: state, rows: [] };
  const out: string[][] = [];
  let before = rows[0]?.preContext ?? "";
  for (const r of rows) {
    const res = await NeoPenInk.recognize(tag, r.strokes, before.slice(-20), r.width, r.height);
    if (res.status !== "ok") return { status: res.status, rows: out, error: res.error };
    out.push(res.candidates);
    // la riga letta fa da contesto alla prossima
    before = res.candidates[0] ?? "";
  }
  return { status: "ok", rows: out };
};

// ---------------------------------------------------------------- anteprima mentre scrivi

/** Le ultime righe della pagina su cui stai scrivendo, lette dal telefono (null = niente di recente o non disponibile). */
export async function livePreview(maxRows = 3): Promise<{ page: string; rows: string[] } | null> {
  if (!inkEnabled()) return null;
  const pages = [...model.store.pages.values()].filter((r) => r.strokes.length && Date.now() - r.updated < 3 * 60_000);
  if (!pages.length) return null;
  const rec = pages.sort((a, b) => b.updated - a.updated)[0];
  const last = Math.max(...rec.strokes.map((s) => s.t));
  // la scrittura degli ultimi minuti (non tutta la pagina)
  const recent = rec.strokes.filter((s) => last - s.t < 10 * 60_000);
  const rows = inkRows(recent, rec.strokes).slice(-maxRows);
  if (!rows.length) return null;
  const read = await readInk(inkReader, rows, { lang: "auto", setting: "auto" }, "", 4000);
  if (read.status !== "ok") return null;
  const texts = read.rows.map((alts) => alts[0] ?? "").filter(Boolean);
  return texts.length ? { page: keyLabel(rec.key), rows: texts } : null;
}
