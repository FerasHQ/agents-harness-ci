---
paths:
  - "src/lib/storage/**"
  - "src/**/upload*"
  - "src/**/actions/**"
  - "scripts/storage/**"
  - "supabase/migrations/**"
  - "next.config.*"
---

# Storage and media: keys, uploads, images and delivery

## Keys and the port

- **Persist keys, never URLs;** a URL is derived per environment when it is read.
- **Keys are opaque and minted by the server:** random ids, the kind and the extension; no
  names, e-mails or other personal data. Where the store's policies need a folder per owner, the
  folder is the owner's opaque id.
- **One storage port in front of every driver,** every method returning a `Result`. One contract
  suite every driver passes (offline against a stand-in, live where credentials exist), including
  a second write to the same key being refused. A swap is: adapter, suite, environment flag, then
  the old driver removed.
- **The key's class picks the public or private bucket inside the port;** asking a public URL for
  a private key throws. Private files are read through short-lived signed URLs, which are bearer
  tokens: never logged, never stored.

## Uploads

- **No file passes through a Server Action or the app server.** The direct road:
  1. the browser declares the file (kind, size, type);
  2. the server checks it against the kind's ceilings and signs a short-lived, create-only upload
     for a key it mints;
  3. the browser uploads straight to the store, with progress (through `XMLHttpRequest`: `fetch`
     reports no upload progress) and Cancel;
  4. a commit action admits the object: reads it back, checks its size, sniffs its magic bytes,
     checks an image's dimensions before decoding, normalises it;
  5. a refusal deletes the object.
- **The store's own upload paths:** on Supabase Storage, signed upload URLs, and resumable (TUS)
  uploads above 6 MB; on an S3-compatible store, a presigned PUT with `If-None-Match: *` signed in
  (proven by the contract suite), multipart above 8 MiB through one entry and one progress bar,
  parts of equal size, unsent tickets released and incomplete uploads aborted.
- **An extension and a content type are claims:** an allow-list of kinds decides; magic bytes are
  sniffed, as a hint and never the only check; byte ceilings per kind are shared with the
  browser.
- **A key in a commit payload is proved to be the one the server minted for that upload** before
  any privileged delete.
- **A record saved with its file:** upload first; then one action admits the file and writes the
  row, deleting the object if the write fails.
- **Upload states:** waiting, uploading (Cancel allowed, never shown as a failure), checking
  (indeterminate); a stall keeps its percentage and says it is reconnecting; bytes moved and the
  time left appear only after 15 s of evidence; a stopped resumable upload shows as "paused".

## Images

- **Images are capped and re-encoded inside the port:** oriented first (the encoder strips all
  metadata, orientation included), metadata dropped, pixel and channel limits kept. Data images
  (panoramas, masks, models) are never re-encoded. A file of an allowed image kind that the
  encoder cannot read is refused; an encoder that fails to load refuses with a `Result`. Stored
  files are re-normalised by a command that reads bytes only.
- **The encoder (sharp) loads through one loader,** in one copy (held by an override and a
  lockfile test), traced into a standalone build, installed for the deploy target's platform.

## Lifecycle and delivery

- **Every key belongs to exactly one row.** The orphan sweep spares objects younger than 24
  hours; a change to a key-bearing column updates the sweep in the same round; deleting an account
  deletes everything the user stored.
- **Never overwrite:** a new version gets a new key, because stores and CDNs serve the old bytes
  for a while.
- **A retraction deletes the object and purges the CDN;** deleting alone does not stop a CDN
  serving it, and the framework's image cache has no invalidation, so the image also gets a new
  `src`.
- **Admission reads through the store's API,** never the public URL, which would seed the CDN
  with a file not yet admitted.
- **Caching is tested with a GET carrying `Origin`,** never a HEAD: CDNs cache only GET and key on
  `Origin`.
- **Each bucket has one CORS policy** covering every header the browser sends and exposing
  `ETag`, checked by a preflight from every origin; after a CORS change, purge the whole hostname.

## Store specifics

- **Supabase Storage:** buckets are created in migrations with `file_size_limit` and
  `allowed_mime_types`; per-owner policies use `(select auth.jwt()->>'sub')`; objects are deleted
  only through the Storage API, never with SQL (that orphans the file).
- **S3-compatible stores:** tokens scoped per environment and bucket; on R2, presigned URLs work
  only on the S3 API domain, `r2.dev` serves development only, and a status 0 can be a refusal
  sent without CORS headers (an expired URL's 403 is one). Inside Next, never hand `fetch` a
  `Request` with a body for a store call: it can go without `Content-Length` and be refused
  with 411.
