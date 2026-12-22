# Real-time game: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Transport:** WebSocket behind a transport interface; WebTransport datagrams become the
  upgrade once a Node server path for them is proven (WebTransport is Baseline only since 2026-03,
  and Node's QUIC is experimental).
- **Starting netcode values for real-time action** (measured in practice, re-measured per game):
  a 30 Hz simulation and 30 Hz full snapshots; an interpolation delay of one snapshot spacing plus
  the measured lateness, capped at 100 ms; corrections blended over 150 ms; a late input repeated
  for 0.1 s; messages up to 4 KB; link quality weak from 150 ms round trip or 30 ms jitter, bad from
  250 ms or 80 ms. A phase-based game needs none of these: deadlines and one timer per room.
