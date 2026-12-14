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
  const dd = await kit.rectOf('🍌', 'includes', 'button')
  console.log('dropdown found:', !!dd)
  if (dd) {
    await kit.clickAt(dd)
    const items = await page.evaluate(() => {
      const out = []
      for (const e of document.querySelectorAll('button, [role="menuitem"], [role="option"], li')) {
        const r = e.getBoundingClientRect()
        const t = (e.textContent || '').replace(/\s+/g, ' ').trim()
        if (r.width > 0 && r.height > 0 && t) out.push(t)
      }
      return out
    })
    console.log('menu items:', JSON.stringify(items, null, 2))
  }
  await page.keyboard.press('Escape').catch(() => {})
  await release()
}
main().catch(e => { console.error('ERROR:', e.message); process.exit(1) })
