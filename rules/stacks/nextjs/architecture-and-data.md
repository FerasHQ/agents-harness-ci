---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
---

# Next.js: architecture, the server and client boundary, data, browser state

## Architecture and layout

- **Organise by feature** in `src/features/<f>/{actions,components,hooks,lib,services,store,config}`;
  `src/app/` holds routes only, no business logic; UI used by two or more features in
  `src/components/shared/`, owned primitives in `src/components/ui/`, infrastructure in
  `src/lib/`.
- **Features never import each other,** held by an ESLint `no-restricted-imports` zone per
  feature.
- **Code that serves signed-in members and code that serves anonymous visitors never import
  each other,** held by lint.
- **One app in one repo;** no Turborepo or Nx until three or more independently built
  packages.
- **Every file is kebab-case;** hooks are `use-*.ts`; actions are `<verb-noun>.ts` in
  `actions/`; no feature barrels (imports point at the file).
- **Lint trap:** a `[locale]` segment in an ESLint glob is a character class and matches
  nothing; use `**`.

## The server and client boundary

- **Server Components by default;** `'use client'` only for client state, 3D, browser APIs or
  event handlers, never defensively.
- **A function a Server Component calls never lives in a `'use client'` module.**
- **Server-only modules start with `import 'server-only'`.**
- **No `<script>` in the React tree,** except one pre-paint script in the root layout's
  `<head>` that sets a root-element attribute read from a cookie (with
  `suppressHydrationWarning` on `<html>`); everything else is resolved on the server before
  hydration.
- **No `node:fs` or `node:path` in `src/`** outside an allow-list held by a test.
- **A list built from `Intl.DisplayNames` renders only after hydration.**
- **Heavy client libraries load with `next/dynamic`** (`ssr: false` for 3D, panoramas and
  maps).

## Data

- **Reads:** Server Components read through services
  (`features/<f>/services/<thing>.service.ts`, `server-only`, wrapped in React `cache` where one
  render repeats them: React documents `cache` for Server Components only); every service returns `Result<T>`; no database client in components
  or hooks.
- **Writes:** client code writes through `'use server'` actions in `features/<f>/actions/`:
  parse the FormData with Zod `safeParse`, call a service, return `{ok, error}`, never throw;
  every client call to an action has a `.catch`.
- **After an action that revalidated** (`revalidatePath`, `updateTag`, `refresh()`), never also
  call `router.refresh()`; the follow-up UI change goes in `startTransition`; a store is cleared
  only after the commit.
- **`revalidateTag` always takes its second argument** (`'max'`, or `{ expire: 0 }` outside an
  action); inside an action, read-your-own-writes use `updateTag`.
- **A `'use server'` file exports async functions only;** a new action file is done only once a
  route has loaded after it compiled.
- **Decide per read what a failure means:** a gate or a destructive act refuses; an editing
  surface shows the failure with Retry, never "empty"; a report degrades in place ("Unknown"),
  never 0; a page read throws to `error.tsx`; `notFound()` only for a truly absent row.
- **Never test a `Result` or an un-awaited promise as yes or no,** held by a check in
  typecheck.
- **One `Promise.all` wave** for a page's independent reads.
- **Never trust client-sent "current state":** re-read it on the server and refuse a mismatch.
- **A lookup keyed by URL or user input** uses `Object.hasOwn`, a `Map` or a null-prototype
  object.
- **React Query only for client-polled or highly interactive server data;** where a project
  does not use it, it is not a dependency.

## Browser state

- **Browser state in Zustand;** server data stays on the server. The one overlap: hydrate once,
  own it locally, save through an action.
- **App-wide state:** one store built from `*.slice.ts` files in `src/store/`; **a feature's own
  state:** `features/<f>/store/`; components read through feature hooks; a selector returning
  an object or an array uses `useShallow`.
- **A "show this again" request in a store carries a counter,** so the same value still
  triggers.
