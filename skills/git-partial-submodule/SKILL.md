---
name: git-partial-submodule
description: Set up and work with partial git submodules — blobless (partial) clones and sparse checkout — using the git_partial_submodule tool. Use when adding a submodule without downloading its full history, initializing submodules after cloning a superproject, or saving/restoring sparse-checkout patterns stored in .gitmodules.
---

# Work with Partial Git Submodules

git-partial-submodule (upstream: [Reedbeta/git-partial-submodule](https://github.com/Reedbeta/git-partial-submodule), Apache-2.0) clones submodules as blobless partial clones and applies sparse checkout, saving bandwidth and disk space while keeping the submodule fully functional. Its sparse-checkout patterns are stored in `.gitmodules`, so they travel with the superproject.

Perform every operation through the built-in `git_partial_submodule` tool, which wraps the vendored script (`bin/git-partial-submodule.py` in this bundle) — do not hand-roll the underlying git commands. Read [references/git-commands.md](references/git-commands.md) for the exact commands the tool runs.

## When to use

- The user asks to add a submodule, and the submodule repository is large — use `add` (optionally with `sparse: true`).
- The user just cloned a superproject whose `.gitmodules` declares partial submodules — use `clone` to initialize them.
- The user changed sparse-checkout patterns inside a submodule — use `save-sparse` to persist them to `.gitmodules`.
- The user pulled or switched branches and the submodule's sparse patterns drifted from `.gitmodules` — use `restore-sparse`.

## Operations

### add

Adds a new submodule as a blobless partial clone, like `git submodule add` but without downloading the full history. Requires `repository` and `path`. Optional: `branch` (`-b`), `name` (`--name`), `sparse` (`--sparse` — enables sparse checkout with the default pattern set `/* !/*/`).

### clone

Initializes submodules after a fresh clone of the superproject. Performs blobless clones of any submodule that is not already cloned and applies any sparse patterns saved in `.gitmodules`. Optional `paths` restricts the operation to specific submodule paths.

### save-sparse

Saves the current sparse-checkout patterns of the submodule(s) into `.gitmodules` (space-delimited under the `sparse-checkout` property). Optional `paths` restricts the operation.

### restore-sparse

Reapplies the sparse patterns saved in `.gitmodules` to the actual submodule(s). Use after pulling or switching branches. Optional `paths` restricts the operation.

## Prerequisites

- git 2.27.0 or later.
- python3 3.8 or later.
- Run the tool with `cwd` set to the superproject work tree (or rely on the session working directory).

## Cautions

- Partial clone and sparse checkout are experimental git features with sharp edges.
- The tool works by fiddling with repository internals in not-officially-supported ways; it may fail or leave the repo in a bad state in edge cases.
- Not all options of the underlying `git clone` / `git submodule add` are supported: in particular, recursive clone is not supported, "cone" mode sparse checkout is not supported, and spaces in sparse patterns are not handled correctly.
- Modern git (>= 2.37) defaults to cone-mode sparse checkout, where `git sparse-checkout list` returns empty; `save-sparse` then stores an empty pattern and `clone` / `restore-sparse` cannot re-apply sparse mode. Workaround: run the superproject's git with `core.sparseCheckoutCone=false`, or set patterns explicitly with `git -C <sub> sparse-checkout set --no-cone ...`.
- `add --sparse` does not write the initial sparse pattern to `.gitmodules`; run `save-sparse` once to persist it.
- A non-zero `exitCode` in the tool result means the operation failed — read `stderr` and report it to the user; do not silently continue.
