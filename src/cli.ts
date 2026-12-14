#!/usr/bin/env node
import { build, preview } from './index'
import { dev } from './dev'

const help = `Usage: docs-partitions <command> [options]

Commands:
  build [sites...]       Build all sites, or selected sites (including missing baselines)
  dev <site> [sites...]  Run selected sites together in one VuePress dev server
  preview               Preview merged output at the configured base URL
  help [command]        Show help without loading project configuration

Build options:
  --changed             Build sites whose input fingerprints changed
  --jobs=N              Run N VuePress processes concurrently (default: 1)
  --heap-mb=N           Set each build process's Node heap limit in MB (default: Node default)
  --plan                Print the build plan without building or preparing files
  --prepare             Prepare temporary sources without compiling

Dev options:
  -p, --port=N          Starting port (VuePress default: 8080)
  --host=HOST           Bind to a specific host
  --open                Open the browser when ready
  --no-cache            Start with an empty, private VuePress cache

Preview options:
  --port=N              Starting port (default: PORT environment variable, or 3000)
                        If occupied, try the next port, up to 65535

General options:
  -h, --help            Show this help

Examples:
  docs-partitions build --changed
  docs-partitions build api component --jobs=2
  docs-partitions build --changed --plan
  docs-partitions dev api css --port=8081
  docs-partitions preview --port=3000
`

const [command, ...args] = process.argv.slice(2)
const commands = ['build', 'dev', 'preview']
Promise.resolve().then((): unknown => {
  if (!command || command === '-h' || command === '--help' || command === 'help') {
    if (command === 'help' && (args.length > 1 || (args.length && !commands.includes(args[0])))) throw new Error('Usage: docs-partitions help [build|dev|preview]')
    console.log(help)
    return
  }
  if (commands.includes(command) && args.some(arg => arg === '-h' || arg === '--help')) {
    console.log(help)
    return
  }
  if (command === 'build') return build(args)
  if (command === 'dev') return dev(args)
  if (command === 'preview') return preview(args)
  throw new Error(`Unknown command: ${command}\nRun docs-partitions --help for usage.`)
}).catch(error => {
  console.error(error instanceof Error ? error.message : String(error))
  if (command === 'dev') process.exit(1)
  process.exitCode = 1
})
