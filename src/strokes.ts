// Нарезка фото на части-мазки равной площади: взвешенная диаграмма Вороного на уменьшенном фото.
// Вес каждой части подбирается так, чтобы площади сравнялись; форма края задаётся волнами, а не предметами на фото.

import { grid, mulberry32, type Piece, type PuzzleShape } from './puzzle.ts'

// Длинная сторона уменьшенного фото, px.
const GRID_SIZE = 320
const ITERATIONS = 30
// Первые итерации центры движутся к середине своей части: части становятся компактными. Дальше подбираются только веса.
const MOVING_ITERATIONS = 15
const WEIGHT_GAIN = 0.4
// Влияние цвета на край: больше — край ближе к контурам предметов и подсказывает, куда ставить часть.
const COLOR_WEIGHT = 0.03
// Амплитуда волнистости края в долях стороны части.
const WAVE = 0.16
const WAVES = 6
const SMOOTHING = 6
// Запас рамки части: обводка выходит за контур.
const PAD = 2

// sRGB → Lab: расстояние в Lab ближе к различию цветов на глаз.
function toLab(rgba: Uint8ClampedArray) {
  const lab = new Float32Array((rgba.length / 4) * 3)
  const linear = (v: number) => {
    v /= 255
    return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92
  }
  const f = (v: number) => (v > 0.008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116)
  for (let i = 0; i < rgba.length / 4; i++) {
    const r = linear(rgba[i * 4])
    const g = linear(rgba[i * 4 + 1])
    const b = linear(rgba[i * 4 + 2])
    const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
    const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
    const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
    lab[i * 3] = 116 * fy - 16
    lab[i * 3 + 1] = 500 * (fx - fy)
    lab[i * 3 + 2] = 200 * (fy - fz)
  }
  return lab
}

// Смещение точек сеткой волн: прямые края диаграммы Вороного становятся плавно изогнутыми.
function waveField(w: number, h: number, step: number, rnd: () => number) {
  const field = new Float32Array(w * h)
  for (let wave = 0; wave < WAVES; wave++) {
    const angle = rnd() * 2 * Math.PI
    const frequency = (2 * Math.PI) / (step * (0.6 + rnd() * 0.8))
    const fx = Math.cos(angle) * frequency
    const fy = Math.sin(angle) * frequency
    const phase = rnd() * 2 * Math.PI
    const amplitude = (WAVE * step) / Math.sqrt(WAVES)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) field[x + y * w] += amplitude * Math.sin(fx * x + fy * y + phase)
  }
  return field
}

function equalCells(lab: Float32Array, w: number, h: number, n: number, rnd: () => number) {
  const step = Math.sqrt((w * h) / n)
  const target = (w * h) / n
  const waveX = waveField(w, h, step, rnd)
  const waveY = waveField(w, h, step, rnd)
  const [cols, rows] = grid(n, w, h)
  const centers: number[][] = []
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = ((c + 0.3 + rnd() * 0.4) * w) / cols
      const y = ((r + 0.3 + rnd() * 0.4) * h) / rows
      const i = Math.floor(x) + Math.floor(y) * w
      centers.push([lab[i * 3], lab[i * 3 + 1], lab[i * 3 + 2], x, y])
    }

  const weights = new Float64Array(n)
  const labels = new Int32Array(w * h)
  const best = new Float32Array(w * h)
  const radius = 3 * step
  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    best.fill(Infinity)
    centers.forEach(([l, a, b, cx, cy], id) => {
      const x1 = Math.min(w, Math.ceil(cx + radius))
      const y1 = Math.min(h, Math.ceil(cy + radius))
      for (let y = Math.max(0, Math.floor(cy - radius)); y < y1; y++)
        for (let x = Math.max(0, Math.floor(cx - radius)); x < x1; x++) {
          const i = x + y * w
          const dx = x + waveX[i] - cx
          const dy = y + waveY[i] - cy
          const dl = lab[i * 3] - l
          const da = lab[i * 3 + 1] - a
          const db = lab[i * 3 + 2] - b
          const d = (dx * dx + dy * dy) / target - weights[id] + (COLOR_WEIGHT * (dl * dl + da * da + db * db)) / 1000
          if (d < best[i]) {
            best[i] = d
            labels[i] = id
          }
        }
    })
    const sums = centers.map(() => [0, 0, 0, 0, 0, 0])
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = x + y * w
        const s = sums[labels[i]]
        s[0] += lab[i * 3]
        s[1] += lab[i * 3 + 1]
        s[2] += lab[i * 3 + 2]
        s[3] += x + waveX[i]
        s[4] += y + waveY[i]
        s[5]++
      }
    sums.forEach((s, id) => {
      weights[id] += (WEIGHT_GAIN * (target - s[5])) / target
      if (!s[5]) return
      const mean = s.slice(0, 5).map((v) => v / s[5])
      centers[id] = iteration < MOVING_ITERATIONS ? mean : [...mean.slice(0, 3), centers[id][3], centers[id][4]]
    })
  }
  return labels
}

// Часть не всегда связна: от неё остаётся самый крупный кусок, остальные присоединяются к соседним частям.
function connect(labels: Int32Array, n: number, w: number, h: number) {
  const pieces = new Int32Array(w * h).fill(-1)
  const stack: number[] = []
  const largest = new Int32Array(n)
  const keep = new Int32Array(n).fill(-1)
  const sizes: number[] = []
  const neighbours = (i: number) => {
    const x = i % w
    return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w].filter((j) => j >= 0 && j < labels.length)
  }
  for (let start = 0; start < labels.length; start++) {
    if (pieces[start] >= 0) continue
    const piece = sizes.length
    let size = 0
    pieces[start] = piece
    stack.push(start)
    while (stack.length) {
      const i = stack.pop()!
      size++
      for (const j of neighbours(i))
        if (pieces[j] < 0 && labels[j] === labels[i]) {
          pieces[j] = piece
          stack.push(j)
        }
    }
    sizes.push(size)
    if (size > largest[labels[start]]) {
      largest[labels[start]] = size
      keep[labels[start]] = piece
    }
  }

  const regions = labels.map((label, i) => (pieces[i] === keep[label] ? label : -1))
  let frontier = [...regions.keys()].filter((i) => regions[i] >= 0)
  while (frontier.length) {
    const next: number[] = []
    for (const i of frontier)
      for (const j of neighbours(i))
        if (regions[j] < 0) {
          regions[j] = regions[i]
          next.push(j)
        }
    frontier = next
  }
  return regions
}

function toPieces(regions: Int32Array, n: number, w: number, h: number, width: number, height: number) {
  const vw = w + 1
  const edges = Array.from({ length: n }, () => new Map<number, number[]>())
  const near = new Map<number, Set<number>>()
  const add = (region: number, a: number, b: number) => {
    const from = edges[region].get(a)
    if (from) from.push(b)
    else edges[region].set(a, [b])
    for (const [u, v] of [[a, b], [b, a]]) {
      const set = near.get(u)
      if (set) set.add(v)
      else near.set(u, new Set([v]))
    }
  }
  // Обход по часовой стрелке: у дырки направление обратное, и она остаётся дыркой при заливке.
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const r = regions[x + y * w]
      const v = x + y * vw
      if (y === 0 || regions[x + (y - 1) * w] !== r) add(r, v, v + 1)
      if (x === w - 1 || regions[x + 1 + y * w] !== r) add(r, v + 1, v + 1 + vw)
      if (y === h - 1 || regions[x + (y + 1) * w] !== r) add(r, v + 1 + vw, v + vw)
      if (x === 0 || regions[x - 1 + y * w] !== r) add(r, v + vw, v)
    }

  // Сглаживаются сами точки сетки: соседние части получают одну границу, и между ними нет щелей.
  // Стыки трёх частей и края фото остаются на месте.
  const px = new Float32Array(vw * (h + 1))
  const py = new Float32Array(vw * (h + 1))
  for (let i = 0; i < px.length; i++) {
    px[i] = i % vw
    py[i] = Math.floor(i / vw)
  }
  const onEdge = (v: number) => v % vw === 0 || v % vw === w || v < vw || v >= h * vw
  const free = [...near].filter(([v, set]) => set.size === 2 && !onEdge(v)).map(([v, set]) => [v, ...set])
  for (let pass = 0; pass < SMOOTHING; pass++) {
    const next = free.map(([v, a, b]) => [(px[v] * 2 + px[a] + px[b]) / 4, (py[v] * 2 + py[a] + py[b]) / 4])
    free.forEach(([v], i) => {
      px[v] = next[i][0]
      py[v] = next[i][1]
    })
  }

  const kx = width / w
  const ky = height / h
  return edges.map((from, id): Piece => {
    const path = new Path2D()
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
    for (const [start, ends] of from)
      while (ends.length) {
        let v = start
        path.moveTo(px[v] * kx, py[v] * ky)
        do {
          v = from.get(v)!.pop()!
          const x = px[v] * kx
          const y = py[v] * ky
          path.lineTo(x, y)
          left = Math.min(left, x)
          top = Math.min(top, y)
          right = Math.max(right, x)
          bottom = Math.max(bottom, y)
        } while (v !== start)
        path.closePath()
      }
    // Клетки у части нет: её место — сама рамка, поэтому x и bx совпадают.
    const x = left - PAD
    const y = top - PAD
    const w2 = right - left + 2 * PAD
    const h2 = bottom - top + 2 * PAD
    return { id, x, y, w: w2, h: h2, bx: x, by: y, bw: w2, bh: h2, path }
  })
}

export function buildStrokes(img: HTMLImageElement, n: number, seed: number): PuzzleShape {
  const width = img.naturalWidth
  const height = img.naturalHeight
  const k = GRID_SIZE / Math.max(width, height)
  const w = Math.round(width * k)
  const h = Math.round(height * k)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(img, 0, 0, w, h)
  const lab = toLab(ctx.getImageData(0, 0, w, h).data)

  const rnd = mulberry32(seed)
  const regions = connect(equalCells(lab, w, h, n, rnd), n, w, h)
  return { width, height, pieces: toPieces(regions, n, w, h, width, height) }
}
