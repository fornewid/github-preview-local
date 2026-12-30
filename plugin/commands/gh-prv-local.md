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
2. **Decide where the page shows.** In the Claude desktop app only the agent can open a page in
   the app's Browser pane. When this session has the built-in browser's tools
   (`mcp__Claude_Browser__*`; not a cloud session's `mcp__remote-devices__…` ones, whose browser
   is on another machine) and the arguments have no `--window` and no `--browser` other than
   `none`, add `--browser=none` to the command (once) and do step 4. Otherwise leave the command
   as it is and skip step 4.
3. **Run** `gh-prv-local -C <that folder> $ARGUMENTS` **in the background** (it waits for the
   user's review in a browser tab or window). Its stdout, when it ends, is the result.
   Run it as that one command (no `cd` or variables before it), the folder in single quotes.
4. **Open the page in the Browser pane** (only as decided in step 2), before waiting for the end:
   - Read the address from the background run's output: the line `gh-prv-local: reviewing in the
     browser at http://127.0.0.1:…`. It usually comes within a few seconds; read again if it is
     not there yet, and if the run has already ended, handle its output by the rules below.
   - Open that whole address in the Browser pane (`preview_start` with it as `url`). It works
     until the run ends. In later rounds, open the new address in the same tab (`navigate` with
     that tab's id), or in a new one when that tab is gone.
   - Only open the page. Do not click, type or run scripts in it: the review is the user's.
   - Check that the pane is displayed (`tabs_context` says so). If it is hidden or not open, ask
     the user to show it: Cmd+Shift+B on a Mac, Ctrl+Shift+B on Windows.
   - If the pane cannot open the address, give the address to the user instead.
5. **Wait** for the run to finish.

The result's first line names the branches compared (`head` → `base`). If the repository has rules
for a pull request's base branch and they name another one, tell the user, and run the next rounds
with `--base <branch>` added. Review rounds repeat until the user confirms or stops:

- **Changes requested / Review comments**: address every comment (each lists the file, line and
  code it refers to, and an id). A ```` ```suggestion ```` block in a comment is a suggested
  change: replace the commented lines with exactly the block's content (an empty block deletes
  them), and say why if you do not apply it as it is. Make the code changes, commit them if the branch was committed
  before, then answer each comment in a sentence or two (what you changed, or why not):
  `gh-prv-local -C <folder> reply <id> '<answer>'`, one command per comment. The next round shows
  the answer under the comment. Then
  briefly summarize what you changed per comment. Then open the next round yourself, without
  asking: run the same `gh-prv-local -C <folder> $ARGUMENTS` (plus any `--base` chosen above, and
  `--browser=none` when step 2 added it) again **in the background**, do step 4 again, wait for
  it to finish, and handle its result by these same rules. Ask the user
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
