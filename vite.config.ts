import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig, type Plugin } from 'vite'

/** The preview is a lone file, so links to other files are taken out. */
const previewPage: Plugin = {
  name: 'preview-page',
  transformIndexHtml: {
    order: 'pre',
    handler: (html) => html
      .replace(/\s*<link rel="(manifest|icon|apple-touch-icon)".*\/>/g, '')
      .replace('<title>Duekeeper</title>', `<title>Duekeeper preview</title>
    <meta name="claude:search" content="A clickable preview of a household subscription and recurring bill tracker, filled with sample data. Browse the dashboard, expenses, renewals, calendar and reports, and add, edit or import expenses. Deep green and white personal finance app, similar to SubZen." />`),
  },
}

// "preview" mode builds one self-contained HTML file that runs on sample data without a server.
export default defineConfig(({ mode }) => ({
  plugins: mode === 'preview' ? [react(), previewPage, viteSingleFile()] : [react()],
  define: { __PREVIEW__: JSON.stringify(mode === 'preview') },
  // Optional parts of jsPDF that this app never uses.
  resolve: { alias: Object.fromEntries(['html2canvas', 'canvg', 'dompurify'].map((name) => [name, fileURLToPath(new URL('./src/stub.ts', import.meta.url))])) },
  publicDir: mode === 'preview' ? false : 'public',
  build: { outDir: mode === 'preview' ? 'dist-preview' : 'dist/client', emptyOutDir: true },
}))
