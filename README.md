# gh-prv-local — local pull request preview

Preview your branch **exactly the way github.com's pull request "Files changed" page shows it**,
before you push. Review it with line comments, hand the review to an AI agent (Claude Code), run
local checks, and when you are happy press **Confirm** to end the review (with `--publish`,
gh-prv-local also pushes the branch and opens the pull request).

- **Same look and options as github.com** (the new *Files changed* experience, 2026), built on the
  same Primer React release github.com runs: sticky toolbar, *All commits* picker (*Changes since
  your last review*, commit ranges), resizable file tree with filters, *Viewed* files, settings
  (*Unified / Split*, *Whitespace changes*, *Minimize comments*, *Compact line height*), expandable
  context, word-level highlights, GitHub's syntax highlighting (`pl-*`), CODEOWNERS, image files
  (*2-up / Swipe / Onion Skin*), commits that open their own changes, the *Comments* panel, and
  light or dark following the system (an export also takes `?theme=dark_dimmed`,
  `light_high_contrast`, …). In a browser tab Cmd/Ctrl + F is the browser's find, as on
  github.com; the native window has its own, which also finds text in files not rendered yet.
- **Only what a local review needs**: no pull request description or *Merge status* panel; the
  title and the tabs stay in place on every tab.
- **Any window size and zoom**: from a phone-sized 320px window to 4K, the page changes layout at
  the same widths github.com does (file tree and side panels become dialogs, labels shorten,
  toolbar controls move into an overflow menu, …). The native window (`--window`) zooms with Cmd/Ctrl + `=` /
  `-` / `0` like a browser.
- **Kept in sync with github.com**: measuring tools capture the signed-in page and compare it with
  gh-prv-local pixel by pixel ([docs/design-sync.md](docs/design-sync.md)).
- **Same comparison as a pull request**: three-dot diff from the merge base of `origin/<base>`
  (fetched first), rename detection, `.gitattributes` `linguist-generated`, lock files
  collapsed, binary / submodule / mode changes, CRLF, *No newline at end of file*.
- **A browser tab, or a native window**: the page opens in a browser tab (like plannotator),
  served on 127.0.0.1 for that run only: every call needs the run's token (traded for the code in
  the address it opens) and must come from that page. The address works for the whole run: after a
  reload, in another tab or another browser. A closed tab does not end the run: the terminal says
  where to open the page again, with your comments kept, and the run ends as closed after 10
  minutes without a page (`GH_PRV_LOCAL_CLOSE_AFTER=<seconds>` sets another time; a page never
  opened within 10 minutes ends it too). With `--window` it opens in a native window
  instead (system WebView via Tauri), which talks to the CLI over IPC: nothing listens on a port.
- **Talks to `origin` only**: gh-prv-local fetches the base branch from `origin` (skip with `--no-fetch`),
  and with `--publish` looks up an open pull request on origin's GitHub host when you choose
  *Confirm* and pushes and opens the pull request when you press it. Nothing else leaves the machine: no other
  remote, no submodule hosts, no GitHub CLI telemetry or update checks, and images in pull request
  descriptions or commit messages are not loaded (they show as links, unlike github.com, which
  serves them through its image proxy). Local checks run your own commands, which may use the
  network like they would in a terminal. Two things ask github.com about this tool itself, never
  about your repository: `gh-prv-local update`, when you run it, downloads a release of this
  repository; and each review looks once, in the background, for a newer release (one request for
  the latest release's address; `GH_PRV_LOCAL_UPDATE_CHECK=0` turns it off).
- **Made for AI-assisted coding**: `gh-prv-local` blocks until you submit a review and prints it to stdout
  (Markdown or JSON) with file, line, code snippet and comment — Claude Code acts on it directly.

**Review with line comments; the review goes back to Claude Code.**

![Adding a line comment and submitting a review](docs/images/review.gif)

**Local checks, then *Confirm*.**

![Running the local checks from the Checks tab](docs/images/checks.gif)

**Split or unified, every theme, and the file tree.**

![Switching to split view in the dark theme and opening a file from the tree](docs/images/views.gif)

**Any window size, laid out the way github.com does.**

![Narrowing the window: the file tree becomes a dialog and labels shorten](docs/images/widths.gif)

## Why

On a busy GitHub (Enterprise) instance, pull request checks can take hours and every
"push → look at the diff on GitHub → fix → push again" round adds load and waiting. `gh-prv-local` lets you
do those rounds locally, in the same UI, and only push once the change is right.

## Install

macOS and Linux:

```bash
curl -fsSL https://raw.githubusercontent.com/fornewid/github-preview-local/main/scripts/install.sh | bash
```

This installs the latest [release](https://github.com/fornewid/github-preview-local/releases)'s
binary to `~/.local/bin/gh-prv-local` after checking its SHA-256 (`| bash -s -- v0.1.0` installs
that release). On Windows, download `gh-prv-local-windows-x64.exe` from the release and save it as
`gh-prv-local.exe` in a folder on your `PATH`.

To update, run `gh-prv-local update` (or `gh-prv-local update 0.2.0` for that release). It
replaces the binary where it is, once the download matches the release's SHA-256 and starts, and
updates the Claude Code plugin too when it is installed (restart Claude Code to use it). It uses
the GitHub CLI when it is signed in to github.com, else `curl`.

When a review opens and a newer release exists, a notice in the page's bottom right corner offers
it: *Update* does the same as `gh-prv-local update` while the review stays open (the next run
uses the new version), *What's new* opens the release, and closing the notice hides it for that
release. `GH_PRV_LOCAL_UPDATE_CHECK=0` turns the look for a newer release off.

Requirements: `git`. To open pull requests: the [GitHub CLI](https://cli.github.com)
(`gh auth login`, works with GitHub Enterprise Server hosts too). Linux needs the WebKitGTK runtime
(`libwebkit2gtk-4.1`); Windows uses WebView2 (preinstalled on Windows 10/11).

From source (Rust and Node.js 20+): `./scripts/install.sh --source` in a clone.

### Claude Code plugin

```text
/plugin marketplace add fornewid/github-preview-local
/plugin install gh-prv-local@github-preview-local
```

Then run `/gh-prv-local` (or just ask Claude to "preview the PR"). Claude runs it for the branch it
was working on (in its worktree, even if the session has moved on). A browser tab opens (in the
Claude desktop app: the app's Browser pane); when you submit,
Claude receives your review, addresses each comment and opens the next round itself (with the same
options). The rounds end when you press *Confirm* (an approval: Claude pushes or opens a pull
request only if you ask it to), close the tab without a review (and leave it closed for 10 minutes), or
Claude needs to ask you something. Tick
*Don't show this again* after a review so that finished rounds close their tabs.

## Usage

```bash
gh-prv-local                         # HEAD vs the remote default branch (fetches the base first), in a browser tab;
                                     # a branch started from another remote branch (release/…) is compared with that one (git 2.41+);
                                     # a detached HEAD at the tip of one branch is compared as that branch
gh-prv-local --base develop          # another base branch (origin/develop if it exists)
gh-prv-local --uncommitted           # include uncommitted + untracked changes (staging area untouched)
gh-prv-local --no-fetch              # do not fetch the base branch
gh-prv-local --browser=chrome        # in a given browser (or GH_PRV_LOCAL_BROWSER=chrome); none: only print the address
gh-prv-local --window                # in a native window instead (no server)
gh-prv-local --publish               # Confirm pushes the branch and opens the pull request itself
gh-prv-local --format json           # JSON review on stdout
gh-prv-local -C path/to/repo         # run in another repository (or worktree); run on the base branch, it says
                                     # there is nothing to review and names worktrees with commits to review

gh-prv-local export [--open] [-o f]  # self-contained HTML (UI + data), opens from disk — for SSH/remote
gh-prv-local checks [--json] [name]  # run local checks headless (exit 1 on failure)
gh-prv-local list-checks             # show configured / auto-detected checks
gh-prv-local reply <id> [text]       # answer a comment of a submitted review (text, or stdin): the next
                                     # review shows the answer in the comment's thread
gh-prv-local update [version]        # install the latest release (or that one) and update the plugin
```

Settings from the gear menu (*Unified / Split*, *Whitespace changes*, *Minimize comments* — `i`,
*Compact line height*) are remembered, like on GitHub. `t` focuses the file filter, `c` opens the
commits list, and Cmd/Ctrl+Shift+Enter opens *Submit review* (Cmd/Ctrl+Enter in its summary box
submits). Alt/Option + click on a file's arrow collapses or expands every file. The side
panel can be resized by dragging its edge. Cmd/Ctrl + `=` / `-` / `0` zoom the native window (the
level is remembered); in a browser tab (and an export) use the browser's zoom.

### Reviewing

- Hover a line and click **+** to comment. For several lines, drag from the first line's **+** to
  the last, or select them (drag over the line numbers, or click one and shift-click another) and
  click the last line's **+**. The comment button in a file header comments on the whole file. The comment box
  has GitHub's formatting toolbar, including *suggestions*; Cmd/Ctrl+Enter adds the comment (or
  saves an edit), like its button. A suggestion goes to the agent as what github.com's *Commit
  suggestion* would do: the review tells it to replace the commented lines with exactly the
  block's content.
- **Submit review** → *Comment*, *Request changes* or **Confirm** (replaces *Approve*).
  - *Comment / Request changes*: the review is printed to stdout and gh-prv-local ends (the window
    closes; a tab says it is done, or with *Don't show this again* ticked closes itself).
  - *Confirm*: the approval (with your summary) is printed the same way and the review rounds end;
    nothing is pushed, and it does not ask the agent for a pull request. With `--publish`, Confirm instead lets you edit the PR title /
    description (prefilled from the commit or `.github/pull_request_template.md`), optionally
    *draft*, then `gh-prv-local` pushes the reviewed commit and runs `gh pr create` (or reuses the
    open PR). Also available from the **Conversation** tab, which shows the local checks and whether
    the branch conflicts with the base branch.
- The comments of a submitted review stay on the branch as threads, like on a pull request: the
  next round shows them on their lines (they follow their code when it moves), and *Resolve
  conversation* folds one away. A thread whose code changed or is gone is **Outdated**: it leaves
  the diff and stays in the *Comments* panel, with the code it was made on. *Conversation* lists
  the reviews so far.
- The printed review names each comment by an id. The agent answers a comment with
  `gh-prv-local reply <id> "<what it did>"`; the next round shows the answer under the comment,
  as the author's reply.
- *All commits* → *Changes since your last review* shows only the commits added since you last
  submitted a review. A commit's title (in *Commits* or *Conversation*) shows just that commit.
- Cmd/Ctrl + F: the browser's find in a browser tab. The native window opens its own find bar:
  Enter / Shift+Enter (or Cmd/Ctrl + G) go through the matches, opening collapsed files on the
  way; Escape closes it.
- Pending comments, the threads of earlier reviews, *Viewed* state and the last review are saved in `.git/gh-prv-local/` (never committed).
  A pending comment is restored on its code, not on its line number: when the code changed before
  the review went out (a new commit, or `--uncommitted`), it follows its lines if they only moved,
  and is otherwise **Outdated** like a thread (in the *Comments* panel, and marked in the review).
- *Open in editor* (a file's menu) uses `GH_PRV_LOCAL_EDITOR` (a GUI editor command, such as
  `subl`: it opens without a terminal), else VS Code's `code`, else the system's text editor.

Example output:

````markdown
# Pull request preview: Changes requested

`fix/126-intrinsic-measurements` (872122b) → `main` (merge-base 61dfeb4) · 2 files · 1 comment

The reviewer requested changes. Address every comment below, then run `gh-prv-local` again (the same command line, plus any --base you chose) for the next review.

## Comments

Each comment has an id. Once you have dealt with one, answer it in a sentence or two (what you changed, or why not) with `gh-prv-local reply <id> "<answer>"` (run in the same folder): the next review shows the answer in the comment's thread.

### 1. `readmore-foundation/.../BasicReadMoreText.kt` line 27 (new side) · id `k3x9q2ab`
```diff
+import androidx.compose.runtime.mutableIntStateOf
```

Use `mutableIntStateOf` only if the value is always an Int.
````

### Local checks

Define checks in `.gh-prv-local.toml` at the repository root:

```toml
[[checks]]
name = "lint"
run = "./gradlew ktlintCheck"

[[checks]]
name = "test"
run = "npm test"
timeout = 600  # seconds
```

Without a config, gh-prv-local detects `package.json` scripts (lint, typecheck, check, test),
`./gradlew check`, Cargo, Go, Makefile `lint`/`test` targets and pre-commit. Commands run in the
repository root with `GH_PRV_LOCAL_BASE`, `GH_PRV_LOCAL_BASE_SHA`, `GH_PRV_LOCAL_HEAD`,
`GH_PRV_LOCAL_MERGE_BASE` and `GH_PRV_LOCAL_CHANGED_FILES` (newline-separated) in the environment.
Results appear in the **Checks** tab and on the **Conversation** tab.

## How it works

```
gh-prv-local (Rust CLI)                                     browser tab (HTTP, 127.0.0.1) or native window (--window)
 ├─ git: merge-base, diff --raw/--numstat/-U3 (and -w), cat-file   ◄── HTTP / Tauri IPC ──►  React UI
 ├─ merge-tree conflicts, CODEOWNERS of the base branch                      ├─ Primer React (github.com's release) + primitives
 ├─ checks runner (.gh-prv-local.toml / auto-detect)                         ├─ starry-night (GitHub grammars, pl-* classes)
 ├─ publish: git push + gh pr create                                         └─ GitHub's new Files changed layout (prv.css)
 └─ prints the review to stdout on exit
```

For a browser tab, the CLI serves the page and the window's calls over HTTP on 127.0.0.1 (port
19514, or a free one; `GH_PRV_LOCAL_PORT` picks it, e.g. to forward it over SSH with
`--browser=none`). The address printed on the terminal carries a code that is good until the run
ends: a page trades it for the run's token, so that address (the page's address bar shows it) can
be opened again (a reload, another tab, another browser), and nothing answers it after the run.
Pages of the same review share its comments and *Viewed* marks as they change. The page sends the
token with every call, and the server also checks the `Host`, `Origin` and `Sec-Fetch-Site`
headers. The browser itself is started with another address whose code works once: a named
browser or Linux's `xdg-open` show it on a command line, which other users of the machine may
read, so it is spent as soon as the page opens (on a Mac the default browser gets it through
AppleScript, on no command line).

The UI is a single HTML file (highlighter worker and WASM inlined) embedded in the binary;
`gh-prv-local export` writes the same file with the data embedded.

- `ui/` — React + TypeScript UI (`npm run dev` serves `public/dev-data.json` from `gh-prv-local export --data`)
- `src-tauri/` — Rust CLI / native window (`cargo build --release`)
- `plugin/` — Claude Code plugin (`/gh-prv-local` command and skill)
- `tools/reference/` — measure the signed-in github.com page with your local Chrome, compare gh-prv-local
  with it and run UI tests; see [docs/design-sync.md](docs/design-sync.md)

## Development

```bash
npm --prefix ui install && npm --prefix ui run build
cargo build --release --manifest-path src-tauri/Cargo.toml
# Opens the native window, reports what rendered (and that code draws in Chrome's font, not
# WebKit's SF Mono), exits.
GH_PRV_LOCAL_SELFTEST=1 src-tauri/target/release/gh-prv-local --no-fetch

# The native-only features, clicked through in the real window: a commit range, local checks
# (pass, fail, cancel) and Confirm with --publish (push + pull request, then pushing to that open
# pull request).
scripts/native-selftest.sh                            # offline: local remote, stand-in `gh`
scripts/native-selftest.sh --github you/scratch-repo  # real push and pull request (your login)

cd tools/reference && npm install
./test-repos.sh /tmp/prv-test                         # the scratch repositories the tests below use
node ui-test.mjs path/to/export.html                  # end-to-end checks of the review UI
node browser-test.mjs path/to/gh-prv-local scratch-repo   # the browser tab mode, its guards, submit and close
node docgifs.mjs path/to/export.html                  # the README animations (needs ffmpeg)
```

The page is compared with the signed-in github.com page using the tools in `tools/reference`;
see [docs/design-sync.md](docs/design-sync.md) and the measured values in
[docs/reference.md](docs/reference.md).

### Releasing

`scripts/release.sh X.Y.Z` sets the version of the CLI and of the Claude Code plugin, commits and
tags `vX.Y.Z`. Pushing `main` and the tag runs [the release workflow](.github/workflows/release.yml):
tests, then binaries for macOS (arm64, x64), Linux (x64, arm64) and Windows (x64), each with a
`.sha256`, published as the GitHub release.

## License

MIT. Uses Primer React, Primer primitives and Octicons (MIT) and starry-night (MIT; grammars under
their own licenses). Not affiliated with GitHub.
