/**
 * 메카닉 디자인 제작라인 - 블렌더 렌더 → Flow 실사 리터치 → Flow 영상 (2026-12-16)
 *
 * 블렌더에서 모델링+조명+컴포지터로 "낼 수 있는 최선"까지 만든 정지 이미지(예: drone_v19_realistic_final.png)를
 * 입력받아, scripts/lib/flowDriver.js 의 Flow 이미지 모드로 사진 질감(브러시드 메탈, 사출성형 플라스틱,
 * 렌즈 유리, 스튜디오 그레인/보케)을 입혀 리터치하고, 그 결과를 시작 프레임으로 영상(Veo)까지 생성한다.
 *
 * 역할 분담: 블렌더 = 형태·구도·기본조명(지오메트리가 정확해야 할 영역), Flow = 사진적 마감(재질
 * 미세텍스처·각인/텍스트·진짜 환경반사 — 블렌더 셰이더만으로는 비용 대비 닿기 어려운 영역).
 *
 * 사용법:
 *   node scripts/mech-design-pipeline.js --input=<블렌더 렌더 png 경로> --name=<에셋 이름(폴더명으로 씀)>
 *     [--retouchPrompt="..."] [--videoPrompt="..."] [--skipVideo]
 *     [--ratio=16:9] [--imageModel="Nano Banana Pro"]
 *     [--videoModel="Veo 3.1 - Quality"] [--resolution=720p]
 *     [--profile=main|sub] [--dryRun]
 *
 * 출력: downloads/mech-design/<name>/
 *   01_blender_base/  - 입력 원본 복사본
 *   02_flow_retouch/  - 리터치된 2K 정지이미지(1장)
 *   03_flow_video/    - 리터치본을 시작프레임으로 만든 영상(.mp4)
 *   project_url.txt   - 이 에셋 전용 Flow 프로젝트(에피소드 프로젝트와 안 섞이게 분리)
 *   status.json       - 진행 로그
 *
 * 전제: 전용 Chrome(원격 디버깅 포트, main=9222/sub=9223)에 Flow가 로그인된 채로 떠 있어야 한다
 * (flow-image.js/flow-submit.js 와 동일한 attachFlow 규약). 이 스크립트 자신은 브라우저를 띄우지 않는다.
 */

import fs from 'fs'
import path from 'path'
import * as mp from '../server/lib/mediaPaths.js'
import { attachFlow, flowKit, sleep, ensureProject } from './lib/flowDriver.js'

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))
if (!args.input || !args.name) { console.error('--input=<블렌더 렌더 png 경로>, --name=<에셋 이름> 필요'); process.exit(2) }
if (!fs.existsSync(args.input)) { console.error(`입력 파일이 없습니다: ${args.input}`); process.exit(2) }

const PROFILE_PORTS = { main: 9222, sub: 9223 }
const profile = args.profile === 'sub' ? 'sub' : 'main'
const flowPort = PROFILE_PORTS[profile]

const assetDir = path.join(mp.DOWNLOADS, 'mech-design', String(args.name))
const dirs = {
  base: path.join(assetDir, '01_blender_base'),
  retouch: path.join(assetDir, '02_flow_retouch'),
  video: path.join(assetDir, '03_flow_video'),
}
for (const d of Object.values(dirs)) fs.mkdirSync(d, { recursive: true })
const projectUrlFile = path.join(assetDir, profile === 'sub' ? 'project_url_sub.txt' : 'project_url.txt')
const statusPath = path.join(assetDir, 'status.json')

const status = { name: args.name, state: 'running', startedAt: new Date().toISOString(), steps: [], result: {}, error: null }
const save = () => fs.writeFileSync(statusPath, JSON.stringify(status, null, 2), 'utf-8')
const step = (msg) => { status.steps.push({ at: new Date().toISOString(), msg }); save(); console.log(msg) }

// 기본 리터치 프롬프트 — "형태는 그대로, 사진적 질감만" 을 명시해 Flow가 디자인을 바꾸지 않게 못박는다.
const DEFAULT_RETOUCH_PROMPT = [
  'Photorealistic product photography retouch of this exact 3D-rendered drone.',
  '[CRITICAL: Preserve the exact geometry, proportions, pose, camera angle, and composition of the attached render. Do not redesign, add, or remove any part.]',
  'Upgrade only the surface realism: give metal parts (motor housings, shaft, legs) a brushed-aluminum / anodized look with subtle micro-scratches; give plastic body panels a soft-touch injection-molded texture with faint mold seam lines; render the camera lens as real coated glass with a sharp specular catchlight; add small legible engineering details (screw heads, a subtle vent/seam line, a faint brand/model label) consistent with a real consumer drone.',
  'Studio product photography lighting: large softbox key light, soft shadow, moody dark-to-grey gradient background, shallow depth of field with the whole drone in focus and only the floor past it gently falling off, a touch of natural film grain, no added text or watermark elements beyond what a camera would capture.',
].join(' ')

const DEFAULT_VIDEO_PROMPT = [
  'Slow, elegant product-reveal camera move around the drone: starting from the current 3/4 front angle, a smooth low-speed arc toward the side where the folding arm joint and camera lens are visible, ending with a gentle push-in toward the motor shaft and joint gap detail.',
  'At the same time, the propellers slowly spin up to a blurred motion-streak rotation (realistic motor startup, no sudden jump), as if the drone is powering on and preparing for takeoff — the body and legs stay perfectly still on the ground, only the propellers rotate.',
  'Studio lighting stays consistent, no camera shake, no change to the drone\'s design or materials, cinematic but subtle motion suitable for a product showcase.',
].join(' ')

// 2026-12-17: Flow 대시보드 개편 — 예전엔 "새 프로젝트" 버튼으로 빈 프로젝트를 먼저 만들고 그 안에서
// 프롬프트를 채웠지만, 지금은 그 버튼이 없어지고 "이미지 만들기" 카드를 눌러 여는 모달(레퍼런스+프롬프트+
// 제출)에서 실제로 제출하는 순간에만 프로젝트가 생긴다(빈 프로젝트 사전 생성 자체가 불가능해짐, 실측
// 확인됨). 그래서 이 경로(프로젝트가 아직 없을 때만)는 리터치 생성 자체를 이 모달에서 제출해 프로젝트를
// 부트스트랩한다 — ensureProject()의 "새 프로젝트" 버튼 탐색(flowDriver.js, 다른 에피소드 스크립트도 같이
// 쓰는 공용 함수)은 그대로 둔다(기존 프로젝트 재사용 경로는 안 바뀌었음, 손대지 않음).
async function bootstrapProjectViaDashboard({ page, imagePath, prompt }) {
  await page.bringToFront().catch(() => {})
  const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms))

  // "이미지 만들기" 카드가 이미 모달을 열어둔 상태가 아니면 클릭해서 연다.
  const refBtnPos = async () => page.evaluate(() => {
    for (const el of document.querySelectorAll('button')) {
      const r = el.getBoundingClientRect()
      const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
      if (r.width > 0 && r.height > 0 && /참고.{0,6}이미지.{0,6}추가|add.{0,6}reference.{0,6}image/i.test(t)) return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }
    return null
  })
  if (!(await refBtnPos())) {
    const tilePos = await page.evaluate(() => {
      for (const el of document.querySelectorAll('button')) {
        const r = el.getBoundingClientRect()
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim()
        if (r.width > 0 && /^Create Image|^이미지 만들기|^이미지 생성/i.test(t)) { el.scrollIntoView({ block: 'center' }); const r2 = el.getBoundingClientRect(); return { x: r2.x + r2.width / 2, y: r2.y + r2.height / 2 } }
      }
      return null
    })
    if (!tilePos) throw new Error('대시보드에서 "Create Image" 카드를 찾지 못했습니다(Flow 화면 구조가 바뀜)')
    await page.mouse.click(tilePos.x, tilePos.y)
    await sleepMs(1200)
  }

  const refPos = await refBtnPos()
  if (!refPos) throw new Error('모달의 레퍼런스 이미지 추가 버튼을 찾지 못했습니다')
  let chooser = null
  const waiter = page.waitForFileChooser({ timeout: 8000 }).then((c) => { chooser = c }).catch(() => {})
  await page.mouse.click(refPos.x, refPos.y)
  await waiter
  if (!chooser) throw new Error('레퍼런스 이미지 파일 선택창이 열리지 않았습니다')
  await chooser.accept([imagePath])
  await sleepMs(2000)

  const promptPos = await page.evaluate(() => {
    for (const el of document.querySelectorAll('[contenteditable="true"]')) {
      const r = el.getBoundingClientRect()
      if (r.width > 100 && r.height > 0) return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }
    return null
  })
  if (!promptPos) throw new Error('모달의 프롬프트 입력창을 찾지 못했습니다')
  await page.mouse.click(promptPos.x, promptPos.y)
  await sleepMs(300)
  const focused = await page.evaluate(() => document.activeElement && document.activeElement.getAttribute('contenteditable') === 'true')
  if (!focused) throw new Error('프롬프트 입력창에 포커스를 얻지 못했습니다(엔터/백스페이스로 다른 요소를 건드리지 않도록 중단)')
  await page.keyboard.type(prompt, { delay: 8 })
  await sleepMs(500)

  const submitPos = await page.evaluate(() => {
    for (const el of document.querySelectorAll('button')) {
      const aria = el.getAttribute('aria-label') || ''
      const r = el.getBoundingClientRect()
      if (r.width > 0 && /생성 시작|start generat/i.test(aria) && !el.disabled && el.getAttribute('aria-disabled') !== 'true') return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
    }
    return null
  })
  if (!submitPos) throw new Error('"생성 시작" 버튼이 비활성 상태이거나 찾지 못했습니다')
  await page.mouse.click(submitPos.x, submitPos.y)
  await page.waitForFunction(() => location.href.includes('/project/'), { timeout: 30000 })
  await sleepMs(1500)
  return page.url().split('?')[0].split('#')[0]
}

async function main() {
  const retouchPrompt = args.retouchPrompt || DEFAULT_RETOUCH_PROMPT
  const videoPrompt = args.videoPrompt || DEFAULT_VIDEO_PROMPT
  const ratio = args.ratio || '16:9'
  // 2026-12-16 실측: "Nano Banana Pro"는 더 이상 메뉴에 없음(현재 기본값은 "나노 바나나 2.1") — "2"로 지정하면
  // matchesModelLabel의 버전-접미사 허용 규칙으로 2.1도 같은 모델로 인정된다.
  const imageModel = args.imageModel || 'Nano Banana 2'
  const videoModel = args.videoModel || 'Veo 3.1 - Quality'
  const resolution = args.resolution || '720p'

  const baseCopy = path.join(dirs.base, path.basename(args.input))
  fs.copyFileSync(args.input, baseCopy)
  step(`블렌더 베이스 복사: ${baseCopy}`)

  const needsBootstrap = !fs.existsSync(projectUrlFile)
  if (needsBootstrap && args.dryRun) throw new Error('새 프로젝트는 대시보드에서 실제로 제출해야만 생기므로(2026-12-17 Flow 개편), dryRun은 기존 프로젝트가 있을 때만 됩니다')

  let projectId
  if (needsBootstrap) {
    const { page: dashPage, release: dashRelease } = await attachFlow({ port: flowPort, allowAnyFlowTab: true, openIfMissing: true, lang: 'en' })
    try {
      step('기존 Flow 프로젝트 없음 — 대시보드에서 리터치 생성으로 새 프로젝트 부트스트랩')
      const projectUrl = await bootstrapProjectViaDashboard({ page: dashPage, imagePath: baseCopy, prompt: retouchPrompt })
      fs.mkdirSync(path.dirname(projectUrlFile), { recursive: true })
      fs.writeFileSync(projectUrlFile, projectUrl, 'utf-8')
      projectId = (projectUrl.match(/\/project\/([a-zA-Z0-9-]+)/) || [])[1] || null
      step(`Flow 프로젝트 새로 생성(대시보드 부트스트랩): ${projectUrl}`)
    } finally {
      await dashRelease()
    }
  } else {
    const r = await ensureProject({ port: flowPort, projectUrlFile, title: `mech-design-${args.name}`, lang: 'en' })
    projectId = r.projectId
    step(`Flow 프로젝트 재사용 (${profile})`)
  }

  const { page, release, emulated } = await attachFlow({ port: flowPort, projectId, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) step('Flow 창이 작아 화면 크기를 임시 보정')

    // ── 1단계: 이미지 리터치 ────────────────────────────────────────
    let retouchedPath = null
    if (args.retouchedInput) {
      // 이미 만족스러운 리터치 결과가 있으면(재생성 없이) 그 파일을 그대로 영상 시작 프레임으로 쓴다.
      retouchedPath = path.join(dirs.retouch, `${args.name}_retouched_2k.png`)
      fs.copyFileSync(args.retouchedInput, retouchedPath)
      step(`기존 리터치 결과 재사용: ${retouchedPath}`)
      status.result.retouchedImage = retouchedPath
    } else if (needsBootstrap) {
      // 리터치 생성은 이미 대시보드 모달에서 제출됐다 — 결과만 기다려서 저장(모델/비율은 대시보드 모달의
      // 기본값(자동)을 따름 — 이 모달엔 모델 선택 UI 자체가 없음, 2026-12-17 실측).
      step('대시보드에서 제출한 리터치 생성 결과 대기')
      const res = await kit.waitForImages([], 1, { onTick: (s) => { if (s.sec % 15 === 0) step(`리터치 생성 중… ${s.sec}초`) } })
      if (res.status !== 'done') throw new Error(res.reason || `리터치 결과가 제시간에 나오지 않았습니다(status=${res.status})`)
      retouchedPath = path.join(dirs.retouch, `${args.name}_retouched_2k.png`)
      const bytes = await kit.saveImage(res.srcs[0], retouchedPath)
      step(`리터치 결과 저장: ${retouchedPath} (${Math.round(bytes / 1024)}KB)`)
      status.result.retouchedImage = retouchedPath
    } else {
      await kit.backToList()
      await kit.setImageMode()
      await kit.setImageModel(imageModel)
      await kit.setImageRatio(ratio)
      await kit.setImageCount(1)
      await kit.closeImagePopup()
      await kit.resetPromptBar()
      const refRes = await kit.attachReference(baseCopy)
      step(`레퍼런스(블렌더 렌더) 첨부 — 현재 ${refRes.refCount}개`)
      await kit.fillPrompt(retouchPrompt)
      step(`리터치 프롬프트 ${retouchPrompt.length}자 입력`)

      const gate = await kit.verifyImageGate({ model: imageModel, ratio, count: 1, refs: 1, prompt: retouchPrompt })
      step(`리터치 검증 관문 ${gate.ok ? '통과' : '실패'} (${gate.pill})`)
      if (!gate.ok) throw new Error('리터치 검증 관문 실패 — 전송하지 않음: ' + gate.problems.join(' / '))

      if (args.dryRun) {
        step('dryRun — 리터치 전송 없이 종료')
        await kit.clearPromptBar()
      } else {
        const before = await kit.imageSnapshot()
        await kit.submit()
        step('리터치 전송 — 생성 대기')
        await sleep(2000)
        const res = await kit.waitForImages(before, 1, { onTick: (s) => { if (s.sec % 15 === 0) step(`리터치 생성 중… ${s.sec}초`) } })
        if (res.status !== 'done') throw new Error(res.reason || `리터치 결과가 제시간에 나오지 않았습니다(status=${res.status})`)
        retouchedPath = path.join(dirs.retouch, `${args.name}_retouched_2k.png`)
        const bytes = await kit.saveImage(res.srcs[0], retouchedPath)
        step(`리터치 결과 저장: ${retouchedPath} (${Math.round(bytes / 1024)}KB)`)
        status.result.retouchedImage = retouchedPath
      }
    }

    // ── 2단계: 영상 생성 (리터치 결과를 시작 프레임으로) ───────────
    if (retouchedPath) {
      if (!args.skipVideo) {
        // Veo 모델은 길이·해상도가 고정이라 그 선택 UI 자체가 없다(2026-12-17 실측) — Omni 모델일 때만 적용.
        const isOmni = /^Omni/i.test(videoModel)
        await kit.setVideoMode()
        await kit.setModel(videoModel)
        await kit.setRatio(ratio)
        if (isOmni) await kit.setResolution(resolution)
        await kit.attachStartFrame(retouchedPath)
        step('리터치 결과를 영상 시작 프레임으로 지정')
        await kit.fillPrompt(videoPrompt)
        step(`영상 프롬프트 ${videoPrompt.length}자 입력`)

        const vGate = await kit.verifyGate({ model: videoModel, ratio, resolution: isOmni ? resolution : undefined, maxCredits: args.maxCredits ? Number(args.maxCredits) : 999, startFrame: true, prompt: videoPrompt })
        step(`영상 검증 관문 ${vGate.ok ? '통과' : '실패'} (${vGate.pill}, 예상 ${vGate.credits}크레딧)`)
        if (!vGate.ok) throw new Error('영상 검증 관문 실패 — 전송하지 않음: ' + vGate.problems.join(' / '))

        const vBefore = await kit.mediaSnapshot()
        await kit.submit()
        step('영상 전송 — 생성 대기(최대 6분)')
        const vRes = await kit.waitForResult(vBefore, { onTick: (s) => { if (s.sec % 20 === 0) step(`영상 생성 중… ${s.sec}초`) } })
        if (vRes.status !== 'done') throw new Error(vRes.reason || `영상 결과가 제시간에 나오지 않았습니다(status=${vRes.status})`)
        const videoPath = path.join(dirs.video, `${args.name}_reveal.mp4`)
        const vBytes = await kit.saveVerified(videoPath, retouchedPath).catch(async () => ({ bytes: await kit.saveResult(vRes.thumbSrc, videoPath) }))
        step(`영상 결과 저장: ${videoPath} (${Math.round((vBytes.bytes || 0) / 1024)}KB)`)
        status.result.video = videoPath
      }
    }
  } finally {
    await kit.clearPromptBar().catch(() => {})
    await kit.closeImagePopup().catch(() => {})
    await release()
  }
}

main()
  .then(() => { status.state = 'done'; status.finishedAt = new Date().toISOString(); save(); console.log('완료:', JSON.stringify(status.result, null, 2)) })
  .catch((e) => { status.state = 'failed'; status.error = e.message; status.finishedAt = new Date().toISOString(); save(); console.error('ERROR:', e.message); process.exit(1) })
