---
paths:
  - "**/game/**"
  - "**/games/**"
  - "**/play/**"
  - "**/net/**"
  - "**/input/**"
  - "**/room/**"
  - "**/render/**"
  - "scripts/verify/**"
---

# Real-time multiplayer browser game

## The Counterweight

- **Playing beats specifying;** build for change, not for completeness; build scale for the
  players who exist. A rule that cannot be tried in an evening is configuration first.

## Authority and simulation

- **The server referees:** clients send intents, never outcomes; the server sends each player only
  what that player is entitled to see, through per-player views held by leak tests.
- **Every contested interaction gets its rule in writing before it is built,** favouring what the
  players saw, and always consistent.
- **Rules are configuration,** so several variants can be tried in one evening.
- **A fixed step:** an accumulator drives whole steps from the frame time, with a cap on one frame's
  catch-up; the server runs the same clock and catches up with several steps, never a longer one; no
  wall clock, no global input and no unseeded randomness inside a step; randomness is injected, so
  tests replay it. Cross-browser floating-point results are not trusted: the server sends state.
- **No allocation in the hot loop;** long work is sliced between frames.

## Netcode (real-time action)

- **Your own movement is predicted** and replayed over the inputs the server has not acknowledged;
  rules are not predicted; a correction blends, never snaps.
- **Others are drawn a measured delay in the past,** never running backwards and standing still on a
  stall; the delay adapts to the measured lateness, within a cap.
- **One numbered input per step;** a late input repeats briefly; snapshots are skipped under
  backpressure.
- **Lag compensation is decided per mechanic,** and the geometry is sized to the network's error.
- **The server measures each player's link and shows it;** what would change the netcode model is
  written down before the first playtest.
- **Every netcode and timing value lives in one configuration** with its reason and the date it was
  measured; the starting values follow the decision guide.

## Phases and rooms

- **A phase-based game sends deadlines, never countdown ticks,** and the client corrects for its
  clock offset from the server; a phase ends early once every input is in.
- **A seat survives a drop for a grace window,** keyed by a client token; leaving is said
  explicitly, a drop is never a leave; the host role passes to the longest-present player.
- **Joiners and rebalancing wait for the round boundary;** a joiner sees nothing until the first
  authoritative state. Room size and room count are bounded.
- **The truth comes first:** server state shows at once; animation decorates it and never holds it
  back.

## The frame loop and the hidden tab

- **The loop runs on `requestAnimationFrame` and reads its timestamp,** so a high-refresh screen
  plays at the same speed.
- **A hidden tab never catches up:** the gap is not simulated; on return the frame clock and the
  accumulator reset and the state resyncs from the server; the player is marked away (or a bot
  plays) while hidden.

## Input

- **Raw events become intents at one edge:** keys by `KeyboardEvent.code`, so every layout works;
  every key is released on blur and on browser menus; a key with a modifier is a shortcut; a tap
  shorter than a step still counts.
- **A touch control sends the same intents as the keys;** `touch-action: none` only on the play
  surface; gamepads are polled each frame.

## Signs, sound and the screen

- **Every state explains itself without words;** one sign has one meaning, from one definition
  shared by the canvas and the page.
- **Status and role signs sit around or above a character, never changing its shape or colours,**
  so costumes stay free.
- **Sound is feedback:** one meaning per sound, timed to the picture, dropped if it would trail by
  more than 125 ms, started on the first gesture; the game is whole with sound off.
- **Fullscreen only where it is supported,** a landscape lock only where granted, released after
  the match; on a phone held upright, a "turn your phone" cover; safe-area insets respected.

## Accessibility

- **Controls can be remapped;** no essential information by colour alone (an exception is recorded
  with its reason); speed or difficulty can be adjusted where the game allows; nothing flashes more
  than three times a second; separate volume controls; settings remembered; touch controls large
  and well spaced; dragging has a one-pointer alternative unless it is the game.

## Playtesting

- **A change is done only when it was played:** in a visible browser; any room flow with at least
  two real clients through a scripted harness; anything latency-sensitive also on a latency ladder
  (50 to 250 ms, with an asymmetric case) and on a slowed CPU; feel changes stated before and after.
- **Latency is injected in the game's own debug dial or a WebSocket route in the test,** never left
  to the browser's deprecated network emulation; the CPU is slowed through the browser's throttling.
- **The fun gate:** a playtest with its questions and its kill criteria written before the session.
- **Developer panels** (a live tuning panel in the quantity players feel, a network dial) never ship
  in production unless asked for.
- **Tests where they pay:** the simulation, the rules and the shared vocabulary; feel is played,
  render paths get no fake tests.
