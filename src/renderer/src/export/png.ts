import { getSvgDimensions, normalizeSvg } from './svg'

export type PngScale = 1 | 2 | 4

export interface ExportPngOptions {
  scale?: PngScale
  background?: 'transparent' | string
}

/** Chromium hard canvas bounds (16,384 px per axis, ~268M px total area). */
export const MAX_CANVAS_DIMENSION = 16384
export const MAX_CANVAS_AREA = 16384 * 16384

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  const { promise, resolve, reject } = Promise.withResolvers<HTMLImageElement>()
  const img = new Image()
  img.onload = () => resolve(img)
  img.onerror = () => reject(new Error('Failed to decode SVG data URL for PNG export'))
  img.src = dataUrl
  return promise
}

/**
 * Rasterizes a mounted Mermaid SVG to a PNG `Blob` at `1x` / `2x` / `4x` scale.
 * Uses a `data:image/svg+xml;charset=utf-8,` URL (never a `blob:` URL, which taints
 * `<canvas>` when `<foreignObject>` is present).
 */
export async function exportPng(
  svgEl: SVGSVGElement,
  options: ExportPngOptions = {}
): Promise<Blob> {
  const scale = options.scale ?? 1
  const background = options.background ?? 'transparent'

  if (scale !== 1 && scale !== 2 && scale !== 4) {
    throw new Error(`Unsupported PNG export scale: ${String(scale)}. Expected 1, 2, or 4.`)
  }

  const dims = getSvgDimensions(svgEl)
  const pixelWidth = Math.max(1, Math.round(dims.width * scale))
  const pixelHeight = Math.max(1, Math.round(dims.height * scale))

  if (
    pixelWidth > MAX_CANVAS_DIMENSION ||
    pixelHeight > MAX_CANVAS_DIMENSION ||
    pixelWidth * pixelHeight > MAX_CANVAS_AREA
  ) {
    throw new Error(
      `PNG export (${pixelWidth}×${pixelHeight}) exceeds Chromium canvas limits (${MAX_CANVAS_DIMENSION}px). Try a smaller scale.`
    )
  }

  const normalizedSvg = normalizeSvg(svgEl)
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(normalizedSvg)}`
  const img = await loadImage(dataUrl)

  const canvas = document.createElement('canvas')
  canvas.width = pixelWidth
  canvas.height = pixelHeight

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('2D canvas context is unavailable for PNG export')
  }

  ctx.clearRect(0, 0, pixelWidth, pixelHeight)
  if (background !== 'transparent') {
    ctx.fillStyle = background
    ctx.fillRect(0, 0, pixelWidth, pixelHeight)
  }
  ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight)

  const { promise, resolve, reject } = Promise.withResolvers<Blob>()
  canvas.toBlob((blob) => {
    if (blob) {
      resolve(blob)
    } else {
      reject(new Error('Canvas failed to encode PNG blob'))
    }
  }, 'image/png')
  return promise
}
