"use client"

import * as React from "react"
import * as THREE from "three"
import { CSS3DObject, CSS3DRenderer } from "three/examples/jsm/renderers/CSS3DRenderer.js"
import "./halo-ring-hero.css"

/**
 * Halo Ring Hero
 *
 * A portfolio intro told as one camera move. A loading count rolls in while the
 * work, as a ring of portrait cards, assembles card by card. When the ring
 * closes, a sky fades in behind it and the camera dives through the open
 * top until you stand inside the ring, looking across it. The page then frames
 * itself around the scene: a nav, a headline and stats that count up. The ring
 * keeps turning; drag it to spin it.
 *
 * The same card objects persist from the first frame to the last, and one clock
 * drives everything: camera, cards, sky, counter and page. The timeline is pure
 * functions in the `timeline` region below, so it can be tested as shipped.
 *
 * Local changes from the original: the stylesheet is a real file (so the page can
 * keep a strict content policy), `cards` and `sky` have no remote defaults, and
 * `play` holds the intro until the page is ready for it (the loading screen).
 */

export type HaloRingStat = { value: number; decimals?: number; suffix?: string; label: string }
export type HaloRingWord = { text: string; underline?: boolean }

export type HaloRingHeroProps = {
  /** Definite height of the hero. Defaults to the small viewport height. */
  height?: string
  /** Short wordmark shown big while loading, then in the nav. */
  name?: string
  /** Written in after the short name once it reaches the nav. */
  nameSuffix?: string
  /** Portrait (9:16) images for the ring. 16 to 32 work best. */
  cards: string[]
  /** Background shown once the ring closes. */
  sky: string
  /** Nav links. */
  links?: { label: string; href: string }[]
  /** Two lines of headline; words marked `underline` get an animated underline. */
  headline?: HaloRingWord[][]
  /** Three figures that count up at the end of the intro. */
  stats?: HaloRingStat[]
  /** Label above the loading count. */
  loadingLabel?: string
  /** False holds the intro at its first frame; true starts it. */
  play?: boolean
  /** How far the page scrolls while the hero shifts from the ring seen from above to the view inside it. */
  run?: string
  /** False drops the built-in nav (the page has its own header): the big name then just fades out as the shift begins. */
  nav?: boolean
  /** Shown under the ring while it waits to be scrolled. */
  hint?: string
  /** A picture (a logo) shown big in place of the name's letters; the name is then only its accessible label. */
  markImage?: string
  className?: string
}

const DEFAULT_HEADLINE: HaloRingWord[][] = [
  [{ text: "I build interfaces for " }, { text: "founders", underline: true }, { text: ", components for " }, { text: "developers", underline: true }],
  [{ text: "and free kits for " }, { text: "students", underline: true }, { text: ". Or just " }, { text: "say hello", underline: true }, { text: "." }],
]

const DEFAULT_STATS: HaloRingStat[] = [
  { value: 296, suffix: "+", label: "Components" },
  { value: 84.6, decimals: 1, suffix: "K", label: "Installs" },
  { value: 12.4, decimals: 1, suffix: "K", label: "Followers" },
]

const DEFAULT_LINKS = [
  { label: "Work", href: "#work" },
  { label: "Components", href: "#components" },
  { label: "Notes", href: "#notes" },
]

// #region timeline
// Seconds from the moment the pictures are ready. Read off the reference at 60 fps.
const T = {
  markIn: [0, 0.65],
  countRise: [0, 0.25],
  count: [0.05, 0.8],
  build: [0.1, 1.87],
  pop: 0.3,
  sky: [1.7, 2.0],
  countOut: [1.85, 1.99],
  dive: [2.0, 2.85],
  shrink: [2.2, 2.95],
  suffix: [3.1, 3.4],
  frame: [3.15, 3.55],
  links: [3.2, 3.45],
  line1: [3.2, 3.55],
  line2: [3.38, 3.73],
  stats: [3.55, 4.6],
  underline: [3.7, 4.2],
  idle: 3.0,
  end: 4.7,
  // the intro plays up to here by itself and holds: the ring seen from above. The rest of the timeline (the dive
  // into the ring, the page framing itself, the headline and the figures) is played by scrolling.
  hold: 2.0,
}

const clampTo = (x: number, lim: number) => (x < -lim ? -lim : x > lim ? lim : x)
const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const span = (t: number, ab: number[]) => clamp01((t - ab[0]) / (ab[1] - ab[0]))
const lerp = (a: number, b: number, k: number) => a + (b - a) * k
const easeOut3 = (x: number) => 1 - Math.pow(1 - x, 3)
const easeInOut3 = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2)
const easeOutBack = (x: number) => {
  const c1 = 1.4
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2)
}

/**
 * When card k of n starts to pop in. Measured off the reference: the first
 * quarter of the ring (front, then up the right side) lands fast, the back row
 * fills at an even pace, and the last quarter closes the front-left quickly.
 */
const BUILD_KNOTS = [
  [0, 0.1],
  [0.4, 0.6],
  [0.8, 1.5],
  [1, 1.87 - 0.3],
]
function cardStart(k: number, n: number) {
  const f = n <= 1 ? 0 : k / (n - 1)
  for (let i = 1; i < BUILD_KNOTS.length; i++) {
    const [f0, t0] = BUILD_KNOTS[i - 1]
    const [f1, t1] = BUILD_KNOTS[i]
    if (f <= f1) return lerp(t0, t1, (f - f0) / (f1 - f0))
  }
  return BUILD_KNOTS[BUILD_KNOTS.length - 1][1]
}

/** 0..1 appearance of card k at time t. */
function cardShown(t: number, k: number, n: number) {
  return clamp01((t - cardStart(k, n)) / T.pop)
}

/** Loading count, continuous 0..100. */
function countAt(t: number) {
  return 100 * easeOut3(span(t, T.count))
}

/**
 * Odometer wheel position (0..10, 10 = the wrapped 0) for decimal place `place`
 * of a continuous count. A wheel only turns while every wheel to its right is
 * rolling over from 9 to 0, as on a mechanical counter.
 */
function odometer(c: number, place: number) {
  const unit = Math.pow(10, place)
  const whole = Math.floor(c / unit)
  const carry = Math.max(0, (c % unit) - (unit - 1))
  const v = (whole % 10) + carry
  return c >= 100 && place === 2 ? 1 : v
}

/** Ring yaw (radians) driven by the clock alone. */
// The ring turns one way only and its speed never drops to zero: it eases in
// as the first cards land, drifts slowly while the ring builds, then speeds up
// through the dive into the idle spin (one card slot every 0.9 s).
const YAW_BUILD = 0.16
const YAW_RAMP = [T.dive[0], T.idle + 0.45]
function yawSpeed(t: number, slot: number) {
  if (t <= T.build[0]) return 0
  const start = easeOut3(clamp01((t - T.build[0]) / 0.5))
  const k = easeInOut3(span(t, YAW_RAMP))
  return start * lerp(YAW_BUILD, slot / 0.9, k)
}
function ringYaw(t: number, slot: number) {
  // integrate the speed (Simpson's rule) up to the end of the ramp, then it is constant
  const end = Math.min(t, YAW_RAMP[1])
  let yaw = 0
  if (end > T.build[0]) {
    const steps = 48
    const a = T.build[0]
    const h = (end - a) / steps
    let acc = yawSpeed(a, slot) + yawSpeed(end, slot)
    for (let i = 1; i < steps; i++) acc += yawSpeed(a + i * h, slot) * (i % 2 ? 4 : 2)
    yaw = (acc * h) / 3
  }
  if (t > YAW_RAMP[1]) yaw += (slot / 0.9) * (t - YAW_RAMP[1])
  return yaw
}

type Cam = { px: number; py: number; pz: number; tx: number; ty: number; tz: number; vfov: number; roll: number }

/**
 * Camera at time t. `outside` and `inside` are the two framings (they depend on
 * the stage's aspect). The dive drops the height slower than it closes the
 * distance, so the camera clears the near wall and the front cards fall away
 * below the frame instead of passing through it.
 */
function cameraAt(t: number, outside: Cam, inside: Cam): Cam {
  // the pull-back runs on into the dive instead of settling first, so the
  // camera never stops between the build and the dive
  const pq = span(t, [T.build[0], T.dive[1]])
  const pull = lerp(0.86, 1, pq * (2 - pq))
  const s = easeInOut3(span(t, T.dive))
  const drop = Math.pow(s, 1.6)
  return {
    px: lerp(outside.px * pull, inside.px, s),
    py: lerp(outside.py * pull, inside.py, drop),
    pz: lerp(outside.pz * pull, inside.pz, s),
    tx: lerp(outside.tx, inside.tx, s),
    ty: lerp(outside.ty, inside.ty, s),
    tz: lerp(outside.tz, inside.tz, s),
    // the lens only widens once the camera is past the wall; widening it while
    // still outside would shrink the ring for a moment before it grows
    vfov: lerp(outside.vfov, inside.vfov, easeInOut3(clamp01((s - 0.5) / 0.5))),
    roll: lerp(outside.roll, inside.roll, s),
  }
}
// #endregion

// ---------------------------------------------------------------------------

type Built = {
  renderer: Pick<THREE.WebGLRenderer, "setPixelRatio" | "setSize" | "render">
  /** Browsers without WebGL 2 (an Adreno 306 tablet on Chrome 119): the same ring, cards as pictures placed with CSS 3D. */
  css?: { cards: HTMLElement[] }
  /** World units per card scale: 1, or for CSS, the cards are drawn at PX pixels per unit and shrunk back. */
  unit: number
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  ring: THREE.Group
  cards: THREE.Mesh[]
  mats: THREE.MeshBasicMaterial[]
  dispose: () => void
}

/** A card bent onto the cylinder, centred on its own origin so it can pop and hinge in place. */
function cardGeometry(R: number, w: number, h: number, seg: number) {
  const pos: number[] = []
  const uv: number[] = []
  const idx: number[] = []
  for (let j = 0; j <= 1; j++) {
    for (let i = 0; i <= seg; i++) {
      const u = i / seg - 0.5
      const phi = (-u * w) / R
      pos.push(R * Math.sin(phi), (j - 0.5) * h, R * Math.cos(phi) - R)
      uv.push(u + 0.5, j)
    }
  }
  for (let i = 0; i < seg; i++) {
    const a = i
    const b = i + 1
    const c = i + seg + 1
    const d = i + seg + 2
    idx.push(a, c, b, b, c, d)
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2))
  g.setIndex(idx)
  return g
}

/** The ring without WebGL: each card is an element the browser places in 3D, under the same camera and timeline. */
function cssRing(parent: HTMLElement, n: number): Built {
  const PX = 400 // pixels per world unit: sharp enough at the ring's size on screen
  const renderer = new CSS3DRenderer()
  renderer.domElement.className = "hrh-css"
  parent.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(30, 2, 0.02, 60)
  const ring = new THREE.Group()
  scene.add(ring)
  const w = ((2 * Math.PI * R) / n) * 0.9
  const h = (w * 16) / 9
  const cards: THREE.Object3D[] = []
  const els: HTMLElement[] = []
  const mats: THREE.MeshBasicMaterial[] = []
  for (let k = 0; k < n; k++) {
    const el = document.createElement("div")
    el.className = "hrh-card"
    el.style.width = (w * PX).toFixed(1) + "px"
    el.style.height = (h * PX).toFixed(1) + "px"
    const m = new CSS3DObject(el)
    const theta = (k / n) * Math.PI * 2
    m.position.set(R * Math.sin(theta), 0, R * Math.cos(theta))
    m.rotation.y = theta
    m.visible = false
    ring.add(m)
    cards.push(m)
    els.push(el)
    // the loop sets opacity on a material: here it lands on the element
    mats.push({ set opacity(v: number) { el.style.opacity = v.toFixed(3) } } as unknown as THREE.MeshBasicMaterial)
  }
  return {
    renderer: { setPixelRatio: () => {}, setSize: (width: number, height: number) => renderer.setSize(width, height), render: (s: THREE.Object3D, c: THREE.Camera) => renderer.render(s as THREE.Scene, c) } as unknown as Built["renderer"],
    css: { cards: els },
    unit: 1 / PX,
    scene,
    camera,
    ring,
    cards: cards as THREE.Mesh[],
    mats,
    dispose: () => renderer.domElement.remove(),
  }
}

/** Draw a picture into a rounded 9:16 canvas (object-fit: cover). */
function cardCanvas(img: HTMLImageElement | null) {
  const W = 432
  const H = 768
  const c = document.createElement("canvas")
  c.width = W
  c.height = H
  const x = c.getContext("2d")
  if (!x) return c
  const r = 30
  x.beginPath()
  x.moveTo(r, 0)
  x.arcTo(W, 0, W, H, r)
  x.arcTo(W, H, 0, H, r)
  x.arcTo(0, H, 0, 0, r)
  x.arcTo(0, 0, W, 0, r)
  x.closePath()
  x.clip()
  x.fillStyle = "#1d1b1a"
  x.fillRect(0, 0, W, H)
  if (img && img.naturalWidth) {
    const s = Math.max(W / img.naturalWidth, H / img.naturalHeight)
    const dw = img.naturalWidth * s
    const dh = img.naturalHeight * s
    x.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh)
  }
  return c
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement | null>((resolve) => {
    const im = new Image()
    im.crossOrigin = "anonymous"
    im.decoding = "async"
    im.onload = () => resolve(im)
    im.onerror = () => resolve(null)
    im.src = src
  })
}

const R = 1
// The shift is a trigger, not a scrub: scrolling past FORWARD of the run starts the dive, which then plays out by itself in
// SHIFT_S seconds however fast the page was scrolled; scrolling back above BACK plays it in reverse. In between (and for
// small nudges) nothing happens, so the two thresholds also keep it from flickering.
const FORWARD = 0.38
const BACK = 0.14
const SHIFT_S = 2.3
const reducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches

export function HaloRingHero({
  height = "100svh",
  name = "Name",
  nameSuffix = " Surname",
  cards,
  sky,
  links = DEFAULT_LINKS,
  headline = DEFAULT_HEADLINE,
  stats = DEFAULT_STATS,
  loadingLabel = "Loading work",
  play = true,
  run = "90svh",
  nav = true,
  hint = "Scroll",
  markImage,
  className,
}: HaloRingHeroProps) {
  const trackRef = React.useRef(null as HTMLDivElement | null)
  const hintRef = React.useRef(null as HTMLDivElement | null)
  const rootRef = React.useRef(null as HTMLDivElement | null)
  const sceneRef = React.useRef(null as HTMLDivElement | null)
  const canvasRef = React.useRef(null as HTMLCanvasElement | null)
  const skyRef = React.useRef(null as HTMLDivElement | null)
  const coverRef = React.useRef(null as HTMLDivElement | null)
  const markRef = React.useRef(null as HTMLHeadingElement | null)
  const countRef = React.useRef(null as HTMLDivElement | null)
  const navRef = React.useRef(null as HTMLDivElement | null)
  const barRef = React.useRef(null as HTMLDivElement | null)
  const startRef = React.useRef(-1)
  const playRef = React.useRef(play)
  const [replays, setReplays] = React.useState(0)
  const stillRun = typeof window !== "undefined" && reducedMotion() ? "0px" : run

  // the intro's clock starts the first frame after both the pictures and `play` are ready
  React.useEffect(() => {
    playRef.current = play
  }, [play])

  const mark = name.split("")
  const suffix = nameSuffix.split("")
  const n = Math.max(3, cards.length)

  React.useEffect(() => {
    const track = trackRef.current
    const root = rootRef.current
    const sceneEl = sceneRef.current
    const canvas = canvasRef.current
    if (!track || !root || !sceneEl || !canvas) return
    const reduced = reducedMotion()
    startRef.current = -1

    let built: Built | null = null
    try {
      // multisampling costs most on dense screens, where the pixels are already small
      const renderer = new THREE.WebGLRenderer({ canvas, antialias: (window.devicePixelRatio || 1) < 1.75, alpha: true, powerPreference: "high-performance" })
      renderer.setClearColor(0x000000, 0)
      renderer.outputColorSpace = THREE.SRGBColorSpace
      const scene = new THREE.Scene()
      const camera = new THREE.PerspectiveCamera(30, 2, 0.02, 60)
      const ring = new THREE.Group()
      scene.add(ring)
      const w = ((2 * Math.PI * R) / n) * 0.9
      const h = (w * 16) / 9
      const geo = cardGeometry(R, w, h, 18)
      const meshes: THREE.Mesh[] = []
      const mats: THREE.MeshBasicMaterial[] = []
      for (let k = 0; k < n; k++) {
        const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, opacity: 0, color: 0xffffff })
        const m = new THREE.Mesh(geo, mat)
        // build order runs around the ring from the front card
        const theta = (k / n) * Math.PI * 2
        m.position.set(R * Math.sin(theta), 0, R * Math.cos(theta))
        m.rotation.y = theta
        m.visible = false
        ring.add(m)
        meshes.push(m)
        mats.push(mat)
      }
      built = {
        renderer,
        scene,
        camera,
        ring,
        cards: meshes,
        mats,
        unit: 1,
        dispose: () => {
          geo.dispose()
          mats.forEach((m) => {
            m.map?.dispose()
            m.dispose()
          })
          renderer.dispose()
        },
      }
    } catch {
      built = cssRing(sceneEl, n)
    }

    // ---- render resolution: the scene is drawn at up to 1.5 device pixels per CSS pixel. When more than about 7% of recent
    // frames miss the 60 fps budget (18.5 ms, which still allows for a 60 Hz screen's jitter) it steps down (1.25, then 1),
    // and if it has been perfectly smooth for about 5 s it goes up to the screen's own density, once ----
    const prMax = Math.min(window.devicePixelRatio || 1, 2)
    let pr = Math.min(prMax, 1.5)
    let slowScore = 0 // recent slow frames, fading out (about 33 frames of memory): 7% slow settles near 2.3
    let calm = 0
    let cool = 0
    let lowered = false
    const setRes = (next: number) => {
      pr = next
      if (built) {
        built.renderer.setPixelRatio(pr)
        built.renderer.setSize(W, H, false)
      }
    }

    // ---- layout ----
    let W = 1
    let H = 1
    let navH = 56
    let barH = 120
    const measure = () => {
      const r = root.getBoundingClientRect()
      W = Math.max(1, r.width)
      H = Math.max(1, r.height)
      navH = nav ? Math.round(Math.min(64, Math.max(46, H * 0.07))) : W <= 720 ? 8 : 12
      const narrow = W <= 720
      barH = Math.round(narrow ? Math.min(220, Math.max(160, H * 0.24)) : Math.min(170, Math.max(104, H * 0.178)))
      root.style.setProperty("--hrh-nav", navH + "px")
      root.style.setProperty("--hrh-bar", barH + "px")
      if (built) {
        built.renderer.setPixelRatio(pr)
        built.renderer.setSize(W, H, false)
        built.camera.aspect = W / H
      }
    }
    measure()

    // framings depend on aspect
    const framings = () => {
      const aspect = W / H
      // outside: from above and in front, ring filling ~41% of the width on wide stages
      const frac = aspect > 1.2 ? 0.5 : aspect > 0.8 ? 0.66 : 0.8
      const vfovOut = 30
      const tv = Math.tan(((vfovOut / 2) * Math.PI) / 180)
      const halfW = (2 * R) / frac / 2
      let D = halfW / (aspect * tv)
      D = Math.max(D, (R * 1.35) / tv)
      const el = (37 * Math.PI) / 180
      const outside: Cam = { px: 0, py: D * Math.sin(el), pz: D * Math.cos(el), tx: aspect > 1.2 ? 0.1 : 0, ty: -0.04, tz: 0, vfov: vfovOut, roll: 0.13 }
      // inside: near the ring's centre with a very wide lens. Every card is about
      // equally far away, so the size falloff from the edges to the middle comes
      // from the lens itself, as in the reference (far card ~4% of the width,
      // edge cards ~70% of the panel height, bent and skewed).
      const insetH = Math.max(1, H - navH - barH)
      const insetAspect = W / insetH
      const hfov = 128
      const th = Math.tan(((hfov / 2) * Math.PI) / 180)
      // cap the vertical field: on squarer and tall stages the horizontal field
      // narrows instead, so the cards stay large rather than a thin strip
      const tvIn = Math.min(th / Math.max(0.3, insetAspect), 0.85)
      const vInFull = (2 * Math.atan(tvIn * (H / insetH)) * 180) / Math.PI
      const inside: Cam = { px: 0, py: 0, pz: 0.12 * R, tx: 0, ty: 0, tz: -R, vfov: Math.min(160, vInFull), roll: 0 }
      return { outside, inside }
    }
    let frame = framings()

    // ---- load pictures, then the clock can start ----
    let alive = true
    let ready = false
    const skyImg = loadImage(sky)
    const cardImgs = cards.map(loadImage)
    const cap = new Promise<null>((r) => setTimeout(() => r(null), 5000))
    Promise.race([Promise.all([skyImg, ...cardImgs]), cap]).then(async () => {
      if (!alive) return
      const s = await Promise.race([skyImg, Promise.resolve(null)])
      if (s && skyRef.current) skyRef.current.style.backgroundImage = "url(" + JSON.stringify(s.src) + ")"
      if (built?.css) {
        for (let k = 0; k < n; k++) {
          const c = cardCanvas(await Promise.race([cardImgs[k % cardImgs.length], Promise.resolve(null)]))
          c.style.cssText = "width:100%;height:100%;display:block;transform:scaleX(-1)" // the WebGL card is mapped this way round too
          built.css.cards[k].appendChild(c)
        }
      } else if (built) {
        const b = built as Built & { renderer: THREE.WebGLRenderer }
        const maxAniso = b.renderer.capabilities.getMaxAnisotropy()
        for (let k = 0; k < n; k++) {
          const img = await Promise.race([cardImgs[k % cardImgs.length], Promise.resolve(null)])
          const tex = new THREE.CanvasTexture(cardCanvas(img))
          tex.colorSpace = THREE.SRGBColorSpace
          tex.anisotropy = Math.min(8, maxAniso)
          b.mats[k].map = tex
          b.renderer.initTexture(tex) // to the GPU now, behind the loading screen, not on the first frame of the dive
          b.mats[k].needsUpdate = true
        }
      }
      ready = true
    })

    // ---- drag to spin ----
    let drag = 0
    let vel = 0
    let dragging = false
    let lastX = 0
    let lastT = 0
    const onDown = (e: PointerEvent) => {
      if (reduced || clock() < T.idle) return
      dragging = true
      lastX = e.clientX
      lastT = performance.now()
      vel = 0
      sceneEl.setPointerCapture(e.pointerId)
      sceneEl.setAttribute("data-drag", "")
    }
    const onMove = (e: PointerEvent) => {
      if (!dragging) return
      const now = performance.now()
      const dx = e.clientX - lastX
      const d = (-dx / Math.max(320, W)) * 2.4   // the cards follow the pointer
      drag += d
      vel = d / Math.max(8, now - lastT)
      lastX = e.clientX
      lastT = now
    }
    const onUp = (e: PointerEvent) => {
      if (!dragging) return
      dragging = false
      sceneEl.removeAttribute("data-drag")
      if (sceneEl.hasPointerCapture(e.pointerId)) sceneEl.releasePointerCapture(e.pointerId)
    }
    sceneEl.addEventListener("pointerdown", onDown)
    sceneEl.addEventListener("pointermove", onMove)
    sceneEl.addEventListener("pointerup", onUp)
    sceneEl.addEventListener("pointercancel", onUp)

    // ---- scroll drives the shift: 0 = the ring seen from above, 1 = inside it ----
    let target = 0
    let want = 0
    let ps = 0
    let psv = 0 // how fast the shift is moving, per second
    let pageMoved = 0 // when the page last scrolled
    const readScroll = () => {
      pageMoved = performance.now()
      const r = track.getBoundingClientRect()
      const runPx = r.height - H
      const raw = runPx <= 1 ? 1 : clamp01(-r.top / runPx)
      if (reduced) want = 1
      else if (raw > FORWARD) want = 1
      else if (raw < BACK) want = 0
      target = want
      kick()
    }
    window.addEventListener("scroll", readScroll, { passive: true })
    // over the cards, once inside the ring, the wheel spins it; everywhere else it scrolls the page
    const onWheel = (e: WheelEvent) => {
      if (reduced || e.ctrlKey || target < 0.98 || ps < 0.98) return
      // only the band the cards occupy (not the sky above or below it), and only while the hero is fully on screen,
      // so scrolling back up from further down the page is never caught half way
      // ponytail: a fixed band (the middle 56% of the framed panel), not a per-card hit test, so gaps between cards don't
      const top = root.getBoundingClientRect().top
      const inset = H - navH - barH
      if (Math.abs(top) > 2 || Math.abs(e.clientY - top - (navH + inset / 2)) > inset * 0.28) return
      const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? H : 1
      const sideways = Math.abs(e.deltaX) > Math.abs(e.deltaY)
      // an up-and-down scroll already on its way passes straight through, so cards sliding under the cursor can't trap
      // it; the ring takes the wheel once the page has come to rest
      if (!sideways && performance.now() - pageMoved < 350) return
      const dx = (sideways ? e.deltaX : e.deltaY) * unit
      e.preventDefault()
      const d = (dx / Math.max(320, W)) * 2.4   // down or right: the cards move left
      drag += d
      vel = d / 160                              // a short glide after each notch, about as far again as the notch itself
      kick()
    }
    sceneEl.addEventListener("wheel", onWheel, { passive: false })

    // ---- the one clock ----
    const clock = () => {
      if (!ready || !playRef.current) return 0
      if (reduced) return T.end + 2
      if (startRef.current < 0) startRef.current = performance.now()
      return (performance.now() - startRef.current) / 1000
    }

    const markEl = markRef.current
    const letters = markEl ? (Array.from(markEl.querySelectorAll("[data-l]")) as HTMLElement[]) : []
    const extras = markEl ? (Array.from(markEl.querySelectorAll("[data-x]")) as HTMLElement[]) : []
    const countEl = countRef.current
    const cols = countEl ? (Array.from(countEl.querySelectorAll("[data-c]")) as HTMLElement[]) : []
    const navEl = navRef.current
    const navItems = navEl ? (Array.from(navEl.querySelectorAll("[data-n]")) as HTMLElement[]) : []
    const barEl = barRef.current
    const lines = barEl ? (Array.from(barEl.querySelectorAll("[data-line]")) as HTMLElement[]) : []
    const unders = barEl ? (Array.from(barEl.querySelectorAll("[data-u]")) as HTMLElement[]) : []
    const statEls = barEl ? (Array.from(barEl.querySelectorAll("[data-s]")) as HTMLElement[]) : []
    const slot = (Math.PI * 2) / n

    let spin = 0
    let lastPageKey = ""
    let hinted = false
    const readScrollOnce = () => {
      if (!hinted) {
        hinted = true
        readScroll()
      }
    }
    let raf = 0
    let visible = true
    let lastFrame = performance.now()
    const draw = () => {
      raf = 0
      const now = performance.now()
      const raw = (now - lastFrame) / 1000
      const dt = Math.min(0.05, raw)
      lastFrame = now
      if (built && raw < 0.2 && ready && playRef.current) {
        if (cool > 0) cool--
        else {
          slowScore = slowScore * 0.97 + (raw > 0.0185 ? 1 : 0)
          if (slowScore > 2.2 && pr > 1) {
            setRes(Math.max(1, pr - 0.25))
            lowered = true
            slowScore = 0
            calm = 0
            cool = 45 // let the resized canvas settle before judging again
          } else if (!lowered && pr < prMax && slowScore < 0.15 && ++calm >= 300) {
            setRes(Math.min(prMax, pr + 0.25))
            calm = 0
            cool = 45
          }
        }
      }
      const auto = clock()
      readScrollOnce()
      // the shift moves at a steady pace, easing in over the first moments, and stops when it gets there
      const dir = Math.sign(target - ps)
      if (dir === 0) psv = 0
      else {
        const top = 1 / SHIFT_S
        psv += clampTo(dir * top - psv, top * dt * 2.5)
        ps += psv * dt
        if ((target - ps) * dir <= 0) {
          ps = target
          psv = 0
        }
      }
      const held = auto >= T.hold
      // the ring keeps turning while it waits (slowly) and once inside (at its idle speed). That turning is kept apart
      // from the timeline: the timeline follows the scroll and nothing else, so scrolling back up rewinds all of it.
      if (held && !reduced) spin += dt * lerp(YAW_BUILD, slot / 0.9, ps)
      const t = reduced ? T.end + 2 : Math.min(auto, T.hold) + ps * (T.end - T.hold)

      const fk = easeOut3(span(t, T.frame))
      // everything on the page (the wordmark, nav, headline, figures, panel) follows the timeline only: when it hasn't moved, nor has it
      const pageKey = t + "|" + ps + "|" + (held ? 1 : 0) + "|" + W + "|" + H + "|" + navH + "|" + barH + "|" + (ready ? 1 : 0)
      if (pageKey !== lastPageKey) {
        lastPageKey = pageKey
        // wordmark: letters rise, then the mark shrinks into the nav and the suffix writes in
        if (markEl) {
          const big = Math.min(58, Math.max(30, W * 0.034))
          const small = W < 480 ? 14 : 15
          const k = easeInOut3(span(t, T.shrink))
          const fs = nav ? lerp(big, small, k) : big
          markEl.style.opacity = nav ? "" : (1 - easeInOut3(span(t, [T.hold, T.hold + 0.5]))).toFixed(3)
          markEl.style.fontSize = fs.toFixed(2) + "px"
          // with the pill header at the top, a mark that would sit under it moves below it
          const pillLeft = W < 640 ? W * 0.03 : W * 0.1
          const clash = !nav && markImage && pillLeft < 28 + big * 1.9 * 0.95 + 12
          const topBig = clash ? 86 : Math.round(H * 0.045)
          const topNav = (navH - small) / 2 - small * 0.06
          markEl.style.top = (nav ? lerp(topBig, topNav, k) : topBig).toFixed(2) + "px"
          letters.forEach((el, i) => {
            const p = easeOut3(clamp01((t - T.markIn[0] - i * 0.09) / 0.4))
            el.style.transform = "translateY(" + ((1 - p) * 110).toFixed(1) + "%)"
          })
          // the suffix writes in between the name and its full stop: each letter
          // opens its own width (so the stop slides along) and rises into it
          extras.forEach((el, i) => {
            const p = easeOut3(clamp01((t - T.suffix[0] - i * 0.035) / 0.28))
            el.style.transform = "translateY(" + ((1 - p) * 110).toFixed(1) + "%)"
            const box = el.parentElement
            if (box) box.style.maxWidth = p >= 1 ? "none" : (p * 1.1).toFixed(3) + "em"
          })
          if (nav) root.style.setProperty("--hrh-markw", Math.round(markEl.offsetWidth) + "px")
        }

        // odometer: every column rolls continuously, the ones column fastest
        if (countEl) {
          const c = countAt(t)
          const rise = easeOut3(span(t, T.countRise))
          const out = span(t, T.countOut)
          countEl.style.opacity = (rise * (1 - out)).toFixed(3)
          countEl.style.transform = "translateY(" + ((1 - rise) * 40 + out * -12).toFixed(1) + "px)"
          countEl.style.visibility = out >= 1 || t <= 0 ? "hidden" : "visible"
          cols.forEach((el, i) => {
            el.style.transform = "translateY(" + (-odometer(c, 2 - i) * (100 / 11)).toFixed(3) + "%)"
          })
        }

        if (hintRef.current) hintRef.current.style.opacity = reduced ? "0" : (easeOut3(span(auto, [T.hold - 0.2, T.hold + 0.3])) * (1 - span(ps, [0, 0.1]))).toFixed(3)

        // sky and page cover
        const skyK = easeOut3(span(t, T.sky))
        if (skyRef.current) skyRef.current.style.opacity = skyK.toFixed(3)
        if (coverRef.current) coverRef.current.style.opacity = (1 - skyK).toFixed(3)

        // the page frames the scene
        const side = Math.round(lerp(0, W <= 720 ? 8 : 12, fk))
        sceneEl.style.clipPath =
          "inset(" + lerp(0, navH, fk).toFixed(1) + "px " + side + "px " + lerp(0, barH, fk).toFixed(1) + "px " + side + "px round " + lerp(0, 14, fk).toFixed(1) + "px)"
        if (t >= T.idle && !reduced) sceneEl.setAttribute("data-live", "")
        else sceneEl.removeAttribute("data-live")

        // once a link has landed the timeline lets go of it, so its hover and
        // focus styles (and their transition) work again
        navItems.forEach((el, i) => {
          const p = easeOut3(clamp01((t - T.links[0] - i * 0.05) / 0.3))
          if (p >= 1) {
            el.style.opacity = ""
            el.style.transform = ""
            el.style.visibility = ""
            el.setAttribute("data-done", "")
            return
          }
          el.removeAttribute("data-done")
          el.style.opacity = (p * 0.62).toFixed(3)
          el.style.transform = "translateY(" + ((1 - p) * 8).toFixed(1) + "px)"
          el.style.visibility = p > 0 ? "visible" : "hidden"
        })
        lines.forEach((el, i) => {
          const p = easeOut3(span(t, i === 0 ? T.line1 : T.line2))
          el.style.transform = "translateY(" + ((1 - p) * 105).toFixed(1) + "%)"
        })
        unders.forEach((el, i) => {
          const p = easeInOut3(clamp01((t - T.underline[0] - i * 0.08) / 0.4))
          el.style.backgroundSize = (p * 100).toFixed(1) + "% 1px"
          const sup = el.firstElementChild as HTMLElement | null
          if (sup) sup.style.opacity = (p * 0.6).toFixed(3)
        })
        statEls.forEach((el, i) => {
          const st = stats[i]
          if (!st) return
          const p = easeOut3(span(t, T.stats))
          const shown = span(t, [T.stats[0] - 0.12, T.stats[0] + 0.1])
          const num = el.querySelector("b")
          if (num) num.textContent = (st.value * p).toFixed(st.decimals || 0) + (st.suffix || "")
          el.style.opacity = shown.toFixed(3)
          el.style.transform = "translateY(" + ((1 - shown) * 8).toFixed(1) + "px)"
        })

      }

      // 3D
      if (built) {
        const { renderer, scene, camera, ring, cards: meshes, mats } = built
        if (!dragging) {
          drag += vel * dt * 1000
          vel *= Math.pow(0.0025, dt)
        }
        ring.rotation.y = ringYaw(reduced ? 0 : t, slot) + drag + spin
        const cam = cameraAt(t, frame.outside, frame.inside)
        ring.rotation.z = cam.roll
        camera.fov = cam.vfov
        camera.position.set(cam.px, cam.py, cam.pz)
        camera.lookAt(cam.tx, cam.ty, cam.tz)
        // keep the band centred in the framed panel
        const centre = lerp(H / 2, (navH + (H - barH)) / 2, fk)
        camera.setViewOffset(W, H, 0, H / 2 - centre, W, H)
        camera.updateProjectionMatrix()
        for (let k = 0; k < meshes.length; k++) {
          const p = cardShown(t, k, meshes.length)
          const m = meshes[k]
          m.visible = p > 0
          if (!m.visible) continue
          const s = lerp(0.55, 1, easeOutBack(p))
          m.scale.setScalar(s * built.unit)
          m.rotation.x = 0
          m.rotation.z = (1 - easeOut3(p)) * -0.32
          mats[k].opacity = Math.min(1, p * 3)
          m.position.y = (1 - easeOut3(p)) * -0.08
        }
        renderer.render(scene, camera)
      }

      const moving = !reduced
      if (visible && (moving || !ready)) raf = requestAnimationFrame(draw)
    }

    const kick = () => {
      if (!raf && visible) {
        lastFrame = performance.now()
        raf = requestAnimationFrame(draw)
      }
    }
    kick()

    const ro = new ResizeObserver(() => {
      measure()
      frame = framings()
      if (!raf) draw()
    })
    ro.observe(root)
    const io = new IntersectionObserver((es) => {
      visible = es.some((e) => e.isIntersecting)
      if (visible) kick()
    })
    io.observe(root)

    return () => {
      alive = false
      if (raf) cancelAnimationFrame(raf)
      ro.disconnect()
      io.disconnect()
      sceneEl.removeEventListener("pointerdown", onDown)
      sceneEl.removeEventListener("pointermove", onMove)
      sceneEl.removeEventListener("pointerup", onUp)
      sceneEl.removeEventListener("pointercancel", onUp)
      sceneEl.removeEventListener("wheel", onWheel)
      window.removeEventListener("scroll", readScroll)
      built?.dispose()
    }
    // cards and sky are read once per mount; replay remounts the effect
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [replays, n])

  const digitStack = (key: string) => (
    <span className="hrh-col" key={key}>
      <b data-c="">
        {Array.from({ length: 11 }, (_, i) => (
          <i key={i}>{i % 10}</i>
        ))}
      </b>
    </span>
  )

  return (
    <div ref={trackRef} className="hrh-track" style={{ height: `calc(${height} + ${stillRun})` }}>
    <div ref={rootRef} className={"hrh-root" + (className ? " " + className : "")} style={{ height }}>
      <div ref={sceneRef} className="hrh-scene" aria-hidden="true">
        <div ref={skyRef} className="hrh-sky">
          <i className="hrh-meteor" />
          <i className="hrh-meteor" />
          <i className="hrh-meteor" />
          <i className="hrh-meteor" />
        </div>
        <div ref={coverRef} className="hrh-cover" />
        <canvas ref={canvasRef} className="hrh-canvas" />
      </div>

      <div className="hrh-ui">
        <h1 ref={markRef} className="hrh-mark" aria-label={name + nameSuffix}>
          {markImage ? (
            <span aria-hidden="true">
              <i data-l="">
                <img src={markImage} alt="" className="hrh-logo" />
              </i>
            </span>
          ) : (
            <>
          {mark.map((ch, i) => (
            <span key={"m" + i} aria-hidden="true">
              <i data-l="">{ch === " " ? "\u00a0" : ch}</i>
            </span>
          ))}
          {suffix.map((ch, i) => (
            <span key={"x" + i} aria-hidden="true" data-xw="" style={{ maxWidth: 0 }}>
              <i data-x="" style={{ transform: "translateY(110%)" }}>
                {ch === " " ? "\u00a0" : ch}
              </i>
            </span>
          ))}
          <span aria-hidden="true">
            <i data-l="">.</i>
          </span>
            </>
          )}
        </h1>

        <div ref={countRef} className="hrh-count" aria-hidden="true" style={{ opacity: 0 }}>
          <small>{loadingLabel}</small>
          <span className="hrh-digits">
            {digitStack("h")}
            {digitStack("t")}
            {digitStack("o")}
            <span className="hrh-pct">%</span>
          </span>
        </div>

        {nav && (
        <nav ref={navRef} className="hrh-nav" aria-label="Primary">
          <div className="hrh-links">
            {links.map((l) => (
              <a key={l.label} href={l.href} data-n="" style={{ visibility: "hidden" }}>
                {l.label}
              </a>
            ))}
          </div>
          <button type="button" data-n="" style={{ visibility: "hidden" }} onClick={() => setReplays((r) => r + 1)}>
            Replay ↺
          </button>
        </nav>
        )}
        <div ref={hintRef} className="hrh-hint" aria-hidden="true" style={{ opacity: 0 }}>
          {hint}
          <svg width="12" height="16" viewBox="0 0 12 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 1v13M1.5 9.5 6 14l4.5-4.5" />
          </svg>
        </div>

        <div ref={barRef} className="hrh-bar">
          <p className="hrh-head">
            {headline.map((line, li) => (
              <span className="hrh-line" key={li}>
                <span data-line="" style={{ transform: "translateY(105%)" }}>
                  {line.map((wd, wi) =>
                    wd.underline ? (
                      <span className="hrh-u" data-u="" key={wi}>
                        {wd.text}
                      </span>
                    ) : (
                      <React.Fragment key={wi}>{wd.text}</React.Fragment>
                    ),
                  )}
                </span>
              </span>
            ))}
          </p>
          <div className="hrh-stats">
            {stats.map((s) => (
              <div className="hrh-stat" data-s="" key={s.label} style={{ opacity: 0 }}>
                <b>{"0" + (s.suffix || "")}</b>
                <small>{s.label}</small>
              </div>
            ))}
          </div>
        </div>
        <span className="hrh-sr">
          {stats.map((s) => s.value.toFixed(s.decimals || 0) + (s.suffix || "") + " " + s.label).join(", ")}
        </span>
      </div>
    </div>
    </div>
  )
}

export default HaloRingHero
