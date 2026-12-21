import { Component, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Button, Checkbox, Flash, FormControl, PageLayout, ThemeProvider } from '@primer/react'
import { useShallow } from 'zustand/react/shallow'
import { panelLayout, useStore } from './store'
import { AppHeader, PullHeader } from './components/PageHeader'
import { ChangesToolbar, useShortcuts } from './components/changes/Toolbar'
import { FileTreeDialog, FileTreePane } from './components/changes/FileTreePane'
import { DiffList } from './components/changes/DiffEntry'
import { FindBar } from './components/changes/FindBar'
import { SidePanel } from './components/changes/SidePanel'
import { ChecksTab, CommitsTab, ConversationTab } from './components/Tabs'
import { copyText } from './components/common'
import { UpdateNotice } from './components/UpdateNotice'
import { extLabel, isViewed } from './diff/util'
import { nextZoom, useMediaQuery, useTreeBeside } from './layout'
import { MEDIA } from './media'

/** Keeps a rendering error in one part of the page from blanking the window. */
class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <Flash variant="danger" style={{ margin: 16 }}>
        <strong>Something went wrong while rendering this view.</strong>
        <pre style={{ whiteSpace: 'pre-wrap', margin: '8px 0' }}>{String(this.state.error.stack ?? this.state.error)}</pre>
        <Button size="small" onClick={() => this.setState({ error: null })}>
          Try again
        </Button>
      </Flash>
    )
  }
}

function colorMode(): 'auto' | 'day' | 'night' {
  const m = document.documentElement.dataset.colorMode
  return m === 'light' ? 'day' : m === 'dark' ? 'night' : 'auto'
}

export function App() {
  const error = useStore((st) => st.error)
  const snapshot = useStore((st) => st.snapshot)
  return (
    <ThemeProvider
      colorMode={colorMode()}
      dayScheme={document.documentElement.dataset.lightTheme ?? 'light'}
      nightScheme={document.documentElement.dataset.darkTheme ?? 'dark'}
      preventSSRMismatch
    >
      <div className="App">
        {error ? (
          <div className="App-error">
            <Flash variant="danger">{error}</Flash>
          </div>
        ) : !snapshot ? (
          <div className="App-loading">Loading…</div>
        ) : (
          <Page />
        )}
        <ProgressBar />
        <SubmittedDialog />
        <UpdateNotice />
      </div>
    </ThemeProvider>
  )
}

function Page() {
  const tab = useStore((st) => st.tab)
  const panel = useStore((st) => st.panel)
  const warnings = useStore((st) => st.snapshot!.warnings)
  const panelDialog = useStore((st) => st.panelDialog)
  const wide = useMediaQuery(MEDIA.dockedPanel)
  useShortcuts()
  useZoom()
  const showPanel = !!panel && tab === 'files'
  // A docked panel hides while the window is too narrow for it and comes back when it widens.
  const { visible, docked } = panelLayout({ panel, panelDialog, tab }, wide)
  return (
    <>
      <AppHeader />
      <div className={`App-body ${docked ? 'has-panel' : ''}`}>
        <div className="App-main">
          <PageLayout
            containerWidth="full"
            padding="none"
            rowGap="none"
            columnGap="none"
            className="PullPage"
          >
            <PageLayout.Header>
              <PullHeader />
            </PageLayout.Header>
            {tab === 'files' ? (
              <FilesTab warnings={warnings} />
            ) : (
              <PageLayout.Content
                as="div"
                padding="none"
                className={`PullPage-content ${tab === 'conversation' || tab === 'commits' ? 'PullPage-content--narrow' : ''}`}
              >
                <ErrorBoundary key={tab}>
                  {tab === 'commits' && <CommitsTab />}
                  {tab === 'checks' && <ChecksTab />}
                  {tab === 'conversation' && <ConversationTab />}
                </ErrorBoundary>
              </PageLayout.Content>
            )}
          </PageLayout>
        </div>
        {/* A docked panel stays mounted while hidden, so an edit in progress survives. */}
        {showPanel && <SidePanel docked={!panelDialog} hidden={!visible} />}
      </div>
    </>
  )
}

function FilesTab({ warnings }: { warnings: string[] }) {
  const files = useStore((st) => st.snapshot!.files)
  const nothing = useStore((st) => !!st.snapshot!.nothing && !st.range.from)
  // Not the filter text: only the file tree reads it, so typing re-renders just the tree.
  const { exts, showViewed } = useStore(useShallow((st) => ({ exts: st.filter.exts, showViewed: st.filter.showViewed })))
  const viewed = useStore((st) => st.viewed)
  const treeVisible = useStore((st) => st.settings.treeVisible)
  const treeDialog = useStore((st) => st.treeDialog)
  // Cmd/Ctrl+F: a browser tab (and an export) keeps the browser's own find, as on github.com; the
  // native window has none, so it gets gh-prv-local's.
  const native = useStore((st) => st.transport?.kind === 'native')
  // Wide enough: the tree sits beside the diffs (if shown); otherwise it opens as a dialog.
  const treePane = useTreeBeside()
  useEffect(() => {
    if (treePane && treeDialog) useStore.getState().setTreeDialog(false)
  }, [treePane, treeDialog])
  const shown = useMemo(
    () =>
      files.filter((f) => {
        if (exts && !exts.includes(extLabel(f.path))) return false
        if (!showViewed && isViewed(viewed, f)) return false
        return true
      }),
    [files, exts, showViewed, viewed],
  )
  return (
    <>
      <div className="ChangesToolbar-wrapper">
        <ChangesToolbar />
      </div>
      {native && <FindBar files={shown} />}
      {!treePane && treeDialog && <FileTreeDialog files={shown} all={files} />}
      {treePane && treeVisible && (
        <PageLayout.Pane
          position="start"
          aria-label="File tree"
          resizable
          widthStorageKey="prv:file-tree-width"
          width={{ min: '240px', default: '296px', max: '600px' }}
          sticky
          offsetHeader={60}
          divider="line"
          padding="none"
          className="FileTreePane"
        >
          <FileTreePane files={shown} all={files} />
        </PageLayout.Pane>
      )}
      <PageLayout.Content as="div" padding="none" className="ChangesContent">
        {warnings.length > 0 && (
          <Flash variant="warning" className="ChangesContent-flash">
            {warnings.join(' ')}
          </Flash>
        )}
        <ErrorBoundary>
          {nothing ? <NothingToCompare /> : <DiffList files={shown} />}
        </ErrorBoundary>
      </PageLayout.Content>
    </>
  )
}

/**
 * github.com's compare page with nothing in it ("There isn't anything to compare."), saying why
 * (head is the base branch, or has nothing that is not on it) and where the work may be.
 */
function NothingToCompare() {
  const { head, base, nothing } = useStore(useShallow((st) => ({ head: st.snapshot!.head.name, base: st.snapshot!.base.name, nothing: st.snapshot!.nothing! })))
  const quote = (p: string) => `'${p.replace(/'/g, `'\\''`)}'`
  return (
    <div className="DiffList-empty NothingToCompare">
      <h3>There isn’t anything to compare.</h3>
      <p>
        {nothing.onBase ? (
          <>
            <code>{head}</code> is the base branch, so there is nothing to review.
          </>
        ) : (
          <>
            <code>{base}</code> is up to date with all commits from <code>{head}</code>, so there is nothing to review.
          </>
        )}{' '}
        {nothing.uncommitted && (
          <>
            There are uncommitted changes: <code>gh-prv-local --uncommitted</code> reviews them.{' '}
          </>
        )}
        Run gh-prv-local in the folder of the branch to review (<code>-C &lt;path&gt;</code>), or pass <code>--head &lt;branch&gt;</code>.
      </p>
      {nothing.worktrees.length > 0 && (
        <>
          <p>Worktrees with commits to review:</p>
          <ul className="NothingToCompare-worktrees">
            {nothing.worktrees.map((w) => (
              <li key={w.path}>
                <code>gh-prv-local -C {quote(w.path)}</code>{' '}
                <span>
                  ({w.branch}, {w.ahead === 1 ? '1 commit' : `${w.ahead} commits`})
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

/**
 * github.com's page-load bar while another commit range loads (3px at the top; the page stays as
 * it is until the new changes are there). It fills in like Turbo's: 10% after a moment, creeping
 * on, then full and fading out once loaded. A quick load never shows it.
 */
function ProgressBar() {
  const active = useStore((st) => st.loading && !!st.snapshot)
  const [value, setValue] = useState<number | null>(null)
  useEffect(() => {
    if (!active) {
      setValue((v) => (v === null ? null : 1))
      const hide = setTimeout(() => setValue(null), 450)
      return () => clearTimeout(hide)
    }
    // Another load while the last one's bar still fades out: start over from a new bar.
    setValue((v) => (v !== null && v >= 1 ? null : v))
    let trickle: ReturnType<typeof setInterval> | undefined
    const show = setTimeout(() => {
      setValue(0.1)
      trickle = setInterval(() => setValue((v) => (v === null ? null : Math.min(v + Math.random() / 100, 0.9))), 300)
    }, 150)
    return () => {
      clearTimeout(show)
      clearInterval(trickle)
    }
  }, [active])
  return (
    <>
      {/* For screen readers, which the bar says nothing to (a live region kept in place). */}
      <span className="sr-only" role="status">
        {active ? 'Loading changes…' : ''}
      </span>
      {value !== null && <div className={`ProgressBar ${value >= 1 ? 'is-done' : ''}`} style={{ transform: `scaleX(${value})` }} aria-hidden />}
    </>
  )
}

/** Native window: Cmd/Ctrl + `=` / `-` / `0` zoom like a browser, and the level is kept. */
function useZoom() {
  const transport = useStore((st) => st.transport)
  const zoom = useStore((st) => st.settings.zoom)
  const native = transport?.kind === 'native'
  useEffect(() => {
    if (transport?.kind !== 'native') return
    transport
      .setZoom(zoom || 1)
      // The CSS width changed: let width-dependent parts re-check (WebKit sends no event for zoom).
      .then(() => setTimeout(() => window.dispatchEvent(new Event('resize')), 50))
      .catch(() => {})
  }, [transport, zoom])
  useEffect(() => {
    if (!native) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return
      const cur = useStore.getState().settings.zoom || 1
      let next: number | null = null
      if (e.code === 'Equal' || e.code === 'NumpadAdd' || e.key === '+' || e.key === '=') next = nextZoom(cur, 1)
      else if (e.code === 'Minus' || e.code === 'NumpadSubtract' || e.key === '-') next = nextZoom(cur, -1)
      else if (e.code === 'Digit0' || e.code === 'Numpad0') next = 1
      if (next === null) return
      e.preventDefault()
      useStore.getState().applySettings({ zoom: next })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [native])
}

function SubmittedDialog() {
  const submitted = useStore((st) => st.submitted)
  const kind = useStore((st) => st.transport?.kind)
  if (!submitted || kind === 'native') return null
  // A browser tab: the review went to gh-prv-local, which printed it and ended (like the window closing).
  if (kind === 'browser') return <TabDone pushed={!!submitted.result.publish} />
  return (
    <div className="SubmittedDialog-backdrop">
      <div className="SubmittedDialog" role="dialog" aria-modal aria-labelledby="submitted-title">
        <header id="submitted-title">Review ready — copy it to your AI agent</header>
        <div className="SubmittedDialog-body">
          <pre>{submitted.markdown}</pre>
        </div>
        <footer>
          <Button onClick={() => useStore.setState({ submitted: null })}>Close</Button>
          <Button variant="primary" onClick={() => void copyText(submitted.markdown)}>
            Copy to clipboard
          </Button>
        </footer>
      </div>
    </div>
  )
}

/**
 * A browser tab whose review went out: it says so, or closes itself if "Don't show this again" was
 * on when the review went out. A browser closes only a tab with a single history entry (or one a
 * script opened); when it keeps this one, the dialog shows after all.
 */
function TabDone({ pushed }: { pushed: boolean }) {
  const closeTab = useStore((st) => st.settings.closeTab)
  // As it was when the review went out (ticking it now applies from the next review).
  const [tried] = useState(closeTab)
  const [shown, setShown] = useState(!tried)
  useEffect(() => {
    if (!tried) return
    window.close()
    const kept = setTimeout(() => setShown(!window.closed), 300)
    return () => clearTimeout(kept)
  }, [tried])
  if (!shown) return null
  return (
    <div className="SubmittedDialog-backdrop">
      <div className="SubmittedDialog" role="dialog" aria-modal aria-labelledby="submitted-title">
        <header id="submitted-title">Review submitted</header>
        <div className="SubmittedDialog-body SubmittedDialog-note">
          <p>
            gh-prv-local printed it to the terminal{pushed ? ' and pushed the branch' : ''}.{' '}
            {tried ? 'The browser did not let this tab close itself; close it yourself.' : 'You can close this tab.'}
          </p>
          <FormControl>
            <Checkbox checked={closeTab} onChange={(e) => useStore.getState().applySettings({ closeTab: e.target.checked })} />
            <FormControl.Label>Don't show this again</FormControl.Label>
            <FormControl.Caption>Next time, this tab closes as soon as the review is submitted.</FormControl.Caption>
          </FormControl>
        </div>
      </div>
    </div>
  )
}
