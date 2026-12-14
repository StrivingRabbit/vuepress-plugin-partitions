import type Vue from 'vue'
import type { CreateElement } from 'vue'
import type { Route } from 'vue-router'
import type { DevEntry } from './dev'

interface DevLayout extends Vue {
  $route: Route
  $site: { partitionDevEntries?: DevEntry[] }
}

const devNotFound = {
  name: 'PartitionDevNotFound',
  render(this: DevLayout, h: CreateElement) {
    const entries = this.$site.partitionDevEntries || []
    return h('main', { class: 'theme-default-content' }, [
      h('h1', this.$route.path === '/' ? 'Dev sites' : '404'),
      entries.length ? h('ul', entries.map(({ site, path }) => h('li', { key: site }, [
        h('RouterLink', { props: { to: path } }, site),
      ]))) : h('p', 'No pages found in the selected sites.'),
    ])
  },
}

export = devNotFound
