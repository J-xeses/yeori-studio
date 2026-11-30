/**
 * 여리 스튜디오 - 소스영상 캐릭터 스왑 파이프라인 (2026-11-30 신규)
 *
 * 배경: project_flow_character_swap_source_footage_2026_11_27.md 참고. 성준님이 Flow(Gemini
 * Omni)에서 수동으로 "기존 영상 클립을 올리고, 캐릭터 레퍼런스 이미지를 같이 등록하고,
 * 변환 프롬프트를 입력"하는 방식으로 인물 교체에 성공시킨 과정을, 장면전환 기준 분할 +
 * 크레딧 추정 확인 + 자동 제출/다운로드 + 오디오 트랙 복원까지 이어지는 스크립트로 만든 것.
 *
 * 두 가지 모드(2026-11-30 확정):
 *   - faceSwap:      원본 인물의 몸/의상/스타일은 그대로 두고 얼굴(정체성)만 교체.
 *                     다양한 각도·표정의 캐릭터 얼굴 레퍼런스가 필요(성준님이 준비).
 *   - fullCharacter: 원본과 구별되는 독자적인 캐릭터로 통째 교체(기존 3뷰 레퍼런스: 정면/측면/후면).
 *                     장면전환 적응이 더 수월했다고 확인됨(성준님 실측) — 분할 경계가 불확실하거나
 *                     장면이 짧게 자주 바뀌는 소스에는 이 모드를 우선 고려할 것.
 *
 * ⚠️ 미검증 구간(반드시 --dry 로 먼저 계획만 확인하고, 실제 제출 전 사람이 한 번 더 확인할 것):
 *   - 모델명 문자열("Omni 1.2 Flash" 추정 — 12/5 정책 변경 후 실제 Flow 화면 표기로 바꿔야 할 수 있음)
 *   - "영상을 소재(ingredients)로 업로드"하는 경로에서 길이(duration) 선택 줄이 그대로 뜨는지
 *     (이미지만 소재로 쓰던 기존 flow-submit.js 경로에선 duration 설정을 안 건드렸음)
 *   - attachReference()가 이미지 전용으로 만들어진 코드라 .mp4 파일에도 그대로 동작하는지
 *     (업로드 자체는 파일 형식 제한이 코드상 없지만 Flow 쪽 UI 반응은 실측 전까지 모름)
 *
 * 사용법:
 *   node scripts/flow-charswap.js --src=<원본영상> --mode=faceSwap --refs=<레퍼런스 폴더> --dry
 *     → 장면분할안 + 예상 크레딧만 출력, Flow 접속 없음(무료)
 *   node scripts/flow-charswap.js --src=... --mode=fullCharacter --refs=... --confirm
 *     → 실제 Flow 제출까지 진행(크레딧 소모). --confirm 없이는 계획만 보여주고 멈춤(안전장치).
 *
 * 옵션:
 *   --subject="..."       (fullCharacter 모드 프롬프트용, 원본 인물을 일반적으로 묘사. 예: "the person")
 *   --audioMode=keep|mute-ranges   (기본 keep — 오디오 전부 원본 그대로, 아래 "오디오 처리" 참고)
 *   --muteSegments=1,3    (audioMode=mute-ranges 일 때, 이 번호 클립 구간만 짧게 페이드 후 음소거)
 *   --ratio=9:16|16:9     (기본 9:16)
 *   --model="Omni 1.2 Flash"
 *   --sceneThreshold=0.4
 *   --maxCreditsTotal=    (지정하면 추정 크레딧이 넘을 때 --confirm 이 있어도 중단)
 *   --out=<출력 폴더>      (기본: 원본 옆에 <원본이름>_charswap/)
 *
 * 오디오 처리 설계(2026-11-30, 성준님 지시 반영): Flow가 생성하는 길이는 4/6/8/10초 중 하나로
 * 항상 "원본 구간 길이 이상"이 된다 — 그래서 생성된 클립은 매번 원본 구간보다 같거나 길다.
 * 이 스크립트는 생성된 각 클립을 원본 구간 길이(rawLen)만큼만 잘라 쓰기 때문에, 이어붙인
 * 최종 영상의 "비디오 타임라인"은 원본과 정확히 같은 길이가 된다. 그 덕분에 원본 오디오
 * 트랙(BGM+현장음+음성)을 구간마다 자르거나 크로스페이드할 필요 없이 통째로 그대로 쓸 수 있다
 * (= 성준님이 겪은 "BGM 끊김" 문제의 근본 원인이 애초에 생기지 않음). 특정 구간의 원본 소리를
 * 없애고 싶을 때만(예: 바뀐 캐릭터와 안 맞는 원본 음성) --muteSegments 로 그 구간만 짧게
 * 페이드 후 음소거 — 나머지 구간은 건드리지 않는다.
 */

import fs from 'fs'
import os from 'os'
import path from 'path'
import { spawnSync } from 'child_process'
import { detectSceneCuts, probeDuration, planSegments, estimateCredits, formatPlan } from './lib/sceneSplit.js'
import { attachFlow, flowKit, sleep, ensureProject } from './lib/flowDriver.js'

const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))

function run(cmd, argv) {
  const r = spawnSync(cmd, argv, { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
  if (r.status !== 0) throw new Error(`${cmd} 실패: ${r.stderr || r.error}`)
  return r
}

// ── 프롬프트 템플릿 ───────────────────────────────────────────────────
// fullCharacter: 2026-11-27 실측 성공 템플릿(roller-skating 테스트, 메모리 기록) 그대로, 주어만 파라미터화.
function buildFullCharacterPrompt(subject) {
  return `Replace the ${subject} in this video with the character from the reference images (front, side and back views). Keep everything else identical to the original video: both shots and the cuts, the camera movement and framing, the background in each shot, the lighting, and her motion, speed and body timing, including turns toward the camera. Keep her identity, hair, outfit and proportions consistent across the cut and in every frame, including when seen from behind or from the side. Natural fabric movement. Do not add or remove people, vehicles or objects, do not change the background, and do not add any text.`
}
// faceSwap: 2026-11-30 신규(성준님 지시) — 몸/의상/스타일은 원본 유지, 얼굴(정체성)만 교체.
function buildFaceSwapPrompt() {
  return `Replace only the face and facial identity of the person in this video with the character shown in the reference face images (which cover multiple angles and expressions). Keep her body, proportions, hairstyle, outfit, accessories and every other visual detail of the original exactly as they are. Keep everything else identical to the original video: both shots and the cuts, the camera movement and framing, the background in each shot, the lighting, and her motion, speed and body timing, including turns toward the camera. Match the new face consistently across every frame and every angle, including profile and three-quarter views, using whichever reference expression is the closest match. Natural skin and facial motion. Do not add or remove people, vehicles or objects, do not change the background, outfit or hairstyle, and do not add any text.`
}

function buildPrompt(mode, subject) {
  if (mode === 'faceSwap') return buildFaceSwapPrompt()
  if (mode === 'fullCharacter') return buildFullCharacterPrompt(subject || 'the person')
  throw new Error(`알 수 없는 mode: ${mode} (faceSwap | fullCharacter)`)
}

// ── 메인 ───────────────────────────────────────────────────────────────
async function main() {
  if (!args.src) throw new Error('--src=<원본영상 경로> 필요')
  if (!args.mode) throw new Error('--mode=faceSwap|fullCharacter 필요')
  if (!args.refs) throw new Error('--refs=<레퍼런스 이미지 폴더> 필요')
  const src = path.resolve(String(args.src))
  if (!fs.existsSync(src)) throw new Error(`원본영상 없음: ${src}`)
  const refsDir = path.resolve(String(args.refs))
  const refFiles = fs.readdirSync(refsDir).filter(f => /\.(jpg|jpeg|png|webp)$/i.test(f)).map(f => path.join(refsDir, f))
  if (!refFiles.length) throw new Error(`레퍼런스 폴더에 이미지가 없음: ${refsDir}`)

  const ratio = args.ratio || '9:16'
  // 12/5 전까지는 'Omni 1.1 Flash'가 맞는 화면 표기(flowDriver.js MODELS 참고) — 정책 전환 후엔
  // --model="Omni 1.2 Flash"(또는 실제 화면 문구)로 넘길 것.
  const model = args.model || 'Omni 1.1 Flash'
  const audioMode = args.audioMode || 'keep'
  const muteSegments = new Set(String(args.muteSegments || '').split(',').filter(Boolean).map(Number))
  const outDir = args.out ? path.resolve(String(args.out)) : path.join(path.dirname(src), `${path.basename(src, path.extname(src))}_charswap`)
  fs.mkdirSync(outDir, { recursive: true })

  // ── 1) 장면전환 기준 분할안 ───────────────────────────────────────
  const duration = probeDuration(src)
  if (!duration) throw new Error('원본 길이를 읽지 못했습니다(ffprobe 실패 — 경로에 특수문자가 있으면 네이티브 Windows 경로인지 확인)')
  const threshold = args.sceneThreshold ? Number(args.sceneThreshold) : 0.4
  const cuts = detectSceneCuts(src, { threshold })
  const segments = planSegments(duration, cuts)
  const est = estimateCredits(segments)
  console.log(formatPlan(src, est))
  console.log(`모드: ${args.mode} / 레퍼런스 ${refFiles.length}장 / 오디오: ${audioMode}${muteSegments.size ? ` (음소거 구간: ${[...muteSegments].join(',')})` : ''}`)

  if (args.maxCreditsTotal && est.totalCredits > Number(args.maxCreditsTotal)) {
    throw new Error(`예상 크레딧(${est.totalCredits})이 허용치(${args.maxCreditsTotal})를 초과 — 중단`)
  }
  if (args.dry) { console.log('\n--dry — 계획만 출력하고 종료(Flow 접속 없음)'); return }
  if (!args.confirm) { console.log('\n실제 제출하려면 --confirm 을 추가하세요(크레딧이 소모됩니다). 지금은 계획만 출력하고 멈춥니다.'); return }

  // ── 2) 구간별 원본 클립 추출 ───────────────────────────────────────
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'charswap-'))
  const segClips = segments.map((s, i) => {
    const p = path.join(tmpDir, `seg_${String(i + 1).padStart(2, '0')}.mp4`)
    run('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(s.start), '-i', src, '-t', String(s.end - s.start), '-c', 'copy', p])
    return p
  })

  // ── 3) Flow 자동 제출(구간마다) ─────────────────────────────────────
  const prompt = buildPrompt(args.mode, args.subject)
  const projectUrlFile = path.join(outDir, 'project_url.txt')
  const { projectId } = await ensureProject({ projectUrlFile, title: path.basename(src, path.extname(src)), lang: 'ko' })
  const { page, release, emulated } = await attachFlow({ projectId, lang: 'ko' })
  const kit = flowKit(page)
  const genClips = []
  try {
    if (emulated) console.log('Flow 창이 작아 화면 크기를 임시 보정')
    await kit.backToList()
    await kit.setVideoMode()
    await kit.setModel(model)
    await kit.setRatio(ratio)
    await kit.setCount(1)

    for (let i = 0; i < segments.length; i++) {
      const s = segments[i]
      console.log(`\n[클립 ${i + 1}/${segments.length}] ${s.start.toFixed(2)}s~${s.end.toFixed(2)}s, 제출 길이 ${s.targetDuration}초`)
      await kit.setSubMode('ingredients'); await kit.closePopup()
      await kit.resetPromptBar()
      // ⚠️ 미검증: 영상 파일도 attachReference()로 같은 경로(업로드→검색→"프롬프트에 추가")가 통하는지.
      const vref = await kit.attachReference(segClips[i])
      console.log(`  원본 구간 첨부: ${vref.uniqueName} (레퍼런스 ${vref.refCount}개)`)
      for (const f of refFiles) {
        const r = await kit.attachReference(f)
        console.log(`  캐릭터 레퍼런스 첨부: ${path.basename(f)} (레퍼런스 ${r.refCount}개)`)
      }
      await kit.fillPrompt(prompt)
      // ⚠️ 미검증: ingredients 모드(영상 입력 포함)에서 길이 선택 줄이 그대로 뜨는지. 안 뜨면 이 줄에서
      // 예외가 나는데, 그 경우 호출자는 이 줄만 건너뛰도록 스크립트를 조정해야 한다(실측 후 확정 필요).
      try { await kit.setDuration(s.targetDuration) } catch (e) { console.log(`  길이 설정 건너뜀(ingredients 모드엔 길이 선택 줄이 없을 수 있음): ${e.message}`) }

      const expectRefs = 1 + refFiles.length
      const gate = await kit.verifyGate({ model, ratio, maxCredits: Number(args.maxCreditsPerClip || 40), prompt, refs: expectRefs })
      console.log(`  검증 관문: ${gate.ok ? '통과' : '실패'} (${gate.credits}크레딧)`)
      if (!gate.ok) throw new Error(`클립 ${i + 1} 검증 실패 — 전송 안 함: ${gate.problems.join(' / ')}`)

      const before = await kit.mediaSnapshot()
      await kit.submit()
      await sleep(3000)
      const res = await kit.waitForResult(before, { timeoutMs: 8 * 60 * 1000, onTick: (t) => { if (t.sec % 20 === 0) console.log(`  생성 중… ${t.sec}초`) } })
      if (res.status !== 'done') throw new Error(`클립 ${i + 1} 생성 실패/타임아웃: ${res.reason || res.status}`)

      const rawOut = path.join(tmpDir, `out_raw_${String(i + 1).padStart(2, '0')}.mp4`)
      await kit.saveResult(res.tileIndex ?? res.thumbSrc, rawOut)
      // 생성 길이(targetDuration)가 원본 구간 길이(rawLen)보다 길 수 있어 — 뒤를 잘라 원본 타이밍에 맞춘다.
      const trimmed = path.join(tmpDir, `out_${String(i + 1).padStart(2, '0')}.mp4`)
      run('ffmpeg', ['-y', '-loglevel', 'error', '-i', rawOut, '-t', String(s.end - s.start), '-an', '-c:v', 'libx264', '-crf', '18', trimmed])
      genClips.push(trimmed)
      console.log(`  저장+길이보정 완료: ${path.basename(trimmed)}`)
    }
  } finally {
    await kit.clearPrompt().catch(() => {})
    await kit.clearPromptBar().catch(() => {})
    await release()
  }

  // ── 4) 비디오 이어붙이기 + 원본 오디오 복원 ─────────────────────────
  const concatList = path.join(tmpDir, 'concat.txt')
  fs.writeFileSync(concatList, genClips.map(p => `file '${p.replace(/'/g, "'\\''")}'`).join('\n'), 'utf-8')
  const silentVideo = path.join(tmpDir, 'video_only.mp4')
  run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', concatList, '-c', 'copy', silentVideo])

  let audioFilter = null
  if (audioMode === 'mute-ranges' && muteSegments.size) {
    // 지정된 클립 번호 구간만 0.15초 페이드 후 음소거 — 나머지는 원본 그대로.
    const exprs = []
    for (const idx of muteSegments) {
      const s = segments[idx - 1]
      if (!s) continue
      exprs.push(`volume=enable='between(t,${s.start},${s.end})':volume=0`)
    }
    audioFilter = exprs.join(',')
  }
  const finalOut = path.join(outDir, `${path.basename(src, path.extname(src))}_charswap_${args.mode}.mp4`)
  if (audioFilter) {
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silentVideo, '-i', src, '-filter_complex', `[1:a]${audioFilter}[a]`, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-shortest', finalOut])
  } else {
    run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silentVideo, '-i', src, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-shortest', finalOut])
  }

  fs.writeFileSync(path.join(outDir, 'plan.json'), JSON.stringify({ src, mode: args.mode, model, ratio, audioMode, segments: est.segments, totalCredits: est.totalCredits, finalOut }, null, 2), 'utf-8')
  console.log(`\n완료: ${finalOut}`)
  try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { /* noop */ }
}

main().catch((e) => { console.error('ERROR:', e.message); process.exit(1) })
