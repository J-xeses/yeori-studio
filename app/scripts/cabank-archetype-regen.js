/**
 * CA_BANK — BASE_CHAR_01~08 아카타입 보드 재생성 시도 (2026-12-04)
 *
 * 배경: 기존 8개 base_boards/BASE_CHAR_0X_*.png 는 각 아카타입을 독립된 텍스트 문구(스타일+표정 전부
 * 다른 문장)로 생성해서, SKELETON_PHRASE가 있어도 얼굴 일관성이 약함(2026-12-04 리뷰에서 발견).
 * 같은 날 ID_HAIR/SKIN/SIG/BODY 테스트(동일 베이스 문장 + 델타 1줄만 교체)는 얼굴이 훨씬 일관됐음 —
 * 그 차이의 핵심은 "텍스트가 얼마나 그대로 반복되는가"였음.
 *
 * 이 스크립트는 그 교훈에 flow-image.js가 이미 쓰는 "레퍼런스 이미지 첨부 + identity lock 문구"
 * 방식(이게 원래 코드 주석에도 "이미지가 진짜 정체성 앵커, 텍스트는 델타"로 이상적이라고 적혀 있었음,
 * code_generator_v1.html 3221행)을 더해, BASE_CHAR_01(어반시크) 보드의 CU-front 패널을 크롭한
 * 앵커 이미지를 레퍼런스로 첨부하고 아카타입별로는 헤어·의상 델타만 텍스트로 주는 방식으로
 * CU-front 1장씩만 먼저 테스트한다. 2026-12-04 아침: 성준님이 메인 계정 Flow 창
 * "12월 03 cabank gen"(기존 9컷이 이미 있는 프로젝트)에서 이어가자고 해서 그 프로젝트를 그대로 쓴다
 * (새 프로젝트를 만들면 전날 밤처럼 "설정 팝업이 열리지 않습니다" 오류가 반복됐음).
 *
 * 사용법:
 *   node scripts/cabank-archetype-regen.js --dry
 *   node scripts/cabank-archetype-regen.js --confirm
 *   node scripts/cabank-archetype-regen.js --confirm --only=BASE_CHAR_02,BASE_CHAR_05
 *
 * 결과: downloads/seoyeori/ca_bank/base_boards/_v2_test/<CODE>_cu_front.jpg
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

const ANCHOR = path.join(mp.DOWNLOADS, 'seoyeori', 'ca_bank', 'base_boards', '_anchor', 'BASE_CHAR_01_cu_front_anchor.jpg')
const OUT_DIR = path.join(mp.DOWNLOADS, 'seoyeori', 'ca_bank', 'base_boards', '_v2_test')
fs.mkdirSync(OUT_DIR, { recursive: true })
const USAGE_PATH = mp.statePath('flow-image-usage-cabank-test.json')
const MAX_PER_DAY = 30
const MIN_INTERVAL_SEC = 20

const pad = (n) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const readUsage = () => { try { const u = JSON.parse(fs.readFileSync(USAGE_PATH, 'utf-8')); return u.date === today() ? u : { date: today(), count: 0, lastSubmitAt: 0 } } catch { return { date: today(), count: 0, lastSubmitAt: 0 } } }
const writeUsage = (u) => fs.writeFileSync(USAGE_PATH, JSON.stringify(u, null, 2), 'utf-8')

// 기존 BASE_CHAR_OPTIONS(code_generator_v1.html 1151행)의 스타일 의도는 유지하되, 표정 문구는 뺐다
// (표정은 이미 별도 보드/카테고리(CAB_EXPR_EN)가 있어 여기서 또 섞으면 델타만 늘어남 — 중복 설계).
const ARCHETYPES = [
  { code: 'BASE_CHAR_01', label: '어반 시크', delta: 'sleek straight black hair, black mock-neck top' },
  { code: 'BASE_CHAR_02', label: '내추럴 캐주얼', delta: 'loose wavy brunette hair with soft curtain bangs, cream floral-print blouse' },
  { code: 'BASE_CHAR_03', label: '미니멀 오피스', delta: 'straight hair down, beige tailored blazer over a cream knit top' },
  { code: 'BASE_CHAR_04', label: '러블리 페미닌', delta: 'long wavy hair, lavender blouse with ruffle cuffs' },
  { code: 'BASE_CHAR_05', label: '스트릿 캐주얼', delta: 'hair in a low ponytail, black oversized hoodie' },
  { code: 'BASE_CHAR_06', label: '럭셔리 글램', delta: 'hair in a sleek low bun, gold hoop earrings, champagne satin blouse' },
  { code: 'BASE_CHAR_07', label: '스포티 액티브', delta: 'hair in a high ponytail, navy sports bra' },
  { code: 'BASE_CHAR_08', label: '빈티지 레트로', delta: 'voluminous curly hair, cream ribbed turtleneck sweater' },
]

function buildPrompt(delta) {
  return [
    'Photorealistic upper-body portrait of the exact same young Korean woman shown in the attached reference image, front-facing, soft studio lighting, plain neutral light-gray background, natural skin texture, shot on 50mm lens, 8k detail --ar 3:4',
    `[CRITICAL INSTRUCTION: you must strictly preserve the identical facial bone structure, facial features, eyes, nose, jawline, skin tone, and identity shown in the attached reference image. Only change what is stated below — everything else about the face and body stays identical:]`,
    delta,
    'Negative prompt: different face, different person, different bone structure, cartoon, illustration, blurry, deformed, extra fingers',
  ].join('\n\n')
}

async function main() {
  if (!fs.existsSync(ANCHOR)) throw new Error(`레퍼런스 앵커 이미지가 없습니다: ${ANCHOR}`)
  // BASE_CHAR_01은 그 자체가 앵커라 기본 실행에서는 제외 — 다시 만들고 싶으면 --only=BASE_CHAR_01로 명시
  const targets = only ? ARCHETYPES.filter(a => only.includes(a.code)) : ARCHETYPES.filter(a => a.code !== 'BASE_CHAR_01')
  if (!targets.length) throw new Error('--only 에 해당하는 코드가 없습니다: ' + only)
  console.log(`앵커: ${ANCHOR}`)
  console.log(`대상 ${targets.length}개 (profile=${profile}, 포트 ${flowPort}, 프로젝트 ${EXISTING_PROJECT_ID})`)
  for (const a of targets) console.log(`  ${a.code} (${a.label}): ${a.delta}`)
  if (!confirm) { console.log('\n--dry — 계획만 출력, Flow 접속 없음'); return }

  const { page, release, emulated } = await attachFlow({ port: flowPort, projectId: EXISTING_PROJECT_ID, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) console.log('Flow 창이 작아 화면 크기를 임시 보정')
    for (const a of targets) {
      const u = readUsage()
      if (u.count + 1 > MAX_PER_DAY) throw new Error(`오늘 생성 한도 도달(${u.count}/${MAX_PER_DAY}장) — 내일 다시 시도하세요`)
      console.log(`\n[${a.code}] ${a.label}`)
      await kit.backToList()
      await kit.setImageMode()
      await kit.setImageModel('Nano Banana 2')
      await kit.setImageRatio('3:4')
      await kit.setImageCount(1)
      await kit.closeImagePopup()
      await kit.resetPromptBar()
      const ref = await kit.attachReference(ANCHOR)
      console.log(`  레퍼런스 첨부(현재 ${ref.refCount}개)`)
      const prompt = buildPrompt(a.delta)
      await kit.fillPrompt(prompt)
      console.log(`  프롬프트 ${prompt.length}자 입력`)
      const gate = await kit.verifyImageGate({ model: 'Nano Banana 2', ratio: '3:4', count: 1, refs: 1, prompt })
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

      const out = path.join(OUT_DIR, `${a.code}_cu_front.jpg`)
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
