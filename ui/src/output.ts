import type { ReviewResult, Snapshot } from './types'
import { extOf, plural } from './diff/util'

const FENCE_LANG: Record<string, string> = {
  '.kt': 'kotlin',
  '.kts': 'kotlin',
  '.java': 'java',
  '.ts': 'ts',
  '.tsx': 'tsx',
  '.js': 'js',
  '.jsx': 'jsx',
  '.py': 'python',
  '.rs': 'rust',
  '.go': 'go',
  '.swift': 'swift',
  '.rb': 'ruby',
  '.md': 'markdown',
  '.json': 'json',
  '.yml': 'yaml',
  '.yaml': 'yaml',
  '.sh': 'bash',
  '.css': 'css',
  '.html': 'html',
  '.xml': 'xml',
  '.c': 'c',
  '.cpp': 'cpp',
  '.h': 'c',
  '.cs': 'csharp',
  '.php': 'php',
}

const HEADLINE: Record<ReviewResult['event'], string> = {
  COMMENT: 'Review comments',
  REQUEST_CHANGES: 'Changes requested',
  CONFIRM: 'Confirmed',
}

/** A ```suggestion block (github.com's suggested change) somewhere in a comment. */
const SUGGESTION = /^ {0,3}(`{3,}|~{3,}) *suggestion\b/m

/** Human- and agent-readable review summary printed by `gh-prv-local` on exit. */
export function formatReview(r: ReviewResult, s: Snapshot, live = true): string {
  const out: string[] = []
  const n = r.comments.length
  out.push(`# Pull request preview: ${HEADLINE[r.event]}`)
  out.push('')
  out.push(
    `\`${r.head.name}\` (${r.head.sha.slice(0, 7)}) → \`${r.base.name}\` (merge-base ${r.mergeBase.slice(0, 7)}) · ` +
      `${plural(s.files.length, 'file')} · ${plural(n, 'comment')}`,
  )
  out.push('')
  if (r.event === 'CONFIRM') {
    if (r.publish) {
      out.push(
        r.publish.created
          ? `The reviewer confirmed the changes. Branch \`${r.head.name}\` was pushed and a ${r.publish.draft ? 'draft ' : ''}pull request was opened: ${r.publish.url}`
          : `The reviewer confirmed the changes. Branch \`${r.head.name}\` was pushed to the existing pull request: ${r.publish.url}`,
      )
    } else {
      out.push(
        'The reviewer confirmed the changes. The review is over; nothing was pushed. ' +
          'Pushing or opening a pull request is not part of this approval: do it only if the user asks for it.',
      )
      if (s.dirty)
        out.push('', `The working tree has uncommitted changes${s.mode === 'worktree' ? ' (they were part of this review)' : ''}.`)
    }
  } else if (r.event === 'REQUEST_CHANGES') {
    out.push('The reviewer requested changes. Address every comment below, then run `gh-prv-local` again (the same command line, plus any --base you chose) for the next review.')
  } else {
    out.push(
      'The reviewer left comments. Consider each one; reply in your summary if you decide not to change something. ' +
        'Then run `gh-prv-local` again (the same command line, plus any --base you chose) for the next review.',
    )
  }
  if (r.body.trim()) {
    out.push('', '## Review summary', '', r.body.trim())
  }
  if (n) {
    out.push('', '## Comments')
    // An export keeps its threads in the browser: `gh-prv-local reply` would not find them.
    if (r.event !== 'CONFIRM' && live)
      out.push(
        '',
        'Each comment has an id. Once you have dealt with one, answer it in a sentence or two (what you changed, or why not) with ' +
          '`gh-prv-local reply <id> "<answer>"` (run in the same folder): the next review shows the answer in the comment\'s thread.',
      )
    if (r.comments.some((c) => SUGGESTION.test(c.body)))
      out.push(
        '',
        'A ```suggestion block in a comment is a suggested change, as on github.com: replace the lines the comment is on ' +
          '(its line, or its range of lines, shown in its snippet) with exactly the content of the block: nothing more, nothing less, ' +
          'the indentation as written. An empty block deletes those lines. If you do not apply it as it is, say why in your answer.',
      )
    r.comments.forEach((c, i) => {
      const at = c.view ? ` in commit range ${c.view}` : c.commit !== r.head.sha ? ` at commit ${c.commit.slice(0, 7)}` : ''
      const id = ` · id \`${c.id}\`${c.outdated ? ' · outdated' : ''}`
      if (c.line === 0) out.push('', `### ${i + 1}. \`${c.path}\` (whole file)${at}${id}`)
      else {
        const lines = c.startLine && c.startLine !== c.line ? `lines ${c.startLine}-${c.line}` : `line ${c.line}`
        const side = c.side === 'LEFT' ? 'old/deleted side' : 'new side'
        out.push('', `### ${i + 1}. \`${c.path}\` ${lines} (${side})${at}${id}`)
      }
      if (c.snippet.length) {
        const lang = FENCE_LANG[extOf(c.path)] ?? ''
        const allSame = c.snippet.every((l) => l[0] === ' ')
        // The fence must be longer than any backtick run inside the snippet.
        const longest = Math.max(0, ...c.snippet.flatMap((l) => (l.match(/`+/g) ?? []).map((m) => m.length)))
        const fence = '`'.repeat(Math.max(3, longest + 1))
        out.push(fence + (allSame ? lang : 'diff'))
        for (const l of c.snippet) out.push(allSame ? l.slice(1) : l)
        out.push(fence)
      }
      if (c.outdated)
        out.push('', '(Outdated: the code changed after this comment was written, so the line may be another one now. The snippet is the code it was written on.)')
      out.push('', c.body.trim())
    })
  }
  out.push('')
  return out.join('\n')
}
