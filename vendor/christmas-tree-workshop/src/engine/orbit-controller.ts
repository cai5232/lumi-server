export interface OrbitOptions {
  element: HTMLElement
  initialAzimuth?: number
  initialElevation?: number
  initialZoom?: number
  minElevation?: number
  maxElevation?: number
  minZoom?: number
  maxZoom?: number
  rotateSpeed?: number
  zoomSpeed?: number
  onTap?: (clientX: number, clientY: number) => void
  onHover?: (clientX: number, clientY: number) => void
  onInteract?: () => void
}

export class OrbitController {
  azimuth: number
  targetAzimuth: number
  elevation: number
  targetElevation: number
  zoom: number
  targetZoom: number

  private readonly el: HTMLElement
  private readonly minElev: number
  private readonly maxElev: number
  private readonly minZoom: number
  private readonly maxZoom: number
  private readonly rotateSpeed: number
  private readonly zoomSpeed: number
  private readonly onTap?: (x: number, y: number) => void
  private readonly onHover?: (x: number, y: number) => void
  private readonly onInteract?: () => void

  private readonly initialAz: number
  private readonly initialEl: number
  private readonly initialZ: number

  private pointers = new Map<number, { x: number; y: number }>()
  private primaryId: number | null = null
  private startX = 0
  private startY = 0
  private moved = false
  private pinchStartDist = 0
  private pinchStartZoom = 1

  constructor(opts: OrbitOptions) {
    this.el = opts.element
    this.initialAz = opts.initialAzimuth ?? 0.08
    this.initialEl = opts.initialElevation ?? 0.14
    this.initialZ = opts.initialZoom ?? 1
    this.azimuth = this.targetAzimuth = this.initialAz
    this.elevation = this.targetElevation = this.initialEl
    this.zoom = this.targetZoom = this.initialZ
    this.minElev = opts.minElevation ?? -0.14
    this.maxElev = opts.maxElevation ?? 0.62
    this.minZoom = opts.minZoom ?? 0.62
    this.maxZoom = opts.maxZoom ?? 1.55
    this.rotateSpeed = opts.rotateSpeed ?? 0.0082
    this.zoomSpeed = opts.zoomSpeed ?? 0.00075
    this.onTap = opts.onTap
    this.onHover = opts.onHover
    this.onInteract = opts.onInteract

    this.el.addEventListener('pointerdown', this.handlePointerDown)
    this.el.addEventListener('pointermove', this.handlePointerMove)
    this.el.addEventListener('pointerup', this.handlePointerUp)
    this.el.addEventListener('pointercancel', this.handlePointerCancel)
    this.el.addEventListener('wheel', this.handleWheel, { passive: false })
  }

  reset(): void {
    this.targetAzimuth = this.initialAz
    this.targetElevation = this.initialEl
    this.targetZoom = this.initialZ
  }

  focusAngle(angle: number, elevation = 0.12): void {
    const delta = Math.atan2(Math.sin(angle - this.azimuth), Math.cos(angle - this.azimuth))
    this.targetAzimuth = this.azimuth + delta
    this.targetElevation = Math.max(this.minElev, Math.min(this.maxElev, elevation))
  }

  update(dt: number): void {
    const k = Math.min(1, dt * 8.5)
    this.azimuth += (this.targetAzimuth - this.azimuth) * k
    this.elevation += (this.targetElevation - this.elevation) * k
    this.zoom += (this.targetZoom - this.zoom) * k
  }

  dispose(): void {
    this.el.removeEventListener('pointerdown', this.handlePointerDown)
    this.el.removeEventListener('pointermove', this.handlePointerMove)
    this.el.removeEventListener('pointerup', this.handlePointerUp)
    this.el.removeEventListener('pointercancel', this.handlePointerCancel)
    this.el.removeEventListener('wheel', this.handleWheel)
  }

  private getPinchDistance(): number {
    const pts = [...this.pointers.values()]
    if (pts.length < 2) return 0
    return Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y)
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.onInteract?.()
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    this.el.setPointerCapture?.(e.pointerId)

    if (this.pointers.size === 1) {
      this.primaryId = e.pointerId
      this.startX = e.clientX
      this.startY = e.clientY
      this.moved = false
      this.el.style.cursor = 'grabbing'
    } else if (this.pointers.size === 2) {
      this.moved = true
      this.pinchStartDist = this.getPinchDistance()
      this.pinchStartZoom = this.targetZoom
    }
  }

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.pointers.has(e.pointerId)) {
      const prev = this.pointers.get(e.pointerId)!
      const dx = e.clientX - prev.x
      const dy = e.clientY - prev.y
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

      if (this.pointers.size === 1 && this.primaryId === e.pointerId) {
        if (Math.hypot(e.clientX - this.startX, e.clientY - this.startY) > 5) {
          this.moved = true
        }
        this.targetAzimuth -= dx * this.rotateSpeed
        this.targetElevation = Math.max(
          this.minElev,
          Math.min(this.maxElev, this.targetElevation + dy * this.rotateSpeed * 0.45),
        )
      } else if (this.pointers.size === 2 && this.pinchStartDist > 10) {
        const currentDist = this.getPinchDistance()
        const ratio = this.pinchStartDist / Math.max(10, currentDist)
        this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.pinchStartZoom * ratio))
      }
      return
    }

    if (e.pointerType === 'mouse') {
      this.onHover?.(e.clientX, e.clientY)
    }
  }

  private handlePointerUp = (e: PointerEvent): void => {
    const wasPrimary = this.primaryId === e.pointerId
    const wasTap = wasPrimary && !this.moved && this.pointers.size === 1
    this.pointers.delete(e.pointerId)
    if (this.pointers.size === 0) {
      this.primaryId = null
      this.el.style.cursor = 'grab'
    } else if (this.pointers.size === 1) {
      const [remainingId] = this.pointers.keys()
      this.primaryId = remainingId
      this.moved = true
    }
    if (wasTap) {
      this.onTap?.(e.clientX, e.clientY)
    }
  }

  private handlePointerCancel = (e: PointerEvent): void => {
    this.pointers.delete(e.pointerId)
    if (this.pointers.size === 0) {
      this.primaryId = null
      this.el.style.cursor = 'grab'
    }
  }

  private handleWheel = (e: WheelEvent): void => {
    e.preventDefault()
    this.onInteract?.()
    this.targetZoom = Math.max(this.minZoom, Math.min(this.maxZoom, this.targetZoom + e.deltaY * this.zoomSpeed))
  }
}
