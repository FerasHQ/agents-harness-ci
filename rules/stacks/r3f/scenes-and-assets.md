---
paths:
  - "src/**/3d/**"
  - "src/**/*scene*"
  - "src/**/*viewer*"
  - "src/**/workers/**"
  - "public/models/**"
  - "scripts/models/**"
---

# 3D with React Three Fiber: scenes and assets

## The render loop and state

- **Nothing reactive runs per frame:** no `setState` in `useFrame`; fast values are read with the
  store's `getState()` inside `useFrame`, never through a selector; three.js objects live in refs
  and change by `delta`. R3F's own `useStore` is never confused with the app's store.
- **Geometries and materials are memoised;** a part that comes and goes toggles `visible`
  instead of mounting again.
- **A material is owned before it changes:** meshes from one model share materials, so clone
  first; each visual state gets its own channel.
- **`frameloop="demand"` where the scene is mostly still,** with `invalidate()` after every
  change the loop must draw.

## Mounting, errors and the context

- **A 3D stage is a Client Component,** loaded with `next/dynamic` and `ssr: false` from a client
  file in Next; `three` is listed in `transpilePackages`. The canvas fills its container; the
  theme drives its background and lights.
- **The canvas content sits in `<Suspense>` with an HTML fallback;** the `<Canvas>` `fallback`
  covers a browser without WebGL.
- **Each stage has its own error boundary** with quiet retries: clear the loader's cache for that
  model and re-arm. The fallbacks: no WebGL, a localized message; context lost, recover; model
  failed, a placeholder.
- **R3F releases the context on unmount;** the app never calls `loseContext()` itself. It
  listens for `webglcontextlost` (R3F does not), shows the "context lost" fallback, and re-arms on
  `webglcontextrestored`. Contexts and observers attach through callback refs.
- **Disposal:** R3F disposes what it unmounts, except primitives; a JSX tree built from a shared
  model cache takes `dispose={null}`.

## Quality and performance

- **One device-tier signal scales only fidelity** (pixel ratio, shadows, post-processing), never
  the experience or the mode; it comes from measured frame times (`PerformanceMonitor`), kept in
  one pure module. The pixel ratio stays within `[1, 2]`.
- **Budgets per model** follow the decision guide; a span times every model load; frame rates
  under 30 are logged; every model change is looked at in a visible browser.
- **Post-processing,** when used, gets a renderer with `antialias`, `stencil` and `depth` off,
  and ends in the output pass; colour textures are sRGB.
- **Decoding runs in a worker** created as `new Worker(new URL('./x', import.meta.url),
  { type: 'module' })`, with `onerror` set; image bitmaps are closed when done.

## Camera

- **camera-controls clamps distance only on dolly:** a scripted move (`setLookAt`) is clamped by
  the app.
- **A model is measured only after `<Center>` has moved it** (`onCentered`).

## Assets

- **glTF 2.0 / GLB, with KTX2 textures;** the Blender file is the source and the GLB the output;
  `.blend` files are binary in `.gitattributes`.
- **Geometry compression follows the decision guide;** the decoders (Draco, Basis) are
  self-hosted at a pinned version, never loaded from a public CDN at run time.
- **Optimising never renames what code looks up:** `gltf-transform optimize` runs with
  `--join-named false` and `--flatten false` when code finds nodes by name.
- **An imperative library** (a panorama viewer, a map) is built once, held in a ref, loaded
  client-only, and destroyed on unmount; a panorama viewer waits for `ready` before any call.

## Accessibility

- **Every interaction on a canvas is mirrored in HTML controls** outside it; the canvas holds
  fallback content.
- **`role="application"` only on the lowest container that needs it,** and then the app handles
  Tab, Space, Enter and Esc itself.
- **Ctrl and wheel zoom is blocked only through a native listener with `passive: false`** on the
  canvas container; no zoom key is ever bound together with Ctrl.
