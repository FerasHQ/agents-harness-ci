---
name: harness-promote
description: Promote a project's own pack into the kit, so every later project gets it. Use in a session on the kit's development clone, when the developer names a project and the pack to promote.
argument-hint: '<project folder> <pack id>'
---

# harness-promote

A project that met a stack with no kit pack made its own pack, in `docs/agents/packs/<id>/` and
in the kit's pack shape (`rules/packs.md`). Promotion copies it into `rules/stacks/<id>/` here,
for every later project. It is an outward act: the commit and the push wait for his word. It runs
in this repository only: the project is read, never changed.

1. **The project and the pack** are the ones he names (`$ARGUMENTS`). Ask if either is missing.
2. **Check and copy:** `node mechanism/bin/harness.mjs promote <project> <id>`. It refuses, and
   copies nothing, on any of: the wrong shape; a reference outside the pack; a block over its
   budget, or too big composed alone; a name or path of the project it comes from; no dated
   `versions.md`; a pack the kit holds already. Report a refusal as it is: the pack is fixed in
   the project's own session, not here.
3. **Re-check the rules against the official docs,** as for any pack (`rules/packs.md`, "How a
   pack is made"): every technical rule against the docs of the version it names, in parallel
   subagents, then the traps and the "Not confirmed" list in `versions.md`. Fix here what does
   not hold, and say what changed.
4. **Run `npm test`.** The kit's own checks cover the new pack's shape, references and size.
5. **Show him** the pack, what the re-check changed, and the project's own rule files the
   command listed, which may hold lessons for an ordinary kit round. Record his decisions in the
   decision log.
6. **Commit and push on his word** only. Then tell him that the project's next update
   (`harness-update`) will show the kit's copy, and that moving the project onto it is his word.
