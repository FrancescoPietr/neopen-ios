import { NativeModule, requireNativeModule } from 'expo';

import { BleSnapshot, NeoPenBleModuleEvents } from './NeoPenBle.types';

declare class NeoPenBleModule extends NativeModule<NeoPenBleModuleEvents> {
  getState(): Promise<BleSnapshot>;
  /** First time: look for a powered-on pen and remember it. */
  searchPen(): void;
  stopSearch(): void;
  forgetPen(): void;
  /** Closes the link (the pen stays remembered and reconnects at the next power-on). */
  disconnect(): void;
  /** The connected pen isn't the remembered one (different MAC): drop it and wait for the right one. */
  rejectPen(): void;
  /** The connected pen is yours (MAC checked). Missing in older builds. */
  confirmPen?(mac: string): void;
  /** Bytes for the pen, base64. */
  send(base64: string): void;
  /** A few extra seconds from iOS to finish work in the background; returns an id for endBackgroundTask. */
  beginBackgroundTask(name: string): number;
  endBackgroundTask(id: number): void;
  /** Lets the user choose the Obsidian vault folder (Files). Resolves with its name, or null if cancelled. */
  pickVaultFolder(): Promise<string | null>;
  /** Name of the chosen vault folder, or null. */
  vaultFolderName(): string | null;
  /** Markdown files of the vault (relative paths) with modification time in ms. */
  listVaultMarkdown(): Promise<{ path: string; mtime: number }[]>;
  /** Text of a file inside the vault folder, or null. */
  readVaultFile(path: string): Promise<string | null>;
  /** Writes a text file inside the vault folder (relative path). Returns "" or the error message. */
  writeVaultFile(path: string, text: string): string;
  // the whole vault, for the Obsidian plugin's engine running on the phone (synchronous; "" or the error message)
  vaultScan(): { path: string; folder: boolean; mtime: number; ctime: number; size: number }[];
  vaultStat(path: string): { folder: boolean; mtime: number; ctime: number; size: number } | null;
  vaultList(path: string): { files: string[]; folders: string[] };
  vaultReadText(path: string): string | null;
  vaultReadBase64(path: string): string | null;
  vaultWriteBase64(path: string, base64: string): string;
  vaultMkdir(path: string): string;
  vaultRemove(path: string): string;
  vaultRename(from: string, to: string): string;
  /**
   * POST that goes on with the phone locked: tried at once, then (if iOS takes back the time) finished by iOS by
   * itself. Body from a file path; the answer in Documents/http/<id>.body and <id>.done, then the onHttpDone event.
   */
  /** File shared with the widgets (App Group). Returns "" or the error. */
  writeShared(name: string, text: string): string;
  readShared(name: string): string | null;
  /** iOS scarica subito le novità dei calendari (Google, iCloud) senza bisogno di aprire l'app Calendario. */
  refreshCalendars(): void;
  /** The widgets read their data again. */
  reloadWidgets(): void;
  /** Live Activities allowed (Settings → NeoTransfer → Live Activities). */
  liveEnabled(): boolean;
  /** Starts a Live Activity (only with the app on screen). Returns its id or "errore: …". `stale`: ms (0 = none). */
  liveStart(kind: string, json: string, stale: number): Promise<string>;
  liveUpdate(id: string, json: string, stale: number): Promise<boolean>;
  /** Keeps the app awake in the background for the promemoria (low-accuracy location). Missing in older builds. */
  /** "blue": on with «While using the app» (iOS shows the blue arrow in the Dynamic Island; «Always» removes it). */
  keepAwakeStart?(): Promise<"on" | "blue" | "ask" | "denied">;
  keepAwakeStop?(): Promise<boolean>;
  keepAwakeStatus?(): Promise<"on" | "blue" | "ask" | "denied" | "off">;
  /** Like liveUpdate, and the card "rings" like an alert (screen on, vibration/sound). Missing in older builds. */
  liveAlert?(id: string, json: string, stale: number, title: string, body: string): Promise<boolean>;
  /** Ends it ("" = all); it stays on the lock screen until `dismissAt` (ms, 0 = right away). */
  liveEnd(id: string, dismissAt: number): Promise<void>;
  /** The cards on the lock screen; "ended" = ended by iOS (after 8 hours) but still visible. */
  /** state "old": started before the last restart of the phone (iOS may still call it active, but it is not shown). */
  liveList(): { id: string; kind: string; state?: "active" | "ended" | "old" }[];
  startBackgroundPost(id: string, url: string, headers: Record<string, string>, bodyPath: string): boolean;
}

export default requireNativeModule<NeoPenBleModule>('NeoPenBle');
