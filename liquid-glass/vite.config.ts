import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import viteReact from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const root = import.meta.dirname

// 三个页面各自构建一份 IIFE 产物，由 package.json 的 build 脚本依次传入 PAGE。
const PAGE = process.env.PAGE || 'popup'
const target = {
  popup: { entry: 'src/main.tsx', out: 'dist-popup', name: 'LiquidGlassPopup', file: 'popup.js' },
  options: { entry: 'src/main-options.tsx', out: 'dist-options', name: 'LiquidGlassOptions', file: 'options.js' },
  history: { entry: 'src/main-history.tsx', out: 'dist-history', name: 'LiquidGlassHistory', file: 'history.js' },
}[PAGE] || { entry: 'src/main.tsx', out: 'dist-popup', name: 'LiquidGlassPopup', file: 'popup.js' }

export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  plugins: [tailwindcss(), viteReact()],
  resolve: {
    alias: { '@': resolve(root, '.') },
  },
  build: {
    outDir: target.out,
    emptyOutDir: true,
    lib: {
      entry: resolve(root, target.entry),
      name: target.name,
      formats: ['iife'],
      fileName: () => target.file,
    },
    rollupOptions: {
      output: { assetFileNames: `${PAGE}.[ext]` },
    },
  },
})
