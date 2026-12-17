# Tabora

> **Language:** [Português (BR)](./README.md) · English

**Tabora** is a Chrome extension (Manifest V3, v1.1.0) that also runs as a Next.js web application. It brings together tab management, per-URL visual page customization, and lightweight inspection tools without forcing you to open the browser's full DevTools window.

---

## Why Tabora exists

Working with dozens of open tabs usually creates three recurring friction points: losing track of similar tabs, struggling to spot a specific workspace at a glance, and opening full DevTools just to check a cookie, inspect a network request, or test an API call.

Tabora addresses this by keeping everything in three surfaces backed by the same UI core and persistence layer:

1. **Extension Popup** — quick access directly from the browser toolbar icon.
2. **Floating Panel (Float)** — an in-page overlay isolated inside Shadow DOM that you can drag, resize, minimize into a compact bar, or keep following you across tab switches.
3. **Full Dashboard** — a spacious dedicated page for organizing sessions, collections, and developer tools.

---

## What the system does today

### Tabs, Sessions, and Customization
- **Tab management:** list, activate, close, pin, favorite, duplicate, and move tabs across browser windows.
- **Sessions:** save open tab sets, restore, update, duplicate, delete, and import/export via JSON.
- **Per-URL customization (no reload):** change page title (replace, prefix, or suffix), favicon, and accent color live via the content script, and restore the original metadata at any time.
- **Screenshot capture:** direct action in the **Features** tab (available in both popup and floating panel) to capture and download the visible tab.

### Floating Panel (Shadow DOM)
- **Single toolbar & window controls:** draggable top header with empty drag area, minimize and close buttons grouped on the right, and a footer link to the full dashboard.
- **Unified drag & resize:** single controller powered by Pointer Events with `setPointerCapture` and `requestAnimationFrame` throttling, persisting geometry to storage only on pointer release.
- **Idle minimized mode:** minimizing tears down the inner `iframe` and CSP watchers so nothing keeps polling or rendering in the background; maximizing mounts the `iframe` lazily and loads the current tab's state.
- **Persistent tab:** toggleable in settings (both inside the floating panel and in Settings) so the float follows you when switching tabs — refreshing state when maximized, staying idle as a minimized bar when minimized, and automatically skipping restricted browser pages (such as `chrome://`) while resuming on the next regular tab.

### Collections & Browser Data
- **Local collections:** notes, code snippets, workspaces, and a session clipboard.
- **Chrome API integration:** read and manage bookmarks (`bookmarks`), browsing history (`history`), downloads (`downloads`), and clipboard capture events.

### Inspection Tools (zero `eval`)
- **Storage & Cookies:** inspect, edit, create, and remove `localStorage`, `sessionStorage`, and domain cookies.
- **Network, HTML, and Console:** runtime inspection via `chrome.scripting` (network request capture, page DOM/metadata analysis, and a zero-`eval` console executor compliant with MV3 `script-src 'self'` CSP).
- **API Tester & local utilities:** send HTTP requests with editable headers and body, alongside local text/data utilities.

### Navigation, Search, and Localization
- **Global search (Command Palette):** accessible from the search button, supporting close (`X`), outside-click dismissal, and automatic focus return on close.
- **Internationalization (i18n):** full **English (EN)** and **Portuguese (pt-BR)** support, plus synced light and dark themes.

---

## How it works under the hood (Architecture & UML)

The codebase follows a feature-based layered architecture: **`Presentation → Application → Domain ← Infrastructure`**. Features stay decoupled (one feature never imports another), while shared contracts, base UI, i18n, and cross-cutting adapters live under `shared/`.

Because a Manifest V3 Service Worker is ephemeral, **no durable state relies solely on in-memory variables**: preferences and floating panel state flow through `StorageService` (bridging `chrome.storage.local`/`session` in the extension and `localStorage` in web mode).

### 1. Layered Architecture & MV3 Contexts

```mermaid
flowchart TD
  subgraph UI["Presentation (React 19 + Next.js App Router)"]
    Dash["Full Dashboard"]
    Popup["Popup & Floating Iframe"]
    SettingsUI["Settings & Global Search"]
  end

  subgraph Content["Content Script (Web Page)"]
    OverlayCtrl["FloatingOverlayController"]
    DragCtrl["DragResizeController"]
    Shadow["Shadow DOM + Isolated Iframe"]
    CustSession["CustomizationSession"]
  end

  subgraph SW["Background Service Worker (MV3)"]
    Router["MessageRouter + Handlers"]
    TabListener["TabEventsListener (Debounce + Last-Wins)"]
    Delivery["FloatingDeliveryService"]
  end

  subgraph Shared["Domain & Shared Infrastructure"]
    Storage["StorageService (chrome.storage / localStorage)"]
    ChromeAdapters["Chrome Adapters (tabs, scripting, action, etc.)"]
    Domain["Pure Logic (Geometry, Transitions, Restricted URLs)"]
  end

  UI -->|"runtime.sendMessage / Storage"| Router
  Popup <-->|"window.postMessage (drag, minimize, close)"| OverlayCtrl
  OverlayCtrl --> DragCtrl
  OverlayCtrl --> Shadow
  TabListener --> Delivery
  Delivery -->|"tabs.sendMessage / scripting.executeScript"| OverlayCtrl
  Router --> ChromeAdapters
  OverlayCtrl --> Storage
  TabListener --> Storage
  UI --> Storage
  OverlayCtrl -.-> Domain
  Delivery -.-> Domain
```

### 2. Persistent Tab Switch Sequence

When **Persistent tab** is enabled, the background listener debounces tab switches and uses a monotonic sequence check ("last wins") so rapid tab switching never leaves stale or duplicated overlays behind:

```mermaid
sequenceDiagram
  actor User
  participant Chrome as Chrome Tabs API
  participant Listener as TabEventsListener (SW)
  participant Delivery as FloatingDeliveryService
  participant OldTab as Previous Tab (content.js)
  participant NewTab as New Tab (content.js)

  User->>Chrome: Rapidly switches to another tab
  Chrome->>Listener: onActivated(tabId, windowId)
  Note over Listener: 60ms debounce + monotonic seq
  Listener->>Listener: Reads floatingPersistentTab & floatingState from StorageService
  Listener->>Delivery: detachTransient(previousTabId)
  Delivery->>OldTab: CONTENT_FLOATING_CLOSE { transient: true }
  OldTab-->>OldTab: Unmounts Shadow DOM (without saving closed)

  alt New tab is restricted (chrome:// or extension page)
    Listener-->>Listener: Skips injection and preserves state in storage
  else Normal web tab
    Listener->>Delivery: deliverCommand(tabId, CONTENT_FLOATING_OPEN, { preserveMinimized: true })
    Delivery->>NewTab: Sends command (or injects content.js first)
    alt minimized === true
      NewTab-->>NewTab: Mounts minimized bar only (iframe unmounted / idle)
    else minimized === false
      NewTab-->>NewTab: Mounts panel and iframe on demand with new tab data
    end
  end
```

### 3. Floating Panel State Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Closed

  Closed --> Maximized: Open from popup / floating button
  Maximized --> Minimized: Click Minimize (unmounts iframe -> idle mode)
  Minimized --> Maximized: Click minimized bar (lazy-mounts iframe)

  Maximized --> Closed: Click Close
  Minimized --> Closed: Click Close on minimized bar

  state "Persistent Tab Enabled" as Persist {
    Maximized --> Maximized: Switch to normal tab (moves & refreshes state)
    Minimized --> Minimized: Switch to normal tab (moves in idle mode)
  }
```

### Directory Structure

- `app/` — Next.js routes (`/`, `/popup`) and global styling tokens.
- `extension/` — MV3 entrypoints (`background/` with composition root, router, handlers, listeners, and services; `content/` with the content script).
- `features/` — domain-isolated modules (`floating`, `popup`, `tabs`, `sessions`, `customization`, `collections`, `clipboard`, `developer`, `settings`, `profile`, `i18n`, `browser`).
- `shared/` — `StorageService`, Chrome adapters, message/storage key constants, hooks, i18n, and shared UI primitives.
- `scripts/` — production extension bundler (`dist/`), icon generator, and verification scripts.
- `images/` — folder reserved for documentation screenshots and visual assets.

---

## Visual example: how to import the extension in your browser

Before following the steps below, here is how the flow looks in Google Chrome:

1. **Turn on Developer mode (1) and click Load unpacked (2):**

   ![Enable Developer mode and click Load unpacked in chrome://extensions](./images/chrome-developer-mode.jpg)

2. **Select the `dist` folder (3), verify the Tabora card, and pin it to the toolbar (4):**

   ![Select the dist folder, verify the Tabora card, and pin to toolbar](./images/chrome-load-unpacked.jpg)

---

## Installation & Setup

### Prerequisites
- **Node.js** (LTS recommended)
- **pnpm** (`corepack enable` or `npm i -g pnpm`)
- **Google Chrome** or a Chromium-based browser (**version 116 or higher**, required by `manifest.json`)

### Step-by-step — Chrome Extension Mode

1. **Clone the repository and enter the project directory:**
   ```bash
   git clone <repository-url>
   cd tabora-extension
   ```

2. **Install dependencies:**
   ```bash
   pnpm install
   ```

3. **Build the extension bundle (`dist/`):**
   ```bash
   pnpm build:extension
   ```
   > This exports the Next.js UI statically, compiles background and content scripts with TypeScript, adapts assets for Manifest V3 CSP, and outputs the ready-to-load extension into `dist/`.

4. **Open the browser Extensions page:**
   - In Chrome's address bar, type `chrome://extensions` and press **Enter**.
   - *(On other Chromium browsers, use the equivalent URL, such as `edge://extensions` on Edge or `brave://extensions` on Brave).*

5. **Enable Developer mode:**
   - In the top-right corner, toggle **Developer mode** ON (marker **1** in the image above).
   - Once enabled, a top action bar appears containing **Load unpacked**.

6. **Import the `dist` folder:**
   - Click **Load unpacked** (marker **2**).
   - In the folder picker, navigate into the project and select the **`dist`** folder (for example: `D:\Code\tabora-extension\dist` on Windows or `~/tabora-extension/dist` on Linux/macOS — marker **3**). Do not select the repository root, as the runnable `manifest.json` bundle lives inside `dist/`.

7. **Verify and pin Tabora to the toolbar:**
   - The **Tabora 1.1.0** extension card appears enabled in your list (marker **4**).
   - Click the **puzzle piece** icon (Extensions) in the top-right toolbar and click the **Pin** icon next to **Tabora** for immediate access.

> **Updating after code changes:** run `pnpm build:extension` again and click the circular reload button on the Tabora card in `chrome://extensions`.

> **Note on restricted pages:** due to Chrome's built-in security boundaries, extensions cannot inject floating overlays into internal browser pages (`chrome://`, `chrome-extension://`, Chrome Web Store). On those pages, Tabora automatically falls back to the standard popup.

### Step-by-step — Web Mode (UI Development)

To preview or iterate on the UI without rebuilding and reloading the extension on every edit:

```bash
pnpm install
pnpm dev
```

- **Full dashboard:** `http://localhost:3000`
- **Popup / Float view:** `http://localhost:3000/popup`

In web mode, `StorageService` automatically persists state to `localStorage`.

---

## Available Scripts

| Command | Description |
|---|---|
| `pnpm dev` | Starts the Next.js development server on port `3000`. |
| `pnpm build` | Runs the standard Next.js build (runs `pnpm lint` first via `prebuild`). |
| `pnpm build:extension` | Builds the complete MV3 extension bundle in `dist/`. |
| `pnpm build:all` | Runs `pnpm lint`, `next build`, and `build:extension` sequentially. |
| `pnpm lint` | Runs ESLint across `app`, `components`, `features`, `hooks`, `lib`, `shared`, and `extension`. |

---

## License

Proprietary software — **All Rights Reserved**. See [LICENSE](./LICENSE) for full authorship and usage restrictions.
