---
paths:
  - "src/lib/logger.ts"
  - "src/lib/monitoring/**"
  - "src/instrumentation*.ts"
  - "src/app/**/error.tsx"
  - "src/app/**/global-error.tsx"
  - "next.config.*"
---

# Next.js: errors, logging, monitoring and performance

## Errors, logging and monitoring

- **One logger, `src/lib/logger.ts`** (`debug`, `info`, `warn`, `error`): `error` creates a
  monitoring event, `warn` a breadcrumb; `no-console` is an error.
- **A log line carries ids, never a person;** a test parses every logger call.
- **A query error is logged with its message, code, details and hint spelled out** (a bare
  error logs as `{}`).
- **Monitoring starts only in the instrumentation files;** lint refuses the monitoring SDK
  outside its door files; the logger imports no SDK.
- **One failure, one event:** a restated failure is marked and dropped.
- **Privacy:** data collection set off explicitly in the SDK's own option, never left at its
  default; a scrubber on events, breadcrumbs and spans; no IP or
  location; no session replay or feedback widget; verify what the service stored, not what was
  sent.
- **The browser reports through the app's own relay route,** never a tunnel that forwards
  cookies.
- **A failure screen** says what happened, says nothing was lost, offers a retry and gives a
  way out.

## Performance

- **Bundle analysis is `next analyze`** (Turbopack; `--output` keeps a snapshot to compare),
  not `@next/bundle-analyzer`, which serves webpack builds; **web vitals report through
  `useReportWebVitals`** in one client component with a stable callback. Both from project
  start; a bundle-size gate and Lighthouse CI are built and proven before they are enabled.
- **The browser monitoring SDK loads after window load,** behind a small buffer; a test proves
  no early import.
- **A heavy native dependency (sharp) loads on demand through one loader.**
- **Source images stay light:** `images.maximumResponseBody` caps a source image; the
  optimizer's timeout is not a documented option, so no rule relies on it.
