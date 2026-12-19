# Trivia Board Game

The **Trivia** board game is an interactive, fully client-side (serverless) quiz game built with HTML, Tailwind CSS, and vanilla JavaScript. Play offline with **222 built-in question packs** (146 PL, 76 EN — 23,721 questions), upload or paste custom JSON decks, or install it as a PWA or portable desktop app.

![Trivia board game in dark theme](docs/screenshots/board-dark.png)

---

## 📸 Screenshots

| Setup Wizard | Category Picker (222 packs) |
| :---: | :---: |
| ![Setup wizard](docs/screenshots/setup-welcome.png) | ![Category picker](docs/screenshots/setup-categories.png) |

| Question Modal (HQ Wedge Stakes) | Light Theme |
| :---: | :---: |
| ![Question modal](docs/screenshots/question-modal.png) | ![Board in light theme](docs/screenshots/board-light.png) |

<p align="center">
  <img src="docs/screenshots/mobile-board.png" alt="Mobile portrait layout" width="320" />
  <br />
  <em>Responsive mobile portrait layout with top-bar mini-wedges and compact die card</em>
</p>

---

## 🚀 Main Features

1. **Offline Gameplay & Question Database**:
   - Play offline right away with **222 built-in category packs** (146 PL, 76 EN — 23,721 questions total).
   - Upload your own `.json` deck or paste generated JSON directly into the setup form, with resilient JSON healing.

2. **Streamlined 3-Step Setup & Category Picker**:
   - Clickable 3-step setup wizard (*Start*, *Players*, *Categories*) with a standalone visual **Rules** modal accessible from both setup and gameplay.
   - **Quick Start** card when 6 packs are already ready, plus a player/progress summary on **Resume Last Game**.
   - Add 1–10 players with custom emojis, color accents, and order shuffling.
   - Browse all 222 packs with search, language filters (`All`, `PL`, `EN`, `Selected`), smart randomization that fills only empty slots, 6 color-coded board slots, and a pinned selected-category tray.

3. **Save and Restore Game State**:
   - Automatic save to `localStorage` after every move, including active turns.
   - Export the current state as a `.json` file (*Download State*) and import it later (*Load Game*) to continue on another device or switch between the web/PWA and desktop builds.

4. **Tabletop Studio UI & True Themes**:
   - Clear top bar displaying the active player, earned wedges, and mini-wedges on narrow screens.
   - Interactive SVG tabletop board highlighting HQ spaces (showing owned vs. needed wedges), the 6-color Hub wheel, Roll-Again squares, active pawn halo, and bidirectional path previews.
   - Dedicated sidebar (collapsible bottom dock on mobile) featuring a 3D die turn card, live player scores, and an interactive category legend.
   - True **Light**, **Dark**, and **OLED (`#000000`)** themes with synchronized switchers on both the setup screen and in-game menu, plus TV mode and fullscreen toggles.

5. **Question Flow, Review & End-Game**:
   - Frosted-backdrop question modal surfacing HQ wedge stakes, category color headers, and styled A–D multiple-choice options with `1–4` keyboard shortcuts.
   - Smooth handoff into answer review with a collapsible question reminder, verdict editing, session history, gamepad-accessible confirmation dialogs, and sorted final standings with one-click rematch.

6. **AI Question Database Generator**:
   - Built-in web tool (`generator.html` and `js/generator.js`) for generating question packs via LLM APIs (OpenRouter, OpenAI, LM Studio, Ollama).
   - Supports batch generation, difficulty levels, automatic spoiler checks, editing, and JSON/ZIP export.

7. **Progressive Web App (PWA) & Offline-First**:
   - Fully installable on desktop and mobile.
   - Service Worker (`sw.js`) precaches the app shell, CDN resources (Tailwind, JSZip, Google Fonts), and default databases.
   - _Stale-While-Revalidate_ runtime caching keeps previously played categories available offline and refreshed when online.

8. **Responsive Play & Accessible Controls**:
   - Adapts automatically to phone portrait/landscape, desktop, and TV-sized screens without manual device selection.
   - Keyboard: Arrow keys or `WASD` to move focus, `1–4` for MCQ answers, `Enter`/`Space` to activate, and `Escape` to close a dialog or go back.
   - Gamepad: D-pad or left stick to navigate, `A` to activate, `B` to go back, and `Start` to toggle the game menu.
   - Long questions, answers, and explanations paginate automatically, with keyboard and gamepad Previous/Next support.
   - Gamepad input uses the browser Gamepad API, which requires a secure context (`localhost` locally or HTTPS when hosted).

---

## 📁 Project Structure

- `databases/` – Built-in question databases:
  - `categories/` – 222 standard category packs (`geografia_pl.json`, `nauka_pl.json`, `general_en.json`, etc.).
  - `list.json` – Automatically generated index of available databases.
- `docs/` – Documentation and assets:
  - `trivia-cli.md` – Guide for the local question database CLI.
  - `screenshots/` – README preview screenshots.
- `js/trivia/` – Main game modules:
  - `main.js` – Game entry point and initialization.
  - `state.js` – Dynamic game state.
  - `client-adapter.js` – Offline API database adapter.
  - `board.js` & `ui-board.js` – Board layout generation, path previews, and pawn/wedge rendering.
  - `ui-setup.js` – 3-step setup wizard, players, and category picker.
  - `ui-events.js`, `ui-modals.js`, `ui-menu.js`, `ui-history.js` – Event handling, modals, menu, and session history.
  - `input-controls.js` – Keyboard and Gamepad API navigation.
  - `services/persistence-service.js` – State saving, downloading, and restoring.
- `js/theme.js` & `js/theme-preload.js` – Synchronized Light/Dark/OLED theme management and TV/fullscreen modes.
- `index.html` – Main game screen.
- `style.css`, `presentation-rework.css`, `board-rework.css`, `reading-rework.css`, `tv-rework.css` – Layered stylesheets for the tabletop studio design system, board, reading cards, and TV mode.
- `generator.html` & `js/generator.js` – Independent web AI question generator.
- `src-tauri/` & `scripts/build-desktop.mjs` – Tauri 2 portable desktop packaging.
- `manifest.json` & `sw.js` – PWA manifest and Service Worker.
- `icons/` – Launcher icons (`icon-192.png`, `icon-512.png`).

---

## 🛠️ Development and Workflow

Install development dependencies (ESLint, Prettier, Vitest):

```bash
npm ci
```

### Running Locally

Run the game from a local static server. Python is available on most development machines:

```bash
python3 -m http.server 8220
```

The game will be available at: `http://127.0.0.1:8220`.

### Question database CLI

Use `./trivia index`, `./trivia search` and `./trivia lint` to inspect the local question database. See the [CLI guide](docs/trivia-cli.md) for review tasks, patches and pack publication.

### Portable desktop builds

The Tauri 2 desktop game bundles every indexed question pack, styles, and fonts for offline play from the first launch. The AI generator is available in the web version.

Download the file for your platform from the latest [GitHub release](https://github.com/ventus34/trivia/releases/latest).

- **macOS 13+**. Extract `Trivia-macos-universal.zip` and open `Trivia.app` on Apple Silicon or Intel. macOS may ask you to approve the ad-hoc signed test app in Privacy & Security.
- **Windows x64**. Extract `Trivia-windows-x64.zip` and run `trivia.exe`. The game uses the system Microsoft Edge WebView2 Runtime.
- **Linux x64**. Give `Trivia-linux-x64.AppImage` execute permission and run it. The build targets Ubuntu 24.04. On systems without FUSE, run it with `--appimage-extract-and-run`.

Autosave is stored in the app's local profile. To move a game between computers or between desktop and PWA, export the save from the game menu and import the JSON from the welcome screen or game menu.

To develop or build locally, install stable Rust and the [Tauri prerequisites for your OS](https://v2.tauri.app/start/prerequisites/), then run:

```bash
npm ci --ignore-scripts
npm run tauri -- dev
npm run tauri -- build -- --locked
```

Build outputs are under `src-tauri/target/release`. Native builds prepare `dist-desktop` from the same game files as the static web version. Run `npm run build:desktop` to refresh those assets after editing the frontend during `tauri dev`.

To publish a desktop release, commit the version in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src-tauri/Cargo.lock` to `main`. Push a matching `vMAJOR.MINOR.PATCH` tag for that commit, for example `v0.2.0`. [GitHub Actions](https://github.com/ventus34/trivia/actions/workflows/trivia-desktop.yml) publishes the release with all three downloads after the platform builds pass.

### Automatic Database Scanning

After committing a new `.json` database file to the `/databases` folder, run the scan script to automatically update the `list.json` index:

```bash
npm run scan-db
```

The new database will immediately appear in the game setup screen!

### Running Tests

Run automated unit tests (board logic, JSON parsing, persistence, setup & theme switchers):

```bash
npm run test
```

### Formatting and Linting

Format the code with Prettier:

```bash
npm run format
```

Lint the code for static errors with ESLint:

```bash
npm run lint
```

---

# Gra Planszowa Trivia

Gra planszowa **Trivia** to interaktywna, w pełni kliencka (bezserwerowa) gra quizowa oparta na HTML, Tailwind CSS i czystym JavaScripcie. Działa offline dzięki **222 wbudowanym paczkom pytań** (146 PL, 76 EN — 23 721 pytań), pozwala wczytywać własne talie JSON oraz instalować grę jako PWA lub przenośną aplikację na komputer.

![Gra planszowa Trivia w motywie ciemnym](docs/screenshots/board-dark.png)

---

## 📸 Zrzuty ekranu

| Kreator konfiguracji | Wybór kategorii (222 paczki) |
| :---: | :---: |
| ![Kreator konfiguracji](docs/screenshots/setup-welcome.png) | ![Wybór kategorii](docs/screenshots/setup-categories.png) |

| Okno pytania (gra o cząstkę HQ) | Motyw jasny |
| :---: | :---: |
| ![Okno pytania](docs/screenshots/question-modal.png) | ![Plansza w motywie jasnym](docs/screenshots/board-light.png) |

<p align="center">
  <img src="docs/screenshots/mobile-board.png" alt="Widok mobilny w pionie" width="320" />
  <br />
  <em>Responsywny układ mobilny w pionie z mini-cząstkami w górnej belce i kompaktową kartą kostki</em>
</p>

---

## 🚀 Główne Funkcje

1. **Rozgrywka Offline i Baza Pytań**:
   - Gotowe do gry offline **222 paczki kategorii** (146 PL, 76 EN — łącznie 23 721 pytań).
   - Możliwość wgrania własnego pliku `.json` lub wklejenia tekstu bazy pytań bezpośrednio w formularzu, z automatyczną naprawą błędów składni (JSON Healing).

2. **Uproszczona Konfiguracja (3 kroki) i Wybór Kategorii**:
   - Klikalny kreator 3-etapowy (*Start*, *Gracze*, *Kategorie*) oraz samodzielne okno **Zasad** dostępne zarówno z ekranu startowego, jak i w trakcie gry.
   - Karta **Szybki start** (gdy gotowych jest 6 paczek) oraz podsumowanie graczy i postępu na przycisku **Wczytaj ostatnią grę**.
   - Obsługa 1–10 graczy z wyborem emoji, kolorowymi akcentami i losowaniem kolejności.
   - Przeglądarka wszystkich 222 paczek z wyszukiwarką, filtrami (`Wszystkie`, `PL`, `EN`, `Wybrane`), inteligentnym losowaniem dopełniającym tylko puste sloty, 6 kolorowymi slotami planszy i przypiętym paskiem wybranych kategorii.

3. **Zapis i Odtwarzanie Stanu Gry (Save/Restore)**:
   - Automatyczny zapis w `localStorage` po każdym ruchu, wraz z bieżącą turą.
   - Eksport zapisu do pliku `.json` (*Pobierz zapis*) i import (*Wczytaj grę*), aby kontynuować na innym urządzeniu albo przenieść rozgrywkę między PWA a wersją desktopową.

4. **Nowoczesny Interfejs i Prawdziwe Motywy**:
   - Górna belka pokazuje aktywnego gracza oraz zdobyte cząstki (na węższych ekranach jako mini-kropki).
   - Interaktywna plansza SVG wyróżnia pola HQ (z oznaczeniem posiadanych i brakujących cząstek), 6-kolorowe pole centralne (Piastę), pola *Rzuć ponownie*, aureolę aktywnego pionka oraz dwukierunkowy podgląd ścieżki ruchu.
   - Boczny panel (na telefonie zwijany u dołu) zawiera kartę z kostką 3D, wyniki graczy i interaktywną legendę kategorii.
   - Trzy osobne motywy: **Jasny**, **Ciemny** i **OLED (`#000000`)** z zsynchronizowanymi przełącznikami na ekranie startowym i w menu gry, plus **Tryb TV** i pełny ekran.

5. **Przebieg Pytania, Podsumowanie i Zakończenie Gry**:
   - Okno pytania z rozmytym tłem, oznaczeniem stawki HQ (*★ Gra o cząstkę!*), kolorem kategorii oraz odpowiedziami A–D obsługiwanymi skrótami klawiszowymi `1–4`.
   - Płynne przejście do oceny odpowiedzi ze zwijanym przypomnieniem pytania, możliwością zmiany oceny, historią sesji, oknami potwierdzenia dostępnymi z kontrolera oraz posortowaną tabelą wyników z **rewanżem jednym kliknięciem**.

6. **Generator Baz Pytań AI**:
   - Wbudowane narzędzie webowe (`generator.html` i `js/generator.js`) do generowania paczek pytań przez API modeli LLM (OpenRouter, OpenAI, LM Studio, Ollama).
   - Wspiera generowanie partiami (batch), wybór poziomu trudności, automatyczne sprawdzanie spoilerów, edycję oraz eksport do plików JSON/ZIP.

7. **Aplikacja PWA i Tryb Offline (Offline-First)**:
   - Gra i generator są w pełni instalowalne na urządzeniach mobilnych i komputerach.
   - Service Worker (`sw.js`) zapisuje w pamięci podręcznej powłokę aplikacji, zasoby CDN (Tailwind, JSZip, czcionki Google) oraz domyślne bazy pytań.
   - Strategia _Stale-While-Revalidate_ utrzymuje uruchamiane wcześniej kategorie w trybie offline i aktualizuje je po powrocie połączenia.

---

## 📁 Struktura Projektu

- `databases/` – Wbudowane bazy pytań:
  - `categories/` – 222 pliki kategorii (`geografia_pl.json`, `nauka_pl.json`, `general_en.json` itd.).
  - `list.json` – Indeks dostępnych baz pytań generowany automatycznie.
- `docs/` – Dokumentacja i materiały graficzne:
  - `trivia-cli.md` – Instrukcja lokalnego CLI bazy pytań.
  - `screenshots/` – Zrzuty ekranu użyte w README.
- `js/trivia/` – Moduły główne gry:
  - `main.js` – Punkt wejścia i inicjalizacja gry.
  - `state.js` – Dynamiczny stan gry.
  - `client-adapter.js` – Offline'owy adapter API baz danych.
  - `board.js` & `ui-board.js` – Logika siatki pól, podglądu ścieżek oraz rysowania planszy, pionków i cząstek.
  - `ui-setup.js` – 3-etapowy kreator konfiguracji, gracze i przeglądarka kategorii.
  - `ui-events.js`, `ui-modals.js`, `ui-menu.js`, `ui-history.js` – Obsługa zdarzeń, okien modalnych, menu oraz historii sesji.
  - `input-controls.js` – Nawigacja klawiaturą i kontrolerem (Gamepad API).
  - `services/persistence-service.js` – Zapis, pobieranie oraz przywracanie stanu rozgrywki.
- `js/theme.js` & `js/theme-preload.js` – Zsynchronizowane zarządzanie motywami (Jasny/Ciemny/OLED), trybem TV i pełnym ekranem.
- `index.html` – Główny ekran gry.
- `style.css`, `presentation-rework.css`, `board-rework.css`, `reading-rework.css`, `tv-rework.css` – Warstwowe arkusze stylów interfejsu, planszy, kart do czytania i trybu TV.
- `generator.html` & `js/generator.js` – Niezależny webowy generator baz pytań AI.
- `src-tauri/` & `scripts/build-desktop.mjs` – Pakowanie przenośnej aplikacji desktopowej Tauri 2.
- `manifest.json` & `sw.js` – Manifest PWA i Service Worker.
- `icons/` – Ikony launchera (`icon-192.png`, `icon-512.png`).

---

## 🛠️ Praca z Projektem i Rozwój

Instalacja zależności deweloperskich (ESLint, Prettier, Vitest):

```bash
npm ci
```

### Uruchomienie lokalne

Uruchom grę przez lokalny serwer statyczny. Python jest dostępny na większości komputerów deweloperskich:

```bash
python3 -m http.server 8220
```

Gra będzie dostępna pod adresem: `http://127.0.0.1:8220`.

### CLI bazy pytań

Użyj `./trivia index`, `./trivia search` i `./trivia lint`, aby sprawdzić lokalną bazę pytań. [Instrukcja CLI](docs/trivia-cli.md) opisuje zadania przeglądu, poprawki i publikowanie paczek.

### Przenośna aplikacja na komputer

Gra w Tauri 2 zawiera wszystkie paczki z katalogu, style i fonty. Działa offline od pierwszego uruchomienia. Generator AI jest dostępny w wersji webowej.

Pobierz plik dla swojego systemu z najnowszego [wydania na GitHubie](https://github.com/ventus34/trivia/releases/latest).

- **macOS 13+**. Rozpakuj `Trivia-macos-universal.zip` i otwórz `Trivia.app` na Apple Silicon lub Intelu. System może poprosić o zatwierdzenie aplikacji testowej z podpisem ad hoc w ustawieniach Prywatność i ochrona.
- **Windows x64**. Rozpakuj `Trivia-windows-x64.zip` i uruchom `trivia.exe`. Gra używa systemowego środowiska Microsoft Edge WebView2 Runtime.
- **Linux x64**. Nadaj plikowi `Trivia-linux-x64.AppImage` prawo do uruchamiania i otwórz go. Build jest przeznaczony dla Ubuntu 24.04. W systemie bez FUSE uruchom plik z opcją `--appimage-extract-and-run`.

Autozapis jest w lokalnym profilu aplikacji. Do przeniesienia rozgrywki między komputerami lub między PWA a desktopem użyj eksportu zapisu w menu gry i wczytaj plik JSON na ekranie powitalnym albo w menu gry.

Do pracy lokalnej zainstaluj stabilny Rust oraz [zależności Tauri dla swojego systemu](https://v2.tauri.app/start/prerequisites/), a następnie wykonaj:

```bash
npm ci --ignore-scripts
npm run tauri -- dev
npm run tauri -- build -- --locked
```

Build zapisuje pliki w `src-tauri/target/release`. Zasoby `dist-desktop` powstają automatycznie z tych samych plików gry co wersja webowa. Aby odświeżyć je po zmianie frontendu w trakcie pracy z `tauri dev`, uruchom `npm run build:desktop`.

Aby opublikować wydanie, zapisz numer wersji w `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` i `src-tauri/Cargo.lock` w commicie na `main`. Wypchnij dla tego commitu pasujący tag `vMAJOR.MINOR.PATCH`, np. `v0.2.0`. [GitHub Actions](https://github.com/ventus34/trivia/actions/workflows/trivia-desktop.yml) opublikuje wydanie z trzema plikami, gdy buildy na wszystkich platformach przejdą pomyślnie.

### Automatyczne skanowanie baz pytań

Po zacommitowaniu nowego pliku `.json` z bazą pytań w katalogu `/databases`, uruchom skrypt skanujący w celu automatycznego zaktualizowania indeksu `list.json`:

```bash
npm run scan-db
```

Nowa baza pytań natychmiast pojawi się na liście wyboru w grze!

### Testy

Uruchomienie automatycznych testów jednostkowych (logika planszy, parsowanie JSON, persistence, konfiguracja i przełączniki motywów):

```bash
npm run test
```

### Formatowanie i Linting

Formatowanie kodu za pomocą Prettiera:

```bash
npm run format
```

Sprawdzanie błędów statycznych w kodzie (ESLint):

```bash
npm run lint
```

### Sterowanie i ekrany

- Strona dopasowuje układ do telefonu w pionie i poziomie, komputera oraz dużego ekranu TV; nie wymaga ręcznego wyboru urządzenia.
- Strzałki lub `WASD` przenoszą fokus, `1–4` wybierają odpowiedź ABCD, `Enter`/`Spacja` aktywują element, a `Escape` zamyka okno lub cofa.
- Standardowy kontroler używa krzyżaka lub lewej gałki, `A` do aktywacji, `B` do cofania oraz `Start` do otwierania i zamykania menu gry.
- Długie pytania, odpowiedzi i wyjaśnienia dzielą się automatycznie na strony. Przyciski Poprzednia/Następna działają też z klawiatury i kontrolera; bardzo długą odpowiedź można wybrać z każdego fragmentu.
- Obsługa kontrolera korzysta z Gamepad API przeglądarki. API wymaga bezpiecznego kontekstu: lokalnie używaj `localhost`, a na innym urządzeniu hostuj aplikację przez HTTPS.
