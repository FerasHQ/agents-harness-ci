---
paths:
  - "src/components/**"
  - "src/**/*.tsx"
  - "src/lib/motion*"
  - "**/*.astro"
  - "**/*.css"
---

# Web UI: motion and media

## Motion

- **One library per job:** CSS transitions for simple state changes; Motion (`motion/react`,
  never `framer-motion`) for UI motion in React, through `m` and `LazyMotion` (`strict`) so it
  stays small; GSAP (through `useGSAP` with a scope) and smooth scrolling only on marketing pages;
  dotLottie files under 100 KB; animation authoring tools in development only.
- **Reduced motion is honoured everywhere:** `<MotionConfig reducedMotion="user">` at every app
  root (its default is "never"); idle loops stopped through `useReducedMotion`; CSS keyframes and
  smooth scroll only inside `prefers-reduced-motion: no-preference`; motion tokens drop to 0 ms;
  GSAP and view transitions handle it themselves, checked by hand.
- **Animate only `transform` and `opacity`.**
- **Content never waits on motion:** hidden pre-animation states apply only after a script has
  allowed motion, with a timeout fallback; content already on screen is never hidden; server
  state is never held behind an exit animation.
- **Entrances come from the inline start.**
- **Motion and focus are judged in a visible browser window,** never a hidden or background one.

## Images and media

- **Images go through the framework's image component** (`next/image`, `astro:assets`) or the
  project's one image wrapper, with explicit widths and `sizes`; the largest image of the first
  screen loads eagerly with `fetchpriority="high"`, the rest lazily.
- **A failed image shows the "no image" placeholder,** tied to that file; failures are never
  logged.
