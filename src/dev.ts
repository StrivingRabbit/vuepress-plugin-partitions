import fs from 'fs-extra'
import path from 'path'
import configure from './configure'
import { loadOptions, normalizeOptions } from './options'
import type { SidebarPage, SiteConfig } from './vuepress'

export interface DevEntry {
  site: string
  path: string
}

interface DevPage extends SidebarPage {
  relativePath?: string
}

interface DevOptions {
  port?: number
  host?: string
  open?: boolean
  cache?: false
  clearScreen: false
}

interface DevApp {
  siteConfig: SiteConfig & { patterns?: string[]; devServer?: { openPage?: string } }
  themeConfig?: SiteConfig['themeConfig']
  pages: DevPage[]
  themeAPI: { layoutComponentMap: { NotFound: { path: string } } }
  getSiteData(): { pages: SidebarPage[]; partitionDevEntries?: DevEntry[] }
  resolvePages(): Promise<void>
  process(): Promise<void>
  dev(): Promise<void>
  devProcess: { port: number; displayHost: string; pagesWatcher: { add(pattern: string): void } }
}

export function parseDevArgs(args: string[]): { sites: string[]; flags: DevOptions } {
  const sites = new Set<string>()
  const flags: DevOptions = { clearScreen: false }
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]
    if (arg === '--open') flags.open = true
    else if (arg === '--no-cache') flags.cache = false
    else if (arg === '-p' || arg === '--port' || arg.startsWith('--port=')) {
      const port = Number(arg.startsWith('--port=') ? arg.slice(7) : args[++i])
      if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('port must be an integer between 1 and 65535')
      flags.port = port
    } else if (arg === '--host' || arg.startsWith('--host=')) {
      const host = arg.startsWith('--host=') ? arg.slice(7) : args[++i]
      if (!host || host.startsWith('-')) throw new Error('--host requires a hostname or IP address')
      flags.host = host
    } else if (arg.startsWith('-')) throw new Error(`Unknown dev option: ${arg}`)
    else sites.add(arg)
  }
  if (!sites.size) throw new Error('Select at least one site: docs-partitions dev <site> [sites...]')
  return { sites: [...sites], flags }
}

export function devPatterns(patterns: string[], sections: string[], sites: string[]): string[] {
  const excluded = sections.filter(site => !sites.includes(site)).map(site => `!${site}/**`)
  // 排除根页面及未独立分区的目录，保留原配置对所选目录内页面的筛选规则。
  if (!sites.includes('home')) excluded.push(`!./!(${sites.join('|')})/**`, '!*.{md,vue}')
  return [...patterns, ...excluded, '!**/_sidebar.md']
}

export function getDevEntries(pages: DevPage[], sites: string[], getSite: (file: string) => string): DevEntry[] {
  return sites.flatMap(site => {
    const ownedPages = pages.filter(page => getSite(page.relativePath || page.regularPath.replace(/^\//, '')) === site)
    const indexPath = site === 'home' ? '/' : `/${site}/`
    const entry = ownedPages.find(page => page.regularPath === indexPath) || ownedPages[0]
    return entry ? [{ site, path: entry.path }] : []
  })
}

export function queueDevReload(reload: () => Promise<void>, reportError: (error: unknown) => void): () => Promise<void> {
  let running: Promise<void> | undefined
  let pending = false
  return () => {
    pending = true
    if (!running) {
      running = Promise.resolve().then(async () => {
        while (pending) {
          pending = false
          try {
            await reload()
          } catch (error) {
            reportError(error)
          }
        }
        running = undefined
      })
    }
    return running
  }
}

export async function dev(args: string[] = []): Promise<void> {
  const { sites, flags } = parseDevArgs(args)
  process.env.NODE_ENV = 'development'
  const root = process.cwd()
  const options = normalizeOptions(loadOptions(root), root)
  for (const site of sites) {
    if (!options.sites.includes(site)) throw new Error(`Unknown site: ${site}; choose ${options.sites.join(', ')}`)
  }
  const vuepress = require(require.resolve('vuepress', { paths: [root] })) as {
    createApp(options: Omit<DevOptions, 'cache'> & { sourceDir: string; temp: string; dest: string; cache?: string }): DevApp
  }
  fs.ensureDirSync(options.workspace)
  const temp = fs.mkdtempSync(path.join(options.workspace, 'dev-'))
  const clean = () => fs.removeSync(temp)
  process.once('exit', clean)
  // VuePress 1 的 dev server 没有统一的关闭 API。
  process.once('SIGINT', () => process.exit(130))
  process.once('SIGTERM', () => process.exit(143))
  const { cache, ...appFlags } = flags
  const app = vuepress.createApp({
    ...appFlags,
    sourceDir: options.source,
    temp,
    dest: path.join(temp, 'output'),
    // --no-cache 从空缓存启动，避免清空其他 VuePress 进程共用的缓存。
    ...(cache === false ? { cache: path.join(temp, 'cache') } : {}),
  })
  let sidebarPages: SidebarPage[] = []
  const resolvePages = app.resolvePages.bind(app)
  const destination = path.relative(options.source, options.destination).split(path.sep).join('/')
  // VuePress 在增删文档及配置更新时重新调用 resolvePages。
  app.resolvePages = async () => {
    if ((app.siteConfig.base || '/') !== options.base) throw new Error(`VuePress base does not match partition base ${options.base}`)
    // 部分主题的 404 会跳回首页，而分区开发时首页可能没有加载。
    app.themeAPI.layoutComponentMap.NotFound.path = path.join(__dirname, 'devNotFound.js')
    app.themeConfig = app.siteConfig.themeConfig = configure.adaptSidebars(app.themeConfig, sites, options, sidebarPages)
    app.siteConfig.patterns = devPatterns(app.siteConfig.patterns || ['**/*.md', '**/*.vue'], options.sections, sites)
    if (destination && destination !== '..' && !destination.startsWith('../')) {
      const escaped = destination.replace(/([*?()[\]{}!+@])/g, '\\$1')
      app.siteConfig.patterns.push(`!${escaped}/**`)
    }
    await resolvePages()
  }
  const getSiteData = app.getSiteData.bind(app)
  app.getSiteData = () => {
    const data = getSiteData()
    const paths = new Set(data.pages.map(page => page.path))
    for (const page of sidebarPages) {
      if (!paths.has(page.path)) data.pages.push({ ...page, frontmatter: { layout: 'NotFound', search: false } })
    }
    return { ...data, partitionDevEntries: getDevEntries(app.pages, sites, options.getSite) }
  }
  console.log(`Dev sites: ${sites.join(', ')}`)
  await app.process()
  const entries = getDevEntries(app.pages, sites, options.getSite)
  const href = (entry: DevEntry) => options.base.slice(0, -1) + entry.path
  for (const site of sites) {
    if (!entries.some(entry => entry.site === site)) console.warn(`No pages found for dev site: ${site}`)
  }
  if (flags.open && entries.length) {
    app.siteConfig.devServer = { ...app.siteConfig.devServer, openPage: href(entries[0]) }
  }
  const processApp = app.process.bind(app)
  // VuePress 1 不等待上一次文件变化触发的 process()，并发调用会重置同一份路由数据。
  app.process = queueDevReload(() => {
    sidebarPages = []
    return processApp()
  }, error => console.error('Failed to reload dev sites:', error))
  await app.dev()
  app.devProcess.pagesWatcher.add('**/*.vue')
  const { port, displayHost } = app.devProcess
  const host = displayHost.includes(':') ? `[${displayHost}]` : displayHost
  for (const entry of entries) console.log(`Dev ${entry.site}: http://${host}:${port}${href(entry)}`)
}
