# Real-time game pack: versions and traps

> What the pack was checked against, and the facts tied to a version or a browser. Checked on
> 2026-11-11 against Glenn Fiedler's and Gabriel Gambetta's articles, MDN, the web-features
> Baseline data, the Chrome DevTools Protocol, Playwright, the Game Accessibility Guidelines and
> WCAG 2.2 (a documentation check); proven in practice by the first game prepared with the kit.
> When a browser's support changes, the check is re-run.

## Baseline

- **Transports:** WebSocket widely available (since 2015); RTCDataChannel widely available (since
  2020); WebTransport newly available since 2026-03-24 (Chrome 97, Firefox 114, Safari 26.4), with
  Node's QUIC still experimental (`--experimental-quic`, Node 25+).
- **Input:** Pointer Events, `touch-action` and the Gamepad API widely available; the Vibration
  API in Chrome and Edge only.
- **Mobile:** `dvh` and safe-area insets widely available; Screen Wake Lock newly available
  (2025-03-31); element fullscreen and orientation lock limited (see the traps).

## Traps

- **Hidden tabs:** `requestAnimationFrame` stops; Chrome checks timers once a second while hidden,
  and once a minute after five minutes hidden and 30 seconds silent (intensive throttling, Chrome
  88); Firefox's inactive tabs run timers at most once a second. Whether an open WebSocket exempts a
  page differs between MDN and Chrome's own article.
- **High-refresh screens** run a loop faster unless it advances by the `requestAnimationFrame`
  timestamp.
- **Floating point:** ECMAScript leaves `sin`, `cos`, `pow`, `exp` and the other transcendental
  `Math` functions implementation-defined, so results can differ across browsers and machines.
- **Mobile:** an iPhone has no element fullscreen (an iPad shows an overlay and exits on a
  swipe); orientation lock works only in Chrome on Android and Firefox 144 or later, usually only in
  fullscreen; `dvh` resizes while the address bar moves; an `AudioContext` stays suspended until a
  gesture; a wake lock is released when the page hides.
- **Gamepads** appear only after a button press on them while the page is visible; Firefox exposes
  them only in a secure context.
- **`touch-action: none`** also blocks the user's zoom: only on the play surface.
- **Testing:** the DevTools Protocol's `Network.emulateNetworkConditions` is deprecated and its
  packet loss applies to WebRTC only, so latency for a WebSocket game is injected in the game's
  dial or a Playwright `WebSocketRoute`; `Emulation.setCPUThrottlingRate` is stable; CDP sessions
  exist only in Chromium; Playwright's `page.clock` controls `Date`, timers, `requestAnimationFrame`
  and `performance`.
- **Windows** has no Microsoft-documented system-wide way to add latency; third-party tools exist
  (clumsy, built on WinDivert).

## Not confirmed

Valve's documented defaults (tick rate, update rate, 100 ms interpolation, the lag-compensation
rewind cap): the pages refused automated reading, so no rule cites them; whether CDP's latency
delays individual WebSocket messages; the Gamepad secure-context rule in Chrome and Safari; whether
`node:quic` supports WebTransport.
