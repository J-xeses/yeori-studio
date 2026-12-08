// ── 여리 스튜디오 산출물 경로 단일 소스 ───────────────────────────────
// proxy.js / scripts/*.js 전체의 downloads 경로 조립을 여기 한 곳으로 모은다.
//
// 구조: downloads/
//   {BRAND}/{platform}/{series}/{code}/{01_script..07_output}/   콘텐츠
//   {BRAND}/characters/  {BRAND}/hw_stills/                       브랜드별
//   _shared/{sfx,bgm,hooks}/                                      공용
//   runtime/  state/  flow/chrome-profile-*  insta/               전역
//
// 클라이언트 src/lib/mediaPaths.js와 경로 규칙을 반드시 동기화할 것.

import fs from 'fs'
import path from 'path'
import { execFileSync } from 'node:child_process'

export const MEDIA_ROOT = 'C:\\yeori-studio'
export const DOWNLOADS = path.join(MEDIA_ROOT, 'downloads')

// ── 에피소드 번호 → 코드 매핑 (studio-state.json, mtime 캐시) ──────────
const STATE_PATH = path.join(MEDIA_ROOT, 'app', 'studio-state.json')
let _stateCache = { mtime: -1, map: {} }
function numberToCodeMap() {
  try {
    const st = fs.statSync(STATE_PATH)
    if (st.mtimeMs !== _stateCache.mtime) {
      const j = JSON.parse(fs.readFileSync(STATE_PATH, 'utf-8'))
      const map = {}
      for (const e of Object.values(j.episodes || {})) {
        const ep = e.episode || {}
        if (ep.number != null && ep.code) map[String(ep.number)] = ep.code
      }
      _stateCache = { mtime: st.mtimeMs, map }
    }
  } catch { /* 상태 파일 없거나 파싱 실패 — 이전 캐시 유지 */ }
  return _stateCache.map
}

// ── 코드 → 브랜드/플랫폼/시리즈 파싱 ──────────────────────────────────
// 기본 브랜드(서여리) — 코드가 안 맞거나 브랜드 불명일 때 _etc 폴백에 쓰임.
// 2026-12-08: 멀티브랜드 1차 확장(일본 레트로 채널 JR_ 코드 추가) — 기존 BRAND 상수는 그대로 두고
// (instaOps.js/youtubeOps.js가 여전히 seoyeori 계정 루트로 직접 참조하므로 건드리지 않음),
// parseCode()가 content 접두사로 브랜드를 같이 돌려주도록 확장. 세 번째 브랜드가 생기면
// CONTENT_BRAND/CONTENT_PLATFORM에 줄만 추가하면 됨.
export const BRAND = 'seoyeori'

// content 접두사 → 브랜드 폴더명. 모르는 접두사는 CODE_RE 자체가 안 맞아 null(→ _etc)이 됨.
const CONTENT_BRAND = { SF: 'seoyeori', LF: 'seoyeori', IG: 'seoyeori', TK: 'seoyeori', JR: 'japan_retro' }
// series(content_kind) 단위 브랜드 예외 — "IG" 접두사를 공유해도 시리즈에 따라 브랜드가 갈리는 경우.
// IG_M(마케팅 부계정, 2026-12-08 신설): CONTENT_BRAND만으로는 IG_R/IG_P 등과 똑같이 seoyeori가
// 되어버려 여기 먼저 확인한다. 세 번째 이런 예외가 생기면 이 맵에 줄만 추가하면 됨.
const SERIES_BRAND = { IG_M: 'sj-marketing' }

// 코드 형식: {SF|LF|IG|TK|JR}_{E|T|P|R|S|H}{2자리+ 숫자}[_{슬러그}]
//   SF_E01 → seoyeori/YU/SF_E/SF_E01     LF_T01 → seoyeori/YU/LF_T/LF_T01
//   IG_R02 → seoyeori/IG/IG_R/IG_R02
//   IG_H01 → seoyeori/IG/IG_H/IG_H01  (H=훅, 2026-10-21 신설 — 이미지/숏폼/연출기법 불문 "간지"
//     역할 콘텐츠. 대본·기획 없이 즉흥 제작될 수 있어서 01_script~07_output 7단계 구조를 안 따름 —
//     이 파서는 범용이라 별도 코드 수정 없이 이미 통과하지만, G-게이트/파이프라인 리더는 이 series를
//     스캔 대상으로 건드리지 않음(자동 스캔 안 하는 구조라 안전))
//   JR_P01 → japan_retro/JR/JR_P/JR_P01  (일본 레트로 채널, 2026-12-08 신설 — 플랫폼 구분 없이
//     JR 폴더 하나, 축1-A/축1-B 등 서브트랙 구분은 series(JR_P)·슬러그로 처리)
// 안 맞는 코드(ep3, TEST_OVERLAY, IG_RL_E02 …)나 브랜드 미등록 접두사는 전부 seoyeori/_etc/{code}/.
const PLATFORM = { SF: 'YU', LF: 'YU', IG: 'IG', TK: 'TK', JR: 'JR' }
const CODE_RE = /^([A-Z]{2,3})_([A-Z])(\d{2,})(?:_[A-Z0-9]+)?$/

export function parseCode(code) {
  const m = String(code ?? '').trim().toUpperCase().match(CODE_RE)
  if (!m) return null
  const content = m[1]
  const kind = m[2]
  const series = `${content}_${kind}`
  const brand = SERIES_BRAND[series] || CONTENT_BRAND[content]
  const platform = PLATFORM[content]
  if (!brand || !platform) return null   // 모르는 접두사 — _etc 폴백
  return { content, kind, platform, series, brand }
}

// epRef: 숫자(1) · "1" · "ep1" · 코드("LF_T01") → 실제 코드 문자열
export function resolveCode(epRef) {
  const s = String(epRef ?? '').trim()
  if (!s) return 'ep0'
  const m = s.match(/^(?:ep)?(\d+)$/i)
  if (m) return numberToCodeMap()[m[1]] || `ep${m[1]}`
  return s
}
export const epKey = resolveCode   // 하위호환 별칭

// 브랜드 콘텐츠 루트
export function brandDir(sub = '') { return path.join(DOWNLOADS, BRAND, sub) }

// 인스턴스 폴더 (downloads/{brand}/{platform}/{series}/{code}/  또는  seoyeori/_etc/{code}/)
// p.brand는 parseCode()가 content 접두사로 돌려준 값 — 브랜드 불명(파싱 실패)일 때만 기본 BRAND로 폴백.
export function instanceDir(epRef) {
  const code = resolveCode(epRef)
  const p = parseCode(code)
  return p ? path.join(DOWNLOADS, p.brand, p.platform, p.series, code)
           : path.join(DOWNLOADS, BRAND, '_etc', code)
}
export const episodeDir = instanceDir

// ── 인스턴스 안 번호 하위폴더 ────────────────────────────────────────
const SUBDIR = {
  script: '01_script', flow: '02_images', images: '02_images', audio: '03_audio',
  making: '04_making', video: '05_video',
  output: '06_publishing', publishing: '06_publishing', // 편집·CapCut·raw
  final: '07_output',                                   // 완성본·썸네일·업로드 패키지
}
function epSub(epRef, kind) {
  return path.join(instanceDir(epRef), SUBDIR[kind] || kind)
}

export function imagesDir(epRef)       { return epSub(epRef, 'flow') }
export const flowDir = imagesDir
export function audioDir(epRef)        { return epSub(epRef, 'audio') }
export function videoDir(epRef)        { return epSub(epRef, 'video') }
export function makingDir(epRef)       { return epSub(epRef, 'making') }
export function outputDir(epRef)       { return epSub(epRef, 'output') }    // 06_publishing
export function finalDir(epRef)        { return epSub(epRef, 'final') }     // 07_output
export function voiceInsertDir(epRef)  { return path.join(epSub(epRef, 'audio'), 'voice-insert') }
// 단계별 승인 확정본 모음 (구 deliverables/) — 06_publishing 아래로
export function deliverablesDir(epRef) { return path.join(epSub(epRef, 'output'), 'deliverables') }
export function scriptDir(epRef)       { return epSub(epRef, 'script') }

// 손글씨 스틸 캐시 — 브랜드별(캐릭터 이미지에서 파생)
export function hwStillsDir() { return path.join(DOWNLOADS, BRAND, 'hw_stills') }
// /api/run-video(DEPRECATED)가 쓰는 video-prompts.json
export function videoPromptsPath() { return path.join(DOWNLOADS, 'runtime', 'video-prompts.json') }

// ── 공용 라이브러리 (브랜드 무관) — downloads/_shared/ ────────────────
export function sfxDir(sub = '')   { return path.join(DOWNLOADS, '_shared', 'sfx', sub) }
// "sfx/.."(구 카탈로그) · "library/sfx/.."·"_shared/sfx/.."(현재/과거 구조값) · "whoosh/x.wav" 모두 처리
export function sfxFile(rel) {
  const r = String(rel).replace(/\\/g, '/')
  if (r.startsWith('_shared/sfx/')) return path.join(DOWNLOADS, r)
  return sfxDir(r.replace(/^(library\/)?sfx\//, ''))
}
// 대본 탭 효과음 선택은 "효과음:" 글에 파일 이름만 남긴다(예: "mixkit-…-677.wav — 유리 깨지는 충격").
// 그 이름으로 _shared/sfx 아래를 찾아 sfxDir 기준 상대경로를 돌려준다(없으면 null) — 2026-09-29
export function findSfxByName(name) {
  const base = path.basename(String(name || '').trim())
  if (!base) return null
  try {
    const hit = fs.readdirSync(sfxDir(), { recursive: true }).map(String).find((f) => path.basename(f) === base)
    return hit ? hit.replace(/\\/g, '/') : null
  } catch { return null }
}
export function sfxNameFromText(text) {
  return (String(text || '').match(/([\w.\-]+\.(?:wav|mp3))/i) || [])[1] || null
}
export function bgmDir(sub = '')   { return path.join(DOWNLOADS, '_shared', 'bgm', sub) }
export function bgmFile(rel) {
  const r = String(rel).replace(/\\/g, '/')
  if (r.startsWith('_shared/bgm/')) return path.join(DOWNLOADS, r)
  return bgmDir(r.replace(/^(library\/)?bgm\//, ''))
}
export function hooksDir(sub = '') { return path.join(DOWNLOADS, '_shared', 'hooks', sub) }

// ── BROLL/화면녹화 임시 소스 (ScreenRecorderPanel 저장 위치, 에피소드 무관) ──
// 대본 SRC 필드 관례 "sources/<파일>" 이 가리키는 실제 폴더.
export function sourcesDir(sub = '') { return path.join(DOWNLOADS, BRAND, 'YU', 'sources', sub) }

// ── 캐릭터 레퍼런스 — 브랜드별 (downloads/seoyeori/characters/) ────────
export function charactersDir(sub = '') { return path.join(DOWNLOADS, BRAND, 'characters', sub) }
export function charactersJsonPath()    { return path.join(DOWNLOADS, BRAND, 'characters', 'characters.json') }
// CA_BANK 아카데미 시도 로그 — characters/ 와 형제 폴더(확정 레지스트리와 분리). attempts.jsonl + <attemptId>/
export function caBankDir(sub = '')     { return path.join(DOWNLOADS, BRAND, 'ca_bank', sub) }

// ── 런타임 (Flow 실행·프롬프트) — downloads/runtime/ (전역, 브랜드 무관) ──
export function runtimeDir(sub = '') { return path.join(DOWNLOADS, 'runtime', sub) }
export function promptsJsonPath()   { return path.join(DOWNLOADS, 'runtime', 'prompts.json') }
// Chrome 프로필은 flow/에 유지 — 실행 중 잠겨있고 사용자 실행 단축키의 --user-data-dir와 묶임.
export function flowProfileDir(profile) { return path.join(DOWNLOADS, 'flow', `chrome-profile-${profile}`) }
export function flowDownloadDir()   { return path.join(DOWNLOADS, 'runtime', 'flow-downloads') }
// 구 flow 루트의 느슨한 레퍼런스 이미지 → 브랜드 characters/
export function flowLooseRefsDir()  { return charactersDir() }

// ── 앱 상태 (전역 JSON) — downloads/state/ ──────────────────────────
// gpoints, trend_episodes, trend_candidates, code-task-queue, credit-usage-today,
// codi_gen_handoff, pipeline_export, yeori_edit_meta, capcut_config, capcut_exe_path.txt
// ⚠️ 지금은 단일 브랜드라 전역. 멀티브랜드 시 브랜드별로 나눠야 함.
export function statePath(name)    { return path.join(DOWNLOADS, 'state', name) }
export function editMetaPath()     { return statePath('yeori_edit_meta.json') }
export function capcutConfigPath() { return statePath('capcut_config.json') }
export function capcutExePath()    { return statePath('capcut_exe_path.txt') }
// 체크업 탭 "타임라인 편집"(Tier3, 미리보기 전용) 클립 분할/트림 상태 — editMeta.json(cutNo 1:1,
// 실제 CapCut 배치용)과 완전히 분리. 에피소드별 여러 개를 오갈 수 있어 전역 단일 파일이 아니라
// epNum으로 키를 나눈 구조로 저장(2026-09-13).
export function checkupTimelinePath() { return statePath('yeori_checkup_timeline.json') }
// 퍼블리싱 탭 ④업로드 실제 게시 기록 — { [epNum]: { [platform]: { publishedAt, permalink, mediaId, caption } } }
// (2026-10-16, 에피소드 목록 사이드바에 "게시됨" 표시를 붙이기 위해 신설)
export function publishStatusPath() { return statePath('publish-status.json') }

// ── 절대경로 → /downloads/... URL ──────────────────────────────────
export function toMediaUrl(abs) {
  return '/downloads/' + path.relative(DOWNLOADS, abs).replace(/\\/g, '/')
}

// ── 컷의 "실제로 쓸 파일" 고르기 ─────────────────────────────────────
// 메이킹 탭에서 컷 위에 자막(_subtitle)·손글씨/말풍선(_overlay)을 얹으면 파생본이 생긴다.
// 최종본·조립·미리보기가 전부 같은 규칙으로 고르도록 여기 한 곳에 둔다(2026-10-07, 성준님 A안):
//   · 파생본은 원본 cut_NN.mp4 보다 나중에 만든 것만 유효(원본을 다시 만들면 옛 파생본은 무시)
//   · 유효한 파생본이 둘이면 더 나중에 만든 쪽(= 마지막으로 확인한 결과)
// 2026-12-04(Phase4 조사 중 실측 발견·성준님 확인 후 수정): STS(server/lib/sts.js runSts, 대사
// 목소리 → 캐릭터/진행자 음성 교체)가 만드는 cut_NN_final.mp4가 여기 빠져 있었다 — 그 결과 STS를
// 돌려도 이 함수를 거치는 모든 소비처(미리듣기·최종 조립 reelFinalize.js·메이킹 필름 조립
// assembleMakingFilm)가 원본 목소리 그대로 쓰고 있었다(G4 승인 화면만 별도로 _final을 직접 찾아
// "반영된 것처럼" 보였을 뿐). 'final'을 같은 "최신 파생본 우선" 규칙에 그대로 합류시킨다.
// 반환: { path, derived: 'subtitle' | 'overlay' | 'final' | null } — 원본도 없으면 path:null
export function pickCutSource(videoDirPath, no) {
  const p = String(no).padStart(2, '0')
  const base = path.join(videoDirPath, `cut_${p}.mp4`)
  const baseM = fs.existsSync(base) ? fs.statSync(base).mtimeMs : null
  let best = null
  for (const kind of ['subtitle', 'overlay', 'final']) {
    const f = path.join(videoDirPath, `cut_${p}_${kind}.mp4`)
    if (!fs.existsSync(f)) continue
    const m = fs.statSync(f).mtimeMs
    if (baseM != null && m < baseM) continue
    if (!best || m > best.m) best = { path: f, derived: kind, m }
  }
  if (best) return { path: best.path, derived: best.derived }
  return { path: baseM != null ? base : null, derived: null }
}

// ── cut 파일명 ─────────────────────────────────────────────────────
export function paddedCutNo(no) { return String(no).padStart(2, '0') }
export function cutFile(no, ext) { return `cut_${paddedCutNo(no)}.${ext}` }

// ── 인스타그램 콘텐츠(FD/RL/PT/ST + 인스타 번호 P01/RL03…) ──────────────
// 이제 별도 downloads/insta/ 체계가 아니라 seoyeori/IG/{series}/{code}/ 로 통합.
//   FD·PT(피드,1:1) → IG_P   ·   RL(릴스) → IG_R   ·   ST(스토리) → IG_S   (전부 9:16 except IG_P)
export const INSTA_SUBDIR = { FD: 'raw', PT: 'raw', ST: 'raw', RL: null }   // 하위호환(호출부 인자용), 새 경로에선 무의미
export const INSTA_RATIO  = { FD: '1:1', PT: '1:1', RL: '9:16', ST: '9:16' }
const INSTA_SERIES_KIND = { FD: 'P', PT: 'P', RL: 'R', ST: 'S' }

// content(FD/RL/PT/ST) + num(P01/RL03/ST01…) → 통합 코드 IG_P01 / IG_R03 …
export function instaCode(content, num) {
  const k = INSTA_SERIES_KIND[content] || 'P'
  const digits = (String(num).match(/\d+/) || ['1'])[0].padStart(2, '0')
  return `IG_${k}${digits}`
}

// 구 instaDir(content, num, kind) 시그니처 유지 — 새 위치로 리다이렉트.
//   kind: 'raw'/null → 02_images,  'txt' → 01_script,  'final' → 07_output
export function instaDir(content, num, kind) {
  const inst = instanceDir(instaCode(content, num))
  const sub = kind === 'txt' ? '01_script' : kind === 'final' ? '07_output' : '02_images'
  return path.join(inst, sub)
}
export function instaRatio(content) {
  return INSTA_RATIO[content] || null
}

// ── 미디어 실측 프로브(ffprobe) — run-cutter.js / proxy.js 공용 ────────────
// 실제 파일의 duration/width/height를 읽는다. 예전엔 CapCut 소재에 3시간짜리
// 고정 placeholder를 박아넣어 실제 길이/해상도와 무관한 값이 기록됐었음
// (2026-09-13 CapCut "미디어 분실" 진단 중 확인 — cutter가 존재 여부도 안 따지고
// 무조건 기록했었음). 이제 존재 확인 + 실측을 여기 한 곳에 모아 공유한다.
const FFPROBE = (process.env.FFMPEG_PATH || 'ffmpeg').replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1')
export function probeMedia(filePath, isVideo = true) {
  const fallback = { width: 2752, height: 1536, durationUs: 10800000000 }
  if (!fs.existsSync(filePath)) return { ...fallback, exists: false }
  try {
    const out = execFileSync(FFPROBE, [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height:format=duration',
      '-of', 'json', filePath,
    ], { encoding: 'utf-8', windowsHide: true })
    const info = JSON.parse(out)
    const stream = info.streams?.[0] || {}
    const durationSec = Number(info.format?.duration)
    return {
      exists: true,
      width: Number(stream.width) || fallback.width,
      height: Number(stream.height) || fallback.height,
      durationUs: isVideo && Number.isFinite(durationSec) ? Math.round(durationSec * 1000000) : fallback.durationUs,
    }
  } catch {
    return { ...fallback, exists: true }
  }
}
