// 소스영상 캐릭터 스왑(flow-charswap.js)용 — 장면전환 기준 분할 + 크레딧 추정 (2026-11-30 신규)
//
// 배경(project_flow_character_swap_source_footage_2026_11_27.md 2026-11-30 추가분 참고):
// - 한 분할 클립 안에 장면전환이 섞여 있으면 Flow의 캐릭터 변환이 장면당 제대로 안 먹힌다
//   (성준님 실측) — 그래서 "N초 고정 분할"이 아니라 "장면전환 지점 기준 분할"이 필요하다.
// - 12/5부터 요금 정책: Omni 1.2만 제공, 3초 이상 영상은 초당 3크레딧 — 분할 구간은 항상
//   3초 이상이어야 하고(미만이면 이웃과 합침), Flow의 Omni 모델은 4/6/8/10초 중에서만
//   길이를 고를 수 있다(flowDriver.js MODELS 주석 참고) — 그래서 실제 제출 길이는 각 구간의
//   원본 길이를 4/6/8/10 중 "그 이상인 가장 작은 값"으로 올림한 값이 된다.
// - 한 "장면"(컷과 컷 사이)이 10초를 넘으면 장면 내부에서라도 쪼갤 수밖에 없다 — 이 경우는
//   `crossesSceneCut:false`지만 `forcedSplit:true`로 표시해 구분한다(장면전환 때문이 아니라
//   길이 때문에 어쩔 수 없이 나눈 구간).

import { spawnSync } from 'child_process'

export const OMNI_DURATIONS = [4, 6, 8, 10]
export const CREDITS_PER_SEC = 3 // 2026-12-05부터 정책, 3초 이상 영상 기준

// ffmpeg scene 필터로 장면전환 타임스탬프(초)를 뽑는다. threshold는 0~1(높을수록 급격한 전환만 잡음).
export function detectSceneCuts(videoPath, { threshold = 0.4 } = {}) {
  const r = spawnSync('ffmpeg', [
    '-hide_banner', '-i', videoPath,
    '-filter:v', `select='gt(scene,${threshold})',showinfo`,
    '-f', 'null', '-',
  ], { encoding: 'utf-8', maxBuffer: 64 * 1024 * 1024 })
  const text = String(r.stderr || '')
  const cuts = [...text.matchAll(/pts_time:([0-9.]+)/g)].map(m => Number(m[1]))
  // showinfo는 "그 전환이 일어난 프레임"의 시각을 찍는다 — 중복/너무 촘촘한 값 제거(0.3초 이내는 합침)
  const uniq = []
  for (const t of cuts) if (!uniq.length || t - uniq[uniq.length - 1] > 0.3) uniq.push(+t.toFixed(3))
  return uniq
}

export function probeDuration(videoPath) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', videoPath], { encoding: 'utf-8' })
  return Number(String(r.stdout || '').trim())
}

// 가장 작은 "이것 이상인" 허용 길이. 원본이 10초를 넘으면 null(호출자가 강제분할 처리).
function roundUpAllowed(sec) {
  return OMNI_DURATIONS.find(d => d >= sec) ?? null
}

/**
 * 장면전환 지점(cuts) 기준으로 "3초 이상 + 4/6/8/10초 중 하나로 맞출 수 있는" 분할안을 만든다.
 * 반환: [{ start, end, rawLen, targetDuration, crossesSceneCut, forcedSplit, note? }, ...]
 */
export function planSegments(totalDuration, cuts, { minSec = 3, maxSec = 10 } = {}) {
  const bounds = [0, ...cuts.filter(c => c > 0 && c < totalDuration), totalDuration]
  // 장면(컷~컷) 단위 원시 구간
  const scenes = []
  for (let i = 0; i < bounds.length - 1; i++) {
    const start = bounds[i], end = bounds[i + 1]
    if (end - start > 0.05) scenes.push({ start, end })
  }
  const segments = []
  let i = 0
  while (i < scenes.length) {
    let start = scenes[i].start
    let end = scenes[i].end
    let j = i
    // minSec을 채울 때까지 다음 장면들과 합친다(장면전환 지점에서만 합치므로 crossesSceneCut=true로 표시)
    let crossed = false
    while (end - start < minSec && j + 1 < scenes.length) {
      j++
      end = scenes[j].end
      crossed = true
    }
    const rawLen = end - start
    if (rawLen > maxSec) {
      // 한 장면(또는 합친 구간)이 10초를 넘음 — 장면전환과 무관하게 강제로 10초 단위로 더 쪼갠다.
      let s = start
      while (s < end) {
        const e = Math.min(s + maxSec, end)
        const len = e - s
        if (len < minSec && segments.length) {
          // 마지막 자투리가 3초 미만이면 직전 구간에 흡수(직전 구간이 10초를 넘지 않는 선에서)
          const prev = segments[segments.length - 1]
          if (prev.rawLen + len <= maxSec + 2) { prev.end = e; prev.rawLen = e - prev.start; prev.targetDuration = roundUpAllowed(prev.rawLen) ?? maxSec; s = e; continue }
        }
        segments.push({ start: s, end: e, rawLen: len, targetDuration: roundUpAllowed(len) ?? maxSec, crossesSceneCut: false, forcedSplit: true, note: '장면 길이가 10초를 넘어 장면전환과 무관하게 분할됨 — 변환 품질 변수 가능' })
        s = e
      }
    } else {
      segments.push({ start, end, rawLen, targetDuration: roundUpAllowed(rawLen), crossesSceneCut: crossed, forcedSplit: false })
    }
    i = j + 1
  }
  return segments
}

export function estimateCredits(segments) {
  const perSegment = segments.map(s => ({ ...s, credits: s.targetDuration * CREDITS_PER_SEC }))
  const total = perSegment.reduce((a, s) => a + s.credits, 0)
  return { segments: perSegment, totalCredits: total }
}

export function formatPlan(videoPath, { segments, totalCredits }) {
  const lines = [`[장면분할안] ${videoPath}`]
  segments.forEach((s, idx) => {
    const flags = [s.crossesSceneCut ? '여러장면합침' : null, s.forcedSplit ? '강제분할(10초초과)' : null].filter(Boolean).join(', ')
    lines.push(`  클립 ${idx + 1}: ${s.start.toFixed(2)}s~${s.end.toFixed(2)}s (원본 ${s.rawLen.toFixed(2)}초 → 제출 ${s.targetDuration}초, ${s.credits}크레딧)${flags ? ` [${flags}]` : ''}`)
  })
  lines.push(`총 ${segments.length}클립, 예상 크레딧: ${totalCredits}`)
  return lines.join('\n')
}
