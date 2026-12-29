export const APP_NAME = "Clinical Trial Delta";
export const REPO_URL = "https://github.com/karthik-v-kumar/clinical-trial-delta";
export const REGISTRY_URL = "https://clinicaltrials.gov/";

/** The ground a page opens on. The header takes the same one, so the first field starts at the top of the screen. */
export type Tone = "field" | "area" | "paper" | "mint";

export interface Page {
  title: string;
  node: HTMLElement;
  tone: Tone;
  /** The condition's color, for tone "area". */
  accent?: string | null;
}
