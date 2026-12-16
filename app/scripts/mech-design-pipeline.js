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
  'Slow, elegant product-reveal camera move around the drone: a smooth low-speed orbit combined with a slight push-in, studio lighting staying consistent, no camera shake, no change to the drone itself, cinematic but subtle motion suitable for a product showcase.',
].join(' ')

async function main() {
  const retouchPrompt = args.retouchPrompt || DEFAULT_RETOUCH_PROMPT
  const videoPrompt = args.videoPrompt || DEFAULT_VIDEO_PROMPT
  const ratio = args.ratio || '16:9'
  const imageModel = args.imageModel || 'Nano Banana Pro'
  const videoModel = args.videoModel || 'Veo 3.1 - Quality'
  const resolution = args.resolution || '720p'

  const baseCopy = path.join(dirs.base, path.basename(args.input))
  fs.copyFileSync(args.input, baseCopy)
  step(`블렌더 베이스 복사: ${baseCopy}`)

  const { projectId, created } = await ensureProject({ port: flowPort, projectUrlFile, title: `mech-design-${args.name}`, lang: 'en' })
  step(`Flow 프로젝트 ${created ? '새로 생성' : '재사용'} (${profile})`)

  const { page, release, emulated } = await attachFlow({ port: flowPort, projectId, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) step('Flow 창이 작아 화면 크기를 임시 보정')

    // ── 1단계: 이미지 리터치 ────────────────────────────────────────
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
      const retouchedPath = path.join(dirs.retouch, `${args.name}_retouched_2k.png`)
      const bytes = await kit.saveImage(res.srcs[0], retouchedPath)
      step(`리터치 결과 저장: ${retouchedPath} (${Math.round(bytes / 1024)}KB)`)
      status.result.retouchedImage = retouchedPath

      // ── 2단계: 영상 생성 (리터치 결과를 시작 프레임으로) ───────────
      if (!args.skipVideo) {
        await kit.setVideoMode()
        await kit.setModel(videoModel)
        await kit.setRatio(ratio)
        await kit.setResolution(resolution)
        await kit.attachStartFrame(retouchedPath)
        step('리터치 결과를 영상 시작 프레임으로 지정')
        await kit.fillPrompt(videoPrompt)
        step(`영상 프롬프트 ${videoPrompt.length}자 입력`)

        const vGate = await kit.verifyGate({ model: videoModel, ratio, resolution, maxCredits: args.maxCredits ? Number(args.maxCredits) : 999, startFrame: true, prompt: videoPrompt })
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
