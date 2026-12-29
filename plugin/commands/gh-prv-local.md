---
description: Preview this branch as a GitHub pull request, review it, and act on the feedback
argument-hint: "[--base <branch>] [--uncommitted] [--no-fetch] [--window | --browser=<name>] [--publish]"
allowed-tools: Bash(gh-prv-local:*)
---

## Pull request preview review

Open the user's review of the branch being worked on, then act on it.

1. **Pick the folder** of that branch: the checkout or worktree where the changes to review were
   made or committed in this session. It is not always the session's current folder (that follows
   the last worktree you entered, even a scratch one). Without such work in this session, use the
   current folder. If several branches have work and it is not clear which one the user means, ask.
2. **Run** `gh-prv-local -C <that folder> $ARGUMENTS` **in the background** (it waits for the
   user's review in a browser tab or window) and wait for it to finish. Its stdout is the result.
   Run it as that one command (no `cd` or variables before it), the folder in single quotes.
3. **In the Claude desktop app, show it in the Browser pane.** When this session has the built-in
   browser's tools (`mcp__Claude_Browser__*`) and the arguments name no `--window` or `--browser`:
   - Add `--browser=none` to the command, so no other browser opens.
   - Read the address from the background run's output: the line `gh-prv-local: reviewing in the
     browser at http://127.0.0.1:…` comes within a few seconds. Open that whole address in the
     Browser pane (`preview_start` with it as `url`). It works until the run ends.
   - Check that the pane is displayed (`tabs_context` says so). If it is hidden or not open, ask
     the user to show it: Cmd+Shift+B on a Mac, Ctrl+Shift+B on Windows.
   - If the pane cannot open the address, give the address to the user instead.
   - Every round prints a new address: open it in the same tab (`navigate` with that tab's id).

   Without those tools (a terminal, an IDE, a cloud session) leave the command as it is.

The result's first line names the branches compared (`head` → `base`). If the repository has rules
for a pull request's base branch and they name another one, tell the user, and run the next rounds
with `--base <branch>` added. Review rounds repeat until the user confirms or stops:

- **Changes requested / Review comments**: address every comment (each lists the file, line and
  code it refers to). Make the code changes, commit them if the branch was committed before, then
  briefly summarize what you changed per comment. Then open the next round yourself, without
  asking: run the same `gh-prv-local -C <folder> $ARGUMENTS` (plus any `--base` chosen above, and
  step 3 in the desktop app) again **in the background**, wait for it to finish, and handle its
  result by these same rules. Ask the user
  instead of opening the next round when a comment cannot be addressed without their decision, or
  when a round brings back a comment you already addressed.
- **Confirmed**: the user approved the changes and the review rounds end; nothing was pushed. Tell
  the user and go on with what they asked for. Confirm is not a request to push or to open a pull
  request: do that only when the user asks for it.
  - If the result says the branch was pushed and shows the pull request URL (`--publish`): report
    it. Do not push again.
- **Nothing to review** (in the output when the run ends, usually at the top): the folder is on the base branch, or
  its branch has nothing that is not on the base, so the page was empty. The output names other
  worktrees with commits to review. If it is clear which branch the user meant (the one you were
  working on), run the review again with `-C <that worktree>` (or with `--uncommitted` when it
  says the work is uncommitted changes in this folder); otherwise tell the user and ask.
- **Closed without a review**: the user closed the page and did not open it again (the run waits
  10 minutes for that); acknowledge and continue; do not change anything.
- **Not opened**: no page opened the review within 10 minutes; the rounds end. Tell the user; offer
  to run it again.
- **`gh-prv-local: command not found`**: the CLI is not installed. Point the user to the install
  steps: https://github.com/fornewid/github-preview-local#install

With `--format json` the outcome is the `event` field: `REQUEST_CHANGES`, `COMMENT`, `CONFIRM`
(`publish` set when it pushed), `CLOSED` or `NOT_OPENED`.
