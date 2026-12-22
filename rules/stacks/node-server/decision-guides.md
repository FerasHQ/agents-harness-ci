# Node server: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Framework:** plain `node:http` with `ws` for one real-time service with a small HTTP surface;
  Fastify for HTTP routes, authentication and plugins (with the official Zod type provider);
  Socket.IO when rooms, acks, a polling fallback or reconnection recovery are needed (recovery does
  not work with the Redis pub/sub adapter, and several nodes need sticky sessions).
- **Validation:** Zod by default, regular Zod on the server (`.validate()` or `z.compile()` on a
  measured hot path); hand-written guards returning typed results for a protocol that keeps its
  runtime dependencies at zero.
- **Logging:** pino by default; a zero-dependency service may keep its own logger if it writes JSON
  lines with timestamps and levels, and redacts.
