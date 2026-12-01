/// <reference types="vite/client" />
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_SPOTIFY_CLIENT_ID?: string;
  /** Numer buildu z GitHub Actions (github.run_number). */
  readonly VITE_BUILD?: string;
}
