/**
 * CA_BANK — 1차 서비스 캐릭터 라인업 확장: 동양남/서양남/서양녀 앵커 검증 (2026-12-04)
 *
 * 배경: 1차 서비스 캐스트를 "성별×인종" 4종(동양녀/동양남/서양남/서양녀)으로 정함(성준님 승인).
 * 동양녀는 이미 BASE_CHAR_01~08로 검증·완료. 나머지 3개는 아직 앵커 자체가 없어서, 오늘 검증한
 * "공통 신원블록(고정) + 스타일 한 줄(델타)" 단일샷 2x2 복합보드 방식으로 각 1장씩 먼저 테스트 생성해
 * 내부(4패널 안) 일관성이 나오는지 확인한다 — 8개 아카타입으로 늘리는 건 이 검증 다음 단계.
 *
 * 사용법:
 *   node scripts/cabank-identity-expand-v1.js --dry
 *   node scripts/cabank-identity-expand-v1.js --confirm
 *   node scripts/cabank-identity-expand-v1.js --confirm --only=EAST_ASIAN_MALE
 *
 * 결과: downloads/seoyeori/ca_bank/base_boards/_identity_test/<CODE>.jpg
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

const OUT_DIR = path.join(mp.DOWNLOADS, 'seoyeori', 'ca_bank', 'base_boards', '_identity_test')
fs.mkdirSync(OUT_DIR, { recursive: true })
const USAGE_PATH = mp.statePath('flow-image-usage-cabank-test.json')
const MAX_PER_DAY = 30
const MIN_INTERVAL_SEC = 20

const pad = (n) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const readUsage = () => { try { const u = JSON.parse(fs.readFileSync(USAGE_PATH, 'utf-8')); return u.date === today() ? u : { date: today(), count: 0, lastSubmitAt: 0 } } catch { return { date: today(), count: 0, lastSubmitAt: 0 } } }
const writeUsage = (u) => fs.writeFileSync(USAGE_PATH, JSON.stringify(u, null, 2), 'utf-8')

const LAYOUT = 'A single photorealistic character-reference sheet, 2x2 grid composition, same person in all four panels, plain neutral light-gray studio background, consistent soft lighting across all panels: top-left: face close-up, front neutral expression. top-right: face close-up, side profile. bottom-left: full body, front view, standing, arms relaxed. bottom-right: full body, back view, standing.'
const CLOSING = '8k detail, consistent identity across all four panels.'
const NEG = 'Negative prompt: different face shape, different body proportions, different face between panels, inconsistent hairstyle between panels, cartoon, illustration, blurry.'

// 각 신규 정체성의 "고정 신원블록" — 기존 SKELETON_PHRASE(동양녀)와 같은 역할, 성별/인종별로 별도 정의.
// 시즌1 범위: 이 4개 정체성 각각 1개 고정 기준선만 둔다(동양녀처럼 "선택 옵션"이 아니라 "고정값").
const IDENTITIES = [
  {
    code: 'EAST_ASIAN_MALE',
    label: '동양남',
    identity: 'Subject identity (must stay identical across all boards): a young Korean man with a strong square jawline and balanced symmetrical features, dark expressive eyes, short neat black hair; tall athletic-lean build with broad shoulders.',
    style: 'a casual portrait, neutral confident expression, a plain charcoal crewneck t-shirt and dark trousers',
  },
  {
    code: 'WESTERN_MALE',
    label: '서양남',
    identity: 'Subject identity (must stay identical across all boards): a young Western (Caucasian) man with a defined jawline and balanced symmetrical features, light brown hair, light eyes; tall athletic build with broad shoulders.',
    style: 'a casual portrait, neutral confident expression, a plain charcoal crewneck t-shirt and dark trousers',
  },
  {
    code: 'WESTERN_FEMALE',
    label: '서양녀',
    identity: 'Subject identity (must stay identical across all boards): a young Western (Caucasian) woman with an oval face shape and balanced symmetrical features, light brown wavy hair, light eyes; 1:8 head-to-body ratio with slim model-like body proportions, long legs, slender waist.',
    style: 'a casual portrait, neutral warm expression, a plain cream knit top and jeans',
  },
]

function buildPrompt(id) {
  return [LAYOUT, id.identity, `Style for this board: ${id.style}.`, CLOSING, NEG].join('\n\n')
}

async function main() {
  const targets = only ? IDENTITIES.filter(a => only.includes(a.code)) : IDENTITIES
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
      const prompt = buildPrompt(a)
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

      const out = path.join(OUT_DIR, `${a.code}.jpg`)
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
