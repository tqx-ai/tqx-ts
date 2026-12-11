import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import type { Plugin, InlineConfig } from 'vite'

export const factorUiRoot = fileURLToPath(new URL('../src/ui/qube/factor/', import.meta.url))

const productionBoundary: Plugin = {
  name: 'tqx-factor-production-boundary',
  apply: 'build',
  generateBundle() {
    for (const id of this.getModuleIds()) {
      if (
        /(?:\/src\/ui\/qube\/factor\/dev\/|\/adapters\/fixture\.|\/auth\/|\/gateway\.|\/server\.|\/tools\/)/.test(
          id,
        )
      )
        this.error('Server or development code entered the production App bundle')
    }
  },
}

export function factorViteConfig(): InlineConfig {
  return {
    configFile: false,
    root: factorUiRoot,
    cacheDir: fileURLToPath(new URL('../node_modules/.vite/factor/', import.meta.url)),
    publicDir: false,
    envDir: false,
    logLevel: 'warn',
    plugins: [vue(), viteSingleFile(), productionBoundary],
    build: { target: 'es2023', sourcemap: false, write: false },
  }
}
