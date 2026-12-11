import { NativeModule, requireOptionalNativeModule } from 'expo';

export type InkModelState = 'ready' | 'downloading' | 'unsupported';

export interface InkResult {
  status: 'ok' | 'downloading' | 'unsupported' | 'error';
  candidates: string[];
  error?: string;
}

declare class NeoPenInkModule extends NativeModule {
  /** Gets the language model ready (downloads it once, ~20 MB): its state now. `lang` = BCP-47 tag ("it", "en-US"). */
  prepare(lang: string): Promise<InkModelState>;
  /** Reads one row of writing. `strokes` = [x, y, t, x, y, t, …] per stroke (t in ms). */
  recognize(lang: string, strokes: number[][], preContext: string, width: number, height: number): Promise<InkResult>;
}

// Optional: a build without the module (or an older build) simply has no stroke reading.
export default requireOptionalNativeModule<NeoPenInkModule>('NeoPenInk');
