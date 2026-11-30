import { accessToken } from './auth';

/** Minimalne typy Web Playback SDK. */
interface SpotifyPlayer {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  addListener(ev: string, cb: (d: { device_id?: string; message?: string }) => void): void;
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (o: { name: string; getOAuthToken: (cb: (t: string) => void) => void; volume?: number }) => SpotifyPlayer };
  }
}

let loading: Promise<void> | null = null;
function loadScript(): Promise<void> {
  loading ??= new Promise((resolve, reject) => {
    if (window.Spotify) return resolve();
    window.onSpotifyWebPlaybackSDKReady = () => resolve();
    const s = document.createElement('script');
    s.src = 'https://sdk.scdn.co/spotify-player.js';
    s.async = true;
    s.onerror = () => {
      loading = null;
      reject(new Error('sdk load failed'));
    };
    document.head.append(s);
  });
  return loading;
}

/**
 * Odtwarzacz podglądu Spotify w przeglądarce (wymaga Premium i obsługi DRM/EME).
 * Dźwięk SDK jest odtwarzany bezpośrednio przez Spotify – aplikacja go nie przetwarza ani nie miksuje.
 */
export class PreviewPlayer {
  private player: SpotifyPlayer | null = null;
  deviceId: string | null = null;
  private ready: Promise<string> | null = null;
  error: string | null = null;

  static get supported(): boolean {
    // SDK nie działa w przeglądarkach mobilnych ani w WebView (brak Widevine)
    const ua = navigator.userAgent;
    return 'requestMediaKeySystemAccess' in navigator && !/Android|iPhone|iPad|wv\)/i.test(ua);
  }

  init(): Promise<string> {
    this.ready ??= (async () => {
      await loadScript();
      const P = window.Spotify!.Player;
      const player = new P({
        name: 'deejayB88 (preview)',
        volume: 0.8,
        getOAuthToken: (cb) => void accessToken().then((t) => t && cb(t)),
      });
      this.player = player;
      const id = await new Promise<string>((resolve, reject) => {
        player.addListener('ready', (d) => resolve(d.device_id!));
        player.addListener('account_error', (d) => reject(new Error(`premium:${d.message}`)));
        player.addListener('authentication_error', (d) => reject(new Error(`auth:${d.message}`)));
        player.addListener('initialization_error', (d) => reject(new Error(`init:${d.message}`)));
        void player.connect();
        setTimeout(() => reject(new Error('timeout')), 15000);
      });
      this.deviceId = id;
      return id;
    })().catch((e) => {
      this.ready = null;
      this.error = String(e);
      throw e;
    });
    return this.ready;
  }

  async pause(): Promise<void> {
    await this.player?.pause();
  }
}
