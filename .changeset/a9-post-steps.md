---
"@defied/forge-cli": patch
---

`forge create` no longer waits forever on git or the package manager: each git command gets 60 seconds and the install
10 minutes, then it is stopped, with the processes it started, and the message says what to do next (on Windows,
programs a git hook runs through another shell script can keep running). A failed first commit shows git's own error
(signing, a hook, a full disk); only a missing identity asks for `user.name` and `user.email`. The first commit skips
your global `pre-commit` and `commit-msg` hooks (`--no-verify`); commit signing still applies. The branch is `main` with
git older than 2.28 too, where creating the repository used to fail. `GIT_DIR` and similar variables no longer send the
first commit to another repository.
