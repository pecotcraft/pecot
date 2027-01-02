## Release


<details><summary>nx</summary>

```text
[isolated-plugin] spawned worker for "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/js" (pid: 21529, socket: /tmp/.nx/1000/sockets/520f9320/p21500-0-61cce5b8.sock)
[isolated-plugin] spawned worker for "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/package-json" (pid: 21530, socket: /tmp/.nx/1000/sockets/520f9320/p21500-1-9599caca.sock)
[isolated-plugin] spawned worker for "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/project-json/build-nodes/project-json" (pid: 21536, socket: /tmp/.nx/1000/sockets/520f9320/p21500-2-47c26bd3.sock)
(node:21500) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
(node:21530) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/package-json" (pid: 21530) listening on /tmp/.nx/1000/sockets/520f9320/p21500-1-9599caca.sock
[isolated-plugin] connected to worker for "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/package-json" (pid: 21530)
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/package-json" (pid: 21530) connected
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/package-json" (pid: 21530) loaded successfully
(node:21529) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/js" (pid: 21529) listening on /tmp/.nx/1000/sockets/520f9320/p21500-0-61cce5b8.sock
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/js" (pid: 21529) connected
(node:21536) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/project-json/build-nodes/project-json" (pid: 21536) listening on /tmp/.nx/1000/sockets/520f9320/p21500-2-47c26bd3.sock
[isolated-plugin] connected to worker for "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/project-json/build-nodes/project-json" (pid: 21536)
[isolated-plugin] connected to worker for "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/js" (pid: 21529)
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/project-json/build-nodes/project-json" (pid: 21536) connected
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/project-json/build-nodes/project-json" (pid: 21536) loaded successfully
[plugin-worker] "/workspaces/base/pecot/node_modules/nx/dist/src/plugins/js" (pid: 21529) loaded successfully
[isolated-plugin] shutting down worker for "nx/core/project-json" after createNodes
[isolated-plugin] shutting down worker for "nx/core/package-json" after createNodes
[isolated-plugin] shutting down worker for "nx/js/dependencies-and-lockfile" after createDependencies
[plugin-client] restarting worker for "nx/js/dependencies-and-lockfile"
[isolated-plugin] spawned worker for "nx/js/dependencies-and-lockfile" (pid: 21587, socket: /tmp/.nx/1000/sockets/520f9320/p21500-3-2db3e289.sock)
[plugin-client] restarting worker for "nx/core/package-json"
[isolated-plugin] spawned worker for "nx/core/package-json" (pid: 21588, socket: /tmp/.nx/1000/sockets/520f9320/p21500-4-caae63d4.sock)
[plugin-client] restarting worker for "nx/core/project-json"
[isolated-plugin] spawned worker for "nx/core/project-json" (pid: 21589, socket: /tmp/.nx/1000/sockets/520f9320/p21500-5-023110f2.sock)
(node:21589) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/core/project-json" (pid: 21589) listening on /tmp/.nx/1000/sockets/520f9320/p21500-5-023110f2.sock
[isolated-plugin] connected to worker for "nx/core/project-json" (pid: 21589)
[plugin-worker] "nx/core/project-json" (pid: 21589) connected
[plugin-worker] "nx/core/project-json" (pid: 21589) loaded successfully
[isolated-plugin] shutting down worker for "nx/core/project-json" after createNodes
(node:21587) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21587) listening on /tmp/.nx/1000/sockets/520f9320/p21500-3-2db3e289.sock
[isolated-plugin] connected to worker for "nx/js/dependencies-and-lockfile" (pid: 21587)
(node:21588) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/core/package-json" (pid: 21588) listening on /tmp/.nx/1000/sockets/520f9320/p21500-4-caae63d4.sock
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21587) connected
[isolated-plugin] connected to worker for "nx/core/package-json" (pid: 21588)
[plugin-worker] "nx/core/package-json" (pid: 21588) connected
[plugin-worker] "nx/core/package-json" (pid: 21588) loaded successfully
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21587) loaded successfully
[isolated-plugin] shutting down worker for "nx/core/package-json" after createNodes
[isolated-plugin] shutting down worker for "nx/js/dependencies-and-lockfile" after createDependencies

 NX   Executing release group pre-version command for "pecot-workflow"

Executing the following pre-version command:
true

 NX   Running release version for project: pecot-workflow

pecot-workflow 📄 Resolved the current version as 1.0.0 from manifest: plugins/pecot-workflow/.claude-plugin/plugin.json
pecot-workflow ❓ Applied semver relative bump "patch", read from version plan .nx/version-plans/fix.md, to get new version 1.0.1
pecot-workflow Updated plugins/pecot-workflow/.claude-plugin/plugin.json to 1.0.1

UPDATE plugins/pecot-workflow/.claude-plugin/plugin.json

- {"name":"pecot-workflow","version":"1.0.0"}
+ {
+   "name": "pecot-workflow",
+   "version": "1.0.1"
+ }


(node:21639) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)

 NX   Staging changed files with git

Staging files in git with the following command:
git add plugins/pecot-workflow/.claude-plugin/plugin.json plugins/pecot-workflow/features/runs/pw-skill-pr/20261224T100000000Z-1111111-001-001.json

 NX   Removing version plan files for group pecot-workflow

Removing .nx/version-plans/fix.md
Staging files in git with the following command:
git add .nx/version-plans/fix.md
[plugin-client] restarting worker for "nx/js/dependencies-and-lockfile"
[isolated-plugin] spawned worker for "nx/js/dependencies-and-lockfile" (pid: 21659, socket: /tmp/.nx/1000/sockets/520f9320/p21500-6-7e7cc407.sock)
[plugin-client] restarting worker for "nx/core/package-json"
[isolated-plugin] spawned worker for "nx/core/package-json" (pid: 21660, socket: /tmp/.nx/1000/sockets/520f9320/p21500-7-5075a142.sock)
[plugin-client] restarting worker for "nx/core/project-json"
[isolated-plugin] spawned worker for "nx/core/project-json" (pid: 21662, socket: /tmp/.nx/1000/sockets/520f9320/p21500-8-7e03fac8.sock)
(node:21660) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[isolated-plugin] connected to worker for "nx/core/package-json" (pid: 21660)
[plugin-worker] "nx/core/package-json" (pid: 21660) listening on /tmp/.nx/1000/sockets/520f9320/p21500-7-5075a142.sock
[plugin-worker] "nx/core/package-json" (pid: 21660) connected
[plugin-worker] "nx/core/package-json" (pid: 21660) loaded successfully
[isolated-plugin] shutting down worker for "nx/core/package-json" after createNodes
(node:21662) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/core/project-json" (pid: 21662) listening on /tmp/.nx/1000/sockets/520f9320/p21500-8-7e03fac8.sock
(node:21659) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21659) listening on /tmp/.nx/1000/sockets/520f9320/p21500-6-7e7cc407.sock
[isolated-plugin] connected to worker for "nx/js/dependencies-and-lockfile" (pid: 21659)
[isolated-plugin] connected to worker for "nx/core/project-json" (pid: 21662)
[plugin-worker] "nx/core/project-json" (pid: 21662) connected
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21659) connected
[plugin-worker] "nx/core/project-json" (pid: 21662) loaded successfully
[isolated-plugin] shutting down worker for "nx/core/project-json" after createNodes
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21659) loaded successfully
[isolated-plugin] shutting down worker for "nx/js/dependencies-and-lockfile" after createDependencies
Error: Could not extract "user/repo" data from the resolved remote URL: /tmp/ci-features-OfXoLF/feature-run/origin.git
    at GithubRemoteReleaseClient.resolveRepoData (/workspaces/base/pecot/node_modules/nx/dist/src/command-line/release/utils/remote-release-clients/github.js:58:23)
    at createRemoteReleaseClient (/workspaces/base/pecot/node_modules/nx/dist/src/command-line/release/utils/remote-release-clients/remote-release-client.js:152:56)
    at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
    at async generateChangelogForProjects (/workspaces/base/pecot/node_modules/nx/dist/src/command-line/release/changelog.js:731:33)
    at async releaseChangelog (/workspaces/base/pecot/node_modules/nx/dist/src/command-line/release/changelog.js:400:43)
    at async release (/workspaces/base/pecot/node_modules/nx/dist/src/command-line/release/release.js:149:15)
    at async handleErrors (/workspaces/base/pecot/node_modules/nx/dist/src/utils/handle-errors.js:10:24)
    at async Object.handler (/workspaces/base/pecot/node_modules/nx/dist/src/command-line/release/command-object.js:114:24)

 NX   Generating an entry in plugins/pecot-workflow/CHANGELOG.md for pecot-workflow-v1.0.1


CREATE plugins/pecot-workflow/CHANGELOG.md
+ ## 1.0.1 (2027-01-02)
+
+ ### 🩹 Fixes
+
+ - 不具合を直す。
+
+ ### ❤️ Thank You
+
+ - Test


 NX   Staging changed files with git

Staging files in git with the following command:
git add plugins/pecot-workflow/CHANGELOG.md

 NX   Committing changes with git

Committing files in git with the following command:
git commit --message chore(release): publish 1.0.1

 NX   Tagging commit with git

Tagging the current commit in git with the following command:
git tag --annotate pecot-workflow-v1.0.1 --message pecot-workflow-v1.0.1
[plugin-client] restarting worker for "nx/js/dependencies-and-lockfile"
[isolated-plugin] spawned worker for "nx/js/dependencies-and-lockfile" (pid: 21726, socket: /tmp/.nx/1000/sockets/520f9320/p21500-9-f5e555c9.sock)
[plugin-client] restarting worker for "nx/core/package-json"
[isolated-plugin] spawned worker for "nx/core/package-json" (pid: 21727, socket: /tmp/.nx/1000/sockets/520f9320/p21500-a-39dab886.sock)
[plugin-client] restarting worker for "nx/core/project-json"
[isolated-plugin] spawned worker for "nx/core/project-json" (pid: 21728, socket: /tmp/.nx/1000/sockets/520f9320/p21500-b-228e6af3.sock)
(node:21727) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/core/package-json" (pid: 21727) listening on /tmp/.nx/1000/sockets/520f9320/p21500-a-39dab886.sock
[isolated-plugin] connected to worker for "nx/core/package-json" (pid: 21727)
[isolated-plugin] connected to worker for "nx/core/project-json" (pid: 21728)
(node:21728) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/core/project-json" (pid: 21728) listening on /tmp/.nx/1000/sockets/520f9320/p21500-b-228e6af3.sock
[plugin-worker] "nx/core/package-json" (pid: 21727) connected
[plugin-worker] "nx/core/project-json" (pid: 21728) connected
[plugin-worker] "nx/core/package-json" (pid: 21727) loaded successfully
(node:21726) Warning: The 'NO_COLOR' env is ignored due to the 'FORCE_COLOR' env being set.
(Use `node --trace-warnings ...` to show where the warning was created)
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21726) listening on /tmp/.nx/1000/sockets/520f9320/p21500-9-f5e555c9.sock
[plugin-worker] "nx/core/project-json" (pid: 21728) loaded successfully
[isolated-plugin] shutting down worker for "nx/core/project-json" after createNodes
[isolated-plugin] connected to worker for "nx/js/dependencies-and-lockfile" (pid: 21726)
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21726) connected
[isolated-plugin] shutting down worker for "nx/core/package-json" after createNodes
[plugin-worker] "nx/js/dependencies-and-lockfile" (pid: 21726) loaded successfully
[isolated-plugin] shutting down worker for "nx/js/dependencies-and-lockfile" after createDependencies

 NX   Running target nx-release-publish for project pecot-workflow:

- pecot-workflow





 NX   Successfully ran target nx-release-publish for project pecot-workflow


  Run duration:      4ms
  Cache:             0/1 hit (0%)
  Critical path:     1ms (1 task)
  Recoverable time:  <1ms
```

</details>
