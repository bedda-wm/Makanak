import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/**
 * Emits a `<link rel="preload">` for the hero background into index.html.
 *
 * Without it the request chain is: HTML -> JS bundle -> React render -> image.
 * The hero is the Largest Contentful Paint element, so waiting for the bundle
 * to download and execute before the image is even discovered costs roughly a
 * second on a mobile connection. The preload hands the URL to the browser in
 * the first response instead, so the image downloads alongside the bundle.
 *
 * It carries the full srcset, so the browser still picks the 640px variant on
 * a phone and the 1280px one on a desktop — the preload never forces the large
 * file onto small screens.
 */
function heroPreload() {
  return {
    name: 'makanak-hero-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        if (!ctx.bundle) return html
        const variants = Object.keys(ctx.bundle)
          .filter((f) => /hero-bg-\d+-[\w-]+\.avif$/.test(f))
          .map((f) => ({ w: Number(f.match(/hero-bg-(\d+)-/)[1]), url: `/${f}` }))
          .sort((a, b) => a.w - b.w)
        if (!variants.length) return html

        const srcset = variants.map((v) => `${v.url} ${v.w}w`).join(', ')
        const tag =
          `<link rel="preload" as="image" type="image/avif" ` +
          `imagesrcset="${srcset}" imagesizes="100vw" fetchpriority="high">`
        return html.replace('</head>', `    ${tag}\n  </head>`)
      },
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), heroPreload()],
  server: {
    port: 5173,
    strictPort: true,
  },
})
