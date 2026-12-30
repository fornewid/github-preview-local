---
name: gh-prv-local
description: Open a GitHub-style "Files changed" preview of the current branch (merge-base...HEAD, exactly like a pull request) in a browser tab (or a native window), let the user review it with line comments, and get the review back as text. Use when the user wants to review changes before pushing or opening a PR, asks to "preview the PR", "review my branch", or wants to avoid slow remote CI/review round-trips. Review rounds repeat until the user presses "Confirm", an approval that ends them (it pushes nothing and asks for no PR; only with --publish does gh-prv-local push and open the PR).
---

# gh-prv-local — local pull request preview

`gh-prv-local` shows the current branch compared with its base branch the way GitHub's pull request
"Files changed" tab does (three-dot diff from the merge base, split/unified view, hide whitespace,
file tree, viewed files, expandable context). The user reviews it in a browser tab, served on
127.0.0.1 for this run only (or in a native window with `--window`), and gh-prv-local talks to the
repository's `origin` only: it fetches the base branch, and only with `--publish` looks up an open
pull request on origin's GitHub host and pushes when the user presses **Confirm**.

If the command is not found, the CLI is not installed: point the user to the install steps,
https://github.com/fornewid/github-preview-local#install

## Run it

Run it for the branch being worked on: when that branch is in another worktree than the current
folder (or you have since entered a scratch one), pass `-C <that worktree>`.

It runs until the user submits a review (or closes the window, or leaves the tab closed for 10
minutes: the address opens the review again until then), which can take longer than a foreground
command timeout. Run it **in the background** and wait for it to finish. It prints the
page's address on stderr; if no browser opened (e.g. no display), give the user that address:

```bash
gh-prv-local                 # compare HEAD with the remote default branch (fetches the base first)
gh-prv-local --base develop  # compare with another base branch
gh-prv-local --uncommitted   # include uncommitted and untracked changes (great right after editing)
gh-prv-local --no-fetch      # skip `git fetch` of the base branch
gh-prv-local --window        # a native window instead of a browser tab (if the user prefers)
gh-prv-local --browser=chrome  # a given browser instead of the default one
gh-prv-local --publish       # Confirm pushes and opens the PR itself (only when the user asks for it)
gh-prv-local --format json   # machine-readable result
```

**In the Claude desktop app**, show the review in the app's Browser pane, not in another browser:
only the agent can open a page there. When the session has the built-in browser's tools
(`mcp__Claude_Browser__*`; not a cloud session's `mcp__remote-devices__…` ones, whose browser is on
another machine) and the user asked for no `--window` and no `--browser` other than `none`:

- Run it with `--browser=none` (once), in the background.
- Before waiting for the end, read the address from the run's output: the line `gh-prv-local:
  reviewing in the browser at http://127.0.0.1:…`. It usually comes within a few seconds; read
  again if it is not there yet, and if the run has already ended, handle its output as below.
- Open the whole address in the Browser pane (`preview_start` with it as `url`). It works until
  the run ends. In later rounds, open the new address in the same tab (`navigate` with that tab's
  id), or in a new one when that tab is gone.
- Only open the page. Do not click, type or run scripts in it: the review is the user's.
- Check that the pane is displayed (`tabs_context` says so). If it is hidden or not open, ask the
  user to show it: Cmd+Shift+B on a Mac, Ctrl+Shift+B on Windows.
- If the pane cannot open the address, give the address to the user instead.

Without `--base`, the base is the remote default branch, or the remote branch HEAD was started
from when that is another one (a release or epic branch). If the repository has rules for a pull
request's base branch (in its CLAUDE.md, contributing guide, …), decide the base by them and pass
`--base <branch>`, and keep it for every round.

When it exits, its stdout is the review:

- `# Pull request preview: Changes requested` / `Review comments` — every comment with
  `path`, line(s), side, an id, the code snippet and the reviewer's text. Address each one (commit
  if the branch was committed before) and answer it in a sentence or two (what you changed, or why
  not) with `gh-prv-local reply <id> '<answer>'` (same `-C` folder; one command per comment): the
  next round shows the answer in the comment's thread. A ```` ```suggestion ```` block in a comment
  is a suggested change, as on github.com: replace the commented lines (the comment's line or
  range, shown in its snippet) with exactly the block's content, the indentation as written (an
  empty block deletes them); say why if you do not apply it as it is. Then open the next round without asking: run the same command line
  as the first round again, in the background, and handle its result the same way. Ask the user
  instead when a comment needs their decision, or when a round brings back a comment you already
  addressed.
- `# Pull request preview: Confirmed` — the user approved the changes; the rounds end and nothing
  was pushed. Report it and go on with what the user asked for. It is not a request to push or to
  open a pull request: do that only when the user asks. With `--publish` the branch was pushed and
  the pull request opened (URL included): report it and do not push again.
- `# Pull request preview: nothing to review` (usually at the top, above the result) — the folder is on the
  base branch, or its branch has nothing that is not on the base, so the page was empty. It names
  other worktrees with commits to review: when it is clear which branch the user meant, run the
  review again with `-C <that worktree>` (or `--uncommitted` when it says the work is uncommitted
  changes in this folder); otherwise tell the user and ask.
- `# Pull request preview: closed` — the user closed the page and did not come back; no feedback;
  the rounds end; do nothing.
- `# Pull request preview: not opened` — no page opened the review within 10 minutes (no browser
  came up, e.g. over SSH, or nobody was there); the rounds end. Tell the user and offer to run it
  again (`--browser=none` prints the address to open).

With `--format json` the outcome is the `event` field: `REQUEST_CHANGES`, `COMMENT`, `CONFIRM`
(`publish` set when it pushed), `CLOSED` or `NOT_OPENED`.

## Other commands

```bash
gh-prv-local checks [--json] [name...]  # run local checks headless (exit 1 on failure)
gh-prv-local list-checks                # show configured / auto-detected checks
gh-prv-local export [--open] [-o file]  # self-contained HTML preview (no server); for SSH / remote sessions
gh-prv-local reply <id> [text]          # answer a review comment by its id (text, or stdin); shown in its thread next round
```

Checks come from `.gh-prv-local.toml` in the repository root:

```toml
[[checks]]
name = "lint"
run = "./gradlew ktlintCheck"

[[checks]]
name = "test"
run = "npm test"
timeout = 600
```

Without a config, `package.json` scripts (lint, typecheck, test), `./gradlew check`, Cargo, Go,
Makefile targets and pre-commit are detected. Check commands receive `GH_PRV_LOCAL_BASE`, `GH_PRV_LOCAL_HEAD`,
`GH_PRV_LOCAL_MERGE_BASE` and `GH_PRV_LOCAL_CHANGED_FILES` (newline-separated) in their environment.

Checks execute commands defined by the repository. Only run `gh-prv-local checks` when the user asks for it or
the repository is trusted (e.g. the user's own project), never on an unfamiliar clone.

If the machine has no display (SSH, containers), run `GH_PRV_LOCAL_PORT=19514 gh-prv-local --browser=none` (the
user forwards that port and opens the printed address), or use `gh-prv-local export` and give the
user the file path.
