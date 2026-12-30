import { create } from 'zustand'
import type { GapState } from './diff/model'
import { highlightFile, type HlLines } from './diff/highlight'
import { connected, type SnapshotQuery, type Transport } from './transport'
import type {
  CheckState,
  CheckStatus,
  ExistingPr,
  FileDiff,
  PersistedState,
  ReviewComment,
  ReviewEvent,
  ReviewResult,
  ReviewThread,
  Side,
  Snapshot,
} from './types'
import { formatReview } from './output'
import { contentKey, isViewed, sidePath, viewedKey, type ContentSide } from './diff/util'
import { MEDIA, mediaMatches } from './media'
import { contextOf, place } from './diff/anchor'
import { parseHunks, splitLines } from './diff/parse'

export type DiffView = 'split' | 'unified'
export type Tab = 'conversation' | 'commits' | 'checks' | 'files'
export type Panel = 'comments'

export interface Settings {
  diffView: DiffView
  /** Effective "hide whitespace" (persisted only for "Always hide"). */
  hideWhitespace: boolean
  /** "Hide for this diff only": not saved, applies to this preview. */
  hideWhitespaceDiffOnly?: boolean
  /** "Compact line height" (20px rows instead of 24px). */
  compact: boolean
  minimizeComments: boolean
  treeVisible: boolean
  /** Native window zoom (browsers keep their own). */
  zoom: number
  /** A browser tab closes itself once its review is submitted ("Don't show this again"). */
  closeTab: boolean
}

export interface CommentTarget {
  path: string
  side: Side
  line: number
  startLine?: number | null
}

export interface Selection {
  path: string
  side: Side
  start: number
  end: number
}

interface FileUI {
  collapsed?: boolean
  /** "Load diff" was pressed (a large or generated file). */
  load?: boolean
  /** Expanded context, per whitespace mode (hunks differ between the two). */
  gaps?: Record<number, GapState>
  gapsW?: Record<number, GapState>
}

const SETTINGS_KEY = 'prv:settings'
const MAX_CHECK_OUTPUT = 200_000

/** The settings as saved (never "Hide for this diff only", nor the URL's overrides). */
function savedSettings(): Partial<Settings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') ?? {}
  } catch {
    return {}
  }
}

function loadSettings(): Settings {
  const fromUrl = new URLSearchParams(location.search)
  const s: Settings = {
    diffView: 'split',
    hideWhitespace: false,
    compact: true,
    minimizeComments: false,
    treeVisible: true,
    zoom: 1,
    closeTab: false,
    ...savedSettings(),
  }
  const diff = fromUrl.get('diff')
  if (diff === 'split' || diff === 'unified') s.diffView = diff
  const w = fromUrl.get('w')
  if (w === '1' || w === '0') s.hideWhitespace = w === '1'
  return s
}

/**
 * Confirm approves the full branch, not a commit range. With `--publish` it also pushes and opens the
 * pull request, which needs gh-prv-local running (not an export).
 */
export function canConfirm(s: Pick<Store, 'transport' | 'range' | 'snapshot'>) {
  return !confirmBlocked(s)
}

/** Why Confirm cannot be chosen, said next to it (null when it can). */
export function confirmBlocked(s: Pick<Store, 'transport' | 'range' | 'snapshot'>) {
  if (s.range.from) return 'Switch back to all commits to confirm.'
  if (s.snapshot?.publish && !connected(s.transport)) return 'Needs `gh-prv-local` running (not an export).'
  const head = s.snapshot?.head
  if (s.snapshot?.publish && head && !s.snapshot.checkedOut)
    return head.sha.startsWith(head.name)
      ? 'HEAD is not on a branch: check out a branch to push it.'
      : `Check out ${head.name} to push it.`
  return null
}

/** The pull request already open for this branch: as looked up for Confirm, else from the snapshot. */
export function useOpenPr() {
  return useStore((st) => st.existingPr?.pr ?? st.snapshot?.existingPr ?? null)
}

/**
 * The side panel on the Files page: `visible` to the user (a docked panel hidden by a window too
 * narrow for it counts as closed: github.com then offers "Open …") and `docked` beside the page now.
 * `wide`: the window is wide enough to dock it (MEDIA.dockedPanel).
 */
export function panelLayout(s: Pick<Store, 'panel' | 'panelDialog' | 'tab'>, wide: boolean) {
  const open = !!s.panel && s.tab === 'files'
  return { visible: open && (s.panelDialog || wide), docked: open && !s.panelDialog && wide }
}

/** A comment of a submitted review (as opposed to a pending one). */
export const isThread = (c: ReviewComment): c is ReviewThread => 'round' in c

/** Comments still asking for something: the pending ones and the unresolved threads. */
export const openComments = (s: Pick<Store, 'drafts' | 'threads'>) => s.drafts.length + s.threads.filter((t) => !t.resolved).length

/**
 * The comments shown on the diff in `view`: made in that view (all changes, or the commit range),
 * threads before pending ones, and only those whose code is still there (the comments panel has
 * the outdated ones). One not judged yet (its file's text is on its way) waits.
 */
export const shownComments = (s: Pick<Store, 'drafts' | 'threads' | 'outdated'>, path: string, view: string) =>
  [...s.threads, ...s.drafts].filter((c) => c.path === path && (c.view ?? '') === view && s.outdated[c.id] === false)

/** `from..to` for a commit range, '' for all changes. */
export function viewKey(range: SnapshotQuery) {
  return range.from ? `${range.from.slice(0, 7)}..${(range.to ?? range.from).slice(0, 7)}` : ''
}

export interface Store {
  transport: Transport | null
  snapshot: Snapshot | null
  loading: boolean
  error: string | null
  settings: Settings
  tab: Tab
  panel: Panel | null
  /**
   * The panel was opened in a window too narrow to dock it (under 1012px), so it is a dialog until
   * closed, whatever the width later. A docked panel instead hides while the window is narrow.
   */
  panelDialog: boolean
  /** The file tree dialog (narrow windows, where the tree is not beside the diffs). */
  treeDialog: boolean
  /** The commit picker ("Select commits to view") is open. */
  commitsOpen: boolean
  /** "Finish your review" overlay is open. */
  reviewOpen: boolean
  /** Review being written; kept while the overlay is closed. */
  reviewDraft: { body: string; event: ReviewEvent; draft: boolean; error: string | null }
  lastReview: PersistedState['lastReview']
  range: SnapshotQuery
  filter: { exts: string[] | null; showViewed: boolean; text: string }
  fileUI: Record<string, FileUI>
  viewed: Record<string, string>
  drafts: ReviewComment[]
  /** Comments of the reviews submitted before, kept on the branch as threads. */
  threads: ReviewThread[]
  /**
   * Per comment (pending or thread): its code changed or is gone, so it is not shown on a line.
   * Absent until judged: in the comment's own view, once its file's text is there.
   */
  outdated: Record<string, boolean>
  /** Content keys whose load is over (with text or without). */
  settled: Record<string, true>
  composing: CommentTarget | null
  selection: Selection | null
  prTitle: string
  prBody: string
  contents: Record<string, string | null>
  hl: Record<string, HlLines | null>
  /** Incremented on reload so late content responses are ignored. */
  generation: number
  checks: CheckState[]
  checksError: string | null
  existingPr: { loading: boolean; pr: ExistingPr | null; error: string | null } | null
  submitted: { result: ReviewResult; markdown: string } | null
  busy: string | null

  init(t: Transport): Promise<void>
  /** Loads another commit range; true once its snapshot is the one shown (not stale, no error). */
  reload(q?: SnapshotQuery): Promise<boolean>
  setTab(t: Tab): void
  /**
   * Files changed for just this commit (github.com's /pull/N/changes/<sha>). Like github.com, the
   * current tab stays (with the top progress bar) until the commit's changes are loaded.
   */
  openCommit(sha: string): void
  applySettings(s: Partial<Settings>): void
  setPanel(p: Panel | null): void
  setTreeDialog(open: boolean): void
  /** Opens the review overlay (optionally preselecting an event) or closes it with `null`. */
  openReview(e: ReviewEvent | null | undefined): void
  setReviewDraft(d: Partial<Store['reviewDraft']>): void
  setFilter(f: Partial<Store['filter']>): void
  toggleCollapsed(path: string, value?: boolean): void
  /** Collapses or expands every file of the diff (Alt/Option + click on a file's arrow). */
  collapseAll(collapsed: boolean): void
  setCommitsOpen(open: boolean): void
  loadDiff(path: string): void
  setGaps(path: string, gaps: Record<number, GapState> | undefined, whitespace: boolean): void
  toggleViewed(f: FileDiff): void
  ensureContents(f: FileDiff): void
  select(sel: Selection | null): void
  compose(t: CommentTarget | null): void
  addComment(c: Omit<ReviewComment, 'id' | 'createdAt' | 'commit' | 'view'>): void
  updateComment(id: string, body: string): void
  deleteComment(id: string): void
  resolveThread(id: string, resolved: boolean): void
  /**
   * Places the comments of the current view in the code as it is now (see `outdated`). A comment
   * that moved is saved, unless another page of the review is saving too (`foreign`): two pages
   * with different code would save in turns.
   */
  judge(): void
  setPr(title: string | null, body: string | null): void
  runCheck(name: string): Promise<CheckStatus>
  runAllChecks(): Promise<void>
  cancelCheck(name: string): Promise<void>
  findPr(): Promise<void>
  submit(event: ReviewEvent, body: string, publish?: { draft: boolean }): Promise<void>
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
const checkWaiters = new Map<string, (s: CheckStatus) => void>()

const EMPTY_REVIEW: Store['reviewDraft'] = { body: '', event: 'COMMENT', draft: false, error: null }

const finished = (s: CheckStatus | undefined): s is 'success' | 'failure' | 'cancelled' =>
  s === 'success' || s === 'failure' || s === 'cancelled'

function stateOf(s: Store): PersistedState {
  return { viewed: s.viewed, drafts: s.drafts, threads: s.threads, prTitle: s.prTitle, prBody: s.prBody, lastReview: s.lastReview }
}

/** Loads asked for (commit ranges): only the newest one's answer is used. */
let reloads = 0
/** Tab changes so far: a commit opened from a tab moves to Files changed only if none came since. */
let tabMoves = 0
/**
 * Another page of this review saved a state since this one loaded: its code may be newer or older
 * than this page's, so from then on this page places comments for itself and saves no placement.
 */
let foreign = false
/** A review is going out (until it failed). */
let submitting = false
/** Saves go one after another, so an older one never lands after a newer one. */
let saving: Promise<unknown> = Promise.resolve()
/** Saves immediately (comments, viewed) or debounced (typing in title/description). */
function persist(get: () => Store, delay = 0) {
  clearTimeout(saveTimer)
  const save = () => {
    saving = saving.then(() => {
      const s = get()
      // The review going out saves its own state: nothing older may land after it.
      if (submitting) return undefined
      return s.transport && s.snapshot ? s.transport.saveState(s.snapshot, stateOf(s)).catch(() => {}) : undefined
    })
  }
  if (delay) saveTimer = setTimeout(save, delay)
  else save()
}

export const useStore = create<Store>((set, get) => ({
  transport: null,
  snapshot: null,
  loading: true,
  error: null,
  settings: loadSettings(),
  tab: 'files',
  panel: null,
  panelDialog: false,
  treeDialog: false,
  commitsOpen: false,
  reviewOpen: false,
  reviewDraft: EMPTY_REVIEW,
  lastReview: null,
  range: {},
  filter: { exts: null, showViewed: true, text: '' },
  fileUI: {},
  viewed: {},
  drafts: [],
  threads: [],
  outdated: {},
  settled: {},
  composing: null,
  selection: null,
  prTitle: '',
  prBody: '',
  contents: {},
  hl: {},
  generation: 0,
  checks: [],
  checksError: null,
  existingPr: null,
  submitted: null,
  busy: null,

  async init(t) {
    set({ transport: t, loading: true })
    try {
      // Another tab of the same review loading meanwhile replaces this load once: ask again.
      const snapshot = await t.getSnapshot().catch((e) => (/^(Error: )?superseded/.test(String(e)) ? t.getSnapshot() : Promise.reject(e)))
      const st = await t.loadState(snapshot)
      set({
        snapshot,
        loading: false,
        viewed: st.viewed ?? {},
        drafts: st.drafts ?? [],
        threads: st.threads ?? [],
        prTitle: st.prTitle || snapshot.title,
        prBody: st.prBody ?? snapshot.body,
        lastReview: st.lastReview ?? null,
      })
    } catch (e) {
      set({ error: String(e), loading: false })
      return
    }
    get().judge()
    if (!connected(t)) return
    // Taken over as it is (not saved again): every page of the review then saves the same state.
    t.onState?.((st) => {
      if (get().submitted) return
      set((s) => ({
        viewed: st.viewed ?? {},
        drafts: st.drafts ?? [],
        threads: st.threads ?? [],
        prTitle: st.prTitle || s.prTitle,
        prBody: st.prBody ?? s.prBody,
        lastReview: st.lastReview ?? null,
      }))
      foreign = true
      get().judge()
    })
    t.onGone?.(() => {
      if (!get().submitted) set({ error: 'gh-prv-local is no longer running, so this page cannot do anything. Close it and run gh-prv-local again.' })
    })
    // A broken .gh-prv-local.toml only affects the Checks tab.
    try {
      const defs = await t.listChecks()
      // A reloaded browser tab: checks may have run, or still run, without it.
      const runs = new Map(await t.checkRuns().catch(() => []))
      set({
        checks: defs.map((d) => {
          const run = runs.get(d.name)
          return run ? { ...d, status: run.status, exitCode: run.exitCode, output: run.output } : { ...d, status: 'idle', output: '' }
        }),
      })
    } catch (e) {
      set({ checksError: String(e) })
    }
    t.onCheckEvent((e) => {
      set((s) => ({
        checks: s.checks.map((c) => {
          if (c.name !== e.name) return c
          // `output`: the whole output so far (a tab catching up), in place of what it had.
          let output = e.output ?? (e.status === 'running' ? '' : c.output)
          if (e.chunk) {
            output += e.chunk
            if (output.length > MAX_CHECK_OUTPUT) output = '…\n' + output.slice(-MAX_CHECK_OUTPUT)
          }
          return {
            ...c,
            status: e.status ?? c.status,
            exitCode: e.exitCode ?? c.exitCode,
            output,
            startedAt: e.status === 'running' && e.output == null ? new Date().toISOString() : c.startedAt,
            finishedAt: finished(e.status) && e.output == null ? new Date().toISOString() : c.finishedAt,
          }
        }),
      }))
      if (finished(e.status)) {
        checkWaiters.get(e.name)?.(e.status)
        checkWaiters.delete(e.name)
      }
    })
  },

  async reload(q) {
    const t = get().transport
    if (!t) return false
    const range = q ?? get().range
    const id = ++reloads
    set({ loading: true, composing: null, selection: null })
    try {
      const snapshot = await t.getSnapshot(range)
      // A newer load was asked for meanwhile: this one is stale.
      if (id !== reloads) return false
      // Invalidate contents only once the new snapshot is current on both sides.
      // The comments of this view are placed again, in the code as it is now.
      const view = viewKey(range)
      const known = (s: Store) => Object.fromEntries([...s.threads, ...s.drafts].filter((c) => (c.view ?? '') !== view && c.id in s.outdated).map((c) => [c.id, s.outdated[c.id]]))
      set((s) => ({ snapshot, range, loading: false, generation: s.generation + 1, contents: {}, settled: {}, hl: {}, fileUI: {}, outdated: known(s) }))
      get().judge()
      return true
    } catch (e) {
      if (id === reloads) set({ error: String(e), loading: false })
      return false
    }
  },

  setTab: (tab) => {
    tabMoves++
    // A dialog panel belongs to the Files page it was opened on.
    set((s) => (tab !== 'files' && s.panelDialog ? { tab, panel: null, panelDialog: false } : { tab }))
    window.scrollTo({ top: 0 })
  },
  openCommit: (sha) => {
    const moves = tabMoves
    void get()
      .reload({ from: sha, to: sha })
      // Going to another tab meanwhile cancels the move (the range still changes).
      .then((shown) => shown && tabMoves === moves && get().setTab('files'))
  },

  applySettings(s) {
    const settings = { ...get().settings, ...s }
    // "Hide for this diff only" is never saved: the saved choice stays.
    const saved = {
      ...settings,
      hideWhitespace: settings.hideWhitespaceDiffOnly ? !!savedSettings().hideWhitespace : settings.hideWhitespace,
    }
    delete saved.hideWhitespaceDiffOnly
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(saved))
    set({ settings })
  },

  setPanel: (panel) =>
    set((s) => {
      const wide = mediaMatches(MEDIA.dockedPanel)
      // Decided when a panel opens; switching between visible panels keeps it.
      return { panel, panelDialog: !panel ? false : panelLayout(s, wide).visible ? s.panelDialog : !wide }
    }),
  setTreeDialog: (treeDialog) => set({ treeDialog }),
  openReview: (e) => {
    if (e === null) {
      // Never close while pushing: the result (or error) must stay visible.
      if (!get().busy) set({ reviewOpen: false })
      return
    }
    if (get().tab !== 'files') get().setTab('files')
    // A kept draft may still say CONFIRM after switching to a commit range.
    const wanted = e ?? get().reviewDraft.event
    const event = wanted === 'CONFIRM' && !canConfirm(get()) ? 'COMMENT' : wanted
    set((s) => ({ reviewOpen: true, reviewDraft: { ...s.reviewDraft, event } }))
    if (event === 'CONFIRM' && get().snapshot?.publish) void get().findPr()
  },
  setReviewDraft: (d) => set((s) => ({ reviewDraft: { ...s.reviewDraft, ...d } })),

  setFilter: (f) => set((s) => ({ filter: { ...s.filter, ...f } })),

  toggleCollapsed: (path, value) =>
    set((s) => ({
      fileUI: { ...s.fileUI, [path]: { ...s.fileUI[path], collapsed: value ?? !s.fileUI[path]?.collapsed } },
    })),

  collapseAll: (collapsed) =>
    set((s) => ({ fileUI: Object.fromEntries((s.snapshot?.files ?? []).map((f) => [f.path, { ...s.fileUI[f.path], collapsed }])) })),
  setCommitsOpen: (commitsOpen) => set({ commitsOpen }),

  loadDiff: (path) => set((s) => ({ fileUI: { ...s.fileUI, [path]: { ...s.fileUI[path], load: true } } })),

  setGaps: (path, gaps, whitespace) =>
    set((s) => ({ fileUI: { ...s.fileUI, [path]: { ...s.fileUI[path], [whitespace ? 'gapsW' : 'gaps']: gaps } } })),

  toggleViewed(f) {
    const viewed = { ...get().viewed }
    const on = !isViewed(viewed, f)
    if (on) viewed[f.path] = viewedKey(f)
    else delete viewed[f.path]
    set({ viewed })
    get().toggleCollapsed(f.path, on)
    persist(get)
  },

  ensureContents(f) {
    const { transport, snapshot, contents, generation, loading } = get()
    if (!transport || !snapshot || loading || f.binary || f.submodule) return
    const sides: ContentSide[] = []
    if (f.status !== 'added') sides.push('old')
    if (f.status !== 'deleted') sides.push('new')
    for (const side of sides) {
      const key = contentKey(f, side)
      if (key in contents) continue
      set((s) => ({ contents: { ...s.contents, [key]: null } }))
      transport
        .getContents(f, side)
        .then((text) => {
          if (get().generation !== generation) return
          set((s) => ({ contents: { ...s.contents, [key]: text }, settled: { ...s.settled, [key]: true } }))
          get().judge()
          if (text != null)
            void highlightFile(text, sidePath(f, side)).then((lines) => {
              if (get().generation === generation) set((s) => ({ hl: { ...s.hl, [key]: lines } }))
            })
        })
        .catch(() => {
          // Contents stay null: no expansion / highlighting for this file.
          if (get().generation !== generation) return
          set((s) => ({ settled: { ...s.settled, [key]: true } }))
          get().judge()
        })
    }
  },

  select: (selection) => set({ selection }),
  compose: (composing) => set({ composing }),

  addComment(c) {
    const { snapshot, range, contents } = get()
    const file = snapshot!.files.find((f) => f.path === c.path)
    const text = file && c.line > 0 ? contents[contentKey(file, c.side === 'LEFT' ? 'old' : 'new')] : null
    const comment: ReviewComment = {
      ...c,
      id: Math.random().toString(36).slice(2, 10),
      createdAt: new Date().toISOString(),
      commit: range.to ?? snapshot!.head.sha,
      view: viewKey(range),
      context: text != null ? contextOf(splitLines(text), c.startLine ?? c.line, c.line) : null,
    }
    set((s) => ({ drafts: [...s.drafts, comment], outdated: { ...s.outdated, [comment.id]: false }, composing: null, selection: null }))
    persist(get)
  },

  resolveThread(id, resolved) {
    set((s) => ({ threads: s.threads.map((t) => (t.id === id ? { ...t, resolved } : t)) }))
    persist(get)
  },

  judge() {
    const s = get()
    const snap = s.snapshot
    if (!snap || s.loading) return
    const view = viewKey(s.range)
    const outdated = { ...s.outdated }
    const wanted: FileDiff[] = []
    const texts = new Map<string, string[] | null>()
    let moved = false
    const one = <T extends ReviewComment>(c: T): T => {
      const v = c.view ?? ''
      // Made in a commit range that is no longer on the branch (rebased away).
      if (v && !v.split('..').every((p) => snap.commits.some((k) => k.sha.startsWith(p)))) {
        outdated[c.id] = true
        return c
      }
      // Judged against the code it was made on: all changes, or its own commit range.
      if (v !== view) return c
      const f = snap.files.find((x) => x.path === c.path)
      const side: ContentSide = c.side === 'LEFT' ? 'old' : 'new'
      if (!f || (c.line > 0 && (f.binary || f.submodule || f.status === (side === 'old' ? 'added' : 'deleted')))) {
        outdated[c.id] = true
        return c
      }
      if (c.line === 0) {
        outdated[c.id] = false
        return c
      }
      const key = contentKey(f, side)
      if (!s.settled[key]) {
        wanted.push(f)
        return c
      }
      if (!texts.has(key)) texts.set(key, s.contents[key] != null ? splitLines(s.contents[key]!) : null)
      const lines = texts.get(key)!
      const at = place(c, lines, lines ? [] : parseHunks(f.patch))
      outdated[c.id] = at === 'outdated'
      if (typeof at === 'string' || !lines) return c
      // Kept with the comment: where its code is now, and what is around it there.
      const context = contextOf(lines, at.startLine ?? at.line, at.line)
      // A pending comment is on the code of the commit shown now (the review names it).
      const commit = isThread(c) ? c.commit : (s.range.to ?? snap.head.sha)
      if (at.line === c.line && commit === c.commit && JSON.stringify(context) === JSON.stringify(c.context ?? null)) return c
      moved = true
      return { ...c, line: at.line, startLine: at.startLine, context, commit }
    }
    const threads = s.threads.map(one)
    const drafts = s.drafts.map(one)
    const changed = Object.keys(outdated).some((id) => outdated[id] !== s.outdated[id])
    if (moved) set({ threads, drafts, outdated })
    else if (changed) set({ outdated })
    if (moved && !foreign) persist(get)
    for (const f of wanted) get().ensureContents(f)
  },

  updateComment(id, body) {
    // The review is going out with the comments as they were.
    if (get().busy) return
    set((s) => ({ drafts: s.drafts.map((d) => (d.id === id ? { ...d, body } : d)) }))
    persist(get)
  },

  deleteComment(id) {
    if (get().busy) return
    set((s) => ({ drafts: s.drafts.filter((d) => d.id !== id) }))
    persist(get)
  },

  setPr(title, body) {
    set((s) => ({ prTitle: title ?? s.prTitle, prBody: body ?? s.prBody }))
    persist(get, 300)
  },

  async runCheck(name) {
    const t = get().transport
    if (!t) return 'idle'
    set((s) => ({ checks: s.checks.map((c) => (c.name === name ? { ...c, status: 'queued', output: '' } : c)) }))
    const done = new Promise<CheckStatus>((resolve) => checkWaiters.set(name, resolve))
    try {
      await t.runCheck(name)
    } catch (e) {
      checkWaiters.delete(name)
      set((s) => ({
        checks: s.checks.map((c) => (c.name === name ? { ...c, status: 'failure', output: String(e) } : c)),
      }))
      return 'failure'
    }
    return done
  },

  async runAllChecks() {
    // One at a time: tools often share caches/locks (target/, .gradle) or modify files.
    for (const c of get().checks) {
      if ((await get().runCheck(c.name)) === 'cancelled') break
    }
  },

  async cancelCheck(name) {
    await get().transport?.cancelCheck(name)
  },

  async findPr() {
    const t = get().transport
    const cur = get().existingPr
    if (!t || !connected(t) || cur?.loading || (cur && !cur.error)) return
    set({ existingPr: { loading: true, pr: null, error: null } })
    try {
      set({ existingPr: { loading: false, pr: await t.findPr(), error: null } })
    } catch (e) {
      set({ existingPr: { loading: false, pr: null, error: String(e) } })
    }
  },

  async submit(event, body, publish) {
    const { transport, snapshot, drafts, prTitle, prBody } = get()
    if (!transport || !snapshot) return
    const at = new Date().toISOString()
    if (event === 'CONFIRM' && !canConfirm(get())) throw new Error('Confirm needs all commits selected (and, to push, gh-prv-local running).')
    let pub: ReviewResult['publish'] = null
    if (event === 'CONFIRM' && publish && snapshot.publish) {
      set({ busy: 'Pushing branch and opening pull request…' })
      try {
        const r = await transport.publish({ title: prTitle, body: prBody, draft: publish.draft })
        pub = { url: r.url, created: r.created, draft: r.draft }
      } catch (e) {
        set({ busy: null })
        throw e
      }
    }
    const result: ReviewResult = {
      event,
      body,
      // A pending comment whose code changed before the review went out says so.
      comments: drafts.map((d) => (get().outdated[d.id] ? { ...d, outdated: true } : d)),
      base: snapshot.base,
      head: snapshot.head,
      mergeBase: snapshot.mergeBase,
      publish: pub,
    }
    const markdown = formatReview(result, snapshot, connected(transport))
    clearTimeout(saveTimer)
    // The comments stay on the branch as threads of this review (beside the threads as they are now: a push took a while).
    const round = get().threads.reduce((n, t) => Math.max(n, t.round), 0) + 1
    const threads: ReviewThread[] = [...get().threads, ...drafts.map((d) => ({ ...d, round, submittedAt: at, event }))]
    // A comment written while the push ran is not part of this review: it stays pending.
    const rest = () => get().drafts.filter((d) => !drafts.some((x) => x.id === d.id))
    submitting = true
    const lastReview = { head: snapshot.head.sha, at }
    // Persist the comments as threads (no longer pending) *before* gh-prv-local exits (it clears
    // the pending ones too), after any save still on its way; a failed save never loses the review.
    saving = saving.then(() => transport.saveState(snapshot, { ...stateOf(get()), drafts: rest(), threads, lastReview }).catch(() => {}))
    await saving
    try {
      await transport.submit(result, markdown)
    } catch (e) {
      // Not submitted after all: the comments stay pending.
      submitting = false
      set({ busy: null })
      persist(get)
      throw e
    }
    // The review popup closes (on github.com the page moves on), leaving the "submitted" dialog.
    set({ busy: null, submitted: { result, markdown }, drafts: rest(), threads, lastReview, reviewDraft: EMPTY_REVIEW, reviewOpen: false })
    // An export goes on after its review (the page stays); a connected run has ended.
    if (!connected(transport)) submitting = false
  },
}))

// Exposed for automated UI tests (tools/reference) and debugging.
;(window as unknown as { __prv: typeof useStore }).__prv = Object.assign(useStore, { place, contextOf })
