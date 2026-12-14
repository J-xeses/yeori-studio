import fs from 'fs'
import os from 'os'
import path from 'path'
import { attachFlow, flowKit, sleep } from './lib/flowDriver.js'

const projectUrlFile = path.join(os.tmpdir(), 'flow-adhoc-style-test-project.txt')
const url = fs.readFileSync(projectUrlFile, 'utf-8').trim()
const projectId = url.match(/\/project\/([a-zA-Z0-9-]+)/)[1]
const OUT = 'C:/Users/user/AppData/Local/Temp/claude/s/133646010005/scratchpad/flow-model-dd2.png'

async function main() {
  const { page, release } = await attachFlow({ port: 9222, projectId, lang: 'en' })
  const kit = flowKit(page)
  await kit.backToList()
  await kit.setImageMode()
  await kit.openImagePopup()
  await sleep(300)
  await kit.clickAt({ x: 917, y: 649 })
  await sleep(500)
  await page.screenshot({ path: OUT })
  console.log('saved', OUT)
  await page.keyboard.press('Escape').catch(() => {})
  await release()
}
main().catch(e => { console.error('ERROR:', e.message); process.exit(1) })
