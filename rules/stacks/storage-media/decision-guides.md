# Storage and media: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Which store:** Supabase Storage when the backend is Supabase and the files are user uploads
  of modest size (its policies, signed uploads and image transformations come with it); an
  S3-compatible store (R2 or S3) for large media or heavy public delivery through a CDN. The port
  keeps a later swap to one adapter and its suite.
- **The signer for an S3-compatible store:** `aws4fetch` (small, signs any request); the AWS SDK
  where its features are needed.
