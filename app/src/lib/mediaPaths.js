// 여리 스튜디오 산출물 URL 단일 소스 — 클라이언트용.
// server/lib/mediaPaths.js와 경로 규칙을 반드시 동기화할 것.
//
// 구조: /downloads/{brand}/{platform}/{series}/{code}/{NN_sub}/...
//   LF_T01 → seoyeori/YU/LF_T/LF_T01,  IG_R02 → seoyeori/IG/IG_R/IG_R02
//   JR_P01 → japan_retro/JR/JR_P/JR_P01,  IG_M01 → sj-marketing/IG/IG_M/IG_M01
//   패턴에 안 맞는 코드(TEST_OVERLAY 등) → seoyeori/_etc/{code}/{NN_sub}/
//
// 2026-12-08: 멀티브랜드 확장(JR/IG_M) 때 이 클라이언트 복사본이 서버와 함께 갱신되지 않아
// BRAND 고정 상수인 채로 남아 있던 걸 뒤늦게 발견 — JR_P01 등 instanceUrl()이 전부 seoyeori/_etc/
// 폴백으로 잘못 나가고 있었다. server/lib/mediaPaths.js의 CONTENT_BRAND/SERIES_BRAND와 동일하게 맞춤.

const YEORI_SERVER = 'http://localhost:3001'
const DEFAULT_BRAND = 'seoyeori'   // 파싱 실패(모르는 접두사) 시 폴백 — server/lib/mediaPaths.js의 BRAND와 동기화

export function paddedCutNo(no) { return String(no).padStart(2, '0') }
export function cutFile(no, ext) { return `cut_${paddedCutNo(no)}.${ext}` }

// ── 코드 → 플랫폼/시리즈 ──────────────────────────────────────
const PLATFORM = { SF: 'YU', LF: 'YU', IG: 'IG', TK: 'TK', JR: 'JR' }
const CONTENT_BRAND = { SF: 'seoyeori', LF: 'seoyeori', IG: 'seoyeori', TK: 'seoyeori', JR: 'japan_retro' }
// series(content_kind) 단위 브랜드 예외 — server/lib/mediaPaths.js SERIES_BRAND와 동일하게 유지할 것.
const SERIES_BRAND = { IG_M: 'sj-marketing' }
const CODE_RE = /^(SF|LF|IG|TK|JR)_([A-Z])(\d{2,})(?:_[A-Z0-9]+)?$/
export function parseCode(code) {
  const m = String(code ?? '').trim().toUpperCase().match(CODE_RE)
  if (!m) return null
  const content = m[1]
  const kind = m[2]
  const series = `${content}_${kind}`
  const brand = SERIES_BRAND[series] || CONTENT_BRAND[content]
  const platform = PLATFORM[content]
  if (!brand || !platform) return null
  return { content, kind, platform, series, brand }
}

// episode 객체(또는 {code,number}, 문자열 코드) → 코드 문자열
export function resolveCode(episode) {
  if (episode == null) return 'ep0'
  if (typeof episode === 'string') return episode
  if (typeof episode === 'number') return `ep${episode}`
  return episode.code || `ep${episode.number}`
}
export const epKey = resolveCode

const SUBDIR = {
  script: '01_script', flow: '02_images', images: '02_images', audio: '03_audio',
  making: '04_making', video: '05_video',
  output: '06_publishing', publishing: '06_publishing', final: '07_output',
}

// 인스턴스 폴더 URL (서버 정적 라우트 기준)
export function instanceUrl(episode) {
  const code = resolveCode(episode)
  const p = parseCode(code)
  return p
    ? `${YEORI_SERVER}/downloads/${p.brand}/${p.platform}/${p.series}/${code}`
    : `${YEORI_SERVER}/downloads/${DEFAULT_BRAND}/_etc/${code}`
}

// 에피소드별 산출물 디렉터리 URL
export function epMediaUrl(episode, kind) {
  return `${instanceUrl(episode)}/${SUBDIR[kind] || kind}`
}

export function cutMediaUrl(episode, kind, no, ext, suffix = '') {
  return `${epMediaUrl(episode, kind)}/cut_${paddedCutNo(no)}${suffix}.${ext}`
}

// 하위호환 별칭 (인자로 episode/code 아무거나)
export function flowUrl(ep, no, ext, suffix = '') { return cutMediaUrl(ep, 'images', no, ext, suffix) }
export function videoUrl(ep, no, ext = 'mp4') { return cutMediaUrl(ep, 'video', no, ext) }
export function audioUrl(ep, no, ext = 'mp3') { return cutMediaUrl(ep, 'audio', no, ext) }

// 인스타그램 콘텐츠(FD/RL/PT/ST + 인스타 번호) — seoyeori/IG/{series}/{code}/ 로 통합.
export const INSTA_SUBDIR = { FD: 'raw', PT: 'raw', ST: 'raw', RL: null }   // 하위호환(인자용)
export const INSTA_RATIO  = { FD: '1:1', PT: '1:1', RL: '9:16', ST: '9:16' }
const INSTA_SERIES_KIND = { FD: 'P', PT: 'P', RL: 'R', ST: 'S' }

export function instaCode(content, num) {
  const k = INSTA_SERIES_KIND[content] || 'P'
  const digits = (String(num).match(/\d+/) || ['1'])[0].padStart(2, '0')
  return `IG_${k}${digits}`
}
export function instaDir(content, num, kind) {
  const base = instanceUrl({ code: instaCode(content, num) })
  const sub = kind === 'txt' ? '01_script' : kind === 'final' ? '07_output' : '02_images'
  return `${base}/${sub}`
}
export function instaUrl(content, num, no, ext, suffix = '') {
  return `${instaDir(content, num)}/cut_${paddedCutNo(no)}${suffix}.${ext}`
}
