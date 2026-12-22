# Machine operations: details

> Read before installing, downloading, measuring or leaving automation on his machine.

- **A measurement counts only if it can see the thing measured** (a sweep under a VPN that blocks
  the local network proves nothing); a candidate is stated as a candidate, with the test that
  settles it.
- **Apply the facts already recorded in the project before designing.**
- **Install from the vendor's official channel:** check which channel ships which component
  before reaching for a package manager, and verify the publisher, signature or hash.
- **A long download:** confirm the server supports byte ranges before relying on resume; read
  sizes and hashes from the server at run time, never from memory; verify the checksum.
- **Licences and agreements are his to accept,** after you show the terms that matter; name what
  only he can do (an elevation prompt, a password typed elsewhere).
- **Never tell him to avoid a feature to dodge a failure:** fix the design.
- **Automation left running on his machine** is idempotent; parks itself after failures behind a
  circuit breaker; changes the system through one code path; gates every change behind a dry run;
  releases only what it applied; speaks only when it changes something, in plain sentences, never
  a raw trace; and, when uninstalled, disables itself before reverting.
- **Re-prove behaviour that changes with time** (caches, retention) after days, not only after a
  version changes.
- **Record exactly what a snapshot or backup holds:** one taken before your edits restores the
  original, not your test setup.
- **On Windows:** projects live outside folders OneDrive syncs and never in Program Files; a
  migration clones rather than copies, never carries build outputs across operating systems, and
  carries precious ignored files by hand; a full antivirus scan follows the arrival of outside
  files.
