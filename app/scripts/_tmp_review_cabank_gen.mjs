import fs from 'fs'
import path from 'path'
import { attachFlow, flowKit, sleep } from './lib/flowDriver.js'
import * as mp from '../server/lib/mediaPaths.js'

const PROJECT_ID = '7793ba18-fb32-4e3a-b1ed-ce53e289a527'
const OUT_DIR = path.join(mp.DOWNLOADS, 'seoyeori', 'ca_bank', 'base_boards', '_review_dec03_gen')
fs.mkdirSync(OUT_DIR, { recursive: true })

const { page, release } = await attachFlow({ port: 9222, projectId: PROJECT_ID, lang: 'en' })
const kit = flowKit(page)
try {
  await kit.backToList().catch(() => {})
  await sleep(1500)
  const snap = await kit.imageSnapshot()
  console.log(`현재 갤러리 이미지 ${snap.items.length}개`)
  const items = snap.items.slice(0, 20) // 안전하게 최근 20개까지
  let i = 0
  for (const it of items) {
    i++
    const out = path.join(OUT_DIR, `item_${String(i).padStart(2, '0')}.jpg`)
    try {
      const bytes = await kit.saveImage(it.src, out)
      console.log(`  ${i}: 저장 ${path.basename(out)} (${Math.round(bytes / 1024)}KB) id=${it.id}`)
    } catch (e) {
      console.log(`  ${i}: 저장 실패 (${e.message}) id=${it.id}`)
    }
  }
} finally {
  await release()
}
