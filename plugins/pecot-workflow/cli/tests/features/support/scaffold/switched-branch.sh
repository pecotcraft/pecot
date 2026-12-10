# common.sh の後に source する。Issue #13 に紐づくブランチを origin に作り、切り替えておく。eval のサンドボックスは .git を読み取り専用にし、子は切り替えられないため

git checkout -q -b feat/greet-default-name/13
git push -q -u origin feat/greet-default-name/13
