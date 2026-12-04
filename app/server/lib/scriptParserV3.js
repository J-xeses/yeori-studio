// src/tabs/ScriptGenTab.jsx의 v3 표준 포맷 파서를 서버(proxy.js MCP 엔드포인트)에서도
// 쓸 수 있도록 그대로 이식한 순수 함수 버전. 클라이언트 파서와 동작이 어긋나지 않도록
// 정규식/필드명을 절대 임의로 바꾸지 말 것 — 수정 시 ScriptGenTab.jsx도 함께 갱신해야 함.

const MASTER_CLOSEUP_SHOTS = new Set(['SH_ECU', 'SH_CU', 'SH_MCU'])
const V3_SEP_LINE_RE = /^[━=]{6,}$/
const V3_CUT_HEADER_RE = /^\[CUT\s+(\d+)\]\s*(.*)$/
// HTML/SRC/BQ/URL/CLIP/MOTION 는 메이킹 탭 자동실행용 컷별 소스 지정 필드(2026-09-08 추가)
// GTPL 은 GRAPHIC/CAPCUT 컷의 HTML 자동 생성 지시(서브라인 3-1, 2026-09-09 추가):
//   GTPL: text-card/minimal  |  GTPL: cards-3col/yeori  |  GTPL: ai  |  GTPL: ai:relation/yeori
// SEG: 발화 컷 세그먼트 조합("8+8+10", Veo 고정 생성단위) — app/docs/vp-dialogue-seg-spec.md §2-1
// SEGT: 세그별 발화 구간("2-8,0-3") — 2026-09-12 추가, src/lib/vpDialogue.js 의 동일 함수와 함께 유지
// SEGP: 세그별 영문 비주얼 프롬프트("p1 ||| p2", 줄바꿈은 ⏎) — 2026-09-12 추가, src/tabs/ScriptGenTab.jsx 와 함께 유지
// CPP: 세그별 화면 자막("자막1 ||| 자막2", 줄바꿈은 ⏎) — 2026-09-15 추가, 필드게이트 세그 분할 탭에서
// 세그(=클립) 슬롯마다 다른 자막을 지정할 때 씀. src/tabs/ScriptGenTab.jsx 와 함께 유지.
// AU: Veo 클립 프롬프트에 그대로(verbatim) 들어갈 영문 오디오 지시 — 2026-09-28 추가(IG_R06 컷2
// 실측: 대사 없는 컷은 오디오 지시가 Veo에 전혀 안 전달됨). 없으면 clipPrompt.js가 masterCode.audio
// (오디오: 블록)에서 결정적으로 유도한다. 컷 전체 1개 문자열, 또는 SEGP처럼 "|||"로 클립별 분할
// 가능. src/tabs/ScriptGenTab.jsx 와 함께 유지.
// BEAT: 서사 비트 태그(훅/긴장/반전/안정/고조/결말/시그) — 2026-10-10 추가, 스토리 전개연출
// 설계 체크 기능. src/tabs/ScriptGenTab.jsx 와 함께 유지.
// EN/JP: 자막 영어/일본어 번역(DL/NR과 같은 화면에 동시 병기) — 2026-11-23 추가.
// src/tabs/ScriptGenTab.jsx 와 반드시 함께 유지.
// SCENE_A/SCENE_B: 체인지(트랜지션) 조합 생성기의 "전/후" 장면 묘사를 대본에 직접 저장 —
// 2026-12-01 성준님 지시("Scene A, Scene B 입력은 대본에서 직접 연결이 되어야 한다") 반영.
// 한 줄에 "key=value | key=value" 형식(" | "로 구분, parseSceneKV 참고). SCENE_A는 changeEffects.js
// buildRevealCut()의 sceneA(poseKo/poseEn/envEn/lightingEn)와, SCENE_B는 sceneB(outfit/env/
// lighting/outfitEn/envEn/lightingEn)+CA_BANK 룩 등록용 lookSpace/lookSeason(LK_ 코드 체계,
// [[project_ca_bank_academy]])와 동일한 키를 쓴다. src/tabs/ScriptGenTab.jsx 와 반드시 함께 유지.
const V3_MAIN_FIELD_RE = /^(SC|SP|PL|CH|DL|NR|EN|JP|CP|CPP|CT|SH|CA|MD|AC|LOOK_ID|DU|SEG|SEGT|SEGP|AU|BEAT|HTML|SRC|BQ|URL|CLIP|MOTION|GTPL|SCENE_A|SCENE_B):\s?(.*)$/

// "key=value | key=value" → { key: value, ... }. 값이 하나도 없으면 null.
// src/tabs/ScriptGenTab.jsx의 동일 함수(및 역변환 formatSceneKV)와 반드시 함께 유지.
export function parseSceneKV(raw) {
  if (!raw) return null
  const out = {}
  for (const part of String(raw).split(/\s\|\s/)) {
    const i = part.indexOf('=')
    if (i < 0) continue
    const k = part.slice(0, i).trim()
    const v = part.slice(i + 1).trim()
    if (k && v) out[k] = v
  }
  return Object.keys(out).length ? out : null
}

// 자유 텍스트(한글/영문/오탈자 섞여도)를 7종 표준 비트로 정규화. 매칭 안 되면 ''(미태깅).
const BEAT_CANON = ['훅', '긴장', '반전', '안정', '고조', '결말', '시그']
const BEAT_ALIASES = {
  훅: /훅|hook/i, 긴장: /긴장|tension/i, 반전: /반전|twist/i, 안정: /안정|calm|stable/i,
  고조: /고조|climax|build/i, 결말: /결말|엔딩|ending/i, 시그: /시그|signature|시그니쳐|시그니처/i,
}
export function normalizeBeat(raw) {
  const t = String(raw || '').trim()
  if (!t) return ''
  for (const canon of BEAT_CANON) if (BEAT_ALIASES[canon].test(t)) return canon
  return ''
}

// 컷 배열의 비트 구성을 점검 — 훅·고조·결말은 필수, 시그는 권장. 중복 컷 번호도 같이 반환.
// { missing: [...필수인데 없는 비트], hasSignature: bool, byBeat: {훅:[1], ...}, covered: [...] }
export function checkBeatCoverage(cuts) {
  const REQUIRED = ['훅', '고조', '결말']
  const byBeat = {}
  for (const c of (cuts || [])) {
    const b = normalizeBeat(c.beat)
    if (!b) continue
    ;(byBeat[b] = byBeat[b] || []).push(c.no)
  }
  const covered = BEAT_CANON.filter((b) => byBeat[b]?.length)
  const missing = REQUIRED.filter((b) => !byBeat[b]?.length)
  return { byBeat, covered, missing, hasSignature: !!byBeat['시그']?.length }
}

// "8+8+10" → [8,10] 단위로만 구성된 배열(2개 이상). 형식이 안 맞거나 "auto"/빈값이면 null.
// src/tabs/ScriptGenTab.jsx 의 동일 함수와 반드시 함께 유지.
function parseSegCombo(raw) {
  const combo = String(raw || '').split('+').map(v => parseInt(v.trim(), 10)).filter(n => n === 8 || n === 10)
  return combo.length > 1 ? combo : null
}

// "2-8,0-3" → [[2,8],[0,3]] (세그 개수와 맞아야 유효). src/lib/vpDialogue.js 의 동일 함수와 함께 유지.
function parseSegTiming(raw, segCount) {
  if (!raw) return null
  const out = String(raw).split(',').map(s => s.trim()).map(p => {
    const m = p.match(/^(\d+)\s*-\s*(\d+)$/)
    if (!m) return null
    const a = parseInt(m[1], 10), b = parseInt(m[2], 10)
    return (Number.isFinite(a) && Number.isFinite(b) && b > a) ? [a, b] : null
  })
  if (segCount != null && out.length !== segCount) return null
  return out.some(x => x) ? out : null
}

// "p1 ||| p2"(줄바꿈은 ⏎로 치환됨) → 세그별 영문 비주얼 프롬프트 배열. src/tabs/ScriptGenTab.jsx 의
// 동일 함수와 반드시 함께 유지.
function parseSegPrompts(raw, segCount) {
  if (!raw) return null
  const parts = String(raw).split('|||').map(s => s.trim().replace(/⏎/g, '\n'))
  if (segCount != null && parts.length !== segCount) return null
  return parts.some(p => p) ? parts : null
}

// "CLIP: <url> [@ <mm:ss|초>] [+<초>]" → { url, seekSec, durationSec }
export function parseClipField(raw) {
  let rest = String(raw || '').trim()
  if (!rest) return null
  let durationSec = 0, seekSec = 0
  const dm = rest.match(/\s\+\s*(\d+(?:\.\d+)?)\s*$/)
  if (dm) { durationSec = Number(dm[1]); rest = rest.slice(0, dm.index).trim() }
  const sm = rest.match(/\s@\s*(\d{1,2}(?::\d{2}){1,2}|\d+(?:\.\d+)?)\s*$/)
  if (sm) {
    const t = sm[1]
    seekSec = t.includes(':')
      ? t.split(':').map(Number).reduce((a, n) => a * 60 + n, 0)
      : Number(t)
    rest = rest.slice(0, sm.index).trim()
  }
  const url = rest.trim()
  return /^https?:\/\//i.test(url) ? { url, seekSec, durationSec } : null
}
const V3_KR_FIELD_RE = /^([A-Z]+)\(([^)]*)\):\s*(.*)$/
const V3_AUDIO_SUBFIELD_RE = /^\s+(BGM|음성|효과음|앰비언스):\s*(.*)$/
const V3_AUDIO_KEY_MAP = { BGM: 'bgm', 음성: 'voice', 효과음: 'sfx', 앰비언스: 'ambience' }

export function isV3Format(raw) {
  return /KR\s*\(한글\s*컨펌본\)/.test(raw) && /^\s*SP:/m.test(raw) && /^\s*PL:/m.test(raw)
}

function parseCutHeaderMeta(headerRest) {
  const lipsync = /★\s*립싱크/.test(headerRest)
  let rest = headerRest.replace(/★\s*립싱크/g, '').trim()
  // 컷 타입 키워드는 구분자 앞([CUT N]  GRAPHIC — 훅 / 5초, v3.0 포맷) 또는
  // 뒤([CUT N] — GRAPHIC | 인트로 | 3s, v7 포맷) 어느 쪽에도 올 수 있다. 둘 다 지원한다.
  const CUT_TYPE_RE = /^(GRAPHIC|CAPCUT|BROLL|YEORI|PIP)\b/i
  const typeBefore = rest.match(CUT_TYPE_RE)
  const emDashIdx = rest.search(/[—–-]/)
  if (emDashIdx > -1) rest = rest.slice(emDashIdx + 1).trim()
  const typeAfter = rest.match(CUT_TYPE_RE)
  const typeM = typeBefore || typeAfter
  const headerType = typeM ? typeM[1].toUpperCase() : ''

  let cutTitle
  if (rest.includes('|')) {
    // v7/v8 헤더: "<타입|라벨> | <설명> | <길이>[ | <샷노트>]"
    // 타입 키워드·순수 길이(3s, 5초) 세그먼트는 버리고 남은 것 중 가장 긴 세그먼트를 제목으로.
    const isType = (s) => /^(GRAPHIC|CAPCUT|BROLL|YEORI|PIP)$/i.test(s)
    const isDur = (s) => /^\d+\s*(s|sec|초)$/i.test(s)
    const segs = rest.split('|').map((s) => s.trim()).filter((s) => s && !isType(s) && !isDur(s))
    cutTitle = segs.slice().sort((a, b) => b.length - a.length)[0] || rest.trim()
  } else {
    const slashIdx = rest.lastIndexOf('/')
    cutTitle = (slashIdx > -1 ? rest.slice(0, slashIdx) : rest).trim()
  }
  return { cutTitle, lipsync, headerType }
}

function splitV3Cuts(raw) {
  const lines = raw.split('\n')
  const cuts = []
  let cur = null
  let section = null

  const flush = () => { if (cur) cuts.push(cur) }

  for (const line of lines) {
    if (V3_SEP_LINE_RE.test(line.trim())) continue

    const headerM = line.match(V3_CUT_HEADER_RE)
    if (headerM) {
      flush()
      const { cutTitle, lipsync, headerType } = parseCutHeaderMeta(headerM[2] || '')
      cur = { no: parseInt(headerM[1], 10), cutTitle, lipsync, headerType, mainLines: [], krLines: [], ipLines: [], vpLines: [], ipvpLines: [] }
      section = 'main'
      continue
    }
    if (!cur) continue

    const trimmed = line.trim()
    // [CUT N] 이 아닌 대괄호 표제([제작 체크리스트] 등 에피소드 말미 블록)는 컷 본문 종료로 본다.
    // [캡션 …]은 CAPCUT 컷 imagePrompt 안의 관용 표기라 예외.
    // [0-3s] · [1.5-3.5s] · [Clip 1/2 …] 같은 VP 시간 구간 표기도 본문 — 이걸 끊으면 VP 가 통째로 빈값(IG_R04·R05 실측, 2026-09-25).
    if (/^\[/.test(trimmed) && !V3_CUT_HEADER_RE.test(trimmed) && !/^\[캡션/.test(trimmed) && !/^\[(\d|clip\b|seg\b)/i.test(trimmed)) { section = null; continue }
    // 섹션 헤더: "KR (한글 컨펌본)" / "IP (이미지 프롬프트)" / "VP (영상 프롬프트)" /
    // "IP / VP" (BROLL·GRAPHIC 컷은 IP·VP 를 한 섹션으로 합쳐 쓴다) 모두 인식
    if (/^KR\s*\(/.test(trimmed)) { section = 'kr'; continue }
    if (/^IP\s*\/\s*VP\b/.test(trimmed)) { section = 'ipvp'; continue }
    if (/^IP\s*\(/.test(trimmed)) { section = 'ip'; continue }
    if (/^VP\s*\(/.test(trimmed)) { section = 'vp'; continue }

    if (section === 'main') cur.mainLines.push(line)
    else if (section === 'kr') cur.krLines.push(line)
    else if (section === 'ip') cur.ipLines.push(line)
    else if (section === 'vp') cur.vpLines.push(line)
    else if (section === 'ipvp') cur.ipvpLines.push(line)
  }
  flush()
  return cuts
}

function parseV3MainBlock(mainLines) {
  const fields = {}
  const audio = { bgm: '', voice: '', sfx: '', ambience: '' }
  let inAudio = false
  for (const line of mainLines) {
    if (/^오디오:\s*$/.test(line.trim())) { inAudio = true; continue }
    if (inAudio) {
      const am = line.match(V3_AUDIO_SUBFIELD_RE)
      if (am) { audio[V3_AUDIO_KEY_MAP[am[1]]] = am[2].trim(); continue }
      if (line.trim() === '') continue
      inAudio = false
    }
    const fm = line.match(V3_MAIN_FIELD_RE)
    if (fm) fields[fm[1]] = fm[2].trim()
  }
  return { fields, audio }
}

function parseV3KrBlock(krLines) {
  const kr = {}
  for (const line of krLines) {
    const m = line.trim().match(V3_KR_FIELD_RE)
    if (m) kr[m[1]] = m[3].trim()
  }
  return kr
}

function joinTrimmedLines(lines) {
  let start = 0, end = lines.length
  while (start < end && lines[start].trim() === '') start++
  while (end > start && lines[end - 1].trim() === '') end--
  return lines.slice(start, end).join('\n')
}

function pipelineCodeToCutType(plCode) {
  const p = (plCode || '').toUpperCase()
  if (p.startsWith('BR_')) return 'BROLL'
  if (p.startsWith('GR_')) return 'GRAPHIC'
  if (p.startsWith('CC_')) return 'CAPCUT'
  if (p.startsWith('PIP_')) return 'PIP'
  return 'YEORI'
}

// IG_RL 등 인스타 콘텐츠는 PL이 항상 "IG_RL" 하나로 뭉뚱그려져 있어(BR_/GR_/CC_ 접두사가
// 아예 안 씀) PL만으로는 CapCut 직접제작 컷(텍스트 훅/DM 목업 등, 이미지 생성 자체가 불필요)을
// 구분할 수 없다 — 그 결과 studio_run_g2가 imagePrompt가 비어있지 않다는 이유만으로 이런 컷까지
// Flow 생성 대상에 넣어버리는 문제를 2026-08-15 실측(IG_RL_E02)으로 확인함. IP 섹션에 "이미지
// 생성 불필요"라고 명시된 경우는 PL 코드보다 이 마커를 우선해 CAPCUT으로 분류한다.
function inferCutType(plCode, ip, headerType, ctField) {
  const TYPES = ['GRAPHIC', 'CAPCUT', 'BROLL', 'YEORI', 'PIP']
  // 1순위: 컷 헤더에 타입 명시 ([CUT N] — GRAPHIC | …  또는  [CUT N]  GRAPHIC — …)
  if (TYPES.includes(headerType)) return headerType
  // 2순위: CT: 필드 명시 (v7 포맷은 컷마다 CT: 로 타입을 박아준다)
  const ct = String(ctField || '').trim().toUpperCase()
  if (TYPES.includes(ct)) return ct
  // 3순위: IP 섹션 마커 — "GRAPHIC 타입 — …" / "CAPCUT 타입 — …" / "이미지 생성 불필요"
  const ipM = String(ip || '').match(/\b(GRAPHIC|CAPCUT|BROLL)\s*타입\b/i)
  if (ipM) return ipM[1].toUpperCase()
  if (/이미지\s*생성\s*불필요/.test(ip || '')) return 'CAPCUT'
  // 4순위: PL 코드 접두사 (BR_/GR_/CC_/PIP_), 그 외 YEORI
  return pipelineCodeToCutType(plCode)
}

// PL이 인스타그램 콘텐츠 코드(IG_FD/IG_RL/IG_PT/IG_ST)면 어느 downloads/insta/{content}/
// 하위로 라우팅할지 반환. 이건 cutType(위 함수, G2~G5 실행여부를 좌우)과는 완전히 별개 축 —
// 저장 경로·생성 비율만 결정하고 G-단계 스킵 여부에는 관여하지 않는다.
export function pipelineCodeToInstaContent(plCode) {
  const map = { IG_FD: 'FD', IG_RL: 'RL', IG_PT: 'PT', IG_ST: 'ST' }
  return map[(plCode || '').toUpperCase()] || null
}

// ── 실내 거주공간 신발 자동 배제 "장치" (2026-09-15) ────────────────────
// src/tabs/ScriptGenTab.jsx와 동일하게 유지. 룰셋 문구만으로는 Claude가 매번 지키리라는
// 보장이 없어(실측: 룰셋에 지시 없던 시절 생성된 컷에 "white low-top sneakers"가 직접
// 명시됨) 대본 파싱 직후 결정적으로 검사·보정한다. 캐릭터 LOOK 프롬프트 자체는 다른 컷
// 일관성을 깨뜨릴 위험이 있어 건드리지 않음(사용자 판단, 2026-09-15).
const INDOOR_HOME_RE = /집|소파|거실|침실|침대|원룸|자취방|욕실|화장실|주방|부엌/
// 2026-11-17(성준님 실측, IG_R09): "집 앞 편의점"처럼 공공 판매시설이 "집"이라는 단어와 같은
// 장면 텍스트에 섞여 있으면 INDOOR_HOME_RE가 오매칭해서, 편의점 내부인데 서여리가 양말만
// 신고 들어온 것처럼 연출됐다. 편의점·마트 등 "누구나 신발 신고 드나드는 공공 실내 판매·
// 서비스 시설" 키워드가 있으면 "집" 매칭과 무관하게 이 가드 자체를 건너뛴다.
const PUBLIC_INDOOR_RE = /편의점|마트|슈퍼마켓|슈퍼|상점|매장|가게|백화점|쇼핑몰|식당|카페|병원|약국|은행|학교|학원|사무실|회사|지하철|버스|로비|엘리베이터/
const INTENTIONAL_SHOE_RE = /신발|하이힐|구두|부츠|슬리퍼|운동화|스니커즈|페르소나/
const SHOE_KEYWORD_EN_RE = /\b(sneakers?|shoes?|heels?|boots?|loafers?|sandals?|flats?|Converse|Chuck Taylor|stilettos?)\b/i
const BAREFOOT_ADDENDUM = 'Barefoot or socks only, no shoes worn (indoor home setting).'

// videoPrompt는 인물 묘사가 한 줄짜리 문단("Seo Yeori (right): ..., sneakers.")이라 줄 전체를
// 지우면 다른 의상 묘사까지 다 날아간다 — 줄 안에서 쉼표 단위 절(clause)만 걸러내고 나머지는
// 그대로 이어붙인다("(left, entering):" 같은 괄호 안 쉼표도 걸러지지 않은 절이라 자동으로 보존됨).
function stripShoeClausesFromLine(line) {
  const endsWithPeriod = /\.\s*$/.test(line)
  const core = line.replace(/\.\s*$/, '')
  const parts = core.split(/,\s*/).filter(part => !SHOE_KEYWORD_EN_RE.test(part))
  if (!parts.length || (parts.length === 1 && !parts[0].trim())) return ''
  return parts.join(', ') + (endsWithPeriod ? '.' : '')
}

function applyIndoorBarefootGuard(sceneKr, actionKr, ip, vp) {
  const koreanText = `${sceneKr || ''} ${actionKr || ''}`
  if (!INDOOR_HOME_RE.test(koreanText) || INTENTIONAL_SHOE_RE.test(koreanText) || PUBLIC_INDOOR_RE.test(koreanText)) return { ip, vp }
  const finish = (text) => {
    if (!text) return text
    // 멱등성 가드 — BAREFOOT_ADDENDUM 자체에 "shoes"가 들어있어서, 이미 적용된 텍스트를
    // 다시 검사하면 그 문구가 신발 키워드로 오탐돼 절이 제거되고 addendum이 중복 추가되는
    // 버그가 있었음(2026-09-15 실측: "Barefoot or socks only. Barefoot or socks only,
    // no shoes worn..." 처럼 중복됨). 이미 붙어있으면 그대로 반환.
    if (text.includes(BAREFOOT_ADDENDUM)) return text
    const stripped = text.split('\n').map(stripShoeClausesFromLine).join('\n').replace(/\n{3,}/g, '\n\n').trim()
    if (SHOE_KEYWORD_EN_RE.test(stripped)) return text // 못 지운 잔여 표현 있으면 과잉수정 방지로 원본 유지
    const sep = /[.!?]$/.test(stripped) ? ' ' : ', '
    return `${stripped}${sep}${BAREFOOT_ADDENDUM}`
  }
  return { ip: finish(ip), vp: finish(vp) }
}

// ── 실내 사적 공간 "배경 인물 허용" 문구 자동 무력화 (2026-09-15) ──────────────
// src/tabs/ScriptGenTab.jsx와 동일하게 유지. 룰셋의 "배경 인물은 허용하되 개입만 금지"
// boilerplate는 카페·거리 같은 공용 공간용인데 모든 컷에 무차별로 붙어, 서여리 집 소파 같은
// "지정된 인물만 있어야 하는 사적 공간"에도 그대로 붙어 모델이 불필요한 배경 인물을 만들어냄
// (사용자 실측 지적, 2026-09-15). CH 필드가 지정 캐릭터만으로 구성되고 BG/CROWD/EXTRA 같은
// 엑스트라 마커가 없는 컷이면 "배경 인물 허용" 문구를 "지정 인물만, 빈 배경" 문구로 바꿔친다.
const EXTRAS_MARKER_RE = /\bBG\b|CROWD|EXTRA|PASSERBY|행인|엑스트라|군중/i
// 뒤쪽 \s* 를 그룹으로 따로 잡아둔다 — 세그먼트 문단 사이 빈 줄("\n\n")까지 통째로 삼켜서
// 치환문구+공백 하나로 뭉개버리면 문단 구분이 사라지는 버그가 있었음(2026-09-15 실측: CUT2
// videoPrompt의 세그1/세그2 경계 빈 줄이 사라짐). 원래 있던 공백/줄바꿈 그대로 보존한다.
const BG_PEOPLE_CLAUSE_RE = /background (?:people|figures) must not (?:interact|interfere)[^,.\n]*[,.]?(\s*)/i
const NO_BG_PEOPLE_REPLACEMENT = 'No other people in background — only the named characters in frame, plain empty background.'

function applyPrivateCastGuard(sceneKr, chField, ip, vp) {
  if (!INDOOR_HOME_RE.test(sceneKr || '') || EXTRAS_MARKER_RE.test(chField || '')) return { ip, vp }
  const finish = (text) => {
    if (!text || text.includes(NO_BG_PEOPLE_REPLACEMENT)) return text // 멱등성
    if (!BG_PEOPLE_CLAUSE_RE.test(text)) return text
    return text.replace(BG_PEOPLE_CLAUSE_RE, (_m, trailingWs) => `${NO_BG_PEOPLE_REPLACEMENT}${trailingWs || ' '}`)
  }
  return { ip: finish(ip), vp: finish(vp) }
}

// ── "이전 컷과 같은 복장" 텍스트만 있고 실제 복장 재지정 절이 빠진 경우 자동 보강 (2026-12-04) ──
// src/tabs/ScriptGenTab.jsx와 동일하게 유지. 성준님 실측(IG_R14 CUT4): IP가 "same outfits as
// the previous cut"라고만 쓰고 CUT2/CUT3처럼 캐릭터별 복장을 괄호로 다시 명시하는 절이 없으면,
// 이미지 생성 쪽은 얼굴 레퍼런스만 들고 있어 실제 의상을 알 길이 없어 매번 다른 옷을 지어냈다
// (finishReason은 매번 정상 STOP이라 레퍼런스/파이프라인 버그가 아니라 대본 쪽 누락이었음).
// 직전에 같은 CH(캐릭터 조합)로 복장을 구체적으로 명시한 컷의 문구를 그대로 이어붙인다.
const OUTFIT_CONTINUITY_RE = /same\s+outfits?\s+as\s+the\s+previous\s+cut/i
const OUTFIT_DESCRIPTOR_TEST_RE = /The woman on the (?:left|right) \([^)]*\)/i
const OUTFIT_DESCRIPTOR_MATCH_RE = /The woman on the (?:left|right) \([^)]*\)/gi
// 괄호 안 물리묘사+의상만 뽑는다(그 뒤 ": <이 컷만의 동작>" 절은 재사용하면 새 장면의 행동
// 묘사와 모순되므로 일부러 버린다).
function extractOutfitDescriptors(ip) {
  if (!ip) return null
  const matches = ip.match(OUTFIT_DESCRIPTOR_MATCH_RE)
  if (!matches || matches.length < 2) return null // 양쪽 다 있어야 완전한 세트로 간주
  return matches.map(m => `${m}.`).join('\n')
}
function applyOutfitContinuityGuard(ip, lastOutfitDescriptors) {
  if (!ip || !OUTFIT_CONTINUITY_RE.test(ip)) return ip
  if (OUTFIT_DESCRIPTOR_TEST_RE.test(ip)) return ip // 이미 이 컷 자체에 구체적으로 재명시돼 있음
  if (!lastOutfitDescriptors) return ip // 빌려올 선례가 없으면 과잉수정 방지로 원본 유지
  if (!/\nphotorealistic/i.test(ip)) return ip // 삽입 지점(photorealistic 줄) 못 찾으면 원본 유지
  return ip.replace(/\nphotorealistic/i, `\n${lastOutfitDescriptors}\n\nphotorealistic`)
}

// ── 나레이션 컷 "무발화" 지시 강화 (2026-09-29 SF_E11 컷3·6 실측 확정 표준) ───────────
// 대사(DL) 없이 나레이션(NR)만 있는 컷의 VP 끝에 반드시 아래 표준 문구를 붙인다 — 이게
// 없으면 Veo가 감정 표현 구간(체념·한숨 등)에서 스스로 입모양/중얼거림을 만들어내는 사고가
// 있었음(2026-09-29 SF_E11). "No dialogue — narration added in post" 류의 약한 변형
// 문구만으로는 부족하다는 게 2026-10-12 IG_R08 실측(성준님 영상 생성 테스트)으로 재확인됨 —
// 과거 에피소드들의 기존 텍스트는 건드리지 않고(이미 완성된 영상의 기록일 뿐), 앞으로
// 신규/재구성 대본에만 이 가드로 표준을 강제한다(성준님 2026-10-13 확정).
const SILENT_FILM_ADDENDUM = 'NO dialogue. NO speaking. NO lip movement. MOUTH STAYS CLOSED. SILENT FILM.'
// 2026-11-18(IG_R10 실측): ⑬-4(V.O. 영상 내장 생성, v1.4.7 2026-11-15)로 쓴 VP는 "Add an
// off-screen voice-over narration (V.O. ...)"로 Flow가 음성을 직접 생성하게 지시하는데, 이
// 가드가 그 뒤에 "SILENT FILM"(음성 자체를 내지 말라는 뜻)을 또 붙이면 같은 VP 안에서 서로
// 모순되는 지시가 된다. VP가 이미 voice-over/V.O. 생성을 명시했으면 이 가드를 건너뛴다 —
// 그 외(기존 "포스트 TTS로 별도 삽입" 방식) 컷은 그대로 SILENT FILM 강제 유지.
// "off-screen"도 포함 — CUT3류(지아 전화 목소리처럼 화면엔 안 나오고 목소리만 출연하는 조연)
// 대사 VP는 "voice-over"/"V.O."란 단어 없이 "a close friend's voice (off-screen, ...) says in
// Korean"처럼 쓰기 때문(2026-11-18, IG_R09 CUT3로 재확인).
const VOICEOVER_VP_RE = /voice-over|\bV\.O\.\b|off-screen/i
function applyNarrationSilentGuard(dl, nr, vp) {
  if (dl || !nr || !vp) return vp
  if (vp.includes(SILENT_FILM_ADDENDUM)) return vp // 멱등성
  if (VOICEOVER_VP_RE.test(vp)) return vp // ⑬-4 V.O. 내장 생성 컷은 SILENT FILM과 모순 — 건너뜀
  const trimmed = vp.trim()
  const sep = /[.!?]$/.test(trimmed) ? ' ' : '. '
  return `${trimmed}${sep}${SILENT_FILM_ADDENDUM}`
}

export function parseCutsV3(raw) {
  const rawCuts = splitV3Cuts(raw)
  if (!rawCuts.length) return []

  // CH(캐릭터 조합)별로 "마지막으로 복장을 구체적으로 명시한 컷"의 문구를 기억해둔다 —
  // applyOutfitContinuityGuard가 다음 컷에 빌려줄 선례. src/tabs/ScriptGenTab.jsx와 동일.
  const outfitDescriptorsByCh = {}

  return rawCuts.map(rc => {
    const { fields, audio } = parseV3MainBlock(rc.mainLines)
    const kr = parseV3KrBlock(rc.krLines)
    // BROLL·GRAPHIC 컷은 "IP / VP" 한 섹션에 소스 안내를 적는다 — 별도 IP/VP 가 비면 이걸 쓴다.
    const ipvp = joinTrimmedLines(rc.ipvpLines || [])
    const ip = joinTrimmedLines(rc.ipLines) || ipvp
    const vp = joinTrimmedLines(rc.vpLines) || ipvp

    // ── 메이킹 탭 자동실행용 컷별 소스 지정 ──
    // 명시 필드(HTML:/SRC:/BQ:/URL:/MOTION:) 우선, 없으면 IP/VP 자유텍스트의 관용 표기에서 유추
    //   HTML: <파일>.html          GRAPHIC/CAPCUT — 이 컷 전용 HTML 목업
    //   SRC:  <경로>.mp4|...        BROLL — 로컬 소스 파일 → source-to-cut 규격화
    //   BQ:   <영문 검색어>          BROLL — Pexels 검색어 직접 지정(AI/SC 안 씀)
    //   URL:  <영상 페이지 URL>      BROLL — 헤드리스 URL 캡처
    //   MOTION: zoom-in|fade|...    캡처/이미지 소스에 얹을 모션
    const _ipvpText = `${ip}\n${vp}\n${ipvp}`
    const htmlFile = String(fields.HTML || '').trim()
      || (_ipvpText.match(/(?:파일|file)\s*[:：]\s*(\S+\.html?)/i)?.[1] || '')
    const sourcePath = String(fields.SRC || '').trim()
      || (_ipvpText.match(/저장\s*경로\s*[:：]\s*(\S.*?\.(?:mp4|mov|mkv|webm|m4v|png|jpg|jpeg))/i)?.[1]?.trim() || '')
    const brollQuery = String(fields.BQ || '').trim()
    const brollUrl = String(fields.URL || '').trim()
    const cutMotion = String(fields.MOTION || '').trim()
    const graphicTemplate = String(fields.GTPL || '').trim()   // 서브라인 3-1: HTML 자동 생성 지시
    // CLIP: <영상 페이지 URL> [@ 시크] [+ 길이] — 웹 영상의 한 구간을 화면녹화(screen-scenario)로.
    // ⚠️ 저작권: 리뷰·비평·해설 목적의 짧은 인용(공정이용) 전제. 사용 책임은 대본 작성자.
    const clip = parseClipField(fields.CLIP)

    const shCode = fields.SH || ''
    const firstSh = shCode.split(/[→>]/)[0].trim()
    const dl = fields.DL && fields.DL !== '없음' ? fields.DL : ''
    const nr = fields.NR && fields.NR !== '없음' ? fields.NR : ''
    // EN/JP: DL(대사) 또는 NR(나레이션)의 번역 — 화면 자막 병기용, CP(손글씨 오버레이)와 별개.
    const subtitleEn = fields.EN && fields.EN !== '없음' ? fields.EN.trim() : ''
    const subtitleJa = fields.JP && fields.JP !== '없음' ? fields.JP.trim() : ''
    // CP(자막): 컷 대본 단계에서 정의하는 손글씨 오버레이 텍스트(순수 텍스트).
    // "없음"/"(작성 필요)" 플레이스홀더는 빈 값으로. 메이킹 탭이 이 값이 있는 컷에만
    // 손글씨 오버레이 섹션을 노출하고, 위치/말풍선/타이밍 등 시각 상세를 형성한다.
    const cp = fields.CP && !['없음', '(작성 필요)'].includes(fields.CP.trim()) ? fields.CP.trim() : ''
    const cutType = inferCutType(fields.PL, ip, rc.headerType, fields.CT)
    // src/tabs/ScriptGenTab.jsx와 동일 유지 — SC(장면)만 보면 ECU/MCU 컷(SC="서여리 ECU...")이
    // 실내 공간 키워드를 놓친다. kr.SP(공간 확인 필드)까지 합쳐서 검사(2026-09-17, CUT7/9 실측).
    const spaceDetectionText = `${fields.SC || ''} ${kr.SP || ''}`
    const barefootGuarded = applyIndoorBarefootGuard(spaceDetectionText, kr.AC, ip, vp)
    const castGuarded = applyPrivateCastGuard(spaceDetectionText, fields.CH, barefootGuarded.ip, barefootGuarded.vp)
    const chKey = (fields.CH || '').trim()
    const outfitGuardedIp = applyOutfitContinuityGuard(castGuarded.ip, outfitDescriptorsByCh[chKey])
    const freshOutfitDescriptors = extractOutfitDescriptors(outfitGuardedIp)
    if (freshOutfitDescriptors) outfitDescriptorsByCh[chKey] = freshOutfitDescriptors
    const silentGuardedVp = applyNarrationSilentGuard(dl, nr, castGuarded.vp)
    // 2026-11-18(IG_R10 실측): voiceSource를 사람이 따로 표시해두는 값으로 두면, 대본을
    // 다시 파싱할 때마다(이 함수가 매번 cuts를 새로 만듦) 날아간다 — VP 문구 자체가 이미
    // "off-screen voice-over narration (V.O. ...)"를 명시하는지로 매번 다시 판정해서, 재파싱
    // 되어도 절대 틀어지지 않게 한다(사람이 따로 안 챙겨도 됨).
    const voiceSource = VOICEOVER_VP_RE.test(silentGuardedVp) ? 'video' : undefined

    return {
      id: `cut-${rc.no}`,
      no: rc.no,
      cutTitle: rc.cutTitle || '',
      lipsync: rc.lipsync || /★/.test(audio.voice || ''),
      scene: fields.SC || '',
      action: kr.AC || '',
      character: '서여리',
      dialogue: dl,
      subtitle: cp,
      narration: nr,
      subtitleEn,
      subtitleJa,
      imagePrompt: outfitGuardedIp,
      videoPrompt: silentGuardedVp,
      ...(voiceSource ? { voiceSource } : {}),
      duration: parseInt(fields.DU, 10) || 8,
      shotType: MASTER_CLOSEUP_SHOTS.has(firstSh) ? 'CLOSEUP' : 'FULLBODY',
      cutType,
      cutMark: 'NORMAL',
      // BEAT: 서사 비트 태그(훅/긴장/반전/안정/고조/결말/시그) — 2026-10-10, 스토리 전개연출
      // 설계 체크 기능. 선택 필드라 없으면 빈 문자열(미태깅 컷으로 취급).
      beat: normalizeBeat(fields.BEAT),
      ...(parseSegCombo(fields.SEG) ? { segments: parseSegCombo(fields.SEG) } : {}),
      ...(fields.SEGT && parseSegTiming(fields.SEGT, (parseSegCombo(fields.SEG) || []).length) ? { segTiming: parseSegTiming(fields.SEGT, (parseSegCombo(fields.SEG) || []).length) } : {}),
      ...(fields.SEGP && parseSegPrompts(fields.SEGP, (parseSegCombo(fields.SEG) || []).length) ? { segPrompts: parseSegPrompts(fields.SEGP, (parseSegCombo(fields.SEG) || []).length) } : {}),
      ...(fields.CPP && parseSegPrompts(fields.CPP, (parseSegCombo(fields.SEG) || []).length) ? { subtitleSegments: parseSegPrompts(fields.CPP, (parseSegCombo(fields.SEG) || []).length) } : {}),
      // AU: clipPrompt.js buildAudioParagraph()가 verbatim으로 쓴다. audioPrompts는 "|||" 클립별
      // 분할이 세그 개수와 맞을 때만, audioNote는 원문 그대로(컷 전체 공통 폴백).
      ...(fields.AU && parseSegPrompts(fields.AU, (parseSegCombo(fields.SEG) || []).length) ? { audioPrompts: parseSegPrompts(fields.AU, (parseSegCombo(fields.SEG) || []).length) } : {}),
      ...(fields.AU ? { audioNote: fields.AU } : {}),
      // PIP_VD(codebook PL) 컷 전용 필드 — YEORI 컷 위에 합성할 BROLL 컷 번호/레이아웃/크기.
      // pipTarget은 ScriptGenTab.jsx의 기존 PIP 메커니즘(수동 입력 필드, proxy.js가 이미
      // c.pipTarget을 읽어 pip_target으로 씀)과 이름을 맞춘 것 — 대본 텍스트만으로는 알 수
      // 없어(사람이 지정) 빈 문자열로 시작, 나머지는 codebook 기본값(bottom_right / 0.35).
      ...(cutType === 'PIP' ? { pipTarget: '', pipLayout: 'bottom_right', pipScale: 0.35 } : {}),
      // 메이킹 탭 자동실행이 읽는 컷별 소스 필드 — 값이 있을 때만 실음
      ...(htmlFile ? { htmlFile } : {}),
      ...(sourcePath ? { sourcePath } : {}),
      ...(brollQuery ? { brollQuery } : {}),
      ...(brollUrl ? { brollUrl } : {}),
      ...(cutMotion ? { motion: cutMotion } : {}),
      ...(graphicTemplate ? { graphicTemplate } : {}),
      ...(clip ? { clipUrl: clip.url, clipSeek: clip.seekSec, clipDuration: clip.durationSec } : {}),
      // SCENE_A/SCENE_B: 체인지 생성기(RetentionHookTab.jsx ChangeComboPanel)가 이 컷을 "대상
      // 컷"으로 고르면 여기서 바로 불러와 쓴다 — 2026-12-01, 사람이 매번 Scene A/B를 다시 타이핑
      // 하지 않게 하기 위함. 값이 있을 때만 실음.
      ...(parseSceneKV(fields.SCENE_A) ? { sceneA: parseSceneKV(fields.SCENE_A) } : {}),
      ...(parseSceneKV(fields.SCENE_B) ? { sceneB: parseSceneKV(fields.SCENE_B) } : {}),
      masterCode: {
        sp: fields.SP || '', pl: fields.PL || '', ch: fields.CH || '',
        sh: shCode, ca: fields.CA || '', md: fields.MD || '', ac: fields.AC || '',
        lookId: fields.LOOK_ID || '', du: parseInt(fields.DU, 10) || 8,
        audio,
        kr: { sp: kr.SP || '', ch: kr.CH || '', sh: kr.SH || '', ca: kr.CA || '', ac: kr.AC || '', md: kr.MD || '' },
      },
    }
  })
}

export function parseV3GlobalHeader(raw) {
  const mcMatch = raw.match(/마스터\s*코드\s*\n([^\n=][^\n]*)/)
  const masterCode = mcMatch ? mcMatch[1].trim() : ''
  const headerMatch = raw.match(/EP\.HEADER\s*\n={10,}\s*\n([\s\S]*?)\n={10,}/)
  const epHeaderRaw = headerMatch ? headerMatch[1].trim() : ''
  return { masterCode, epHeaderRaw }
}
