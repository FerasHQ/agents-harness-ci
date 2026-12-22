# Vite + TypeScript client: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Framework and state:** no framework for a canvas or game surface (screens as `createX()`
  factories that own their elements, a typed `el()` helper, state as plain data, runtime
  dependencies at zero by default); React for an app of screens and forms, with Zustand slices in
  one root, feature hooks, `useShallow` for object selectors and fast values kept out of React
  state.
- **Validation:** Zod by default, for the env and every trust line; a client that keeps its
  runtime dependencies at zero validates by hand, collecting every problem.
- **The DOM test environment:** jsdom for components, as in the Next.js pack (explicit `cleanup()`;
  stubs for `matchMedia` and `IntersectionObserver`); Vitest's browser mode for code that depends
  on layout, canvas or real events.
