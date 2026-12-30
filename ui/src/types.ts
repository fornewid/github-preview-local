// Shared data model between the Rust core (serde, camelCase) and the UI.

export type FileStatus = 'added' | 'deleted' | 'modified' | 'renamed' | 'copied' | 'typechange'

export interface RefInfo {
  /** Ref as passed to git, e.g. `origin/main` or `HEAD`. */
  ref: string
  /** Display name, e.g. `main` or `fix/126-intrinsic-measurements`. */
  name: string
  sha: string
}

export interface Commit {
  sha: string
  short: string
  author: string
  /** ISO-8601 author date */
  date: string
  /** ISO-8601 committer date (GitHub lists and groups commits by it). */
  committerDate: string
  /** Names from Co-authored-by trailers, one per email address. */
  coAuthors: string[]
  subject: string
  body: string
}

export interface FileDiff {
  path: string
  oldPath?: string | null
  status: FileStatus
  additions: number
  deletions: number
  binary: boolean
  generated: boolean
  submodule: boolean
  oldMode?: string | null
  newMode?: string | null
  /** Blob ids (empty for the working tree side). */
  oldSha?: string | null
  newSha?: string | null
  /** Hunks (from the first `@@`) of `git diff`. */
  patch: string
  /** Same, computed with `--ignore-all-space`. */
  patchW: string
  additionsW: number
  deletionsW: number
  /** True when the patch was not loaded because it is too large. */
  tooLarge: boolean
  /** Blob sizes in bytes of a binary file. */
  oldSize?: number | null
  newSize?: number | null
}

export interface ExistingPr {
  number: number
  url: string
  state: string
}

export interface Snapshot {
  repo: {
    name: string
    owner?: string | null
    root: string
    host?: string | null
  }
  base: RefInfo
  head: RefInfo
  mergeBase: string
  /** Commit range currently shown (all commits when both are null). */
  range: { from?: string | null; to?: string | null }
  author: string
  title: string
  body: string
  commits: Commit[]
  files: FileDiff[]
  /** `committed` = merge-base...HEAD, `worktree` = merge-base vs working tree */
  mode: 'committed' | 'worktree'
  dirty: boolean
  warnings: string[]
  editorconfig?: string | null
  /** CODEOWNERS of the base branch: [path, contents]. */
  codeowners?: [string, string] | null
  /** Paths that conflict when merging into the base branch; null when unknown. */
  conflicts?: string[] | null
  existingPr?: ExistingPr | null
  /** Confirm pushes the branch and opens the pull request (`--publish`); otherwise it only approves. */
  publish?: boolean
  /** The base was not given (--base) but taken as the branch head was started from. */
  guessedBase?: boolean
  /** Head is the checked-out branch: the only one Confirm can push (`--publish`). */
  checkedOut?: boolean
  /** No commits and no changes against base: why, and other worktrees with something to review. */
  nothing?: NothingToReview | null
}

/** A release newer than the running gh-prv-local. */
export interface UpdateInfo {
  current: string
  latest: string
}

export interface NothingToReview {
  /** Head is the base branch itself. */
  onBase: boolean
  /** There are uncommitted changes, not part of this review (no --uncommitted). */
  uncommitted: boolean
  worktrees: Array<{ path: string; branch: string; ahead: number }>
}

export type Side = 'LEFT' | 'RIGHT'

export interface ReviewComment {
  id: string
  path: string
  side: Side
  /** End line (inclusive) on `side`. */
  line: number
  /** Start line for multi-line comments. */
  startLine?: number | null
  body: string
  createdAt: string
  /** Lines the comment refers to, prefixed with ` `, `+` or `-`. */
  snippet: string[]
  /** Commit the comment was made against (HEAD, or the last commit of a range). */
  commit: string
  /** Commit range the comment was made in (`from..to`); empty for "all changes". */
  view?: string | null
  /** The lines before and after the commented ones then: tells the same code apart once it moved. */
  context?: [string[], string[]] | null
  /** In a review's result: the code changed after the comment was written (it was still pending). */
  outdated?: boolean
}

/** A comment of a submitted review: it stays on the branch as a thread, like on a pull request. */
export interface ReviewThread extends ReviewComment {
  /** The review it went out with: 1 for the branch's first review. */
  round: number
  submittedAt: string
  event: ReviewEvent
  resolved?: boolean
  /** The agent's answer (`gh-prv-local reply <id>`), shown under the comment; `at` in ms. */
  reply?: { body: string; at: number } | null
}

export interface PersistedState {
  /** path -> key (oldSha:newSha) at the time it was marked viewed */
  viewed: Record<string, string>
  drafts: ReviewComment[]
  /** Comments of the reviews submitted so far. */
  threads?: ReviewThread[]
  prTitle?: string | null
  prBody?: string | null
  /** Head commit of the last submitted review ("Changes since your last review"). */
  lastReview?: { head: string; at: string } | null
}

export type ReviewEvent = 'COMMENT' | 'REQUEST_CHANGES' | 'CONFIRM'

export interface ReviewResult {
  event: ReviewEvent
  body: string
  comments: ReviewComment[]
  base: RefInfo
  head: RefInfo
  mergeBase: string
  publish?: { url: string; created: boolean; draft: boolean } | null
}

export type CheckStatus = 'idle' | 'queued' | 'running' | 'success' | 'failure' | 'cancelled'

export interface CheckDef {
  name: string
  run: string
  source: string
  timeout?: number | null
}

export interface CheckState extends CheckDef {
  status: CheckStatus
  exitCode?: number | null
  startedAt?: string | null
  finishedAt?: string | null
  output: string
}

export interface PublishRequest {
  title: string
  body: string
  draft: boolean
}

export interface PublishResult {
  url: string
  created: boolean
  draft: boolean
  log: string
}
