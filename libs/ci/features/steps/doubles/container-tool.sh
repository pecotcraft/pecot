#!/usr/bin/env bash
# docker・devcontainer・sudo のテストダブル。受け取った引数を記録し、レジストリにイメージが無いときの応答を返す
name="$(basename "$0")"
echo "$name $*" >> "$CONTAINER_TOOL_LOG"
case "$name $1" in
  "docker pull") echo "manifest unknown" >&2; exit 1 ;;
  "docker image") echo "sha256:localid" ;;
  "devcontainer --version") echo "$DEVCONTAINER_CLI_VERSION" ;;
  "devcontainer read-configuration")
    echo '{"configuration":{"workspaceFolder":"/workspaces/pecot","workspaceMount":"source=x,target=/workspaces/pecot,type=bind"}}' ;;
  "devcontainer up") echo '{"outcome":"success","containerId":"container-1"}' ;;
esac
exit 0
