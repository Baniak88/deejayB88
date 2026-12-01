# deejayB88

Mobilna aplikacja DJ inspirowana rekordbox (Pioneer DJ): dwa decki, mikser, efekty, analiza BPM/tonacji,
biblioteka, sety i integracja ze Spotify. Działa jako **PWA** (także offline) oraz jako **aplikacja Android (APK)**
zbudowana przez Capacitor. Głównym celem jest telefon z Androidem w poziomie i w pionie.

- PWA: `https://baniak88.github.io/deejayB88/` (po włączeniu GitHub Pages – patrz niżej)
- APK: **<https://github.com/Baniak88/deejayB88/releases/tag/apk-latest>** – najnowszy build z `main`, do pobrania prosto na telefon
  (dodatkowo artefakt `deejayB88-apk` w każdym przebiegu workflow **Build Android APK**)

Interfejs jest po polsku i po angielsku (British English); język wybierany jest wg ustawień urządzenia,
z możliwością ręcznej zmiany w **Ustawieniach (⚙)**.

---

## Funkcje

### Decki i mikser (Web Audio API)
- 2 decki: play/pause, **CUE** w stylu CDJ (pauza → ustawienie punktu, przytrzymanie → odsłuch, w trakcie grania → powrót),
  4 **hot cue** na deck (dotknięcie = ustaw/skocz, przytrzymanie = usuń), zapisywane w bibliotece.
- **Pętle** 1/2/4/8/16 beatów (auto loop od najbliższego beatu), wyjście/powrót do pętli, ½ i ×2.
- **Tempo** ±8/16/50%, **keylock** (własny time-stretch WSOLA w AudioWorklet – tempo zmienia się bez zmiany tonacji),
  **nudge** (−/+) i „jog” przez przeciąganie waveformu.
- **SYNC** (BPM + faza, także pół/podwójne tempo, ciągła korekta fazy) i przycisk **MASTER**.
- **Kwantyzacja** (Q) hot cue, punktu CUE i pętli do siatki beatów.
- Mikser: **TRIM**, 3-pasmowy **EQ** (izolator Linkwitz-Riley) z przyciskami **kill**, **filtr** LPF/HPF na jednym pokrętle,
  suwaki kanałów, **crossfader** z krzywą łagodną/liniową/ostrą, wskaźniki poziomu kanałów i master, limiter na wyjściu.
- **Pre-listening (CUE na słuchawkach)** – tylko gdy przeglądarka obsługuje `setSinkId`; w innym wypadku przyciski 🎧 są ukryte.
  Wyjście słuchawkowe wybiera się w Ustawieniach → Audio.
- **Beat FX** (przycisk **FX** na górze): echo, pogłos, flanger, filtr; czas efektu w beatach (1/4 … 16) liczony z BPM decku.
- **Nagrywanie miksu** (czerwony przycisk ●): MediaRecorder z wyjścia master, zapis WebM/Opus lub konwersja do WAV.
- **Kontroler MIDI** (Web MIDI API): podstawowe mapowanie + tryb **learn** (Ustawienia → Kontroler MIDI).

### Analiza (Web Worker)
- **BPM** (spectral flux + autokorelacja + dopasowanie siatki), **beatgrid** (faza wg stopy),
  **tonacja** (chromagram + profile Krumhansla) w notacji **Camelot**.
- **Waveform** 3-pasmowy (niskie/średnie/wysokie, jak RGB w rekordbox): przegląd całego utworu + powiększony,
  przewijany widok z siatką beatów, znacznikami cue i pętlą. Rysowanie na canvas w `requestAnimationFrame`, kafelkowane.
- Wyniki są cache’owane w IndexedDB.

### Biblioteka, sety, historia
- Import plików MP3/M4A/WAV/FLAC/OGG: **File System Access API** (desktop – pliki zostają na dysku),
  a na Androidzie `<input type=file multiple>` z kopią w prywatnej pamięci aplikacji (OPFS, ewentualnie IndexedDB).
  Odczyt tagów ID3v2, FLAC (Vorbis) i M4A; gdy brak tagów – „Wykonawca - Tytuł” z nazwy pliku.
- Wyszukiwanie (bez polskich znaków też działa), sortowanie po BPM/tonacji/tytule/wykonawcy/ocenie/czasie, tagi, ocena ★.
  Utwory pasujące do grającego decku (Camelot + BPM ±6%) są oznaczone zielonym paskiem.
- **Sety**: tworzenie, zmiana kolejności przeciąganiem ≡, notatki do przejść, **sugestie następnego utworu**
  (zgodność Camelot + BPM ±6%, z uwzględnieniem pół/podwójnego tempa), łączny czas.
- **Historia**: każde odtworzenie (≥15 s) zapisuje się automatycznie z godziną, pogrupowane w sesje.
- Eksport/import setu do **JSON**, eksport tracklisty do **TXT**, **CSV** i **M3U**; eksport setu jako playlisty Spotify.
- **Import playlist M3U/M3U8** jako setu (Sety → *Importuj playlistę (M3U)*): utwory są dopasowywane do biblioteki
  po nazwie pliku, a potem po tytule i wykonawcy; reszta dostaje oznaczenie „brak pliku lokalnego” i – jeśli playlista
  zawiera link (np. YouTube Music) – przycisk ↗ otwierający go.

### Współpraca z MusicFlow
deejayB88 i [MusicFlow](https://github.com/Baniak88/MusicFlow) używają tego samego formatu rozszerzonego M3U
(`#EXTM3U`, `#PLAYLIST:`, `#EXTINF:czas,Wykonawca - Tytuł`):
- **MusicFlow → deejayB88**: w MusicFlow wyeksportuj playlistę do M3U, w deejayB88 wybierz Sety → *Importuj playlistę (M3U)*.
  Utwory, które masz jako pliki lokalne, od razu da się załadować na decki; utwory z YouTube Music zostają na liście z linkiem.
- **deejayB88 → MusicFlow**: Sety → Eksport → *Playlista (M3U)* i zaimportuj plik w MusicFlow.

Dźwięk z YouTube Music nie trafia do miksera – z tych samych powodów co w przypadku Spotify (regulamin, brak legalnego
dostępu do strumienia). Miksowane są wyłącznie pliki lokalne.

### Spotify
- Logowanie OAuth 2.0 **PKCE** (bez backendu), przeglądanie playlist i polubionych utworów.
- **Import jako set** z automatycznym dopasowaniem do plików lokalnych (fuzzy match tytułu i wykonawcy,
  ignoruje „Original Mix”, „Radio Edit”, „feat.” itp., ale odróżnia remiksy); utwory bez pliku oznaczone **„brak pliku lokalnego”**.
- **Odsłuch**: Web Playback SDK (Spotify Premium, przeglądarka desktopowa) lub odtwarzanie na aktywnym urządzeniu
  Spotify Connect; w ostateczności otwarcie utworu w aplikacji Spotify (↗).
- **Eksport setu jako nowej (prywatnej) playlisty** – trafiają do niej utwory, które mają odpowiednik w Spotify.

---

## Ograniczenia Spotify (ważne)

Spotify Web API i Web Playback SDK **nie dają dostępu do strumienia audio** – nie da się go przepuścić przez Web Audio API,
EQ ani crossfader, a regulamin Spotify (Developer Terms) **zabrania miksowania** i przetwarzania treści. Endpointy
`audio-features` i `audio-analysis` (BPM/tonacja) nie są dostępne dla nowych aplikacji. Dlatego:

- **miksowanie odbywa się wyłącznie na lokalnych plikach audio**,
- Spotify służy do budowania setów (listy utworów), odsłuchu i otwierania utworów w aplikacji Spotify,
- aplikacja **nie przechwytuje** ani nie nagrywa dźwięku ze Spotify (odsłuch SDK idzie bezpośrednio przez odtwarzacz Spotify,
  poza mikserem i nagrywaniem).

Dodatkowo: Web Playback SDK nie działa w przeglądarkach mobilnych ani w WebView (brak DRM Widevine) – na telefonie
odsłuch odbywa się przez aplikację Spotify (Spotify Connect lub ↗). Aplikacje Spotify w trybie deweloperskim mogą być
używane tylko przez konta dodane w panelu (User Management).

---

## Uruchamianie lokalne

Wymagania: **Node.js 24** (wymóg Capacitor CLI; sama aplikacja webowa buduje się też na Node 22).

```bash
npm install
npm run dev        # http://127.0.0.1:5173/
npm test           # testy jednostkowe (Vitest)
npm run build      # build produkcyjny do dist/ (z service workerem)
npm run preview    # podgląd buildu: http://127.0.0.1:4173/
```

> Używaj adresu `127.0.0.1`, a nie `localhost` – Spotify nie akceptuje już `localhost` jako Redirect URI.

Konfiguracja przez plik `.env` (skopiuj `.env.example`):

```
VITE_SPOTIFY_CLIENT_ID=twój_client_id
```

Client ID można też wpisać w aplikacji: **Ustawienia → Spotify** (ma pierwszeństwo przed `.env`).

---

## Konfiguracja Spotify Developer Dashboard

1. Wejdź na <https://developer.spotify.com/dashboard> i utwórz aplikację (**Create app**).
2. W **APIs used** zaznacz **Web API** i **Web Playback SDK**.
3. W **Redirect URIs** dodaj (dokładnie, z ukośnikiem na końcu):
   - `https://baniak88.github.io/deejayB88/` – wersja na GitHub Pages,
   - `http://127.0.0.1:5173/` – `npm run dev`,
   - `http://127.0.0.1:4173/` – `npm run preview`,
   - `com.baniak88.deejayb88://callback` – aplikacja Android (APK).
4. Zapisz, skopiuj **Client ID** (Client Secret nie jest potrzebny – PKCE).
5. W **User Management** dodaj adresy e-mail kont Spotify, które mają korzystać z aplikacji (tryb deweloperski).
6. Podaj Client ID aplikacji:
   - lokalnie: `.env` → `VITE_SPOTIFY_CLIENT_ID`,
   - na GitHub Pages i w APK z CI: **Settings → Secrets and variables → Actions → Variables** → zmienna repozytorium
     `SPOTIFY_CLIENT_ID` (to nie jest sekret – Client ID jest publiczny w PKCE),
   - albo po prostu w aplikacji: **Ustawienia → Spotify → Client ID**.

Aktualne Redirect URI widać też w aplikacji w **Ustawienia → Spotify**.

---

## GitHub Pages (PWA)

Workflow `.github/workflows/pages.yml` buduje aplikację z `BASE_PATH=/deejayB88/` i publikuje ją przy każdym pushu do `main`.
Jednorazowo trzeba włączyć Pages: **Settings → Pages → Build and deployment → Source: GitHub Actions**, a potem
uruchomić ponownie workflow (Actions → *Deploy PWA to GitHub Pages* → *Re-run*).

Na telefonie otwórz adres w Chrome i wybierz **Zainstaluj aplikację / Dodaj do ekranu głównego**. Po pierwszym
uruchomieniu aplikacja działa offline (pliki audio i analizy są w pamięci urządzenia).

---

## Budowa APK (Android)

### W GitHub Actions (domyślnie)
Workflow `.github/workflows/android.yml` przy każdym pushu do `main`: uruchamia testy, buduje web app, robi
`npx cap sync android` i `./gradlew assembleDebug`. Gotowy **`deejayB88-debug.apk`** jest w artefakcie
`deejayB88-apk` (Actions → przebieg → *Artifacts*). Debug APK jest podpisany kluczem debug – można go zainstalować
na telefonie (zezwól na instalację z nieznanych źródeł).

### Podpisane wydanie (release)
Aby CI budowało też podpisany `deejayB88-release.apk`, utwórz keystore i dodaj sekrety repozytorium:

```bash
keytool -genkeypair -v -keystore release.jks -alias deejayb88 -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 release.jks > release.jks.b64
```

**Settings → Secrets and variables → Actions → Secrets**:

| Sekret | Wartość |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | zawartość `release.jks.b64` |
| `ANDROID_KEYSTORE_PASSWORD` | hasło keystore |
| `ANDROID_KEY_ALIAS` | `deejayb88` (alias z polecenia wyżej) |
| `ANDROID_KEY_PASSWORD` | hasło klucza |

Bez tych sekretów budowany jest tylko debug APK. Nie commituj pliku `.jks` do repozytorium.

### Lokalnie
Wymagania: Node 24, JDK 21, Android SDK (Android Studio).

```bash
npm run build
npx cap sync android
cd android && ./gradlew assembleDebug     # app/build/outputs/apk/debug/app-debug.apk
# lub: npx cap open android  (Android Studio)
```

Ikony i ekrany startowe generuje `npm run icons` (wymaga Playwright/Chromium) z `public/icons/icon.svg`.

---

## Obsługa (skrót)

- **Ładowanie utworu**: Biblioteka → przycisk **A** / **B** przy utworze, albo **＋** w nagłówku decku (szybki import pliku).
- **CUE**: pauza → dotknij, aby ustawić punkt; przytrzymaj, aby odsłuchać; podczas grania – powrót do punktu.
- **Hot cue A–D**: dotknięcie ustawia lub skacze; **przytrzymanie usuwa**.
- **Waveform**: przeciągnij, aby przewinąć (pauza) lub podciągnąć tempo (granie); **+/−** zmienia powiększenie;
  dotknięcie waveformu przeglądowego przewija utwór.
- **Pokrętła**: przeciągnij w górę/dół; **podwójne dotknięcie** przywraca wartość domyślną.
  Suwaki nie skaczą przy dotknięciu gałki (przeciąganie względne).
- **SYNC** dopasowuje tempo i fazę do decku **MASTER**; ruszenie suwaka tempa wyłącza SYNC.
- Na tabletach i komputerach w poziomie decki są zawsze widoczne, a zakładki przełączają dolny panel.

### Domyślne mapowanie MIDI
Kanał MIDI 1 = deck A, kanał 2 = deck B.

| Nuty | Akcja | CC | Akcja |
| --- | --- | --- | --- |
| 11 | Play/Pause | 0 | Tempo |
| 12 | CUE | 1 | Trim |
| 13 | SYNC | 2 / 3 / 4 | EQ Hi / Mid / Low |
| 14 | MASTER | 5 | Filtr |
| 15 | Keylock | 6 | Suwak kanału |
| 20–23 | Hot cue A–D | 7 | Jog (względny) |
| 24 / 25 | Pętla 4 / wyjście | 8 | Poziom FX |
| 26 / 27 | Nudge −/+ | 10 (kanał 1) | Crossfader |
| 30 | FX on/off | 11 (kanał 1) | Master |

Każdą akcję można przypisać na nowo w trybie **Ucz/Learn** (Ustawienia → Kontroler MIDI). Web MIDI działa w Chrome
(desktop i Android); nie działa w WebView aplikacji APK – tam użyj wersji PWA.

---

## Architektura

```
src/
  audio/       silnik: AudioWorklet decku (deck-processor.ts, timeStretch.ts – WSOLA), Deck, kanał miksera,
               crossfader/EQ (mixerMath.ts), efekty (fx.ts), nagrywanie (recorder.ts, wav.ts), AudioEngine (SYNC/master/CUE)
  analysis/    Web Worker: BPM i siatka (bpm.ts), tonacja (key.ts), Camelot (camelot.ts), waveform, FFT; service.ts – kolejka + cache
  library/     IndexedDB (Dexie, db.ts), przechowywanie plików (storage.ts), tagi (metadata.ts), zapytania, logika setów i eksport
  spotify/     PKCE (pkce.ts, auth.ts), Web API (api.ts), Web Playback SDK (sdk.ts), dopasowanie (match.ts), service.ts
  midi/        Web MIDI: mapowanie i learn
  ui/          widoki (decki, mikser, waveformy, biblioteka, sety, Spotify, ustawienia), kontrolki dotykowe
  i18n/        pl.ts, en.ts (en-GB)
tests/         Vitest: analiza BPM/tonacji, Camelot, dopasowanie utworów, logika setów, time-stretch, mikser, MIDI, PKCE, WAV, i18n
```

## Licencja i znaki towarowe
Projekt nie jest powiązany z Pioneer DJ / AlphaTheta ani ze Spotify. „rekordbox” i „Spotify” są znakami towarowymi
ich właścicieli; aplikacja jedynie inspiruje się ogólnym układem interfejsu programów DJ.
