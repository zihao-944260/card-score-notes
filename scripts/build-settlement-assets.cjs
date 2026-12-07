/** Rasterize the approved code-based designs, keeping per-element motion editable.
 * Dev-only: requires Playwright, sharp + Chromium (or CHROME_PATH). No runtime dependency.
 * Run: node scripts/build-settlement-assets.cjs
 */
const { chromium } = require('playwright')
const fs = require('node:fs/promises')
const sharp = require('sharp')
const path = require('node:path')
const ROOT = path.resolve(__dirname, '..')
const PAD = 22

// x, y, rotation, rotationY, scaleX, scaleY, skewX (same operation order as the preview).
function transform(text = '') {
  const out = [0, 0, 0, 0, 1, 1, 0]
  for (const [, fn, args] of text.matchAll(/(\w+)\(([^)]+)\)/g)) {
    const n = args.split(',').map(parseFloat)
    if (fn === 'translate') { out[0] = n[0]; out[1] = n[1] || 0 }
    if (fn === 'translateY') out[1] = n[0]
    if (fn === 'translateX') out[0] = n[0]
    if (fn === 'rotate') out[2] = n[0]
    if (fn === 'rotateY') out[3] = n[0]
    if (fn === 'scale') { out[4] = n[0]; out[5] = n[1] ?? n[0] }
    if (fn === 'skewX') out[6] = n[0]
  }
  return out
}
function easing(text) {
  const named = { linear: [0, 0, 1, 1], 'ease-out': [0, 0, .58, 1], 'ease-in-out': [.42, 0, .58, 1] }
  return named[text] || text.match(/[\d.-]+/g).map(Number)
}
function tracks(frames, prop) {
  return frames.filter(f => f[prop] !== undefined).map(f => ({
    t: f.computedOffset, v: prop === 'transform' ? transform(f[prop]) : [Number(f[prop])], e: easing(f.easing)
  }))
}
async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  try {
    for (const mode of ['win', 'lose']) {
      const page = await browser.newPage({ viewport: { width: 800, height: 900 }, deviceScaleFactor: 2 })
      const source = await fs.readFile(path.join(ROOT, `design/settlement/${mode}.html`), 'utf8')
      await page.setContent(source)
      await page.evaluate(() => {
        document.querySelectorAll('*').forEach(el => el.getAnimations().forEach(a => { a.pause(); a.currentTime = 0 }))
      })
      const elements = await page.evaluate(() => {
        const all = []
        document.querySelector('.vf-scene').querySelectorAll('*').forEach(el => {
          const a = el.getAnimations()[0]
          if (a) {
            const id = 'motion-' + all.length
            el.dataset.motion = id
            all.push({ id, frames: a.effect.getKeyframes(), duration: a.effect.getTiming().duration, particle: el.tagName === 'I', score: el.classList.contains('vf-points'), group: el.closest('.vf-heading') ? 'heading' : 'stage' })
          }
        })
        document.querySelectorAll('*').forEach(el => el.getAnimations().forEach(a => a.cancel()))
        return all
      })
      const scene = page.locator('.vf-scene')
      // Measure untransformed layout; transforms are supplied by the native time line.
      await page.addStyleTag({ content: '[data-motion],.vf-heading { transform:none !important; } .vf-scene{opacity:1 !important} .vf-stage{background:transparent}' })
      const geometry = await page.evaluate(() => {
        const scene = document.querySelector('.vf-scene').getBoundingClientRect()
        const heading = document.querySelector('.vf-heading').getBoundingClientRect()
        const rect = (r, parent) => ({ x:r.x-parent.x, y:r.y-parent.y, width:r.width, height:r.height })
        return { width: scene.width, height: scene.height, heading:rect(heading,scene), items:Array.from(document.querySelectorAll('[data-motion]')).map(el => ({ id:el.dataset.motion, ...rect(el.getBoundingClientRect(),el.closest('.vf-heading')?heading:scene), color:getComputedStyle(el).backgroundImage !== 'none' ? getComputedStyle(el).backgroundImage : getComputedStyle(el).backgroundColor, radius:getComputedStyle(el).borderRadius, zIndex:el.closest('.vf-particles') ? '6' : el.closest('.vf-streaks') ? '1' : getComputedStyle(el).zIndex })) }
      })
      const dir = path.join(ROOT, `src/static/settlement/${mode}`)
      await fs.mkdir(dir, { recursive:true })
      const hidden = await page.addStyleTag({ content:'[data-motion],.vf-heading,.vf-particles,.vf-streaks{visibility:hidden !important}' })
      await scene.screenshot({ path:path.join(dir,'background.png') })
      await hidden.evaluate(el => el.remove())
      const manifest = { width:geometry.width, height:geometry.height, duration:mode==='win'?4200:4300, background:mode==='win'?'#231b1c':'#192435', scoreColor:mode==='win'?'#ffe29a':'#dba3ad', heading:{...geometry.heading, rotation:mode==='win'?-12:8}, items:[] }
      for (const item of elements) {
        const box = geometry.items.find(b => b.id===item.id)
        const sprite = { ...box, group:item.group, transform:tracks(item.frames,'transform'), opacity:tracks(item.frames,'opacity') }
        if (item.score) {
          sprite.kind = 'score'
        } else if (item.particle) {
          sprite.kind = 'particle'
        } else {
          sprite.kind = 'image'
          sprite.src = `/static/settlement/${mode}/${item.id}.png`
          sprite.padding = PAD
          await page.evaluate(({id, width, height, pad}) => {
            const original = document.querySelector(`[data-motion="${id}"]`)
            const capture = document.createElement('div')
            capture.id = document.querySelector('[id$="-flight"]').id
            capture.className='asset-capture'
            Object.assign(capture.style,{ position:'absolute',top:'700px',left:'0',width:`${width+pad*2}px`,height:`${height+pad*2}px`,background:'transparent',padding:`${pad}px` })
            const clone=original.cloneNode(true)
            clone.removeAttribute('data-motion')
            Object.assign(clone.style,{position:'relative',left:'0',right:'auto',top:'0',bottom:'auto',margin:'0',width:`${width}px`,height:`${height}px`,transform:'none',opacity:'1',display:getComputedStyle(original).display})
            capture.appendChild(clone);document.body.appendChild(capture)
          }, { id:item.id,width:box.width,height:box.height,pad:PAD })
          await page.locator('.asset-capture').screenshot({ path:path.join(dir,`${item.id}.png`),omitBackground:true })
          await page.locator('.asset-capture').evaluate(el=>el.remove())
        }
        manifest.items.push(sprite)
      }
      await fs.writeFile(path.join(ROOT,`src/wxcomponents/settlement-animation/${mode}.js`),'// Generated by scripts/build-settlement-assets.cjs\nmodule.exports = '+JSON.stringify(manifest)+'\n')
      for (const file of await fs.readdir(dir)) {
        if (!file.endsWith('.png')) continue
        const png = await fs.readFile(path.join(dir, file))
        const isBackground = file === 'background.png'
        const optimized = isBackground
          ? await sharp(png).jpeg({ quality:88, mozjpeg:true }).toBuffer()
          : await sharp(png).png({ palette:true, colours:128, dither:0, effort:10 }).toBuffer()
        await fs.writeFile(path.join(dir,isBackground ? 'background.jpg' : file),optimized)
        if (isBackground) await fs.unlink(path.join(dir,file))
      }
      await page.close()
      console.log(`${mode}: ${manifest.items.length} moving elements, ${geometry.width} × ${geometry.height}`)
    }
  } finally { await browser.close() }
}
main().catch(err=>{console.error(err);process.exitCode=1})
