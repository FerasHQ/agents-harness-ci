# 3D (React Three Fiber) pack

> The short block composed into the `AGENTS.md` of a project with a 3D scene, always loaded.
> The details are in `scenes-and-assets.md` (Claude Code loads it by its `paths:`; every other
> agent reads it before working in that area). Versions checked: see `versions.md`.

- **Nothing reactive per frame:** no `setState` in `useFrame`; fast values through `getState()`;
  objects in refs, changed by `delta`; a shared material is cloned before it changes.
- **Every stage: client-only, in `<Suspense>`, with its own error boundary** and fallbacks for no
  WebGL, a lost context and a failed model.
- **One device-tier signal scales fidelity only;** budgets per model; decoders self-hosted.
- **Every canvas interaction has an HTML twin.** Read `scenes-and-assets.md` before touching a
  scene, a model or a viewer.
