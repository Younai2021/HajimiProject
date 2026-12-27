import * as T from 'three'
import { pcSurface } from '../../src/siroino'
import source from '../../src/generated/siroino.json'

const byId = <E extends HTMLElement = HTMLButtonElement>(id: string) =>
  document.getElementById(id) as E

function init() {
  const canvas = document.querySelector('canvas')!
  const renderer = new T.WebGLRenderer({canvas, antialias: true, alpha: true})
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 80)
  const {mesh: animated, sample, duration, soles} = pcSurface()
  const geometry = animated.geometry
  const mesh = new T.Mesh(geometry, animated.material)
  mesh.frustumCulled = false
  const position = geometry.getAttribute('position')
  const wire = new T.Mesh(geometry, new T.MeshBasicMaterial({
    color: 0x302563, transparent: true, opacity: .44, wireframe: true, depthWrite: false,
  }))
  wire.frustumCulled = wire.visible = false
  scene.add(mesh, wire)
  byId('stats').textContent = position.count.toLocaleString('zh-CN') + ' 顶点　' +
    (geometry.getIndex()!.count / 3).toLocaleString('zh-CN') + ' 三角面'

  const views = document.querySelectorAll<HTMLButtonElement>('[data-yaw]')
  const poses = document.querySelectorAll<HTMLButtonElement>('[data-id]')
  const clips = byId<HTMLSelectElement>('clips')
  const speed = byId<HTMLSelectElement>('speed')
  const progress = byId<HTMLInputElement>('progress')
  const play = byId('play')
  const compare = byId('compare')
  const labels = byId<HTMLElement>('labels')
  const layouts = document.querySelectorAll<HTMLButtonElement>('[data-show]')
  const fps = source.fps
  const {clamp, degToRad} = T.MathUtils
  let selected = 'Apose', time = 0, end = 0, frames = 0
  let playing = false, previous = 0, pending = false
  let width = 1, height = 1, yaw = 0, pitch = 0, zoom = 1, panX = 0, panY = 0
  let panelWidth = 1, panelHeight = 1
  let span = 11.7, fit = 0
  type Layout = 'pair' | 'Original' | 'Rest'
  let layout: Layout = 'pair'
  let saved: {playing: boolean, yaw: number, pitch: number, zoom: number, panX: number, panY: number} | undefined
  let stills: ReturnType<typeof makeStills> | undefined

  // A separate sampler keeps the selected animation and its decompressed
  // frames intact. Only the display copy is normalized, never the source mesh.
  function makeStills() {
    const pc = pcSurface()
    pc.sample('Original', 0)
    const original = pc.mesh.geometry.clone()
    pc.sample('Rest', 0)
    const fitted = pc.mesh.geometry
    original.computeBoundingBox()
    fitted.computeBoundingBox()
    const a = original.boundingBox!, b = fitted.boundingBox!
    const scale = (b.max.y - b.min.y) / (a.max.y - a.min.y)
    const offset = b.min.y - a.min.y * scale
    original.scale(scale, scale, scale).translate(0, offset, 0)
    return {Original: original, Rest: fitted}
  }

  // Keep the scale steady during playback. A wide pose may enlarge the
  // frame once, but a crouch or a quick change of direction cannot shrink it.
  const center = new T.Vector3(0, -5.46, 0)
  const point = new T.Vector3()
  const inverse = new T.Quaternion()
  function updateCamera(surfaces: T.BufferGeometry[]) {
    camera.rotation.set(pitch, yaw, 0, 'YXZ')
    camera.position.set(0, 0, 36).applyQuaternion(camera.quaternion).add(center)
    inverse.copy(camera.quaternion).invert()
    let x = 0, y = 0
    for (const surface of surfaces) {
      const vertices = surface.getAttribute('position')
      for (let i = 0; i < vertices.count; i++) {
        point.fromBufferAttribute(vertices, i).sub(center).applyQuaternion(inverse)
        x = Math.max(x, Math.abs(point.x))
        y = Math.max(y, Math.abs(point.y))
      }
    }
    fit = Math.max(fit, 11.7, y * 2.18, x * 2.22 * panelHeight / panelWidth)
    span = fit / zoom
    camera.top = panY + span / 2
    camera.bottom = panY - span / 2
    camera.left = panX - span * panelWidth / panelHeight / 2
    camera.right = 2 * panX - camera.left
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }

  // Project the native heel and forefoot points onto the floor. A raised foot
  // loses its contact shadow, even when the user rotates or pans the view.
  const shadows = [0, 1].map(() => soles.map(() => {
    const el = document.createElement('span')
    el.className = 'shadow'
    canvas.before(el)
    return el.style
  }))
  function renderPanel(surface: T.BufferGeometry, index: number) {
    const left = panelWidth === width ? 0 : index * panelWidth
    const top = panelHeight === height ? 0 : index * panelHeight
    const bottom = height - top - panelHeight
    renderer.setViewport(left, bottom, panelWidth, panelHeight)
    renderer.setScissor(left, bottom, panelWidth, panelHeight)
    mesh.geometry = wire.geometry = surface
    renderer.render(scene, camera)
    const unit = panelHeight / span
    const vertices = surface.getAttribute('position')
    shadows[index].forEach((style, i) => {
      point.fromBufferAttribute(vertices, soles[i])
      const gap = Math.max(0, point.y + 10.6)
      point.setY(-10.6).project(camera)
      style.opacity = String(.17 * Math.exp(-gap * 3))
      style.width = (2.35 + gap) * unit + 'px'
      style.height = (.28 + 1.1 * Math.abs(Math.sin(pitch))) * unit + 'px'
      style.left = left + (point.x + 1) * panelWidth / 2 + 'px'
      style.top = canvas.offsetTop + top + (1 - point.y) * panelHeight / 2 + 'px'
    })
  }

  function draw() {
    const paired = !!saved && layout === 'pair'
    const stacked = paired && height > width
    panelWidth = paired && !stacked ? width / 2 : width
    panelHeight = stacked ? height / 2 : height
    labels.classList.toggle('pair', paired)
    labels.classList.toggle('stacked', stacked)
    labels.style.top = canvas.offsetTop + 'px'
    renderer.setScissorTest(paired)
    for (const style of shadows[1]) style.display = paired ? '' : 'none'
    if (saved) {
      const pair = stills ??= makeStills()
      // The same projection covers both silhouettes even in single-view mode.
      const both = [pair.Original, pair.Rest]
      updateCamera(both)
      if (layout === 'pair') both.forEach(renderPanel)
      else renderPanel(pair[layout], 0)
    } else {
      sample(selected, time)
      updateCamera([geometry])
      renderPanel(geometry, 0)
    }
    for (const button of views) {
      const aligned = Math.cos(yaw - degToRad(Number(button.dataset.yaw))) > .99995
      button.setAttribute('aria-pressed', String(aligned && Math.abs(pitch) < .01))
    }
    byId('zoom').textContent = Math.round(zoom * 100) + '%'
    const frame = Math.round(time * fps)
    progress.value = String(frame)
    progress.style.setProperty('--percent', (frames ? frame * 100 / frames : 0) + '%')
    progress.setAttribute('aria-valuetext', '第 ' + (frame + 1) + ' 帧')
    byId('frame').textContent = (frame + 1) + ' / ' + (frames + 1) + ' 帧'
    byId('prev').disabled = frame === 0
    byId('next').disabled = frame === frames
    byId('status').hidden = true
  }

  function requestDraw() {
    if (pending) return
    pending = true
    requestAnimationFrame(now => {
      pending = false
      if (playing) {
        time = Math.min(end, time + clamp((now - previous) / 1000, 0, .1) * Number(speed.value))
        previous = now
        if (time >= end) setPlaying(false)
        else requestDraw()
      }
      draw()
    })
  }

  function setPlaying(active: boolean) {
    playing = !saved && active && end > 0
    if (playing && time >= end) time = 0
    previous = performance.now()
    play.setAttribute('aria-pressed', String(playing))
    play.title = playing ? '暂停' : '播放'
    play.setAttribute('aria-label', play.title)
    requestDraw()
  }

  function seek(frame: number) {
    time = clamp(frame, 0, frames) / fps
    setPlaying(false)
  }
  function step(direction: number) {
    seek(Math.round(time * fps) + direction)
  }
  function choose(id: string, hold = false) {
    selected = id
    fit = 0
    end = duration(id)
    frames = Math.round(end * fps)
    time = hold ? end : 0
    clips.value = hold ? '' : id
    progress.max = String(frames)
    progress.disabled = play.disabled = speed.disabled = !end
    for (const button of poses) button.setAttribute('aria-pressed', String(button.dataset.id === id))
    setPlaying(!hold)
  }

  function show(next: Layout) {
    if ((layout === 'pair') !== (next === 'pair')) fit = 0
    layout = next
    byId('before').hidden = next === 'Rest'
    byId('after').hidden = next === 'Original'
    for (const button of layouts) button.setAttribute('aria-pressed', String(button.dataset.show === next))
    requestDraw()
  }
  function toggleComparison() {
    const enter = !saved
    if (saved) {
      const restore = saved
      saved = undefined
      ;({yaw, pitch, zoom, panX, panY} = restore)
      fit = 0
      setPlaying(restore.playing)
    } else {
      saved = {playing, yaw, pitch, zoom, panX, panY}
      setPlaying(false)
      resetScale()
      show('pair')
    }
    compare.setAttribute('aria-pressed', String(enter))
    compare.title = enter ? '退出 T 姿对照' : '对照原版和修形后的 T 姿'
    byId('meta').hidden = byId('actions').hidden = byId('transport').hidden = enter
    byId('comparison').hidden = labels.hidden = !enter
    resize()
  }
  compare.onclick = toggleComparison
  byId('back').onclick = toggleComparison
  for (const button of layouts) button.onclick = () => show(button.dataset.show as Layout)

  const entries = Object.entries(source.clips)
  const placeholder = new Option('动作库 · ' + entries.length, '')
  placeholder.disabled = placeholder.hidden = true
  clips.add(placeholder)
  for (const [id, clip] of entries) clips.add(new Option(clip.label, id))
  clips.onchange = () => choose(clips.value)
  for (const button of poses) {
    const id = button.dataset.id!
    button.onclick = () => choose(id, id !== 'Sit_Down')
  }
  play.onclick = () => setPlaying(!playing)
  progress.oninput = () => seek(Number(progress.value))
  byId('prev').onclick = () => step(-1)
  byId('next').onclick = () => step(1)
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.target instanceof HTMLSelectElement) return
    if (saved) {
      if (event.code === 'Escape') toggleComparison()
      else if (event.code === 'ArrowLeft') show('Original')
      else if (event.code === 'ArrowRight') show('Rest')
      else return
      event.preventDefault()
      return
    }
    if (event.code === 'Space') {
      if (event.target instanceof HTMLButtonElement && event.target.matches(':focus-visible')) return
      setPlaying(!playing)
    } else if (event.code === 'ArrowLeft' || event.code === 'ArrowRight') {
      step(event.code === 'ArrowLeft' ? -1 : 1)
    } else return
    event.preventDefault()
  })

  function resetScale() {
    fit = panX = panY = 0
    zoom = 1
    requestDraw()
  }
  function view(angle: number) {
    yaw = degToRad(angle)
    pitch = 0
    resetScale()
  }
  for (const button of views) button.onclick = () => view(Number(button.dataset.yaw))
  byId('reset').onclick = () => view(0)
  byId('zoom').onclick = resetScale
  byId('wire').onclick = () => {
    wire.visible = !wire.visible
    mesh.material.polygonOffset = wire.visible
    mesh.material.polygonOffsetFactor = mesh.material.polygonOffsetUnits = 1
    byId('wire').setAttribute('aria-pressed', String(wire.visible))
    requestDraw()
  }

  // Keep the point under the pointer stationary during wheel or pinch zoom.
  function scale(factor: number, x = panelWidth / 2, y = panelHeight / 2) {
    const target = clamp(zoom * factor, .5, 6)
    const change = span * (1 - zoom / target) / panelHeight
    panX += (x % panelWidth - panelWidth / 2) * change
    panY -= (y % panelHeight - panelHeight / 2) * change
    span *= zoom / target
    zoom = target
    requestDraw()
  }
  byId('in').onclick = () => scale(1.25)
  byId('out').onclick = () => scale(.8)
  canvas.addEventListener('wheel', event => {
    event.preventDefault()
    const delta = event.deltaY * (event.deltaMode === 1 ? 16 : 1)
    scale(Math.exp(-clamp(delta, -180, 180) * .002), event.offsetX, event.offsetY)
  }, {passive: false})

  const contacts = new Map<number, T.Vector2>()
  let pan = false
  canvas.oncontextmenu = event => event.preventDefault()
  canvas.onpointerdown = event => {
    canvas.setPointerCapture(event.pointerId)
    if (!contacts.size) pan = event.shiftKey || event.button !== 0
    contacts.set(event.pointerId, new T.Vector2(event.offsetX, event.offsetY))
  }
  canvas.onlostpointercapture = event => { contacts.delete(event.pointerId) }
  canvas.onpointermove = event => {
    const old = contacts.get(event.pointerId)
    if (!old || contacts.size > 2) return
    const next = new T.Vector2(event.offsetX, event.offsetY)
    const dx = next.x - old.x, dy = next.y - old.y
    if (contacts.size === 2 || pan) {
      panX -= dx * span / panelHeight / contacts.size
      panY += dy * span / panelHeight / contacts.size
      for (const other of contacts.values()) {
        if (other !== old) {
          const mid = next.clone().lerp(other, .5)
          scale(next.distanceTo(other) / Math.max(1, old.distanceTo(other)), mid.x, mid.y)
        }
      }
    } else {
      yaw -= dx * .009
      pitch = clamp(pitch - dy * .009, -1.47, 1.47)
    }
    old.copy(next)
    requestDraw()
  }

  function resize() {
    width = Math.max(1, canvas.clientWidth)
    height = Math.max(1, canvas.clientHeight)
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2, 3000 / Math.max(width, height)))
    renderer.setSize(width, height, false)
    fit = 0
    requestDraw()
  }
  new ResizeObserver(resize).observe(canvas)
  resize()
  choose('Apose', true)
}

try {
  init()
} catch (error) {
  console.error(error)
  byId('status').textContent = '素体载入失败，请使用支持 WebGL 2 的浏览器。'
}
