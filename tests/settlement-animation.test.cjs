const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { createRequire } = require('node:module')
const ROOT = path.resolve(__dirname, '..')
const nativePath = path.join(ROOT, 'src/wxcomponents/settlement-animation/index.js')
const nativeRequire = createRequire(nativePath)
const { motionStyle } = nativeRequire('./timeline')
const { outputText } = ts.transpileModule(fs.readFileSync(path.join(ROOT, 'src/utils/settlementIntro.ts'), 'utf8'), { compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2020 } })
const compiled = { exports:{} }
vm.runInNewContext(outputText, { exports:compiled.exports })
const { createSettlementIntroGate, settlementOutcome } = compiled.exports
const identity = { roomId:'room', settlementId:'settlement', openId:'alice' }

test('only live grants play once; history, duplicates and a different participant cannot consume them', () => {
  const gate = createSettlementIntroGate()
  assert.equal(gate.consume(identity), false)
  assert.equal(gate.prepare(identity), true)
  assert.equal(gate.prepare(identity), true)
  assert.equal(gate.consume({...identity,openId:'bob'}), false)
  assert.equal(gate.consume({...identity,settlementId:'older'}), false)
  assert.equal(gate.consume(identity), true)
  assert.equal(gate.consume(identity), false)
  assert.equal(gate.prepare(identity), false)
  assert.equal(gate.prepare({...identity,openId:'bob'}), true)
  assert.equal(gate.consume({...identity,openId:'bob'}), true)
  assert.equal(gate.prepare({...identity,settlementId:''}), false)
  assert.equal(createSettlementIntroGate().consume(identity), false)
})

test('positive/negative scores select the correct art; a draw or missing/invalid data selects no animation', () => {
  assert.equal(settlementOutcome(128), 'win')
  assert.equal(settlementOutcome(-64), 'lose')
  for (const value of [0,undefined,NaN,Infinity]) assert.equal(settlementOutcome(value), null)
})

function player(mode='win', supported=true) {
  let definition
  let animationComplete
  const timers = new Map(), styles = new Map(), events = []
  let timerId = 0, started = 0, cancelled = 0
  const worklet = {
    shared:value=>({value}), Easing:{linear:x=>x}, runOnJS:fn=>fn, runOnUI:fn=>fn,
    timing:(_to,_options,cb)=>{started++;animationComplete=cb;return 0},
    cancelAnimation:()=>{cancelled++}
  }
  vm.runInNewContext(fs.readFileSync(nativePath,'utf8'), {
    require:nativeRequire, Component:def=>{definition=def}, console,
    wx:{worklet:supported?worklet:undefined,getWindowInfo:()=>({windowWidth:390,windowHeight:844,statusBarHeight:47,screenHeight:844,safeArea:{bottom:810}})},
    setTimeout:(fn,ms)=>{const id=++timerId;timers.set(id,{fn,ms});return id}, clearTimeout:id=>timers.delete(id)
  })
  const instance = {
    ...definition.methods, properties:{outcome:mode,score:mode==='win'?'+128':'-64'},data:{...definition.data},
    setData(data,cb){Object.assign(this.data,data);if(cb)cb()},
    triggerEvent(name,data){events.push({name,data})},
    applyAnimatedStyle(selector,updater,_options,cb){styles.set(selector,updater);cb({styleId:styles.size})},
    clearAnimatedStyle(selector){styles.delete(selector)}
  }
  definition.lifetimes.attached.call(instance)
  definition.lifetimes.ready.call(instance)
  const load = () => {
    instance.onImageLoad({currentTarget:{dataset:{asset:'background'}}})
    for(const item of instance._config.items.filter(i=>i.kind==='image')) instance.onImageLoad({currentTarget:{dataset:{asset:item.id}}})
  }
  return {instance,definition,events,timers,styles,load,get started(){return started},get cancelled(){return cancelled},complete:()=>animationComplete(true)}
}

for(const mode of ['win','lose']) {
  test(`${mode}: waits for images, runs one UI clock, reveals then completes exactly once`, () => {
    const p=player(mode)
    assert.equal(p.started,0)
    p.load()
    p.load() // repeated image load events cannot start a second clock
    assert.equal(p.started,1)
    assert.equal(p.instance.data.visible,true)
    for(const update of p.styles.values()) {
      const style=update()
      assert.equal(Number.isFinite(style.opacity),true)
    }
    const reveal=[...p.timers.values()].find(t=>t.ms===p.instance._config.duration*.9)
    reveal.fn()
    assert.equal(p.events[0].name,'reveal')
    p.complete()
    p.instance.finish('timeout')
    assert.deepEqual(p.events.map(e=>e.name),['reveal','finish'])
    assert.equal(p.events[1].data.reason,'complete')
    assert.equal(p.timers.size,0)
    assert.equal(p.styles.size,0)
    assert.equal(p.cancelled,1)
  })
  test(`${mode}: all sprite paths exist and every motion frame produces finite styles`, () => {
    const config=nativeRequire(`./${mode}`)
    assert.equal(fs.existsSync(path.join(ROOT,`src/static/settlement/${mode}/background.jpg`)),true)
    for(const item of config.items) {
      if(item.src) assert.equal(fs.existsSync(path.join(ROOT,'src',item.src)),true,item.src)
      for(const frames of [item.transform,item.opacity]) {
        frames.forEach((f,i)=>{assert.ok(f.t>=0&&f.t<=1);if(i)assert.ok(f.t>=frames[i-1].t)})
      }
      for(let t=0;t<=1;t+=.01) {
        const style=motionStyle(item.transform,item.opacity,t)
        assert.ok(Number.isFinite(style.opacity)&&style.opacity>=0&&style.opacity<=1)
        assert.doesNotMatch(style.transform,/NaN|Infinity|undefined/)
      }
      assert.equal(motionStyle(item.transform,item.opacity,1).opacity,0)
    }
  })
}

test('backgrounding stops playback and cannot emit completion twice', () => {
  const p=player();p.load();p.definition.pageLifetimes.hide.call(p.instance);p.complete()
  assert.equal(p.events.length,1)
  assert.equal(p.events[0].data.reason,'hidden')
  assert.equal(p.timers.size,0)
})
test('image failure, timeout and unsupported Worklet reveal the result instead of blocking it', () => {
  const asset=player();asset.instance.onImageError();asset.load();assert.equal(asset.started,0);assert.equal(asset.events[0].data.reason,'asset-error')
  const unsupported=player('lose',false);unsupported.load();assert.equal(unsupported.events[0].data.reason,'unsupported')
  const timeout=player();[...timeout.timers.values()][0].fn();assert.equal(timeout.events[0].data.reason,'timeout')
})
test('unmount during decoding cleans up without notifying a destroyed page', () => {
  const p=player();p.definition.lifetimes.detached.call(p.instance);p.load()
  assert.equal(p.started,0);assert.equal(p.events.length,0);assert.equal(p.timers.size,0)
})
