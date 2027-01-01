// ── 클립별 영상 프롬프트 (세그/다중 클립 컷) ─────────────────────────────
// 2026-09-25 (성준님: "프롬프트가 생성 도구에 정확하게 들어갈 수 있게 잘 분리"). 롱폼 LF_T01 점검에서 세그 컷 11개 중
// 10개가 [Clip k/N] 표기가 없어, 제출 코드가 VP 전체(모든 클립의 동작·대사)를 클립마다 통째로 넣고 있었다.
// 원칙: ① 이 클립에서 "보일 것"만 ② 이 클립에서 "말할 것"만(DL 의 || 조각) ③ 2번째 클립부터 이어짐 명시
//       ④ 화면 서술을 못 찾으면 VP 전체를 넣지 않고 멈춘다(fail-closed).
import fs from 'node:fs'
import { splitSpeakerSegments } from './ttsText.js'
import * as mp from './mediaPaths.js'
import { computeCaptionTimeline } from '../../src/lib/vpDialogue.js'

// 목소리 고정 문구(characters.json voicePrompt) — Flow 는 목소리 ID 입력이 없어, 말하는 인물마다 같은 묘사를 매번 넣어
// 컷 사이 흔들림을 줄인다(보장은 아님 — 9/25 실측 공식 목소리 대비 0.48~0.74). 화자: 대사 표기 > 서술 속 이름 > 컷 CH > 주인공
export function speakerIdsFor(cut, speakers) {
  let chars = {}
  try { chars = JSON.parse(fs.readFileSync(mp.charactersJsonPath(), 'utf-8')) } catch { return [] }
  const EN = { 'Seo Yeori': 'yeori', 'Han Jia': 'jia', Jiyu: 'jiyu' }
  const find = (name) => {
    if (!name) return null
    if (EN[name] && chars[EN[name]]) return EN[name]
    const hit = Object.entries(chars).find(([id, c]) => c && typeof c === 'object' && (id === name || c.name === name || (c.aliases || []).map(a => String(a).toUpperCase()).includes(String(name).toUpperCase())))
    return hit ? hit[0] : null
  }
  let ids = speakers.map(find).filter(Boolean)
  if (!ids.length) {
    const tokens = String(cut.masterCode?.ch || cut.ch || '').split(/[+,/·]|\s{2,}/).map(t => t.trim()).filter(Boolean)
    const first = tokens.map(find).find(Boolean)
    ids = first ? [first] : Object.entries(chars).filter(([, c]) => c?.primary).map(([id]) => id).slice(0, 1)
  }
  return [...new Set(ids)]
}
function voiceAnchors(cut, speakers) {
  let chars = {}
  try { chars = JSON.parse(fs.readFileSync(mp.charactersJsonPath(), 'utf-8')) } catch { return [] }
  const out = speakerIdsFor(cut, speakers).map(id => chars[id]?.voicePrompt).filter(Boolean)
  // 생성 프롬프트에 캐릭터 이름을 넣지 않는다 — 한 명만 말하는 컷은 이름 대신 "화면 속 여성"으로 적는다(2027-01-01)
  return out.length === 1 ? [out[0].replace(/^(Seo Yeori|Han Jia|Jiyu)('s)? voice:/i, "The on-screen woman's voice:")] : out
}

const CHAR_EN = { 서여리: 'Seo Yeori', 여리: 'Seo Yeori', 한지아: 'Han Jia', 지아: 'Han Jia', 지유: 'Jiyu' }
const norm = (t) => String(t || '').replace(/[^가-힣a-zA-Z0-9]/g, '')

// ── 두 사람 프레임 — 좌/우 위치·외형 태그 (2026-09-28, IG_R06 컷3 실측) ────────────
// Veo가 여러 시도에서 누구 대사인지 헷갈려했는데, 성준님이 캐릭터 이름 옆에 좌/우를 직접
// 적어주자 해결됨. 대본에 이미 좌/우 힌트가 있으면 그대로 쓰고, 없으면 CH: 필드에 적힌
// 이름 순서(먼저 나온 사람 = LEFT)로 결정적으로 정한다 — 추측(LLM) 없음.
const EN_TO_CHAR_ID = { 'Seo Yeori': 'yeori', 'Han Jia': 'jia', Jiyu: 'jiyu' }
// characters.json에 lookTag가 있으면 그걸 우선 쓴다(선택 필드) — 없으면 이 기본값.
const DEFAULT_LOOK_TAGS = {
  yeori: 'long wavy dark brown hair, warm smile',
  yeori_nt: 'dark brown hair tied back, warm smile',
  jia: 'short wavy black bob with curtain bangs',
  jiyu: 'very long straight black hair with full bangs',
}
function lookTagFor(charId) {
  if (!charId) return ''
  let chars = {}
  try { chars = JSON.parse(fs.readFileSync(mp.charactersJsonPath(), 'utf-8')) } catch { return DEFAULT_LOOK_TAGS[charId] || '' }
  return (chars[charId] && chars[charId].lookTag) || DEFAULT_LOOK_TAGS[charId] || ''
}
const LEFT_HINT_RE = /(왼쪽|좌측|\bLEFT\b)/i
const RIGHT_HINT_RE = /(오른쪽|우측|\bRIGHT\b)/i
const NAME_VARIANTS_FOR_POS = {
  'Seo Yeori': ['서여리', '여리', 'Seo Yeori', 'Yeori'],
  'Han Jia': ['한지아', '지아', 'Han Jia', 'Jia'],
  Jiyu: ['지유', 'Jiyu'],
}
const escapeRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
// 이름 바로 뒤(괄호 포함, 최대 14자)에서 좌/우 힌트를 찾는다 — "Seo Yeori(right)", "지유(왼쪽)" 둘 다 인식.
function detectPositionHint(haystack, en) {
  if (!haystack) return null
  for (const nm of (NAME_VARIANTS_FOR_POS[en] || [en])) {
    const re = new RegExp(`${escapeRe(nm)}\\s*[(（]?\\s*([^)\\n,.;]{0,14})`, 'i')
    const m = haystack.match(re)
    if (!m) continue
    if (LEFT_HINT_RE.test(m[1])) return 'LEFT'
    if (RIGHT_HINT_RE.test(m[1])) return 'RIGHT'
  }
  return null
}
// speakerNamesKo(대본 화자 표기, 예 ['여리','지유']) → { 'Seo Yeori': 'LEFT', Jiyu: 'RIGHT' } 같은 위치 맵.
export function resolvePositions(cut, speakerNamesKo) {
  const ens = [...new Set((speakerNamesKo || []).map(nm => CHAR_EN[nm] || nm))]
  const haystack = [cut.masterCode?.ch, cut.masterCode?.ac, cut.masterCode?.kr?.ac, cut.videoPrompt].filter(Boolean).join('\n')
  const positions = {}
  for (const en of ens) {
    const hint = detectPositionHint(haystack, en)
    if (hint) positions[en] = hint
  }
  const missing = ens.filter(en => !positions[en])
  if (missing.length) {
    const chTokens = String(cut.masterCode?.ch || '').split(/[+,/·]|\s{2,}/).map(t => t.trim()).filter(Boolean)
    const chOrderEn = chTokens.map(t => CHAR_EN[t] || t)
    const takenSides = new Set(Object.values(positions))
    const sides = ['LEFT', 'RIGHT'].filter(sd => !takenSides.has(sd))
    let i = 0
    for (const en of chOrderEn) {
      if (!missing.includes(en) || positions[en]) continue
      if (i < sides.length) { positions[en] = sides[i]; i++ }
    }
  }
  return positions
}
function speakerLabel(en, side) {
  const look = lookTagFor(EN_TO_CHAR_ID[en])
  const tag = [side ? `on the ${side}` : '', look].filter(Boolean).join(', ')
  return tag ? `${en} (${tag})` : en
}

// ── 오디오 문단 — Veo에 "이 장면 안에서 나는 소리"를 명시한다(2026-09-28, IG_R06 컷2 실측:
// 대사도 나레이션도 없는 컷은 오디오 지시가 아예 안 들어가 비트 없는 클립이 나왔음).
// 후반 합성 BGM(bgmSelect.js)은 여기 넣지 않는다 — Veo가 장면 안 소리처럼 임의로 음악을 깔면
// 후반 BGM과 겹친다. "영상 속"/"현장"/"폰 스피커"/"틀어놓은"/"라디오" 같은 문구로 대본에서
// 명시적으로 "장면 안 소리"라고 한 BGM만 예외로 포함한다.
const IN_SCENE_BGM_RE = /(영상\s*속|현장|폰\s*스피커|스피커\s*질감|틀어\s*놓|라디오)/
const NONE_RE = /^(없음|무|no|none)$/i

// 나레이션(보이스오버 후반 합성) 전용 컷에 붙이는 짧은 무발화 지시 — 2026-11-08 교정(위 isNarration
// 분기 주석 참고): "narration"이란 단어 자체를 반복하지 않고, 짧게 한 번만 지시한다.
const SILENT_FILM_CUE = 'She stays silent on camera throughout — mouth closed, neutral expression, no lip movement. No on-screen subtitle text or captions.'

// voice 필드는 대사 있는 컷에선 "말투/톤" 지시(anchors가 이미 처리)라 오디오 문단엔 안 쓴다.
// 2026-11-08 교정(성준님 실측, SF_E02 CUT3): 나레이션 전용 컷의 "음성:" 필드도 원래
// ElevenLabs 나레이션 톤 지시(예: "조용한 혼잣말 톤 나레이션")일 뿐인데, 그걸 영상 생성
// 오디오 문단에 "non-dialogue voice/reaction sound"로 집어넣으면 화면 속에서 뭔가 목소리를
// 내야 하는 것처럼 읽혀 SILENT_FILM_CUE(무발화 지시)와 정반대로 충돌했다 — 나레이션 전용
// 컷도 대사 컷과 똑같이 건너뛴다. 웃음소리 같은 "대사도 나레이션도 없는" 순수 리액션 사운드
// 컷에서만 쓴다.
function nonDialogueVoiceText(cut, voiceText) {
  if (!voiceText || NONE_RE.test(voiceText.trim())) return ''
  if (String(cut.dialogue || '').trim() || String(cut.narration || '').trim()) return ''
  const paren = voiceText.match(/\(([^)]+)\)/)
  const extracted = (paren ? paren[1] : voiceText).trim()
  return NONE_RE.test(extracted) ? '' : extracted
}

// AU: 필드(명시 오디오 지시)가 없을 때 masterCode.audio(대본 "오디오:" 블록)에서 결정적으로
// 유도한다 — LLM 호출 없음(토큰 0 원칙). 한국어 원문 문구는 그대로 유지하고 영문 틀로 감싼다.
export function deriveAudioParagraph(cut) {
  const audio = cut.masterCode?.audio || {}
  const bgmText = String(audio.bgm || '').trim()
  const inSceneBgm = bgmText && !NONE_RE.test(bgmText) && IN_SCENE_BGM_RE.test(bgmText)
  const parts = []
  if (inSceneBgm) parts.push(`in-scene music/beat (diegetic, as if playing from a source inside the scene, not a mixed score) — ${bgmText}`)
  const sfxText = String(audio.sfx || '').trim()
  if (sfxText && !NONE_RE.test(sfxText)) parts.push(`sound effect — ${sfxText}`)
  const ambText = String(audio.ambience || '').trim()
  if (ambText && !NONE_RE.test(ambText)) parts.push(`ambience — ${ambText}`)
  const voiceExtra = nonDialogueVoiceText(cut, String(audio.voice || '').trim())
  if (voiceExtra) parts.push(`non-dialogue voice/reaction sound — ${voiceExtra}`)
  let out = parts.length ? `Audio (in-scene, not background score): ${parts.join('; ')}.` : ''
  if (bgmText && !inSceneBgm) out += `${out ? ' ' : ''}No background music score unless stated as in-scene.`
  return out
}

// AU: 필드(대본에 영문으로 직접 적은 오디오 지시)가 있으면 그대로(verbatim) 쓴다 — 컷 전체 1개
// 문자열(audioNote) 또는 클립별 "|||" 분할(audioPrompts, SEGP/CPP와 같은 관례) 지원.
export function buildAudioParagraph(cut, k) {
  if (Array.isArray(cut.audioPrompts) && cut.audioPrompts[k - 1] && cut.audioPrompts[k - 1].trim()) {
    return cut.audioPrompts[k - 1].trim()
  }
  if (cut.audioNote && String(cut.audioNote).trim()) return String(cut.audioNote).trim()
  return deriveAudioParagraph(cut)
}

// VP 에서 클립 k 의 화면 서술을 찾는다. 반환 { text, source } | null
// 생성 도구에 들어가면 안 되는 한국어 제작 메모 제거(명세 §2-3 발화 블록의 생성:/후처리: 안내, 헤더 줄, 대사 원문 줄 — 대사는 따로 넣는다)
// 2026-11-08 성준님 지적: VP 맨 위에 흔히 박히는 "NO dialogue — narration added in post" 류
// 문구가 오히려 Flow가 말을 지어내게 하는 역효과 원인이었다("제거해야 한다" 명시). 이건
// Claude가 대본 생성할 때 관습적으로 써온 production-note성 문구라 대본 파일마다 박혀있고,
// 한 곳만 고쳐선 못 잡는다 — 그래서 모든 production-note를 걷어내는 이 함수(생성 직전
// 마지막 관문)에서 패턴으로 통째 제거한다. 실제 화면 묘사(First 0-3s 등)는 그대로 둔다.
const NARRATION_POST_NOTE_RE = /^NO dialogue\s*[—–-]\s*narration (?:is |has been )?added in post[^\n]*$/gim
export function stripProductionNotes(vp) {
  let t = String(vp || '').replace(/\r/g, '')
  const footerAt = t.search(/^생성:/m)
  if (footerAt >= 0) {
    const nextSeg = t.slice(footerAt).search(/^━+\s*SEG\s*\d+/m)        // SEG 블록 사이의 생성: 줄이면 그 줄들만 제거
    t = nextSeg > 0 ? t.slice(0, footerAt) + t.slice(footerAt + nextSeg) : t.slice(0, footerAt)
  }
  t = t.replace(NARRATION_POST_NOTE_RE, '')
  return t.replace(/^(━━━\s*발화.*|유형:.*|전체 대사\(참고용\):.*|대사:.*|나레이션\(VO\):.*|후처리:.*|※.*)$/gm, '').replace(/\n{3,}/g, '\n\n').trim()
}

export function clipVisual(vp, segPrompts, k, n) {
  const text = stripProductionNotes(vp)
  // a) [Clip k/N …] 표기 — 마커 앞 블록 + 마커~빈줄
  const markers = [...text.matchAll(/\[Clip (\d+)\/(\d+)[^\]]*\]/g)]
  if (markers.length) {
    const m = markers.find(x => Number(x[1]) === k)
    if (m) {
      const idx = markers.indexOf(m)
      const prevEnd = idx === 0 ? 0 : (() => { const pe = text.indexOf('\n\n', markers[idx - 1].index); return pe < 0 ? 0 : pe })()
      const blank = text.indexOf('\n\n', m.index)
      const tail = text.slice(m.index, blank < 0 ? text.length : blank).trim()
      const sp = Array.isArray(segPrompts) && segPrompts[k - 1] ? String(segPrompts[k - 1]).trim() : ''
      const visual = sp || text.slice(prevEnd, m.index).trim() || text.slice(0, markers[0].index).trim()
      return { text: `${visual}\n\n${tail}`.trim(), source: '[Clip] 표기' }
    }
  }
  // b) 클립별 프롬프트(SEGP → segPrompts)
  if (Array.isArray(segPrompts) && segPrompts[k - 1] && String(segPrompts[k - 1]).trim()) {
    return { text: String(segPrompts[k - 1]).trim(), source: 'segPrompts' }
  }
  // c) ━━━ SEG k / N ━━━ 블록(명세 §2-3)
  const segHdr = [...text.matchAll(/^━+\s*SEG\s*(\d+)\s*\/\s*(\d+)[^\n]*$/gm)]
  if (segHdr.length) {
    const h = segHdr.find(x => Number(x[1]) === k)
    if (h) {
      const next = segHdr[segHdr.indexOf(h) + 1]
      return { text: text.slice(h.index + h[0].length, next ? next.index : text.length).replace(/^━+.*$/gm, '').trim(), source: 'SEG 블록' }
    }
  }
  // d) First 0-8s / Next 8-16s / Final 16-24s 블록(시간 순서대로 k 번째)
  const beat = [...text.matchAll(/^(First|Next|Then|Middle|Final|Last)\b[^\n:]*:/gim)]
  if (beat.length === n && n > 1) {
    const b = beat[k - 1], next = beat[k]
    return { text: text.slice(b.index + b[0].length, next ? next.index : text.length).trim(), source: 'First/Next/Final 블록' }
  }
  if (n <= 1) return { text: text.trim(), source: 'VP 전체(단일 클립)' }
  return null
}

// DL/NR 을 클립 수만큼 나눈다(|| 기준). 반환 string[] | null(분할 표기가 없어 나눌 수 없음)
export function splitLines(raw, n) {
  const s = String(raw || '').trim()
  if (!s) return new Array(n).fill('')
  if (n <= 1) return [s.replace(/\|\|/g, ' ').trim()]
  const parts = s.split('||').map(x => x.trim())
  if (parts.length === 1) return null
  if (parts.length > n) parts.splice(n - 1, parts.length - n + 1, parts.slice(n - 1).join(' '))
  while (parts.length < n) parts.push('')
  return parts
}

// 2026-10-09 (성준님: "컷5 연동 바로 진행") — 세그(n>1) 컷의 자막 타이밍 UI(ScriptGenTab)는
// cut.captionSegTiming을 "컷 전체" 좌표계(0~cut.duration)로 다루는데, 각 클립은 Flow에 자기
// 혼자만의 로컬 0~clipDur 좌표계로 생성된다. 이 클립이 차지하는 전체-좌표 구간
// [cumStart, cumStart+clipDur]과 겹치는 captionSegTiming 윈도우를 찾아 로컬 좌표로 변환.
// cut.segments가 없거나 길이가 안 맞으면(구간 정보 자체가 없음) null — 폴백은 기존 동작(클립
// 전체에서 계속 말함, 창 지시 없음) 그대로 유지해 하위호환.
function clipLocalWindow(cut, n, k) {
  if (n <= 1) return null
  const segs = Array.isArray(cut.segments) && cut.segments.length === n ? cut.segments : null
  if (!segs) return null
  const cumStart = segs.slice(0, k - 1).reduce((a, b) => a + (Number(b) || 0), 0)
  const clipDur = Number(segs[k - 1]) || 0
  if (!clipDur) return null
  const timing = Array.isArray(cut.captionSegTiming) ? cut.captionSegTiming : null
  if (!timing || !timing.length) return null
  for (const pair of timing) {
    if (!Array.isArray(pair)) continue
    const [s, e] = pair
    const os = Math.max(Number(s) || 0, cumStart), oe = Math.min(Number(e) || 0, cumStart + clipDur)
    if (oe > os) return { start: +(os - cumStart).toFixed(2), end: +(oe - cumStart).toFixed(2), clipDur }
  }
  return null
}

// 클립 k 의 최종 프롬프트. 반환 { prompt, visualSource, line, speakers } — 못 만들면 throw(전체 VP 를 넣지 않는다)
export function buildClipPrompt(cut, k, n) {
  const segPrompts = cut.segPrompts
  const vis = clipVisual(cut.videoPrompt || cut.vp || '', segPrompts, k, n)
  if (!vis || !vis.text) throw new Error(`컷 ${cut.no} 클립 ${k}/${n}: 이 클립의 화면 서술을 VP 에서 찾지 못했습니다([Clip k/N]·SEGP·SEG 블록·First/Next/Final 중 하나 필요) — 전체 VP 를 넣지 않고 멈춤`)
  let prompt = vis.text
  if (k > 1 && !/continu(e|ing)|previous clip|이어/i.test(prompt)) {
    prompt = `Continue directly from the previous clip's final frame — same people, outfits, hair and lighting.\n\n${prompt}`
  }
  const isNarration = !String(cut.dialogue || '').trim() && String(cut.narration || '').trim()
  let line = ''
  let speakers = []
  // 2026-10-09 발견(성준님 실측, 컷2 테스트): 대사(DL)와 나레이션(NR)이 "둘 다" 있는 단일(비세그)
  // 클립 — 예: 앞부분 대사(립싱크) → 뒷부분 나레이션(보이스오버, 입모양 없음). 원래는 dialogue 분기가
  // 걸리면 narration을 통째로 무시해서, 자동 생성 프롬프트엔 나레이션 자체가 아예 안 들어갔고
  // "립싱크 없음" 지시도 전혀 없었음 — 성준님이 수동으로 타이밍·"립싱크 삭제" 문구를 직접 써서
  // 보완했던 바로 그 증상. 세그(n>1) 컷은 SEG/"||" 메커니즘이 따로 있어 건드리지 않는다.
  if (n === 1 && String(cut.dialogue || '').trim() && String(cut.narration || '').trim()) {
    // 2026-10-09: computeCaptionTimeline(vpDialogue.js, ScriptGenTab "전체 목록" 타임라인 바와
    // 동일 함수)로 교체 — 글자수 비례뿐 아니라, 성준님이 화면에서 직접 초를 고쳐 저장한
    // cut.captionSegTiming override가 있으면 그걸 그대로 쓴다("숫자를 고치면 실제 생성에도
    // 반영돼야 한다"). 다중 화자(두 명이 번갈아 대화 + 나레이션)도 일반적으로 처리.
    // 2026-11-19 교정(대사는 립싱크 필요·나레이션은 화면 밖 음성이라 서로 성격이 다르다는
    // 성준님 지적 + 6초 샘플 "Woman_sitting_at_desk" 단일변수 테스트 성공,
    // [[project_narration_vp_visual_audio_split_standard_2026_11_19]] 참고): 기존엔 화면
    // 서술(prompt) 뒤에 구간별 (DIALOGUE,lip-synced)/(NARRATION,voiceover) 태그를 그냥 이어
    // 붙였는데, 그것도 결국 "한 문단에 Visual과 Audio 지시가 섞인" 구조라 같은 위험이 있었다.
    // 테스트로 확인된 패턴대로 Visual:/Audio: 두 블록으로 명시 분리하고, Audio: 블록 안에서
    // 구간별 시간대+입모양 상태를 불릿으로 나열하는 구조로 교정.
    const dl = String(cut.dialogue).trim()
    line = dl
    const dur = Math.max(1, Number(cut.duration) || 8)
    const parts = computeCaptionTimeline(cut)
    const segs = splitSpeakerSegments(dl)
    speakers = segs.map(s => s.speaker).filter(Boolean)
    // 2026-10-09 (성준님: "앞부분 대사가 끝나자마자 바로 이어지지 않는 상황... 간격을 1초정도
    // 두고 연출될 상황도 있잖아!") — 구간 쌍이 서로 독립적이라 사이에 공백(무음)이 생길 수
    // 있다. 그 공백도 명시하지 않으면 Veo가 공백 구간에 뭘 해야 할지 몰라 임의로 채운다.
    const audioLines = []
    let prevEnd = 0
    for (const p of parts) {
      if (p.start > prevEnd + 0.05) {
        audioLines.push(`- ${prevEnd.toFixed(1)}s-${p.start.toFixed(1)}s: silence, no one speaks, her lips stay closed in a natural neutral/resting shape.`)
      }
      const s0 = p.start.toFixed(1), s1 = p.end.toFixed(1)
      if (p.kind === 'dialogue') {
        const who = p.speaker ? (CHAR_EN[p.speaker] || p.speaker) : 'She'
        audioLines.push(`- ${s0}s-${s1}s: ${who} speaks on camera, lips moving naturally in sync with her own voice, says in Korean: "${p.text}". Only this line is spoken here.`)
      } else {
        audioLines.push(`- ${s0}s-${s1}s: a separate off-screen narrator (a calm, natural voice that does not belong to the woman on screen) says in Korean: "${p.text}". Her lips never move during this time — mouth stays closed or in a natural neutral/resting shape, no mouthing or mumbling. She may shift her gaze or expression slightly, but must not appear to be talking.`)
      }
      prevEnd = p.end
    }
    if (prevEnd < dur - 0.05) {
      audioLines.push(`- ${prevEnd.toFixed(1)}s-${dur.toFixed(1)}s: silence, no one speaks, her lips stay closed in a natural neutral/resting shape.`)
    }
    prompt = `Visual: ${prompt}\n\nAudio:\n${audioLines.join('\n')}\n\nNo on-screen subtitle text or captions.`
    const anchors = segs.length ? voiceAnchors(cut, speakers) : []
    if (anchors.length) prompt += `\n\n${anchors.map(a => a.replace(/\.?$/, '.')).join(' ')} Keep exactly this voice for the dialogue portion.`
  } else if (String(cut.dialogue || '').trim()) {
    const parts = splitLines(cut.dialogue, n)
    if (!parts) throw new Error(`컷 ${cut.no}: 클립 ${n}개인데 대사(DL)에 || 분할 표기가 없습니다 — 어느 클립에서 무엇을 말할지 정할 수 없어 멈춤`)
    line = parts[k - 1]
    const segs = splitSpeakerSegments(line)
    speakers = segs.map(s => s.speaker).filter(Boolean)
    // 화면 서술 안에 한국어 대사 인용이 이미 있으면(예: Han Jia … says: "야야! 이거 봤어?") 대본 DL 문구로 바꿔 한 버전만 남긴다
    // — 대본이 기준. 화자 표기가 없는 대사는 그 인용을 말하는 인물 이름을 서술에서 찾아 붙인다(두 사람 컷에서 "She" 모호 방지).
    const koQuote = /"([^"\n]*[가-힣][^"\n]*)"/
    let alreadyIn = segs.length && segs.every(s => norm(prompt).includes(norm(s.text)))
    if (!alreadyIn && segs.length === 1 && koQuote.test(prompt)) {
      const who = (prompt.match(/(Seo Yeori|Han Jia|Jiyu)\b[^.\n"]{0,200}?\b(says?|speaks?|asks?|shouts?|whispers?|exclaims?)\b[^"\n]*"[^"\n]*[가-힣]/) || [])[1]
      if (!segs[0].speaker && who) speakers = [who]
      prompt = prompt.replace(koQuote, `"${segs[0].text}"`)
      alreadyIn = true
    }
    // 두 사람 이상 나오는 클립인데 누가 말하는지 알 수 없으면 추측하지 않고 멈춘다("She says" 로 보내면 도구가 아무나 말하게 함)
    const namesInFrame = ['Seo Yeori', 'Han Jia', 'Jiyu'].filter(nm => prompt.includes(nm)).length
    const multi = namesInFrame >= 2 || /\b(two|both)\b[^.\n]{0,40}\b(women|girls|friends)\b/i.test(prompt)
    if (segs.length && multi && !speakers.length && !segs.some(x => x.speaker)) {
      throw new Error(`컷 ${cut.no} 클립 ${k}/${n}: 두 사람이 나오는데 대사 "${line}" 를 누가 말하는지 대본에 없습니다 — DL 에 '여리 "…"' / '지아 "…"' 처럼 화자를 적어 주세요(추측해서 보내지 않음)`)
    }
    const anchors = segs.length ? voiceAnchors(cut, speakers.length ? speakers : segs.map(x => x.speaker).filter(Boolean)) : []
    if (anchors.length) prompt += `\n\n${anchors.map(a => a.replace(/\.?$/, '.')).join(' ')} Keep exactly this voice.`
    if (!segs.length) {
      prompt += `\n\nNo one speaks in this clip — mouths stay closed or show only natural silent reactions. No on-screen subtitle text or captions.`
    } else if (multi) {
      // 두 사람 이상 프레임 — 대본에 대사 인용이 이미 있어도(alreadyIn) 화자 혼동을 막기 위해
      // 위치(좌/우)+외형 태그를 붙인 문장을 항상 명시한다(2026-09-28, IG_R06 컷3 실측:
      // Veo가 몇 번 시도에서 누구 대사인지 헷갈려했고, 좌/우를 직접 적어주자 해결됨).
      const positions = resolvePositions(cut, segs.map(x => x.speaker).filter(Boolean))
      const said = segs.map(sgm => {
        const en = sgm.speaker ? (CHAR_EN[sgm.speaker] || sgm.speaker) : 'She'
        const label = sgm.speaker ? speakerLabel(en, positions[en]) : en
        return `${label} says in Korean, lips synced: "${sgm.text}"`
      }).join(' Then ')
      const tail = segs.length > 1
        ? 'Only these lines are spoken in this clip, each by the character named.'
        : 'Only this line is spoken in this clip, by the character named.'
      prompt += `\n\n${said}. ${tail} No on-screen subtitle text or captions — dialogue is spoken audio only.`
    } else if (!alreadyIn) {
      const said = segs.map(s => `${s.speaker ? (CHAR_EN[s.speaker] || s.speaker) : 'She'} says in Korean, lips synced: "${s.text}"`).join(' Then ')
      prompt += `\n\n${said}. Only this line is spoken in this clip. No on-screen subtitle text or captions — dialogue is spoken audio only.`
    } else {
      const quotes = (prompt.match(/"[^"]*[가-힣][^"]*"/g) || []).length
      prompt += `\n\nOnly the quoted ${quotes > 1 ? 'lines above are' : 'line above is'} spoken in this clip. No on-screen subtitle text or captions.`
    }
    // 2026-10-09 (성준님 실측 + "컷5 연동 바로 진행"): 나레이션 없이 대사만 있는 클립도, 그
    // 대사가 클립 구간을 안 채우면(예: 1.5~6s만 말하고 앞뒤는 침묵) 몇 초에 시작·끝나는지
    // 명시해야 립싱크가 그 구간에만 걸린다. 단일 클립(n=1)은 cut.duration 전체 기준, 세그
    // 클립(n>1, 예: 컷5 — 2클립)은 이 클립의 로컬 구간(clipLocalWindow, cut.segments 기준으로
    // cut.captionSegTiming의 컷-전체 좌표를 클립 자신의 0~clipDur 좌표로 변환)으로 — 둘 다
    // ScriptGenTab에서 사람이 고친 cut.captionSegTiming이 출처라 화면 숫자와 생성이 같아진다.
    // segs.length 가드: n>1에서 이 클립 몫 대사가 비어있으면(예: 컷5 클립1 — "||" 앞쪽, 대사
    // 없음) 위에서 이미 "No one speaks" 문구가 들어갔으니 창 지시를 또 안 붙인다.
    if (!multi && segs.length) {
      let win = null, durW = 0
      if (n === 1) {
        durW = Math.max(1, Number(cut.duration) || 8)
        const timelineW = computeCaptionTimeline(cut)
        win = timelineW.length === 1 ? timelineW[0] : null  // 다중 화자 턴(복수 파트)엔 적용 안 함 — 단일 블록만
      } else {
        const lw = clipLocalWindow(cut, n, k)
        if (lw) { win = lw; durW = lw.clipDur }
      }
      if (win && (win.start > 0.05 || win.end < durW - 0.05)) {
        const s0 = win.start.toFixed(1), s1 = win.end.toFixed(1)
        const before = win.start > 0.05 ? `0-${s0}s: no one speaks yet, mouth stays closed in a natural neutral/resting shape. ` : ''
        const after = win.end < durW - 0.05 ? ` ${s1}-${durW.toFixed(1)}s: she has finished speaking, mouth returns to closed/neutral, no more lip movement.` : ''
        prompt += `\n\n${before}${s0}-${s1}s (DIALOGUE, lip-synced): only during this window do her lips move in sync with the line above.${after}`
      }
    }
  } else if (isNarration) {
    if (cut.voiceSource === 'video') {
      // 2026-11-15 신설(yeori_ruleset §⑬-4, IG_R09 CUT1/2/4 실측 성공) — 나레이션을 ElevenLabs
      // TTS로 후작업에서 입히지 않고, Flow/Veo3 생성 자체에 "화면 밖 음성(V.O.)"으로 내장하는
      // 경로.
      // 2026-11-19 교정(IG_R10 실측 — yeori_ruleset §⑬-4 11/19 갱신분,
      // [[project_narration_vp_visual_audio_split_standard_2026_11_19]] 참고): 위 11/15
      // 방식처럼 Visual 묘사와 "off-screen V.O." 지시를 한 문단에 섞어 쓰면, R10에서 대사처럼
      // 반응하는 립싱크 버그가 재현됨 — "V.O." 라는 문구 자체는 필요조건일 뿐 충분조건이
      // 아니었다. 유일하게 안정적으로 재현된 해결책은 Visual:/Audio: 를 입력 구조 자체에서
      // 두 블록으로 명시 분리하는 것(한 단락에 섞지 않음). 그래서 prompt(화면 서술)를 통째로
      // Visual: 블록에 넣고, 나레이션은 별도 Audio: 블록으로 분리한다.
      const nrText = String(cut.narration || '').trim()
      // VP 가 이미 Visual:/Audio: 로 나뉘어 나레이션 문장을 담고 있으면 그대로 쓴다 — 또 붙이면 같은 문장이 두 번 들어간다(2027-01-01 IG_R16 컷1)
      const ownAudio = /^Audio:/m.test(prompt) && norm(prompt).includes(norm(nrText))
      if (!ownAudio)
      prompt = `Visual: ${prompt.trim()} She stays silent on camera throughout, lips gently closed and relaxed, no mouth movement.\n\nAudio: a separate off-screen narrator, a calm, natural voice that does not belong to the woman on screen, says in Korean: "${nrText}". Her lips never move.\n\nNo on-screen subtitle text or captions.`
    } else if (!prompt.includes(SILENT_FILM_CUE)) {
      // 2026-11-08 성준님 실측(SF_E02 CUT3 Flow 생성) — "narration"/"voiceover"/"speak"/"mouth"
      // 같은 단어를 구간별로 여러 번 반복해서 강조할수록(부정문이라도) Flow가 오히려 말을
      // 지어내거나 입을 움직이는 역효과가 났다. 애초에 나레이션은 입모양과 무관(전체 구간
      // 내내 입을 안 움직이면 됨)이라 구간을 나눌 이유가 없었다 — 타이밍 분기를 걷어내고
      // 한 번만 짧게 지시한다.
      prompt += `\n\n${SILENT_FILM_CUE}`
    }
  } else {
    // 대사도 나레이션도 없는 무성 컷(예: IG_R06 컷2 춤 챌린지) — 예전엔 여기 아무 지시도 안 붙어서
    // Veo가 임의로 화면에 자막을 태우는 사고가 났다(2026-09-28 실측, 성준님 지적).
    prompt += `\n\nNo one speaks and there is no narration in this clip — mouths stay closed or show only natural silent reactions like laughing. No on-screen subtitle text or captions.`
  }
  // 오디오 문단 — 대사 유무와 무관하게 모든 클립에 공통으로 추가(2026-09-28).
  const audioParagraph = buildAudioParagraph(cut, k)
  if (audioParagraph) prompt += `\n\n${audioParagraph}`
  const speakerIds = line ? speakerIdsFor(cut, speakers.length ? speakers : splitSpeakerSegments(line).map(x => x.speaker).filter(Boolean)) : []
  return { prompt: prompt.trim(), visualSource: vis.source, line, speakers, speakerIds }
}
