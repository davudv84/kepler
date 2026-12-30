import type { Series } from "./plot";
import examplesJson from "./data/examples.json";
import modelJson from "./data/model.json";

export type Role = "clean" | "faint" | "impostor";
export interface Example {
  id: string; role: Role; name: string; alias: string | null; kic: number; tce: string;
  catalog: { period_d: number; epoch_bkjd: number; duration_h: number; impact: number; ror: number; depth_ppm: number; disposition: "PC" | "FP"; score: number;
             flags: { ntl: number; ss: number; co: number; em: number }; minor: string[] };
  star: { kepmag: number | null; teff: number | null; radius: number | null; ra: number; dec: number };
  event: Series & { n: number; tmid_bkjd: number; date_utc: string; cadence: "short" | "long"; cadence_min: number; file: string; data_release: number;
                    half_window_h: number; rms_ppm: number; offset_min: number; offset_err_min: number };
  template: Series & { n_transits: number; n_files: number; bin_min: number };
  model: { score: number; effect: Record<string, number>; features: Record<string, number>; files: string[]; n_points: number; n_transits: number; noise_ppm: number;
           depth_ppm: number; depth_err_ppm: number; depth_odd_ppm: number; depth_even_ppm: number; err_odd_ppm: number; err_even_ppm: number;
           sec_depth_ppm: number; sec_phase: number; fold: Series; odd: Series; even: Series; secondary: Series };
}
export const examples = examplesJson.examples as unknown as Example[];
export const model = modelJson;
/** Two decimals, three near the top so 0.995 never reads as a certain 1.00. */
export const fmtScore = (v: number) => (v >= 0.995 || v < 0.005 ? v.toFixed(3) : v.toFixed(2));
