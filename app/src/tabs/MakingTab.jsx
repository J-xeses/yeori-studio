import { useState, useEffect, useRef } from 'react'
import { useApp } from '../context/AppContext'
import { resolveEpisodeCode } from '../lib/episodeCode'
import { cutDuration } from '../lib/cutDuration'
import { getGPoint, setGPoint } from '../lib/gpoints'
import { cutDims } from '../lib/videoPolicy'
import EpisodeInfoSidebar from '../components/EpisodeInfoSidebar'
import TabToolbar from '../components/TabToolbar'
import ReelSfxCell from '../components/ReelSfxCell'
import s from './MakingTab.module.css'
import { epMediaUrl, cutMediaUrl } from '../lib/mediaPaths'
import { elSoundEffect, saveGeneratedSfx } from '../lib/api'

const YEORI_SERVER = 'http://localhost:3001'

// PL이 인스타그램 콘텐츠 코드(IG_FD/IG_RL/IG_PT/IG_ST)면 어느 downloads/insta/{content}/
// 하위로 라우팅할지 반환. StudioTab.jsx/VideoTab.jsx에 있는 것과 동일 로직(이 코드베이스의
// 기존 관례대로 작은 순수함수라 탭마다 그대로 복제해서 씀).
function pipelineCodeToInstaContent(plCode) {
  const map = { IG_FD: 'FD', IG_RL: 'RL', IG_PT: 'PT', IG_ST: 'ST' }
  return map[(plCode || '').toUpperCase()] || null
}

// 컷마다 masterCode.pl이 없는 경우를 위한 폴백 — episode.contentType 기준 유추.
function episodeContentTypeToInsta(contentType) {
  const map = { IG_R: 'RL', IG_F: 'FD', IG_P: 'PT', IG_S: 'ST' }
  return map[(contentType || '').toUpperCase()] || null
}

function escapeHtml(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// ── 자동 그래픽 템플릿 ──────────────────────────────────────────────
// 서버 proxy.js의 GRAPHIC_TEMPLATE_MCP / fillTemplateForMcp와 동일한 기본 스타일·텍스트
// 선택 규칙을 유지한다(반드시 동기화). 유형별 "기본 제작 스타일"에서 배경/글자색/폰트/
// 크기/굵기/정렬을 바꾸면 그 값으로 렌더한다.
const DEFAULT_GRAPHIC_STYLE = {
  bg: '#0a0a0a',
  color: '#ffffff',
  fontFamily: "'Noto Sans KR', sans-serif",
  fontSize: 80,
  fontWeight: 700,
  align: 'center',   // 가로: left | center | right
  vAlign: 'center',  // 세로: top | center | bottom
  motion: 'none',    // 정지 그래픽 기본 모션: none | zoom-in | zoom-out | fade | zoom-in-fade
}

const GRAPHIC_MOTIONS = [
  ['none', '없음(정지)'],
  ['zoom-in', '천천히 확대'], ['zoom-out', '천천히 축소'],
  ['fade', '페이드 인'], ['zoom-in-fade', '확대 + 페이드'],
  ['rise', '아래에서 떠오름 (애니)'], ['pop', '팝 인 (애니)'], ['type-in', '타이핑 (애니)'],
]
// 프레임 캡처 경로(서버 ANIMATED_MOTIONS와 동일 유지)
const ANIMATED_GRAPHIC_MOTIONS = new Set(['rise', 'pop', 'type-in', 'word-rise'])

const H_MAP = { left: 'flex-start', center: 'center', right: 'flex-end' }
const V_MAP = { top: 'flex-start', center: 'center', bottom: 'flex-end' }

function buildGraphicHtml(style, mainText, dims) {
  const st = { ...DEFAULT_GRAPHIC_STYLE, ...(style || {}) }
  const w = dims?.w || 1080, h = dims?.h || 1920
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
* { margin:0; padding:0; box-sizing:border-box; }
body {
  width:${w}px; height:${h}px;
  background:${st.bg};
  display:flex; flex-direction:column;
  align-items:${H_MAP[st.align] || 'center'};
  justify-content:${V_MAP[st.vAlign] || 'center'};
  font-family:${st.fontFamily};
  color:${st.color};
}
.main-text {
  font-size:${st.fontSize}px; font-weight:${st.fontWeight};
  text-align:${st.align}; line-height:1.4;
  padding:0 80px;
  white-space:pre-line;
  word-break:keep-all;
}
${graphicAnimCss(st.motion)}
</style>
</head>
<body>
<div class="main-text">${escapeHtml(mainText)}</div>
</body>
</html>`
}

// 미리보기용 애니메이션 CSS (서버 animationCss와 느낌 동일). 정적 모션이면 빈 문자열.
function graphicAnimCss(motion) {
  if (motion === 'type-in') {
    return `.main-text{overflow:hidden;white-space:pre;border-right:.08em solid currentColor;width:max-content;max-width:92%;margin:0 auto;animation:hwType 1.8s steps(40,end) forwards,hwCaret .7s step-end infinite}
@keyframes hwType{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes hwCaret{50%{border-color:transparent}}`
  }
  if (motion === 'pop') {
    return `.main-text{animation:hwPop .8s cubic-bezier(.2,1.3,.4,1) forwards}
@keyframes hwPop{from{opacity:0;transform:scale(.7)}to{opacity:1;transform:scale(1)}}`
  }
  if (motion === 'rise' || motion === 'word-rise') {
    return `.main-text{animation:hwRise 1.6s cubic-bezier(.16,1,.3,1) forwards}
@keyframes hwRise{from{opacity:0;transform:translateY(48px)}to{opacity:1;transform:translateY(0)}}`
  }
  return ''
}

// 서버 extractQuotedLineForMcp와 동일.
function extractQuotedLine(text) {
  const m = String(text || '').match(/"([^"]+)"/)
  return m ? m[1] : ''
}

// 서버 extractCaptionSectionLastLineForMcp와 동일 — CAPCUT 텍스트 컷은 실제 화면
// 문구를 imagePrompt의 "[캡션 ...]" 섹션에 자유 텍스트로 적어두는 관례가 있다.
function extractCaptionSectionLastLine(text) {
  const m = String(text || '').match(/\[캡션[^\]]*\]([\s\S]*?)(?=\n\s*\[|$)/)
  if (!m) return ''
  const lines = m[1].split('\n').map(l => l.trim()).filter(Boolean)
  return lines.length ? lines[lines.length - 1] : ''
}

// 서버 fillTemplateForMcp와 동일한 우선순위로 화면 문구를 고른다:
// subtitle → videoPrompt 따옴표 → imagePrompt "[캡션]" 마지막 줄 → dialogue → narration → scene
function pickCutText(cut) {
  return cut.subtitle
    || extractQuotedLine(cut.videoPrompt)
    || extractCaptionSectionLastLine(cut.imagePrompt)
    || cut.dialogue || cut.narration || cut.scene || ''
}

function fillTemplate(cut, style, dims) {
  return buildGraphicHtml(style, pickCutText(cut), dims)
}

// ── 유형별 기본 제작 스타일 (브라우저 localStorage) ─────────────────────
// 손글씨 오버레이는 "이 컷에 자막을 얹는다"를 대본 CP(cut.subtitle)로 정의하고,
// 그 효과의 시각 스타일(위치/말풍선/색상/데코/화살표/표시 구간)은 유형별로 여기서 한 번만
// 정의한다. 컷마다 따로 편집하지 않는다 — CP 있는 컷은 제작 실행 시 이 스타일로 자동 적용.
const DEFAULT_OVERLAY = {
  enabled: false,
  position: 'top_center', bubble: 'cloud', color: 'white',
  deco: '', arrow: false, arrow_direction: 'down', underline: false,
  timing: 'full', // 'full' | 'first2' | 'first3' | 'first5'
  // 2026-11-03 추가: 글씨 크기, 말풍선 모양 크기(텍스트와 별개), 위치 미세조정(좌우/상하 %),
  // 입력각(말풍선+글씨를 스티커처럼 비스듬히). 전부 기본값=기존 동작과 동일(0 또는 1.0).
  font_size: 64, bubble_scale: 1, offset_x: 0, offset_y: 0, angle: 0,
}
// 메이킹 소재(B-roll/BGM 등) 구하러 가는 외부 사이트 — 생성도구가 아니라 참고/다운로드용
// 링크라 StudioTab의 TOOLS(선택형)와 달리 그냥 새 탭으로 연다(2026-10-21 4차 보완).
const EXTERNAL_TOOLS = [
  { name: 'Pexels', url: 'https://www.pexels.com' },
  { name: 'Pixabay', url: 'https://pixabay.com' },
  { name: 'SellBuyMusic', url: 'https://www.sellbuymusic.com' },
]
const TYPE_STYLE_KEY = 'making_type_styles_v1'
const DEFAULT_TYPE_STYLES = {
  GRAPHIC: { mode: 'auto',   htmlFile: '', style: { ...DEFAULT_GRAPHIC_STYLE }, overlay: { ...DEFAULT_OVERLAY } },
  CAPCUT:  { mode: 'html',   htmlFile: '', style: { ...DEFAULT_GRAPHIC_STYLE }, overlay: { ...DEFAULT_OVERLAY } },
  BROLL:   { mode: 'pexels', htmlFile: '', brollQuery: '', style: { ...DEFAULT_GRAPHIC_STYLE }, overlay: { ...DEFAULT_OVERLAY } },
}

// 컷에서 Pexels 검색어를 뽑는다 — 자동실행에서 BROLL(pexels) 컷마다 사용.
// 우선순위: cut.brollQuery → 컷 프롬프트/장면에서 추출한 영문 키워드. typeDefault는 문맥으로 뒤에 덧붙임.
function deriveBrollKeyword(cut, typeDefault) {
  const explicit = String(cut.brollQuery || '').trim()
  if (explicit) return explicit
  const src = `${cut.videoPrompt || ''} ${cut.scene || ''} ${cut.imagePrompt || ''} ${cut.narration || ''}`
  const words = src
    .replace(/[가-힣]+/g, ' ')
    .replace(/[^a-zA-Z ]+/g, ' ')
    .trim().split(/\s+/)
    .filter(w => w.length > 2 && !['the', 'and', 'for', 'with', 'shot', 'cut', 'scene'].includes(w.toLowerCase()))
  const derived = words.slice(0, 4).join(' ')
  const ctx = String(typeDefault || '').trim()
  if (derived && ctx) return `${derived} ${ctx}`
  return derived || ctx || ''
}

function loadTypeStyles() {
  try {
    const raw = JSON.parse(localStorage.getItem(TYPE_STYLE_KEY) || '{}')
    const out = {}
    for (const t of Object.keys(DEFAULT_TYPE_STYLES)) {
      out[t] = {
        ...DEFAULT_TYPE_STYLES[t], ...(raw[t] || {}),
        style: { ...DEFAULT_TYPE_STYLES[t].style, ...((raw[t] || {}).style || {}) },
        overlay: { ...DEFAULT_TYPE_STYLES[t].overlay, ...((raw[t] || {}).overlay || {}) },
      }
    }
    return out
  } catch {
    return JSON.parse(JSON.stringify(DEFAULT_TYPE_STYLES))
  }
}

// ── 모션 자막(effect) — 손글씨 오버레이와 별개, B-컷 위주 CapCut식 강조 자막 ──
// scripts/yeori_subtitle.py + POST /api/subtitle/render 와 짝. IMPLEMENTED만 활성.
const SUBTITLE_EFFECT_GROUPS = [
  ['기본형', [['fade', 'FADE'], ['slide', 'SLIDE'], ['typer', 'TYPER'], ['pop', 'POP']]],
  ['강조형', [['slam', 'SLAM'], ['glow', 'GLOW'], ['highlight', 'HIGHLIGHT'], ['split', 'SPLIT']]],
]
const SUBTITLE_EFFECT_IMPLEMENTED = new Set(['fade', 'slide', 'typer', 'pop', 'slam', 'glow'])
const SUBTITLE_POSITIONS = [['bottom', '하단'], ['center', '중앙'], ['top', '상단']]
const DEFAULT_SUBTITLE = {
  effect: 'slam',
  style: { font_size: 72, color: '#FFFFFF', position: 'bottom', outline: true },
  entries: [{ text: '', start: 0.3, end: 2.0 }],
}
// 자막 시드 — 대본에서 화면 자막 후보를 끌어와 미리보기가 빈칸이 아니게 한다.
// (사용자가 바로 지우고 실제 문구로 교체 가능. 미리보기 버튼이 "문구 입력하세요"로
//  막히지 않도록 하는 편의 기능.)
// 우선순위: subtitle → IP/VP "자막 오버레이: ..." 따옴표/줄 → 따옴표 인용 →
//           [캡션] 섹션 → 대사 → 나레이션.  "자막 없음" 명시면 시드 안 함.
function subtitleSeed(cut) {
  const ipvp = `${cut.videoPrompt || ''}\n${cut.imagePrompt || ''}`
  if (/자막\s*없음/.test(ipvp) && !cut.subtitle) return ''
  const overlay = ipvp.match(/자막\s*오버레이\s*[:：]\s*"?([^"\n]+?)"?\s*(?:\n|$)/)
  const raw = String(
    cut.subtitle
    || (overlay && overlay[1])
    || extractQuotedLine(cut.videoPrompt)
    || extractQuotedLine(cut.imagePrompt)
    || extractCaptionSectionLastLine(cut.imagePrompt)
    || cut.dialogue || cut.narration || ''
  ).trim()
  if (!raw) return ''
  // 첫 문장 / 최대 32자 — 자막 한 줄 분량
  const first = raw.split(/(?<=[.!?…。])\s|\n/)[0].trim() || raw
  return first.length > 32 ? `${first.slice(0, 32)}…` : first
}
function loadSubtitleCfg(cut) {
  // 2026-11-24 수정(성준님 지적 — "메이킹 탭 자막은 별도 지정 외에는 항상 적용 제외인데,
  // 기본값이 실제 대사·타이밍으로 미리 채워져 있어서 마치 이미 설정된 것처럼 보인다"):
  // 예전엔(아래 subtitleSeed) 대본 대사·나레이션을 VALUE로 바로 채워 넣어, 손 댄 적 없는
  // 컷도 그럴듯한 문구+시간이 입력돼 있는 것처럼 보였다. 이제 사람이 직접 저장한 적 없으면
  // (cut.subtitleCfgSaved 없음) 값 자체는 비워 두고(문구 없음·0.0~0.0·폰트 최소 24px),
  // 시드는 placeholder로만 보여준다(입력창 UI에서 subtitleSeed(cut)를 placeholder로 사용) —
  // 그래야 "아직 아무것도 지정 안 함"이 한눈에 보이고, 실수로 그대로 "합성 시작"을 눌러도
  // 빈 문구·0초 구간이라 눈에 띄는 자막이 찍히지 않는다.
  const base = {
    ...DEFAULT_SUBTITLE,
    style: { ...DEFAULT_SUBTITLE.style, font_size: 24 },
    entries: [{ text: '', start: 0, end: 0 }],
  }
  // 컷에 저장된 값(cut.subtitleCfgSaved)이 있으면 그걸 기본값 위에 덮어씀 — 이전엔 이 함수가
  // 항상 새 기본값(position:'bottom')만 반환해서, 탭 전환/새로고침으로 subtitleCfg(로컬 state)가
  // 초기화될 때마다 "상단으로 바꿨는데 하단으로 되돌아간다"는 문제가 있었음(2026-09-17).
  const saved = cut.subtitleCfgSaved
  if (saved) return { ...base, ...saved, style: { ...base.style, ...(saved.style || {}) } }
  return base
}

const OVERLAY_TIMINGS = [['full', '전체'], ['first2', '앞 2초'], ['first3', '앞 3초'], ['first5', '앞 5초']]
function overlayTimeRange(timing, duration) {
  const d = duration || 5
  if (timing === 'first2') return '0s~2s'
  if (timing === 'first3') return '0s~3s'
  if (timing === 'first5') return `0s~${Math.min(5, d)}s`
  return `0s~${d}s`
}

// 이 탭에서 컷별 [제작 실행] 버튼이 붙는 타입. 그 외(YEORI/PIP 등)는 G2~G5 파이프라인이
// 자동 처리하므로 목록에는 나오되 액션 버튼 없이 "(파이프라인 자동처리)"만 표시한다.
const MANUAL_TYPES = ['GRAPHIC', 'BROLL', 'CAPCUT']

export default function MakingTab() {
  const { state, dispatch } = useApp()
  const { episode, cuts, apiKeys } = state
  const epDims = cutDims(episode || {})   // 이 에피소드 컷 규격 (LF/SF=1920x1080)
  const episodeCode = resolveEpisodeCode(episode)
  const allCuts = [...(cuts || [])].sort((a, b) => a.no - b.no)

  // ── 유형별 기본 제작 스타일(모드 + 기본 HTML 파일 + 자동 템플릿 시각 스타일) ──
  const [typeStyles, setTypeStyles] = useState(loadTypeStyles)
  const [typeStyleOpen, setTypeStyleOpen] = useState(false)
  const updateTypeStyle = (type, patch) => {
    setTypeStyles(prev => {
      const next = {
        ...prev,
        [type]: {
          ...prev[type], ...patch,
          style: { ...prev[type].style, ...(patch.style || {}) },
        },
      }
      try { localStorage.setItem(TYPE_STYLE_KEY, JSON.stringify(next)) } catch { /* noop */ }
      return next
    })
  }
  const styleFor = (type) => typeStyles[type]?.style

  // 컷별 cut_NN.mp4 제작완료 여부(파일 존재 기반, 별도 플래그 저장 없음) — 2초마다
  // 다시 불러와서 캡처/녹화 직후에도 뱃지가 자동으로 갱신되게 한다.
  const [videoStatus, setVideoStatus] = useState({})
  // 컷별 "실제로 쓰일 파일" — { [cutNo]: { file, derived: 'subtitle'|'overlay'|null, mtimeMs } }
  const [finalInfo, setFinalInfo] = useState({})
  useEffect(() => {
    if (!episode?.number) return
    const load = () => {
      fetch(`${YEORI_SERVER}/api/episode-video-status?epNum=${episode.number}`)
        .then(r => r.json())
        .then(data => {
          const next = data.videoByCut || {}
          const fin = data.finalByCut || {}
          setFinalInfo(prev => (JSON.stringify(prev) === JSON.stringify(fin) ? prev : fin))
          // 값이 실제로 바뀔 때만 setState — 2초 폴링이 불필요한 리렌더/미리보기 깜빡임을 만들지 않게
          setVideoStatus(prev => {
            const pk = Object.keys(prev), nk = Object.keys(next)
            if (pk.length === nk.length && nk.every(k => prev[k] === next[k])) return prev
            return next
          })
        })
        .catch(() => {})
    }
    load()
    const id = setInterval(load, 2000)
    return () => clearInterval(id)
  }, [episode?.number])

  // 메이킹 유형(GRAPHIC/BROLL/CAPCUT) 컷도 이제 G4 승인 게이트를 거친다 (2026-09-08).
  // cut_NN.mp4 가 생겨도 자동으로 g4 를 채우지 않는다 — "제작 완료 ≠ 확정".
  // 승인 경로: (사람) 아래 "✅ G4 승인" 버튼 / (에이전트) pipeline-leader.shouldAutoApprove.
  // YEORI 컷은 VideoTab 승인 게이트가 따로 있으므로 여기서 안 건드린다.
  const [gpVer, setGpVer] = useState(0)

  // ── 컷 리뷰 상태 (.making-review.json) — 검수 결과: approved | rejected | pending + 메모 ──
  const [review, setReview] = useState({})          // { [cutNo]: { status, note } }
  const [redoMode, setRedoMode] = useState({})      // { [cutNo]: true } — 재제작 모드 시각 강조
  const [noteDraft, setNoteDraft] = useState({})    // { [cutNo]: string }
  const [makingInfo, setMakingInfo] = useState({})   // { [cutNo]: {method, motion, producedAt} }
  useEffect(() => {
    if (!episode?.number) return
    const load = () => {
      fetch(`${YEORI_SERVER}/api/episode-making-review?epNum=${episode.number}`)
        .then(r => r.json()).then(d => setReview(d.review || {})).catch(() => {})
      fetch(`${YEORI_SERVER}/api/episode-making-status?epNum=${episode.number}`)
        .then(r => r.json()).then(d => {
          const m = {}; (d.cuts || []).forEach(c => { m[c.no] = c }); setMakingInfo(m)
        }).catch(() => {})
    }
    load()
    const id = setInterval(load, 4000)
    return () => clearInterval(id)
  }, [episode?.number])

  const saveReview = async (cutNo, patch) => {
    setReview(p => ({ ...p, [cutNo]: { ...(p[cutNo] || {}), ...patch } }))
    try {
      await fetch(`${YEORI_SERVER}/api/episode-making-review`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo, ...patch }),
      })
    } catch { /* 로컬 상태는 이미 반영됨 */ }
  }

  // 반려(재제작 대기) 상태였던 컷이 실제로 재생산에 성공하면 호출 — 그대로 두면 새 영상이
  // 나와도 "반려 — 재제작 대기" 배지가 안 바뀌는 버그였음(2026-10-21 4차 보완, CUT15 10초→16초
  // 재제작 실측). 승인까진 아니니 'pending'(검토 대기)으로만 되돌린다 — approved로 올리지 않음.
  const clearRejectedReview = (cutNo) => {
    if (review[cutNo]?.status === 'rejected') saveReview(cutNo, { status: 'pending' })
    setRedoMode(p => (p[cutNo] ? { ...p, [cutNo]: false } : p))
  }

  const approveMakingG4 = (cut) => {
    setGPoint(episodeCode, cut.no, 'g4', true); setGpVer(v => v + 1)
    setRedoMode(p => ({ ...p, [cut.no]: false }))
    saveReview(cut.no, { status: 'approved' })
  }
  const revokeMakingG4 = (cut) => {
    setGPoint(episodeCode, cut.no, 'g4', false); setGpVer(v => v + 1)
    saveReview(cut.no, { status: 'pending' })
  }
  // 반려 → 재제작: G4 해제 + review=rejected + 컷 펼치고 재제작 모드 강조
  const rejectAndRedo = (cut) => {
    setGPoint(episodeCode, cut.no, 'g4', false); setGpVer(v => v + 1)
    saveReview(cut.no, { status: 'rejected', note: noteDraft[cut.no] ?? (review[cut.no]?.note || '') })
    setExpandedCutNo(cut.no)
    setRedoMode(p => ({ ...p, [cut.no]: true }))
    if (cut.cutType === 'BROLL') selectBrollCut(cut)
    else if (cut.cutType === 'GRAPHIC' || cut.cutType === 'CAPCUT') selectHtmlCut(cut)
  }

  // ── 어느 컷을 펼쳐 놓았는지(한 번에 하나만). 펼치면서 타입에 맞는 기존 select 함수를
  // 호출해 htmlSource/selectedBrollCutNo/selectedCapcutCutNo 등 기존 상태를 그대로 채운다.
  const [expandedCutNo, setExpandedCutNo] = useState(null)
  // 좌측 EpisodeInfoSidebar에서 컷을 고르면 이 ref로 "전체 컷 목록" 안 해당 행까지 스크롤한다
  // (2026-10-21 4차 보완 — 컷 목록 선택이 우측 상세와 연동 안 되던 문제).
  const cutRowRefs = useRef({})
  const openCut = (cut) => {
    setExpandedCutNo(cut.no)
    if (cut.cutType === 'GRAPHIC') selectHtmlCut(cut)
    else if (cut.cutType === 'BROLL') selectBrollCut(cut)
    else if (cut.cutType === 'CAPCUT') {
      selectCapcutCut(cut)
      if (getCapcutMode(cut.no) === 'html') selectHtmlCut(cut)
    }
    requestAnimationFrame(() => cutRowRefs.current[cut.no]?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }
  const focusCutFromSidebar = (cut) => {
    const type = cut.cutType || 'YEORI'
    if (MANUAL_TYPES.includes(type)) { openCut(cut); return }
    // 자동처리 컷도 스크롤만 하고 끝내면 "이동되나 마나"다(2026-10-22 재점검) — 펼쳐서
    // 카드가 실제로 열리는 것까지 같이 해야 좌측 목록 클릭이 의미가 있다.
    setExpandedCutNo(cut.no)
    requestAnimationFrame(() => cutRowRefs.current[cut.no]?.scrollIntoView({ behavior: 'smooth', block: 'center' }))
  }
  const toggleCut = (cut) => {
    const willOpen = expandedCutNo !== cut.no
    if (!willOpen) { setExpandedCutNo(null); return }
    openCut(cut)
  }
  // 탭 진입 시 전부 닫혀있으면 폐쇄적으로 느껴진다는 지적(2026-09-17) — 첫 제작 대상 컷을
  // 자동으로 펼쳐서 클릭 없이 바로 보이게 함. 한 번만(사람이 다른 컷을 직접 골랐으면 존중).
  const autoExpandedRef = useRef(false)
  useEffect(() => {
    if (autoExpandedRef.current) return
    const firstManual = allCuts.find(c => MANUAL_TYPES.includes(c.cutType || 'YEORI'))
    if (!firstManual) return
    autoExpandedRef.current = true
    openCut(firstManual)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allCuts.length])

  const copyPath = (p) => { try { navigator.clipboard?.writeText(p) } catch { /* noop */ } }

  // ── 소스 검색(Pexels): BROLL 컷 인라인 패널과, 맨 아래 "직접 다운로드" 접이식
  // 카드가 공유한다. 한 번에 컷 하나만 펼쳐지므로 검색 상태를 공유해도 충돌 없음.
  const [sourceQuery, setSourceQuery] = useState('')
  const [sourceType, setSourceType] = useState('all')
  const [sourceOrientation, setSourceOrientation] = useState('portrait')
  const [sourceTargetCutNo, setSourceTargetCutNo] = useState(null)
  const [sourceSearching, setSourceSearching] = useState(false)
  const [sourceError, setSourceError] = useState(null)
  const [sourceResults, setSourceResults] = useState([])
  const [sourceDownloading, setSourceDownloading] = useState({})
  const [sourceDownloaded, setSourceDownloaded] = useState({})
  const [legacySourceOpen, setLegacySourceOpen] = useState(false)

  const searchSources = async () => {
    if (!sourceQuery.trim()) return
    setSourceSearching(true)
    setSourceError(null)
    setSourceResults([])
    try {
      const params = new URLSearchParams({
        q: sourceQuery, type: sourceType, orientation: sourceOrientation,
        page: '1', perPage: '15',
      })
      const res = await fetch(`${YEORI_SERVER}/api/source-search?${params}`)
      const data = await res.json()
      if (!res.ok) { setSourceError(data.error || '검색 실패'); return }
      setSourceResults(data.results || [])
    } catch (e) {
      setSourceError(`서버 연결 실패: ${e.message}`)
    } finally {
      setSourceSearching(false)
    }
  }

  // 맨 아래 접이식 카드 전용 — 검색 결과를 making/source/에 원본 그대로 저장(기존 동작 유지).
  const downloadSource = async (item) => {
    if (sourceTargetCutNo == null || !episode.number) return
    setSourceDownloading(prev => ({ ...prev, [item.id]: true }))
    try {
      const ext = item.type === 'video' ? 'mp4' : 'jpg'
      const filename = `${item.id}.${ext}`
      const res = await fetch(`${YEORI_SERVER}/api/source-download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.downloadUrl, cutNo: sourceTargetCutNo, epNum: episode.number, filename }),
      })
      const data = await res.json()
      if (!res.ok) { setSourceDownloaded(prev => ({ ...prev, [item.id]: { error: data.error || '다운로드 실패' } })); return }
      setSourceDownloaded(prev => ({ ...prev, [item.id]: data }))
    } catch (e) {
      setSourceDownloaded(prev => ({ ...prev, [item.id]: { error: `서버 연결 실패: ${e.message}` } }))
    } finally {
      setSourceDownloading(prev => ({ ...prev, [item.id]: false }))
    }
  }

  // ── GRAPHIC(및 CAPCUT의 HTML 캡처 모드) 공용 상태 ─────────────────────────
  const [selectedCutNo, setSelectedCutNo] = useState(null)
  const [htmlSource, setHtmlSource] = useState('')
  const [previewHtml, setPreviewHtml] = useState('')
  const [duration, setDuration] = useState(5)
  const [capturing, setCapturing] = useState(false)
  const [captureResult, setCaptureResult] = useState(null)

  // ── 사진 시퀀스(크로스페이드/켄번즈 줌) — 2026-09-30 신설, IG_R02 컷1/5 재작업 계기.
  // GRAPHIC/CAPCUT 자동 템플릿(단색 배경 텍스트카드)로는 "사진 배경 + 자막" 조합이
  // 안 돼서(배경이 무조건 flat color), 실제 사진 여러 장을 크로스페이드+줌으로 이어
  // 붙이는 별도 제작 경로. /api/image-sequence-cut(서버) 재사용.
  const [seqImages, setSeqImages] = useState([]) // 에피소드 전체 02_images 목록 [{cutNo, url}]
  const [seqSelected, setSeqSelected] = useState([]) // 이 컷에 쓸 파일명, 고른 순서대로
  const [seqEffect, setSeqEffect] = useState('auto')
  const [seqFit, setSeqFit] = useState('cover') // cover=꽉채우기(크롭) · contain=전체보이기(레터박스, 스크린샷용)
  const [seqAudioList, setSeqAudioList] = useState([]) // 03_audio/ 파일 목록
  const [seqAudio, setSeqAudio] = useState('') // 나레이션으로 합칠 파일명(선택), ''=없음
  const [seqBusy, setSeqBusy] = useState(false)
  const [seqResult, setSeqResult] = useState(null)

  // 캡처 자체는 헤드리스 화면 녹화라 무음 — cut_NN_nr.mp3(나레이션) 컨벤션이 있으면
  // 자동으로 골라주고, 아니면 목록에서 직접 고르게 한다(2026-09-30, 컷5 재작업 중 발견:
  // 켄번즈 줌만 되고 나레이션이 안 붙어 있었음).
  const fetchSeqAudio = async (cutNo, saved) => {
    if (!episode?.number) return
    try {
      const res = await fetch(`${YEORI_SERVER}/api/scan-audio?ep=${episode.number}`)
      const data = await res.json()
      const files = data.files || []
      setSeqAudioList(files)
      const padded = String(cutNo).padStart(2, '0')
      const guess = files.find(f => f === `cut_${padded}_nr.mp3`) || ''
      setSeqAudio(saved != null && (saved === '' || files.includes(saved)) ? saved : guess)
    } catch { /* noop */ }
  }

  const fetchSeqImages = async () => {
    if (!episode?.number) return
    try {
      const res = await fetch(`${YEORI_SERVER}/api/scan-images?ep=${episode.number}`)
      const data = await res.json()
      setSeqImages((data.images || []).map(img => ({ ...img, url: `${YEORI_SERVER}${img.url}` })))
    } catch { /* noop */ }
  }

  const toggleSeqImage = (file) => {
    setSeqSelected(prev => prev.includes(file) ? prev.filter(f => f !== file) : [...prev, file])
    setSeqResult(null)
  }

  // preview=true(기본): 05_video/_manual_work/에만 렌더 — 여러 조합 시험 후 마음에 든
  // 것만 preview=false로 다시 눌러 실제 cut_NN.mp4를 확정한다.
  const runImageSequence = async (cut, preview = true) => {
    if (!episode.number || !seqSelected.length) return
    setSeqBusy(true)
    setSeqResult(null)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/image-sequence-cut`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number, cutNo: cut.no, images: seqSelected, duration, effect: seqEffect, fit: seqFit,
          audioFile: seqAudio || undefined, preview,
        }),
      })
      const data = await res.json()
      if (!res.ok) { setSeqResult({ error: data.error || '제작 실패' }); return }
      setSeqResult({ ...data, _ts: Date.now() })
      // 확정하면 "이 컷을 어떻게 만들었는지"를 컷에 남긴다 — 자동실행·리더가 같은 연출로 재현하고,
      // 다음에 열었을 때 고른 사진·효과가 그대로 보인다.
      if (!preview) {
        dispatch({ type: 'UPDATE_CUT', id: cut.id, p: {
          duration, imageSeq: { images: seqSelected, effect: seqEffect, fit: seqFit, audio: seqAudio || '' },
        } })
      }
    } catch (e) {
      setSeqResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setSeqBusy(false)
    }
  }

  const selectCut = (cut) => {
    setSelectedCutNo(cut.no)
    setHtmlSource(fillTemplate(cut, styleFor(cut.cutType), epDims))
    setPreviewHtml('')
    setCaptureResult(null)
    setDuration(cutDuration(cut))
    setSeqSelected(Array.isArray(cut.imageSeq?.images) ? cut.imageSeq.images : [])
    if (cut.imageSeq?.effect) setSeqEffect(cut.imageSeq.effect)
    if (cut.imageSeq?.fit) setSeqFit(cut.imageSeq.fit)
    setSeqResult(null)
    setOverwriteArmed(null)
    fetchSeqImages()
    fetchSeqAudio(cut.no, cut.imageSeq?.audio)
  }

  // [제작 실행] — 편집기의 현재 HTML을 그대로 캡처한다(/api/graphic-capture).
  // 자동 템플릿이면 fillTemplate(서버 fillTemplateForMcp와 동일 로직 + 유형별 스타일)
  // 결과가, 목업 파일을 골랐으면 그 파일 전체가 htmlSource에 들어 있고, 서버가
  // .phone-wrap 다중 컷이면 이 컷만 isolate한 뒤 캡처한다. MCP make_graphic_cut은
  // /api/make-graphic-cut(별도)로 남는다.
  // 자동 템플릿(검은 배경 텍스트카드)으로 "이미 만든 컷"을 덮어쓰려 할 때 한 번 더 누르게 한다.
  // 2026-10-07 실측: 사진 시퀀스로 확정해둔 컷1에서 길이만 5초로 바꾸려고 [제작 실행]을
  // 눌렀더니 사진 컷이 텍스트카드로 통째로 바뀌었다 — 길이 칸이 두 제작 방식에 공용이라 생긴 함정.
  const [overwriteArmed, setOverwriteArmed] = useState(null) // cutNo | null
  const [mockAlign, setMockAlign] = useState('center')       // 목업 HTML 캡처 시 휴대폰 위치: center | top
  const captureGraphic = async () => {
    if (selectedCutNo == null || !episode.number) return
    const cut = allCuts.find(c => c.no === selectedCutNo)
    const isAuto = selectedHtmlFile === '__auto__'
    if (isAuto && videoStatus[selectedCutNo] && overwriteArmed !== selectedCutNo) {
      setOverwriteArmed(selectedCutNo)
      return
    }
    setOverwriteArmed(null)
    setCapturing(true)
    setCaptureResult(null)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/graphic-capture`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          html: htmlSource, cutNo: selectedCutNo, epNum: episode.number, duration,
          motion: styleFor(cut?.cutType)?.motion || 'none',
          selfText: isAuto, align: isAuto ? undefined : mockAlign,
        }),
      })
      const data = await res.json()
      if (!res.ok) { setCaptureResult({ error: data.error || '제작 실패' }); return }
      setCaptureResult({ ...data, _ts: Date.now() })
      clearRejectedReview(selectedCutNo)
      // 다른 방식(텍스트카드·목업 캡처)으로 다시 만들었으니 사진 시퀀스 레시피는 지운다
      if (cut) dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { duration, imageSeq: null } })
      // 대본 CP가 있고 유형별 손글씨 오버레이가 켜져 있으면 이어서 자동 합성.
      if (cut && cut.subtitle && typeStyles[cut.cutType]?.overlay?.enabled) {
        await runOverlay(cut)
      }
    } catch (e) {
      setCaptureResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setCapturing(false)
    }
  }

  // ── BROLL: 소스 = "Pexels 검색"(다운로드→FFmpeg 규격화) 또는 "화면 녹화" ─────────
  const [brollSourceMode, setBrollSourceMode] = useState({}) // { [cutNo]: 'pexels' | 'record' }
  const getBrollSourceMode = (n) => brollSourceMode[n] || typeStyles.BROLL.mode

  const [selectedBrollCutNo, setSelectedBrollCutNo] = useState(null)
  const [brollUrl, setBrollUrl] = useState('')
  const [brollQuality, setBrollQuality] = useState('medium')
  const [brollRegionMode, setBrollRegionMode] = useState('full')
  const [brollRegion, setBrollRegion] = useState({ x: 0, y: 0, w: 1920, h: 1080 })
  const [brollTargetDuration, setBrollTargetDuration] = useState(5)
  const [brollTrimMode, setBrollTrimMode] = useState('end')
  const [brollRecording, setBrollRecording] = useState(false)
  const [brollBusy, setBrollBusy] = useState(false)
  const [brollResult, setBrollResult] = useState(null)
  const [brollCountdown, setBrollCountdown] = useState(null)

  // ── "윈도우 녹화 구조" — 검색 메타(카테고리/주제어/제목) + 검색용 브라우저 창 (2026-09-17) ──
  // 자동화로 영상을 찾는 게 아니라, 사람이 직접 브라우저에서 검색·재생하며 화면 녹화할 대상을
  // 고르는 용도. 검색 메타는 다음 검색창을 채우는 용도 + 나중에 참고용으로 보존.
  const [brollSearchCategory, setBrollSearchCategory] = useState('')
  const [brollSearchKeyword, setBrollSearchKeyword] = useState('')
  const [brollSearchTitle, setBrollSearchTitle] = useState('')
  const [brollBrowserOpening, setBrollBrowserOpening] = useState(false)
  const openRecordingBrowser = async () => {
    const q = [brollSearchCategory, brollSearchKeyword, brollSearchTitle].filter(Boolean).join(' ').trim()
    setBrollBrowserOpening(true)
    try {
      const r = await fetch(`${YEORI_SERVER}/api/open-recording-browser`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      })
      const d = await r.json()
      if (!r.ok) setBrollResult({ error: d.error || '브라우저 열기 실패' })
    } catch (e) {
      setBrollResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setBrollBrowserOpening(false)
    }
  }

  // Pexels 소스로 BROLL 컷 제작
  const [brollPexelsPick, setBrollPexelsPick] = useState({})       // { [cutNo]: item }
  const [brollDownloading, setBrollDownloading] = useState({})     // { [cutNo]: bool }
  const [brollDownloadResult, setBrollDownloadResult] = useState({}) // { [cutNo]: data | { error } }

  const selectBrollCut = (cut) => {
    setSelectedBrollCutNo(cut.no)
    setBrollUrl('')
    setBrollTargetDuration(cutDuration(cut))
    setBrollResult(null)
  }

  // 전체화면 모드는 녹화가 시작되는 순간 화면 맨 위에 있는 창을 그대로 찍는다.
  // 버튼을 누른 직후엔 이 브라우저 탭 자체가 최상단이므로, 곧장 gdigrab을
  // 띄우면 사람이 대상 창으로 전환하기 전에 녹화가 시작돼버린다. 그래서
  // 실제 API 호출 전에 3초 카운트다운을 넣어 전환할 시간을 준다.
  const startBrollRecording = () => {
    if (selectedBrollCutNo == null || !episode.number || brollCountdown != null) return
    setBrollResult(null)
    setBrollCountdown(3)
    let remaining = 3
    const tick = setInterval(() => {
      remaining -= 1
      if (remaining <= 0) {
        clearInterval(tick)
        setBrollCountdown(null)
        doStartBrollRecording()
      } else {
        setBrollCountdown(remaining)
      }
    }, 1000)
  }

  const doStartBrollRecording = async () => {
    setBrollBusy(true)
    setBrollResult(null)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/recording/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutNo: selectedBrollCutNo,
          options: { fps: 30, quality: brollQuality, region: brollRegionMode === 'custom' ? brollRegion : null },
          broll: { epNum: episode.number, targetDuration: brollTargetDuration, trimMode: brollTrimMode },
        }),
      })
      const data = await res.json()
      if (!res.ok) { setBrollResult({ error: data.error || '녹화 시작 실패' }); return }
      setBrollRecording(true)
    } catch (e) {
      setBrollResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setBrollBusy(false)
    }
  }

  const stopBrollRecording = async () => {
    setBrollBusy(true)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/recording/stop`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) { setBrollResult({ error: data.error || '녹화 종료 실패' }); return }
      setBrollResult(data)
    } catch (e) {
      setBrollResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setBrollRecording(false)
      setBrollBusy(false)
    }
  }

  // Pexels 검색 결과 하나를 골라 그 URL로 BROLL 컷을 만든다 —
  // POST /api/download-broll-cut(다운로드 → 앞부분 trim → 1080x1920 스케일+패딩 →
  // downloads/video/ep{N}/cut_{NN}.mp4). /api/mcp/download-broll-cut(원격 브리지, Bearer
  // 인증)과 동일 로직을 공유하는 무인증 로컬용 라우트.
  const runBrollDownload = async (cut) => {
    const pick = brollPexelsPick[cut.no]
    if (!pick || !episode.number) return
    setBrollDownloading(p => ({ ...p, [cut.no]: true }))
    setBrollDownloadResult(p => ({ ...p, [cut.no]: null }))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/download-broll-cut`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number,
          cutNo: cut.no,
          videoUrl: pick.downloadUrl,
          duration: brollTargetDuration || cutDuration(cut),
        }),
      })
      const data = await res.json()
      if (!res.ok) { setBrollDownloadResult(p => ({ ...p, [cut.no]: { error: data.error || '다운로드 실패' } })); return }
      setBrollDownloadResult(p => ({ ...p, [cut.no]: data }))
      clearRejectedReview(cut.no)
    } catch (e) {
      setBrollDownloadResult(p => ({ ...p, [cut.no]: { error: `서버 연결 실패: ${e.message}` } }))
    } finally {
      setBrollDownloading(p => ({ ...p, [cut.no]: false }))
    }
  }

  // ── CAPCUT: 두 가지 제작 방식(HTML 캡처 / CapCut 데스크톱 녹화) ──────────────
  const [capcutMode, setCapcutMode] = useState({}) // { [cutNo]: 'html' | 'record' }
  const getCapcutMode = (cutNo) => capcutMode[cutNo] || typeStyles.CAPCUT.mode

  const [selectedCapcutCutNo, setSelectedCapcutCutNo] = useState(null)
  const [capcutStatus, setCapcutStatus] = useState(null)
  const [capcutChecking, setCapcutChecking] = useState(false)
  const [capcutTargetDuration, setCapcutTargetDuration] = useState(5)
  const [capcutTrimMode, setCapcutTrimMode] = useState('end')
  const [capcutRecording, setCapcutRecording] = useState(false)
  const [capcutBusy, setCapcutBusy] = useState(false)
  const [capcutResult, setCapcutResult] = useState(null)

  // ── CAPCUT: 시나리오 자동 녹화 (screen-scenario/run.js 연결) ──
  const [scenarioList, setScenarioList] = useState([])          // [{file,id,note,matched,...}]
  const [scenarioSel, setScenarioSel] = useState({})            // { [cutNo]: file }
  const [scenarioRunning, setScenarioRunning] = useState(null)  // 실행 중 cutNo
  const [scenarioLog, setScenarioLog] = useState({})            // { [cutNo]: "..." }
  const [scenarioVideo, setScenarioVideo] = useState({})        // { [cutNo]: url }
  const [scenarioVerify, setScenarioVerify] = useState({})      // { [cutNo]: {url, peak} } 내용 검증 썸네일

  const loadScenarios = async (cutNo) => {
    if (episode?.number == null) return
    try {
      const r = await fetch(`${YEORI_SERVER}/api/screen-scenario/list?epNum=${episode.number}&cutNo=${cutNo}`)
      const d = await r.json()
      setScenarioList(d.scenarios || [])
      const m = (d.scenarios || []).find(s => s.matched)
      if (m && !scenarioSel[cutNo]) setScenarioSel(p => ({ ...p, [cutNo]: m.file }))
    } catch { /* noop */ }
  }

  const runScreenScenario = async (cut) => {
    const file = scenarioSel[cut.no] || scenarioList.find(s => s.matched)?.file
    if (!file || episode?.number == null) return
    setScenarioRunning(cut.no)
    setScenarioLog(p => ({ ...p, [cut.no]: '' }))
    setScenarioVideo(p => ({ ...p, [cut.no]: null }))
    setScenarioVerify(p => ({ ...p, [cut.no]: null }))
    const append = (line) => setScenarioLog(p => ({ ...p, [cut.no]: ((p[cut.no] || '') + line + '\n').slice(-4000) }))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/screen-scenario`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo: cut.no, scenarioFile: file }),
      })
      const reader = res.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        const parts = buf.split('\n\n'); buf = parts.pop()
        for (const part of parts) {
          const line = part.replace(/^data: /, '').trim()
          if (!line) continue
          let ev; try { ev = JSON.parse(line) } catch { continue }
          if (ev.type === 'start') append(`▶ ${ev.cmd}`)
          else if (ev.type === 'log') append(ev.line)
          else if (ev.type === 'result') append(`📄 ${ev.outPath || ''}`)
          else if (ev.type === 'done') {
            if (ev.ok) {
              append(`✅ 완료 — 내용 검증 통과${ev.verify?.peak ? ` (프레임 ${Math.round(ev.verify.peak / 1024)}KB)` : ''}`)
              setScenarioVideo(p => ({ ...p, [cut.no]: ev.videoUrl }))
              if (ev.verifyUrl) setScenarioVerify(p => ({ ...p, [cut.no]: { url: ev.verifyUrl, peak: ev.verify?.peak } }))
              clearRejectedReview(cut.no)
            } else append(`❌ ${ev.error}`)
            // cut_NN.mp4 는 videoStatus 2초 폴링이 "제작됨"으로 잡는다. G4 승인은 별도(승인 버튼).
          }
        }
      }
    } catch (e) {
      append(`❌ ${e.message}`)
    } finally {
      setScenarioRunning(null)
    }
  }

  // ── CapCut 웹 세미오토 (CDP 9222 — 편집만 자동, 내보내기는 수동) ──
  const [cdpStatus, setCdpStatus] = useState(null)      // { cdpUp, editors:[{url,title}] }
  const [cdpChecking, setCdpChecking] = useState(false)
  const [semiPoints, setSemiPoints] = useState({})       // { [cutNo]: "0:0,1.7:50,3.3:100" }
  const [semiTransition, setSemiTransition] = useState({})
  const [semiBusy, setSemiBusy] = useState({})
  const [semiResult, setSemiResult] = useState({})
  const checkCdp = async () => {
    setCdpChecking(true)
    try {
      const r = await fetch(`${YEORI_SERVER}/api/capcut-cdp`)
      setCdpStatus(await r.json())
    } catch (e) {
      setCdpStatus({ cdpUp: false, error: e.message })
    } finally { setCdpChecking(false) }
  }
  // ── 스튜디오 소스 → 컷 (Flow/Higgsfield/Veo 산출물이나 임의 로컬 파일 → cut_NN.mp4) ──
  const [s2cPath, setS2cPath] = useState({})
  const [s2cFit, setS2cFit] = useState({})
  const [s2cMotion, setS2cMotion] = useState({})
  const [s2cTrimStart, setS2cTrimStart] = useState({})
  const [s2cBusy, setS2cBusy] = useState({})
  const [s2cResult, setS2cResult] = useState({})
  const [s2cScan, setS2cScan] = useState(null)
  const [s2cScanBusy, setS2cScanBusy] = useState(false)
  const scanSources = async () => {
    if (!episode?.number) return
    setS2cScanBusy(true)
    try {
      const r = await fetch(`${YEORI_SERVER}/api/source-scan?epNum=${episode.number}`)
      const d = await r.json()
      setS2cScan(Array.isArray(d.items) ? d.items : [])
    } catch { setS2cScan([]) } finally { setS2cScanBusy(false) }
  }
  const runSourceToCut = async (cut) => {
    const srcPath = String(s2cPath[cut.no] ?? cut.sourcePath ?? '').trim()
    if (!srcPath || !episode?.number) return
    setS2cBusy(p => ({ ...p, [cut.no]: true }))
    setS2cResult(p => ({ ...p, [cut.no]: null }))
    try {
      const r = await fetch(`${YEORI_SERVER}/api/source-to-cut`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number, cutNo: cut.no, srcPath,
          duration: selectedCutNo === cut.no ? duration : cutDuration(cut),
          trimStart: s2cTrimStart[cut.no] || '',
          trimMode: 'start',
          motion: s2cMotion[cut.no] || cut.motion || 'none',
          fit: s2cFit[cut.no] || 'cover',
        }),
      })
      const data = await r.json()
      setS2cResult(p => ({ ...p, [cut.no]: r.ok ? data : { error: data.error || '실패' } }))
      // 제작 성공 시 원본 소스 경로를 컷에 영구 저장 — 이전엔 s2cPath(로컬 state)뿐이라
      // 새로고침하면 "원본 경로"가 사라져 보였음(2026-09-17 사용자 지적).
      if (r.ok) dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { sourcePath: srcPath, imageSeq: null } })
      if (r.ok && cut.subtitle && typeStyles[cut.cutType]?.overlay?.enabled) await runOverlay(cut)
    } catch (e) {
      setS2cResult(p => ({ ...p, [cut.no]: { error: `서버 연결 실패: ${e.message}` } }))
    } finally {
      setS2cBusy(p => ({ ...p, [cut.no]: false }))
    }
  }

  const renderSourceToCutPanel = (cut) => {
    const s2cVal = s2cPath[cut.no] ?? cut.sourcePath ?? ''
    const isVideoGuess = /\.(mp4|mov|mkv|avi|webm|m4v)$/i.test(s2cVal)
    return (
      <div className={s.subPanel}>
        <div className={s.settingLabel}>스튜디오 소스로 컷 만들기 (이미지·영상 → cut_{String(cut.no).padStart(2, '0')}.mp4)</div>
        <div className={s.emptyHint}>
          스튜디오에서 만든 “약간 움직이는 초상 클립”·합성 이미지나 임의 로컬 파일을 컷 규격(1080×1920)으로 확정합니다.
          영상은 트림, 이미지는 모션(줌/페이드)을 얹습니다. CP가 있으면 손글씨까지 이어집니다.
        </div>
        <div className={s.urlRow}>
          <input className={s.urlInput} value={s2cVal}
            placeholder="파일 경로 (절대경로 또는 downloads/... 상대경로)"
            onChange={e => setS2cPath(p => ({ ...p, [cut.no]: e.target.value }))} />
          <button className={s.previewBtn} disabled={s2cScanBusy} onClick={scanSources}>
            {s2cScanBusy ? '⏳' : '소스 스캔'}
          </button>
        </div>
        {s2cScan && (
          s2cScan.length === 0
            ? <div className={s.emptyHint}>스캔된 소스 없음 (에피소드 making/source/&#123;studio·upload·stock&#125; 및 images·video 폴더)</div>
            : (
              <div className={s.cutList} style={{ maxHeight: 150, overflow: 'auto' }}>
                {s2cScan.map((it, i) => (
                  <button key={i} className={s.previewBtn} style={{ textAlign: 'left' }}
                    onClick={() => setS2cPath(p => ({ ...p, [cut.no]: it.path }))}>
                    [{it.group}·{it.kind}] {it.name} ({it.sizeKB}KB)
                  </button>
                ))}
              </div>
            )
        )}
        <div className={s.styleRow}>
          <label className={s.styleField}>화면 맞춤
            <select value={s2cFit[cut.no] || 'cover'} onChange={e => setS2cFit(p => ({ ...p, [cut.no]: e.target.value }))}>
              <option value="cover">꽉 채우기(크롭)</option>
              <option value="contain">여백(레터박스)</option>
              <option value="blur">블러 배경</option>
            </select>
          </label>
          {isVideoGuess ? (
            <label className={s.styleField}>시작 초(선택)
              <input value={s2cTrimStart[cut.no] || ''} placeholder="예: 13"
                onChange={e => setS2cTrimStart(p => ({ ...p, [cut.no]: e.target.value }))} />
            </label>
          ) : (
            <label className={s.styleField}>이미지 모션
              <select value={s2cMotion[cut.no] || 'none'} onChange={e => setS2cMotion(p => ({ ...p, [cut.no]: e.target.value }))}>
                {GRAPHIC_MOTIONS.filter(([v]) => !ANIMATED_GRAPHIC_MOTIONS.has(v)).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          )}
        </div>
        <div className={s.editorActions}>
          <button className={s.captureBtn}
            disabled={s2cBusy[cut.no] || !String(s2cVal).trim() || !episode?.number}
            onClick={() => runSourceToCut(cut)}>
            {s2cBusy[cut.no] ? '⏳ 제작 중…' : '이 소스로 컷 제작'}
          </button>
        </div>
        {s2cResult[cut.no] && (
          s2cResult[cut.no].error
            ? <div className={s.resultError}>❌ {s2cResult[cut.no].error}</div>
            : <div className={s.resultOk}>✅ {s2cResult[cut.no].outputPath} ({s2cResult[cut.no].sizeKB}KB · {s2cResult[cut.no].duration}초 · {s2cResult[cut.no].kind})</div>
        )}
        {cut.sourcePath && (
          <div className={s.emptyHint}>📌 제작된 원본 경로: {cut.sourcePath}</div>
        )}
      </div>
    )
  }

  const runCapcutSemiauto = async (cut) => {
    const points = String(semiPoints[cut.no] || '').trim()
    if (!points || !episode.number) return
    setSemiBusy(p => ({ ...p, [cut.no]: true }))
    setSemiResult(p => ({ ...p, [cut.no]: null }))
    try {
      const editorUrl = cdpStatus?.editors?.[0]?.url || ''
      const r = await fetch(`${YEORI_SERVER}/api/capcut-semiauto`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number, cutNo: cut.no, effect: 'hairline',
          points, editorUrl,
          transition: semiTransition[cut.no] || '',
        }),
      })
      const data = await r.json()
      if (r.ok) clearRejectedReview(cut.no)
      setSemiResult(p => ({ ...p, [cut.no]: r.ok ? data : { error: data.error || '자동편집 실패', log: data.log } }))
    } catch (e) {
      setSemiResult(p => ({ ...p, [cut.no]: { error: `서버 연결 실패: ${e.message}` } }))
    } finally {
      setSemiBusy(p => ({ ...p, [cut.no]: false }))
    }
  }

  // HTML 소스 후보 목록(에피소드 폴더에 이미 있는 .html 파일들) — CUT2/CUT3의
  // RL02_DM_mockup_v3.html 같은 커스텀 목업을 찾기 위함.
  const [episodeHtmlFiles, setEpisodeHtmlFiles] = useState([])
  const [htmlFilesLoading, setHtmlFilesLoading] = useState(false)
  const [selectedHtmlFile, setSelectedHtmlFile] = useState('__auto__')

  // 유형별 자동 템플릿 시각 스타일을 바꾸면, 자동 템플릿으로 열려 있는 GRAPHIC/CAPCUT
  // 컷의 편집기 내용을 새 스타일로 다시 채운다(목업 파일을 고른 상태면 건드리지 않음).
  useEffect(() => {
    if (selectedCutNo == null || selectedHtmlFile !== '__auto__') return
    const cut = (cuts || []).find(c => c.no === selectedCutNo)
    if (cut && (cut.cutType === 'GRAPHIC' || cut.cutType === 'CAPCUT')) {
      setHtmlSource(fillTemplate(cut, styleFor(cut.cutType), epDims))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeStyles])

  const instaRouteParams = () => {
    const instaContent = (cuts || []).map(c => pipelineCodeToInstaContent(c.masterCode?.pl)).find(Boolean)
      || episodeContentTypeToInsta(episode?.contentType)
    const instaNum = instaContent ? (episode?.instaNum?.trim() || '') : ''
    return { instaContent: instaContent || '', instaNum }
  }

  const fetchEpisodeHtmlFiles = async () => {
    setHtmlFilesLoading(true)
    try {
      const { instaContent, instaNum } = instaRouteParams()
      const qs = new URLSearchParams({ instaContent, instaNum, episodeCode: episodeCode || '' })
      const res = await fetch(`${YEORI_SERVER}/api/list-episode-html?${qs}`)
      const data = await res.json()
      const files = data.files || []
      setEpisodeHtmlFiles(files)
      return files
    } catch {
      setEpisodeHtmlFiles([])
      return []
    } finally {
      setHtmlFilesLoading(false)
    }
  }

  const applyHtmlFileChoice = async (fileName, cut) => {
    setSelectedHtmlFile(fileName)
    if (fileName === '__auto__') {
      setHtmlSource(fillTemplate(cut, styleFor(cut.cutType), epDims))
      return
    }
    try {
      const { instaContent, instaNum } = instaRouteParams()
      const qs = new URLSearchParams({ file: fileName, instaContent, instaNum, episodeCode: episodeCode || '' })
      const res = await fetch(`${YEORI_SERVER}/api/read-episode-html?${qs}`)
      const data = await res.json()
      if (res.ok) setHtmlSource(data.html)
    } catch { /* noop */ }
  }

  // GRAPHIC / CAPCUT(html 모드) 컷을 HTML 캡처용으로 선택 — selectCut()으로 htmlSource/
  // selectedCutNo를 채우고, 이 컷 폴더의 .html 후보 목록을 불러온다. 해당 유형의 기본
  // HTML 파일이 지정돼 있고 그 목록에 있으면 자동 선택한다.
  const selectHtmlCut = async (cut) => {
    selectCut(cut)
    setSelectedHtmlFile('__auto__')
    // 컷별 HTML 지정(대본 HTML: 필드, .html 만)이 있으면 유형 전역 기본 파일보다 우선
    const perCut = /\.html?$/i.test(String(cut.htmlFile || '')) ? cut.htmlFile.trim() : ''
    const def = perCut || typeStyles[cut.cutType]?.htmlFile
    const files = await fetchEpisodeHtmlFiles()
    if (def && files.includes(def)) applyHtmlFileChoice(def, cut)
  }

  // "유형별 기본 제작 스타일" 카드의 기본 HTML 파일 자동완성 목록용 — 컷을 펼치지
  // 않아도 목록이 채워지도록 에피소드가 바뀔 때 한 번 불러온다.
  useEffect(() => {
    fetchEpisodeHtmlFiles()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeCode, episode?.instaNum])

  const selectCapcutCut = (cut) => {
    setSelectedCapcutCutNo(cut.no)
    setCapcutTargetDuration(cutDuration(cut))
    setCapcutResult(null)
    setCapcutStatus(null)
  }

  const checkCapcutWindow = async () => {
    setCapcutChecking(true)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/capcut-window`)
      const data = await res.json()
      setCapcutStatus(data)
    } catch (e) {
      setCapcutStatus({ running: false, error: e.message })
    } finally {
      setCapcutChecking(false)
    }
  }

  const startCapcutRecording = async () => {
    if (selectedCapcutCutNo == null || !episode.number) return
    setCapcutBusy(true)
    setCapcutResult(null)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/recording/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cutNo: selectedCapcutCutNo,
          options: { fps: 30, quality: 'medium' },
          capcut: { epNum: episode.number, targetDuration: capcutTargetDuration, trimMode: capcutTrimMode },
        }),
      })
      const data = await res.json()
      if (!res.ok) { setCapcutResult({ error: data.error || '녹화 시작 실패' }); return }
      setCapcutRecording(true)
    } catch (e) {
      setCapcutResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setCapcutBusy(false)
    }
  }

  const stopCapcutRecording = async () => {
    setCapcutBusy(true)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/recording/stop`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok) { setCapcutResult({ error: data.error || '녹화 종료 실패' }); return }
      setCapcutResult(data)
      if (selectedCapcutCutNo != null) clearRejectedReview(selectedCapcutCutNo)
    } catch (e) {
      setCapcutResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setCapcutRecording(false)
      setCapcutBusy(false)
    }
  }

  // ── G5-M: 컷 번호 순서대로 확정된 cut_{NN}.mp4(컷타입 무관, BROLL/CAPCUT/GRAPHIC이
  // 자동편집으로 만든 것이든 YEORI의 기존 파일이든 전부 downloads/video/ep{N}/에
  // 모여 있어 그대로 이어붙이면 됨)를 메이킹 필름 하나로 조립.
  const [assembling, setAssembling] = useState(false)
  const [assembleResult, setAssembleResult] = useState(null)
  const [makingPreview, setMakingPreview] = useState(false)

  // ── 최종 영상 조립 (자막 번인 + SFX + 컷별 편집 판단) — /api/reel-finalize ──
  const [reelPlan, setReelPlan] = useState(null)      // [{no,cutType,fit,caption,sfx,hasFile}]
  const [reelBusy, setReelBusy] = useState(false)
  // 최종 영상 조립 BGM — 'auto'(보유 곡에서 고르고 없으면 새로 생성) | 'library'(보유 곡만) | 'none' | 보유 곡 파일 경로
  const [reelBgm, setReelBgm] = useState('library')
  const [reelLog, setReelLog] = useState('')
  const [reelVideo, setReelVideo] = useState(null)
  const [reelManifest, setReelManifest] = useState(null)
  const [reelStale, setReelStale] = useState(null) // {stale, reason, detail} — 07_output이 05_video 컷들과 어긋난 채 방치됐는지
  // BGM 구간별 음량 보정(오버라이드 _bgm.gainSegments) — 곡 자체의 다이내믹(브레이크다운 등)이 컷
  // 길이와 안 맞아 특정 구간만 죽어 들릴 때, 사람이 직접 그 구간만 음량을 올리거나 내릴 수 있게
  // (2026-10-31, R07 컷3·4 BGM 브레이크다운 실측 — 채팅으로 미세조정 요청하는 건 한계가 있음).
  const [bgmSegments, setBgmSegmentsState] = useState([])   // [{start,end,gain}] gain: 1.0=그대로, 2.0=2배

  const loadBgmSegments = async () => {
    if (!episode?.number) return
    try {
      const r = await fetch(`${YEORI_SERVER}/api/reel-finalize/overrides?epNum=${episode.number}`)
      const d = await r.json()
      const segs = Array.isArray(d.overrides?._bgm?.gainSegments) ? d.overrides._bgm.gainSegments : []
      setBgmSegmentsState(segs.map(([start, end, gain]) => ({ start, end, gain })))
    } catch { /* noop */ }
  }
  useEffect(() => { if (/^IG_R/i.test(String(episodeCode || ''))) loadBgmSegments(); else setBgmSegmentsState([]) }, [episode?.number, episodeCode])

  // 2026-11-23 성준님 지적: "선곡 메이킹 탭에서 최초 선곡을 하면, 그 bgm이 영상에 맞는
  // 오디오파일로 변환되기 전까지 선곡상태를 유지해야 하는데, 컷별 영상이 모두 제작된
  // 후에야 선곡설정 및 파일생성이 가능하다." — reelBgm은 지금까지 평범한 useState라
  // 탭을 닫았다 열거나 새로고침하면 'library' 기본값으로 매번 리셋됐다(실제 조립
  // 버튼을 누를 때만 읽히고, 고르는 즉시 저장되는 곳이 없었음). _bgm 오버라이드에
  // gainSegments와 같은 자리(choice)로 저장해 "고르는 즉시 영구 저장 → 컷 영상이 다
  // 끝나 조립 버튼을 실제로 누를 수 있게 된 시점에도 그 선택이 그대로 남아있게" 한다.
  // 이 패널은 IG_R 전용이 아니라 모든 포맷(IG_R/SF_E/LF_T)이 쓰므로 포맷 제한 없이 로드.
  useEffect(() => {
    if (!episode?.number) return
    (async () => {
      try {
        const r = await fetch(`${YEORI_SERVER}/api/reel-finalize/overrides?epNum=${episode.number}`)
        const d = await r.json()
        const saved = d.overrides?._bgm?.choice
        if (saved) setReelBgm(saved)
      } catch { /* noop */ }
    })()
  }, [episode?.number])

  // 선곡 드롭다운이 바뀌는 즉시(컷 영상 완성 여부와 무관하게) 영구 저장 — 위 useEffect가
  // 다음에 열었을 때 이 값을 그대로 복원한다. UI는 즉시 반응하고 서버 저장은 그 뒤에.
  const setReelBgmPersisted = (v) => {
    setReelBgm(v)
    if (!episode?.number) return
    fetch(`${YEORI_SERVER}/api/reel-finalize/override`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ epNum: episode.number, cutNo: '_bgm', patch: { choice: v } }),
    }).catch(() => { /* noop — 다음 변경 때 다시 시도됨 */ })
  }

  // rows 전체를 그대로 저장(구간 추가/삭제/수정 공용) — 값이 없는 구간([])은 _bgm 키 자체를 지운다(reelOverrides.js).
  const saveBgmSegments = async (rows) => {
    setBgmSegmentsState(rows)
    if (!episode?.number) return
    const valid = rows.filter(r => Number.isFinite(r.start) && Number.isFinite(r.end) && r.end > r.start && Number.isFinite(r.gain) && r.gain > 0)
    try {
      await fetch(`${YEORI_SERVER}/api/reel-finalize/override`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number, cutNo: '_bgm',
          patch: { gainSegments: valid.length ? valid.map(r => [r.start, r.end, r.gain]) : '' },
        }),
      })
    } catch (e) { alert(`BGM 구간 저장 실패: ${e.message}`) }
  }

  // ── 트랙매트 연출(app/scripts/trackmatte.py) — 2026-11-01, "SEOYEORI" 인트로 작업에서
  // 쓴 일회성 ffmpeg 스크립트를 메이킹 탭 연출 기능으로 일반화. 구조는 스크립트 설명 그대로
  // 앞레이어(글자 모양)·뒷레이어(장면 나열, 장면마다 좌우 패널)·연출 효과(페이드·BGM) 3단.
  const TM_PANEL_DEFAULT = { type: 'video', src: '', start: 0, crop: 'face', crop_face_top: 0.04, crop_face_height: 0.62 }
  // 패널을 ✕로 지워도 "그 영역"(가로 폭·위치)은 그대로 유지하기 위한 빈 칸 — hstack에서 실제
  // 소스 대신 배경색만 채운 클립으로 렌더된다(2026-11-02, 성준님 요청: "삭제해도 원래 영역 유지").
  const TM_PANEL_EMPTY = { type: 'empty', src: '', start: 0, crop: 'face', crop_face_top: 0.04, crop_face_height: 0.62 }
  const TM_DEFAULT_FRAMES = [
    { duration: 0.8, panels: [{ ...TM_PANEL_DEFAULT }, { ...TM_PANEL_DEFAULT }] },
  ]
  // 배경색·BGM 선택은 장면마다 바뀌는 값이 아니라 "환경설정"에 가까워서(성준님 2차 피드백:
  // "설정 기능으로 일관된 값, 지정 경로 선택을 유지"), 직전에 고른 값을 localStorage에 남겨
  // 새로 만들기를 해도 유지되게 한다. TM_BG_PRESETS/bgmLibrary에서 "클릭으로 선택"하고,
  // 목록에 없는 값일 때만 직접 입력 칸이 나온다.
  const TM_BG_PRESETS = [['black', '검정'], ['white', '흰색'], ['#101014', '다크 네이비'], ['#1a1a2e', '다크 퍼플']]
  const tmPref = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback } catch { return fallback } }
  const tmSavePref = (key, v) => { try { localStorage.setItem(key, v) } catch { /* noop */ } }
  const [tmOpen, setTmOpen] = useState(false)
  const [tmText, setTmText] = useState('SEOYEORI')
  const [tmFontSize, setTmFontSize] = useState(300)
  const [tmScaleX, setTmScaleX] = useState(100)   // % 단위(100=원래 비율) — font_size와 별개로 가로만 조정
  const [tmScaleY, setTmScaleY] = useState(100)   // % 단위 — 세로만 조정(16:9에 글자수 따라 폭/높이 따로 맞출 때)
  const [tmBg, setTmBg] = useState(() => tmPref('tm_bg_pref', 'black'))
  const [tmFadeIn, setTmFadeIn] = useState(0.4)
  const [tmFadeOut, setTmFadeOut] = useState(0.7)
  const [tmBgmFile, setTmBgmFile] = useState(() => tmPref('tm_bgm_pref', ''))
  const [tmBgmCustom, setTmBgmCustom] = useState(false)   // "직접 입력" 선택 중(목록에 없는 경로를 타이핑하는 중)
  const [tmBgmVolume, setTmBgmVolume] = useState(0.5)
  const [tmFrames, setTmFrames] = useState(TM_DEFAULT_FRAMES)
  const [tmSaveName, setTmSaveName] = useState('')
  const [tmLoadedName, setTmLoadedName] = useState(null)   // null="새로 만들기" 중, 문자열="그 이름을 불러와 편집 중"
  const [tmBusy, setTmBusy] = useState(false)
  // 장면별 미리보기(2026-11-03, 성준님 요청: "미리보기는 각 장면별로 적용되어야 편집이 가능") —
  // 장면마다 패널 구성·크롭이 달라서 "첫 장면만" 보던 전역 미리보기 1개로는 다른 장면을 편집할
  // 수 없었음. {fi: imageUrl} 로 장면별 결과를 따로 들고, 버튼도 각 장면 카드 안에 둔다.
  const [tmPreviewBusyFrame, setTmPreviewBusyFrame] = useState(null)   // 지금 로딩 중인 장면 index, 없으면 null
  const [tmPreviewByFrame, setTmPreviewByFrame] = useState({})
  const [tmLog, setTmLog] = useState('')
  const [tmVideo, setTmVideo] = useState(null)
  const [tmResults, setTmResults] = useState([])
  // 작업 중 상태 자동저장(2026-11-03, 성준님 요청: "수정중인데 현재 작업중인 상태가 저장이
  // 안된다") — 생성/저장 버튼을 누르기 전에 탭이 닫히거나 새로고침되면 편집 중이던 장면
  // 구성이 전부 날아가던 문제. 다른 탭의 studio-state.json 3초 자동저장과 같은 패턴을
  // 브라우저 localStorage로 가볍게 적용(서버 round-trip 없이 즉시). "결과물 저장"(이름 붙여
  // 생성)과는 별개 — 이건 그냥 "마지막으로 만지던 내용"을 잃지 않기 위한 임시 저장.
  const TM_DRAFT_KEY = 'tm_draft_v1'
  const [tmDraftRestored, setTmDraftRestored] = useState(false)
  const [tmDraftSavedAt, setTmDraftSavedAt] = useState(null)
  const tmDraftLoadedRef = useRef(false)

  // 패널 소스 "파일 경로"를 직접 타이핑/붙여넣기 하는 대신 클릭으로 고를 수 있는 파일 찾기
  // 팝업(2026-11-01, 성준님 요청). downloads/ 아래만 탐색(서버 /api/fs-browse).
  const [tmBrowseTarget, setTmBrowseTarget] = useState(null)   // {fi, pi} — 어느 패널에 넣을지
  const [tmBrowseDir, setTmBrowseDir] = useState('')
  const [tmBrowseDirs, setTmBrowseDirs] = useState([])
  const [tmBrowseFiles, setTmBrowseFiles] = useState([])
  const [tmBrowseBusy, setTmBrowseBusy] = useState(false)

  const loadTmBrowse = async (dir) => {
    setTmBrowseBusy(true)
    try {
      const r = await fetch(`${YEORI_SERVER}/api/fs-browse?dir=${encodeURIComponent(dir || '')}`)
      const d = await r.json()
      if (!r.ok) { alert(`폴더를 열 수 없습니다: ${d.error}`); return }
      setTmBrowseDir(d.dir || ''); setTmBrowseDirs(d.dirs || []); setTmBrowseFiles(d.files || [])
    } catch (e) { alert(`폴더를 열 수 없습니다: ${e.message}`) }
    finally { setTmBrowseBusy(false) }
  }
  const openTmBrowse = (fi, pi) => { setTmBrowseTarget({ fi, pi }); loadTmBrowse('') }
  const pickTmBrowseFile = (file) => {
    updateTmPanel(tmBrowseTarget.fi, tmBrowseTarget.pi, { src: file.path, type: file.isVideo ? 'video' : 'image' })
    setTmBrowseTarget(null)
  }
  const tmBrowseUp = () => {
    const parts = tmBrowseDir.split('/').filter(Boolean)
    loadTmBrowse(parts.slice(0, -1).join('/'))
  }

  const loadTmResults = async () => {
    try {
      const r = await fetch(`${YEORI_SERVER}/api/trackmatte/list`)
      const d = await r.json()
      setTmResults(d.files || [])
    } catch { /* noop */ }
  }
  useEffect(() => { if (tmOpen) loadTmResults() }, [tmOpen])

  const addTmFrame = () => setTmFrames(p => [...p, { duration: 0.8, panels: [{ ...TM_PANEL_DEFAULT }] }])
  const removeTmFrame = (fi) => setTmFrames(p => p.filter((_, i) => i !== fi))
  const updateTmFrame = (fi, patch) => setTmFrames(p => p.map((f, i) => i === fi ? { ...f, ...patch } : f))
  const addTmPanel = (fi) => setTmFrames(p => p.map((f, i) => i === fi ? { ...f, panels: [...f.panels, { ...TM_PANEL_DEFAULT }] } : f))
  // ✕ 버튼: 패널을 배열에서 빼지 않고 type:'empty'로 바꿔서 그 칸(가로 폭·위치)을 유지한다
  // (지우면 나머지 패널이 전체 폭으로 늘어나 버리던 걸 막아달라는 요청). 이미 빈 칸인 "맨 끝"
  // 칸을 다시 ✕하면 그때는 진짜로 배열에서 제거해 레이아웃 자체를 줄인다(최소 1칸은 유지).
  const refillTmPanel = (fi, pi) => setTmFrames(p => p.map((f, i) => i === fi
    ? { ...f, panels: f.panels.map((pn, j) => j === pi ? { ...TM_PANEL_DEFAULT } : pn) } : f))
  const removeTmPanel = (fi, pi) => setTmFrames(p => {
    const frame = p[fi]
    const panel = frame?.panels[pi]
    const isTrailingEmpty = panel?.type === 'empty' && pi === frame.panels.length - 1
    return isTrailingEmpty ? p.map((f, i) => (i === fi && f.panels.length > 1) ? { ...f, panels: f.panels.filter((_, j) => j !== pi) } : f)
      : p.map((f, i) => i === fi ? { ...f, panels: f.panels.map((pn, j) => j === pi ? { ...TM_PANEL_EMPTY } : pn) } : f)
  })
  const updateTmPanel = (fi, pi, patch) => setTmFrames(p => p.map((f, i) => i === fi
    ? { ...f, panels: f.panels.map((pn, j) => j === pi ? { ...pn, ...patch } : pn) } : f))

  const buildTmConfig = () => ({
    canvas: { width: 1920, height: 1080, fps: 30 },
    front_layer: {
      type: 'text', text: tmText, font_size: Number(tmFontSize),
      scale_x: Number(tmScaleX) / 100, scale_y: Number(tmScaleY) / 100,
    },
    back_layer: {
      background: tmBg,
      frames: tmFrames.map(f => ({
        duration: Number(f.duration),
        panels: f.panels.map(pn => ({
          type: pn.type, src: pn.src, start: Number(pn.start) || 0, crop: pn.crop,
          crop_face_top: Number(pn.crop_face_top ?? 0.04), crop_face_height: Number(pn.crop_face_height ?? 0.62),
        })),
      })),
    },
    effects: {
      fade_in: Number(tmFadeIn), fade_out: Number(tmFadeOut),
      ...(tmBgmFile.trim() ? { bgm: { file: tmBgmFile.trim(), volume: Number(tmBgmVolume) } } : {}),
    },
  })

  // 새로 만들기 — 폼을 기본값으로 되돌리고 "불러온 상태"를 해제한다. 임시저장(draft)도 같이
  // 지운다 — 안 그러면 다음에 열었을 때 방금 지운 내용이 다시 복원되어 버림.
  const resetTmForm = () => {
    // 배경색·BGM은 직전에 쓰던 값을 그대로 유지(장면 구성만 초기화) — 매번 새로 고르지 않아도 되게.
    setTmText('SEOYEORI'); setTmFontSize(300); setTmScaleX(100); setTmScaleY(100); setTmBg(tmPref('tm_bg_pref', 'black'))
    setTmFadeIn(0.4); setTmFadeOut(0.7)
    setTmBgmFile(tmPref('tm_bgm_pref', '')); setTmBgmCustom(false); setTmBgmVolume(0.5)
    setTmFrames(TM_DEFAULT_FRAMES)
    setTmSaveName(''); setTmLoadedName(null)
    setTmVideo(null); setTmPreviewByFrame({}); setTmLog('')
    try { localStorage.removeItem(TM_DRAFT_KEY) } catch { /* noop */ }
    setTmDraftRestored(false); setTmDraftSavedAt(null)
  }

  // "별도 파일로 저장"용 다음 버전 이름 — 이미 "_v숫자"로 끝나면 숫자를 올리고, 아니면
  // "_v02"를 붙인다(2026-11-03, 성준님 요청: "수정본을 v_02를 붙여 별도 파일로"). 원본은
  // 그대로 두고 새 이름으로 렌더하므로 덮어쓰지 않는다.
  const nextTmVersionName = (base) => {
    const name = (base || 'trackmatte').trim()
    const m = /^(.*)_v(\d+)$/.exec(name)
    if (m) return `${m[1]}_v${String(Number(m[2]) + 1).padStart(2, '0')}`
    return `${name}_v02`
  }

  // 지난 결과물 불러오기 — 그 결과물을 만든 실제 설정값을 폼에 그대로 채우고, 영상도 바로 보여준다.
  // (전엔 새 탭에서 파일 링크만 열어서 "지금 뭘 불러온 건지" 구분이 안 됐던 문제)
  const loadTmResult = async (f) => {
    if (!f.hasConfig) { alert('이 결과물은 설정 저장 기능 추가 전에 만들어져서 불러올 수 없습니다. 영상만 봅니다.'); setTmVideo(`${YEORI_SERVER}${f.url}`); return }
    try {
      const r = await fetch(`${YEORI_SERVER}/api/trackmatte/config?name=${encodeURIComponent(f.name)}`)
      const d = await r.json()
      if (!r.ok) { alert(`불러오기 실패: ${d.error}`); return }
      const c = d.config
      setTmText(c.front_layer?.text ?? 'SEOYEORI')
      setTmFontSize(c.front_layer?.font_size ?? 300)
      setTmScaleX(Math.round((c.front_layer?.scale_x ?? 1) * 100))
      setTmScaleY(Math.round((c.front_layer?.scale_y ?? 1) * 100))
      const loadedBg = c.back_layer?.background ?? 'black'
      const loadedBgmFile = c.effects?.bgm?.file ?? ''
      setTmBg(loadedBg); tmSavePref('tm_bg_pref', loadedBg)
      setTmFadeIn(c.effects?.fade_in ?? 0.4)
      setTmFadeOut(c.effects?.fade_out ?? 0.7)
      setTmBgmFile(loadedBgmFile); setTmBgmCustom(false); tmSavePref('tm_bgm_pref', loadedBgmFile)
      setTmBgmVolume(c.effects?.bgm?.volume ?? 0.5)
      setTmFrames((c.back_layer?.frames || []).map(fr => ({
        duration: fr.duration,
        panels: (fr.panels || []).map(pn => ({
          type: pn.type, src: pn.src || '', start: pn.start || 0, crop: pn.crop || 'face',
          crop_face_top: pn.crop_face_top ?? 0.04, crop_face_height: pn.crop_face_height ?? 0.62,
        })),
      })))
      setTmSaveName(f.name); setTmLoadedName(f.name)
      setTmVideo(`${YEORI_SERVER}${f.url}`); setTmPreviewByFrame({}); setTmLog('')
    } catch (e) { alert(`불러오기 실패: ${e.message}`) }
  }

  // 작업 중 상태 임시저장(초안) — 열려 있는 동안 1.2초 디바운스로 localStorage에 저장하고,
  // 카드를 다시 열 때 자동으로 복원한다(2026-11-03, 성준님 요청: "수정중인데 현재 작업중인
  // 상태가 저장이 안된다"). "결과물 저장"(이름 붙여 생성)과는 완전히 별개 — 그건 서버에
  // 영상+설정을 남기는 것이고, 이건 그냥 다음에 열었을 때 마지막 작업을 잃지 않기 위한 것.
  useEffect(() => {
    if (!tmOpen || tmDraftLoadedRef.current) return
    tmDraftLoadedRef.current = true
    try {
      const raw = localStorage.getItem(TM_DRAFT_KEY)
      if (!raw) return
      const d = JSON.parse(raw)
      if (!d || !Array.isArray(d.frames) || !d.frames.length) return
      setTmText(d.text ?? 'SEOYEORI')
      setTmFontSize(d.fontSize ?? 300)
      setTmScaleX(d.scaleX ?? 100)
      setTmScaleY(d.scaleY ?? 100)
      setTmBg(d.bg ?? tmPref('tm_bg_pref', 'black'))
      setTmFadeIn(d.fadeIn ?? 0.4)
      setTmFadeOut(d.fadeOut ?? 0.7)
      setTmBgmFile(d.bgmFile ?? ''); setTmBgmCustom(false)
      setTmBgmVolume(d.bgmVolume ?? 0.5)
      setTmFrames(d.frames)
      setTmSaveName(d.saveName ?? ''); setTmLoadedName(d.loadedName ?? null)
      setTmDraftRestored(true); setTmDraftSavedAt(d.savedAt ?? null)
    } catch { /* noop */ }
  }, [tmOpen])

  useEffect(() => {
    if (!tmOpen || !tmDraftLoadedRef.current) return
    const t = setTimeout(() => {
      try {
        const savedAt = Date.now()
        localStorage.setItem(TM_DRAFT_KEY, JSON.stringify({
          text: tmText, fontSize: tmFontSize, scaleX: tmScaleX, scaleY: tmScaleY, bg: tmBg,
          fadeIn: tmFadeIn, fadeOut: tmFadeOut, bgmFile: tmBgmFile, bgmVolume: tmBgmVolume,
          frames: tmFrames, saveName: tmSaveName, loadedName: tmLoadedName, savedAt,
        }))
        setTmDraftSavedAt(savedAt)
      } catch { /* noop */ }
    }, 1200)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tmOpen, tmText, tmFontSize, tmScaleX, tmScaleY, tmBg, tmFadeIn, tmFadeOut, tmBgmFile, tmBgmVolume, tmFrames, tmSaveName, tmLoadedName])

  // strict=false(미리보기 전용) — 패널 소스를 아직 안 넣었어도 글자 크기·위치만 먼저 보고
  // 판단할 수 있게 막지 않는다(2차 피드백: "글자크기 수정 후 확인 안 됨" — 빈 소스면 막혀서
  // 미리보기 자체가 안 열렸던 게 원인이었음). 실제 생성(strict=true)은 여전히 막는다 —
  // 최종 영상은 실제 소스가 있어야 의미가 있으므로.
  const validateTmFrames = (strict = true) => {
    if (!tmFrames.length) { alert('장면이 1개 이상 필요합니다'); return false }
    if (strict) {
      // type:'empty'는 "일부러 빈 칸으로 둔" 패널(✕로 지웠지만 영역은 유지) — 소스 필수 검사 제외.
      const badPanel = tmFrames.flatMap(f => f.panels).find(pn => pn.type !== 'empty' && !pn.src.trim())
      if (badPanel) { alert('비어있는 패널 소스 경로가 있습니다'); return false }
    }
    return true
  }

  // 미리보기 — 장면 하나를 합성한 정지 이미지를 빠르게 받아온다(보통 1~2초). 글자 크기·위치처럼
  // "눈으로 보고 바로 결정"해야 하는 값을 전체(여러 장면) 렌더 없이 확인할 때 씀.
  // fi — 몇 번째 장면을 볼지(2026-11-03: 장면마다 패널이 달라 장면별로 따로 미리볼 수 있게 확장).
  const runTrackMattePreview = async (fi = 0) => {
    if (!validateTmFrames(false)) return
    setTmPreviewBusyFrame(fi)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/trackmatte/preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: buildTmConfig(), frameIndex: fi }),
      })
      const d = await res.json()
      if (!res.ok) { alert(`미리보기 실패: ${d.error}`); return }
      // d.imageUrl은 proxy.js가 이미 http://localhost:3001을 붙여서 보냄(절대경로) — 여기서
      // 또 붙이면 "localhost:3001http://localhost:3001/..." 꼴로 깨진다(실측 발견, 2차 보완).
      setTmPreviewByFrame(p => ({ ...p, [fi]: d.imageUrl }))
    } catch (e) { alert(`미리보기 실패: ${e.message}`) }
    finally { setTmPreviewBusyFrame(null) }
  }

  // nameOverride — "새 버전으로 저장" 버튼이 nextTmVersionName()으로 계산한 이름을 즉시
  // 넘겨준다(setTmSaveName 후 바로 호출하면 state가 비동기라 아직 반영 전 값을 읽는
  // stale-closure 버그가 날 수 있어, 이 앱의 다른 탭에서 겪은 것과 같은 함정 — 인자로 직접 전달).
  const runTrackMatte = async (nameOverride) => {
    if (!validateTmFrames()) return
    const outputName = (nameOverride ?? tmSaveName).trim() || undefined
    setTmBusy(true); setTmLog(''); setTmVideo(null)
    const append = (l) => setTmLog(p => (p + l + '\n').slice(-6000))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/trackmatte/render`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: buildTmConfig(), outputName }),
      })
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''
      for (;;) {
        const { value, done } = await reader.read(); if (done) break
        buf += dec.decode(value, { stream: true })
        const parts = buf.split('\n\n'); buf = parts.pop()
        for (const part of parts) {
          const line = part.replace(/^data: /, '').trim(); if (!line) continue
          let ev; try { ev = JSON.parse(line) } catch { continue }
          if (ev.type === 'log') append(ev.line)
          else if (ev.type === 'done') {
            if (ev.ok) {
              // ev.videoUrl도 proxy.js가 이미 origin을 붙여 보냄 — 여기서 또 붙이지 않는다.
              append('✅ 완료'); setTmVideo(ev.videoUrl)
              if (ev.name) { setTmSaveName(ev.name); setTmLoadedName(ev.name) }
              loadTmResults()
            } else append(`❌ ${ev.error}`)
          }
        }
      }
    } catch (e) { append(`❌ ${e.message}`) }
    finally { setTmBusy(false) }
  }

  const loadReelStaleness = async () => {
    if (!episode?.number) return
    try {
      const r = await fetch(`${YEORI_SERVER}/api/reel-finalize/staleness?epNum=${episode.number}`)
      const d = await r.json()
      setReelStale(d)
      // 이미 만들어져 있는 최종본을 "지금 이 탭에서 생성 버튼을 눌러야만" 보여주던 문제 수정
      // (2026-10-31) — MCP/스크립트 등 다른 경로로 최종본이 생겼어도 새로고침하면 바로 보이게.
      if (d.videoUrl) setReelVideo(d.videoUrl.startsWith('http') ? d.videoUrl : `${YEORI_SERVER}${d.videoUrl}`)
    } catch { /* noop */ }
  }
  useEffect(() => { loadReelStaleness() }, [episode?.number])
  // 릴스는 컷별 표(효과음 설정 포함)를 버튼 없이 바로 보여준다(2026-10-07)
  useEffect(() => { if (/^IG_R/i.test(String(episodeCode || ''))) loadReelPlan(); else setReelPlan(null) }, [episode?.number, episodeCode])

  // 컷에 효과음 파일을 직접 지정(masterCode.audio.sfxFile/sfxAt) — 서버 reelFinalize 가 키워드 규칙보다
  // 우선 적용. patch: {sfxFile?, sfxAt?}. studio-state.json(브라우저 3초 자동저장)과 완전히 분리된
  // 서버 전용 오버라이드 파일에 바로 저장한다(2026-09-22: state.cuts 경유로 dispatch하던 예전 방식은
  // 열려있던 다른 탭의 stale snapshot이 3초 뒤 그대로 되저장되며 방금 지정한 값을 지우는 사고가
  // 반복됐음 — reelOverrides.js 참조).
  // patch: {sfxFile?, sfxAtSec?(컷 안 시작 초), sfxGain?(0~1)} — ReelSfxCell 이 보낸다.
  const setCutSfx = async (cutNo, patch) => {
    if (!episode?.number) { alert('에피소드 정보가 없습니다'); return }
    try {
      await fetch(`${YEORI_SERVER}/api/reel-finalize/override`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo, patch }),
      })
    } catch (e) { alert(`저장 실패: ${e.message}`); return }
    loadReelPlan()
  }

  const loadReelPlan = async () => {
    if (!episode?.number) return
    try {
      const r = await fetch(`${YEORI_SERVER}/api/reel-finalize/plan?epNum=${episode.number}`)
      const d = await r.json()
      if (r.ok) setReelPlan(d.cuts || [])
      else setReelPlan({ error: d.error })
    } catch (e) { setReelPlan({ error: e.message }) }
  }

  const runReelFinalize = async () => {
    if (!episode?.number) return
    setReelBusy(true); setReelLog(''); setReelVideo(null); setReelManifest(null)
    const append = (l) => setReelLog(p => (p + l + '\n').slice(-6000))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/reel-finalize`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number,
          ...(['auto', 'library', 'none'].includes(reelBgm) ? { bgmMode: reelBgm } : { bgmFile: reelBgm }),
        }),
      })
      // 2026-11-16: 조립 전 사전 점검(컷/대본 없음, G4 미승인 컷 있음 등)은 SSE 스트림이 아니라
      // 평범한 JSON 400 응답이다 — 그걸 모르고 항상 스트림으로만 읽으면(옛 코드) "data: ...\n\n"
      // 구분자가 없어 버퍼에 갇힌 채 화면에 아무 메시지도 안 뜨는 조용한 실패가 됐다(G4 관문을
      // 새로 추가하면서 실제로 걸림 — 에러가 떴는데 안 보이면 관문이 있는지조차 알 수 없다).
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        append(`❌ ${body.error || `HTTP ${res.status}`}`)
        setReelBusy(false)
        return
      }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''
      for (;;) {
        const { value, done } = await reader.read(); if (done) break
        buf += dec.decode(value, { stream: true })
        const parts = buf.split('\n\n'); buf = parts.pop()
        for (const part of parts) {
          const line = part.replace(/^data: /, '').trim(); if (!line) continue
          let ev; try { ev = JSON.parse(line) } catch { continue }
          if (ev.type === 'start') append(`▶ ${ev.code} · ${ev.cuts}컷`)
          else if (ev.type === 'log') append(ev.line)
          else if (ev.type === 'done') {
            if (ev.ok) { append('✅ 완료'); setReelVideo(ev.videoUrl); setReelManifest(ev.manifest); loadReelStaleness() }
            else append(`❌ ${ev.error}`)
          }
        }
      }
    } catch (e) { append(`❌ ${e.message}`) }
    finally { setReelBusy(false) }
  }

  // ── BGM: TrendRadar "BGM 레이더"로 검색·다운로드한 트랙을 메이킹 필름 밑에 깐다 ──
  const BGM_MOODS = [['BGM_EMO', '감성'], ['BGM_INFO', '정보전달'], ['BGM_HOOK', '훅'], ['BGM_CALM', '차분']]
  const [bgmOpen, setBgmOpen] = useState(false)
  const [bgmLibrary, setBgmLibrary] = useState([])
  const [bgmMood, setBgmMood] = useState('BGM_EMO')
  const [bgmKeyword, setBgmKeyword] = useState('')
  const [bgmSearching, setBgmSearching] = useState(false)
  const [bgmSearchResults, setBgmSearchResults] = useState([])
  const [bgmDownloading, setBgmDownloading] = useState({})
  const [bgmPick, setBgmPick] = useState('')       // 선택한 라이브러리 트랙의 file 경로
  const [bgmVolume, setBgmVolume] = useState(0.22)
  const [bgmDuck, setBgmDuck] = useState(true)
  const [bgmBusy, setBgmBusy] = useState(false)
  const [bgmResult, setBgmResult] = useState(null)

  // ── 효과음(SFX) AI 생성 (2026-09-16, ElevenLabs Sound Effects) — 텍스트 설명 → 오디오,
  // 라이브러리(_shared/sfx/_generated/)에 저장. 컷에 적용은 기존 masterCode.audio.sfx 텍스트
  // 필드 그대로(이 패널은 생성·저장까지만 — [[project_yeori_studio]] SFX 방향 참고).
  const [sfxOpen, setSfxOpen] = useState(false)
  const [sfxText, setSfxText] = useState('')
  const [sfxDuration, setSfxDuration] = useState('')
  const [sfxBusy, setSfxBusy] = useState(false)
  const [sfxPreview, setSfxPreview] = useState(null)   // { blob, url }
  const [sfxSaving, setSfxSaving] = useState(false)
  const [sfxSaveResult, setSfxSaveResult] = useState(null)

  // ── BGM 리믹스: 라이브러리 트랙 두 개를 크로스페이드로 이어붙여 새 트랙으로 저장 ──
  // 가장 기본적인 형태만 — 트랙별 시작초/길이 + 크로스페이드 길이(2026-09-15, 사용자 요청:
  // "이 정도 느낌의 리믹스 기술이 메이킹 탭에도 몇 가지만 들어갈 수 있겠나, 가장 기본적인
  // 기술로"). 결과는 bgm/remix/ 에 저장돼 아래 라이브러리 목록에 그대로 나타남.
  const [remixOpen, setRemixOpen] = useState(false)
  const [remixA, setRemixA] = useState('')
  const [remixStartA, setRemixStartA] = useState(0)
  const [remixDurA, setRemixDurA] = useState(10)
  const [remixB, setRemixB] = useState('')
  const [remixStartB, setRemixStartB] = useState(0)
  const [remixDurB, setRemixDurB] = useState(9)
  const [remixCrossfade, setRemixCrossfade] = useState(1.5)
  const [remixName, setRemixName] = useState('')
  const [remixBusy, setRemixBusy] = useState(false)
  const [remixResult, setRemixResult] = useState(null)

  const runRemix = async () => {
    if (!remixA || !remixB) return
    setRemixBusy(true); setRemixResult(null)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/bgm-remix`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          trackA: remixA, startA: remixStartA, durA: remixDurA,
          trackB: remixB, startB: remixStartB, durB: remixDurB,
          crossfade: remixCrossfade, filename: remixName || undefined,
        }),
      })
      const data = await res.json()
      if (!res.ok) { setRemixResult({ error: data.error || '리믹스 실패' }); return }
      setRemixResult(data)
      loadBgmLibrary()
    } catch (e) {
      setRemixResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setRemixBusy(false)
    }
  }

  const loadBgmLibrary = () => {
    fetch(`${YEORI_SERVER}/api/bgm-library`).then(r => r.json())
      .then(d => setBgmLibrary(d.tracks || [])).catch(() => {})
  }
  useEffect(() => { loadBgmLibrary() }, [])

  const searchBgm = async () => {
    setBgmSearching(true); setBgmSearchResults([])
    try {
      const res = await fetch(`${YEORI_SERVER}/api/bgm-search`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mood: bgmMood, keywords: bgmKeyword.split(',').map(s => s.trim()).filter(Boolean) }),
      })
      const data = await res.json()
      setBgmSearchResults(res.ok ? (data.results || []) : [])
    } catch { setBgmSearchResults([]) }
    finally { setBgmSearching(false) }
  }

  const downloadBgm = async (item) => {
    setBgmDownloading(p => ({ ...p, [item.id ?? item.title]: true }))
    try {
      const filename = (item.title || 'bgm').replace(/[\\/:*?"<>|]/g, '').trim() + '.mp3'
      await fetch(`${YEORI_SERVER}/api/bgm-download`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: item.downloadUrl || item.url || item.detailUrl, mood: bgmMood, filename }),
      })
      loadBgmLibrary()
    } catch { /* noop */ }
    finally { setBgmDownloading(p => ({ ...p, [item.id ?? item.title]: false })) }
  }

  const applyBgm = async () => {
    if (!bgmPick || !episode.number) return
    setBgmBusy(true); setBgmResult(null)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/making-bgm`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, bgmFile: bgmPick, volume: bgmVolume, duck: bgmDuck }),
      })
      const data = await res.json()
      if (!res.ok) { setBgmResult({ error: data.error || 'BGM 합성 실패' }); return }
      setBgmResult({ ...data, _ts: Date.now() })
    } catch (e) {
      setBgmResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setBgmBusy(false)
    }
  }

  const assembleMaking = async () => {
    setAssembling(true)
    setAssembleResult(null)
    setMakingPreview(false)
    try {
      const res = await fetch(`${YEORI_SERVER}/api/making-assemble`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(episode.number ? { epNum: episode.number } : {}),
      })
      const data = await res.json()
      if (!res.ok) { setAssembleResult({ error: data.error || '조립 실패' }); return }
      setAssembleResult(data)
    } catch (e) {
      setAssembleResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setAssembling(false)
    }
  }

  // ── 손글씨 오버레이 ─────────────────────────────────────────────────
  // "이 컷에 자막을 얹는다"는 대본 CP(cut.subtitle)로 정의됨. 효과의 시각 스타일은
  // 유형별 기본 제작 스타일 카드에서 한 번만 설정. 컷 카드에는 편집 UI를 두지 않고,
  // CP 있는 컷의 제작 실행 시 그 스타일로 자동 합성한다(+ 재적용 버튼만 노출).
  const OVERLAY_POSITIONS = ['top_center', 'top_left', 'top_right', 'center', 'bottom_center', 'bottom_left', 'bottom_right']
  const OVERLAY_BUBBLES = [['none', '없음'], ['cloud', '구름'], ['oval', '타원'], ['arrow_box', '화살표박스']]
  // 2026-11-03, 성준님 요청: "글씨 색 종류 몇 가지 추가" — 기존 3색(흰/핑크/라벤더)에서 확장.
  // handwriting_overlay.py COLORS와 1:1로 맞춰야 함(키 이름 동일).
  const OVERLAY_COLORS = [
    ['white', '흰색'], ['black', '검정'], ['pink', '핑크'], ['lavender', '라벤더'],
    ['yellow', '노랑'], ['mint', '민트'], ['sky', '하늘'], ['orange', '오렌지'], ['red', '빨강'],
  ]
  const OVERLAY_ARROW_DIRS = ['right', 'left', 'up', 'down']

  // 말풍선·손글씨 "세부 조정" 줄(2026-11-03, 성준님 요청: 글씨 크기/풍선 모양 크기/위치 미세조정/
  // 입력각). 손글씨 오버레이를 쓰는 3곳(컷별 말풍선, 유형별 기본 스타일, 이미지에 손글씨) 전부
  // 같은 필드(font_size/bubble_scale/offset_x/offset_y/angle)를 쓰므로 공통 함수로 묶는다.
  // item: 그 scene/스타일 객체, onPatch: 바뀐 값만 담은 부분 객체를 넘기면 적용하는 함수.
  const renderOverlayFineTuneRow = (item, onPatch) => (
    <div className={s.styleRow}>
      <label className={s.styleField} title="글자 크기(기본 64)">글씨크기
        <input type="number" min={24} max={160} step={2} style={{ width: 56 }}
          value={item.font_size ?? 64} onChange={e => onPatch({ font_size: Number(e.target.value) || 64 })} />
      </label>
      {item.bubble !== 'none' && (
        <label className={s.styleField} title="말풍선 윤곽만 커지거나 작아짐(글씨 크기와 별개, 기본 100%)">풍선크기
          <input type="number" min={50} max={200} step={5} style={{ width: 56 }}
            value={Math.round((item.bubble_scale ?? 1) * 100)}
            onChange={e => onPatch({ bubble_scale: (Number(e.target.value) || 100) / 100 })} />%
        </label>
      )}
      <label className={s.styleField} title="고른 위치에서 좌우로 더 밀기(-15~15%)">좌우
        <input type="number" min={-15} max={15} step={1} style={{ width: 48 }}
          value={Math.round((item.offset_x ?? 0) * 100)}
          onChange={e => onPatch({ offset_x: (Number(e.target.value) || 0) / 100 })} />%
      </label>
      <label className={s.styleField} title="고른 위치에서 상하로 더 밀기(-15~15%)">상하
        <input type="number" min={-15} max={15} step={1} style={{ width: 48 }}
          value={Math.round((item.offset_y ?? 0) * 100)}
          onChange={e => onPatch({ offset_y: (Number(e.target.value) || 0) / 100 })} />%
      </label>
      <label className={s.styleField} title="말풍선+글씨를 스티커처럼 통째로 비스듬히 기울임(-30~30도)">기울기
        <input type="number" min={-30} max={30} step={1} style={{ width: 48 }}
          value={item.angle ?? 0} onChange={e => onPatch({ angle: Number(e.target.value) || 0 })} />°
      </label>
    </div>
  )

  const [overlayBusy, setOverlayBusy] = useState({})     // { [cutNo]: bool }
  const [overlayResult, setOverlayResult] = useState({}) // { [cutNo]: data | { error } }

  // ── 모션 자막(effect) — B-컷 자막 패널 ──
  const [subtitleCfg, setSubtitleCfg] = useState({})       // { [cutNo]: { effect, style, entries[] } }
  const [subtitleBusy, setSubtitleBusy] = useState({})     // { [cutNo]: 'render' | 'preview' | false }
  const [subtitleResult, setSubtitleResult] = useState({}) // { [cutNo]: data | { error } }
  const getSubCfg = (cut) => subtitleCfg[cut.no] || loadSubtitleCfg(cut)
  const patchSubCfg = (cutNo, patch) => {
    const targetCut = allCuts.find(c => c.no === cutNo) || { no: cutNo }
    const next = { ...(subtitleCfg[cutNo] || loadSubtitleCfg(targetCut)), ...patch }
    setSubtitleCfg(p => ({ ...p, [cutNo]: next }))
    // 로컬 state뿐 아니라 컷에도 영구 저장 — 탭 전환/새로고침으로 날아가던 위치/폰트/효과
    // 설정을 살아남게 함(cut.id가 있는 실제 컷일 때만; 임시 { no } 객체는 저장 대상 아님).
    if (targetCut.id) dispatch({ type: 'UPDATE_CUT', id: targetCut.id, p: { subtitleCfgSaved: next } })
  }

  const runSubtitle = async (cut, { preview = false } = {}) => {
    if (!episode.number || !videoStatus[cut.no]) return { ok: false }
    const cfg = getSubCfg(cut)
    const entries = (cfg.entries || []).filter(e => String(e.text || '').trim())
    if (!entries.length) {
      setSubtitleResult(p => ({ ...p, [cut.no]: { error: '자막 문구를 하나 이상 입력하세요' } }))
      return { ok: false }
    }
    setSubtitleBusy(p => ({ ...p, [cut.no]: preview ? 'preview' : 'render' }))
    setSubtitleResult(p => ({ ...p, [cut.no]: null }))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/subtitle/render`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number, cutNo: cut.no,
          effect: cfg.effect, style: cfg.style, preview,
          // 효과 세부값(페이드 시간·타이핑 속도)은 엔트리마다 params 로 실어 보낸다
          entries: entries.map(e => ({ ...e, params: { ...(cfg.params || {}), ...(e.params || {}) } })),
        }),
      })
      const data = await res.json()
      if (!res.ok) {
        setSubtitleResult(p => ({ ...p, [cut.no]: { error: data.error || '자막 합성 실패' } }))
        return { ok: false, error: data.error }
      }
      setSubtitleResult(p => ({ ...p, [cut.no]: { ...data, _ts: Date.now() } }))
      return { ok: true, data }
    } catch (e) {
      setSubtitleResult(p => ({ ...p, [cut.no]: { error: `서버 연결 실패: ${e.message}` } }))
      return { ok: false, error: e.message }
    } finally {
      setSubtitleBusy(p => ({ ...p, [cut.no]: false }))
    }
  }

  // ── 이미지에 손글씨 (썸네일·스틸용) — 임의 이미지 + 씬별 손글씨 → 씬마다 PNG ──
  const newHwScene = () => ({
    text: '', position: 'top_center', bubble: 'cloud', color: 'white',
    deco: '', arrow: false, arrow_direction: 'down', underline: false, time: '0s~3s',
    font_size: 64, bubble_scale: 1, offset_x: 0, offset_y: 0, angle: 0,
  })
  const [hwOpen, setHwOpen] = useState(false)
  const [hwImgList, setHwImgList] = useState([])
  const [hwImgPath, setHwImgPath] = useState('')
  const [hwScenes, setHwScenes] = useState([newHwScene()])
  const [hwBusy, setHwBusy] = useState(false)
  const [hwResult, setHwResult] = useState(null)
  const [hwCutNoFill, setHwCutNoFill] = useState('')
  // 서여리 시그니처(보라 테두리+워터마크) — 썸네일·스틸엔 필요하지만 릴스 중간 컷에 얹으면 그 컷만 테두리가 생긴다.
  const [hwSignature, setHwSignature] = useState(true)
  const [hwCutTarget, setHwCutTarget] = useState(null) // { cutNo, path } — 컷 번호로 채운 경우

  useEffect(() => {
    fetch(`${YEORI_SERVER}/api/hw-source-images`).then(r => r.json())
      .then(d => setHwImgList(d.images || [])).catch(() => {})
  }, [])

  const patchHwScene = (i, patch) => setHwScenes(a => a.map((s, j) => j === i ? { ...s, ...patch } : s))

  const runHwImage = async () => {
    if (!hwImgPath.trim() || !hwScenes.some(s => s.text.trim())) return
    setHwBusy(true); setHwResult(null)
    try {
      const scenes = hwScenes.filter(s => s.text.trim()).map(s => ({
        text: s.text, position: s.position, bubble: s.bubble, color: s.color,
        deco: String(s.deco || '').split(',').map(x => x.trim()).filter(Boolean),
        arrow: !!s.arrow, arrow_direction: s.arrow_direction, underline: !!s.underline, time: s.time,
        font_size: Number(s.font_size) || 64, bubble_scale: Number(s.bubble_scale) || 1,
        offset_x: Number(s.offset_x) || 0, offset_y: Number(s.offset_y) || 0, angle: Number(s.angle) || 0,
      }))
      const res = await fetch(`${YEORI_SERVER}/api/handwriting-overlay`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        // "컷 번호로 채우기"로 고른 컷이면 그 컷의 파생본(05_video/cut_NN_overlay.mp4)으로 저장한다 —
        // 그래야 최종 영상 조립·영상 탭 미리보기가 이 결과를 쓴다(A안, 2026-10-07).
        body: JSON.stringify(hwCutTarget && hwCutTarget.path === hwImgPath.trim()
          ? { epNum: episode.number, cutNo: hwCutTarget.cutNo, scenes, signature: hwSignature }
          : { inputPath: hwImgPath.trim(), scenes, signature: hwSignature }),
      })
      const data = await res.json()
      if (!res.ok) { setHwResult({ error: data.error || '합성 실패' }); return }
      setHwResult({ ...data, _ts: Date.now(), linkedCut: !!(hwCutTarget && hwCutTarget.path === hwImgPath.trim()) })
    } catch (e) {
      setHwResult({ error: `서버 연결 실패: ${e.message}` })
    } finally {
      setHwBusy(false)
    }
  }

  // 대본 CP + 유형별 오버레이 스타일 → 씬 1개를 조립해 /api/handwriting-overlay 호출.
  const runOverlay = async (cut) => {
    const ov = typeStyles[cut.cutType]?.overlay
    if (!cut.subtitle || !ov?.enabled || !episode.number) return { ok: false, skipped: true }
    const scene = {
      text: cut.subtitle,
      position: ov.position,
      bubble: ov.bubble,
      color: ov.color,
      deco: String(ov.deco || '').split(',').map(s => s.trim()).filter(Boolean),
      arrow: !!ov.arrow,
      arrow_direction: ov.arrow_direction,
      underline: !!ov.underline,
      time: overlayTimeRange(ov.timing, cutDuration(cut)),
      font_size: Number(ov.font_size) || 64, bubble_scale: Number(ov.bubble_scale) || 1,
      offset_x: Number(ov.offset_x) || 0, offset_y: Number(ov.offset_y) || 0, angle: Number(ov.angle) || 0,
    }
    setOverlayBusy(p => ({ ...p, [cut.no]: true }))
    setOverlayResult(p => ({ ...p, [cut.no]: null }))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/handwriting-overlay`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo: cut.no, scenes: [scene] }),
      })
      const data = await res.json()
      if (!res.ok) {
        setOverlayResult(p => ({ ...p, [cut.no]: { error: data.error || '오버레이 실패' } }))
        return { ok: false, error: data.error || '오버레이 실패' }
      }
      setOverlayResult(p => ({ ...p, [cut.no]: { ...data, _ts: Date.now() } }))
      return { ok: true, data }
    } catch (e) {
      setOverlayResult(p => ({ ...p, [cut.no]: { error: `서버 연결 실패: ${e.message}` } }))
      return { ok: false, error: e.message }
    } finally {
      setOverlayBusy(p => ({ ...p, [cut.no]: false }))
    }
  }

  // ── 유형별 자동실행 — MANUAL_TYPES 컷을 유형에 맞는 헤드리스 방식으로 일괄 제작 ──
  //   GRAPHIC / CAPCUT(HTML) → 자동 템플릿(또는 지정 목업) 캡처 + CP 있으면 손글씨 오버레이
  //   BROLL(Pexels)          → 컷 키워드로 Pexels 영상 검색 → 상위 결과 자동 선택 → 규격화 다운로드
  //   CAPCUT(녹화) / BROLL(화면 녹화) → 화면 캡처가 필요해 자동 불가 → 건너뜀
  const [autoOpen, setAutoOpen] = useState(false)
  const [autoRunning, setAutoRunning] = useState(false)
  const [autoLog, setAutoLog] = useState([])
  const [autoSkipDone, setAutoSkipDone] = useState(true)
  const [autoDoOverlay, setAutoDoOverlay] = useState(true)
  const autoStopRef = useRef(false)

  const autoPush = (entry) => setAutoLog(prev => [...prev, { t: Date.now(), ...entry }])

  const autoProduceGraphicish = async (cut) => {
    const type = cut.cutType
    // 컷별 HTML 지정(대본 HTML: 필드)이 있으면 유형 전역 기본 파일보다 우선.
    // .html 이 아닌 값("AE_제작대상_수동" 등 수동 마커)은 무시하고 자동 템플릿으로.
    const perCut = /\.html?$/i.test(String(cut.htmlFile || '')) ? cut.htmlFile.trim() : ''
    const cfgFile = String(perCut || typeStyles[type]?.htmlFile || '').trim()
    const dur = cutDuration(cut)
    const motion = cut.motion || styleFor(type)?.motion || 'none'
    let res, data
    if (cfgFile) {
      res = await fetch(`${YEORI_SERVER}/api/make-graphic-cut`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo: cut.no, htmlFile: cfgFile, motion }),
      })
    } else {
      res = await fetch(`${YEORI_SERVER}/api/graphic-capture`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ html: fillTemplate(cut, styleFor(type), epDims), cutNo: cut.no, epNum: episode.number, duration: dur, motion }),
      })
    }
    data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || '캡처 실패')
    return data
  }

  const autoProduceBroll = async (cut) => {
    const description = `${cut.scene || ''} ${cut.narration || cut.dialogue || ''} ${cut.videoPrompt || ''}`.trim()
    // 대본 BQ: 필드가 있으면 그 검색어를 그대로 쓴다(AI 번역·SC 추출 건너뜀)
    const explicitQuery = String(cut.brollQuery || '').trim()
    const res = await fetch(`${YEORI_SERVER}/api/broll-auto`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        epNum: episode.number, cutNo: cut.no,
        description,
        duration: cutDuration(cut),
        hint: typeStyles.BROLL.brollQuery || '',
        query: explicitQuery || undefined,
        fallbackQuery: explicitQuery || deriveBrollKeyword(cut, ''),
      }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      if (res.status === 422) { const e = new Error(data.error || 'BROLL 자동 선택 실패'); e.soft = true; throw e }
      throw new Error(data.error || 'BROLL 자동 선택 실패')
    }
    return data
  }

  // 화면 녹화 대체 — URL 영상을 헤드리스로 캡처(페이지에서 미디어 URL 추출 → ffmpeg).
  const runBrollUrlCapture = async (cut, url) => {
    const dur = brollTargetDuration || cutDuration(cut)
    const res = await fetch(`${YEORI_SERVER}/api/capture-video-url`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url, cutNo: cut.no, epNum: episode.number, duration: dur, trimMode: brollTrimMode }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || 'URL 캡처 실패')
    return data
  }

  // BROLL "웹 영상 구간 녹화"(screen-scenario) — 대본 CLIP: 필드와 같은 경로.
  // ⚠️ 리뷰·비평 목적의 짧은 인용(공정이용) 전제. 클립은 필요 최소 길이로.
  const [clipInput, setClipInput] = useState({})   // { [cutNo]: "<url> @ 45 +10" }
  const [clipBusy, setClipBusy] = useState({})
  const [clipLog, setClipLog] = useState({})
  const parseClipExpr = (raw) => {
    let rest = String(raw || '').trim(); if (!rest) return null
    let clipDuration = 0, clipSeek = 0
    const dm = rest.match(/\s\+\s*(\d+(?:\.\d+)?)\s*$/); if (dm) { clipDuration = Number(dm[1]); rest = rest.slice(0, dm.index).trim() }
    const sm = rest.match(/\s@\s*(\d{1,2}(?::\d{2}){1,2}|\d+(?:\.\d+)?)\s*$/)
    if (sm) { const t = sm[1]; clipSeek = t.includes(':') ? t.split(':').map(Number).reduce((a, n) => a * 60 + n, 0) : Number(t); rest = rest.slice(0, sm.index).trim() }
    return /^https?:\/\//i.test(rest) ? { clipUrl: rest, clipSeek, clipDuration } : null
  }
  const runBrollClip = async (cut) => {
    const expr = clipInput[cut.no] ?? (cut.clipUrl ? `${cut.clipUrl}${cut.clipSeek ? ` @ ${cut.clipSeek}` : ''}${cut.clipDuration ? ` +${cut.clipDuration}` : ''}` : '')
    const parsed = parseClipExpr(expr)
    if (!parsed || episode?.number == null) return
    setClipBusy(p => ({ ...p, [cut.no]: true }))
    setClipLog(p => ({ ...p, [cut.no]: '' }))
    const append = (l) => setClipLog(p => ({ ...p, [cut.no]: ((p[cut.no] || '') + l + '\n').slice(-4000) }))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/broll-clip`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo: cut.no, ...parsed, clipDuration: parsed.clipDuration || cutDuration(cut) }),
      })
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = ''
      for (;;) {
        const { value, done } = await reader.read(); if (done) break
        buf += dec.decode(value, { stream: true })
        const parts = buf.split('\n\n'); buf = parts.pop()
        for (const part of parts) {
          const line = part.replace(/^data: /, '').trim(); if (!line) continue
          let ev; try { ev = JSON.parse(line) } catch { continue }
          if (ev.type === 'start') append(`▶ 녹화 시작 — ${ev.target} (${ev.duration}초)`)
          else if (ev.type === 'log') append(ev.line)
          else if (ev.type === 'done') {
            if (ev.ok) { append('✅ 완료 — cut_' + String(cut.no).padStart(2, '0') + '.mp4 (검토 후 G4 승인)'); clearRejectedReview(cut.no) }
            else append(`❌ ${ev.error}`)
          }
        }
      }
    } catch (e) { append(`❌ ${e.message}`) }
    finally { setClipBusy(p => ({ ...p, [cut.no]: false })) }
  }

  // 수동 패널용 — BROLL 화면 녹화 섹션의 "URL로 헤드리스 제작"
  const [brollUrlInput, setBrollUrlInput] = useState({})   // { [cutNo]: string }
  const [brollUrlBusy, setBrollUrlBusy] = useState({})
  const [brollUrlResult, setBrollUrlResult] = useState({})
  const doBrollUrlCapture = async (cut) => {
    const url = String(brollUrlInput[cut.no] || '').trim()
    if (!url || !episode.number) return
    setBrollUrlBusy(p => ({ ...p, [cut.no]: true }))
    setBrollUrlResult(p => ({ ...p, [cut.no]: null }))
    try {
      const data = await runBrollUrlCapture(cut, url)
      setBrollUrlResult(p => ({ ...p, [cut.no]: data }))
      clearRejectedReview(cut.no)
    } catch (e) {
      setBrollUrlResult(p => ({ ...p, [cut.no]: { error: e.message } }))
    } finally {
      setBrollUrlBusy(p => ({ ...p, [cut.no]: false }))
    }
  }

  // BROLL Pexels 패널 — "AI로 자동 선택 → 제작" (자동실행과 같은 /api/broll-auto)
  const [brollAutoBusy, setBrollAutoBusy] = useState({})
  const [brollAutoResult, setBrollAutoResult] = useState({})
  const runBrollAutoManual = async (cut) => {
    if (!episode.number) return
    setBrollAutoBusy(p => ({ ...p, [cut.no]: true }))
    setBrollAutoResult(p => ({ ...p, [cut.no]: null }))
    try {
      const data = await autoProduceBroll(cut)
      setBrollAutoResult(p => ({ ...p, [cut.no]: data }))
      clearRejectedReview(cut.no)
    } catch (e) {
      setBrollAutoResult(p => ({ ...p, [cut.no]: { error: e.message } }))
    } finally {
      setBrollAutoBusy(p => ({ ...p, [cut.no]: false }))
    }
  }

  const runAutoByType = async () => {
    if (autoRunning || !episode?.number) return
    autoStopRef.current = false
    setAutoRunning(true)
    setAutoLog([])
    const targets = allCuts.filter(c => MANUAL_TYPES.includes(c.cutType || 'YEORI'))
    autoPush({ kind: 'info', msg: `대상 ${targets.length}컷 — 자동실행 시작` })
    let ok = 0, skip = 0, fail = 0
    for (const cut of targets) {
      if (autoStopRef.current) { autoPush({ kind: 'info', msg: '사용자 중단' }); break }
      const type = cut.cutType
      if (autoSkipDone && videoStatus[cut.no]) {
        skip++; autoPush({ kind: 'skip', cutNo: cut.no, type, msg: '이미 완료' }); continue
      }
      // 컷에 스튜디오 소스 파일이 지정돼 있으면 유형 무관하게 소스→컷 경로로
      const studioSrc = String(cut.sourcePath || cut.studioSource || s2cPath[cut.no] || '').trim()
      if (studioSrc) {
        autoPush({ kind: 'run', cutNo: cut.no, type, msg: '스튜디오 소스로 제작 중…' })
        try {
          const r = await fetch(`${YEORI_SERVER}/api/source-to-cut`, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              epNum: episode.number, cutNo: cut.no, srcPath: studioSrc,
              duration: cutDuration(cut), trimStart: cut.trimStart ?? '', trimMode: 'start',
              motion: cut.motion || styleFor(type)?.motion || 'none', fit: cut.fit || 'cover',
            }),
          })
          const d = await r.json().catch(() => ({}))
          if (r.status === 404 && cut.clipUrl) {
            // SRC 파일 아직 없음 + CLIP 있음 → 웹 영상 구간 녹화로 폴백
            autoPush({ kind: 'run', cutNo: cut.no, type, msg: 'SRC 파일 없음 → CLIP 웹 영상 구간 녹화' })
            await runBrollClip(cut)
            ok++; clearRejectedReview(cut.no); autoPush({ kind: 'ok', cutNo: cut.no, type, msg: '완료 · CLIP 녹화 (검토 후 G4 승인)' })
            continue
          }
          if (!r.ok) throw new Error(d.error || '소스→컷 실패')
          let extra = ''
          if (autoDoOverlay && cut.subtitle && typeStyles[type]?.overlay?.enabled) {
            const ov = await runOverlay(cut); extra = ov?.ok ? ' + 손글씨' : ''
          }
          ok++; clearRejectedReview(cut.no); autoPush({ kind: 'ok', cutNo: cut.no, type, msg: `완료 · 스튜디오 소스(${d.kind})${extra}` })
        } catch (e) {
          fail++; autoPush({ kind: 'error', cutNo: cut.no, type, msg: e.message })
        }
        continue
      }
      // SRC 없고 CLIP 만 있는 BROLL 컷
      if (type === 'BROLL' && cut.clipUrl && !studioSrc) {
        autoPush({ kind: 'run', cutNo: cut.no, type, msg: 'CLIP 웹 영상 구간 녹화 중…' })
        try { await runBrollClip(cut); ok++; clearRejectedReview(cut.no); autoPush({ kind: 'ok', cutNo: cut.no, type, msg: '완료 · CLIP 녹화 (검토 후 G4 승인)' }) }
        catch (e) { fail++; autoPush({ kind: 'error', cutNo: cut.no, type, msg: e.message }) }
        continue
      }
      const brMode = getBrollSourceMode(cut.no)
      const ccMode = getCapcutMode(cut.no)
      const brollUrl = String(cut.brollUrl || cut.sourceUrl || '').trim()
      // 컷에 소스 URL(대본 URL: 필드)이 있으면 소스 모드와 무관하게 헤드리스 URL 캡처로 처리
      const brollViaUrl = type === 'BROLL' && !!brollUrl
      if (((type === 'BROLL' && brMode === 'record') || (type === 'CAPCUT' && ccMode === 'record')) && !brollViaUrl) {
        skip++
        autoPush({
          kind: 'skip', cutNo: cut.no, type,
          msg: type === 'BROLL'
            ? '화면 녹화 — 컷에 소스 URL을 넣으면 자동, 아니면 수동 녹화'
            : 'CapCut 녹화 — 텍스트/모션 컷이면 제작방식 HTML + 모션(타이핑·떠오름) 으로 바꾸면 자동. 헤어라인 등은 수동/CDP 스크립트.',
        })
        continue
      }
      autoPush({ kind: 'run', cutNo: cut.no, type, msg: '제작 중…' })
      try {
        if (brollViaUrl) {
          await runBrollUrlCapture(cut, brollUrl)
          ok++; clearRejectedReview(cut.no); autoPush({ kind: 'ok', cutNo: cut.no, type, msg: `완료 · URL 캡처` })
        } else if (type === 'GRAPHIC' || type === 'CAPCUT') {
          await autoProduceGraphicish(cut)
          let extra = ''
          if (autoDoOverlay && cut.subtitle && typeStyles[type]?.overlay?.enabled) {
            const ov = await runOverlay(cut)
            extra = ov?.ok ? ' + 손글씨' : ov?.error ? ` (손글씨 실패: ${ov.error})` : ''
          }
          ok++; clearRejectedReview(cut.no); autoPush({ kind: 'ok', cutNo: cut.no, type, msg: `완료${extra}` })
        } else if (type === 'BROLL') {
          const r = await autoProduceBroll(cut)
          ok++; clearRejectedReview(cut.no); autoPush({ kind: 'ok', cutNo: cut.no, type, msg: `완료 · ${r.aiUsed ? 'AI검색어' : '검색어'} "${r.query}"` })
        }
      } catch (e) {
        if (e.soft) { skip++; autoPush({ kind: 'skip', cutNo: cut.no, type, msg: e.message }) }
        else { fail++; autoPush({ kind: 'error', cutNo: cut.no, type, msg: e.message }) }
      }
    }
    autoPush({ kind: 'info', msg: `끝 — 완료 ${ok} · 건너뜀 ${skip} · 실패 ${fail}` })
    setAutoRunning(false)
  }

  const renderAutoRunCard = () => {
    const targets = allCuts.filter(c => MANUAL_TYPES.includes(c.cutType || 'YEORI'))
    const byType = targets.reduce((m, c) => ((m[c.cutType] = (m[c.cutType] || 0) + 1), m), {})
    return (
      <div className={s.card}>
        <button className={s.collapseToggle} onClick={() => setAutoOpen(v => !v)}>
          {autoOpen ? '▼' : '▶'} 유형별 자동실행 — GRAPHIC · CAPCUT(HTML) · BROLL(Pexels) 일괄 제작
        </button>
        {autoOpen && (
          <>
            <div className={s.emptyHint}>
              헤드리스로 만들 수 있는 컷만 유형에 맞게 자동 제작합니다. 대본 컷 필드가 소스를 결정합니다:
              <br />• <b>SRC:</b> 로컬 파일 → 규격화(source-to-cut, <code>sources/X</code>=녹화 폴더) · <b>CLIP:</b> 웹 영상 구간 화면녹화 · <b>URL:</b> 영상 페이지 미디어 직접 캡처
              &nbsp;— 있으면 유형·소스모드 무관하게 우선 적용
              <br />• <b>GRAPHIC/CAPCUT</b>: <b>HTML:</b> (.html) 있으면 그 목업 캡처, 없으면 유형 스타일·기본 모션 자동 템플릿. CP 있으면 손글씨까지. (<code>HTML: AE_제작대상_수동</code> = 스킵)
              <br />• <b>BROLL</b>: <b>BQ:</b> 있으면 그 검색어, 없으면 컷 묘사(SC/VP) → AI 검색어로 Pexels 자동 선택 → 규격화
              <br />• <b>MOTION:</b> 있으면 그 모션을 캡처/이미지에 얹음
              <br /><b>⚠️ CLIP</b>은 타인 영상 화면녹화 — 리뷰·비평 목적의 짧은 인용(공정이용) 전제, 사용 책임은 제작자에게.
              <br /><b>CapCut 데스크톱 녹화, 소스 지정(SRC/CLIP/URL) 없는 화면 녹화 컷은 건너뜁니다</b>(수동 진행).
            </div>
            <div className={s.autoNote}>
              대상: 총 {targets.length}컷
              {Object.entries(byType).map(([k, v]) => ` · ${k} ${v}`).join('')}
              {' '}(YEORI 등 파이프라인 컷 제외)
            </div>
            <div className={s.radioRow}>
              <label className={s.radioLabel}>
                <input type="checkbox" checked={autoSkipDone} onChange={e => setAutoSkipDone(e.target.checked)} />
                이미 완료된 컷 건너뛰기
              </label>
              <label className={s.radioLabel}>
                <input type="checkbox" checked={autoDoOverlay} onChange={e => setAutoDoOverlay(e.target.checked)} />
                손글씨 오버레이도 자동
              </label>
            </div>
            <div className={s.editorActions}>
              <button className={s.captureBtn} disabled={autoRunning || !episode?.number || !targets.length}
                onClick={runAutoByType}>
                {autoRunning ? '⏳ 자동실행 중…' : '▶ 유형별 자동실행'}
              </button>
              {autoRunning && (
                <button className={s.stopBtn} onClick={() => { autoStopRef.current = true }}>중단</button>
              )}
              {!episode?.number && <span className={s.emptyHint}>활성 에피소드가 필요합니다.</span>}
            </div>
            {autoLog.length > 0 && (
              <div className={s.cutList} style={{ marginTop: 8 }}>
                {autoLog.map((l, i) => (
                  <div key={i} className={
                    l.kind === 'error' ? s.resultError : l.kind === 'ok' ? s.resultOk : s.autoNote
                  }>
                    {l.kind === 'ok' ? '✅' : l.kind === 'error' ? '❌' : l.kind === 'skip' ? '⏭' : l.kind === 'run' ? '⏳' : 'ℹ'}
                    {' '}{l.cutNo != null ? `컷 ${l.cutNo} [${l.type}] — ` : ''}{l.msg}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // 컷 카드 하단 — CP 있는 GRAPHIC/CAPCUT 컷의 오버레이 상태/재적용만.
  const renderOverlayStatus = (cut) => {
    if (!cut.subtitle) return null
    const ov = typeStyles[cut.cutType]?.overlay
    const r = overlayResult[cut.no]
    return (
      <div className={s.subPanel}>
        {!ov?.enabled ? (
          <div className={s.autoNote}>
            손글씨 오버레이: 대본 CP “{cut.subtitle}” 감지됨. “유형별 기본 제작 스타일 → {cut.cutType} → 손글씨 오버레이”를 켜면
            제작 실행 시 그 스타일로 자동 합성됩니다.
          </div>
        ) : (
          <>
            <div className={s.emptyHint}>
              손글씨 오버레이 ON — CP “{cut.subtitle}” + {cut.cutType} 스타일({ov.bubble}/{ov.position}/{OVERLAY_TIMINGS.find(([v]) => v === ov.timing)?.[1]}).
              제작 실행 시 자동 적용되며, 스타일을 바꿨으면 아래로 재적용하세요.
            </div>
            <div className={s.editorActions}>
              <button className={s.previewBtn} disabled={overlayBusy[cut.no] || !videoStatus[cut.no]} onClick={() => runOverlay(cut)}>
                {overlayBusy[cut.no] ? '⏳ 합성 중…' : '오버레이 재적용'}
              </button>
            </div>
            {r && (
              r.error ? (
                <div className={s.resultError}>❌ {r.error}</div>
              ) : (
                <div className={s.resultOk}>
                  ✅ 오버레이 적용됨 — {r.outputPath?.split(/[/\\]/).pop()} ({r.sizeKB}KB)
                  <br />
                  <video className={s.makingVideo}
                    src={`${epMediaUrl(episode, 'video')}/${r.outputPath?.split(/[/\\]/).pop()}?t=${r._ts || 0}`}
                    controls />
                </div>
              )
            )}
          </>
        )}
      </div>
    )
  }

  // ────────────────────────────────────────────────────────────────────────
  // 인라인 패널 렌더러 (컷 타입별)
  // ────────────────────────────────────────────────────────────────────────
  // GRAPHIC / CAPCUT(html 모드) 공용 — HTML 소스 선택 + 편집기 + 제작.
  const renderHtmlCapturePanel = (cut) => (
    <>
      <div className={s.settingGroup}>
        <div className={s.settingLabel}>HTML 소스</div>
        <select value={selectedHtmlFile} disabled={htmlFilesLoading}
          onChange={e => applyHtmlFileChoice(e.target.value, cut)}>
          <option value="__auto__">자동 템플릿 (유형별 스타일로 채우기)</option>
          {episodeHtmlFiles.map(f => <option key={f} value={f}>{f}</option>)}
        </select>
        <div className={s.emptyHint}>
          {htmlFilesLoading
            ? 'HTML 파일 목록 불러오는 중…'
            : selectedHtmlFile === '__auto__'
              ? `자동 템플릿: ${cut.cutType} 유형 기본 스타일로 이 컷 문구를 채웁니다.`
              : `${selectedHtmlFile}에서 CUT ${cut.no} 부분만 잘라 캡처합니다.`}
        </div>
      </div>

      <div className={s.editorActions}>
        <label className={s.durationField}>
          길이(초)
          <input type="number" min="1" value={duration}
            onChange={e => setDuration(parseInt(e.target.value) || 1)} />
        </label>
        {selectedHtmlFile !== '__auto__' && (
          <label className={s.durationField}>
            목업 위치
            <select value={mockAlign} onChange={e => setMockAlign(e.target.value)}>
              <option value="center">가운데</option>
              <option value="top">위쪽으로 붙이기(아래에 자막 자리)</option>
            </select>
          </label>
        )}
        <button className={s.previewBtn} onClick={() => setPreviewHtml(htmlSource)}>미리보기</button>
        <button className={s.captureBtn} disabled={capturing} onClick={captureGraphic}
          style={overwriteArmed === cut.no ? { borderColor: '#b45309', color: '#f59e0b' } : undefined}>
          {capturing ? '⏳ 제작 중…'
            : overwriteArmed === cut.no ? '⚠ 한 번 더 누르면 덮어씀'
              : selectedHtmlFile === '__auto__' ? '제작 실행 (텍스트카드)' : '제작 실행 (목업 캡처)'}
        </button>
      </div>
      {overwriteArmed === cut.no && (
        <div className={s.emptyHint} style={{ color: '#f59e0b' }}>
          이 컷은 이미 만든 영상(cut_{String(cut.no).padStart(2, '0')}.mp4)이 있습니다. 지금 누르면 <b>검은 배경 텍스트카드</b>로 바뀝니다.
          사진·영상 컷의 길이만 바꾸려면 아래 “사진 시퀀스” 또는 “스튜디오 소스로 컷 만들기”에서 다시 만드세요(직전 영상은 _manual_work/에 백업됩니다).
        </div>
      )}

      <div className={s.settingLabel}>HTML 소스 (미세조정용 — 이 내용 그대로 캡처됩니다)</div>
      <textarea
        className={s.htmlEditor}
        value={htmlSource}
        onChange={e => setHtmlSource(e.target.value)}
        spellCheck={false}
      />

      {previewHtml && (() => {
        // 에피소드 화면비율대로 미리보기 — 긴 변을 250px 로 축소
        const scale = 250 / Math.max(epDims.w, epDims.h)
        return (
          <div className={s.previewWrap}>
            <div style={{ width: epDims.w * scale, height: epDims.h * scale, overflow: 'hidden', borderRadius: 10, border: '1px solid var(--border)', background: '#000' }}>
              <iframe title="graphic-preview" srcDoc={previewHtml}
                style={{ width: epDims.w, height: epDims.h, border: 'none', transform: `scale(${scale})`, transformOrigin: 'top left' }} />
            </div>
          </div>
        )
      })()}
      {captureResult && (
        captureResult.error ? (
          <div className={s.resultError}>❌ {captureResult.error}</div>
        ) : (
          <div className={s.resultOk}>
            ✅ 저장됨 — 이미지: {captureResult.imagePath} · 영상: {captureResult.videoPath}
            <br />
            <video className={s.makingVideo} controls
              src={`${epMediaUrl(episode, 'video')}/cut_${String(cut.no).padStart(2, '0')}.mp4?t=${captureResult._ts || 0}`} />
          </div>
        )
      )}

      <div className={s.settingGroup} style={{ marginTop: 16, borderTop: '1px dashed var(--border)', paddingTop: 12 }}>
        <div className={s.settingLabel}>🖼 사진 시퀀스로 만들기 (사진 여러 장 크로스페이드/켄번즈 줌)</div>
        <div className={s.emptyHint}>
          자동 템플릿은 배경이 단색 고정이라 사진을 못 씁니다. 아래서 사진을 순서대로 고르면
          1장=천천히 확대(켄번즈 줌), 2장 이상=크로스페이드+줌으로 이어붙입니다. 클릭한 순서대로 등장합니다.
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
          {seqImages.length === 0 && <span className={s.emptyHint}>02_images에 사진이 없습니다.</span>}
          {seqImages.map(img => {
            const file = img.url.split('/').pop()
            const order = seqSelected.indexOf(file)
            const picked = order !== -1
            return (
              <div key={img.url} onClick={() => toggleSeqImage(file)} title={file}
                style={{
                  position: 'relative', width: 70, height: 124, borderRadius: 6, overflow: 'hidden',
                  cursor: 'pointer', border: picked ? '3px solid #5BB8FF' : '1px solid var(--border)',
                  opacity: picked ? 1 : 0.85, flexShrink: 0,
                }}>
                <img src={img.url} alt={file} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                {picked && (
                  <span style={{
                    position: 'absolute', top: 2, left: 2, background: '#5BB8FF', color: '#0C0A10',
                    fontSize: 11, fontWeight: 700, borderRadius: '50%', width: 18, height: 18,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}>{order + 1}</span>
                )}
              </div>
            )
          })}
        </div>
        <div className={s.editorActions} style={{ marginTop: 8 }}>
          <label className={s.durationField}>
            효과
            <select value={seqEffect} onChange={e => setSeqEffect(e.target.value)}>
              <option value="auto">자동(1장=줌 / 2장+=크로스페이드+줌)</option>
              <option value="crossfade">크로스페이드만</option>
              <option value="kenburns">켄번즈 줌만</option>
              <option value="both">크로스페이드+줌</option>
            </select>
          </label>
          <label className={s.durationField}>
            맞춤
            <select value={seqFit} onChange={e => setSeqFit(e.target.value)}>
              <option value="cover">꽉 채우기(크롭) — 인물 사진용</option>
              <option value="contain">전체 보이기(레터박스) — 스크린샷/목업용</option>
            </select>
          </label>
          {String(cut.narration || '').trim() && !/^(없음|-)$/.test(String(cut.narration).trim()) ? (
            <span className={s.emptyHint} style={{ margin: 0 }}>
              🔊 나레이션: 대본에 있음 → 최종본에서 TTS 음성(G3)으로 자동으로 들어갑니다(컷 영상은 무음으로 만듭니다)
            </span>
          ) : (
            <label className={s.durationField}>
              나레이션
              <select value={seqAudio} onChange={e => setSeqAudio(e.target.value)}>
                <option value="">없음(무음)</option>
                {seqAudioList.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
            </label>
          )}
          <button className={s.previewBtn} disabled={seqBusy || !seqSelected.length}
            onClick={() => runImageSequence(cut, true)}>
            {seqBusy ? '⏳ 렌더 중…' : `미리보기 생성 (${seqSelected.length}장)`}
          </button>
          {seqResult && !seqResult.error && seqResult.preview && (
            <button className={s.captureBtn} disabled={seqBusy} onClick={() => runImageSequence(cut, false)}>
              이 결과로 확정 (cut_{String(cut.no).padStart(2, '0')}.mp4로 저장)
            </button>
          )}
        </div>
        {seqResult && (
          seqResult.error ? (
            <div className={s.resultError}>❌ {seqResult.error}</div>
          ) : (
            <div className={s.resultOk}>
              {seqResult.preview ? '✅ 미리보기 생성됨 (실제 컷 파일은 아직 안 바뀜 — 확인 후 확정하세요)' : '✅ 확정 저장됨 — 실제 cut 파일이 교체되었습니다'}
              {seqResult.audioApplied ? ' · 🔊 나레이션 포함' : seqResult.audioSkipped ? ` · 🔇 컷 영상은 무음 — ${seqResult.audioSkipped}` : ' · 🔇 무음'}
              <br />
              <video className={s.makingVideo} controls
                src={`${epMediaUrl(episode, 'video')}${seqResult.preview ? '/_manual_work' : ''}/cut_${String(cut.no).padStart(2, '0')}${seqResult.preview ? '_preview' : ''}.mp4?t=${seqResult._ts}`} />
            </div>
          )
        )}
      </div>
    </>
  )

  const renderGraphicPanel = (cut) => (
    <div className={s.subPanel}>
      <GraphicCardGenerator cut={cut} epNum={episode?.number} episode={episode} />
      {renderHtmlCapturePanel(cut)}
    </div>
  )

  const renderBrollPanel = (cut) => {
    const mode = getBrollSourceMode(cut.no)
    const pick = brollPexelsPick[cut.no]
    const dlResult = brollDownloadResult[cut.no]
    return (
      <div className={s.subPanel}>
        <div className={s.settingLabel}>소스 선택</div>
        <div className={s.radioRow}>
          <button
            className={mode === 'pexels' ? s.captureBtn : s.previewBtn}
            onClick={() => setBrollSourceMode(p => ({ ...p, [cut.no]: 'pexels' }))}>
            Pexels 검색
          </button>
          <button
            className={mode === 'record' ? s.captureBtn : s.previewBtn}
            onClick={() => setBrollSourceMode(p => ({ ...p, [cut.no]: 'record' }))}>
            화면 녹화
          </button>
        </div>

        {mode === 'pexels' ? (
          <>
            <div className={s.editorActions}>
              <button className={s.captureBtn}
                disabled={brollAutoBusy[cut.no] || !episode.number}
                onClick={() => runBrollAutoManual(cut)}>
                {brollAutoBusy[cut.no] ? '⏳ AI 선택 중…' : '✨ AI로 자동 선택 → 제작'}
              </button>
              <span className={s.emptyHint}>컷 묘사로 검색어를 만들어 Pexels 영상을 골라 규격화합니다.</span>
            </div>
            {brollAutoResult[cut.no] && (
              brollAutoResult[cut.no].error ? (
                <div className={s.resultError}>❌ {brollAutoResult[cut.no].error}</div>
              ) : (
                <div className={s.resultOk}>
                  ✅ {brollAutoResult[cut.no].aiUsed ? 'AI검색어' : '검색어'} “{brollAutoResult[cut.no].query}” — {brollAutoResult[cut.no].outputPath || brollAutoResult[cut.no].finalPath}
                </div>
              )
            )}
            <div className={s.urlRow}>
              <input className={s.urlInput} value={sourceQuery} placeholder="예: slot machine lever"
                onChange={e => setSourceQuery(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && searchSources()} />
              <button className={s.previewBtn} disabled={sourceSearching || !sourceQuery.trim()} onClick={searchSources}>
                {sourceSearching ? '⏳' : '검색'}
              </button>
              <div className={s.radioRow}>
                {[['portrait', '세로우선'], ['landscape', '가로'], ['all', '전체']].map(([v, l]) => (
                  <label key={v} className={s.radioLabel}>
                    <input type="radio" name={`broll-orient-${cut.no}`} value={v}
                      checked={sourceOrientation === v} onChange={() => setSourceOrientation(v)} />
                    {l}
                  </label>
                ))}
              </div>
            </div>

            {sourceError && <div className={s.resultError}>❌ {sourceError}</div>}

            {sourceResults.filter(r => r.type === 'video').length > 0 && (
              <div className={s.sourceGrid}>
                {sourceResults.filter(r => r.type === 'video').map(item => (
                  <div key={item.id}
                    className={`${s.sourceCard} ${pick?.id === item.id ? s.sourceCardActive : ''}`}
                    onClick={() => setBrollPexelsPick(p => ({ ...p, [cut.no]: item }))}>
                    <img src={item.thumbnail} alt={item.title} className={s.sourceThumb} loading="lazy" />
                    <div className={s.sourceMeta}>
                      <span className={s.sourcePhotographer}>{item.photographer || '작자 미상'}</span>
                      <span className={s.sourceDuration}>{item.duration}초</span>
                    </div>
                    <div className={s.radioLabel}>
                      <input type="radio" name={`broll-pick-${cut.no}`} readOnly checked={pick?.id === item.id} />
                      {pick?.id === item.id ? '선택됨' : '선택'}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className={s.editorActions}>
              <label className={s.durationField}>
                길이(초)
                <input type="number" min="1" value={brollTargetDuration}
                  onChange={e => setBrollTargetDuration(parseInt(e.target.value) || 1)} />
              </label>
              <button className={s.captureBtn}
                disabled={!pick || brollDownloading[cut.no] || !episode.number}
                onClick={() => runBrollDownload(cut)}>
                {brollDownloading[cut.no] ? '⏳ 제작 중…' : '제작 실행'}
              </button>
              {!pick && <span className={s.emptyHint}>검색 결과에서 영상을 하나 선택하세요.</span>}
            </div>

            {dlResult && (
              dlResult.error ? (
                <div className={s.resultError}>❌ {dlResult.error}</div>
              ) : (
                <div className={s.resultOk}>
                  ✅ 저장됨 — {dlResult.outputPath}
                  {dlResult.duration != null && <> ({dlResult.duration?.toFixed?.(1) ?? dlResult.duration}초)</>}
                </div>
              )
            )}

            <div className={s.pexelsCredit}>
              Videos provided by <a href="https://www.pexels.com" target="_blank" rel="noopener noreferrer">Pexels</a>
            </div>
          </>
        ) : (
          <>
            <div className={s.settingGroup}>
              <div className={s.settingLabel}>영상 URL — 헤드리스 캡처 (화면 녹화 없이)</div>
              <div className={s.urlRow}>
                <input className={s.urlInput}
                  value={brollUrlInput[cut.no] ?? brollUrl}
                  placeholder="영상 페이지 또는 mp4/webm/m3u8 URL"
                  onChange={e => setBrollUrlInput(p => ({ ...p, [cut.no]: e.target.value }))} />
                <button className={s.previewBtn}
                  disabled={!(brollUrlInput[cut.no] ?? brollUrl)}
                  onClick={() => window.open(brollUrlInput[cut.no] ?? brollUrl, '_blank', 'noopener,noreferrer')}>열기</button>
                <button className={s.captureBtn}
                  disabled={brollUrlBusy[cut.no] || !(brollUrlInput[cut.no] ?? brollUrl) || !episode.number}
                  onClick={() => doBrollUrlCapture(cut)}>
                  {brollUrlBusy[cut.no] ? '⏳ 캡처 중…' : 'URL로 제작'}
                </button>
              </div>
              <div className={s.emptyHint}>
                페이지에서 실제 미디어 URL(mp4·webm·m3u8)을 추출해 ffmpeg로 직접 받아 1080×1920로 규격화합니다.
                blob/DRM/캔버스 렌더링 영상은 추출 불가 → 아래 데스크톱 녹화를 쓰세요.
              </div>
              {brollUrlResult[cut.no] && (
                brollUrlResult[cut.no].error ? (
                  <div className={s.resultError}>❌ {brollUrlResult[cut.no].error}</div>
                ) : (
                  <div className={s.resultOk}>
                    ✅ 편집 완료 — {brollUrlResult[cut.no].finalPath}
                    {brollUrlResult[cut.no].finalDuration != null &&
                      <> ({(brollUrlResult[cut.no].finalDuration).toFixed?.(1) ?? brollUrlResult[cut.no].finalDuration}초)</>}
                    <br /><span className={s.emptyHint}>소스: {brollUrlResult[cut.no].mediaUrl}</span>
                  </div>
                )
              )}
            </div>

            <div className={s.settingGroup} style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              <div className={s.settingLabel}>웹 영상 구간 녹화 (screen-scenario · 대본 <code>CLIP:</code> 와 동일)</div>
              <div className={s.urlRow}>
                <input className={s.urlInput}
                  value={clipInput[cut.no] ?? (cut.clipUrl ? `${cut.clipUrl}${cut.clipSeek ? ` @ ${cut.clipSeek}` : ''}${cut.clipDuration ? ` +${cut.clipDuration}` : ''}` : '')}
                  placeholder="https://youtube.com/watch?v=… @ 0:45 +10   (@ 시크, + 길이(초))"
                  onChange={e => setClipInput(p => ({ ...p, [cut.no]: e.target.value }))} />
                <button className={s.previewBtn}
                  disabled={!parseClipExpr(clipInput[cut.no] ?? cut.clipUrl ?? '')}
                  onClick={() => {
                    const p = parseClipExpr(clipInput[cut.no] ?? (cut.clipUrl ? `${cut.clipUrl}${cut.clipSeek ? ` @ ${cut.clipSeek}` : ''}` : ''))
                    if (!p) return
                    const u = new URL(p.clipUrl)
                    if (p.clipSeek > 0) u.searchParams.set('t', String(Math.floor(p.clipSeek)))
                    window.open(u.href, '_blank', 'noopener,noreferrer')
                  }}>▶ 타임코드 확인</button>
                <button className={s.captureBtn}
                  disabled={clipBusy[cut.no] || !episode.number || !parseClipExpr(clipInput[cut.no] ?? cut.clipUrl ?? '')}
                  onClick={() => runBrollClip(cut)}>
                  {clipBusy[cut.no] ? '⏳ 녹화 중…' : '구간 녹화'}
                </button>
              </div>
              <div className={s.emptyHint}>
                디버깅 Chrome(9222, <code>start_gen.bat</code>)의 새 탭에서 영상을 열어 지정 구간을 CDP 화면녹화 →
                1080×1920 규격화 → <b>cut_{String(cut.no).padStart(2, '0')}.mp4</b>. 오디오는 버립니다(G3 나레이션 별도).
                <br /><b>⚠️ 저작권</b>: 타인 영상의 화면녹화입니다. <b>리뷰·비평·해설 목적의 짧은 인용(공정이용)</b> 전제로만 —
                필요 최소 길이, 원본 대체가 아닌 논평 대상, 출처 표기 권장. 사용 판단·책임은 제작자에게 있습니다.
              </div>
              {clipLog[cut.no] && (
                <pre style={{ marginTop: 8, maxHeight: 160, overflow: 'auto', fontSize: 11, background: 'var(--bg2, #111)', padding: 8, borderRadius: 6, whiteSpace: 'pre-wrap' }}>{clipLog[cut.no]}</pre>
              )}
            </div>

            <div className={s.settingLabel} style={{ marginTop: 10, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
              또는 데스크톱 화면 녹화
            </div>
            <div className={s.emptyHint}>
              녹화 자체는 자동화하지 않습니다 — 검색 메타를 채우고 브라우저를 연 뒤, 원하는 영상을
              직접 찾아 재생하면서 아래 녹화 버튼으로 캡처하세요. 이 PC는 시스템 오디오(스테레오 믹스)도
              같이 잡혀서 소리 있는 영상으로 녹화됩니다.
            </div>
            <div className={s.settingRow}>
              <div className={s.settingGroup}>
                <div className={s.settingLabel}>검색 카테고리</div>
                <input className={s.urlInput} value={brollSearchCategory}
                  placeholder="예: 뮤직비디오, 무대 직캠, 인터뷰"
                  onChange={e => setBrollSearchCategory(e.target.value)} />
              </div>
              <div className={s.settingGroup}>
                <div className={s.settingLabel}>검색 주제어</div>
                <input className={s.urlInput} value={brollSearchKeyword}
                  placeholder="예: LE SSERAFIM Easy"
                  onChange={e => setBrollSearchKeyword(e.target.value)} />
              </div>
              <div className={s.settingGroup}>
                <div className={s.settingLabel}>제목(선택)</div>
                <input className={s.urlInput} value={brollSearchTitle}
                  placeholder="예: 공식 M/V"
                  onChange={e => setBrollSearchTitle(e.target.value)} />
              </div>
            </div>
            <div className={s.editorActions}>
              <button className={s.previewBtn} disabled={brollBrowserOpening} onClick={openRecordingBrowser}>
                {brollBrowserOpening ? '⏳ 여는 중…' : '🔍 브라우저 열기 (유튜브 검색)'}
              </button>
            </div>
            <div className={s.settingRow}>
              <div className={s.settingGroup}>
                <div className={s.settingLabel}>녹화 품질</div>
                <div className={s.radioRow}>
                  {['low', 'medium', 'high'].map(q => (
                    <label key={q} className={s.radioLabel}>
                      <input type="radio" name={`broll-quality-${cut.no}`} value={q}
                        checked={brollQuality === q} onChange={() => setBrollQuality(q)} disabled={brollRecording} />
                      {q}
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className={s.settingRow}>
              <div className={s.settingGroup}>
                <div className={s.settingLabel}>녹화 영역</div>
                <div className={s.radioRow}>
                  <label className={s.radioLabel}>
                    <input type="radio" name={`broll-region-${cut.no}`} value="full"
                      checked={brollRegionMode === 'full'} onChange={() => setBrollRegionMode('full')} disabled={brollRecording} />
                    전체화면
                  </label>
                  <label className={s.radioLabel}>
                    <input type="radio" name={`broll-region-${cut.no}`} value="custom"
                      checked={brollRegionMode === 'custom'} onChange={() => setBrollRegionMode('custom')} disabled={brollRecording} />
                    특정영역
                  </label>
                  {brollRegionMode === 'custom' && (
                    <div className={s.regionInputs}>
                      {['x', 'y', 'w', 'h'].map(k => (
                        <label key={k} className={s.regionField}>
                          {k}
                          <input type="number" value={brollRegion[k]} disabled={brollRecording}
                            onChange={e => setBrollRegion(prev => ({ ...prev, [k]: parseInt(e.target.value) || 0 }))} />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
                {brollRegionMode === 'full' && (
                  <div className={s.emptyHint}>
                    녹화 시작을 누르면 3초 뒤에 실제로 녹화가 시작됩니다 — 그 사이 대상 화면으로 전환하세요.
                  </div>
                )}
              </div>

              <div className={s.settingGroup}>
                <div className={s.settingLabel}>목표 길이(초) / 트림 위치</div>
                <div className={s.radioRow}>
                  <input type="number" min="1" value={brollTargetDuration} disabled={brollRecording}
                    onChange={e => setBrollTargetDuration(parseInt(e.target.value) || 1)}
                    className={s.durationInput} />
                  <label className={s.radioLabel}>
                    <input type="radio" name={`broll-trim-${cut.no}`} value="end"
                      checked={brollTrimMode === 'end'} onChange={() => setBrollTrimMode('end')} disabled={brollRecording} />
                    끝에서부터
                  </label>
                  <label className={s.radioLabel}>
                    <input type="radio" name={`broll-trim-${cut.no}`} value="start"
                      checked={brollTrimMode === 'start'} onChange={() => setBrollTrimMode('start')} disabled={brollRecording} />
                    처음부터
                  </label>
                </div>
              </div>
            </div>

            <div className={s.editorActions}>
              {!brollRecording ? (
                <button className={s.captureBtn} disabled={brollBusy || brollCountdown != null} onClick={startBrollRecording}>
                  {brollCountdown != null ? `${brollCountdown}초 후 시작…` : brollBusy ? '⏳' : '제작 실행 (녹화 시작)'}
                </button>
              ) : (
                <button className={s.stopBtn} disabled={brollBusy} onClick={stopBrollRecording}>
                  🔴 녹화 중... 중지
                </button>
              )}
            </div>

            {brollResult && (
              brollResult.error ? (
                <div className={s.resultError}>❌ {brollResult.error}</div>
              ) : (
                <div className={s.resultOk}>
                  ✅ 편집 완료 — 최종: {brollResult.finalPath} ({(brollResult.finalSizeBytes / 1024 / 1024).toFixed(1)}MB, {brollResult.finalDuration?.toFixed?.(1) ?? brollResult.finalDuration}초)
                  <br />원본(raw, 보관됨): {brollResult.rawPath} ({(brollResult.rawSizeBytes / 1024 / 1024).toFixed(1)}MB, {brollResult.rawDuration?.toFixed(1)}초)
                  <br />{brollResult.hasAudio ? '🔊 오디오 포함됨' : '🔇 오디오 없음 (이 PC에서 시스템 오디오 장치를 못 찾음)'}
                </div>
              )
            )}
          </>
        )}
      </div>
    )
  }

  const renderCapcutPanel = (cut) => {
    const mode = getCapcutMode(cut.no)
    return (
      <div className={s.subPanel}>
        <div className={s.settingLabel}>제작 방식</div>
        <div className={s.radioRow}>
          <label className={s.radioLabel}>
            <input type="radio" name={`capcut-mode-${cut.no}`} checked={mode === 'html'}
              onChange={() => {
                setCapcutMode(p => ({ ...p, [cut.no]: 'html' }))
                selectHtmlCut(cut)
              }} />
            HTML 캡처로 제작
          </label>
          <label className={s.radioLabel}>
            <input type="radio" name={`capcut-mode-${cut.no}`} checked={mode === 'record'}
              onChange={() => { setCapcutMode(p => ({ ...p, [cut.no]: 'record' })); loadScenarios(cut.no) }} />
            CapCut 데스크톱 녹화
          </label>
        </div>

        <GraphicCardGenerator cut={cut} epNum={episode?.number} episode={episode} />

        {mode === 'html' ? (
          renderHtmlCapturePanel(cut)
        ) : (
          <>
            {/* ── 시나리오 자동 녹화 (screen-scenario) ── */}
            <div className={s.settingGroup} style={{ borderBottom: '1px solid var(--border)', paddingBottom: 12, marginBottom: 12 }}>
              <div className={s.settingLabel}>시나리오 자동 녹화 — 생성도구(Flow/ElevenLabs) 화면을 스크립트로 조작·녹화</div>
              <div className={s.styleRow}>
                <select value={scenarioSel[cut.no] || ''} disabled={scenarioRunning != null}
                  onChange={e => setScenarioSel(p => ({ ...p, [cut.no]: e.target.value }))}
                  className={s.durationInput} style={{ flex: 2, minWidth: 200 }}>
                  <option value="">시나리오 선택…</option>
                  {scenarioList.map(sc => (
                    <option key={sc.file} value={sc.file}>
                      {sc.id}{sc.matched ? '  ← 이 컷' : ''}{sc.origin === 'episode' ? '  (에피소드)' : ''}
                    </option>
                  ))}
                </select>
                <button className={s.previewBtn} disabled={scenarioRunning != null} onClick={() => loadScenarios(cut.no)}>↻</button>
                <button className={s.captureBtn}
                  disabled={scenarioRunning != null || episode?.number == null || !(scenarioSel[cut.no] || scenarioList.some(s => s.matched))}
                  onClick={() => runScreenScenario(cut)}>
                  {scenarioRunning === cut.no ? '🔴 녹화 중…' : '자동 녹화'}
                </button>
              </div>
              {(() => { const sc = scenarioList.find(s => s.file === (scenarioSel[cut.no] || scenarioList.find(x => x.matched)?.file)); return sc?.note ? <div className={s.emptyHint} style={{ marginTop: 4 }}>{sc.note}</div> : null })()}
              {scenarioList.length === 0 && <div className={s.emptyHint} style={{ marginTop: 4 }}>매핑된 시나리오 없음 — <code>scripts/screen-scenario/scenarios/</code> 또는 <code>01_script/*.json</code>에 <code>{'{"for":{"cut":N}}'}</code>로 추가.</div>}
              {scenarioLog[cut.no] && (
                <pre style={{ marginTop: 8, maxHeight: 160, overflow: 'auto', fontSize: 11, background: 'var(--bg2, #111)', padding: 8, borderRadius: 6, whiteSpace: 'pre-wrap' }}>{scenarioLog[cut.no]}</pre>
              )}
              {scenarioVideo[cut.no] && (
                <video src={scenarioVideo[cut.no]} controls style={{ marginTop: 8, width: '100%', maxHeight: 340, borderRadius: 6, background: '#000' }} />
              )}
              {scenarioVerify[cut.no]?.url && (
                <div style={{ marginTop: 6 }}>
                  <div className={s.emptyHint}>내용 검증 프레임(중간 지점 실제 캡처):</div>
                  <img src={scenarioVerify[cut.no].url} alt="검증 프레임" style={{ marginTop: 4, width: 120, borderRadius: 4, border: '1px solid var(--border, #333)' }} />
                </div>
              )}
            </div>

            <div className={s.editorActions}>
              <button className={s.previewBtn} disabled={capcutChecking} onClick={checkCapcutWindow}>
                {capcutChecking ? '⏳ 확인 중…' : 'CapCut 상태 확인'}
              </button>
            </div>

            {capcutStatus && (
              capcutStatus.running ? (
                <div className={s.resultOk}>
                  ✅ 실행 중 — {capcutStatus.windowTitle || 'CapCut'} (PID {capcutStatus.pid}, 창 {capcutStatus.region?.w}×{capcutStatus.region?.h})
                </div>
              ) : (
                <div className={s.resultError}>⚠️ CapCut을 먼저 실행해주세요.</div>
              )
            )}

            {capcutStatus?.running && (
              <>
                <div className={s.settingGroup}>
                  <div className={s.settingLabel}>목표 길이(초) / 트림 위치</div>
                  <div className={s.radioRow}>
                    <input type="number" min="1" value={capcutTargetDuration} disabled={capcutRecording}
                      onChange={e => setCapcutTargetDuration(parseInt(e.target.value) || 1)}
                      className={s.durationInput} />
                    <label className={s.radioLabel}>
                      <input type="radio" name={`capcut-trim-${cut.no}`} value="end"
                        checked={capcutTrimMode === 'end'} onChange={() => setCapcutTrimMode('end')} disabled={capcutRecording} />
                      끝에서부터
                    </label>
                    <label className={s.radioLabel}>
                      <input type="radio" name={`capcut-trim-${cut.no}`} value="start"
                        checked={capcutTrimMode === 'start'} onChange={() => setCapcutTrimMode('start')} disabled={capcutRecording} />
                      처음부터
                    </label>
                  </div>
                </div>

                <div className={s.editorActions}>
                  {!capcutRecording ? (
                    <button className={s.captureBtn} disabled={capcutBusy} onClick={startCapcutRecording}>
                      {capcutBusy ? '⏳' : '제작 실행 (녹화 시작)'}
                    </button>
                  ) : (
                    <button className={s.stopBtn} disabled={capcutBusy} onClick={stopCapcutRecording}>
                      🔴 녹화 중... 중지
                    </button>
                  )}
                </div>
              </>
            )}

            {capcutResult && (
              capcutResult.error ? (
                <div className={s.resultError}>❌ {capcutResult.error}</div>
              ) : (
                <div className={s.resultOk}>
                  ✅ 편집 완료 — 최종: {capcutResult.finalPath} ({(capcutResult.finalSizeBytes / 1024 / 1024).toFixed(1)}MB, {capcutResult.finalDuration?.toFixed?.(1) ?? capcutResult.finalDuration}초)
                  <br />원본(raw, 보관됨): {capcutResult.rawPath} ({(capcutResult.rawSizeBytes / 1024 / 1024).toFixed(1)}MB, {capcutResult.rawDuration?.toFixed(1)}초)
                </div>
              )
            )}

            <div className={s.settingLabel} style={{ marginTop: 12, borderTop: '1px solid var(--border)', paddingTop: 10 }}>
              CapCut 자동편집 (세미오토) — 헤어라인 리셰이프
            </div>
            <div className={s.emptyHint}>
              전용 프로필 Chrome(9222)에 <b>CapCut 에디터 탭을 열고 대상 클립을 로드</b>한 상태에서 실행하면,
              구간 분할 + 헤어라인 값 적용 + 트랜지션까지 자동으로 합니다. <b>미리보기 확인·내보내기는 CapCut에서 직접</b>,
              내보낸 파일을 <code>cut_{String(cut.no).padStart(2, '0')}.mp4</code>로 저장하세요.
            </div>
            <div className={s.editorActions}>
              <button className={s.previewBtn} disabled={cdpChecking} onClick={checkCdp}>
                {cdpChecking ? '⏳' : 'CDP·에디터 탭 확인'}
              </button>
              {cdpStatus && (
                cdpStatus.cdpUp
                  ? <span className={s.emptyHint}>
                      CDP 정상 · 에디터 탭 {cdpStatus.editors?.length || 0}개
                      {cdpStatus.editors?.[0] ? ` (${cdpStatus.editors[0].title || cdpStatus.editors[0].url})` : ' — 에디터 탭을 열어주세요'}
                    </span>
                  : <span className={s.resultError} style={{ display: 'inline' }}>CDP(9222) 꺼짐 — start_yeori 전용 Chrome을 실행하세요</span>
              )}
            </div>
            <div className={s.styleRow}>
              <label className={s.styleField} style={{ flex: 2 }}>구간 (시간:헤어라인값, 쉼표)
                <input value={semiPoints[cut.no] || ''} placeholder="예: 0:0, 1.7:50, 3.3:100"
                  onChange={e => setSemiPoints(p => ({ ...p, [cut.no]: e.target.value }))} />
              </label>
              <label className={s.styleField}>트랜지션(선택)
                <input value={semiTransition[cut.no] || ''} placeholder="예: Dissolve"
                  onChange={e => setSemiTransition(p => ({ ...p, [cut.no]: e.target.value }))} />
              </label>
            </div>
            <div className={s.editorActions}>
              <button className={s.captureBtn}
                disabled={semiBusy[cut.no] || !(semiPoints[cut.no] || '').trim() || !episode.number}
                onClick={() => runCapcutSemiauto(cut)}>
                {semiBusy[cut.no] ? '⏳ 자동편집 중… (최대 4분)' : '자동편집 실행'}
              </button>
            </div>
            {semiResult[cut.no] && (
              semiResult[cut.no].error ? (
                <div className={s.resultError}>❌ {semiResult[cut.no].error}
                  {semiResult[cut.no].log && <pre className={s.emptyHint} style={{ whiteSpace: 'pre-wrap', maxHeight: 160, overflow: 'auto' }}>{semiResult[cut.no].log}</pre>}
                </div>
              ) : (
                <div className={s.resultOk}>✅ {semiResult[cut.no].message}</div>
              )
            )}
          </>
        )}
      </div>
    )
  }

  // ── 자막 패널 — B-컷(cut_NN.mp4 확정됨) 위에 모션 자막(effect) 합성 ──
  const renderSubtitlePanel = (cut) => {
    const cfg = getSubCfg(cut)
    const busy = subtitleBusy[cut.no]
    const r = subtitleResult[cut.no]
    const ready = !!videoStatus[cut.no]
    const setEntry = (i, patch) => {
      const entries = cfg.entries.map((e, k) => (k === i ? { ...e, ...patch } : e))
      patchSubCfg(cut.no, { entries })
    }
    const outName = r?.outputPath?.split(/[/\\]/).pop()
    return (
      <div className={s.subPanel} id={`mk-${cut.no}-subtitle`}>
        <div className={s.settingLabel}>③ 🎬 자막 효과(모션 자막) — cut_{String(cut.no).padStart(2, '0')}.mp4 위에 얹기</div>
        {/* 2026-11-05 추가(성준님 제보): 영상 만들기 탭의 나레이션·자막 타이밍(captionSegTiming)과
            이 패널은 서로 다른 저장소다 — 여기서 "합성 시작"을 누르면 cut_NN_subtitle.mp4가 생기고,
            그게 cut_NN.mp4보다 새 파일이면 최종 영상 조립·영상 만들기 탭 "최종 합성본" 전체가 이
            파일로 바뀐다(영상 탭에서 설정한 나레이션 타이밍이 무시된 것처럼 보이는 원인). 시작
            시각은 영상 탭 설정에서 가져와 미리 채워두지만(위 loadSubtitleCfg), 여기서 직접 고치면
            그 값이 우선하고 영상 탭과 다시 어긋날 수 있다는 점을 명시한다. */}
        <div className={s.emptyHint} style={{ background: 'var(--bg-input)', padding: '8px 10px', borderRadius: 6, border: '1px solid var(--border)' }}>
          ⚠️ 여기서 <b>✅ 합성 시작</b>을 누르면 <code>cut_{String(cut.no).padStart(2, '0')}_subtitle.mp4</code>가 새로 만들어지고,
          이후로는 영상 만들기 탭의 "나레이션·효과음 입히기" 결과 대신 <b>이 파일이 최종 영상 조립·최종 합성본으로 우선 사용</b>됩니다.
          아래 시작·끝 시각은 영상 만들기 탭에서 맞춘 나레이션 타이밍으로 초기값이 채워지지만, 별개 저장소라 여기서 직접 고치면
          그때부터 영상 탭 설정과 다시 어긋날 수 있습니다 — 나레이션 타이밍만 바꾸고 싶다면 이 패널 대신 영상 만들기 탭에서 조정하세요.
        </div>
        {!ready && (
          <div className={s.emptyHint}>이 컷의 영상을 먼저 제작하면(cut_{String(cut.no).padStart(2, '0')}.mp4) 자막을 얹을 수 있습니다.</div>
        )}

        <div className={s.settingLabel}>효과 타입</div>
        {SUBTITLE_EFFECT_GROUPS.map(([groupName, effs]) => (
          <div key={groupName} className={s.effectRow}>
            <span className={s.effectGroupTag}>{groupName}</span>
            {effs.map(([val, label]) => {
              const impl = SUBTITLE_EFFECT_IMPLEMENTED.has(val)
              return (
                <button key={val}
                  className={`${s.effectBtn} ${cfg.effect === val ? s.effectBtnActive : ''}`}
                  disabled={!impl}
                  title={impl ? '' : '준비중'}
                  onClick={() => patchSubCfg(cut.no, { effect: val })}>
                  {label}{impl ? '' : ' ·준비중'}
                </button>
              )
            })}
          </div>
        ))}

        {cfg.effect === 'fade' && (
          <div className={s.editorActions}>
            <label className={s.durationField}>페이드 인(초)
              <input type="number" step="0.1" min="0" max="5" value={cfg.params?.in ?? 0.3}
                onChange={e => patchSubCfg(cut.no, { params: { ...(cfg.params || {}), in: Math.max(0, parseFloat(e.target.value) || 0) } })} />
            </label>
            <label className={s.durationField}>페이드 아웃(초)
              <input type="number" step="0.1" min="0" max="5" value={cfg.params?.out ?? 0.3}
                onChange={e => patchSubCfg(cut.no, { params: { ...(cfg.params || {}), out: Math.max(0, parseFloat(e.target.value) || 0) } })} />
            </label>
          </div>
        )}
        {cfg.effect === 'typer' && (
          <div className={s.editorActions}>
            <label className={s.durationField}>글자당 간격(초)
              <input type="number" step="0.01" min="0.01" max="1" value={cfg.params?.char_delay ?? 0.05}
                onChange={e => patchSubCfg(cut.no, { params: { ...(cfg.params || {}), char_delay: Math.max(0.01, parseFloat(e.target.value) || 0.05) } })} />
            </label>
            <span className={s.emptyHint} style={{ margin: 0 }}>작을수록 빨리 타이핑됩니다(0.05 = 1초에 20자)</span>
          </div>
        )}

        <div className={s.settingLabel}>자막 목록 — 문구 · 시작(초) ~ 끝(초)</div>
        <div className={s.emptyHint}>
          {/* 2026-11-24 수정 — "대본에서 자동으로 채워진다"는 안내가 이제 맞지 않음(값은 더 이상
              자동으로 안 채움, 회색 placeholder로 대본 초안만 힌트로 보여줌). 아래 입력칸에
              직접 적어야 "합성 시작"을 눌렀을 때 실제로 반영됨 — 비워두면(기본 상태) 항상
              제외된다는 점을 명확히 함. */}
          기본은 비어있는 상태(회색 문구는 대본에서 뽑은 힌트일 뿐, 실제 값 아님)입니다 — 이 패널은
          직접 입력하고 "✅ 합성 시작"을 눌러야만 최종본에 반영되며, 그 외에는 항상 제외됩니다.
        </div>
        {cfg.entries.map((e, i) => {
          const seedHint = i === 0 ? subtitleSeed(cut) : ''
          const inputStyle = { background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }
          return (
          <div key={i} className={s.subEntryRow}>
            <input className={s.subTextInput} value={e.text} placeholder={seedHint || '자막 문구'}
              style={inputStyle}
              onChange={ev => setEntry(i, { text: ev.target.value })} />
            <input className={s.subTimeInput} type="number" step="0.1" min="0" value={e.start}
              style={inputStyle}
              onChange={ev => setEntry(i, { start: parseFloat(ev.target.value) || 0 })} title="시작(초)" />
            <span className={s.subTimeSep}>~</span>
            <input className={s.subTimeInput} type="number" step="0.1" min="0" value={e.end}
              style={inputStyle}
              onChange={ev => setEntry(i, { end: parseFloat(ev.target.value) || 0 })} title="끝(초)" />
            <button className={s.subDelBtn} disabled={cfg.entries.length <= 1}
              onClick={() => patchSubCfg(cut.no, { entries: cfg.entries.filter((_, k) => k !== i) })}>✕</button>
          </div>
          )
        })}
        <button className={s.previewBtn}
          onClick={() => {
            const last = cfg.entries[cfg.entries.length - 1]
            patchSubCfg(cut.no, { entries: [...cfg.entries, { text: '', start: +(last.end).toFixed(1), end: +(last.end + 1.8).toFixed(1) }] })
          }}>+ 자막 추가</button>

        {/* 2026-11-24 — 입력창 배경·글자색 통일(검은색+흰 글씨), 다른 탭 입력칸들과 같은 스타일. */}
        <div className={s.editorActions}>
          <label className={s.durationField}>폰트
            <input type="number" min="24" max="160" value={cfg.style.font_size}
              style={{ background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }}
              onChange={e => patchSubCfg(cut.no, { style: { ...cfg.style, font_size: parseInt(e.target.value) || 24 } })} />
          </label>
          <label className={s.durationField}>색상
            <input type="color" value={cfg.style.color}
              onChange={e => patchSubCfg(cut.no, { style: { ...cfg.style, color: e.target.value } })} />
          </label>
          <label className={s.durationField}>글씨체
            <select value={cfg.style.font || 'gothic'}
              style={{ background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }}
              onChange={e => patchSubCfg(cut.no, { style: { ...cfg.style, font: e.target.value } })}>
              <option value="gothic">고딕(굵게)</option>
              <option value="gaegu">손글씨 — 둥근체(Gaegu)</option>
              <option value="nanumpen">손글씨 — 펜글씨(나눔펜)</option>
            </select>
          </label>
          <label className={s.durationField}>위치
            <select value={cfg.style.position}
              style={{ background: '#000', color: '#fff', border: '1px solid #444', borderRadius: 4, padding: '3px 6px' }}
              onChange={e => patchSubCfg(cut.no, { style: { ...cfg.style, position: e.target.value } })}>
              {SUBTITLE_POSITIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </label>
          <label className={s.radioLabel}>
            <input type="checkbox" checked={cfg.style.outline !== false}
              onChange={e => patchSubCfg(cut.no, { style: { ...cfg.style, outline: e.target.checked } })} />
            외곽선
          </label>
        </div>

        <div className={s.editorActions}>
          <button className={s.previewBtn} disabled={!ready || !!busy}
            onClick={() => runSubtitle(cut, { preview: true })}>
            {busy === 'preview' ? '⏳ 미리보기…' : '▶ 미리보기 (컷 전체)'}
          </button>
          <button className={s.captureBtn} disabled={!ready || !!busy}
            onClick={() => runSubtitle(cut)}>
            {busy === 'render' ? '⏳ 합성 중…' : '✅ 합성 시작'}
          </button>
        </div>

        {r && (
          r.error ? (
            <div className={s.resultError}>❌ {r.error}</div>
          ) : (
            <div className={s.resultOk}>
              {r.preview ? '👀 미리보기' : '✅ 자막 합성됨'} — {outName} ({r.sizeKB}KB){r.effect ? ` · ${r.effect}` : ''}
              {!r.preview && <><br />이 컷의 최종 결과가 <b>{outName}</b>로 바뀌었습니다 — 최종 영상 조립·영상 만들기 탭에 이대로 들어갑니다.</>}
              {r.preview && <><br />미리보기만 만든 상태입니다. <b>✅ 합성 시작</b>을 눌러야 컷에 반영됩니다.</>}
              <br />
              <video className={s.makingVideo} controls
                src={`${epMediaUrl(episode, 'video')}/${outName}?t=${r._ts || 0}`} />
            </div>
          )
        )}
      </div>
    )
  }

  // ── 컷 리뷰 패널 — 연출 의도 ↔ 제작 결과 대조 + 승인/재제작/메모 ──
  const REDO_HINT = {
    BROLL: '아래 "웹 영상 구간 녹화"(CLIP) 또는 "스튜디오 소스로 컷 만들기"(SRC)에서 파라미터를 바꿔 다시 실행하세요.',
    GRAPHIC: '아래 "HTML 소스" 편집기에서 고친 뒤 "제작 실행", 또는 유형 스타일/모션을 바꿔 다시.',
    CAPCUT: '아래 HTML 캡처 / 시나리오 자동 녹화에서 다시 실행하세요.',
  }
  // 2026-10-22 4차 보완 — "캡컷 편집 유형은 좌측 미리보기 하부로 연출의도까지 배치하고,
  // 우측은 '제작방식'부터 배치하면 좌우 내용 분배 밸런스가 맞을 것" — CAPCUT 타입만 좌측
  // 열(미리보기 아래)에 이 블록을 따로 보여준다. 다른 타입은 기존처럼 renderReviewPanel
  // 안(제작정보와 나란히)에 그대로 둔다.
  const renderDirectionIntentBlock = (cut) => {
    const mc = cut.masterCode || {}
    return (
      <div style={{ fontSize: 13, lineHeight: 1.7 }}>
        <div style={{ fontSize: 11, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: 4 }}>연출 의도</div>
        <div><b>제목</b> {cut.cutTitle || '—'}</div>
        <div><b>씬</b> {cut.scene || '—'}</div>
        {(mc.kr?.ac || mc.ac || cut.action) && <div><b>동작</b> {mc.kr?.ac || cut.action || mc.ac}</div>}
        {(mc.kr?.md || mc.md) && <div><b>감정</b> {mc.kr?.md || mc.md}</div>}
        {(cut.narration || cut.dialogue) && <div><b>{cut.narration ? 'NR' : 'DL'}</b> {cut.narration || cut.dialogue}</div>}
      </div>
    )
  }

  // 2026-10-22 4차 보완 재재점검 — "제작방식 위의 '제작결과'까지 좌측 하부에 이어서 배치".
  // renderReviewPanel 안에 있던 "제작 결과(cut_NN.mp4)" 비디오 블록을 따로 뽑아서, CAPCUT
  // 타입은 좌측 열(미리보기 아래, 연출 의도 다음)에 보여주고 renderReviewPanel 쪽에서는 뺀다.
  const renderProductionResultBlock = (cut, vidStyle, vurl, frameSrc, pad, info) => (
    <div style={{ marginTop: 10 }}>
      <div style={{ fontSize: 11, color: 'var(--text-3)', textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: 6 }}>제작 결과 (cut_{pad}.mp4)</div>
      <video style={vidStyle} controls preload="metadata"
        src={`${vurl}/cut_${pad}.mp4?t=${info.producedAt || 0}`}
        poster={`${frameSrc}?t=${info.producedAt || 0}`} />
      <div style={{ marginTop: 6 }}>
        <a href={`${vurl}/cut_${pad}.mp4?t=${Date.now()}`} target="_blank" rel="noopener noreferrer"
          className={s.emptyHint} style={{ margin: 0 }}>새 창에서 원본 크기로 ↗</a>
      </div>
    </div>
  )

  const renderReviewPanel = (cut) => {
    const g4 = !!getGPoint(episodeCode, cut.no).g4
    const rv = review[cut.no] || {}
    const done = !!videoStatus[cut.no]
    const info = makingInfo[cut.no] || {}
    const pad = String(cut.no).padStart(2, '0')
    const vurl = `${epMediaUrl(episode, 'video')}`
    const frameSrc = cut.cutType === 'BROLL'
      ? `${vurl}/cut_${pad}_verify.jpg`
      : `${vurl}/cut_${pad}_graphic.png`
    const landscape = epDims.w >= epDims.h
    const isCapcut = cut.cutType === 'CAPCUT'
    const showIntentHere = !isCapcut // CAPCUT은 좌측 열에서 따로 보여줌
    // 검토용 크게 — 가로 에피소드는 넓게(≈680px), 세로는 높이 기준(≈480px)
    const vidStyle = landscape
      ? { width: '100%', maxWidth: 680, borderRadius: 10, border: '1px solid var(--border)', background: '#000', display: 'block' }
      : { height: 480, maxWidth: '100%', borderRadius: 10, border: '1px solid var(--border)', background: '#000', display: 'block' }
    return (
      <div className={s.subPanel} style={redoMode[cut.no] ? { boxShadow: 'inset 0 0 0 2px #b45309' } : undefined}>
        <div className={s.settingLabel}>컷 리뷰 — 연출 의도 ↔ 제작 결과</div>
        <div style={{ display: 'grid', gridTemplateColumns: showIntentHere ? '1fr auto' : 'auto', gap: 16, alignItems: 'start' }}>
          {showIntentHere && renderDirectionIntentBlock(cut)}
          <div style={{ fontSize: 11, color: 'var(--text-3)', textAlign: showIntentHere ? 'right' : 'left', whiteSpace: 'nowrap' }}>
            <div style={{ textTransform: 'uppercase', letterSpacing: '.4px', marginBottom: 4 }}>제작 정보</div>
            {done ? (
              <>
                <div>{info.method || '—'}{info.motion && info.motion !== 'none' ? ` · ${info.motion}` : ''}</div>
                {info.producedAt && <div>{new Date(info.producedAt).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</div>}
                <div>{epDims.w}×{epDims.h}{info.dirtyVsAssemble ? ' · ↻조립필요' : ''}</div>
              </>
            ) : <div>아직 제작 안 됨</div>}
          </div>
        </div>

        {done && !isCapcut && renderProductionResultBlock(cut, vidStyle, vurl, frameSrc, pad, info)}

        <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 12, flexWrap: 'wrap' }}>
          {g4
            ? <button className={s.previewBtn} onClick={() => revokeMakingG4(cut)}>G4 승인됨 — 취소</button>
            : <button className={s.captureBtn} disabled={!done} onClick={() => approveMakingG4(cut)}>✅ G4 승인 (확정)</button>}
          <button className={s.previewBtn} disabled={!done}
            style={rv.status === 'rejected' ? { borderColor: '#b45309', color: '#f59e0b' } : undefined}
            onClick={() => rejectAndRedo(cut)}>🔁 재제작 (반려)</button>
          <span className={s.emptyHint} style={{ margin: 0 }}>
            {rv.status === 'approved' ? '승인됨 ✅' : rv.status === 'rejected' ? '반려 — 재제작 대기 🔁' : done ? '검토 대기' : ''}
          </span>
        </div>

        <div style={{ marginTop: 8 }}>
          <input className={s.urlInput} placeholder="✍️ 수정요청 메모 (연출 방향, 바꿀 부분…)"
            value={noteDraft[cut.no] ?? rv.note ?? ''}
            onChange={e => setNoteDraft(p => ({ ...p, [cut.no]: e.target.value }))}
            onBlur={() => { const n = noteDraft[cut.no]; if (n !== undefined && n !== rv.note) saveReview(cut.no, { note: n }) }} />
        </div>

        {redoMode[cut.no] && (
          <div className={s.emptyHint} style={{ marginTop: 6, color: '#f59e0b' }}>
            재제작 모드 — {REDO_HINT[cut.cutType] || '아래 패널에서 다시 실행하세요.'} 완료되면 다시 검토·승인.
          </div>
        )}
      </div>
    )
  }

  // ── 이 컷의 최종 결과 — 최종 영상 조립·영상 만들기 탭이 실제로 쓰는 파일을 그대로 보여준다 ──
  const [clearBusy, setClearBusy] = useState({})
  const [bigFinal, setBigFinal] = useState(false)   // "이 컷의 최종 결과"를 크게 보기
  const clearDerived = async (cut) => {
    if (!episode?.number) return
    setClearBusy(p => ({ ...p, [cut.no]: true }))
    try {
      await fetch(`${YEORI_SERVER}/api/cut-derived/clear`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum: episode.number, cutNo: cut.no }),
      })
    } catch { /* 2초 폴링이 상태를 다시 읽는다 */ } finally {
      setClearBusy(p => ({ ...p, [cut.no]: false }))
    }
  }
  const jumpTo = (cutNo, key) => {
    const el = document.getElementById(`mk-${cutNo}-${key}`)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }
  const renderFinalResultPanel = (cut) => {
    const fi = finalInfo[cut.no]
    const pad = String(cut.no).padStart(2, '0')
    const manual = MANUAL_TYPES.includes(cut.cutType || 'YEORI')
    return (
      <div className={s.subPanel} id={`mk-${cut.no}-final`}>
        <div className={s.editorActions} style={{ flexWrap: 'wrap' }}>
          <span className={s.settingLabel} style={{ margin: 0 }}>바로가기</span>
          {manual && <button className={s.previewBtn} onClick={() => jumpTo(cut.no, 'make')}>① 화면 만들기</button>}
          <button className={s.previewBtn} onClick={() => jumpTo(cut.no, 'bubble')}>② 말풍선·손글씨</button>
          {cut.cutType !== 'GRAPHIC' && <button className={s.previewBtn} onClick={() => jumpTo(cut.no, 'subtitle')}>③ 자막 효과(타이핑·페이드 등)</button>}
        </div>
        <div className={s.settingLabel}>✅ 이 컷의 최종 결과 — 최종 영상 조립·영상 만들기 탭에 들어가는 파일</div>
        {!fi ? (
          <div className={s.emptyHint}>아직 cut_{pad}.mp4 가 없습니다.{manual ? ' 아래 ① 화면 만들기부터 진행하세요.' : ' 스튜디오·영상 만들기 탭에서 영상을 먼저 만드세요.'}</div>
        ) : (
          <>
            <div className={s.emptyHint}>
              <b>{fi.file}</b>
              {fi.derived === 'subtitle' && ' — 자막 효과를 얹은 결과입니다(이 컷은 최종본에서 자막을 따로 굽지 않음).'}
              {fi.derived === 'overlay' && ' — 말풍선·손글씨를 얹은 결과입니다(이 컷은 최종본에서 자막을 따로 굽지 않음).'}
              {fi.derived === 'final' && ' — STS로 목소리를 교체한 결과입니다(화면은 원본과 동일, 자막은 최종 영상 조립 단계에서 평소처럼 번인됨).'}
              {!fi.derived && ' — 원본 화면입니다. 자막은 최종 영상 조립 단계에서 대본 자막으로 자동으로 들어갑니다.'}
              {' '}수정 {new Date(fi.mtimeMs).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
            </div>
            <video key={`${fi.file}-${fi.mtimeMs}`} className={s.makingVideo} controls preload="metadata"
              style={bigFinal ? { width: 'auto', maxWidth: '100%', height: '78vh', maxHeight: 'none' } : undefined}
              src={`${epMediaUrl(episode, 'video')}/${fi.file}?t=${fi.mtimeMs}`} />
            <div className={s.editorActions}>
              <button className={s.previewBtn} onClick={() => setBigFinal(v => !v)}>{bigFinal ? '작게 보기' : '🔍 크게 보기'}</button>
            </div>
            {/* /api/cut-derived/clear는 subtitle·overlay 파생본만 되돌린다(_final은 대상 아님) —
                2026-12-04: 'final'(STS)일 땐 눌러도 아무 일 안 하는 죽은 버튼이 되므로 숨긴다. */}
            {(fi.derived === 'subtitle' || fi.derived === 'overlay') && (
              <div className={s.editorActions}>
                <button className={s.previewBtn} disabled={!!clearBusy[cut.no]} onClick={() => clearDerived(cut)}>
                  {clearBusy[cut.no] ? '⏳' : '얹은 자막·말풍선 떼고 원본으로'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    )
  }

  // ── 컷별 말풍선·손글씨 — 씬 여러 개를 시간대별로 얹는다(05_video/cut_NN_overlay.mp4) ──
  const newBubble = (cut) => ({
    text: '', position: 'top_center', bubble: 'cloud', color: 'white', start: 0.2, end: Math.min(3, cutDuration(cut)),
    font_size: 64, bubble_scale: 1, offset_x: 0, offset_y: 0, angle: 0,
  })
  const [bubbleScenes, setBubbleScenes] = useState({})   // { [cutNo]: scene[] }
  const [bubbleBusy, setBubbleBusy] = useState({})
  const [bubbleResult, setBubbleResult] = useState({})
  const getBubbles = (cut) => bubbleScenes[cut.no] || cut.bubbleScenesSaved || [newBubble(cut)]
  const setBubbles = (cut, list) => {
    setBubbleScenes(p => ({ ...p, [cut.no]: list }))
    dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { bubbleScenesSaved: list } })
  }
  const runBubbles = async (cut) => {
    const list = getBubbles(cut).filter(b => String(b.text || '').trim())
    if (!list.length || !episode?.number) return
    setBubbleBusy(p => ({ ...p, [cut.no]: true }))
    setBubbleResult(p => ({ ...p, [cut.no]: null }))
    try {
      const res = await fetch(`${YEORI_SERVER}/api/handwriting-overlay`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          epNum: episode.number, cutNo: cut.no, signature: false,
          scenes: list.map(b => ({
            text: b.text, position: b.position, bubble: b.bubble, color: b.color,
            deco: [], arrow: false, arrow_direction: 'down', underline: false,
            time: `${Number(b.start) || 0}s~${Number(b.end) || cutDuration(cut)}s`,
            font_size: Number(b.font_size) || 64, bubble_scale: Number(b.bubble_scale) || 1,
            offset_x: Number(b.offset_x) || 0, offset_y: Number(b.offset_y) || 0, angle: Number(b.angle) || 0,
          })),
        }),
      })
      const data = await res.json()
      setBubbleResult(p => ({ ...p, [cut.no]: res.ok ? { ...data, _ts: Date.now() } : { error: data.error || '합성 실패' } }))
    } catch (e) {
      setBubbleResult(p => ({ ...p, [cut.no]: { error: `서버 연결 실패: ${e.message}` } }))
    } finally {
      setBubbleBusy(p => ({ ...p, [cut.no]: false }))
    }
  }
  const renderBubblePanel = (cut) => {
    const list = getBubbles(cut)
    const patch = (i, p) => setBubbles(cut, list.map((b, k) => (k === i ? { ...b, ...p } : b)))
    const ready = !!videoStatus[cut.no]
    const r = bubbleResult[cut.no]
    return (
      <div className={s.subPanel} id={`mk-${cut.no}-bubble`}>
        <div className={s.settingLabel}>② 💬 말풍선·손글씨 — cut_{String(cut.no).padStart(2, '0')}.mp4 위에 얹기</div>
        <div className={s.emptyHint}>
          시간대별로 여러 개를 넣을 수 있습니다(예: 앞 4초 구름 말풍선 속마음 → 뒤 4초 말풍선 없는 자막). 줄바꿈은 Enter.
          자막 효과(③)도 같이 쓰려면 <b>말풍선을 먼저 적용한 뒤</b> 자막 효과를 합성하세요.
        </div>
        {!ready && <div className={s.emptyHint}>이 컷의 영상(cut_{String(cut.no).padStart(2, '0')}.mp4)이 먼저 있어야 합니다.</div>}
        {list.map((b, i) => (
          <div key={i} className={s.overlayScene}>
            <div className={s.overlaySceneHead}>
              {i + 1}번
              {list.length > 1 && <button className={s.linkBtn} onClick={() => setBubbles(cut, list.filter((_, k) => k !== i))}>제거</button>}
            </div>
            <textarea className={s.urlInput} style={{ width: '100%', minHeight: 52 }} value={b.text} placeholder="문구 (줄바꿈 가능)"
              onChange={e => patch(i, { text: e.target.value })} />
            <div className={s.styleRow}>
              <label className={s.styleField}>모양
                <select value={b.bubble} onChange={e => patch(i, { bubble: e.target.value })}>
                  {OVERLAY_BUBBLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className={s.styleField}>위치
                <select value={b.position} onChange={e => patch(i, { position: e.target.value })}>
                  {[['top_center', '위 가운데'], ['top_left', '위 왼쪽'], ['top_right', '위 오른쪽'], ['center', '정가운데'], ['bottom_center', '아래 가운데'], ['bottom_left', '아래 왼쪽'], ['bottom_right', '아래 오른쪽']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className={s.styleField}>색
                <select value={b.color} onChange={e => patch(i, { color: e.target.value })}>
                  {OVERLAY_COLORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </select>
              </label>
              <label className={s.styleField}>시작(초)
                <input type="number" step="0.1" min="0" value={b.start} onChange={e => patch(i, { start: parseFloat(e.target.value) || 0 })} />
              </label>
              <label className={s.styleField}>끝(초)
                <input type="number" step="0.1" min="0" value={b.end} onChange={e => patch(i, { end: parseFloat(e.target.value) || 0 })} />
              </label>
            </div>
            {renderOverlayFineTuneRow(b, p => patch(i, p))}
          </div>
        ))}
        <div className={s.editorActions}>
          <button className={s.previewBtn} onClick={() => {
            const last = list[list.length - 1]
            setBubbles(cut, [...list, { ...newBubble(cut), bubble: 'none', position: 'bottom_center', start: +(Number(last?.end) || 0).toFixed(1), end: cutDuration(cut) }])
          }}>+ 추가</button>
          <button className={s.captureBtn} disabled={!ready || !!bubbleBusy[cut.no] || !list.some(b => String(b.text || '').trim())}
            onClick={() => runBubbles(cut)}>
            {bubbleBusy[cut.no] ? '⏳ 합성 중…' : '💬 말풍선 적용'}
          </button>
        </div>
        {r && (r.error
          ? <div className={s.resultError}>❌ {r.error}</div>
          : <div className={s.resultOk}>✅ 적용됨 — 위 “이 컷의 최종 결과”가 {r.outputPath?.split(/[/\\]/).pop()} 로 바뀝니다.</div>)}
      </div>
    )
  }

  const renderPanel = (cut) => {
    let panel = null
    if (cut.cutType === 'GRAPHIC') panel = renderGraphicPanel(cut)
    else if (cut.cutType === 'BROLL') panel = renderBrollPanel(cut)
    else if (cut.cutType === 'CAPCUT') panel = renderCapcutPanel(cut)
    return (
      <div className={s.cutPanelCols}>
        <div className={s.cutPanelPreviewCol}>
          {renderFinalResultPanel(cut)}
          {cut.cutType === 'CAPCUT' && (() => {
            const pad = String(cut.no).padStart(2, '0')
            const vurl = `${epMediaUrl(episode, 'video')}`
            const frameSrc = `${vurl}/cut_${pad}_graphic.png`
            const info = makingInfo[cut.no] || {}
            const done = !!videoStatus[cut.no]
            const landscape = epDims.w >= epDims.h
            const vidStyle = landscape
              ? { width: '100%', maxWidth: 680, borderRadius: 10, border: '1px solid var(--border)', background: '#000', display: 'block' }
              : { height: 480, maxWidth: '100%', borderRadius: 10, border: '1px solid var(--border)', background: '#000', display: 'block' }
            return (
              <div className={s.subPanel} style={{ borderTop: 'none' }}>
                {renderDirectionIntentBlock(cut)}
                {done && renderProductionResultBlock(cut, vidStyle, vurl, frameSrc, pad, info)}
              </div>
            )
          })()}
        </div>
        <div className={s.cutPanelControlsCol}>
          {MANUAL_TYPES.includes(cut.cutType) && renderReviewPanel(cut)}
          <div id={`mk-${cut.no}-make`} />
          {panel}
          {MANUAL_TYPES.includes(cut.cutType) && renderSourceToCutPanel(cut)}
          {renderBubblePanel(cut)}
          {(cut.cutType === 'GRAPHIC' || cut.cutType === 'CAPCUT') && renderOverlayStatus(cut)}
          {/* 모션 자막 패널은 원래 BROLL 전용이었는데, GRAPHIC(자체 텍스트 카드라 중복) 빼고는
              모든 컷 타입이 다 "영상 위에 자막 얹기"가 필요할 수 있다(2026-09-14, 사용자 지적:
              "메이킹 탭에서 자막까지 넣을 수 있으면 된다" — G4를 안 거치는 CAPCUT/BROLL도
              자막 붙은 결과를 메이킹 탭에서 바로 확인해야 함). 함수 자체는 이미 컷타입과
              무관하게 동작(videoStatus만 확인)하므로 조건만 넓힘. */}
          {cut.cutType !== 'GRAPHIC' && renderSubtitlePanel(cut)}
        </div>
      </div>
    )
  }

  // ── 유형별 기본 제작 스타일 카드 ────────────────────────────────────────
  const STYLE_TYPES = [
    { key: 'GRAPHIC', modes: null, hasTemplate: true, hasOverlay: true },
    { key: 'CAPCUT', modes: [['html', 'HTML 캡처'], ['record', 'CapCut 녹화']], hasTemplate: true, hasOverlay: true },
    { key: 'BROLL', modes: [['pexels', 'Pexels 검색'], ['record', '화면 녹화']], hasTemplate: false, hasOverlay: false },
  ]

  const renderTypeStyleCard = () => (
    <div className={s.card}>
      <button className={s.collapseToggle} onClick={() => setTypeStyleOpen(v => !v)}>
        {typeStyleOpen ? '▼' : '▶'} 유형별 기본 제작 스타일 (이 브라우저에 저장)
      </button>
      {typeStyleOpen && (
        <>
          <div className={s.emptyHint}>
            컷을 펼칠 때 유형별 기본 제작 방식·HTML 파일이 자동 선택되고, 자동 템플릿은 여기 스타일로 렌더됩니다.
          </div>
          <div className={s.styleGrid}>
            {STYLE_TYPES.map(t => {
              const cfg = typeStyles[t.key]
              const st = cfg.style
              const ov = cfg.overlay
              const setStyle = patch => updateTypeStyle(t.key, { style: patch })
              // updateTypeStyle은 overlay를 통째로 교체하므로(style만 따로 병합), 여기서 직접
              // 기존 ov와 병합해서 넘긴다 — 안 그러면 필드 하나 바꿀 때마다 다른 필드(위치/색 등)가
              // 날아감(실측 발견, 2026-11-03 — 세부조정 필드 추가하며 같이 수정).
              const setOv = patch => updateTypeStyle(t.key, { overlay: { ...ov, ...patch } })
              return (
                <div key={t.key} className={s.styleCol}>
                  <span className={`${s.typeBadge} ${s['type' + t.key] || ''}`}>{t.key}</span>

                  {t.modes && (
                    <label className={s.styleField}>기본 제작 방식
                      <select value={cfg.mode} onChange={e => updateTypeStyle(t.key, { mode: e.target.value })}>
                        {t.modes.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                      </select>
                    </label>
                  )}

                  {t.key === 'BROLL' && (
                    <label className={s.styleField}>자동실행 기본 검색어 (문맥 · 선택)
                      <input value={cfg.brollQuery || ''} placeholder="예: beauty salon, minimal studio"
                        onChange={e => updateTypeStyle('BROLL', { brollQuery: e.target.value })} />
                    </label>
                  )}

                  {t.hasTemplate && (
                    <>
                      <label className={s.styleField}>기본 HTML 파일
                        <input list="making-html-files" value={cfg.htmlFile} placeholder="(자동 템플릿)"
                          onChange={e => updateTypeStyle(t.key, { htmlFile: e.target.value.trim() })} />
                      </label>
                      <div className={s.styleRow}>
                        <label className={s.styleField}>배경
                          <input type="color" value={st.bg} onChange={e => setStyle({ bg: e.target.value })} />
                        </label>
                        <label className={s.styleField}>글자색
                          <input type="color" value={st.color} onChange={e => setStyle({ color: e.target.value })} />
                        </label>
                      </div>
                      <div className={s.styleRow}>
                        <label className={s.styleField}>크기(px)
                          <input type="number" min="20" max="200" value={st.fontSize}
                            onChange={e => setStyle({ fontSize: parseInt(e.target.value) || 80 })} />
                        </label>
                        <label className={s.styleField}>굵기
                          <select value={st.fontWeight} onChange={e => setStyle({ fontWeight: parseInt(e.target.value) })}>
                            <option value={400}>400</option><option value={700}>700</option><option value={900}>900</option>
                          </select>
                        </label>
                      </div>
                      <div className={s.styleRow}>
                        <label className={s.styleField}>가로 정렬
                          <select value={st.align} onChange={e => setStyle({ align: e.target.value })}>
                            <option value="left">왼쪽</option><option value="center">가운데</option><option value="right">오른쪽</option>
                          </select>
                        </label>
                        <label className={s.styleField}>세로 정렬
                          <select value={st.vAlign} onChange={e => setStyle({ vAlign: e.target.value })}>
                            <option value="top">위</option><option value="center">가운데</option><option value="bottom">아래</option>
                          </select>
                        </label>
                      </div>
                      <label className={s.styleField}>기본 모션 (정지 그래픽에 자동 적용)
                        <select value={st.motion || 'none'} onChange={e => setStyle({ motion: e.target.value })}>
                          {GRAPHIC_MOTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                        </select>
                      </label>
                      <div className={s.stylePreviewBox}>
                        <iframe title={`style-preview-${t.key}`} className={s.stylePreviewFrame}
                          srcDoc={buildGraphicHtml(st, '서여리\nMAKING')} />
                      </div>
                      <button className={s.previewBtn}
                        onClick={() => updateTypeStyle(t.key, { style: { ...DEFAULT_GRAPHIC_STYLE } })}>
                        스타일 기본값으로
                      </button>
                    </>
                  )}

                  {t.hasOverlay && (
                    <>
                      <div className={s.settingLabel} style={{ marginTop: 6, borderTop: '1px solid var(--border)', paddingTop: 8 }}>
                        손글씨 오버레이
                      </div>
                      <label className={s.radioLabel}>
                        <input type="checkbox" checked={ov.enabled} onChange={e => setOv({ enabled: e.target.checked })} />
                        사용 (대본 CP 있는 컷에 제작 실행 시 자동)
                      </label>
                      {ov.enabled && (
                        <>
                          <div className={s.styleRow}>
                            <label className={s.styleField}>위치
                              <select value={ov.position} onChange={e => setOv({ position: e.target.value })}>
                                {OVERLAY_POSITIONS.map(p => <option key={p} value={p}>{p}</option>)}
                              </select>
                            </label>
                            <label className={s.styleField}>말풍선
                              <select value={ov.bubble} onChange={e => setOv({ bubble: e.target.value })}>
                                {OVERLAY_BUBBLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                              </select>
                            </label>
                          </div>
                          <div className={s.styleRow}>
                            <label className={s.styleField}>색상
                              <select value={ov.color} onChange={e => setOv({ color: e.target.value })}>
                                {OVERLAY_COLORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                              </select>
                            </label>
                            <label className={s.styleField}>표시 구간
                              <select value={ov.timing} onChange={e => setOv({ timing: e.target.value })}>
                                {OVERLAY_TIMINGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                              </select>
                            </label>
                          </div>
                          {renderOverlayFineTuneRow(ov, setOv)}
                          <label className={s.styleField}>데코 (쉼표 구분, 예: ✨,♡)
                            <input value={ov.deco} onChange={e => setOv({ deco: e.target.value })} />
                          </label>
                          <div className={s.radioRow}>
                            <label className={s.radioLabel}>
                              <input type="checkbox" checked={ov.arrow} onChange={e => setOv({ arrow: e.target.checked })} />
                              화살표
                            </label>
                            {ov.arrow && (
                              <label className={s.styleField}>방향
                                <select value={ov.arrow_direction} onChange={e => setOv({ arrow_direction: e.target.value })}>
                                  {OVERLAY_ARROW_DIRS.map(d => <option key={d} value={d}>{d}</option>)}
                                </select>
                              </label>
                            )}
                            <label className={s.radioLabel}>
                              <input type="checkbox" checked={!!ov.underline} onChange={e => setOv({ underline: e.target.checked })} />
                              밑줄 (타이틀·말풍선 없음)
                            </label>
                          </div>
                        </>
                      )}
                    </>
                  )}
                </div>
              )
            })}
          </div>
          <datalist id="making-html-files">
            {episodeHtmlFiles.map(f => <option key={f} value={f} />)}
          </datalist>
        </>
      )}
    </div>
  )

  const makingUrl = episode?.number
    ? `${epMediaUrl(episode, 'making')}/ep${episode.number}_making.mp4`
    : null
  const makingBgmUrl = episode?.number
    ? `${epMediaUrl(episode, 'making')}/ep${episode.number}_making_bgm.mp4`
    : null

  const renderHwImageCard = () => (
    <div className={s.card}>
      <button className={s.collapseToggle} onClick={() => setHwOpen(v => !v)}>
        {hwOpen ? '▼' : '▶'} 이미지에 손글씨 (썸네일·스틸)
      </button>
      {hwOpen && (
        <>
          <div className={s.emptyHint}>
            서여리 얼굴 이미지 등 임의 이미지 위에 손글씨 주석을 얹습니다. 씬마다 별도 PNG로 저장됩니다
            (1080×1920, 서여리 시그니처 프레임 포함). downloads/making/hw_stills/ 에 생성.
          </div>
          <label className={s.styleField}>이미지/영상 경로 (downloads/ 기준 — cut_NN.mp4 같은 확정된 컷 영상도 가능)
            <input list="hw-source-images" value={hwImgPath} placeholder="flow/character/yeori-closeup.jpg 또는 seoyeori/IG/IG_R/IG_R02/05_video/cut_04.mp4"
              onChange={e => setHwImgPath(e.target.value)} />
          </label>
          <datalist id="hw-source-images">
            {hwImgList.map(p => <option key={p} value={p} />)}
          </datalist>
          <div className={s.editorActions} style={{ marginTop: 4 }}>
            <label className={s.durationField}>
              컷 번호
              <input type="number" min="1" style={{ width: 60 }} value={hwCutNoFill}
                onChange={e => setHwCutNoFill(e.target.value)} />
            </label>
            <button className={s.previewBtn} disabled={!episode?.number || !hwCutNoFill}
              onClick={() => {
                const padded = String(parseInt(hwCutNoFill, 10) || 0).padStart(2, '0')
                const rel = epMediaUrl(episode, 'video').replace(`${YEORI_SERVER}/downloads/`, '')
                setHwImgPath(`${rel}/cut_${padded}.mp4`)
                setHwCutTarget({ cutNo: parseInt(hwCutNoFill, 10), path: `${rel}/cut_${padded}.mp4` })
                setHwSignature(false)
              }}>
              이 컷 영상 경로로 채우기
            </button>
            <label className={s.radioLabel}>
              <input type="checkbox" checked={hwSignature} onChange={e => setHwSignature(e.target.checked)} />
              시그니처(테두리·워터마크) 포함
            </label>
          </div>

          {hwScenes.map((sc, i) => (
            <div key={i} className={s.overlayScene}>
              <div className={s.overlaySceneHead}>
                씬 {i + 1}
                {hwScenes.length > 1 && (
                  <button className={s.linkBtn} onClick={() => setHwScenes(a => a.filter((_, j) => j !== i))}>제거</button>
                )}
              </div>
              <input className={s.urlInput} style={{ width: '100%' }} value={sc.text} placeholder="손글씨 텍스트 (줄바꿈 가능)"
                onChange={e => patchHwScene(i, { text: e.target.value })} />
              <div className={s.styleRow}>
                <label className={s.styleField}>위치
                  <select value={sc.position} onChange={e => patchHwScene(i, { position: e.target.value })}>
                    {OVERLAY_POSITIONS.map(p => <option key={p} value={p}>{p}</option>)}
                  </select>
                </label>
                <label className={s.styleField}>말풍선
                  <select value={sc.bubble} onChange={e => patchHwScene(i, { bubble: e.target.value })}>
                    {OVERLAY_BUBBLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <label className={s.styleField}>색상
                  <select value={sc.color} onChange={e => patchHwScene(i, { color: e.target.value })}>
                    {OVERLAY_COLORS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              {renderOverlayFineTuneRow(sc, p => patchHwScene(i, p))}
              <div className={s.styleRow}>
                <label className={s.styleField}>데코 (쉼표 구분)
                  <input value={sc.deco} onChange={e => patchHwScene(i, { deco: e.target.value })} />
                </label>
                <label className={s.styleField}>시간 (예: 0s~3s)
                  <input value={sc.time} onChange={e => patchHwScene(i, { time: e.target.value })} />
                </label>
              </div>
              <div className={s.radioRow}>
                <label className={s.radioLabel}>
                  <input type="checkbox" checked={sc.arrow} onChange={e => patchHwScene(i, { arrow: e.target.checked })} />
                  화살표
                </label>
                {sc.arrow && (
                  <label className={s.styleField}>방향
                    <select value={sc.arrow_direction} onChange={e => patchHwScene(i, { arrow_direction: e.target.value })}>
                      {OVERLAY_ARROW_DIRS.map(d => <option key={d} value={d}>{d}</option>)}
                    </select>
                  </label>
                )}
                <label className={s.radioLabel}>
                  <input type="checkbox" checked={!!sc.underline} onChange={e => patchHwScene(i, { underline: e.target.checked })} />
                  밑줄
                </label>
              </div>
            </div>
          ))}
          <div className={s.editorActions}>
            <button className={s.previewBtn} onClick={() => setHwScenes(a => [...a, newHwScene()])}>씬 추가 +</button>
            <button className={s.captureBtn} disabled={hwBusy || !hwImgPath.trim()} onClick={runHwImage}>
              {hwBusy ? '⏳ 합성 중…' : '손글씨 적용'}
            </button>
          </div>
          {hwResult && (
            hwResult.error ? (
              <div className={s.resultError}>❌ {hwResult.error}</div>
            ) : hwResult.mode === 'video' ? (
              <div className={s.resultOk}>
                ✅ 영상에 합성됨 — {hwResult.outputPath?.split(/[/\\]/).pop()} ({hwResult.sizeKB}KB)
                {hwResult.linkedCut ? ' · 이 컷의 최종 결과로 연결됨(최종 영상 조립에 그대로 사용)' : ' · 별도 저장(컷과 연결 안 됨)'}
                <br />
                <video className={s.makingVideo} controls
                  src={`${YEORI_SERVER}${hwResult.url}?t=${hwResult._ts || 0}`} />
              </div>
            ) : (
              <div className={s.resultOk}>
                ✅ {hwResult.count}개 씬 저장됨
                <div className={s.sourceGrid}>
                  {(hwResult.outputs || []).map((o, i) => (
                    <div key={i} className={s.sourceCard}>
                      <img src={`${YEORI_SERVER}${o.url}?t=${hwResult._ts || 0}`} alt={`scene ${i + 1}`} className={s.sourceThumb} />
                      <button className={s.pathCopy} onClick={() => copyPath(o.path)}>{o.path.split(/[/\\]/).pop()}</button>
                    </div>
                  ))}
                </div>
              </div>
            )
          )}
        </>
      )}
    </div>
  )

  const generateSfx = async () => {
    if (!apiKeys.elevenLabs) { alert('ElevenLabs API 키를 입력하세요'); return }
    if (!sfxText.trim()) { alert('효과음 설명을 입력하세요'); return }
    setSfxBusy(true); setSfxPreview(null); setSfxSaveResult(null)
    try {
      const res = await elSoundEffect(apiKeys.elevenLabs, {
        text: sfxText.trim(),
        ...(sfxDuration ? { duration_seconds: parseFloat(sfxDuration) } : {}),
      })
      if (!res.ok) {
        const e = await res.json().catch(() => ({}))
        throw new Error(e.detail?.message || e.error || '생성 실패')
      }
      const blob = await res.blob()
      setSfxPreview({ blob, url: URL.createObjectURL(blob) })
    } catch (err) {
      alert('효과음 생성 실패: ' + err.message)
    } finally {
      setSfxBusy(false)
    }
  }

  const saveSfxToLibrary = async () => {
    if (!sfxPreview?.blob) return
    setSfxSaving(true)
    try {
      const name = sfxText.trim().slice(0, 30).replace(/[^\w가-힣 ]/g, '').trim().replace(/\s+/g, '_') || `sfx_${Date.now()}`
      const res = await saveGeneratedSfx(sfxPreview.blob, name)
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || '저장 실패')
      setSfxSaveResult(data)
    } catch (err) {
      alert('라이브러리 저장 실패: ' + err.message)
    } finally {
      setSfxSaving(false)
    }
  }

  const renderSfxCard = () => (
    <div className={s.card}>
      <button className={s.collapseToggle} onClick={() => setSfxOpen(v => !v)}>
        {sfxOpen ? '▼' : '▶'} 🔊 효과음(SFX) AI 생성 — 텍스트 설명으로 바로 만들기
      </button>
      {sfxOpen && (
        <>
          <div className={s.emptyHint}>
            예: "문 두드리는 소리", "휴대폰 알림음, 짧고 경쾌하게", "긴장감 있는 저음 웅웅거림".
            생성 후 미리듣고 라이브러리에 저장하면, 컷의 효과음 필드에 참고해 적용할 수 있습니다.
          </div>
          <div className={s.urlRow}>
            <input className={s.urlInput} value={sfxText} placeholder="효과음 설명 (영어/한국어 모두 가능)"
              onChange={e => setSfxText(e.target.value)} onKeyDown={e => e.key === 'Enter' && generateSfx()} />
            <input type="number" min="0.5" max="30" step="0.5" value={sfxDuration} placeholder="초(선택)"
              onChange={e => setSfxDuration(e.target.value)} style={{ width: 80 }} />
            <button className={s.previewBtn} disabled={sfxBusy} onClick={generateSfx}>
              {sfxBusy ? '⏳ 생성 중…' : '🔊 생성'}
            </button>
          </div>
          {sfxPreview && (
            <div className={s.overlayScene}>
              <audio controls autoPlay src={sfxPreview.url} style={{ width: '100%' }} />
              <button className={s.previewBtn} disabled={sfxSaving} onClick={saveSfxToLibrary}>
                {sfxSaving ? '⏳ 저장 중…' : '💾 라이브러리에 저장'}
              </button>
              {sfxSaveResult && <div className={s.emptyHint}>✅ 저장됨: {sfxSaveResult.file}</div>}
            </div>
          )}
        </>
      )}
    </div>
  )

  const renderBgmCard = () => (
    <div className={s.card}>
      <button className={s.collapseToggle} onClick={() => setBgmOpen(v => !v)}>
        {bgmOpen ? '▼' : '▶'} BGM (배경음악) — TrendRadar 검색 · 메이킹 필름에 합성
      </button>
      {bgmOpen && (
        <>
          <div className={s.emptyHint}>
            TrendRadar “BGM 레이더”와 같은 Chosic 검색입니다. 다운로드한 트랙을 골라 조립된 메이킹 필름
            밑에 깔면 ep{episode?.number}_making_bgm.mp4가 만들어집니다(원본 보존). 덕킹 ON이면 대사·나레이션 구간에서 BGM이 자동으로 눌립니다.
          </div>

          <div className={s.urlRow}>
            <select value={bgmMood} onChange={e => setBgmMood(e.target.value)} className={s.stageSelect}>
              {BGM_MOODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <input className={s.urlInput} value={bgmKeyword} placeholder="키워드 (쉼표 구분, 선택)"
              onChange={e => setBgmKeyword(e.target.value)} onKeyDown={e => e.key === 'Enter' && searchBgm()} />
            <button className={s.previewBtn} disabled={bgmSearching} onClick={searchBgm}>
              {bgmSearching ? '⏳' : '검색'}
            </button>
          </div>

          {bgmSearchResults.length > 0 && (
            <div className={s.cutList}>
              {bgmSearchResults.map((it, i) => (
                <div key={i} className={s.overlayScene}>
                  <div className={s.overlaySceneHead}>{it.title || `트랙 ${i + 1}`} · {it.artist || it.license || ''}</div>
                  {(it.previewUrl || it.mp3) && <audio controls src={it.previewUrl || it.mp3} style={{ width: '100%' }} />}
                  <button className={s.previewBtn}
                    disabled={bgmDownloading[it.id ?? it.title]}
                    onClick={() => downloadBgm(it)}>
                    {bgmDownloading[it.id ?? it.title] ? '⏳ 다운로드 중…' : '⬇ 라이브러리에 추가'}
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className={s.settingLabel}>다운로드된 BGM ({bgmLibrary.length})</div>
          {!bgmLibrary.length ? (
            <div className={s.emptyHint}>아직 없습니다. 위에서 검색해 라이브러리에 추가하세요.</div>
          ) : (
            <div className={s.cutList}>
              {bgmLibrary.map(t => (
                <div key={t.id} className={`${s.overlayScene} ${bgmPick === t.file ? s.sourceCardActive : ''}`}
                  onClick={() => setBgmPick(t.file)}>
                  <div className={s.overlaySceneHead}>
                    <input type="radio" readOnly checked={bgmPick === t.file} />
                    {t.title} · {t.mood}
                  </div>
                  <audio controls src={`${YEORI_SERVER}/downloads/${t.file}`} style={{ width: '100%' }} />
                </div>
              ))}
            </div>
          )}

          <button className={s.collapseToggle} onClick={() => setRemixOpen(v => !v)}>
            {remixOpen ? '▼' : '▶'} 🎚 리믹스 — 라이브러리 트랙 두 개를 크로스페이드로 이어붙이기
          </button>
          {remixOpen && (
            <>
              <div className={s.emptyHint}>
                A트랙 일부 구간 → 크로스페이드 → B트랙 일부 구간, 순서로 이어붙여 새 트랙을 만듭니다.
                결과는 라이브러리("remix" 무드)에 추가돼 위 목록과 BGM 적용에 그대로 쓸 수 있습니다.
              </div>
              {bgmLibrary.length < 2 ? (
                <div className={s.emptyHint}>리믹스하려면 라이브러리에 트랙이 2개 이상 있어야 합니다.</div>
              ) : (
                <>
                  <div className={s.styleRow}>
                    <label className={s.styleField}>A트랙
                      <select value={remixA} onChange={e => setRemixA(e.target.value)}>
                        <option value="">선택</option>
                        {bgmLibrary.map(t => <option key={t.id} value={t.file}>{t.title} · {t.mood}</option>)}
                      </select>
                    </label>
                    <label className={s.styleField}>시작(초)
                      <input type="number" min="0" step="0.5" value={remixStartA}
                        onChange={e => setRemixStartA(parseFloat(e.target.value) || 0)} />
                    </label>
                    <label className={s.styleField}>길이(초)
                      <input type="number" min="1" step="0.5" value={remixDurA}
                        onChange={e => setRemixDurA(parseFloat(e.target.value) || 1)} />
                    </label>
                  </div>
                  <div className={s.styleRow}>
                    <label className={s.styleField}>B트랙
                      <select value={remixB} onChange={e => setRemixB(e.target.value)}>
                        <option value="">선택</option>
                        {bgmLibrary.map(t => <option key={t.id} value={t.file}>{t.title} · {t.mood}</option>)}
                      </select>
                    </label>
                    <label className={s.styleField}>시작(초)
                      <input type="number" min="0" step="0.5" value={remixStartB}
                        onChange={e => setRemixStartB(parseFloat(e.target.value) || 0)} />
                    </label>
                    <label className={s.styleField}>길이(초)
                      <input type="number" min="1" step="0.5" value={remixDurB}
                        onChange={e => setRemixDurB(parseFloat(e.target.value) || 1)} />
                    </label>
                  </div>
                  <div className={s.styleRow}>
                    <label className={s.styleField}>크로스페이드(초)
                      <input type="number" min="0.2" max="5" step="0.1" value={remixCrossfade}
                        onChange={e => setRemixCrossfade(parseFloat(e.target.value) || 1.5)} />
                    </label>
                    <label className={s.styleField}>결과 이름(선택)
                      <input value={remixName} placeholder="비우면 자동 이름"
                        onChange={e => setRemixName(e.target.value)} />
                    </label>
                  </div>
                  <div className={s.editorActions}>
                    <button className={s.captureBtn} disabled={remixBusy || !remixA || !remixB} onClick={runRemix}>
                      {remixBusy ? '⏳ 리믹스 중…' : '🎚 리믹스 만들기'}
                    </button>
                  </div>
                  {remixResult && (
                    remixResult.error ? (
                      <div className={s.resultError}>❌ {remixResult.error}</div>
                    ) : (
                      <div className={s.resultOk}>
                        ✅ 리믹스 생성됨 ({remixResult.duration ? `${remixResult.duration.toFixed(1)}초` : ''}) — 아래 라이브러리 목록에 추가됐습니다.
                        <br />
                        <audio controls src={`${YEORI_SERVER}/downloads/${remixResult.file}`} style={{ width: '100%' }} />
                      </div>
                    )
                  )}
                </>
              )}
            </>
          )}

          <div className={s.styleRow}>
            <label className={s.styleField}>BGM 볼륨 ({bgmVolume.toFixed(2)})
              <input type="range" min="0" max="0.6" step="0.02" value={bgmVolume}
                onChange={e => setBgmVolume(parseFloat(e.target.value))} />
            </label>
            <label className={s.radioLabel}>
              <input type="checkbox" checked={bgmDuck} onChange={e => setBgmDuck(e.target.checked)} />
              대사 구간 자동 덕킹
            </label>
          </div>

          <div className={s.editorActions}>
            <button className={s.captureBtn} disabled={bgmBusy || !bgmPick || !makingUrl} onClick={applyBgm}>
              {bgmBusy ? '⏳ 합성 중…' : 'BGM 적용'}
            </button>
            {!makingUrl && <span className={s.emptyHint}>먼저 전체 조립을 실행하세요.</span>}
            {!bgmPick && makingUrl && <span className={s.emptyHint}>적용할 BGM을 선택하세요.</span>}
          </div>

          {bgmResult && (
            bgmResult.error ? (
              <div className={s.resultError}>❌ {bgmResult.error}</div>
            ) : (
              <div className={s.resultOk}>
                ✅ 저장됨 — {bgmResult.outputPath} ({bgmResult.sizeKB}KB)
                <br />
                {makingBgmUrl && <video className={s.makingVideo} src={`${makingBgmUrl}?t=${bgmResult?._ts || 0}`} controls />}
              </div>
            )
          )}
        </>
      )}
    </div>
  )

  const TM_CROPS = [['face', '인물(얼굴 중심)'], ['cover', '꽉 채움'], ['contain', '그대로(레터박스)']]
  const renderTrackMatteCard = () => (
    <div className={s.card}>
      <button className={s.collapseToggle} onClick={() => setTmOpen(v => !v)}>
        {tmOpen ? '▼' : '▶'} 🎬 트랙매트 연출 — 글자 모양 구멍으로 영상·이미지가 비쳐 보이게
      </button>
      {tmOpen && (
        <>
          <div className={s.emptyHint}>
            ①앞레이어(글자) 모양대로 ②뒷레이어(장면들)를 잘라 보여주고, ③연출 효과(페이드·BGM)를 입힙니다.
            장면(프레임)마다 패널을 여러 개 두면 가로로 나란히 다른 영상·이미지가 들어갑니다(좌우 미러링 아님).
            소스는 이 PC의 파일 경로를 그대로 붙여넣으세요(예: C:\yeori-studio\downloads\...\07_output\IG_R07_final.mp4).
            <b> 효과음(SFX)은 여기서 안 다룹니다</b> — 이 매트 결과물(무음 영상)을 위 "최종 영상 조립" 소스로 넣거나
            영상 탭에서 다른 영상처럼 다뤄서, 이미 있는 효과음 기능으로 입히는 걸 추천합니다. BGM(배경음) 한 트랙만
            여기서 바로 깔 수 있습니다.
          </div>

          <div style={{
            display: 'flex', alignItems: 'center', gap: 8, marginTop: 8, padding: '4px 8px', borderRadius: 6,
            background: tmLoadedName ? 'rgba(124,58,237,0.15)' : 'rgba(255,255,255,0.05)', fontSize: 12,
          }}>
            {tmLoadedName
              ? <>📂 <b>불러옴: {tmLoadedName}</b> — 아래 "덮어쓰기 저장" 또는 "새 버전으로 저장" 중 골라서 생성하세요</>
              : <>🆕 새로 만들기</>}
            <button className={s.captureBtn} onClick={resetTmForm}>↺ 새로 만들기로 초기화</button>
          </div>
          {/* 2026-11-03: "수정중인데 현재 작업중인 상태가 저장이 안된다" — 생성 버튼을 안 눌러도
              이 브라우저에 1.2초 간격으로 자동 임시저장되고, 카드를 다시 열면 그대로 복원됨을
              알려준다(복원 여부를 묻지 않고 바로 복원 — 되돌리기 가능한 작업은 확인 생략 원칙). */}
          {tmDraftRestored && (
            <div style={{ marginTop: 6, padding: '4px 8px', borderRadius: 6, background: 'rgba(255,200,0,0.12)', fontSize: 12 }}>
              📝 마지막으로 작업 중이던 내용을 자동 복원했습니다{tmDraftSavedAt ? ` (${new Date(tmDraftSavedAt).toLocaleString('ko-KR')} 저장분)` : ''}.
              이 내용이 아니라 새로 시작하려면 위 "↺ 새로 만들기로 초기화"를 누르세요.
            </div>
          )}

          {/* 아래 두 줄은 fontSize:12로 통일(이전엔 라벨·숫자입력이 className 없이 브라우저
              기본 크기를 써서 다른 줄보다 커 보이는 "밸런스 안 맞음" 문제가 있었음, 2차 피드백). */}
          <div className={s.urlRow} style={{ marginTop: 8, fontSize: 12, flexWrap: 'wrap' }}>
            <label>글자 <input className={s.urlInput} style={{ maxWidth: 180 }} value={tmText} onChange={e => setTmText(e.target.value)} /></label>
            <label>크기 <input className={s.durationInput} type="number" min={50} max={500} value={tmFontSize} style={{ width: 70 }} onChange={e => setTmFontSize(e.target.value)} /></label>
            <label title="글자 모양의 가로 폭만 늘리거나 줄입니다(세로는 그대로) — 16:9에 글자수에 맞춰 폭을 꽉 채울 때">
              가로 <input className={s.durationInput} type="number" min={10} max={500} step={5} value={tmScaleX} style={{ width: 60 }} onChange={e => setTmScaleX(e.target.value)} />%
            </label>
            <label title="글자 모양의 세로 높이만 늘리거나 줄입니다(가로는 그대로)">
              세로 <input className={s.durationInput} type="number" min={10} max={500} step={5} value={tmScaleY} style={{ width: 60 }} onChange={e => setTmScaleY(e.target.value)} />%
            </label>
            <label>배경
              <select className={s.stageSelect} value={TM_BG_PRESETS.some(([v]) => v === tmBg) ? tmBg : '__custom__'}
                onChange={e => {
                  const v = e.target.value
                  if (v === '__custom__') { setTmBg('') } else { setTmBg(v); tmSavePref('tm_bg_pref', v) }
                }}>
                {TM_BG_PRESETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                <option value="__custom__">직접 입력…</option>
              </select>
              {!TM_BG_PRESETS.some(([v]) => v === tmBg) && (
                <input className={s.urlInput} style={{ maxWidth: 100, marginLeft: 4 }} placeholder="색상명/#hex"
                  value={tmBg} onChange={e => { setTmBg(e.target.value); tmSavePref('tm_bg_pref', e.target.value) }} />
              )}
            </label>
            <label>페이드인 <input className={s.durationInput} type="number" min={0} max={5} step={0.1} value={tmFadeIn} style={{ width: 60 }} onChange={e => setTmFadeIn(e.target.value)} />초</label>
            <label>페이드아웃 <input className={s.durationInput} type="number" min={0} max={5} step={0.1} value={tmFadeOut} style={{ width: 60 }} onChange={e => setTmFadeOut(e.target.value)} />초</label>
          </div>
          <div className={s.urlRow} style={{ marginTop: 6, fontSize: 12 }}>
            <label>BGM(선택)
              <select className={s.stageSelect}
                value={tmBgmCustom || (tmBgmFile && !bgmLibrary.some(t => t.file === tmBgmFile)) ? '__custom__' : tmBgmFile}
                onChange={e => {
                  const v = e.target.value
                  if (v === '__custom__') { setTmBgmCustom(true) }
                  else { setTmBgmCustom(false); setTmBgmFile(v); tmSavePref('tm_bgm_pref', v) }
                }}>
                <option value="">없음(무음)</option>
                {bgmLibrary.map(t => <option key={t.id} value={t.file}>{t.title} · {t.mood}</option>)}
                <option value="__custom__">직접 입력(경로)…</option>
              </select>
              {(tmBgmCustom || (tmBgmFile && !bgmLibrary.some(t => t.file === tmBgmFile))) && (
                <input className={s.urlInput} style={{ minWidth: 260, marginLeft: 4 }} placeholder="파일 경로"
                  value={tmBgmFile} onChange={e => { setTmBgmFile(e.target.value); tmSavePref('tm_bgm_pref', e.target.value) }} />
              )}
            </label>
            <label>음량 <input type="range" min={0} max={1} step={0.05} value={tmBgmVolume} style={{ width: 90 }}
              onChange={e => setTmBgmVolume(e.target.value)} /> {Math.round(tmBgmVolume * 100)}%</label>
          </div>

          <div className={s.emptyHint} style={{ marginTop: 10 }}>
            👁 미리보기는 이제 장면마다 따로 볼 수 있습니다 — 각 장면 카드 안의 "이 장면 미리보기"를 누르세요(소스를 아직 안 넣었어도 글자 크기·배경만 먼저 볼 수 있습니다).
          </div>

          {tmFrames.map((frame, fi) => (
            <div key={fi} style={{ marginTop: 10, padding: 8, border: '1px solid var(--border,#333)', borderRadius: 6 }}>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 12, fontWeight: 600 }}>
                장면 {fi + 1}
                <label>길이 <input type="number" min={0.1} step={0.1} value={frame.duration} style={{ width: 60 }}
                  onChange={e => updateTmFrame(fi, { duration: e.target.value })} />초</label>
                <button className={s.captureBtn} disabled={tmPreviewBusyFrame === fi} onClick={() => runTrackMattePreview(fi)}>
                  {tmPreviewBusyFrame === fi ? '⏳ 미리보기 중…' : '👁 이 장면 미리보기'}
                </button>
                <button className={s.captureBtn} onClick={() => removeTmFrame(fi)}>✕ 장면 삭제</button>
              </div>
              {tmPreviewByFrame[fi] && (
                <div style={{ marginTop: 6 }}>
                  <img src={tmPreviewByFrame[fi]} alt={`장면 ${fi + 1} 미리보기`} style={{ width: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 6, background: '#000' }} />
                  <div className={s.emptyHint}>이 미리보기는 저장되지 않습니다 — 마음에 들면 아래 "트랙매트 생성"으로 전체(모든 장면)를 렌더하세요.</div>
                </div>
              )}
              {frame.panels.map((panel, pi) => (
                panel.type === 'empty' ? (
                  <div key={pi} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 12, opacity: 0.6 }}>
                    <span>⬛ 빈 칸(배경색으로 채워짐) — 지워도 이 영역 폭은 유지됩니다</span>
                    <button className={s.captureBtn} onClick={() => refillTmPanel(fi, pi)}>🎬 다시 채우기</button>
                    {pi === frame.panels.length - 1 && frame.panels.length > 1 && (
                      <button className={s.captureBtn} title="이 칸을 레이아웃에서 진짜로 없애 나머지 칸 폭을 다시 계산합니다"
                        onClick={() => removeTmPanel(fi, pi)}>✕ 칸 자체 줄이기</button>
                    )}
                  </div>
                ) : (
                <div key={pi} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 12 }}>
                  <select value={panel.type} className={s.stageSelect}
                    onChange={e => updateTmPanel(fi, pi, { type: e.target.value })}>
                    <option value="video">영상</option>
                    <option value="image">이미지</option>
                  </select>
                  <input className={s.urlInput} style={{ flex: 1 }} placeholder="📁 눌러서 파일 찾기(또는 직접 입력)"
                    value={panel.src} onChange={e => updateTmPanel(fi, pi, { src: e.target.value })}
                    onClick={() => { if (!panel.src.trim()) openTmBrowse(fi, pi) }} />
                  <button className={s.captureBtn} title="파일 찾기" onClick={() => openTmBrowse(fi, pi)}>📁</button>
                  {panel.type === 'video' && (
                    <label>시작 <input type="number" min={0} step={0.1} value={panel.start} style={{ width: 60 }}
                      onChange={e => updateTmPanel(fi, pi, { start: e.target.value })} />초</label>
                  )}
                  <select value={panel.crop} className={s.stageSelect}
                    onChange={e => updateTmPanel(fi, pi, { crop: e.target.value })}>
                    {TM_CROPS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                  {panel.crop === 'face' && (
                    <>
                      <label title="글자 획 안에서 보이는 위쪽 시작 지점(%) — 얼굴이 가려지면 올리거나 내려서 맞추세요">
                        위치 <input type="number" min={0} max={95} step={1}
                          value={Math.round((panel.crop_face_top ?? 0.04) * 100)} style={{ width: 48 }}
                          onChange={e => updateTmPanel(fi, pi, { crop_face_top: Number(e.target.value) / 100 })} />%
                      </label>
                      <label title="보이는 범위(%) — 낮추면 확대되어 얼굴이 더 크게 보입니다">
                        확대 <input type="number" min={5} max={100} step={1}
                          value={Math.round((panel.crop_face_height ?? 0.62) * 100)} style={{ width: 48 }}
                          onChange={e => updateTmPanel(fi, pi, { crop_face_height: Number(e.target.value) / 100 })} />%
                      </label>
                    </>
                  )}
                  <button className={s.captureBtn} onClick={() => removeTmPanel(fi, pi)}>✕</button>
                </div>
                )
              ))}
              <button className={s.captureBtn} style={{ marginTop: 6 }} onClick={() => addTmPanel(fi)}>+ 패널 추가(가로로 나란히)</button>
            </div>
          ))}
          <button className={s.captureBtn} style={{ marginTop: 8 }} onClick={addTmFrame}>+ 장면 추가</button>
          <div className={s.emptyHint} style={{ marginTop: 4 }}>
            장면마다 "패널 추가" 개수를 다르게 하면(1장면=1패널 → 2장면=2패널 → 3장면=3패널…) 화면이 점점 여러 칸으로 나뉘는 연출을 만들 수 있습니다.
          </div>

          {/* 패널 소스 "파일 찾기" 팝업 — downloads/ 아래를 클릭으로 탐색해 영상·이미지를 고르면
              바로 그 패널의 경로칸에 들어간다(2026-11-01, 성준님 요청: 외부 탐색기로 경로
              복사해 붙여넣던 걸 클릭 한 번으로). */}
          {tmBrowseTarget && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
              onClick={() => setTmBrowseTarget(null)}>
              <div style={{ background: 'var(--bg2,#111)', border: '1px solid var(--border,#333)', borderRadius: 10, width: 860, maxHeight: '78vh', display: 'flex', flexDirection: 'column', padding: 12 }}
                onClick={e => e.stopPropagation()}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <b style={{ fontSize: 13 }}>📁 파일 찾기 — downloads/{tmBrowseDir}</b>
                  <div style={{ flex: 1 }} />
                  <button className={s.captureBtn} onClick={() => setTmBrowseTarget(null)}>✕ 닫기</button>
                </div>
                <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                  <button className={s.captureBtn} disabled={!tmBrowseDir} onClick={tmBrowseUp}>⬆ 상위 폴더</button>
                  <button className={s.captureBtn} onClick={() => loadTmBrowse('')}>🏠 downloads</button>
                </div>
                <div style={{ overflow: 'auto', flex: 1, fontSize: 12 }}>
                  {tmBrowseBusy && <div className={s.emptyHint}>불러오는 중…</div>}
                  {!tmBrowseBusy && tmBrowseDirs.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 10 }}>
                      {tmBrowseDirs.map(d => (
                        <div key={d} style={{ padding: '6px 10px', cursor: 'pointer', borderRadius: 4, background: 'var(--bg3,#1a1a1a)', border: '1px solid var(--border,#333)' }}
                          onClick={() => loadTmBrowse((tmBrowseDir ? tmBrowseDir + '/' : '') + d)}>
                          📁 {d}
                        </div>
                      ))}
                    </div>
                  )}
                  {/* 윈도우 탐색기처럼 썸네일로 보여달라는 요청(2026-11-02) — 파일명만으로는 뭐가
                      뭔지 몰라서 경로 찾기가 무의미했다는 피드백. 영상은 서버가 ffmpeg로 1초(짧으면
                      0초) 프레임을 뽑아 /api/fs-thumb로 캐시해 서빙한다. */}
                  {!tmBrowseBusy && tmBrowseFiles.length > 0 && (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))', gap: 10 }}>
                      {tmBrowseFiles.map(f => (
                        <div key={f.path} style={{ cursor: 'pointer', borderRadius: 6, overflow: 'hidden', border: '1px solid var(--border,#333)' }}
                          onClick={() => pickTmBrowseFile(f)} title={f.name}>
                          <div style={{ width: '100%', aspectRatio: '16/9', background: '#000', position: 'relative' }}>
                            <img src={`${YEORI_SERVER}/api/fs-thumb?path=${encodeURIComponent(f.path)}`} loading="lazy" alt=""
                              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                              onError={e => { e.currentTarget.style.display = 'none'; e.currentTarget.nextElementSibling.style.display = 'flex' }} />
                            <div style={{ display: 'none', position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', fontSize: 28 }}>
                              {f.isVideo ? '🎬' : '🖼'}
                            </div>
                          </div>
                          <div style={{ padding: '4px 6px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {f.isVideo ? '🎬' : '🖼'} {f.name}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                  {!tmBrowseBusy && !tmBrowseDirs.length && !tmBrowseFiles.length && (
                    <div className={s.emptyHint}>이 폴더엔 영상·이미지·하위폴더가 없습니다.</div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className={s.urlRow} style={{ marginTop: 10 }}>
            <label>저장 이름 <input className={s.urlInput} style={{ maxWidth: 200 }} placeholder="비우면 자동 이름"
              value={tmSaveName} onChange={e => setTmSaveName(e.target.value)} /></label>
            {/* 2026-11-03, 성준님 요청: "수정본을 v_02를 붙여 별도 파일로" — 불러와서 편집 중일 때
                "덮어쓰기"(같은 이름)와 "새 버전으로 저장"(다른 이름, 원본은 그대로)을 버튼으로
                뚜렷하게 구분한다. 색을 다르게 둬서 "이 버튼은 되돌릴 수 없이 덮어쓴다"는 걸 눈에
                띄게 함. 새로 만드는 중(불러온 게 없음)이면 평소처럼 버튼 1개만 보인다. */}
            {tmLoadedName ? (
              <>
                <button className={s.captureBtn} disabled={tmBusy} title={`기존 "${tmLoadedName}" 파일을 덮어씁니다`}
                  style={{ borderColor: '#d9534f', color: '#d9534f' }} onClick={() => runTrackMatte()}>
                  {tmBusy ? '⏳ 생성 중…' : '🔁 덮어쓰기 저장'}
                </button>
                <button className={s.captureBtn} disabled={tmBusy}
                  title={`원본은 그대로 두고 "${nextTmVersionName(tmLoadedName)}"로 새로 저장합니다`}
                  onClick={() => { const v = nextTmVersionName(tmLoadedName); setTmSaveName(v); setTmLoadedName(null); runTrackMatte(v) }}>
                  {tmBusy ? '⏳ 생성 중…' : `🆕 새 버전으로 저장(${nextTmVersionName(tmLoadedName)})`}
                </button>
              </>
            ) : (
              <button className={s.captureBtn} disabled={tmBusy} onClick={() => runTrackMatte()}>
                {tmBusy ? '⏳ 생성 중…' : '🎬 트랙매트 생성'}
              </button>
            )}
          </div>
          <div className={s.emptyHint} style={{ marginTop: 4 }}>
            이 버튼을 누르면 영상과 설정이 함께 저장됩니다(이름이 같으면 덮어씀). 작업 중 화면 구성 자체는
            {tmDraftSavedAt ? ` 방금(${new Date(tmDraftSavedAt).toLocaleTimeString('ko-KR')}) 이 브라우저에 자동으로 임시저장됐습니다 — 생성을 안 눌러도 잃지 않습니다.` : ' 이 브라우저에 자동으로 임시저장됩니다.'}
          </div>
          {/* 영상 플레이어를 로그보다 먼저 보여준다 — 장면이 여러 개면 로그 밑에 묻혀서
              "플레이어가 어디 있냐"는 피드백이 나왔음(2차 피드백). 생성 버튼 바로 아래, 눈에
              띄는 제목을 달아 바로 보이게 한다. */}
          {tmVideo && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>▶ 결과 영상</div>
              <div className={s.previewWrap}>
                <video key={tmVideo} className={s.makingVideo} src={tmVideo} controls style={{ width: '100%', maxHeight: 420, borderRadius: 6, background: '#000' }} />
              </div>
            </div>
          )}
          {tmLog && (
            <pre style={{ marginTop: 8, maxHeight: 160, overflow: 'auto', fontSize: 11, background: 'var(--bg2,#111)', padding: 8, borderRadius: 6, whiteSpace: 'pre-wrap' }}>{tmLog}</pre>
          )}
          {tmResults.length > 0 && (
            <div style={{ marginTop: 10 }}>
              <div style={{ fontSize: 12, opacity: 0.7, marginBottom: 4 }}>지난 결과물 — 눌러서 그 설정을 불러오고 영상을 바로 봅니다</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {tmResults.map(f => (
                  <button key={f.name} className={s.captureBtn}
                    style={{ fontSize: 11, opacity: f.hasConfig ? 1 : 0.6 }}
                    title={f.hasConfig ? '설정을 불러와 폼에 채웁니다' : '이 결과물은 설정이 저장되기 전에 만들어져 영상만 볼 수 있습니다'}
                    onClick={() => loadTmResult(f)}>
                    {tmLoadedName === f.name ? '📂 ' : ''}{f.name}{!f.hasConfig ? ' (설정 없음)' : ''}
                  </button>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )

  return (
    <div className={s.page}>
      <TabToolbar
        toolLabel="외부 지원 앱 연동"
        tools={EXTERNAL_TOOLS.map(t => t.name)}
        onToolChange={name => window.open(EXTERNAL_TOOLS.find(t => t.name === name)?.url, '_blank')}
        actions={[
          {
            key: 'open-folder', label: '📁 폴더 열기', title: '이 에피소드 폴더를 탐색기로 열기(업로드 현황 확인)',
            onClick: () => fetch(`${YEORI_SERVER}/api/open-folder`, {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ epNum: episode?.number }),
            }).catch(() => {}),
            disabled: !episode?.number,
          },
        ]}
      />
      <div className={s.root}>
        {/* 메이킹 탭 자체는 G5(편집메타 에피소드 조립)를 절대 안 다룬다 — maxStage를 5로
            두면 예전 버그로 남은 잔여 g5:true 데이터가 있을 때 "G5" 태그가 떠서 혼선을
            준다(2026-09-14, 사용자 지적: "메이킹 탭에서는 G5 배지도 있을 수가 없잖아").
            메이킹 탭이 실제로 관여하는 마지막 단계인 G4까지만 보여준다.
            doneStage="g4" — "제작완료" 배지도 컷 타입 상관없이 G4로 고정. YEORI 컷이 같은
            목록에 섞여 있어도(G5는 편집메타 탭 소관이라) 이 탭 안에서는 절대 G5를 들여다보지
            않는다(2026-09-14, 사용자 재지적: "컷2, 컷3... 제작완료 표시가 아직 있다"). */}
        <EpisodeInfoSidebar maxStage={4} doneStage="g4"
          onCutClick={focusCutFromSidebar}
          activeCutId={allCuts.find(c => c.no === expandedCutNo)?.id} />
        <div className={s.main}>
          <div className={s.scrollBody}>
            <div className={s.content}>

              <div className={s.header}>
                <div>
                  <div className={s.title}>메이킹</div>
                  <div className={s.subtitle}>
                    에피소드의 전체 컷 목록입니다. 각 컷을 열어 타입에 맞는 방식으로 영상을 제작한 뒤,
                    맨 아래에서 메이킹 필름으로 조립합니다. YEORI 등 파이프라인 자동 처리 컷은 표시만 됩니다.
                  </div>
                </div>
              </div>

              {renderTypeStyleCard()}
              {renderAutoRunCard()}
              <ScreenRecorderPanel />

              <div className={s.card}>
                <div className={s.cardTitle}>전체 컷 목록</div>
                {!allCuts.length ? (
                  <div className={s.emptyHint}>활성 에피소드에 컷이 없습니다.</div>
                ) : (
                  <div className={s.cutList} data-gpver={gpVer}>
                    {allCuts.map(cut => {
                      const type = cut.cutType || 'YEORI'
                      const manual = MANUAL_TYPES.includes(type)
                      const expanded = expandedCutNo === cut.no
                      const done = !!videoStatus[cut.no]
                      const g4 = manual && !!getGPoint(episodeCode, cut.no).g4
                      const rvStatus = manual ? review[cut.no]?.status : null
                      return (
                        <div key={cut.id} ref={el => { cutRowRefs.current[cut.no] = el }}
                          className={`${s.cutRow} ${expanded ? s.cutRowActive : ''}`}>
                          <button
                            className={s.cutRowHead}
                            onClick={() => manual ? toggleCut(cut) : (setExpandedCutNo(expanded ? null : cut.no), !expanded && setDuration(cutDuration(cut)))}>
                            <span className={s.cutNo}>#{cut.no}</span>
                            <span className={`${s.typeBadge} ${s['type' + type] || ''}`}>{type}</span>
                            <span className={s.cutSummary}>
                              {cut.narration || cut.dialogue || cut.scene || '(내용 없음)'}
                            </span>
                            {!manual && done && <span className={s.doneBadge}>완료 ✅</span>}
                            {manual && rvStatus === 'rejected' && <span className={s.doneBadge} style={{ background: '#b45309' }}>반려 · 재제작 대기 🔁</span>}
                            {manual && rvStatus !== 'rejected' && done && g4 && <span className={s.doneBadge}>G4 승인 ✅</span>}
                            {manual && rvStatus !== 'rejected' && done && !g4 && <span className={s.doneBadge} style={{ background: '#0e7490' }}>제작됨 · 검토 대기</span>}
                            {manual && !done && <span className={s.doneBadge} style={{ background: '#3f3f46' }}>미제작</span>}
                            {finalInfo[cut.no]?.derived === 'subtitle' && <span className={s.doneBadge} style={{ background: '#6d28d9' }}>🎬 자막 효과</span>}
                            {finalInfo[cut.no]?.derived === 'overlay' && <span className={s.doneBadge} style={{ background: '#6d28d9' }}>💬 말풍선</span>}
                            <span className={s.chevron}>{expanded ? '▲' : '▼'}</span>
                          </button>

                          {expanded && manual && renderPanel(cut)}

                          {expanded && !manual && (
                            <div className={s.subPanel}>
                              <div className={s.autoNote}>
                                {type === 'YEORI'
                                  ? '(파이프라인 자동처리 — G2~G5에서 이미지·음성·영상이 생성됩니다)'
                                  : '(파이프라인 자동처리 컷)'}
                              </div>
                              <div className={s.emptyHint}>화면(영상) 자체는 스튜디오·영상 만들기 탭에서 만들고, 여기서는 그 위에 말풍선·자막 효과를 얹습니다.</div>
                            </div>
                          )}
                          {expanded && !manual && renderPanel(cut)}
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              <div className={s.card}>
                <div className={s.cardTitle}>메이킹 필름 조립 (G5-M)</div>
                <div className={s.emptyHint}>
                  위에서 확정한 BROLL/CAPCUT/GRAPHIC 컷 영상 + 기존 YEORI 컷 영상을 컷 번호 순서대로 이어붙입니다.
                </div>
                <div className={s.editorActions}>
                  <button className={s.captureBtn} disabled={assembling} onClick={assembleMaking}>
                    {assembling ? '⏳ 조립 중…' : '🎬 전체 조립 실행'}
                  </button>
                  <button className={s.previewBtn}
                    disabled={!makingUrl}
                    onClick={() => setMakingPreview(v => !v)}>
                    {makingPreview ? '미리보기 닫기' : '메이킹 미리보기'}
                  </button>
                </div>

                {makingPreview && makingUrl && (
                  <div className={s.previewWrap}>
                    <video className={s.makingVideo} src={makingUrl} controls autoPlay />
                  </div>
                )}

                {assembleResult && (
                  assembleResult.error ? (
                    <div className={s.resultError}>❌ {assembleResult.error}</div>
                  ) : (
                    <div className={s.resultOk}>
                      ✅ 조립 완료 — 포함 {assembleResult.includedCuts.length}컷(#{assembleResult.includedCuts.join(', #')})
                      {assembleResult.skippedCuts.length > 0 && <> · 스킵 {assembleResult.skippedCuts.length}컷(#{assembleResult.skippedCuts.join(', #')})</>}
                      {' '}· 총 {assembleResult.duration?.toFixed?.(1) ?? assembleResult.duration}초
                      <br />
                      <button className={s.pathCopy} onClick={() => copyPath(assembleResult.outputPath)}>
                        {assembleResult.outputPath} (클릭하여 경로 복사)
                      </button>
                    </div>
                  )
                )}
              </div>

              <div className={s.card}>
                {/* 2026-11-16 이름 교정(성준님 지적): 이 버튼/엔진은 릴스 전용이 아니라 모든
                    포맷(IG_R/SF_E/LF_T)의 G5(최종 영상 조립)를 담당한다 — "릴스"라는 이름이
                    "다른 포맷이 왜 릴스에 종속되나"는 혼란을 만들었다. 표시 라벨만 중립화. */}
                <div className={s.cardTitle}>🎬 최종 영상 조립 (컷별 편집 판단 · 자막 번인 · SFX)</div>
                <div className={s.emptyHint}>
                  대본(CP 자막 · 효과음 · MD 감정)을 읽어 컷별로 <b>레터박스/채움</b>, <b>자막 번인</b>(반전 컷은 빨강),
                  <b>포인트 SFX</b>를 자동 판단해 <code>07_output/{'{'}CODE{'}'}_final.mp4</code>를 만듭니다.
                </div>
                {reelStale?.stale && (
                  <div className={s.resultError} style={{ marginBottom: 8 }}>
                    ⚠ 최종본이 지금 05_video 컷들과 다릅니다({reelStale.reason === 'no-manifest' ? '생성 기록 없음' : reelStale.detail || '컷이 최종본 생성 이후 바뀜'}) — 아래 "최종 영상 조립"으로 다시 만드세요.
                  </div>
                )}
                <div className={s.editorActions}>
                  <button className={s.previewBtn} disabled={reelBusy || !episode?.number} onClick={loadReelPlan}>
                    컷별 판단 미리보기
                  </button>
                  <label className={s.durationField}>
                    BGM
                    <select value={reelBgm} onFocus={loadBgmLibrary} onChange={e => setReelBgmPersisted(e.target.value)}>
                      <option value="library">자동 — 보유 곡에서만 고름(없으면 BGM 없이)</option>
                      <option value="auto">자동 — 맞는 곡 없으면 새로 생성(ElevenLabs 크레딧 사용)</option>
                      <option value="none">BGM 없이</option>
                      {bgmLibrary.filter((t, i, arr) => arr.findIndex(x => x.file === t.file) === i).map(t => (
                        <option key={t.file} value={t.file}>직접 선택: {String(t.title || '').replace(/&#8211;/g, '–')} ({t.mood})</option>
                      ))}
                    </select>
                  </label>
                  <button className={s.captureBtn} disabled={reelBusy || !episode?.number} onClick={runReelFinalize}>
                    {reelBusy ? '⏳ 조립 중…' : '🎬 최종 영상 조립'}
                  </button>
                </div>
                <div className={s.emptyHint}>
                  BGM은 영상 전체에 한 곡이 낮은 음량으로 깔립니다(컷마다 따로 지정하는 방식이 아님). 자동은 대본에서 BGM 문구가 처음 나오는 컷부터 시작하고,
                  곡을 직접 고르면 처음부터 깝니다. 한 번 만든 뒤 다시 만들 때는 이전 최종본의 곡을 그대로 씁니다. 효과음은 아래 표에서 컷마다 정합니다 — 표에 보이는 시작 초·음량이 최종본에 그대로 들어갑니다(바꾼 뒤 "최종 영상 조립"). G4 미승인 컷이 있으면 조립이 막히고 어느 컷인지 알려줍니다.
                </div>

                <div style={{ marginTop: 10, padding: 8, border: '1px solid var(--border,#333)', borderRadius: 6 }}>
                  <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>🎚 BGM 구간별 음량 보정</div>
                  <div className={s.emptyHint}>
                    곡 자체가 특정 구간에서 조용해지거나(브레이크다운) 너무 커지는 경우, 그 구간만 음량을 올리거나 내립니다. "영상 전체 기준" 초입니다(컷 시작초 아님).
                    100%=원곡 그대로, 200%=2배, 50%=절반. 저장만 하면 바로 반영되고, "🎬 최종 영상 조립"을 다시 눌러야 영상에 적용됩니다.
                  </div>
                  {bgmSegments.map((seg, i) => (
                    <div key={i} style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 6, fontSize: 12 }}>
                      <label>시작<input type="number" min={0} step={0.1} value={seg.start ?? ''} style={{ width: 56, marginLeft: 4 }}
                        onChange={e => { const v = [...bgmSegments]; v[i] = { ...v[i], start: parseFloat(e.target.value) }; setBgmSegmentsState(v) }}
                        onBlur={() => saveBgmSegments(bgmSegments)} />초</label>
                      <label>~ 끝<input type="number" min={0} step={0.1} value={seg.end ?? ''} style={{ width: 56, marginLeft: 4 }}
                        onChange={e => { const v = [...bgmSegments]; v[i] = { ...v[i], end: parseFloat(e.target.value) }; setBgmSegmentsState(v) }}
                        onBlur={() => saveBgmSegments(bgmSegments)} />초</label>
                      <label>음량<input type="number" min={0} step={5} value={Math.round((seg.gain ?? 1) * 100)} style={{ width: 56, marginLeft: 4 }}
                        onChange={e => { const v = [...bgmSegments]; v[i] = { ...v[i], gain: (parseFloat(e.target.value) || 0) / 100 }; setBgmSegmentsState(v) }}
                        onBlur={() => saveBgmSegments(bgmSegments)} />%</label>
                      <button className={s.captureBtn} onClick={() => saveBgmSegments(bgmSegments.filter((_, j) => j !== i))}>✕ 삭제</button>
                    </div>
                  ))}
                  <button className={s.captureBtn} style={{ marginTop: 6 }}
                    onClick={() => saveBgmSegments([...bgmSegments, { start: 0, end: 5, gain: 1.5 }])}>
                    + 구간 추가
                  </button>
                </div>

                {Array.isArray(reelPlan) && (
                  <table className={s.cutTable} style={{ width: '100%', marginTop: 8, fontSize: 12, borderCollapse: 'collapse' }}>
                    <thead><tr style={{ textAlign: 'left', opacity: 0.7 }}>
                      <th>컷</th><th title="영상 전체 기준 — 위 BGM 구간별 음량 패널 입력에 그대로 씀">구간(전체 기준)</th><th>유형</th><th>화면</th><th>자막</th><th>효과음 (무엇을 · 몇 초에 · 얼마나 크게)</th><th>파일</th>
                    </tr></thead>
                    <tbody>
                      {reelPlan.map(c => (
                        <tr key={c.no} style={{ borderTop: '1px solid var(--border,#333)' }}>
                          <td>{c.no}</td>
                          <td style={{ whiteSpace: 'nowrap' }}>{Number.isFinite(c.startSec) ? `${c.startSec.toFixed(1)}~${(c.startSec + (c.durSec || 0)).toFixed(1)}s` : '—'}</td>
                          <td>{c.cutType}</td>
                          <td>{c.fit === 'contain' ? '레터박스' : '채움'}</td>
                          <td>{!c.caption ? (c.captionSkipReason ? <span style={{ opacity: 0.75 }}>굽지 않음 — {c.captionSkipReason}</span> : '—') : c.caption.segments.map((sg, i) => (
                            <span key={i} style={{ color: sg.style === 'Punch' ? '#f04747' : 'inherit', marginRight: 6 }}>
                              {sg.burn || sg.raw}
                            </span>
                          ))}</td>
                          <td>
                            <ReelSfxCell sfx={c.sfx} duration={c.duration} onChange={patch => setCutSfx(c.no, patch)} />
                          </td>
                          <td>{c.hasFile ? (c.sourceFile || '✓') : <span style={{ color: '#f04747' }}>없음</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
                {reelPlan?.error && <div className={s.resultError}>❌ {reelPlan.error}</div>}

                {reelLog && (
                  <pre style={{ marginTop: 8, maxHeight: 180, overflow: 'auto', fontSize: 11, background: 'var(--bg2,#111)', padding: 8, borderRadius: 6, whiteSpace: 'pre-wrap' }}>{reelLog}</pre>
                )}
                {reelManifest && (
                  <div className={s.resultOk}>
                    ✅ {reelManifest.duration}초 · 자막 {reelManifest.captionsBurned}개 · {reelManifest.bgm}
                  </div>
                )}
                {reelVideo && (
                  <div className={s.previewWrap}>
                    <video className={s.makingVideo} src={reelVideo} controls style={{ width: '100%', maxHeight: 420, borderRadius: 6, background: '#000' }} />
                  </div>
                )}
              </div>

              {renderSfxCard()}
              {renderBgmCard()}
              {renderTrackMatteCard()}

              {renderHwImageCard()}

              <div className={s.card}>
                <button className={s.collapseToggle} onClick={() => setLegacySourceOpen(v => !v)}>
                  {legacySourceOpen ? '▼' : '▶'} 소스 검색 (직접 다운로드 · making/source/ 원본 저장)
                </button>

                {legacySourceOpen && (
                  <>
                    <div className={s.settingRow}>
                      <div className={s.settingGroup}>
                        <div className={s.settingLabel}>검색어</div>
                        <div className={s.urlRow}>
                          <input className={s.urlInput} value={sourceQuery} placeholder="예: slot machine lever"
                            onChange={e => setSourceQuery(e.target.value)}
                            onKeyDown={e => e.key === 'Enter' && searchSources()} />
                          <button className={s.previewBtn} disabled={sourceSearching || !sourceQuery.trim()} onClick={searchSources}>
                            {sourceSearching ? '⏳' : '검색'}
                          </button>
                        </div>
                      </div>

                      <div className={s.settingGroup}>
                        <div className={s.settingLabel}>유형</div>
                        <div className={s.radioRow}>
                          {[['all', '전체'], ['video', '영상'], ['image', '이미지']].map(([v, l]) => (
                            <label key={v} className={s.radioLabel}>
                              <input type="radio" name="source-type" value={v}
                                checked={sourceType === v} onChange={() => setSourceType(v)} />
                              {l}
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className={s.settingGroup}>
                        <div className={s.settingLabel}>방향</div>
                        <div className={s.radioRow}>
                          {[['portrait', '세로우선'], ['landscape', '가로'], ['all', '전체']].map(([v, l]) => (
                            <label key={v} className={s.radioLabel}>
                              <input type="radio" name="source-orientation" value={v}
                                checked={sourceOrientation === v} onChange={() => setSourceOrientation(v)} />
                              {l}
                            </label>
                          ))}
                        </div>
                      </div>

                      <div className={s.settingGroup}>
                        <div className={s.settingLabel}>대상 컷</div>
                        <select className={s.stageSelect} value={sourceTargetCutNo ?? ''}
                          onChange={e => setSourceTargetCutNo(e.target.value ? parseInt(e.target.value) : null)}>
                          <option value="">선택 안 함</option>
                          {allCuts.map(c => <option key={c.id} value={c.no}>#{c.no}</option>)}
                        </select>
                      </div>
                    </div>

                    {sourceError && <div className={s.resultError}>❌ {sourceError}</div>}

                    {sourceResults.length > 0 && (
                      <div className={s.sourceGrid}>
                        {sourceResults.map(item => {
                          const dl = sourceDownloaded[item.id]
                          const downloading = sourceDownloading[item.id]
                          return (
                            <div key={item.id} className={s.sourceCard}>
                              <img src={item.thumbnail} alt={item.title} className={s.sourceThumb} loading="lazy" />
                              <div className={s.sourceMeta}>
                                <span className={s.sourcePhotographer}>{item.photographer || '작자 미상'}</span>
                                {item.type === 'video' && <span className={s.sourceDuration}>{item.duration}초</span>}
                              </div>
                              <button className={s.previewBtn} disabled={downloading || sourceTargetCutNo == null}
                                onClick={() => downloadSource(item)}>
                                {downloading ? '⏳' : dl?.success ? '저장됨 ✅' : '다운로드'}
                              </button>
                              {dl?.error && <div className={s.resultError}>❌ {dl.error}</div>}
                            </div>
                          )
                        })}
                      </div>
                    )}

                    <div className={s.pexelsCredit}>
                      Media provided by <a href="https://www.pexels.com" target="_blank" rel="noopener noreferrer">Pexels</a>
                    </div>
                  </>
                )}
              </div>

            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── GraphicCardGenerator — CAPCUT 컷 카드에 얹는 그래픽 카드 생성기 ──────────
// 서버: /api/graphic-templates, /api/generate-graphic-html, /api/graphic-recommend
// (app/server/lib/graphicTemplates.js + proxy.js). 생성한 HTML은 01_script/에
// cut_NN_graphic.html로 저장되고, htmlFile로 넘기면 기존 /api/make-graphic-cut·
// list-episode-html이 그대로 찾아 읽는다(커스텀 목업과 동일한 폴더 규칙).
// layout/colors 키 → 메이킹 탭에 보여줄 한글 라벨. 새 템플릿에 새 레이아웃 키가
// 생기면(graphicTemplates.js) 여기 없는 키는 그냥 원래 키 이름으로 표시된다(안 깨짐).
const GRAPHIC_LAYOUT_LABELS = {
  titleFontSize: '제목 크기(px)', titleLetterSpacing: '제목 자간(px)',
  titleMarginBottom: '제목-부제 간격(px)', titleMaxWidthPercent: '제목 최대폭(%)',
  subtitleFontSize: '부제 크기(px)', subtitleLetterSpacing: '부제 자간(px)', subtitleMaxWidthPercent: '부제 최대폭(%)',
  infoFontSize: '하단문구 크기(px)', infoBottomPercent: '하단문구 위치(%, 아래에서부터)', infoLetterSpacing: '하단문구 자간(px)',
  accentWidth: '포인트라인 길이(px)', accentHeight: '포인트라인 두께(px)', accentMarginBottom: '포인트라인 간격(px)',
}
const GRAPHIC_COLOR_LABELS = { bg: '배경', main: '제목', sub: '부제 · 보조문구', accent: '포인트' }

function GraphicCardGenerator({ cut, epNum, episode, onGenerated }) {
  // 접힌 상태에서도 "방금 뭐가 만들어졌는지" 바로 보이게 — 생성 패널과 무관하게 항상 보임.
  const [resultRefresh, setResultRefresh] = useState(0)
  const [resultThumbOk, setResultThumbOk] = useState(true)
  const [open, setOpen] = useState(false)
  const [templates, setTemplates] = useState([])
  const [selectedType, setSelectedType] = useState('')
  const [selectedStyle, setSelectedStyle] = useState('')
  const [fields, setFields] = useState({})
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState('')
  const [recommendedMd, setRecommendedMd] = useState('')
  const [aiMode, setAiMode] = useState(false)   // 서브라인 3-1: Claude 로 맞춤 HTML
  const [retryNote, setRetryNote] = useState('')

  // ── 디자인 세부 설정(크기·위치·색상) — /api/graphic-template-settings ──
  const [designOpen, setDesignOpen] = useState(false)
  const [design, setDesign] = useState(null)       // { layout, colors } — 서버에서 받은 현재 효과값
  const [designLoading, setDesignLoading] = useState(false)
  const [designSaving, setDesignSaving] = useState(false)
  const [designError, setDesignError] = useState('')
  const [previewHtml, setPreviewHtml] = useState('')
  const [previewLoading, setPreviewLoading] = useState(false)

  // ── 배경 꾸미기(이미지/영상 · 검색/업로드/URL) — /api/graphic-cut-background, /api/source-search ──
  const [bgOpen, setBgOpen] = useState(false)
  const [bgCurrent, setBgCurrent] = useState(null)      // { type, imageUrl|videoUrl, source, attribution } | null
  const [bgAssetType, setBgAssetType] = useState('image') // 'image' | 'video' — 지금 고르려는 배경 종류
  const [bgMode, setBgMode] = useState('search')        // 'search' | 'upload' | 'url'
  const [bgQuery, setBgQuery] = useState('')
  const [bgResults, setBgResults] = useState([])
  const [bgSearching, setBgSearching] = useState(false)
  const [bgUrlInput, setBgUrlInput] = useState('')
  const [bgAiPrompt, setBgAiPrompt] = useState('')
  const [bgAiModel, setBgAiModel] = useState('nb2')
  const [bgBusy, setBgBusy] = useState(false)
  const [bgError, setBgError] = useState('')

  // 이 컷의 대사/장면 텍스트 — 이 코드베이스엔 별도 caption 필드가 없어
  // 다른 곳(예: 2288행)과 동일한 우선순위로 narration/dialogue/scene에서 뽑는다.
  const cutText = cut.cutTitle || cut.subtitle || cut.narration || cut.dialogue || cut.scene || ''

  // 대본 GTPL: 필드가 이미 있으면 그대로 노출 (대본에서 자동화 지정한 컷)
  const scriptGtpl = String(cut.graphicTemplate || '').trim()

  // 템플릿 목록 로드 (+ MD 코드가 있으면 추천값으로 초기 선택)
  useEffect(() => {
    if (!open || templates.length > 0) return
    fetch(`${YEORI_SERVER}/api/graphic-templates`)
      .then(r => r.json())
      .then(data => {
        setTemplates(data)
        // 무드 코드(MD_JOY 등)는 대본 원문 "MD:" 필드에서 와서 cut.masterCode.md에
        // 담긴다(750행 c.masterCode?.pl과 같은 자리) — 대본 단계에서 안 채웠으면 없을 수 있음.
        const md = cut.masterCode?.md
        if (md) {
          fetch(`${YEORI_SERVER}/api/graphic-recommend?md=${encodeURIComponent(md)}`)
            .then(r => r.json())
            .then(rec => {
              setSelectedType(rec.type)
              setSelectedStyle(rec.style)
              setRecommendedMd(md)
            })
            .catch(() => {})
        }
      })
      .catch(err => setError(err.message))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // 모달 열 때 제목/자막을 대본에서 자동 채움 (사람이 다시 타이핑 안 하도록)
  useEffect(() => {
    if (!open) return
    setFields(f => ({
      title: f.title || cut.cutTitle || cutText || '',
      subtitle: f.subtitle || cut.subtitle || '',
      ...f,
    }))
    if (scriptGtpl && /^ai\b/i.test(scriptGtpl)) {
      setAiMode(true)
    } else if (scriptGtpl) {
      // 대본이 "GTPL: text-card/yeori" 식으로 템플릿을 이미 지정해뒀으면 모달도 그걸로
      // 맞춰 연다 — 사람이 매번 수동으로 같은 템플릿/스타일을 다시 눌러야 "디자인 세부
      // 설정"이 뜨는 걸 피하려는 것(2026-11-21, 다른 템플릿을 눌러서 설정이 안 보인다는
      // 혼선이 실제로 있었음).
      const [t, st] = scriptGtpl.split('/').map(x => x.trim())
      if (t) { setSelectedType(t); setSelectedStyle(st || '') }
    }
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  // 모달 열 때 이 컷에 저장된 배경 이미지(있으면)를 불러온다 — 템플릿/스타일과 무관(컷 단위).
  useEffect(() => {
    if (!open) return
    setBgError('')
    fetch(`${YEORI_SERVER}/api/graphic-cut-background?epNum=${epNum}&cutNo=${cut.no}`)
      .then(r => r.json())
      .then(data => setBgCurrent(data.background || null))
      .catch(err => setBgError(err.message))
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const handleBgSearch = async () => {
    if (!bgQuery.trim()) return
    setBgSearching(true); setBgError('')
    try {
      const res = await fetch(`${YEORI_SERVER}/api/source-search?type=${bgAssetType}&orientation=portrait&perPage=12&q=${encodeURIComponent(bgQuery.trim())}`)
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '검색 실패')
      setBgResults(data.results || [])
    } catch (err) {
      setBgError(err.message)
    } finally {
      setBgSearching(false)
    }
  }

  // 배경은 컷 단위라 고르는 즉시 저장한다(디자인 설정의 "저장" 버튼과 달리, 되돌릴 일이
  // 적고 다른 컷에 영향이 없어 확인 단계를 둘 이유가 없음 — "제거"로 바로 취소 가능).
  // 영상 배경은 서버가 저장 시점에 로컬로 받아두므로(ffmpeg 합성용), 다운로드가 끝날 때까지
  // 몇 초 걸릴 수 있다.
  const saveBg = async (payload) => {
    setBgBusy(true); setBgError('')
    try {
      const res = await fetch(`${YEORI_SERVER}/api/graphic-cut-background`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum, cutNo: cut.no, ...payload }),
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '저장 실패')
      setBgCurrent(data.background)
      setPreviewHtml('')
    } catch (err) {
      setBgError(err.message)
    } finally {
      setBgBusy(false)
    }
  }

  const handleBgPick = (result) => {
    if (bgAssetType === 'video') {
      saveBg({ type: 'video', videoUrl: result.downloadUrl, source: 'pexels', attribution: result.photographer || 'Pexels' })
    } else {
      saveBg({ type: 'image', imageUrl: result.downloadUrl, source: 'pexels', attribution: result.photographer || 'Pexels' })
    }
  }
  const handleBgUrlApply = () => {
    if (!bgUrlInput.trim()) return
    if (bgAssetType === 'video') saveBg({ type: 'video', videoUrl: bgUrlInput.trim(), source: 'url', attribution: '' })
    else saveBg({ type: 'image', imageUrl: bgUrlInput.trim(), source: 'url', attribution: '' })
  }
  const handleBgRemove = () => saveBg(bgCurrent?.type === 'video' ? { videoUrl: null } : { imageUrl: null })

  const handleBgUpload = async (file) => {
    if (!file) return
    setBgBusy(true); setBgError('')
    try {
      const ext = (file.name.split('.').pop() || (bgAssetType === 'video' ? 'mp4' : 'jpg')).toLowerCase()
      const res = await fetch(`${YEORI_SERVER}/api/upload-graphic-background?epNum=${epNum}&cutNo=${cut.no}&ext=${ext}`, {
        method: 'POST', body: file,
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '업로드 실패')
      if (bgAssetType === 'video') await saveBg({ type: 'video', videoUrl: data.url, source: 'upload', attribution: file.name })
      else await saveBg({ type: 'image', imageUrl: data.url, source: 'upload', attribution: file.name })
    } catch (err) {
      setBgError(err.message)
      setBgBusy(false)
    }
  }

  // AI 생성(Nano Banana) — 검색/업로드/URL과 달리 실제 요금이 발생하는 호출이라, 사람이
  // 프롬프트를 직접 쓰고 이 버튼을 눌렀을 때만 실행된다(자동 트리거 없음).
  const handleBgAiGenerate = async () => {
    if (!bgAiPrompt.trim()) return
    setBgBusy(true); setBgError('')
    try {
      const res = await fetch(`${YEORI_SERVER}/api/generate-graphic-background-ai`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ epNum, cutNo: cut.no, prompt: bgAiPrompt.trim(), model: bgAiModel }),
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || 'AI 생성 실패')
      await saveBg({ type: 'image', imageUrl: data.url, source: 'ai', attribution: data.model || 'Nano Banana' })
    } catch (err) {
      setBgError(err.message)
      setBgBusy(false)
    }
  }

  // 템플릿+스타일이 정해지면 지금 효과값(기본값+저장된 덮어쓰기 병합)을 받아온다.
  useEffect(() => {
    if (aiMode || !selectedType || !selectedStyle) return
    setDesignLoading(true)
    setDesignError('')
    setPreviewHtml('')
    fetch(`${YEORI_SERVER}/api/graphic-template-settings?type=${encodeURIComponent(selectedType)}&style=${encodeURIComponent(selectedStyle)}`)
      .then(r => r.json())
      .then(data => {
        if (data.error) throw new Error(data.error)
        setDesign({ layout: data.layout || {}, colors: data.colors || {} })
      })
      .catch(err => setDesignError(err.message))
      .finally(() => setDesignLoading(false))
  }, [aiMode, selectedType, selectedStyle])

  const updateDesign = (group, key, value) => {
    setDesign(prev => ({ ...prev, [group]: { ...(prev?.[group] || {}), [key]: value } }))
  }

  const handleSaveDesign = async () => {
    setDesignSaving(true)
    setDesignError('')
    try {
      const res = await fetch(`${YEORI_SERVER}/api/graphic-template-settings`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: selectedType, style: selectedStyle, layout: design?.layout, colors: design?.colors }),
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '저장 실패')
      setDesign({ layout: data.layout, colors: data.colors })
    } catch (err) {
      setDesignError(err.message)
    } finally {
      setDesignSaving(false)
    }
  }

  const handleResetDesign = async () => {
    setDesignSaving(true)
    setDesignError('')
    try {
      const res = await fetch(`${YEORI_SERVER}/api/graphic-template-settings/reset`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: selectedType, style: selectedStyle }),
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '초기화 실패')
      setDesign({ layout: data.layout, colors: data.colors })
      setPreviewHtml('')
    } catch (err) {
      setDesignError(err.message)
    } finally {
      setDesignSaving(false)
    }
  }

  // 실제 캡처(Puppeteer) 없이 지금 입력된 내용+디자인 설정으로 HTML만 렌더해서 iframe에 보여준다.
  const handlePreview = async () => {
    setPreviewLoading(true)
    setDesignError('')
    try {
      const merged = {
        title: fields.title || cutText, subtitle: fields.subtitle || '', info: fields.info || '',
        ...(bgCurrent?.type === 'video' && bgCurrent?.videoUrl ? { backgroundVideo: bgCurrent.videoUrl } : {}),
        ...(bgCurrent?.type !== 'video' && bgCurrent?.imageUrl ? { backgroundImage: bgCurrent.imageUrl } : {}),
      }
      const res = await fetch(`${YEORI_SERVER}/api/graphic-template-preview`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: selectedType, style: selectedStyle, fields: merged, duration: cutDuration(cut) }),
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '미리보기 실패')
      setPreviewHtml(data.html)
    } catch (err) {
      setDesignError(err.message)
    } finally {
      setPreviewLoading(false)
    }
  }

  const handleGenerate = async () => {
    setGenerating(true)
    setError('')
    try {
      const body = aiMode
        ? { epNum, cutNo: cut.no, gtpl: scriptGtpl && /^ai/i.test(scriptGtpl) ? scriptGtpl : 'ai', retryNote: retryNote.trim() || undefined, autoGenerate: true }
        : { epNum, cutNo: cut.no, type: selectedType, style: selectedStyle, fields, duration: cutDuration(cut), autoGenerate: true }
      const res = await fetch(`${YEORI_SERVER}/api/generate-graphic-html`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '생성 실패')
      setOpen(false)
      setResultThumbOk(true)
      setResultRefresh(k => k + 1)
      onGenerated?.(data)
    } catch (err) {
      setError(err.message)
    } finally {
      setGenerating(false)
    }
  }

  const currentTemplate = templates.find(t => t.type === selectedType)

  // 접힌 상태에서도 보이는 "지금 제작된 결과" 미리보기 — 생성 패널을 열지 않아도 바로 확인 가능.
  const resultThumbSrc = episode ? `${cutMediaUrl(episode, 'video', cut.no, 'png', '_graphic')}?t=${resultRefresh}` : ''

  return (
    <>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginTop: 8, flexWrap: 'wrap' }}>
        <button
          className={s.previewBtn}
          onClick={() => setOpen(v => !v)}
        >
          🎨 그래픽 카드 생성 {open ? '▲ 접기' : '▼ 펼치기'}
        </button>

        {episode && resultThumbOk && (
          // 정지 이미지만 보여준다 — 영상 토글(초기 버전)은 등장 애니메이션이 있는 컷에서
          // 재생 시작 직후 흐릿한 중간 프레임에 멈춰 "깨진 것처럼" 보이는 문제가 있었다
          // (2026-11-21 실측, 스크린샷으로 확인). 실제 영상 재생은 바로 아래 "컷 리뷰"
          // 패널의 기존 제작 결과 플레이어(이미 잘 작동함)로 충분하다.
          <img
            src={resultThumbSrc} alt="제작 결과" onError={() => setResultThumbOk(false)}
            title="제작 결과(정지 화면) — 재생은 아래 컷 리뷰의 영상 플레이어 참고"
            style={{ width: 64, height: 114, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)', flexShrink: 0, background: '#000' }}
          />
        )}
        {episode && !resultThumbOk && (
          <span style={{ fontSize: 12, color: 'var(--text-dim)' }}>아직 제작된 결과 없음</span>
        )}
      </div>

      {open && (
        <div style={{
          background: 'var(--bg-panel)', border: '1px solid var(--border)',
          borderRadius: 12, padding: 24, marginTop: 10,
          color: 'var(--text)'
        }}>
            <h3 style={{ marginBottom: 16 }}>
              🎨 그래픽 HTML 생성 — CUT {cut.no}
            </h3>

            {/* 모드 전환 — 템플릿(결정형) / AI(맞춤) */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              <button onClick={() => setAiMode(false)} className={s.previewBtn}
                style={{ flex: 1, borderColor: !aiMode ? 'var(--accent)' : 'var(--border)', background: !aiMode ? 'var(--accent-glow)' : 'transparent' }}>
                🧩 템플릿 (결정형)
              </button>
              <button onClick={() => setAiMode(true)} className={s.previewBtn}
                style={{ flex: 1, borderColor: aiMode ? 'var(--accent)' : 'var(--border)', background: aiMode ? 'var(--accent-glow)' : 'transparent' }}>
                ✨ AI 맞춤 (Claude)
              </button>
            </div>
            {scriptGtpl && (
              <div style={{ fontSize: 12, color: 'var(--accent-light)', marginBottom: 12 }}>
                대본 지정: <code>GTPL: {scriptGtpl}</code>
              </div>
            )}

            {aiMode && (
              <div style={{ marginBottom: 16 }}>
                <div style={{ fontSize: 13, color: 'var(--text-dim)', lineHeight: 1.6, marginBottom: 10 }}>
                  이 컷의 제목·장면(SC)·동작(AC)·자막을 Claude 에 넘겨 1920×1080 CSS 모션그래픽을 만듭니다.
                  <br/>canvas·JS·외부 리소스 금지 · 여리 팔레트 · 결과는 G4 리뷰에서 확인/재생성.
                </div>
                <label style={{ fontSize: 12, color: 'var(--accent-light)' }}>재생성 지시 (선택 — 직전 결과가 별로였을 때)</label>
                <input value={retryNote} onChange={e => setRetryNote(e.target.value)}
                  placeholder="예: 배경을 밝게, 노드 4개로, 폰트 더 크게"
                  style={{ width: '100%', marginTop: 4, background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--text)', fontSize: 13 }} />
              </div>
            )}

            {/* 대사/장면 자동 채움 힌트 */}
            {!aiMode && cutText && (
              <div style={{
                background: 'var(--bg-input)', border: '1px solid var(--border)',
                borderRadius: 8, padding: '8px 12px', marginBottom: 16,
                fontSize: 13, color: 'var(--accent-light)'
              }}>
                💡 이 컷: "{cutText}" — 자동 입력 가능
                <button
                  onClick={() => setFields(f => ({ ...f, title: cutText }))}
                  className={s.previewBtn}
                  style={{ marginLeft: 10, padding: '2px 8px', fontSize: 12 }}
                >적용</button>
              </div>
            )}

            {error && <div className={s.resultError} style={{ marginBottom: 16 }}>❌ {error}</div>}

            {!aiMode && <>
            {/* 템플릿 선택 */}
            <label style={{ fontSize: 13, color: 'var(--accent-light)' }}>템플릿 카테고리</label>
            {recommendedMd && (
              <div style={{ fontSize: 12, color: 'var(--accent-light)', marginTop: 4 }}>
                이 컷의 무드 <b>{recommendedMd}</b> 기준으로 자동 추천됨 — 마음에 안 들면 아래에서 바꾸세요
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, marginTop: 6, marginBottom: 16, flexWrap: 'wrap' }}>
              {templates.map(t => (
                <button
                  key={t.type}
                  onClick={() => { setSelectedType(t.type); setSelectedStyle('') }}
                  style={{
                    padding: '6px 14px', borderRadius: 8,
                    border: '2px solid',
                    borderColor: selectedType === t.type ? 'var(--accent)' : 'var(--border)',
                    background: selectedType === t.type ? 'var(--accent-glow)' : 'transparent',
                    color: 'var(--text)', cursor: 'pointer', fontSize: 13
                  }}
                >{t.label}</button>
              ))}
            </div>

            {/* 스타일 선택 */}
            {currentTemplate && (
              <>
                <label style={{ fontSize: 13, color: 'var(--accent-light)' }}>스타일</label>
                <div style={{ display: 'flex', gap: 8, marginTop: 6, marginBottom: 16, flexWrap: 'wrap' }}>
                  {currentTemplate.styles.map(st => (
                    <button
                      key={st.style}
                      onClick={() => setSelectedStyle(st.style)}
                      style={{
                        padding: '6px 14px', borderRadius: 8,
                        border: '2px solid',
                        borderColor: selectedStyle === st.style ? 'var(--blue)' : 'var(--border)',
                        background: selectedStyle === st.style ? 'rgba(59,130,246,.18)' : 'transparent',
                        color: 'var(--text)', cursor: 'pointer', fontSize: 13
                      }}
                    >{st.label}</button>
                  ))}
                </div>

                {/* 필드 입력 */}
                <label style={{ fontSize: 13, color: 'var(--accent-light)' }}>내용 입력</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 6, marginBottom: 20 }}>
                  {currentTemplate.fields.map(f => (
                    <input
                      key={f}
                      placeholder={f}
                      value={fields[f] || ''}
                      onChange={e => setFields(prev => ({ ...prev, [f]: e.target.value }))}
                      style={{
                        background: 'var(--bg-input)', border: '1px solid var(--border)',
                        borderRadius: 8, padding: '8px 12px',
                        color: 'var(--text)', fontSize: 14
                      }}
                    />
                  ))}
                </div>

                {/* 배경 꾸미기(이미지/영상 · 검색/업로드/URL) — 컷 단위 */}
                <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 14, overflow: 'hidden' }}>
                  <button
                    onClick={() => setBgOpen(v => !v)}
                    style={{
                      width: '100%', textAlign: 'left', padding: '10px 14px',
                      background: 'var(--bg-input)', border: 'none', color: 'var(--text)',
                      fontSize: 13, cursor: 'pointer', display: 'flex', justifyContent: 'space-between',
                    }}
                  >
                    <span>🖼️ 배경 꾸미기{bgCurrent ? ` — 설정됨(${bgCurrent.type === 'video' ? '영상' : '이미지'} · ${bgCurrent.source})` : ' — 없음(단색)'}</span>
                    <span>{bgOpen ? '▲' : '▼'}</span>
                  </button>
                  {bgOpen && (
                    <div style={{ padding: 14 }}>
                      {bgError && <div className={s.resultError} style={{ marginBottom: 10 }}>❌ {bgError}</div>}

                      {bgCurrent && (bgCurrent.imageUrl || bgCurrent.videoUrl) && (
                        <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 14 }}>
                          {bgCurrent.type === 'video'
                            ? <video src={bgCurrent.videoUrl} muted autoPlay loop playsInline style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }} />
                            : <img src={bgCurrent.imageUrl} alt="배경" style={{ width: 60, height: 60, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }} />}
                          <div style={{ fontSize: 12, color: 'var(--text-dim)', flex: 1 }}>
                            {bgCurrent.type === 'video' ? '영상' : '이미지'} · {bgCurrent.source === 'pexels' ? `Pexels · ${bgCurrent.attribution}` : bgCurrent.source === 'upload' ? `업로드 · ${bgCurrent.attribution}` : 'URL 지정'}
                          </div>
                          <button onClick={handleBgRemove} disabled={bgBusy} className={s.previewBtn} style={{ fontSize: 12 }}>제거</button>
                        </div>
                      )}

                      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                        {[['image', '🖼 이미지'], ['video', '🎞 영상']].map(([t, label]) => (
                          <button key={t} onClick={() => { setBgAssetType(t); setBgResults([]); if (t === 'video' && bgMode === 'ai') setBgMode('search') }} className={s.previewBtn}
                            style={{ flex: 1, fontSize: 12, fontWeight: 700, borderColor: bgAssetType === t ? 'var(--blue)' : 'var(--border)', background: bgAssetType === t ? 'rgba(59,130,246,.18)' : 'transparent' }}>
                            {label}
                          </button>
                        ))}
                      </div>

                      <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                        {[['search', '🔍 검색'], ['upload', '📁 업로드'], ['url', '🔗 URL'], ...(bgAssetType === 'image' ? [['ai', '🤖 AI 생성']] : [])].map(([m, label]) => (
                          <button key={m} onClick={() => setBgMode(m)} className={s.previewBtn}
                            style={{ flex: 1, fontSize: 12, borderColor: bgMode === m ? 'var(--accent)' : 'var(--border)', background: bgMode === m ? 'var(--accent-glow)' : 'transparent' }}>
                            {label}
                          </button>
                        ))}
                      </div>

                      {bgMode === 'ai' && (
                        <>
                          <textarea
                            value={bgAiPrompt} onChange={e => setBgAiPrompt(e.target.value)}
                            placeholder="영어 프롬프트 — 예: cozy Seoul cafe interior at night, warm lighting, bokeh"
                            rows={3}
                            style={{ width: '100%', background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--text)', fontSize: 13, marginBottom: 8, resize: 'vertical' }}
                          />
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8 }}>
                            <select value={bgAiModel} onChange={e => setBgAiModel(e.target.value)}
                              style={{ background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '6px 10px', color: 'var(--text)', fontSize: 12 }}>
                              <option value="flash">flash (가장 저렴)</option>
                              <option value="nb2">Nano Banana 2 (권장)</option>
                              <option value="pro">Nano Banana Pro (최고 품질/최고가)</option>
                            </select>
                            <button onClick={handleBgAiGenerate} disabled={bgBusy || !bgAiPrompt.trim()} className={s.captureBtn} style={{ fontSize: 12 }}>
                              {bgBusy ? '생성 중…' : '✨ 생성'}
                            </button>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--accent-light)', marginBottom: 4 }}>
                            ⚠️ 유료 API 호출입니다(Gemini 이미지 생성 — 무료 티어 없음, 실제 요금 발생). 버튼을 눌러야만 실행됩니다.
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-dim)' }}>
                            배경/풍경 전용입니다 — 서여리 등 인물을 일관되게 등장시키려면 스튜디오 탭의 기존 G2(캐릭터 참조) 기능을 쓰세요.
                          </div>
                        </>
                      )}

                      {bgMode === 'search' && (
                        <>
                          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                            <input
                              value={bgQuery} onChange={e => setBgQuery(e.target.value)}
                              onKeyDown={e => e.key === 'Enter' && handleBgSearch()}
                              placeholder="예: seoul night street, cafe window"
                              style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--text)', fontSize: 13 }}
                            />
                            <button onClick={handleBgSearch} disabled={bgSearching} className={s.previewBtn}>
                              {bgSearching ? '검색 중…' : '검색'}
                            </button>
                          </div>
                          <div style={{ fontSize: 11, color: 'var(--text-dim)', marginBottom: 8 }}>
                            Pexels 무료 스톡 {bgAssetType === 'video' ? '영상' : '사진'} 검색(영어 검색어 권장)
                          </div>
                          {bgResults.length > 0 && (
                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
                              {bgResults.map(r => (
                                <div key={r.id} style={{ position: 'relative' }}>
                                  <img
                                    src={r.thumbnail} alt={r.title} title={r.title}
                                    onClick={() => !bgBusy && handleBgPick(r)}
                                    style={{ width: '100%', aspectRatio: '1', objectFit: 'cover', borderRadius: 6, cursor: 'pointer', border: '2px solid transparent' }}
                                    onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--accent)'}
                                    onMouseLeave={e => e.currentTarget.style.borderColor = 'transparent'}
                                  />
                                  {r.type === 'video' && <span style={{ position: 'absolute', bottom: 2, right: 4, fontSize: 14 }}>▶️</span>}
                                </div>
                              ))}
                            </div>
                          )}
                        </>
                      )}

                      {bgMode === 'upload' && (
                        <input
                          type="file" accept={bgAssetType === 'video' ? 'video/*' : 'image/*'}
                          disabled={bgBusy}
                          onChange={e => handleBgUpload(e.target.files?.[0])}
                          style={{ fontSize: 13, color: 'var(--text)' }}
                        />
                      )}

                      {bgMode === 'url' && (
                        <div style={{ display: 'flex', gap: 8 }}>
                          <input
                            value={bgUrlInput} onChange={e => setBgUrlInput(e.target.value)}
                            placeholder={bgAssetType === 'video' ? 'https://… 영상 URL(mp4)' : 'https://… 이미지 URL'}
                            style={{ flex: 1, background: 'var(--bg-input)', border: '1px solid var(--border)', borderRadius: 8, padding: '8px 12px', color: 'var(--text)', fontSize: 13 }}
                          />
                          <button onClick={handleBgUrlApply} disabled={bgBusy} className={s.previewBtn}>적용</button>
                        </div>
                      )}
                      {bgAssetType === 'video' && (
                        <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 8 }}>
                          영상 배경은 저장 시 서버가 로컬로 내려받아 둔다(ffmpeg 합성용) — 검색/업로드 직후 몇 초 걸릴 수 있음.
                          등장 애니메이션(페이드인) 없이 바로 보이는 상태로 합성된다.
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* 디자인 세부 설정(크기·위치·색상) */}
                <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 20, overflow: 'hidden' }}>
                  <button
                    onClick={() => setDesignOpen(v => !v)}
                    style={{
                      width: '100%', textAlign: 'left', padding: '10px 14px',
                      background: 'var(--bg-input)', border: 'none', color: 'var(--text)',
                      fontSize: 13, cursor: 'pointer', display: 'flex', justifyContent: 'space-between',
                    }}
                  >
                    <span>⚙️ 디자인 세부 설정(크기·위치·색상){designLoading ? ' — 불러오는 중…' : ''}</span>
                    <span>{designOpen ? '▲' : '▼'}</span>
                  </button>
                  {designOpen && (
                    <div style={{ padding: 14 }}>
                      {designError && <div className={s.resultError} style={{ marginBottom: 10 }}>❌ {designError}</div>}
                      {design && (
                        <>
                          <div style={{ fontSize: 12, color: 'var(--accent-light)', marginBottom: 6 }}>색상</div>
                          <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 14 }}>
                            {Object.entries(design.colors || {}).map(([key, val]) => (
                              <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-dim)' }}>
                                {GRAPHIC_COLOR_LABELS[key] || key}
                                <input
                                  type="color"
                                  value={/^#[0-9a-f]{6}$/i.test(val) ? val : '#000000'}
                                  onChange={e => updateDesign('colors', key, e.target.value)}
                                  style={{ width: 44, height: 28, padding: 0, border: '1px solid var(--border)', borderRadius: 4, background: 'none' }}
                                />
                              </label>
                            ))}
                          </div>

                          <div style={{ fontSize: 12, color: 'var(--accent-light)', marginBottom: 6 }}>크기 · 위치</div>
                          {Object.keys(design.layout || {}).length === 0 && (
                            <div style={{ fontSize: 12, color: 'var(--text-dim)', marginBottom: 14 }}>
                              이 템플릿("{selectedType}")엔 아직 크기·위치 조절 항목이 없습니다 — "텍스트 카드"
                              템플릿(대본 지정: <code>{scriptGtpl || 'text-card/yeori'}</code>)에만 있습니다.
                            </div>
                          )}
                          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 14 }}>
                            {Object.entries(design.layout || {}).map(([key, val]) => (
                              <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: 'var(--text-dim)' }}>
                                {GRAPHIC_LAYOUT_LABELS[key] || key}
                                <input
                                  type="number"
                                  value={val}
                                  onChange={e => updateDesign('layout', key, Number(e.target.value))}
                                  style={{
                                    background: 'var(--bg-input)', border: '1px solid var(--border)',
                                    borderRadius: 6, padding: '6px 8px', color: 'var(--text)', fontSize: 13,
                                  }}
                                />
                              </label>
                            ))}
                          </div>

                          <div style={{ display: 'flex', gap: 8, marginBottom: 14, flexWrap: 'wrap' }}>
                            <button onClick={handlePreview} disabled={previewLoading} className={s.previewBtn}>
                              {previewLoading ? '렌더링 중…' : '👁 미리보기'}
                            </button>
                            <button onClick={handleSaveDesign} disabled={designSaving} className={s.previewBtn}>
                              {designSaving ? '저장 중…' : '💾 이 스타일에 저장'}
                            </button>
                            <button onClick={handleResetDesign} disabled={designSaving} className={s.previewBtn}>
                              ↺ 기본값으로
                            </button>
                          </div>

                          {previewHtml && (
                            <div style={{
                              width: '100%', maxWidth: 260, aspectRatio: '9/16',
                              overflow: 'hidden', borderRadius: 10, border: '1px solid var(--border)',
                              background: '#000',
                            }}>
                              <iframe
                                title="graphic-preview"
                                srcDoc={previewHtml}
                                style={{ width: 1080, height: 1920, border: 'none', transform: 'scale(0.2407)', transformOrigin: 'top left' }}
                              />
                            </div>
                          )}
                          <div style={{ fontSize: 11, color: 'var(--text-dim)', marginTop: 8 }}>
                            "저장"은 이 템플릿·스타일 조합({selectedType}/{selectedStyle})에 적용되고, 대본의
                            <code> GTPL: {selectedType}/{selectedStyle}</code>를 쓰는 다른 컷에도 똑같이 반영됩니다.
                          </div>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </>
            )}
            </>}

            {/* 버튼 */}
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button
                onClick={() => setOpen(false)}
                className={s.previewBtn}
              >접기</button>
              <button
                onClick={handleGenerate}
                disabled={generating || (!aiMode && (!selectedType || !selectedStyle))}
                className={s.captureBtn}
              >
                {generating ? (aiMode ? 'Claude 생성 중… (~20초)' : '생성 중...') : '✨ 생성 + 영상 변환'}
              </button>
            </div>
        </div>
      )}
    </>
  )
}

// ── ScreenRecorderPanel — 컷·에피소드와 무관한 범용 화면 녹화 ──────────────────
// screenRecorder.js(ffmpeg gdigrab)는 이미 화면 아무거나 지정 경로로 녹화하는 범용
// 엔진이고, /api/recording/start도 outputPath만 넘기면 CapCut/BROLL 같은 특수 모드
// 없이 그대로 동작한다(1819행 `else if (outputPath)` 분기) — 새 백엔드 로직 없이
// 이 패널만 얹은 이유. "필요한 창을 미리 띄워두고 시작" 방식이라 CapCut 녹화 패널과
// 사용법이 같다. 기본 저장 위치는 downloads/seoyeori/YU/sources/(임시 소스 폴더).
function ScreenRecorderPanel() {
  const [filename, setFilename] = useState('')
  const [recording, setRecording] = useState(false)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')

  const defaultName = () => `rec_${new Date().toISOString().replace(/[:.]/g, '-')}.mp4`

  const start = async () => {
    setBusy(true); setError(''); setResult(null)
    const raw = (filename.trim() || defaultName()).replace(/[^\w.\-가-힣]/g, '_')
    const name = raw.toLowerCase().endsWith('.mp4') ? raw : `${raw}.mp4`
    const outputPath = `downloads/seoyeori/YU/sources/${name}`
    try {
      const res = await fetch(`${YEORI_SERVER}/api/recording/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ outputPath })
      })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '녹화 시작 실패')
      setRecording(true)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const stop = async () => {
    setBusy(true); setError('')
    try {
      const res = await fetch(`${YEORI_SERVER}/api/recording/stop`, { method: 'POST' })
      const data = await res.json()
      if (!res.ok || data.error) throw new Error(data.error || '녹화 종료 실패')
      setResult(data)
      setRecording(false)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className={s.card}>
      <div className={s.cardTitle}>🎥 화면 녹화</div>
      <div className={s.emptyHint} style={{ marginBottom: 10 }}>
        전체화면을 그대로 녹화합니다 — 녹화할 창(유튜브 탭 등)을 미리 띄워두고 시작하세요.
        컷·에피소드와 무관하게 <code>downloads/seoyeori/YU/sources/</code>에 저장됩니다.
      </div>
      <div className={s.styleRow}>
        <input
          type="text" placeholder={defaultName()}
          value={filename} disabled={recording}
          onChange={e => setFilename(e.target.value)}
          className={s.durationInput} style={{ flex: 2, minWidth: 200 }}
        />
        {!recording ? (
          <button className={s.captureBtn} disabled={busy} onClick={start}>
            {busy ? '⏳' : '🔴 녹화 시작'}
          </button>
        ) : (
          <button className={s.stopBtn} disabled={busy} onClick={stop}>
            {busy ? '⏳' : '⏹ 녹화 종료'}
          </button>
        )}
      </div>
      {error && <div className={s.resultError} style={{ marginTop: 8 }}>❌ {error}</div>}
      {result && !error && (
        <div className={s.resultOk} style={{ marginTop: 8 }}>
          ✅ 저장됨 — {result.outputPath || result.rawPath || '(경로 확인 필요)'}
          {result.sizeBytes ? ` · ${(result.sizeBytes / 1024 / 1024).toFixed(1)}MB` : ''}
        </div>
      )}
    </div>
  )
}
