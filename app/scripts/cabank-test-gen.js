/**
 * CA_BANK — 범용 캐릭터 정체성 코드(ID_HAIR/SKIN/SIG/BODY) 테스트 레퍼런스 이미지 생성 (2026-12-04)
 *
 * 배경: project_cabank_productization_plan_2026_12_03.md 12/3 세션에서 설계한 BASE_CHAR/ID_* 코드
 * 체계가 code_generator_v1.html 에 "구현 완료"로 기록됐지만 실제 저장소(로컬·origin 모두)엔 반영되지
 * 않고 유실된 걸 2026-12-04 새 세션에서 확인(project_cabank_basechar_work_lost_2026_12_04.md).
 * CA_BANK UI를 다시 만들기 전에, 그 설계가 실제로 캐릭터 일관성을 만들어내는지부터 Flow로 빠르게
 * 테스트하기 위한 독립 스크립트 — 에피소드/컷 구조에 묶이지 않고 하드코딩된 10개 프롬프트를 그대로 제출한다.
 *
 * 사용법:
 *   node scripts/cabank-test-gen.js --dry                     전체 계획만 출력(Flow 접속 없음, 무료)
 *   node scripts/cabank-test-gen.js --confirm                 전체 10개 순서대로 실제 제출
 *   node scripts/cabank-test-gen.js --confirm --only=ID_HAIR_01,ID_HAIR_02   일부만
 *   node scripts/cabank-test-gen.js --confirm --profile=main  기본은 sub(서브 계정, 포트 9223)
 *
 * 결과: downloads/seoyeori/characters/_cabank_test/<ID>.jpg + manifest.json(프롬프트·생성시각 기록)
 */

import fs from 'fs'
import path from 'path'
import * as mp from '../server/lib/mediaPaths.js'
import { attachFlow, flowKit, sleep, ensureProject } from './lib/flowDriver.js'

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))
const PROFILE_PORTS = { main: 9222, sub: 9223 }
const profile = args.profile === 'main' ? 'main' : 'sub'
const flowPort = PROFILE_PORTS[profile]
const confirm = !!args.confirm
const only = args.only ? String(args.only).split(',').map(s => s.trim()) : null

const OUT_DIR = path.join(mp.DOWNLOADS, 'seoyeori', 'characters', '_cabank_test')
fs.mkdirSync(OUT_DIR, { recursive: true })
const USAGE_PATH = mp.statePath('flow-image-usage-cabank-test.json')
const MAX_PER_DAY = 30
const MIN_INTERVAL_SEC = 20

const pad = (n) => String(n).padStart(2, '0')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const readUsage = () => { try { const u = JSON.parse(fs.readFileSync(USAGE_PATH, 'utf-8')); return u.date === today() ? u : { date: today(), count: 0, lastSubmitAt: 0 } } catch { return { date: today(), count: 0, lastSubmitAt: 0 } } }
const writeUsage = (u) => fs.writeFileSync(USAGE_PATH, JSON.stringify(u, null, 2), 'utf-8')

const COMMON_NEG = 'cartoon, illustration, blurry, deformed, extra fingers'
const BASE = 'Photorealistic upper-body portrait of a young Korean woman, front-facing, soft studio lighting, plain neutral light-gray background, natural skin texture, shot on 50mm lens, 8k detail --ar 3:4'
const BASE_FULL = 'Photorealistic full-body fashion-catalog photo of a young Korean woman standing, front-facing, soft studio lighting, plain neutral light-gray background, 8k detail --ar 3:4'
const HAIR_BASE = 'long wavy dark brown hair, NOT short hair'
const SKIN_BASE = 'warm fair skin tone with a subtle natural texture, appearing no older than 22-23'
const SIG_BASE = 'delicate gold necklace'

const PLAN = [
  { id: 'ID_HAIR_01', label: '긴 웨이브(기준선)', prompt: `${BASE}\n${HAIR_BASE}\n${SKIN_BASE}\n${SIG_BASE}\nNegative prompt: short bob haircut, hair tied in a bun, ${COMMON_NEG}` },
  { id: 'ID_HAIR_02', label: '단발 밥', prompt: `${BASE}\nshort bob haircut with wispy curtain bangs, NOT long hair\n${SKIN_BASE}\n${SIG_BASE}\nNegative prompt: long wavy hair, hair tied in a bun, ${COMMON_NEG}` },
  { id: 'ID_HAIR_03', label: '높은 묶은머리', prompt: `${BASE}\nhair tied up in a high messy bun, NOT worn loose or short\n${SKIN_BASE}\n${SIG_BASE}\nNegative prompt: long wavy hair, short bob haircut, ${COMMON_NEG}` },
  { id: 'ID_SKIN_01', label: '웜톤(기준선)', prompt: `${BASE}\n${HAIR_BASE}\n${SKIN_BASE}\n${SIG_BASE}\nNegative prompt: porcelain-fair skin with pink flush, ${COMMON_NEG}` },
  { id: 'ID_SKIN_02', label: '포슬린톤', prompt: `${BASE}\n${HAIR_BASE}\nporcelain-fair skin with a soft pink flush\n${SIG_BASE}\nNegative prompt: warm fair skin tone, ${COMMON_NEG}` },
  { id: 'ID_SIG_01', label: '골드 목걸이(기준선)', prompt: `${BASE}\n${HAIR_BASE}\n${SKIN_BASE}\ndelicate gold necklace, clearly visible at the collarbone\nNegative prompt: mole near the nose, beauty mark on cheekbone, ${COMMON_NEG}` },
  { id: 'ID_SIG_02', label: '코 옆 점', prompt: `${BASE}\n${HAIR_BASE}\n${SKIN_BASE}\na small mole near the nose, clearly visible\nNegative prompt: gold necklace, beauty mark on cheekbone, ${COMMON_NEG}` },
  { id: 'ID_SIG_03', label: '볼 옆 뷰티마크', prompt: `${BASE}\n${HAIR_BASE}\n${SKIN_BASE}\na small beauty mark near the right cheekbone, clearly visible\nNegative prompt: gold necklace, mole near the nose, ${COMMON_NEG}` },
  { id: 'ID_BODY_01', label: '모델 비율(기준선)', prompt: `${BASE_FULL}\n1:8 head-to-body ratio, supermodel body proportions, model-like slim waist, K-model proportions, small face, long legs, slender figure\n${HAIR_BASE}\n${SKIN_BASE}\n${SIG_BASE}\nNegative prompt: soft rounded proportions, petite frame, extra limbs, ${COMMON_NEG}` },
  { id: 'ID_BODY_02', label: '소프트 체형', prompt: `${BASE_FULL}\nsoft rounded proportions, petite frame\n${HAIR_BASE}\n${SKIN_BASE}\n${SIG_BASE}\nNegative prompt: supermodel body proportions, slender figure, extra limbs, ${COMMON_NEG}` },
]

async function main() {
  const targets = only ? PLAN.filter(p => only.includes(p.id)) : PLAN
  if (!targets.length) throw new Error('--only 에 해당하는 코드가 없습니다: ' + only)
  console.log(`대상 ${targets.length}개 (profile=${profile}, 포트 ${flowPort})`)
  for (const p of targets) console.log(`  ${p.id} (${p.label})`)
  if (!confirm) { console.log('\n--dry (또는 --confirm 없음) — 계획만 출력, Flow 접속 없음'); return }

  const projectUrlFile = path.join(OUT_DIR, `project_url_${profile}.txt`)
  const { projectId, created } = await ensureProject({ port: flowPort, projectUrlFile, title: 'CA_BANK_TEST', lang: 'en' })
  console.log(`Flow 프로젝트 ${created ? '새로 생성' : '재사용'}`)

  const manifestPath = path.join(OUT_DIR, 'manifest.json')
  const manifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) : {}

  const { page, release, emulated } = await attachFlow({ port: flowPort, projectId, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) console.log('Flow 창이 작아 화면 크기를 임시 보정')
    for (const p of targets) {
      const u = readUsage()
      if (u.count + 1 > MAX_PER_DAY) throw new Error(`오늘 생성 한도 도달(${u.count}/${MAX_PER_DAY}장) — 내일 다시 시도하세요`)
      console.log(`\n[${p.id}] ${p.label}`)
      await kit.backToList()
      await kit.setImageMode()
      await kit.setImageModel('Nano Banana 2')
      await kit.setImageRatio('3:4')
      await kit.setImageCount(1)
      await kit.closeImagePopup()
      await kit.resetPromptBar()
      await kit.fillPrompt(p.prompt)
      console.log(`  프롬프트 ${p.prompt.length}자 입력`)
      const gate = await kit.verifyImageGate({ model: 'Nano Banana 2', ratio: '3:4', count: 1, refs: 0, prompt: p.prompt })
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

      const out = path.join(OUT_DIR, `${p.id}.jpg`)
      const bytes = await kit.saveImage(res.srcs[0], out)
      manifest[p.id] = { label: p.label, prompt: p.prompt, file: path.basename(out), bytes, at: new Date().toISOString() }
      fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8')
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
