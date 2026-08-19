# git-partial-submodule command reference

The `git_partial_submodule` tool wraps the vendored upstream script
`bin/git-partial-submodule.py` (from [Reedbeta/git-partial-submodule](https://github.com/Reedbeta/git-partial-submodule)).
This file documents the exact command lines the tool builds, so the model can predict behavior and
explain it to the user.

## Invocation

```
python3 <bundle>/bin/git-partial-submodule.py <operation> [flags] [positional...]
```

Global flags supported by the script (not currently exposed through the tool): `-n/--dry-run`
(display git commands without executing them), `-v/--verbose` (display git commands being run).

## add

```
git-partial-submodule.py add [-b BRANCH] [--name NAME] [--sparse] <repository> <path>
```

Creates and clones a new submodule, like `git submodule add`, but performs a blobless clone
(`--filter=blob:none`). With `--sparse`, enables sparse checkout with the default pattern set
`/* !/*/`.

## clone

```
git-partial-submodule.py clone [<path>...]
```

Initializes submodules after a fresh clone of the superproject: blobless-clones any submodule that
is not already cloned, and applies sparse-checkout patterns specified in `.gitmodules`.

## save-sparse

```
git-partial-submodule.py save-sparse [<path>...]
```

Saves the current sparse patterns of the given submodule(s) to `.gitmodules`, stored space-delimited
in the `sparse-checkout` property.

## restore-sparse

```
git-partial-submodule.py restore-sparse [<path>...]
```

Reapplies the sparse patterns saved in `.gitmodules` to the actual submodule(s). Use after pulling
or switching branches.

## What "partial" means under the hood

- Blobless clone: the submodule clone passes `--filter=blob:none`, so commit/tree objects download
  but file blobs are fetched on demand from the remote.
- Sparse checkout: the worktree is limited to the patterns stored in `.gitmodules` (`sparse-checkout`
  property), cutting out tests, examples, and other unneeded contents.

## Known limitations (from upstream)

- Recursive clone is not supported.
- "Cone" mode sparse checkout is not supported.
- Spaces in sparse-checkout patterns are not handled correctly.
