# 3D (React Three Fiber) pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-11
> against the three.js manual and migration guide, the R3F and drei docs and source, Khronos,
> MDN and the web-features Baseline data, and npm (a documentation check, not yet a build);
> proven in practice by the first 3D project prepared with the kit. When any version below
> changes, the check is re-run.

## Baseline

- three r187 with `WebGLRenderer`, through R3F 9 (React 19.3 needs R3F 9.8 or later). WebGPU
  waits until R3F 10 is stable (an alpha today, with WebGPU as its default) and WebGPU is
  Baseline (not yet: Firefox's support is partial).
- drei stays on 10.7 (the 11 alpha needs React below 19.3 and R3F 10).
- Theatre.js is not used (no release since 2024-05-19; no R3F 9 support).

| Package | Version checked |
| --- | --- |
| three | 0.187.0 |
| @react-three/fiber | 9.8.2 |
| @react-three/drei | 10.7.9 |
| postprocessing | 6.39.6 (three below 0.188) |
| @react-three/postprocessing | 3.2.2 (R3F 9.7 or later) |
| camera-controls | 3.1.2 |
| @photo-sphere-viewer/core | 5.15.1 |
| @gltf-transform/cli | 4.5.1 |
| @pmndrs/detect-gpu | 6.0.30 (only if a GPU list is ever needed) |

## Traps

- **three since r183:** `Clock` is deprecated for `Timer` (R3F 9 still creates a `Clock`, so the
  warning appears); `PostProcessing` became `RenderPipeline`; r184 aligned background and
  environment rotation with objects and made `FileLoader.load()` return nothing; r185 deprecated
  `DRACOLoader.setDecoderConfig()` (removed in r194) and bundles the Draco and Basis decoders in
  the package; r186 added `Object3D.dispose()` and renamed `Source` to `TextureSource`; r187 moved
  PMREMs to cube targets (materials look slightly different) and stopped scaling
  `setViewport`/`setScissor` by pixel ratio when a render target is bound.
- **three's manual** advises against `renderer.setPixelRatio` (resize the canvas yourself); R3F's
  `dpr` prop handles it.
- **R3F 9:** on unmount it disposes the renderer and forces a context loss; it does not listen for
  `webglcontextlost`; errors inside the canvas are rethrown to the parent; primitives are never
  disposed; its defaults are `dpr [1, 2]`, `ACESFilmicToneMapping` and sRGB output.
- **drei** loads the Draco decoder from gstatic (1.5.5) and Basis from jsDelivr by default; its
  loaders come from three-stdlib, not three's addons.
- **gltf-transform `optimize`** defaults to meshopt, 2048 px textures, and joining and flattening
  named nodes.
- **camera-controls 3:** minimum and maximum distance clamp dolly only; azimuth is no longer
  normalised automatically.
- **Photo Sphere Viewer 5.15** depends on its own three (`^0.185.1`), a second copy beside the
  app's; its dual-fisheye adapter moved to its own package.
- **detect-gpu** became `@pmndrs/detect-gpu`; its benchmark data stopped updating in December
  2025 and loads from unpkg by default.
- **Canvas accessibility:** `role="application"` obliges the app to handle Tab, Space, Enter and
  Esc; `wheel` listeners on the window, document, html and body are passive by default.

## Not confirmed

R3F's own guidance on Client Components in Next; postprocessing with WebGPU; whether R3F
disposes a geometry passed as a prop. Turbopack's docs do not name `new Worker(new URL(...))`
itself: the worker rule rests on Vite's docs and on practice in a Next project, and is proven
again by the first Next project's build.
