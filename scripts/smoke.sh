#!/usr/bin/env bash
# git-partial-submodule vendored 脚本的端到端冒烟测试:
# 在临时目录里造一个本地 "remote" 仓库 + 一个超项目,依次跑
# add(--sparse)/ save-sparse / clone / restore-sparse,全部通过则 PASS。
#
# 用 GIT_CONFIG_COUNT 注入 core.sparseCheckoutCone=false,让整条链路运行在上游
# 支持的 non-cone 稀疏模式:现代 git(>=2.37)默认 cone 模式,sparse-checkout list
# 返回空,上游脚本的 save/restore 稀疏模式往返会退化为空模式(见 README 的
# Known limitations)。GIT_CONFIG_COUNT 需要 git >= 2.31。
# 另注:本地 file:// remote 的 upload-pack 不支持 --filter,git 会忽略它
# (warning: filtering not recognized by server),所以本冒烟只验证四个操作的行为,
# 不验证 blobless 过滤本身(真实使用场景是 https remote,过滤生效)。
#
# 用法: scripts/smoke.sh

set -euo pipefail
cd "$(dirname "$0")/.."

SCRIPT="$PWD/bin/git-partial-submodule.py"

if ! command -v python3 >/dev/null 2>&1; then
  echo "FAIL: python3 not found (git-partial-submodule requires python3 >= 3.8)" >&2
  exit 1
fi
if ! command -v git >/dev/null 2>&1; then
  echo "FAIL: git not found (git-partial-submodule requires git >= 2.27)" >&2
  exit 1
fi

# 非 cone 稀疏模式:上游脚本只支持 non-cone,现代 git 默认 cone。
export GIT_CONFIG_COUNT=1
export GIT_CONFIG_KEY_0=core.sparseCheckoutCone
export GIT_CONFIG_VALUE_0=false

TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

# 1. 本地 "remote":两个提交、两个文件,其中一个是测试/示例类内容。
REMOTE="file://$TMP/remote.git"
git init --bare --quiet "$TMP/remote.git"
WORK="$TMP/remote-work"
git init --quiet "$WORK"
git -C "$WORK" config user.email smoke@example.com
git -C "$WORK" config user.name smoke
echo "lib content" > "$WORK/lib.txt"
echo "tests content" > "$WORK/tests.txt"
git -C "$WORK" add .
git -C "$WORK" commit --quiet -m "initial"
git -C "$WORK" push --quiet "$TMP/remote.git" HEAD:refs/heads/main

# 2. 超项目。所有操作都在超项目 work tree 里执行(与工具的行为一致)。
SUPER="$TMP/super"
git init --quiet "$SUPER"
git -C "$SUPER" config user.email smoke@example.com
git -C "$SUPER" config user.name smoke
echo "super content" > "$SUPER/README.md"
git -C "$SUPER" add .
git -C "$SUPER" commit --quiet -m "initial superproject"
run_in_super() { (cd "$SUPER" && python3 "$SCRIPT" "$@"); }

# 3. add --sparse:blobless clone(本地忽略 filter)+ 子模块内启用稀疏检出。
#    注意:add 不会把稀疏模式写进 .gitmodules(上游 TODO),那是 save-sparse 的事。
run_in_super add --sparse "$REMOTE" sub >/dev/null
grep -q '^\[submodule "sub"\]' "$SUPER/.gitmodules" || { echo "FAIL: .gitmodules missing submodule entry after add" >&2; exit 1; }
[[ -f "$SUPER/sub/lib.txt" ]] || { echo "FAIL: submodule worktree missing lib.txt after add" >&2; exit 1; }
[[ "$(git -C "$SUPER/sub" config --get core.sparseCheckout)" == "true" ]] \
  || { echo "FAIL: sparse checkout not enabled in submodule after add --sparse" >&2; exit 1; }

# 4. save-sparse:把当前稀疏模式写回 .gitmodules;提交超项目
#    (clone 操作需要超项目 HEAD 的 tree 里已有 submodule gitlink)。
run_in_super save-sparse sub >/dev/null
grep -q 'sparse-checkout = /\* !/\*/' "$SUPER/.gitmodules" \
  || { echo "FAIL: sparse-checkout property missing after save-sparse" >&2; exit 1; }
git -C "$SUPER" commit --quiet -m "add partial submodule"

# 5. clone:删掉已克隆的 submodule 后重新初始化,并应用 .gitmodules 里的稀疏模式。
rm -rf "$SUPER/sub" "$SUPER/.git/modules/sub"
run_in_super clone sub >/dev/null
[[ -f "$SUPER/sub/lib.txt" ]] || { echo "FAIL: submodule worktree missing lib.txt after clone" >&2; exit 1; }
[[ "$(git -C "$SUPER/sub" config --get core.sparseCheckout)" == "true" ]] \
  || { echo "FAIL: sparse checkout not applied by clone" >&2; exit 1; }

# 6. restore-sparse:先关掉子模块的稀疏检出,再从 .gitmodules 恢复。
git -C "$SUPER/sub" sparse-checkout disable
run_in_super restore-sparse sub >/dev/null
[[ "$(git -C "$SUPER/sub" config --get core.sparseCheckout)" == "true" ]] \
  || { echo "FAIL: sparse checkout not restored by restore-sparse" >&2; exit 1; }

echo "PASS: add / save-sparse / clone / restore-sparse all succeeded"
