const win = require('./win')
const lose = require('./lose')
const { motionStyle } = require('./timeline')

Component({
  properties: {
    outcome: { type: String, value: 'win' },
    score: { type: String, value: '' }
  },
  data: {
    stageItems: [],
    headingItems: [],
    stageStyle: '',
    headingStyle: '',
    sceneStyle: '',
    backgroundStyle: '',
    background: '#231b1c',
    backgroundSrc: '',
    scoreStyle: '',
    visible: false
  },
  lifetimes: {
    attached() {
      this._finished = false
      this._started = false
      this._ready = false
      this._images = new Set()
      this._bindings = []
      const mode = this.properties.outcome === 'lose' ? 'lose' : 'win'
      const config = mode === 'win' ? win : lose
      this._config = config
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      const topInset = info.statusBarHeight || 0
      const bottomInset = info.safeArea ? Math.max(0, info.screenHeight - info.safeArea.bottom) : 0
      const scale = Math.min(info.windowWidth / config.width, (info.windowHeight - topInset - bottomInset) / config.height)
      const x = (info.windowWidth - config.width * scale) / 2
      const y = topInset + (info.windowHeight - topInset - bottomInset - config.height * scale) / 2
      const items = config.items.map(item => ({
        id: item.id,
        kind: item.kind,
        src: item.src || '',
        style: `left:${item.x}px;top:${item.y}px;width:${item.width}px;height:${item.height}px;z-index:${item.zIndex === 'auto' ? 0 : item.zIndex};${item.kind === 'particle' ? `background:${item.color};border-radius:${item.radius};` : ''}`,
        imageStyle: `left:-${item.padding || 0}px;top:-${item.padding || 0}px;width:${item.width + 2 * (item.padding || 0)}px;height:${item.height + 2 * (item.padding || 0)}px;`,
        group: item.group
      }))
      this._imageCount = items.filter(item => item.kind === 'image').length + 1
      this.setData({
        background: config.background,
        backgroundSrc: `/static/settlement/${mode}/background.jpg`,
        sceneStyle: `width:${info.windowWidth}px;height:${info.windowHeight}px;background:${config.background};`,
        backgroundStyle: `width:${info.windowWidth}px;height:${info.windowHeight}px;`,
        stageStyle: `left:${x}px;top:${y}px;width:${config.width}px;height:${config.height}px;transform:scale(${scale});`,
        headingStyle: `left:0;top:${config.heading.y}px;width:${config.heading.width}px;height:${config.heading.height}px;transform:rotate(${config.heading.rotation}deg);`,
        scoreStyle: `color:${config.scoreColor};font-size:${mode === 'win' ? 27 : 24}px;`,
        stageItems: items.filter(item => item.group === 'stage'),
        headingItems: items.filter(item => item.group === 'heading')
      })
      // Asset decode / unsupported renderer must never trap the user behind an overlay.
      this._watchdog = setTimeout(() => this.finish('timeout'), config.duration + 3500)
    },
    ready() {
      this._ready = true
      this.tryStart()
    },
    detached() {
      this._finished = true
      this.cleanup()
    }
  },
  pageLifetimes: {
    hide() { this.finish('hidden') }
  },
  methods: {
    swallow() {},
    onImageLoad(event) {
      this._images.add(event.currentTarget.dataset.asset)
      this.tryStart()
    },
    onImageError() { this.finish('asset-error') },
    tryStart() {
      if (this._finished || this._started || !this._ready || this._images.size < this._imageCount) return
      this._started = true
      const api = wx.worklet
      if (!api || !this.applyAnimatedStyle) {
        this.finish('unsupported')
        return
      }
      try {
        const progress = api.shared(0)
        this._progress = progress
        const config = this._config
        let remaining = config.items.length + 1
        const onBound = (selector, result) => {
          if (this._finished) {
            this.clearAnimatedStyle(selector, [result.styleId])
            return
          }
          this._bindings.push({ selector, styleId: result.styleId })
          remaining--
          if (remaining === 0) this.startClock()
        }
        for (const item of config.items) {
          const transformTrack = item.transform
          const opacityTrack = item.opacity
          const selector = '.' + item.id
          this.applyAnimatedStyle(selector, () => {
            'worklet'
            return motionStyle(transformTrack, opacityTrack, progress.value)
          }, { immediate: true, flush: 'sync' }, result => onBound(selector, result))
        }
        this.applyAnimatedStyle('.settlement-scene', () => {
          'worklet'
          return { opacity: progress.value <= .91 ? 1 : Math.max(0, (1 - progress.value) / .09) }
        }, { immediate: true, flush: 'sync' }, result => onBound('.settlement-scene', result))
      } catch (error) {
        console.warn('[SettlementAnimation] initialization failed', error)
        this.finish('unsupported')
      }
    },
    startClock() {
      if (this._finished) return
      this.setData({ visible: true }, () => {
        if (this._finished) return
        const { timing, Easing, runOnJS, runOnUI } = wx.worklet
        const progress = this._progress
        const duration = this._config.duration
        const finish = () => this.finish('complete')
        this._revealTimer = setTimeout(() => {
          if (!this._finished) this.triggerEvent('reveal')
        }, duration * .9)
        try {
          runOnUI(() => {
            'worklet'
            progress.value = timing(1, { duration, easing: Easing.linear }, finished => {
              'worklet'
              if (finished) runOnJS(finish)()
            })
          })()
        } catch (error) {
          console.warn('[SettlementAnimation] playback failed', error)
          this.finish('unsupported')
        }
      })
    },
    finish(reason) {
      if (this._finished) return
      this._finished = true
      this.cleanup()
      this.triggerEvent('finish', { reason })
    },
    cleanup() {
      clearTimeout(this._watchdog)
      clearTimeout(this._revealTimer)
      if (this._progress && wx.worklet) wx.worklet.cancelAnimation(this._progress)
      this._progress = null
      for (const binding of this._bindings || []) {
        this.clearAnimatedStyle(binding.selector, [binding.styleId])
      }
      this._bindings = []
    }
  }
})
