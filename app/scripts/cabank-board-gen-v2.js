/**
 * CA_BANK — BASE_CHAR_01~08 보드 재생성 v2: 2x2 복합보드 단일샷 (2026-12-04)
 *
 * 배경: v1(레퍼런스 이미지 앵커 + CU-front 1장씩)로 일관성 개선을 확인했지만, 성준님이 직접
 * 확인한 더 간단한 방법을 제안함 — 레퍼런스 이미지 없이, "공유 정체성 문구(고정)" + "아카타입별
 * 스타일 한 줄(델타)"만으로 2x2 복합보드(CU정면/CU측면/전신정면/전신후면)를 한 번에 생성.
 * 레퍼런스 첨부 단계가 없어 Flow UI 오류("설정 팝업이 열리지 않습니다" 등) 위험도 적고,
 * 8장만 쓰면 끝나 크레딧도 훨씬 적게 든다.
 *
 * 사용법:
 *   node scripts/cabank-board-gen-v2.js --dry
 *   node scripts/cabank-board-gen-v2.js --confirm
 *   node scripts/cabank-board-gen-v2.js --confirm --only=BASE_CHAR_02,BASE_CHAR_05
 *
 * 결과: downloads/seoyeori/ca_bank/base_boards/_v3_board/<CODE>_<slug>.jpg (2x2 복합보드 원본)
 * 메인 계정(port 9222) "12월 03 cabank gen" 프로젝트를 그대로 사용.
 */

import fs from 'fs'
import path from 'path'
import * as mp from '../server/lib/mediaPaths.js'
import { attachFlow, flowKit, sleep } from './lib/flowDriver.js'

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))
const PROFILE_PORTS = { main: 9222, sub: 9223 }
const profile = args.profile === 'sub' ? 'sub' : 'main'
const flowPort = PROFILE_PORTS[profile]
const EXISTING_PROJECT_ID = '7793ba18-fb32-4e3a-b1ed-ce53e289a527' // "12월 03 cabank gen" (메인 계정)
const confirm = !!args.confirm
const only = args.only ? String(args.only).split(',').map(s => s.trim()) : null

const OUT_DIR = path.join(mp.DOWNLOADS, 'seoyeori', 'ca_bank', 'base_boards', '_v3_board')
fs.mkdirSync(OUT_DIR, { recursive: true })
const USAGE_PATH = mp.statePath('flow-image-usage-cabank-test.json')
const MAX_PER_DAY = 30
const MIN_INTERVAL_SEC = 20

const pad = (n) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const readUsage = () => { try { const u = JSON.parse(fs.readFileSync(USAGE_PATH, 'utf-8')); return u.date === today() ? u : { date: today(), count: 0, lastSubmitAt: 0 } } catch { return { date: today(), count: 0, lastSubmitAt: 0 } } }
const writeUsage = (u) => fs.writeFileSync(USAGE_PATH, JSON.stringify(u, null, 2), 'utf-8')

const LAYOUT = 'A single photorealistic character-reference sheet, 2x2 grid composition, same person in all four panels, plain neutral light-gray studio background, consistent soft lighting across all panels: top-left: face close-up, front neutral expression. top-right: face close-up, side profile. bottom-left: full body, front view, standing, arms relaxed. bottom-right: full body, back view, standing.'
const IDENTITY = 'Subject identity (must stay identical across all boards): an oval face shape with a soft defined jawline and balanced symmetrical features, dark expressive eyes; 1:8 head-to-body ratio with slim model-like body proportions, long legs, slender waist.'
const CLOSING = '8k detail, consistent identity across all four panels.'
const NEG = 'Negative prompt: different face shape, different body proportions, different face between panels, inconsistent hairstyle between panels, cartoon, illustration, blurry.'

const ARCHETYPES = [
  { code: 'BASE_CHAR_01', slug: 'urban_chic', label: '어반 시크', style: 'a young Korean woman with a sleek urban-chic style, confident poised expression, sleek straight black hair, a black mock-neck top and tailored trousers' },
  { code: 'BASE_CHAR_02', slug: 'natural_casual', label: '내추럴 캐주얼', style: 'a young Korean woman with a natural casual style, warm friendly expression, loose wavy brunette hair with soft curtain bangs, a cream floral-print blouse and jeans' },
  { code: 'BASE_CHAR_03', slug: 'minimal_office', label: '미니멀 오피스', style: 'a young Korean woman with a minimal office style, calm professional expression, straight hair worn down, a beige tailored blazer over a cream knit top and dark trousers' },
  { code: 'BASE_CHAR_04', slug: 'lovely_feminine', label: '러블리 페미닌', style: 'a young Korean woman with a lovely feminine style, soft gentle smile, long wavy hair, a lavender blouse with ruffle cuffs and a cream pleated skirt' },
  { code: 'BASE_CHAR_05', slug: 'street_casual', label: '스트릿 캐주얼', style: 'a young Korean woman with a street casual style, neutral cool expression, hair in a low ponytail, a black oversized hoodie and olive cargo pants' },
  { code: 'BASE_CHAR_06', slug: 'luxury_glam', label: '럭셔리 글램', style: 'a young Korean woman with a luxury glam style, elegant composed expression, hair in a sleek low bun with gold hoop earrings, a champagne satin blouse and tailored trousers' },
  { code: 'BASE_CHAR_07', slug: 'sporty_active', label: '스포티 액티브', style: 'a young Korean woman with a sporty active style, bright energetic smile, hair in a high ponytail, a navy sports bra and leggings' },
  { code: 'BASE_CHAR_08', slug: 'vintage_retro', label: '빈티지 레트로', style: 'a young Korean woman with a retro-vintage 1970s style, playful nostalgic expression, voluminous curled shoulder-length hair with visible curls, high-waisted wide-leg retro trousers and a fitted turtleneck' },
]

function buildPrompt(style) {
  return [LAYOUT, IDENTITY, `Style for this board: ${style}.`, CLOSING, NEG].join('\n\n')
}

async function main() {
  const targets = only ? ARCHETYPES.filter(a => only.includes(a.code)) : ARCHETYPES
  if (!targets.length) throw new Error('--only 에 해당하는 코드가 없습니다: ' + only)
  console.log(`대상 ${targets.length}개 (profile=${profile}, 포트 ${flowPort}, 프로젝트 ${EXISTING_PROJECT_ID})`)
  for (const a of targets) console.log(`  ${a.code} (${a.label})`)
  if (!confirm) { console.log('\n--dry — 계획만 출력, Flow 접속 없음'); return }

  const { page, release, emulated } = await attachFlow({ port: flowPort, projectId: EXISTING_PROJECT_ID, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) console.log('Flow 창이 작아 화면 크기를 임시 보정')
    for (const a of targets) {
      const u = readUsage()
      if (u.count + 1 > MAX_PER_DAY) throw new Error(`오늘 생성 한도 도달(${u.count}/${MAX_PER_DAY}장) — 내일 다시 시도하세요`)
      const prompt = buildPrompt(a.style)
      console.log(`\n[${a.code}] ${a.label}`)
      await kit.backToList()
      await kit.setImageMode()
      await kit.setImageModel('Nano Banana 2')
      await kit.setImageRatio('3:4')
      await kit.setImageCount(1)
      await kit.closeImagePopup()
      await kit.resetPromptBar()
      await kit.fillPrompt(prompt)
      console.log(`  프롬프트 ${prompt.length}자 입력`)
      const gate = await kit.verifyImageGate({ model: 'Nano Banana 2', ratio: '3:4', count: 1, refs: 0, prompt })
      console.log(`  검증 관문: ${gate.ok ? '통과' : '실패'} (${gate.pill})`)
      if (!gate.ok) { console.error('  전송 안 함:', gate.problems.join(' / ')); continue }

      const wait = Math.max(0, MIN_INTERVAL_SEC * 1000 - (Date.now() - (readUsage().lastSubmitAt || 0)))
      if (wait > 0) { console.log(`  연속 생성 제재 방지: ${Math.ceil(wait / 1000)}초 대기`); await sleep(wait) }

      const before = await kit.imageSnapshot()
      await kit.submit()
      const u2 = readUsage(); u2.lastSubmitAt = Date.now(); u2.count += 1; writeUsage(u2)
      console.log(`  전송(오늘 ${u2.count}/${MAX_PER_DAY}장) — 생성 대기`)
      await sleep(3000)
      const res = await kit.waitForImages(before, 1, { onTick: (s) => { if (s.sec % 15 === 0) console.log(`  생성 중… ${s.sec}초`) } })
      if (res.status !== 'done') { console.error(`  실패: ${res.reason || '제한시간 안에 완료되지 않음'}`); continue }

      const out = path.join(OUT_DIR, `${a.code}_${a.slug}.jpg`)
      const bytes = await kit.saveImage(res.srcs[0], out)
      console.log(`  저장 완료: ${path.basename(out)} (${Math.round(bytes / 1024)}KB)`)
    }
  } finally {
    await kit.clearPrompt().catch(() => {})
    await kit.clearPromptBar().catch(() => {})
    await kit.closeImagePopup().catch(() => {})
    await release()
  }
}

main().then(() => { console.log('\n완료'); process.exit(0) }).catch((e) => { console.error('ERROR:', e.message); process.exit(1) })
