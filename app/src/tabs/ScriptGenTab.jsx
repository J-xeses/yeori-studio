import { useState, useEffect, useRef } from 'react'
import { useApp } from '../context/AppContext'
import { claudeMessages } from '../lib/api'
import { setGPoints, setGPoint, loadGPoints } from '../lib/gpoints'
import { formatEpisodeCode, displayEpisodeCode, resolveEpisodeCode } from '../lib/episodeCode'
import { FINISH_MODES, resolveFinishMode } from '../lib/finishMode'
import { ensureDialogueInVP, parseSegTiming, computeCaptionTimeline, captionTimingToSegTiming } from '../lib/vpDialogue'
import TabToolbar from '../components/TabToolbar'
import SfxPicker from '../components/SfxPicker'
import DirectionSettingsPanel from '../components/DirectionSettingsPanel'
import CodeGloss from '../components/CodeGloss'
import { useCodebook, codeListForPrompt, scanUnregistered } from '../lib/codeRef'
import s from './ScriptGenTab.module.css'

const LOCATIONS = ['카페', '공원', '집 (방)', '도서관', '학교', '회사', '해변', '산', '거리', '기타']
const MOODS = ['감성', '유머', '정보', '힐링', '동기부여', '일상', '여행', 'K문화', '공감', '치명']

const CONTENT_TYPES = [
  { value: 'LF',   label: 'LF — YouTube 롱폼' },
  { value: 'SF',   label: 'SF — YouTube 숏폼' },
  { value: 'IG_R', label: 'IG_R — Instagram 릴스' },
  { value: 'IG_P', label: 'IG_P — Instagram 피드' },
  { value: 'IG_S', label: 'IG_S — Instagram 스토리' },
  { value: 'IG_H', label: 'IG_H — Instagram 훅 컷' },
  { value: 'IG_M', label: 'IG_M — Instagram 마케팅 부계정(sj-marketing)' },
  { value: 'TK',   label: 'TK — TikTok' },
  { value: 'JR_P', label: 'JR_P — 일본 레트로 파일럿(내러티브)' },
  { value: 'JR_R', label: 'JR_R — 일본 레트로 릴스' },
]

// 2026-10-08: 라벨만 있고 실제 생성에 전혀 반영이 안 되던 걸 발견(성준님 지적) — "기획 단계에서
// 정한 컨셉(주제+시나리오)에 맞는 대본이 만들어져야 한다"는 의도대로, generateScript() 프롬프트에
// 아래 guide 문구를 같이 주입해서 실제로 글쓰기 방향을 바꾸도록 연결한다.
const TOPIC_CODES = [
  { value: 'PSY', label: 'PSY — 심리', guide: '인물의 내면 심리·감정 변화(불안/수용/성장 등)를 사건보다 우선시해 서사의 중심에 둘 것' },
  { value: 'SOC', label: 'SOC — 사회', guide: '또래·세대·사회적 분위기나 현상을 다루되, 한 인물의 개인 경험을 통해 그 현상을 보여줄 것' },
  { value: 'LIF', label: 'LIF — 라이프스타일', guide: '특정 루틴·취향·소소한 일상 활동 자체를 콘텐츠의 중심으로 삼을 것(감정선보다 활동·디테일 비중을 높게)' },
  { value: 'REL', label: 'REL — 관계', guide: '다른 인물(친구/가족/연인 등)과의 상호작용과 그 관계에서 오는 감정을 사건의 중심에 둘 것' },
  { value: 'TRD', label: 'TRD — 트렌드', guide: '현재 화제가 되는 밈·챌린지·이슈를 소재로 삼고, 그 트렌드를 아는 시청자가 바로 공감할 디테일을 포함할 것' },
]

const SCN_CODES = [
  { value: 'DOC',  label: 'DOC — 다큐', guide: '실제 있을 법한 하루/사건을 담담하게 관찰하듯 서술 — 극적 반전이나 과장된 연출 지양' },
  { value: 'MYS',  label: 'MYS — 미스터리', guide: '궁금증·긴장감을 초반에 걸고 끝까지 유지하다 마지막에 풀리는 구조로 전개' },
  { value: 'NEWS', label: 'NEWS — 뉴스', guide: '정보 전달이 목적 — 사실관계·수치·배경 설명을 명확히 하고 나레이션 비중을 높일 것' },
  { value: 'EDU',  label: 'EDU — 교육', guide: '시청자가 뭔가를 배워가도록 — 문제 제기 → 설명/과정 → 적용 가능한 결론 순서로 구성' },
  { value: 'ENT',  label: 'ENT — 엔터테인먼트', guide: '가볍고 유쾌한 톤, 유머·반전·리액션 위주로 전개하고 무거운 메시지는 짧게만' },
  { value: 'REL',  label: 'REL — 릴레이션십', guide: '두 인물 이상의 대화·티키타카가 서사를 끌고 가도록 — 독백/나레이션보다 대사 비중을 높게' },
]

const CUT_TYPES = [
  { value: 'YEORI',   label: 'YEORI',   color: '#a78bfa', border: 'rgba(167,139,250,0.45)' },
  { value: 'BROLL',   label: 'B-ROLL',  color: '#60a5fa', border: 'rgba(96,165,250,0.45)'  },
  { value: 'PIP',     label: 'PIP',     color: '#34d399', border: 'rgba(52,211,153,0.45)'  },
  { value: 'GRAPHIC', label: 'GRAPHIC', color: '#fb923c', border: 'rgba(251,146,60,0.45)'  },
  { value: 'CAPCUT',  label: 'CAPCUT',  color: '#9ca3af', border: 'rgba(156,163,175,0.45)' },
]
const PIPE_TYPES = new Set(['YEORI', 'BROLL', 'PIP', 'GRAPHIC', 'CAPCUT'])

// 2026-10-09: "전체 목록" 타임라인 바용 — 화자/나레이션 구간을 색·라벨로 구분.
// 등록된 이름(ttsText.js KNOWN_SPEAKER_NAMES와 동일 목록) 기준으로 고정 색을 매기고,
// 화자 표기가 없는 단일화자 대사·나레이션은 각각 공용 클래스로 묶는다.
const SPEAKER_CLASS_MAP = { 서여리: 'yeori', 여리: 'yeori', 한지아: 'jia', 지아: 'jia', 지유: 'jiyu' }
function timelineSegClass(seg) {
  if (seg.kind === 'narration') return 'narration'
  if (seg.kind === 'caption') return 'caption'
  return SPEAKER_CLASS_MAP[seg.speaker] || 'dialogue'
}
function timelineSegLabel(seg) {
  if (seg.kind === 'narration') return '나레이션'
  if (seg.kind === 'caption') return '화면자막(CP)'
  return seg.speaker ? `대사·${seg.speaker}` : '대사'
}

// 2026-10-09 (성준님: "시간이 각각 쌍으로 설정이 되어야 하는데 왜 뒤의 대사, 나레이션은 시작,
// 종료가 없나? 앞의 대사와 간격을 1초정도 두고 연출될 상황도 있잖아!") — 처음엔 구간 경계를
// "공유점"(경계 N+1개)으로 만들어서 대사·나레이션이 항상 딱 붙게 강제됐었다. 그래선 둘 사이에
// 의도적인 공백(무음 간격)을 둘 수 없다 — 각 구간의 시작·끝을 완전히 독립된 [start,end] 쌍으로
// 따로 편집한다. 이웃 구간을 "넘어가며 겹치는" 것만 막고, 간격(gap)은 자유롭게 허용.
function commitTimelinePair(dispatch, flushSave, cut, timeline, dur, idx, which, rawVal) {
  const pairs = timeline.map(p => [p.start, p.end])
  const v = isNaN(rawVal) ? pairs[idx][which === 'start' ? 0 : 1] : rawVal
  if (which === 'start') {
    const lo = idx === 0 ? 0 : pairs[idx - 1][1]       // 이전 구간 끝보다 앞으로는 못 감(겹침 방지) — 간격은 자유
    const hi = pairs[idx][1] - 0.1
    pairs[idx][0] = Math.min(Math.max(v, lo), Math.max(lo, hi))
  } else {
    const hi = idx === pairs.length - 1 ? dur : pairs[idx + 1][0]   // 다음 구간 시작보다 못 넘어감 — 간격은 자유
    const lo = pairs[idx][0] + 0.1
    pairs[idx][1] = Math.max(Math.min(v, hi), Math.min(lo, hi))
  }
  const captionSegTiming = pairs.map(([s, e]) => [+s.toFixed(2), +e.toFixed(2)])
  // 2026-10-09 ("컷5 연동 바로 진행") — 세그 컷이면 컷 전체 좌표(captionSegTiming)를 클립별
  // 로컬 좌표(segTiming)로 변환해 같이 저장 — 실제 생성 프롬프트가 읽는 필드는 segTiming이다.
  const segTiming = captionTimingToSegTiming({ ...cut, captionSegTiming })
  dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { captionSegTiming, ...(segTiming ? { segTiming } : {}) } })
  flushSave()
}

function getRunFlags(cut) {
  const flags = (() => {
    switch (cut.cutType || 'YEORI') {
      case 'BROLL':
        return { run_g2:true, run_g3:true, g3_track:'나레이션', run_g4:true, run_g5:true }
      case 'PIP': {
        const f = { run_g2:true, run_g3:true, g3_track:'대사', run_g4:true, run_g5:true }
        const t = parseInt(cut.pipTarget)
        if (!isNaN(t) && t > 0) f.pip_target = t
        return f
      }
      case 'GRAPHIC': {
        const f = { run_g2:false, run_g3:true, g3_track:'나레이션', run_g4:false, run_g5:true, g5_tool:'browser_record' }
        if (cut.graphicTool) f.graphic_tool = cut.graphicTool
        return f
      }
      case 'CAPCUT':
        return { run_g2:false, run_g3:false, run_g4:false, run_g5:true, g5_tool:'capcut_only' }
      default: // YEORI
        return { run_g2:true, run_g3:true, g3_track:'대사', run_g4:true, g4_mode:'lipsync', run_g5:true }
    }
  })()
  // 2026-11-15 추가: cut.voiceSource==='video' — 나레이션/대사가 Flow·Veo3 생성 영상 자체에
  // 이미 들어있는 컷(오늘 IG_R09 CUT1 V.O. 실측 성공, 성준님 지시: "G3 승인절차를 절대적이
  // 아니라 해당할 때만 한정적으로"). 이 컷은 G3(TTS) 자체가 불필요 — 돌릴 필요도, 승인 받을
  // 필요도 없다.
  if (cut.voiceSource === 'video' && flags.run_g3) {
    flags.run_g3 = false
    flags.g3_skip_reason = 'video-voiceover'
  }
  return flags
}

function cleanMarkdown(text) {
  return text
    .replace(/\*\*/g, '')     // ** 굵은 글씨 제거
    .replace(/\*/g, '')       // * 이탤릭 제거
    .replace(/^#+\s/gm, '')   // # 헤더 제거
    .replace(/^---+$/gm, '')  // --- 구분선 제거
    .replace(/^>\s/gm, '')    // > 인용 제거
    .replace(/`/g, '')        // ` 코드 제거
    .trim()
}

// 나레이션·대사에 혼입된 촬영 지시어 제거
function stripShotDirective(text) {
  if (!text) return text
  return text
    .replace(/\n?샷\s*타입[:：]\s*(CLOSEUP|FULLBODY|클로즈업|풀바디)[^\n]*/gi, '')
    .replace(/^(CLOSEUP|FULLBODY)\s*(SHOT)?\s*[-—]?\s*/i, '')
    .trim()
}

function parseCuts(raw, n) {
  // 마크다운 정리
  const cleaned = cleanMarkdown(raw)
  const cuts = []
  const blocks = cleaned.split(/\[CUT\s*(\d+)\]/i).filter(Boolean)
  let cur = null

  for (const block of blocks) {
    if (/^\d+$/.test(block.trim())) {
      if (cur) cuts.push(cur)
      cur = {
        id: `cut-${block.trim()}`,
        no: parseInt(block.trim()),
        scene: '', action: '', character: '서여리',
        dialogue: '', narration: '', subtitle: '', subtitleEn: '', subtitleJa: '',
        imagePrompt: '', videoPrompt: '', duration: 5
      }
    } else if (cur) {
      // 멀티라인 파싱 (다음 필드 키워드가 나올 때까지 수집)
      // 2026-10-08: 공간코드/캐릭터코드/카메라/감정/동작코드/룩ID/영상 프롬프트 필드 추가
      // (generateScript 프롬프트의 출력 형식과 반드시 함께 유지 — 여기 없는 키워드가 필드
      // 값 중간에 섞이면 getField가 다음 필드까지 통째로 삼켜버린다).
      const FIELD_STOP_RE = /\n(씬|공간코드|공간설명\(한글\)|캐릭터코드|캐릭터설명\(한글\)|카메라설명\(한글\)|카메라|감정설명\(한글\)|감정|동작코드|동작설명\(한글\)|룩ID|액션|캐릭터|대사|나레이션|영어 자막|일본어 자막|자막|샷\s*타입|샷설명\(한글\)|이미지 프롬프트|영상 프롬프트|컷 길이|컷 타입|PIP_TARGET|그래픽 도구)[:：]/
      const getField = (startRegex) => {
        const m = block.match(startRegex)
        if (!m) return ''
        const startIdx = block.indexOf(m[0]) + m[0].length
        const rest = block.slice(startIdx)
        const nextField = rest.search(FIELD_STOP_RE)
        const content = nextField > -1 ? rest.slice(0, nextField) : rest
        return content.replace(/^[\s\n]+|[\s\n]+$/g, '').replace(/^없음$/i, '')
      }

      cur.scene      = getField(/씬[:：]\s*/) || getField(/장면[:：]\s*/)
      cur.action     = getField(/액션[:：]\s*/) || getField(/행동[:：]\s*/)
      cur.character  = getField(/캐릭터[:：]\s*/) || '서여리'
      cur.dialogue   = stripShotDirective(getField(/대사[:：]\s*/))
      cur.narration  = stripShotDirective(getField(/나레이션[:：](?:\s*\(VO\))?\s*/) || getField(/나레이션[:：]\s*/))
      cur.subtitle   = getField(/자막[:：]\s*/) || getField(/CP[:：]\s*/)
      cur.subtitleEn = getField(/영어 자막[:：]\s*/)
      cur.subtitleJa = getField(/일본어 자막[:：]\s*/)
      const rawShot = (getField(/샷 타입[:：]\s*/) || '').trim().toUpperCase()
      cur.shotType = rawShot.includes('CLOSE') ? 'CLOSEUP' : 'FULLBODY'
      // cutType: "컷 타입:" 필드 우선, 없으면 "샷 타입:" 값이 파이프라인 타입인지 체크
      const rawCutTypeField = (getField(/컷 타입[:：]\s*/) || '').trim().toUpperCase()
      cur.cutType = PIPE_TYPES.has(rawCutTypeField)
        ? rawCutTypeField
        : (PIPE_TYPES.has(rawShot) ? rawShot : 'YEORI')
      cur.pipTarget    = getField(/PIP_TARGET[:：]\s*/) || ''
      cur.graphicTool  = getField(/그래픽 도구[:：]\s*/) || ''
      cur.imagePrompt = getField(/이미지 프롬프트[:：]\s*/) || getField(/프롬프트[:：]\s*/)
      cur.videoPrompt = getField(/영상 프롬프트[:：]\s*/)

      // 룰셋 통과 표시 제거 (UI에서 별도 표시)
      cur.imagePrompt = cur.imagePrompt
        .replace(/✅\s*룰셋\s*통과/g, '')
        .replace(/⚠️.*확인 필요/g, '')
        .trim()

      // 코드북 세부 필드 — cut.masterCode.{sp,pl,ch,sh,ca,md,ac,lookId} (상세 편집 화면의
      // SP/PL/CH/SH/CA/MD/AC/LOOK_ID 입력칸이 바로 이 경로를 읽는다, updateCutMC 참고).
      // PL(파이프라인 코드)은 모델이 직접 안 쓰고 cutType에서 결정적으로 유도한다.
      const CUT_TYPE_TO_PL = { YEORI: 'YR_VD', BROLL: 'BR_VD', GRAPHIC: 'GR_ED', CAPCUT: 'CC_ED', PIP: 'PIP_VD' }
      // Claude에게 별도 "샷코드" 필드는 안 받음(프롬프트 복잡도↑ 대비 효용 낮음) — 이미 받는
      // "샷 타입"(CLOSEUP/FULLBODY) 분류에서 가장 흔한 SH 코드로 결정적으로 유도.
      cur.masterCode = {
        sp: getField(/공간코드[:：]\s*/),
        pl: CUT_TYPE_TO_PL[cur.cutType] || 'YR_VD',
        ch: getField(/캐릭터코드[:：]\s*/),
        sh: cur.shotType === 'CLOSEUP' ? 'SH_CU' : 'SH_WS',
        ca: getField(/카메라[:：]\s*/),
        md: getField(/감정[:：]\s*/),
        ac: getField(/동작코드[:：]\s*/),
        lookId: getField(/룩ID[:：]\s*/),
        du: 8,
        // "KR 컨펌본"(상세 편집 화면 우측 아래 텍스트영역, updateCutMCNested('kr', ...)가 읽는
        // 경로) — 2026-10-08 발견: 코드만 채우고 이 한글 요약을 안 채워서 "전체적인 상황 파악이
        // 안 된다"는 지적을 받음. 코드북 CodeGloss 자동조회(짧은 괄호 힌트)와는 별개로, 사람이
        // 바로 읽는 문장이 필요해서 Claude에게 별도로 받는다.
        kr: {
          sp: getField(/공간설명\(한글\)[:：]\s*/),
          ch: getField(/캐릭터설명\(한글\)[:：]\s*/),
          sh: getField(/샷설명\(한글\)[:：]\s*/),
          ca: getField(/카메라설명\(한글\)[:：]\s*/),
          md: getField(/감정설명\(한글\)[:：]\s*/),
          ac: getField(/동작설명\(한글\)[:：]\s*/),
        },
      }

      // duration: 파일에 "컷 길이:" 값이 있으면 우선 사용, 없으면 글자수 자동 계산
      const fileDuration = parseInt(getField(/컷 길이[:：]\s*/))
      const text = (cur.dialogue || '') + (cur.narration || '')
      const chars = text.replace(/\s/g, '').length
      cur.duration = (!isNaN(fileDuration) && fileDuration > 0)
        ? fileDuration
        : (chars > 0 ? Math.min(20, Math.max(4, Math.round(chars / 5) + 2)) : 5)
    }
  }
  if (cur) cuts.push(cur)
  if (cuts.length === 0) {
    return Array.from({ length: n }, (_, i) => ({
      id: `cut-${i+1}`, no: i+1, scene: '', action: '', character: '서여리',
      dialogue: '', narration: '', subtitle: '', subtitleEn: '', subtitleJa: '', imagePrompt: '', duration: 5,
    }))
  }
  return cuts
}

// 마스터 코드 파이프라인(prompts.json)의 컷을 AppContext cuts 스키마로 변환
const MASTER_CLOSEUP_SHOTS = new Set(['SH_ECU', 'SH_CU', 'SH_MCU'])

function mapPromptsCutsToAppCuts(promptsCuts) {
  return (promptsCuts || []).map(pc => {
    const firstSh = (pc.sh || '').split('→')[0].trim()
    return {
      id: `cut-${pc.no}`,
      no: parseInt(pc.no, 10) || pc.no,
      scene: pc.sc || '',
      action: pc.kr?.at || '',
      character: '서여리',
      dialogue: pc.dl || '',
      narration: pc.nr || '',
      subtitle: pc.cp || pc.subtitle || '',
      imagePrompt: pc.imagePrompt || '',
      videoPrompt: pc.videoPrompt || '',
      duration: pc.du || 8,
      shotType: MASTER_CLOSEUP_SHOTS.has(firstSh) ? 'CLOSEUP' : 'FULLBODY',
      cutType: 'YEORI',
      masterCode: {
        sp: pc.sp || '', pl: pc.pl || '', ch: '', sh: pc.sh || '', ca: pc.ca || '',
        md: pc.md || '', ac: pc.at || '', lookId: '', du: pc.du || 8,
        audio: { bgm: '', voice: '', sfx: '', ambience: '' },
        kr: {
          sp: pc.kr?.sp || '', ch: pc.kr?.ch || '', sh: pc.kr?.sh || '',
          ca: pc.kr?.ca || '', ac: pc.kr?.at || '', md: pc.kr?.md || '',
        },
      },
    }
  })
}

// ── v3 표준 포맷(SF_E01_SHOE_v3.txt 기준) 대본 파서 ──────────────────────
// script_generator.py/script_to_prompts.py가 만드는 단순 포맷([C01] 헤더,
// 구분선 없이 SC:~DU: 곧바로 이어짐)과 달리, v3.1 수기 표준 포맷은
// "[CUT N]  제목 / N초" 헤더 + ━ 구분선 + SC~DU/오디오 + KR/IP/VP 3개
// 섹션으로 구성된다. 구분선 개수에 의존하지 않고 섹션 제목 줄로 상태를
// 전환하는 방식이라 구분선 스타일이 조금 달라져도 안전하게 파싱된다.
const V3_SEP_LINE_RE = /^[━=]{6,}$/
const V3_CUT_HEADER_RE = /^\[CUT\s+(\d+)\]\s*(.*)$/
// HTML/SRC/BQ/URL/MOTION 는 메이킹 탭 자동실행용 컷별 소스 지정 필드(2026-09-08 추가)
// GTPL: GRAPHIC/CAPCUT 컷 HTML 자동 생성 지시 — 서버 scriptParserV3.js 와 반드시 동일 (2026-09-09)
// SEG: 발화 컷 세그먼트 조합("8+8+10", Veo 고정 생성단위) — app/docs/vp-dialogue-seg-spec.md §2-1
// SEGT: 세그별 발화 구간("2-8,0-3", 세그 안에서 몇 초부터 몇 초까지 말하는지) — 2026-09-12 추가,
// buildSegmentedSpokenBlock(vpDialogue.js)이 SPEAKS 줄에 "[Xs-Ys]" 구간으로 반영
// SEGP: 세그별 영문 비주얼 프롬프트("prompt1 ||| prompt2", 줄바꿈은 ⏎로 치환해 한 줄 유지) —
// 2026-09-12 추가. 있으면 ensureDialogueInVP이 세그별로 비주얼+발화를 인터리브해서 재구성.
// CPP: 세그별 화면 자막("자막1 ||| 자막2", 줄바꿈은 ⏎) — 2026-09-15 추가, 필드게이트 세그 분할
// 탭에서 세그(=클립) 슬롯마다 다른 자막을 지정. server/lib/scriptParserV3.js 와 반드시 함께 유지.
// AU: Veo 클립 프롬프트에 그대로(verbatim) 들어갈 영문 오디오 지시 — 2026-09-28 추가. 없으면
// server/lib/clipPrompt.js가 masterCode.audio(오디오: 블록)에서 결정적으로 유도한다.
// server/lib/scriptParserV3.js 와 반드시 함께 유지.
// BEAT: 서사 비트 태그(훅/긴장/반전/안정/고조/결말/시그) — 2026-10-10 추가, server/lib/scriptParserV3.js 와 함께 유지.
// EN/JP: 자막 영어/일본어 번역(DL/NR과 같은 화면에 동시 병기) — 2026-11-23 추가.
// server/lib/scriptParserV3.js 와 반드시 함께 유지.
// SCENE_A/SCENE_B: 체인지(트랜지션) 조합 생성기의 "전/후" 장면 묘사를 대본에 직접 저장 —
// 2026-12-01 성준님 지시("Scene A, Scene B 입력은 대본에서 직접 연결이 되어야 한다") 반영.
// 한 줄에 "key=value | key=value" 형식(" | "로 구분, parseSceneKV 참고). SCENE_A는 changeEffects.js
// buildRevealCut()의 sceneA(poseKo/poseEn/envEn/lightingEn)와, SCENE_B는 sceneB(outfit/env/
// lighting/outfitEn/envEn/lightingEn)+CA_BANK 룩 등록용 lookSpace/lookSeason(LK_ 코드 체계,
// [[project_ca_bank_academy]])와 동일한 키를 쓴다. server/lib/scriptParserV3.js 와 반드시 함께 유지.
const V3_MAIN_FIELD_RE = /^(SC|SP|PL|CH|DL|NR|EN|JP|CP|CPP|CT|SH|CA|MD|AC|LOOK_ID|DU|SEG|SEGT|SEGP|AU|BEAT|HTML|SRC|BQ|URL|CLIP|MOTION|GTPL|SCENE_A|SCENE_B):\s?(.*)$/

// "key=value | key=value" → { key: value, ... }. 값이 하나도 없으면 null.
// server/lib/scriptParserV3.js의 동일 함수와 반드시 함께 유지.
function parseSceneKV(raw) {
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
// 역변환(대본 다운로드 시 cut.sceneA/sceneB를 다시 SCENE_A:/SCENE_B: 줄로) — buildV3CutBlock이 씀.
function formatSceneKV(obj) {
  if (!obj) return ''
  return Object.entries(obj).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join(' | ')
}

// "8+8+10" → [8,10] 단위로만 구성된 배열(2개 이상). 형식이 안 맞거나 "auto"/빈값이면 null.
// server/lib/scriptParserV3.js 의 동일 함수와 반드시 함께 유지.
function parseSegCombo(raw) {
  const combo = String(raw || '').split('+').map(v => parseInt(v.trim(), 10)).filter(n => n === 8 || n === 10)
  return combo.length > 1 ? combo : null
}

// "prompt1 ||| prompt2"(줄바꿈은 ⏎로 치환됨) → 세그별 영문 비주얼 프롬프트 배열. 세그 개수와
// 안 맞으면 null. server/lib/scriptParserV3.js 의 동일 함수와 반드시 함께 유지.
function parseSegPrompts(raw, segCount) {
  if (!raw) return null
  const parts = String(raw).split('|||').map(s => s.trim().replace(/⏎/g, '\n'))
  if (segCount != null && parts.length !== segCount) return null
  return parts.some(p => p) ? parts : null
}
function formatSegPrompts(arr) {
  return arr.map(p => String(p || '').replace(/\n/g, '⏎')).join(' ||| ')
}

// "CLIP: <url> [@ <mm:ss|초>] [+<초>]" → { url, seekSec, durationSec }
// server/lib/scriptParserV3.js 의 parseClipField 와 동일하게 유지.
function parseClipField(raw) {
  let rest = String(raw || '').trim()
  if (!rest) return null
  let durationSec = 0, seekSec = 0
  const dm = rest.match(/\s\+\s*(\d+(?:\.\d+)?)\s*$/)
  if (dm) { durationSec = Number(dm[1]); rest = rest.slice(0, dm.index).trim() }
  const sm = rest.match(/\s@\s*(\d{1,2}(?::\d{2}){1,2}|\d+(?:\.\d+)?)\s*$/)
  if (sm) {
    const t = sm[1]
    seekSec = t.includes(':') ? t.split(':').map(Number).reduce((a, n) => a * 60 + n, 0) : Number(t)
    rest = rest.slice(0, sm.index).trim()
  }
  const url = rest.trim()
  return /^https?:\/\//i.test(url) ? { url, seekSec, durationSec } : null
}
const V3_KR_FIELD_RE = /^([A-Z]+)\(([^)]*)\):\s*(.*)$/
const V3_AUDIO_SUBFIELD_RE = /^\s+(BGM|음성|효과음|앰비언스):\s*(.*)$/
const V3_AUDIO_KEY_MAP = { BGM: 'bgm', 음성: 'voice', 효과음: 'sfx', 앰비언스: 'ambience' }

function isV3Format(raw) {
  return /KR\s*\(한글\s*컨펌본\)/.test(raw) && /^\s*SP:/m.test(raw) && /^\s*PL:/m.test(raw)
}

function parseCutHeaderMeta(headerRest) {
  const lipsync = /★\s*립싱크/.test(headerRest)
  let rest = headerRest.replace(/★\s*립싱크/g, '').trim()
  // 컷 타입 키워드는 구분자 앞([CUT N]  GRAPHIC — 훅 / 5초, v3.0 포맷) 또는
  // 뒤([CUT N] — GRAPHIC | 인트로 | 3s, v7 포맷) 어느 쪽에도 올 수 있다. 둘 다 지원한다.
  // server/lib/scriptParserV3.js의 parseCutHeaderMeta()와 반드시 동일하게 유지.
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

// 원본 텍스트를 컷 단위로 쪼개 { no, cutTitle, lipsync, mainLines, krLines, ipLines, vpLines } 배열로 반환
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
    if (!cur) continue // [CUT N] 등장 전(마스터 코드/EP.HEADER 영역)은 별도 파서에서 처리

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

// 자유 텍스트를 7종 표준 비트로 정규화 — server/lib/scriptParserV3.js의 동일 함수와 함께 유지.
const BEAT_CANON = ['훅', '긴장', '반전', '안정', '고조', '결말', '시그']
// EpisodeInfoSidebar.jsx의 BEAT_COLORS와 동일 — 리스트뷰 비트 칩 색을 체크업 탭 표시바와 맞춤.
const BEAT_COLORS = { 훅: '#60a5fa', 긴장: '#fbbf24', 반전: '#f472b6', 안정: '#94a3b8', 고조: '#f97316', 결말: '#34d399', 시그: '#a78bfa' }
const BEAT_ALIASES = {
  훅: /훅|hook/i, 긴장: /긴장|tension/i, 반전: /반전|twist/i, 안정: /안정|calm|stable/i,
  고조: /고조|climax|build/i, 결말: /결말|엔딩|ending/i, 시그: /시그|signature|시그니쳐|시그니처/i,
}
function normalizeBeat(raw) {
  const t = String(raw || '').trim()
  if (!t) return ''
  for (const canon of BEAT_CANON) if (BEAT_ALIASES[canon].test(t)) return canon
  return ''
}
// 컷 배열의 비트 구성 점검 — 훅·고조·결말 필수, 시그 권장. server 사본과 동일 로직.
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

function pipelineCodeToCutType(plCode) {
  const p = (plCode || '').toUpperCase()
  if (p.startsWith('BR_')) return 'BROLL'
  if (p.startsWith('GR_')) return 'GRAPHIC'
  if (p.startsWith('CC_')) return 'CAPCUT'
  if (p.startsWith('PIP_')) return 'PIP'
  return 'YEORI' // YR_VD, YR_IM 등
}

// server/lib/scriptParserV3.js의 inferCutType()과 반드시 동일하게 유지할 것.
// IG_RL 등 인스타 콘텐츠는 PL이 항상 "IG_RL" 하나뿐이라 PL만으로는 CapCut 직접제작 컷(텍스트
// 훅/DM 목업 등)을 구분 못 함 — IP에 "이미지 생성 불필요"가 명시되면 PL보다 우선해 CAPCUT으로 분류.
function inferCutType(plCode, ip, headerType, ctField) {
  const TYPES = ['GRAPHIC', 'CAPCUT', 'BROLL', 'YEORI', 'PIP']
  // 1순위: 컷 헤더에 타입 명시 ([CUT N] — GRAPHIC | …  또는  [CUT N]  GRAPHIC — …)
  if (TYPES.includes(headerType)) return headerType
  // 2순위: CT: 필드 명시 (v7 포맷은 컷마다 CT: 로 타입을 박아준다)
  const ct = String(ctField || '').trim().toUpperCase()
  if (TYPES.includes(ct)) return ct
  // 3순위: IP 섹션 마커 — "GRAPHIC 타입 — …" / "이미지 생성 불필요"
  const ipM = String(ip || '').match(/\b(GRAPHIC|CAPCUT|BROLL)\s*타입\b/i)
  if (ipM) return ipM[1].toUpperCase()
  if (/이미지\s*생성\s*불필요/.test(ip || '')) return 'CAPCUT'
  // 4순위: PL 코드 접두사
  return pipelineCodeToCutType(plCode)
}

// PL이 인스타그램 콘텐츠 코드(IG_FD/IG_RL/IG_PT/IG_ST)면 어느 downloads/insta/{content}/
// 하위로 라우팅할지 반환. cutType(위 함수, G2~G5 실행여부를 좌우)과는 완전히 별개 축 —
// 저장 경로·생성 비율만 결정하고 G-단계 스킵 여부에는 관여하지 않는다.
export function pipelineCodeToInstaContent(plCode) {
  const map = { IG_FD: 'FD', IG_RL: 'RL', IG_PT: 'PT', IG_ST: 'ST' }
  return map[(plCode || '').toUpperCase()] || null
}

// ── 실내 거주공간 신발 자동 배제 "장치" (2026-09-15) ────────────────────
// 룰셋 문구(YEORI_RULESET)만으로는 Claude가 매번 지키리라는 보장이 없다 — 실측: 이 지시가
// 룰셋에 없던 시절 생성된 컷은 영문 프롬프트에 "white low-top sneakers" 같은 신발이 직접
// 명시돼 있었음(서구권 스톡사진 관성 기본값). 캐릭터 LOOK 프롬프트 자체를 고치는 건 다른
// 컷의 일관성을 깨뜨릴 위험이 있어(사용자 판단) 그건 건드리지 않고, 대신 대본 파싱 직후
// 결정적으로 검사·보정한다: 한글 장면/액션 텍스트가 "실내 거주공간 캐주얼"을 가리키고
// 신발이 의도된 연출(하이힐=페르소나 등)이라는 신호가 없으면 영문 프롬프트에서 신발 관련
// 절을 제거하고 맨발/양말 지시문을 덧붙인다. server/lib/scriptParserV3.js와 동일하게 유지.
const INDOOR_HOME_RE = /집|소파|거실|침실|침대|원룸|자취방|욕실|화장실|주방|부엌/
// 2026-11-17(성준님 실측, IG_R09): "집 앞 편의점"처럼 공공 판매시설이 "집"이라는 단어와 같은
// 장면 텍스트에 섞여 있으면 INDOOR_HOME_RE가 오매칭해서, 편의점 내부인데 서여리가 양말만
// 신고 들어온 것처럼 연출됐다. 편의점·마트 등 "누구나 신발 신고 드나드는 공공 실내 판매·
// 서비스 시설" 키워드가 있으면 "집" 매칭과 무관하게 이 가드 자체를 건너뛴다.
// server/lib/scriptParserV3.js와 동일하게 유지.
// ── 서여리 캐릭터 일관성 — 표준화된 필수 문구 (2026-11-17, 성준님 지시: "어떤 문구든 표준화
// 설정을 하면 된다, 이후 개선·변동 때 일괄 개편 가능하게") ───────────────────────────────
// IG_R09에서 이 중 2개가 룰셋 교정 전 구버전 그대로 생성돼 나온 게 발견됨(§①과 어긋남) — 손으로
// 여러 군데(룰셋 지시문·체크리스트·FULLBODY 샷타입 설명 등) 따로 타이핑해두면 한쪽만 고치고
// 나머지를 깜빡하는 일이 반복된다. 이제 이 5개 상수가 유일한 출처 — YEORI_RULESET 템플릿
// 안에서 전부 ${}로 참조해서 쓰고, 다음에 문구를 바꿀 땐 여기만 고치면 전체에 반영된다.
// app/yeori_ruleset_v1.4.md §①과 반드시 동일하게 유지할 것.
const YEORI_HAIR_PHRASE = 'long wavy dark brown hair / NOT short'
const YEORI_SKIN_PHRASE = 'natural-finish makeup, skin looking soft and real rather than airbrushed, gentle healthy sheen'
const YEORI_SKIN_AVOID = 'avoid: acne, blemishes, redness, rough skin'
const YEORI_NECKLACE_PHRASE = 'delicate gold necklace'
// v1.4.6(2026-10-12) 강화 버전 — 이전의 약한 버전("K-model proportions, very small face,
// long slim legs")은 IG_R08 CUT6 실측에서 평범한 체형으로 나와 이 버전으로 교체됨.
const YEORI_BODY_PROPORTION_PHRASE = '1:8 head-to-body ratio, supermodel body proportions, model-like slim waist, K-model proportions, small face, long legs, slender figure'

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
// 룰셋의 "배경 인물은 허용하되 개입만 금지" boilerplate는 카페·거리 같은 공용 공간용인데,
// 대본 생성이 모든 컷에 무차별로 붙이다 보니 서여리 집 소파 같은 "지정된 인물만 있어야 하는
// 사적 공간"에도 그대로 붙어 모델이 불필요한 배경 인물을 만들어냄(사용자 실측 지적: "소파 뒤에
// 배경인물들이 사적인 공간에 있다는 것도 이상하다... 서여리와 한지아만 있어야 할 설정인데").
// CH 필드가 지정 캐릭터(YR_*/HJ_* 등)만으로 구성되고 BG/CROWD/EXTRA 같은 엑스트라 마커가 없는
// 컷이면 "배경 인물 허용" 문구를 "지정 인물만, 빈 배경" 문구로 바꿔친다.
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
// 성준님 실측(IG_R14 CUT4): IP가 "same outfits as the previous cut"라고만 쓰고 CUT2/CUT3처럼
// 캐릭터별 복장을 괄호로 다시 명시하는 절("The woman on the right (..., cropped ivory-cream
// puffer jacket, ... — the same woman as in the previous cut)")이 없으면, 이미지 생성 쪽은
// 얼굴 레퍼런스만 들고 있어 실제 의상을 알 길이 없어 매번 다른 옷을 지어냈다(올리브 롱코트,
// 민소매 등 완전히 다른 복장코드로 3장 다 제각각 생성됨, finishReason은 매번 정상 STOP이라
// 레퍼런스/파이프라인 버그가 아니라 대본 쪽 누락이었음). 직전에 같은 CH(캐릭터 조합)로 복장을
// 구체적으로 명시한 컷의 문구를 그대로 이어붙여 "같은 복장"이 실제로 의미를 갖게 만든다.
// server/lib/scriptParserV3.js와 동일하게 유지.
const OUTFIT_CONTINUITY_RE = /same\s+outfits?\s+as\s+the\s+previous\s+cut/i
const OUTFIT_DESCRIPTOR_TEST_RE = /The woman on the (?:left|right) \([^)]*\)/i
const OUTFIT_DESCRIPTOR_MATCH_RE = /The woman on the (?:left|right) \([^)]*\)/gi
// 괄호 안 물리묘사+의상만 뽑는다(그 뒤에 오는 ": <이 컷만의 동작>" 절은 재사용하면 새 장면의
// 행동 묘사와 모순되므로 일부러 버린다) — 어떤 행동을 할지는 이미 IP 본문 서두에 이미 있다.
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

// 나레이션 컷 "무발화" 지시 강화 (server/lib/scriptParserV3.js와 동일 유지, 2026-10-13 추가)
const SILENT_FILM_ADDENDUM = 'NO dialogue. NO speaking. NO lip movement. MOUTH STAYS CLOSED. SILENT FILM.'
// 2026-11-18(IG_R10 실측, server/lib/scriptParserV3.js와 동일 유지): ⑬-4(V.O. 영상 내장 생성,
// v1.4.7 2026-11-15) VP는 "Add an off-screen voice-over narration (V.O. ...)"로 Flow가 음성을
// 직접 생성하게 지시하는데, 이 가드가 SILENT FILM을 또 붙이면 서로 모순되는 지시가 된다.
// "off-screen"도 포함 — CUT3류(화면엔 안 나오고 목소리만 출연하는 조연) 대사 VP는 "voice-over"/
// "V.O."란 단어 없이 "a close friend's voice (off-screen, ...) says in Korean"처럼 쓰기 때문
// (2026-11-18, IG_R09 CUT3로 재확인, server/lib/scriptParserV3.js와 동일 유지).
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
  // applyOutfitContinuityGuard가 다음 컷에 빌려줄 선례. server/lib/scriptParserV3.js와 동일.
  const outfitDescriptorsByCh = {}

  return rawCuts.map(rc => {
    const { fields, audio } = parseV3MainBlock(rc.mainLines)
    const kr = parseV3KrBlock(rc.krLines)
    // BROLL·GRAPHIC 컷은 "IP / VP" 한 섹션에 소스 안내를 적는다 — 별도 IP/VP 가 비면 이걸 쓴다.
    const ipvp = joinTrimmedLines(rc.ipvpLines || [])
    const ip = joinTrimmedLines(rc.ipLines) || ipvp
    const vp = joinTrimmedLines(rc.vpLines) || ipvp

    // ── 메이킹 탭 자동실행용 컷별 소스 지정 (server/lib/scriptParserV3.js와 동일 유지) ──
    // 명시 필드(HTML:/SRC:/BQ:/URL:/MOTION:) 우선, 없으면 IP/VP 자유텍스트 관용 표기에서 유추
    const _ipvpText = `${ip}\n${vp}\n${ipvp}`
    const htmlFile = String(fields.HTML || '').trim()
      || (_ipvpText.match(/(?:파일|file)\s*[:：]\s*(\S+\.html?)/i)?.[1] || '')
    const sourcePath = String(fields.SRC || '').trim()
      || (_ipvpText.match(/저장\s*경로\s*[:：]\s*(\S.*?\.(?:mp4|mov|mkv|webm|m4v|png|jpg|jpeg))/i)?.[1]?.trim() || '')
    const brollQuery = String(fields.BQ || '').trim()
    const brollUrl = String(fields.URL || '').trim()
    const cutMotion = String(fields.MOTION || '').trim()
    const graphicTemplate = String(fields.GTPL || '').trim()   // 서브라인 3-1
    // CLIP: 웹 영상 한 구간을 screen-scenario 화면녹화로 (⚠️ 공정이용 전제)
    const clip = parseClipField(fields.CLIP)

    const shCode = fields.SH || ''
    const firstSh = shCode.split(/[→>]/)[0].trim()
    const dl = fields.DL && fields.DL !== '없음' ? fields.DL : ''
    const nr = fields.NR && fields.NR !== '없음' ? fields.NR : ''
    // EN/JP: DL(대사) 또는 NR(나레이션)의 번역 — 화면 자막 병기용, CP(손글씨 오버레이)와 별개.
    // server/lib/scriptParserV3.js와 동일 규칙 — 반드시 함께 유지.
    const subtitleEn = fields.EN && fields.EN !== '없음' ? fields.EN.trim() : ''
    const subtitleJa = fields.JP && fields.JP !== '없음' ? fields.JP.trim() : ''
    // CP(자막): 컷 대본 단계에서 정의하는 손글씨 오버레이 텍스트(순수 텍스트).
    // server/lib/scriptParserV3.js와 동일 규칙 — 반드시 함께 유지.
    const cp = fields.CP && !['없음', '(작성 필요)'].includes(fields.CP.trim()) ? fields.CP.trim() : ''
    const cutType = inferCutType(fields.PL, ip, rc.headerType, fields.CT)
    // 실내 가드 감지용 텍스트 — SC(장면) 필드엔 '소파'/'거실' 같은 공간 키워드가 없어도 KR
    // 확인 SP(공간) 필드엔 있을 수 있어(CUT7/9에서 실측 발견, 2026-09-17 — ECU/MCU 샷이라
    // SC엔 "서여리 ECU. ..."처럼 앵글만 적고, 공간 설명은 kr.SP에만 있었음) 둘 다 합쳐서
    // 검사해야 놓치지 않는다. sceneKr은 정규식 검사에만 쓰이고 출력 텍스트엔 안 들어가므로
    // 이렇게 합쳐도 안전함.
    const spaceDetectionText = `${fields.SC || ''} ${kr.SP || ''}`
    const barefootGuarded = applyIndoorBarefootGuard(spaceDetectionText, kr.AC, ip, vp)
    const castGuarded = applyPrivateCastGuard(spaceDetectionText, fields.CH, barefootGuarded.ip, barefootGuarded.vp)
    const chKey = (fields.CH || '').trim()
    const outfitGuardedIp = applyOutfitContinuityGuard(castGuarded.ip, outfitDescriptorsByCh[chKey])
    const freshOutfitDescriptors = extractOutfitDescriptors(outfitGuardedIp)
    if (freshOutfitDescriptors) outfitDescriptorsByCh[chKey] = freshOutfitDescriptors
    const silentGuardedVp = applyNarrationSilentGuard(dl, nr, castGuarded.vp)
    const beatVal = normalizeBeat(fields.BEAT)
    // 2026-11-18(IG_R10 실측, server/lib/scriptParserV3.js와 동일 유지): voiceSource를 사람이
    // 따로 표시해두는 값으로 두면 대본을 다시 파싱할 때마다 날아간다 — VP 문구가 이미
    // off-screen voice-over(V.O.)를 명시하는지로 매번 다시 판정해 재파싱에도 안 틀어지게 한다.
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
      narration: nr,
      subtitle: cp,
      subtitleEn,
      subtitleJa,
      imagePrompt: outfitGuardedIp,
      videoPrompt: silentGuardedVp,
      ...(voiceSource ? { voiceSource } : {}),
      duration: parseInt(fields.DU, 10) || 8,
      shotType: MASTER_CLOSEUP_SHOTS.has(firstSh) ? 'CLOSEUP' : 'FULLBODY',
      cutType,
      // 2026-10-15: 전엔 항상 'NORMAL'로 고정해서, 대본에 BEAT: 시그 로 이미 표시해 둔 컷도
      // 사람이 상세편집에서 SIGNATURE 버튼을 따로 눌러야만 ✨ 표시가 붙었다(성준님 리포트:
      // "시그 표시가 현재는 수동"). 같은 줄에서 이미 파싱하는 BEAT 태그를 그대로 기본값으로
      // 반영 — 그래도 사람이 버튼으로 바로잡을 수 있는 건 그대로(기본값일 뿐, 강제 아님).
      cutMark: beatVal === '시그' ? 'SIGNATURE' : 'NORMAL',
      beat: beatVal,
      ...(parseSegCombo(fields.SEG) ? { segments: parseSegCombo(fields.SEG) } : {}),
      ...(fields.SEGT && parseSegTiming(fields.SEGT, (parseSegCombo(fields.SEG) || []).length) ? { segTiming: parseSegTiming(fields.SEGT, (parseSegCombo(fields.SEG) || []).length) } : {}),
      ...(fields.SEGP && parseSegPrompts(fields.SEGP, (parseSegCombo(fields.SEG) || []).length) ? { segPrompts: parseSegPrompts(fields.SEGP, (parseSegCombo(fields.SEG) || []).length) } : {}),
      ...(fields.CPP && parseSegPrompts(fields.CPP, (parseSegCombo(fields.SEG) || []).length) ? { subtitleSegments: parseSegPrompts(fields.CPP, (parseSegCombo(fields.SEG) || []).length) } : {}),
      // AU: server/lib/clipPrompt.js buildAudioParagraph()가 verbatim으로 쓴다 — 위와 동일 규칙.
      ...(fields.AU && parseSegPrompts(fields.AU, (parseSegCombo(fields.SEG) || []).length) ? { audioPrompts: parseSegPrompts(fields.AU, (parseSegCombo(fields.SEG) || []).length) } : {}),
      ...(fields.AU ? { audioNote: fields.AU } : {}),
      // server/lib/scriptParserV3.js와 반드시 동일하게 유지 — PIP_VD 컷 전용 필드.
      // pipTarget은 이 파일의 기존 PIP 메커니즘(수동 입력 필드, cutType === 'PIP' 케이스)과
      // 같은 필드명 — 별개로 두지 않고 그대로 재사용.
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
      // 하지 않게 하기 위함. server/lib/scriptParserV3.js 와 반드시 함께 유지. 값이 있을 때만 실음.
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

// 마스터 코드 / EP.HEADER 글로벌 블록(====으로 감싼 부분) — 컷별 파서와 별개로
// 에피소드 단위 메타로 보관해둔다(2단계 사이드바 표시용, 현재는 원문 그대로 저장만)
export function parseV3GlobalHeader(raw) {
  // "마스터 코드" 제목 줄 바로 다음 줄이 코드 본문(중간에 ==== 구분선 없음),
  // EP.HEADER는 제목과 본문 사이에 ==== 구분선이 하나 더 있어 패턴이 다르다.
  const mcMatch = raw.match(/마스터\s*코드\s*\n([^\n=][^\n]*)/)
  const masterCode = mcMatch ? mcMatch[1].trim() : ''
  const headerMatch = raw.match(/EP\.HEADER\s*\n={10,}\s*\n([\s\S]*?)\n={10,}/)
  const epHeaderRaw = headerMatch ? headerMatch[1].trim() : ''
  return { masterCode, epHeaderRaw }
}

// 마지막 [CUT N] 블록 뒤에 붙는 자유형식 섹션([엔딩 카드]/[캡션]/[해시태그]/[고정 댓글]/[체크] 등) —
// 컷 단위 구조(SC/DL/NR/…)로 파싱되지 않고 cuts 배열 밖에 남는 텍스트라, 지금까지 파일을
// 불러왔다가 "대본 다운로드"로 다시 내보내면 buildV3ScriptText가 cuts만 직렬화해서 통째로
// 사라졌다(2026-11-23 성준님 지적: "대본 다운 시 엔딩카드 문구가 누락"). 업로드 시점에 원문
// 그대로 떼어 episode.scriptTailRaw에 보관해뒀다가, 다운로드 때 그대로 다시 붙여 넣는다.
function extractScriptTail(raw) {
  if (!raw) return ''
  const cutHeaderRe = /^\[CUT\s+\d+\]/gm
  let lastIdx = -1, m
  while ((m = cutHeaderRe.exec(raw))) lastIdx = m.index
  if (lastIdx === -1) return ''
  const rest = raw.slice(lastIdx)
  // "[CUT N]"이 아닌 다음 대괄호 섹션 헤더(줄 맨앞)부터가 꼬리 섹션의 시작.
  const tailMatch = rest.match(/^\[(?!CUT\s)[^\]]+\]/m)
  if (!tailMatch) return ''
  return rest.slice(rest.indexOf(tailMatch[0])).trim()
}

// ── Claude 수정 요청(handleRevision)용 — v3 필드 어휘로 컷 직렬화 / 응답 병합 ──
// 옛 "씬:/액션:/샷 타입:" 포맷 대신 v3 코드 필드(SP/PL/SH/CA/MD/AC)와 메이킹 소스
// 필드(CT/HTML/GTPL/SRC/URL/BQ/CLIP/MOTION)를 그대로 주고받아, 코드·자동화 필드까지
// 수정 요청으로 편집 가능하게 한다. 응답 파싱은 v3 파서(splitV3Cuts+parseV3MainBlock) 재사용.
function serializeCutForRevision(c) {
  const m = c.masterCode || {}
  const L = [`[CUT ${c.no}]${c.cutTitle ? `  ${c.cutTitle}` : ''}`]
  L.push(`SC: ${c.scene || ''}`)
  L.push(`SP: ${m.sp || ''}`)
  L.push(`PL: ${m.pl || ''}`)
  L.push(`CH: ${m.ch || c.character || '서여리'}`)
  L.push(`DL: ${c.dialogue || '없음'}`)
  L.push(`NR: ${c.narration || '없음'}`)
  L.push(`EN: ${c.subtitleEn || '없음'}`)
  L.push(`JP: ${c.subtitleJa || '없음'}`)
  L.push(`CP: ${c.subtitle || '없음'}`)
  L.push(`SH: ${m.sh || ''}`)
  L.push(`CA: ${m.ca || ''}`)
  L.push(`MD: ${m.md || ''}`)
  L.push(`AC: ${m.ac || ''}`)
  L.push(`DU: ${c.duration || 8}`)
  if (c.audioNote) L.push(`AU: ${c.audioNote}`)
  if (Array.isArray(c.segments) && c.segments.length > 1) {
    L.push(`SEG: ${c.segments.join('+')}`)
    if (Array.isArray(c.segTiming) && c.segTiming.length === c.segments.length) {
      L.push(`SEGT: ${c.segTiming.map(t => Array.isArray(t) ? `${t[0]}-${t[1]}` : '').join(',')}`)
    }
    if (Array.isArray(c.segPrompts) && c.segPrompts.length === c.segments.length) {
      L.push(`SEGP: ${formatSegPrompts(c.segPrompts)}`)
    }
    if (Array.isArray(c.subtitleSegments) && c.subtitleSegments.length === c.segments.length) {
      L.push(`CPP: ${formatSegPrompts(c.subtitleSegments)}`)
    }
  }
  L.push(`CT: ${c.cutType || 'YEORI'}`)
  if (c.htmlFile) L.push(`HTML: ${c.htmlFile}`)
  if (c.graphicTemplate) L.push(`GTPL: ${c.graphicTemplate}`)
  if (c.sourcePath) L.push(`SRC: ${c.sourcePath}`)
  if (c.brollUrl) L.push(`URL: ${c.brollUrl}`)
  if (c.brollQuery) L.push(`BQ: ${c.brollQuery}`)
  if (c.clipUrl) L.push(`CLIP: ${c.clipUrl}${c.clipSeek ? ` @ ${c.clipSeek}` : ''}${c.clipDuration ? ` +${c.clipDuration}` : ''}`)
  if (c.motion) L.push(`MOTION: ${c.motion}`)
  return L.join('\n')
}

// v3 메인블록 파싱 결과(fields) → dispatch UPDATE_CUT 용 patch. original 은 masterCode 병합용.
function v3RevisionPatch(fields, original) {
  const p = {}
  const mc = { ...(original.masterCode || {}) }
  let mcTouched = false
  const isBlank = (v) => v == null || String(v).trim() === ''
  const clr = (v) => /^(없음|\(작성 필요\))$/.test(String(v).trim())
  const setMc = (k, v) => { if (!isBlank(v)) { mc[k] = String(v).trim(); mcTouched = true } }

  if (fields.SC != null) p.scene = fields.SC
  if (fields.DL != null) p.dialogue = clr(fields.DL) ? '' : fields.DL
  if (fields.NR != null) p.narration = clr(fields.NR) ? '' : fields.NR
  if (fields.EN != null) p.subtitleEn = clr(fields.EN) ? '' : fields.EN
  if (fields.JP != null) p.subtitleJa = clr(fields.JP) ? '' : fields.JP
  if (fields.CP != null) p.subtitle = clr(fields.CP) ? '' : fields.CP
  if (fields.DU != null) { const d = parseInt(fields.DU, 10); if (d) p.duration = d }
  if (fields.AU != null) p.audioNote = clr(fields.AU) || isBlank(fields.AU) ? '' : fields.AU.trim()
  // SEG: "8+8+10" → segments 배열. 없거나 "auto"/형식불량이면 그동안 있던 세그 지정을 지운다
  // (필드가 아예 없던 컷이면 fields.SEG 도 undefined 라 이 분기 자체를 안 탐 — 기존 값 유지).
  if (fields.SEG != null) p.segments = parseSegCombo(fields.SEG) || undefined
  // SEGT: "2-8,0-3" → segTiming([[시작,끝]|null,...]). 세그 개수(방금 위에서 갱신됐거나 기존값)와
  // 맞아야 유효 — 안 맞으면 무시(구간 미지정 기본 동작으로 폴백).
  if (fields.SEGT != null) {
    const segCount = (p.segments || original.segments || []).length
    p.segTiming = parseSegTiming(fields.SEGT, segCount) || undefined
  }
  // SEGP: "prompt1 ||| prompt2" → segPrompts(세그별 영문 비주얼 프롬프트 배열).
  if (fields.SEGP != null) {
    const segCount = (p.segments || original.segments || []).length
    p.segPrompts = parseSegPrompts(fields.SEGP, segCount) || undefined
  }
  // CPP: "자막1 ||| 자막2" → subtitleSegments(세그별 화면 자막 배열). VideoTab이 클립 개수와
  // 이 배열 길이를 맞춰 클립별 자막칸을 자동으로 채우는 데 씀.
  if (fields.CPP != null) {
    const segCount = (p.segments || original.segments || []).length
    p.subtitleSegments = parseSegPrompts(fields.CPP, segCount) || undefined
  }
  if (fields.CT != null) { const t = fields.CT.trim().toUpperCase(); if (['YEORI', 'BROLL', 'GRAPHIC', 'CAPCUT', 'PIP'].includes(t)) p.cutType = t }
  if (!isBlank(fields.SH)) {
    setMc('sh', fields.SH)
    p.shotType = MASTER_CLOSEUP_SHOTS.has(fields.SH.split(/[→>]/)[0].trim()) ? 'CLOSEUP' : 'FULLBODY'
  }
  setMc('sp', fields.SP); setMc('pl', fields.PL); setMc('ch', fields.CH)
  setMc('ca', fields.CA); setMc('md', fields.MD); setMc('ac', fields.AC); setMc('lookId', fields.LOOK_ID)
  if (!isBlank(fields.CH)) p.character = fields.CH.trim()

  if (fields.HTML != null) p.htmlFile = fields.HTML.trim()
  if (fields.GTPL != null) p.graphicTemplate = fields.GTPL.trim()
  if (fields.SRC != null) p.sourcePath = fields.SRC.trim()
  if (fields.URL != null) p.brollUrl = fields.URL.trim()
  if (fields.BQ != null) p.brollQuery = fields.BQ.trim()
  if (fields.MOTION != null) p.motion = fields.MOTION.trim()
  if (fields.CLIP != null) {
    const clip = parseClipField(fields.CLIP)
    if (clip) { p.clipUrl = clip.url; p.clipSeek = clip.seekSec; p.clipDuration = clip.durationSec }
  }
  if (mcTouched) p.masterCode = mc
  return p
}

// cuts 배열 -> v3 표준 포맷 텍스트 (다운로드용, parseCutsV3로 다시 읽을 수 있게 대칭 유지)
// 컷 하나를 v3 스크립트 텍스트 블록("[CUT N] ... VP 섹션"까지)으로 직렬화 — buildV3ScriptText가
// 전체 대본을 이어붙일 때 쓰는 것과 동일 로직을 단일 컷 단위로도 쓸 수 있게 분리(2026-11-08,
// RetentionHookTab의 "끼워넣기" 기능이 새 컷 하나만 이 포맷으로 렌더링해 /api/insert-cut에 보냄).
export function buildV3CutBlock(c) {
  const sep = '━'.repeat(24)
  const mc = c.masterCode || {}
    const audio = mc.audio || {}
    const kr = mc.kr || {}
    const titlePart = c.cutTitle ? ` ${mc.pl || ''} — ${c.cutTitle} / ${c.duration || 8}초${c.lipsync ? '  ★립싱크' : ''}` : ` ${mc.pl || ''} / ${c.duration || 8}초`
    const lines = [
      sep,
      `[CUT ${c.no}] ${titlePart}`,
      sep,
      `SC: ${c.scene || ''}`,
      `SP: ${mc.sp || ''}`,
      `PL: ${mc.pl || ''}`,
      `CH: ${mc.ch || ''}`,
      `DL: ${c.dialogue || '없음'}`,
      `NR: ${c.narration || '없음'}`,
      `EN: ${c.subtitleEn || '없음'}`,
      `JP: ${c.subtitleJa || '없음'}`,
      `CP: ${c.subtitle || '없음'}`,
      `SH: ${mc.sh || ''}`,
      `CA: ${mc.ca || ''}`,
      `MD: ${mc.md || ''}`,
      `AC: ${mc.ac || ''}`,
      `LOOK_ID: ${mc.lookId || ''}`,
      `DU: ${c.duration || 8}`,
      // AU: audioPrompts(클립별 "|||" 분할)가 세그 수와 맞으면 그걸, 아니면 audioNote(컷 전체
      // 공통 한 줄) — 겹치면 파싱 시 나중 줄이 이기므로 한 줄만 쓴다.
      ...(Array.isArray(c.segments) && c.segments.length > 1 && Array.isArray(c.audioPrompts) && c.audioPrompts.length === c.segments.length
        ? [`AU: ${formatSegPrompts(c.audioPrompts)}`] : c.audioNote ? [`AU: ${c.audioNote}`] : []),
      ...(Array.isArray(c.segments) && c.segments.length > 1 ? [`SEG: ${c.segments.join('+')}`] : []),
      ...(Array.isArray(c.segments) && c.segments.length > 1 && Array.isArray(c.segTiming) && c.segTiming.length === c.segments.length
        ? [`SEGT: ${c.segTiming.map(t => Array.isArray(t) ? `${t[0]}-${t[1]}` : '').join(',')}`] : []),
      ...(Array.isArray(c.segments) && c.segments.length > 1 && Array.isArray(c.segPrompts) && c.segPrompts.length === c.segments.length
        ? [`SEGP: ${formatSegPrompts(c.segPrompts)}`] : []),
      ...(Array.isArray(c.segments) && c.segments.length > 1 && Array.isArray(c.subtitleSegments) && c.subtitleSegments.length === c.segments.length
        ? [`CPP: ${formatSegPrompts(c.subtitleSegments)}`] : []),
      ...(c.htmlFile ? [`HTML: ${c.htmlFile}`] : []),
      ...(c.sourcePath ? [`SRC: ${c.sourcePath}`] : []),
      ...(c.brollQuery ? [`BQ: ${c.brollQuery}`] : []),
      ...(c.brollUrl ? [`URL: ${c.brollUrl}`] : []),
      ...(c.clipUrl ? [`CLIP: ${c.clipUrl}${c.clipSeek ? ` @ ${c.clipSeek}` : ''}${c.clipDuration ? ` +${c.clipDuration}` : ''}`] : []),
      ...(c.motion ? [`MOTION: ${c.motion}`] : []),
      ...(c.graphicTemplate ? [`GTPL: ${c.graphicTemplate}`] : []),
      ...(c.sceneA ? [`SCENE_A: ${formatSceneKV(c.sceneA)}`] : []),
      ...(c.sceneB ? [`SCENE_B: ${formatSceneKV(c.sceneB)}`] : []),
      '오디오:',
      `  BGM: ${audio.bgm || ''}`,
      `  음성: ${audio.voice || ''}`,
      `  효과음: ${audio.sfx || ''}`,
      `  앰비언스: ${audio.ambience || ''}`,
      '',
      sep,
      'KR (한글 컨펌본)',
      sep,
      `SP(장소):     ${kr.sp || ''}`,
      `CH(캐릭터):   ${kr.ch || ''}`,
      `SH(샷):       ${kr.sh || ''}`,
      `CA(카메라):   ${kr.ca || ''}`,
      `AC(동작):     ${kr.ac || ''}`,
      `MD(감정):     ${kr.md || ''}`,
      `DL(대사):     ${c.dialogue || ''}`,
      `NR(나레이션): ${c.narration || ''}`,
      `CP(자막):     ${c.subtitle || ''}`,
      '',
      sep,
      'IP (이미지 프롬프트)',
      sep,
      c.imagePrompt || '',
      '',
      sep,
      'VP (영상 프롬프트)',
      sep,
      // 발화 컷은 VP 에 실제 대사/나레이션 텍스트를 명시(멱등) — vp-dialogue-seg-spec.md 1단계
      ensureDialogueInVP(c) || '',
      sep,
    ]
    return lines.join('\n')
}

export function buildV3ScriptText(cuts, episode) {
  const eq = '='.repeat(64)
  const blocks = cuts.map(buildV3CutBlock)

  const header = [
    eq,
    '마스터 코드',
    episode?.masterCode || '(미지정)',
    eq,
    'EP.HEADER',
    eq,
    episode?.epHeaderRaw || `EP    : ${episode?.title || ''}`,
    eq,
  ].join('\n')

  const body = `${header}\n\n\n${blocks.join('\n\n\n')}\n`
  const tail = String(episode?.scriptTailRaw || '').trim()
  return tail ? `${body}${eq}\n\n\n${tail}\n` : body
}

// 2026-11-24 — 대본 다운로드 시 [엔딩 카드] 섹션을 영상 탭에서 실제로 쓰이고 있는 최신 값
// (reel-overrides _style.endCard.textKr/En/Ja/Bottom)으로 갈아끼운다. scriptTailRaw는 "맨 처음
// 업로드/생성된 시점의 스냅샷"이라, 그 뒤 영상 탭에서 엔딩 카드 문구를 고쳐도 다운로드 파일엔
// 반영이 안 돼 "최종본 전체 내용을 텍스트로 확인할 수 없는" 문제가 있었다(성준님 지적) — 이
// 함수가 다운로드 직전에 그 간극을 메운다. 값이 하나도 없으면(아직 영상 탭에서 안 건드린
// 경우) tailRaw를 그대로 둔다 — 원본(또는 AI가 막 생성한 값)이 이미 최신이므로 손댈 필요 없음.
export function spliceEndCardIntoTail(tailRaw, ec) {
  const parts = [
    ec?.textKr && `KR: ${ec.textKr.trim()}`,
    ec?.textEn && `EN: ${ec.textEn.trim()}`,
    ec?.textJa && `JP: ${ec.textJa.trim()}`,
    ec?.textBottom && `하단: ${ec.textBottom.trim()}`,
  ].filter(Boolean)
  if (!parts.length) return tailRaw
  const block = `[엔딩 카드] (마지막 2~3초, 오버레이, 엔딩 B)\n${parts.join('\n')}`
  const raw = String(tailRaw || '')
  const re = /\[엔딩\s*카드\][^\n]*\n[\s\S]*?(?=\n\s*\[[^\]]+\]\s*\n|$)/
  if (re.test(raw)) return raw.replace(re, block)
  return raw.trim() ? `${block}\n\n${raw.trim()}` : block
}

// 2026-11-24 — 시작 카드(온스크린 자막) 버전. 엔딩 카드와 달리 트레일링 섹션이 아니라 첫
// [CUT N] 블록 "안쪽"에 있는 한 줄(OSD(...))이라, 트레일링 텍스트가 아니라 조립된 본문
// 전체(buildV3ScriptText 결과)에 대고 그 줄만 찾아 바꾸거나(없으면) 첫 컷 헤더 바로 다음에
// 끼워 넣는다.
export function spliceStartCardIntoBody(text, sc) {
  const en = String(sc?.textEn || '').trim()
  const ja = String(sc?.textJa || '').trim()
  if (!en && !ja) return text
  const line = `OSD(첫 3초 온스크린 텍스트): ${[en && `EN "${en}"`, ja && `JP "${ja}"`].filter(Boolean).join(' / ')}`
  const body = String(text || '')
  const re = /^OSD\([^)]*\)\s*[:：].*$/m
  if (re.test(body)) return body.replace(re, line)
  const m = body.match(/^\[CUT\s*\d+\][^\n]*\n/m)
  if (!m) return body
  const idx = m.index + m[0].length
  return body.slice(0, idx) + line + '\n' + body.slice(idx)
}

export default function ScriptGenTab() {
  const { state, dispatch, flushSave } = useApp()
  const codebook = useCodebook()   // 코드 한글 풀이·레퍼런스(scripts/codebook.json)
  const { episode, scriptRaw, cuts, apiKeys, episodes, activeEpisodeId } = state
  // episode.code(3차 정식 필드) 우선, 레거시 에피소드는 과도기 방식(번호)으로 대체.
  // 활성 에피소드 하나만 다루는 곳은 이 값을 쓰고, 에피소드 목록처럼 여러 에피소드를
  // 동시에 순회하는 곳(아래 epCuts 관련 두 군데)은 반드시 각 ep 자신의 코드를 써야 함 —
  // 안 그러면 다른 에피소드끼리 같은 컷 번호의 G1 상태를 서로 덮어써서 보여주는 버그가 남.
  const episodeCode = resolveEpisodeCode(episode)
  // 대본 EP.HEADER의 "EP: LF_T01" 값 — 에피소드 코드를 대본 기준으로 맞출 때 쓴다
  const epHeaderCode = (() => {
    const m = String(episode?.epHeaderRaw || '').match(/^\s*EP\s*:\s*(\S+)/mi)
    return m ? m[1].trim().toUpperCase() : ''
  })()
  const derivedCode = formatEpisodeCode(episode?.contentType || 'LF', episode?.number)

  // 에피소드 코드 입력 — 전역 유일해야 함(downloads/episodes/{code}/ 폴더 키).
  // 로컬 draft로 들고 있으면서 중복이면 경고 + dispatch는 reducer가 막음(SET_EPISODE).
  const [codeDraft, setCodeDraft] = useState(episode?.code || '')
  useEffect(() => { setCodeDraft(episode?.code || '') }, [activeEpisodeId, episode?.code])
  const codeClashEp = (() => {
    const c = codeDraft.trim().toUpperCase()
    if (!c) return null
    const hit = Object.values(episodes || {}).find(
      e => e.id !== activeEpisodeId && String(e.episode?.code || '').toUpperCase() === c
    )
    return hit ? hit.episode : null
  })()

  const [loading, setLoading] = useState(false)
  const [progress, setProgress] = useState('')
  const [activeCut, setActiveCut] = useState(0)
  const [numError, setNumError] = useState('')
  const [flowRunning, setFlowRunning] = useState(false)
  const [flowLogs, setFlowLogs] = useState([])
  const [flowDone, setFlowDone] = useState(false)
  const [episodeOpen, setEpisodeOpen] = useState(false)
  const [gData, setGData] = useState(() => loadGPoints())
  const [revisionInput, setRevisionInput] = useState('')
  const [revisionLoading, setRevisionLoading] = useState(false)
  // ── 스토리 디벨롭 단계(문제2, 2026-09-29 추가) ──────────────────────
  // 기획 후보(StoryArchiveTab 트렌드 에피소드 후보의 "angle" 한 줄)를 그대로 대본화하면
  // "양만 채워진" 대본이 되는 문제가 있었다(원인: sendToScript가 title만 넘기고 angle은
  // 버려졌고, generateScript() 프롬프트에도 스토리 개요를 넣을 자리가 아예 없었음). 짧은
  // 아이디어 → (이 단계) 3막 구조 장면 전개안 → (generateScript) 최종 v3 대본, 순서로
  // 중간 디벨롭 단계를 추가한다. 완전 자동 대체가 아니라 episode.storyBrief textarea에
  // 결과를 채워 넣을 뿐 — 사람이 검토·수정 후 "대본 생성"을 눌러야 실제 컷이 만들어진다.
  const [developLoading, setDevelopLoading] = useState(false)
  const [developError, setDevelopError] = useState('')
  const [revisionHistory, setRevisionHistory] = useState([])
  const [viewMode, setViewMode] = useState('detail') // 'list' | 'detail'
  // 2026-10-10: 리스트 뷰의 자막 타이밍 바(cutTimelineRow)가 컷마다 항상 펼쳐져 있어 한 화면에
  // 몇 컷 안 보인다는 지적(성준님) — 기본은 접어두고, 그 자리엔 비트 칩+한 줄 요약+체크만
  // 보여준다. 펼치면 기존 타이밍 바·숫자 입력칸 그대로 나온다(기능 삭제 아님).
  const [expandedTimingRows, setExpandedTimingRows] = useState({})

  // ── 마스터 코드 대본 생성 (script_generator.py + script_to_prompts.py) ──
  const [masterCode, setMasterCode] = useState('')
  const [mcLoading, setMcLoading] = useState(false)
  const [mcError, setMcError] = useState('')
  const [mcPreview, setMcPreview] = useState(null) // 생성된 prompts.json ({ episode, cuts })
  const [mcMeta, setMcMeta] = useState(null) // script.txt SCRIPT META 헤더 ({ episode, version, date, status, changes, cuts })
  const [showChangesModal, setShowChangesModal] = useState(false)
  const [changesInput, setChangesInput] = useState('')

  // ── 대본 파일 열기/수정/저장 (2026-10-21 4차 보완 — "Claude로 대본 생성" 대신
  // 이미 있는 대본 원본 .txt를 열고 고쳐서 저장하는 쪽이 더 유용하다는 요청) ──
  const [showScriptFileModal, setShowScriptFileModal] = useState(false)
  const [scriptFileDir, setScriptFileDir] = useState('')
  const [scriptFileList, setScriptFileList] = useState([])
  const [scriptFileSelected, setScriptFileSelected] = useState('')
  const [scriptFileContent, setScriptFileContent] = useState('')
  const [scriptFileLoading, setScriptFileLoading] = useState(false)
  const [scriptFileSaving, setScriptFileSaving] = useState(false)
  const [scriptFileError, setScriptFileError] = useState('')
  const [scriptFileDirty, setScriptFileDirty] = useState(false)

  // 이 탭은 에피소드를 전환해도 컴포넌트가 언마운트되지 않아서, 위 "마스터 코드로
  // 대본 생성" 입력값이 이전 에피소드 것 그대로 남아있는 문제가 있었다(예: A 에피소드의
  // 코드를 입력해두고 새 에피소드로 넘어가면 그 입력값이 그대로 남아 새 에피소드에
  // 엉뚱한 대본을 생성시킬 수 있었음). 활성 에피소드가 바뀔 때마다 이 패널을 비운다.
  useEffect(() => {
    setMasterCode('')
    setMcError('')
    setMcPreview(null)
    setMcMeta(null)
    setShowChangesModal(false)
    setChangesInput('')
  }, [activeEpisodeId])

  // Codi_GEN(code_generator_v1.html)의 "생성" 버튼이 만든 결과를 마운트 시 1회
  // 가져온다. Codi_GEN은 file://, 이 앱은 http://localhost:5173라 origin이 달라
  // localStorage를 공유할 수 없어서 서버(/api/codi-gen-handoff)를 경유한다(GET이
  // 읽음과 동시에 서버 파일을 지워 1회성 소비를 보장). 위 마스터 코드 입력 흐름과
  // 동일하게 mcPreview/mcMeta에만 반영하고 "실제 적용" 버튼을 눌러야 cuts에 반영되는
  // 안전장치는 그대로 유지 — Codi_GEN에서 왔다고 자동으로 덮어쓰지 않는다.
  //
  // ⚠️ 2026-09-11 수정 — Field Gate(yeori-genline)도 같은 큐를 씀(source:'genline',
  // {episodeCode, cutNo, revision}). 이건 "컷 하나 필드만 patch"하는 모양이라 위 mcPreview
  // (통짜 { episode, cuts:[...] } 기대)와 안 맞음 — 그대로 두면 mcPreview.cuts 가 undefined 라
  // 미리보기 렌더가 깨지고, "실제 적용"을 누르면 SET_CUTS([]) 로 전체 컷이 날아갈 뻔했다.
  // → source==='genline' 이면 별도 genlinePatch 로 갈라서, 그 컷 하나만 UPDATE_CUT 으로 병합한다.
  const [genlinePatch, setGenlinePatch] = useState(null) // { cutNo, fields:{...v3 필드}, meta, raw }
  // ⚠️ 2026-09-12 수정 — 예전엔 SEG|DL|NR 세 필드만 인식해서, genline의 diagnose()가 만드는
  // "SC:/SH:/DU:" 같은 일반 대본 수정안은 파싱 자체가 안 되고(fields가 사실상 빈 객체) 조용히
  // 버려졌음(CUT 2 사례로 실사용 중 발견 — "적용"을 눌러도 실제로 아무것도 안 바뀌는 상태였음).
  // v3RevisionPatch가 이미 아는 전체 필드 어휘(V3_MAIN_FIELD_RE)를 그대로 재사용해 파싱한다.
  const parseGenlineRevision = (raw) => {
    const fields = {}
    for (const line of String(raw || '').split('\n')) {
      const m = line.match(V3_MAIN_FIELD_RE)
      if (m) fields[m[1]] = m[2].trim()
    }
    return fields
  }
  // ⚠️ 2026-09-12 수정 — 마운트 시 딱 1번만 조회해서, Field Gate에서 이 탭이 이미 열려있는
  // 동안 "적용"을 누르면 큐에 도착한 패치를 이 탭이 영영 못 보고(페이지를 새로고침해야만
  // 보임) 조용히 묻히는 문제가 있었음(실사용 중 발견 — "대사 설정이 스튜디오에 적용 안 됨"
  // 이 실은 카드 자체가 안 떴던 것). 6초 주기로 재조회하되, 이미 대기 중인 패치를 사용자가
  // 처리하기 전까지는 덮어쓰지 않도록 ref로 가드.
  const genlinePatchRef = useRef(null)
  const mcPreviewRef = useRef(null)
  useEffect(() => { genlinePatchRef.current = genlinePatch }, [genlinePatch])
  useEffect(() => { mcPreviewRef.current = mcPreview }, [mcPreview])
  useEffect(() => {
    const poll = () => {
      if (genlinePatchRef.current || mcPreviewRef.current) return // 이미 대기 중 — 사용자가 처리할 때까지 보류
      fetch('http://localhost:3001/api/codi-gen-handoff')
        .then(res => res.json())
        .then(data => {
          if (!data?.ok || !data.pending) return
          if (data.prompts?.source === 'genline') {
            setGenlinePatch({
              cutNo: data.prompts.cutNo, episodeCode: data.prompts.episodeCode,
              fields: parseGenlineRevision(data.prompts.revision), meta: data.meta || null,
            })
            return
          }
          setMcPreview(data.prompts)
          setMcMeta(data.meta || null)
          setMasterCode('(Codi_GEN에서 전달받음 — 코드 확인은 생략)')
        })
        .catch(err => console.warn('[codi_gen handoff] 조회 실패(proxy.js 실행 중인지 확인):', err.message))
    }
    poll()
    const id = setInterval(poll, 6000)
    return () => clearInterval(id)
  }, [])

  // Field Gate 컷 단위 패치 적용 — 해당 컷만 UPDATE_CUT 으로 병합.
  // v3RevisionPatch(기존 Codi_GEN 수정요청 경로가 쓰는, 전체 v3 필드를 아는 검증된 매퍼)를
  // 그대로 재사용 — 예전엔 여기서 DL/NR/SEG 세 필드만 직접 골라 썼어서 SC/SH/DU 등은
  // 파싱은 됐어도(위 parseGenlineRevision) 적용 단계에서 그냥 버려졌다.
  const applyGenlinePatch = () => {
    if (!genlinePatch) return
    const cutNo = parseInt(genlinePatch.cutNo, 10)
    const target = cuts.find(c => c.no === cutNo)
    if (!target) { setMcError(`CUT ${cutNo} 을 찾을 수 없습니다(현재 에피소드가 다를 수 있음)`); setGenlinePatch(null); return }
    const p = v3RevisionPatch(genlinePatch.fields, target)
    dispatch({ type: 'UPDATE_CUT', id: target.id, p })
    // 필드게이트 "세그 분할" 탭에서 조합을 반영한 패치(SEG 필드 포함)가 대본에 적용되는
    // 시점 = 그 컷의 대사가 세그 단위로 검토·확정돼 스튜디오/TTS 탭에 최신 상태로 넘어온
    // 시점이므로, 이때 G3(대사 준비 완료)를 자동 승인한다(2026-09-14, 사용자 확정 — STS
    // 음성변환은 G3 이후 별도 단계로 취급, 트리거로 안 씀).
    if ('SEG' in genlinePatch.fields) setGPoint(episodeCode, cutNo, 'g3', true)
    setGenlinePatch(null)
  }

  // ── 서여리 연출 원칙 룰셋 v1.1 ─────────────────────────────
  const YEORI_RULESET = `
=== 서여리 연출 원칙 룰셋 v1.1 (반드시 준수) ===

[컷 타입 분류 — 필수]
모든 컷은 반드시 아래 5가지 중 하나로 분류하고, "컷 타입:" 필드에 명시한다:

◆ YEORI  — 서여리가 직접 등장 (대사 or 감정 연기 있음)
  → 립싱크 대사 컷, 서여리 얼굴·바디 있는 컷
  → 이미지 프롬프트: CLOSEUP SHOT 또는 FULLBODY SHOT 필수
  → G2(이미지)+G3(대사 TTS)+G4(립싱크 영상)+G5(편집) 전체 실행

◆ BROLL  — 서여리 얼굴 없는 배경/소품 영상 + 나레이션
  → 커피잔 클로즈업, 거리 풍경, 손동작, 배경 디테일
  → 이미지 프롬프트: 서여리 미등장 배경/오브젝트 묘사
  → G2(이미지)+G3(나레이션 TTS)+G4(영상)+G5(편집) 실행

◆ GRAPHIC — 그래픽·데이터·인포그래픽·자막 카드
  → 통계 차트, 텍스트 슬라이드, 인포그래픽
  → 이미지 프롬프트 불필요 (그래픽 도구로 직접 제작)
  → G3(나레이션 TTS)+G5(browser_record) 실행, G2·G4 건너뜀

◆ CAPCUT — CapCut 전용 편집 컷 (텍스트 효과·화면 분할·모션 타이틀)
  → 자막만 있는 컷, 인트로/아웃트로 모션
  → 이미지 프롬프트 불필요
  → G5(capcut_only) 실행, G2·G3·G4 건너뜀

◆ PIP    — PIP 오버레이 (메인 영상 위 서여리 클로즈업 삽입)
  → 화면 속 화면, 반응 PIP, 감정 오버레이
  → 이미지 프롬프트: CLOSEUP SHOT 필수
  → PIP_TARGET에 배경 컷 번호 반드시 기재
  → G2(이미지)+G3(대사 TTS)+G4(영상)+G5(PIP합성) 실행

[자막(CP) 설계 — 컷마다 필수 검토, "없음"을 기본값으로 방치 금지]
자막(CP 필드)은 부가 요소가 아니라 대사·나레이션과 동급의 핵심 연출 요소다. 모든 컷에서
"이 컷에 화면 자막이 필요한가"를 명시적으로 판단하고, 필요하면 CP 필드에 짧은 문구(순수
텍스트, 3~8단어 내외)를 반드시 채운다.
- BROLL — 서여리 얼굴이 없어 대사가 없는 컷이 대부분이라, 화면만으로는 맥락 전달이 약하다.
  "데뷔 N년차 / 핵심 키워드" 식의 짧은 정보 자막(CP)을 기본으로 넣는다. 나레이션이 그 장면을
  설명하는 컷은 예외적으로 CP를 비우고(NR만 사용), 그 경우 액션 필드에 "자막 없음(나레이션이
  설명)" 이유를 남긴다.
- GRAPHIC — 자막/텍스트 카드가 컷의 본체이므로 CP는 사실상 필수.
- CAPCUT — "자막만 있는 컷"이 정의이므로 CP 필수.
- YEORI/PIP — 대사가 이미 화면 자막(립싱크 대사) 역할을 하므로 보통 CP는 비워도 되지만,
  강조하고 싶은 핵심 문장이 있으면 CP에 짧게 반복해도 된다.
- CP를 비울 때는 반드시 의도적 판단 결과여야 한다("자막 없음"을 그냥 기본값으로 두지 말 것).

[샷 타입 분류 — 필수]
모든 컷은 반드시 아래 두 가지 중 하나로 분류한다:

◆ CLOSEUP (클로즈업)
  - 얼굴·상반신 위주 컷 (표정, 눈빛, 감정 강조)
  - 서여리 레퍼런스 이미지를 직접 활용하는 컷
  - 이미지 프롬프트: "CLOSEUP SHOT —" 으로 시작
  - 얼굴 재현이 핵심이므로 프롬프트에 얼굴 특징 정밀 기술 생략 가능
    (레퍼런스 이미지가 직접 사용됨)
  - 대신 표정·감정·조명·분위기 묘사에 집중

◆ FULLBODY (풀바디/씬)
  - 전신·배경·이동·공간감 강조 컷
  - Google Flow로 생성하는 컷
  - 이미지 프롬프트: "FULLBODY SHOT —" 으로 시작
  - 얼굴이 작게 보이므로 씬·의상·체형·배경 묘사에 집중
  - ${YEORI_BODY_PROPORTION_PHRASE} 필수 포함

[캐릭터 일관성 — 절대 원칙] (2026-11-17 교정 — 룰셋 §①과 반드시 동일하게 유지, 아래 5개 문구는
전부 파일 상단 YEORI_* 상수를 참조함(표준화 — 성준님 지시: "어떤 문구든 표준화 설정을 하면
된다, 이후 개선·변동 때 일괄 개편 가능하게"). 이전엔 손으로 여러 군데 따로 타이핑돼 있어서
"skin texture on right cheek"(2026-09-09 v1.4.1 금지)·"DO NOT change clothing"(2026-06-14
금지) 같은 구버전 문구가 한쪽만 고쳐지고 다른 쪽엔 그대로 남아 IG_R09에서 실제로 재생성됨.)
- 스타트 프레임: 반드시 서여리 얼굴 있는 이미지 기준
- 헤어: ${YEORI_HAIR_PHRASE} — 이중 강조 필수
- 피부: "${YEORI_SKIN_PHRASE}" + "${YEORI_SKIN_AVOID}" 상시 포함.
  ⚠️ "skin texture on (right) cheek" 류 표현 절대 금지(여드름·잡티로 증폭됨) — 모반·주근깨
  언급은 트리거 아니므로 허용.
- 시그니처 디테일: "${YEORI_NECKLACE_PHRASE}" 필수 포함
- 의상: 색상·소재·스타일 구체적으로 명시. ⚠️ "DO NOT change clothing" 등 강한 명령형 금지
  (정책위반 오인 유발, 2026-06-14 확정) — 명령형 없이 구체적 묘사로 대체
- 소품: 가방·신발·골드 목걸이·브레이슬렛 등 디테일 명시
- 나이: "early 20s, appearing no older than 22-23" 명시
- 스타일: Photorealistic 8K cinematic, natural Korean beauty
- 체형(FULLBODY 필수 포함): "${YEORI_BODY_PROPORTION_PHRASE}"

[컷 길이 기준 — 8초 단위 (필수)]
- 1컷 기본 길이: 8초
- 8~10초: 1컷으로 처리 (10초까지 허용)
- 11초: 절대 금지 — 10초 이하로 압축하거나 12초 이상으로 늘려서 분할 처리할 것
- 12~15초: 2컷으로 분할 (전반 8초 + 후반 4~7초, 후반이 8초 미만이면 액션 필드 끝에 "편집 가이드: 후반 N초로 마무리" 메모 추가)
- 16초: 동작이 단순하면 2컷(전반 8초 + 후반 8초), 감정선이 깊거나 분위기 전환이 중요하면 3컷 롱테이크(앞 4~6초 + 메인 10초 + 뒤 4~6초)
- 17~20초: 3컷 롱테이크 (앞 도입 4~6초 + 메인 테이크 10초 + 뒤 여운 4~6초)
- 분할된 각 컷은 독립된 CUT 번호를 가지며(CUT 2, CUT 3...), "CUT 2-a" 같은 하위 표기는 절대 금지
- 분할 시 전반 컷의 마지막 동작과 후반 컷의 시작 동작이 시각적으로 끊기지 않도록 자연스럽게 재배치
- 대사는 분할하지 않고 각 컷에 자연스럽게 배분 가능

[영상 생성 원칙]
- 프롬프트에 대사 텍스트 절대 금지 (립싱크+행동 동시 발생 방지)
- 행동은 시간 단위로 분리: "First 3s / Next 3s / Final 4s"
- CLOSEUP과 FULLBODY를 스토리 흐름에 맞게 교차 편집
- 배경 인물은 허용하되 서여리 연출에 개입·간섭 금지
  → "background people must not interact with the main character"
- 실내 캐주얼 장면(집 소파 등)은 기본적으로 맨발/양말 — 신발 착용은 "하이힐=페르소나" 같은
  의도된 상징 연출일 때만 명시적으로 지시. 명시가 없으면 프롬프트에
  "barefoot or socks only, no shoes worn indoors" 포함
  (2026-09-13 실측: 캐주얼 소파 컷에 스니커즈 신은 채 생성돼 지적됨)
- "NO subtitles, NO audio" 만으로는 화면 내 텍스트 생성을 막지 못할 때가 있음 — 폰/TV/노트북
  화면이 프레임에 들어가는 컷은 반드시 "screen shows only a blurred/abstract glow, never
  legible text or UI" 를 프롬프트에 추가로 명시
  (2026-09-13 실측: 폰 보여주는 컷에 깨진 한글 자막이 화면 안에 나타남)
- 뮤비/영상 화면 자체를 실제로 보여줘야 하는 컷(예: TV로 MV를 같이 보는 장면)은, 인물을
  화면 정면이 아니라 화면 앞에 **뒷모습**으로 배치하고, 뒷모습(화면 보임) → 정면 MCU 반응
  (화면 안 보임)으로 전개할 것 — 뒷모습에서 정면으로는 카메라가 물리적으로 캐릭터를
  빙 돌아야 하는 앵글 전환이라 한 클립 안에서 자연스럽게 잇기 어렵다. 하나의 연속 샷(단일
  videoPrompt의 시간 구간 [0-Ns]/[Ns-Ms])으로 억지로 이으려 하지 말고, **SEG로 컷을 분할**
  (예: SEG: 4+6)해서 세그1(뒷모습 와이드, TV 화면 보임)과 세그2(MCU 정면 반응, 화면 안 보임)를
  별도 생성 클립으로 하드컷 전환할 것 — 세그별로 segPrompts를 독립적으로 완결된 프롬프트로
  작성(2026-09-15, 사용자 제안. CUT11에 실제 적용 — 세그1 WIDE 뒷모습 4s + 세그2 기존 MCU
  반응 6s로 분할, 실측 검증 완료).

[K감성 / 리얼리티]
- "effortlessly photogenic, not posing, just existing beautifully"
- 증명사진 느낌 NG
- 현실적 K감성 디테일 필수 (볼캡 여유감, 부츠컷 롤업 등)
- 디테일 오류 방지 (소품 중복·변형 주의)

[스토리텔링]
- 3막 구조: 사건 → 감정변화 → 선택
- 서여리 = 감성 큐레이터 (다양한 소재를 서여리 시선으로 필터링)
- 시각 요소는 반드시 대사/스토리와 연결
- 엔딩: 대사 끝 후 여운 2~3초 필수 (침묵, 컵 바라보기 등)
- BGM 대비: 감정 전환점에서 BGM 완전 중단 → 현장감 극대화

[이미지 프롬프트 생성 시 체크리스트]
□ 샷 타입 명시: "CLOSEUP SHOT —" 또는 "FULLBODY SHOT —" 으로 시작
□ ${YEORI_HAIR_PHRASE} 이중 강조 포함
□ 피부: "${YEORI_SKIN_PHRASE}" 문구 사용, "skin texture" 단어는 쓰지 않음(금지)
□ ${YEORI_NECKLACE_PHRASE} 포함(서여리 등장 컷은 상시)
□ FULLBODY: "${YEORI_BODY_PROPORTION_PHRASE}" 포함
□ 의상은 명령형("DO NOT change clothing") 없이 구체적으로 묘사
□ 배경 인물 개입 방지 문구 포함
□ 대사 텍스트 없음
□ 행동이 시간 단위로 분리됨
□ K감성 디테일 1개 이상 포함
□ 실내 캐주얼 장면은 맨발/양말 문구 포함(의도된 신발 연출이 아니라면)
□ 폰/TV 화면 등장 컷은 "blurred/abstract, never legible text" 문구 포함
□ 이 컷의 CP(자막) 필요 여부를 판단했음 — BROLL/GRAPHIC/CAPCUT은 기본적으로 CP 채움,
  비웠다면 의도적 이유가 있음(나레이션이 대신 설명하는 경우 등)
=== 룰셋 끝 ===`

  // 짧은 후보 아이디어(episode.storyBrief, 보통 후보의 angle 한 줄이나 사용자가 직접 쓴 메모)를
  // 사건→감정변화→선택 3막 구조의 장면 전개안으로 확장한다. 결과는 storyBrief 자체를 덮어써서
  // "더 발전시키기"를 반복 클릭할 때마다 점점 구체화되게 한다(사람이 매 단계 확인 가능).
  const developStory = async () => {
    if (!apiKeys.claude) { alert('Claude API 키를 입력하세요 (상단 API 바)'); return }
    setDevelopLoading(true); setDevelopError('')
    try {
      const seed = episode.storyBrief?.trim() || episode.title || ''
      if (!seed) { setDevelopError('제목이나 스토리 개요를 먼저 입력하세요'); return }
      const res = await claudeMessages(apiKeys.claude, {
        model: 'claude-sonnet-4-6',
        max_tokens: 1200,
        messages: [{
          role: 'user',
          content: `당신은 서여리(20대 한국 여성 AI 버추얼 인플루언서) 채널의 스토리 디벨롭 작가입니다.

아래는 아직 다듬어지지 않은 에피소드 아이디어입니다:
"${seed}"

기준 컷 수: 약 ${episode.cutCount}개 (컷당 8초 내외)
배경 장소: ${episode.location || '(미정)'}
전체 분위기: ${Array.isArray(episode.mood) ? episode.mood.join(' + ') : (episode.mood || '(미정)')}

이 아이디어를 "사건 → 감정변화 → 선택" 3막 구조의 구체적인 장면 전개안으로 발전시키세요.
- 컷 수에 맞춰 도입/전개/절정/여운 단위로 장면을 나누고, 각 장면에서 어떤 감정이 어떻게 변하는지 명시
- 짧은 아이디어를 억지로 늘리지 말고, 장면마다 구체적인 디테일(장소 변화, 소품, 대사 힌트)을 새로 만들어 채우세요
- 엔딩에는 여운 2~3초 분량의 마무리 비트를 포함하세요
- 출력은 한국어 평문 5~10문장 내외, 마크다운/번호 매기기 없이 자연스러운 문단으로. 다른 설명 없이 전개안만 출력하세요.`,
        }],
      })
      if (!res.ok) { const e = await res.json(); throw new Error(e.error?.message || '오류') }
      const data = await res.json()
      const text = (data.content?.[0]?.text || '').trim()
      if (!text) throw new Error('빈 응답')
      dispatch({ type: 'SET_EPISODE', p: { storyBrief: text } })
    } catch (err) {
      setDevelopError(err.message)
    } finally {
      setDevelopLoading(false)
    }
  }

  // 대본 파일 모달 열기 — 현재 에피소드 01_script 폴더의 .txt/.md 목록을 불러온다
  const openScriptFileModal = async () => {
    setShowScriptFileModal(true)
    setScriptFileError('')
    setScriptFileContent('')
    setScriptFileSelected('')
    setScriptFileDirty(false)
    try {
      const res = await fetch(`http://localhost:3001/api/script-files?code=${encodeURIComponent(episodeCode)}`)
      const data = await res.json()
      if (!data.success) throw new Error(data.error || '목록을 불러오지 못했습니다')
      setScriptFileDir(data.dir)
      setScriptFileList(data.files)
      if (data.files.length) loadScriptFile(data.dir, data.files[0])
    } catch (err) {
      setScriptFileError(err.message)
    }
  }

  const loadScriptFile = async (dir, filename) => {
    setScriptFileLoading(true)
    setScriptFileError('')
    try {
      const res = await fetch('http://localhost:3001/api/read-file', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: `${dir}\\${filename}` }),
      })
      const data = await res.json()
      if (!data.success) throw new Error(data.error || '파일을 열지 못했습니다')
      setScriptFileSelected(filename)
      setScriptFileContent(data.content)
      setScriptFileDirty(false)
    } catch (err) {
      setScriptFileError(err.message)
    } finally {
      setScriptFileLoading(false)
    }
  }

  const saveScriptFile = async () => {
    if (!scriptFileSelected) return
    setScriptFileSaving(true)
    setScriptFileError('')
    try {
      const res = await fetch('http://localhost:3001/api/write-file', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: `${scriptFileDir}\\${scriptFileSelected}`, content: scriptFileContent }),
      })
      const data = await res.json()
      if (!data.success) throw new Error(data.error || '저장하지 못했습니다')
      setScriptFileDirty(false)
    } catch (err) {
      setScriptFileError(err.message)
    } finally {
      setScriptFileSaving(false)
    }
  }

  const generateScript = async () => {
    if (!apiKeys.claude) { alert('Claude API 키를 입력하세요 (상단 API 바)'); return }
    setLoading(true)
    setProgress('Claude에게 요청 중...')

    // storyBrief에 이미 [CUT N] 단위로 완성된 초안이 있는지 — 프롬프트 두 군데(도입부 지시 +
    // 맨 끝 재강조)에서 같이 써야 해서 바깥 스코프에 한 번만 계산해 둔다.
    const hasDraft = !!(episode.storyBrief?.trim() && /\[CUT\s*\d+\]/.test(episode.storyBrief))

    const prompt = `당신은 한국 유튜브 숏폼/영상 전문 대본 작가입니다.
아래 연출 원칙을 반드시 준수하여 대본과 이미지 프롬프트를 생성하세요.

${YEORI_RULESET}

${codeListForPrompt(codebook)}

위 룰셋을 완전히 내재화한 상태에서
아래 설정에 맞는 유튜브 영상 대본을 작성해주세요.
기준 장면 수는 ${episode.cutCount}개이지만, 룰셋의 [컷 길이 기준]에 따라 8초를 초과하는 장면은
여러 컷으로 자동 분할되므로 최종 컷 수는 ${episode.cutCount}개보다 많아질 수 있습니다.
각 컷은 반드시 8초 기준 분할 규칙을 따르고, 컷 길이(초)를 정확히 명시하세요.

에피소드 번호: ${episode.number}
제목: ${episode.title || '(자유 설정)'}
배경 장소: ${episode.location}
전체 분위기: ${Array.isArray(episode.mood) ? episode.mood.join(' + ') : episode.mood}
주제(TOPIC): ${TOPIC_CODES.find(t => t.value === episode.topicCode)?.label || episode.topicCode || 'PSY — 심리'}
  → ${TOPIC_CODES.find(t => t.value === episode.topicCode)?.guide || TOPIC_CODES[0].guide}
시나리오 장르(SCN): ${SCN_CODES.find(t => t.value === episode.scnCode)?.label || episode.scnCode || 'DOC — 다큐'}
  → ${SCN_CODES.find(t => t.value === episode.scnCode)?.guide || SCN_CODES[0].guide}
주인공 캐릭터: ${episode.character}
${(() => {
  // 후보 풀(content_matrix_v3.html)의 STEP4 한글대본처럼 이미 [CUT N] 단위로 완성된
  // 초안이 storyBrief에 들어있는 경우를 감지 — 이땐 "요약해서 재배치"가 아니라 "그대로
  // 보존하고 기술 필드만 채우는" 지시로 바꾼다. 안 그러면 Claude가 이미 잘 써진 대사·
  // 액션을 새로 지어내 축약해버리는 문제가 있었다(2026-09-29, 성준님 실측: "내용이 안 왔다").
  // 2026-10-08: 지시를 넣어도 Claude가 그대로 무시하고 완전히 다른 이야기를 지어낸 재현
  // 사례 발생(SF_E109) — 지시를 프롬프트 맨 끝(출력 형식 직전)에도 한 번 더 반복해 두는
  // 식으로 강화. 한 번의 지시만으로는 룰셋/형식 설명 사이에 묻혀 무시될 수 있다.
  if (hasDraft) {
    return `
아래는 이미 컷 단위로 완성된 초안 대본입니다. 절대 요약하거나 새로 지어내지 마세요 —
씬·액션·대사·나레이션 내용을 한 글자도 바꾸지 않고 그대로 옮기고, 거기 없는 기술 필드
(코드·샷 타입/컷 타입/이미지·영상 프롬프트)만 새로 채워 넣어 아래 출력 형식에 맞추세요.
컷 경계와 개수도 원본 그대로 유지하세요(8초 초과 시에만 룰셋 분할 규칙 적용):
${episode.storyBrief.trim()}
`
  }
  if (episode.storyBrief?.trim()) {
    return `
스토리 개요(반드시 이 장면 전개를 그대로 따라 컷으로 확장할 것 — 새로운 이야기를 지어내지 말고 아래 개요의 사건·감정 흐름을 각 컷에 배분하세요):
${episode.storyBrief.trim()}
`
  }
  return ''
})()}

각 컷은 반드시 아래 형식으로 작성하세요.
⚠️ 중요: 마크다운 형식 절대 금지! ** 굵은 글씨, # 헤더, --- 구분선 사용 금지!
⚠️ 반드시 아래 키워드로 시작하는 줄 형식만 사용할 것!
⚠️ 공간코드/캐릭터코드/카메라/감정/동작코드/룩ID는 위에서 제공한 코드북(SP/CH/SH/CA/MD/AT/LOOK_BANK) 목록에
  실제로 등록된 코드만 써서 채우세요 — 지어낸 코드 금지, 애매하면 가장 가까운 기존 코드를 고르세요.

[CUT 1]
OSD(첫 3초 온스크린 텍스트): EN "영상 전체를 한 문장으로 요약한 영어 훅 카피" / JP "같은 내용의 일본어 훅 카피"
씬: INT/EXT. 장소 - 시간대, 그리고 이 컷에서 실제로 벌어지는 사건·줄거리를 한두 문장으로 구체적으로 서술
  (장소·시간대만 쓰지 말 것 — 예: INT. 집 거실 저녁 — 서여리, 단톡방 캡처를 다시 보다가 웃음을 참지 못하고 터뜨린다.
  전체목록에서 이 줄만 쭉 읽어도 에피소드 전개가 머리에 그려져야 함)
공간코드: 코드북 SP 중 하나 (예: IN.HM.TZ_NT.LT_WM)
공간설명(한글): 그 공간코드가 뜻하는 걸 사람이 바로 이해할 한글 문장 (예: 집 거실 저녁, 따뜻한 조명)
캐릭터코드: 코드북 CH/LOOK_BANK 기준 캐릭터·의상 코드 (예: 서여리 / LK_CS.TOP_CRP.BTM_SHT.SH_HHL)
캐릭터설명(한글): 의상·캐릭터를 한글로 (예: 흰색 스퀘어넥 크롭탑 + 연청 데님 숏츠)
카메라: 코드북 CA 중 하나, 전환 있으면 "CA_ST → CA_PS" 형식
카메라설명(한글): 카메라 움직임을 한글로 (예: 고정(삼각대) → 서서히 줌인)
감정: 코드북 MD 중 하나, 복수면 "MD_JOY + MD_REL" 형식
감정설명(한글): 분위기·감정을 한글로 (예: 차분하고 따뜻한 일상적 분위기)
동작코드: 코드북 AT 중 하나 이상, 복수면 "AT_SD_01 + AT_EM_01" 형식
동작설명(한글): 동작을 한글로 (예: 천천히 카메라 쪽으로 걸어옴)
룩ID: 코드북 LOOK_BANK 키 하나 (예: LOOK_CS)
액션: 주인공의 행동 묘사 — First 3s: / Next 3s: / Final 4s: 형식으로 분리
캐릭터: 서여리
대사: 실제 대사 (자연스러운 한국어, 없으면 "없음" 으로 표기)
나레이션: 보이스오버 나레이션 (감성적으로)
영어 자막: 대사 있으면 대사 번역, 없으면 나레이션 번역 — 직역 대신 영어권 시청자에게 자연스러운 문장 (없으면 "없음")
일본어 자막: 영어 자막과 같은 기준, 일본어권 시청자에게 자연스러운 문장 (없으면 "없음")
샷 타입: CLOSEUP 또는 FULLBODY (반드시 명시)
샷설명(한글): 샷을 한글로 (예: 와이드샷 — 테라스 전체 구도)
컷 타입: YEORI 또는 BROLL 또는 GRAPHIC 또는 CAPCUT 또는 PIP (반드시 명시)
이미지 프롬프트: 영어로 작성, "CLOSEUP SHOT —" 또는 "FULLBODY SHOT —" 으로 시작, 룰셋 체크리스트 전체 반영
  ⚠️ 이 컷이 "오브제를 만지자 변신/리빌"처럼 영상 프롬프트 안에서 모습이 바뀌는 컷이면,
  이미지 프롬프트는 반드시 변신 "전" 모습(트리거 동작 중, 그 순간까지의 모습)을 그릴 것 —
  변신 "후"(완성된 새 모습)를 그리면 안 됨. 시작 이미지가 이미 완성된 모습이면 영상 생성 AI가
  그 모습에 고정돼 트리거 동작 자체가 영상에 전혀 재현되지 않는다(2026-10-15 실측 확인,
  IG_R08 CUT4: 시작 이미지를 재즈 드레스 완성 모습으로 그렸더니 회중시계·연기 장면이 통째로
  사라지고 처음부터 끝까지 드레스 차림만 나왔음). 변신 후 모습은 영상 프롬프트의 리빌 구간
  텍스트에만 적을 것.
영상 프롬프트: 영어로 작성, "First 0-3s: ... / Next 3-6s: ... / Final 6-8s: ..." 형식으로 시간대별 동작 묘사 (GRAPHIC·CAPCUT은 "없음")

[CUT 2]
씬:
공간코드:
공간설명(한글):
캐릭터코드:
캐릭터설명(한글):
카메라:
카메라설명(한글):
감정:
감정설명(한글):
동작코드:
동작설명(한글):
룩ID:
액션:
캐릭터: 서여리
대사:
나레이션:
영어 자막:
일본어 자막:
샷 타입:
샷설명(한글):
컷 타입:
이미지 프롬프트:
영상 프롬프트:

[CUT ${episode.cutCount}]
씬:
공간코드:
공간설명(한글):
캐릭터코드:
캐릭터설명(한글):
카메라:
카메라설명(한글):
감정:
감정설명(한글):
동작코드:
동작설명(한글):
룩ID:
액션:
캐릭터: 서여리
대사:
나레이션:
영어 자막:
일본어 자막:
샷 타입:
샷설명(한글):
컷 타입:
이미지 프롬프트:
영상 프롬프트:

※ 위는 형식 예시이며, 분할이 발생하면 [CUT N+1], [CUT N+2]... 형식으로 자연스럽게 이어서 작성하세요.
※ "(한글)" 필드들은 성준님처럼 코드를 안 외운 사람이 화면에서 이 컷이 뭔지 바로 파악하는 용도("KR 컨펌본")입니다 —
  코드를 그대로 옮기지 말고 실제 사람이 읽을 자연스러운 한글 문장으로 쓰세요. 빈칸으로 두지 마세요.

⚠️ 절대 지킬 것:
- 마크다운 ** ## --- 완전 금지
- 각 필드는 반드시 "씬:" "공간코드:" "공간설명(한글):" "캐릭터코드:" "캐릭터설명(한글):" "카메라:" "카메라설명(한글):" "감정:" "감정설명(한글):" "동작코드:" "동작설명(한글):" "룩ID:" "액션:" "캐릭터:" "대사:" "나레이션:" "영어 자막:" "일본어 자막:" "샷 타입:" "샷설명(한글):" "컷 타입:" "이미지 프롬프트:" "영상 프롬프트:" 로 시작
- [CUT 번호] 형식 정확히 유지
- [CUT 1]에만 OSD(...) 줄을 맨 위에 추가(다른 컷엔 쓰지 않음) — 영상 시작 3초간 나타났다
  사라지는 영어/일본어 타이틀 카드용, 형식 그대로 EN "..." / JP "..." 유지
- 대사 없는 컷은 대사: 없음 으로 표기
- 영어 자막: / 일본어 자막: 은 모든 컷에 반드시 채움(둘 다 없으면 "없음") — 대사·나레이션과 동급의 필드, 빈칸으로 비워두지 말 것
- 컷 타입: 필드 반드시 명시 (YEORI/BROLL/GRAPHIC/CAPCUT/PIP 중 정확히 하나)
- PIP 컷에는 PIP_TARGET: [배경 컷 번호] 추가 (예: PIP_TARGET: 3)
- GRAPHIC·CAPCUT 컷은 이미지 프롬프트: 없음, 영상 프롬프트: 없음 으로 표기
- 이미지 프롬프트 끝에 ✅ 룰셋 통과 또는 ⚠️ [항목명] 확인 필요 표시

마지막 컷([CUT ${episode.cutCount}] 또는 분할돼 늘어난 경우 그 마지막 컷) 바로 다음 줄에,
아래 형식 그대로 엔딩 카드 섹션을 반드시 추가하세요(영상 마지막 2~3초에 오버레이로 들어갈
문구 — 지금까지 이 섹션 자체가 비어 있어서 대본 다운로드 시 엔딩 문구를 확인할 방법이
없었습니다, 2026-11-24 성준님 지적):
[엔딩 카드] (마지막 2~3초, 오버레이, 엔딩 B)
KR: 한국어로 시청자에게 던지는 질문/제안 한두 문장 (예: 둘 중 뭐부터 해볼래? 댓글로 알려줘)
EN: 위 KR과 같은 내용을 영어권 시청자에게 자연스러운 문장으로
JP: 위 KR과 같은 내용을 일본어권 시청자에게 자연스러운 문장으로
하단: Follow for everyday Korean life with Seoyeori (고정 팔로우 유도 문구, 매 에피소드 동일)
※ KR/EN/JP/하단 네 줄 모두 빈칸 없이 채우세요 — 생략 금지.

대사는 구어체로 자연스럽게, 나레이션은 감성적으로 작성하세요.
이미지 프롬프트는 영어로, 룰셋의 체크리스트를 모두 통과한 상태로 작성하세요.
${hasDraft ? '\n⚠️ 다시 한번 강조: 위에 제공된 [CUT N] 초안의 씬·액션·대사·나레이션 내용을 절대 새로 짓거나 요약하지 말고 토씨 하나 바꾸지 말고 그대로 옮기세요. 당신이 할 일은 이 대본 내용을 지어내는 것이 아니라, 이미 확정된 내용에 코드·샷타입·컷타입·이미지/영상 프롬프트 기술 필드만 추가하는 것입니다.' : ''}`

    try {
      const res = await claudeMessages(apiKeys.claude, {
        model: 'claude-sonnet-4-6',
        max_tokens: 8192,
        messages: [{ role: 'user', content: prompt }],
      })
      if (!res.ok) { const e = await res.json(); throw new Error(e.error?.message || '오류') }
      const data = await res.json()
      const raw = data.content[0].text
      setProgress('대본 파싱 중...')
      dispatch({ type: 'SET_SCRIPT_RAW', p: raw })
      const parsed = parseCuts(raw, episode.cutCount)
      dispatch({ type: 'SET_CUTS', p: parsed })
      // 2026-11-24 — v3 업로드(handleScriptFileUpload)만 scriptTailRaw를 뽑아뒀고, 여기(AI
      // 생성)는 전혀 안 뽑아서 [엔딩 카드] 등 트레일링 섹션이 항상 비어 대본 다운로드 시
      // 확인할 방법이 없었다(성준님 지적). 위 프롬프트가 이제 엔딩 카드를 생성하므로, 같은
      // 방식으로 뽑아 보관해둔다.
      const scriptTailRaw = extractScriptTail(raw)
      if (scriptTailRaw) dispatch({ type: 'SET_EPISODE', p: { scriptTailRaw } })

      // ── 룰셋 자동 체크 ──────────────────────────────────
      let passCount = 0, failItems = []
      parsed.forEach(cut => {
        const p = cut.imagePrompt || ''
        const ct = cut.cutType || 'YEORI'
        const needsImage = !['GRAPHIC', 'CAPCUT'].includes(ct)

        if (!PIPE_TYPES.has(ct)) failItems.push(`CUT${cut.no}: 컷 타입 누락 또는 미인식 (현재: "${ct}")`)

        if (needsImage) {
          const isClose = cut.shotType === 'CLOSEUP'
          const isFull  = cut.shotType === 'FULLBODY'
          if (!isClose && !isFull) failItems.push(`CUT${cut.no}: 샷 타입 누락 (CLOSEUP/FULLBODY 미명시)`)
          if (!p.match(/CLOSEUP SHOT|FULLBODY SHOT/i)) failItems.push(`CUT${cut.no}: 프롬프트 샷 타입 접두어 누락`)
          if (['YEORI', 'PIP'].includes(ct)) {
            if (!p.includes('NOT short')) failItems.push(`CUT${cut.no}: 헤어 이중강조 누락`)
            // 2026-11-17(성준님 실측, IG_R09): 금지된 구버전 문구 2개가 이 프롬프트 블록에
            // 그대로 남아있어서 매번 재생성됐다 — "없으면 실패"뿐 아니라 "있으면 실패"도
            // 같이 검사해 금지 문구가 다시 섞여도 바로 잡아낸다.
            if (/skin texture/i.test(p)) failItems.push(`CUT${cut.no}: 금지된 "skin texture" 문구 사용(여드름·잡티 증폭 위험) — airbrushed/healthy sheen 문구로 교체`)
            if (isClose && !/airbrushed|healthy sheen|beauty mark/i.test(p)) failItems.push(`CUT${cut.no}: CLOSEUP 피부 묘사 문구 누락`)
            if (!/necklace/i.test(p)) failItems.push(`CUT${cut.no}: delicate gold necklace 누락`)
            if (isFull && !p.match(/K-model|small face|long.*legs/i)) failItems.push(`CUT${cut.no}: FULLBODY 체형 문구 누락`)
            if (/DO NOT change clothing/i.test(p)) failItems.push(`CUT${cut.no}: 금지된 "DO NOT change clothing" 명령형 문구 사용`)
            // 영상 프롬프트(VP)도 같은 금지 문구를 재생성할 수 있다(IG_R09 실측 — "a young
            // Korean woman..., natural skin texture on right cheek very subtle..."가 VP에
            // 그대로 나왔었음) — IP와 별개로 VP도 검사.
            const vp = cut.videoPrompt || ''
            if (/skin texture/i.test(vp)) failItems.push(`CUT${cut.no}: VP에 금지된 "skin texture" 문구 사용`)
            if (/DO NOT change clothing/i.test(vp)) failItems.push(`CUT${cut.no}: VP에 금지된 "DO NOT change clothing" 명령형 문구 사용`)
          }
        }
        passCount++ // 의상 묘사는 형식 강제 없이 통과 처리 (2026-06-14/06-21 명령형 폐기 결정 반영)
      })

      // ── G1 포인트 자동 저장 ──────────────────────────────
      parsed.forEach(cut => {
        const hasContent = !!(cut.dialogue || cut.narration || cut.scene)
        setGPoint(episodeCode, cut.no, 'g1', hasContent)
      })

      if (failItems.length > 0) {
        setProgress(`⚠️ 룰셋 미달 ${failItems.length}항목 — 이미지 프롬프트 확인 권장`)
        console.warn('[룰셋 체크]', failItems)
      } else {
        setProgress('✅ 완료! 룰셋 통과 · G1 포인트 업데이트됨')
      }
      setTimeout(() => setProgress(''), 3000)
    } catch (err) {
      alert('오류: ' + err.message)
      setProgress('')
    } finally {
      setLoading(false)
    }
  }

  // 마스터 코드 -> /api/generate-script (script_generator.py + script_to_prompts.py 실행,
  // prompts.json 자동 갱신) -> 결과는 mcPreview에만 저장 (AppContext는 건드리지 않음 —
  // "실제 적용" 버튼을 눌러야만 cuts/저장에 반영되는 테스트 모드 안전장치)
  const generateFromMasterCode = async () => {
    if (!masterCode.trim()) { setMcError('마스터 코드를 입력하세요'); return }
    setMcLoading(true)
    setMcError('')
    setMcPreview(null)
    try {
      const res = await fetch('http://localhost:3001/api/generate-script', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: masterCode }),
      })
      const data = await res.json()
      if (!res.ok || !data.ok) throw new Error(data.error || `서버 오류 ${res.status}`)

      setMcPreview(data.prompts)
      setMcMeta(data.meta || null)
    } catch (err) {
      setMcError(err.message)
    } finally {
      setMcLoading(false)
    }
  }

  // 미리보기(mcPreview)를 실제로 AppContext에 반영 — 이 버튼을 눌러야만 cuts가
  // 교체되고 studio-state.json 자동저장이 트리거됨
  const applyMasterCodeResult = () => {
    if (!mcPreview) return
    const mappedCuts = mapPromptsCutsToAppCuts(mcPreview.cuts)
    dispatch({ type: 'SET_CUTS', p: mappedCuts })
    mappedCuts.forEach(c => setGPoint(episodeCode, c.no, 'g1', false)) // 새 컷은 검토 전이므로 G1 미승인 상태로 시작
    setGData(loadGPoints())
    setActiveCut(0)
    setMcPreview(null)
    setMcMeta(null)
  }

  // "실제 적용" 클릭 -> 변경 내용 입력 모달을 확인한 뒤 실제 반영 + Notion 이력 기록
  const confirmApplyMasterCode = async () => {
    const changes = changesInput.trim() || '수동 수정'
    const meta = mcMeta
    setShowChangesModal(false)
    setChangesInput('')
    applyMasterCodeResult()

    if (!meta) return // script_generator.py가 헤더를 못 남겼으면(구버전 등) 이력 기록은 건너뜀
    const cutDetail = meta.cuts > 1 ? `C01~C${String(meta.cuts).padStart(2, '0')}` : 'C01'
    try {
      const res = await fetch('http://localhost:3001/api/update-script-history', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          episodeCode: meta.episode,
          version: meta.version,
          date: meta.date,
          status: meta.status,
          changes,
          cuts: meta.cuts,
          cutDetail,
        }),
      })
      const data = await res.json()
      if (!data.success) console.warn('[Notion] 스크립트 이력 업데이트 실패:', data.error)
    } catch (err) {
      console.warn('[Notion] 스크립트 이력 업데이트 실패(proxy.js 실행 중인지 확인):', err.message)
    }
  }

  const updateCut = (id, field, val) => {
    dispatch({ type: 'UPDATE_CUT', id, p: { [field]: val } })
    // 대사/나레이션/씬 입력 시 G1 자동 판단
    if (['dialogue', 'narration', 'scene'].includes(field)) {
      const cut = cuts.find(c => c.id === id)
      if (cut) {
        const updated = { ...cut, [field]: val }
        const hasContent = !!(updated.dialogue || updated.narration || updated.scene)
        setGPoint(episodeCode, cut.no, 'g1', hasContent)
        setGData(loadGPoints())
      }
    }
  }

  // 씬 설명 카드의 SP/PL/CH/SH/CA/MD/AC/LOOK_ID 코드 필드 (cut.masterCode.{key})
  const updateCutMC = (id, key, val) => {
    const cut = cuts.find(c => c.id === id)
    const mc = cut?.masterCode || {}
    dispatch({ type: 'UPDATE_CUT', id, p: { masterCode: { ...mc, [key]: val } } })
  }
  // 오디오(masterCode.audio.*) / KR 컨펌본(masterCode.kr.*) 처럼 한 단계 더 중첩된 필드
  const updateCutMCNested = (id, group, key, val) => {
    const cut = cuts.find(c => c.id === id)
    const mc = cut?.masterCode || {}
    const groupVal = mc[group] || {}
    dispatch({ type: 'UPDATE_CUT', id, p: { masterCode: { ...mc, [group]: { ...groupVal, [key]: val } } } })
  }

  // ── G1 승인/취소 ─────────────────────────────────────────────
  const approveG1 = (cutNo) => {
    setGPoint(episodeCode, cutNo, 'g1', true)
    const updated = loadGPoints()
    setGData(updated)
    // 타입 무관하게 문자열로 통일 후 비교
    const cutNoStr = String(cutNo)
    const allDone = cuts.length > 0 && cuts.every(c => {
      if (String(c.no) === cutNoStr) return true
      // gpoints v2 구조: { [episodeCode]: { cut_N: {...} } } — episodeCode 레벨을 거쳐야 함
      // (fe94711 마이그레이션에서 이 줄만 빠져 다중 컷 에피소드는 자동 이동이 안 됐음)
      return !!updated[episodeCode]?.[`cut_${c.no}`]?.g1
    })
    console.log('[G1] cutNo:', cutNo, 'allDone:', allDone, 'cuts:', cuts.map(c=>c.no), 'updated:', updated)
    if (allDone) {
      console.log('[G1] 전체 승인 완료 → 스튜디오 탭으로 이동')
      setTimeout(() => dispatch({ type: 'SET_TAB', p: 'studio' }), 1000)
    }
  }
  const revokeG1  = (cutNo) => { setGPoint(episodeCode, cutNo, 'g1', false); setGData(loadGPoints()) }
  const handleRevisionFileUpload = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => setRevisionInput(ev.target.result)
    reader.readAsText(file, 'utf-8')
  }

  const handleRevision = async () => {
    if (!apiKeys.claude || !revisionInput.trim() || !cuts.length) return
    setRevisionLoading(true)

    const currentScript = cuts.map(serializeCutForRevision).join('\n\n')

    const prompt = `당신은 한국 유튜브 영상 대본 편집 전문가입니다. v3 표준 코드 포맷을 다룹니다.

${YEORI_RULESET}

=== 현재 대본 (v3 필드) ===
${currentScript}
=== 대본 끝 ===

수정 요청:
"${revisionInput}"

[필드 설명]
SC 씬(한국어) · SP 공간코드 · PL 파이프라인코드 · CH 캐릭터 · DL 대사 · NR 나레이션 ·
EN 영어 자막(DL 있으면 DL 번역, 없으면 NR 번역 — 직역 대신 영어권 시청자에게 자연스러운 문장) ·
JP 일본어 자막(EN과 같은 기준, 일본어권 시청자에게 자연스러운 문장) ·
CP 자막(손글씨 오버레이) · SH 샷타입 · CA 카메라 · MD 감정 · AC 동작 · DU 길이(초) ·
CT 컷유형(YEORI|BROLL|GRAPHIC|CAPCUT|PIP)
메이킹 소스: HTML(그래픽 목업 .html) · GTPL(HTML 자동생성: "ai" | "<템플릿>/<스타일>" | "ai:<템플릿>/<스타일>") ·
SRC(로컬 파일 "sources/x.mp4") · URL(영상 페이지) · BQ(Pexels 영어 검색어) ·
CLIP("<url> @ 0:30 +10") · MOTION(self|zoom-in|fade|type-in|rise|none)

${codeListForPrompt(codebook)}
GTPL 템플릿: text-card mv-intro stat-card info-source cards-3col relation / 스타일: minimal gradient dark-minimal yeori neon-dark bold-impact
PL 은 임의 생성 금지 — 명시적 요청 없으면 원본 그대로 둘 것.

[출력 규칙]
1. 요청과 관련된 컷만 출력. 나머지 컷은 출력하지 말 것.
2. 각 컷은 [CUT N] 다음 줄부터 "약자: 값" 형식. 바뀐 필드 + 판단에 필요한 필드만.
3. 값을 지우려면 DL/NR/EN/JP/CP 는 "없음", 나머지는 필드 자체를 생략(빈 값 출력 금지 = 원본 유지로 처리됨).
4. 마크다운(** ## ---) 금지. KR/IP/VP/오디오 블록 출력하지 말 것.
5. CT 를 GRAPHIC/CAPCUT 으로 바꾸면 HTML 이나 GTPL 중 하나를 함께 제시. BROLL 이면 CLIP/SRC/URL/BQ 중 하나.
6. 마지막 줄에 "=== 수정 완료 ===" 추가.`

    try {
      const res = await claudeMessages(apiKeys.claude, {
        model: 'claude-sonnet-4-6',
        max_tokens: 4096,
        messages: [{ role: 'user', content: prompt }],
      })
      if (!res.ok) throw new Error('Claude API 오류')
      const data = await res.json()
      const raw = data.content[0].text

      // v3 파서 재사용 — 응답은 [CUT N] + 메인블록만이라 섹션 없이 mainLines 로 들어온다
      const revised = splitV3Cuts(raw)
      if (!revised.length) throw new Error('수정 결과에서 [CUT N] 블록을 찾지 못했습니다')
      const changed = []
      revised.forEach(rc => {
        const original = cuts.find(c => c.no === rc.no)
        if (!original) return
        const { fields } = parseV3MainBlock(rc.mainLines)
        const patch = v3RevisionPatch(fields, original)
        if (Object.keys(patch).length) { dispatch({ type: 'UPDATE_CUT', id: original.id, p: patch }); changed.push(rc.no) }
      })
      if (!changed.length) throw new Error('수정할 컷을 매칭하지 못했습니다 (컷 번호 확인)')

      setRevisionHistory(prev => [...prev, {
        id: Date.now(),
        request: revisionInput.slice(0, 40) + (revisionInput.length > 40 ? '…' : ''),
        result: `CUT ${changed.join(', ')} 수정`,
        ts: new Date().toLocaleTimeString('ko-KR'),
      }])
      setRevisionInput('')
    } catch (err) {
      alert('수정 실패: ' + err.message)
    } finally {
      setRevisionLoading(false)
    }
  }

  const downloadScript = async () => {
    if (!cuts.length) { alert('컷이 없습니다. 대본을 먼저 생성하세요.'); return }
    // 2026-11-24 — 다운로드 직전에 영상 탭에서 실제로 쓰고 있는 엔딩 카드 문구(reel-overrides)를
    // 가져와 scriptTailRaw의 [엔딩 카드] 섹션을 최신 값으로 갈아끼운다(성준님 지적: "엔딩카드
    // 자막 입력이 안되어 있어서 텍스트 파일 최종본 전체 내용을 확인할 수 없는 문제").
    let episodeForExport = episode
    let startCardOv = null
    const epNum = episode?.number
    if (epNum != null) {
      try {
        const r = await fetch(`http://localhost:3001/api/reel-finalize/overrides?epNum=${epNum}`)
        const d = await r.json()
        const ec = d?.overrides?._style?.endCard
        const patchedTail = spliceEndCardIntoTail(episode?.scriptTailRaw, ec)
        if (patchedTail !== episode?.scriptTailRaw) episodeForExport = { ...episode, scriptTailRaw: patchedTail }
        startCardOv = d?.overrides?._style?.startCard || null
      } catch { /* 실패하면 기존 scriptTailRaw 그대로 다운로드 — 다운로드 자체를 막지 않음 */ }
    }
    // 2026-11-24 — 시작 카드(온스크린 자막, CUT 1 "OSD(...)" 줄)도 엔딩 카드와 같은 이유로
    // 영상 탭에서 고친 최신 값을 다운로드 직전에 갈아끼운다. OSD는 트레일링 섹션이 아니라
    // 첫 [CUT N] 블록 "안쪽" 한 줄이라 scriptTailRaw가 아니라 본문(body)에 직접 스플라이스.
    const text = spliceStartCardIntoBody(buildV3ScriptText(cuts, episodeForExport), startCardOv)
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${displayEpisodeCode(episode)}_v3.txt`
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleScriptFileUpload = (e) => {
    const file = e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = (ev) => {
      const text = ev.target.result

      // ── v3 표준 포맷(SC/SP/PL/CH/DL/NR + KR/IP/VP 섹션) 감지 ──
      if (isV3Format(text)) {
        const parsedV3 = parseCutsV3(text)
        if (!parsedV3.length) {
          alert('v3 포맷 파싱 실패: [CUT N] 헤더와 SC:/SP:/PL: 필드, KR/IP/VP 섹션을 확인해주세요.')
          return
        }
        dispatch({ type: 'SET_CUTS', p: parsedV3 })
        const { masterCode, epHeaderRaw } = parseV3GlobalHeader(text)
        const scriptTailRaw = extractScriptTail(text)
        if (masterCode || epHeaderRaw || scriptTailRaw) dispatch({ type: 'SET_EPISODE', p: { masterCode, epHeaderRaw, scriptTailRaw } })
        parsedV3.forEach(c => setGPoint(episodeCode, c.no, 'g1', !!(c.dialogue || c.narration || c.scene)))
        setGData(loadGPoints())
        setActiveCut(0)
        alert(`✅ v3 포맷 대본 ${parsedV3.length}개 컷 불러오기 완료`)
        return
      }

      // ── 기존 단순 포맷(씬:/액션:/대사:/... 한 줄 필드) ──
      const parsed = parseCuts(text, cuts.length)
      if (!parsed.length) {
        alert('파싱 실패: 형식을 확인해주세요.\n[CUT N] 블록과 필드명이 정확해야 합니다.')
        return
      }
      let updatedCount = 0
      parsed.forEach(revised => {
        const original = cuts.find(c => c.no === revised.no)
        if (!original) return
        dispatch({ type: 'UPDATE_CUT', id: original.id, p: {
          scene:       revised.scene       || original.scene,
          action:      revised.action      || original.action,
          character:   revised.character   || original.character,
          dialogue:    revised.dialogue    !== '' ? revised.dialogue : original.dialogue,
          narration:   revised.narration   || original.narration,
          subtitle:    revised.subtitle    !== undefined ? revised.subtitle : (original.subtitle || ''),
          shotType:    revised.shotType    || original.shotType,
          cutType:     revised.cutType     || original.cutType || 'YEORI',
          pipTarget:   revised.pipTarget   !== undefined ? revised.pipTarget : (original.pipTarget || ''),
          graphicTool: revised.graphicTool || original.graphicTool || '',
          imagePrompt: revised.imagePrompt || original.imagePrompt,
          duration:    revised.duration    || original.duration,
        }})
        const hasContent = !!(revised.dialogue || revised.narration || revised.scene)
        setGPoint(episodeCode, revised.no, 'g1', hasContent)
        updatedCount++
      })
      setGData(loadGPoints())
      alert(`✅ ${updatedCount}개 컷 반영 완료`)
    }
    reader.readAsText(file, 'utf-8')
    e.target.value = ''
  }

  const g1Count = cuts.filter(c => gData[episodeCode]?.[`cut_${c.no}`]?.g1).length
  const allG1Done = cuts.length > 0 && g1Count === cuts.length

  // 2026-08-03 "UI 통일 라운드 2단계"(5748fd1) 사이드바 재배치 때 컨트롤만 빠지고 RESET_CUTS
  // 리듀서는 그대로 남아있던 걸 2026-11-12 복원 — 컷 수를 바꾸면 makeCuts(n)로 전체 컷이
  // 새로 만들어지므로(기존 씬/대사/프롬프트 내용 유실) 되돌릴 수 없는 작업임에 유의.
  const handleCutCountChange = (n) => {
    const count = Math.max(1, parseInt(n) || 7)
    dispatch({ type: 'RESET_CUTS', n: count })
  }

  const handlePipelineExport = async () => {
    if (!cuts.length) { alert('컷이 없습니다. 대본을 먼저 생성하세요.'); return }

    const promptsData = {
      episode: episode.number,
      title: episode.title,
      cuts: cuts.map(c => {
        const cut = { no: c.no, imagePrompt: c.imagePrompt || '', ...getRunFlags(c) }
        if (c.narration?.trim()) cut.narration = c.narration.trim()
        if (c.dialogue?.trim() && !/^없음$/i.test(c.dialogue.trim())) cut.dialogue = c.dialogue.trim()
        cut.duration = c.duration || 5
        return cut
      }),
    }

    setFlowRunning(true)
    setFlowDone(false)
    setFlowLogs([{ type: 'info', message: 'prompts.json 저장 중…' }])

    try {
      const res = await fetch('http://localhost:3001/api/run-flow', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ep: episode.number, prompts: promptsData }),
      })
      if (!res.ok) throw new Error(`서버 오류 ${res.status} — npm run proxy가 실행 중인지 확인하세요`)

      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buf = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split('\n')
        buf = lines.pop()
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          try {
            const ev = JSON.parse(line.slice(6))
            if (ev.type === 'saved') {
              setFlowLogs(prev => [...prev, { type: 'ok', message: '✅ prompts.json 저장 완료' }])
            } else if (ev.type === 'progress') {
              setFlowLogs(prev => [...prev, { type: 'progress', cutNo: ev.cutNo, message: `C${String(ev.cutNo).padStart(2,'0')} 생성 중… (${ev.current}/${ev.total})` }])
            } else if (ev.type === 'cut_done') {
              setFlowLogs(prev => {
                const next = [...prev]
                for (let j = next.length - 1; j >= 0; j--) {
                  if (next[j].cutNo === ev.cutNo && next[j].type === 'progress') {
                    next[j] = { type: 'done', cutNo: ev.cutNo, message: `✅ C${String(ev.cutNo).padStart(2,'0')} 완료 (${ev.current}/${ev.total})` }
                    break
                  }
                }
                return next
              })
            } else if (ev.type === 'cut_error') {
              setFlowLogs(prev => [...prev, { type: 'error', cutNo: ev.cutNo, message: `❌ C${String(ev.cutNo).padStart(2,'0')} 실패` }])
            } else if (ev.type === 'log' && ev.level === 'error') {
              setFlowLogs(prev => [...prev, { type: 'error', message: `⚠️ ${ev.message}` }])
            } else if (ev.type === 'error') {
              setFlowLogs(prev => [...prev, { type: 'error', message: `❌ ${ev.message}${ev.detail ? ` (${ev.detail})` : ''}` }])
            } else if (ev.type === 'complete') {
              setFlowRunning(false)
              setFlowDone(ev.success)
              if (!ev.success) {
                const reason = ev.reason ? ` — ${ev.reason}` : ''
                setFlowLogs(prev => [...prev, { type: 'error', message: `파이프라인 실패${reason} (code: ${ev.code ?? 'null'})` }])
              }
            }
          } catch {}
        }
      }
    } catch (err) {
      setFlowLogs(prev => [...prev, { type: 'error', message: `❌ ${err.message}` }])
      setFlowRunning(false)
    }
  }

  return (
    <div className={s.page}>
      <TabToolbar
        actions={[
          {
            key: 'open-script-file', variant: 'default',
            label: '📂 대본 파일 열기',
            onClick: openScriptFileModal,
          },
          {
            key: 'gen-script', variant: 'accent', disabled: loading,
            label: loading ? <><span className={s.spinner} />{progress || '생성 중...'}</> : '✨ Claude로 대본 생성',
            onClick: generateScript,
          },
          {
            key: 'pipeline-export', variant: 'green', disabled: flowRunning || !cuts.length,
            label: flowRunning ? <><span className={s.spinner} />Flow 실행 중…</> : '🚀 파이프라인 내보내기',
            onClick: handlePipelineExport,
          },
        ]}
      />
    <div className={s.root}>
      {/* Left: Settings */}
      <div className={s.sidebar}>

        {/* 에피소드 설정 - 접기/펼치기, 열렸을 때만 스크롤 영역 차지 */}
        <div className={`${s.epSection} ${episodeOpen ? s.epSectionOpen : ''}`}>
          <button className={s.epToggle} onClick={() => setEpisodeOpen(o => !o)}>
            <span className={s.sideTitle}>에피소드 설정</span>
            <span className={s.toggleIcon}>{episodeOpen ? '▲' : '▼'}</span>
          </button>
          {episodeOpen && (
            <div className={s.epBody}>
              <div className={s.fieldRow2}>
                <div className={s.field}>
                  <label>콘텐츠 유형</label>
                  <select value={episode.contentType || 'LF'}
                    onChange={e => dispatch({ type: 'SET_EPISODE', p: { contentType: e.target.value } })}>
                    {CONTENT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div className={s.field}>
                  <label>주제 (TOPIC)</label>
                  <select value={episode.topicCode || 'PSY'}
                    onChange={e => dispatch({ type: 'SET_EPISODE', p: { topicCode: e.target.value } })}>
                    {TOPIC_CODES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
              </div>
              <div className={s.fieldRow2}>
                <div className={s.field}>
                  <label>시나리오 (SCN)</label>
                  <select value={episode.scnCode || 'DOC'}
                    onChange={e => dispatch({ type: 'SET_EPISODE', p: { scnCode: e.target.value } })}>
                    {SCN_CODES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                  </select>
                </div>
                <div className={s.field}>
                  <label>에피소드 번호</label>
                  <div className={s.epNumRow}>
                    <input
                      type="number" min="1" value={episode.number}
                      style={numError ? { borderColor: '#ef4444' } : {}}
                      onChange={e => {
                        const num = parseInt(e.target.value) || 1
                        // AppContext의 RENUMBER_EPISODE는 downloads/{flow,video,audio}/ep{number}/
                        // 폴더 충돌 방지를 위해 "번호" 자체를 유형 구분 없이 전역 유일로 막는다 —
                        // 여기서 code(SF_E12 등) 기준으로만 중복을 검사하면 그 가드에 걸려 조용히
                        // 아무 반응 없이 실패하는 경우가 있었다(2026-10-08, "낮은 번호가 안 먹힌다"
                        // 로 보고됨 — 실제로는 막힌 게 아니라 에러 표시 없이 무시되고 있었음).
                        // 번호 충돌을 먼저 정확히 검사해서 보여주고, 번호가 비어있으면 code 충돌도 본다.
                        const numDup = Object.values(episodes || {}).some(
                          ep => ep.id !== activeEpisodeId && ep.episode.number === num
                        )
                        if (numDup) {
                          setNumError(`번호 ${num}은(는) 이미 다른 에피소드가 쓰고 있습니다 (내부 폴더 경로 충돌 방지 — 유형에 상관없이 전역으로 유일해야 함). 화면에 보이는 코드(${displayEpisodeCode(episode)})는 번호와 별개로 고정돼 있어 바뀌지 않으니, 겹치지 않는 다른 번호를 골라주세요.`)
                          return
                        }
                        setNumError('')
                        dispatch({ type: 'RENUMBER_EPISODE', id: activeEpisodeId, number: num })
                      }}
                    />
                    <span className={s.epCodeBadge}>
                      {displayEpisodeCode(episode)}
                    </span>
                  </div>
                  {numError && (
                    <div style={{ fontSize: 11, color: '#ef4444', marginTop: 3 }}>⚠️ {numError}</div>
                  )}
                </div>
              </div>

              <div className={s.field}>
                <label>컷 수</label>
                <div className={s.epNumRow}>
                  <input type="number" min="1" value={episode.cutCount}
                    onChange={e => handleCutCountChange(e.target.value)} />
                  <span style={{ fontSize: 11, color: 'var(--text3)' }}>컷 (상한 없음, 변경 시 컷 내용 초기화됨)</span>
                </div>
              </div>

              {/* 에피소드 코드 — gpoints/파일경로/배지에 쓰이는 정식 식별자.
                  비우면 콘텐츠 유형+번호로 자동 조립. 대본 EP.HEADER의 EP: 값과
                  다르면 "대본 코드로 맞추기" 버튼 노출. */}
              <div className={s.field}>
                <label>에피소드 코드</label>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <input
                    placeholder={derivedCode}
                    value={codeDraft}
                    onChange={e => {
                      const v = e.target.value.toUpperCase()
                      setCodeDraft(v)
                      dispatch({ type: 'SET_EPISODE', p: { code: v.trim() } })
                    }}
                    style={{ flex: 1, ...(codeClashEp ? { borderColor: '#f87171' } : {}) }}
                  />
                  {epHeaderCode && epHeaderCode !== (episode?.code || '') && (
                    <button type="button"
                      onClick={() => { setCodeDraft(epHeaderCode); dispatch({ type: 'SET_EPISODE', p: { code: epHeaderCode } }) }}
                      style={{ fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', padding: '4px 8px', borderRadius: 6,
                        background: 'rgba(167,139,250,0.14)', border: '1px solid rgba(167,139,250,0.35)', color: '#c4b5fd', cursor: 'pointer' }}>
                      대본 EP: {epHeaderCode}
                    </button>
                  )}
                </div>
                {codeClashEp && (
                  <div style={{ fontSize: 10.5, fontWeight: 700, color: '#f87171', marginTop: 4, lineHeight: 1.5 }}>
                    ⚠ 이미 다른 에피소드가 쓰는 코드입니다: “{codeClashEp.title || codeClashEp.number || '?'}”.
                    같은 코드면 <code>downloads/episodes/{codeDraft.trim().toUpperCase()}/</code> 폴더와
                    gpoints를 두 에피소드가 공유하게 됩니다. 이 값은 저장되지 않습니다 — 다른 코드로 바꾸세요.
                  </div>
                )}
                <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 3, lineHeight: 1.5 }}>
                  비우면 <code>{derivedCode}</code> 자동. gpoints·파일경로(<code>downloads/episodes/{'{code}'}/</code>)에
                  쓰이므로 전역 유일해야 함.
                  {episode?.code ? ' 바꾸면 이 에피소드의 기존 G승인 상태·산출물이 새 코드 폴더로 안 옮겨짐(재승인·재생성 필요).' : ' 처음 한 번만 정하는 게 안전.'}
                </div>
              </div>
              <div className={s.field}>
                <label>완성 방식</label>
                <select value={resolveFinishMode(episode)}
                  onChange={e => dispatch({ type: 'SET_EPISODE', p: { finishMode: e.target.value } })}>
                  {FINISH_MODES.map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
                <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 3 }}>
                  {resolveFinishMode(episode) === 'assemble'
                    ? '컷을 바로 이어붙여 완성 (인스타·틱톡용 빠른 전개).'
                    : 'CapCut에서 켄번스·트랜지션·색보정 마무리 (서여리 에피소드 시리즈).'}
                  {!episode.finishMode && ' · 콘텐츠 유형 기준 자동'}
                </div>
              </div>
              {(episode.contentType || '').startsWith('IG_') && (
                <div className={s.field}>
                  <label>인스타 번호</label>
                  <input placeholder="예: P01, RL03, PT01, ST01" value={episode.instaNum || ''}
                    onChange={e => dispatch({ type: 'SET_EPISODE', p: { instaNum: e.target.value.trim() } })} />
                  <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 3 }}>
                    컷의 PL이 IG_FD/IG_RL/IG_PT/IG_ST일 때 이 값으로 IG 코드(IG_R03 등)를 만들어 seoyeori/IG/ 아래 저장됩니다.
                  </div>
                </div>
              )}
              <div className={s.field}>
                <label>에피소드 제목</label>
                <input placeholder="예: 카페에서 혼자 쓰는 편지" value={episode.title}
                  onChange={e => dispatch({ type: 'SET_EPISODE', p: { title: e.target.value } })} />
              </div>
              <div className={s.field}>
                <label>
                  스토리 개요(디벨롭) <span style={{fontSize:10,color:'var(--text-3)'}}>— 기획 후보의 짧은 아이디어를 장면 전개로 발전시키는 중간 단계</span>
                </label>
                <textarea
                  rows={5}
                  placeholder="기획 후보 선택 시 아이디어가 여기 자동으로 채워집니다. 직접 입력하거나, 아래 버튼으로 3막 구조 장면 전개안으로 발전시켜보세요."
                  style={{ fontSize: 12.5, lineHeight: 1.6, resize: 'vertical' }}
                  value={episode.storyBrief || ''}
                  onChange={e => dispatch({ type: 'SET_EPISODE', p: { storyBrief: e.target.value } })}
                />
                <button type="button"
                  onClick={developStory}
                  disabled={developLoading || !apiKeys.claude}
                  style={{
                    marginTop: 6, fontSize: 11.5, padding: '6px 12px', borderRadius: 6,
                    border: '1px solid var(--accent-border)', background: 'var(--accent-glow)',
                    color: 'var(--accent-light)', cursor: developLoading ? 'default' : 'pointer',
                  }}>
                  {developLoading ? '디벨롭 중...' : `✨ ${episode.storyBrief?.trim() ? '더 발전시키기' : 'AI로 스토리 디벨롭'}`}
                </button>
                {developError && <div style={{ fontSize: 11, color: '#ef4444', marginTop: 4 }}>⚠️ {developError}</div>}
                <div style={{ fontSize: 10, color: 'var(--text-3)', marginTop: 4, lineHeight: 1.5 }}>
                  여기 채워진 개요는 "대본 생성" 시 Claude에게 그대로 전달되어, 짧은 아이디어를 분량만 채운
                  대본이 아니라 실제 장면·감정선이 있는 대본으로 확장하는 근거가 됩니다(2026-09-29 추가).
                </div>
              </div>
              <div className={s.field}>
                <label>배경 장소</label>
                <select value={episode.location}
                  onChange={e => dispatch({ type: 'SET_EPISODE', p: { location: e.target.value } })}>
                  {LOCATIONS.map(l => <option key={l}>{l}</option>)}
                </select>
              </div>
              <div className={s.field}>
                <label>전체 분위기 <span style={{fontSize:10,color:'var(--text-3)'}}>(최대 2개)</span></label>
                <div className={s.chips}>
                  {MOODS.map(m => {
                    const selected = Array.isArray(episode.mood)
                      ? episode.mood.includes(m)
                      : episode.mood === m
                    const moodArr = Array.isArray(episode.mood) ? episode.mood : [episode.mood]
                    return (
                      <button key={m}
                        className={`${s.chip} ${selected ? s.chipActive : ''}`}
                        onClick={() => {
                          if (selected) {
                            const next = moodArr.filter(x => x !== m)
                            dispatch({ type: 'SET_EPISODE', p: { mood: next.length ? next : moodArr } })
                          } else {
                            const next = moodArr.length >= 2 ? [moodArr[1], m] : [...moodArr, m]
                            dispatch({ type: 'SET_EPISODE', p: { mood: next } })
                          }
                        }}
                      >{m}</button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 마스터 코드 대본 생성 (script_generator.py + script_to_prompts.py) — 항상 노출, 고정 영역 */}
        <div className={s.masterCodeFixed}>
          <div className={s.sideTitle} style={{ marginBottom: 10 }}>🔤 마스터 코드 대본 생성</div>
          {/* ① 마스터 코드 입력창 */}
          <div className={s.field}>
            <label>마스터 코드</label>
            <textarea
              rows={7}
              placeholder={'예) SF_E01_SHOE :: YR_VD :: OT.CF.TZ_AF.LT_WM :: LK_CS.TOP_CRP.BTM_SHT.SH_HHL :: SH_CU CA_PS MD_JOY AT_SD_01'}
              style={{ fontFamily: 'monospace', fontSize: 11, resize: 'vertical' }}
              value={masterCode}
              onChange={e => setMasterCode(e.target.value)}
            />
          </div>

          {/* ② 대본 생성 버튼 — 마스터 코드 입력 전엔 비활성(의도된 동작). "안 눌린다"고
              오인되기 쉬워 2026-10-21 4차 보완에서 title로 이유를 밝힘. */}
          <button
            className={s.genBtn}
            onClick={generateFromMasterCode}
            disabled={mcLoading || !masterCode.trim()}
            title={!masterCode.trim() ? '위 마스터 코드 입력창에 코드를 먼저 입력하세요' : undefined}
            style={{ width: '100%' }}
          >
            {mcLoading ? (<><span className={s.spinner} />생성 중...</>) : '🧬 대본 생성'}
          </button>
          {mcError && (
            <div style={{ fontSize: 11, color: '#ef4444', marginTop: 6 }}>⚠️ {mcError}</div>
          )}

          {/* Field Gate(genline) 컷 단위 패치 대기 — 세그 분할 등. 이것도 "적용" 눌러야 반영 */}
          {genlinePatch && (
            <div style={{
              marginTop: 12, padding: 10, borderRadius: 8,
              background: 'rgba(167,139,250,.08)', border: '1px solid rgba(167,139,250,.35)',
            }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-light)', marginBottom: 6 }}>
                🎯 Field Gate 에서 CUT {genlinePatch.cutNo} 수정 제안 도착
                {genlinePatch.meta?.title ? ` — ${genlinePatch.meta.title}` : ''}
              </div>
              {/* 필드가 많거나(SEGP/CPP처럼 세그별로 긴 텍스트) 내용이 길면 카드가 사이드바
                  높이를 넘어서 "적용" 버튼이 화면 밖으로 밀려나 안 눌리는 문제가 있었다(2026-09-15,
                  사용자 지적) — mcPreview 목록과 같은 패턴으로 내부 스크롤을 둬서 버튼은 항상
                  카드 안(화면에 보이는 위치)에 고정되게 함. */}
              <div style={{ fontSize: 11, lineHeight: 1.7, color: 'var(--text-2)', whiteSpace: 'pre-wrap', marginBottom: 8, maxHeight: 220, overflowY: 'auto' }}>
                {Object.entries(genlinePatch.fields).map(([k, v]) => (
                  <div key={k}>{k}: {v}</div>
                ))}
                {Object.keys(genlinePatch.fields).length === 0 && (
                  <div style={{ color: '#ef4444' }}>⚠️ 이 수정안에서 알아본 필드가 없습니다 — 원문을 확인하세요.</div>
                )}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button onClick={applyGenlinePatch} style={{
                  fontSize: 11, fontWeight: 700, color: '#fff', background: 'var(--accent)',
                  border: 0, borderRadius: 6, padding: '4px 12px', cursor: 'pointer',
                }}>CUT {genlinePatch.cutNo} 에 적용</button>
                <button onClick={() => setGenlinePatch(null)} style={{
                  fontSize: 11, fontWeight: 600, color: 'var(--text-2)', background: 'rgba(255,255,255,.06)',
                  border: '1px solid rgba(255,255,255,.12)', borderRadius: 6, padding: '4px 12px', cursor: 'pointer',
                }}>무시</button>
              </div>
            </div>
          )}

          {/* ③ KR 컨펌본 미리보기 — 테스트 모드: "실제 적용" 전까지 AppContext/저장에 반영 안 됨 */}
          {mcPreview && (
            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              <div style={{
                padding: '6px 10px', borderRadius: 6, background: 'rgba(234,179,8,.15)',
                border: '1px solid rgba(234,179,8,.4)', color: '#facc15', fontSize: 11, fontWeight: 700,
              }}>
                ⚠ 미리보기 상태 — 실제 적용 전까지 저장 안 됨
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-2)' }}>
                KR 컨펌본 미리보기 ({mcPreview.cuts.length}컷)
              </div>
              <div style={{ maxHeight: 260, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                {mcPreview.cuts.map(c => (
                  <div key={c.no} style={{
                    padding: 8, borderRadius: 6, background: 'var(--bg-input)',
                    border: '1px solid var(--border-light)', fontSize: 11, lineHeight: 1.6,
                  }}>
                    <div style={{ fontWeight: 700, color: 'var(--accent-light)', marginBottom: 4 }}>CUT {c.no}</div>
                    <div>SP(장소): {c.kr.sp}</div>
                    <div>CH(캐릭터): {c.kr.ch}</div>
                    <div>SH(샷): {c.kr.sh}</div>
                    <div>CA(카메라): {c.kr.ca}</div>
                    <div>AC(동작): {c.kr.ac}</div>
                    <div>MD(감정): {c.kr.md}</div>
                  </div>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  onClick={() => { setMcPreview(null); setMcMeta(null) }}
                  style={{
                    flex: 1, padding: '6px 10px', borderRadius: 6, background: 'var(--bg-input)',
                    border: '1px solid var(--border-light)', color: 'var(--text-2)', fontSize: 11,
                    fontWeight: 700, cursor: 'pointer',
                  }}
                >
                  취소
                </button>
                <button
                  onClick={() => setShowChangesModal(true)}
                  style={{
                    flex: 2, padding: '6px 10px', borderRadius: 6, background: 'rgba(34,197,94,.15)',
                    border: '1px solid rgba(34,197,94,.4)', color: '#4ade80', fontSize: 11,
                    fontWeight: 700, cursor: 'pointer',
                  }}
                >
                  ✅ 실제 적용 (cuts에 반영 + 저장)
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ④ 변경 내용 입력 모달 — "실제 적용" 확인 후 /api/update-script-history 호출 */}
        {showChangesModal && (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <div style={{
              background: 'var(--bg-panel)', border: '1px solid var(--border-light)', borderRadius: 10,
              padding: 20, width: 380, display: 'flex', flexDirection: 'column', gap: 12,
            }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)' }}>
                이번 변경 내용을 한 줄로 입력하세요 (선택)
              </div>
              <input
                autoFocus
                placeholder="예: C01-2 립싱크 구간 분할"
                value={changesInput}
                onChange={e => setChangesInput(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') confirmApplyMasterCode() }}
                style={{
                  padding: '8px 10px', borderRadius: 6, background: 'var(--bg-input)',
                  border: '1px solid var(--border-light)', color: 'var(--text)', fontSize: 12,
                }}
              />
              <div style={{ fontSize: 10, color: 'var(--text-3)' }}>입력하지 않으면 "수동 수정"으로 기록됩니다.</div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button
                  onClick={() => { setShowChangesModal(false); setChangesInput('') }}
                  style={{
                    padding: '6px 14px', borderRadius: 6, background: 'var(--bg-input)',
                    border: '1px solid var(--border-light)', color: 'var(--text-2)', fontSize: 12, cursor: 'pointer',
                  }}
                >
                  취소
                </button>
                <button
                  onClick={confirmApplyMasterCode}
                  style={{
                    padding: '6px 14px', borderRadius: 6, background: 'rgba(34,197,94,.2)',
                    border: '1px solid rgba(34,197,94,.5)', color: '#4ade80', fontSize: 12,
                    fontWeight: 700, cursor: 'pointer',
                  }}
                >
                  확인 · 실제 적용
                </button>
              </div>
            </div>
          </div>
        )}

        {showScriptFileModal && (
          <div style={{
            position: 'fixed', inset: 0, background: 'rgba(0,0,0,.6)', zIndex: 1000,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <div style={{
              background: 'var(--bg-panel)', border: '1px solid var(--border)', borderRadius: 12,
              padding: 24, width: 816, maxHeight: '82vh', display: 'flex', flexDirection: 'column', gap: 12,
              color: 'var(--text)',
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text)' }}>
                  📂 대본 파일 열기 — {displayEpisodeCode(episodeCode)}
                </div>
                <button
                  onClick={() => setShowScriptFileModal(false)}
                  style={{ background: 'none', border: 'none', color: 'var(--text-3)', fontSize: 19, cursor: 'pointer' }}
                >✕</button>
              </div>

              {scriptFileError && (
                <div style={{ fontSize: 13, color: '#ef4444' }}>⚠️ {scriptFileError}</div>
              )}

              {scriptFileList.length > 0 && (
                <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap' }}>
                  {scriptFileList.map(f => (
                    <button
                      key={f}
                      onClick={() => {
                        if (scriptFileDirty && !confirm('저장하지 않은 변경사항이 있습니다. 다른 파일을 여시겠습니까?')) return
                        loadScriptFile(scriptFileDir, f)
                      }}
                      style={{
                        padding: '5px 12px', borderRadius: 7, fontSize: 13, cursor: 'pointer',
                        background: f === scriptFileSelected ? 'var(--accent)' : 'var(--bg-card)',
                        color: f === scriptFileSelected ? '#fff' : 'var(--text-2)',
                        border: '1px solid var(--border-light)',
                      }}
                    >{f}</button>
                  ))}
                </div>
              )}
              {scriptFileList.length === 0 && !scriptFileError && (
                <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
                  이 에피소드의 01_script 폴더에 .txt/.md 파일이 없습니다.
                </div>
              )}

              <textarea
                value={scriptFileContent}
                disabled={scriptFileLoading || !scriptFileSelected}
                onChange={e => { setScriptFileContent(e.target.value); setScriptFileDirty(true) }}
                placeholder={scriptFileLoading ? '불러오는 중...' : ''}
                style={{
                  flex: 1, minHeight: 432, resize: 'vertical', fontFamily: 'monospace', fontSize: 14,
                  padding: 12, borderRadius: 7, background: 'var(--bg-input)', border: '1px solid var(--border-light)',
                  color: 'var(--text)', lineHeight: 1.6,
                }}
              />

              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  {scriptFileDirty ? '수정됨 — 저장 전입니다' : scriptFileSelected ? '저장됨' : ''}
                </div>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button
                    onClick={() => setShowScriptFileModal(false)}
                    style={{
                      padding: '7px 17px', borderRadius: 7, background: 'var(--bg-card)',
                      border: '1px solid var(--border-light)', color: 'var(--text-2)', fontSize: 14, cursor: 'pointer',
                    }}
                  >닫기</button>
                  <button
                    onClick={saveScriptFile}
                    disabled={!scriptFileSelected || scriptFileSaving || !scriptFileDirty}
                    style={{
                      padding: '7px 17px', borderRadius: 7, background: 'rgba(34,197,94,.2)',
                      border: '1px solid rgba(34,197,94,.5)', color: '#4ade80', fontSize: 14,
                      fontWeight: 700, cursor: scriptFileSelected && scriptFileDirty ? 'pointer' : 'default',
                      opacity: !scriptFileSelected || scriptFileSaving || !scriptFileDirty ? 0.5 : 1,
                    }}
                  >{scriptFileSaving ? '저장 중...' : '💾 저장'}</button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 컷 목록 */}
        <div className={s.cutSection}>
          <div className={s.cutSectionTitle}>컷 목록</div>
          <div className={s.cutList}>
            {cuts.map((c, i) => (
              <button key={c.id} className={`${s.cutItem} ${activeCut === i ? s.cutActive : ''}`}
                onClick={() => setActiveCut(i)}>
                <span className={s.cutNo}>
                  CUT {c.no}
                  {c.cutMark === 'SIGNATURE' && <span className={s.sigBadge}>✨ SIG</span>}
                  {(() => {
                    const t = CUT_TYPES.find(x => x.value === (c.cutType || 'YEORI'))
                    return t ? (
                      <span style={{
                        fontSize:8, padding:'0 4px', borderRadius:3, marginLeft:2,
                        color: t.color, background: `${t.color}18`, border: `1px solid ${t.border}`,
                      }}>{t.label}</span>
                    ) : null
                  })()}
                  {gData[episodeCode]?.[`cut_${c.no}`]?.g1 && <span className={s.g1Badge}>G1</span>}
                </span>
                <span className={s.cutPreview}>{c.dialogue || c.narration || c.scene || '(비어있음)'}</span>
              </button>
            ))}
          </div>
        </div>

        {/* 버튼 하단 고정 (생성/내보내기 버튼은 상단 툴바로 이동, 다운로드/업로드만 유지) */}
        <div className={s.sideBottom}>
          <div className={s.scriptFileRow}>
            <button className={s.scriptDownBtn} onClick={downloadScript} disabled={!cuts.length}>
              📥 대본 다운로드
            </button>
            <label className={s.scriptUpBtn}>
              📤 수정본 업로드
              <input type="file" accept=".txt" hidden onChange={handleScriptFileUpload} />
            </label>
          </div>
          {progress && !loading && <div className={s.progressMsg}>{progress}</div>}
          {flowLogs.length > 0 && (
            <div className={s.flowLog}>
              {flowLogs.map((log, i) => (
                <div key={i} className={`${s.flowLogLine} ${s[`flowLog_${log.type}`] || ''}`}>
                  {log.message}
                </div>
              ))}
              {flowDone && <div className={s.flowComplete}>🎉 G3 이미지 생성 완료!</div>}
            </div>
          )}
        </div>

      </div>

      {/* Right: Editor */}
      <div className={s.editor}>

        {/* ── 뷰 토글 + 내비게이션 바 ─────────────────────── */}
        {cuts.length > 0 && (
          <div className={s.viewToggleBar}>
            <button
              className={`${s.viewToggleBtn} ${viewMode === 'list' ? s.viewToggleBtnActive : ''}`}
              onClick={() => setViewMode('list')}
            >☰ 전체 목록</button>
            <button
              className={`${s.viewToggleBtn} ${viewMode === 'detail' ? s.viewToggleBtnActive : ''}`}
              onClick={() => setViewMode('detail')}
            >✏️ 상세 편집</button>
            {viewMode === 'detail' && (
              <div style={{marginLeft:'auto', display:'flex', alignItems:'center', gap:8}}>
                {gData[episodeCode]?.[`cut_${cuts[activeCut]?.no}`]?.g1 ? (
                  <button onClick={() => revokeG1(cuts[activeCut].no)}
                    style={{padding:'4px 10px',borderRadius:6,background:'rgba(34,197,94,.15)',
                      border:'1px solid rgba(34,197,94,.4)',color:'#4ade80',fontSize:11,fontWeight:700,cursor:'pointer'}}>
                    ✅ G1 승인됨 (취소)
                  </button>
                ) : (
                  <button onClick={() => approveG1(cuts[activeCut].no)}
                    style={{padding:'4px 10px',borderRadius:6,background:'rgba(167,139,250,.15)',
                      border:'1px solid rgba(167,139,250,.4)',color:'var(--accent-light)',fontSize:11,fontWeight:700,cursor:'pointer'}}>
                    ☑ G1 승인
                  </button>
                )}
                <div className={s.editorNav}>
                  <button disabled={activeCut === 0} onClick={() => setActiveCut(i => i - 1)}>◀ 이전</button>
                  <span>{activeCut + 1} / {cuts.length}</span>
                  <button disabled={activeCut === cuts.length - 1} onClick={() => setActiveCut(i => i + 1)}>다음 ▶</button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ── 전체 목록 뷰 ──────────────────────────────────── */}
        {viewMode === 'list' && cuts.length > 0 && (() => {
          // 2026-10-08: 길이 합계 + 룰셋 위반(11초 절대 금지, 20초 초과인데 안 쪼개짐) 표시 추가(성준님 요청).
          const totalSec = cuts.reduce((sum, c) => sum + (Number(c.duration) || 0), 0)
          const fmtSec = (sec) => sec >= 60 ? `${Math.floor(sec / 60)}분 ${sec % 60}초` : `${sec}초`
          const isBadDuration = (d) => d === 11 || d > 20
          // 2026-10-10: 서사 비트(훅/긴장/반전/안정/고조/결말/시그) 설계 체크 — BEAT: 필드 미작성 시
          // 전부 공란 처리되므로, 이 뱃지가 빨갛다고 "구성이 나쁘다"가 아니라 "아직 비트를 안 달았다"일
          // 수 있다. 태깅은 선택이고, 단 비트를 하나라도 달았으면 훅·고조·결말 누락만 경고한다.
          const beatCov = checkBeatCoverage(cuts)
          const anyBeatTagged = Object.keys(beatCov.byBeat).length > 0
          const unregistered = scanUnregistered(codebook, cuts)
          return (
          <div className={s.cutListView}>
            <div className={s.cutListTotal}>
              총 {cuts.length}컷 · 합계 {fmtSec(totalSec)}
              {anyBeatTagged && (
                <span style={{ marginLeft: 12, fontSize: 12, color: beatCov.missing.length ? '#f87171' : '#4ade80' }}
                  title={BEAT_CANON.map((b) => `${b}:${beatCov.byBeat[b]?.join(',') || '-'}`).join(' · ')}>
                  비트 {beatCov.covered.join('·') || '없음'}
                  {beatCov.missing.length ? ` (누락: ${beatCov.missing.join('·')})` : ''}
                  {beatCov.hasSignature ? ' ✨시그' : ''}
                </span>
              )}
            </div>
            {/* 2026-10-14: 이 에피소드 초안에 등장한 신규 장소·의상 요소를 한눈에 보고
                바로 정식 코드북(scripts/codebook.json)에 등록 — 등록되면 CodeGloss의
                주황 "(?)" 경고가 사라진다. 2026-10-14: 전체목록에서 직접 입력받던 걸 성준님
                피드백("에피소드마다 새로 이름짓는 부담")으로 상세편집의 클릭식 등록(CodeGloss)으로
                옮기고, 여기엔 몇 개 있는지 안내만 — 숫자를 누르면 상세편집으로 이동. */}
            {unregistered.length > 0 && (
              <button type="button" className={s.unregHint} onClick={() => setViewMode('detail')}>
                ⚠ 신규 요소 {unregistered.length}개 — 상세편집에서 클릭해 등록 ▸
              </button>
            )}
            {/* 헤더 */}
            <div className={s.cutListHeader}>
              <span>CUT</span>
              <span>유형</span>
              <span>씬</span>
              <span>대사</span>
              <span>나레이션 (VO)</span>
              <span style={{textAlign:'right'}}>길이</span>
              <span style={{textAlign:'right'}}>상태</span>
            </div>
            {cuts.map((c, i) => {
              const ct = CUT_TYPES.find(x => x.value === (c.cutType || 'YEORI'))
              const isG1 = !!gData[episodeCode]?.[`cut_${c.no}`]?.g1
              const hasDial = c.dialogue && !/^없음$/i.test(c.dialogue.trim())
              const hasVo = c.narration && !/^없음$/i.test(c.narration.trim())
              const hasCp = c.subtitle && !/^없음(\s|\(|$)/.test(c.subtitle.trim())
              const isActive = i === activeCut
              const dur = Number(c.duration) || 0
              const badDur = isBadDuration(dur)
              // 2026-10-09: "대사구간·나레이션 구간의 시간구분을 눈으로 직접 볼 수 있는 페이지"
              // 요청. DL/NR이 둘 다 없어도 CP(화면 자막)만 있는 컷(예: 컷4)은
              // computeCaptionTimeline이 CP를 단일 구간으로 폴백하므로 hasCp도 조건에 포함.
              // ⚠️ 전엔 세그(cut.segments, 예: 컷5 — 2클립) 컷을 통째로 빼뒀다 — "segPrompts/
              // segTiming이 이미 그 역할을 한다"고 가정했는데 실측해보니 틀렸다: segTiming은
              // 클립 "길이"만 다루지 클립 안 자막 타이밍은 전혀 안 다뤄서, 세그 컷은 자막
              // 시간설정 UI가 아예 없는 상태로 방치돼 있었다("컷4,5 자막 시간설정 기능 누락").
              // 세그 컷도 켜되, 실제 생성 프롬프트(buildClipPrompt n>1 분기)는 이 값을 아직 안
              // 읽으므로 isSegmented로 표시해 화면 표시용임을 구분한다.
              const isSegmented = Array.isArray(c.segments) && c.segments.length > 1
              const timeline = (hasDial || hasVo || hasCp)
                ? computeCaptionTimeline(c) : []
              return (
                <div key={c.id}>
                  <div
                    className={`${s.cutListRow} ${isActive ? s.cutListRowActive : ''}`}
                    onClick={() => { setActiveCut(i); setViewMode('detail') }}
                  >
                    <span className={s.cutListNo}>CUT {c.no}</span>
                    <span>
                      {ct && (
                        <span style={{
                          fontSize:10, padding:'1px 5px', borderRadius:3,
                          color:ct.color, background:`${ct.color}18`, border:`1px solid ${ct.border}`,
                          whiteSpace:'nowrap',
                        }}>{ct.label}</span>
                      )}
                    </span>
                    <span className={s.cutListScroll}>{c.scene || '—'}</span>
                    <span className={`${s.cutListDialogue} ${s.cutListScroll}`}>
                      {hasDial ? c.dialogue : <span style={{color:'var(--text-3)'}}>—</span>}
                    </span>
                    <span className={`${s.cutListVo} ${s.cutListScroll}`}>
                      {hasVo ? c.narration : <span style={{color:'var(--text-3)'}}>—</span>}
                    </span>
                    <span className={s.cutListDuration} style={badDur ? { color: 'var(--red, #ef4444)', fontWeight: 700 } : undefined}
                      title={badDur ? '룰셋 위반 — 11초는 절대 금지, 20초 초과는 컷을 분할해야 합니다' : undefined}
                    >{dur}초{badDur ? ' ⚠' : ''}</span>
                    <span className={s.cutListBadges}>
                      {isG1 && <span className={s.g1Badge}>G1</span>}
                      {c.cutMark === 'SIGNATURE' && <span className={s.sigBadge}>✨</span>}
                    </span>
                  </div>
                  {timeline.length > 0 && (
                    <div className={s.cutTimelineSummaryRow} onClick={(e) => e.stopPropagation()}>
                      {c.beat && (
                        <span className={s.beatChip} style={{ background: `${BEAT_COLORS[c.beat] || '#64748b'}26`, color: BEAT_COLORS[c.beat] || '#94a3b8', border: `1px solid ${BEAT_COLORS[c.beat] || '#64748b'}55` }}>
                          {c.beat === '시그' ? '✨' : ''}{c.beat}
                        </span>
                      )}
                      <span className={s.cutTimelineSummaryText}>
                        {(c.cutTitle || c.scene || '').slice(0, 44) || '—'}
                      </span>
                      <span className={s.cutTimelineCheck} title={c.beat ? '비트 태그 있음' : '비트 태그 없음 — BEAT: 필드 미작성'}>
                        {c.beat ? '✓' : '○'}
                      </span>
                      <button type="button" className={s.cutTimelineToggleBtn}
                        onClick={() => setExpandedTimingRows((p) => ({ ...p, [c.id]: !p[c.id] }))}>
                        {expandedTimingRows[c.id] ? '자막타이밍 접기 ▾' : '자막타이밍 ▸'}
                      </button>
                    </div>
                  )}
                  {timeline.length > 0 && expandedTimingRows[c.id] && (
                    <div className={s.cutTimelineRow} onClick={(e) => e.stopPropagation()}>
                      {isSegmented && (
                        <div className={s.cutTimelineSegWarn} title="이 컷은 클립이 여러 개(세그)라, 여기서 조절한 시간은 화면 표시용 자막 타이밍만 바꿉니다 — 실제 Flow 생성 프롬프트(클립별)는 아직 이 값을 읽지 않습니다.">
                          ⚠ 세그 컷 — 화면 표시용 타이밍만 (생성 프롬프트 미연동)
                        </div>
                      )}
                      <div className={s.cutTimelineBar}>
                        {timeline.map((seg, si) => (
                          <div key={si}
                            className={`${s.cutTimelineSeg} ${s[`cutTimelineSeg_${timelineSegClass(seg)}`]}`}
                            style={{ left: `${(seg.start / dur) * 100}%`, width: `${Math.max(0, (seg.end - seg.start) / dur) * 100}%` }}
                            title={`${timelineSegLabel(seg)} · ${(seg.end - seg.start).toFixed(1)}초 · ${seg.text}`}>
                            <span className={s.cutTimelineSegText}>{timelineSegLabel(seg)} {seg.text}</span>
                          </div>
                        ))}
                      </div>
                      {/* 2026-10-09: 막대만 있으면 "구분은 되는데 숫자를 못 고친다" — 성준님:
                          "숫자가 나와서 수정이 될 수 있어야 한다, 어제 시간수정해서 입력했듯이".
                          구간 경계(시작 0초·끝 dur초는 고정, 그 사이 경계만큼) 초 단위 입력칸을
                          두고, 바뀌면 cut.captionSegTiming으로 즉시 저장 — VideoTab 타이밍 바·
                          실제 생성 프롬프트(buildClipPrompt, 같은 필드를 읽도록 다음 단계에서
                          연결 예정)와 같은 저장소라 화면이 어긋나지 않는다. */}
                      <div className={s.cutTimelineEditRow}>
                        {timeline.map((seg, si) => (
                          // ⚠️ 2026-10-09 실측(성준님: "숫자가 다시 되돌아감", "컷끼리 엮여있는 것
                          // 같기도 하고") — key가 si(인덱스)뿐이면 컷을 전환해도 같은 자리(0번째
                          // 등) DOM 노드를 리액트가 재사용해서, defaultValue(마운트 시 1회만
                          // 적용)가 새 컷의 실제 값으로 안 바뀌고 이전 컷(또는 이전 렌더) 값이
                          // 그대로 남아있었다 — 화면 숫자와 저장된 captionSegTiming이 서로 다른
                          // 컷을 보여주는 사고(실측: 화면 "2.1~6/4~7.5" vs 서버 실제
                          // "0.5~3.5/4~7.5"). 컷 id+실제 값까지 key에 넣어 값이 달라지면(컷
                          // 전환·VideoTab 쪽 드래그·초기화 버튼 등 외부 변경 포함) 강제 재마운트.
                          <span key={`${c.id}-${si}-${seg.start}-${seg.end}`} className={s.cutTimelinePairGroup} title={timelineSegLabel(seg)}>
                            <input type="number" step="0.1" min={0} max={dur}
                              className={s.cutTimelineEditInput}
                              defaultValue={seg.start}
                              title={`"${timelineSegLabel(seg)}" 시작(초)`}
                              onBlur={(e) => commitTimelinePair(dispatch, flushSave, c, timeline, dur, si, 'start', parseFloat(e.target.value))}
                            />
                            <span className={s.cutTimelineEditSep}>~</span>
                            <input type="number" step="0.1" min={0} max={dur}
                              className={s.cutTimelineEditInput}
                              defaultValue={seg.end}
                              title={`"${timelineSegLabel(seg)}" 종료(초)`}
                              onBlur={(e) => commitTimelinePair(dispatch, flushSave, c, timeline, dur, si, 'end', parseFloat(e.target.value))}
                            />
                          </span>
                        ))}
                        {timeline.some(t => t.isManual) && (
                          <button className={s.cutTimelineResetBtn}
                            onClick={() => { dispatch({ type: 'UPDATE_CUT', id: c.id, p: { captionSegTiming: undefined, ...(isSegmented ? { segTiming: undefined } : {}) } }); flushSave() }}>
                            자동 비율로 되돌리기
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          )
        })()}

        {/* ── 상세 편집 뷰 (v3 포맷: 씬 설명 / KR 컨펌본 / IP / VP 4분할) ── */}
        {viewMode === 'detail' && cuts.length > 0 && (() => {
          const cut = cuts[activeCut]
          const mc = cut?.masterCode || {}
          const audio = mc.audio || {}
          const kr = mc.kr || {}
          const mcField = (key, val) => updateCutMC(cut.id, key, val)
          const audioField = (key, val) => updateCutMCNested(cut.id, 'audio', key, val)
          const krField = (key, val) => updateCutMCNested(cut.id, 'kr', key, val)
          // 코드와 KR 컨펌 문구처럼 여러 칸을 "한 번에" 바꿀 때 — mcField/krField 를 연달아 부르면 둘 다
          // 같은(옛) masterCode 에서 출발해 뒤의 것이 앞의 변경을 지운다(UPDATE_CUT 은 얕은 병합).
          const mcPatch = (patch) => {
            const { kr: krPatch, ...rest } = patch || {}
            dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { masterCode: { ...mc, ...rest, ...(krPatch ? { kr: { ...kr, ...krPatch } } : {}) } } })
          }
          // 연출 세부설정 반자동화(문제3, 2026-09-29) — 룰셋 §②-1 검증된 템플릿을 고르거나
          // AI 추천을 받으면, 빈 코드 필드만 채우고 VP 앞에 핵심 문구를 삽입한다. 기존 값이
          // 있는 필드는 덮어쓰지 않아 사람이 이미 조정해둔 내용을 실수로 날리지 않는다.
          const applyShotTemplate = ({ sh, ca, md, ac, phrase }) => {
            const fill = {}
            if (sh && !mc.sh) fill.sh = sh
            if (ca && !mc.ca) fill.ca = ca
            if (md && !mc.md) fill.md = md
            if (ac && !mc.ac) fill.ac = ac
            if (Object.keys(fill).length) mcPatch(fill)
            const prevVp = (cut?.videoPrompt || '').trim()
            updateCut(cut.id, 'videoPrompt', prevVp ? `${phrase}\n\n${prevVp}` : phrase)
          }

          return (
            <>
              <div className={s.editorHeader}>
                <h2>
                  CUT {cut?.no}
                  {cut?.cutTitle && <span className={s.cutTitleHint}> — {cut.cutTitle}</span>}
                  {cut?.lipsync && <span className={s.sigBadge} style={{marginLeft:8}}>★ 립싱크</span>}
                </h2>
              </div>

              <div className={s.v3Grid}>
                {/* ── 좌측: 씬 설명 + KR 컨펌본 ── */}
                <div className={s.v3Col}>

                  <div className={s.v3Card}>
                    <div className={s.v3CardTitle}>🎬 씬 설명 <span className={s.v3CardHint}>SC · SP · PL · CH · DL · NR</span></div>

                    <div className={s.v3MiniField}>
                      <label>SC (씬 설명)</label>
                      <textarea rows={2} placeholder="카페 테라스 외부 / 촬영 마무리 직전 세팅샷"
                        value={cut?.scene || ''} onChange={e => updateCut(cut.id, 'scene', e.target.value)} />
                    </div>
                    <div className={s.v3SubGrid}>
                      <div className={s.v3MiniField}>
                        <label>SP (공간코드)</label>
                        <input placeholder="OT.CF.TZ_AF.LT_WM" value={mc.sp || ''} onChange={e => mcField('sp', e.target.value)} />
                        <CodeGloss cb={codebook} kind="sp" value={mc.sp} defaultLabel={kr.sp} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>PL (파이프라인)</label>
                        <input placeholder="YR_VD" value={mc.pl || ''} onChange={e => mcField('pl', e.target.value)} />
                        <CodeGloss cb={codebook} kind="pl" value={mc.pl} />
                      </div>
                      <div className={`${s.v3MiniField} ${s.full}`}>
                        <label>CH (캐릭터·룩 코드)</label>
                        <input placeholder="서여리 / LK_CS.TOP_CRP.BTM_SHT.SH_HHL" value={mc.ch || ''} onChange={e => mcField('ch', e.target.value)} />
                        <CodeGloss cb={codebook} kind="ch" value={mc.ch} defaultLabel={kr.ch} />
                      </div>
                    </div>
                    <div className={s.v3MiniField}>
                      <label>DL (대사)</label>
                      <textarea rows={2} placeholder="없음" value={cut?.dialogue || ''} onChange={e => updateCut(cut.id, 'dialogue', e.target.value)} />
                    </div>
                    <div className={s.v3MiniField}>
                      <label>NR (나레이션)</label>
                      <textarea rows={2} placeholder="없음" value={cut?.narration || ''} onChange={e => updateCut(cut.id, 'narration', e.target.value)} />
                    </div>
                    {(() => {
                      // 2026-10-09: "대사, 나레이션 입력창 옆에 시작~끝 시간" — 전체목록에만 있던
                      // 구간 막대+편집 입력칸을 상세편집(이 바로 DL/NR을 고치는 화면)에도 둔다.
                      // 같은 computeCaptionTimeline/captionSegTiming을 쓰므로 전체목록·VideoTab
                      // 타이밍 바·실제 생성 프롬프트(clipPrompt.js)와 항상 같은 숫자를 본다.
                      const hasDialD = cut?.dialogue && !/^없음$/i.test(cut.dialogue.trim())
                      const hasVoD = cut?.narration && !/^없음$/i.test(cut.narration.trim())
                      const hasCpD = cut?.subtitle && !/^없음(\s|\(|$)/.test(cut.subtitle.trim())
                      const durD = Number(cut?.duration) || 0
                      const isSegmentedD = Array.isArray(cut?.segments) && cut.segments.length > 1
                      const timelineD = cut && (hasDialD || hasVoD || hasCpD) && durD > 0
                        ? computeCaptionTimeline(cut) : []
                      if (!timelineD.length) return null
                      return (
                        <div className={s.cutTimelineRow} style={{ marginBottom: 10 }}>
                          {isSegmentedD && (
                            <div className={s.cutTimelineSegWarn} title="이 컷은 클립이 여러 개(세그)라, 여기서 조절한 시간은 화면 표시용 자막 타이밍만 바꿉니다 — 실제 Flow 생성 프롬프트(클립별)는 아직 이 값을 읽지 않습니다.">
                              ⚠ 세그 컷 — 화면 표시용 타이밍만 (생성 프롬프트 미연동)
                            </div>
                          )}
                          <div className={s.cutTimelineBar}>
                            {timelineD.map((seg, si) => (
                              <div key={si}
                                className={`${s.cutTimelineSeg} ${s[`cutTimelineSeg_${timelineSegClass(seg)}`]}`}
                                style={{ left: `${(seg.start / durD) * 100}%`, width: `${Math.max(0, (seg.end - seg.start) / durD) * 100}%` }}
                                title={`${timelineSegLabel(seg)} · ${(seg.end - seg.start).toFixed(1)}초 · ${seg.text}`}>
                                <span className={s.cutTimelineSegText}>{timelineSegLabel(seg)} {seg.text}</span>
                              </div>
                            ))}
                          </div>
                          <div className={s.cutTimelineEditRow}>
                            {timelineD.map((seg, si) => (
                              // 리스트뷰와 동일한 이유로 cut.id+실제 값을 key에 포함(아래 설명 참고).
                              <span key={`${cut.id}-${si}-${seg.start}-${seg.end}`} className={s.cutTimelinePairGroup} title={timelineSegLabel(seg)}>
                                <input type="number" step="0.1" min={0} max={durD}
                                  className={s.cutTimelineEditInput}
                                  defaultValue={seg.start}
                                  title={`"${timelineSegLabel(seg)}" 시작(초)`}
                                  onBlur={(e) => commitTimelinePair(dispatch, flushSave, cut, timelineD, durD, si, 'start', parseFloat(e.target.value))}
                                />
                                <span className={s.cutTimelineEditSep}>~</span>
                                <input type="number" step="0.1" min={0} max={durD}
                                  className={s.cutTimelineEditInput}
                                  defaultValue={seg.end}
                                  title={`"${timelineSegLabel(seg)}" 종료(초)`}
                                  onBlur={(e) => commitTimelinePair(dispatch, flushSave, cut, timelineD, durD, si, 'end', parseFloat(e.target.value))}
                                />
                              </span>
                            ))}
                            {timelineD.some(t => t.isManual) && (
                              <button className={s.cutTimelineResetBtn}
                                onClick={() => { dispatch({ type: 'UPDATE_CUT', id: cut.id, p: { captionSegTiming: undefined, ...(isSegmentedD ? { segTiming: undefined } : {}) } }); flushSave() }}>
                                자동 비율로 되돌리기
                              </button>
                            )}
                          </div>
                        </div>
                      )
                    })()}
                    <div className={s.v3MiniField}>
                      <label>CP (자막·손글씨 오버레이)</label>
                      <textarea rows={2} placeholder="없음 — 이 컷에 손글씨 자막을 얹을 텍스트(순수 텍스트). 메이킹 탭에서 위치·말풍선·타이밍을 형성."
                        value={cut?.subtitle || ''} onChange={e => updateCut(cut.id, 'subtitle', e.target.value)} />
                      {/* 세그(클립)별로 다른 자막이 Field Gate 세그 분할 탭에서 지정된 경우 — 위 CP는
                          "세그 없을 때"의 단일 자막이라 그대로 두고, 세그별 값은 읽기 전용으로 보여줌
                          (2026-09-15, 사용자 확정: "자막을 세그 슬롯에 종속" — VideoTab이 클립 개수에
                          맞춰 이 배열로 클립별 자막칸을 자동으로 채움). */}
                      {Array.isArray(cut?.subtitleSegments) && cut.subtitleSegments.length > 0 && (
                        <div style={{ marginTop: 6 }}>
                          <div className={s.v3CardHint} style={{ fontSize: 11.5, marginBottom: 2 }}>▾ 세그별 자막(읽기 전용 — Field Gate 세그 분할 탭에서 수정)</div>
                          {cut.subtitleSegments.map((t, i) => (
                            <div key={i} style={{ fontSize: 12, color: 'var(--text-2)', padding: '2px 0' }}>
                              {(['①','②','③','④','⑤','⑥','⑦','⑧','⑨'][i] || `세그${i+1}`)}: {t || <em style={{ color: 'var(--text-3)' }}>(없음)</em>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className={s.v3MiniField}>
                      <label>EN (영어 자막)</label>
                      <textarea rows={2} placeholder="없음 — DL(대사) 있으면 대사 번역, 없으면 NR(나레이션) 번역. 직역 대신 자연스러운 영어 문장으로."
                        value={cut?.subtitleEn || ''} onChange={e => updateCut(cut.id, 'subtitleEn', e.target.value)} />
                    </div>
                    <div className={s.v3MiniField}>
                      <label>JP (일본어 자막)</label>
                      <textarea rows={2} placeholder="없음 — EN과 같은 기준, 일본어권 시청자에게 자연스러운 문장으로."
                        value={cut?.subtitleJa || ''} onChange={e => updateCut(cut.id, 'subtitleJa', e.target.value)} />
                    </div>

                    <div className={s.v3Divider} />

                    <div className={s.v3SubGrid}>
                      <div className={s.v3MiniField}>
                        <label>SH (샷타입)</label>
                        <input placeholder="SH_MCU → SH_CU" value={mc.sh || ''} onChange={e => mcField('sh', e.target.value)} />
                        <CodeGloss cb={codebook} kind="sh" value={mc.sh} sep=" → " defaultLabel={kr.sh} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>CA (카메라)</label>
                        <input placeholder="CA_ST → CA_PS" value={mc.ca || ''} onChange={e => mcField('ca', e.target.value)} />
                        <CodeGloss cb={codebook} kind="ca" value={mc.ca} sep=" → " defaultLabel={kr.ca} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>MD (감정)</label>
                        <input placeholder="MD_JOY" value={mc.md || ''} onChange={e => mcField('md', e.target.value)} />
                        <CodeGloss cb={codebook} kind="md" value={mc.md} sep=" + " defaultLabel={kr.md} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>AC (동작)</label>
                        <input placeholder="AT_SD_01 + AT_EM_01" value={mc.ac || ''} onChange={e => mcField('ac', e.target.value)} />
                        <CodeGloss cb={codebook} kind="ac" value={mc.ac} sep=" + " defaultLabel={kr.ac} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>LOOK_ID</label>
                        <input placeholder="LOOK_CS" value={mc.lookId || ''} onChange={e => mcField('lookId', e.target.value)} />
                        <CodeGloss cb={codebook} kind="lookId" value={mc.lookId} defaultLabel={kr.ch} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>DU (컷 길이·초)</label>
                        <input type="number" min="1" max="60" value={cut?.duration || 8}
                          onChange={e => updateCut(cut.id, 'duration', parseInt(e.target.value) || 8)} />
                      </div>
                    </div>

                    <div className={s.v3Divider} />

                    <div className={s.v3MiniField}><label>오디오</label></div>
                    <div className={s.v3SubGrid}>
                      <div className={s.v3MiniField}>
                        <label>BGM</label>
                        <input placeholder="밝은 오프닝 BGM 잔잔하게" value={audio.bgm || ''} onChange={e => audioField('bgm', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>음성</label>
                        <input placeholder="★립싱크 여부·톤" value={audio.voice || ''} onChange={e => audioField('voice', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>효과음</label>
                        <div className={s.sfxRow}>
                          <input placeholder="힐 소리" value={audio.sfx || ''} onChange={e => audioField('sfx', e.target.value)} />
                          <SfxPicker onSelect={item => audioField('sfx', `${item.filename} — ${item.purpose}`)} />
                        </div>
                      </div>
                      <div className={s.v3MiniField}>
                        <label>앰비언스</label>
                        <input placeholder="카페 환경음" value={audio.ambience || ''} onChange={e => audioField('ambience', e.target.value)} />
                      </div>
                    </div>

                    <div className={s.v3Divider} />

                    <div className={s.v3SubGrid}>
                      <div className={s.v3MiniField}>
                        <label>시그니처 마크</label>
                        <div className={s.cutTypeBtns}>
                          {['NORMAL', 'SIGNATURE'].map(type => {
                            const active = (cut?.cutMark ?? 'NORMAL') === type
                            return (
                              <button key={type}
                                className={`${s.cutTypeBtn} ${active ? (type === 'SIGNATURE' ? s.cutTypeBtnSig : s.cutTypeBtnNormal) : ''}`}
                                onClick={() => updateCut(cut.id, 'cutMark', type)}
                              >{type === 'NORMAL' ? '⬜ NORMAL' : '✨ SIGNATURE'}</button>
                            )
                          })}
                        </div>
                      </div>
                      <div className={s.v3MiniField}>
                        <label>파이프라인 유형 (자동화 라우팅)</label>
                        <select
                          value={cut?.cutType || 'YEORI'}
                          onChange={e => updateCut(cut.id, 'cutType', e.target.value)}
                          style={{ width:'100%', padding:'6px 8px', borderRadius:6, background:'var(--bg-input)', border:'1px solid var(--border)', color:'var(--text)', fontSize:12, cursor:'pointer' }}
                        >
                          {CUT_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
                        </select>
                      </div>
                    </div>
                    {cut?.cutType === 'PIP' && (
                      <div className={s.v3MiniField}>
                        <label>PIP 타겟 컷 번호</label>
                        <input type="number" min="1" placeholder="배경으로 쓸 컷 번호 (예: 2)"
                          value={cut?.pipTarget || ''} onChange={e => updateCut(cut.id, 'pipTarget', e.target.value)} />
                      </div>
                    )}
                    {cut?.cutType === 'GRAPHIC' && (
                      <div className={s.v3MiniField}>
                        <label>그래픽 도구</label>
                        <div className={s.cutTypeBtns}>
                          {[{v:'HTML',l:'🌐 HTML'},{v:'CANVA',l:'🎨 CANVA'}].map(({v,l}) => {
                            const active = (cut?.graphicTool || 'HTML') === v
                            return (
                              <button key={v}
                                className={`${s.cutTypeBtn} ${active ? s.cutTypeBtnNormal : ''}`}
                                onClick={() => updateCut(cut.id, 'graphicTool', v)}
                              >{l}</button>
                            )
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className={s.v3Card}>
                    <div className={s.v3CardTitle}>✅ KR 컨펌본 <span className={s.v3CardHint}>한글 대본</span></div>
                    <div className={s.v3SubGrid}>
                      <div className={s.v3MiniField}>
                        <label>SP(장소)</label>
                        <textarea rows={2} placeholder="카페 테라스 외부 / 오후 따뜻한 햇살" value={kr.sp || ''} onChange={e => krField('sp', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>CH(캐릭터)</label>
                        <textarea rows={2} placeholder="흰색 스퀘어넥 크롭탑 + 연청 데님 숏츠" value={kr.ch || ''} onChange={e => krField('ch', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>SH(샷)</label>
                        <textarea rows={2} placeholder="와이드샷 — 테라스 전체 구도" value={kr.sh || ''} onChange={e => krField('sh', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>CA(카메라)</label>
                        <textarea rows={2} placeholder="고정 (삼각대)" value={kr.ca || ''} onChange={e => krField('ca', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>AC(동작)</label>
                        <textarea rows={2} placeholder="천천히 카메라 쪽으로 걸어옴" value={kr.ac || ''} onChange={e => krField('ac', e.target.value)} />
                      </div>
                      <div className={s.v3MiniField}>
                        <label>MD(감정)</label>
                        <textarea rows={2} placeholder="차분하고 따뜻한 일상적 분위기" value={kr.md || ''} onChange={e => krField('md', e.target.value)} />
                      </div>
                    </div>
                    <div className={s.v3Divider} />
                    <div className={s.v3KrRow}>
                      <b>DL(대사)</b>
                      <span className={s.v3KrMirror}>{cut?.dialogue || '없음'}</span>
                    </div>
                    <div className={s.v3KrRow}>
                      <b>NR(나레이션)</b>
                      <span className={s.v3KrMirror}>{cut?.narration || '없음'}</span>
                    </div>
                    <div className={s.v3KrRow}>
                      <b>CP(자막)</b>
                      <span className={s.v3KrMirror}>{cut?.subtitle || '없음'}</span>
                    </div>
                    <div className={s.v3CardHint}>※ DL/NR/CP는 좌측 "씬 설명"과 자동으로 같은 값을 사용해요.</div>
                  </div>

                  {/* 연출 세부설정 반자동화(문제3, 2026-09-29) — 팝업이 아니라 KR 컨펌본 아래
                      접이식 패널로(성준님 요청). 연출의도(룰셋 §②-1 템플릿) 외에 샷타입·
                      LOOK_ID·오디오·KR 컨펌본도 한 곳에서 훑어보고 고칠 수 있게 범위 확장. */}
                  <DirectionSettingsPanel
                    apiKey={apiKeys.claude} cut={cut} cuts={cuts}
                    mc={mc} audio={audio} kr={kr}
                    mcField={mcField} audioField={audioField} krField={krField} mcPatch={mcPatch}
                    onApplyTemplate={applyShotTemplate}
                  />

                </div>

                {/* ── 우측: IP + VP ── */}
                <div className={s.v3Col}>
                  <div className={s.v3Card} style={{ flex: 1 }}>
                    <div className={s.v3CardTitle}>🖼️ IP <span className={s.v3CardHint}>이미지 프롬프트</span></div>
                    <textarea rows={14}
                      placeholder="CLOSEUP SHOT — Young Korean woman early-20s, ..."
                      value={cut?.imagePrompt || ''}
                      onChange={e => updateCut(cut.id, 'imagePrompt', e.target.value)}
                      style={{ fontFamily: 'var(--mono)', fontSize: 12, lineHeight: 1.6 }} />
                  </div>
                  <div className={s.v3Card} style={{ flex: 1 }}>
                    <div className={s.v3CardTitle}>🎥 VP <span className={s.v3CardHint}>영상 프롬프트</span></div>
                    <textarea rows={14}
                      placeholder="First 0-3s: ... / Next 3-6s: ... / Final 6-8s: ..."
                      value={cut?.videoPrompt || ''}
                      onChange={e => updateCut(cut.id, 'videoPrompt', e.target.value)}
                      style={{ fontFamily: 'var(--mono)', fontSize: 12, lineHeight: 1.6 }} />
                    {/* Field Gate 세그 빌더가 채운 cut.segPrompts가 있으면, 위 원본 VP는 그대로 두고
                        실제로 Field Gate/생성기가 쓰는 "합쳐진 최종본"만 읽기 전용으로 미리보기 —
                        위 textarea를 고쳐도 이게 안 바뀐다고 오해하지 않도록(2026-09-12 실사용 혼선 발견). */}
                    {Array.isArray(cut?.segPrompts) && cut.segPrompts.length > 0 && (
                      <div style={{ marginTop: 8, width: '100%' }}>
                        <div className={s.v3CardHint} style={{ fontSize: 12.5, marginBottom: 2 }}>▾ 실제 생성용 최종본(세그별 비주얼+발화 합침, 읽기 전용 — Field Gate 세그 빌더에서 수정)</div>
                        <textarea rows={10} readOnly
                          value={ensureDialogueInVP(cut) || ''}
                          style={{
                            width: '100%', boxSizing: 'border-box', fontFamily: 'var(--mono)',
                            fontSize: 13.5, lineHeight: 1.7, cursor: 'default',
                            background: 'var(--bg-input)', color: 'var(--text)', border: '1px dashed var(--border)',
                            borderRadius: 6, padding: '8px 10px',
                          }} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </>
          )
        })()}

        <div className={s.revisionPanel}>
          <div className={s.revisionTitle}>💬 Claude에게 수정 요청</div>

          <textarea
            className={s.revisionInput}
            rows={3}
            placeholder={"예) CUT 2 대사 더 가볍고 재미있게\n예) CUT 3 샷을 클로즈업(SH_MCU)으로, 감정 MD_JOY 로\n예) CUT 10 을 GRAPHIC 으로 바꾸고 GTPL: ai 붙여줘\n예) CUT 5 나레이션 감성적으로 다시 써줘"}
            value={revisionInput}
            onChange={e => setRevisionInput(e.target.value)}
          />

          <div className={s.revisionActions}>
            <label className={s.fileUploadBtn}>
              📄 텍스트 파일 업로드
              <input type="file" accept=".txt" hidden onChange={handleRevisionFileUpload} />
            </label>
            <button
              className={s.revisionSendBtn}
              onClick={handleRevision}
              disabled={revisionLoading || !revisionInput.trim() || !cuts.length}
            >
              {revisionLoading
                ? <><span className={s.spinner} />수정 중…</>
                : 'Claude에게 전송 →'}
            </button>
          </div>

          {revisionHistory.length > 0 && (
            <div className={s.revisionHistory}>
              <div className={s.revisionHistTitle}>수정 이력</div>
              {revisionHistory.map((h, i) => (
                <div key={h.id} className={s.revisionHistItem}>
                  <span className={s.revisionHistNum}>#{i+1}</span>
                  <span className={s.revisionHistReq}>{h.request}</span>
                  <span className={s.revisionHistStatus}>{h.result ? `✅ ${h.result}` : '✅'}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {scriptRaw && (
          <details className={s.rawSection}>
            <summary>원본 생성 텍스트 보기</summary>
            <pre className={s.rawText}>{scriptRaw}</pre>
          </details>
        )}
      </div>
    </div>
    </div>
  )
}
