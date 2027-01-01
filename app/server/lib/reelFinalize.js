// ── 릴스 최종화 모듈 ────────────────────────────────────────────────
// 파싱된 컷(scriptParserV3) + downloads/.../05_video/cut_NN.mp4 를 받아
//   컷별 편집 판단(레터박스 여부 · 자막 번인 · 효과음) → 규격화 → concat →
//   자막 .ass 번인 → 효과음/BGM 믹스 → 07_output/{CODE}_final.mp4
// 를 만든다. 판단 내역은 {CODE}_finalize.json 으로 남긴다.
//
// 호출: finalizeReel({ epNum, cuts, bgmFile?, onLog? })
//   cuts: parseCutsV3() 결과 배열 (proxy 가 ep.cuts 를 넘김)

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn } from 'node:child_process'
import * as mp from './mediaPaths.js'
import { loadOverrides } from './reelOverrides.js'
import { buildSubtitleDrawtextFilter } from './subtitleBurn.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// 손글씨체 — 레퍼런스(0808.mp4) 스타일. app/assets/fonts 번들.
const FONT = 'Gaegu'
const FONTS_SRC = path.join(__dirname, '..', '..', 'assets', 'fonts')          // Gaegu-Bold.ttf 등
const EMOJI_FONT_WIN = 'C:\\Windows\\Fonts\\seguiemj.ttf'                       // 컬러 이모지 폴백(COLR/CPAL)
const STUDIO_STATE_FILE = path.join(__dirname, '..', '..', 'studio-state.json')

// 2026-11-16: 영상 탭 "자막 디자인 설정"(글씨체·크기·색·배경 스타일·글자색)은 studio-state.json
// 최상위 videoSettings(앱 전체 공용 — 에피소드별이 아님, VideoTab.jsx와 같은 필드)에 저장된다.
// 지금까지 reelFinalize.js 는 이 값을 전혀 읽지 않아 "영상 탭 설정이 최종본에 반영 안 됨"
// (오래전부터 알려진 버그, [[project_sf_subtitle_burn_video_tab]] 11차 "버그 B")이었다 — 이제
// 기본 자막 스타일(§⑬-5, captionStyle='text')의 입력으로 실제로 읽는다.
function loadGlobalVideoSettings() {
  try {
    const j = JSON.parse(fs.readFileSync(STUDIO_STATE_FILE, 'utf-8'))
    return j.videoSettings || {}
  } catch { return {} }
}
function ffprobeVideoSize(filePath) {
  return new Promise((resolve) => {
    const proc = spawn('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=s=x:p=0', filePath], { windowsHide: true })
    let out = ''
    proc.stdout.on('data', (c) => { out += c.toString() })
    proc.on('close', () => {
      const m = out.trim().match(/^(\d+)x(\d+)/)
      resolve(m ? { width: parseInt(m[1], 10), height: parseInt(m[2], 10) } : { width: 0, height: 0 })
    })
    proc.on('error', () => resolve({ width: 0, height: 0 }))
  })
}

// ── 엔딩 카드(공유·팔로우 유도 CTA, "마지막 2초 오버레이") ──────────────────
// 대본 하단 [엔딩 카드] 섹션 — 지금까지는 어떤 파서도 캡처하지 않아 그냥 .txt 안의
// 장식용 텍스트로만 남아있었다(2026-11-16, 성준님 질문 계기로 발견). [게시 캡션]을
// 운영실에 꽂아주는 instaOps.js extractPublishCaption()과 같은 방식(원본 대본 텍스트를
// 정규식으로 섹션 추출)으로, 최종 영상 조립(G5) 단계에서 실제로 번인한다(§⑬-6).
export function loadEpisodeScriptRaw(code) {
  try {
    const sf = path.join(mp.scriptDir(code), 'script_v3.txt')
    if (fs.existsSync(sf)) return fs.readFileSync(sf, 'utf-8')
  } catch { /* noop */ }
  return ''
}
// 2026-11-23 성준님 지적: "EN:"/"JP:"/"하단:"은 대본 작성자가 보는 필드 라벨일 뿐인데,
// 지금까지 라벨까지 그대로 화면/번인 텍스트에 섞여 나왔다("EN: Which would you try
// first?..."가 영상에 그대로 구워짐). CP/DL/NR처럼 라벨은 떼고 내용만 남긴다.
// 2026-11-24 수정(성준님 요청 — "엔딩 자막(한,영,일) 작성 설정"): 라벨별로 묶어 언어별 필드로
// 반환 — 영상 탭이 KR/EN/JP/하단을 각각 독립 입력칸으로 보여주고 수정할 수 있게 한다(이전엔
// 라벨을 버리고 한 줄짜리 배열로만 반환해, 어느 줄이 어느 언어인지 호출부가 알 수 없었음).
// 라벨 없는 줄(과거 포맷 호환)은 직전에 채워진 필드에 이어붙인다.
export function extractEndCard(raw) {
  const m = String(raw || '').replace(/\r/g, '')
    .match(/^\s*\[엔딩\s*카드\][^\n]*\n([\s\S]*?)(?=\n\s*\[[^\]]+\]\s*\n|(?![\s\S]))/m)
  const out = { kr: '', en: '', ja: '', bottom: '' }
  if (!m) return out
  const LABEL = { KR: 'kr', EN: 'en', JP: 'ja', 하단: 'bottom' }
  let lastKey = 'en'
  for (const raw0 of m[1].split('\n').map((l) => l.trim()).filter(Boolean)) {
    const mm = raw0.match(/^(KR|EN|JP|하단)\s*[:：]\s*(.*)$/)
    const key = mm ? LABEL[mm[1]] : lastKey
    const text = (mm ? mm[2] : raw0).replace(/^"(.*)"$/, '$1')
    out[key] = out[key] ? `${out[key]}\n${text}` : text
    lastKey = key
  }
  return out
}

// 2026-11-24 추가 — "시작 카드"(OSD): 대본 CUT 1 블록 안의
// "OSD(첫 3초 온스크린 텍스트): EN "..." / JP "..."" 줄에서 EN/JP를 뽑는다(KR 없음 — 대본
// 포맷 자체가 EN/JP 전용). 엔딩 카드([엔딩 카드] 섹션, 트레일링)와 달리 이 줄은 CUT 블록
// "안쪽"에 있어 섹션 경계 매칭이 아니라 줄 자체를 패턴으로 찾는다 — 대본 전체에서 첫 번째
// OSD(...) 줄 하나만 쓴다(여러 컷에 중복되는 경우는 없다고 가정, 있으면 첫 번째 우선).
export function extractStartCard(raw) {
  const out = { en: '', ja: '' }
  const m = String(raw || '').replace(/\r/g, '').match(/^OSD\([^)]*\)\s*[:：]\s*(.*)$/m)
  if (!m) return out
  const enM = m[1].match(/EN\s+"([^"]*)"/)
  const jaM = m[1].match(/JP\s+"([^"]*)"/)
  if (enM) out.en = enM[1].trim()
  if (jaM) out.ja = jaM[1].trim()
  return out
}

// ── 효과음 규칙 — "AI연구소 효과음 모음집" 가이드(_shared/sfx/SFX_GUIDE.md) 기반 ─────
// 대본 "효과음:" 텍스트(+보조로 MD 감정·SC 장면)의 키워드로 매칭. 위에서부터 먼저 맞는 것.
//   at: 'start' | 'mid' | 'end'   layer:true → 자연소리(BGM 위에 길게 -18dB)
//   alts: 같은 파일이 이미 2회 쓰였을 때 대체할 동일 계열 파일들
const SFX_RULES = [
  // 특정도 높은 것 먼저
  { kw: /하트[·,\s]*별|별[·,\s]*하트|데코\s*팝업|하트.*팝업|별.*팝업/i, file: 'click/mixkit-happy-bell-alert-601.wav', at: 'start', gain: 0.5 },
  // 감성 자연소리·타이핑 (layer — BGM 과 겹쳐 길게)
  // 폰 알림·DM 도착(2026-09-25 IG_R05 컷4: "폰 진동 지잉 + DM 알림음"이 어떤 규칙에도 안 맞아 장면 추론으로 타이핑 소리가 붙었음) — 타이핑보다 먼저 본다
  { kw: /DM|디엠|알림음|푸시\s*알림|진동|지잉|notification|message\s*alert/i, file: 'pop/mixkit-message-pop-alert-2354.mp3', at: 'start', gain: 0.55 },
  { kw: /타이핑|키보드|typing|keyboard|메시지\s*작성/i, file: 'ambience/mixkit-keyboard-typing-1386.wav', at: 'start', gain: 0.4, maxDur: 4.5 },
  { kw: /마무리|엔딩|ending|피아노/i, file: 'ambience/mixkit-little-piano-game-over-1944.wav', at: 'end', gain: 0.4 },
  { kw: /슬픈\s*회상|비극|비와\s*천둥|폭우/i, file: 'ambience/mixkit-rain-and-thunder-storm-2390.wav', at: 'start', gain: 0.22, layer: true },
  { kw: /쓸쓸|잔잔한\s*슬픔|가벼운\s*비|light\s*rain/i, file: 'ambience/mixkit-light-rain-loop-2393.wav', at: 'start', gain: 0.2, layer: true },
  { kw: /불길|천둥\s*우르릉|thunder\s*rumble/i, file: 'ambience/mixkit-thunder-rumble-during-a-storm-2395.wav', at: 'start', gain: 0.24, layer: true },
  { kw: /차분한?\s*회고|물\s*흐름|water\s*flow|감성\s*회상/i, file: 'ambience/mixkit-water-flowing-ambience-loop-3126.wav', at: 'start', gain: 0.2, layer: true },
  { kw: /야외|시골|새소리|정글|birds/i, file: 'ambience/mixkit-birds-in-the-jungle-2434.wav', at: 'start', gain: 0.22, layer: true },
  { kw: /강한?\s*폭풍|거친\s*감정|위기\s*상황|wild\s*wind/i, file: 'ambience/mixkit-strong-wild-wind-in-a-storm-2407.wav', at: 'start', gain: 0.26, layer: true },
  { kw: /신비로운\s*깨달음|마법\s*알림|좋은\s*소식/i, file: 'ambience/mixkit-magic-notification-ring-2344.wav', at: 'mid', gain: 0.5 },

  // 결과 공개 직전 긴장
  { kw: /드럼\s*롤|drum\s*roll|결과\s*공개\s*직전|진실\s*공개\s*직전/i, file: 'tension/mixkit-tension-and-suspense-drum-roll-577.wav', at: 'end', gain: 0.5 },
  { kw: /냉혹|차가운\s*분위기|금속성\s*긴장|metallic\s*sweep/i, file: 'tension/mixkit-metallic-sweep-suspense-670.wav', at: 'start', gain: 0.45 },
  { kw: /클라이맥스\s*빌드업|라이저|riser|고조\s*직전/i, file: 'tension/mixkit-cinematic-trailer-riser-790.wav', at: 'end', gain: 0.5 },
  { kw: /긴장|서스펜스|suspense|tension|고조/i, file: 'tension/mixkit-cinematic-suspense-swell-786.wav', at: 'start', gain: 0.42 },

  // 임팩트·폭로 (강조)
  { kw: /묵직한?\s*폭로|진실\s*공개|deep\s*impact/i, file: 'impact/mixkit-cinematic-whoosh-deep-impact-1143.mp3', at: 'mid', gain: 0.8 },
  { kw: /결정적\s*폭로|충격적\s*진실|폭탄|bomb\s*drop/i, file: 'reveal/mixkit-bomb-drop-impact-2804.wav', at: 'mid', gain: 0.85 },
  { kw: /거대한\s*충격|운명|천둥\s*폭발|distant\s*thunder/i, file: 'reveal/mixkit-distant-thunder-explosion-1278.wav', at: 'mid', gain: 0.8 },
  { kw: /갈등\s*폭발|대결\s*시작|전쟁의\s*북|drums\s*of\s*war/i, file: 'reveal/mixkit-drums-of-war-call-2780.wav', at: 'start', gain: 0.7 },
  { kw: /관계\s*파탄|신뢰\s*무너|유리\s*깨/i, file: 'impact/mixkit-cinematic-glass-hit-suspense-677.wav', at: 'mid', gain: 0.8 },
  { kw: /트레일러급|예고편|epic\s*impact/i, file: 'impact/mixkit-movie-trailer-epic-impact-2908.wav', at: 'mid', gain: 0.8 },
  { kw: /큰\s*임팩트|결정적\s*순간|최고조|클라이맥스/i, file: 'impact/mixkit-big-cinematic-impact-788.mp3', at: 'mid', gain: 0.8 },
  { kw: /심장\s*박동|긴장감\s*고조|heart\s*beat/i, file: 'impact/mixkit-human-single-heart-beat-490.wav', at: 'start', gain: 0.55 },
  { kw: /인트로|도입부|챕터\s*시작|introduction/i, file: 'impact/mixkit-introduction-bell-sound-1150.wav', at: 'start', gain: 0.6 },
  { kw: /에너지\s*흐름|시간\s*흐름|energy\s*flow/i, file: 'impact/mixkit-shot-light-energy-flowing-2589.wav', at: 'start', gain: 0.5 },
  { kw: /공기\s*가르|강타|강한\s*충격|air\s*in\s*a\s*hit/i, file: 'impact/mixkit-air-in-a-hit-2161.wav', at: 'mid', gain: 0.75 },
  { kw: /만화적\s*충격|어이없는\s*상황|dazzle\s*hit/i, file: 'impact/mixkit-cartoon-dazzle-hit-and-birds-746.wav', at: 'mid', gain: 0.7 },

  // 아이러니·비꼼
  { kw: /틀린?\s*판단|실패\s*강조|틀림\s*부저|wrong\s*buzzer/i, file: 'irony/mixkit-wrong-long-buzzer-954.wav', at: 'mid', gain: 0.7 },
  { kw: /오답|틀린\s*선택|황당한\s*결정|wrong\s*answer/i, file: 'irony/mixkit-game-show-wrong-answer-buzz-950.wav', at: 'mid', gain: 0.7 },
  { kw: /어이없는\s*반응|게임쇼\s*부저|buzz\s*in/i, file: 'irony/mixkit-game-show-buzz-in-3090.wav', at: 'mid', gain: 0.7 },
  { kw: /현실\s*깨짐|위화감|글리치\s*비꼼|glitch\s*robot/i, file: 'irony/mixkit-futuristic-glitch-robot-1039.wav', at: 'mid', gain: 0.6 },
  { kw: /글리치|glitch|오류|버그|의문\s*제기/i, file: 'irony/mixkit-small-electric-glitch-2595.wav', at: 'mid', gain: 0.6 },

  // 분위기 반전·회상
  { kw: /회상\s*진입|회상\s*시작|테이프\s*되감기|tape\s*rewind|플래시백/i, file: 'mood_shift/mixkit-tape-rewind-cinematic-transition-1088.wav', at: 'start', gain: 0.6 },
  { kw: /분위기\s*깨기|갑작스런?\s*전환|레코드\s*스크래치|record\s*scratch|스크래치/i, file: 'mood_shift/mixkit-vinyl-forward-and-back-scratch-705.wav', at: 'start', gain: 0.6 },
  { kw: /흐름\s*끊|새\s*국면/i, file: 'mood_shift/mixkit-record-player-vinyl-scratch-702.wav', at: 'start', gain: 0.55 },

  // 개그·코믹
  { kw: /깜짝|반전|surprise|실패\s*드럼|낙담/i, file: 'comedy/mixkit-fail-drum-and-xylophone-568.wav', at: 'mid', gain: 0.85 },
  { kw: /기대\s*깨짐|허탈|실망\s*트롬본|trombone/i, file: 'comedy/mixkit-trombone-disappoint-744.wav', at: 'mid', gain: 0.75 },
  { kw: /잘못된?\s*판단\s*코믹|오답\s*알림/i, file: 'comedy/mixkit-wrong-answer-fail-notification-946.wav', at: 'mid', gain: 0.7 },
  { kw: /광대\s*호른|어이없음|clown\s*horn/i, file: 'comedy/mixkit-funny-clown-horn-sounds-2886.wav', at: 'mid', gain: 0.65 },
  { kw: /비웃음|조롱|만화\s*웃음/i, file: 'comedy/mixkit-cartoon-voice-laugh-343.wav', at: 'mid', gain: 0.65 },
  { kw: /여러\s*명이?\s*비웃|다\s*같이\s*웃/i, file: 'comedy/mixkit-cartoon-laugh-voice-2882.wav', at: 'mid', gain: 0.65 },
  { kw: /능청|모르는\s*척|만화\s*휘파람/i, file: 'comedy/mixkit-cartoon-whistling-738.wav', at: 'start', gain: 0.6 },
  { kw: /갑작스런?\s*등장|휘파람\s*폭죽|firework/i, file: 'comedy/mixkit-fast-whistle-firework-3103.wav', at: 'start', gain: 0.6 },

  // 뽕·팝 (자막·이미지 톡톡)
  { kw: /문자|카톡|메시지\s*알림|SNS\s*알림|message\s*pop/i, file: 'pop/mixkit-message-pop-alert-2354.mp3', at: 'start', gain: 0.55 },
  { kw: /주요\s*키워드|강조\s*자막|강한\s*팝|hard\s*pop/i, file: 'pop/mixkit-hard-pop-click-2364.wav', at: 'start', gain: 0.6 },
  { kw: /짧은\s*단어|키워드\s*강조|물방울/i, file: 'pop/mixkit-water-bubble-1317.wav', at: 'start', gain: 0.55 },
  { kw: /부드러운\s*정보|비누방울|soap\s*bubble/i, file: 'pop/mixkit-soap-bubble-sound-2925.wav', at: 'start', gain: 0.5 },
  { kw: /분할\s*전환|화면\s*전환|전환\s*효과|긴\s*팝|부드럽게\s*등장|팝업|pop/i, file: 'pop/mixkit-long-pop-2358.wav', at: 'start', gain: 0.55 },

  // 클릭·딩
  { kw: /정답|깨달음|핵심\s*정보|주인공의?\s*깨달음/i, file: 'click/mixkit-toy-drums-and-bell-ding-560.wav', at: 'mid', gain: 0.6 },
  { kw: /긍정적\s*전환|좋은\s*소식|밝은\s*알림|happy\s*bell/i, file: 'click/mixkit-happy-bell-alert-601.wav', at: 'start', gain: 0.55 },
  { kw: /카운트다운|결과\s*공개\s*직전\s*긴장|countdown/i, file: 'click/mixkit-melodic-race-countdown-1955.wav', at: 'end', gain: 0.55 },
  { kw: /카메라\s*셔터|사진\s*강조|증거|shutter/i, file: 'click/mixkit-camera-shutter-click-1133.wav', at: 'mid', gain: 0.6 },
  { kw: /인물\s*등장|문\s*종소리|새\s*장면\s*시작/i, file: 'click/mixkit-cartoon-door-melodic-bell-110.wav', at: 'start', gain: 0.55 },
  { kw: /신속한\s*결정|빠른\s*전개|더블\s*클릭/i, file: 'click/mixkit-fast-double-click-on-mouse-275.wav', at: 'start', gain: 0.55 },
  { kw: /선택|결정|메뉴|옵션|click|클릭/i, file: 'click/mixkit-select-click-1109.wav', at: 'start', gain: 0.6 },

  // 슉·전환 (whoosh) — 가장 일반적, 맨 아래
  { kw: /회상\s*진입\s*신호|과거로\s*빨려|reverse\s*whoosh/i, file: 'whoosh/reverse whoosh.wav', at: 'start', gain: 0.55 },
  { kw: /챕터\s*전환|시간.*점프|공간.*점프|회상\s*종료|cinematic\s*whoosh/i, file: 'whoosh/cinematic whoosh transition.wav', at: 'start', gain: 0.55 },
  { kw: /충격적\s*사실\s*공개|자막\s*강조|반전\s*직전|hit\s*woosh/i, file: 'whoosh/hit woosh sweep.mp3', at: 'mid', gain: 0.7 },
  { kw: /줌인|줌아웃|클로즈업\s*강조|중요\s*텍스트\s*강조|zoom\s*woosh/i, file: 'whoosh/zoom woosh.wav', at: 'start', gain: 0.55 },
  { kw: /꿈|상상\s*장면|호기심\s*자극|magic\s*sweep/i, file: 'whoosh/woosh magic sweep.wav', at: 'start', gain: 0.5 },
  { kw: /갈등|인물\s*대립|날카로운\s*긴장|sword/i, file: 'whoosh/woosh swoosh sword.wav', at: 'start', gain: 0.55 },
  { kw: /쓸쓸한\s*분위기|정적인\s*장면|woosh\s*wind/i, file: 'whoosh/woosh wind.wav', at: 'start', gain: 0.35, layer: true },
  { kw: /일상\s*장면|부드러운\s*전환|air\s*whoosh/i, file: 'whoosh/air whoosh.wav', at: 'start', gain: 0.45 },
  { kw: /전환|자막\s*등장|swoosh|스와이프|swipe|휙/i, file: 'whoosh/swoosh.wav', at: 'start', gain: 0.5 },
  { kw: /whoosh|슉/i, file: 'whoosh/whoosh.wav', at: 'start', gain: 0.5 },
]
// 계열별 대체 목록(같은 파일 2회 초과 시 변주 — 가이드 "같은 효과음 3번 이상 반복 금지")
const SFX_ALTS = {
  'whoosh/swoosh.wav': ['whoosh/whoosh.wav', 'whoosh/air whoosh.wav'],
  'whoosh/whoosh.wav': ['whoosh/swoosh.wav', 'whoosh/air whoosh.wav'],
  'pop/mixkit-long-pop-2358.wav': ['pop/mixkit-hard-pop-click-2364.wav', 'pop/mixkit-soap-bubble-sound-2925.wav'],
  'click/mixkit-select-click-1109.wav': ['click/mixkit-clear-mouse-clicks-2997.wav', 'click/mixkit-fast-double-click-on-mouse-275.wav'],
  'comedy/mixkit-fail-drum-and-xylophone-568.wav': ['comedy/mixkit-trombone-disappoint-744.wav', 'comedy/mixkit-wrong-answer-fail-notification-946.wav'],
  'click/mixkit-toy-drums-and-bell-ding-560.wav': ['click/mixkit-happy-bell-alert-601.wav', 'impact/mixkit-introduction-bell-sound-1150.wav'],
}
// "정적"/"없음" 은 효과음 없음
const SFX_NONE = /^\s*(없음|정적|무음|-|n\/?a|silence)?\s*$|정적\s*[\d.]/i

// ── 대본에서 컷별 CP(자막) · 오디오(BGM/음성/효과음) 보강 ──────────────
// scriptParserV3 는 v3.0 포맷(오디오 헤더에 콜론 없음, BGM 이 열0, CP 가 KR 블록에만 존재)의
// 자막·오디오를 못 뽑는다. 여기서 raw 를 직접 훑어 컷별로 채운다(있는 값은 안 덮음).
export function enrichCutsFromScript(cuts, raw) {
  if (!raw) return cuts
  const blocks = {}
  const parts = raw.split(/^\[CUT\s+(\d+)\]/m)
  // parts: [pre, "1", body1, "2", body2, ...]
  for (let i = 1; i < parts.length; i += 2) {
    blocks[Number(parts[i])] = parts[i + 1] || ''
  }
  const pick = (body, re) => { const m = body.match(re); return m ? m[1].trim() : '' }
  const notNone = (s) => s && !/^(없음|-|n\/?a|\(작성 필요\))/i.test(s.trim())
  // CP(자막): 이 비어있으면(흔한 경우) 콜론 뒤 \s*가 줄바꿈까지 집어삼켜 다음 섹션의
  // 구분선(━━━…)을 자막으로 잘못 캡처하던 버그(2026-12-23, JR_P01 실측 — project_g5_cp_regex_separator_leak_2026_12_23).
  // [ \t]*로 좁혀 같은 줄 안에서만 값을 찾게 하고, 혹시 구분선만 잡혀도 아래서 한 번 더 걸러낸다.
  const SEP_ONLY_RE = /^[━=]{3,}$/
  return cuts.map((c) => {
    const body = blocks[c.no]
    if (!body) return c
    let cp = pick(body, /CP\s*\(자막\)\s*[:：][ \t]*(.+)/)
      || pick(body, /^\s*CP\s*[:：][ \t]*(.+)/m)
    if (SEP_ONLY_RE.test(cp)) cp = ''
    // EN/JP — 자막 영어/일본어 번역(2026-11-23) — CP와 같은 패턴. 클라이언트가 보낸 cuts에
    // subtitleEn/subtitleJa가 비어있을 때(구버전 상태로 열린 세션 등) 원본 대본 파일에서 복구.
    const en = pick(body, /^\s*EN\s*[:：]\s*(.+)/m)
    const ja = pick(body, /^\s*JP\s*[:：]\s*(.+)/m)
    // 메인 필드 "NR:" 가 우선. 메인이 "없음"이면 한글 확인 블록의 "NR(나레이션): (화면 자막)…/DM 글자" 는 음성 나레이션이 아니므로 쓰지 않는다
    // (IG_R05 에서 화면 자막·DM 문구가 나레이션으로 잡혀 5컷 모두 "나레이션 음성 없음" 오경고, 2026-09-25)
    const mainNr = pick(body, /^\s*NR\s*[:：]\s*(.+)/m)
    const nr = mainNr ? (notNone(mainNr) ? mainNr : '') : pick(body, /NR\s*\(나레이션\)\s*[:：]\s*(.+)/)
    // 오디오 블록 — "오디오" 헤더(콜론 유무 무관) 다음의 BGM/음성/효과음/앰비언스 줄
    const audioSeg = body.split(/(?:^|\n)\s*오디오\s*[:：]?\s*\n/).slice(1).join('\n')
    const ax = (label) => pick(audioSeg || body, new RegExp(`(?:^|\\n)\\s*${label}\\s*[:：]\\s*(.+)`))
    const merged = { ...c }
    if (!notNone(merged.subtitle) && notNone(cp)) merged.subtitle = cp
    if (!notNone(merged.narration) && notNone(nr)) merged.narration = nr
    if (!notNone(merged.subtitleEn) && notNone(en)) merged.subtitleEn = en
    if (!notNone(merged.subtitleJa) && notNone(ja)) merged.subtitleJa = ja
    const mc = { ...(merged.masterCode || {}) }
    const audio = { ...(mc.audio || { bgm: '', voice: '', sfx: '', ambience: '' }) }
    if (!audio.bgm) audio.bgm = ax('BGM')
    if (!audio.voice) audio.voice = ax('음성')
    if (!audio.sfx) audio.sfx = ax('효과음')
    if (!audio.ambience) audio.ambience = ax('앰비언스')
    mc.audio = audio

    // "손글씨 오버레이" 섹션 → 자막 시각 힌트(말풍선/색/데코/화살표)
    const hwSeg = body.split(/(?:^|\n)\s*손글씨\s*오버레이[^\n]*\n/).slice(1).join('\n').split(/\n\s*━{4,}/)[0] || ''
    if (hwSeg.trim()) {
      const hint = {}
      if (/구름/.test(hwSeg)) hint.bubble = 'cloud'
      else if (/타원|둥근\s*말풍선/.test(hwSeg)) hint.bubble = 'oval'
      else if (/화살표\s*박스|arrow_box/.test(hwSeg)) hint.bubble = 'arrow_box'
      else if (/말풍선/.test(hwSeg)) hint.bubble = /빨간|빨강|red/.test(hwSeg) ? 'oval' : 'arrow_box'
      if (/핑크|분홍|pink/.test(hwSeg)) hint.color = 'pink'
      else if (/라벤더|보라|lavender|purple/.test(hwSeg)) hint.color = 'lavender'
      else if (/빨간|빨강|red/.test(hwSeg)) hint.color = 'pink'
      if (/화살표\s*스티커|화살표\s*데코/.test(hwSeg)) hint.arrow = true
      // 데코: "데코:" 줄 + 따옴표 없는(=캡션 아닌) 줄에서만 이모지/키워드 수집
      const decoLines = hwSeg.split('\n').filter((ln) => /데코|스티커/.test(ln) || (!/^\s*["']/.test(ln) && !/\d\s*단계/.test(ln)))
      const decoSrc = decoLines.join(' ')
      const deco = [...new Set(decoSrc.match(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}]/gu) || [])]
      if (/하트|heart/.test(decoSrc) && !deco.some((d) => /[❤💜💖💗]/.test(d))) deco.unshift('♡')
      if (/별|star/.test(decoSrc) && !deco.includes('✨')) deco.push('✨')
      if (deco.length) hint.deco = deco.slice(0, 3)
      if (Object.keys(hint).length) merged.overlayHint = hint
    }

    merged.masterCode = mc
    return merged
  })
}

// ── 자막 스타일 (ass) ───────────────────────────────────────────────
function assHeader() {
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Cap,${FONT},66,&H00FFFFFF,&H00FFFFFF,&H00303030,&H80000000,-1,0,0,0,100,100,0,0,1,5,3,2,80,80,220,1
Style: Punch,${FONT},72,&H003C3CF5,&H00FFFFFF,&H00FFFFFF,&H80000000,-1,0,0,0,100,100,0,0,1,6,3,2,80,80,220,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`
}

function assTime(sec) {
  const s = Math.max(0, sec)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = (s % 60)
  return `${h}:${String(m).padStart(2, '0')}:${ss.toFixed(2).padStart(5, '0')}`
}

// 멀티세그 자막 구간 배분 — 예전엔 글자수 무관 균등분할이라 긴 세그먼트가 다 읽기 전에
// 넘어가는 문제가 있었음(2026-09-13, 사용자 지적). 글자수 비율로 나누되 최소 노출시간은
// 보장. 상수 3개는 시행착오로 튜닝될 여지가 있어 여기 모아둠.
const MIN_SEG_EXPOSURE_SEC = 1.2
const SEG_LEAD_SEC = 0.3

// ── 대사 자막 ↔ 실제 발화 싱크(2026-09-25) ─────────────────────────────
// 글자수 비례 자동배분은 "말하기 전에 떴다가 말하는 도중에 사라지는" 자막을 만들었다(IG_R05 컷3·5 실측).
// 음성 검수(voice-qa.json)의 단어별 시각으로 대사 세그먼트를 발화 구간에 맞추고, 대사가 아닌 세그먼트(태그라인·화면 나레이션)는
// 발화 앞/뒤 빈 구간에 둔다. 수동 captionSegTiming 이 있거나, 단일 클립 컷이 아니거나, 매칭 실패면 null(기존 방식 유지).
const normKo = (t) => String(t || "").replace(/[^가-힣a-zA-Z0-9]/g, "")
function speechSyncedTimings(cut, segs, durSec, code) {
  let qa
  try { qa = JSON.parse(fs.readFileSync(mp.statePath("voice-qa.json"), "utf-8"))?.[code]?.[String(cut.no)] } catch { return null }
  if (!qa) return null
  const entries = Object.entries(qa).filter(([f, r]) => /_clip_1.mp4$/i.test(f) && Array.isArray(r?.words) && r.words.length)
  if (!entries.length || Object.keys(qa).some((f) => /_clip_[2-9].mp4$/i.test(f))) return null     // 세그(다중 클립) 컷은 제외
  const words = entries.sort((a, b) => String(b[1].checkedAt || "").localeCompare(String(a[1].checkedAt || "")))[0][1].words
  const dl = normKo(cut.dialogue)
  if (!dl) return null
  // 단어들을 이어 붙인 글자열과, 글자 위치 → 단어 인덱스 표
  let stream = ""; const owner = []
  words.forEach((w, i) => { const n = normKo(w.text); stream += n; for (let k = 0; k < n.length; k++) owner.push(i) })
  const out = new Array(segs.length).fill(null)
  let cursorChar = 0
  segs.forEach((seg, i) => {
    const n = normKo(seg.raw)
    if (!n || !dl.includes(n)) return
    let pos = stream.indexOf(n, cursorChar)
    if (pos < 0) pos = stream.indexOf(n.slice(0, Math.min(4, n.length)), cursorChar)
    if (pos < 0) return
    const endChar = Math.min(stream.length - 1, pos + n.length - 1)
    const ws = words[owner[pos]], we = words[owner[endChar]]
    out[i] = [Math.max(0, ws.start - SEG_LEAD_SEC - 0.1), Math.min(durSec, we.end + 0.45)]
    cursorChar = endChar + 1
  })
  const dlIdx = out.map((t, i) => (t ? i : -1)).filter((i) => i >= 0)
  const dlSegCount = segs.filter((sg) => { const n = normKo(sg.raw); return n && dl.includes(n) }).length
  if (!dlIdx.length || dlIdx.length !== dlSegCount) return null
  const first = out[dlIdx[0]][0], last = out[dlIdx[dlIdx.length - 1]][1]
  segs.forEach((_, i) => { if (!out[i]) out[i] = i < dlIdx[0] ? [0, Math.max(0.8, first)] : [Math.min(durSec - 0.8, last), durSec] })
  // 겹치면 뒤 자막을 밀지 않고 앞 자막 끝을 줄인다(뒤 대사가 늦게 뜨지 않게). 대사 아닌 세그는 대사 구간을 피해 둔 값 유지
  for (let i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][1]) out[i - 1][1] = Math.max(out[i - 1][0] + 0.6, out[i][0])
  for (let i = 1; i < out.length; i++) if (out[i][0] < out[i - 1][1]) out[i][0] = out[i - 1][1]   // 최소 길이 확보 후에도 겹치면 순차화
  return out.map(([a, b]) => [+a.toFixed(2), +Math.max(b, a + 0.6).toFixed(2)])
}
const SEG_TRAIL_GUARD_SEC = 0.05
function computeSegmentTimings(segs, durSec) {
  const n = segs.length
  if (n <= 1) return [{ start: 0, end: durSec }]
  const weights = segs.map(s => Math.max(String(s.raw || '').replace(/\s+/g, '').length, 1))
  const totalWeight = weights.reduce((a, b) => a + b, 0)
  const floorTotal = MIN_SEG_EXPOSURE_SEC * n
  // 컷이 너무 짧아 최소 노출시간조차 못 채우면 예전처럼 균등 분할로 폴백
  const durs = floorTotal >= durSec
    ? weights.map(() => durSec / n)
    : weights.map(w => MIN_SEG_EXPOSURE_SEC + (durSec - floorTotal) * (w / totalWeight))
  const timings = []
  let acc = 0
  durs.forEach(d => { timings.push({ start: acc, end: acc + d }); acc += d })
  return timings
}

// 이모지는 유지한다(레퍼런스 스타일). seguiemj.ttf 폴백으로 컬러 렌더.
// variation selector(FE0F)·ZWJ(200D)만 정리 — libass 에서 폭 계산이 어긋날 수 있어서.
// ⚠️ 2026-09-28: 예전엔 \s{2,}(공백 2개 이상) 통짜로 collapse해서, 자막 편집 UI(Enter=줄바꿈)로
// 넣은 개행 앞뒤에 공백이 하나라도 있으면(예: "첫줄 \n 둘째줄") 그 \n까지 공백 1개로 뭉개져
// 사라졌다(성준님: "줄바꿈한 대로 자막이 나와야 한다" — 릴스 자막 줄바꿈·표시시간 편집).
// 줄바꿈(\n) 자체는 항상 보존하고, 그 앞뒤에 붙은 공백/탭만 정리한다.
function cleanCaption(s) {
  return String(s)
    .replace(/[\u{FE0F}\u{FE0E}]/gu, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .trim()
}

// 자막 세그먼트가 실제 대사(DL)인지 — 대사는 어두운 반투명 직각 바탕(plate), 나레이션·장면 자막은 바탕 없음.
// 따옴표 대신 바탕으로 구분(2026-09-28 성준님). 영상 탭 미리보기(VideoTab isDialogueSeg)와 같은 규칙.
export function isDialogueSeg(text, dialogue) {
  // 2026-11-16: 괄호 안 주석(화자 태그 "(지아, 음성만)"/"(여리)", 감정 표기 "(헉)")은 DL·CP
  // 양쪽에 서로 다르게 붙어 substring 매칭을 깨뜨린다(IG_R09 CUT3 실측: DL="(여리) …어떻게
  // 알았어?" vs CP="(헉) 어떻게 알았어?" → 괄호 미제거 시 불일치로 대사가 나레이션 취급됨).
  // 실제 발화 문장만 비교하도록 먼저 제거.
  const norm = (v) => String(v || '').replace(/\([^)]*\)/g, '').replace(/[\s"“”'‘’.,!?…~·-]/g, '')
  const d = norm(dialogue), t = norm(text)
  if (!d || d === '없음' || t.length < 2) return false
  return d.includes(t)
}

// ── 컷별 편집 판단 ──────────────────────────────────────────────────
// 영상 탭·리더용: 이 컷의 자막 세그먼트를 발화 시각에 맞춘 타이밍([[s,e],…], 컷 기준 초). 없으면 null.
export function autoCaptionTimings(cut, code, durSec) {
  const d = decideCut(cut)
  if (!d.caption || !String(cut.dialogue || "").trim()) return null
  return speechSyncedTimings(cut, d.caption.segments, Number(durSec) || d.durSec, code)
}

// 이 컷에 "음성 나레이션"이 있는가 — 최종본이 TTS 음성(03_audio)을 믹스하는 조건과 같은 판정.
// "(화면 자막) …" 처럼 화면 글자를 적어둔 것은 음성이 아니다.
export function hasVoiceNarration(cut) {
  const nrText = String(cut?.narration || '').trim()
  if (!nrText || /^(없음|-)$/.test(nrText)) return false
  if (/^\(?\s*(화면\s*자막|자막|텍스트)\s*\)?/.test(nrText) || /대사 자막만/.test(nrText)) return false
  return true
}

// 2026-11-19(성준님 — IG_R10 CUT3 "지아 첫 등장" 장식 말풍선 사례로 확인): "메이킹 탭
// 손글씨·말풍선 오버레이가 있으면 자막은 항상 생략한다"는 가정이 전부는 아니었다 — 어떤
// 컷은 말풍선이 곧 그 컷의 대사 그 자체(스타일만 다른 자막, 대체가 맞음)지만, 이 컷처럼
// "대사 시작 전 짧게 들어가는 장식 인사말"일 수도 있다(이 경우 말풍선 노출 구간 1~3.5초와
// 실제 대사 자막 구간 4~8초가 아예 안 겹침). 자동으로 "이게 어느 쪽이냐"를 알 방법은 없지만,
// 오버레이 설정 파일(cut_NN_overlay_config.json)의 말풍선 노출 구간과 실제 자막 구간(사람이
// 손으로 맞춘 captionSegTiming이 있을 때만 — 안전하게 알 수 있는 경우만)을 시간으로 비교해,
// 전혀 안 겹치면 "장식용"으로 보고 자막도 같이 번인한다. 조금이라도 겹치거나 판단 재료가
// 없으면(모션 자막 포함) 기존처럼 안전하게 자막을 생략한다 — 겹치는 걸 놓쳐서 글자 두 겹이
// 보이는 쪽보다, 드물게 "장식 말풍선인데 자막이 또 생략됨" 쪽이 덜 나쁘다는 판단.
// 모듈 최상위로 뽑아서 export 한 이유: pipelineHealth.js(모니터 탭)가 "오버레이가 자막을
// 대체했는가"를 판정할 때 reelFinalize.js와 다른 로직을 쓰면, 실제로는 자막이 같이 나오는데
// 모니터만 구식 기준으로 계속 경고를 띄우는 또 다른 "따로 노는 두 판정" 사고가 난다
// (오늘 바로 그 사고가 한 번 났다 — 모니터가 이 함수 신설 전 기준 그대로 재경고함).
export function overlaySuppressesCaption(vdir, cut, kind) {
  // 2026-12-04(STS 배선누락 수정 — mediaPaths.js pickCutSource가 이제 'final'도 고름): STS는
  // 목소리만 바꾸고 화면엔 아무것도 안 그리므로, 모션 자막·손글씨 오버레이와 달리 자막을 대체할
  // 이유가 전혀 없다 — 여기서 걸러두지 않으면 아래 "kind !== 'overlay'면 항상 대체" 규칙에
  // 걸려 STS를 쓴 컷마다 자막이 조용히 사라진다(이 함수를 고치기 전엔 'final'이라는 kind
  // 자체가 없어서 생기지 않던 문제).
  if (kind === 'final') return false
  if (kind !== 'overlay') return true   // 모션 자막(kind:'subtitle')은 그 자체가 자막이므로 항상 대체
  if (!Array.isArray(cut.captionSegTiming) || !cut.captionSegTiming.length) return true   // 판단 재료 없음 → 안전하게 생략
  let cfg
  try { cfg = JSON.parse(fs.readFileSync(path.join(vdir, `cut_${String(cut.no).padStart(2, '0')}_overlay_config.json`), 'utf-8')) } catch { return true }
  const scenes = Array.isArray(cfg?.scenes) ? cfg.scenes : []
  const bubbleRanges = scenes
    .map((s) => { const m = /^([\d.]+)s?\s*~\s*([\d.]+)s?$/.exec(String(s.time || '')); return m ? [Number(m[1]), Number(m[2])] : null })
    .filter(Boolean)
  if (!bubbleRanges.length) return true
  const overlaps = (a, b) => a[0] < b[1] && b[0] < a[1]
  return bubbleRanges.some((br) => cut.captionSegTiming.some((cr) => overlaps(br, cr)))
}

export function decideCut(cut) {
  const mc = cut.masterCode || {}
  const sp = String(mc.sp || '')
  const sh = String(mc.sh || '')
  const md = String(mc.md || '')
  const scene = `${cut.scene || ''} ${cut.action || ''}`
  const audio = mc.audio || {}

  // fit: 화면녹화(데스크톱 웹앱) 컷은 잘림 없이 레터박스, 나머지는 채움
  const isScreen = /(?:IN|GR)\.SCR?\b|화면\s*녹화|화면녹화|screen\s*rec/i.test(sp + scene) || /SH_SCR/i.test(sh)
  const fit = isScreen ? 'contain' : 'cover'

  // caption: CP(자막) 있고, 그래픽이 자체 텍스트를 렌더하는 컷(SH_TXT, 옛 표기 SH_TEXT)만 아니면 번인.
  // cut.captionOff===true 인 컷은 무조건 스킵 — 손편집 소스(R03 0808.mp4 등)처럼 화면 자체에
  // 이미 캡션이 구워져 있어서, CP 필드가 "지금 넣을 자막"이 아니라 "이미 있는 자막을 문서화한
  // 값"인 경우에 쓴다(2026-10-10 실측: R03 전 컷 이중 자막 — CP 값으로 새로 자막을 또 구워서
  // 원래 있던 손글씨 캡션과 겹쳐 보임). reel-overrides 로만 설정 가능(스크립트 CP는 그대로 둠).
  const cp = String(cut.subtitle || '').trim()
  const graphicSelfText = cut.cutType === 'GRAPHIC' && /SH_TE?XT/i.test(sh)
  const captionOff = cut.captionOff === true
  let caption = null
  if (cp && !/^\(자막\s*없음\)$/.test(cp) && !graphicSelfText && !captionOff) {
    // 반전/멀티스텝 판정 → 해당 세그먼트만 Punch(빨강)
    const isPunch = (/SUR/i.test(md) && /(COM|WRM)/i.test(md)) || /반전|twist|잠깐/i.test(scene + cp)
    // "1단계: X / 2단계: Y" 또는 "X / Y" → 세그먼트
    const rawSegs = cp.split(/\s*\/\s*/).map((t) => t.replace(/^\s*\d+\s*단계\s*[:：]\s*/, '').trim()).filter(Boolean)
    const segs = rawSegs.length ? rawSegs : [cp]
    const hint = cut.overlayHint || {}
    // 오버레이 렌더용 색/말풍선/위치 기본값 (대본 힌트 > 감정 > 컷타입)
    const warm = /WRM/i.test(md)
    const baseColor = hint.color || (warm ? 'lavender' : 'white')
    const basePos = /SH_TE?XT/i.test(sh) ? 'center' : (fit === 'contain' ? 'bottom_center' : 'bottom_center')
    caption = {
      style: isPunch && segs.length === 1 ? 'Punch' : 'Cap',
      // 기본은 세그먼트 순차 교체(대사/나레이션이 섞이면 한번에 다 보이면 헷갈림) — cut.captionStack===true 일 때만 레퍼런스 스타일 누적.
      stack: cut.captionStack === true,
      segments: segs.map((t, i) => {
        const isLast = i === segs.length - 1
        const segPunch = isPunch && (segs.length === 1 || isLast)
        const segStyle = segPunch ? 'Punch' : 'Cap'
        let burn = cleanCaption(t)
        if (/\s→\s/.test(burn) && burn.length > 16) burn = burn.replace(/\s→\s/, ' →\\N')
        // 오버레이(handwriting_overlay.py) 씬 속성 — 레퍼런스처럼 판/비네트 없이(backing:false)
        // 흰 손글씨 + 외곽선 + 컬러 이모지 + 가벼운 데코. 말풍선은 과해서 기본 미사용.
        const overlay = {
          text: cleanCaption(t).replace(/\s→\s/, ' →\n'),
          plate: isDialogueSeg(t, cut.dialogue),
          position: basePos,
          font_size: 58,
          backing: false,
          bubble: 'none',
          color: 'white',
          deco: (hint.deco || (warm ? ['♡'] : (segPunch ? ['💥'] : []))).slice(0, 2),
          arrow: false,
          arrow_direction: hint.arrowDir || 'right',
        }
        return { raw: t, burn, style: segStyle, overlay }
      }),
    }
  }

  // sfx: 1순위 "효과음:" 필드, 2순위 SC/AC 장면 + MD 감정에서 추론
  const sfxText = String(audio.sfx || '')
  const sfx = []
  const pickRule = (hay) => SFX_RULES.find((r) => r.kw.test(hay))
  // 0순위: 컷에 직접 지정한 파일(masterCode.audio.sfxFile — 메이킹 탭 SFX 열에서 선택) — 키워드 규칙보다 우선.
  // sfxAt(start|mid|end, 기본 mid) · sfxGain(0~1, 기본 0.7) 은 선택. sfxFile 이 '__none__' 이면 효과음 없음.
  // 대본 탭에서 고른 효과음은 "효과음:" 글에 파일 이름으로만 남는다 → 이름으로 라이브러리에서 찾아 직접 지정으로 취급.
  // 영상 탭의 시작(cut.sfxStart)·음량(cut.sfxVolume, 1=100%)도 최종본에 반영(9/29 R06 컷1: 6.5초·150%가 무시되던 문제)
  const namedSfx = mp.sfxNameFromText(audio.sfx)
  const manualFile = String(audio.sfxFile || cut.sfxFile || (namedSfx ? mp.findSfxByName(namedSfx) || '' : '')).replace(/\\/g, '/').replace(/^(_shared\/)?(library\/)?sfx\//, '').trim()
  if (manualFile === '__none__') {
    /* 사용자가 명시적으로 효과음 없음 */
  } else if (manualFile) {
    const at = ['start', 'mid', 'end'].includes(audio.sfxAt) ? audio.sfxAt : 'mid'
    const vol = Number(cut.sfxVolume)
    const gain = Number.isFinite(Number(audio.sfxGain)) && audio.sfxGain !== '' && audio.sfxGain != null ? Math.min(1, Math.max(0.05, Number(audio.sfxGain)))
      : Number.isFinite(vol) && cut.sfxVolume != null ? Math.min(1, Math.max(0.05, 0.7 * vol)) : 0.7
    // sfxAtSec(컷 시작 기준 초): start/mid/end로는 못 짚는 정확한 지점(예: "2초 지점에서 BGM 끊김")을 직접 지정할 때.
    const atRaw = audio.sfxAtSec ?? cut.sfxStart
    const atSec = atRaw !== '' && atRaw != null && Number.isFinite(Number(atRaw)) ? Math.max(0, Number(atRaw)) : null
    sfx.push({ file: manualFile, at, atSec, gain, maxDur: null, layer: false, manual: true, reason: '직접 지정' })
  } else if (!SFX_NONE.test(sfxText)) {
    let rule = pickRule(sfxText)
    // 필드가 비었거나 "없음"이 아니지만 매칭 실패 → 장면/감정으로 보조 추론
    if (!rule) {
      const inferHay = `${scene} ${/SUR/i.test(md) ? '깜짝 반전' : ''} ${/반전|twist/i.test(scene) ? '분위기 깨기' : ''} ${/폭로|공개|진실/.test(scene) ? '결정적 폭로' : ''} ${/회상|과거/.test(scene) ? '회상 진입' : ''} ${/전환|switch/i.test(scene) ? '전환' : ''}`
      rule = pickRule(inferHay)
    }
    if (rule) sfx.push({ file: rule.file, at: rule.at, gain: rule.gain, maxDur: rule.maxDur || null, layer: !!rule.layer, reason: sfxText || scene.trim().slice(0, 40) })
  }

  return {
    no: cut.no,
    cutType: cut.cutType,
    durSec: Number(cut.duration) || 8,
    fit,
    caption,
    captionStart: Math.max(0, Number(cut.captionStartSec) || 0),   // 자막 시작 지연(초) — 영상에 이미 구워진 글자가 있는 앞 구간을 피할 때
    // 세그별 정확한 타이밍 수동 지정([[start,end], ...], 컷 시작 기준 절대초) — 글자수 비례
    // 자동배분(computeSegmentTimings)이 대사+나레이션이 섞인 컷(예: 대사 2줄은 짧게 말하고
    // 나레이션 1줄이 한참 뒤에 나오는 R04 cut3)에서 실제 발화 타이밍과 안 맞을 때 사용.
    // 세그 개수와 정확히 일치할 때만 적용, 아니면 무시하고 자동배분으로 폴백.
    captionSegTiming: Array.isArray(cut.captionSegTiming) && cut.captionSegTiming.length ? cut.captionSegTiming : null,
    // 영어/일본어 자막 병기(2026-11-23) — CP(캡션)와 독립, DL/NR 유무와 무관하게 컷 전체
    // 구간에 걸쳐 한 줄로 표시한다(세그 단위 분할 안 함, isDialogue:false로 배경박스 없음).
    subtitleEn: String(cut.subtitleEn || '').trim(),
    subtitleJa: String(cut.subtitleJa || '').trim(),
    sfx,
    bgmText: String(audio.bgm || ''),
  }
}

// ── ffmpeg 실행 ────────────────────────────────────────────────────
function ff(args, opts = {}) {
  return new Promise((resolve, reject) => {
    // -y 필수 — 없으면 출력 파일이 이미 있을 때 "Overwrite? [y/N]" 프롬프트에서 영구 정지한다.
    const p = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true, ...opts })
    let err = ''
    p.stderr.on('data', (d) => { err += d.toString() })
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg ${c}: ${err.slice(-500)}`))))
  })
}
export function ffprobeDuration(file) {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d) => { out += d.toString() })
    p.on('close', () => resolve(parseFloat(out.trim()) || 0))
    p.on('error', () => resolve(0))
  })
}
// 비디오/오디오 스트림 각각의 길이(초) — format duration이 아니라 스트림 자체 길이를 재야
// -shortest/필터 체인이 만든 두 스트림 간 미세한 어긋남(아래 fixAvDrift 참조)을 잡을 수 있다.
function ffprobeStreamDuration(file, kind) {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-select_streams', kind === 'video' ? 'v' : 'a',
      '-show_entries', 'stream=duration', '-of', 'default=nw=1:nk=1', file], { windowsHide: true })
    let out = ''
    p.stdout.on('data', (d) => { out += d.toString() })
    p.on('close', () => resolve(parseFloat(out.trim()) || 0))
    p.on('error', () => resolve(0))
  })
}
// 최종본의 비디오·오디오 스트림 길이가 어긋나면(경험상 15~60ms, amix/handwriting_overlay.py
// 체인을 거치며 반복 발생 — 2026-09-22, R03·R04에서 실측) 오디오를 비디오 고유 길이에 맞춰
// apad+명시적 -t 로 다시 맞춘다. -shortest는 비디오 쪽을 깎을 위험이 있어 쓰지 않는다
// (교훈 원본: reference_rl03_reference_reel.md). 매번 사람이 사후 보정하던 걸 파이프라인에
// 박아넣어 재발을 원천 차단.
async function fixAvDrift(file, log) {
  const vDur = await ffprobeStreamDuration(file, 'video')
  const aDur = await ffprobeStreamDuration(file, 'audio')
  if (!vDur || !aDur || Math.abs(vDur - aDur) < 0.02) return
  const tmp = file + '.avfix.mp4'
  try {
    await ff(['-i', file, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-af', 'apad', '-t', vDur.toFixed(6), tmp])
    fs.renameSync(tmp, file)
    log && log(`⏱ 영상/오디오 길이 보정: video=${vDur.toFixed(3)}s audio=${aDur.toFixed(3)}s → 일치시킴`)
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }) } catch { /* noop */ }
    log && log(`⚠ 길이 보정 실패(무시하고 진행): ${e.message.slice(-200)}`)
  }
}
// handwriting_overlay.py 로 컬러 이모지·말풍선·손그림 데코까지 렌더(libass 우회)
const HW_OVERLAY_PY = path.join(__dirname, '..', '..', 'scripts', 'handwriting_overlay.py')
function runPy(args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn('python', args, { cwd: path.dirname(HW_OVERLAY_PY), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, ...opts })
    let out = '', err = ''
    p.stdout.on('data', (d) => { out += d.toString() })
    p.stderr.on('data', (d) => { err += d.toString() })
    const killer = setTimeout(() => { try { p.kill('SIGKILL') } catch { /* noop */ } }, 240000)
    p.on('error', (e) => { clearTimeout(killer); resolve({ code: 1, out, err: err + e.message }) })
    p.on('close', (code) => { clearTimeout(killer); resolve({ code, out, err }) })
  })
}

function normVf(fit, w = 1080, h = 1920) {
  return fit === 'contain'
    ? `scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=30,format=yuv420p`
    : `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=30,format=yuv420p`
}

// ── 메인 ───────────────────────────────────────────────────────────
/**
 * @param {object} p
 *   epNum   : 에피소드 번호 (경로 해석용)
 *   cuts    : parseCutsV3() 결과 배열
 *   bgmFile : (선택) BGM 파일 절대경로 또는 _shared/bgm 상대경로
 *   onLog   : (선택) 진행 로그 콜백 (line)
 */
// 효과음이 컷 안에서 실제로 시작하는 초·음량(%) — 메이킹 탭 표가 "보이는 값 = 실제 값"으로 보여주기 위한 단일 계산.
// 위 finalizeReel 의 배치 규칙과 같아야 한다(selftest FX1).
export function sfxEffective(s, durSec) {
  const dur = Number(durSec) > 0 ? Number(durSec) : 0
  let at = 0.15
  if (Number.isFinite(s.atSec)) at = Math.min(s.atSec, Math.max(0, dur - 0.3))
  else if (s.at === 'mid') at = dur * 0.55 + 0.15
  else if (s.at === 'end') at = Math.max(0, dur - 1.2) + 0.15
  return { startSec: Math.round(at * 10) / 10, volumePct: Math.round((Number(s.gain) || 0.7) * 100) }
}

export async function finalizeReel(p) {
  const { epNum, cuts, bgmFile, onLog, order, force } = p
  const log = (m) => { try { onLog && onLog(m) } catch { /* noop */ } }
  const code = mp.resolveCode(epNum)
  // 2026-12-10(성준님 지적 — "몽타주처럼 컷순서=화면순서가 아닌 편집을 표준 조립이 덮어씀"):
  // 이 함수는 항상 cut.no 오름차순(또는 order) 그대로 05_video/cut_NN.mp4 를 이어붙인다 —
  // 컷을 구간분할·교차편집한 몽타주형 최종본은 이 가정과 안 맞아서, 체크업 "재생성"이나
  // G5 승인이 그 결과물을 조용히 "순서대로 이어붙인 평범한 버전"으로 덮어쓸 수 있다(IG_H02
  // 실측). _manualFinal.locked 오버라이드가 있으면 force:true 없인 여기서 막는다 — 몽타주
  // 조립은 그 바깥(bespoke EDL 스크립트)에서 만든 07_output/{code}_final.mp4 가 유일한 정본.
  const manualLock = loadOverrides(code)._manualFinal
  if (manualLock?.locked && !force) {
    throw new Error(`${code}는 수동 편집 잠금 상태입니다 — ${manualLock.reason || '표준 조립이 기존 결과물을 덮어씁니다'}. 정말 표준 조립으로 덮어쓰려면 force:true로 명시 호출하세요.`)
  }
  // 영상 탭에서 정한 자막 스타일(오버라이드 _style: fontPx=1920 세로 기준 px, y=블록 중심 비율) — 미리보기와 최종본 일치(2026-09-25)
  const capStyle = loadOverrides(code)._style || {}
  // 2026-11-16 §⑬-5(성준님 확정): 기본 자막 스타일은 "직관적인 기본 텍스트"(drawtext, 영상
  // 탭 글씨체·색·배경 설정이 실제로 적용됨) — 손글씨(handwriting_overlay.py)는 가끔 올리는
  // 인스타 포스트·짧은 스토리 등에 맞는 옵션으로, 에피소드별로 켤 때만 쓴다.
  const captionStyle = capStyle.captionStyle === 'handwriting' ? 'handwriting' : 'text'
  const globalVideoSettings = loadGlobalVideoSettings()
  // 메이킹 탭 "BGM 구간별 음량" 패널(오버라이드 _bgm.gainSegments: [[시작초,끝초,배수], ...]) — 2026-10-31.
  // 곡 자체의 다이내믹(브레이크다운 등)이 컷 길이와 안 맞아 특정 구간만 죽어 들릴 때, 사람이 직접
  // 그 구간만 음량을 올리거나 내릴 수 있게. 배수 1.0=그대로, 2.0=2배. adelay 뒤에 이어 붙여서
  // enable=between(t,..) 의 t 가 최종 영상 타임라인과 그대로 맞는다(bgmStart 오프셋과 무관).
  const bgmGainSegments = Array.isArray(loadOverrides(code)._bgm?.gainSegments) ? loadOverrides(code)._bgm.gainSegments : []
  // BGM 트랙 안에서 "어느 지점부터" 재생을 시작할지(2026-11-19, 성준님 요청 — 체크업 탭에서
  // 곡의 특정 구간을 영상과 매칭시켜 고를 수 있게). 기본 0초(트랙 맨 앞부터, 기존 동작과 동일).
  // -ss 로 bgmAbs 자체를 그 지점부터 읽게 한다 — 릴스 길이(보통 수십 초)가 보통 트랙 길이보다
  // 훨씬 짧아 -stream_loop 가 실제로 한 바퀴 도는 일이 거의 없으므로, 루프 재시작 지점이
  // 오프셋이 아니라 트랙 처음으로 돌아가는 ffmpeg 동작은 지금 규모에선 영향이 없다.
  const bgmOffsetSec = Math.max(0, Number(loadOverrides(code)._bgm?.offsetSec) || 0)
  // BGM 기본 음량 배수(2026-11-19, 성준님 제보 — "편집 메타 탭에서 BGM 볼륨을 1로 입력했는데
  // 결국 최소 음량으로 최종 파일이 만들어졌다"): 그 입력창은 2026-11-16에 폐지된 CapCut
  // 커터 경로 전용이라 이 범용 조립 경로엔 처음부터 연결된 적이 없었고, 여기는 줄곧 0.13
  // (약 -17.7dB)으로 고정돼 있었다 — "최소 음량"이라는 체감이 정확했다. 이제 _bgm.baseVolume
  // 오버라이드로 실제 조절 가능하게 한다(기본값 0.13 유지 — 설정 안 한 기존 에피소드는
  // 그대로 동작). 체크업 탭의 "BGM 기본 음량" 입력이 바로 이 값을 저장한다.
  const bgmBaseVolumeRaw = Number(loadOverrides(code)._bgm?.baseVolume)
  const bgmBaseVolume = Number.isFinite(bgmBaseVolumeRaw) && bgmBaseVolumeRaw > 0 ? Math.min(3, bgmBaseVolumeRaw) : 0.13
  const vdir = mp.videoDir(epNum)
  const fdir = mp.finalDir(epNum)
  const mdir = mp.makingDir(epNum)
  fs.mkdirSync(fdir, { recursive: true })
  fs.mkdirSync(mdir, { recursive: true })

  if (!Array.isArray(cuts) || !cuts.length) throw new Error('cuts 가 비어있음 — 대본 파싱 결과를 넘기세요')

  // 1) 컷별 판단 + 파일 확인
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'reelfin_'))
  const decisions = []
  let cursor = 0
  // 메이킹 탭이 남긴 제작 기록 — selfText(자동 텍스트카드: 화면 글자가 곧 자막)인 컷은
  // 여기서 자막을 또 구우면 같은 문구가 두 겹이 된다(2026-10-07 R02 컷1 실측).
  let makingManifest = {}
  try { makingManifest = JSON.parse(fs.readFileSync(path.join(vdir, '.motion-manifest.json'), 'utf-8')) || {} } catch { /* 없음 */ }
  // order: 최종본 재생 순서를 컷 번호(no)와 다르게 주고 싶을 때(예: 연출상 재배열) — [1,3,2,4,5,6]처럼
  // cut.no 목록을 원하는 순서로 전달. 없으면 기존처럼 no 오름차순(스크립트 작성 순서).
  const playOrder = Array.isArray(order) && order.length
    ? order.map((n) => cuts.find((c) => c.no === n)).filter(Boolean)
    : cuts.slice().sort((a, b) => a.no - b.no)
  for (const cut of playOrder) {
    // 메이킹 탭에서 자막·말풍선을 얹은 컷은 그 결과물을 그대로 쓴다(A안). 그 컷은 자막 번인 생략.
    const picked = mp.pickCutSource(vdir, cut.no)
    let src = picked.path
    if (!src) { log(`⚠ cut_${String(cut.no).padStart(2, '0')}.mp4 없음 — 건너뜀`); continue }
    const d = decideCut(cut)
    d.derived = picked.derived
    // 2026-11-16 철회(성준님 지시, [[project_sf_subtitle_burn_video_tab]] 큰 리팩터): 영상 탭
    // "나레이션·효과음 미리듣기 생성"(옛 "입히기") 결과(06_publishing/cut_NN_preview·final.mp4)를
    // 날짜 비교로 "신뢰"해 그대로 쓰던 메커니즘을 완전히 제거했다. 이 메커니즘 때문에 같은
    // 에피소드 안에서도 "버튼을 누른 컷"만 영상 탭 설정이 반영되고 "안 누른 컷"은 reelFinalize
    // 자체 로직(대본 손글씨 오버레이 힌트)으로 떨어지는 컷마다 다른 경로가 생겼다 — IG_R09에서
    // "글씨체를 바꿔도 소용없는 자막" 제보로 드러남. 이제 자막 번인·나레이션 믹스는 포맷·버튼
    // 클릭 여부와 무관하게 always 이 함수(decideCut + handwriting_overlay.py, 아래)만 담당한다.
    // 자막 텍스트·타이밍의 "사후 조정"(영상·음성이 나온 뒤 연출에 맞게 고치는 것)은 영상 탭의
    // 자막 입력창·타이밍 바가 이미 cut.subtitle/reel-overrides/captionSegTiming에 즉시 저장하는
    // 경로로 충분하다 — 그 값을 reelFinalize가 항상 그대로 읽으면, "따로 안 고치면 대본 원본
    // 유지, 고치면 그게 최종까지 간다"가 자동으로 성립한다(별도 "확정" 플래그 불필요). 영상 탭의
    // G4(영상 승인) 체크는 이제 "이 컷의 영상+자막이 1차 픽스됐다"는 뜻도 포괄한다(워크벤치에는
    // 기존 G4 집계가 그대로 반영됨, 새 코드 불필요) — 06_publishing 미리듣기 버튼은 모든 포맷에서
    // 순수 "미리듣기"(청취 확인)로만 남고, 최종본에는 더 이상 쓰이지 않는다.
    // 2026-11-15 수정(SF_E12 실측, 성준님 제보): dropOwnAudio가 "제작방식이 imgseq(사진시퀀스)인
    // 컷만" 버렸는데, multi-clip-compose(Flow 원본 클립 concat) 등 다른 방식도 컷 자체 오디오에
    // 나레이션이 이미 들어있을 수 있어 같은 2중 재생 위험이 있다(imgseq는 추정일 뿐, 실제 위험
    // 신호가 아니었음). "이 컷에 나레이션 mp3를 실제로 믹스할 것인가"를 여기서 한 번만 계산해
    // dropOwnAudio와 ③ 나레이션 믹스 단계가 같은 값(d.nrFile)을 공유하게 한다 — 두 곳에서 따로
    // 계산하면(예전 방식) 조건이 어긋나 "버렸는데 안 채움"(무음) 또는 "안 버렸는데 채움"(2중) 둘
    // 다 생길 수 있었다.
    // 2026-11-15 추가: cut.voiceSource==='video' — Flow/Veo3 생성 영상 자체에 이미 음성(나레이션
    // V.O. 또는 대사)이 들어있는 컷(오늘 IG_R09 CUT1 실측 성공). 이 컷은 G3 TTS를 아예 돌리지
    // 않으므로(아래 getRunFlags 참고) 03_audio에 같은 번호 mp3가 남아있어도(예: 이전 시도 흔적)
    // 믹스 대상이 아니다 — 컷 자체 오디오가 정답이라 dropOwnAudio도 절대 안 걸리게 한다.
    d.needsNarration = hasVoiceNarration(cut) && cut.voiceSource !== 'video'
    // 2026-11-26 추가(성준님 제보 — "나레이션 시작 시간 설정이 원래 작동이 안 되고 있었나?"):
    // 영상 탭 "나레이션 시작(초)" 입력칸(cut.narrationStart)은 지금까지 컷 단독 미리듣기
    // (/api/run-ffmpeg, audioStart)에만 전달됐고, 진짜 최종본 조립(여기, ③ 나레이션 믹스
    // 단계)은 그 값을 전혀 안 보고 항상 +0.3초로 고정돼 있었다 — 즉 이 UI 컨트롤은 미리듣기만
    // 바꾸고 실제 결과물엔 반영되지 않는 "눈속임 컨트롤"이었던 게 맞다. d에 실어 날라 아래
    // 믹스 단계에서 실제로 쓰게 한다.
    d.narrationStart = typeof cut.narrationStart === 'number' ? cut.narrationStart : null
    if (d.needsNarration) {
      const pad2 = String(cut.no).padStart(2, '0')
      const hasDl = !!String(cut.dialogue || '').trim()
      d.nrFileExpected = path.join(mp.audioDir(epNum), hasDl ? `cut_${pad2}_nr.mp3` : `cut_${pad2}.mp3`)
      const candidates = [path.join(mp.audioDir(epNum), `cut_${pad2}_nr.mp3`), ...(hasDl ? [] : [path.join(mp.audioDir(epNum), `cut_${pad2}.mp3`)])]
      d.nrFile = candidates.find((f) => fs.existsSync(f)) || null
    }
    d.dropOwnAudio = !!d.nrFile
    if (picked.derived) {
      const suppress = overlaySuppressesCaption(vdir, cut, picked.derived)
      if (d.caption && suppress) {
        d.caption = null
        log(`컷 ${cut.no}: 메이킹 탭 ${picked.derived === 'subtitle' ? '모션 자막' : '손글씨·말풍선'}본 사용(${path.basename(src)}) — 자막 번인 생략`)
      } else if (d.caption && picked.derived === 'final') {
        log(`컷 ${cut.no}: STS 목소리교체본 사용(${path.basename(src)}) — 화면 자막과 무관, 그대로 번인`)
      } else if (d.caption) {
        log(`컷 ${cut.no}: 메이킹 탭 손글씨·말풍선본 사용(${path.basename(src)}) — 말풍선 노출 구간과 안 겹쳐 실제 대사 자막도 같이 번인`)
      }
    }
    if (d.caption && makingManifest[String(cut.no)]?.selfText === true) {
      d.caption = null
      log(`컷 ${cut.no}: 텍스트카드(화면 글자 포함) — 자막 중복 방지로 번인 생략`)
    }
    const realDur = await ffprobeDuration(src)
    d.durSec = realDur > 0 ? realDur : d.durSec
    d.startSec = cursor
    d.src = src
    // 대사 자막을 실제 발화 시각에 맞춤(수동 captionSegTiming 우선)
    if (d.caption && !d.captionSegTiming && String(cut.dialogue || "").trim()) {
      const t = speechSyncedTimings(cut, d.caption.segments, d.durSec, code)
      if (t) { d.captionSegTiming = t; d.captionStart = 0; log(`컷 ${cut.no}: 대사 자막을 발화 시각에 맞춤 ${t.map(([a, b]) => a + "~" + b).join(" / ")}s`) }
    }
    cursor += d.durSec
    decisions.push(d)
    const capDesc = !d.caption ? 'skip'
      : d.caption.segments.map((s) => (s.style === 'Punch' ? '빨강' : '흰')).join('+')
    log(`컷 ${d.no}: ${d.fit === 'contain' ? '레터박스' : '채움'} · 자막 ${capDesc} · SFX ${d.sfx.length ? d.sfx.map((s) => path.basename(s.file)).join(',') : '-'} · ${d.durSec.toFixed(1)}s`)
  }
  if (!decisions.length) throw new Error('사용 가능한 cut_NN.mp4 가 하나도 없습니다')
  const totalDur = cursor

  // 2) 각 컷 규격화 + 무음 오디오
  const listLines = []
  for (const d of decisions) {
    const out = path.join(tmp, `n_${String(d.no).padStart(2, '0')}.mp4`)
    // 컷에 자체 오디오가 있으면 그걸 명시적으로 쓴다(48k 스테레오로 맞추고 영상 길이까지 무음 패딩).
    // 예전엔 -map 없이 무음 소스(anullsrc 스테레오)를 같이 넣어서, 컷 오디오가 모노면 ffmpeg 가
    // 채널 수가 많은 무음 쪽을 골라 컷 소리가 통째로 사라졌다(2026-10-07 실측: 모노 나레이션 -91dB).
    const hasOwnAudio = !d.dropOwnAudio && (await ffprobeStreamDuration(d.src, 'audio')) > 0
    if (d.dropOwnAudio && (await ffprobeStreamDuration(d.src, 'audio')) > 0) log(`컷 ${d.no}: 컷 영상에 합쳐져 있던 소리는 빼고 TTS 나레이션만 사용(이중 재생 방지)`)
    if (hasOwnAudio) {
      // 길이는 -t 로 못박는다 — apad + -shortest 만 쓰면 재인코딩 시 오디오 버퍼만큼 컷이 몇 초씩
      // 길어져 전체 타임라인(자막·효과음 시각)이 밀린다(2026-10-07 실측: 25초가 36.9초로).
      await ff(['-i', d.src, '-map', '0:v:0', '-map', '0:a:0',
        '-vf', normVf(d.fit), '-af', 'aresample=48000,aformat=channel_layouts=stereo,apad',
        '-t', d.durSec.toFixed(3),
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out])
    } else {
      await ff(['-i', d.src, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v:0', '-map', '1:a:0',
        '-vf', normVf(d.fit), '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
        '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', out])
    }
    listLines.push(`file '${out.replace(/\\/g, '/')}'`)
  }
  const listFile = path.join(tmp, 'list.txt')
  fs.writeFileSync(listFile, listLines.join('\n') + '\n')
  const concat = path.join(tmp, 'concat.mp4')
  await ff(['-f', 'concat', '-safe', '0', '-i', listFile, '-c', 'copy', concat])
  log(`concat: ${decisions.length}컷 · ${totalDur.toFixed(1)}s`)

  // 3) 자막 .ass — 멀티세그는 기본 순차 교체(각 구간마다 그 세그먼트만 표시). cut.captionStack===true 인 컷만 레퍼런스처럼 누적 스택.
  let ass = assHeader()
  let capCount = 0
  for (const d of decisions) {
    if (!d.caption) continue
    const segs = d.caption.segments
    const off = Math.min(d.captionStart || 0, Math.max(d.durSec - 1, 0))
    const timings = (d.captionSegTiming && d.captionSegTiming.length === segs.length)
      ? d.captionSegTiming.map(([s, e]) => ({ start: s - off, end: e - off }))
      : computeSegmentTimings(segs, d.durSec - off)
    segs.forEach((seg, i) => {
      const st = d.startSec + off + timings[i].start + SEG_LEAD_SEC
      const en = d.startSec + off + (i === segs.length - 1 ? d.durSec - off : timings[i].end) - SEG_TRAIL_GUARD_SEC
      // 기본: 세그먼트 하나만 표시(순차 교체). d.caption.stack===true 일 때만 지금까지의 세그를 위→아래로 누적.
      const shown = d.caption.stack ? segs.slice(0, i + 1) : [seg]
      const lines = shown.map((s) => {
        const body = String(s.burn).replace(/\n/g, '\\N')
        return (s.style === 'Punch') ? `{\\c&H3C3CF5&}${body}{\\c}` : body
      })
      const style = segs.some((s) => s.style === 'Punch') ? 'Cap' : (seg.style || 'Cap')
      ass += `Dialogue: 0,${assTime(st)},${assTime(en)},${style},,0,0,0,,${lines.join('\\N')}\n`
      capCount++
    })
  }
  const assPath = path.join(fdir, `${code}_captions.ass`)
  fs.writeFileSync(assPath, ass, 'utf-8')
  const assTmp = path.join(tmp, 'subs.ass')
  fs.writeFileSync(assTmp, ass, 'utf-8')
  // 폰트: 번들 손글씨체 + 컬러 이모지 폴백을 tmp/fonts/ 로 모아 fontsdir 로 지정(ass 폴백용)
  const fontsTmp = path.join(tmp, 'fonts')
  fs.mkdirSync(fontsTmp, { recursive: true })
  try {
    for (const f of fs.readdirSync(FONTS_SRC)) {
      if (/\.(ttf|otf|ttc)$/i.test(f)) fs.copyFileSync(path.join(FONTS_SRC, f), path.join(fontsTmp, f))
    }
  } catch { /* noop */ }
  if (fs.existsSync(EMOJI_FONT_WIN)) { try { fs.copyFileSync(EMOJI_FONT_WIN, path.join(fontsTmp, 'seguiemj.ttf')) } catch { /* noop */ } }
  const SUBS_VF = 'subtitles=subs.ass:fontsdir=fonts'

  // 3b) handwriting_overlay.py 로 자막 렌더(컬러 이모지·말풍선·손그림 데코) — 실패 시 ass 폴백
  // 2026-11-16: captionStyle==='text'(기본)이면 이 블록 자체를 건너뛰고 아래 3c(drawtext)로 간다 —
  // 손글씨는 이제 captionStyle==='handwriting'(에피소드별 선택)일 때만 시도.
  let baseForAudio = concat
  let captionMode = 'none'
  if (captionStyle === 'handwriting' && p.captionMode !== 'ass' && capCount > 0 && fs.existsSync(HW_OVERLAY_PY)) {
    const scenes = []
    for (const d of decisions) {
      if (!d.caption) continue
      const segs = d.caption.segments
      const off = Math.min(d.captionStart || 0, Math.max(d.durSec - 1, 0))
      const timings = (d.captionSegTiming && d.captionSegTiming.length === segs.length)
        ? d.captionSegTiming.map(([s, e]) => ({ start: s - off, end: e - off }))
        : computeSegmentTimings(segs, d.durSec - off)
      segs.forEach((seg, i) => {
        const st = d.startSec + off + timings[i].start + SEG_LEAD_SEC
        const en = d.startSec + off + (i === segs.length - 1 ? d.durSec - off : timings[i].end) - SEG_TRAIL_GUARD_SEC
        const shown = d.caption.stack ? segs.slice(0, i + 1) : [seg]
        const stacked = shown.map((s) => s.overlay.text.replace(/^"|"$/g, '')).join('\n')
        const o = seg.overlay
        scenes.push({
          time: `${st.toFixed(2)}~${en.toFixed(2)}s`,
          text: stacked,
          position: o.position, bubble: o.bubble || 'none', color: o.color || 'white',
          font_size: capStyle.fontPx || o.font_size || 58, backing: o.backing === true, plate: o.plate === true,
          ...(capStyle.y ? { x: 0.5, y: capStyle.y } : {}),   // 영상 탭에서 정한 세로 위치(글자 블록 중심, 0~1)
          deco: o.deco || [], arrow: !!o.arrow, arrow_direction: o.arrow_direction || 'right',
        })
      })
    }
    const cfgPath = path.join(tmp, 'overlay.json')
    fs.writeFileSync(cfgPath, JSON.stringify({ output_size: [1080, 1920], signature: p.signature === true, scenes }, null, 2), 'utf-8')
    const capOut = path.join(tmp, 'captioned.mp4')
    log(`자막 오버레이 렌더(handwriting_overlay.py) — 씬 ${scenes.length}개`)
    const r = await runPy([HW_OVERLAY_PY, '--config', cfgPath, '--input', concat, '--output', capOut])
    if (r.code === 0 && fs.existsSync(capOut) && fs.statSync(capOut).size > 10000) {
      baseForAudio = capOut; captionMode = 'overlay'
      fs.copyFileSync(cfgPath, path.join(fdir, `${code}_captions.overlay.json`))
    } else {
      log(`⚠ 오버레이 실패 → ass 자막으로 폴백: ${(r.err || r.out || '').slice(-300)}`)
    }
  }

  // 3c) 기본 자막 스타일(평이한 텍스트, drawtext) — 영상 탭 "자막 디자인 설정"(글씨체·색·배경
  // 박스)을 실제로 읽어서 번인한다(2026-11-16, §⑬-5). 대사(plate===true)만 배경박스 적용 —
  // 나레이션은 박스 없이 구분(성준님 확정). 실패하면 captionMode는 'none'으로 남아 아래 ass
  // 폴백(needAssBurn)이 대신 처리한다.
  // 2026-11-16 §⑬-6: 대본 [엔딩 카드] 섹션("Send this to..."/"Follow for...")도 번인한다 —
  // 대사/나레이션이 아니라 박스는 항상 뺌(isDialogue:false). 손글씨(handwriting) 엔진 쪽은
  // 아직 미연결(범위 밖, 다음에 필요하면).
  // 2026-11-16 추가: 자막 크기를 키웠더니 엔딩 카드까지 같이 커져서(같은 style 공유) 곤란하다는
  // 지적(성준님) — 캡션용 drawtext와 별도 filter 체인으로 분리해서, 크기·세로 위치를 독립적으로
  // 가질 수 있게 했다(reelOverrides._style.endCard = {fontPx, y}, 없으면 캡션과 같은 기본값
  // 그대로 — 지금까지 동작과 하위호환). 폰트·색·배경 스타일은 당장은 캡션과 공유(요청 범위 밖).
  // 2026-11-16 추가: 영상 탭에 엔딩 카드 문구 입력창 신설 — reelOverrides._style.endCard에
  // 직접 입력한 값이 있으면 그걸 최우선으로 쓰고(줄바꿈=줄 구분), 비어있으면 대본 원본 그대로.
  // 2026-11-24 수정 — endCard.text(한 칸짜리 레거시 저장분)를 KR/EN/JP/하단 4개 입력칸
  // (textKr/textEn/textJa/textBottom)으로 분리했다. 언어별 칸에 값이 하나라도 있으면 그걸
  // 우선 쓰고(각 칸 자체도 줄바꿈 여러 줄 가능), 전부 비어 레거시 text만 있으면 그걸로
  // 폴백(기존 저장본과 하위호환), 둘 다 없으면 대본 원본에서 뽑는다.
  const ecOv = capStyle.endCard || {}
  const ecScriptDefault = extractEndCard(loadEpisodeScriptRaw(code))
  // 2026-11-26 수정(성준님 제보 — "엔딩카드에 영어만 표시되는 오류"): 기존엔 KR/EN/JP/하단 네 칸
  // 중 하나라도 영상 탭에서 손댄 값이 있으면 그 칸들만 쓰고, 손 안 댄 칸은 undefined라 그대로
  // 사라졌다(예: EN만 고치면 KR/JP/하단 전부 빠짐). 영상 탭 입력창은 손 안 댄 칸도 대본 원본을
  // 기본값으로 보여줘서(VideoTab.jsx ?? 폴백) 눈엔 "다 들어있다"로 보이는데, 실제 번인은 그
  // 폴백을 안 거쳤다 — 한 칸이라도 손댔으면, 나머지 칸은 "비움"이 아니라 칸마다 "대본 원본
  // 유지"로 개별 폴백시킨다.
  const ecFieldKeys = [['textKr', 'kr'], ['textEn', 'en'], ['textJa', 'ja'], ['textBottom', 'bottom']]
  const ecHasFieldOverride = ecFieldKeys.some(([key]) => typeof ecOv[key] === 'string' && ecOv[key].trim())
  const ecParts = ecHasFieldOverride
    ? ecFieldKeys
        .map(([key, dKey]) => (typeof ecOv[key] === 'string' && ecOv[key].trim()) ? ecOv[key] : (ecScriptDefault[dKey] || ''))
        .filter((t) => typeof t === 'string' && t.trim())
    : []
  const endCardLines = ecParts.length
    ? ecParts.flatMap((t) => t.split('\n').map((l) => l.trim()).filter(Boolean))
    : (typeof ecOv.text === 'string' && ecOv.text.trim())
      ? ecOv.text.split('\n').map((l) => l.trim()).filter(Boolean)
      : Object.values(ecScriptDefault).filter(Boolean)
  if (endCardLines.length) log(`엔딩 카드 발견 — "${endCardLines.join(' / ')}"${ecHasFieldOverride || (ecOv.text || '').trim() ? '(영상 탭 입력값)' : '(대본 원본)'}`)
  // 영어/일본어 자막 병기(2026-11-23, capStyle.en/.ja = {enabled,fontPx,y}, 영상 탭에서 설정) —
  // CP(캡션) 유무와 무관하게 subtitleEn/subtitleJa가 있는 컷이면 켤 수 있어야 해서, 이 블록
  // 자체를 여는 조건에도 반영한다(안 그러면 CP도 엔딩카드도 없는 컷은 블록을 통째로 건너뛰어
  // EN/JA가 있어도 절대 안 구워짐).
  const hasEnJa = (capStyle.en?.enabled && decisions.some((d) => d.subtitleEn)) || (capStyle.ja?.enabled && decisions.some((d) => d.subtitleJa))
  // 2026-11-24 추가(성준님 지적 — "온스크린 자막은 영어·일본어 스타트 카드로, 첫 컷 맨 앞
  // 몇 초간 나타났다 사라지는 효과") — 대본엔 CUT 1 블록 안에 이미
  // "OSD(첫 3초 온스크린 텍스트): EN "..." / JP "..."" 줄로 의도가 적혀 있었지만, 어느
  // 파서도 이 줄을 읽지 않고 번인·영상 탭 설정 둘 다 없었다(그래서 "기능이 추가된 듯 한데
  // 설정이 없다"로 보임). 엔딩 카드와 완전히 같은 패턴(독립 drawtext 체인, 영상 탭 오버라이드
  // 우선 → 없으면 대본 원본)으로 구현하되, 위치만 타임라인 맨 앞(0~SC_DUR)으로 뒤집는다.
  // KR은 없음 — 대본 OSD 줄 자체가 EN/JP 전용 포맷이고, 성준님 요청도 "영어, 일본어"만 명시.
  const scOv = capStyle.startCard || {}
  const scScriptDefault = extractStartCard(loadEpisodeScriptRaw(code))
  // 2026-11-26 수정 — 엔딩 카드와 같은 버그(바로 위 ecParts 참고): EN/JP 중 한 칸만 영상 탭에서
  // 손대면 나머지 칸이 undefined라 통째로 사라졌다. 칸마다 개별 폴백으로 교정.
  const scHasFieldOverride = typeof scOv.textEn === 'string' && scOv.textEn.trim() || typeof scOv.textJa === 'string' && scOv.textJa.trim()
  const scParts = scHasFieldOverride
    ? [
        (typeof scOv.textEn === 'string' && scOv.textEn.trim()) ? scOv.textEn : (scScriptDefault.en || ''),
        (typeof scOv.textJa === 'string' && scOv.textJa.trim()) ? scOv.textJa : (scScriptDefault.ja || ''),
      ].filter((t) => typeof t === 'string' && t.trim())
    : []
  const startCardLines = scParts.length
    ? scParts.flatMap((t) => t.split('\n').map((l) => l.trim()).filter(Boolean))
    : Object.values(scScriptDefault).filter(Boolean)
  if (startCardLines.length) log(`시작 카드(OSD) 발견 — "${startCardLines.join(' / ')}"${scHasFieldOverride ? '(영상 탭 입력값)' : '(대본 원본)'}`)
  if (captionStyle === 'text' && (capCount > 0 || endCardLines.length || startCardLines.length || hasEnJa)) {
    const allSegs = []
    // 2026-11-24 추가(성준님 지적 — "영어/일본어 자막이 한글 자막 타이밍을 따르지 않고 컷
    // 처음부터 끝까지 켜진 채로 구워짐"): EN/JA는 원래 컷 전체 구간[시작~끝]에 그냥 떠 있었다
    // (아래 buildLangFilter 옛 주석 "캡션 세그 타이밍과 일치시킬 필요가 없음" 참고) — 이제
    // 한글 자막이 실제로 보이는 구간([첫 세그 시작, 마지막 세그 끝])을 컷별로 기록해뒀다가
    // EN/JA도 그 구간에만 켜지게 맞춘다. 한글 자막 자체가 없는 컷(캡션 꺼짐)은 따라갈 기준이
    // 없으므로 기존처럼 컷 전체 구간 그대로 둔다(krWindowByCut에 없음 → buildLangFilter가 폴백).
    const krWindowByCut = new Map()
    const krSegWindows = new Map()   // 컷별 세그 구간 — EN/JA 를 한글과 같은 시각에 한 줄씩 넘기는 데 쓴다(2027-01-01)
    for (const d of decisions) {
      if (!d.caption) continue
      const segs = d.caption.segments
      const off = Math.min(d.captionStart || 0, Math.max(d.durSec - 1, 0))
      const timings = (d.captionSegTiming && d.captionSegTiming.length === segs.length)
        ? d.captionSegTiming.map(([s, e]) => ({ start: s - off, end: e - off }))
        : computeSegmentTimings(segs, d.durSec - off)
      let winStart = null, winEnd = null
      segs.forEach((seg, i) => {
        const st = d.startSec + off + timings[i].start + SEG_LEAD_SEC
        const en = d.startSec + off + (i === segs.length - 1 ? d.durSec - off : timings[i].end) - SEG_TRAIL_GUARD_SEC
        const shown = d.caption.stack ? segs.slice(0, i + 1) : [seg]
        const text = shown.map((s) => s.overlay.text.replace(/^"|"$/g, '')).join('\n')
        allSegs.push({ text, start: st, end: en, isDialogue: seg.overlay.plate === true })
        krSegWindows.set(d.no, [...(krSegWindows.get(d.no) || []), { start: st, end: en }])
        if (winStart == null || st < winStart) winStart = st
        if (winEnd == null || en > winEnd) winEnd = en
      })
      if (winStart != null) krWindowByCut.set(d.no, { start: winStart, end: winEnd })
    }
    const { width: vW, height: vH } = await ffprobeVideoSize(concat)
    const style = {
      font: globalVideoSettings.font, fontSize: capStyle.fontPx || globalVideoSettings.fontSize,
      color: globalVideoSettings.color, bgStyle: globalVideoSettings.bgStyle, boxColor: globalVideoSettings.boxColor,
      position: globalVideoSettings.subtitlePosition, positionRatio: capStyle.y,
    }
    const workDir = path.join(tmp, 'drawtext')
    const capResult = allSegs.length
      ? buildSubtitleDrawtextFilter(allSegs, style, workDir, vH, vW)
      : { filter: '', tempFiles: [] }

    // drawtext(이 엔진)는 handwriting_overlay.py 경로와 달리 컬러 이모지 폰트 폴백이 없어서
    // 💬 같은 글자가 네모(두부)로 깨진다(실측 확인, 2026-11-16) — 번인 텍스트에서만 제거.
    // 엔딩/시작 카드 둘 다 쓰므로 공용으로 끌어올림(2026-11-24).
    const stripEmoji = (t) => t.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, '').replace(/[ \t]+/g, ' ').trim()

    // 2027-01-01: 카드 글꼴(나눔고딕)엔 일본어 한자가 없어 네모(두부)로 깨졌다(IG_R15 엔딩카드 '温' 사고의 원인) —
    // 일본어 줄만 떼어 일본어 글꼴(Yu Gothic)로, 앞 줄 바로 아래에 굽는다.
    const buildCardFilter = (lines, cardStyle, start, end, dirName) => {
      const isJa = (l) => /[\u3040-\u30ff\u4e00-\u9fff]/.test(l)
      const clean = lines.map(stripEmoji).filter(Boolean)
      const main = clean.filter((l) => !isJa(l)), ja = clean.filter(isJa)
      const mk = (ls, st, sub) => ls.length
        ? buildSubtitleDrawtextFilter([{ text: ls.join('\n'), start, end, isDialogue: false }], st, path.join(tmp, dirName + sub), vH, vW)
        : { filter: '', tempFiles: [] }
      if (!main.length || !ja.length) return mk(clean, ja.length ? { ...cardStyle, font: 'Yu Gothic' } : cardStyle, '')
      const y = typeof cardStyle.positionRatio === 'number' ? cardStyle.positionRatio : 0.8
      const fs0 = Number(cardStyle.fontSize) || 32
      // 줄바꿈까지 반영한 실제 줄 수 — 폭 계산은 subtitleBurn 과 같은 기준(0.86, 한글 1 / 영문 0.55)
      const rows = (ls) => ls.reduce((n, l) => n + Math.max(1, Math.ceil([...l].reduce((w, ch) => w + (ch === ' ' ? 0.3 : /[\u3040-\u30ff\u4e00-\u9fff가-힣]/.test(ch) ? 1 : 0.55), 0) * fs0 / (1080 * 0.86))), 0)
      const lineH = (fs0 * 1.3) / 1920
      const a = mk(main, { ...cardStyle, positionRatio: y - (rows(ja) * lineH) / 2 }, '')
      const b = mk(ja, { ...cardStyle, font: 'Yu Gothic', positionRatio: y + (rows(main) * lineH) / 2 }, '_ja')
      return { filter: [a.filter, b.filter].filter(Boolean).join(','), tempFiles: [...a.tempFiles, ...b.tempFiles] }
    }

    let startCardFilter = ''
    let startCardTempFiles = []
    if (startCardLines.length) {
      // 2026-11-24 수정(성준님 지적 — "대본상 2~3초 지시문이 있으나 적용되지 않고 있음"):
      // 대본 OSD 표기("첫 3초")는 관례일 뿐 고정값이 아니었는데 SC_DUR가 하드코딩돼 있었다.
      // 영상 탭 "표시 길이" 슬라이더(_style.startCard.durationSec)로 조절 가능하게 하고,
      // 설정 안 하면 대본 관례값(3초) 그대로 — 기존 동작과 하위호환.
      const SC_DUR = Number(scOv.durationSec) > 0 ? Number(scOv.durationSec) : 3
      const startCardStyle = {
        ...style,
        fontSize: scOv.fontPx || style.fontSize,
        positionRatio: scOv.y != null ? scOv.y : style.positionRatio,
        outlineScale: 0.16,   // 엔딩 카드와 동일 — 캡션보다 두꺼운 외곽선으로 구분
      }
      const scResult = buildCardFilter(startCardLines, startCardStyle, 0, Math.min(SC_DUR, totalDur), 'drawtext_startcard')
      startCardFilter = scResult.filter
      startCardTempFiles = scResult.tempFiles
      if (startCardFilter) log(`시작 카드 번인 — ${startCardStyle.fontSize || 32}px · y=${startCardStyle.positionRatio ?? '(캡션과 동일)'}`)
    }

    let endCardFilter = ''
    let endCardTempFiles = []
    if (endCardLines.length) {
      // 2026-11-24 수정 — 시작 카드와 같은 이유로 하드코딩 제거, 영상 탭 "표시 길이" 슬라이더
      // (_style.endCard.durationSec)로 조절. 설정 안 하면 기존 기본값(2초) 그대로.
      const CARD_DUR = Number(ecOv.durationSec) > 0 ? Number(ecOv.durationSec) : 2
      const endCardStyle = {
        ...style,
        fontSize: capStyle.endCard?.fontPx || style.fontSize,
        positionRatio: capStyle.endCard?.y != null ? capStyle.endCard.y : style.positionRatio,
        // 2026-11-16(성준님: "자막보다 굵게 + 테두리 추가 1차 기능") — 공유·팔로우 유도 문구는
        // 눈에 띄어야 하므로 캡션(0.09)보다 두꺼운 외곽선으로 구분. 글꼴 자체를 굵게 바꾸는
        // 기능은 drawtext에 없어(폰트 파일 교체가 필요) 외곽선 강조로 1차 구현.
        outlineScale: 0.16,
      }
      const ecResult = buildCardFilter(endCardLines, endCardStyle, Math.max(0, totalDur - CARD_DUR), totalDur, 'drawtext_endcard')
      endCardFilter = ecResult.filter
      endCardTempFiles = ecResult.tempFiles
      if (endCardFilter) log(`엔딩 카드 번인 — ${endCardStyle.fontSize || 32}px · y=${endCardStyle.positionRatio ?? '(캡션과 동일)'}`)
    }

    // EN/JA 레이어 — 엔딩 카드와 같은 패턴(별도 drawtext 체인, 독립 스타일). 기본 크기는
    // 메인 캡션의 60%, 기본 세로 위치는 메인 캡션(보통 하단)보다 위로 7%p/14%p 띄워 겹치지
    // 않게 함 — 실제 줄 수·길이에 따라 겹칠 수 있어 영상 탭 슬라이더로 사람이 최종 조정
    // (엔딩 카드와 동일 철학).
    // 2026-11-24 수정(성준님 지적 — "영어/일본어 자막이 한글 자막 타이밍을 따르지 않고 컷
    // 처음부터 끝까지 켜진 채로 구워짐"): 예전엔 "번역은 컷 전체에 대한 것"이라며 일부러
    // 컷 전체 구간[시작~끝]에 그대로 띄웠는데(세그 타이밍과 무관), 실제로 보니 한글 자막은
    // 꺼져 있는 구간에 EN/JA만 덩그러니 떠 있어 부자연스러웠다 — 이제 한글 자막이 실제로
    // 보이는 구간(krWindowByCut, 위에서 계산)에 맞춘다. 한글 자막이 없는 컷(캡션 꺼짐)은
    // 따라갈 기준이 없으므로 기존처럼 컷 전체 구간 그대로.
    const mainY = typeof style.positionRatio === 'number' ? style.positionRatio : 0.93
    const buildLangFilter = (key, textField, font) => {
      const cfg = capStyle[key]
      if (!cfg?.enabled) return { filter: '', tempFiles: [] }
      const segs = decisions.filter((d) => d[textField] && !/^\(자막 없음\)$/.test(d[textField])).flatMap((d) => {
        const win = krWindowByCut.get(d.no)
        const parts = d[textField].split(/\s+\/\s+/).filter(Boolean), wins = krSegWindows.get(d.no) || []
        if (parts.length > 1 && parts.length === wins.length) return parts.map((t, i) => ({ text: t, ...wins[i], isDialogue: false }))
        return {
          text: d[textField],
          start: win ? win.start : d.startSec,
          end: win ? win.end : d.startSec + d.durSec,
          isDialogue: false,
        }
      })
      if (!segs.length) return { filter: '', tempFiles: [] }
      const langStyle = {
        ...style,
        font: font || style.font,
        fontSize: cfg.fontPx || Math.round(style.fontSize * 0.6),
        positionRatio: cfg.y != null ? cfg.y : (key === 'en' ? Math.max(0.05, mainY - 0.07) : Math.max(0.05, mainY - 0.14)),
        // 2026-11-23: 메인 캡션과 같은 색이라 구분이 안 된다는 지적 — 언어별 독립 글자색
        // (영상 탭 색상 피커, reelOverrides._style.en/.ja.color). 안 고르면 메인 색 그대로.
        color: cfg.color || style.color,
        outlineScale: 0.09,
        // 2026-11-25 추가(성준님 제보 — "일본어 자막 폭의 제한이 너무 좌우 화면 끝까지
        // 확대되어 있다") — 한글 메인 자막 기준 86%/80% 폭을 그대로 쓰면 가나/한자 전각
        // 문자가 빽빽해 보여 화면 끝까지 닿는 것처럼 보인다. JA는 더 좁게, EN도 약간 좁게.
        widthScale: key === 'ja' ? 0.78 : 0.9,
      }
      const workDirLang = path.join(tmp, `drawtext_${key}`)
      return buildSubtitleDrawtextFilter(segs, langStyle, workDirLang, vH, vW)
    }
    const enResult = buildLangFilter('en', 'subtitleEn')
    const jaResult = buildLangFilter('ja', 'subtitleJa', 'Yu Gothic')
    if (enResult.filter) log(`영어 자막 번인 — ${capStyle.en?.fontPx || Math.round(style.fontSize * 0.6)}px`)
    if (jaResult.filter) log(`일본어 자막 번인 — ${capStyle.ja?.fontPx || Math.round(style.fontSize * 0.6)}px`)

    const filter = [capResult.filter, startCardFilter, endCardFilter, enResult.filter, jaResult.filter].filter(Boolean).join(',')
    const tempFiles = [...capResult.tempFiles, ...startCardTempFiles, ...endCardTempFiles, ...enResult.tempFiles, ...jaResult.tempFiles]
    if (filter) {
      const capOut = path.join(tmp, 'captioned_text.mp4')
      log(`자막 번인(기본 텍스트, drawtext) — 세그 ${allSegs.length}개 · ${style.font || '맑은 고딕'} ${style.fontSize || 32}px`)
      try {
        await ff(['-i', concat, '-vf', filter, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'copy', capOut])
        if (fs.existsSync(capOut) && fs.statSync(capOut).size > 10000) { baseForAudio = capOut; captionMode = 'text' }
      } catch (e) {
        log(`⚠ 기본 텍스트 자막 번인 실패 → ass 자막으로 폴백: ${e.message.slice(-300)}`)
      } finally {
        tempFiles.forEach((f) => { try { fs.unlinkSync(f) } catch { /* noop */ } })
      }
    }
  }

  // 4) 효과음 + BGM 믹스
  const sfxInputs = []      // ffmpeg -i 인자
  const sfxFilters = []     // filter_complex 절
  const sfxLabels = []      // [s1] [s2] ...
  let idx = 1               // 입력 인덱스 (0 = concat)
  const useCount = {}       // 파일별 사용 횟수 — 가이드: 같은 효과음 3회+ 금지
  for (const d of decisions) {
    for (const s of d.sfx) {
      // 같은 파일 2회 초과 → 동일 계열 대체로 변주
      let file = s.file
      if ((useCount[file] || 0) >= 2) {
        const alt = (SFX_ALTS[file] || []).find((a) => (useCount[a] || 0) < 2 && fs.existsSync(mp.sfxDir(a)))
        if (alt) { log(`SFX 변주: ${path.basename(file)} → ${path.basename(alt)} (3회+ 반복 방지)`); file = alt }
      }
      const abs = mp.sfxDir(file)
      if (!fs.existsSync(abs)) { log(`⚠ SFX 없음: ${file}`); continue }
      useCount[file] = (useCount[file] || 0) + 1
      let atSec = d.startSec
      if (Number.isFinite(s.atSec)) atSec = d.startSec + Math.min(s.atSec, Math.max(0, d.durSec - 0.3))
      else if (s.at === 'mid') atSec = d.startSec + d.durSec * 0.55
      else if (s.at === 'end') atSec = d.startSec + Math.max(0, d.durSec - 1.2)
      // 초를 직접 정한 효과음은 입력한 초 그대로(화면에 보이는 값 = 실제 값, 2026-10-07). 자동 위치만 살짝 늦춘다.
      if (!Number.isFinite(s.atSec)) atSec += 0.15
      sfxInputs.push('-i', abs)
      const ms = Math.round(atSec * 1000)
      // layer(자연소리): 컷 길이만큼 길게, 페이드. 그 외: maxDur 로 짧게.
      const dur = s.layer ? Math.max(2, d.durSec - (atSec - d.startSec)) : (s.maxDur || null)
      const trim = dur ? `atrim=0:${dur.toFixed ? dur.toFixed(2) : dur},` : ''
      const fade = s.layer ? `,afade=t=in:st=0:d=0.6,afade=t=out:st=${(dur - 0.8).toFixed(2)}:d=0.8` : ''
      sfxFilters.push(`[${idx}:a]${trim}adelay=${ms}|${ms},volume=${s.gain}${fade}[s${idx}]`)
      sfxLabels.push(`[s${idx}]`)
      s._file = file
      idx++
    }
  }

  // 나레이션(NR) 음성 — G3 TTS 의 03_audio/cut_NN.mp3 를 그 컷 시작(+0.3초)에 얹는다. 대사(DL)는 영상(Flow) 자체 음성을
  // 쓰므로 여기서 섞지 않는다. 예전엔 이 단계가 없어 릴스 나레이션 TTS 를 만들어도 최종본에 안 들어갔다(2026-09-25).
  // 2026-11-15: d.needsNarration/d.nrFile을 위(①)에서 이미 계산해뒀다 — dropOwnAudio와 반드시 같은
  // 조건을 보게 하려고 여기서 다시 계산하지 않는다(SF_E12 2중 재생 수정과 같은 건).
  const narrNotes = []
  for (const d of decisions) {
    if (!d.needsNarration) continue
    if (!d.nrFile) { log(`⚠ 컷 ${d.no}: 나레이션 음성 없음(${path.basename(d.nrFileExpected)}) — G3 필요`); continue }
    const narrOffset = d.narrationStart != null ? d.narrationStart : 0.3
    const ms = Math.round((d.startSec + narrOffset) * 1000)
    sfxInputs.push('-i', d.nrFile)
    sfxFilters.push(`[${idx}:a]adelay=${ms}|${ms},volume=1.0[n${idx}]`)
    sfxLabels.push(`[n${idx}]`)
    narrNotes.push(`컷${d.no}`)
    idx++
  }
  if (narrNotes.length) log(`나레이션 음성 믹스: ${narrNotes.join(', ')}`)

  // BGM
  let bgmAbs = null
  // p.noBgm: 사람이 "BGM 없이"를 고른 경우 — 대본에 BGM 문구가 있어도 넣지 않는다.
  const wantsBgm = !p.noBgm && decisions.some((d) => d.bgmText && !/^\s*(없음|-|n\/?a)?\s*$/i.test(d.bgmText))
  if (bgmFile && !p.noBgm) bgmAbs = path.isAbsolute(bgmFile) ? bgmFile : mp.bgmFile(bgmFile)
  // 다시 합성할 때는 이전 최종본의 곡을 그대로 쓴다 — 9/28 R04 재합성에서 확정곡(Sea Breeze) 대신 새 곡을 생성해 버린 사고
  if (!bgmAbs && wantsBgm) {
    try {
      const prev = JSON.parse(fs.readFileSync(path.join(fdir, `${code}_finalize.json`), 'utf-8'))
      const name = prev.bgmFile || (String(prev.bgm || '').match(/^BGM:\s*(.+?)\s*\(/) || [])[1]
      if (name) {
        const root = mp.bgmFile('')
        const hit = path.isAbsolute(name) ? name : fs.readdirSync(root, { recursive: true }).map((f) => path.join(root, f)).find((f) => path.basename(f) === path.basename(name))
        if (hit && fs.existsSync(hit)) { bgmAbs = hit; log(`BGM: 이전 최종본 곡 유지 — ${path.basename(hit)}`) }
      }
    } catch { /* 이전 최종본 없음 */ }
  }
  if (!bgmAbs && wantsBgm) {
    // 대본 BGM 문구 → 태그 → 라이브러리 최적 곡, 없으면 ElevenLabs 음악 생성(에피소드 길이 맞춤, 재사용 등록).
    // 예전엔 bgm/ 최상위 첫 파일만 찾아서(곡은 하위 폴더에 있음) 한 번도 자동으로 붙지 않았다(2026-09-25).
    try {
      const { selectMultiSectionBgm } = await import('./bgmSelect.js')
      let apiKey = ''
      try { apiKey = JSON.parse(fs.readFileSync(path.join(mp.DOWNLOADS, '..', 'app', 'studio-secrets.json'), 'utf-8')).apiKeys?.elevenLabs || '' } catch { /* noop */ }
      // playOrder 순서 기준으로 뒤쪽 ~18%(최대 2컷)를 클라이맥스/마무리 구간으로 보고 가능하면
      // 트랙을 둘로 나눠 크로스페이드 결합(2026-10-10, 오디오 연출 자동화) — 분리 신호가 없거나
      // 생성 실패하면 selectMultiSectionBgm 내부에서 단일 트랙(기존 동작)으로 자동 폴백한다.
      // 2026-11-29(성준님 지적 — studio-run-g5 실측: 호출부가 allowBgmGenerate 를 아예 안 보내면
      // "허용 안 함"이어야 하는데 "!== false"라 undefined 가 true 로 떨어져 유료 생성이 자동으로
      // 트리거될 수 있었다). selectBgm/selectMultiSectionBgm 자신의 기본값(allowGenerate = false,
      // bgmSelect.js)과 같은 방향으로 맞춘다 — 명시적으로 true 를 보낸 호출(메이킹 탭 "자동(auto)"
      // 모드)만 생성을 허용하고, 값을 아예 안 보낸 호출(studio-run-g5 등)은 항상 안전하게 거부한다.
      const sel = await selectMultiSectionBgm({ code, cuts: playOrder, durSec: totalDur, allowGenerate: p.allowBgmGenerate === true, apiKey, onLog: log })
      log(`BGM 선택: ${sel.source === 'none' ? '없음' : sel.title} — ${sel.reason}${sel.tags?.length ? ` (요청 태그 ${sel.tags.join('·')})` : ''}`)
      if (sel.file) bgmAbs = mp.bgmFile(sel.file)
    } catch (e) { log(`⚠ BGM 자동 선택 실패: ${e.message}`) }
  }
  let bgmNote = 'BGM 없음'
  let bgmFilterOut = ''
  if (bgmAbs && fs.existsSync(bgmAbs)) {
    // 사람이 곡을 직접 고른 경우는 처음부터 깐다. 자동일 때는 대본에서 BGM 문구가 처음 나오는 컷부터.
    const bgmStart = bgmFile ? 0 : (decisions.find((d) => d.bgmText && !/없음/.test(d.bgmText))?.startSec ?? 0)
    if (bgmOffsetSec > 0) sfxInputs.push('-ss', bgmOffsetSec.toFixed(2))
    sfxInputs.push('-stream_loop', '-1', '-i', bgmAbs)
    const bi = idx
    const fadeOut = Math.max(0, totalDur - 1.5)
    // 구간별 수동 음량(배수) — t는 adelay 이후라 최종 영상 타임라인 초와 그대로 일치한다.
    const segFilter = bgmGainSegments
      .filter((s) => Array.isArray(s) && s.length >= 3 && Number.isFinite(s[0]) && Number.isFinite(s[1]) && Number.isFinite(s[2]))
      .map((s) => `,volume=${Number(s[2])}:enable='between(t,${Number(s[0])},${Number(s[1])})'`)
      .join('')
    sfxFilters.push(`[${bi}:a]atrim=0:${(totalDur - bgmStart).toFixed(2)},adelay=${Math.round(bgmStart * 1000)}|${Math.round(bgmStart * 1000)},volume=${bgmBaseVolume}${segFilter},afade=t=in:st=${bgmStart.toFixed(2)}:d=1.2,afade=t=out:st=${fadeOut.toFixed(2)}:d=1.5[bgm]`)
    bgmFilterOut = '[bgm]'
    const baseDb = (20 * Math.log10(bgmBaseVolume)).toFixed(1)
    bgmNote = `BGM: ${path.basename(bgmAbs)} (${baseDb}dB, 루프)${bgmOffsetSec > 0 ? ` · 트랙 ${bgmOffsetSec.toFixed(1)}s 지점부터` : ''}${segFilter ? ` · 구간보정 ${bgmGainSegments.length}곳` : ''}`
    idx++
  } else if (wantsBgm) {
    bgmNote = 'BGM 필요(대본) 하나 _shared/bgm 에 트랙 없음 — CapCut 에서 추가'
  }

  const finalOut = path.join(fdir, `${code}_final.mp4`)
  const needAssBurn = captionMode === 'none' && capCount > 0
  // sfxFilters 에는 위에서 SFX 절 + (있으면) BGM 절이 이미 모두 들어있다.
  if (sfxLabels.length || bgmFilterOut) {
    const amixIn = `[0:a]${sfxLabels.join('')}${bgmFilterOut}`
    const amixN = 1 + sfxLabels.length + (bgmFilterOut ? 1 : 0)
    const withSfx = needAssBurn ? path.join(tmp, 'withaudio.mp4') : finalOut
    await ff([
      '-i', baseForAudio, ...sfxInputs,
      '-filter_complex', `${sfxFilters.join(';')};${amixIn}amix=inputs=${amixN}:duration=first:normalize=0[aout]`,
      '-map', '0:v', '-map', '[aout]',
      ...(needAssBurn ? ['-c:v', 'copy'] : ['-c:v', 'libx264', '-preset', 'medium', '-crf', '20']),
      '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', withSfx,
    ])
    if (needAssBurn) {
      await ff(['-i', withSfx, '-vf', SUBS_VF, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
        '-c:a', 'copy', '-movflags', '+faststart', finalOut], { cwd: tmp })
    }
  } else if (needAssBurn) {
    await ff(['-i', baseForAudio, '-vf', SUBS_VF, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20',
      '-c:a', 'copy', '-movflags', '+faststart', finalOut], { cwd: tmp })
  } else {
    fs.copyFileSync(baseForAudio, finalOut)
  }

  await fixAvDrift(finalOut, log)

  // 06_publishing/{ep}_raw.mp4 도 최신 concat 으로 갱신 (자막·SFX 없는 순수 이어붙임)
  try {
    const rawOut = path.join(mp.outputDir(epNum), `ep${epNum}_raw.mp4`)
    fs.mkdirSync(path.dirname(rawOut), { recursive: true })
    fs.copyFileSync(concat, rawOut)
  } catch { /* noop */ }

  // 5) 매니페스트
  const manifest = {
    code, epNum, generatedAt: new Date().toISOString(),
    duration: +totalDur.toFixed(2),
    captionsBurned: capCount,
    captionMode: captionMode === 'overlay' ? 'handwriting-overlay(컬러이모지·말풍선)' : (needAssBurn ? 'ass(libass 모노크롬)' : 'none'),
    bgm: bgmNote,
    bgmFile: bgmAbs && fs.existsSync(bgmAbs) ? path.relative(mp.bgmFile(''), bgmAbs) : null,   // 재합성 때 같은 곡 유지용
    cuts: decisions.map((d) => ({
      no: d.no, cutType: d.cutType, fit: d.fit, derived: d.derived || null,
      startSec: +d.startSec.toFixed(2), durSec: +d.durSec.toFixed(2),
      caption: d.caption ? {
        segments: d.caption.segments.map((s) => ({
          text: s.raw, style: s.style || d.caption.style,
          bubble: s.overlay?.bubble, color: s.overlay?.color, deco: s.overlay?.deco,
        })),
      } : null,
      sfx: d.sfx.map((s) => ({ file: s._file || s.file, at: s.at, layer: !!s.layer, reason: s.reason })),
    })),
    // 이 최종본을 만든 원본 컷 파일들의 지문(mtime+size) — 나중에 05_video/cut_NN.mp4 가
    // 바뀌었는데 07_output이 갱신 안 된 채 방치되는 사고(2026-09-22, R03에서 실측)를
    // checkFinalStale()이 감지할 수 있게 남겨둔다.
    sources: decisions.map((d) => {
      let st = null
      try { st = fs.statSync(d.src) } catch { /* noop */ }
      return { no: d.no, file: path.basename(d.src), mtimeMs: st ? Math.round(st.mtimeMs) : null, size: st ? st.size : null }
    }),
  }
  fs.writeFileSync(path.join(fdir, `${code}_finalize.json`), JSON.stringify(manifest, null, 2), 'utf-8')

  try { fs.rmSync(tmp, { recursive: true, force: true }) } catch { /* noop */ }
  log(`완료 → ${finalOut}`)
  return { finalPath: finalOut, manifest, assPath }
}

// {code}_finalize.json에 남긴 소스 지문과 지금 05_video/cut_NN.mp4 실제 상태를 비교해서,
// 최종본(07_output)이 그새 바뀐 컷을 반영 못한 채 방치돼 있는지 알려준다.
// R03에서 9/13에 만든 최종본을 9/22에 컷을 통째로 다시 만들고도 모르고 지나칠 뻔한 사고를
// 겪은 뒤 추가(2026-09-22) — "재생성 안 하면 옛날 파일이 조용히 최신인 척 남아있는" 문제의
// 근본 해결책은 아니지만(그건 항상 재생성이 유일한 해법), 최소한 그 사실을 놓치지 않게 한다.
export function checkFinalStale(epNum) {
  const code = mp.resolveCode(epNum)
  const vdir = mp.videoDir(epNum)
  const manifestPath = path.join(mp.finalDir(epNum), `${code}_finalize.json`)
  const finalPath = path.join(mp.finalDir(epNum), `${code}_final.mp4`)
  if (!fs.existsSync(finalPath)) return { stale: false, reason: 'no-final', code }
  // 메이킹 탭을 새로고침해도 이미 만들어진 최종본이 바로 보이게(2026-10-31) — 다른 방법(MCP/API 직접
  // 호출 등)으로 최종본이 생겼을 때 브라우저가 "방금 내가 생성 버튼을 눌러야만" 플레이어를 채우던 문제.
  const videoUrl = `${mp.toMediaUrl(finalPath)}?t=${Math.round(fs.statSync(finalPath).mtimeMs)}`
  if (!fs.existsSync(manifestPath)) return { stale: true, reason: 'no-manifest', code, videoUrl, detail: '최종본은 있는데 생성 기록(_finalize.json)이 없어 소스와 일치하는지 확인 불가 — 재생성 권장' }
  let manifest
  try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8')) } catch { return { stale: true, reason: 'bad-manifest', code, videoUrl } }
  const sources = manifest.sources || []
  if (!sources.length) return { stale: false, reason: 'no-fingerprint-recorded', code, videoUrl } // 구버전 매니페스트 — 판단 보류
  const mismatches = []
  // 현재 05_video 의 cut_NN.mp4 전부를 확인 — 매니페스트에 없던 새 컷, 지워진 컷, mtime/size가
  // 달라진 컷을 모두 잡는다.
  let currentFiles = []
  try { currentFiles = fs.readdirSync(vdir).filter((f) => /^cut_\d+\.mp4$/i.test(f)) } catch { /* noop */ }
  const bySrcNo = new Map(sources.map((s) => [s.no, s]))
  const seenNo = new Set()
  for (const f of currentFiles) {
    const no = Number((f.match(/^cut_(\d+)\.mp4$/i) || [])[1])
    seenNo.add(no)
    // 지금 최종본을 다시 만들면 쓰일 파일(파생본 포함)과 비교한다.
    const abs = mp.pickCutSource(vdir, no).path || path.join(vdir, f)
    let st; try { st = fs.statSync(abs) } catch { continue }
    const rec = bySrcNo.get(no)
    if (!rec) { mismatches.push(`컷 ${no}: 최종본 생성 이후 새로 추가됨`); continue }
    if (rec.file && rec.file !== path.basename(abs)) { mismatches.push(`컷 ${no}: 최종본 생성 이후 자막·말풍선본이 바뀜(${rec.file} → ${path.basename(abs)})`); continue }
    const mtimeChanged = rec.mtimeMs != null && Math.abs(Math.round(st.mtimeMs) - rec.mtimeMs) > 1000
    const sizeChanged = rec.size != null && rec.size !== st.size
    if (mtimeChanged || sizeChanged) mismatches.push(`컷 ${no}: 최종본 생성 이후 파일이 다시 만들어짐`)
  }
  for (const s of sources) {
    if (!seenNo.has(s.no)) mismatches.push(`컷 ${s.no}: 최종본엔 있지만 지금 05_video엔 없음(삭제/이동됨)`)
  }
  return {
    stale: mismatches.length > 0,
    reason: mismatches.length ? 'source-changed' : 'ok',
    code,
    videoUrl,
    detail: mismatches.join(' · '),
    generatedAt: manifest.generatedAt,
  }
}
