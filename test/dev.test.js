const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs-extra')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const { parseDevArgs, devPatterns, getDevEntries, queueDevReload } = require('../lib/dev')
const devNotFound = require('../lib/devNotFound')

test('dev accepts several distinct sites and validates flags before startup', () => {
  assert.deepEqual(parseDevArgs(['css', '--port=8081', 'api', 'css', '--host', 'localhost', '--no-cache']), {
    sites: ['css', 'api'], flags: { clearScreen: false, port: 8081, host: 'localhost', cache: false },
  })
  assert.throws(() => parseDevArgs([]), /Select at least one site/)
  assert.throws(() => parseDevArgs(['api', '-p', '65536']), /port must be/)
  assert.throws(() => parseDevArgs(['api', '--host', '--open']), /requires a hostname/)
  assert.throws(() => parseDevArgs(['api', '--jobs=2']), /Unknown dev option/)
})

test('dev keeps original page patterns and excludes unselected sections, including home', () => {
  const base = ['**/*.md', '**/*.vue', '!drafts/**']
  assert.deepEqual(devPatterns(base, ['api', 'css', 'ai'], ['css', 'api']), [
    ...base, '!ai/**', '!./!(css|api)/**', '!*.{md,vue}', '!**/_sidebar.md',
  ])
  assert.deepEqual(devPatterns(base, ['api', 'css', 'ai'], ['home', 'api']), [...base, '!css/**', '!ai/**', '!**/_sidebar.md'])
})

test('unknown dev sites fail before loading VuePress or creating build directories', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'partitions-dev-'))
  t.after(() => fs.removeSync(root))
  fs.writeFileSync(path.join(root, 'docs-partitions.config.js'), 'module.exports = { sections: ["css"] }')
  const cli = path.join(__dirname, '../lib/cli.js')
  const result = spawnSync(process.execPath, [cli, 'dev', 'missing'], { cwd: root, encoding: 'utf8', timeout: 5000 })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /Unknown site: missing; choose home, css/)
  assert(!fs.existsSync(path.join(root, '.build')))
})

test('missing dev homepage lists real selected entry paths without redirecting', () => {
  const pages = [
    { path: '/css/color.html', regularPath: '/css/color.html' },
    { path: '/custom-css/', regularPath: '/css/' },
    { path: '/api/', regularPath: '/api/' },
  ]
  const entries = getDevEntries(pages, ['css', 'home'], file => file.split('/')[0])
  assert.deepEqual(entries, [{ site: 'css', path: '/custom-css/' }])
  const render = path => devNotFound.render.call({ $route: { path }, $site: { partitionDevEntries: entries } },
    (tag, data, children) => ({ tag, data, children }))
  assert.equal(render('/').children[0].data, 'Dev sites')
  assert.equal(render('/api/').children[0].data, '404')
  assert.deepEqual(render('/').children[1].data[0].children[0], {
    tag: 'RouterLink', data: { props: { to: '/custom-css/' } }, children: 'css',
  })
})

test('dev reloads coalesce overlapping changes and recover after a failed reload', async () => {
  let failFirst
  let calls = 0
  const errors = []
  const reload = queueDevReload(() => {
    calls++
    return calls === 1 ? new Promise((resolve, reject) => { failFirst = reject }) : Promise.resolve()
  }, error => errors.push(error.message))
  const first = reload()
  await Promise.resolve()
  assert.equal(reload(), first)
  assert.equal(reload(), first)
  assert.equal(calls, 1)
  failFirst(new Error('invalid config'))
  await first
  assert.equal(calls, 2)
  assert.deepEqual(errors, ['invalid config'])
  await reload()
  assert.equal(calls, 3)
})
