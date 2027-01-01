#!/bin/bash
# gh release と gh workflow run のテストダブル。引数を GH_TEST_DOUBLE_DIR の calls.log に 1 行ずつ記録する。
# release upload は、Release の添付ファイルとして assets/ に同じ名前で保存する
printf '%s\n' "$*" >> "$GH_TEST_DOUBLE_DIR/calls.log"
case "$1 $2" in
    "release view")
        if [ "${GH_TEST_DOUBLE_NO_RELEASE:-}" = 1 ]; then
            echo "release not found" >&2
            exit 1
        fi
        ;;
    "release upload")
        cp "$4" "$GH_TEST_DOUBLE_DIR/assets/$(basename "$4")"
        ;;
    "release download")
        cp "$GH_TEST_DOUBLE_DIR/assets/"*.tgz .
        ;;
esac
exit 0
