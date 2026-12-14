# common.sh の後に source する。設定を兄弟のリポに移し、手元には設定が無い状態にする
mkdir -p ../example-sibling/.pecot/config/projects
mv .pecot/config/projects/github.com_example-org_1.json ../example-sibling/.pecot/config/projects/
rm -rf .pecot/config
