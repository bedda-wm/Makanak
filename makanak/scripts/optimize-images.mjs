/**
 * Generates responsive AVIF + WebP variants for the site's photography and
 * illustrations.
 *
 *   node scripts/optimize-images.mjs            # build missing/outdated variants
 *   node scripts/optimize-images.mjs --force    # rebuild everything
 *
 * Source files live in `assets-src/` and are never shipped. Output goes to
 * `src/assets/generated/`, which the app imports through `src/lib/images.js`.
 *
 * Per-asset settings below are tuned to how each image is actually rendered.
 * A background that is blurred or sits under a 90%-opacity overlay carries no
 * detail a viewer can resolve, so it is encoded small and soft; a sharp
 * foreground illustration keeps its resolution and a high quality floor.
 * Aspect ratios are never changed — `fit: 'inside'` only scales down, so
 * every crop, focal point and composition is preserved exactly.
 */
import { mkdir, readdir, readFile, writeFile, stat } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC_DIR = path.join(ROOT, 'assets-src')
const OUT_DIR = path.join(ROOT, 'src', 'assets', 'generated')
const FORCE = process.argv.includes('--force')

/**
 * widths  — variants to emit, capped at the source width (never upscaled).
 * avifQ   — AVIF quality (lower is smaller; AVIF holds up far below JPEG).
 * webpQ   — WebP quality.
 * blurred — rendered behind a CSS blur, so pre-softening costs nothing
 *           visually and compresses dramatically better.
 */
const ASSETS = {
  // ---- landing ----------------------------------------------------------
  // Full-bleed hero, rendered with blur-[8px] + scale-110 + dark overlay.
  // It is the LCP element, so it is tuned to be as small as possible.
  'hero-bg': { widths: [640, 960, 1280], avifQ: 52, webpQ: 68, blurred: true },
  // Sharp network graphic, object-contain at max 720px tall.
  'hero-map': { widths: [720, 1440], avifQ: 68, webpQ: 84 },
  // Isometric illustrations, object-contain at max 520px wide. Keep crisp.
  iso1: { widths: [520, 1040], avifQ: 58, webpQ: 80 },
  iso2: { widths: [520, 1040], avifQ: 66, webpQ: 84 },
  // Decorative fills behind the illustrations: object-cover in a ~520x360
  // rounded box, mostly hidden behind the illustration on top of it.
  iso1b: { widths: [560, 1100], avifQ: 60, webpQ: 74 },
  iso2b: { widths: [560, 1100], avifQ: 62, webpQ: 76 },
  'mid-banner': { widths: [768, 1500], avifQ: 50, webpQ: 72 },
  // Signup card background, object-cover inside the pricing card.
  signupb: { widths: [800, 1600], avifQ: 64, webpQ: 78 },

  // ---- auth -------------------------------------------------------------
  // Two full-viewport photos clipped into triangular halves, under black/25.
  signin_left: { widths: [960, 1920], avifQ: 44, webpQ: 64 },
  signin_right: { widths: [960, 1920], avifQ: 44, webpQ: 64 },

  // ---- valuation flow ---------------------------------------------------
  // Step backgrounds, full-bleed object-cover under a black/35 overlay.
  'pd-1': { widths: [768, 1600], avifQ: 44, webpQ: 64 },
  'pd-2': { widths: [768, 1600], avifQ: 44, webpQ: 64 },
  'pd-3': { widths: [768, 1600], avifQ: 44, webpQ: 64 },
  'pd-4': { widths: [768, 1600], avifQ: 44, webpQ: 64 },
  // Sits under a 92-95% opacity gradient — almost nothing shows through.
  'result-bg': { widths: [640, 1280], avifQ: 38, webpQ: 54, blurred: true },

  // ---- small UI ---------------------------------------------------------
  arrow: { widths: [534], avifQ: 55, webpQ: 80 },
  btn_google: { widths: [662], avifQ: 60, webpQ: 85 },
  btn_fb: { widths: [403], avifQ: 60, webpQ: 85 },
  underline: { widths: [456], avifQ: 72, webpQ: 90 },
  'light-bulb': { widths: [278], avifQ: 72, webpQ: 90 },
}

const bytes = (n) =>
  n > 1048576 ? `${(n / 1048576).toFixed(2)} MB` : `${Math.round(n / 1024)} KB`

async function findSource(name) {
  const files = await readdir(SRC_DIR)
  return files.find((f) => path.parse(f).name === name)
}

async function main() {
  if (!existsSync(SRC_DIR)) {
    console.error(
      `No source directory at ${SRC_DIR}.\n` +
        `The original photography is kept out of the repo. Restore it with:\n` +
        `  git checkout db67af4 -- makanak/src/assets\n` +
        `  mkdir -p makanak/assets-src && mv makanak/src/assets/*.{png,jpg,webp} makanak/assets-src/\n` +
        `then re-run this script.`,
    )
    process.exit(1)
  }
  await mkdir(OUT_DIR, { recursive: true })

  const manifest = {}
  let srcTotal = 0
  let outTotal = 0

  for (const [name, cfg] of Object.entries(ASSETS)) {
    const file = await findSource(name)
    if (!file) {
      console.warn(`  ! no source for "${name}" — skipped`)
      continue
    }
    const srcPath = path.join(SRC_DIR, file)
    const srcSize = (await stat(srcPath)).size
    srcTotal += srcSize

    const input = sharp(srcPath, { limitInputPixels: false })
    const meta = await input.metadata()
    const widths = [...new Set(cfg.widths.map((w) => Math.min(w, meta.width)))].sort(
      (a, b) => a - b,
    )

    const entry = {
      width: widths.at(-1),
      height: Math.round((widths.at(-1) / meta.width) * meta.height),
      avif: [],
      webp: [],
    }

    for (const w of widths) {
      for (const [fmt, quality] of [
        ['avif', cfg.avifQ],
        ['webp', cfg.webpQ],
      ]) {
        const outName = `${name}-${w}.${fmt}`
        const outPath = path.join(OUT_DIR, outName)

        if (!FORCE && existsSync(outPath)) {
          outTotal += (await stat(outPath)).size
          entry[fmt].push({ w, file: outName })
          continue
        }

        // `fit: inside` + `withoutEnlargement` scales down only and never
        // crops, so framing is identical to the original.
        let pipe = sharp(srcPath, { limitInputPixels: false })
          .rotate()
          .resize({ width: w, fit: 'inside', withoutEnlargement: true })

        // Pre-blurring an already-blurred background removes high-frequency
        // noise the encoder would otherwise spend bits on. Invisible on
        // screen because CSS blurs it far harder than this.
        if (cfg.blurred) pipe = pipe.blur(0.6)

        pipe =
          fmt === 'avif'
            ? pipe.avif({ quality, effort: 6, chromaSubsampling: '4:2:0' })
            : pipe.webp({ quality, effort: 6, smartSubsample: true })

        // Strips EXIF/ICC/XMP metadata by default (sharp keeps none unless
        // withMetadata() is called), so no camera or location data ships.
        const info = await pipe.toFile(outPath)
        outTotal += info.size
        entry[fmt].push({ w, file: outName })
      }
    }

    // Dominant colour, used as an instant placeholder behind the image so
    // the area is never an empty box while the photo downloads.
    const { dominant } = await sharp(srcPath, { limitInputPixels: false }).stats()
    entry.hasAlpha = Boolean(meta.hasAlpha)
    const hex = `#${[dominant.r, dominant.g, dominant.b]
      .map((c) => c.toString(16).padStart(2, '0'))
      .join('')}`
    entry.color = hex

    const made = widths.length * 2
    const newBytes = entry.webp
      .concat(entry.avif)
      .reduce((s, v) => s + (existsSync(path.join(OUT_DIR, v.file)) ? 0 : 0), 0)
    void newBytes
    console.log(
      `  ${name.padEnd(14)} ${String(meta.width).padStart(5)}x${String(meta.height).padEnd(5)} ` +
        `${bytes(srcSize).padStart(9)} -> ${made} variants  ${hex}`,
    )
    manifest[name] = entry
  }

  await writeFile(
    path.join(OUT_DIR, 'manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
  )

  console.log(
    `\n  sources ${bytes(srcTotal)}  ->  generated ${bytes(outTotal)}  ` +
      `(${(100 - (outTotal / srcTotal) * 100).toFixed(1)}% smaller across all variants)`,
  )
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
