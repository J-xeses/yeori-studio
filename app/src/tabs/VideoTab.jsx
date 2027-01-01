import { useState, useRef, useEffect, useCallback } from 'react'
import { useApp } from '../context/AppContext'
import JSZip from 'jszip'
import { setGPoint, setGPoints, loadGPoints } from '../lib/gpoints'
import { resolveEpisodeCode } from '../lib/episodeCode'
import { resolveVideoPolicy, VIDEO_MODES, contentRatio } from '../lib/videoPolicy'
import { epMediaUrl } from '../lib/mediaPaths'
import { splitSpeakerSegments } from '../lib/ttsText'
import { computeCaptionTimeline, splitCaptionString, isCpEmpty } from '../lib/vpDialogue'
import { EpisodeOverviewBlock, CutList } from '../components/EpisodeInfoSidebar'
import TabToolbar from '../components/TabToolbar'
import DiagnosisPanel from '../components/DiagnosisPanel'
import s from './VideoTab.module.css'

// 영상 생성 도구 표시줄(2026-10-21 4차 보완) — 실제 생성 호출은 전부 Flow 고정(/api/flow/submit
// 등)이라 Google AI Studio·runway는 StudioTab의 Zemith처럼 아직 placeholder로만 추가한다.
const VIDEO_TOOLS = ['Flow', 'Google AI Studio', 'runway']

// 2026-11-16: 이 PC에 실제 파일이 있는 4개만 남김(server/lib/subtitleBurn.js FONT_CANDIDATES와
// 키를 반드시 동일하게 유지 — 다르면 드롭다운에서 고른 이름이 서버에서 안 매칭돼 조용히
// 기본값으로 떨어진다). 전엔 Apple SD Gothic Neo·Noto Sans KR·Nanum Myeongjo·Gothic A1도
// 있었는데 전부 파일이 없어 맑은고딕으로 조용히 대체되던 "가짜 선택지"였음.
const FONTS = ['맑은 고딕', '나눔고딕', 'Arial', 'Impact']
const BG_STYLES = ['반투명 직각 박스', '없음', '그림자']
const CLIP_MAX_SEC = 8

function estimateClipCount(targetSec) {
  if (!targetSec || targetSec <= 0) return 1
  return Math.ceil(targetSec / CLIP_MAX_SEC)
}

function secondsToSrt(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), ss = sec % 60
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(Math.floor(ss)).padStart(2,'0')},000`
}

function stripMeta(text) {
  if (!text) return text
  return text
    .replace(/\n?샷\s*타입[:：][^\n]*/gi, '')
    .replace(/^(CLOSEUP|FULLBODY)\s*(SHOT)?\s*[-—]?\s*/i, '')
    .trim()
}
// CheckupTab.jsx와 동일(2026-10-10) — CP/subtitles 둘 다 없어 대사 원문이 그대로 자막
// 폴백으로 쓰일 때만, TTS 발화 지문 표기("진~~짜" 등)를 화면 표시용으로만 다듬는다.
function cleanDialogueForCaptionFallback(text) {
  if (!text) return text
  return text
    .replace(/([가-힣])~+/g, '$1')
    .replace(/[♪♬]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

// splitCaptionString — 2026-11-03, server/proxy.js의 SRT 생성도 CP를 1순위로 보게 맞추며
// ../lib/vpDialogue.js로 옮김(양쪽이 같은 구현 공유, 더 이상 여기 따로 안 둠).

// 클립별(구간별) 타이밍 자막(2026-09-13) — subtitles[cutId]는 클립이 1개 이하인 컷은
// 지금처럼 문자열 하나, 클립이 여러 개인 컷은 [{start,end,text}] 배열. 구버전 문자열
// 데이터도 항상 세그먼트 배열로 통일해서 다루기 위한 헬퍼(체크업 탭에도 동일하게 복제).
// ⚠️ 2026-09-22: 예전엔 문자열 값을 그냥 통짜 세그먼트 1개로 감쌌음 — 클립이 1개뿐인
// 컷에 CP가 "대사 / 대사 / 나레이션"처럼 여러 구간을 담고 있으면(R04 등, 한 클립 안에서
// 대사→나레이션이 순차 전환되는 연출) 자막 입력칸에 "/"가 그대로 보이는 사고가 났음
// (성준님 지적: "자막 입력부분에 나레이션만 들어가 있다"). splitCaptionString으로 항상
// 실제 구간을 나눠서 반환 — 실제 최종본(reelFinalize.js)이 만드는 순차 표시와 일치시킴.
function toSegments(value, fallbackText, totalDur, explicitTiming) {
  if (Array.isArray(value)) return value
  const text = value ?? fallbackText ?? ''
  return text ? splitCaptionString(text, totalDur, explicitTiming) : []
}

// 로컬 오버라이드(subtitles[cutId], VideoTab에서 직접 고친 값)가 없으면 대본에 반영된 값을
// 기본값으로 쓴다 — 2026-09-15, 사용자 확정: "필드게이트 자막 설정이 영상 만들기에도 반영이
// 되어야겠다". 우선순위: 로컬 오버라이드 > CPP(세그별 자막) > CP(단일 자막) > 대사/나레이션
// 기반 기존 기본값(toSegments의 fallbackText로 처리됨, 여기선 undefined 반환).
function effectiveCaptionValue(subtitlesState, cut, clips) {
  if (!cut) return undefined
  const plannedSegs = Array.isArray(cut.segments) ? cut.segments : []
  const slotCount = Math.max(clips.length, plannedSegs.length)
  const hasPlannedCaptions = slotCount > 0 && Array.isArray(cut.subtitleSegments) && cut.subtitleSegments.length === slotCount
  // 저장된 "문자열" 오버라이드는 대본에 세그별 자막이 있는 컷에선 무시한다 — TTS 합치기 등이 대사 전체를
  // 문자열로 심어두면 필드게이트에서 나눈 세그별 자막을 가려버렸음(2026-09-20, CUT 14). 다중 슬롯 컷에서
  // 사람이 직접 고친 값은 항상 배열([{start,end,text}])로 저장되므로(setPreviewText/setClipCaption), 문자열은
  // 자동 유입된 값으로 봐도 안전하다.
  const ov = subtitlesState[cut.id]
  if (ov !== undefined && !(typeof ov === 'string' && hasPlannedCaptions)) return ov
  if (hasPlannedCaptions) {
    let acc = 0
    return cut.subtitleSegments.map((text, i) => {
      const clip = clips[i]
      const segDur = clip ? (clip.useFullDuration ? clip.duration : (clip.trimEnd - clip.trimStart)) : (plannedSegs[i] ?? ((cut.duration || 0) / slotCount))
      const start = acc
      acc += (segDur || 0)
      return { start, end: acc, text: text || '' }
    })
  }
  // 2026-10-09 발견(SF_E109 컷2 실측): CP(자막 손글씨 오버레이) 필드가 "없음 (이유 설명)"처럼
  // 괄호 설명이 붙으면 "없음" 글자 그대로만 매치하는 /^없음$/에 안 걸려서, "필요없다는 이유
  // 메모" 자체가 화면 자막으로 떠버렸음(컷2의 "없음 (대사와 나레이션이 이 컷의 감정을 충분히
  // 전달함 — 의도적 판단)"이 그대로 자막 텍스트가 됨). "없음"으로 시작하면(뒤에 공백/괄호/문장
  // 부호가 오든) 전부 "자막 없음"으로 인정하도록 완화.
  if (!isCpEmpty(cut.subtitle)) return cut.subtitle
  return undefined
}

// 2026-11-03, 성준님 요청("영상 탭 설정을 실제 번인 영상으로") — 미리보기(segsForText)가
// 쓰던 "이 컷의 최종 자막 구간(시간대별 텍스트)" 계산을 재사용 가능한 함수로 뽑아냄.
// 원래는 전역 선택된 컷(selectedCutId) 기준으로만 인라인 계산돼 있었는데, 자막 번인은
// 컷 카드 목록(cuts.map) 안 "이 컷"(화면에 선택 안 돼 있어도) 기준으로 계산해야 해서
// cut/clips를 인자로 받는 순수 함수로 분리 — 미리보기와 번인이 서로 다른 함수를 쓰면
// 조용히 어긋날 위험이 있어(이 파일의 다른 여러 실측 버그들과 같은 패턴) 반드시 하나로 공유.
function computeCaptionSegments(cut, clips, subtitlesState, isReelFlag) {
  if (!cut) return []
  const dlText = !isReelFlag ? stripMeta(cut.dialogue || '') : ''
  const nrText = !isReelFlag ? stripMeta(cut.narration || '') : ''
  const bothFallbackSegs = (dlText && nrText)
    ? computeCaptionTimeline(cut).map(p => ({ start: p.start, end: p.end, text: p.text }))
    : null
  const effCaption = effectiveCaptionValue(subtitlesState, cut, clips || [])
  const effCaptionIsMultiPart = (Array.isArray(effCaption) && effCaption.length > 1) || (typeof effCaption === 'string' && /\s*\/\s*/.test(effCaption))
  // 2026-11-03: 이 폴백 텍스트에 cleanDialogueForCaptionFallback(TTS 발화 지문 "진~~짜" 등
  // 정리)이 빠져 있던 게 바로 아래 컷 목록(cutSegs)쪽 구현과 달랐던 점 — 번인·미리보기·목록
  // 셋 다 같은 함수를 쓰게 되면서 같이 맞춤(이전엔 두 군데가 서로 다른 폴백 다듬기를 썼음).
  return toSegments(
    bothFallbackSegs && !effCaptionIsMultiPart ? bothFallbackSegs : (effCaption !== undefined ? effCaption : bothFallbackSegs),
    isReelFlag ? '' : cleanDialogueForCaptionFallback(dlText || nrText),
    cut.duration || 0, cut.captionSegTiming,
  )
}

// blob: 미리보기 URL은 그 브라우저 세션에서만 유효 — 새로고침하면 무조건 끊겨서 "재생할 수
// 없습니다" 경고가 뜸(2026-09-17 실측 피드백). stagedPath(서버에 실제 저장된 경로)가 있으면
// 죽은 blob: 대신 그 서버 URL을 바로 쓰게 해서 새로고침해도 계속 재생되게 한다.
function resolveClipSrc(clip) {
  if (!clip) return ''
  if (clip.url && !clip.url.startsWith('blob:')) return clip.url
  if (clip.stagedPath) {
    const idx = clip.stagedPath.toLowerCase().indexOf('\\downloads\\')
    if (idx >= 0) {
      const rel = clip.stagedPath.slice(idx + '\\downloads\\'.length).replace(/\\/g, '/')
      return `http://localhost:3001/downloads/${rel}`
    }
  }
  return clip.url || ''
}

// 클립의 실제 생성/수정 시각(2026-09-14) — "M/D HH:MM" 형식, 오늘이면 시간만.
function formatClipTimestamp(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  const pad = (n) => String(n).padStart(2, '0')
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  if (d.toDateString() === now.toDateString()) return time
  return `${d.getMonth() + 1}/${d.getDate()} ${time}`
}

// 클립 배열의 누적 시작/끝 시각 — clipTrimItem의 usedSec 계산과 같은 기준(전체사용 여부에
// 따라 duration 또는 trimEnd-trimStart)을 그대로 써서 자막 타이밍과 항상 어긋나지 않게 함.
// 세그1/3만 만들고 세그2는 비어있는 등 배열에 구멍(hole)이 있을 수 있음(2026-09-16, 세그별
// 슬롯 지정 업로드 도입) — Array.map은 구멍을 건너뛰므로 plannedSegs로 그 구간의 계획 길이를
// 채워 넣어야 뒤 세그먼트들의 시작 시각이 밀리지 않는다(effectiveCaptionValue와 동일 원칙).
function clipTimings(clips, plannedSegs = []) {
  let acc = 0
  const out = []
  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i]
    const used = clip ? (clip.useFullDuration ? clip.duration : (clip.trimEnd - clip.trimStart)) : plannedSegs[i]
    const start = acc
    acc += (used || 0)
    out.push(clip ? { start, end: acc } : undefined)
  }
  return out
}

// 자막 편집창은 "Enter로 줄바꿈 가능"이라고 안내하는데, 이 함수가 공백 기준 폭 자동
// 줄바꿈만 하고 텍스트 안의 실제 개행(\n)은 그냥 무시해버려서(한 단어처럼 폭 측정에
// 섞여 들어감) 사용자가 직접 넣은 줄바꿈이 화면에 반영 안 되는 문제가 있었다(2026-09-18,
// 사용자 지적: "줄바꿈 설정대로 자막이 나타나는 기능이 안 된다"). 먼저 \n으로 문단을
// 나누고, 각 문단을 기존처럼 폭 기준 자동 줄바꿈 — 수동 개행은 항상 줄 경계로 유지되고,
// 자동 줄바꿈은 그 안에서만 동작.
// 최종 영상 조립 자막 미리보기 레이어 — 9:16 영상 영역 전체에 겹쳐 handwriting_overlay.py 배치 규칙을 그대로 재현한다.
// 크기 = fontPx × (화면 높이/1920), 기본 위치 = 블록 아래끝이 87% 기준 → 72% 안전선 위로 올림, y 지정 시 블록 중심.
// (2026-09-25: 처음엔 영상 아래 "자막 띠" 캔버스(640×360)에 그려서 최종본보다 4~5배 작게 보였다 — 성준님 스크린샷)
// 자막 세그먼트가 실제 대사인지 — 서버 reelFinalize.isDialogueSeg 와 같은 규칙(2026-09-28).
// 대사 = 어두운 반투명 직각 바탕, 나레이션·장면 자막 = 바탕 없음. 따옴표는 쓰지 않는다.
function isDialogueSeg(text, dialogue) {
  // 2026-11-16: 괄호 주석(화자 태그·감정 표기)은 DL·CP 양쪽에서 서로 다를 수 있어 먼저 제거
  // 하고 비교한다 — server/lib/reelFinalize.js의 같은 수정과 동일 규칙(IG_R09 CUT3 실측).
  const norm = (v) => String(v || '').replace(/\([^)]*\)/g, '').replace(/[\s"“”'‘’.,!?…~·-]/g, '')
  const d = norm(dialogue), t = norm(text)
  if (!d || d === '없음' || t.length < 2) return false
  return d.includes(t)
}

// 2026-11-13 — 클립 업로드 시 keepAudio 기본값이 "대사(dialogue) 칸이 채워져 있는가"만 보고
// 정해졌다(SF_E12 실측: cut.dialogue가 비고 narration에만 대사가 적혀 있었는데, 실제 Flow
// 영상은 그 대사를 서여리가 립싱크로 말하게 생성됨 — 그런데도 "나레이션이니 소리 필요 없음"
// 으로 자동 판정돼 클립 합성 때 오디오가 통째로 지워졌다). 성준님 확인: YEORI 컷은 대본의
// 대사/나레이션 구분과 무관하게 Flow가 매번 음성+립싱크를 같이 생성한다 — 그래서 YEORI
// 컷이면 dialogue 칸이 비어 있어도 기본은 오디오 유지. GRAPHIC/BROLL/CAPCUT(메이킹 컷)은
// 원래부터 음성 없는 소재라 기존처럼 dialogue 유무로만 판단한다. 업로드 직후 클립별 체크박스
// (아래 "keepAudio ?? true" 토글)로 언제든 사람이 덮어쓸 수 있다.
function defaultKeepAudio(cut) {
  return cut?.cutType === 'YEORI' || !!cut?.dialogue
}

function ReelCaptionOverlay({ text, fontPx, y, fontReady, plate = false }) {
  const boxRef = useRef(null), textRef = useRef(null)
  const [H, setH] = useState(0)
  const [blockH, setBlockH] = useState(0)
  useEffect(() => {
    const el = boxRef.current; if (!el) return
    const ro = new ResizeObserver(() => setH(el.clientHeight))
    ro.observe(el); setH(el.clientHeight)
    return () => ro.disconnect()
  }, [])
  const k = H / 1920
  const F = fontPx * k
  useEffect(() => { if (textRef.current) setBlockH(textRef.current.offsetHeight) }, [text, F, fontReady])
  const t = String(text || '').trim()
  const boxH = blockH + 36 * k
  let top = y ? H * y - boxH / 2 : H * 0.87 - boxH
  top = Math.max(52 * k, Math.min(top, Math.min(H - boxH - 52 * k, H * 0.88 - boxH)))
  return (
    <div ref={boxRef} style={{ position: 'absolute', inset: 0, pointerEvents: 'none', overflow: 'hidden', zIndex: 3 }}>
      {t && H > 0 && (
        <div ref={textRef} style={{
          position: 'absolute', left: 52 * k, right: 52 * k, top: top + 18 * k, textAlign: 'center',
          fontFamily: fontReady ? '"GaeguFinal", sans-serif' : 'sans-serif', fontSize: F, lineHeight: 1.32, color: '#fff',
          textShadow: `0 0 ${F * 0.22}px rgba(0,0,0,.92), 0 0 ${F * 0.22}px rgba(0,0,0,.92), 0 0 ${F * 0.11}px rgba(0,0,0,.92)`,
          wordBreak: 'keep-all', whiteSpace: 'pre-wrap',
        }}>
          {/* 대사: 글자 뒤 반투명 직각 바탕(handwriting_overlay.py plate 와 같은 여백 0.22em/0.04em·rgba(18,18,24,.59)) */}
          <span style={plate ? { background: 'rgba(18,18,24,0.59)', padding: `${F * 0.04}px ${F * 0.22}px`, boxDecorationBreak: 'clone', WebkitBoxDecorationBreak: 'clone' } : undefined}>{t}</span>
        </div>
      )}
    </div>
  )
}

// 릴스 자막 세그먼트별 "표시 시간" 편집 막대(2026-09-28, 성준님: 줄바꿈뿐 아니라 각 자막이
// 얼마나 떠 있을지도 직접 정하고 싶다). 컷 길이(0~duration)를 가로 막대로 표시하고, 세그먼트마다
// 시작/끝 핸들을 드래그해서 노출 구간을 조정 — 0.1초 스냅, 최소 0.5초 노출. 놓으면 onCommit으로
// 확정 구간을 올려서 override API(captionSegTiming)에 저장한다(자동 발화싱크가 덮어쓰지 않도록
// captionTimingAuto도 같이 해제 — 호출부 책임).
function ReelCaptionTimingBar({ segs, duration, onCommit }) {
  const barRef = useRef(null)
  const [drag, setDrag] = useState(null) // { idx, edge: 'start'|'end' }
  const [local, setLocal] = useState(() => segs.map(sg => [sg.start, sg.end]))
  const localRef = useRef(local)
  useEffect(() => { localRef.current = local }, [local])
  useEffect(() => { if (!drag) setLocal(segs.map(sg => [sg.start, sg.end])) }, [segs, drag])
  // onCommit을 ref로 받아 effect 의존성에서 뺀다 — 영상 재생 중(previewT가 매 프레임 바뀜)에도
  // 부모가 리렌더되며 매번 새 onCommit 클로저를 넘기는데, 그걸 의존성에 넣으면 드래그 도중에도
  // 전역 리스너가 계속 떼였다 붙는다. duration도 마찬가지로 ref화해서 드래그 시작 시점 값에
  // 묶이지 않게 한다(컷 길이는 드래그 중 안 바뀌지만 안전하게 통일).
  const onCommitRef = useRef(onCommit)
  useEffect(() => { onCommitRef.current = onCommit }, [onCommit])
  const durationRef = useRef(duration)
  useEffect(() => { durationRef.current = duration }, [duration])

  const snap = (v, dur) => Math.round(Math.max(0, Math.min(dur, v)) / 0.1) * 0.1
  const posToSec = (clientX) => {
    const el = barRef.current
    const dur = durationRef.current
    if (!el || !dur) return 0
    const r = el.getBoundingClientRect()
    const ratio = Math.max(0, Math.min(1, (clientX - r.left) / r.width))
    return snap(ratio * dur, dur)
  }

  useEffect(() => {
    if (!drag) return
    const onMove = (e) => {
      const sec = posToSec(e.clientX)
      const dur = durationRef.current
      setLocal((prev) => {
        const next = prev.map((t) => [...t])
        const seg = next[drag.idx]
        if (!seg) return prev
        // 2026-10-09 (성준님 실측 스크린샷: 대사 끝 6s · 나레이션 시작 4s — 겹침. "숫자가 따로
        // 논다") — 전엔 이 구간 안에서만 클램프해서, 이웃 구간을 넘어가도 그대로 저장됐다.
        // ScriptGenTab 쪽 pairs 편집기(commitTimelinePair)는 이웃과 안 겹치게 막는데 여기는
        // 안 막아서, 두 화면을 오가며 고치면 서로 모순된 값이 쌓였다. 같은 규칙으로 통일 —
        // 간격(공백)은 자유, 겹침은 막는다.
        if (drag.edge === 'start') {
          const lo = drag.idx === 0 ? 0 : next[drag.idx - 1][1]
          seg[0] = Math.max(lo, Math.min(sec, seg[1] - 0.5))
        } else {
          const hi = drag.idx === next.length - 1 ? dur : next[drag.idx + 1][0]
          seg[1] = Math.min(hi, Math.max(sec, seg[0] + 0.5))
        }
        return next
      })
    }
    const onUp = () => { onCommitRef.current(localRef.current); setDrag(null) }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    return () => { window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp) }
  }, [drag])

  if (!duration || !local.length) return null
  return (
    <div ref={barRef} className={s.reelTimingBar} onClick={e => e.stopPropagation()}>
      {local.map(([st, en], i) => (
        <div key={i} className={s.reelTimingSeg}
          title={segs[i]?.text || ''}
          style={{ left: `${(st / duration) * 100}%`, width: `${Math.max(0, (en - st) / duration) * 100}%` }}>
          {/* 2026-10-09: 구간이 몇 초인지만 보이고 "이 구간에 뭐가 배정됐는지"는 안 보여서,
              대사/나레이션처럼 구간이 여러 개인 컷에서 어느 막대가 어느 내용인지 구분이 안 됐다
              (성준님: "대사 구간, 나레이션 구간 지정 표시를 확인할 곳이 필요하지 않나"). 구간
              텍스트를 막대 안에도 짧게 보여준다(전체 글은 title 툴팁으로). */}
          {segs[i]?.text && <span className={s.reelTimingText}>{segs[i].text}</span>}
          <span className={s.reelTimingLabel}>{(en - st).toFixed(1)}s</span>
          <div className={s.reelTimingHandle} style={{ left: -5 }}
            onPointerDown={e => { e.stopPropagation(); setDrag({ idx: i, edge: 'start' }) }} />
          <div className={s.reelTimingHandle} style={{ right: -5 }}
            onPointerDown={e => { e.stopPropagation(); setDrag({ idx: i, edge: 'end' }) }} />
        </div>
      ))}
    </div>
  )
}

// 2026-11-16 복구(자막 스타일 "기본 텍스트"가 다시 기본값이 되어서 — 이 캔버스가 다시 실제
// 결과와 같은 미리보기가 됨). 아침에 "모든 포맷이 손글씨 하나만 쓴다"고 오판해서 지웠었다.
// 2026-11-26 수정(성준님 제보 — "일본어 자막 표시 가로 폭 설정을 개선(widthScale)했는데도
// 미리보기에선 여전히 화면 가로폭을 넘어간다"): 일본어 문장은 보통 띄어쓰기가 없어서(예:
// "韓国のチムジルバンは、みんな同じ服を着てくつろぐ場所です。") para.split(' ')가 문장 전체를
// 공백 없는 "단어" 하나로 반환했다. 그 상태로 첫 단어를 처리할 때 line이 아직 빈 문자열이라
// `&& line` 조건이 거짓이 되어, 전체 문장이 maxWidth를 넘는데도 글자 단위 줄바꿈 분기를 아예
// 타지 않고 한 줄로 그대로 통과했다 — widthScale로 폭을 좁혀도 애초에 줄바꿈 자체가 작동하지
// 않았던 것. `line`이 비어 있어도(=단어 하나가 그 자체로 maxWidth를 넘는 경우) 글자 단위
// 줄바꿈으로 빠지도록 분기를 재구성.
function wrapCanvasText(ctx, text, maxWidth) {
  const lines = []
  for (const para of String(text ?? '').split('\n')) {
    const words = para.split(' ')
    let line = ''
    for (const word of words) {
      const test = line ? line + ' ' + word : word
      if (ctx.measureText(test).width > maxWidth) {
        if (line) {
          lines.push(line)
          line = ''
        }
        if (ctx.measureText(word).width > maxWidth) {
          let charLine = ''
          for (const ch of word) {
            const t2 = charLine + ch
            if (ctx.measureText(t2).width > maxWidth && charLine) {
              lines.push(charLine)
              charLine = ch
            } else {
              charLine = t2
            }
          }
          line = charLine
        } else {
          line = word
        }
      } else {
        line = test
      }
    }
    lines.push(line)
  }
  return lines
}

function hexToRgba(hex, alpha) {
  const h = (hex || '#000000').replace('#', '')
  const r = parseInt(h.substring(0, 2), 16)
  const g = parseInt(h.substring(2, 4), 16)
  const b = parseInt(h.substring(4, 6), 16)
  return `rgba(${r},${g},${b},${alpha})`
}

// 자막 외곽선 색을 글자색과 자동으로 반대로 두기 위한 밝기 판정(표준 상대 휘도 근사).
function isLightColor(hex) {
  const h = (hex || '#ffffff').replace('#', '')
  const r = parseInt(h.substring(0, 2), 16) || 0
  const g = parseInt(h.substring(2, 4), 16) || 0
  const b = parseInt(h.substring(4, 6), 16) || 0
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150
}

// PL이 인스타그램 콘텐츠 코드(IG_FD/IG_RL/IG_PT/IG_ST)면 어느 downloads/insta/{content}/
// 하위로 라우팅할지 반환. StudioTab.jsx에 있는 것과 동일 로직(이 코드베이스의 기존 관례대로
// 작은 순수함수라 탭마다 그대로 복제해서 씀).
function pipelineCodeToInstaContent(plCode) {
  const map = { IG_FD: 'FD', IG_RL: 'RL', IG_PT: 'PT', IG_ST: 'ST' }
  return map[(plCode || '').toUpperCase()] || null
}

// 컷마다 masterCode.pl이 없는 경우를 위한 폴백 — episode.contentType 기준 유추.
function episodeContentTypeToInsta(contentType) {
  const map = { IG_R: 'RL', IG_F: 'FD', IG_P: 'PT', IG_S: 'ST' }
  return map[(contentType || '').toUpperCase()] || null
}

// ScriptGenTab.jsx의 getRunFlags()에서 run_g4:false인 타입(GRAPHIC/CAPCUT)과 반드시 동일하게
// 유지할 것 — 이 두 타입은 CapCut/HTML 캡처로 메이킹 탭에서 직접 제작하는 컷이라 Flow+Veo3
// 영상 생성 대상이 애초에 아니다. 이걸 안 가려내면 "전체 AI 생성"/"G4 전체"가 이 컷들까지
// 건드려서 "G2 이미지가 없습니다" 오류를 내거나 의미 없는 g4:true를 찍어버린다.
function needsFlowVideo(cutType) {
  return !['GRAPHIC', 'CAPCUT'].includes(cutType || 'YEORI')
}

export default function VideoTab() {
  const { state, dispatch, flushSave } = useApp()
  const { cuts, videoSettings, renderProgress, episode } = state
  // episode.code(3차 정식 필드) 우선, 레거시 에피소드는 과도기 방식(번호)으로 대체
  const episodeCode = resolveEpisodeCode(episode)
  // 2026-10-09: subtitlePosition도 font/fontSize처럼 videoSettings(persisted)에서 읽는다 —
  // 전엔 로컬 useState('middle')뿐이라, 편집창에서 "위치" 버튼을 눌러도 새로고침/탭이동하면
  // 사라지고 최종 결과물에도 전혀 반영되지 않았음(성준님 지적: "자막 위치설정 기능도 아직 안되고").
  const { subtitleEnabled, font, fontSize, color, bgStyle, boxColor, subtitlePosition = 'bottom' } = videoSettings
  const canvasRef = useRef(null)
  const textareaRef = useRef(null)
  const [renderLog, setRenderLog] = useState([])
  // 2026-11-07 추가(성준님 제보 — "자막수정 타이핑 창 폭에 따라 줄바꿈 설정도 화면 자막과
  // 연동되어야 하는데, 입력창 입력과 화면자막의 글자 줄배치가 서로 다른 상태"): 편집용
  // textarea는 13px 고정 UI 폰트로 자기 CSS 폭에서 그냥 reflow될 뿐이라, 실제 캡션
  // 폰트(fontSize)·실제 캡션 최대폭(W*0.86/0.80, drawPreview와 동일 비율)과 전혀 무관하게
  // 줄이 꺾였다 — 타이핑할 때 보이는 줄바꿈과 실제 화면(캔버스)·번인 결과의 줄바꿈이
  // 서로 다를 수밖에 없었음. 실제 영상이 화면에 찍히는 픽셀 폭(editBoxRef의 부모 =
  // cutCardVideoInner)을 측정해 그 비율로 textarea의 font-size·폭을 실제 자막과 맞춤
  // (아래 subtitleEditBox textarea의 style 참고) — 같은 브라우저 텍스트 레이아웃 엔진을
  // 쓰므로 폰트·폭만 맞추면 줄바꿈 지점도 사실상 그대로 일치한다.
  const [editBoxVideoWidth, setEditBoxVideoWidth] = useState(0)

  // 하드코딩된 '9:16' 기본값이 아니라 에피소드 콘텐츠 유형 기준 실제 비율로 시작
  // (LF_YU 같은 16:9 유튜브 롱폼 에피소드에서도 항상 9:16으로 뜨던 문제, 2026-09-12 발견).
  const [aspectRatio, setAspectRatio] = useState(() => contentRatio(episode))
  const [subtitleOpen, setSubtitleOpen] = useState(false)
  const { videoClips = {}, g4Approved = {}, selectedCutId = null, subtitles = {} } = state.videoTabState || {}
  const [diagCutId, setDiagCutId] = useState(null) // AI 진단 패널이 열려있는 컷 id
  const [subtitleEditMode, setSubtitleEditMode] = useState(false)
  const [previewT, setPreviewT] = useState(0)   // 미리보기 영상 재생 위치(초) — 컷의 자막 시작 지연(captionStartSec) 전에는 자막을 보이지 않게 하려고
  // 음성 검수(발음·애드립) 결과 — 서버 downloads/state/voice-qa.json. 영상 제출로 저장되면 자동 실행되고, 컷 카드의 버튼으로 다시 돌릴 수 있다.
  const [voiceQa, setVoiceQa] = useState({})      // { [cutNo]: { [clipFile]: { verdict, ratio, heard, expected, flags[] } } }
  const [qaBusy, setQaBusy] = useState({})
  const loadVoiceQa = async () => {
    try {
      const r = await fetch(`http://localhost:3001/api/voice-qa?episodeCode=${encodeURIComponent(episodeCode)}`)
      const d = await r.json()
      setVoiceQa(d.results || {})
    } catch { /* 서버가 없으면 배지만 안 보인다 */ }
  }
  useEffect(() => { loadVoiceQa() }, [episodeCode]) // eslint-disable-line react-hooks/exhaustive-deps
  const runVoiceQa = async (cut) => {
    setQaBusy(p => ({ ...p, [cut.no]: true }))
    try {
      const r = await fetch('http://localhost:3001/api/voice-qa/run', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ episodeCode, cutNo: cut.no }) })
      const d = await r.json()
      if (!r.ok || !d.ok) throw new Error(d.error || '검수 실패')
      await loadVoiceQa()
    } catch (e) { alert('음성 검수 실패: ' + e.message) }
    setQaBusy(p => ({ ...p, [cut.no]: false }))
  }
  // 컷의 검수 요약(클립이 여러 개면 가장 나쁜 판정) — 없으면 null
  const qaSummary = (cutNo) => {
    const rs = Object.values(voiceQa[cutNo] || {})
    if (!rs.length) return null
    const rank = { ok: 0, warn: 1, fail: 2 }
    return rs.reduce((a, b) => (rank[b.verdict] > rank[a.verdict] ? b : a))
  }
  const QA_ICON = { ok: '🎙✅', warn: '🎙⚠️', fail: '🎙❌' }
  const [selectedClipIdx, setSelectedClipIdx] = useState(0)
  const [videoGenStatus, setVideoGenStatus] = useState({})
  const [videoGenLog, setVideoGenLog] = useState({})
  const [ffmpegStatus, setFfmpegStatus] = useState({})
  const [ffmpegLog,    setFfmpegLog]    = useState({})
  const [composeStatus, setComposeStatus] = useState({})   // 클립 합성(render-cut-clips) 진행상태
  const [composeLog,    setComposeLog]    = useState({})
  // 합성 성공 시각(cut.id → ms) — "최종 합성본" 미리보기의 캐시버스팅 키.
  // 세그 카드 미리보기(위 클립 목록)는 항상 "지금 선택된 세그 원본"만 보여줘서, 합성 후에도
  // 사용자가 최종 결과 대신 세그 원본을 최종본으로 착각하는 혼란이 반복됐다(2026-09-17,
  // "PIP에 같은 화면이 보인다"/"자막이 없다" 두 신고 모두 실제로는 이 UI 혼동이었음 — 실제
  // 서버 파일은 직접 프레임 추출로 매번 정상 확인됨). 이 state가 있는 컷은 세그 목록과는
  // 별도로, 실제 05_video/cut_NN.mp4를 명확히 라벨링해 보여준다.
  const [finalPreviewTs, setFinalPreviewTs] = useState({})
  // 2026-11-07 추가 — 자막 번인 미리보기 전용 URL(컷ID별). cut_NN_final.mp4는 자막을 절대
  // 안 담으므로, 번인 결과를 보려면 서버가 따로 만들어준 cut_NN_preview.mp4(ev.previewUrl)를
  // 여기 저장해 보여준다 — 아래 "🔊 미리듣기 전용" 패널 참고.
  const [subtitlePreviewUrl, setSubtitlePreviewUrl] = useState({})
  // 2026-11-11 추가 — "미리듣기 생성" 결과 중 자막 없는 쪽(06_publishing/cut_NN_final.mp4,
  // 나레이션·효과음만 믹스) URL(컷ID별). 이 버튼은 이제 05_video/cut_NN.mp4도 videoClips도
  // 전혀 건드리지 않고, 결과는 이 두 state(재생 참조)로만 남는다 — 아래 runFfmpegForCut 참고.
  const [narrationPreviewUrl, setNarrationPreviewUrl] = useState({})
  // 메이킹 탭에서 만든 컷(텍스트카드·사진 시퀀스·목업·소스 컷)을 여기 "클립 합성"으로 덮어쓰려 할 때 한 번 더 확인
  const [composeArmed, setComposeArmed] = useState(null)   // cut.id | null
  // 큰 미리보기에 무엇을 띄울지 — 'final'(릴스에 들어갈 결과: 메이킹 탭 말풍선·자막 포함) | 'raw'(편집용 클립).
  // 메이킹 탭에서 효과를 얹은 컷은 기본이 'final' — 작은 "최종 합성본" 칸으로는 말풍선 표현을 확인하기 어렵다(2026-10-07 성준님).
  const [bigPreviewMode, setBigPreviewMode] = useState({})   // { [cut.id]: 'final' | 'raw' }
  const [batchFfmpegStatus,   setBatchFfmpegStatus]   = useState('idle') // idle | running | done | error
  const [batchFfmpegProgress, setBatchFfmpegProgress] = useState({ current: 0, total: 0 })
  const [batchFfmpegLog,      setBatchFfmpegLog]      = useState('')
  const [gData, setGData] = useState(() => loadGPoints())
  // ── 드래그 배정(2026-09-15) — 스튜디오 탭 이미지 드래그 배정과 동일한 이유: Flow/Veo가
  // 다운로드해주는 실제 파일명은 컷 순서와 무관해서 "폴더 일괄 가져오기"(파일명 정규식 추측)가
  // 못 맞는 경우가 많다. 사람이 썸네일을 보고 직접 컷에 배정. 영상은 이미지와 달리 컷당
  // 후보 개수 제한이 없으므로(videoClips는 이미 여러 클립 이어붙이기를 지원) A/B 캡 없음.
  const [matchOpen, setMatchOpen] = useState(false)
  const [matchTray, setMatchTray] = useState([])
  const [matchSelectedId, setMatchSelectedId] = useState(null)
  // 클립 URL이 가리키는 서버 파일이 (탐색기 등으로) 옮겨지거나 지워지면 <video>가 아무 안내
  // 없이 그냥 빈 화면으로만 뜬다 — "재생될 수 없는 빈 바탕"으로 보이는 문제(2026-09-16 실측:
  // 사용자가 05_video의 기존 파일을 before/로 옮긴 뒤 예전 클립칸이 빈 화면으로 보임).
  // url별로 로드 실패 여부만 기록해 명확한 안내 문구로 대체.
  const [videoLoadErrors, setVideoLoadErrors] = useState({})   // { [url]: true }
  // 2026-11-13 — "클립 합성 직후 컷들이 재생할 수 없다며 사라짐" 신고(SF_E12): 합성 직후
  // render-cut-clips 응답은 이미 ffmpeg 종료 후라 서버 파일 자체는 정상(ffprobe로 실측
  // 재확인됨)인데도, 교체된 cut_NN.mp4를 브라우저가 막 다시 요청하는 그 틈에 간혹 1차
  // 로드가 실패해 위 영구 에러 배너가 떴다. 파일이 진짜 없어진 경우(위 09-16 사고)와
  // 구분하기 위해, src별로 딱 한 번만 자동 재시도(.load())한 뒤에도 또 실패해야 배너를 띄운다.
  const videoRetryRef = useRef({})   // { [src]: 시도횟수 }
  // PIP 컷(CUT4류) 미리보기를 "배경 원본" ↔ "PIP 세그" 전환 — 별도 작은 <video>를 새로 만들면
  // 로딩이 불안정하고 깜빡인다는 실측 피드백(2026-09-17) — 기존에 이미 잘 동작하는 메인
  // 미리보기 <video>(에러처리·onLoadedData 다 갖춘)를 그대로 재사용하는 쪽으로 변경.
  const [pipPreviewMode, setPipPreviewMode] = useState({})     // { [cutId]: 'bg' | 'clip' }
  const matchFileInputRef = useRef(null)

  useEffect(() => {
    const id = setInterval(() => setGData(loadGPoints()), 2000)
    return () => clearInterval(id)
  }, [])

  // ── 영상 체크리스트 (수동 Veo 제작 대상 컷) ──────────────────────────
  const [vChk, setVChk] = useState(null)
  // VP 프롬프트 한 줄 생략(ellipsis) 미리보기 — 복붙하지 않고는 전체를 읽을 방법이 없어서
  // "프롬프트를 어디서 제대로 보나" 혼란이 있었음(2026-09-12). 클릭하면 그 컷만 전체 펼침.
  const [expandedVP, setExpandedVP] = useState({})
  const [vUpload, setVUpload] = useState({})   // { [cutNo]: { busy, keepAudio, result } }
  // loadVChk가 (StrictMode 이중 렌더 등으로) 겹쳐서 두 번 돌면 같은 컷을 동시에
  // 프록시로 불러오다가 로컬 서버가 간헐적 503을 뱉는 게 확인됨(2026-09-14) — 단일 실행 가드.
  const proxyAutoLoadInFlight = useRef(false)
  // 프록시 자동 불러오기 루프가 컷마다 await로 순차 진행되는 동안 사람이 다른 에피소드로
  // 전환하면, 그 뒤 iteration이 "이미 바뀐" state.videoTabState(새 에피소드 것)에 그대로
  // dispatch돼 예전 에피소드의 컷 영상이 새 에피소드 카드에 꽂히는 사고가 난다(2026-10-10
  // 실측: LF_T01 화면에 R07 컷 영상이 올라와 있던 신고 — videoClipsRef 패턴과 같은 이유로
  // epNum도 ref로 들고 루프마다 재확인).
  const epNumRef = useRef(state.episode?.number)
  epNumRef.current = state.episode?.number
  const loadVChk = useCallback(() => {
    const epNum = state.episode?.number
    if (epNum == null) { setVChk(null); return }
    fetch(`http://localhost:3001/api/episode-video-checklist?epNum=${epNum}`)
      .then(r => r.json())
      .then(d => {
        if (d.error) return
        setVChk(d)
        // 이전 세션에서 이미 합성된 컷도(방금 이 브라우저에서 합성 안 해도) "최종 합성본"
        // 미리보기가 바로 보이게. 예전엔 컷마다 "최초 1회"만 타임스탬프를 채워서, 메이킹 탭
        // 등 다른 경로로 cut_NN.mp4가 새로 바뀌어도 이 값이 안 바뀌어 브라우저가 옛날 영상을
        // 계속 캐시에서 보여주는 버그가 있었다(2026-09-30 실측: "최종합성본이 이전버전으로
        // 고정"). 서버가 파일 mtime을 내려주므로 그걸 그대로 캐시버스팅 키로 쓴다 — 매
        // 로드마다 디스크의 실제 상태와 항상 일치.
        setFinalPreviewTs(p => {
          let changed = false
          const next = { ...p }
          for (const row of d.cuts || []) {
            const cut = (state.cuts || []).find(c => c.no === row.no)
            const ts = row.finalMtimeMs ?? row.mtimeMs
            if (row.hasVideo && cut && ts != null && next[cut.id] !== ts) {
              next[cut.id] = ts; changed = true
            }
          }
          return changed ? next : p
        })
        // 서버엔 완성본(cut_NN.mp4)이 있는데 로컬 클립칸이 비어있으면 "프록시로 불러오기"를
        // 사람이 매번 눌러야 했다 — 폴더 후보와 같은 이유로 자동화한다(2026-09-14, 사용자
        // 재확인: "폴더에 있는 영상도 일부 만들어진 파일이 아직 업로드도 안 되고 있다").
        const currentClips = state.videoTabState?.videoClips || {}
        const toLoad = []
        for (const row of d.cuts || []) {
          if (!row.hasVideo) continue
          const cut = (state.cuts || []).find(c => c.no === row.no)
          // pipSegments가 있는 컷은 기존 cut_NN.mp4가 "세그 내용"이 아니라 PIP 배경 소스
          // 자체다(2026-09-17, CUT4류 self-composite 구조) — 자동으로 세그1 슬롯에 불러와버리면
          // 리액션 클립을 올릴 자리를 그 배경 파일이 차지해버려서 자동 로드를 건너뛴다.
          if (cut && !cut.pipSegments && !(currentClips[cut.id]?.length > 0)) toLoad.push(cut)
        }
        // 여러 컷을 동시에 프록시로 불러오면(HEAD 요청 병렬 폭주) 로컬 프록시 서버가
        // 간헐적으로 503을 뱉는 게 확인됨(2026-09-14) — 순차 + 약간의 텀 + 단일 실행 가드로 완화.
        if (toLoad.length > 0 && !proxyAutoLoadInFlight.current) {
          proxyAutoLoadInFlight.current = true
          const loadingForEpNum = epNum
          ;(async () => {
            try {
              for (const cut of toLoad) {
                if (epNumRef.current !== loadingForEpNum) break   // 그 사이 다른 에피소드로 전환됨 — 중단
                await loadFromProxy(cut, d.videoDir)
                await new Promise(r => setTimeout(r, 250))
              }
            } finally {
              proxyAutoLoadInFlight.current = false
            }
          })()
        }
      })
      .catch(() => {})
  }, [state.episode?.number, state.cuts?.length])
  useEffect(() => { loadVChk() }, [loadVChk])

  // ── 릴스 최종화 오버라이드(자막/SFX, studio-state.json과 분리 저장) 조회 ──────────────
  // 화면 미리보기(자막 입력칸·재생 화면)가 studio-state.json의 cut.subtitle만 보면, 이 값을
  // 오버라이드로 덮어써서 실제 최종본에 반영한 뒤에도 화면은 옛날 자막을 계속 보여주는
  // 불일치가 생긴다(2026-09-22, 성준님 지적: "실제 파일은 맞는데 미리보기만 안 맞다"). 매
  // 렌더가 아니라 여기서 조회해 컷마다 병합 — reelOverrides.js가 실제 최종본에 적용하는 것과
  // 동일한 값을 화면에도 그대로 반영.
  const [reelOverrides, setReelOverrides] = useState({})
  useEffect(() => {
    const epNum = state.episode?.number
    if (epNum == null) { setReelOverrides({}); return }
    fetch(`http://localhost:3001/api/reel-finalize/overrides?epNum=${epNum}`)
      .then(r => r.json())
      .then(d => setReelOverrides(d.overrides || {}))
      .catch(() => setReelOverrides({}))
  }, [state.episode?.number])
  // 대본 원본 [엔딩 카드] 섹션(오버라이드 입력창을 비워뒀을 때 실제로 번인될 기본값) — 입력창
  // placeholder로 보여줘서 "지금 뭐가 들어가는지" 미리 보이게 함(2026-11-16).
  // 2026-11-24 — kr/en/ja/bottom 4개 필드로 분리(이전엔 lines 배열 하나뿐이라 입력창도 언어
  // 구분 없이 한 칸이었다 — 성준님 요청: "엔딩 자막(한,영,일) 작성 설정").
  const [endCardDefault, setEndCardDefault] = useState({ kr: '', en: '', ja: '', bottom: '' })
  useEffect(() => {
    const epNum = state.episode?.number
    const empty = { kr: '', en: '', ja: '', bottom: '' }
    if (epNum == null) { setEndCardDefault(empty); return }
    fetch(`http://localhost:3001/api/reel-finalize/end-card-default?epNum=${epNum}`)
      .then(r => r.json())
      .then(d => setEndCardDefault({ kr: d.kr || '', en: d.en || '', ja: d.ja || '', bottom: d.bottom || '' }))
      .catch(() => setEndCardDefault(empty))
  }, [state.episode?.number])
  // 대본 CUT 1 "OSD(첫 3초 온스크린 텍스트)" 줄 그대로(오버라이드 입력창을 비워뒀을 때 실제로
  // 번인될 기본값) — 엔딩 카드와 같은 패턴(2026-11-24, 성준님 지적).
  const [startCardDefault, setStartCardDefault] = useState({ en: '', ja: '' })
  useEffect(() => {
    const epNum = state.episode?.number
    const empty = { en: '', ja: '' }
    if (epNum == null) { setStartCardDefault(empty); return }
    fetch(`http://localhost:3001/api/reel-finalize/start-card-default?epNum=${epNum}`)
      .then(r => r.json())
      .then(d => setStartCardDefault({ en: d.en || '', ja: d.ja || '' }))
      .catch(() => setStartCardDefault(empty))
  }, [state.episode?.number])
  // 릴스(IG_R): 미리보기 자막을 최종본(reel-finalize → handwriting_overlay.py)과 똑같이 그린다 — Gaegu 손글씨·1920 기준 px·
  // 외곽 헤일로·하단 72% 안전선. 크기/세로위치는 오버라이드 _style 에 저장되어 최종본(G5)이 그대로 쓴다(2026-09-25, 성준님:
  // "영상 탭에서 자막이 보여야 크기·위치를 정할 수 있다" — 전엔 탭 설정이 최종본과 무관했음).
  const isReel = /^IG_R/i.test(String(state.episode?.code || ''))
  const reelStyle = reelOverrides._style || {}
  const reelFontPx = Number(reelStyle.fontPx) || 58
  const [gaeguReady, setGaeguReady] = useState(false)
  useEffect(() => {
    if (!isReel || gaeguReady) return
    const f = new FontFace('GaeguFinal', 'url(http://localhost:3001/assets/fonts/Gaegu-Bold.ttf)')
    f.load().then(ff => { document.fonts.add(ff); setGaeguReady(true) }).catch(() => {})
  }, [isReel, gaeguReady])
  const styleSaveTimer = useRef(null)
  const setReelStyle = (patch) => {
    const next = { ...reelStyle, ...patch }
    setReelOverrides(prev => ({ ...prev, _style: next }))
    clearTimeout(styleSaveTimer.current)
    styleSaveTimer.current = setTimeout(() => {
      fetch('http://localhost:3001/api/reel-finalize/override', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: state.episode?.number, cutNo: '_style', patch: next }),
      }).catch(() => {})
    }, 500)
  }
  // 엔딩 카드(대본 [엔딩 카드] CTA, 마지막 2초) 전용 크기·세로위치(2026-11-16) — 자막 크기를
  // 키우면 엔딩 카드까지 같이 커지는 게 불편하다는 지적으로, reelOverrides._style.endCard에
  // 따로 저장해 서버(reelFinalize.js)가 캡션과 별개 drawtext 체인으로 번인하게 분리했다.
  // 설정 안 하면(undefined) 캡션과 같은 값을 그대로 씀 — 기존 동작과 하위호환.
  const reelEndCardStyle = reelStyle.endCard || {}
  const setEndCardStyle = (patch) => {
    const nextEndCard = { ...reelEndCardStyle, ...patch }
    setReelStyle({ endCard: nextEndCard })
  }
  // 시작 카드(대본 CUT 1 "OSD" 줄, 첫 3초 EN/JP 타이틀) 전용 크기·세로위치(2026-11-24) —
  // 엔딩 카드와 완전히 같은 패턴, 타임라인 맨 앞에 적용된다는 점만 다르다. KR 없음(대본
  // OSD 포맷 자체가 EN/JP 전용).
  const reelStartCardStyle = reelStyle.startCard || {}
  const setStartCardStyle = (patch) => {
    const nextStartCard = { ...reelStartCardStyle, ...patch }
    setReelStyle({ startCard: nextStartCard })
  }
  // 영어/일본어 자막 병기(2026-11-23) — 엔딩 카드와 같은 패턴(reelOverrides._style.en/.ja =
  // {enabled,fontPx,y,color}, 독립 크기·세로위치·글자색). server/lib/reelFinalize.js가
  // cut.subtitleEn/subtitleJa를 이 스타일로 메인 캡션과 별개 drawtext 체인으로 번인한다.
  // 기본은 꺼짐 — 모든 에피소드가 병기를 쓰는 게 아니라서 명시적으로 켜야 함. color
  // 미지정 시 메인 캡션 색(globalVideoSettings.color)을 그대로 따름(하위호환).
  const reelEnStyle = reelStyle.en || {}
  const reelJaStyle = reelStyle.ja || {}
  const setLangStyle = (key, patch) => {
    const cur = reelStyle[key] || {}
    setReelStyle({ [key]: { ...cur, ...patch } })
  }
  // 릴스 자막 텍스트(줄바꿈 \n 포함) 수동 편집을 override 파일에 저장(2026-09-28) — studio-state.json
  // 로컬 subtitles 상태만으로는 최종본(reel-finalize) 렌더가 이 값을 전혀 못 읽는다(로컬 상태는 화면
  // 미리보기·SRT 내보내기 전용). subtitle 전체 문자열(" / "로 세그 구분, 세그 내부는 \n 그대로)로 저장.
  // 컷별 자막 시작 지연(초) — 최종본(G5)이 이 컷 자막을 그 시각부터 띄운다. 예전엔 오버라이드 파일을
  // 직접 고쳐야만 설정할 수 있었다(화면에 입력란 없음, 2026-10-07).
  const saveCaptionStart = (cutNo, sec) => {
    if (cutNo == null) return
    const v = Math.max(0, Number(sec) || 0)
    setReelOverrides(prev => ({ ...prev, [String(cutNo)]: { ...(prev[String(cutNo)] || {}), captionStartSec: v } }))
    fetch('http://localhost:3001/api/reel-finalize/override', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ epNum: state.episode?.number, cutNo, patch: { captionStartSec: v } }),
    }).catch(() => {})
  }
  const captionSaveTimer = useRef(null)
  const saveReelCaptionText = (cutNo, subtitleStr) => {
    if (cutNo == null) return
    clearTimeout(captionSaveTimer.current)
    captionSaveTimer.current = setTimeout(() => {
      fetch('http://localhost:3001/api/reel-finalize/override', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: state.episode?.number, cutNo, patch: { subtitle: subtitleStr } }),
      }).then(() => setReelOverrides(prev => ({ ...prev, [String(cutNo)]: { ...(prev[String(cutNo)] || {}), subtitle: subtitleStr } })))
        .catch(() => {})
    }, 600)
  }
  // 세그먼트별 표시시간(captionSegTiming) 확정 저장 — 드래그가 끝나면 바로 호출(디바운스 없음).
  // 수동으로 정한 타이밍은 자동 발화싱크(sync-captions)가 절대 덮어쓰지 않아야 하므로
  // captionTimingAuto를 같이 지운다(proxy.js sync-captions가 이 필드 없으면 manual-kept로 건너뜀).
  const saveReelCaptionTiming = (cutNo, timingPairs) => {
    if (cutNo == null) return
    const rounded = timingPairs.map(([st, en]) => [+st.toFixed(2), +en.toFixed(2)])
    setReelOverrides(prev => ({ ...prev, [String(cutNo)]: { ...(prev[String(cutNo)] || {}), captionSegTiming: rounded, captionTimingAuto: undefined } }))
    fetch('http://localhost:3001/api/reel-finalize/override', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ epNum: state.episode?.number, cutNo, patch: { captionSegTiming: rounded, captionTimingAuto: '' } }),
    }).catch(() => {})
    const cutId = cuts.find(c => c.no === cutNo)?.id
    if (cutId) syncSubtitlesArrayTiming(cutId, rounded)
  }
  // "자동 타이밍으로 되돌리기" — captionSegTiming·captionTimingAuto override를 지워서 다시
  // 자동배분(글자수 비례) 또는 다음 발화싱크(sync-captions) 대상으로 되돌린다.
  const revertReelCaptionTiming = (cutNo) => {
    if (cutNo == null) return
    setReelOverrides(prev => {
      const cur = { ...(prev[String(cutNo)] || {}) }
      delete cur.captionSegTiming; delete cur.captionTimingAuto
      return { ...prev, [String(cutNo)]: cur }
    })
    fetch('http://localhost:3001/api/reel-finalize/override', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ epNum: state.episode?.number, cutNo, patch: { captionSegTiming: '', captionTimingAuto: '' } }),
    }).catch(() => {})
  }
  // 2026-10-09: 자막 시간조절 바는 "릴스냐 아니냐"와 무관하게 똑같이 필요한 기능인데(성준님:
  // "콘텐츠와 관계없이 통용되어야 하는 설정 아닌가"), 저장 경로만 릴스 전용
  // (reelOverrides/api/reel-finalize/override, 최종 영상 조립이 읽는 곳)이었다. 비릴스는 그
  // 저장소 자체가 없으니, captionSegTiming을 컷 자체 필드로 직접 저장(UPDATE_CUT)하고 즉시
  // flushSave — effectiveCaptionValue/captionVisibleNow는 이미 이 필드를 릴스 구분 없이 읽고
  // 있어서(원래부터 범용 설계) 저장 쪽만 맞추면 됨. 릴스는 기존 전용 경로 그대로 유지.
  // 2026-11-05 수정(SF_E01 컷6 실측, 성준님 제보 "자막시간 설정이 작동 안 됨"): subtitles[cutId]가
  // 배열(세그별 텍스트+시간 오버라이드, setPreviewText의 다중슬롯 경로가 만듦)로 남아있으면
  // effectiveCaptionValue가 그 배열을 그대로 반환해(toSegments는 배열이면 그대로 통과) 아래서
  // 막 저장한 captionSegTiming을 전혀 안 본다 — 타이밍 바를 아무리 조절해도 화면에 반영되지
  // 않는 근본 원인이었다(컷6은 start:0으로 굳어있던 과거 배열이 계속 이김). 길이가 맞으면 그
  // 배열의 start/end도 같이 갱신해 두 저장소가 다시 어긋나지 않게 한다.
  const syncSubtitlesArrayTiming = (cutId, rounded) => {
    setSubtitles(prev => {
      const ov = prev[cutId]
      if (!Array.isArray(ov) || ov.length !== rounded.length) return prev
      return { ...prev, [cutId]: ov.map((seg, i) => ({ ...seg, start: rounded[i][0], end: rounded[i][1] })) }
    })
  }
  const saveCaptionTiming = (cut, timingPairs) => {
    if (isReel) return saveReelCaptionTiming(cut.no, timingPairs)
    const rounded = timingPairs.map(([st, en]) => [+st.toFixed(2), +en.toFixed(2)])
    dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { captionSegTiming: rounded } })
    syncSubtitlesArrayTiming(cut.id, rounded)
    flushSave()
  }
  const revertCaptionTiming = (cut) => {
    if (isReel) return revertReelCaptionTiming(cut.no)
    dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { captionSegTiming: undefined } })
    flushSave()
  }
  // 컷 하나에 오버라이드(자막류 + duration/captionOff — SFX 등 audio 필드는 화면
  // 미리보기와 무관이라 제외)를 병합해서 반환. 오버라이드가 없으면 원본 cut을 그대로
  // 반환(새 객체를 만들지 않아 불필요한 리렌더 방지).
  // duration은 2026-10-10 추가 — reel-overrides로 컷 길이를 고쳐도(studio-state는 그대로
  // 둠, 브라우저 자동저장이 덮어쓰는 걸 피하려고) 영상 탭 헤더의 "목표"·"합계"가 옛 길이로
  // 남아있어 실제 최종본과 어긋나 보이는 문제(성준님 실측 지적) — duration도 같이 병합한다.
  const withCaptionOverride = useCallback((cut) => {
    if (!cut) return cut
    const ov = reelOverrides[String(cut.no)]
    if (!ov) return cut
    const patch = {}
    if (ov.subtitle !== undefined) patch.subtitle = ov.subtitle
    if (ov.captionStartSec !== undefined) patch.captionStartSec = ov.captionStartSec
    if (ov.captionSegTiming !== undefined) patch.captionSegTiming = ov.captionSegTiming
    if (ov.duration !== undefined) patch.duration = ov.duration
    if (ov.captionOff !== undefined) patch.captionOff = ov.captionOff
    return Object.keys(patch).length ? { ...cut, ...patch } : cut
  }, [reelOverrides])

  const setCutVideoMode = (cutNo, mode) => {
    const cut = (state.cuts || []).find(c => c.no === cutNo)
    if (cut?.id) dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { videoMode: mode } })
    // 서버 저장(데이터 동기화 1.2초/파일 동기화 3초 디바운스)이 끝나기 전에 loadVChk()로
    // 다시 읽으면 /api/episode-video-checklist가 아직 옛 studio-state.json을 보고 응답해서
    // 방금 고른 값이 그대로 도로 덮인다 — 드롭다운이 "작동 안 하는 것"처럼 보이던 원인
    // (2026-12-23, 사용자 지적). 서버 재조회 대신 로컬 vChk를 즉시 낙관적으로 갱신해 드롭다운이
    // 바로 반응하게 하고, 실제 저장은 flushSave로 디바운스 없이 바로 보낸다.
    setVChk(prev => (prev?.cuts
      ? { ...prev, cuts: prev.cuts.map(c => (c.no === cutNo ? { ...c, videoMode: mode, videoModeConfirmed: true } : c)) }
      : prev))
    flushSave()
  }
  const uploadCutVideo = async (cutNo, file, keepAudio) => {
    const epNum = state.episode?.number
    if (!file || epNum == null) return
    const row = vChk?.cuts?.find(c => c.no === cutNo)
    const trimTo = row?.duration && row.duration > 0 ? `&trimTo=${row.duration}` : ''
    setVUpload(p => ({ ...p, [cutNo]: { ...p[cutNo], busy: true, result: null } }))
    try {
      const r = await fetch(
        `http://localhost:3001/api/upload-cut-video?epNum=${epNum}&cutNo=${cutNo}${trimTo}${keepAudio ? '&keepAudio=1' : ''}`,
        { method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: file },
      )
      const d = await r.json()
      setVUpload(p => ({ ...p, [cutNo]: { busy: false, result: r.ok ? d : { error: d.error || '실패' } } }))
      if (r.ok) loadVChk()
    } catch (e) {
      setVUpload(p => ({ ...p, [cutNo]: { busy: false, result: { error: e.message } } }))
    }
  }

  const set = (p) => dispatch({ type: 'SET_VIDEO', p })
  // ⚠️ videoClips/g4Approved/subtitles는 항상 UPDATE_TAB_FIELD로 — 클로저(videoClips 등)에 대고
  // updater를 미리 계산해서 dispatch하면, stageClip처럼 비동기로 늦게 완료되는 콜백이 그 사이에
  // 쌓인 다른 컷/클립 갱신을 통째로 덮어써버림(2026-09-16 실측, 드래그 배정한 클립이 통째로
  // 사라지는 버그의 근본 원인). 리듀서 안에서 매번 최신 state를 보고 계산해야 이 레이스가 없다.
  const setVideoClips = (updater) => {
    if (typeof updater === 'function') dispatch({ type: 'UPDATE_TAB_FIELD', slice: 'videoTabState', field: 'videoClips', updater })
    else dispatch({ type: 'SET_VIDEO_TAB_STATE', p: { videoClips: updater } })
  }
  // 클립 파일명 표준화용 — 비동기 콜백(stageClip 완료 등)에서도 항상 최신 videoClips를 읽으려고 ref로 노출.
  const videoClipsRef = useRef(videoClips)
  videoClipsRef.current = videoClips
  const renameBusyRef = useRef(false)
  const renameAgainRef = useRef(null)

  // 스테이징된 클립 파일(04_making/raw/cut_NN_clip_*.mp4)을 "클립 배열 순서 = 슬롯 번호" 규칙의
  // cut_NN_clip_<1..>.mp4 로 통일한다(2026-09-20, 사용자 요청). 슬롯 지정 없이 업로드하면 충돌 방지용
  // cut_NN_clip_new<타임스탬프>.mp4 로 저장되므로, 저장이 끝난 뒤 이 함수가 화면 순서대로 이름을 맞춘다.
  // pip/broll 등 `_clip_` 형식이 아닌 파일은 건드리지 않고, 목적지에 다른 파일이 있으면 덮어쓰지 않는다(서버 검증).
  const normalizeClipNames = async ({ cutIds = null, quiet = false } = {}) => {
    const epNum = state.episode?.number
    if (epNum == null) return
    if (renameBusyRef.current) { renameAgainRef.current = { cutIds, quiet }; return }
    renameBusyRef.current = true
    try {
      const pairs = []
      for (const cut of (state.cuts || [])) {
        if (cutIds && !cutIds.includes(cut.id)) continue
        ;(videoClipsRef.current[cut.id] || []).forEach((c, i) => {
          if (!c?.stagedPath) return
          const base = c.stagedPath.split(/[\\/]/).pop()
          if (!/^cut_\d{2}_clip_[\w-]+\.mp4$/i.test(base)) return
          const want = `cut_${String(cut.no).padStart(2, '0')}_clip_${i + 1}.mp4`
          if (base === want) return
          pairs.push({ cutId: cut.id, from: c.stagedPath, to: c.stagedPath.slice(0, c.stagedPath.length - base.length) + want })
        })
      }
      if (!pairs.length) { if (!quiet) alert('표준화할 클립 파일이 없습니다 — 이미 모두 cut_NN_clip_<번호>.mp4 입니다.'); return }
      const r = await fetch('http://localhost:3001/api/rename-clip-files', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum, renames: pairs.map(p => ({ from: p.from, to: p.to })) }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || '이름 변경 실패')
      const done = (d.results || []).filter(x => x.status === 'renamed')
      const bad = (d.results || []).filter(x => x.status === 'blocked' || x.status === 'missing' || x.status === 'rejected')
      const toNew = {}
      done.forEach(x => { toNew[x.from.toLowerCase()] = x.to })
      if (done.length) {
        setVideoClips(p => {
          const next = { ...p }
          for (const cutId of new Set(pairs.map(x => x.cutId))) {
            next[cutId] = (next[cutId] || []).map(c => {
              const to = c?.stagedPath && toNew[c.stagedPath.toLowerCase()]
              if (!to) return c
              const oldBase = c.stagedPath.split(/[\\/]/).pop(), newBase = to.split(/[\\/]/).pop()
              // 서버 URL로 저장된 클립(프록시/후보 불러오기)은 URL 안의 파일명도 같이 바꿔야 재생이 유지된다
              const url = (c.url && !c.url.startsWith('blob:')) ? c.url.replace(oldBase, newBase) : c.url
              return { ...c, stagedPath: to, url }
            })
          }
          return next
        })
      }
      if (!quiet || bad.length) {
        alert([`🏷 클립 파일명 정리: ${done.length}개 변경`,
          ...done.map(x => `  ${x.from.split(/[\\/]/).pop()} → ${x.to.split(/[\\/]/).pop()}`),
          ...(bad.length ? ['', `⚠️ 건너뜀 ${bad.length}개:`, ...bad.map(x => `  ${x.from.split(/[\\/]/).pop()} — ${x.reason}`)] : [])].join('\n'))
      }
    } catch (e) {
      alert('클립 파일명 정리 실패: ' + e.message)
    } finally {
      renameBusyRef.current = false
      const again = renameAgainRef.current
      renameAgainRef.current = null
      if (again) setTimeout(() => normalizeClipNames(again), 300)
    }
  }

  const setG4Approved = (updater) => {
    if (typeof updater === 'function') dispatch({ type: 'UPDATE_TAB_FIELD', slice: 'videoTabState', field: 'g4Approved', updater })
    else dispatch({ type: 'SET_VIDEO_TAB_STATE', p: { g4Approved: updater } })
  }
  const setSelectedCutId = (id) => {
    dispatch({ type: 'SET_VIDEO_TAB_STATE', p: { selectedCutId: id } })
  }
  const setSubtitles = (updater) => {
    if (typeof updater === 'function') dispatch({ type: 'UPDATE_TAB_FIELD', slice: 'videoTabState', field: 'subtitles', updater })
    else dispatch({ type: 'SET_VIDEO_TAB_STATE', p: { subtitles: updater } })
  }

  const selCutForTextRaw = cuts.find(c => c.id === selectedCutId)
  const selCutForText = withCaptionOverride(selCutForTextRaw)
  const clipsForText = selCutForText ? (videoClips[selCutForText.id] || []) : []
  // 2026-11-03: computeCaptionSegments()로 추출(자막 번인과 공유) — 로직은 그대로.
  const segsForText = computeCaptionSegments(selCutForText, clipsForText, subtitles, isReel)
  // 클립이 여러 개인 컷은 메인 미리보기에 지금 떠 있는 클립(selectedClipIdx)의 자막을 보여줌
  // — 클립을 바꿔 고르면 재생 영상과 자막이 같이 전환된다. 클립이 1개뿐인데 자막 구간이
  // 여러 개면(대사→나레이션 순차 전환, 2026-09-22) selectedClipIdx는 항상 0이라 의미가
  // 없다 — 재생 위치(previewT)가 어느 구간에 들어있는지로 골라야 한다. ⚠️ 2026-09-22:
  // 이 계산이 없어서 재생이 끝나도 항상 구간①만 계속 보이는 사고가 났음(성준님 실측 지적:
  // "화면재생이 끝나도 1번 자막만 나온다").
  const activeSegIdx = clipsForText.length > 1
    ? selectedClipIdx
    : (segsForText.length > 1
      ? (() => {
          const idx = segsForText.findIndex(s => previewT >= s.start && previewT < s.end)
          return idx >= 0 ? idx : segsForText.length - 1
        })()
      : 0)
  const previewText = segsForText[activeSegIdx]?.text ?? ''
  // 지금 재생 위치에 자막이 떠 있어야 하는가. 예전엔 "컷별 자막 시작(captionStartSec)"만 보고,
  // 막대를 끌어 정한 표시 시간(captionSegTiming, 예: 1~4.5초)은 구간이 하나뿐이면 무시해서
  // 큰 화면에서는 자막이 0초부터 끝까지 떠 있었다 — "시작 설정이 안 먹는다"(2026-10-07 성준님).
  const captionVisibleNow = (() => {
    if (previewT < (Number(selCutForText?.captionStartSec) || 0)) return false
    if (clipsForText.length > 1) return true
    const explicit = Array.isArray(selCutForText?.captionSegTiming) && selCutForText.captionSegTiming.length === segsForText.length
    if (!explicit) return true
    return segsForText.some(sg => previewT >= sg.start && previewT < sg.end)
  })()
  const setPreviewText = (text) => {
    if (!selCutForText) return
    const plannedForText = Array.isArray(selCutForText.segments) ? selCutForText.segments : []
    const slotsForText = Math.max(clipsForText.length, plannedForText.length, segsForText.length)
    // segsForText.length > 1 도 배열 경로를 타야 한다 — 클립은 1개뿐이어도 자막이 여러 구간(대사→
    // 나레이션 순차 전환)이면 문자열로 통째 저장 시 나머지 구간이 사라짐(2026-09-22 수정).
    if (clipsForText.length > 1 || slotsForText > 1) {
      // 세그2처럼 아직 안 채운 자리는 clips에 null/구멍으로 남아있을 수 있음(2026-09-16,
      // 세그별 슬롯 지정 업로드 도입) — clipTimings가 그 자리를 undefined로 주므로 반드시
      // 폴백을 거쳐야 함. 이 폴백 없이 timings[i].start를 바로 읽으면 저장→새로고침 이후
      // null이 배열 구멍이 아니라 실제 값이 되면서 크래시로 이어짐(실측 확인).
      const plannedSegsForText = Array.isArray(selCutForText.segments) ? selCutForText.segments : []
      const timings = clipTimings(clipsForText, plannedSegsForText)
      setSubtitles(prev => {
        const cur = toSegments(effectiveCaptionValue(prev, selCutForText, clipsForText), '', selCutForText.duration || 0)
        // 클립이 아직 다 안 채워진 컷(예: 계획 3세그 중 1개만 배정)도 계획된 슬롯 수만큼 배열을 만들어야
        // 나머지 세그별 자막(cur[i])이 사라지지 않는다.
        const next = Array.from({ length: slotsForText }, (_, i) => {
          const t = timings[i] || cur[i] || { start: 0, end: 0 }
          return {
            start: t.start, end: t.end,
            text: i === activeSegIdx ? text : (cur[i]?.text ?? ''),
          }
        })
        // 릴스는 이 편집이 최종본(reel-finalize)에 실제로 반영되게 override 파일에도 저장한다
        // (subtitles는 로컬 미리보기 전용 — 서버 렌더는 이 값을 아예 안 읽음, 2026-09-28).
        if (isReel) saveReelCaptionText(selCutForText.no, next.map(n => n.text || '').join(' / '))
        return { ...prev, [selCutForText.id]: next }
      })
    } else {
      if (isReel) saveReelCaptionText(selCutForText.no, text)
      setSubtitles(prev => ({ ...prev, [selCutForText.id]: text }))
    }
  }

  useEffect(() => {
    if (cuts.length > 0 && !selectedCutId) {
      setSelectedCutId(cuts[0].id)
    }
  }, [cuts])

  useEffect(() => { setSelectedClipIdx(0) }, [selectedCutId])

  // 화면비율은 컷/클립이 아니라 에피소드 콘텐츠 유형이 정하는 값이다(videoPolicy.js:
  // "LF/SF = 유튜브 가로(16:9), 나머지 = 세로(9:16)"). 예전엔 컷에 올라온 클립의 실제
  // 감지된 비율로 미리보기를 덮어썼는데, LF/SF 에피소드에 잘못된 비율의 클립이 올라오면
  // (감지 오류 또는 잘못된 파일 업로드) 미리보기가 그 컷을 볼 때마다 "쇼폼으로 고정"된
  // 것처럼 계속 잘못 표시되는 버그가 있었다(2026-09-13, 사용자 지적 — LF 작업라인인데
  // 컷을 옮겨다녀도 9:16에 갇혀 있었음). 컷을 바꿀 때마다 항상 에피소드 기준 비율로
  // 돌아가고, 클립 하나하나의 비율 불일치는 아래 클립 리스트의 뱃지(clipRatioBadge)로만
  // 경고한다 — 미리보기 자체를 잘못된 클립이 뒤흔들지 않게.
  useEffect(() => {
    setAspectRatio(contentRatio(episode))
  }, [selectedCutId, episode])

  const allG4Done = cuts.length > 0 && cuts.every(c => !needsFlowVideo(c.cutType) || g4Approved[c.id])

  // 2026-11-16 재복구: 오전엔 "모든 포맷이 손글씨 하나만 쓴다"고 오판해서 이 캔버스를 통째로
  // 지웠었는데, 성준님 지시로 자막 스타일이 기본=텍스트/옵션=손글씨 토글로 바뀌면서 다시
  // 필요해졌다 — captionStyle==='handwriting'일 때만 건너뛰고(그때는 ReelCaptionOverlay가
  // 담당), 기본값(텍스트)에서는 이 캔버스가 실제 drawtext 번인(server/lib/subtitleBurn.js)과
  // 같은 폭/줄바꿈/외곽선 공식으로 그린다 — "미리보기=번인 결과"를 다시 보장.
  const drawPreview = useCallback(() => {
    const canvas = canvasRef.current; if (!canvas) return
    const ctx = canvas.getContext('2d')
    const W = canvas.width, H = canvas.height
    ctx.clearRect(0, 0, W, H)
    if (!subtitleEnabled) return
    if (reelStyle.captionStyle === 'handwriting') return   // 손글씨는 영상 영역 전체 레이어(ReelCaptionOverlay)로 그린다
    const text = previewText
    // 2026-11-16(성준님 지적 — "구워진 글자크기·위치와 미리보기가 완전히 다르다, 계속
    // 들쭉날쭉했다") 근본 수정: 캔버스가 항상 16:9(1920×1080)로 고정돼 있어서, 9:16 모드일
    // 땐 세로 영상 박스의 아래쪽 32%만 캔버스가 차지하고(.overlayCanvas CSS가 늘 1920/1080
    // 비율을 강제) 그 안에서 세로 위치%를 계산해 완전히 다른 좌표계였다 — 이제 캔버스의
    // width/height 속성 자체를 aspectRatio에 맞춰 바꾸고(아래 JSX), CSS의 고정 aspect-ratio도
    // 제거해서 캔버스 고유 치수를 그대로 따르게 했다. 또한 server/lib/subtitleBurn.js가
    // DEFAULT_REFERENCE_HEIGHT(1920) 대비 videoHeight 비율로 글자 크기를 줄이는 것과 똑같은
    // 공식을 여기도 적용 — 16:9(H=1080)는 0.5625배로, 9:16(H=1920)은 1배로(기존과 동일).
    const DEFAULT_REFERENCE_HEIGHT = 1920   // server/lib/subtitleBurn.js와 반드시 같은 값
    const scale = H / DEFAULT_REFERENCE_HEIGHT
    const fSize = Math.max(10, Math.round(reelFontPx * scale))
    const padX = Math.round(fSize * 0.45), padY = Math.round(fSize * 0.28), lineGap = 1.3

    ctx.font = `${fSize}px "${font}",sans-serif`
    ctx.textAlign = 'center'

    const maxTextWidth = W * (aspectRatio === '16:9' ? 0.80 : 0.86)
    const lines = wrapCanvasText(ctx, text, maxTextWidth)
    const lineHeight = fSize * lineGap
    const totalTextHeight = lineHeight * lines.length

    const subX = W / 2
    // reelStyle.y는 "글자 블록 중심"(0~1) — handwriting_overlay.py·drawtext 양쪽과 같은 의미로
    // 맞춤(드래그 안 했으면 기본 0.66, 슬라이더 표시값과 동일 기본치).
    const centerY = H * (reelStyle.y || 0.66)
    const boxHeight = totalTextHeight + padY * 2
    let boxTop = centerY - boxHeight / 2

    boxTop = Math.max(boxTop, 8)

    // 2026-11-16(성준님 확정): 나레이션 자막은 배경박스를 적용하지 않고 대사 자막과 구분한다 —
    // server/lib/subtitleBurn.js의 isDialogue 게이트와 같은 규칙(isDialogueSeg).
    const isDialogue = isDialogueSeg(text, selCutForText?.dialogue)
    // 2026-11-24 수정(성준님 실측 제보 — 시작카드 미리보기 안 뜨던 버그 고치며 발견): 이 메인
    // 자막은 지금까지 "지금 보여야 하는가"(captionSegTiming 기반 captionVisibleNow)를 캔버스
    // 안에서 직접 체크한 적이 없고, 바깥 wrapper div의 visibility:hidden에만 의존했다. 그
    // wrapper를 (시작카드·엔딩카드·EN/JA가 같이 숨겨지는 문제 때문에) 항상 보이게 바꿨으므로,
    // 이제 여기서 직접 체크해야 captionSegTiming으로 늦춘 구간에 자막이 먼저 새어나오지 않는다.
    if (captionVisibleNow && text.trim()) {
      if (bgStyle === '반투명 직각 박스' && isDialogue) {
        let maxLineWidth = 0
        lines.forEach(l => { maxLineWidth = Math.max(maxLineWidth, ctx.measureText(l).width) })
        const bw = maxLineWidth + padX * 2
        ctx.fillStyle = hexToRgba(boxColor || '#000000', 0.68)
        ctx.fillRect(subX - bw / 2, boxTop, bw, boxHeight)
      } else if (bgStyle === '그림자') {
        ctx.shadowColor = 'rgba(0,0,0,0.95)'
        ctx.shadowBlur = Math.max(4, Math.round(fSize * 0.28))
        ctx.shadowOffsetX = 1; ctx.shadowOffsetY = 1
      }

      // 배경이 밝거나 복잡한 화면에서도 글자가 읽히도록, 배경 스타일(박스/그림자)과 별개로
      // 항상 외곽선을 한 겹 깐다(2026-09-15 확정). 글자색이 밝으면 검은 테두리, 어두우면 흰
      // 테두리로 자동 반전.
      ctx.lineJoin = 'round'
      ctx.lineWidth = Math.max(2, Math.round(fSize * 0.09))
      ctx.strokeStyle = isLightColor(color) ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.85)'
      ctx.fillStyle = color
      ctx.textBaseline = 'middle'
      lines.forEach((l, i) => {
        const lineCenterY = boxTop + padY + lineHeight * (i + 0.5)
        ctx.strokeText(l, subX, lineCenterY)
        ctx.fillText(l, subX, lineCenterY)
      })
      ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0
    }

    // 영어/일본어 자막 병기 미리보기(2026-11-23) — server/lib/reelFinalize.js buildLangFilter와
    // 같은 공식(기본 크기=메인 캡션의 60%, 기본 세로위치=메인보다 7%p/14%p 위, 세그 타이밍과
    // 무관하게 컷 전체 구간에 한 줄). 지금까지는 토글·크기·위치만 있고 실제 미리보기 화면엔
    // 전혀 안 그려졌다("자막이 화면에 안 뜬다" 지적) — 메인 캡션과 같은 캔버스에 겹쳐 그린다.
    // 2026-11-25 추가(성준님 제보 — "일본어 자막 폭의 제한이 너무 좌우 화면 끝까지 확대되어
    // 있다") — server/lib/subtitleBurn.js widthScale과 같은 비율: 한글 메인 자막 기준
    // 86%/80% 폭을 EN/JA에 그대로 쓰면 가나/한자 전각 문자가 빽빽해 보여 화면 끝까지 닿는
    // 것처럼 보인다. 미리보기도 실제 번인과 같은 좁은 폭을 쓰게 맞춤.
    const drawLangLine = (langText, cfg, fontFamily, defaultY, widthScale = 1) => {
      const t = String(langText || '').trim()
      if (!cfg?.enabled || !t) return
      const langFSize = Math.max(8, Math.round((cfg.fontPx || Math.round(reelFontPx * 0.6)) * scale))
      ctx.font = `${langFSize}px "${fontFamily}",sans-serif`
      ctx.textAlign = 'center'
      const langLines = wrapCanvasText(ctx, t, maxTextWidth * widthScale)
      const langLineHeight = langFSize * lineGap
      const langCenterY = H * (cfg.y != null ? cfg.y : defaultY)
      const langTotalHeight = langLineHeight * langLines.length
      const langTop = Math.max(langCenterY - langTotalHeight / 2, 4)
      const langColor = cfg.color || color
      ctx.lineJoin = 'round'
      ctx.lineWidth = Math.max(2, Math.round(langFSize * 0.09))
      ctx.strokeStyle = isLightColor(langColor) ? 'rgba(0,0,0,0.85)' : 'rgba(255,255,255,0.85)'
      ctx.fillStyle = langColor
      ctx.textBaseline = 'middle'
      langLines.forEach((l, i) => {
        const lineCenterY = langTop + langLineHeight * (i + 0.5)
        ctx.strokeText(l, subX, lineCenterY)
        ctx.fillText(l, subX, lineCenterY)
      })
    }
    // 2026-11-24 수정(성준님 지적 — "영어/일본어 자막 타이밍 설정이 한글 자막을 안 따르고 컷
    // 처음부터 끝까지 켜진 채로 구워짐"): server/lib/reelFinalize.js의 buildLangFilter와 같은
    // 변경 — 한글 자막이 실제로 보이는 구간에만 EN/JA도 같이 보이게 한다(captionVisibleNow가
    // 이미 그 구간 판정을 하고 있으므로 그대로 재사용). 한글 자막 자체가 없는 컷(텍스트 없음)은
    // captionVisibleNow가 기본 true라 기존처럼 컷 전체에서 계속 보임(따라갈 기준이 없으므로).
    const mainYForLang = reelStyle.y || 0.66
    if (captionVisibleNow) {
      drawLangLine(selCutForText?.subtitleEn, reelEnStyle, font, Math.max(0.05, mainYForLang - 0.07), 0.9)
      drawLangLine(selCutForText?.subtitleJa, reelJaStyle, 'Yu Gothic', Math.max(0.05, mainYForLang - 0.14), 0.78)
    }

    // 엔딩 카드 미리보기(2026-11-16, 성준님 요청) — 실제 번인은 에피소드 전체 타임라인의
    // "마지막 2초"에만 들어가므로, 마지막 컷을 보고 있을 때만 겹쳐 그린다. "자막보다 굵게 +
    // 테두리 추가"로 구분하라는 요청 — bold 글꼴 + 더 두꺼운 외곽선(server/lib/subtitleBurn.js
    // outlineScale=0.16과 같은 비율, 캡션의 0.09보다 두꺼움).
    const maxCutNo = (state.cuts || []).length ? Math.max(...(state.cuts || []).map(c => c.no)) : null
    const minCutNo = (state.cuts || []).length ? Math.min(...(state.cuts || []).map(c => c.no)) : null
    const isLastCut = selCutForText && maxCutNo != null && selCutForText.no === maxCutNo
    const isFirstCut = selCutForText && minCutNo != null && selCutForText.no === minCutNo
    // 2026-11-24 추가(성준님 지적 — "온스크린 자막은 영어·일본어 스타트 카드로, 첫 컷 맨 앞
    // 몇 초간 나타났다 사라지는 효과") — 엔딩 카드와 같은 패턴을 타임라인 맨 앞에 적용.
    // KR 없음(대본 OSD 줄 자체가 EN/JP 전용, 성준님 요청도 "영어, 일본어"만 명시).
    // 2026-11-24 수정(성준님 실측 제보 — "시작카드가 본자막 타이밍과 같이 뜨고 있다"): 처음엔
    // isFirstCut이기만 하면 무조건 그려서, 실제 번인(0~durationSec만 보임)과 달리 미리보기는
    // 컷 전체 내내(스크럽 위치 무관) 떠 있었다. previewT(현재 재생 위치, 컷 로컬 초)가 설정한
    // 표시 길이를 넘으면 더 이상 그리지 않게 시간 게이트를 추가 — 본 자막(captionVisibleNow)이
    // 이미 쓰는 것과 같은 방식.
    const scDur = reelStartCardStyle.durationSec || 3
    if (isFirstCut && previewT <= scDur) {
      // 2026-11-26 수정 — 엔딩 카드와 같은 버그: EN/JP 중 한 칸만 고치면 나머지 칸이 사라졌다.
      const scHasFieldOverride = (typeof reelStartCardStyle.textEn === 'string' && reelStartCardStyle.textEn.trim())
        || (typeof reelStartCardStyle.textJa === 'string' && reelStartCardStyle.textJa.trim())
      const scParts = scHasFieldOverride
        ? [
            (typeof reelStartCardStyle.textEn === 'string' && reelStartCardStyle.textEn.trim()) ? reelStartCardStyle.textEn : (startCardDefault.en || ''),
            (typeof reelStartCardStyle.textJa === 'string' && reelStartCardStyle.textJa.trim()) ? reelStartCardStyle.textJa : (startCardDefault.ja || ''),
          ].filter(t => typeof t === 'string' && t.trim())
        : []
      const scRaw = scParts.join('\n') || [startCardDefault.en, startCardDefault.ja].filter(Boolean).join('\n')
      if (scRaw.trim()) {
        const scFSize = Math.max(10, Math.round((reelStartCardStyle.fontPx || reelFontPx) * scale))
        ctx.font = `bold ${scFSize}px "${font}",sans-serif`
        ctx.textAlign = 'center'
        const scMaxWidth = W * (aspectRatio === '16:9' ? 0.80 : 0.86)
        const scLines = wrapCanvasText(ctx, scRaw, scMaxWidth)
        const scLineHeight = scFSize * lineGap
        const scCenterY = H * (reelStartCardStyle.y != null ? reelStartCardStyle.y : (reelStyle.y || 0.66))
        const scTotalHeight = scLineHeight * scLines.length
        const scTop = Math.max(scCenterY - scTotalHeight / 2, 8)
        ctx.lineJoin = 'round'
        ctx.lineWidth = Math.max(3, Math.round(scFSize * 0.16))
        ctx.strokeStyle = isLightColor(color) ? 'rgba(0,0,0,0.9)' : 'rgba(255,255,255,0.9)'
        ctx.fillStyle = color
        ctx.textBaseline = 'middle'
        scLines.forEach((l, i) => {
          const lineCenterY = scTop + scLineHeight * (i + 0.5)
          ctx.strokeText(l, subX, lineCenterY)
          ctx.fillText(l, subX, lineCenterY)
        })
      }
    }
    // 2026-11-24 수정 — 시작 카드와 같은 이유로 시간 게이트 추가(이전엔 isLastCut이기만 하면
    // 컷 전체 내내 떠 있었음, 실제 번인은 마지막 durationSec초만). 컷 길이를 모르면(duration
    // 미설정) 게이트 없이 기존 동작 유지.
    const ecDur = reelEndCardStyle.durationSec || 2
    const cutDurForGate = Number(selCutForText?.duration)
    const endCardTimeOk = !Number.isFinite(cutDurForGate) || cutDurForGate <= 0 || previewT >= cutDurForGate - ecDur
    if (isLastCut && endCardTimeOk) {
      // 2026-11-24 — textKr/textEn/textJa/textBottom 4칸으로 분리. 하나라도 입력돼 있으면 그걸
      // 우선 쓰고(순서 KR→EN→JP→하단 고정, 빈 칸은 건너뜀), 전부 비었으면 레거시 text(한 칸
      // 저장분, 하위호환) → 그것도 없으면 대본 원본 기본값 순으로 폴백.
      // 2026-11-26 수정(성준님 제보 — "엔딩카드에 영어만 표시되는 오류"): 위 "하나라도 입력돼
      // 있으면 그걸 우선 쓴다"가 실제로는 "입력 안 한 나머지 칸은 통째로 사라진다"였다 — 예를
      // 들어 EN 칸만 고치면 KR/JP/하단은 reelEndCardStyle에 값이 없어(undefined) ecParts에서
      // 아예 빠졌다. 입력창 자체는 안 고친 칸도 대본 원본이 기본값으로 떠 있어 사람 눈엔 "다
      // 들어있다"로 보였는데, 실제 합성은 그 폴백을 안 거쳤다. 칸 중 하나라도 손을 댔으면,
      // 손 안 댄 칸은 "비움"이 아니라 "대본 원본 유지"로 칸마다 따로 폴백시킨다.
      const ecFieldKeys = [['textKr', 'kr'], ['textEn', 'en'], ['textJa', 'ja'], ['textBottom', 'bottom']]
      const ecHasFieldOverride = ecFieldKeys.some(([key]) => typeof reelEndCardStyle[key] === 'string' && reelEndCardStyle[key].trim())
      const ecParts = ecHasFieldOverride
        ? ecFieldKeys
            .map(([key, dKey]) => (typeof reelEndCardStyle[key] === 'string' && reelEndCardStyle[key].trim()) ? reelEndCardStyle[key] : (endCardDefault[dKey] || ''))
            .filter(t => typeof t === 'string' && t.trim())
        : []
      const ecRaw = ecParts.length ? ecParts.join('\n')
        : (reelEndCardStyle.text || '').trim() ? reelEndCardStyle.text
        : [endCardDefault.kr, endCardDefault.en, endCardDefault.ja, endCardDefault.bottom].filter(Boolean).join('\n')
      if (ecRaw.trim()) {
        const ecFSize = Math.max(10, Math.round((reelEndCardStyle.fontPx || reelFontPx) * scale))
        ctx.font = `bold ${ecFSize}px "${font}",sans-serif`
        ctx.textAlign = 'center'
        const ecMaxWidth = W * (aspectRatio === '16:9' ? 0.80 : 0.86)
        const ecLines = wrapCanvasText(ctx, ecRaw, ecMaxWidth)
        const ecLineHeight = ecFSize * lineGap
        const ecCenterY = H * (reelEndCardStyle.y != null ? reelEndCardStyle.y : (reelStyle.y || 0.66))
        const ecTotalHeight = ecLineHeight * ecLines.length
        const ecTop = Math.max(ecCenterY - ecTotalHeight / 2, 8)
        ctx.lineJoin = 'round'
        ctx.lineWidth = Math.max(3, Math.round(ecFSize * 0.16))
        ctx.strokeStyle = isLightColor(color) ? 'rgba(0,0,0,0.9)' : 'rgba(255,255,255,0.9)'
        ctx.fillStyle = color
        ctx.textBaseline = 'middle'
        ecLines.forEach((l, i) => {
          const lineCenterY = ecTop + ecLineHeight * (i + 0.5)
          ctx.strokeText(l, subX, lineCenterY)
          ctx.fillText(l, subX, lineCenterY)
        })
      }
    }
  }, [subtitleEnabled, font, color, bgStyle, boxColor, previewText, selectedCutId, subtitles, reelStyle.captionStyle, reelFontPx, reelStyle.y, gaeguReady, aspectRatio, selCutForText?.dialogue, selCutForText?.no, selCutForText?.subtitleEn, selCutForText?.subtitleJa, reelEnStyle.enabled, reelEnStyle.fontPx, reelEnStyle.y, reelEnStyle.color, reelJaStyle.enabled, reelJaStyle.fontPx, reelJaStyle.y, reelJaStyle.color, state.cuts, reelEndCardStyle.text, reelEndCardStyle.textKr, reelEndCardStyle.textEn, reelEndCardStyle.textJa, reelEndCardStyle.textBottom, reelEndCardStyle.fontPx, reelEndCardStyle.y, reelEndCardStyle.durationSec, endCardDefault, reelStartCardStyle.textEn, reelStartCardStyle.textJa, reelStartCardStyle.fontPx, reelStartCardStyle.y, reelStartCardStyle.durationSec, startCardDefault, previewT, captionVisibleNow])

  useEffect(() => { drawPreview() }, [drawPreview, subtitleEditMode])

  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = 'auto'
      textareaRef.current.style.height = textareaRef.current.scrollHeight + 'px'
    }
  }, [previewText, subtitleEditMode, selectedCutId])

  const exportSRT = () => {
    let srt = '', t = 0
    cuts.forEach((c, i) => {
      const text = stripMeta(c.dialogue || c.narration); if (!text) return
      const dur = c.duration || 5
      srt += `${i + 1}\n${secondsToSrt(t)} --> ${secondsToSrt(t + dur)}\n${text}\n\n`
      t += dur
    })
    if (!srt) { alert('대사/나레이션이 없습니다'); return }
    const blob = new Blob([srt], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'subtitles.srt'; a.click()
    URL.revokeObjectURL(url)
    setRenderLog(l => [...l, '✅ SRT 자막 파일 생성 완료'])
    cuts.forEach(c => { if (c.dialogue || c.narration) setGPoint(episodeCode, c.no, 'g3', true) })
  }

  const exportZip = async () => {
    dispatch({ type: 'SET_RENDER', p: { isRendering: true, current: 0, total: cuts.length } })
    setRenderLog(l => [...l, '📦 ZIP 패키징 시작...'])
    const zip = new JSZip()
    let srt = '', t = 0
    for (let i = 0; i < cuts.length; i++) {
      const c = cuts[i]
      dispatch({ type: 'SET_RENDER', p: { current: i + 1 } })
      const text = stripMeta(c.dialogue || c.narration || ''); const dur = c.duration || 5
      if (text) { srt += `${i+1}\n${secondsToSrt(t)} --> ${secondsToSrt(t+dur)}\n${text}\n\n`; t += dur }
      const info = `씬: ${c.scene || ''}\n액션: ${c.action || ''}\n대사: ${c.dialogue || ''}\n나레이션: ${c.narration || ''}\n이미지 프롬프트: ${c.imagePrompt || ''}`
      zip.file(`cut_${c.no}/info.txt`, info)
      setRenderLog(l => [...l, `  CUT ${c.no} 처리됨`])
      setGPoint(episodeCode, c.no, 'g3', true)
    }
    if (srt) zip.file('subtitles.srt', srt)
    const readme = `여리 Script Studio - 영상 패키지\n생성일: ${new Date().toLocaleString('ko-KR')}\n\n포함 파일:\n- cut_*/info.txt: 각 컷 정보\n- subtitles.srt: SRT 자막 파일\n\n이미지, 음성은 각 탭에서 별도 다운로드하세요.`
    zip.file('README.txt', readme)
    const blob = await zip.generateAsync({ type: 'blob' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'yeori_studio_package.zip'; a.click()
    URL.revokeObjectURL(url)
    setRenderLog(l => [...l, '✅ ZIP 패키지 다운로드 완료!'])
    dispatch({ type: 'SET_RENDER', p: { isRendering: false } })
  }

  const exportFCPXML = () => {
    let t = 0
    const clips = cuts.map(c => {
      const dur = c.duration || 5
      const clip = `    <clip name="CUT ${c.no}" offset="${t}s" duration="${dur}s">\n      <title>${c.scene || 'Scene'}</title>\n    </clip>`
      t += dur; return clip
    }).join('\n')
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n  <library>\n    <event name="여리 Studio">\n      <project name="Ep ${episode?.number ?? ''}">\n        <sequence duration="${t}s">\n          <spine>\n${clips}\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>`
    const blob = new Blob([xml], { type: 'text/xml' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'timeline.fcpxml'; a.click()
    URL.revokeObjectURL(url)
    setRenderLog(l => [...l, '✅ Premiere Pro FCPXML 생성 완료'])
  }

  const loadFromProxy = async (cut, videoDirOverride) => {
    const ep = episode?.number ?? ''
    const loadingForEpNum = ep   // onloadedmetadata가 나중에(비동기) 불릴 때 에피소드가 바뀌었는지 재확인용
    const padded = String(cut.no).padStart(2, '0')
    for (const ext of ['mp4', 'mov', 'webm']) {
      const url = `${epMediaUrl(episode, 'video')}/cut_${padded}.${ext}?t=${Date.now()}`
      try {
        let r = await fetch(url, { method: 'HEAD' })
        // 페이지 로딩 직후엔 다른 요청(파형/필름스트립 등)이 몰려서 로컬 프록시가 간헐적으로
        // 5xx를 뱉는 게 확인됨(2026-09-14) — 존재하는 파일을 놓치지 않도록 한 번만 재시도.
        if (!r.ok && r.status >= 500) {
          await new Promise(res => setTimeout(res, 800))
          r = await fetch(url, { method: 'HEAD' })
        }
        if (r.ok) {
          const name = `cut_${padded}.${ext}`
          const lastModifiedHeader = r.headers.get('Last-Modified')
          const createdAt = lastModifiedHeader ? new Date(lastModifiedHeader).getTime() : Date.now()
          const vid = document.createElement('video')
          vid.preload = 'metadata'
          vid.onloadedmetadata = () => {
            // 메타데이터 로딩 중 다른 에피소드로 전환됐으면(2026-10-10 실측: LF_T01 화면에 R07
            // 컷 영상이 꽂혀있던 신고의 근본 원인) 이 결과는 이미 무의미 — 버린다.
            if (epNumRef.current !== loadingForEpNum) return
            const dur = Math.round(vid.duration * 100) / 100
            const ratio = vid.videoWidth >= vid.videoHeight ? '16:9' : '9:16'
            // 프록시로 불러온 클립은 이미 서버 실파일이라 재업로드 없이 stagedPath를 바로 채움
            // (2026-09-13 — "클립 합성"이 이 경로를 그대로 입력으로 씀).
            const dir = videoDirOverride || vChk?.videoDir
            const stagedPath = dir ? `${dir}\\${name}` : undefined
            const obj = { url, name, duration: dur, trimStart: 0, trimEnd: dur, useFullDuration: true, ratio, stagedPath, keepAudio: defaultKeepAudio(cut), createdAt }
            setVideoClips(p => {
              const existing = p[cut.id] || []
              if (existing.some(c => c && c.url === url)) return p
              return { ...p, [cut.id]: [...existing, obj] }
            })
          }
          vid.src = url
          return
        }
      } catch {}
    }
    alert(`CUT ${cut.no} 영상 파일이 프록시에 없습니다.\n경로: C:\\yeori-studio\\downloads\\video\\ep${ep}\\cut_${padded}.mp4`)
  }

  const loadAllFromProxy = async () => {
    for (const cut of cuts) await loadFromProxy(cut)
  }

  // 스튜디오 탭의 "폴더에서 일괄 가져오기"(이미지, normalizeCutImages)와 동일한 패턴을
  // 영상에도 만들어달라는 요청(2026-09-13) — 05_video/ 폴더에 느슨한 이름으로 던져둔 영상을
  // cut_NN_x.mp4로 일괄 리네임 + 컷별 후보 목록을 스캔해온다. 후보는 이미 서버 파일이라
  // stagedPath가 바로 채워짐(재업로드 불필요, "프록시"와 같은 성격).
  const [videoCandidates, setVideoCandidates] = useState({})   // { [cutNo]: [{name,url,path,slot}] }
  const loadVideoCandidates = useCallback(() => {
    const epNum = state.episode?.number
    if (epNum == null) return
    fetch(`http://localhost:3001/api/scan-cut-videos?epNum=${epNum}`)
      .then(r => r.json())
      .then(d => {
        const byCut = {}
        for (const c of d.clips || []) (byCut[c.cutNo] ??= []).push(c)
        setVideoCandidates(byCut)
        // 폴더에서 찾은 후보는 "+" 버튼을 눌러야만 클립칸에 들어갔는데, 사람이 매번 눌러줘야
        // 하는 건 원래 요청("파일명 인식해서 해당 컷에 업로드")과 다르다(2026-09-14, 사용자
        // 재확인: "그래서 아까 업로드 되도록 요청했던 것"). 이제 스캔되는 즉시 자동으로 클립칸에
        // 채운다 — addCandidateClip 내부에 이미 stagedPath 중복 방지가 있어 계속 자동
        // 호출해도 안전(이미 추가된 건 조용히 무시됨).
        // ⚠️ 컷이 이미 계획된 세그 개수(cut.segments.length)만큼 다 채워져 있으면 더 이상
        // 자동으로 안 채운다 — 안 그러면 05_video에 남아있는 옛날 단독 파일(예: cut_02_a.mp4)이
        // 스캔될 때마다 계속 "세그3"으로 끼어들어서 무한히 다시 나타나는 버그가 있었음
        // (2026-09-17 실측: "컷2는 세그3번 파일이 계속 생성된다").
        const currentClips = state.videoTabState?.videoClips || {}
        for (const c of d.clips || []) {
          const cut = (state.cuts || []).find(x => x.no === c.cutNo)
          if (!cut) continue
          const plannedLen = Array.isArray(cut.segments) ? cut.segments.length : Infinity
          const haveLen = (currentClips[cut.id] || []).filter(Boolean).length
          if (haveLen >= plannedLen) continue
          addCandidateClip(cut.id, cut.no, c, epNum)
        }
      })
      .catch(() => {})
  }, [state.episode?.number, state.cuts?.length])
  useEffect(() => { loadVideoCandidates() }, [loadVideoCandidates])

  const importVideosFromFolder = async () => {
    const epNum = state.episode?.number
    if (epNum == null) return
    try {
      const r = await fetch('http://localhost:3001/api/import-cut-videos', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ep: epNum }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || '가져오기 실패')
      const msg = [
        `📁 영상 파일명 정리: ${d.renamed?.length || 0}개`,
        ...(d.renamed || []).map(x => `  ${x.from} → ${x.to}`),
        ...(d.skipped?.length ? ['', `⚠️ 스킵 ${d.skipped.length}개(파일명에서 컷번호 못 찾음):`, ...d.skipped.map(x => `  ${x.file}`)] : []),
      ].join('\n')
      if ((d.renamed?.length || 0) + (d.skipped?.length || 0) > 0) alert(msg)
      loadVideoCandidates()
    } catch (e) {
      alert('영상 폴더 가져오기 실패: ' + e.message)
    }
  }

  // 스캔된 후보 클립을 그 컷의 videoClips에 추가 — 이미 서버 파일이라 stagedPath를 바로 채움.
  // 2026-11-20 교정(H02 신규 제작 중 R10 컷 영상이 섞여 보이던 신고 — "전에도 이런 증상이
  // 있었다"): cut.id는 에피소드마다 "cut-1", "cut-2"…로 겹치는데(AppContext.jsx 주석 참고),
  // 아래 vid.onloadedmetadata는 비동기(메타데이터 로딩)라 그 사이 사람이 다른 에피소드로
  // 전환하면 setVideoClips가 "그때는 맞았지만 지금은 다른 에피소드가 된" cutId에 그대로
  // 꽂혀, 방금 전환한 에피소드의 같은 번호 컷에 이전 에피소드 영상이 섞여 보인다. 2026-10-10
  // loadFromProxy/loadVChk(위 529~533줄, 1155~1157줄)에 이미 적용했던 epNumRef 가드를 그
  // 형제 함수인 여기엔 빠뜨렸던 게 원인 — 동일하게 적용.
  const addCandidateClip = (cutId, cutNo, candidate, expectedEpNum = state.episode?.number) => {
    const url = `http://localhost:3001${candidate.url}?t=${Date.now()}`
    const cut = (state.cuts || []).find(c => c.id === cutId)
    const vid = document.createElement('video')
    vid.preload = 'metadata'
    vid.onloadedmetadata = () => {
      if (epNumRef.current !== expectedEpNum) return   // 그 사이 다른 에피소드로 전환됨 — 버린다
      const dur = Math.round(vid.duration * 100) / 100
      const ratio = vid.videoWidth >= vid.videoHeight ? '16:9' : '9:16'
      const obj = {
        url, name: candidate.name, duration: dur, trimStart: 0, trimEnd: dur, useFullDuration: true,
        ratio, stagedPath: candidate.path, keepAudio: defaultKeepAudio(cut),
        createdAt: candidate.mtime || Date.now(),
      }
      setVideoClips(p => {
        const existing = p[cutId] || []
        if (existing.some(c => c && c.stagedPath === candidate.path)) return p
        return { ...p, [cutId]: [...existing, obj] }
      })
    }
    vid.src = url
  }

  // ── Flow 제출 (무료 경로 반자동, 2026-09-21) ────────────────────────────────
  // 빈 슬롯의 "⚡ Flow 제출" → 서버가 scripts/flow-submit.js 로 Flow에 시작 프레임·프롬프트를 입력하고 검증 관문을
  // 통과하면 생성·다운로드까지 진행 → 저장된 파일을 그 슬롯에 바로 배정한다. 슬롯 1은 G2 승인 이미지, 슬롯 2 이상은
  // 바로 앞 슬롯 영상의 마지막 프레임이 시작 프레임. 진행 상황은 flowRun[`${cutId}:${idx}`]에 담아 슬롯 줄에 보여준다.
  const [flowRun, setFlowRun] = useState({})
  const flowBusy = Object.values(flowRun).some(r => r?.state === 'running')
  // 2026-10-15: 서브 구글 계정 Flow(start_gen.bat이 포트 9223에 띄움) 추가 — main/sub는
  // 서로 다른 Chrome·크레딧이라 동시에 쓸 수 있다. 기본은 main.
  const [flowProfile, setFlowProfile] = useState('main')
  const [videoTool, setVideoTool] = useState('Flow')
  const FLOW_COST = { 4: 12, 6: 18, 8: 24, 10: 30 } // Omni 1.2 Flash 720p = 초당 3크레딧(2027-01-01 실측 6초 18·8초 24, 360p 는 초당 1)
  const submitToFlow = async (cut, idx, clips) => {
    const epNum = state.episode?.number
    if (epNum == null) return
    const key = `${cut.id}:${idx}`
    const prev = idx > 0 ? clips[idx - 1] : null
    if (idx > 0 && !prev?.stagedPath) { alert(`클립 ${idx}(바로 앞 슬롯)의 서버 저장 파일이 필요합니다 — 먼저 앞 슬롯을 채워주세요.`); return }
    // 목표 길이: 대본 SEG 조합의 해당 슬롯 값, 없으면 컷 길이 그대로(Omni는 4·6·8·10초만 지원해 가장 가까운 상위 값으로 올림).
    // 2026-10-16 버그 수정: 예전엔 세그먼트 없는 컷에서 "cut.duration > 8 ? 10 : 8"로만 판정해
    // 8 이하인 실제 길이(4·5·6·7초)가 전부 8초로 무시된 채 Flow에 제출되고 있었다(성준님 실측 발견).
    const wantSec = Array.isArray(cut.segments) && cut.segments[idx] != null ? Number(cut.segments[idx]) : (Number(cut.duration) || 8)
    const OMNI_SECS = [4, 6, 8, 10]
    const durationSec = OMNI_SECS.includes(wantSec) ? wantSec : (OMNI_SECS.find((x) => x >= wantSec) || 10)
    const costText = FLOW_COST[durationSec] != null ? `예상 ${FLOW_COST[durationSec]}크레딧` : '크레딧은 Flow 화면 표시값으로 확인'
    const accountText = flowProfile === 'sub' ? '서브 계정(포트 9223)' : '메인 계정(포트 9222)'
    if (!window.confirm(`컷 ${cut.no} 클립 ${idx + 1}을(를) Flow에 제출합니다.\n\n· 계정: ${accountText}\n· 모델 Omni 1.2 Flash · ${durationSec}초 · 720p (${costText}, Flow 무료 크레딧 사용)\n· 시작 프레임: ${idx === 0 ? 'G2 승인 이미지' : `클립 ${idx}의 마지막 프레임`} + 서여리 시그니처 클로즈업(얼굴 레퍼런스)\n· 전용 Chrome의 Flow 프로젝트 탭을 자동 조작합니다 — 진행 중에는 그 창의 입력칸·설정을 직접 건드리지 마세요.\n\n진행할까요?`)) return
    setFlowRun(p => ({ ...p, [key]: { state: 'running', msg: '시작 중…' } }))
    try {
      // 2026-10-14: 기본(frames) 모드는 시작 프레임 1장만 넣어서 얼굴 레퍼런스가 없었다
      // (성준님 리포트: "서여리 시그니쳐 클로즈업 이미지는 등록이 안된채 컷 이미지로만 생성").
      // ingredients 모드는 시작 프레임 + characters.json의 서여리 클로즈업을 함께 참조 이미지로
      // 붙여서(flow-submit.js) 얼굴 identity를 더 단단히 고정한다 — 이걸 기본값으로 바꾼다.
      const r = await fetch('http://localhost:3001/api/flow/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ epNum, cutNo: cut.no, clipNo: idx + 1, prevClipPath: prev?.stagedPath || null, durationSec, maxCredits: durationSec * 3, mode: 'ingredients', profile: flowProfile }) })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || '제출 실패')
      setFlowRun(p => ({ ...p, [key]: { state: 'running', msg: '진행 중…', jobId: d.jobId } }))
      for (;;) {
        await new Promise(res => setTimeout(res, 3000))
        const j = await (await fetch(`http://localhost:3001/api/flow/job/${d.jobId}`)).json()
        const last = j.steps?.[j.steps.length - 1]?.msg || '진행 중…'
        const sent = (j.steps || []).some(s => String(s.msg).includes('Flow에 전송했습니다'))
        const credits = j.result?.gate?.credits
        if (j.state === 'done') {
          const res = j.result || {}
          if (res.path) {
            const rel = res.path.slice(res.path.toLowerCase().indexOf('\\downloads\\') + '\\downloads\\'.length).replace(/\\/g, '/')
            const dur = res.duration || durationSec
            const url = `http://localhost:3001/downloads/${rel}?t=${Date.now()}`
            // 2026-10-15: 여기만 ratio를 '16:9'로 하드코딩해 뒀었다 — IG_R(9:16) 에피소드에서
            // Flow로 생성한 클립도 전부 "16:9" 뱃지가 붙는 버그(성준님 리포트: "숏폼 비율인데
            // 컷카드에 16:9 표시", SF_E01 컷1·4·IG_R08 컷4 실측). generateVideoForCut()과 동일하게
            // 실제 파일 치수를 재서 쓴다.
            const probeVideo = document.createElement('video')
            probeVideo.preload = 'metadata'
            probeVideo.src = url
            await new Promise(resolve => { probeVideo.onloadedmetadata = resolve; probeVideo.onerror = resolve })
            const ratio = probeVideo.videoWidth && probeVideo.videoHeight
              ? (probeVideo.videoWidth >= probeVideo.videoHeight ? '16:9' : '9:16')
              : '16:9'
            const obj = { url, name: res.name, duration: dur, trimStart: 0, trimEnd: dur, useFullDuration: true, ratio, stagedPath: res.path, keepAudio: defaultKeepAudio(cut), createdAt: Date.now() }
            setVideoClips(p => { const arr = [...(p[cut.id] || [])]; arr[idx] = obj; return { ...p, [cut.id]: arr } })
          }
          if (credits > 0) dispatch({ type: 'CONSUME_CREDITS', p: { account: 'main', tool: 'flow', amount: credits } })
          setFlowRun(p => ({ ...p, [key]: { state: 'done', msg: `${last}${credits ? ` · Flow 크레딧 ${credits} 차감 반영` : ''}` } }))
          break
        }
        if (j.state === 'cancelled') {
          // 전송 후 취소면 Flow에서는 생성이 계속되고 크레딧도 이미 쓰인 것으로 본다
          if (sent && credits > 0) dispatch({ type: 'CONSUME_CREDITS', p: { account: 'main', tool: 'flow', amount: credits } })
          setFlowRun(p => ({ ...p, [key]: { state: 'failed', msg: j.error || '취소됨' } }))
          break
        }
        if (j.state === 'failed') { setFlowRun(p => ({ ...p, [key]: { state: 'failed', msg: j.error || '실패' } })); break }
        setFlowRun(p => ({ ...p, [key]: { state: 'running', msg: last, jobId: d.jobId } }))
      }
    } catch (e) {
      setFlowRun(p => ({ ...p, [key]: { state: 'failed', msg: e.message } }))
    }
  }
  const cancelFlow = async (key) => {
    const jobId = flowRun[key]?.jobId
    if (!jobId) return
    if (!window.confirm('Flow 작업을 취소할까요?\n\n· 전송 전이면 입력을 정리하고 멈춥니다.\n· 이미 Flow에 전송한 뒤라면 Flow의 생성은 멈출 수 없어서 기다리기만 그만두고, 결과는 Flow 프로젝트에 남습니다(크레딧은 사용된 것으로 처리).')) return
    try { await fetch('http://localhost:3001/api/flow/cancel', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jobId }) }) } catch { /* noop */ }
    setFlowRun(p => ({ ...p, [key]: { ...p[key], msg: '취소 요청됨 — 다음 확인 지점에서 멈춥니다…' } }))
  }

  // 로컬 업로드한 클립을 실제 서버 파일로도 스테이징(2026-09-13) — 예전엔 blob: URL만 만들고
  // 서버엔 아무것도 안 남겨서 "클립 합성"이 실제 출력을 못 만들었다. 클립을 blob URL로 식별해서
  // 스테이징 완료 시 그 클립에만 stagedPath를 채워넣는다(다른 클립 추가/삭제와 섞여도 안전).
  // 2026-11-20 교정(H02 영상 탭에서 R10 업로드 클립이 그대로 꽂혀 있던 실측 —
  // [[project_videotab_h02_r10_cross_episode_leak_2026_11_20]]): 서버 저장(await fetch)이
  // 끝나기 전에 사람이 다른 에피소드로 전환하면, 아래 setVideoClips가 "그때는 맞았지만
  // 지금은 다른 에피소드가 된" cutId에 그대로 stagedPath를 꽂는다(addCandidateClip과 같은
  // 원인 — cut.id가 에피소드끼리 겹침). expectedEpNum을 호출 시점에 고정해 받아 epNumRef와
  // 대조, 그 사이 전환됐으면 조용히 버린다(그 클립은 staging:true 상태로 원래 에피소드에
  // 남고, 사람이 다시 올리면 됨 — 엉뚱한 에피소드에 섞이는 것보다 안전).
  const stageClip = async (cutId, cutNo, idx, file, matchUrl, expectedEpNum = state.episode?.number) => {
    const epNum = expectedEpNum
    if (epNum == null) return
    try {
      const r = await fetch(`http://localhost:3001/api/stage-cut-clip?epNum=${epNum}&cutNo=${cutNo}&idx=${idx}`,
        { method: 'POST', headers: { 'Content-Type': 'video/mp4' }, body: file })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || '스테이징 실패')
      if (epNumRef.current !== expectedEpNum) return   // 그 사이 다른 에피소드로 전환됨 — 버린다
      setVideoClips(p => {
        const arr = [...(p[cutId] || [])]
        // ⚠️ arr에 세그2처럼 빈 슬롯(null)이 섞여있을 수 있음 — 가드 없이 c.url을 읽으면
        // null 원소에서 크래시(2026-09-16 실측: "클립 업로드 순간 화면이 하얗게 죽는다"의
        // 진짜 원인 — handleVideoUpload의 targetIdx 낙관적 갱신 자체가 아니라 이 완료
        // 콜백에서 터졌음).
        const i = arr.findIndex(c => c && c.url === matchUrl)
        if (i >= 0) arr[i] = { ...arr[i], stagedPath: d.path, staging: false }
        return { ...p, [cutId]: arr }
      })
      // 슬롯 지정 없이 올린 클립(cut_NN_clip_new<타임스탬프>.mp4)은 저장이 끝난 뒤 화면 순서 기준의
      // 표준 이름(cut_NN_clip_<번호>.mp4)으로 자동 정리한다 — 업로드 순간엔 번호를 확정할 수 없어(동시
      // 업로드 충돌) 저장 후에 정리하는 방식.
      if (typeof idx === 'string' && idx.startsWith('new')) setTimeout(() => normalizeClipNames({ cutIds: [cutId], quiet: true }), 900)
    } catch (e) {
      if (epNumRef.current !== expectedEpNum) return
      setVideoClips(p => {
        const arr = [...(p[cutId] || [])]
        const i = arr.findIndex(c => c && c.url === matchUrl)
        if (i >= 0) arr[i] = { ...arr[i], staging: false, stageError: e.message }
        return { ...p, [cutId]: arr }
      })
    }
  }

  // targetIdx가 주어지면(세그먼트별 빈 슬롯 업로드 버튼) 배열 끝에 append하지 않고 그 자리에
  // 바로 꽂는다 — 세그1/3만 만들고 세그2는 나중에 채울 때, append 방식으로는 세그3 파일이
  // 세그2 자리로 밀려 들어가버리는 문제가 있었음(2026-09-16, 사용자 지적). 중간이 비면 배열이
  // sparse해지는데, 렌더 쪽은 어차피 clips[idx]로 읽어서 빈 자리는 그대로 "파일 없음"으로 보임.
  const handleVideoUpload = (cutId, files, targetIdx = null) => {
    const cut = (state.cuts || []).find(c => c.id === cutId)
    const expectedEpNum = state.episode?.number   // addCandidateClip/stageClip과 동일한 전환 가드용
    Array.from(files).forEach((f) => {
      const url = URL.createObjectURL(f)
      const vid = document.createElement('video')
      vid.preload = 'metadata'
      vid.onloadedmetadata = () => {
        // 2026-11-20: 메타데이터 로딩 중 다른 에피소드로 전환되면 여기도 같은 레이스 —
        // [[project_videotab_h02_r10_cross_episode_leak_2026_11_20]] 참고.
        if (epNumRef.current !== expectedEpNum) return
        const dur = Math.round(vid.duration * 100) / 100
        const ratio = vid.videoWidth >= vid.videoHeight ? '16:9' : '9:16'
        const obj = { url, name: f.name, duration: dur, trimStart: 0, trimEnd: dur, useFullDuration: true, ratio, staging: true, keepAudio: defaultKeepAudio(cut), createdAt: f.lastModified || Date.now() }
        // ⚠️ setVideoClips는 이제 UPDATE_TAB_FIELD로 리듀서 안에서 나중에 계산되므로(스테일
        // 클로저 버그 수정, 2026-09-16), updater 콜백 안에서 바깥 clipIdx 변수를 대입해도
        // 그 대입은 "언젠가 리듀서가 처리할 때" 일어나지, 바로 아래 stageClip 호출 시점엔
        // 아직 실행 전이라 clipIdx가 항상 초기값(-1)인 채로 넘어가버림 — 실측 확인(2026-09-17,
        // 세그1·세그3이 둘 다 cut_NN_clip_-1.mp4로 스테이징되어 서로 덮어씀). targetIdx가
        // 있는 경우는 애초에 updater 안 거치고 바로 쓰면 되고, append(끝에 추가) 경우는
        // "existing.length"를 동기적으로 알 방법이 없으니 충돌 걱정 없는 고유값(타임스탬프)을 씀.
        // 파일명은 화면에 보이는 ①②③(1부터)과 맞춰서 1부터 세도록 +1 — 배열 인덱스 자체는
        // 여전히 0부터(JS 배열이라 어쩔 수 없음), stage-cut-clip에 보내는 "클립 번호"만 사람이
        // 보는 번호와 일치시킨다(2026-09-20, 사용자 요청 — 파일명 보고 헷갈리지 않게).
        const clipIdx = targetIdx != null ? targetIdx + 1 : `new${Date.now()}`
        setVideoClips(p => {
          const existing = p[cutId] || []
          if (targetIdx != null) {
            const arr = [...existing]
            arr[targetIdx] = obj
            return { ...p, [cutId]: arr }
          }
          return { ...p, [cutId]: [...existing, obj] }
        })
        if (cut) stageClip(cutId, cut.no, clipIdx, f, url, expectedEpNum)
      }
      vid.src = url
    })
  }

  // ── 드래그 배정: 트레이에 추가된 파일을 사람이 컷에 직접 배정 ─────────────
  const addMatchClips = (fileList) => {
    const files = Array.from(fileList || []).filter(f => f.type.startsWith('video/'))
    files.forEach((f) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
      const url = URL.createObjectURL(f)
      setMatchTray(prev => [...prev, { id, file: f, url, duration: null, ratio: '16:9', ready: false, error: null }])
      const vid = document.createElement('video')
      vid.preload = 'metadata'
      vid.onloadedmetadata = () => {
        const dur = Math.round(vid.duration * 100) / 100
        const ratio = vid.videoWidth >= vid.videoHeight ? '16:9' : '9:16'
        setMatchTray(prev => prev.map(x => x.id === id ? { ...x, duration: dur, ratio, ready: true } : x))
      }
      vid.onerror = () => setMatchTray(prev => prev.map(x => x.id === id ? { ...x, error: '메타데이터를 읽지 못했습니다' } : x))
      vid.src = url
    })
  }

  // 배정 즉시 videoClips에 추가하고 stageClip으로 실제 서버 파일도 만든다(로컬 업로드와 동일
  // 경로) — 스테이징 진행/실패는 그 컷 카드의 기존 클립칸 배지(⚠ 서버 미반영 등)로 보인다.
  const assignMatchClip = (item, cut) => {
    if (!item.ready) { alert('아직 이 파일의 정보를 불러오는 중입니다 — 잠시 후 다시 시도해주세요.'); return }
    const obj = {
      url: item.url, name: item.file.name, duration: item.duration, trimStart: 0, trimEnd: item.duration,
      useFullDuration: true, ratio: item.ratio, staging: true, keepAudio: defaultKeepAudio(cut),
      createdAt: item.file.lastModified || Date.now(),
      // 2026-12-04(Phase4 — 실제 진행 경로 표시 준비): Flow/Veo 생성 클립과 구분하는 필드가 전혀
      // 없어서 "이 컷은 실촬영 영상이다"를 지금은 코드로 못 찾는다 — 앞으로의 배정부터는 표시해
      // 둔다(과거에 이미 배정된 클립은 이 필드가 없어 소급 감지는 안 됨, 성준님께 별도 전달).
      source: 'manual-footage',
    }
    // 드래그 배정은 handleVideoUpload의 append 분기와 달리 한 번에 파일 하나씩만 처리되므로
    // (트레이에서 항목 하나를 특정 컷 하나에 떨어뜨리는 단발 동작) 여러 파일이 동시에 같은
    // 인덱스를 계산해 충돌할 race condition이 없다 — 그래서 여기는 existing.length를 그대로
    // 써서 04_making/raw에 cut_NN_clip_<슬롯번호>.mp4로 저장되게 한다(화면 표시 ①②③과
    // 동일하게 1부터 세도록 +1). 예전엔 항상 new<timestamp> 이름으로 저장돼서, 나중에 클립을
    // 재구성/정리할 때 어떤 파일이 몇 번 클립인지 파일명만 보고 알 수 없어 원본이 고아 파일로
    // 남거나 잘못 지워지는 사고가 반복됐다(2026-09-20, 사용자 지적).
    const clipIdx = (videoClips[cut.id]?.length ?? 0) + 1
    setVideoClips(p => {
      const existing = p[cut.id] || []
      return { ...p, [cut.id]: [...existing, obj] }
    })
    stageClip(cut.id, cut.no, clipIdx, item.file, item.url)
    setMatchTray(prev => prev.filter(x => x.id !== item.id))
    setMatchSelectedId(prev => (prev === item.id ? null : prev))
  }

  const removeMatchItem = (item) => {
    URL.revokeObjectURL(item.url)
    setMatchTray(prev => prev.filter(x => x.id !== item.id))
    setMatchSelectedId(prev => (prev === item.id ? null : prev))
  }

  const removeClip = (cutId, idx) => {
    // 2026-11-20 교정(H02/R10 실측 — [[project_videotab_h02_r10_cross_episode_leak_2026_11_20]]):
    // 오염된 클립을 지워 영상이 0개가 됐는데도 G4 승인(✅) 체크가 그대로 남아있던 신고 —
    // G4 승인은 "영상이 있다"는 사실과 별개로 관리되는 플래그라 클립을 지워도 자동으로 안
    // 풀렸다(같은 뿌리: [[project_g4g5_flag_vs_file_integrity_gap]]). 삭제로 슬롯이 완전히
    // 비면, 이미 승인돼 있던 경우에 한해 G4도 같이 취소해 "승인인데 파일 없음" 상태로 조용히
    // 남지 않게 한다 — g4Approved(화면 체크) 와 gpoints.json(실제 게이트) 둘 다.
    const remaining = (videoClipsRef.current[cutId] || []).filter((c, i) => i !== idx && c)
    setVideoClips(p => {
      const arr = [...(p[cutId] || [])]
      arr.splice(idx, 1)
      return { ...p, [cutId]: arr }
    })
    if (!remaining.length && g4Approved[cutId]) {
      setG4Approved(p => ({ ...p, [cutId]: false }))
      const cut = (state.cuts || []).find(c => c.id === cutId)
      if (cut) setGPoint(episodeCode, cut.no, 'g4', false)
    }
  }

  const updateClipTrim = (cutId, idx, patch) => {
    setVideoClips(p => {
      const arr = [...(p[cutId] || [])]
      arr[idx] = { ...arr[idx], ...patch }
      return { ...p, [cutId]: arr }
    })
  }

  const ensureStandardImage = async (cut) => {
    const ep = episode?.number ?? ''
    // 인스타 콘텐츠 에피소드는 G2 승인 이미지가 downloads/flow/ep{N}/이 아니라
    // downloads/insta/{content}/{num}/에 있다(StudioTab.jsx의 스캔 요청과 동일 규칙) —
    // 안 보내면 CUT4처럼 실제 이미지가 있어도 "G2 이미지가 없습니다" 오류가 난다
    // (2026-08-23 실측: /api/scan-images가 ep{N} 폴더만 봐서 IG_R02 CUT4를 못 찾던 버그).
    const instaContent = cuts.map(c => pipelineCodeToInstaContent(c.masterCode?.pl)).find(Boolean)
      || episodeContentTypeToInsta(episode?.contentType)
    const instaNum = instaContent ? (episode?.instaNum?.trim() || '') : ''
    const qs = new URLSearchParams({ ep, instaContent: instaContent || '', instaNum, episodeCode })
    const scanRes = await fetch(`http://localhost:3001/api/scan-images?${qs}`)
    const data = await scanRes.json()
    const match = data.images?.find(img => img.cutNo === cut.no)
    if (!match) throw new Error(`CUT ${cut.no}의 G2 이미지가 없습니다. 스튜디오 탭에서 먼저 이미지를 생성/승인하세요.`)
    const confirmRes = await fetch('http://localhost:3001/api/confirm-image', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      // instaContent/instaNum을 같이 보내면, G2 이미지를 실제로 만든 Flow 프로젝트(project_url.txt)를
      // G4가 보는 표준 위치(downloads/flow/ep{N}/)에도 맞춰준다 — 안 그러면 G4가 레퍼런스
      // 이미지도 없는 무관한 예전 프로젝트로 연결될 수 있다(2026-08-23 실측).
      body: JSON.stringify({ ep, cutNo: cut.no, imageUrl: match.url, instaContent, instaNum }),
    })
    if (!confirmRes.ok) {
      const err = await confirmRes.json().catch(() => ({}))
      throw new Error(err.error || '이미지 표준화 저장 실패')
    }
  }

  const generateVideoForCut = async (cut) => {
    setVideoGenStatus(p => ({ ...p, [cut.id]: 'running' }))
    setVideoGenLog(p => ({ ...p, [cut.id]: '이미지 확인 중…' }))
    try {
      await ensureStandardImage(cut)
      setVideoGenLog(p => ({ ...p, [cut.id]: 'Flow 영상 생성 요청 중…' }))
      const ep = episode?.number ?? ''
      const prompts = {
        episode: ep,
        cuts: [{ no: cut.no, imagePrompt: cut.imagePrompt || '', duration: cut.duration || 8 }],
      }
      const res = await fetch('http://localhost:3001/api/run-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // cut: 이게 없으면 서버가 video-automation.js에 --cut 인자를 아예 안 넘기고,
        // 그 스크립트는 --cut이 없으면 "전부 처리"로 기본 동작한다(2026-12-05, 성준님 실측:
        // 컷1 버튼만 눌러도 컷 전체가 자동 진행됨). prompts.cuts를 이미 이 컷 하나로 좁혀
        // 보내고 있었지만 그건 스크립트가 읽는 필터가 아니었음 — --cut=N을 명시해야 실제로
        // 이 컷 하나만 처리된다.
        body: JSON.stringify({ ep, cut: cut.no, ratio: aspectRatio, prompts }),
      })
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const parts = buf.split('\n\n')
        buf = parts.pop()
        for (const part of parts) {
          const line = part.split('\n').find(l => l.startsWith('data: '))
          if (!line) continue
          try {
            const ev = JSON.parse(line.slice(6))
            if (ev.type === 'progress' || ev.type === 'saved') {
              setVideoGenLog(p => ({ ...p, [cut.id]: ev.message || `진행 중… (${ev.current ?? ''}/${ev.total ?? ''})` }))
            } else if (ev.type === 'cut_video' && ev.cutNo === cut.no) {
              const url = `http://localhost:3001${ev.url}?t=${Date.now()}`
              const tempVideo = document.createElement('video')
              tempVideo.preload = 'metadata'
              tempVideo.src = url
              await new Promise(resolve => {
                tempVideo.onloadedmetadata = resolve
                tempVideo.onerror = resolve
              })
              const dur = isFinite(tempVideo.duration) ? Math.round(tempVideo.duration * 100) / 100 : (cut.duration || 8)
              const ratio = tempVideo.videoWidth && tempVideo.videoHeight
                ? (tempVideo.videoWidth >= tempVideo.videoHeight ? '16:9' : '9:16')
                : undefined
              let newClipsForCut = []
              setVideoClips(p => {
                const existing = Array.isArray(p[cut.id]) ? p[cut.id] : []
                // AI 생성은 매번 05_video/cut_NN.mp4(활성 슬롯) 전체를 새 테이크로 교체하는
                // 것이라(2026-12-05, video-automation.js 쪽 변경), 재생성할 때마다 계속
                // 쌓아두면 "🎞 클립 합성"이 서로 다른 테이크를 한 컷 안에서 이어붙이는 사고로
                // 번진다 — 이전 AI 생성 항목은 빼고 이번 결과 하나로 교체한다. 로컬
                // 업로드/세그먼트 클립(aiGenerated 없음)은 그대로 둔다.
                const withoutPrevAi = existing.filter(c => !c?.aiGenerated)
                newClipsForCut = [...withoutPrevAi, {
                  url, aiGenerated: true,
                  name: `AI 생성 (cut_${String(cut.no).padStart(2, '0')}.mp4)`,
                  duration: dur, trimStart: 0, trimEnd: dur, useFullDuration: true, ratio, createdAt: Date.now(),
                }]
                return { ...p, [cut.id]: newClipsForCut }
              })
              setVideoGenStatus(p => ({ ...p, [cut.id]: 'done' }))
              setVideoGenLog(p => ({ ...p, [cut.id]: '✅ 생성 완료 — 자막·나레이션 미리듣기 준비 중…' }))
              // 2026-12-05(성준님 요청: "업로드까지 되고 자막과 음성을 미리 확인하도록 세팅까지
              // 완료") — 05_video/cut_NN.mp4가 이제 매 생성마다 실제로 갱신되므로(위 테이크
              // 교체), 생성 직후 나레이션+자막 미리듣기를 바로 만들어 "🔊 미리듣기" 버튼을
              // 누르기 전에 이미 준비돼 있게 한다. 사람이 누르는 "🔊 미리듣기 생성" 버튼과
              // 완전히 같은 호출(runFfmpegForCut)이라 별도 경로가 아니다.
              try {
                const segsForPreview = computeCaptionSegments(cut, newClipsForCut, subtitles, isReel)
                await runFfmpegForCut(cut, false, segsForPreview)
              } catch (e) {
                setVideoGenLog(p => ({ ...p, [cut.id]: `✅ 생성 완료 (미리듣기 자동생성 실패: ${e.message})` }))
              }
            } else if (ev.type === 'cut_error' && ev.cutNo === cut.no) {
              setVideoGenStatus(p => ({ ...p, [cut.id]: 'error' }))
              setVideoGenLog(p => ({ ...p, [cut.id]: '❌ 생성 실패' }))
            } else if (ev.type === 'complete') {
              // cut_video/cut_error 이벤트로 이 컷의 상태가 이미 정해졌으면 그대로 둔다.
              // 문제는 success:true인데도 이 컷에 대한 cut_video가 한 번도 안 온 경우
              // (예: video-automation.js가 "이미 완료됨"으로 보고 아무것도 안 하고 끝난
              // 경우) — 이때 상태를 안 풀어주면 "생성 중…"에 영구히 멈춰서 버튼을 다시
              // 누를 수도 없게 된다(2026-08-23 실측으로 발견).
              setVideoGenStatus(p => {
                if (p[cut.id] !== 'running') return p
                return { ...p, [cut.id]: ev.success ? undefined : 'error' }
              })
              if (ev.success) {
                setVideoGenLog(p => ({ ...p, [cut.id]: '⚠️ 완료 신호는 왔지만 이 컷의 새 영상은 확인 안 됨 — 스캔 다시 불러오거나 재시도해주세요' }))
              }
            } else if (ev.type === 'error') {
              setVideoGenStatus(p => ({ ...p, [cut.id]: 'error' }))
              setVideoGenLog(p => ({ ...p, [cut.id]: `❌ ${ev.message}` }))
            }
          } catch {}
        }
      }
    } catch (err) {
      setVideoGenStatus(p => ({ ...p, [cut.id]: 'error' }))
      setVideoGenLog(p => ({ ...p, [cut.id]: `❌ ${err.message}` }))
    }
  }

  // 편집메타 탭에서 고른 효과음(cut.sfxFile, downloads/ 기준 상대경로)을 이 탭이
  // 항상 써온 절대경로 관례(C:\yeori-studio\downloads\...)로 변환.
  const sfxAbsolutePath = (cut) => cut?.sfxFile ? `C:\\yeori-studio\\downloads\\${cut.sfxFile.replace(/\//g, '\\')}` : undefined

  // 나레이션 시작시간 기본값 — cut.narrationStart(사람이 직접 입력)가 없으면 0으로
  // 고정돼 있었음(2026-11-06, 성준님 제보: SF_E01 컷4 — 자막은 captionSegTiming으로
  // 3~7초로 맞췄는데 나레이션 오디오는 항상 0초부터 재생되게 보내서 자막·나레이션이
  // 어긋남). 11/5에 고친 건 메이킹 탭(GRAPHIC/BROLL/CAPCUT 수동 합성 패널)의
  // subtitleCfg 시드뿐이었고, 이 영상 탭의 나레이션 오디오 믹스 시작시간은 전혀
  // 별개 필드(narrationStart)라 그때 안 고쳐졌다. 자막 구간(captionSegTiming) 첫
  // 시작값을 기본 시드로 써서 두 타이밍이 기본적으로 맞게 — narrationStart를 직접
  // 입력해두면 그 값이 항상 우선(사람이 일부러 어긋나게 할 수도 있으니 덮어쓰지 않음).
  const defaultNarrationStart = (cut) => {
    if (typeof cut?.narrationStart === 'number') return cut.narrationStart
    const seg = Array.isArray(cut?.captionSegTiming) ? cut.captionSegTiming[0] : null
    return seg ? seg[0] : 0
  }

  // segments — 이 컷의 자막 구간(computeCaptionSegments 결과, 호출부가 cuts.map 안에서
  // 이미 계산해둔 cutSegs를 그대로 넘김). 자막 OFF면 호출부가 undefined로 보냄 — 그땐
  // 기존과 완전히 동일하게(번인 없이) 동작한다(2026-11-03, 성준님 요청: "영상 탭 설정을
  // 실제 번인 영상으로").
  // 2026-11-18 수정(성준님 제보 — "영상탭 컷 단독 미리듣기가 나레이션+자막 같이 확인하는
  // 역할 아닌가?"): 이 미리듣기가 릴스는 무조건 자막을 안 구웠다(burnSubtitle에 !isReel).
  // 그런데 reelFinalize.js(진짜 최종 조립)를 보면 자막 렌더 엔진은 포맷이 아니라
  // reelStyle.captionStyle로 갈린다 — 'handwriting'이 아니면(기본값) 릴스도 SF/LF와 똑같이
  // drawtext를 쓴다. R10도 handwriting 설정을 켠 적이 없어 기본(drawtext)이므로, 이 미리듣기가
  // 릴스를 통째로 빼놓을 이유가 없었다 — 포맷이 아니라 실제로 쓰일 엔진 기준으로 바꾼다.
  // (손글씨 엔진(handwriting_overlay.py)은 이 미리듣기 경로에 아직 안 연결돼 있어 그 설정을
  // 쓰는 에피소드는 여전히 음성만 — 별개 후속 작업 범위.)
  const runFfmpegForCut = async (cut, retried = false, segments) => {
    setFfmpegStatus(p => ({ ...p, [cut.id]: 'running' }))
    setFfmpegLog(p => ({ ...p, [cut.id]: '미리듣기 생성 시작…' }))
    try {
      const ep = episode?.number ?? ''
      const burnSubtitle = reelStyle.captionStyle !== 'handwriting' && subtitleEnabled && Array.isArray(segments) && segments.some(s => String(s.text || '').trim())
      const res = await fetch('http://localhost:3001/api/run-ffmpeg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ep, cutNo: cut.no, duration: cut.duration || 8,
          sfxFile: sfxAbsolutePath(cut), sfxStart: cut.sfxStart, sfxVolume: cut.sfxVolume,
          // 대본 탭 효과음 선택은 "효과음:" 글에 파일 이름으로만 남는다 → 서버가 이름으로 찾음(9/29)
          sfxName: (String(cut.masterCode?.audio?.sfx || '').match(/([\w.-]+\.(?:wav|mp3))/i) || [])[1],
          audioStart: defaultNarrationStart(cut), narrationVolume: cut.narrationVolume,
          bgVolume: cut.narrBgVolume,
          // 자막 번인(SF/LF 전용) — 영상 탭 "자막 디자인 설정"(글씨체·크기·색·배경·위치)과
          // 이 컷의 실제 자막 구간을 그대로 넘긴다. 미리보기(drawPreview 캔버스)와 똑같은
          // 값·똑같은 구간 계산(computeCaptionSegments)이라 "미리보기랑 실제 결과가 다르다"는
          // 일이 안 생긴다.
          ...(burnSubtitle ? {
            subtitle: {
              segments: segments.filter(s => String(s.text || '').trim()).map(s => ({ text: s.text, start: s.start, end: s.end })),
              font, fontSize, color, bgStyle, boxColor, position: subtitlePosition,
            },
          } : {}),
        }),
      })
      // 서버가 이벤트스트림 대신 일반 에러(예: 시작 영상이 아직 없어 404)를 돌려주면
      // 아래 stream 파싱 루프가 그걸 못 읽고 "처리중"에 멈춰있던 문제(2026-09-18, 사용자
      // 실측: 컷17 — 05_video/cut_17.mp4가 아직 없는 상태로 눌러서 서버가 404를 줬는데
      // 화면은 계속 처리중으로만 표시). 스트림이 아닌 응답은 여기서 바로 에러 처리.
      if (!res.ok) {
        let msg = `HTTP ${res.status}`
        try { msg = (await res.json())?.error || msg } catch {}
        // 컷 영상(05_video/cut_NN.mp4)이 아직 없으면 = 클립 합성을 안 한 상태 → 먼저 클립 합성 후 한 번만 다시 시도(9/29 R06 컷1)
        if (res.status === 404 && /영상 파일 없음/.test(msg) && !retried && (videoClips[cut.id] || []).length) {
          setFfmpegLog(p => ({ ...p, [cut.id]: '컷 영상이 아직 없어 먼저 클립 합성 중…' }))
          await renderCutClips(cut)
          return runFfmpegForCut(cut, true, segments)
        }
        if (res.status === 404 && /영상 파일 없음/.test(msg)) msg = '컷 영상이 아직 없어요 — 먼저 "🎞 클립 합성"을 눌러 주세요'
        setFfmpegStatus(p => ({ ...p, [cut.id]: 'error' }))
        setFfmpegLog(p => ({ ...p, [cut.id]: `❌ ${msg}` }))
        return
      }
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const parts = buf.split('\n\n')
        buf = parts.pop()
        for (const part of parts) {
          const line = part.split('\n').find(l => l.startsWith('data: '))
          if (!line) continue
          try {
            const ev = JSON.parse(line.slice(6))
            if (ev.type === 'progress') {
              setFfmpegLog(p => ({ ...p, [cut.id]: ev.message }))
            } else if (ev.type === 'complete') {
              if (ev.success) {
                setFfmpegStatus(p => ({ ...p, [cut.id]: 'done' }))
                setFfmpegLog(p => ({ ...p, [cut.id]: `✅ 미리듣기 생성 완료 — 아래 "🔊 미리듣기"에서 재생하세요(05_video 원본은 그대로)` }))
                const url = `http://localhost:3001${ev.url}?t=${Date.now()}`
                // 2026-11-11 구조 수정 — 이 버튼은 "미리듣기 생성" 전용이다.
                // 전엔 여기서 (1) 이 컷의 videoClips를 방금 만든 나레이션 합성본 하나로 통째로
                // 교체하고 (2) setTimeout으로 renderCutClips를 자동 호출해 05_video/cut_NN.mp4
                // (Flow/Veo 원본 자리)를 그 합성본으로 덮어썼다(2026-10-09 "바로 입혀짐" 설계).
                // 그 결과 같은 컷을 설정만 바꿔 다시 누르면 "이미 나레이션이 섞인 파일" 위에 또
                // 섞여 오디오 2중·자막 2중·오디오 스트림 소실 사고가 반복됐다.
                // 이제 05_video/cut_NN.mp4는 영원히 원본 그대로 두고, 자막 번인 + 나레이션
                // 믹스는 메이킹 탭 최종 조립(reelFinalize.js) 시점에만 일어난다. 여기서는 서버가
                // 06_publishing에 만든 두 파일(cut_NN_final.mp4 = 나레이션·효과음만,
                // cut_NN_preview.mp4 = 거기에 자막까지)의 재생 URL만 기억한다 — videoClips도
                // renderCutClips도 호출하지 않는다(릴스·SF/LF 공통).
                setNarrationPreviewUrl(p => ({ ...p, [cut.id]: url }))
                // 자막 없이 다시 만든 경우(previewUrl 없음) 예전 자막 미리보기가 화면에 남아
                // "방금 만든 것"처럼 보이지 않게 비운다.
                setSubtitlePreviewUrl(p => ({ ...p, [cut.id]: ev.previewUrl ? `http://localhost:3001${ev.previewUrl}?t=${Date.now()}` : undefined }))
              } else {
                setFfmpegStatus(p => ({ ...p, [cut.id]: 'error' }))
                setFfmpegLog(p => ({ ...p, [cut.id]: `❌ ${ev.message}` }))
              }
            } else if (ev.type === 'error') {
              setFfmpegStatus(p => ({ ...p, [cut.id]: 'error' }))
              setFfmpegLog(p => ({ ...p, [cut.id]: `❌ ${ev.message}` }))
            }
          } catch {}
        }
      }
    } catch (err) {
      setFfmpegStatus(p => ({ ...p, [cut.id]: 'error' }))
      setFfmpegLog(p => ({ ...p, [cut.id]: `❌ ${err.message}` }))
    }
  }

  // 컷별 카드의 클립(videoClips)을 실제로 이어붙여 서버의 진짜 cut_NN.mp4를 만든다
  // (2026-09-13 — 로컬 클립 편집이 지금까지 미리보기용 blob: URL일 뿐이라 실제 출력에
  // 반영이 안 됐던 문제의 해결책). order 순서(배열 순서) 그대로 보냄, stagedPath 없는
  // 클립(아직 스테이징 중)이 있으면 막는다.
  // 2026-11-09 (SF_E01 성준님 제보 — "탭에서 확인된 파일 상태 그대로 05_video에 업데이트가
  // 안 된다"): 이 함수는 원래 `videoClips[cut.id]`(렌더 당시 클로저 변수)를 그대로 읽었다.
  // runFfmpegForCut이 나레이션 클립을 만든 뒤 `setTimeout(() => renderCutClips(...), 150)`로
  // 자동 호출할 때, 그 setTimeout 콜백은 호출 당시(=나레이션 생성 이전) 렌더의 클로저를 그대로
  // 들고 있어 몇 ms를 기다려도 "방금 setVideoClips한 새 값"을 보지 못하고 그 이전 클립 목록을
  // 읽는 경우가 있었다(실측: SF_E02 CUT7 — 나레이션은 06_publishing에 정상 생성됐는데
  // 05_video/cut_07.mp4엔 반영이 안 돼 무음이었음, 재클릭으로만 우회됨). clipsOverride를
  // 받으면 그걸 최우선으로 쓰고(호출부가 "이 클립을 쓰라"고 명시한 경우, 타이밍 의존 전혀 없음),
  // 없으면 항상 최신인 videoClipsRef(다른 비동기 콜백들도 쓰는 패턴, 위 745번째 줄 참고)를 쓴다 —
  // 둘 다 렌더 당시 state 클로저보다 신뢰할 수 있다.
  // 2026-11-11: 위 자동 호출(runFfmpegForCut → setTimeout(renderCutClips))은 제거됐다 — 이
  // 함수는 이제 "🎬 클립 합성" 버튼과, 컷 영상이 아예 없을 때의 최초 생성(runFfmpegForCut의
  // 404 재시도)에서만 불린다. 나레이션·자막 결과가 05_video로 들어오는 경로는 더 이상 없다.
  const renderCutClips = async (cut, forceCaptionBurned, clipsOverride) => {
    const clips = clipsOverride || videoClipsRef.current[cut.id] || []
    if (!clips.length) return
    // ⚠️ clips 배열에 구멍이 있을 수 있음(세그1/3만 채우고 세그2는 비워둔 경우, 2026-09-16
    // 세그별 슬롯 지정 업로드 도입) — some/map은 구멍을 그냥 건너뛰어서 이 체크 없이는 세그2가
    // 통째로 빠진 채(1+3만 이어붙여서) 조용히 렌더되어버린다. 렌더 전에 반드시 빈 슬롯부터 막는다.
    const plannedSegs = Array.isArray(cut.segments) ? cut.segments : []
    const slotCount = Math.max(clips.length, plannedSegs.length)
    const missingIdx = []
    for (let i = 0; i < slotCount; i++) { if (!clips[i]) missingIdx.push(i + 1) }
    if (missingIdx.length) {
      setComposeLog(p => ({ ...p, [cut.id]: `⚠️ 세그먼트 ${missingIdx.join(', ')}번이 비어있습니다 — 먼저 채워주세요` }))
      return
    }
    const notReady = clips.some(c => !c.stagedPath)
    if (notReady) {
      setComposeLog(p => ({ ...p, [cut.id]: '⚠️ 아직 서버로 올라가는 중인 클립이 있습니다 — 잠시 후 다시 시도해주세요' }))
      return
    }
    setComposeStatus(p => ({ ...p, [cut.id]: 'running' }))
    setComposeLog(p => ({ ...p, [cut.id]: '클립 합성 중…' }))
    try {
      const epNum = state.episode?.number
      // pipSegments(1-인덱스 세그번호 → {target,layout,scale}) 지정된 세그가 있으면, 이어붙이기
      // 전에 먼저 그 세그만 배경 컷 위에 PIP로 합성해서 결과 파일로 바꿔치기한다
      // ([[project_script_prompt_qc_guards]] "PIP" 설계를 실제로 구현, 2026-09-17).
      const pipSegs = cut.pipSegments || {}
      // targetSegIdx로 배경 소스로만 쓰이는 세그(예: 세그1=화면녹화)는 최종 이어붙이기에서
      // 제외 — 안 그러면 [배경 단독][배경+리액션 PIP]가 순서대로 붙어서 배경이 두 번 나온다
      // (2026-09-17, CUT3처럼 클립1/2 업로드하는 구조로 바꾸면서 새로 생긴 위험).
      const pipBgSegIndices = new Set(
        Object.values(pipSegs).filter(spec => spec.targetSegIdx != null).map(spec => Number(spec.targetSegIdx))
      )
      // 2026-10-10 — 이 컷 "자신"이 다른 컷의 PIP 소스로 지정돼 있으면(pipSourceCutNo===이 컷
      // 번호), 그 클립은 이 컷 본편에서는 빼야 한다(LF_T01 실측: 컷3/5/7이 자기 3클립을 전부
      // 그대로 이어붙이면서, 컷4/6/8에 PIP로 재사용되는 같은 리액션이 또 한 번 나와 중복됐었다
      // — 성준님 확인: "실제 합성은 클립1,2만 되도록 진행했던 것 같다"는 원래 의도였는데,
      // pipBgSegIndices는 "컷 자신의 pipSegments"만 보고 "다른 컷이 나를 소스로 쓰는 경우"는
      // 전혀 안 거르고 있었음). state.cuts 전체를 훑어 이 컷(cut.no)을 pipSourceCutNo로 쓰는
      // 다른 컷의 pipSourceClipIdx를 찾아 같이 제외한다.
      for (const other of (state.cuts || [])) {
        if (other.id === cut.id) continue
        for (const spec of Object.values(other.pipSegments || {})) {
          if (Number(spec.pipSourceCutNo) === Number(cut.no) && spec.pipSourceClipIdx != null) {
            pipBgSegIndices.add(Number(spec.pipSourceClipIdx))
          }
        }
      }
      const clipsForRender = clips
        .map((c, i) => ({ i, c }))
        .filter(({ i }) => !pipBgSegIndices.has(i))
        .map(({ c }) => ({
          file: c.stagedPath, trimStart: c.trimStart, trimEnd: c.trimEnd,
          useFullDuration: c.useFullDuration, keepAudio: c.keepAudio,
        }))
      // 위에서 배경 세그를 걸러냈으니, 이후 pip 루프의 idx(원본 clips 인덱스)를
      // clipsForRender 인덱스로 재매핑해야 한다.
      const origToRenderIdx = {}
      { let r = 0; clips.forEach((c, i) => { if (!pipBgSegIndices.has(i)) { origToRenderIdx[i] = r; r++ } }) }
      for (const [segNoStr, spec] of Object.entries(pipSegs)) {
        const idx = Number(segNoStr) - 1
        if (idx < 0 || idx >= clips.length || origToRenderIdx[idx] == null) continue
        // 2026-09-18 재설계 — 리액션은 이제 컷3/5/7(발화 컷) 쪽 클립을 그대로 재사용한다
        // (pipSourceCutNo+pipSourceClipIdx). targetSegIdx(같은 컷 내 세그)·targetCutNo(예전
        // 자기참조 방식)는 이 컷에 남은 레거시 데이터가 있을 때만 폴백으로 지원.
        const usingPipSource = spec.pipSourceCutNo != null && spec.pipSourceClipIdx != null
        const bgLabel = usingPipSource ? `CUT${spec.pipSourceCutNo} 클립${Number(spec.pipSourceClipIdx) + 1}`
          : spec.targetSegIdx != null ? `세그${Number(spec.targetSegIdx) + 1}` : `CUT${spec.target}`
        setComposeLog(p => ({ ...p, [cut.id]: `세그${segNoStr} PIP 합성 중 (${bgLabel} 재사용)…` }))
        const pr = await fetch('http://localhost:3001/api/render-pip-composite', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            epNum, cutNo: cut.no, segIdx: idx,
            pipSourceCutNo: spec.pipSourceCutNo, pipSourceClipIdx: spec.pipSourceClipIdx,
            targetSegIdx: usingPipSource ? undefined : spec.targetSegIdx,
            targetCutNo: (usingPipSource || spec.targetSegIdx != null) ? undefined : spec.target,
            layout: spec.layout, scale: spec.scale, bgVolume: spec.bgVolume,
            // 지정 안 하면 서버가 "배경 길이 - PIP 길이"로 자동 계산(=PIP가 배경 끝과 동시에
            // 끝남). 사용자가 다른 타이밍을 원하면 pipSegments[idx].pipDelay(초)로 수동 지정.
            delay: typeof spec.pipDelay === 'number' ? spec.pipDelay : undefined,
          }),
        })
        const pd = await pr.json()
        if (!pr.ok) throw new Error(`세그${segNoStr} PIP 합성 실패: ${pd.error || pr.status}`)
        // 합성 결과는 이미 PIP 클립 길이로 -t 트림돼 있으므로 그대로 전체 사용.
        clipsForRender[origToRenderIdx[idx]] = { file: pd.outputPath, useFullDuration: true, keepAudio: true }
      }
      setComposeLog(p => ({ ...p, [cut.id]: '클립 이어붙이는 중…' }))
      const r = await fetch('http://localhost:3001/api/render-cut-clips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum, cutNo: cut.no, clips: clipsForRender }),
      })
      const d = await r.json()
      if (!r.ok) throw new Error(d.error || '합성 실패')
      setComposeStatus(p => ({ ...p, [cut.id]: 'done' }))
      setComposeLog(p => ({ ...p, [cut.id]: `✅ 합성 완료 (${d.sizeKB}KB, ${d.duration?.toFixed(1)}s)` }))
      setFinalPreviewTs(p => ({ ...p, [cut.id]: Date.now() }))
      // 2026-11-13 — 합성 성공 직후, 서버가 이번에 합성에 쓴 세그먼트 원본을 raw/_composed/로
      // 이름을 바꿔 옮긴다(proxy.js render-cut-clips, Flow 원본 보존용 — 09-25 IG_R05 사고
      // 이후 삭제 대신 이동으로 바뀜). 화면의 "편집용 클립" 미리보기는 옮겨지기 전 주소를 그대로
      // 들고 있어서 합성 직후 100% 깨진다(재시도로 못 고치는 구조적 문제). 방금 만든 "최종
      // 결과"로 바로 전환해, 사라진 편집용 클립이 아니라 실제 합성본(나레이션 포함)이 보이게 한다.
      setBigPreviewMode(p => ({ ...p, [cut.id]: 'final' }))
      // 2026-11-06 추가(성준님 제보 — 컷4 자막 2중, 재검증에도 여전히 재현): runFfmpegForCut의
      // narratedClip.hasBurnedSubtitle 플래그는 "방금 만든 클립 객체"에만 붙어있어서, 이
      // 클립 합성(05_video/cut_NN.mp4를 실제로 덮어쓰는 단계, "바로 입혀짐"을 위해 burnSubtitle
      // 직후 자동 호출됨)을 거치고 나면 — 혹은 새로고침으로 videoClips가 파일 스캔으로 다시
      // 구성되면 — 플래그가 사라져 가드가 무력화됐다(방금 구운 캡션이 base 파일에 영구히
      // 박힌 뒤에도 캔버스가 계속 또 그림). 클립이 아니라 컷 자체(studio-state에 영속)에
      // "이 컷의 05_video/cut_NN.mp4엔 이미 자막이 구워져 있다"를 남겨 새로고침·재스캔을
      // 버텨내게 한다 — 합성 입력 중 하나라도 번인된 클립이면 true, 전부 생클립이면 false로
      // 갱신(나중에 새 원본을 올려 다시 합성하면 자동으로 false로 바로잡힘).
      dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { captionBurnedIntoBase: typeof forceCaptionBurned === 'boolean' ? forceCaptionBurned : clips.some(c => c.hasBurnedSubtitle) } })
      // 배경 세그(pipBgSegIndices)의 실제 파일은 방금 render-cut-clips 결과로 디스크에서
      // 덮어써졌는데, 그 세그의 클립 url은 예전 캐시버스팅(?t=...) 그대로라 브라우저가 계속
      // 옛 프레임(PIP 합성 전 화면)을 보여주는 문제가 있었음(2026-09-17, 사용자 지적: "PIP
      // 화면에 같은 화면이 들어간다" — 서버 파일 자체는 ffprobe로 확인해보니 정상 합성돼
      // 있었고, 브라우저 미리보기만 캐시된 옛 파일을 보여주고 있었음). 그 세그들의 url을
      // 새 타임스탬프로 강제 갱신해 즉시 재요청되게 한다.
      if (pipBgSegIndices.size > 0) {
        setVideoClips(p => {
          const arr = [...(p[cut.id] || [])]
          for (const idx of pipBgSegIndices) {
            const c = arr[idx]
            if (!c) continue
            const fresh = resolveClipSrc({ ...c, url: '' })
            if (!fresh) continue
            arr[idx] = { ...c, url: `${fresh}${fresh.includes('?') ? '&' : '?'}t=${Date.now()}` }
          }
          return { ...p, [cut.id]: arr }
        })
      }
      loadVChk()
    } catch (e) {
      setComposeStatus(p => ({ ...p, [cut.id]: 'error' }))
      setComposeLog(p => ({ ...p, [cut.id]: `❌ ${e.message}` }))
    }
  }

  const runFfmpegBatchAll = async () => {
    if (cuts.length === 0 || batchFfmpegStatus === 'running') return
    const ep = episode?.number ?? ''
    setBatchFfmpegStatus('running')
    setBatchFfmpegProgress({ current: 0, total: cuts.length })
    setBatchFfmpegLog('일괄 합성 시작…')
    cuts.forEach(c => {
      setFfmpegStatus(p => ({ ...p, [c.id]: 'running' }))
      setFfmpegLog(p => ({ ...p, [c.id]: '일괄 합성 대기 중…' }))
    })

    const meta = cuts.map(c => ({
      cutNo: c.no,
      label: `CUT ${String(c.no).padStart(2, '0')}`,
      duration: c.duration || 8,
      sfxOnly: c.sfxOnly || false,
      sfxFile: sfxAbsolutePath(c),
      sfxStart: c.sfxStart,
    }))

    try {
      const res = await fetch('http://localhost:3001/api/ffmpeg', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: ep, meta }),
      })
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const parts = buf.split('\n\n')
        buf = parts.pop()
        for (const part of parts) {
          const line = part.split('\n').find(l => l.startsWith('data: '))
          if (!line) continue
          try {
            const ev = JSON.parse(line.slice(6))
            if (ev.type === 'progress') {
              setBatchFfmpegProgress({ current: ev.current, total: ev.total })
              setBatchFfmpegLog(`(${ev.current}/${ev.total}) ${ev.label} 합성 중…`)
            } else if (ev.type === 'cut_done') {
              const cut = cuts.find(c => String(c.no).padStart(2, '0') === ev.cutNo)
              if (cut) {
                const padded = String(cut.no).padStart(2, '0')
                const url = `${epMediaUrl(episode, 'video')}/output_final/C${padded}_final.mp4?t=${Date.now()}`
                setFfmpegStatus(p => ({ ...p, [cut.id]: 'done' }))
                setFfmpegLog(p => ({ ...p, [cut.id]: '✅ 일괄 합성 완료' }))
                setVideoClips(p => ({
                  ...p,
                  [cut.id]: [...(p[cut.id] || []), {
                    url, name: `FFmpeg 일괄 합성 (C${padded}_final.mp4)`,
                    duration: cut.duration || 8, trimStart: 0, trimEnd: cut.duration || 8, useFullDuration: true,
                  }],
                }))
              }
            } else if (ev.type === 'cut_error') {
              const cut = cuts.find(c => String(c.no).padStart(2, '0') === ev.cutNo)
              if (cut) {
                setFfmpegStatus(p => ({ ...p, [cut.id]: 'error' }))
                setFfmpegLog(p => ({ ...p, [cut.id]: '❌ 일괄 합성 실패' }))
              }
            } else if (ev.type === 'done') {
              const errCount = (ev.results || []).filter(r => r.status === 'error').length
              setBatchFfmpegStatus(errCount > 0 ? 'error' : 'done')
              setBatchFfmpegLog(errCount > 0 ? `⚠️ 완료 (${errCount}개 실패)` : `✅ 전체 ${ev.results?.length ?? cuts.length}개 합성 완료`)
            } else if (ev.type === 'error') {
              setBatchFfmpegStatus('error')
              setBatchFfmpegLog(`❌ ${ev.message}`)
            }
          } catch {}
        }
      }
    } catch (err) {
      setBatchFfmpegStatus('error')
      setBatchFfmpegLog(`❌ ${err.message}`)
    }
  }

  return (
    <div className={s.page}>
      <TabToolbar
        toolLabel="영상 생성 도구"
        tools={VIDEO_TOOLS}
        activeTool={videoTool}
        onToolChange={t => { setVideoTool(t); if (t !== 'Flow') alert(`${t} 연동은 아직 준비 중입니다 — 지금은 Flow로 생성됩니다.`) }}
        right={
          <select value={flowProfile} onChange={e => setFlowProfile(e.target.value)}
            title="Flow 계정 선택 — '⚡ 영상 생성' 버튼에 적용(전체 AI 생성은 항상 메인 계정)"
            style={{ fontSize: 11, background: 'var(--bg-input)', color: 'var(--text)', border: '1px solid var(--border)', borderRadius: 4, padding: '4px 6px' }}>
            <option value="main">Flow: 메인 계정</option>
            <option value="sub">Flow: 서브 계정</option>
          </select>
        }
        actions={[
          {
            key: 'open-folder', label: '📁 폴더 열기', title: '이 에피소드 폴더를 탐색기로 열기(업로드 현황 확인)',
            onClick: () => fetch('http://localhost:3001/api/open-folder', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ epNum: state.episode?.number }),
            }).catch(() => {}),
            disabled: !state.episode?.number,
          },
          { key: 'srt', label: '📄 SRT', onClick: exportSRT },
          { key: 'load-all', label: '🔄 불러오기', onClick: loadAllFromProxy },
          { key: 'import-videos', label: '📁 폴더에서 일괄 가져오기', onClick: importVideosFromFolder },
          { key: 'rename-clips', label: '🏷 클립 파일명 정리', onClick: () => normalizeClipNames() },
          {
            key: 'match-videos', variant: 'purple',
            label: matchOpen ? '🎯 드래그 배정 닫기' : '🎯 드래그 배정',
            onClick: () => setMatchOpen(o => !o),
          },
          {
            key: 'ai-all',
            disabled: cuts.some(c => videoGenStatus[c.id] === 'running'),
            label: cuts.some(c => videoGenStatus[c.id] === 'running') ? '⏳ 생성 중…' : '✨ 전체 AI 생성',
            onClick: async () => {
              // CAPCUT/GRAPHIC 컷은 Flow+Veo3 생성 대상이 아니라(메이킹 탭에서 직접 제작)
              // G2 이미지 자체가 없다 — 그냥 돌리면 매번 "G2 이미지가 없습니다" 오류만 남기고
              // 아무 의미 없이 실패 처리됨(2026-08-23 실측). 애초에 대상에서 제외한다.
              for (const c of cuts.filter(c => needsFlowVideo(c.cutType))) {
                if (videoGenStatus[c.id] === 'running') continue
                await generateVideoForCut(c)
              }
            },
          },
          {
            key: 'g4-all', done: allG4Done,
            label: allG4Done ? '전체 취소' : 'G4 전체',
            onClick: () => {
              const next = !allG4Done
              // 마찬가지로 이미지 자체가 없는 CAPCUT/GRAPHIC 컷엔 의미 없는 g4 플래그를
              // 찍지 않는다.
              cuts.filter(c => needsFlowVideo(c.cutType)).forEach(c => {
                setG4Approved(p => ({ ...p, [c.id]: next }))
                setGPoint(episodeCode, c.no, 'g4', next)
              })
            },
          },
          {
            key: 'ffmpeg-batch', done: batchFfmpegStatus === 'done',
            disabled: cuts.length === 0 || batchFfmpegStatus === 'running',
            label: batchFfmpegStatus === 'running'
              ? `⏳ 합성 중… (${batchFfmpegProgress.current}/${batchFfmpegProgress.total})`
              : '🎬 전체 일괄 합성',
            onClick: runFfmpegBatchAll,
          },
        ]}
      />
    <div className={s.root}>
      {/* Sidebar */}
      <div className={s.sidebar}>
        <EpisodeOverviewBlock />
        <div className={s.sidePanel}>
          <div className={s.sidePanelHeader} onClick={() => setSubtitleOpen(p => !p)}>
            자막 디자인 설정 {subtitleOpen ? '▲' : '▼'}
          </div>
          {subtitleOpen && (
            <div className={s.sidePanelBody}>
              <div className={s.row}>
                <label className={s.check}>
                  <input type="checkbox" checked={subtitleEnabled} onChange={e => set({ subtitleEnabled: e.target.checked })} />
                  <span>자막 포함</span>
                </label>
              </div>
              {/* 2026-11-16 재설계(성준님 확정): 기본 자막 스타일 = "직관적인 기본 텍스트"
                  (여기서 고른 글씨체·색·배경이 실제로 번인됨, server/lib/subtitleBurn.js). 손글씨
                  (handwriting_overlay.py)는 가끔 올리는 인스타 포스트·짧은 스토리에 맞는 옵션이라
                  기본에서 뺐다 — 아래 토글로 에피소드 단위 전환. 둘 다 "크기·세로 위치"는 공용
                  슬라이더(reelOverrides._style)를 그대로 쓴다. */}
              <div className={s.field}>
                <label>자막 스타일</label>
                <div style={{ display: 'flex', gap: 14, fontSize: 12.5 }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="radio" name="captionStyle" checked={reelStyle.captionStyle !== 'handwriting'}
                      onChange={() => setReelStyle({ captionStyle: 'text' })} />
                    기본 텍스트
                  </label>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4, cursor: 'pointer' }}>
                    <input type="radio" name="captionStyle" checked={reelStyle.captionStyle === 'handwriting'}
                      onChange={() => setReelStyle({ captionStyle: 'handwriting' })} />
                    손글씨
                  </label>
                </div>
              </div>
              {reelStyle.captionStyle !== 'handwriting' && (
              <>
                <div className={s.sidePanelRow2}>
                  <div className={s.field}>
                    <label>글씨체</label>
                    <select value={font} onChange={e => set({ font: e.target.value })} disabled={!subtitleEnabled}>
                      {FONTS.map(f => <option key={f}>{f}</option>)}
                    </select>
                  </div>
                  <div className={s.field}>
                    <label>배경 스타일</label>
                    <select value={bgStyle} onChange={e => set({ bgStyle: e.target.value })} disabled={!subtitleEnabled}>
                      {BG_STYLES.map(b => <option key={b}>{b}</option>)}
                    </select>
                  </div>
                </div>
                <div className={s.sidePanelRow2}>
                  <div className={s.field}>
                    <label>글자 색상</label>
                    <div className={s.colorRow}>
                      <input type="color" value={color} disabled={!subtitleEnabled}
                        onChange={e => set({ color: e.target.value })} className={s.colorPicker} />
                      <span className={s.colorVal}>{color}</span>
                    </div>
                  </div>
                  {bgStyle === '반투명 직각 박스' && (
                    <div className={s.field}>
                      <label>박스 색상</label>
                      <div className={s.colorRow}>
                        <input type="color" value={boxColor || '#000000'}
                          disabled={!subtitleEnabled}
                          onChange={e => set({ boxColor: e.target.value })}
                          className={s.colorPicker} />
                        <span className={s.colorVal}>{boxColor || '#000000'}</span>
                      </div>
                    </div>
                  )}
                </div>
                <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
                  나레이션 자막은 배경박스를 적용하지 않고 대사 자막과 구분됩니다(배경 스타일 설정과 무관).
                </div>
              </>
              )}
              <div className={s.field}>
                <label>🎬 최종본 자막 크기 <span className={s.val}>{reelFontPx}px</span></label>
                <input type="range" min="36" max="110" value={reelFontPx} disabled={!subtitleEnabled}
                  onChange={e => setReelStyle({ fontPx: parseInt(e.target.value) })} />
              </div>
              <div className={s.field}>
                <label>세로 위치 <span className={s.val}>{reelStyle.y ? `${Math.round(reelStyle.y * 100)}%` : "기본(하단)"}</span></label>
                <input type="range" min="65" max="86" value={Math.round((reelStyle.y || 0.66) * 100)} disabled={!subtitleEnabled}
                  onChange={e => setReelStyle({ y: parseInt(e.target.value) / 100 })} />
              </div>
              <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
                여기서 바꾼 크기·위치는 최종본(G5)에 그대로 반영됩니다. 자막 문구·타이밍은 아래 자막
                입력창·타이밍 바에서 고치면 즉시 저장되어, 고치지 않으면 대본 원본이, 고치면 그 값이
                최종본까지 그대로 유지됩니다.
              </div>
              {/* 엔딩 카드는 아직 drawtext(text) 엔진에만 연결돼 있음(server/lib/reelFinalize.js
                  §⑬-6) — 손글씨(handwriting) 모드에선 효과가 없어 혼선을 막으려 그때만 숨긴다. */}
              {reelStyle.captionStyle !== 'handwriting' && (
              <>
              {/* 2026-11-24 추가(성준님 지적 — "온스크린 자막은 영어·일본어 스타트 카드로, 첫
                  컷 맨 앞 몇 초간 나타났다 사라지는 효과, 엔딩카드처럼 설정이 되어야 한다") —
                  대본 CUT 1 "OSD(첫 3초 온스크린 텍스트)" 줄을 영상 탭 설정+미리보기로 연결.
                  엔딩 카드와 완전히 같은 UI 패턴(오버라이드 우선 → 없으면 대본 원본), KR 없음. */}
              <div className={s.field} style={{ marginTop: 10, paddingTop: 10, borderTop: '1px dashed var(--border)' }}>
                <label>🎬 시작 카드 문구 — 첫 3초 (비우면 대본 원본 사용)</label>
                {[
                  { key: 'textEn', dKey: 'en', label: '🇺🇸 영어' },
                  { key: 'textJa', dKey: 'ja', label: '🇯🇵 일본어' },
                ].map(({ key, dKey, label }) => (
                  <div key={key} style={{ marginBottom: 6 }}>
                    <label style={{ fontSize: 11, opacity: 0.8, display: 'block', marginBottom: 2 }}>{label}</label>
                    <textarea rows={2} disabled={!subtitleEnabled}
                      value={reelStartCardStyle[key] ?? startCardDefault[dKey] ?? ''}
                      placeholder={`(대본 원본: ${startCardDefault[dKey] || '없음'})`}
                      onChange={e => setStartCardStyle({ [key]: e.target.value })}
                      style={{
                        width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: 12.5, padding: 6, boxSizing: 'border-box',
                        background: 'var(--surface1)', color: 'var(--text1)', border: '1px solid var(--border)', borderRadius: 4,
                      }} />
                  </div>
                ))}
              </div>
              <div className={s.field}>
                <label>🎬 시작 카드 자막 크기 <span className={s.val}>
                  {reelStartCardStyle.fontPx ? `${reelStartCardStyle.fontPx}px` : `캡션과 동일(${reelFontPx}px)`}
                </span></label>
                <input type="range" min="36" max="110" value={reelStartCardStyle.fontPx || reelFontPx} disabled={!subtitleEnabled}
                  onChange={e => setStartCardStyle({ fontPx: parseInt(e.target.value) })} />
              </div>
              <div className={s.field}>
                <label>🎬 시작 카드 세로 위치 <span className={s.val}>
                  {reelStartCardStyle.y != null ? `${Math.round(reelStartCardStyle.y * 100)}%` : `캡션과 동일${reelStyle.y ? `(${Math.round(reelStyle.y * 100)}%)` : '(하단)'}`}
                </span></label>
                <input type="range" min="5" max="95" disabled={!subtitleEnabled}
                  value={Math.round((reelStartCardStyle.y != null ? reelStartCardStyle.y : (reelStyle.y || 0.66)) * 100)}
                  onChange={e => setStartCardStyle({ y: parseInt(e.target.value) / 100 })} />
              </div>
              <div className={s.field}>
                {/* 2026-11-24 추가(성준님 지적 — "대본상 2~3초 지시문이 있으나 적용되지 않고
                    있음") — 대본 OSD 줄의 "첫 3초"는 관례 문구일 뿐 실제로 조절할 방법이
                    없었다. 최종본(reelFinalize.js)이 그대로 읽는 durationSec 슬라이더. */}
                <label>🎬 시작 카드 표시 길이 <span className={s.val}>{(reelStartCardStyle.durationSec || 3).toFixed(1)}초</span></label>
                <input type="range" min="1" max="6" step="0.5" disabled={!subtitleEnabled}
                  value={reelStartCardStyle.durationSec || 3}
                  onChange={e => setStartCardStyle({ durationSec: parseFloat(e.target.value) })} />
              </div>
              <div className={s.field} style={{ marginTop: 10, paddingTop: 10, borderTop: '1px dashed var(--border)' }}>
                <label>🏁 엔딩 카드 문구 — 언어별 (비우면 대본 원본 사용)</label>
                {/* 2026-11-23 성준님 지적 3종 — ① 대본 원본이 placeholder(회색 안내문구)로만
                    보여서 실제로 클릭해 오타만 고칠 수 없고(전체를 다시 타이핑해야 "편집"됨),
                    ② rows=2라 여러 줄 엔딩카드는 내용이 잘려 보이고, ③ 배경/글자색을 따로
                    안 줘서 브라우저 기본값(흰 배경+검은 글씨)이 어두운 테마와 안 어울림.
                    value를 placeholder 대신 실제 대본 원본으로 채워서 바로 고칠 수 있게 하되,
                    오버라이드가 비어있는 한(각 필드 미설정) 저장은 안 되므로 "비우면 대본
                    원본을 계속 따라간다" 동작 자체는 그대로 유지된다.
                    2026-11-24 수정(성준님 요청 — "엔딩 자막(한,영,일) 작성 설정"): 한 칸에
                    언어를 섞어 적던 textarea를 KR/EN/JP/하단 4칸으로 분리 — 온스크린 자막
                    (아래 컷별 KR/EN/JP 입력칸)과 같은 구조로 맞췄다. 예전에 한 칸으로 저장해둔
                    값(reelEndCardStyle.text)은 지우지 않고 안내문으로 보여줘 내용을 잃지 않게
                    하되, 새 입력은 전부 이 4칸으로 들어간다(reelFinalize.js도 이 순서로 조립). */}
                {!!(reelEndCardStyle.text || '').trim()
                  && !reelEndCardStyle.textKr && !reelEndCardStyle.textEn && !reelEndCardStyle.textJa && !reelEndCardStyle.textBottom && (
                  <div style={{ fontSize: 11, color: 'var(--text-2)', margin: '4px 0 8px', padding: 6, background: 'var(--surface1)', border: '1px dashed var(--border)', borderRadius: 4 }}>
                    ⚠️ 이전에 한 칸으로 저장해둔 문구가 있습니다 — 사라지지 않았으니, 아래 언어별 칸에 나눠 옮겨 적어주세요:
                    <div style={{ whiteSpace: 'pre-wrap', marginTop: 4, opacity: 0.85 }}>{reelEndCardStyle.text}</div>
                  </div>
                )}
                {[
                  { key: 'textKr', dKey: 'kr', label: '🇰🇷 한국어', rows: 2 },
                  { key: 'textEn', dKey: 'en', label: '🇺🇸 영어', rows: 2 },
                  { key: 'textJa', dKey: 'ja', label: '🇯🇵 일본어', rows: 2 },
                  { key: 'textBottom', dKey: 'bottom', label: '📌 하단 문구(팔로우 유도 등)', rows: 1 },
                ].map(({ key, dKey, label, rows }) => (
                  <div key={key} style={{ marginBottom: 6 }}>
                    <label style={{ fontSize: 11, opacity: 0.8, display: 'block', marginBottom: 2 }}>{label}</label>
                    <textarea rows={rows} disabled={!subtitleEnabled}
                      value={reelEndCardStyle[key] ?? endCardDefault[dKey] ?? ''}
                      placeholder={`(대본 원본: ${endCardDefault[dKey] || '없음'})`}
                      onChange={e => setEndCardStyle({ [key]: e.target.value })}
                      style={{
                        width: '100%', resize: 'vertical', fontFamily: 'inherit', fontSize: 12.5, padding: 6, boxSizing: 'border-box',
                        background: 'var(--surface1)', color: 'var(--text1)', border: '1px solid var(--border)', borderRadius: 4,
                      }} />
                  </div>
                ))}
              </div>
              <div className={s.field}>
                <label>🏁 엔딩 카드 자막 크기 <span className={s.val}>
                  {reelEndCardStyle.fontPx ? `${reelEndCardStyle.fontPx}px` : `캡션과 동일(${reelFontPx}px)`}
                </span></label>
                <input type="range" min="36" max="110" value={reelEndCardStyle.fontPx || reelFontPx} disabled={!subtitleEnabled}
                  onChange={e => setEndCardStyle({ fontPx: parseInt(e.target.value) })} />
              </div>
              <div className={s.field}>
                <label>엔딩 카드 세로 위치 <span className={s.val}>
                  {reelEndCardStyle.y != null ? `${Math.round(reelEndCardStyle.y * 100)}%` : `캡션과 동일${reelStyle.y ? `(${Math.round(reelStyle.y * 100)}%)` : '(하단)'}`}
                </span></label>
                <input type="range" min="10" max="90"
                  value={Math.round((reelEndCardStyle.y != null ? reelEndCardStyle.y : (reelStyle.y || 0.66)) * 100)}
                  disabled={!subtitleEnabled}
                  onChange={e => setEndCardStyle({ y: parseInt(e.target.value) / 100 })} />
              </div>
              <div className={s.field}>
                {/* 2026-11-24 추가 — 시작 카드와 같은 이유(대본 "마지막 2~3초" 지시문이 실제로는
                    적용될 방법이 없었음). 최종본(reelFinalize.js)이 그대로 읽는 durationSec 슬라이더. */}
                <label>엔딩 카드 표시 길이 <span className={s.val}>{(reelEndCardStyle.durationSec || 2).toFixed(1)}초</span></label>
                <input type="range" min="1" max="6" step="0.5" disabled={!subtitleEnabled}
                  value={reelEndCardStyle.durationSec || 2}
                  onChange={e => setEndCardStyle({ durationSec: parseFloat(e.target.value) })} />
              </div>
              <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
                대본 [엔딩 카드] 섹션(마지막 공유·팔로우 유도 문구)의 크기·위치·길이 — 건드리지 않으면
                위 자막 크기·세로 위치와 똑같이, 길이는 2초로 번인됩니다. 이 에피소드에 [엔딩 카드]가 없으면 효과 없음.
              </div>
              {/* 영어/일본어 자막 병기 — 대본(ScriptGenTab)의 EN:/JP: 필드를 메인 캡션과 독립된
                  크기·세로위치로 번인. 텍스트 자체는 여기서 입력하지 않고(대본 탭에서 컷마다
                  고침), 여기선 "켤지·얼마나 작게·어디에" 디자인만 정한다. */}
              {['en', 'ja'].map((key) => {
                const label = key === 'en' ? '🇺🇸 영어' : '🇯🇵 일본어'
                const cur = key === 'en' ? reelEnStyle : reelJaStyle
                const defaultFontPx = Math.round(reelFontPx * 0.6)
                const mainY = reelStyle.y || 0.66
                const defaultY = key === 'en' ? Math.max(0.05, mainY - 0.07) : Math.max(0.05, mainY - 0.14)
                return (
                  <div key={key} style={{ marginTop: 10, paddingTop: 10, borderTop: '1px dashed var(--border)' }}>
                    <label className={s.check}>
                      <input type="checkbox" checked={!!cur.enabled} disabled={!subtitleEnabled}
                        onChange={e => setLangStyle(key, { enabled: e.target.checked })} />
                      <span>{label} 자막 병기</span>
                    </label>
                    {cur.enabled && (
                      <>
                        <div className={s.field}>
                          <label>{label} 자막 크기 <span className={s.val}>{cur.fontPx || defaultFontPx}px</span></label>
                          <input type="range" min="20" max="90" value={cur.fontPx || defaultFontPx} disabled={!subtitleEnabled}
                            onChange={e => setLangStyle(key, { fontPx: parseInt(e.target.value) })} />
                        </div>
                        <div className={s.field}>
                          <label>{label} 세로 위치 <span className={s.val}>
                            {cur.y != null ? `${Math.round(cur.y * 100)}%` : `${Math.round(defaultY * 100)}%(기본)`}
                          </span></label>
                          <input type="range" min="5" max="90"
                            value={Math.round((cur.y != null ? cur.y : defaultY) * 100)}
                            disabled={!subtitleEnabled}
                            onChange={e => setLangStyle(key, { y: parseInt(e.target.value) / 100 })} />
                        </div>
                        {/* 2026-11-23: 메인 캡션과 같은 색이라 구분이 안 된다는 지적 — 언어별로
                            독립 글자색 지정. 안 고르면(기본값) 메인 캡션 색과 동일하게 유지(하위호환). */}
                        <div className={s.field}>
                          <label>{label} 자막 색상</label>
                          <div className={s.colorRow}>
                            <input type="color" value={cur.color || color} disabled={!subtitleEnabled}
                              onChange={e => setLangStyle(key, { color: e.target.value })} className={s.colorPicker} />
                            <span className={s.colorVal}>{cur.color || color}</span>
                            {cur.color && (
                              <button type="button" onClick={() => setLangStyle(key, { color: undefined })}
                                style={{ fontSize: 10.5 }} title="메인 자막과 같은 색으로 되돌리기">
                                초기화
                              </button>
                            )}
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
              <div style={{ fontSize: 11, color: "var(--text-3)", lineHeight: 1.5 }}>
                텍스트 자체는 아래 컷 카드의 KR/EN/JP 입력칸(또는 대본 탭 EN/JP 입력칸)에서 컷마다
                수정합니다 — 같은 값을 공유합니다. 기본 크기·위치는 메인 자막과 겹치지 않도록
                띄워뒀지만, 자막 줄 수에 따라 겹칠 수 있어 슬라이더로 직접 맞출 수 있습니다.
              </div>
              </>
              )}
            </div>
          )}
        </div>

        {batchFfmpegLog && <div className={s.ffmpegLog}>{batchFfmpegLog}</div>}

        <div className={s.g4Count}>G4 완료: {Object.values(g4Approved).filter(Boolean).length} / {cuts.length}</div>

        <div className={s.cutSideList}>
          <div className={s.cutSideListHeader}>컷 목록</div>
          <CutList
            cuts={cuts} gData={gData} episodeCode={episodeCode} maxStage={4}
            activeCutId={selectedCutId}
            thumbAspect={aspectRatio === '9:16' ? '9 / 16' : undefined}
            onCutClick={c => {
              setSelectedCutId(c.id)
              // 컷 목록 클릭 시 해당 컷 카드로 스크롤 이동(2026-09-13, 사용자 지적: "컷목록과
              // 해당화면 연동 문제 — 목록 클릭하면 해당 컷화면 영역으로 스크롤 이동기능 필요")
              document.getElementById(`video-cutcard-${c.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
            }}
            renderPreview={c => {
              const clips = videoClips[c.id] || []
              // clips[0].url을 그대로 쓰면 새로고침 후 죽은 blob: URL이라 검은 칸만 보였음
              // (컷6·8만 멀쩡했던 건 그 둘만 서버 다운로드 URL을 갖고 있었기 때문 —
              // 2026-09-18, 사용자 지적: "썸네일도 언제부터인지 누락"). 본문 미리보기와
              // 동일하게 stagedPath 기반 폴백을 쓴다.
              const thumbSrc = resolveClipSrc(clips[0])
              const vertical = aspectRatio === '9:16'   // 9:16 모드: 썸네일을 세로 비율로 카드 텍스트 3줄 높이에 맞춤(CutList thumbAspect)
              return thumbSrc
                ? <video src={thumbSrc} className={vertical ? s.cutSideThumbFill : s.cutSideThumb} muted />
                : <div className={vertical ? s.cutSideThumbEmptyFill : s.cutSideThumbEmpty}>🎬</div>
            }}
            previewText={c => {
              // 세그2처럼 아직 안 채운 빈 슬롯(null)이 섞인 sparse 배열이라 .length만 쓰면
              // 실제보다 많게 보였다(2026-12-05, 사용자 지적: "영상 개수가 실제와 다른 수치").
              // 실제 채워진 클립만 세고, 1개뿐이면 개수 표시 자체가 무의미하니 숫자를 안 보여준다.
              const clips = (videoClips[c.id] || []).filter(Boolean)
              const estCount = estimateClipCount(c.duration || 5)
              const statusText = clips.length > 1
                ? `영상 ${clips.length}개`
                : clips.length === 1
                  ? '영상 있음'
                  : (estCount > 1 ? `영상 없음 · 예상 ${estCount}개 필요` : '영상 없음')
              const qa = String(c.dialogue || '').trim() ? qaSummary(c.no) : null
              return statusText + (qa ? ` · ${QA_ICON[qa.verdict]}` : '') + (g4Approved[c.id] ? ' · ✅' : '')
            }}
            renderExtra={c => (
              <>
                {videoGenStatus[c.id] === 'running' && <span className={s.sideGenBadge}>⏳생성중</span>}
                {videoGenStatus[c.id] === 'done' && <span className={s.sideGenBadgeDone}>✅완료</span>}
                {videoGenStatus[c.id] === 'error' && <span className={s.sideGenBadgeError}>❌오류</span>}
                <button
                  className={`${s.sideAiBtn} ${videoGenStatus[c.id] === 'running' ? s.sideAiBtnRunning : ''}`}
                  disabled={videoGenStatus[c.id] === 'running'}
                  onClick={() => generateVideoForCut(c)}
                  title={`CUT ${c.no} AI 영상 생성`}
                >
                  {videoGenStatus[c.id] === 'running' ? '⏳' : '✨'}
                </button>
              </>
            )}
          />
        </div>
      </div>

      {/* Main area */}
      <div className={s.mainArea}>
      <div className={s.mainControls}>
        <div className={s.ratioToggle}>
          <button
            className={`${s.ratioBtn} ${aspectRatio === '9:16' ? s.ratioBtnActive : ''}`}
            onClick={() => setAspectRatio('9:16')}>
            9:16 숏폼
          </button>
          <button
            className={`${s.ratioBtn} ${aspectRatio === '16:9' ? s.ratioBtnActive : ''}`}
            onClick={() => setAspectRatio('16:9')}>
            16:9 롱폼
          </button>
        </div>
        <button
          className={`${s.overlayToggle} ${subtitleEnabled ? s.overlayOn : ''}`}
          onClick={() => {
            set({ subtitleEnabled: !subtitleEnabled })
            if (subtitleEnabled) setSubtitleEditMode(false)
          }}>
          💬 자막 {subtitleEnabled ? 'ON' : 'OFF'}
        </button>
      </div>

      <div className={s.scrollBody}>

      {/* ── "영상 체크리스트"(VP 프롬프트/완성본 업로드)와 "컷별 카드"(로컬 클립 편집)로
          이원화돼 있던 구조를 하나로 통합(2026-09-13, 사용자 지적) — VP 프롬프트/videoMode/
          완성본 업로드는 이제 각 컷 카드(mainSplitCol) 안에 들어있다. vChk 요약 배지만 남김. */}
      {vChk && (
        <div className={s.vChkSummary}>
          정책: {vChk.policy === 'video-first' ? '영상 중심(LF)' : vChk.policy === 'mixed' ? '혼합(SF)' : '이미지+모션 중심(IG)'}
          {' · '}Veo 필요 <b>{vChk.veoNeeded}</b>컷 · 완료 <b>{vChk.veoDone}</b>
          {vChk.videoDir && <span className={s.vChkDir}> · 📁 {vChk.videoDir}</span>}
        </div>
      )}

      {/* 🎯 드래그 배정 — 파일명 대신 사람이 보고 컷에 직접 배정(이미지 탭과 동일 패턴) */}
      {matchOpen && (
        <div style={{
          background:'var(--surface2)', border:'1px solid var(--border)',
          borderRadius:8, padding:'12px 16px', margin:'0 0 12px',
        }}>
          <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:8}}>
            <div style={{fontWeight:700,color:'var(--purple)',fontSize:13}}>🎯 드래그 배정</div>
            <button onClick={() => setMatchOpen(false)}
              style={{background:'transparent',border:'none',color:'var(--text-3)',cursor:'pointer',fontSize:11}}>✕ 닫기</button>
          </div>
          <div style={{fontSize:11.5,color:'var(--text-3)',marginBottom:10,lineHeight:1.5}}>
            Flow/Veo 등에서 받은 영상 파일(파일명 무관)을 아래에 추가한 뒤, 썸네일을 원하는 컷 카드로 <b>드래그</b>하거나,
            썸네일을 클릭해 선택한 다음 컷 카드를 <b>클릭</b>해서 배정하세요(터치 화면 대응). 컷당 클립 개수 제한은 없습니다.
          </div>
          <input ref={matchFileInputRef} type="file" accept="video/*" multiple style={{display:'none'}}
            onChange={e => { addMatchClips(e.target.files); e.target.value = '' }} />
          <button onClick={() => matchFileInputRef.current?.click()}
            style={{background:'var(--purple)',color:'#fff',border:'none',borderRadius:6,padding:'6px 12px',fontSize:12,fontWeight:600,cursor:'pointer',marginBottom:10}}>
            + 파일 추가
          </button>
          {matchTray.length === 0 ? (
            <div style={{fontSize:11.5,color:'var(--text-3)',padding:'8px 0'}}>추가된 파일이 없습니다.</div>
          ) : (
            <div style={{display:'flex',flexWrap:'wrap',gap:8,marginBottom:4}}>
              {matchTray.map(item => (
                <div key={item.id}
                  draggable={item.ready}
                  onDragStart={e => e.dataTransfer.setData('text/plain', item.id)}
                  onClick={() => item.ready && setMatchSelectedId(prev => prev === item.id ? null : item.id)}
                  title={item.file.name}
                  style={{
                    position:'relative', width:110, cursor: item.ready ? 'grab' : 'wait',
                    border: matchSelectedId === item.id ? '2px solid var(--purple)' : '2px solid var(--border)',
                    borderRadius:8, overflow:'hidden', opacity: item.ready ? 1 : 0.6,
                    background:'#000',
                  }}>
                  <video src={item.url} muted draggable={false} style={{width:'100%',height:66,objectFit:'cover',display:'block',pointerEvents:'none'}} />
                  <div style={{fontSize:9,color:'var(--text-3)',padding:'2px 4px',whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
                    {item.file.name}{item.duration != null ? ` · ${item.duration}s` : ''}
                  </div>
                  <button onClick={e => { e.stopPropagation(); removeMatchItem(item) }}
                    style={{
                      position:'absolute', top:2, right:2, width:18, height:18, lineHeight:'18px',
                      background:'rgba(0,0,0,.6)', color:'#fff', border:'none', borderRadius:4,
                      fontSize:11, cursor:'pointer', padding:0,
                    }}>✕</button>
                  {!item.ready && !item.error && (
                    <div style={{position:'absolute',inset:0,bottom:18,display:'flex',alignItems:'center',justifyContent:'center',fontSize:10,color:'#fff',background:'rgba(0,0,0,.4)'}}>불러오는 중…</div>
                  )}
                  {item.error && (
                    <div style={{position:'absolute',bottom:18,left:0,right:0,background:'rgba(239,68,68,.85)',color:'#fff',fontSize:9,padding:'2px 4px'}}>{item.error}</div>
                  )}
                </div>
              ))}
            </div>
          )}
          <div style={{display:'flex',flexWrap:'wrap',gap:6,marginTop:10,paddingTop:10,borderTop:'1px solid var(--border)'}}>
            {cuts.map(cut => {
              // 사이드 컷목록과 같은 빈 슬롯(null) 문제 — 실제 클립만 세고 여러 개일 때만 표시.
              const clipCount = (videoClips[cut.id] || []).filter(Boolean).length
              const promptPreview = (cut.videoPrompt || cut.scene || '').slice(0, 28)
              return (
                <div key={cut.id}
                  onDragOver={e => { if (matchTray.length) e.preventDefault() }}
                  onDrop={e => {
                    e.preventDefault()
                    const id = e.dataTransfer.getData('text/plain')
                    const item = matchTray.find(x => x.id === id)
                    // 예전엔 못 찾으면 그냥 조용히 아무 일도 안 일어났음 — "드래그는 되는데
                    // 배정이 안 된다"는 신고의 원인 후보 중 하나(2026-09-16). 원인을 바로
                    // 알 수 있게 명확한 안내로 바꿈.
                    if (item) assignMatchClip(item, cut)
                    else if (id) alert('배정 실패 — 이 파일을 트레이에서 찾을 수 없습니다. 다시 시도해주세요.')
                  }}
                  onClick={() => {
                    if (!matchSelectedId) return
                    const item = matchTray.find(x => x.id === matchSelectedId)
                    if (item) assignMatchClip(item, cut)
                  }}
                  style={{
                    width:120, minHeight:56, padding:'6px 8px', borderRadius:6,
                    border: matchSelectedId ? '1px dashed var(--purple)' : '1px solid var(--border)',
                    background:'var(--surface1)', cursor: matchSelectedId ? 'pointer' : 'default',
                    fontSize:10.5,
                  }}>
                  <div style={{fontWeight:700,color:'var(--text1)'}}>CUT {cut.no} {clipCount > 1 ? `(${clipCount}개)` : ''}</div>
                  <div style={{color:'var(--text-3)',marginTop:2,lineHeight:1.3}}>{promptPreview || '(프롬프트 없음)'}</div>
                </div>
              )
            })}
          </div>
        </div>
      )}

      <div className={s.mainSplit}>
        <div className={s.mainSplitCol}>
        {cuts.map(selCutRaw => {
          const selCut = withCaptionOverride(selCutRaw)
          const isSelected = selCut.id === selectedCutId
          const clips = videoClips[selCut.id] || []
          // 예전엔 이 정보가 위쪽 "영상 체크리스트" 섹션에만 있어서 컷 카드에서 VP 프롬프트가
          // 아예 안 보였다(2026-09-13, 사용자 지적 — 이원화 구조 통합). vChk는 이미 로드돼 있음.
          const vRow = vChk?.cuts?.find(r => r.no === selCut.no)
          const up = vUpload[selCut.no] || {}
          // 대본 SEG 조합(예: "10+8")이 있으면 실제로 몇 클립이 필요한지 이미 정해져 있다 —
          // 파일이 아직 없어도 그 개수만큼 빈 슬롯을 보여줘서 "몇 번째가 비어있는지" 바로
          // 보이게 한다(2026-09-14, 사용자 지적: "컷2는 a,b로 구분되는데 왜 다른 컷은 안 되나").
          const plannedSegs = Array.isArray(selCut.segments) ? selCut.segments : []
          const slotCount = Math.max(clips.length, plannedSegs.length)
          // 2026-10-09: 아래 메인 컷카드 자막 표시도 subtitleEditMode 타이밍 바(segsForText)와
          // 같은 함정이 있었다 — effectiveCaptionValue가 대사 한 줄짜리 평문/1개짜리 배열을
          // 돌려주면 대사+나레이션 2구간 분리를 가렸다. 같은 기준으로 통일.
          // 2026-11-03: computeCaptionSegments()로 추출(자막 번인과 공유) — 이 컷(selCut, 반드시
          // 전역 선택 컷일 필요 없음)의 자막 구간을 그대로 자막 번인 요청에도 쓸 수 있다.
          /* 릴스: CP 비면 대사로 대신 채우지 않음(9/27) */
          const cutSegs = computeCaptionSegments(selCut, clips, subtitles, isReel)
          // 클립(영상 조각) 수보다 자막 구간이 더 많은 컷(예: 클립 1개 안에서 대사→나레이션이
          // 순차 전환되는 R04 스타일) — 남는 구간은 업로드 UI 없는 "자막 전용" 행으로 추가 표시.
          // 2026-09-22, 성준님 지적: 자막칸에 "/"가 안 나뉜 채 통짜로 들어가 있던 사고 수정.
          const rowCount = Math.max(slotCount, cutSegs.length)
          const captionText = cutSegs[0]?.text ?? ''
          const cutClipTimings = clips.length > 0 ? clipTimings(clips, plannedSegs) : []
          const setClipCaption = (idx, text) => {
            // setPreviewText와 동일 이유로 plannedSegs 폴백 + timings[i] undefined 가드 필요.
            const timings = clipTimings(clips, plannedSegs)
            setSubtitles(prev => {
              const cur = toSegments(effectiveCaptionValue(prev, selCut, clips), '', selCut.duration || 0)
              const next = Array.from({ length: Math.max(clips.length, plannedSegs.length, cur.length, idx + 1) }, (_, i) => {
                const t = timings[i] || cur[i] || { start: 0, end: 0 }
                return {
                  start: t.start, end: t.end,
                  text: i === idx ? text : (cur[i]?.text ?? ''),
                }
              })
              return { ...prev, [selCut.id]: next }
            })
          }
          const previewClip = clips[isSelected ? selectedClipIdx : 0] || clips[0]
          const bigRow = (vChk?.cuts || []).find(r => r.no === selCut.no)
          // 2026-12-04(STS 배선누락 수정과 함께 정정): finalDerived==='final'(STS 목소리교체)은
          // 화면엔 아무것도 안 얹은 원본 그대로라 "말풍선·자막 포함" 취급하면 안 된다(STS는 자막을
          // 전혀 안 건드림, server/lib/reelFinalize.js overlaySuppressesCaption 참고) — subtitle·
          // overlay만 해당.
          const bigHasDerived = bigRow?.finalDerived === 'subtitle' || bigRow?.finalDerived === 'overlay'
          // 2026-11-13 — "탭 이동 후 돌아오면 다시 깨진 편집용 클립으로 돌아간다" 신고: 토글
          // 버튼으로 고른 'final'은 이 컴포넌트의 로컬 state(bigPreviewMode)라 탭을 벗어나
          // VideoTab이 언마운트되면(다른 탭 클릭) 그대로 사라진다. 그 상태에서 기본값이
          // bigHasDerived(자막·모션 번인본 존재) 조건부로 'raw'였던 게 문제 — 합성이 끝나면
          // 편집용 세그 원본은 server/proxy.js render-cut-clips가 raw/_composed/로 옮겨버려
          // 거의 항상 깨져 있는데, 탭을 오갈 때마다 바로 그 깨진 쪽으로 다시 떨어졌다.
          // vChk(서버 파일 목록)는 마운트마다 새로 불러오므로, "로컬 토글이 없으면 raw" 대신
          // "최종본이 있으면 최종본"을 기본으로 삼는다 — 다시 로컬 state에 의존하지 않는다.
          // 세그 단위로 직접 편집해야 할 때만 토글 버튼으로 'raw'를 명시적으로 고르면 된다.
          const bigShowFinal = !!bigRow?.finalSource && bigPreviewMode[selCut.id] !== 'raw'
          const bigFinalSrc = bigRow?.finalSource ? `${epMediaUrl(episode, 'video')}/${bigRow.finalSource}?t=${bigRow.finalMtimeMs || 0}` : ''
          const bigSrc = bigShowFinal ? bigFinalSrc : resolveClipSrc(previewClip)
          return (
            <div key={selCut.id} id={`video-cutcard-${selCut.id}`}
              className={`${s.selectedCutCard} ${isSelected ? s.selectedCutCardActive : ''}`}
              onClick={() => setSelectedCutId(selCut.id)}>
              <div className={s.cutCardRow}>
              {/* 컷카드 외곽 프레임 자체를 왼쪽까지 넓혀서 그 안에 영상을 넣음 — 컷카드와 영상이
                  "세트"로 같이 스크롤되게(2026-09-14, 사용자 확정: "차라리 컷카드 외곽 프레임을
                  왼쪽까지 확장하여 그안에 영상을 넣으면 세트로 움직이지 않을까?"). 자막 오버레이
                  편집(canvas/textarea ref)은 단일 ref라 선택된 컷 카드에서만 렌더링. */}
              <div className={s.cutCardVideoCol} onClick={e => e.stopPropagation()}>
                {previewClip ? (
                  // 진짜 원인 찾음(2026-09-18, 브라우저에서 실측) — .cutCardRow가
                  // align-items:stretch라 이 영상 박스가 옆 정보 패널 높이만큼 늘어나는데,
                  // 영상 자체는 object-fit:contain이라 그 늘어난 박스 안에서 위아래로
                  // 레터박스(빈 검은 여백)가 생긴다. 자막 오버레이는 "박스" 기준으로 %를
                  // 계산해서, 정보 패널이 유난히 긴 컷(컷4: VP 전체보기+PIP소스+최종합성본
                  // 등)에서 레터박스 여백까지 밀려나 "화면 밖"처럼 보였다(컷2/3은 옆 패널이
                  // 짧아서 우연히 안 튀었을 뿐, 근본 원인은 동일). aspect-ratio로 박스 자체를
                  // 영상 비율에 고정해 레터박스가 생길 여지를 없앤다 — stretch 늘어남과 무관하게
                  // 항상 실제 영상 프레임과 박스가 일치.
                  // 2026-10-10 — 영상칸(cutCardVideoCol) 캡을 없애고 5:5로 넓혔더니, 9:16은
                  // 칸 폭의 %였던 탓에 칸이 넓어지는 만큼 같이 커져 버렸다(16:9만 키우고
                  // 9:16은 지금 크기 그대로 두자는 요청과 반대). 9:16만 칸 폭 변화와 무관한
                  // 고정 px(오늘 실측 421px)로 바꿔 분리 — 칸이 넓어져도 9:16은 그대로,
                  // 16:9 등 나머지는 계속 칸 폭 100%라 칸이 넓어진 만큼 그대로 커진다.
                  <div className={s.cutCardVideoInner} style={{ aspectRatio: aspectRatio.replace(':', '/'), height: 'auto', margin: 'auto', ...(aspectRatio === '9:16' ? { width: 'min(421px, 100%)' } : {}) }}>
                    <video key={bigSrc} src={bigSrc} controls className={s.cutCardVideoPlayer}
                      onTimeUpdate={e => { if (isSelected) setPreviewT(e.currentTarget.currentTime) }}
                      onSeeked={e => { if (isSelected) setPreviewT(e.currentTarget.currentTime) }}
                      onError={e => {
                        const tries = videoRetryRef.current[bigSrc] || 0
                        if (tries < 1) {
                          videoRetryRef.current[bigSrc] = tries + 1
                          const el = e.currentTarget
                          setTimeout(() => { try { el.load() } catch { /* 언마운트됐으면 무시 */ } }, 700)
                          return
                        }
                        setVideoLoadErrors(p => ({ ...p, [previewClip.url]: true }))
                      }}
                      onLoadedData={() => { delete videoRetryRef.current[bigSrc]; setPreviewT(0); setVideoLoadErrors(p => { if (!p[previewClip.url]) return p; const n = { ...p }; delete n[previewClip.url]; return n }) }} />
                    {videoLoadErrors[previewClip.url] && (
                      <div style={{
                        position:'absolute', inset:0, display:'flex', alignItems:'center', justifyContent:'center',
                        flexDirection:'column', gap:6, padding:16, textAlign:'center',
                        background:'rgba(0,0,0,.75)', color:'#fca5a5', fontSize:12, fontWeight:600, pointerEvents:'none',
                      }}>
                        ⚠ 이 파일을 재생할 수 없습니다
                        <span style={{fontWeight:400, color:'var(--text-3)', fontSize:11}}>
                          서버에서 파일이 옮겨졌거나 삭제됐을 수 있습니다 — "프록시" 또는 "폴더에서 일괄 가져오기"로 다시 불러오거나, 클립을 삭제하고 다시 배정하세요.
                        </span>
                      </div>
                    )}
                    {bigRow?.finalSource && (
                      <button type="button" onClick={() => setBigPreviewMode(p => ({ ...p, [selCut.id]: bigShowFinal ? 'raw' : 'final' }))}
                        title="큰 화면에 띄울 영상 전환"
                        style={{ position: 'absolute', top: 8, left: 8, zIndex: 4, fontSize: 11, padding: '3px 8px', borderRadius: 6, border: '1px solid rgba(255,255,255,.35)', background: 'rgba(0,0,0,.55)', color: '#fff', cursor: 'pointer' }}>
                        {bigShowFinal ? `▶ 최종 결과 보는 중${bigHasDerived ? '(말풍선·자막 포함)' : ''} — 편집용 클립 보기` : '▶ 편집용 클립 보는 중 — 최종 결과 보기'}
                      </button>
                    )}
                    {/* 2026-11-16: 자막 스타일 토글(기본 텍스트/손글씨, reelStyle.captionStyle)에
                        따라 미리보기도 둘 중 하나를 쓴다 — 손글씨면 ReelCaptionOverlay(Gaegu),
                        기본(텍스트)이면 아래 캔버스(폰트/색/배경 설정 그대로, drawtext와 동일 공식). */}
                    {isSelected && subtitleEnabled && reelStyle.captionStyle === 'handwriting' && !subtitleEditMode && captionVisibleNow && !(bigShowFinal && bigHasDerived) && (
                      <ReelCaptionOverlay text={previewText} fontPx={reelFontPx} y={reelStyle.y} fontReady={gaeguReady} plate={isDialogueSeg(previewText, selCutForText?.dialogue)} />
                    )}
                    {isSelected && subtitleEnabled && !subtitleEditMode && (
                      <button type="button" onClick={() => setSubtitleEditMode(true)} title="클릭하여 자막 수정"
                        style={{ position: 'absolute', top: 8, right: 8, zIndex: 4, fontSize: 11, padding: '3px 8px', borderRadius: 6, border: '1px solid rgba(255,255,255,.35)', background: 'rgba(0,0,0,.55)', color: '#fff', cursor: 'pointer' }}>
                        ✏ 자막 수정
                      </button>
                    )}
                    {isSelected && subtitleEnabled && reelStyle.captionStyle !== 'handwriting' && !subtitleEditMode && !(bigShowFinal && bigHasDerived) && !previewClip?.hasBurnedSubtitle && !selCut.captionBurnedIntoBase && (
                      <div
                        className={s.subtitleDisplay}
                        // 2026-11-16: .subtitleDisplay 클래스 자체가 height:30%로 고정돼 있어서,
                        // 캔버스를 9:16 실제 비율로 고친 뒤에도 화면 아래쪽 30%를 벗어나는 위치는
                        // overflow:hidden에 전부 잘려 안 보였다(성준님 실측: "자막을 아예 못 보게
                        // 됐다") — 세로 위치는 이제 캔버스 내부(drawPreview, H*reelStyle.y)가 전부
                        // 계산하므로, 이 바깥 틀은 영상 전체 높이를 다 덮게 하고(top/height 인라인
                        // 오버라이드) 더는 bottom%로 따로 밀어 올리지 않는다.
                        // 2026-11-24 수정(성준님 실측 제보 — "최종 영상엔 시작카드가 들어가 있는데
                        // 영상 탭 미리보기에선 안 보인다"): 이 wrapper 전체를 captionVisibleNow
                        // (한글 메인 자막이 지금 보여야 하는가)로만 visibility를 껐다/켰다 했는데,
                        // 캔버스 하나에 메인 자막·EN·JA·시작카드·엔딩카드가 전부 같이 그려진다 —
                        // 한글 자막이 안 뜨는 구간(예: captionSegTiming으로 늦게 시작 설정한 경우,
                        // 또는 시작카드만 떠야 하는 0~3초)엔 이 wrapper 자체가 숨겨져서 시작카드·
                        // EN/JA·엔딩카드까지 전부 같이 안 보였다. drawPreview 내부에서 이미 각자
                        // 독립적으로 "그릴지 말지"를 판단해 clearRect 후 필요한 것만 그리므로,
                        // 바깥 wrapper는 항상 보이게 두고 실제 표시 여부는 캔버스 내용에 맡긴다.
                        style={{ top: 0, bottom: 0, height: '100%', pointerEvents: 'none' }}
                      >
                        {/* 2026-11-16: 캔버스 고유 해상도를 실제 미리보기 중인 비율(9:16/16:9)에 맞춤 —
                            전엔 항상 1920×1080(16:9)이라 세로형일 땐 캔버스가 영상 박스의 아래쪽
                            32%만 차지해 세로 위치·글자크기 계산이 완전히 다른 좌표계였다. */}
                        <canvas ref={canvasRef}
                          width={aspectRatio === '16:9' ? 1920 : 1080}
                          height={aspectRatio === '16:9' ? 1080 : 1920}
                          className={s.overlayCanvas} />
                      </div>
                    )}
                    {isSelected && subtitleEnabled && subtitleEditMode && (() => {
                      // editBoxVideoWidth(실제 영상이 화면에 찍히는 CSS 픽셀 폭) 기준으로
                      // drawPreview()·ffmpeg 번인과 같은 비율(W*0.86 세로형/0.80 가로형)을
                      // textarea 줄바꿈 폭으로, fontSize도 같은 축척으로 적용.
                      // 2026-11-16 수정(들쭉날쭉 미리보기 원인 ③): 여기만 죽은 전역 변수
                      // fontSize(실제 최종본엔 안 쓰임)를 보고 있었고, 기준 폭도 세로형인데
                      // 가로형 기준(1920)으로 나눠서 거의 2배 틀어졌었다 — 실제로 번인에 쓰이는
                      // reelFontPx로, 기준 폭도 세로형=1080/가로형=1920(drawPreview의
                      // DEFAULT_REFERENCE_HEIGHT와 같은 축척)으로 교정.
                      const referenceWidth = aspectRatio === '16:9' ? 1920 : 1080
                      const wrapScale = editBoxVideoWidth ? editBoxVideoWidth / referenceWidth : 1
                      const textMaxWidthPx = editBoxVideoWidth
                        ? Math.round(editBoxVideoWidth * (aspectRatio === '16:9' ? 0.80 : 0.86))
                        : null
                      const editFontPx = Math.max(10, Math.round(reelFontPx * wrapScale))
                      return (
                      <div
                        ref={el => {
                          if (!el) return
                          if (!el.parentElement) return
                          const measure = () => setEditBoxVideoWidth(el.parentElement.clientWidth || 0)
                          measure()
                          const ro = new ResizeObserver(measure)
                          ro.observe(el.parentElement)
                          return () => ro.disconnect()
                        }}
                        className={s.subtitleEditBox}
                        style={{
                          bottom: `${subtitlePosition === 'top' ? 21 : subtitlePosition === 'middle' ? 11 : 3}%`,
                          // 16:9에서도 좌우 22%/5% 고정폭을 그대로 쓰면 자막 칸이 좁아 보인다는
                          // 지적(2026-10-21 4차 보완) — 가로형일 때만 좌우 여백을 줄여 폭 확보.
                          ...(aspectRatio === '16:9' ? { left: '8%', right: '8%' } : {}),
                        }}
                        onClick={(e) => e.stopPropagation()}>
                        <textarea
                          ref={textareaRef}
                          className={s.subtitleEditInput}
                          style={textMaxWidthPx ? {
                            width: textMaxWidthPx, maxWidth: '100%', margin: '0 auto', display: 'block',
                            fontSize: editFontPx, fontFamily: `"${font}", sans-serif`, lineHeight: 1.32,
                          } : undefined}
                          rows={1}
                          value={previewText}
                          onChange={e => setPreviewText(e.target.value)}
                          autoFocus
                          placeholder="자막 텍스트 입력... (Enter로 줄바꿈 가능)"
                          onClick={(e) => e.stopPropagation()}
                        />
                        {segsForText.length > 0 && (
                          <>
                            <ReelCaptionTimingBar
                              segs={segsForText}
                              duration={selCut.duration || 0}
                              onCommit={(pairs) => saveCaptionTiming(selCut, pairs)}
                            />
                            <div className={s.reelCaptionHintRow}>
                              <span className={s.reelCaptionHint}>Enter = 줄바꿈 · 막대 끝을 끌어 표시 시간 조절{segsForText.length > 1 ? ` · 구간 ${segsForText.length}개(대사/나레이션)` : ''}</span>
                              {(isReel ? reelOverrides[String(selCut.no)]?.captionSegTiming : selCut.captionSegTiming) && (
                                <button className={s.reelTimingResetBtn}
                                  onClick={(e) => { e.stopPropagation(); revertCaptionTiming(selCut) }}>
                                  자동 타이밍으로 되돌리기
                                </button>
                              )}
                            </div>
                          </>
                        )}
                        <div className={s.subtitleEditControls}>
                          <div className={s.posSelector}>
                            {['top','middle','bottom'].map(pos => {
                              // 릴스는 세로 위치(reelStyle.y — 최종본과 같은 값)에 연결: 하단=기본(인스타 하단 UI 바로 위 안전선) · 중 82% · 상 74%(9/29 2차) — 화면 가운데(인물 영역)로 안 들어가게(9/29 성준님), 슬라이더 65~86%, 안전선 0.88
                              const reelPos = !reelStyle.y ? 'bottom' : reelStyle.y <= 0.78 ? 'top' : 'middle'
                              const active = isReel ? reelPos === pos : subtitlePosition === pos
                              return (
                              <button key={pos}
                                className={`${s.posBtn} ${active ? s.posBtnActive : ''}`}
                                onClick={(e) => { e.stopPropagation(); if (isReel) setReelStyle({ y: pos === 'top' ? 0.74 : pos === 'middle' ? 0.82 : null }); else { set({ subtitlePosition: pos }); flushSave() } }}>
                                {pos === 'top' ? '상단' : pos === 'middle' ? '중앙' : '하단'}
                              </button>
                              )
                            })}
                          </div>
                          {/* 2026-10-09: "완료"는 사람이 "편집 끝났다"고 명시적으로 알리는 순간인데,
                              여태 그냥 모드만 닫고 저장은 평소와 같은 디바운스(3초)에 맡겼음 — 그
                              안에 탭을 옮기면 상태 변경마다 타이머가 계속 reset돼 저장이 영영 안
                              될 수 있었다(성준님 실측: "이동했다가 다시오면 수정한 내용이 보존되어
                              있지 않다"). flushSave()로 디바운스를 건너뛰고 지금 바로 저장한다. */}
                          <button className={s.subtitleDoneBtn} onClick={(e) => { e.stopPropagation(); setSubtitleEditMode(false); flushSave() }}>
                            완료
                          </button>
                        </div>
                      </div>
                      )
                    })()}
                  </div>
                ) : (
                  <div className={s.cutCardVideoEmpty}>
                    <span className={s.mainVideoEmptyIcon}>🎬</span>
                    <span>CUT {selCut.no} 영상 없음</span>
                  </div>
                )}
              </div>
              <div className={s.cutCardMainCol}>
              <div className={s.cutCardHeader}>
                <span className={s.cutCardTitle}>CUT {String(selCut.no).padStart(2,'0')}
                  {/* 2026-10-15: 대본 탭에서만 보이던 ✨SIG 표시를 영상 탭에도 연결 — 같은
                      cut.cutMark 필드를 그대로 읽는다(성준님: "단계마다 시그표시를 보존해서
                      연결되도록"). */}
                  {selCut.cutMark === 'SIGNATURE' && <span title="시그니처 컷" style={{ fontSize: 11, fontWeight: 700, color: '#f0c040', marginLeft: 4 }}>✨SIG</span>}
                  {' '}<span className={s.cutCardTitleDesc}>— {selCut.scene || '씬 미입력'}</span></span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', rowGap: 4, justifyContent: 'flex-end' }}>
                  {/* 2026-10-14: videoMode는 명시 지정(cut.videoMode)·타입 확정(GRAPHIC/CAPCUT/BROLL)일
                      때만 "확정값"(videoModeConfirmed:true)이고, 그 외엔 "대사 유무+정책"만 보고 찍은
                      추측이다. 추측을 드롭다운에 확정값처럼 보여주면 실제와 안 맞아 혼선만 준다는
                      성준님 지적 — 추측일 땐 컷 카드에서 아예 숨기고, 실제 파일 유무(hasVideo, 사실)만
                      보여준다. 집계 "Veo 필요 N컷"은 추측 포함 그대로 유지(기획 참고용으로는 유효). */}
                  {vRow && vRow.videoModeConfirmed && (
                    <select value={vRow.videoMode} onClick={e => e.stopPropagation()}
                      onChange={e => setCutVideoMode(selCut.no, e.target.value)}
                      style={{ fontSize:11, background:'var(--bg-input)', color:'var(--text)', border:'1px solid var(--border)', borderRadius:4, padding:'2px 4px' }}>
                      {VIDEO_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  )}
                  {vRow && !vRow.videoModeConfirmed && !vRow.hasVideo && (
                    <select value="" onClick={e => e.stopPropagation()}
                      onChange={e => e.target.value && setCutVideoMode(selCut.no, e.target.value)}
                      title="제작 방식이 아직 지정 안 됨 — 고르면 다음부턴 확정값으로 표시됩니다"
                      style={{ fontSize:11, background:'none', color:'var(--text-3)', border:'1px dashed var(--border)', borderRadius:4, padding:'2px 4px' }}>
                      <option value="">제작방식 미지정</option>
                      {VIDEO_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                    </select>
                  )}
                  {vRow && (
                    <span style={{ fontSize:11, fontWeight:700, color: vRow.hasVideo ? '#4ade80' : (vRow.videoModeConfirmed && vRow.videoMode === 'veo') ? '#fbbf24' : 'var(--text-3)' }}>
                      {vRow.hasVideo ? '✓ 업로드됨' : !vRow.videoModeConfirmed ? '' : vRow.videoMode === 'veo' ? '· 제작 필요' : vRow.videoMode === 'motion' ? '· 메이킹 탭' : '· 정지'}
                    </span>
                  )}
                  {/* 서버엔 이미 완성본(vRow.hasVideo)이 있는데 로컬 클립 에디터만 비어있는 경우까지
                      "예상 N개 클립 필요"를 띄우면 "업로드됨"과 "필요"가 동시에 보여 모순돼 보인다
                      (2026-09-14, 사용자 지적 — 카드 표시 통일화). 실제로 아무것도 없을 때만 표시. */}
                  {clips.length === 0 && vRow?.hasVideo && (
                    <span className={s.clipEstimateBadge} title="서버에 완성본이 있지만 아직 클립 편집기에 안 불러왔습니다">
                      📥 완성본 있음 — 프록시로 불러오기
                    </span>
                  )}
                  {clips.length === 0 && !vRow?.hasVideo && (() => {
                    // 대본에 실제 SEG 조합(예: "10+8")이 있으면 그 진짜 계획을 쓰고, 없을 때만
                    // 8초 단위 추측으로 폴백(2026-09-14, 사용자 지적: "컷2는 a,b로 구분되는데
                    // 왜 다른 컷은 안 되나" — 아래 클립 슬롯 렌더링과 같은 근거로 통일).
                    const plannedCount = Array.isArray(selCut.segments) ? selCut.segments.length : 0
                    const estCount = plannedCount > 1 ? plannedCount : estimateClipCount(selCut.duration || 5)
                    return estCount > 1 ? (
                      <span className={s.clipEstimateBadge}>
                        💡 예상 {estCount}개 클립 필요 {plannedCount > 1 ? `(대본 SEG: ${selCut.segments.join('+')}초)` : '(8초 기준)'}
                      </span>
                    ) : null
                  })()}
                  {clips.length > 0 && (() => {
                    // 설정 = 대본 DU 기반 계획 길이(scriptParserV3.js 파싱 시 duration으로
                    // 들어오고, 옆 입력칸에서 사람이 고칠 수도 있음). 현재 = 실제로 제작해
                    // 올린 클립들의 합. 둘이 다르면 "제작이 모자라다"가 아니라 "대본이 실제와
                    // 어긋났다"는 신호로 본다(2026-12-05, 성준님 재정의). "확인"은 그 차이를
                    // 보고 의도적으로 유지하기로 했다는 표시 — 그 시점의 현재값을
                    // durationAckAt에 남겨, 이후 클립이 더 바뀌어 현재값이 달라지면 다시
                    // 경고한다. 대본에 반영하려면(=값을 맞추려면) 옆 설정 입력칸을 직접 고치면
                    // 되고, 그러면 아래 입력창 onChange가 durationAckAt을 지운다.
                    const settingSec = selCut.duration || 5
                    const currentSec = clips.reduce((sum, clip) => {
                      if (!clip) return sum
                      const used = clip.useFullDuration ? clip.duration : (clip.trimEnd - clip.trimStart)
                      return sum + (used || 0)
                    }, 0)
                    const mismatch = Math.abs(currentSec - settingSec) > 1
                    const acked = mismatch && selCut.durationAckAt != null && Math.abs(currentSec - selCut.durationAckAt) <= 1
                    return (
                      <span className={`${s.clipTotalLen} ${!mismatch ? s.clipTotalLenOk : (acked ? '' : s.clipTotalLenWarn)}`}
                        style={acked ? { color: 'var(--text-3)' } : undefined}>
                        설정 {settingSec}s / 현재 {currentSec.toFixed(1)}s
                        {mismatch && !acked && (
                          <button type="button" onClick={e => {
                            e.stopPropagation()
                            dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { durationAckAt: currentSec } })
                          }} title="대본(설정)과 다르지만 의도된 차이로 확인 — 실제 길이가 또 바뀌면 다시 경고합니다"
                            style={{ marginLeft: 4, fontSize: 10, padding: '0 4px', borderRadius: 3, border: '1px solid var(--border)', background: 'var(--bg-input)', cursor: 'pointer' }}>
                            ✓확인
                          </button>
                        )}
                        {mismatch && acked && <span title="불일치를 확인하고 설정값을 그대로 유지하기로 함"> · 점검됨</span>}
                      </span>
                    )
                  })()}
                  <div className={s.cutCardDurEdit} onClick={e => e.stopPropagation()}>
                    <label>설정</label>
                    <input type="number" min="1" max="120" step="0.5"
                      value={selCut.duration || 5}
                      onChange={e => {
                        const newDur = parseFloat(e.target.value) || 5
                        dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { duration: newDur, durationAckAt: undefined } })
                      }} />
                    <span>s</span>
                  </div>
                </div>
              </div>
              <div className={s.cutCardBody}>
                {(selCut.dialogue || selCut.narration || selCut.imagePrompt) && (
                  <div className={s.cutCardPromptPreview}>
                    {/* 대사(DL)·나레이션(NR)을 역할별로 정리해 표시 — 원문의 화자 표기·따옴표를 그대로 노출하지 않음(2026-09-27) */}
                    {selCut.dialogue ? splitSpeakerSegments(selCut.dialogue).map((g, i) => <div key={'d' + i}>🗣 {g.speaker ? `${g.speaker}: ` : ''}{g.text}</div>) : null}
                    {/* 연기 텍스트(TTS 탭 트랙 — "어~~, 왔어요??"처럼 말투·길이 지시)는 대사 아래에 표시. 자막 칸에는 넣지 않는다(2026-09-28 성준님) */}
                    {(() => {
                      const tr = state.ttsTabState?.tracks || {}
                      const acted = Object.entries(tr).filter(([k]) => k.startsWith(`${selCut.id}__`)).flatMap(([, v]) => [].concat(v)).map((x) => String(x?.text || '').trim()).find(Boolean)
                      const norm = (v) => String(v || '').replace(/[\s"“”'‘’]/g, '')
                      return acted && norm(acted) !== norm(splitSpeakerSegments(selCut.dialogue || '').map((g) => g.text).join(' '))
                        ? <div style={{ opacity: 0.8 }}>🎭 연기: {acted.replace(/\s{2,}/g, ' ')}</div> : null
                    })()}
                    {selCut.narration ? <div>🎙 나레이션: {stripMeta(selCut.narration)}</div> : null}
                    {!selCut.dialogue && !selCut.narration ? selCut.imagePrompt : null}
                  </div>
                )}

                {/* 2026-09-22: 예전엔 videoMode==='veo'(아직 안 만든 컷)일 때만 VP를 보여줬는데,
                    이미 영상이 만들어진 컷(motion 모드)도 VP를 참고·재생성용으로 볼 수 있어야
                    한다는 지적(성준님: "VP프롬프트도 빠져있잖아") — videoPrompt만 있으면 항상 표시. */}
                {vRow?.videoPrompt && (
                  <div className={s.vpRow} onClick={e => e.stopPropagation()}>
                    {/* 2026-10-09: 이 버튼이 복사하던 videoPrompt는 "유형:"/"후처리(STS):" 같은 한글
                        라벨이 섞인 사람용 요약이라, 그대로 Flow 입력창에 붙여넣을 텍스트가 아니었음
                        (성준님 제보: "그대로 복사해서 입력하면 되는 뜻인가?" → 아니오). 세그 컷이
                        이미 쓰던 clipPrompt(실제 flow-submit.js가 넣는 텍스트)를 비세그 컷도
                        우선 쓰도록 — 없으면(파싱 실패 등) 기존 videoPrompt로 폴백. */}
                    <button className={s.vpCopyBtn}
                      title={vRow.clipPrompt ? 'Flow 입력창에 그대로 붙여넣을 수 있는 실제 생성 프롬프트' : '요약 VP(Flow용 정확한 프롬프트 생성 실패 — 이걸로 대체)'}
                      onClick={() => navigator.clipboard.writeText(vRow.clipPrompt || vRow.videoPrompt)}>
                      {vRow.clipPrompt ? 'Flow용 프롬프트 복사' : 'VP 복사'}
                    </button>
                    <button className={s.vpToggleBtn}
                      onClick={() => setExpandedVP(p => ({ ...p, [selCut.no]: !p[selCut.no] }))}
                      title="클릭해서 전체 프롬프트 펼치기/접기">
                      <span className={expandedVP[selCut.no] ? s.vpTextFull : s.vpTextClamp}>
                        {expandedVP[selCut.no] ? vRow.videoPrompt : vRow.videoPrompt.replace(/\n/g, ' ')}
                      </span>
                      {!expandedVP[selCut.no] && <span className={s.vpMore}> ▸ 전체보기</span>}
                    </button>
                    {vRow.startFrame
                      ? <a className={s.vpStartFrame} href={vRow.startFrame} download={`cut_${String(selCut.no).padStart(2,'0')}_start.jpg`}>
                          🖼 시작 프레임 저장
                        </a>
                      : <span className={s.vpNoStartFrame}>⚠ 시작 프레임 없음(G2 먼저)</span>}
                  </div>
                )}
                {/* 2026-10-14: VP만 보여주고 오디오(BGM/SFX/앰비언스) 설계는 화면에 전혀 안 보였다는
                    지적 — masterCode.audio는 이미 대본 탭에서 컷마다 채워져 있는데 영상 탭에서 그걸
                    확인할 곳이 없었다. 값이 있는 항목만 간단히 한 줄로 보여준다(표시 전용). */}
                {(() => {
                  const audio = selCut.masterCode?.audio || {}
                  const parts = [
                    audio.bgm && `BGM: ${audio.bgm}`,
                    audio.sfx && `효과음: ${audio.sfx}`,
                    audio.ambience && `앰비언스: ${audio.ambience}`,
                    audio.voice && !/^없음$/i.test(audio.voice.trim()) && `음성메모: ${audio.voice}`,
                  ].filter(Boolean)
                  if (!parts.length) return null
                  return (
                    <div onClick={e => e.stopPropagation()}
                      style={{ fontSize: 11, color: 'var(--text-3)', lineHeight: 1.6, padding: '4px 2px', borderTop: '1px solid var(--border)', marginTop: 4 }}>
                      🔊 {parts.join('  ·  ')}
                    </div>
                  )
                })()}

                {/* 클립이 하나라도 있으면 아래 클립별 자막칸으로 통일 — 클립 개수(1개/여러개)에
                    따라 서로 다른 입력 UI가 보이던 비일관성을 없앰(2026-09-14, 사용자 지적:
                    "컷2번처럼 클립별 구분설정이 다른 컷들은 누락돼 보인다"). 클립이 아직
                    하나도 없을 때만 이 자유 텍스트 칸을 보여줌. */}
                {slotCount === 0 && (
                  <div className={s.field} onClick={e => e.stopPropagation()}>
                    <label>컷 자막</label>
                    <textarea rows={2} className={s.captionInput}
                      value={captionText}
                      placeholder="이 컷의 자막 텍스트..."
                      onChange={e => setSubtitles(prev => ({ ...prev, [selCut.id]: e.target.value }))} />
                  </div>
                )}

                {rowCount > 0 && (
                  <div className={s.clipList}>
                    {Array.from({ length: rowCount }, (_, idx) => {
                      const clip = clips[idx]
                      // 클립도 계획도 없는데 자막 구간만 있는 자리 — "영상 파일이 없는 빈 슬롯"이
                      // 아니라 "같은 클립 안에서 순서상 나중에 나오는 자막 구간"이다(2026-09-22).
                      // 업로드/Flow 제출 UI를 보여주면 안 만든 영상이 있는 것처럼 오해를 준다.
                      if (idx >= slotCount) {
                        const seg = cutSegs[idx]
                        return (
                          <div key={idx} className={`${s.clipTrimItem}`}>
                            <div className={s.clipTrimHeader}>
                              <span className={s.clipIdx}>{['①','②','③','④','⑤'][idx] ?? idx + 1}</span>
                              <span className={s.clipName}>자막 구간 {idx + 1} — 같은 영상, 나중 구간</span>
                            </div>
                            <div className={s.clipCaptionRow} onClick={e => e.stopPropagation()}>
                              <span className={s.clipCaptionTime}>
                                {seg ? `${seg.start.toFixed(1)}s~${seg.end.toFixed(1)}s` : ''}
                              </span>
                              <textarea rows={1} className={s.clipCaptionInput}
                                value={seg?.text ?? ''}
                                placeholder="이 구간의 자막..."
                                onChange={e => setClipCaption(idx, e.target.value)} />
                            </div>
                          </div>
                        )
                      }
                      // 대본 SEG 계획은 있는데 아직 파일이 없는 슬롯 — 빈 자리를 그대로 보여준다
                      // (2026-09-14, 사용자 확정 반영: "컷2처럼 다른 컷도 구분돼야").
                      if (!clip) {
                        return (
                          <div key={idx} className={`${s.clipTrimItem} ${s.clipTrimItemEmpty}`}>
                            <div className={s.clipTrimHeader}>
                              <span className={s.clipIdx}>{['①','②','③','④','⑤'][idx] ?? idx + 1}</span>
                              <span className={s.clipName}>세그먼트 {idx + 1} — 파일 없음</span>
                              <span className={s.clipDurLabel}>목표 {plannedSegs[idx] != null ? `${plannedSegs[idx]}s` : '?'}</span>
                              <button className={s.uploadBtnSm} disabled={flowBusy} title="Flow에 시작 프레임·프롬프트를 자동 입력하고 생성·다운로드까지 진행합니다"
                                onClick={e => { e.stopPropagation(); submitToFlow(selCut, idx, clips) }}>
                                {flowRun[`${selCut.id}:${idx}`]?.state === 'running' ? '⏳ 영상 생성 중' : '⚡ 영상 생성'}
                              </button>
                              {flowRun[`${selCut.id}:${idx}`]?.state === 'running' && flowRun[`${selCut.id}:${idx}`]?.jobId && (
                                <button className={s.uploadBtnSm} onClick={e => { e.stopPropagation(); cancelFlow(`${selCut.id}:${idx}`) }}>✋ 취소</button>
                              )}
                              <label className={s.uploadBtnSm}>
                                📁 업로드
                                <input type="file" accept="video/*" hidden
                                  onChange={e => { handleVideoUpload(selCut.id, e.target.files, idx); e.target.value = '' }} />
                              </label>
                            </div>
                            {flowRun[`${selCut.id}:${idx}`] && (
                              <div style={{ fontSize: 11, padding: '2px 8px 6px', color: flowRun[`${selCut.id}:${idx}`].state === 'failed' ? '#f87171' : 'var(--text-3)' }}>
                                {flowRun[`${selCut.id}:${idx}`].state === 'failed' ? '❌ ' : flowRun[`${selCut.id}:${idx}`].state === 'done' ? '✅ ' : '⏳ '}{flowRun[`${selCut.id}:${idx}`].msg}
                              </div>
                            )}
                          </div>
                        )
                      }
                      const usedSec = clip.useFullDuration
                        ? clip.duration
                        : (clip.trimEnd - clip.trimStart)
                      const isClipActive = isSelected && selectedClipIdx === idx
                      return (
                        <div key={idx}
                          className={`${s.clipTrimItem} ${isClipActive ? s.clipTrimItemActive : ''}`}
                          onClick={e => { e.stopPropagation(); setSelectedCutId(selCut.id); setSelectedClipIdx(idx) }}>
                          <div className={s.clipTrimHeader}>
                            <span className={s.clipIdx}>{['①','②','③','④','⑤'][idx] ?? idx+1}</span>
                            <span className={s.clipName}>
                              {clip.name || `로컬파일 ${idx+1}`}
                              <span className={s.clipLabel}> ({String.fromCharCode(97 + idx)})</span>
                            </span>
                            <span className={s.clipDurLabel}>{clip.duration != null ? `${clip.duration}s` : '?'}</span>
                            {clip.createdAt && (
                              <span className={s.clipCreatedAt} title="이 파일의 실제 생성/수정 시각">
                                {formatClipTimestamp(clip.createdAt)}
                              </span>
                            )}
                            {clip.staging && <span className={s.clipStagingBadge} title="서버에 올리는 중...">⏳ 업로드 중</span>}
                            {clip.stageError && <span className={s.clipStageErrorBadge} title={clip.stageError}>⚠ 업로드 실패</span>}
                            {!clip.staging && !clip.stageError && !clip.stagedPath && <span className={s.clipStageErrorBadge}>⚠ 서버 미반영</span>}
                            {clip.ratio && (
                              <span className={`${s.clipRatioBadge} ${clip.ratio !== aspectRatio ? s.clipRatioMismatch : ''}`}
                                title={clip.ratio !== aspectRatio ? `현재 미리보기 모드(${aspectRatio})와 다른 비율입니다` : ''}>
                                {clip.ratio}
                              </span>
                            )}
                            <button className={s.clipDel} onClick={e => { e.stopPropagation(); removeClip(selCut.id, idx) }}>✕</button>
                          </div>
                          <div className={s.clipCaptionRow} onClick={e => e.stopPropagation()}>
                            <span className={s.clipCaptionTime}>
                              {cutClipTimings[idx] ? `${cutClipTimings[idx].start.toFixed(1)}s~${cutClipTimings[idx].end.toFixed(1)}s` : ''}
                            </span>
                            <textarea rows={1} className={s.clipCaptionInput}
                              value={cutSegs[idx]?.text ?? ''}
                              placeholder="이 구간의 자막..."
                              onChange={e => setClipCaption(idx, e.target.value)} />
                          </div>
                          {isClipActive && (
                            <div className={s.clipTrimBody} onClick={e => e.stopPropagation()}>
                              <label className={s.check}>
                                <input type="checkbox"
                                  checked={clip.useFullDuration}
                                  onChange={e => updateClipTrim(selCut.id, idx, {
                                    useFullDuration: e.target.checked,
                                  })} />
                                <span>전체 사용</span>
                              </label>
                              <label className={s.check}>
                                <input type="checkbox"
                                  checked={clip.keepAudio ?? true}
                                  onChange={e => updateClipTrim(selCut.id, idx, { keepAudio: e.target.checked })} />
                                <span>오디오 유지</span>
                              </label>
                              {!clip.useFullDuration && (
                                <div className={s.trimInputs}>
                                  <div className={s.trimField}>
                                    <label>시작</label>
                                    <input type="number" min={0} max={clip.duration || 9999} step={0.1}
                                      value={clip.trimStart}
                                      onChange={e => updateClipTrim(selCut.id, idx, { trimStart: parseFloat(e.target.value) || 0 })} />
                                    <span>s</span>
                                  </div>
                                  <div className={s.trimField}>
                                    <label>종료</label>
                                    <input type="number" min={0} max={clip.duration || 9999} step={0.1}
                                      value={clip.trimEnd}
                                      onChange={e => updateClipTrim(selCut.id, idx, { trimEnd: parseFloat(e.target.value) || 0 })} />
                                    <span>s</span>
                                  </div>
                                </div>
                              )}
                              <span className={s.clipUsedLen}>사용: {usedSec != null ? usedSec.toFixed(1) : '?'}s</span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}
                {videoCandidates[selCut.no]?.length > 0 && (
                  <div className={s.candidateRow} onClick={e => e.stopPropagation()}>
                    <span className={s.candidateLabel}>📁 폴더에서 찾음:</span>
                    {videoCandidates[selCut.no].map(cand => {
                      const already = clips.some(c => c && c.stagedPath === cand.path)
                      return (
                        <button key={cand.name} className={s.candidateBtn} disabled={already}
                          onClick={() => addCandidateClip(selCut.id, selCut.no, cand)}>
                          {already ? `✓ ${cand.name}` : `+ ${cand.name}`}
                        </button>
                      )
                    })}
                  </div>
                )}
                {selCut.pipSegments && (
                  <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 8, margin: '4px 0 8px', fontSize: 11.5, color: 'var(--text-3)' }}>
                    {Object.entries(selCut.pipSegments).map(([segNoStr, spec]) => {
                      const pct = Math.round((spec.bgVolume ?? 0.42) * 100)
                      // 2026-09-18 — PIP 리액션은 이제 컷3/5/7 쪽 클립을 그대로 재사용(재업로드 없음).
                      // 어느 클립을 쓸지 여기서 직접 고른다 — 소스 컷의 클립이 늘어나도(대사 추가 등)
                      // 항상 최신 목록에서 선택 가능.
                      const srcCutNo = spec.pipSourceCutNo ?? spec.target
                      const srcCut = cuts.find(c => c.no === srcCutNo)
                      const srcClips = srcCut ? (videoClips[srcCut.id] || []) : []
                      return (
                        <div key={segNoStr} style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            🎬 PIP 소스 (CUT{srcCutNo})
                            <select value={spec.pipSourceClipIdx ?? ''}
                              onChange={e => {
                                const v = e.target.value === '' ? undefined : parseInt(e.target.value, 10)
                                dispatch({
                                  type: 'UPDATE_CUT', id: selCut.id,
                                  p: { pipSegments: { ...selCut.pipSegments, [segNoStr]: { ...spec, pipSourceCutNo: srcCutNo, pipSourceClipIdx: v, target: undefined, targetSegIdx: undefined } } },
                                })
                              }}>
                              <option value="" disabled>클립 선택…</option>
                              {srcClips.map((c, i) => (
                                <option key={i} value={i} disabled={!c}>
                                  {c ? `클립${i + 1} — ${c.name}` : `클립${i + 1} — 파일 없음`}
                                </option>
                              ))}
                            </select>
                          </label>
                          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            🎚 배경 음량
                            <input type="range" min={0} max={100} step={1} value={pct}
                              onChange={e => {
                                const v = parseInt(e.target.value, 10) / 100
                                dispatch({
                                  type: 'UPDATE_CUT', id: selCut.id,
                                  p: { pipSegments: { ...selCut.pipSegments, [segNoStr]: { ...spec, bgVolume: v } } },
                                })
                              }} />
                            <span style={{ minWidth: 30 }}>{pct}%</span>
                          </label>
                        </div>
                      )
                    })}
                  </div>
                )}
                {/* 나레이션/효과음 배치시간·볼륨 설정 — 예전엔 이 값들을 조절할 UI가 전혀
                    없었고, 서버도 원본 영상의 배경음을 통째로 버리고 나레이션으로 대체해버려서
                    "음악이 아예 안 들리고 나레이션만 크게 입혀졌다"는 신고가 있었다
                    (2026-09-18, 컷20 실측). 세 트랙(배경/나레이션/효과음) 시작시간·음량을
                    각자 따로 조절 가능하게 노출. */}
                {/* 5개 항목이 창을 줄이면 2줄로 접혀서 복잡해 보이던 것 — 각 요소 폭을 줄이고
                    nowrap+가로스크롤로 항상 한 줄에 들어가게 함(2026-09-18 사용자 요청). */}
                <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexWrap: 'nowrap', overflowX: 'auto', gap: 12, alignItems: 'center', margin: '4px 0 8px', fontSize: 11, color: 'var(--text-3)', paddingBottom: 2 }}>
                  <label title="배경음량" style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    🎵
                    <input type="range" min={0} max={100} step={1} value={Math.round((selCut.narrBgVolume ?? 0.35) * 100)} style={{ width: 64 }}
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { narrBgVolume: parseInt(e.target.value, 10) / 100 } })} />
                    <span style={{ minWidth: 22 }}>{Math.round((selCut.narrBgVolume ?? 0.35) * 100)}%</span>
                  </label>
                  <label title="나레이션 시작(초)" style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    🎙⏱
                    {/* 2026-11-24 성준님 지적 — 폭이 좁아 숫자가 잘 안 보임(32px) + 입력창 배경을
                        검은색+흰 글씨로 통일. */}
                    <input type="number" min={0} step={0.1} value={defaultNarrationStart(selCut)}
                      style={{ width: 52, background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '2px 4px' }}
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { narrationStart: parseFloat(e.target.value) || 0 } })} />
                  </label>
                  <label title="나레이션 음량" style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    🎙
                    <input type="range" min={0} max={150} step={5} value={Math.round((selCut.narrationVolume ?? 1) * 100)} style={{ width: 64 }}
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { narrationVolume: parseInt(e.target.value, 10) / 100 } })} />
                    <span style={{ minWidth: 26 }}>{Math.round((selCut.narrationVolume ?? 1) * 100)}%</span>
                  </label>
                  {isReel ? (
                    <span style={{ flexShrink: 0 }}>🔊 효과음은 메이킹 탭 → 최종 영상 조립 표에서 정합니다</span>
                  ) : (<>
                  <label title="효과음 시작(초)" style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    🔊⏱
                    <input type="number" min={0} step={0.1} value={selCut.sfxStart ?? 0} style={{ width: 32 }}
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { sfxStart: parseFloat(e.target.value) || 0 } })} />
                  </label>
                  <label title="효과음 음량" style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
                    🔊
                    <input type="range" min={0} max={150} step={5} value={Math.round((selCut.sfxVolume ?? 1) * 100)} style={{ width: 64 }}
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { sfxVolume: parseInt(e.target.value, 10) / 100 } })} />
                    <span style={{ minWidth: 26 }}>{Math.round((selCut.sfxVolume ?? 1) * 100)}%</span>
                  </label>
                  </>)}
                </div>
                {/* 영어/일본어 자막 "내용" — 사이드바 "자막 디자인 설정"의 영어/일본어 자막 병기
                    토글은 켤지·크기·세로위치만 정할 뿐, 실제 문구를 입력할 칸이 거기 없어서
                    "병기 설정은 있는데 내용 입력창이 없다"는 지적(2026-11-23). 대본 탭 EN/JP
                    입력칸과 같은 cut.subtitleEn/subtitleJa 값을 그대로 공유 — 여기서 고치면
                    대본 탭에도, 대본 탭에서 고치면 여기도 즉시 반영된다. */}
                <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexDirection: 'column', gap: 6, margin: '0 0 8px', fontSize: 11 }}>
                  {/* 2026-11-24 추가(성준님 요청 — "온스크린 자막(한,영,일) 작성 설정") — KR은 cut.dialogue를
                      그대로 편집하는 것과 같다(대본 탭 "대사" 칸과 완전히 같은 값, 별도 필드 아님). EN/JP
                      옆에 나란히 두면 세 언어를 같은 자리에서 한 번에 고칠 수 있다. */}
                  <label title="한국어 자막(=대사, 화면 번인) — 대본 탭 '대사' 칸과 같은 값" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    🇰🇷 KR
                    <input type="text" style={{ flex: 1, fontSize: 11.5, background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }}
                      value={selCut.dialogue || ''}
                      placeholder="한국어 대사/자막 (없으면 비워둠)"
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { dialogue: e.target.value } })} />
                  </label>
                  <label title="영어 자막(화면 번인) — 컷 전체 구간에 한 줄로 표시" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    🇺🇸 EN
                    <input type="text" style={{ flex: 1, fontSize: 11.5, background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }}
                      value={selCut.subtitleEn || ''}
                      placeholder="영어 자막 (없으면 비워둠)"
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { subtitleEn: e.target.value } })} />
                  </label>
                  <label title="일본어 자막(화면 번인) — 컷 전체 구간에 한 줄로 표시" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    🇯🇵 JP
                    <input type="text" style={{ flex: 1, fontSize: 11.5, background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }}
                      value={selCut.subtitleJa || ''}
                      placeholder="일본어 자막 (없으면 비워둠)"
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { subtitleJa: e.target.value } })} />
                  </label>
                </div>
                {/* 목소리 결(register) 수동 지정 + 음성 검수(발음·애드립) — 결과는 영상 저장 직후 자동 실행, 여기서 다시 돌릴 수 있다 */}
                <div onClick={e => e.stopPropagation()} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, margin: '0 0 8px', fontSize: 11, color: 'var(--text-3)' }}>
                  <label title="이 컷의 말투: 자동(한지아가 함께 나오면 친구, 아니면 시청자) / 시청자 대상 / 친한 친구" style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    🎭 말투
                    <select value={selCut.register || ''} style={{ fontSize: 11 }}
                      onChange={e => dispatch({ type: 'UPDATE_CUT', id: selCut.id, p: { register: e.target.value || undefined } })}>
                      <option value="">자동</option>
                      <option value="viewer">시청자 대상(차분)</option>
                      <option value="friend">친한 친구(텐션↑)</option>
                    </select>
                  </label>
                  {String(selCut.dialogue || '').trim() && (
                    <>
                      <button className={s.uploadBtnSm} disabled={!!qaBusy[selCut.no]} onClick={() => runVoiceQa(selCut)}
                        title="raw 폴더의 이 컷 클립을 음성 인식으로 받아 적어 대본과 비교합니다(클립당 ElevenLabs 음성 인식 1회)">
                        {qaBusy[selCut.no] ? '⏳ 검수 중…' : '🎙 음성 검수'}
                      </button>
                      {(() => {
                        const qa = qaSummary(selCut.no)
                        if (!qa) return <span>검수 결과 없음</span>
                        const msgs = (qa.flags || []).filter(f => f.severity !== 'note').map(f => f.message)
                        return (
                          <span title={`대본: ${qa.expected || '(없음)'}\n들림: ${qa.heard || '(없음)'}`}
                            style={{ color: qa.verdict === 'ok' ? 'var(--green, #34d399)' : qa.verdict === 'warn' ? '#fbbf24' : '#f87171', fontWeight: 600 }}>
                            {QA_ICON[qa.verdict]} {qa.verdict === 'ok' ? '통과' : qa.verdict === 'warn' ? '확인 권장' : '재생성 권장'} · 일치율 {Math.round((qa.ratio || 0) * 100)}%
                            {msgs.length > 0 && <span style={{ fontWeight: 400, color: 'var(--text-3)' }}> — {msgs.slice(0, 2).join(' / ')}</span>}
                          </span>
                        )
                      })()}
                    </>
                  )}
                </div>
                <div className={s.videoEmptyBtns} onClick={e => e.stopPropagation()}>
                  <label className={s.uploadBtn}>
                    📁 로컬 업로드
                    <input type="file" accept="video/*" multiple hidden
                      onChange={e => handleVideoUpload(selCut.id, e.target.files)} />
                  </label>
                  <button className={s.proxyBtn} onClick={() => loadFromProxy(selCut)}>
                    🔄 프록시
                  </button>
                  {selCut.cutType === 'YEORI' && slotCount === 0 && (
                    <>
                      <button className={s.proxyBtn} disabled={flowBusy}
                        title="세그 없는 컷: G2 승인 이미지를 시작 프레임으로 Flow에 자동 입력·생성·다운로드합니다"
                        onClick={() => submitToFlow(selCut, 0, clips)}>
                        {flowRun[`${selCut.id}:0`]?.state === 'running' ? '⏳ 영상 생성 중' : '⚡ 영상 생성'}
                      </button>
                      {flowRun[`${selCut.id}:0`]?.state === 'running' && flowRun[`${selCut.id}:0`]?.jobId && (
                        <button className={s.proxyBtn} onClick={() => cancelFlow(`${selCut.id}:0`)}>✋ 취소</button>
                      )}
                      {flowRun[`${selCut.id}:0`] && (
                        <span style={{ fontSize: 11, color: flowRun[`${selCut.id}:0`].state === 'failed' ? '#f87171' : 'var(--text-3)' }}>
                          {flowRun[`${selCut.id}:0`].state === 'failed' ? '❌ ' : flowRun[`${selCut.id}:0`].state === 'done' ? '✅ ' : '⏳ '}{flowRun[`${selCut.id}:0`].msg}
                        </span>
                      )}
                    </>
                  )}
                  <button
                    className={s.composeBtn}
                    disabled={composeStatus[selCut.id] === 'running' || !clips.length}
                    title="여기 있는 클립들을 순서/트림대로 이어붙여 실제 cut_NN.mp4를 만듭니다"
                    style={composeArmed === selCut.id ? { borderColor: '#b45309', color: '#f59e0b' } : undefined}
                    onClick={() => {
                      const madeBy = (vChk?.cuts || []).find(r => r.no === selCut.no)?.madeBy
                      const fromMaking = /^(graphic|imgseq|s2c)/.test(String(madeBy || ''))
                      if (fromMaking && composeArmed !== selCut.id) { setComposeArmed(selCut.id); return }
                      setComposeArmed(null)
                      renderCutClips(selCut)
                    }}>
                    {composeStatus[selCut.id] === 'running' ? '⏳ 합성 중…'
                      : composeArmed === selCut.id ? '⚠ 메이킹 탭 결과를 덮어씀 — 한 번 더 누르면 실행' : '🎬 클립 합성'}
                  </button>
                  <button
                    className={s.ffmpegBtn}
                    disabled={ffmpegStatus[selCut.id] === 'running'}
                    title="이 컷 하나만 나레이션·효과음(+자막 설정)을 입혀 미리 들어봅니다(06_publishing/cut_NN_final.mp4·cut_NN_preview.mp4). 05_video/cut_NN.mp4 원본은 건드리지 않고, 최종본에도 이 결과가 쓰이지 않습니다 — 실제 번인·믹스는 메이킹 탭 최종본 조립이 자막 입력창·타이밍 바에 저장된 값으로 항상 직접 합니다(2026-11-16 개편)"
                    onClick={() => runFfmpegForCut(selCut, false, cutSegs)}>
                    {ffmpegStatus[selCut.id] === 'running' ? '⏳ 처리 중…' : '🔊 컷 단독 미리듣기(최종본에 안 쓰임)'}
                  </button>
                  <label className={s.uploadBtn} title="외부(CapCut/Veo 등)에서 이미 완성한 파일 1개를 바로 올립니다">
                    {up.busy ? '업로드 중…' : '📤 완성본 바로 업로드'}
                    <input type="file" accept="video/mp4,video/*" hidden disabled={up.busy}
                      onChange={e => { const f = e.target.files[0]; if (f) uploadCutVideo(selCut.no, f, up.keepAudio ?? !!selCut.dialogue); e.target.value = '' }} />
                  </label>
                </div>
                {isReel && (
                  <div className={s.ffmpegLog}>
                    릴스는 여기서 소리를 따로 입힐 필요가 없어요 — 나레이션·효과음·BGM 은 메이킹 탭 "최종 영상 조립"이 한 번에 입힙니다. 미리듣기 결과에는 메이킹 자막 효과와 BGM 이 없습니다.
                  </div>
                )}
                {ffmpegLog[selCut.id] && (
                  <div className={s.ffmpegLog}>{ffmpegLog[selCut.id]}</div>
                )}
                {composeLog[selCut.id] && (
                  <div className={s.ffmpegLog}>{composeLog[selCut.id]}</div>
                )}
                {finalPreviewTs[selCut.id] != null && (() => {
                  const padded = String(selCut.no).padStart(2, '0')
                  // 최종 영상 조립이 실제로 쓸 파일 — 메이킹 탭에서 자막·말풍선을 얹었으면 그 파생본(A안, 2026-10-07)
                  const finalRow = (vChk?.cuts || []).find(r => r.no === selCut.no)
                  const finalName = finalRow?.finalSource || `cut_${padded}.mp4`
                  const finalUrl = `${epMediaUrl(episode, 'video')}/${finalName}?t=${finalPreviewTs[selCut.id]}`
                  // 자막 라이브 오버레이는 뺐다(2026-09-18, 사용자 확정: "최종 합성본
                  // 미리보기에서 자막을 빼자" — 위치/크기 조정이 실제로 반영되는 것처럼
                  // 안 보여서 오히려 혼란만 줬음). 메인 화면(위 세그 카드 캔버스 오버레이)
                  // 쪽 자막은 그대로 유지 — 여긴 순수 미리보기 영상만.
                  return (
                    <div className={s.field} style={{ marginTop: 8 }}>
                      {/* 2026-12-04(STS 배선누락 수정과 함께 정정): finalDerived==='final'(STS)은
                          화면·자막과 무관(목소리만 교체) — "자막은 따로 굽지 않습니다"·자막 시작
                          입력 비활성화는 subtitle·overlay(메이킹 탭에서 실제로 화면에 얹은 파생본)
                          일 때만 맞는 말이다. */}
                      <label style={{ color: 'var(--accent, #8b5cf6)' }}>✅ 최종 합성본 — 위 세그 목록은 편집용 원본만 보여줍니다, 실제 저장되는 파일은 이것입니다
                        {(finalRow?.finalDerived === 'subtitle' || finalRow?.finalDerived === 'overlay') ? ` · 메이킹 탭 ${finalRow.finalDerived === 'subtitle' ? '모션 자막' : '손글씨·말풍선'}본(${finalName}) — 최종 영상 조립에 이대로 들어가고 자막은 따로 굽지 않습니다` : ''}
                        {finalRow?.finalDerived === 'final' ? ` · STS 목소리교체본(${finalName}) — 화면은 원본과 동일, 자막은 평소처럼 번인됩니다` : ''}</label>
                      <video key={finalUrl} src={finalUrl} controls style={{ width: '100%', maxHeight: 260, background: '#000', borderRadius: 6 }} />
                      {isReel && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6, flexWrap: 'wrap' }}>
                          <label style={{ margin: 0 }}>이 컷 자막 시작(초)</label>
                          <input type="number" step="0.1" min="0" style={{ width: 70 }} disabled={finalRow?.finalDerived === 'subtitle' || finalRow?.finalDerived === 'overlay'}
                            value={Number(selCut.captionStartSec) || 0}
                            onChange={e => saveCaptionStart(selCut.no, e.target.value)} />
                          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                            {(finalRow?.finalDerived === 'subtitle' || finalRow?.finalDerived === 'overlay')
                              ? '이 컷은 메이킹 탭에서 얹은 자막·말풍선을 그대로 쓰므로 여기 설정은 적용되지 않습니다 — 메이킹 탭에서 조정하세요.'
                              : '최종 영상 조립에서 이 컷 자막이 이 시각부터 뜹니다(이 미리보기 영상에는 자막이 없고, 위 화면 미리보기와 최종본에 반영).'}
                          </span>
                        </div>
                      )}
                    </div>
                  )
                })()}
                {/* 2026-11-11 — "미리듣기 생성" 결과 전용 패널. 여기 보이는 파일은 06_publishing의
                    미리듣기 파일일 뿐이고 05_video/cut_NN.mp4(원본)에는 전혀 반영되지 않는다.
                    자막 설정이 켜져 있었으면 자막까지 구운 cut_NN_preview.mp4를, 아니면
                    나레이션·효과음만 섞은 cut_NN_final.mp4를 보여준다 — "최종 합성본"과 섞여
                    보이지 않게 라벨과 테두리색을 다르게 둠. */}
                {(subtitlePreviewUrl[selCut.id] || narrationPreviewUrl[selCut.id]) && (() => {
                  const pvUrl = subtitlePreviewUrl[selCut.id] || narrationPreviewUrl[selCut.id]
                  return (
                    <div className={s.field} style={{ marginTop: 8 }}>
                      <label style={{ color: '#f59e0b' }}>🔊 미리듣기 전용({subtitlePreviewUrl[selCut.id] ? '나레이션·효과음+자막' : '나레이션·효과음'}) — 05_video 원본은 그대로이며, 실제 번인·믹스는 메이킹 탭 최종본 생성에서 합니다</label>
                      <video key={pvUrl} src={pvUrl} controls
                        style={{ width: '100%', maxHeight: 260, background: '#000', borderRadius: 6, border: '1px solid #f59e0b' }} />
                    </div>
                  )
                })()}
                {videoGenLog[selCut.id] && (
                  <div className={s.aiGenLog}>{videoGenLog[selCut.id]}</div>
                )}
                {up.result?.error && <div className={s.aiGenLog}>❌ {up.result.error}</div>}
                {up.result?.success && <div className={s.ffmpegLog}>✓ {up.result.sizeKB}KB{up.result.keptAudio ? ' · 오디오 유지' : ''}</div>}
              </div>
              <div className={s.cutCardFooter} onClick={e => e.stopPropagation()}>
                <button
                  className={`${s.g4Btn} ${g4Approved[selCut.id] ? s.g4Done : ''}`}
                  title="2026-11-16 개편 — G4 승인은 영상 승인뿐 아니라 '이 컷의 자막이 영상·음성에 맞게 1차 픽스됐다'는 뜻도 포괄한다. 자막은 영상·음성이 나온 뒤 연출에 맞춰 사후 조정하는 공정이라, 위 자막 입력창·타이밍 바에서 고친 값이 이 시점부터 최종본의 기준이 된다(따로 다시 고치지 않으면 그대로 유지)."
                  onClick={() => {
                    const next = !g4Approved[selCut.id]
                    setG4Approved(p => ({ ...p, [selCut.id]: next }))
                    setGPoint(episodeCode, selCut.no, 'g4', next)
                  }}>
                  {g4Approved[selCut.id] ? '✓ G4 취소' : 'G4 승인'}
                </button>
                <button className={s.g4Btn} onClick={() => setDiagCutId(selCut.id)} title="결과를 대본과 대조해 진단하고 프롬프트/대본 수정안을 받습니다">
                  🔍 AI 진단
                </button>
              </div>
              </div>
              </div>
            </div>
          )
        })}
        </div>
      </div>
      </div>
      </div>
    </div>
    {diagCutId && (() => {
      const dc = cuts.find(c => c.id === diagCutId)
      return dc ? <DiagnosisPanel cut={dc} episodeCode={episodeCode} stage="G4" onClose={() => setDiagCutId(null)} /> : null
    })()}
    </div>
  )
}
