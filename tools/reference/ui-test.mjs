// End-to-end checks of the review UI on a gh-prv-local export (static transport), with the local Chrome:
// comments (line, file, edit), settings (layout, whitespace, line height, minimize), expanders,
// viewed, the comments panel, commit picker and commit links, find (Cmd/Ctrl+F), image files,
// file tree filter, review submission, and the layout from 320px to 2560px (file tree and side
// panel dialogs, side panel width, overflow menu, compact headers, tabs that keep the header still).
//
//   node ui-test.mjs <preview.html> [<export with image files>]
import { fileURLToPath } from 'node:url'
import { exportUrl, openChrome, openExport } from './common.mjs'

const file = process.argv[2]
const { browser, ctx, page } = await openChrome()
// gh-prv-local loads nothing from any host: every request must stay inside the file.
const external = []
ctx.on('request', (r) => /^(file|data|blob):/.test(r.url()) || external.push(r.url()))
const errors = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
await openExport(page, file, { query: '?diff=split', settings: { treeVisible: false } })

let failed = 0
const results = []
async function check(name, fn) {
  try {
    await fn()
    results.push(`ok   ${name}`)
  } catch (e) {
    failed++
    results.push(`FAIL ${name}: ${e.message.split('\n')[0]}`)
  }
}
const assert = (c, msg) => {
  if (!c) throw new Error(msg)
}
const settle = (ms = 400) => page.waitForTimeout(ms)
const first = () => page.locator('.DiffEntry').first()
const settings = async (item) => {
  await page.getByRole('button', { name: 'Open diff view settings' }).click()
  await settle()
  await page.getByRole('menuitemradio', { name: item }).or(page.getByRole('menuitem', { name: item })).first().click()
  await settle(600)
}

await check('line comment: + opens the form and Start a review adds a pending comment', async () => {
  const cell = first().locator('td.left-side-diff-cell').nth(3)
  await cell.hover()
  await cell.getByRole('button', { name: 'Add comment' }).click()
  await settle()
  assert(await page.getByText('Add a comment on line L18').isVisible(), 'form title')
  await page.getByRole('textbox', { name: 'Add diff comment' }).fill('Why remove SuppressLint?')
  await page.getByRole('button', { name: 'Start a review' }).click()
  await settle()
  assert(await first().locator('.ReviewThread').count() === 1, 'thread rendered')
  assert((await first().locator('.ReviewThread').innerText()).includes('Pending'), 'pending label')
})

await check('edit a comment from its menu', async () => {
  await first().locator('.ReviewThread').getByRole('button', { name: 'Comment actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit' }).click()
  await page.getByRole('textbox', { name: 'Edit comment' }).fill('')
  await page.keyboard.press('ControlOrMeta+Enter')
  await settle()
  assert(await page.getByRole('textbox', { name: 'Edit comment' }).isVisible(), 'an empty edit is not saved')
  await page.getByRole('textbox', { name: 'Edit comment' }).fill('Why remove SuppressLint here?')
  await page.keyboard.press('ControlOrMeta+Enter')
  await settle()
  assert(!(await page.getByRole('textbox', { name: 'Edit comment' }).count()), 'Cmd/Ctrl+Enter saves the edit')
  assert((await first().locator('.ReviewThread').innerText()).includes('here?'), 'updated body')
})

await check('line comment: Cmd/Ctrl+Enter adds it, not when empty', async () => {
  const cell = first().locator('td.left-side-diff-cell').nth(4)
  await cell.hover()
  await cell.getByRole('button', { name: 'Add comment' }).click()
  await settle()
  const box = page.getByRole('textbox', { name: 'Add diff comment' })
  await box.press('ControlOrMeta+Enter')
  await settle()
  assert(await box.isVisible() && (await first().locator('.ReviewThread').count()) === 1, 'an empty comment is not added')
  await box.fill('Keyboard comment')
  await box.press('ControlOrMeta+Enter')
  await settle()
  assert(!(await box.count()) && (await first().locator('.ReviewThread').count()) === 2, 'Cmd/Ctrl+Enter adds the comment')
  // Leave the comments as they were for the checks below.
  await first().locator('.ReviewThread', { hasText: 'Keyboard comment' }).getByRole('button', { name: 'Comment actions' }).click()
  await page.getByRole('menuitem', { name: 'Delete' }).click()
  await settle()
  assert((await first().locator('.ReviewThread').count()) === 1, 'deleted')
})

await check('file comment from the header', async () => {
  await first().getByRole('button', { name: 'Comment on this file' }).click()
  await settle()
  assert(await page.getByText('Add a comment on this file').isVisible(), 'file form')
  await page.getByRole('textbox', { name: 'Add diff comment' }).fill('Split this file?')
  await page.getByRole('button', { name: 'Add review comment' }).click()
  await settle()
  assert(await first().locator('.DiffFileComments .ReviewThread').count() === 1, 'file thread')
})

await check('Cmd/Ctrl+Shift+Enter opens Submit review with the summary focused (not from a text box)', async () => {
  await first().locator('td.left-side-diff-cell').nth(5).hover()
  await first().locator('td.left-side-diff-cell').nth(5).getByRole('button', { name: 'Add comment' }).click()
  await settle()
  await page.getByRole('textbox', { name: 'Add diff comment' }).press('ControlOrMeta+Shift+Enter')
  await settle()
  assert(!(await page.getByRole('textbox', { name: 'Review body' }).count()), 'not from a comment box')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await page.locator('body').click({ position: { x: 5, y: 600 } })
  await page.keyboard.press('ControlOrMeta+Shift+Enter')
  await settle()
  const focused = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
  assert(focused === 'Review body', `focus: ${focused}`)
  await page.keyboard.press('Escape')
  await settle()
  assert(!(await page.getByRole('textbox', { name: 'Review body' }).count()), 'Escape closes it')
})

await check('toolbar comment counter and comments panel', async () => {
  const btn = page.getByRole('button', { name: 'Open comments panel' })
  assert((await btn.innerText()).includes('2'), 'counter shows 2')
  await btn.click()
  await settle()
  assert(await page.locator('.CommentsPanel-item').count() === 2, 'panel lists 2')
  await page.getByRole('button', { name: 'Close comments panel' }).first().click()
})

await check('minimize comments with the i shortcut', async () => {
  await page.locator('body').click({ position: { x: 5, y: 600 } })
  await page.keyboard.press('i')
  await settle()
  assert(await page.locator('.MinimizedThread').count() >= 1, 'minimized')
  await page.keyboard.press('i')
  await settle()
  assert(await page.locator('.MinimizedThread').count() === 0, 'restored')
})

await check('expand up recomputes the first hunk header', async () => {
  await first().getByRole('button', { name: 'Expand file up from line 15' }).click()
  await settle()
  const text = await first().locator('.diff-text-cell.hunk').first().innerText()
  assert(text.includes('@@ -1,38 +1,45 @@'), `hunk header is ${text}`)
  assert(await first().locator('td.new-diff-line-number', { hasText: /^1$/ }).count() >= 1, 'line 1 visible')
})

await check('unified layout and back', async () => {
  await settings('Unified')
  assert(await first().locator('table colgroup col').count() === 3, 'unified has 3 columns')
  await settings('Split')
  assert(await first().locator('table colgroup col').count() === 4, 'split has 4 columns')
})

await check('compact line height toggle (20px <-> 24px rows)', async () => {
  const h = () => first().locator('tr.diff-line-row').nth(3).evaluate((r) => r.getBoundingClientRect().height)
  assert(Math.round(await h()) === 20, 'compact 20px')
  await settings('Compact line height')
  assert(Math.round(await h()) === 24, 'regular 24px')
  await settings('Compact line height')
  assert(Math.round(await h()) === 20, 'compact again')
})

await check('whitespace submenu: always hide and back', async () => {
  await page.getByRole('button', { name: 'Open diff view settings' }).click()
  await settle()
  await page.getByRole('menuitem', { name: /Whitespace changes/ }).click()
  await settle()
  await page.getByRole('menuitemradio', { name: /Always hide/ }).click()
  await settle(600)
  const s = await page.evaluate(() => JSON.parse(localStorage.getItem('prv:settings')).hideWhitespace)
  assert(s === true, 'persisted')
  await page.getByRole('button', { name: 'Open diff view settings' }).click()
  await settle()
  await page.getByRole('menuitem', { name: /Whitespace changes/ }).click()
  await settle()
  await page.getByRole('menuitemradio', { name: /Always show/ }).click()
  await settle(600)
})

await check('viewed collapses the file and updates progress', async () => {
  await first().getByRole('button', { name: 'Not Viewed' }).click()
  await settle()
  assert(await first().locator('.DiffEntry-body').count() === 0, 'collapsed')
  assert((await page.locator('.ViewedProgress').innerText()).includes('1 / 2'), 'progress 1/2')
  await first().getByRole('button', { name: 'Viewed' }).click()
  await settle()
  assert(await first().locator('.DiffEntry-body').count() === 1, 'expanded again')
})

await check('Alt/Option + click on a file arrow collapses or expands every file; c opens the commits list', async () => {
  const bodies = () => page.locator('.DiffEntry-body').count()
  const files = await page.locator('.DiffEntry').count()
  assert(files > 1 && (await bodies()) === files, `every file starts expanded: ${await bodies()} of ${files}`)
  await first().getByRole('button', { name: 'Collapse file' }).click({ modifiers: ['Alt'] })
  await settle()
  assert((await bodies()) === 0, `with Alt every file collapsed: ${await bodies()}`)
  await first().getByRole('button', { name: 'Expand file' }).click()
  await settle()
  assert((await bodies()) === 1, 'without Alt only the clicked file changes')
  await page.locator('.DiffEntry').nth(1).getByRole('button', { name: 'Expand file' }).click({ modifiers: ['Alt'] })
  await settle()
  assert((await bodies()) === files, `with Alt every file expanded again: ${await bodies()}`)
  await page.locator('body').click({ position: { x: 5, y: 600 } })
  await page.keyboard.press('c')
  await settle()
  assert(await page.getByRole('dialog', { name: 'Select commits to view' }).isVisible(), 'c opens the commit picker')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await settle()
})

await check('no description or merge status: the header has no actions, the panel is Comments', async () => {
  assert((await page.getByRole('button', { name: /Merge status|overview panel/ }).count()) === 0, 'no merge status or overview buttons')
  await page.evaluate(() => window.__prv.getState().setTab('conversation'))
  await settle()
  assert((await page.locator('.Conversation .TimelineComment, .Conversation .markdown-body').count()) === 0, 'no description in Conversation')
  await page.evaluate(() => window.__prv.getState().setTab('files'))
  await settle()
})

await check('settings menu fits its content (no scrollbar inside it)', async () => {
  await page.getByRole('button', { name: 'Open diff view settings' }).click()
  await settle()
  const fit = await page.evaluate(() => {
    const o = document.querySelector('[role="menu"]').closest('[class*="Overlay"]')
    return [o.scrollWidth, o.clientWidth, getComputedStyle(document.querySelector('[role="menu"] li')).boxSizing]
  })
  assert(fit[0] <= fit[1] && fit[2] === 'border-box', `menu ${fit.join(' ')}`)
  await page.keyboard.press('Escape')
  await settle(300)
})

await check("find (Cmd/Ctrl+F): a browser tab or an export leaves it to the browser's find", async () => {
  // The F itself (the modifier's keydown comes first), after the page's own listeners.
  await page.evaluate(() => {
    window.__prvFindKey = undefined
    const on = (e) => {
      if (e.key.toLowerCase() !== 'f') return
      window.__prvFindKey = e.defaultPrevented
      removeEventListener('keydown', on)
    }
    addEventListener('keydown', on)
  })
  await page.keyboard.press('ControlOrMeta+f')
  await settle(200)
  assert((await page.locator('.FindBar').count()) === 0 && (await page.evaluate(() => window.__prvFindKey)) === false, 'not taken from the browser')
})

await check('find in the window (fake bridge): counts every match, paints the ones on screen, goes to the next, Escape closes', async () => {
  const native = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  try {
    await native.addInitScript({ path: fileURLToPath(new URL('./fake-native.js', import.meta.url)) })
    const p = await native.newPage()
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(exportUrl(file), { waitUntil: 'load' })
    await p.waitForTimeout(1500)
    const word = await p
      .locator('.DiffEntry td[data-find] .diff-text-inner')
      .evaluateAll((cells) => cells.map((c) => c.textContent.match(/[A-Za-z_]{3,}/)?.[0]).find(Boolean))
    assert(word, 'a word to look for')
    await find(word, p)
  } finally {
    await native.close()
  }
})

await check('lines: drag over numbers or from the + selects them (github.com: rows, either side), the + opens their comment', async () => {
  const t = first().locator('table')
  const lines = await t.evaluate((table) => {
    const nums = [...table.querySelectorAll('td.new-diff-line-number[data-side="RIGHT"][data-line-number]')].map((c) => +c.dataset.lineNumber)
    for (let i = 0; i + 3 < nums.length; i++) if ([1, 2, 3].every((k) => nums[i + k] === nums[i] + k)) return [nums[i], nums[i + 3]]
    return null
  })
  assert(lines, 'four lines in a row')
  const [a, d] = lines
  const num = (n, side = 'RIGHT') => t.locator(`td.new-diff-line-number[data-side="${side}"][data-line-number="${n}"]`).first()
  const codeAt = (n) => t.locator(`tr[data-right="${n}"] td.diff-text-cell[data-side="RIGHT"]`).first()
  const center = async (loc) => {
    await loc.scrollIntoViewIfNeeded()
    const b = await loc.boundingBox()
    return [b.x + b.width / 2, b.y + b.height / 2]
  }
  const dragTo = async (from, to, dy = 0) => {
    const [x, y] = await center(from)
    await page.mouse.move(x, y)
    await page.mouse.down()
    const [x2, y2] = await center(to)
    await page.mouse.move(from === to ? x : x2, y2 + dy, { steps: 8 })
    await page.mouse.up()
    await settle(300)
  }
  const sel = () => page.evaluate(() => { const s = window.__prv.getState().selection; return s && `${s.side[0]}${s.start}-${s.end}` })
  const clear = () => page.evaluate(() => window.__prv.getState().select(null))
  const entries = await page.evaluate(() => history.length)
  try {
    await dragTo(num(a), num(d))
    assert((await sel()) === `R${a}-${d}`, `numbers dragged down: ${await sel()}`)
    // Every row from the first line's to the last one's is lit on both sides, and no other.
    const lit = await t.evaluate((table, [a, d]) => {
      const rows = [...table.querySelectorAll('tr.diff-line-row')]
      const from = rows.findIndex((tr) => tr.dataset.right === String(a))
      const to = rows.findIndex((tr) => tr.dataset.right === String(d))
      const on = (tr) => [...tr.querySelectorAll('td.new-diff-line-number, td.diff-text-cell')].every((c) => c.dataset.selected === 'true')
      const off = (tr) => !tr.querySelector('td[data-selected="true"]')
      return from >= 0 && to > from && rows.every((tr, i) => (i >= from && i <= to ? on(tr) : off(tr)))
    }, [a, d])
    assert(lit, 'whole rows lit, both sides, from the first line to the last')
    assert((await page.evaluate(() => String(getSelection()))) === '', 'no text selected')
    await clear()
    await dragTo(num(d), num(a))
    assert((await sel()) === `R${a}-${d}`, `numbers dragged up: ${await sel()}`)
    await clear()
    // Onto the other side: the selection follows it (github.com: R15 → over L17 selects L15–L17).
    const left = Number(await t.locator(`tr[data-right="${a}"]`).first().getAttribute('data-left'))
    if (left && (await num(left + 2, 'LEFT').count())) {
      await dragTo(num(a), num(left + 2, 'LEFT'))
      assert((await sel()) === `L${left}-${left + 2}`, `onto the left side: ${await sel()}`)
      await clear()
    }
    // The + shows over its own code cell only.
    await codeAt(a).hover()
    await settle(200)
    const plusShown = await page.locator('.addCommentButton-button').evaluateAll((bs) => bs.filter((b) => b.getBoundingClientRect().width > 0).length)
    assert(plusShown === 1, `one + shown: ${plusShown}`)
    // From the + on the first line to the fourth: their comment opens.
    await codeAt(a).hover()
    const plus = codeAt(a).locator('.addCommentButton-button')
    const [px, py] = await center(plus)
    await page.mouse.move(px, py)
    await page.mouse.down()
    const [, y4] = await center(codeAt(d))
    await page.mouse.move(px, y4, { steps: 8 })
    await page.mouse.up()
    await settle(400)
    assert(await page.getByText(`Add a comment on lines R${a} to R${d}`).isVisible(), 'the comment form for the lines')
    assert((await page.locator('.diff-comment-row td.diff-comment-cell[data-selected="true"]').count()) > 0, "the form's row is lit with its lines")
    await page.getByRole('button', { name: 'Cancel' }).first().click()
    await settle(300)
    assert((await page.evaluate(() => history.length)) === entries, 'no history entries')
  } finally {
    await clear()
    const cancel = page.getByRole('button', { name: 'Cancel' })
    if (await cancel.count()) await cancel.first().click()
  }
})

async function find(word, page) {
  const settle = (ms = 250) => page.waitForTimeout(ms)
  await page.keyboard.press('ControlOrMeta+f')
  await settle(200)
  assert(await page.getByRole('textbox', { name: 'Find in changes' }).evaluate((e) => e === document.activeElement), 'focus in the find bar')
  await page.keyboard.type(word)
  await settle(600)
  const count = async () => (await page.locator('.FindBar-count').textContent()).split('/').map(Number)
  const [at, total] = await count()
  assert(at === 1 && total > 0, `count ${at}/${total}`)
  const painted = () => page.evaluate(() => [CSS.highlights.get('prv-find')?.size ?? 0, CSS.highlights.get('prv-find-current')?.size ?? 0])
  let [all, cur] = await painted()
  assert(all > 0 && cur === 1, `painted ${all}, current ${cur}`)
  await page.keyboard.press('Enter')
  await settle(500)
  assert((await count())[0] === (total > 1 ? 2 : 1), 'Enter goes to the next match')
  await page.keyboard.press('Shift+Enter')
  await settle(500)
  assert((await count())[0] === 1, 'Shift+Enter goes back')
  await page.keyboard.press('Escape')
  await settle(300)
  ;[all, cur] = await painted()
  assert((await page.locator('.FindBar').count()) === 0 && all === 0 && cur === 0, 'closed and cleared')
}

await check('markdown: github.com allowlist, remote images become links, nothing loads', async () => {
  const body = [
    '![tracker](https://tracker.example/p.gif?t=1) and <img src="http://tracker.example/q.png" srcset="https://tracker.example/r.png 2x">',
    '<a href="https://example.com/"><img src="https://tracker.example/in-link.png"></a> ![local](docs/shot.png)',
    '<video poster="https://tracker.example/v.png" src="https://tracker.example/v.mp4"></video><svg><image href="https://tracker.example/s.png"/></svg>',
    '<dialog open>fake</dialog><label for="x">fake label</label><form><button id="submit">x</button></form>',
    '<div role="menu" class="ReviewOverlay" style="position:fixed" id="top" popover>menu</div><a href="javascript:alert(1)">js</a><a name="anchor">named</a>',
    '![](//cdn.example/x.png) ![](data:image/png;base64,AAAA)',
    '- [ ] loose one\n\n- [x] loose two',
    '- [x] done',
  ].join('\n\n')
  // A comment on the first file renders it (the same sanitizer as every comment).
  const id = await page.evaluate((b) => {
    const st = window.__prv.getState()
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, body: b })
    return window.__prv.getState().drafts.at(-1).id
  }, body)
  await settle(800)
  try {
    const md = first().locator('.markdown-body').filter({ hasText: 'fake label' }).first()
    const r = await md.evaluate((el) => ({
      imgs: el.querySelectorAll('img, video, svg, image, source').length,
      blocked: [...el.querySelectorAll('.BlockedImage')].map((b) => `${b.tagName}:${b.getAttribute('href') ?? ''}:${b.textContent}`),
      banned: el.querySelectorAll('dialog, label, form, button, [class]:not(.BlockedImage), [style], [popover]').length,
      ids: el.querySelectorAll('[id]').length,
      names: [...el.querySelectorAll('[name]')].map((e) => e.getAttribute('name')),
      bullets: [...el.querySelectorAll('li')].filter((li) => li.querySelector('input') && getComputedStyle(li).listStyleType !== 'none').length,
      role: el.querySelector('[role]')?.getAttribute('role'),
      js: [...el.querySelectorAll('a')].some((a) => (a.getAttribute('href') ?? '').startsWith('javascript')),
      checkbox: el.querySelector('input[type=checkbox]')?.disabled,
    }))
    assert(r.imgs === 0, `media left: ${r.imgs}`)
    assert(r.blocked.includes('A:https://tracker.example/p.gif?t=1:tracker'), `blocked image link: ${r.blocked}`)
    assert(r.blocked.includes('SPAN::in-link.png') && r.blocked.includes('SPAN::local'), `inside a link / repository path: ${r.blocked}`)
    assert(r.banned === 0, `page-like elements or attributes left: ${r.banned}`)
    assert(r.ids === 0 && r.names.length === 1 && r.names[0] === 'user-content-anchor', `ids ${r.ids}, names ${r.names}`)
    assert(r.blocked.includes('A:https://cdn.example/x.png:x.png') && r.blocked.includes('SPAN::image'), `protocol-relative / data: ${r.blocked}`)
    assert(r.bullets === 0, `task list items with a bullet: ${r.bullets}`)
    assert(r.role === 'menu' && !r.js && r.checkbox === true, JSON.stringify(r))
  } finally {
    await page.evaluate((id) => window.__prv.getState().deleteComment(id), id)
    await settle(400)
  }
})

await check('commit picker opens and cancels', async () => {
  await page.getByRole('button', { name: 'All commits' }).click()
  await settle()
  assert(await page.getByRole('dialog', { name: 'Select commits to view' }).isVisible(), 'dialog')
  assert(await page.locator('.CommitPicker-item').count() === 2, 'two commits')
  await page.getByRole('button', { name: 'Cancel' }).click()
})

await check('file tree filter', async () => {
  await page.getByRole('button', { name: 'Expand file tree' }).click()
  await settle()
  await page.getByRole('textbox', { name: 'Filter files…' }).fill('LayoutTest')
  await settle()
  assert(await page.locator('.FileTree-file').count() === 1, 'one file left')
  await page.getByRole('textbox', { name: 'Filter files…' }).fill('')
})

await check('CODEOWNERS shield label', async () => {
  const owner = first().locator('.DiffFileHeader-owner')
  if (!(await owner.count())) return
  const label = await owner.getAttribute('aria-label')
  assert(/^Owned by .+ \(from CODEOWNERS line \d+\)$/.test(label ?? ''), `label ${label}`)
})

await check('Confirm approves in an export too (it pushes nothing without --publish)', async () => {
  await page.evaluate(() => window.__prv.getState().setTab('conversation'))
  await settle()
  const confirm = page.locator('.MergeBox').getByRole('button', { name: /Confirm/ })
  assert((await confirm.isEnabled()) && (await confirm.textContent()).trim() === 'Confirm', 'merge box Confirm, enabled')
  assert((await page.locator('.CommitRow-title, .TimelineItem-commitTitle a').count()) === 0, 'no commit links without the native window')
  await page.evaluate(() => window.__prv.getState().setTab('files'))
  await settle()
})

await check('pending comments restored after the code changed: on their code where it moved, Outdated when it changed', async () => {
  // As if a commit came between: the line comment's code is one line further up, and another
  // pending comment's code is gone.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('prv:state:'))
    const st = JSON.parse(localStorage.getItem(key))
    const line = st.drafts.find((d) => d.body.includes('SuppressLint'))
    line.line -= 1
    st.drafts.push({ ...line, id: 'stale001', snippet: ['-this line was rewritten'], body: 'About a line that changed', context: null })
    localStorage.setItem(key, JSON.stringify(st))
  })
  await openExport(page, file, { query: '?diff=split', settings: { treeVisible: false }, clear: false })
  const s = await page.evaluate(() => {
    const st = window.__prv.getState()
    return { line: st.drafts.find((d) => d.body.includes('SuppressLint')).line, outdated: st.outdated.stale001, n: st.drafts.length }
  })
  assert(s.line === 18, `the comment is back on its code (line 18): ${s.line}`)
  assert(s.outdated === true && s.n === 3, `the comment on changed code is outdated: ${JSON.stringify(s)}`)
  assert((await first().locator('tr.diff-comment-row .ReviewThread').count()) === 1, 'only the comment whose code is there is on the diff')
  assert(!(await first().innerText()).includes('About a line that changed'), 'the outdated comment is not on the new code')
  await page.getByRole('button', { name: 'Open comments panel' }).click()
  await settle()
  const item = page.locator('.CommentsPanel-list li').filter({ hasText: 'About a line that changed' })
  const labels = await item.innerText()
  assert(labels.includes('Pending') && labels.includes('Outdated'), `Pending and Outdated in the panel: ${labels}`)
  await item.locator('.CommentsPanel-item').click()
  await settle()
  assert((await item.locator('.CommentsPanel-code').innerText()).includes('this line was rewritten'), 'the panel shows the code it was written on')
  // Still pending: it can be edited or deleted there (it is nowhere on the diff).
  await item.getByRole('button', { name: 'Comment actions' }).click()
  assert((await page.getByRole('menuitem', { name: 'Edit' }).count()) === 1 && (await page.getByRole('menuitem', { name: 'Delete' }).count()) === 1, 'Edit and Delete in the panel')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Close comments panel' }).first().click()
})

await check('placing a saved comment: same line, moved code, look-alike lines, changed code', async () => {
  const got = await page.evaluate(() => {
    const { place, contextOf } = window.__prv
    const file = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1} of the file`)
    const comment = (lines, start, end, extra = {}) => ({
      id: 'x', path: 'f', side: 'RIGHT', line: end, startLine: start === end ? null : start, body: '', createdAt: '', commit: '',
      snippet: lines.slice(start - 1, end).map((l) => ' ' + l), context: contextOf(lines, start, end), ...extra,
    })
    const out = {}
    const old = file(50)
    out.same = place(comment(old, 48, 48), old, [])
    // Lines removed above, the file now ends before the old line number.
    out.shrunk = place(comment(old, 48, 48), old.slice(5), [])
    out.range = place(comment(old, 10, 12), ['new first line', ...old], [])
    out.changed = place(comment(old, 48, 48), old.map((l, i) => (i === 47 ? 'rewritten' : l)), [])
    out.gone = place(comment(old, 48, 48), old.slice(0, 10), [])
    // Two `}`: the comment is on the second; a line added above keeps it on its own `}`.
    const braces = ['fun a() {', '  one()', '}', 'fun b() {', '  two()', '}', 'end']
    const onSecond = comment(braces, 6, 6)
    out.brace = place(onSecond, ['// new', ...braces], [])
    // The other `}` lands on the saved line number: the surroundings tell them apart.
    out.braceSwap = place(onSecond, ['}', 'fun b() {', '  two()', '}', 'end', '}', 'tail'], [])
    // Its own `}` is gone, another `}` is left: not the same code.
    out.braceGone = place(onSecond, ['fun a() {', '  one()', '}', 'fun b() {', '  two()', 'end'], [])
    // Still on its line, one line next to it edited: it stays (even with a twin block elsewhere).
    const twin = ['a', 'b', 'x()', 'c', 'd', 'e', 'a', 'b', 'x()', 'c', 'd', 'e']
    out.stays = place(comment(twin, 9, 9), twin.map((l, i) => (i === 9 ? 'c2' : l)), [])
    // Its function is deleted: the `}` of the one before is other code, though a `}` follows both.
    const nested = ['class A {', 'fun y() {', 'y1()', '}', 'fun z() {', 'z1()', '}', '}']
    out.nestedGone = place(comment(nested, 7, 7), nested.filter((_, i) => i < 4 || i > 6), [])
    // A twin block elsewhere with every line around it, and the line after the comment edited: it stays.
    const twins = ['p', 'q', 'r', 'x()', 's', 't', 'u', 'p', 'q', 'r', 'x()', 's', 't', 'u']
    out.twinStays = place(comment(twins, 4, 4), twins.map((l, i) => (i === 4 ? 's2' : l)), [])
    // No file text: the diff's lines answer for the lines they show.
    const hunks = [{ lines: [{ type: 'add', oldNo: null, newNo: 48, text: old[47] }] }]
    out.hunkSame = place(comment(old, 48, 48), null, hunks)
    out.hunkChanged = place(comment(old, 48, 48, { snippet: ['+other'] }), null, hunks)
    out.hunkUnknown = place(comment(old, 30, 30), null, hunks)
    return out
  })
  const want = {
    same: { line: 48, startLine: null }, shrunk: { line: 43, startLine: null }, range: { line: 13, startLine: 11 }, changed: 'outdated', gone: 'outdated',
    brace: { line: 7, startLine: null }, braceSwap: { line: 4, startLine: null }, braceGone: 'outdated', stays: { line: 9, startLine: null },
    nestedGone: 'outdated', twinStays: { line: 4, startLine: null },
    hunkSame: { line: 48, startLine: null }, hunkChanged: 'outdated', hunkUnknown: 'unknown',
  }
  for (const k of Object.keys(want)) assert(JSON.stringify(got[k]) === JSON.stringify(want[k]), `${k}: ${JSON.stringify(got[k])}, wanted ${JSON.stringify(want[k])}`)
})

await check('review draft survives closing the overlay', async () => {
  await page.getByRole('button', { name: 'Submit review' }).click()
  await settle()
  await page.getByRole('textbox', { name: 'Review body' }).fill('Draft kept')
  await page.keyboard.press('Escape')
  await settle()
  const overlay = page.locator('.ReviewOverlay')
  assert((await overlay.count()) === 0, 'Escape closes the review overlay')
  // Reopened, Escape still closes it (Primer's handler, as on github.com), three times over.
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: 'Submit review' }).click()
    await settle()
    if (i === 0) {
      assert((await page.getByRole('textbox', { name: 'Review body' }).inputValue()) === 'Draft kept', 'draft restored')
      assert(await page.getByRole('radio', { name: 'Confirm' }).isEnabled(), 'confirm radio enabled')
    }
    await page.keyboard.press('Escape')
    await settle()
    assert((await overlay.count()) === 0, `Escape closes the reopened overlay (${i + 1})`)
  }
})

await check('submit a review: request changes with the comments (the outdated one marked)', async () => {
  if (!(await page.locator('.ReviewForm').isVisible())) await page.locator('.ReviewButton').click()
  await settle()
  await page.getByRole('textbox', { name: 'Review body' }).fill('Please address these.')
  await page.getByRole('radio', { name: 'Request changes' }).check()
  await page.locator('.ReviewForm-submit').click()
  await settle(800)
  const md = await page.locator('.SubmittedDialog pre').innerText()
  assert(md.includes('Changes requested'), 'headline')
  assert(md.includes('(whole file)') && md.includes('line 18 (old/deleted side)'), 'both comments')
  assert(/line 17 \(old\/deleted side\) · id `stale001` · outdated/.test(md) && md.includes('(Outdated: the code changed'), 'the outdated comment says so')
  assert(!md.includes('gh-prv-local reply'), 'an export does not offer `reply` (its threads are in the browser)')
  assert((md.match(/· outdated/g) ?? []).length === 1 && /· id `[a-z0-9]+`\n/.test(md), 'the others carry their id only')
  assert(md.includes('Please address these.'), 'summary')
  assert((await page.locator('.ReviewForm').count()) === 0, 'the review popup closed (it would cover the dialog)')
})

await check('earlier reviews: threads stay on their lines, follow moved code, are Outdated when it changed, resolve', async () => {
  await page.locator('.SubmittedDialog').getByRole('button', { name: 'Close' }).click()
  await settle()
  const state = () =>
    page.evaluate(() => {
      const s = window.__prv.getState()
      return { drafts: s.drafts.length, threads: s.threads.map((t) => ({ id: t.id, line: t.line, round: t.round, resolved: !!t.resolved, body: t.body })), outdated: s.outdated }
    })
  let s = await state()
  assert(s.drafts === 0 && s.threads.length === 3 && s.threads.every((t) => t.round === 1), `submitted comments became threads: ${JSON.stringify(s)}`)
  assert((await first().locator('.ReviewThread').count()) === 2, 'the two threads whose code is there are on the diff')
  assert(!(await first().locator('.ReviewThread').first().innerText()).includes('Pending'), 'a thread is not pending')
  assert((await page.getByRole('button', { name: 'Open comments panel' }).innerText()).includes('3'), 'the counter counts unresolved threads')
  // The next round, with the code changed under the comments: the line comment's code is one line
  // further up, and a second line comment's code is gone.
  await page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('prv:state:'))
    const st = JSON.parse(localStorage.getItem(key))
    const line = st.threads.find((t) => t.body.includes('SuppressLint'))
    line.line -= 1
    st.threads.push({ ...line, id: 'gone0001', snippet: ['-this code was rewritten'], body: 'About code that changed', context: null })
    localStorage.setItem(key, JSON.stringify(st))
  })
  await openExport(page, file, { query: '?diff=split', settings: { treeVisible: false }, clear: false })
  s = await state()
  assert(s.threads.find((t) => t.body.includes('SuppressLint')).line === 18, `the thread followed its code back to line 18: ${JSON.stringify(s.threads)}`)
  assert(s.outdated.gone0001 === true, `the thread whose code changed is outdated: ${JSON.stringify(s.outdated)}`)
  assert((await first().locator('.ReviewThread').count()) === 2, 'the outdated thread is not on the new code')
  assert((await first().locator('tr.diff-comment-row .ReviewThread').count()) === 1, 'the moved thread is on its line')
  await page.getByRole('button', { name: 'Open comments panel' }).click()
  await settle()
  const item = page.locator('.CommentsPanel-list li').filter({ hasText: 'About code that changed' })
  assert((await item.innerText()).includes('Outdated'), 'Outdated label in the panel')
  await item.locator('.CommentsPanel-item').click()
  await settle()
  assert((await item.locator('.CommentsPanel-code').innerText()).includes('this code was rewritten'), 'the panel shows the code it was made on')
  await item.getByRole('button', { name: 'Resolve conversation' }).click()
  await settle()
  assert((await page.locator('.CommentsPanel-list li').count()) === 3, 'Unresolved leaves the resolved thread out')
  await page.getByRole('button', { name: 'All', exact: true }).click()
  await settle()
  assert((await item.innerText()).includes('Resolved'), 'All shows it as resolved')
  await page.getByRole('button', { name: 'Close comments panel' }).first().click()
  // On the diff: resolve folds the thread to one line, which opens it again.
  const thread = first().locator('tr.diff-comment-row')
  await thread.getByRole('button', { name: 'Resolve conversation' }).click()
  await settle()
  assert((await thread.locator('.ReviewThread').count()) === 0 && (await thread.locator('.ResolvedThread').count()) === 1, 'a resolved thread is folded')
  await thread.getByRole('button', { name: 'Show resolved conversation' }).click()
  await thread.getByRole('button', { name: 'Unresolve conversation' }).click()
  await settle()
  assert((await thread.locator('.ReviewThread').count()) === 1, 'unresolved again')
  await page.evaluate(() => window.__prv.getState().setTab('conversation'))
  await settle()
  const review = await page.locator('.TimelineItem[data-review="1"]').innerText()
  assert(/requested changes/.test(review) && review.includes('4 comments, 1 resolved, 2 outdated'), `the review is in the conversation: ${review}`)
  await page.evaluate(() => window.__prv.getState().setTab('files'))
})

await check('a suggestion block: the review says to replace the commented lines with exactly its content', async () => {
  await page.evaluate(() => {
    const st = window.__prv.getState()
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, startLine: null, body: 'Rename it:\n```suggestion\nval renamed = 1\n```', snippet: [] })
  })
  const review = () => page.evaluate(async () => {
    const st = window.__prv.getState()
    await st.submit('COMMENT', '')
    const md = window.__prv.getState().submitted.markdown
    window.__prv.setState({ submitted: null })
    return md
  })
  const md = await review()
  assert(md.includes('A ```suggestion block in a comment is a suggested change') && md.includes('with exactly the content of the block'), `the review explains suggestions: ${md.slice(0, 600)}`)
  assert(md.indexOf('A ```suggestion block') < md.indexOf('### 1.'), 'before the comments')
  await page.evaluate(() => {
    const st = window.__prv.getState()
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, startLine: null, body: 'No suggestion here: ```kotlin is not one', snippet: [] })
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, startLine: null, body: 'Plain ```suggestion in a sentence, and\n```kotlin\nval x = 1\n```', snippet: [] })
  })
  assert(!(await review()).includes('suggested change'), 'not said when no comment has one')
})

// ---------------- Widths (github.com's responsive behaviour, docs/reference.md) ----------------
await openExport(page, file, { query: '?diff=split', settings: { treeVisible: true }, wait: 1500 })
const width = async (w) => {
  await page.setViewportSize({ width: w, height: 900 })
  await page.evaluate(() => window.scrollTo(0, 0))
  await settle(500)
}
const dialogs = () => page.locator('[role="dialog"]').count()
const closeDialogs = async () => {
  // A tooltip on the focused button takes the first Escape (Primer).
  for (let i = 0; i < 3 && (await dialogs()); i++) {
    await page.keyboard.press('Escape')
    await settle(300)
  }
}

await check('no horizontal overflow from 320px to 2560px', async () => {
  for (const w of [2560, 1920, 1440, 1100, 1024, 900, 767, 600, 375, 320]) {
    await width(w)
    const sw = await page.evaluate(() => document.documentElement.scrollWidth)
    assert(sw <= w, `${w}px: page is ${sw}px wide`)
  }
})

await check('the file tree scrolls to its last file wherever the page is scrolled', async () => {
  // Two windows: one shorter than the tree, one a little taller than it and the toolbar (the tree
  // then needs no scrolling but must not hang below the window).
  await width(1280)
  const tree = await page.evaluate(() => document.querySelector('.FileTree').scrollHeight)
  for (const h of [Math.max(160, Math.min(400, tree - 60)), tree + 5 + 60]) {
    await page.setViewportSize({ width: 1280, height: h })
    await settle(300)
    const end = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)
    const top = await page.evaluate(() => Math.round(document.querySelector('.FileTreePane').getBoundingClientRect().top + scrollY))
    assert(end > top + 400, `${h}px: the page is too short to scroll (${end})`)
    // At the top (only when the pane starts inside the window), where the pane sticks, past it, at the end.
    for (const y of [...(top < h - 80 ? [0] : []), top - 60, top + 200, end]) {
      await page.evaluate((y) => scrollTo(0, y), y)
      await settle(300)
      const at = await page.evaluate(() => {
        const pane = document.querySelector('.FileTreePane')
        const files = document.querySelectorAll('.FileTreePane .FileTree-file')
        // The tree's own scrolling (the part of the pane that scrolls), never the page's.
        for (let el = files[files.length - 1].parentElement; el && pane.contains(el); el = el.parentElement) el.scrollTop = el.scrollHeight
        const last = files[files.length - 1].getBoundingClientRect()
        const hit = document.elementFromPoint(last.left + last.width / 2, last.top + last.height / 2)
        return { bottom: Math.round(last.bottom), pane: Math.round(pane.getBoundingClientRect().bottom), win: innerHeight, hit: !!hit?.closest('.FileTree-file'), y: Math.round(scrollY) }
      })
      const where = `${h}px window, page at ${at.y}`
      assert(at.y === Math.round(y), `${where}: the page moved from ${y}`)
      assert(at.pane <= at.win, `${where}: the pane ends at ${at.pane}px`)
      assert(at.bottom <= at.win, `${where}: the last file ends at ${at.bottom}px`)
      assert(at.hit, `${where}: the last file is covered`)
    }
  }
})

await check('under 1076px the file tree opens as a "Files" dialog and closes on selection', async () => {
  await width(1100)
  assert(await page.locator('.FileTreePane').count() === 1, 'tree beside the diffs at 1100px')
  await width(900)
  assert(await page.locator('.FileTreePane').count() === 0, 'no tree pane at 900px')
  await page.getByRole('button', { name: 'Expand file tree' }).click()
  await settle()
  // The sheet slides in: measured once it has come to rest (a busy machine takes longer).
  const sheet = page.getByRole('dialog', { name: 'Files' })
  let box = await sheet.boundingBox()
  for (let i = 0; i < 20 && box && box.x !== 0; i++) {
    await settle(150)
    box = await sheet.boundingBox()
  }
  assert(box && box.x === 0 && Math.round(box.width) === 640, `left sheet 640px, got ${JSON.stringify(box)}`)
  await page.getByRole('dialog').getByRole('treeitem', { name: 'BasicReadMoreTextLayoutTest.kt' }).click()
  await settle(800)
  assert((await dialogs()) === 0, 'dialog closed')
  assert((await page.evaluate(() => window.scrollY)) > 0, 'scrolled to the file')
})

await check('side panel: docked width follows the window, a dialog under 1012px', async () => {
  const open = async () => {
    await page.getByRole('button', { name: 'Open comments panel' }).click()
    await settle()
  }
  // Earlier checks narrowed the window, which lowers the panel width for this page (Primer): reload.
  await width(1920)
  await page.reload({ waitUntil: 'load' })
  await settle(1500)
  for (const [w, expected] of [[1920, 547], [1440, 484], [1300, 453]]) {
    await width(w)
    await open()
    const got = await page.locator('.SidePanel').evaluate((e) => Math.round(e.getBoundingClientRect().width))
    assert(got === expected, `${w}px: panel ${got}px, expected ${expected}px`)
    await page.locator('.SidePanel').getByRole('button', { name: 'Close comments panel' }).click()
    await settle(300)
  }
  // Like Primer on github.com: narrowing the window lowered the width, widening keeps it.
  await width(1920)
  await open()
  const panelWidth = () => page.locator('.SidePanel').evaluate((e) => Math.round(e.getBoundingClientRect().width))
  assert((await panelWidth()) === 453, `kept the narrower width at 1920px, got ${await panelWidth()}`)
  const handle = page.locator('.SidePanel').getByRole('slider', { name: 'Draggable pane splitter' })
  await handle.dblclick()
  await settle(300)
  assert((await handle.getAttribute('aria-valuenow')) === '544' && (await panelWidth()) === 547, 'double-click resets to 544px')
  await handle.focus()
  await page.keyboard.press('ArrowLeft')
  await settle(300)
  assert((await handle.getAttribute('aria-valuenow')) === '541', 'arrow key resizes by 3px')
  await handle.dblclick()
  await settle(300)
  await page.locator('.SidePanel').getByRole('button', { name: 'Close comments panel' }).click()
  // Docked at 1440px: hidden while the window is narrower than 1012px, docked again after; with
  // it docked the tree stays beside the diffs down to 1044px (not 1076px).
  await width(1440)
  await open()
  await width(1050)
  assert(await page.locator('.FileTreePane').count() === 1, 'tree beside at 1050px with the panel docked')
  await width(1043)
  assert(await page.locator('.FileTreePane').count() === 0, 'tree in a dialog at 1043px')
  await width(900)
  assert((await dialogs()) === 0 && !(await page.locator('.SidePanel').isVisible()), 'docked panel hidden at 900px')
  assert((await page.locator('.SidePanel').count()) === 1, 'still mounted while hidden (keeps an edit)')
  assert(await page.getByRole('button', { name: 'Open comments panel' }).isVisible(), 'a hidden panel reads as closed')
  await width(1440)
  assert(await page.locator('.SidePanel').isVisible(), 'docked again at 1440px')
  // Hidden, then its toggle: it opens as a dialog.
  await width(900)
  await page.getByRole('button', { name: 'Open comments panel' }).click()
  await settle()
  assert((await dialogs()) === 1, 'opens as a dialog')
  await closeDialogs()
  await width(1440)
  assert((await page.locator('.SidePanel').count()) === 0, 'replaced by the dialog, so closed after it')
  // Opened narrow: a dialog, and it stays one when the window widens.
  await width(900)
  await open()
  assert((await dialogs()) === 1 && (await page.locator('.SidePanel').count()) === 0, 'dialog at 900px')
  await width(1440)
  assert((await dialogs()) === 1 && (await page.locator('.SidePanel').count()) === 0, 'still a dialog at 1440px')
  await closeDialogs()
  assert((await dialogs()) === 0, 'Escape closes it')
})

await check('labels shorten under 816px and controls move into "More options" at 544px', async () => {
  await width(816)
  assert(await page.getByRole('button', { name: 'Submit review' }).isVisible(), 'Submit review at 816px')
  await width(815)
  assert(await page.getByRole('button', { name: 'Review', exact: true }).isVisible(), 'Review at 815px')
  await width(375)
  const toolbar = page.locator('.ChangesToolbar')
  assert(!(await toolbar.getByRole('button', { name: 'All commits' }).isVisible()), 'All commits moved')
  await toolbar.getByRole('button', { name: 'More options' }).click()
  await settle()
  const items = await page.getByRole('menuitem').allInnerTexts()
  assert(['Comments', 'All commits', 'Settings'].every((t) => items.some((i) => i.includes(t))), `menu: ${items.join(', ')}`)
  await page.getByRole('menuitem', { name: 'All commits' }).click()
  await settle()
  assert(await page.getByRole('dialog', { name: 'Select commits to view' }).isVisible(), 'commit picker from the menu')
  await page.getByRole('button', { name: 'Cancel' }).click()
  await settle(300)
})

await check('under 768px: compact file header, its menu offers the hidden actions, fullscreen review', async () => {
  await width(700)
  const header = page.locator('.DiffFileHeader').first()
  assert(!(await header.getByRole('button', { name: 'Comment on this file' }).isVisible()), 'comment button hidden')
  await header.getByRole('button', { name: 'More options' }).click()
  await settle()
  await page.getByRole('menuitem', { name: 'Comment on this file' }).click()
  await settle()
  assert(await page.getByText('Add a comment on this file').isVisible(), 'file comment form from the menu')
  await page.getByRole('button', { name: 'Cancel' }).first().click()
  await settle(300)
  await width(500)
  await page.getByRole('button', { name: 'Review', exact: true }).click()
  await settle(700)
  const box = await page.locator('.ReviewOverlay').boundingBox()
  assert(box && box.x === 0 && Math.round(box.width) === 500, `fullscreen review, got ${JSON.stringify(box)}`)
  assert(await page.evaluate(() => document.activeElement?.tagName === 'TEXTAREA'), 'starts in the text box')
  await page.keyboard.press('Escape')
  await settle(300)
})

await check('the title and the tabs stay put when switching tabs (1920px)', async () => {
  await width(1920)
  const at = []
  for (const tab of ['files', 'conversation', 'commits', 'checks']) {
    await page.evaluate((t) => window.__prv.getState().setTab(t), tab)
    await settle(300)
    at.push(await page.evaluate(() => [document.querySelector('.PullHeader-title'), document.querySelector('.TabNav-link')].map((e) => Math.round(e.getBoundingClientRect().left)).join(',')))
  }
  assert(new Set(at).size === 1, `positions per tab: ${at.join(' | ')}`)
  await page.evaluate(() => window.__prv.getState().setTab('files'))
  await width(1440)
})

await check("native views (fake bridge): a commit's title opens Files changed for that commit", async () => {
  const native = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  await native.addInitScript({ path: fileURLToPath(new URL('./fake-native.js', import.meta.url)) })
  const p = await native.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(exportUrl(file), { waitUntil: 'load' })
  await p.waitForTimeout(1500)
  await p.getByRole('link', { name: /^Commits/ }).click()
  await p.waitForTimeout(400)
  const title = p.locator('a.CommitRow-title').first()
  const sha = await p.locator('a.CommitRow-sha').first().textContent()
  // While the commit loads (slowed down here), the Commits tab stays under the progress bar, like
  // github.com: Files changed never shows the previous diff as if it were the commit's.
  await p.evaluate(() => (window.__prvSlowRange = 1200))
  await title.click()
  await p.waitForTimeout(600)
  const during = await p.evaluate(() => ({ tab: window.__prv.getState().tab, bar: !!document.querySelector('.ProgressBar:not(.is-done)'), rows: document.querySelectorAll('.CommitRow').length }))
  assert(during.tab === 'commits' && during.bar && during.rows > 0, `while loading: ${JSON.stringify(during)}`)
  await p.waitForTimeout(1200)
  const state = await p.evaluate(() => ({ tab: window.__prv.getState().tab, from: window.__prv.getState().range.from }))
  assert(state.tab === 'files' && state.from?.startsWith(sha.trim()), `after loading: ${JSON.stringify(state)}`)
  assert((await p.locator('.CommitPicker-button').textContent()).trim() === sha.trim(), 'the commit picker shows the commit')
  await p.waitForTimeout(500)
  assert(!(await p.locator('.ProgressBar').count()), 'the progress bar is gone once loaded')
  await p.evaluate(() => (window.__prvSlowRange = 0))
  // The conversation timeline links its commits too.
  await p.getByRole('link', { name: /^Conversation/ }).click()
  await p.waitForTimeout(400)
  assert((await p.locator('.TimelineItem-commitTitle a.Link--secondary, .TimelineItem-sha a.Link--secondary').count()) >= 2, 'timeline commit links')
  await native.close()
})

await check('Confirm: an approval for the agent, or with --publish a push and a pull request (fake bridge)', async () => {
  for (const publish of [false, true]) {
    const native = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
    await native.addInitScript({ path: fileURLToPath(new URL('./fake-native.js', import.meta.url)) })
    await native.addInitScript((v) => (window.__prvPublish = v), publish)
    const p = await native.newPage()
    p.on('pageerror', (e) => errors.push(e.message))
    await p.goto(exportUrl(file), { waitUntil: 'load' })
    await p.waitForTimeout(1500)
    await p.getByRole('link', { name: /^Conversation/ }).click()
    await p.waitForTimeout(300)
    const merge = (await p.locator('.MergeBox').getByRole('button', { name: /Confirm/ }).textContent()).trim()
    assert(merge === (publish ? 'Confirm and create pull request' : 'Confirm'), `merge box: ${merge}`)
    await p.locator('.MergeBox').getByRole('button', { name: /Confirm/ }).click()
    await p.waitForTimeout(500)
    const form = p.locator('.ReviewForm')
    const caption = await form.getByRole('radio', { name: 'Confirm' }).evaluate((r) => r.closest('[class*="FormControl"]')?.parentElement?.textContent ?? '')
    const titled = await form.getByRole('textbox', { name: 'Title' }).count()
    const button = (await form.locator('.ReviewForm-submit').textContent()).trim()
    if (publish) {
      assert(/Push .+ and open a pull request into/.test(caption), `caption: ${caption}`)
      assert(titled === 1 && button.startsWith('Confirm and create pull request'), `title field ${titled}, button ${button}`)
    } else {
      assert(/approve these changes\. Nothing is pushed\./.test(caption), `caption: ${caption}`)
      assert(titled === 0 && button.startsWith('Submit review'), `title field ${titled}, button ${button}`)
    }
    await native.close()
  }
  // An export: the approval ends the review and asks for no pull request.
  const p = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  p.on('pageerror', (e) => errors.push(e.message))
  await openExport(p, file, { wait: 1500 })
  // Uncommitted changes in the working tree: the form and the result say they are not in the branch.
  await p.evaluate(() => window.__prv.setState((st) => ({ snapshot: { ...st.snapshot, dirty: true } })))
  await p.getByRole('button', { name: 'Submit review' }).click()
  await p.waitForTimeout(300)
  await p.getByRole('radio', { name: 'Confirm' }).check()
  await p.waitForTimeout(200)
  assert(/You have uncommitted changes\./.test(await p.locator('.ReviewForm').innerText()), 'uncommitted warning')
  await p.locator('.ReviewForm-submit').click()
  await p.waitForTimeout(800)
  const md = await p.locator('.SubmittedDialog pre').innerText()
  assert(/# Pull request preview: Confirmed/.test(md) && /nothing was pushed\. Pushing or opening a pull request is not part of this approval/.test(md), md.slice(0, 300))
  assert(!/push `|open the pull request into/.test(md), 'no instruction to push or open a pull request')
  assert(/The working tree has uncommitted changes\./.test(md), 'uncommitted note in the result')
  await p.close()
})

await check('image files: added or deleted alone, changed in 2-up, Swipe and Onion Skin; sizes in the header', async () => {
  const images = process.argv[3]
  if (!images) return // no second export given
  const ip = await ctx.newPage()
  await openExport(ip, images, { settings: { treeVisible: false } })
  const changed = ip.locator('.DiffEntry', { has: ip.locator('.ImageDiff-modes') }).first()
  await changed.scrollIntoViewIfNeeded()
  await ip.waitForTimeout(600)
  const loaded = (sel) => changed.locator(sel).evaluateAll((imgs) => imgs.every((i) => i.complete && i.naturalWidth > 0) && imgs.length)
  assert((await loaded('.ImageDiff-twoUp img')) === 2, '2-up shows both images')
  assert(/W: \d+px \| H: \d+px/.test(await changed.locator('.ImageDiff-meta').first().textContent()), 'sizes under the images')
  await changed.getByRole('radio', { name: 'Swipe' }).click()
  await ip.waitForTimeout(300)
  const slider = changed.getByRole('slider')
  await slider.focus()
  await ip.keyboard.press('ArrowRight')
  assert((await slider.getAttribute('aria-valuenow')) === '5', 'the swipe handle moves with the arrow keys')
  await changed.getByRole('radio', { name: 'Onion Skin' }).click()
  await changed.locator('input[type=range]').fill('30')
  const opacity = await changed.locator('.ImageDiff-frame--added').evaluate((e) => getComputedStyle(e).opacity)
  assert(opacity === '0.3', `onion skin opacity ${opacity}`)
  const sizes = await ip.locator('.DiffFileHeader-size').allTextContents()
  assert(sizes.length > 0 && sizes.every((t) => /^-?[\d.]+ (Bytes?|KB|MB|GB)$/.test(t)), `header sizes: ${sizes.join(', ')}`)
  await ip.close()
})

await check('native views (fake bridge): checks list beside the log, stacked at 768px and below', async () => {
  const native = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' })
  await native.addInitScript({ path: fileURLToPath(new URL('./fake-native.js', import.meta.url)) })
  const p = await native.newPage()
  p.on('pageerror', (e) => errors.push(e.message))
  await p.goto(exportUrl(file), { waitUntil: 'load' })
  await p.waitForTimeout(1500)
  await p.getByRole('link', { name: /^Checks/ }).click()
  await p.waitForTimeout(500)
  const layout = () =>
    p.evaluate(() => {
      const side = document.querySelector('.Checks-sidebar').getBoundingClientRect()
      const main = document.querySelector('.Checks-main').getBoundingClientRect()
      return { side: Math.round(side.width), stacked: main.top >= side.bottom - 1 }
    })
  let l = await layout()
  assert(!l.stacked && l.side === Math.round((1440 - 64) / 3), `1440px: ${JSON.stringify(l)}`)
  await p.setViewportSize({ width: 769, height: 900 })
  await p.waitForTimeout(300)
  assert(!(await layout()).stacked, 'side by side at 769px')
  await p.setViewportSize({ width: 768, height: 900 })
  await p.waitForTimeout(300)
  l = await layout()
  assert(l.stacked, `stacked at 768px: ${JSON.stringify(l)}`)
  await native.close()
})

await check('no request left the file (no host contacted)', async () => {
  assert(external.length === 0, `requested: ${[...new Set(external)].slice(0, 5).join(', ')}`)
})

console.log(results.join('\n'))
console.log(errors.length ? `console errors:\n${errors.join('\n')}` : 'no console errors')
await browser.close()
process.exit(failed || errors.length ? 1 : 0)
