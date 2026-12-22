# Storage and media pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-10
> against the official docs of S3, Cloudflare R2 and cache, Supabase Storage, sharp, Next.js,
> MDN and OWASP, and npm (a documentation check, not yet a run); proven in practice by the first
> project prepared with the kit. When any version below changes, the check is re-run.

## Baseline

| Package | Version checked |
| --- | --- |
| sharp | 0.35.5 (Node 20.9 or later) |
| file-type | 22.3.0 (ESM only, Node 22 or later) |
| aws4fetch | 1.0.20 (no release since 2024-08-28) |
| @aws-sdk/client-s3 | 3.1166.0 |

## Traps

- **S3 conditional writes** (since 2024-08-20): `If-None-Match: *` gives 412 on an existing key
  and 409 on a concurrent delete (a multipart upload must then start again); in-progress
  multipart uploads are not considered. No document says a signed `If-None-Match` is enforced on a
  presigned PUT: the contract suite proves it per store.
- **R2:** conditional PUT is supported, but not on CompleteMultipartUpload; presigned URLs allow
  GET, HEAD, PUT and DELETE (no POST), last 1 second to 7 days and never work on a custom domain;
  multipart parts must all be the same size except the last, and incomplete uploads are aborted
  after 7 days; one write per second to the same key.
- **S3 multipart:** parts of 5 MiB to 5 GiB (the last any size), at most 10,000; an incomplete
  upload never expires and is billed until aborted, so a lifecycle rule aborts it.
- **CORS and cache:** an expired R2 presigned URL answers 403 without CORS headers (the browser
  sees status 0); responses without an `Origin` carry no CORS headers; Cloudflare caches only
  GET, keys on `Origin`, and a purge by URL does not refresh CORS headers.
- **Supabase Storage:** Free projects cap a file at 50 MB; standard uploads suit files up to
  6 MB, resumable (TUS) uploads use 6 MB chunks on the direct storage host; signed upload URLs
  last 2 hours, with upsert set when signing; an upsert needs select and update policies; the
  `owner` column is deprecated for `owner_id`; deleting a row in `storage.objects` orphans the
  file; a user who owns objects cannot be deleted; image transformations are Pro and above and
  output WebP only.
- **sharp 0.35:** Node 18 dropped, the install script and `failOnError` removed,
  `limitInputChannels` added (5); all metadata, EXIF orientation included, is removed by default
  and `autoOrient` is off; the prebuilt binaries do not decode HEIC.
- **Next.js and sharp:** next 16.4 lists sharp as an optional dependency and keeps it external; a
  standalone build needs it traced (`outputFileTracingIncludes`); `images.remotePatterns` with an
  omitted field allows everything; the optimised-image cache (4 hours by default) has no
  invalidation.
- **file-type** calls its result a best-effort hint; it needs a size limit and a timeout around
  it.
- **Browsers:** `fetch` reports no upload progress and Safari has no streaming request bodies;
  upload progress goes through `XMLHttpRequest`.

## Not confirmed

Enforcement of a signed `If-None-Match` on S3 and R2 presigned PUTs; R2 presigned UploadPart;
whether R2 sends CORS headers on other refusals; how Node's fetch encodes a `Request` body (the
411 rule comes from practice); Supabase's signed URL maximum and default cache-control. None of
these carries a rule beyond the contract suite that proves it.
