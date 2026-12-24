import * as THREE from 'three'
import {
  SCENE_IDS,
  SCENE_PRESETS,
  TOPPER_STYLES,
  TREE_MORPHOLOGIES,
  WRAP_PATTERNS,
} from '../recipe/presets.ts'
import type { ResolvedRecipe, SceneId, TopperStyle, TreeMorphology, WrapPattern } from '../recipe/types.ts'
import { buildTreeTiers } from '../layout/tree-envelope.ts'
import { placeGifts } from '../layout/placement.ts'
import { OrbitController } from './orbit-controller.ts'
import { createHaloTexture, createSceneLights, createSnowfall, setupStudioEnvironment } from './atmosphere.ts'
import { buildChristmasTree, createSeededRng, type BuiltTree } from './tree-builder.ts'
import { createGiftBoxActor, type GiftBoxActor } from './gift-box.ts'
import { GiftInspectorViewer } from './inspector.ts'

interface UiStrings {
  loading: string
  hint: string
  progress: (opened: number, total: number) => string
  rewrap: string
  close: string
  backToTree: string
  prevGift: string
  nextGift: string
  exportGlb: string
  exporting: string
  exported: string
  spinToggle: string
  resetView: string
  inspectHint: string
  customizeBtn: string
  customizeTitle: string
  sceneLabel: string
  treeShapeLabel: string
  topperLabel: string
  patternLabel: string
  lightsLabel: string
  snowLabel: string
  webglFallback: string
  giftButtonAria: (idx: number, title: string, isOpened: boolean) => string
  morphologyNames: Record<TreeMorphology, string>
  topperNames: Record<TopperStyle, string>
  patternNames: Record<WrapPattern, string>
}

const I18N: Record<'zh-Hans' | 'en' | 'ja', UiStrings> = {
  'zh-Hans': {
    loading: '正在点亮圣诞树…',
    hint: '拖动旋转 · 滚轮/双指缩放 · 点击树上的礼盒拆开',
    progress: (o, t) => `${o} / ${t} 份礼物`,
    rewrap: '重新包好',
    close: '关闭',
    backToTree: '回到树下',
    prevGift: '上一份',
    nextGift: '下一份',
    exportGlb: '导出 GLB',
    exporting: '正在导出…',
    exported: '已下载 .glb',
    spinToggle: '自动旋转',
    resetView: '重置视角',
    inspectHint: '拖动 360° 欣赏 · 滚轮/双指缩放',
    customizeBtn: '工坊调色',
    customizeTitle: '圣诞树工坊定制',
    sceneLabel: '场景氛围',
    treeShapeLabel: '树型轮廓',
    topperLabel: '树顶星饰',
    patternLabel: '礼盒花纹',
    lightsLabel: '圣诞彩灯',
    snowLabel: '飘雪效果',
    webglFallback: '当前浏览器暂时无法开启 3D 画面，但你仍然可以点击下方礼盒阅读每一份留言。建议使用 Safari、Chrome 或 Edge 打开。',
    giftButtonAria: (i, title, isOpened) => (isOpened ? `查看第 ${i + 1} 份礼物：${title}` : `拆开第 ${i + 1} 份礼物`),
    morphologyNames: { classic: '经典松树', lush: '丰茂圆润', slim: '修长优雅', alpine: '高山云杉' },
    topperNames: { star: '经典星星', snowflake: '冰晶雪花', crescent: '冬日新月', crystal: '棱光水晶', bow: '丝绒蝴蝶结' },
    patternNames: { solid: '纯色', striped: '条纹', polka: '波点', plaid: '格纹', foil: '烫金' },
  },
  en: {
    loading: 'Lighting the Christmas tree…',
    hint: 'Drag to orbit · Scroll or pinch to zoom · Tap any gift box to unwrap',
    progress: (o, t) => `${o} / ${t} gifts`,
    rewrap: 'Re-wrap all',
    close: 'Close',
    backToTree: 'Back to tree',
    prevGift: 'Prev',
    nextGift: 'Next',
    exportGlb: 'Export GLB',
    exporting: 'Exporting…',
    exported: 'Saved .glb',
    spinToggle: 'Auto-spin',
    resetView: 'Reset view',
    inspectHint: 'Drag to inspect 360° · Pinch / scroll to zoom',
    customizeBtn: 'Customize',
    customizeTitle: 'Workshop Controls',
    sceneLabel: 'Atmosphere',
    treeShapeLabel: 'Tree Shape',
    topperLabel: 'Tree Topper',
    patternLabel: 'Wrap Pattern',
    lightsLabel: 'Fairy Lights',
    snowLabel: 'Snowfall',
    webglFallback: '3D WebGL is unavailable in this browser, but you can still open each gift below to read its note.',
    giftButtonAria: (i, title, isOpened) => (isOpened ? `View gift ${i + 1}: ${title}` : `Unwrap gift ${i + 1}`),
    morphologyNames: { classic: 'Classic', lush: 'Lush', slim: 'Slim', alpine: 'Alpine' },
    topperNames: { star: 'Star', snowflake: 'Snowflake', crescent: 'Crescent', crystal: 'Crystal', bow: 'Ribbon Bow' },
    patternNames: { solid: 'Solid', striped: 'Striped', polka: 'Polka', plaid: 'Plaid', foil: 'Foil' },
  },
  ja: {
    loading: 'クリスマスツリーを灯しています…',
    hint: 'ドラッグで回転 · ピンチ/ホイールで拡大 · プレゼントをクリックして開封',
    progress: (o, t) => `${o} / ${t} 個のギフト`,
    rewrap: '包み直す',
    close: '閉じる',
    backToTree: 'ツリーへ戻る',
    prevGift: '前へ',
    nextGift: '次へ',
    exportGlb: 'GLBを書き出す',
    exporting: '書き出し中…',
    exported: '保存しました',
    spinToggle: '自動回転',
    resetView: '視点リセット',
    inspectHint: 'ドラッグで360°鑑賞 · 拡大縮小対応',
    customizeBtn: 'カスタム',
    customizeTitle: 'ツリー工房',
    sceneLabel: 'シーン',
    treeShapeLabel: 'ツリーのシルエット',
    topperLabel: 'ツリートップ',
    patternLabel: '包装紙の柄',
    lightsLabel: 'イルミネーション',
    snowLabel: '雪の演出',
    webglFallback: 'このブラウザでは3D表示が利用できませんが、下のトレイからメッセージを読むことができます。',
    giftButtonAria: (i, title, isOpened) => (isOpened ? `ギフト ${i + 1}: ${title}` : `ギフト ${i + 1} を開ける`),
    morphologyNames: { classic: 'クラシック', lush: 'ふっくら', slim: 'スリム', alpine: 'アルパイン' },
    topperNames: { star: '星', snowflake: '雪の結晶', crescent: '三日月', crystal: 'クリスタル', bow: 'リボン' },
    patternNames: { solid: '無地', striped: 'ストライプ', polka: 'ドット', plaid: 'チェック', foil: 'ゴールド箔' },
  },
}

export function mountWorkshopApp(initialRecipe: ResolvedRecipe): void {
  const recipe: ResolvedRecipe = structuredClone(initialRecipe)
  const strings = I18N[recipe.meta.language] ?? I18N['zh-Hans']
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  document.documentElement.lang = recipe.meta.language
  document.title = recipe.meta.title

  const stageEl = document.getElementById('stage')!
  const titleEl = document.getElementById('treeTitle')!
  const subtitleEl = document.getElementById('treeSubtitle')!
  const dateEl = document.getElementById('dateBadge')!
  const noticeEl = document.getElementById('notice')!
  const hintEl = document.getElementById('hint')!
  const trayEl = document.getElementById('tray')!
  const countEl = document.getElementById('count')!
  const resetBtn = document.getElementById('reset') as HTMLButtonElement
  const customizeToggleBtn = document.getElementById('customizeToggle') as HTMLButtonElement
  const customizerEl = document.getElementById('customizer')!

  const dialogEl = document.getElementById('dialog')!
  const closeBtn = document.getElementById('close') as HTMLButtonElement
  const returnBtn = document.getElementById('returnBtn') as HTMLButtonElement
  const prevBtn = document.getElementById('prevGift') as HTMLButtonElement
  const nextBtn = document.getElementById('nextGift') as HTMLButtonElement
  const giftBadgeEl = document.getElementById('giftBadge')!
  const giftTitleEl = document.getElementById('giftTitle')!
  const giftNoteEl = document.getElementById('giftNote')!
  const giftSigEl = document.getElementById('giftSignature')!
  const inspectorStageEl = document.getElementById('inspectorStage')!
  const inspectorHintEl = document.getElementById('inspectorHint')!
  const spinBtn = document.getElementById('spinToggle') as HTMLButtonElement
  const resetViewBtn = document.getElementById('resetView') as HTMLButtonElement
  const exportGlbBtn = document.getElementById('exportGlb') as HTMLButtonElement

  // Populate static localized copy safely via textContent
  titleEl.textContent = recipe.meta.title
  subtitleEl.textContent = recipe.meta.subtitle
  dateEl.textContent = ''
  const locLine = document.createElement('span')
  locLine.textContent = recipe.meta.locationLabel
  const br = document.createElement('br')
  const dateLine = document.createElement('span')
  dateLine.textContent = recipe.meta.dateLabel
  dateEl.append(locLine, br, dateLine)

  noticeEl.textContent = strings.loading
  hintEl.textContent = strings.hint
  resetBtn.textContent = strings.rewrap
  closeBtn.setAttribute('aria-label', strings.close)
  returnBtn.textContent = strings.backToTree
  prevBtn.textContent = strings.prevGift
  nextBtn.textContent = strings.nextGift
  exportGlbBtn.textContent = strings.exportGlb
  spinBtn.textContent = strings.spinToggle
  resetViewBtn.textContent = strings.resetView
  inspectorHintEl.textContent = strings.inspectHint
  giftSigEl.textContent = `— ${recipe.meta.sender}`

  if (!recipe.meta.allowCustomize) {
    customizeToggleBtn.hidden = true
  } else {
    customizeToggleBtn.hidden = false
    customizeToggleBtn.textContent = strings.customizeBtn
  }

  function applySceneTheme(sceneId: SceneId) {
    const preset = SCENE_PRESETS[sceneId]
    document.body.style.background = preset.backgroundCss
    document.documentElement.style.setProperty('--accent', preset.accentColor)
    document.documentElement.style.setProperty('--card-paper', preset.cardPaper)
    document.documentElement.style.setProperty('--card-ink', preset.cardInk)
    const themeMeta = document.querySelector('meta[name="theme-color"]')
    if (themeMeta) themeMeta.setAttribute('content', preset.themeColor)
  }
  applySceneTheme(recipe.scene)

  // State
  const opened = new Set<number>()
  let selectedIndex = -1
  let pendingTimer: number | null = null
  let lastFocused: HTMLElement | null = null
  let inspector: GiftInspectorViewer | null = null
  let giftButtons: HTMLButtonElement[] = []

  // 3D controller hooks (populated if WebGL succeeds)
  let sceneBridge: {
    reveal: (idx: number) => void
    resetAll: () => void
    getInspectableModel: (idx: number) => THREE.Object3D | null
    rebuild: () => void
  } | null = null

  function renderTray() {
    trayEl.textContent = ''
    giftButtons = recipe.gifts.map((g, idx) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'giftbtn'
      btn.style.setProperty('--wrap', g.wrapping.boxColor)
      btn.style.setProperty('--ribbon', g.wrapping.ribbonColor)
      btn.innerHTML = '<span class="parcel"><span class="bow"></span></span>'
      btn.onclick = () => openGift(idx)
      trayEl.appendChild(btn)
      return btn
    })
    updateProgressUi()
  }

  function updateProgressUi() {
    giftButtons.forEach((btn, idx) => {
      const isOpened = opened.has(idx)
      btn.classList.toggle('opened', isOpened)
      btn.setAttribute('aria-pressed', String(isOpened))
      btn.setAttribute('aria-label', strings.giftButtonAria(idx, recipe.gifts[idx].title, isOpened))
    })
    countEl.textContent = strings.progress(opened.size, recipe.gifts.length)
    resetBtn.hidden = opened.size === 0
  }

  function showGiftModal(idx: number) {
    selectedIndex = idx
    const gift = recipe.gifts[idx]
    giftBadgeEl.textContent = `${String(idx + 1).padStart(2, '0')} / ${String(recipe.gifts.length).padStart(2, '0')}`
    giftTitleEl.textContent = gift.title
    giftNoteEl.textContent = gift.note
    exportGlbBtn.textContent = strings.exportGlb
    exportGlbBtn.disabled = false
    prevBtn.disabled = recipe.gifts.length <= 1
    nextBtn.disabled = recipe.gifts.length <= 1

    dialogEl.classList.add('visible')
    dialogEl.setAttribute('aria-hidden', 'false')

    if (sceneBridge) {
      if (!inspector) {
        try {
          inspector = new GiftInspectorViewer(inspectorStageEl)
        } catch (err) {
          console.warn('3D Inspector unavailable:', err)
        }
      }
      if (inspector) {
        inspector.show(sceneBridge.getInspectableModel(idx), gift.id)
        spinBtn.setAttribute('aria-pressed', String(inspector.isSpinning()))
      }
    }
    closeBtn.focus()
  }

  function closeGiftModal() {
    dialogEl.classList.remove('visible')
    dialogEl.setAttribute('aria-hidden', 'true')
    inspector?.hide()
    if (lastFocused && typeof lastFocused.focus === 'function') {
      lastFocused.focus()
    }
    selectedIndex = -1
  }

  function openGift(idx: number) {
    if (pendingTimer !== null) {
      window.clearTimeout(pendingTimer)
      pendingTimer = null
    }
    lastFocused = giftButtons[idx] ?? null
    const fresh = !opened.has(idx)
    opened.add(idx)
    updateProgressUi()

    if (sceneBridge) {
      sceneBridge.reveal(idx)
      if (fresh && !reducedMotion) {
        pendingTimer = window.setTimeout(() => showGiftModal(idx), 920)
      } else {
        showGiftModal(idx)
      }
    } else {
      showGiftModal(idx)
    }
  }

  closeBtn.onclick = closeGiftModal
  returnBtn.onclick = closeGiftModal
  prevBtn.onclick = () => {
    if (selectedIndex < 0) return
    const nextIdx = (selectedIndex - 1 + recipe.gifts.length) % recipe.gifts.length
    opened.add(nextIdx)
    updateProgressUi()
    sceneBridge?.reveal(nextIdx)
    showGiftModal(nextIdx)
  }
  nextBtn.onclick = () => {
    if (selectedIndex < 0) return
    const nextIdx = (selectedIndex + 1) % recipe.gifts.length
    opened.add(nextIdx)
    updateProgressUi()
    sceneBridge?.reveal(nextIdx)
    showGiftModal(nextIdx)
  }

  spinBtn.onclick = () => {
    if (!inspector) return
    const spinning = inspector.toggleSpin()
    spinBtn.setAttribute('aria-pressed', String(spinning))
  }
  resetViewBtn.onclick = () => inspector?.resetView()
  exportGlbBtn.onclick = async () => {
    if (!inspector) return
    exportGlbBtn.disabled = true
    exportGlbBtn.textContent = strings.exporting
    try {
      await inspector.exportCurrentGlb()
      exportGlbBtn.textContent = strings.exported
      window.setTimeout(() => {
        exportGlbBtn.textContent = strings.exportGlb
        exportGlbBtn.disabled = false
      }, 1600)
    } catch (err) {
      console.error('GLB export failed:', err)
      exportGlbBtn.textContent = strings.exportGlb
      exportGlbBtn.disabled = false
    }
  }

  dialogEl.addEventListener('click', e => {
    if (e.target === dialogEl) closeGiftModal()
  })

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (dialogEl.classList.contains('visible')) {
        closeGiftModal()
      } else if (!customizerEl.hidden) {
        customizerEl.hidden = true
      }
    }
  })

  resetBtn.onclick = () => {
    if (pendingTimer !== null) {
      window.clearTimeout(pendingTimer)
      pendingTimer = null
    }
    closeGiftModal()
    opened.clear()
    updateProgressUi()
    sceneBridge?.resetAll()
  }

  // Optional live customizer panel
  function buildCustomizerDrawer() {
    if (!recipe.meta.allowCustomize) return
    customizerEl.textContent = ''

    const head = document.createElement('div')
    head.className = 'cust-head'
    const title = document.createElement('strong')
    title.textContent = strings.customizeTitle
    const close = document.createElement('button')
    close.type = 'button'
    close.className = 'cust-close'
    close.textContent = '×'
    close.setAttribute('aria-label', strings.close)
    close.onclick = () => {
      customizerEl.hidden = true
    }
    head.append(title, close)
    customizerEl.appendChild(head)

    const makeSelectRow = (labelText: string, options: Array<{ value: string; label: string }>, current: string, onChange: (val: string) => void) => {
      const row = document.createElement('label')
      row.className = 'cust-row'
      const span = document.createElement('span')
      span.textContent = labelText
      const sel = document.createElement('select')
      for (const opt of options) {
        const o = document.createElement('option')
        o.value = opt.value
        o.textContent = opt.label
        if (opt.value === current) o.selected = true
        sel.appendChild(o)
      }
      sel.onchange = () => onChange(sel.value)
      row.append(span, sel)
      customizerEl.appendChild(row)
    }

    const makeToggleRow = (labelText: string, checked: boolean, onChange: (val: boolean) => void) => {
      const row = document.createElement('label')
      row.className = 'cust-row cust-toggle'
      const span = document.createElement('span')
      span.textContent = labelText
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.checked = checked
      input.onchange = () => onChange(input.checked)
      row.append(span, input)
      customizerEl.appendChild(row)
    }

    makeSelectRow(
      strings.sceneLabel,
      SCENE_IDS.map(id => ({
        value: id,
        label: recipe.meta.language === 'en' ? SCENE_PRESETS[id].labelEn : SCENE_PRESETS[id].label,
      })),
      recipe.scene,
      val => {
        const nextScene = val as SceneId
        const p = SCENE_PRESETS[nextScene]
        recipe.scene = nextScene
        recipe.tree.foliageColors = [...p.foliageColors]
        recipe.tree.trunkColor = p.trunkColor
        recipe.tree.topperColor = p.topperColor
        recipe.tree.snowDusting = p.snowDusting
        recipe.lighting.lightColors = [...p.lightColors]
        recipe.lighting.garlandColor = p.garlandColor
        recipe.lighting.exposure = p.exposure
        recipe.decorations.ornamentColors = [...p.ornamentColors]
        recipe.decorations.ornamentFinish = p.ornamentFinish
        recipe.decorations.snowDensity = p.snowDensity
        recipe.gifts.forEach((g, idx) => {
          const w = p.wrappingPalette[idx % p.wrappingPalette.length]
          g.wrapping.boxColor = w.boxColor
          g.wrapping.ribbonColor = w.ribbonColor
        })
        applySceneTheme(nextScene)
        renderTray()
        sceneBridge?.rebuild()
      },
    )

    if (!recipe.tree.body) {
      makeSelectRow(
        strings.treeShapeLabel,
        TREE_MORPHOLOGIES.map(m => ({ value: m, label: strings.morphologyNames[m] })),
        recipe.tree.morphology,
        val => {
          recipe.tree.morphology = val as TreeMorphology
          recipe.tree.tierSpecs = buildTreeTiers({
            morphology: recipe.tree.morphology,
            height: recipe.tree.height,
            tiers: recipe.tree.tiers,
            fullness: recipe.tree.fullness,
          })
          const { placed } = placeGifts(
            recipe.gifts.map(g => ({
              id: g.id,
              title: g.title,
              note: g.note,
              wrapping: g.wrapping,
              model: g.model,
            })),
            recipe.tree,
          )
          recipe.gifts = placed
          sceneBridge?.rebuild()
        },
      )
    }

    if (!recipe.tree.topperModel) {
      makeSelectRow(
        strings.topperLabel,
        TOPPER_STYLES.map(t => ({ value: t, label: strings.topperNames[t] })),
        recipe.tree.topper,
        val => {
          recipe.tree.topper = val as TopperStyle
          sceneBridge?.rebuild()
        },
      )
    }

    makeSelectRow(
      strings.patternLabel,
      WRAP_PATTERNS.map(p => ({ value: p, label: strings.patternNames[p] })),
      recipe.gifts[0]?.wrapping.pattern ?? 'solid',
      val => {
        const pat = val as WrapPattern
        recipe.gifts.forEach(g => {
          g.wrapping.pattern = pat
        })
        sceneBridge?.rebuild()
      },
    )

    makeToggleRow(strings.lightsLabel, recipe.lighting.fairyLights, val => {
      recipe.lighting.fairyLights = val
      sceneBridge?.rebuild()
    })

    makeToggleRow(strings.snowLabel, recipe.decorations.snowfall, val => {
      recipe.decorations.snowfall = val
      sceneBridge?.rebuild()
    })

    customizeToggleBtn.onclick = () => {
      customizerEl.hidden = !customizerEl.hidden
    }
  }

  renderTray()
  buildCustomizerDrawer()

  // Initialize main 3D Tree WebGL Scene
  try {
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.85))
    renderer.setClearColor(0x000000, 0)
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = recipe.lighting.exposure
    renderer.domElement.setAttribute('aria-label', recipe.meta.title)
    stageEl.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    setupStudioEnvironment(renderer, scene)
    const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 90)
    const haloTexture = createHaloTexture(64)

    const lightsRig = createSceneLights(SCENE_PRESETS[recipe.scene])
    scene.add(lightsRig.group)

    const world = new THREE.Group()
    scene.add(world)

    let builtTree: BuiltTree | null = null
    let actors: GiftBoxActor[] = []
    let hitTargets: THREE.Mesh[] = []
    let snowfall = createSnowfall(0, '#ffffff', haloTexture, createSeededRng(recipe.tree.seed + 7))
    scene.add(snowfall.points)

    const raycaster = new THREE.Raycaster()
    const pointerNdc = new THREE.Vector2()
    let baseDist = 13.4

    function updateCameraSize() {
      const w = stageEl.clientWidth
      const h = Math.max(stageEl.clientHeight, 1)
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
      const treeHeightScale = recipe.tree.height / 6.0
      baseDist = 13.4 * treeHeightScale * Math.max(1, 0.78 / camera.aspect)
    }

    function rebuildSceneContents() {
      const preset = SCENE_PRESETS[recipe.scene]
      renderer.toneMappingExposure = recipe.lighting.exposure
      lightsRig.applyPreset(preset)

      if (builtTree) {
        world.remove(builtTree.group)
        builtTree.dispose()
      }
      for (const a of actors) {
        world.remove(a.group)
        a.dispose()
      }
      scene.remove(snowfall.points)
      snowfall.dispose()

      builtTree = buildChristmasTree(recipe.tree, recipe.lighting, recipe.decorations, preset, haloTexture)
      world.add(builtTree.group)

      actors = recipe.gifts.map(gift => {
        const actor = createGiftBoxActor(
          gift,
          haloTexture,
          loaded => {
            if (selectedIndex === loaded.gift.index && dialogEl.classList.contains('visible')) {
              inspector?.show(loaded.inspectableModel, loaded.gift.id)
            }
          },
          recipe.tree.giftMount,
        )
        if (opened.has(gift.index)) {
          actor.targetOpen = 1
          actor.openAmount = 1
        }
        world.add(actor.group)
        return actor
      })
      hitTargets = actors.map(a => a.hitTarget)

      snowfall = createSnowfall(
        recipe.decorations.snowfall ? recipe.decorations.snowDensity : 0,
        preset.snowColor,
        haloTexture,
        createSeededRng(recipe.tree.seed + 19),
      )
      scene.add(snowfall.points)
      updateCameraSize()
    }

    const orbit = new OrbitController({
      element: renderer.domElement,
      initialAzimuth: 0.08,
      initialElevation: 0.13,
      initialZoom: 1,
      minElevation: -0.09,
      maxElevation: 0.52,
      minZoom: 0.65,
      maxZoom: 1.48,
      onInteract: () => {
        if (pendingTimer !== null) {
          window.clearTimeout(pendingTimer)
          pendingTimer = null
        }
      },
      onHover: (clientX, clientY) => {
        const rect = renderer.domElement.getBoundingClientRect()
        pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
        raycaster.setFromCamera(pointerNdc, camera)
        const hits = raycaster.intersectObjects(hitTargets, false)
        renderer.domElement.style.cursor = hits.length > 0 ? 'pointer' : 'grab'
      },
      onTap: (clientX, clientY) => {
        const rect = renderer.domElement.getBoundingClientRect()
        pointerNdc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1)
        raycaster.setFromCamera(pointerNdc, camera)
        const hits = raycaster.intersectObjects(hitTargets, false)
        if (hits.length > 0) {
          const idx = hits[0].object.userData.giftIndex as number
          const actor = actors[idx]
          if (!actor) return
          // Prevent accidentally clicking a gift on the far occluded side of the tree
          const gp = new THREE.Vector3()
          actor.group.getWorldPosition(gp)
          const camHoriz = new THREE.Vector3(camera.position.x, 0, camera.position.z)
          if (new THREE.Vector3(gp.x, 0, gp.z).dot(camHoriz) > -0.12) {
            openGift(idx)
          }
        }
      },
    })

    rebuildSceneContents()
    window.addEventListener('resize', updateCameraSize)

    sceneBridge = {
      reveal(idx: number) {
        const actor = actors[idx]
        if (!actor) return
        actor.targetOpen = 1
        orbit.focusAngle(actor.gift.placement.angle, 0.12)
      },
      resetAll() {
        actors.forEach(a => {
          a.targetOpen = 0
        })
        orbit.reset()
      },
      getInspectableModel(idx: number) {
        return actors[idx]?.inspectableModel ?? null
      },
      rebuild: rebuildSceneContents,
    }

    const startTime = performance.now()
    let lastTime = startTime

    function animate(now: number) {
      requestAnimationFrame(animate)
      const dt = Math.min(0.05, (now - lastTime) / 1000)
      lastTime = now
      const elapsed = (now - startTime) / 1000

      orbit.update(dt)
      const d = baseDist * orbit.zoom
      const centerY = builtTree?.centerY ?? 3.1
      camera.position.set(
        Math.sin(orbit.azimuth) * Math.cos(orbit.elevation) * d,
        centerY + Math.sin(orbit.elevation) * d,
        Math.cos(orbit.azimuth) * Math.cos(orbit.elevation) * d,
      )
      camera.lookAt(0, centerY, 0)
      camera.updateMatrixWorld()

      builtTree?.update(elapsed, camera.quaternion, reducedMotion)
      for (const actor of actors) {
        actor.update(dt, elapsed, reducedMotion)
      }
      snowfall.update(dt, elapsed, reducedMotion)
      renderer.render(scene, camera)
    }

    requestAnimationFrame(animate)
    noticeEl.style.display = 'none'
  } catch (err) {
    console.warn('3D WebGL unavailable:', err)
    noticeEl.textContent = strings.webglFallback
    stageEl.textContent = ''
  }
}
