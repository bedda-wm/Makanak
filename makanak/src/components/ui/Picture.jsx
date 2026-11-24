import { getImage } from '../../lib/images'

/**
 * Drop-in replacement for an <img> that serves AVIF, then WebP, then falls
 * back to the widest WebP, picking a width from the viewport.
 *
 * Layout is deliberately unchanged: <picture> carries `display: contents`, so
 * it generates no box of its own and the <img> keeps inheriting sizing from
 * whatever wrapper it had before. Every caller's className, style, object-fit
 * and clip-path therefore behave exactly as they did with a bare <img>.
 *
 * `priority` marks the one image that is the LCP candidate on a given page:
 * it loads eagerly at high fetch priority. Everything else defers to
 * `loading="lazy"`, so below-the-fold photography costs nothing until the
 * viewer approaches it.
 */
export function Picture({
  name,
  alt = '',
  className = '',
  style,
  sizes = '100vw',
  priority = false,
  placeholder = true,
  ...rest
}) {
  const img = getImage(name)

  // A dominant-colour wash under the photo so the area reads as part of the
  // dark palette from the first paint instead of flashing an empty box.
  // Skipped for images with transparency, where it would show through.
  const background =
    placeholder && !img.hasAlpha ? { backgroundColor: img.color } : null

  return (
    <picture style={{ display: 'contents' }}>
      <source type="image/avif" srcSet={img.avifSrcSet} sizes={sizes} />
      <source type="image/webp" srcSet={img.webpSrcSet} sizes={sizes} />
      <img
        src={img.src}
        alt={alt}
        className={className}
        width={img.width}
        height={img.height}
        loading={priority ? 'eager' : 'lazy'}
        fetchPriority={priority ? 'high' : 'auto'}
        decoding={priority ? 'sync' : 'async'}
        style={background ? { ...background, ...style } : style}
        {...rest}
      />
    </picture>
  )
}

export default Picture
