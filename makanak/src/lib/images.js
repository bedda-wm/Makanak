/**
 * Resolves the responsive AVIF/WebP variants produced by
 * `scripts/optimize-images.mjs` to their hashed production URLs.
 *
 * Vite rewrites every file under `assets/generated/` to a content-hashed URL at
 * build time, so the manifest stores plain filenames and this module maps them
 * to the real URLs. Nothing here downloads an image — these are URL strings
 * only; the browser fetches a file when an <img> or <source> actually selects
 * it, which is what makes per-page backgrounds load on demand.
 */
import manifest from '../assets/generated/manifest.json'

const urls = import.meta.glob('../assets/generated/*.{avif,webp}', {
  eager: true,
  query: '?url',
  import: 'default',
})

const urlFor = (file) => urls[`../assets/generated/${file}`]

const srcSet = (variants) =>
  variants.map((v) => `${urlFor(v.file)} ${v.w}w`).join(', ')

/**
 * @param {string} name key from the generated manifest, e.g. 'hero-bg'
 * @returns {{src: string, avifSrcSet: string, webpSrcSet: string,
 *            width: number, height: number, color: string, hasAlpha: boolean}}
 */
export function getImage(name) {
  const entry = manifest[name]
  if (!entry) {
    throw new Error(
      `Unknown image "${name}". Add it to ASSETS in scripts/optimize-images.mjs ` +
        `and re-run \`npm run images\`.`,
    )
  }
  return {
    // Widest WebP is the <img> fallback: every browser that reaches it
    // supports WebP, and browsers that support AVIF never get this far.
    src: urlFor(entry.webp.at(-1).file),
    avifSrcSet: srcSet(entry.avif),
    webpSrcSet: srcSet(entry.webp),
    width: entry.width,
    height: entry.height,
    color: entry.color,
    hasAlpha: entry.hasAlpha,
  }
}

export { manifest }
