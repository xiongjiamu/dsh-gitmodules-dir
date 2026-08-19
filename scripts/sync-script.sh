#!/usr/bin/env bash
# 从 git-partial-submodule 上游同步 vendored 脚本与许可证到 bin/。
#
# 用法: scripts/sync-script.sh [<ref>]   # ref 默认固定 commit,可传 tag、分支或 commit
#
# 只同步 git-partial-submodule.py 与 LICENSE.txt;README 内容以本包 README 为准,
# 不随上游同步。上游许可证(Apache-2.0)保留在脚本头部注释与 bin/LICENSE.txt。

set -euo pipefail
cd "$(dirname "$0")/.."

# 固定 commit:上游 main 的当前 HEAD(2021-09-06)。升级脚本内容时更新此值。
REF="${1:-bd8bb4e7ace4a932455ac06a847314679194493c}"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echo "cloning git-partial-submodule @ ${REF} ..."
git clone --quiet https://github.com/Reedbeta/git-partial-submodule.git "$TMP/upstream"
git -C "$TMP/upstream" checkout --quiet "$REF"

cp "$TMP/upstream/git-partial-submodule.py" bin/git-partial-submodule.py
cp "$TMP/upstream/LICENSE.txt" bin/LICENSE.txt

echo "synced git-partial-submodule @ $(git -C "$TMP/upstream" rev-parse HEAD)"
