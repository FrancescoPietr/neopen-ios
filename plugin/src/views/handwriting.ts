// La tua calligrafia: lo schema da scrivere (pagine che iniziano con #alfabeto) e i campioni che Claude guarda
// a ogni trascrizione. Vale per chiunque usi il plugin: ognuno scrive le sue pagine.

import { App, Modal, Notice, Setting, TFile, normalizePath } from "obsidian";
import { SampleLang, SCHEME_HOW as HOW, schemeSections } from "../transcribe/samples";

export { schemeSections };

export function schemeMarkdown(lang: SampleLang): string {
  const parts = ["# Schema per la calligrafia", "", ...HOW.map((h) => `- ${h}`), ""];
  schemeSections(lang).forEach((s, i) => {
    parts.push(`## ${i + 1}. ${s.title}`, ...s.items.map((it) => `- ${it}`), "");
  });
  return parts.join("\n");
}

/** Finestra con lo schema: da tenere accanto mentre scrivi (o da salvare come nota e stampare). */
export class SchemeModal extends Modal {
  constructor(app: App, private notePath: string, private lang: SampleLang) {
    super(app);
  }
  onOpen(): void {
    const { contentEl } = this;
    contentEl.addClass("neopen-scheme");
    this.setTitle("Schema per la tua calligrafia");
    const how = contentEl.createEl("ul", { cls: "neopen-scheme-how" });
    for (const h of HOW) how.createEl("li", { text: h });
    const ol = contentEl.createEl("ol", { cls: "neopen-scheme-list" });
    for (const s of schemeSections(this.lang)) {
      const li = ol.createEl("li");
      li.createEl("strong", { text: s.title });
      for (const it of s.items) li.createDiv({ cls: "neopen-scheme-item", text: it });
    }
    new Setting(contentEl)
      .addButton((b) =>
        b.setButtonText("Copia").onClick(async () => {
          await navigator.clipboard.writeText(schemeMarkdown(this.lang));
          new Notice("Schema copiato.");
        })
      )
      .addButton((b) =>
        b
          .setCta()
          .setButtonText("Salva come nota")
          .onClick(async () => {
            const path = normalizePath(this.notePath);
            const f = this.app.vault.getAbstractFileByPath(path);
            const file = f instanceof TFile ? f : await this.app.vault.create(path, schemeMarkdown(this.lang));
            await this.app.workspace.getLeaf(true).openFile(file);
            this.close();
          })
      );
  }
  onClose(): void {
    this.contentEl.empty();
  }
}

/** Pagina del quaderno (immagine SVG del plugin) → PNG per Claude, circa `pixels` pixel in tutto, sfondo bianco. */
export async function svgToPngBase64(svgText: string, pixels: number): Promise<string | null> {
  const vb = /viewBox="([-\d.]+) ([-\d.]+) ([\d.]+) ([\d.]+)"/.exec(svgText);
  if (!vb) return null;
  const w = Number(vb[3]),
    h = Number(vb[4]);
  const k = Math.sqrt(pixels / (w * h));
  const W = Math.max(1, Math.round(w * k)),
    H = Math.max(1, Math.round(h * k));
  // l'inchiostro sempre nero pieno, su bianco
  const clean = svgText
    .replace(/width="[^"]*"/, `width="${W}"`)
    .replace(/height="[^"]*"/, `height="${H}"`)
    .replace(/stroke="#[0-9a-fA-F]{3,6}"/g, 'stroke="#000000"');
  const url = URL.createObjectURL(new Blob([clean], { type: "image/svg+xml" }));
  try {
    const img = new Image();
    await new Promise<void>((ok, ko) => {
      img.onload = () => ok();
      img.onerror = () => ko(new Error("immagine non valida"));
      img.src = url;
    });
    const canvas = document.createElement("canvas");
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(img, 0, 0, W, H);
    return canvas.toDataURL("image/png").split(",")[1];
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** "3_27_746_11" → "quaderno 746, pagina 11". */
export const pageLabel = (id: string): string => {
  const p = id.split("_");
  return p.length >= 4 ? `quaderno ${p[2]}, pagina ${p[3]}` : id;
};
