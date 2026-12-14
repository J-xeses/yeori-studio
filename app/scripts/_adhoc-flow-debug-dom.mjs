import fs from 'fs'
import os from 'os'
import path from 'path'
import { attachFlow, flowKit, sleep } from './lib/flowDriver.js'

const projectUrlFile = path.join(os.tmpdir(), 'flow-adhoc-style-test-project.txt')
const url = fs.readFileSync(projectUrlFile, 'utf-8').trim()
const projectId = url.match(/\/project\/([a-zA-Z0-9-]+)/)[1]

async function main() {
  const { page, release } = await attachFlow({ port: 9222, projectId, lang: 'en' })
  const kit = flowKit(page)
  await kit.backToList()
  await kit.setImageMode()
  await kit.openImagePopup()
  await sleep(300)
  await kit.clickAt({ x: 823, y: 583 })
  await sleep(800)
  const info = await page.evaluate(() => {
    const out = []
    for (const el of document.querySelectorAll('*')) {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      const role = el.getAttribute && el.getAttribute('role')
      const cls = el.className && typeof el.className === 'string' ? el.className : ''
      if ((role && /menu|listbox|option/i.test(role)) || /overlay|menu|cdk-overlay/i.test(cls)) {
        out.push({ tag: el.tagName, role, cls: cls.slice(0,80), text: (el.textContent||'').trim().slice(0,60), rect: [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height)] })
      }
    }
    return out
  })
  console.log(JSON.stringify(info, null, 2))
  await page.keyboard.press('Escape').catch(() => {})
  await release()
}
main().catch(e => { console.error('ERROR:', e.message); process.exit(1) })
