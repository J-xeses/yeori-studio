import express from 'express'
import cors from 'cors'
import { spawn, spawnSync, execSync, execFileSync } from 'child_process'
import { createWriteStream } from 'fs'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { randomUUID, createHash } from 'node:crypto'
import { isV3Format, parseCutsV3, parseV3GlobalHeader, pipelineCodeToInstaContent } from './lib/scriptParserV3.js'
import { finalizeReel, enrichCutsFromScript, checkFinalStale, autoCaptionTimings, hasVoiceNarration } from './lib/reelFinalize.js'
import { applyOverrides as applyReelOverrides, setOverride as setReelOverride, loadOverrides as loadReelOverrides } from './lib/reelOverrides.js'
import { renderTrackMatte, renderTrackMattePreview, listTrackMatteResults, loadTrackMatteConfig } from './lib/trackMatte.js'
import { buildSubtitleDrawtextFilter } from './lib/subtitleBurn.js'
import { listSignatures, saveSignature, deleteSignature, applySignatureAsSnippet } from './lib/signatureRefs.js'
import { listCameraMoves, saveCameraMove, deleteCameraMove, buildCameraMoveCut } from './lib/cameraMoves.js'
import { insertCut } from './lib/insertCut.js'
import { TRIGGER_ACTIONS, VFX_PRESETS, SCENE_B_FASHION_PRESETS, FREEZE_TECHNIQUE_PRESETS, buildRevealCut, buildFreezeBeatCut, buildFreezeKeyframeAngles, LK_SPACE_CODES, LK_SEASON_CODES, nextLookId } from './lib/changeEffects.js'
import { listCustomTriggers, listCustomVfx, addCustomTrigger, addCustomVfx, deleteCustomTrigger, listCustomFreezeEvents, addCustomFreezeEvent, deleteCustomFreezeEvent, listCustomFreezeLocations, addCustomFreezeLocation, deleteCustomFreezeLocation } from './lib/customChangePresets.js'
import { listRefImages, listAllRefs, addRefImage, deleteRefImage, updateRefCaption, moveRefImage } from './lib/directionRefs.js'
import { listEntries as listArchiveEntries, saveEntry as saveArchiveEntry, deleteEntry as deleteArchiveEntry } from './lib/storyArchive.js'
import { resolveEpisodeCode } from './lib/episodeCode.js'
import { cleanForTTS, splitSpeakerSegments, dialogueToSubtitle, applyReadings } from './lib/ttsText.js'
import * as mp from './lib/mediaPaths.js'
import { instaDir, instaCode, INSTA_SUBDIR, scriptDir, deliverablesDir } from './lib/mediaPaths.js'
import { loadOps, saveOps, listProfilePhotos } from './lib/instaOps.js'
import { loadOps as loadYtOps, saveOps as saveYtOps, listProfilePhotos as listYtProfilePhotos, listBannerPhotos as listYtBannerPhotos, scanReadySignals as scanYtReadySignals } from './lib/youtubeOps.js'
import { getUsedCount, recordUsage } from './lib/creditUsage.js'
import { appendAttempt as appendAcademyAttempt, promoteAttempt as promoteAcademyAttempt, summarize as summarizeAcademy, readAttempts as readAcademyAttempts } from './lib/academyLog.js'
import { recordPaidUsage, summarizeMonth, checkBudget, setUsdKrw } from './lib/paidUsage.js'
import { generateVeoVideo, VEO_MODELS, VEO_DEFAULT_TIER, VEO_ALLOWED_DURATIONS } from './lib/veoApi.js'
import { generateHTML, getRecommendation, getTemplateList, TEMPLATES } from './lib/graphicTemplates.js'
import { parseGtpl, isGtplValid, fieldsFromCut, buildGraphicPrompt, validateGraphicHtml, buildImageSequenceHtml } from './lib/graphicGen.js'
import { syncLatestStatusToNotion } from './lib/statusMirror.js'
import { postLeaderLog } from './lib/leaderLog.js'
import { recentStatusEntries, statusFileMtime } from './lib/statusFeed.js'
import { syncEpisodeState, setHold } from './lib/leaderState.js'
import { getLeaderStatus, getLeaderContext } from './lib/leaderRead.js'
import { cutDims } from '../src/lib/videoPolicy.js'
import { ensureDialogueInVP, buildSegClipPrompt, splitCaptionString, isCpEmpty, splitDialogueBySeg, SEG_UNITS } from '../src/lib/vpDialogue.js'
import { buildClipPrompt } from './lib/clipPrompt.js'
import { runSts, resolveVoice } from './lib/sts.js'
import { generateThumbnailHooks } from './lib/thumbnailAi.js'
import { generateActionCopy } from './lib/ytActionCopy.js'
import { buildChapterSuggestion } from './lib/ytChapters.js'
import { cutRegister, REGISTERS } from './lib/voiceRegister.js'
import { checkClip, loadQa, saveQa } from './lib/voiceQa.js'
import { getWaveformPeaks } from './lib/waveform.js'
import { getFilmstripFrames } from './lib/filmstrip.js'
import { mountPipelineLayout, mountPipelineTemplates } from './lib/pipelineLayout.js'
import { mountPipelineDraftNodes } from './lib/pipelineDraftNodes.js'

// TTS 탭 "캐릭터 목소리 미세조정"(state.ttsSettings.speakerSettings)에서 이 캐릭터의 안정성·
// 유사도 튜닝을 찾는다 — resolveVoice()의 speakerVoices 느슨 매칭(별칭 포함)과 같은 방식.
// 못 찾으면 null(호출부가 STS 고정 기본값으로 폴백). 2026-09-12 — STS가 이 설정을 아예
// 안 읽던 문제 수정.
function resolveSpeakerSetting(speakerSettings, ...names) {
  for (const n of names) if (n && speakerSettings[n]) return speakerSettings[n]
  for (const n of names) {
    if (!n) continue
    const loose = Object.keys(speakerSettings).find((k) => k.includes(n) || n.includes(k))
    if (loose) return speakerSettings[loose]
  }
  return null
}
import * as screenRecorder from '../scripts/screen-recorder.js'
import puppeteer from 'puppeteer-core'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const CODE_ROOT = 'C:\\yeori-studio\\app'
const MEDIA_ROOT = 'C:\\yeori-studio'
const ROOT = CODE_ROOT  // 하위 호환 유지

// ── 종료/에러 로그 (콘솔 창이 그냥 닫혀버리면 사후 확인할 방법이 없어서 추가) ──
const LOG_PATH = path.join(MEDIA_ROOT, 'logs', 'proxy.log')
function logToFile(line) {
  try {
    fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true })
    fs.appendFileSync(LOG_PATH, `[${new Date().toISOString()}] ${line}\n`, 'utf-8')
  } catch { /* 로그 기록 실패는 무시 -- 로그 때문에 서버가 죽으면 안 됨 */ }
}

if (!fs.existsSync(path.join(CODE_ROOT, 'package.json'))) {
  const msg = `[ERROR] CODE_ROOT 경로를 찾을 수 없습니다: ${CODE_ROOT}`
  console.error(msg)
  logToFile(`FATAL ${msg}`)
  process.exit(1)
}
console.log(`[CODE_ROOT] ${CODE_ROOT}`)
logToFile('--- proxy 시작 ---')

// ── .env.local 로드 (CODE_ROOT 기준) ──────────────────────────
;(() => {
  const envPath = path.join(CODE_ROOT, '.env.local')
  if (!fs.existsSync(envPath)) return
  fs.readFileSync(envPath, 'utf-8').split('\n').forEach(line => {
    const m = line.match(/^([^=\s#][^=]*)=(.*)$/)
    if (m) { const k = m[1].trim(); if (!process.env[k]) process.env[k] = m[2].trim() }
  })
})()
const ANTHROPIC_API_KEY = process.env.VITE_ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY || ''
const MCP_BRIDGE_SECRET = process.env.MCP_BRIDGE_SECRET || ''
const PEXELS_API_KEY = process.env.PEXELS_API_KEY || ''

const app = express()
const PORT = 3001

// Node.js 18+에서 unhandledRejection이 프로세스를 종료하지 않도록 처리
process.on('unhandledRejection', (reason) => {
  console.error('[proxy] unhandledRejection:', reason)
  logToFile(`unhandledRejection: ${reason?.stack || reason}`)
})
process.on('uncaughtException', (err) => {
  console.error('[proxy] uncaughtException:', err.message)
  logToFile(`uncaughtException: ${err?.stack || err?.message || err}`)
})
// 정상 종료 외의 경로(외부에서 taskkill, 콘솔 창 닫힘 등)로 프로세스가 사라지는 경우를
// 구분하기 위해 signal/exit도 기록한다 -- 콘솔 창이 흔적 없이 닫혀버리는 문제 진단용.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(sig, () => {
    logToFile(`신호 수신: ${sig} -- 종료`)
    process.exit(0)
  })
}
process.on('exit', (code) => {
  logToFile(`--- proxy 종료 (code ${code}) ---`)
})

app.use(cors({ origin: ['http://localhost:5173', 'http://127.0.0.1:5173', 'http://localhost:3000', 'http://127.0.0.1:3000', 'null'], exposedHeaders: ['X-State-Mtime'] }))
app.use(express.json({ limit: '10mb' }))
app.use('/downloads', express.static(mp.DOWNLOADS))
// 최종본 손글씨 자막 글꼴(Gaegu 등) — 영상 탭 미리보기가 최종본과 같은 글꼴로 그리도록(2026-09-25)
app.use('/assets/fonts', express.static(path.join(ROOT, 'assets', 'fonts')))

// ── 인스타 운영실 (/insta-ops) — 계정 세팅·운영 보드·성과 분석 한 페이지 ─────────────
// 데이터: downloads/seoyeori/IG/_account/ops.json (server/lib/instaOps.js, rev 확인 저장)
app.get('/insta-ops', (_req, res) => res.sendFile(path.join(__dirname, 'pages', 'insta-ops.html')))
app.get('/collect-panel.js', (_req, res) => res.sendFile(path.join(__dirname, 'pages', 'collect-panel.js')))   // 운영실 공통 📥 수집함 패널(2026-11-06)
app.get('/collect-guide', (_req, res) => res.sendFile(path.join(__dirname, 'pages', 'collect-guide.html')))   // 수집함·레퍼런스 보드 사용 가이드(2026-11-08)
app.get('/api/insta-ops', (_req, res) => res.json({ ops: loadOps(), photos: listProfilePhotos() }))
app.put('/api/insta-ops', (req, res) => {
  try { const out = saveOps(req.body); res.json({ ok: true, rev: out.rev, savedAt: out.savedAt }) }
  catch (e) { res.status(e.statusCode || 500).json({ ok: false, error: e.message, rev: e.current?.rev }) }
})

// ── 유튜브 운영실 (/youtube-ops) — 계정·크리에이터 설정 · 목표(YPP 게이트) · 성과 · 콘텐츠 전략 ──
// 데이터: downloads/seoyeori/YU/_account/ops.json (server/lib/youtubeOps.js, rev 확인 저장)
app.get('/youtube-ops', (_req, res) => res.sendFile(path.join(__dirname, 'pages', 'youtube-ops.html')))

// ── 모바일 상황실 (/mobile) — 외출 중 상황 정리·판단(보류·G4 1클릭 승인)·공유(메모) 전용 화면 ──
// 2026-10-11, 성준님 8시간 외출 경험 계기. 로컬은 PIN 없이, 원격은 Vercel api/mobile/[[...path]].js
// 가 MOBILE_ACCESS_CODE 로 게이트한 뒤 Cloudflare 터널 경유로 이 라우트들에 그대로 중계.
app.get('/mobile', (_req, res) => res.sendFile(path.join(__dirname, 'pages', 'mobile.html')))

// ── 코디젠 (/codigen) — code_generator_v1.html을 http로도 열 수 있게(2026-12-04, Claude in Chrome은
// file://를 자동화할 수 없어서 추가). 기존 file:// 더블클릭 방식은 그대로 유지되며, 이 경로로 열면
// localStorage 임시상태(오리진 다름)는 file://와 공유되지 않음 — 서버 저장 데이터는 영향 없음.
app.get('/codigen', (_req, res) => res.sendFile(path.join(ROOT, 'code_generator_v1.html')))
// "개발" 탭 — STATUS.md 최근 항목만 읽기전용으로 (2026-10-11)
app.get('/mobile/dev-status', (_req, res) => {
  try { res.json({ ok: true, entries: recentStatusEntries(12), lastModified: statusFileMtime() }) }
  catch (err) { res.status(500).json({ ok: false, error: err.message }) }
})
app.get('/api/youtube-ops', (_req, res) => { const ops = loadYtOps(); res.json({ ops, photos: listYtProfilePhotos(), banners: listYtBannerPhotos(), ready: scanYtReadySignals(ops) }) })
// 유튜브 시청자 대응(2026-12-04) — 댓글 API 연동 전까지 수동 입력 → 답장 초안 생성
app.post('/api/yt-viewer-queue', async (req, res) => {
  try { const { addManualComment } = await import('./lib/ytViewerQueue.js'); res.json(await addManualComment(req.body || {})) }
  catch (err) { res.status(err.statusCode || 500).json({ error: err.message }) }
})
app.post('/api/yt-viewer-queue/:id/:action', async (req, res) => {
  if (!['approve', 'reject'].includes(req.params.action)) return res.status(400).json({ error: 'approve|reject' })
  try { const { decideManual } = await import('./lib/ytViewerQueue.js'); res.json(await decideManual(req.params.id, req.params.action, req.body?.text)) }
  catch (err) { res.status(err.statusCode || 500).json({ error: err.message }) }
})
// 유튜브 댓글 자동 감지(API 키 기반 읽기 전용) — 수동 POST /api/yt-comments/run + 기동 4분 뒤·6시간마다
app.post('/api/yt-comments/run', async (_req, res) => {
  try { const { pullYtComments } = await import('./lib/ytComments.js'); res.json(await pullYtComments()) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
{
  const runYtC = async () => { try { const { pullYtComments } = await import('./lib/ytComments.js'); console.log('[yt-comments]', JSON.stringify(await pullYtComments())) } catch (e) { console.warn('[yt-comments] 실패:', e.message) } }
  setTimeout(runYtC, 4 * 60 * 1000); setInterval(runYtC, 6 * 3600 * 1000)
}
app.put('/api/youtube-ops', (req, res) => {
  try { const out = saveYtOps(req.body); res.json({ ok: true, rev: out.rev, savedAt: out.savedAt }) }
  catch (e) { res.status(e.statusCode || 500).json({ ok: false, error: e.message, rev: e.current?.rev }) }
})

// ── 헬스 체크 ──────────────────────────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() })
})

// ── GET /api/pipeline-health?code=SF_E02 — 모니터 탭 "회로도" 노드별 실파일 판정(읽기 전용, 2026-11-11) ──
// 승인 플래그가 아니라 파일을 ffprobe 로 열어본 결과로 { nodes: { compose: { state:'ok'|'warn'|'fail'|null, evidence } … } }
// 를 돌려준다. code 생략 시 활성 에피소드. 판정 로직·배경: server/lib/pipelineHealth.js (자가 점검 H1).
app.get('/api/pipeline-health', async (req, res) => {
  try {
    const { pipelineHealthFor } = await import('./lib/pipelineHealth.js')
    const r = await pipelineHealthFor(String(req.query.code || '').trim() || undefined)
    if (!r) return res.status(404).json({ ok: false, error: '에피소드를 찾을 수 없습니다' })
    res.json({ ok: true, ...r })
  } catch (e) { res.status(500).json({ ok: false, error: e.message }) }
})

// ── GET/PUT /api/pipeline-layout — 모니터 탭 워크벤치 캔버스의 노드 배치(드래그 좌표) 저장 (2026-11-11) ──
// downloads/state/pipeline-layout.json 에 { positions: { nodeId: { x, y } }, savedAt }. PUT 본문 { positions } 통째 교체.
// 검증·저장 로직: server/lib/pipelineLayout.js
mountPipelineLayout(app)
// 콘텐츠 유형별 템플릿(2026-12-03, 2차 작업) — 전역 배치와 별개 파일들, 같은 검증·저장 로직 재사용.
mountPipelineTemplates(app)
// ── GET/POST/DELETE /api/pipeline-draft-nodes — 워크벤치 "노드 신설"(구상 노드) 목록 (2026-11-19) ──
// downloads/state/pipeline-draft-nodes.json 에 { drafts: [{id,label,concept,createdAt}], savedAt }.
// 좌표는 pipeline-layout.json 이 그대로 같이 저장(이 파일은 내용만). 검증·저장 로직: server/lib/pipelineDraftNodes.js
mountPipelineDraftNodes(app)

// ── 파이프라인 리더 실행 여부 확인 (2026-09-17) ──────────────────────
// "Yeori Pipeline Leader" 창이 떠 있는 채로 컷 영상을 지우면 자동으로 다시 채워 넣는다는 걸
// 모르고 있다가 겪은 사고([[project_agent_leader_backbone]] 참고) — 파일 정리 전에 빠르게
// 확인할 수 있게 pipeline-leader.js 자신의 중복실행 락파일(downloads/state/.pipeline-leader-
// {episodeId}.lock, PID 내용)을 그대로 읽어서 판단한다(스크립트 자체 로직과 동일 기준:
// PID 살아있음 + mtime 5분 이내 = 실행 중).
app.get('/api/pipeline-leader-status', (_req, res) => {
  const stateDir = path.join(__dirname, '..', 'downloads', 'state')
  let files = []
  try { files = fs.readdirSync(stateDir).filter(f => /^\.pipeline-leader-.*\.lock$/.test(f)) } catch { /* no state dir yet */ }
  const now = Date.now()
  const leaders = files.map(f => {
    const full = path.join(stateDir, f)
    const episodeId = f.replace(/^\.pipeline-leader-/, '').replace(/\.lock$/, '')
    let pid = null, alive = false, fresh = false
    try {
      pid = parseInt(fs.readFileSync(full, 'utf-8').trim(), 10) || null
      fresh = (now - fs.statSync(full).mtimeMs) < 5 * 60 * 1000
      if (pid) { try { process.kill(pid, 0); alive = true } catch { alive = false } }
    } catch { /* unreadable lock -- treat as not running */ }
    return { episodeId, pid, running: alive && fresh }
  })
  res.json({ running: leaders.some(l => l.running), leaders })
})

// ── Claude API 프록시 ───────────────────────────────────────
// Express 5: 와일드카드는 *path 형태로 명명해야 함
app.post('/api/claude/*path', async (req, res) => {
  const apiKey = req.headers['x-api-key']
  if (!apiKey) {
    return res.status(401).json({
      error: { message: '상단 API 바에서 Claude 키를 입력하세요.' },
    })
  }

  // req.params.path = 'v1/messages' 등 나머지 경로
  const upstreamPath = Array.isArray(req.params.path)
    ? req.params.path.join('/')
    : req.params.path
  const targetUrl = `https://api.anthropic.com/${upstreamPath}`

  try {
    const upstream = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'anthropic-version': req.headers['anthropic-version'] ?? '2023-06-01',
        'content-type': 'application/json',
      },
      body: JSON.stringify(req.body),
    })
    const data = await upstream.json()
    res.status(upstream.status).json(data)
  } catch (err) {
    console.error('[proxy] Claude 오류:', err.message)
    res.status(502).json({ error: { message: `프록시 오류: ${err.message}` } })
  }
})

// ── ElevenLabs 유저 정보 (키 유효성 검사 + 잔여 글자 수) ──
app.get('/api/elevenlabs/user', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  const H = { 'xi-api-key': apiKey }
  try {
    // 1) /v1/user — "사용자" 권한 필요. 되면 그대로.
    const u = await fetch('https://api.elevenlabs.io/v1/user', { headers: H })
    if (u.ok) return res.json(await u.json())
    // 2) 폴백: /v1/user/subscription — "구독" 권한. 클라가 기대하는 { subscription } 형태로 래핑.
    const s = await fetch('https://api.elevenlabs.io/v1/user/subscription', { headers: H })
    if (s.ok) return res.json({ subscription: await s.json(), _via: 'subscription' })
    // 3) 폴백: /v1/voices — "음성" 읽기 권한. 키는 유효하나 잔여량은 못 봄.
    const v = await fetch('https://api.elevenlabs.io/v1/voices', { headers: H })
    if (v.ok) return res.json({
      subscription: { character_limit: 0, character_count: 0 }, _via: 'voices',
      _note: '키는 유효하지만 "사용자/구독" 권한이 없어 잔여 글자수를 표시할 수 없습니다',
    })
    const body = await u.json().catch(() => ({}))
    console.error('[proxy] ElevenLabs 연동 실패 (user/subscription/voices 모두):', u.status, JSON.stringify(body))
    return res.status(u.status).json(body)
  } catch (err) {
    console.error('[proxy] ElevenLabs fetch 실패:', err.message)
    res.status(502).json({ error: err.message })
  }
})

// ── ElevenLabs TTS ──────────────────────────────────────────
app.post('/api/elevenlabs/text-to-speech/:voiceId', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  try {
    const upstream = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${req.params.voiceId}`,
      {
        method: 'POST',
        headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(req.body),
      }
    )
    if (!upstream.ok) {
      return res.status(upstream.status).json(await upstream.json())
    }
    res.set('content-type', 'audio/mpeg')
    res.send(Buffer.from(await upstream.arrayBuffer()))
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

// ── ElevenLabs 부가기능 5종 (2026-09-16) — Instant Voice Cloning · Sound Effects ·
// Voice Isolator · Speech-to-Text. 기존 TTS 릴레이(/api/elevenlabs/text-to-speech)와 동일한
// "클라는 EL을 직접 안 부르고 항상 이 프록시를 거친다" 원칙 유지. 클라→서버는 raw 오디오
// 바이트(기존 /api/stage-cut-clip 패턴, 새 멀티파트 파서 의존성 없이), 서버→EL만 실제
// multipart/form-data로 포장해서 보낸다(Node 내장 FormData/Blob, undici 전역 fetch 사용).
async function readRawBody(req) {
  const chunks = []
  for await (const c of req) chunks.push(c)
  return Buffer.concat(chunks)
}

// Voice Isolator/STT/Voice Cloning 공용 — 파일 하나 + 부가 필드를 멀티파트로 감싸 EL에 전달.
async function forwardMultipartToElevenLabs(apiKey, path, fields, fileFieldName, fileBuffer, fileName, fileMime) {
  const form = new FormData()
  for (const [k, v] of Object.entries(fields)) if (v != null) form.append(k, String(v))
  form.append(fileFieldName, new Blob([fileBuffer], { type: fileMime || 'audio/mpeg' }), fileName)
  return fetch(`https://api.elevenlabs.io${path}`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey },
    body: form,
  })
}

// 1) Instant Voice Cloning — 오디오 샘플로 새 목소리 생성, voice_id 반환.
app.post('/api/elevenlabs/voices/add', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  const name = String(req.query.name || '').trim()
  if (!name) return res.status(400).json({ error: 'name 필요' })
  try {
    const buf = await readRawBody(req)
    if (!buf.length) return res.status(400).json({ error: '빈 오디오 파일' })
    const upstream = await forwardMultipartToElevenLabs(
      apiKey, '/v1/voices/add', { name }, 'files', buf, 'sample.mp3', req.headers['content-type'] || 'audio/mpeg'
    )
    const data = await upstream.json().catch(() => ({}))
    if (!upstream.ok) return res.status(upstream.status).json(data)
    res.json(data) // { voice_id, requires_verification }
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

// 2) Sound Effects 생성 — 텍스트 설명 → 오디오. JSON 릴레이(기존 TTS 엔드포인트와 동일 모양).
app.post('/api/elevenlabs/sound-effects', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  const { text, duration_seconds, loop, prompt_influence } = req.body || {}
  if (!text?.trim()) return res.status(400).json({ error: 'text 필요' })
  try {
    const upstream = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
      method: 'POST',
      headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        text,
        ...(duration_seconds ? { duration_seconds: Number(duration_seconds) } : {}),
        ...(loop != null ? { loop: !!loop } : {}),
        ...(prompt_influence != null ? { prompt_influence: Number(prompt_influence) } : {}),
      }),
    })
    if (!upstream.ok) return res.status(upstream.status).json(await upstream.json().catch(() => ({})))
    res.set('content-type', 'audio/mpeg')
    res.send(Buffer.from(await upstream.arrayBuffer()))
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

// 미리듣기 후 "저장" — 생성된 SFX를 라이브러리(_shared/sfx/_generated/)에 등록.
// BGM index.json(다운로드/리믹스 라이브러리)과 동일한 패턴 — mood 대신 태그 문자열만 저장.
app.post('/api/save-generated-sfx', async (req, res) => {
  const { filename } = req.query
  try {
    const buf = await readRawBody(req)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })
    const dir = mp.sfxDir('_generated')
    fs.mkdirSync(dir, { recursive: true })
    const safeName = path.basename(sanitizePathSegment(filename) || `sfx_${Date.now()}`)
    const outName = /\.mp3$/i.test(safeName) ? safeName : `${safeName}.mp3`
    const destPath = path.join(dir, outName)
    fs.writeFileSync(destPath, buf)
    const idxPath = path.join(dir, 'index.json')
    let idx = []
    try { idx = JSON.parse(fs.readFileSync(idxPath, 'utf-8')) } catch { /* noop */ }
    idx.unshift({ id: outName.replace(/\.mp3$/i, ''), file: `_shared/sfx/_generated/${outName}`, createdAt: new Date().toISOString() })
    fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2))
    res.json({ success: true, file: outName, url: mp.toMediaUrl(destPath) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 3) Voice Isolator — 업로드된 오디오에서 잡음/배경음 제거.
app.post('/api/elevenlabs/audio-isolation', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  try {
    const buf = await readRawBody(req)
    if (!buf.length) return res.status(400).json({ error: '빈 오디오 파일' })
    const upstream = await forwardMultipartToElevenLabs(
      apiKey, '/v1/audio-isolation', {}, 'audio', buf, 'input.mp3', req.headers['content-type'] || 'audio/mpeg'
    )
    if (!upstream.ok) return res.status(upstream.status).json(await upstream.json().catch(() => ({})))
    res.set('content-type', 'audio/mpeg')
    res.send(Buffer.from(await upstream.arrayBuffer()))
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

// 4) Speech-to-Text — 업로드된 오디오 → 텍스트(+ 단어별 타임스탬프).
app.post('/api/elevenlabs/speech-to-text', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  try {
    const buf = await readRawBody(req)
    if (!buf.length) return res.status(400).json({ error: '빈 오디오 파일' })
    const upstream = await forwardMultipartToElevenLabs(
      apiKey, '/v1/speech-to-text', { model_id: 'scribe_v2' }, 'file', buf, 'input.mp3', req.headers['content-type'] || 'audio/mpeg'
    )
    const data = await upstream.json().catch(() => ({}))
    if (!upstream.ok) return res.status(upstream.status).json(data)
    res.json(data) // { text, words[], language_code, ... }
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

// ── POST /api/free-tts — 무료 TTS (Microsoft Edge read-aloud, 크레딧 0) ──
// 평범한 조연/엑스트라 대사 대량 생성용. ElevenLabs 와 동일하게 audio/mpeg 를 돌려주므로
// 클라이언트(TTSTab)는 결과 blob 을 기존과 똑같이 합치기/저장에 쓴다.
// 한국어 보이스: ko-KR-SunHiNeural(여) / ko-KR-InJoonNeural(남) / ko-KR-HyunsuMultilingualNeural(남)
async function synthEdgeTTS(text, voiceId, rate) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = await import('msedge-tts')
  const tts = new MsEdgeTTS()
  await tts.setMetadata(voiceId, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3)
  const opts = {}
  const r = Number(rate)
  if (Number.isFinite(r) && r !== 0) opts.rate = `${r > 0 ? '+' : ''}${Math.round(r)}%`
  const { audioStream } = tts.toStream(String(text), opts)
  const chunks = []
  for await (const c of audioStream) chunks.push(c)
  const buf = Buffer.concat(chunks)
  if (!buf.length) throw new Error('빈 오디오')
  return buf
}

app.post('/api/free-tts', async (req, res) => {
  const { text, voiceId = 'ko-KR-SunHiNeural', rate } = req.body || {}
  if (!text || !String(text).trim()) return res.status(400).json({ error: 'text 필요' })
  // msedge-tts 는 WebSocket 이 조기 종료되는 일이 잦아(~30~50%) 재시도로 흡수한다.
  let lastErr
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const buf = await synthEdgeTTS(text, voiceId, rate)
      res.set('content-type', 'audio/mpeg')
      return res.send(buf)
    } catch (err) {
      lastErr = err
      await new Promise(r => setTimeout(r, 400 * attempt))
    }
  }
  res.status(502).json({ error: `무료 TTS 실패 (4회 시도): ${lastErr?.message || lastErr}` })
})

// ── FFmpeg 실행 헬퍼 ──────────────────────────────────────────────
function runFFmpegCmd(args, logPath) {
  return new Promise(resolve => {
    const proc = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true })
    const logStream = logPath ? createWriteStream(logPath) : null
    proc.stderr.on('data', d => logStream?.write(d))
    proc.on('close', code => { logStream?.end(); resolve(code) })
    proc.on('error', () => { logStream?.end(); resolve(1) })
  })
}

// ── 영상+음성(+효과음) 합성 args 빌더 ─────────────────────────────
// /api/ffmpeg(일괄)와 /api/run-ffmpeg(단일) 둘 다 이 함수 하나를 공유한다.
// audioFile(내레이션)과 sfxFile(효과음 카탈로그에서 고른 실제 음원)은 각각
// 있을 수도 없을 수도 있음 — 하나만 있으면 그대로 쓰고, 둘 다 있으면
// amix로 섞고, 둘 다 없으면 무음(-an) 처리. resolvePath는 상대경로를
// 절대경로로 바꾸는 함수(호출부마다 기준 디렉터리가 다름)를 받는다.
function buildAudioMergeArgs({
  videoFile, outFile, dur, audioFile, audioStart, audioEnd, sfxFile, sfxStart, resolvePath,
  bgHasAudio, bgVolume, narrationVolume, sfxVolume, subtitleFilter,
}) {
  const hasVoice = !!audioFile
  const hasSfx = !!sfxFile
  // subtitleFilter가 있으면 비디오 스트림에 drawtext를 그려야 해서 -c:v copy(스트림 복사)를
  // 못 쓴다 — 자막 번인이 요청된 경우에만 재인코딩으로 전환(2026-11-03). 없으면 기존과
  // 완전히 동일(모든 기존 호출부 동작 불변).
  if (!hasVoice && !hasSfx) {
    if (subtitleFilter) {
      return [
        '-i', videoFile,
        '-filter_complex', `[0:v]${subtitleFilter}[vout]`,
        '-map', '[vout]', '-map', '0:a?',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-t', String(dur), outFile, '-y',
      ]
    }
    // 2026-11-07 수정(성준님 제보 — SF_E01 컷2,5,6,7,8 "음성 미적용"): 이 분기는 원래
    // "나레이션도 효과음도 없는 컷"(예: 자체 오디오가 없는 화면녹화)을 위한 것이라 -an으로
    // 무음 처리했는데, 대사 컷을 _nr.mp3만 인정하도록 막은 수정(hasDialogue 가드, 같은 날
    // 8차) 때문에 대사 컷은 nr.mp3가 없으면 hasVoice=false가 되어 이 분기를 타게 됐다 —
    // 영상 자체에 이미 들어있는 대사 음성(bgHasAudio)까지 같이 지워버려 완전 무음이 됐다.
    // bgHasAudio가 있으면 그 오디오를 그대로 살려야 한다(스트림 복사, 재인코딩 불필요).
    if (bgHasAudio) {
      return ['-i', videoFile, '-c:v', 'copy', '-c:a', 'copy', outFile, '-y']
    }
    return ['-i', videoFile, '-c:v', 'copy', '-an', outFile, '-y']
  }

  // 예전엔 원본 영상(배경음악 등)의 오디오를 아예 안 태우고 나레이션/효과음으로 완전히
  // 대체해버렸음(2026-09-18, 사용자 실측: "컷20 음악이 아예 안 들리고 나레이션만 크게
  // 입혀졌다") — 화면녹화 컷은 영상 자체에 배경음악이 깔려있는데 그게 통째로 사라졌었다.
  // 이제 배경음(있으면)도 같이 믹스하고, 세 트랙(배경/나레이션/효과음) 각각 볼륨을 따로 받는다.
  const inputs = ['-i', videoFile]
  const chains = []
  const labels = []
  let idx = 1

  if (bgHasAudio) {
    const bgVol = (typeof bgVolume === 'number' && bgVolume >= 0) ? bgVolume : 0.35
    chains.push(`[0:a]volume=${bgVol}[abg]`)
    labels.push('[abg]')
  }
  if (hasVoice) {
    inputs.push('-i', resolvePath(audioFile))
    const delay = parseFloat(audioStart) || 0
    const end = parseFloat(audioEnd) || dur
    const trimDur = Math.max(0.01, end - delay)
    const delayMs = Math.round(delay * 1000)
    const vol = (typeof narrationVolume === 'number' && narrationVolume >= 0) ? narrationVolume : 1.0
    chains.push(`[${idx}:a]atrim=duration=${trimDur},adelay=${delayMs}|${delayMs},apad=whole_dur=${dur},volume=${vol}[a${idx}]`)
    labels.push(`[a${idx}]`)
    idx++
  }
  if (hasSfx) {
    inputs.push('-i', resolvePath(sfxFile))
    const delayMs = Math.round((parseFloat(sfxStart) || 0) * 1000)
    const vol = (typeof sfxVolume === 'number' && sfxVolume >= 0) ? sfxVolume : 1.0
    chains.push(`[${idx}:a]adelay=${delayMs}|${delayMs},apad=whole_dur=${dur},volume=${vol}[a${idx}]`)
    labels.push(`[a${idx}]`)
    idx++
  }

  // normalize=0 — PIP 합성(renderPipComposite)과 동일 근거: amix 기본 자동감쇠(1/트랙수)를
  // 끄고, 각 트랙 volume은 위에서 이미 명시적으로 맞췄으니 그대로 합산.
  const audioFilter = labels.length > 1
    ? `${chains.join(';')};${labels.join('')}amix=inputs=${labels.length}:duration=longest:dropout_transition=0:normalize=0[a]`
    : chains[0].replace(/\[a\w*\]$/, '[a]')

  // 자막 번인(2026-11-03) — drawtext 체인을 오디오 그래프와 같은 filter_complex 안에
  // "[0:v]...[vout]"로 같이 넣는다. -vf(단순 그래프)와 -filter_complex(오디오용 복합
  // 그래프)를 한 명령에 같이 쓰면 -map 충돌이 날 수 있어, 하나의 filter_complex로 합쳐
  // 비디오/오디오 출력 라벨을 각각 명시적으로 -map 하는 쪽이 안전하다.
  if (subtitleFilter) {
    const filter = `[0:v]${subtitleFilter}[vout];${audioFilter}`
    return [...inputs, '-filter_complex', filter, '-map', '[vout]', '-map', '[a]',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-t', String(dur), outFile, '-y']
  }
  return [...inputs, '-filter_complex', audioFilter, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-t', String(dur), outFile, '-y']
}

// ── POST /api/ffmpeg — SSE 스트리밍 자동 편집 ─────────────────────
app.post('/api/ffmpeg', async (req, res) => {
  const { meta, workDir, epNum } = req.body
  if (!Array.isArray(meta) || !meta.length)
    return res.status(400).json({ error: 'meta 배열이 필요합니다' })

  // epNum 우선(권장) — 없으면 workDir(절대/ROOT 상대) 하위호환
  const dir = epNum != null ? mp.videoDir(epNum)
    : (path.isAbsolute(workDir ?? '') ? workDir : path.join(ROOT, workDir || ''))
  // meta 항목에 audioFile이 없으면 에피소드 audio 폴더에서 자동 해석
  if (epNum != null) {
    for (const m of meta) {
      if (!m.audioFile) m.audioFile = path.join(mp.audioDir(epNum), `cut_${String(m.cutNo).padStart(2, '0')}.mp3`)
    }
  }

  // SSE 헤더
  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = data => res.write(`data: ${JSON.stringify(data)}\n\n`)

  try {
    const outputDir = path.join(dir, 'output_final')
    fs.mkdirSync(outputDir, { recursive: true })
    const results = []

    for (let i = 0; i < meta.length; i++) {
      const m = meta[i]
      const cutNum = String(m.cutNo).padStart(2, '0')
      send({ type: 'progress', current: i + 1, total: meta.length, label: m.label || `CUT ${cutNum}` })

      const videoFile = path.join(dir, `cut_${cutNum}.mp4`)
      const outFile   = path.join(outputDir, `C${cutNum}_final.mp4`)
      const logFile   = path.join(outputDir, `C${cutNum}_ffmpeg.log`)
      const dur       = parseFloat(m.duration)

      // sfxOnly 컷은 나레이션 트랙을 안 쓴다(기존 기본값 cut_NN.mp3가 남아있어도 무시).
      // sfxFile(효과음 카탈로그에서 고른 실제 음원)은 sfxOnly 여부와 무관하게 있으면 항상 반영 —
      // 나레이션 있는 컷 위에 효과음을 얹는 것도 지원.
      const args = buildAudioMergeArgs({
        videoFile, outFile, dur,
        audioFile: m.sfxOnly ? null : m.audioFile,
        audioStart: m.audioStart, audioEnd: m.audioEnd,
        sfxFile: m.sfxFile, sfxStart: m.sfxStart,
        resolvePath: (p) => path.isAbsolute(p) ? p : path.join(dir, p),
      })

      const code = await runFFmpegCmd(args, logFile)
      if (code === 0) {
        results.push({ cutNo: cutNum, file: `C${cutNum}_final.mp4`, status: 'ok' })
        send({ type: 'cut_done', cutNo: cutNum, label: m.label || `CUT ${cutNum}` })
      } else {
        results.push({ cutNo: cutNum, status: 'error', log: `output_final/C${cutNum}_ffmpeg.log` })
        send({ type: 'cut_error', cutNo: cutNum, label: m.label || `CUT ${cutNum}`, log: `output_final/C${cutNum}_ffmpeg.log` })
      }
    }

    send({ type: 'done', outputDir: path.relative(ROOT, outputDir).replace(/\\/g, '/'), results })
  } catch (err) {
    send({ type: 'error', message: err.message })
  }

  res.end()
})

// ── POST /api/update-env — .env.local 특정 키 업데이트 ──────────
app.post('/api/update-env', (req, res) => {
  const { updates } = req.body
  const envPath = path.join(ROOT, '.env.local')
  try {
    let content = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf-8') : ''
    for (const [key, value] of Object.entries(updates || {})) {
      const regex = new RegExp(`^${key}=.*$`, 'm')
      if (regex.test(content)) {
        content = content.replace(regex, `${key}=${value}`)
      } else {
        content += (content.endsWith('\n') ? '' : '\n') + `${key}=${value}\n`
      }
    }
    fs.writeFileSync(envPath, content, 'utf-8')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/studio-data ─────────────────────────────────────────
app.get('/api/studio-data', (req, res) => {
  const dataPath = path.join(ROOT, 'data', 'studio-data.json')
  try {
    if (fs.existsSync(dataPath)) {
      res.json(JSON.parse(fs.readFileSync(dataPath, 'utf-8')))
    } else {
      res.json({})
    }
  } catch {
    res.json({})
  }
})

// ── POST /api/studio-data ────────────────────────────────────────
app.post('/api/studio-data', (req, res) => {
  const dataDir  = path.join(ROOT, 'data')
  const dataPath = path.join(dataDir, 'studio-data.json')
  try {
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(dataPath, JSON.stringify(req.body, null, 2), 'utf-8')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/studio-state — 회사/집 PC 간 동기화되는 상태 (app/studio-state.json, git 동기화) ──
// apiKeys 등 시크릿은 studio-secrets.json(gitignore 대상, OneDrive 동기화)에 별도 보관 후 병합해서 내려줌
app.get('/api/studio-state', (req, res) => {
  const statePath   = path.join(CODE_ROOT, 'studio-state.json')
  const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
  try {
    const state   = fs.existsSync(statePath)   ? JSON.parse(fs.readFileSync(statePath, 'utf-8'))   : {}
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    // 브라우저 탭이 들고 있는 구버전 state가 3초 디바운스 자동저장으로 이 파일을 직접
    // 수정한(스크립트/MCP 경유) 최신 내용을 덮어쓰는 사고가 반복됨(2026-09-17) — 클라이언트가
    // 저장 시 "내가 마지막으로 읽은 시점의 mtime"을 같이 보내면 POST 핸들러가 충돌을 감지할
    // 수 있도록, 조회 시점의 파일 mtime을 헤더로 같이 내려준다.
    const mtime = fs.existsSync(statePath) ? fs.statSync(statePath).mtimeMs : 0
    res.set('X-State-Mtime', String(mtime))
    res.json({ ...state, ...secrets })
  } catch {
    res.json({})
  }
})

// ── GET /api/elevenlabs-key — content_matrix_v3.html 등 다른 오리진에서 ElevenLabs 키 조회 ──
// (studio-secrets.json은 gitignore 대상이라 이 서버를 경유해야만 읽을 수 있음)
app.get('/api/elevenlabs-key', (req, res) => {
  const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
  try {
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    res.json({ key: secrets.apiKeys?.elevenLabs || '' })
  } catch {
    res.json({ key: '' })
  }
})

// ── GET /api/claude-key — content_matrix_v3.html 등 다른 오리진에서 Claude 키 조회 ──
app.get('/api/claude-key', (req, res) => {
  const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
  try {
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    res.json({ key: secrets.apiKeys?.claude || '' })
  } catch {
    res.json({ key: '' })
  }
})

// ── POST /api/studio-state ───────────────────────────────────────
app.post('/api/studio-state', (req, res) => {
  const statePath   = path.join(CODE_ROOT, 'studio-state.json')
  const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
  try {
    // 충돌 감지: 클라이언트가 마지막으로 GET한 시점의 mtime(X-State-Base-Mtime)과 지금 디스크의
    // 실제 mtime이 다르면, 그 사이 다른 경로(직접 스크립트/MCP 편집 등)가 파일을 바꾼 것 —
    // 브라우저의 구버전 state로 덮어쓰지 않고 409로 거부, 최신 내용을 그대로 돌려줘서 클라이언트가
    // 그걸 반영(LOAD)하도록 한다.
    // ⚠️ 2026-09-20: 예전엔 "헤더가 없으면(구버전 클라이언트) 기존처럼 무조건 덮어씀"이었는데,
    // 이게 바로 며칠째 반복되던 데이터 유실의 실제 범인이었다 — 이 가드 기능 자체가 생기기
    // 전부터 열려 있던(또는 새로고침 없이 계속 쓰던) 탭은 헤더를 아예 안 보내서 가드를 완전히
    // 우회, 자기 메모리 속 옛날 대사/나레이션 텍스트로 서버의 최신 수정을 조용히 덮어썼다
    // (CUT17/21 인용부호 수정이 같은 세션 안에서 여러 번 되돌아간 사고로 실측 확인). 헤더가
    // 아예 없는 요청도 이제 "충돌"로 취급해 거부한다 — 그런 구버전 탭은 저장이 그냥 실패할
    // 뿐이니(조용한 데이터 파괴보다 훨씬 안전), 사용자가 탭을 완전히 닫고 새로 열면 저절로
    // 해결된다.
    const statePathExists = fs.existsSync(statePath)
    if (statePathExists) {
      const baseMtime = req.get('X-State-Base-Mtime')
      const curMtime = fs.statSync(statePath).mtimeMs
      if (baseMtime == null || String(curMtime) !== String(baseMtime)) {
        const state   = JSON.parse(fs.readFileSync(statePath, 'utf-8'))
        const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
        res.set('X-State-Mtime', String(curMtime))
        return res.status(409).json({ conflict: true, ...state, ...secrets })
      }
    }
    const { apiKeys, ...state } = req.body
    // saveStudioState()(MCP 경로)와 동일한 안전망 — 브라우저가 보낸 payload도 top-level cuts와
    // episodes[activeId].cuts가 어긋난 채로 저장될 수 있어(2026-09-16 반복 발견) 저장 직전 맞춤.
    if (state.activeEpisodeId && state.episodes?.[state.activeEpisodeId] && Array.isArray(state.cuts)) {
      state.episodes[state.activeEpisodeId].cuts = state.cuts
    }
    enforceManualOverrides(state)
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf-8')
    if (apiKeys) {
      fs.writeFileSync(secretsPath, JSON.stringify({ apiKeys }, null, 2), 'utf-8')
    }
    res.set('X-State-Mtime', String(fs.statSync(statePath).mtimeMs))
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/update-status — STATUS.md 자동 갱신 (scripts/update-status.js 실행) ──
app.post('/api/update-status', (req, res) => {
  const scriptPath = path.join(CODE_ROOT, 'scripts', 'update-status.js')
  try {
    const output = execSync(`node "${scriptPath}"`, { cwd: CODE_ROOT, env: process.env, encoding: 'utf-8' })
    const result = JSON.parse(output)
    res.json({ ok: true, ...result })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.stderr?.toString() || err.message })
  }
})

// ── GET /api/codebook — codebook.json 읽기전용 서빙 ──────────────
// code_generator_v1.html(Codi_GEN, file:// 정적 파일이라 codebook.json을 직접
// import할 수 없음)이 컷 설계 탭의 SP/SH/CA/MD/AT/LOOK_ID 필드를 실제 코드북
// 기준으로 그리기 위해 fetch로 가져다 씀. script_generator.py와 동일한 파일을
// 그대로 반환하므로 두 쪽이 항상 같은 코드 정의를 보게 된다.
app.get('/api/codebook', (req, res) => {
  const codebookPath = path.join(CODE_ROOT, 'scripts', 'codebook.json')
  try {
    const codebook = JSON.parse(fs.readFileSync(codebookPath, 'utf-8'))
    res.json({ ok: true, codebook })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/codebook/register — 대본 초안에 등장한 신규 요소를 사람이 확인 후 정식
// 코드북에 등록(2026-10-14, 성준님 요청). SP(장소)·LOOK(의상)은 한글 이름만 받는다. SH/CA/MD/AC는
// 실제 생성 프롬프트 문구(ip_prefix/ip_suffix/vp_phrase/ip_phrase, 테이블마다 다름)가 필요해서
// 처음엔 대상 밖이었는데, 성준님 요청으로 "한글 이름 + 영문 문구"를 같이 받는 방식으로 확장
// (PROMPT_FIELD_SHAPE, src/lib/codeRef.js와 동일 모양 유지) — 영문 필드가 비어 있으면 거절한다.
const PROMPT_FIELD_SHAPE = { sh: ['ip_prefix', 'ip_suffix'], ca: ['vp_phrase'], md: ['ip_phrase', 'vp_phrase'], ac: ['ip_phrase', 'vp_phrase'] }
app.post('/api/codebook/register', (req, res) => {
  const codebookPath = path.join(CODE_ROOT, 'scripts', 'codebook.json')
  try {
    const { kind, code, label, extra } = req.body || {}
    if (!kind || !code || !label) return res.status(400).json({ ok: false, error: 'kind/code/label 필요' })
    const cb = JSON.parse(fs.readFileSync(codebookPath, 'utf-8'))
    cb.SP = cb.SP || {}; cb.SP._location_codes = cb.SP._location_codes || {}
    cb.SP._screen_codes = cb.SP._screen_codes || {}; cb.SP._time_codes = cb.SP._time_codes || {}
    cb.SP._light_codes = cb.SP._light_codes || {}
    cb.LOOK_BANK = cb.LOOK_BANK || {}; cb.LOOK_BANK._categories = cb.LOOK_BANK._categories || {}
    cb.LOOK_BANK._part_codes = cb.LOOK_BANK._part_codes || {}
    cb.SH = cb.SH || {}; cb.CA = cb.CA || {}; cb.MD = cb.MD || {}; cb.AT = cb.AT || {}
    const existsAt = {
      sp_loc: cb.SP._location_codes, sp_screen: cb.SP._screen_codes,
      sp_time: cb.SP._time_codes, sp_light: cb.SP._light_codes,
      look: cb.LOOK_BANK, look_category: cb.LOOK_BANK._categories, look_part: cb.LOOK_BANK._part_codes,
      sh: cb.SH, ca: cb.CA, md: cb.MD, ac: cb.AT,
    }[kind]
    if (existsAt === undefined) return res.status(400).json({ ok: false, error: `알 수 없는 kind: ${kind}` })
    if (existsAt[code]) return res.json({ ok: true, alreadyExisted: true })
    if (PROMPT_FIELD_SHAPE[kind]) {
      const missing = PROMPT_FIELD_SHAPE[kind].filter((f) => !String(extra?.[f] || '').trim())
      if (missing.length) return res.status(400).json({ ok: false, error: `영문 문구 필요: ${missing.join(', ')}` })
    }
    if (kind === 'sp_loc' || kind === 'sp_screen') existsAt[code] = label
    else if (kind === 'sp_time' || kind === 'sp_light') existsAt[code] = { label, ip: extra?.ip || label }
    else if (kind === 'look_category' || kind === 'look_part') existsAt[code] = label
    else if (kind === 'look') {
      existsAt[code] = {
        label, ip_outfit: extra?.ip_outfit || '', group: extra?.group || '',
        parts: extra?.parts || {}, lk: extra?.lk || '', part_codes: extra?.part_codes || {},
      }
    } else if (kind === 'sh') {
      existsAt[code] = { label, ip_prefix: extra.ip_prefix.trim(), ip_suffix: extra.ip_suffix.trim(), usage: 0, group: extra?.group || '사용자 등록' }
    } else if (kind === 'ca') {
      existsAt[code] = { label, vp_phrase: extra.vp_phrase.trim(), usage: 0, group: extra?.group || '사용자 등록' }
    } else if (kind === 'md' || kind === 'ac') {
      existsAt[code] = { label, ip_phrase: extra.ip_phrase.trim(), vp_phrase: extra.vp_phrase.trim(), usage: 0, group: extra?.group || '사용자 등록' }
    }
    fs.writeFileSync(codebookPath, JSON.stringify(cb, null, 2) + '\n', 'utf-8')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── GET /api/sfx-catalog — 효과음 카탈로그 읽기전용 서빙 ──────────────
// app/data/sfx-catalog.json(카테고리별 파일명/용도/사용장면, git 추적)을 그대로
// 반환. 실제 오디오 파일은 downloads/sfx/{categoryId}/{filename}에 있고, 이미
// /downloads 정적 라우트로 서빙되므로(위 app.use('/downloads', ...)) 별도
// 스트리밍 엔드포인트 없이 catalog의 item.path(=downloads 기준 상대경로)를
// 그대로 /downloads/{path}로 붙이면 미리듣기/사용 둘 다 가능하다.
app.get('/api/sfx-catalog', (req, res) => {
  const catalogPath = path.join(CODE_ROOT, 'data', 'sfx-catalog.json')
  try {
    const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf-8'))
    // 카탈로그의 item.path("sfx/whoosh/x.wav")를 현재 폴더 구조 기준 상대경로로 재작성
    // (3단계에서 sfx가 library/sfx로 옮겨가도 클라 프리뷰·sfxFile 저장값이 따라오도록)
    const cats = Array.isArray(catalog?.categories) ? catalog.categories : (Array.isArray(catalog) ? catalog : [])
    for (const c of cats) {
      for (const it of (c.items || [])) {
        if (it.path) it.path = path.relative(mp.DOWNLOADS, mp.sfxFile(it.path)).replace(/\\/g, '/')
      }
    }
    // AI로 생성해 저장한 효과음(_shared/sfx/_generated/)도 같은 카탈로그에 "AI 생성" 카테고리로
    // 노출 — 대본생성/편집메타/메이킹 탭 어디서든 SfxPicker 로 바로 고를 수 있게(2026-09-20).
    try {
      const gdir = mp.sfxDir('_generated')
      const files = fs.existsSync(gdir) ? fs.readdirSync(gdir).filter(f => /\.(mp3|wav|m4a|ogg)$/i.test(f)) : []
      if (files.length && Array.isArray(catalog?.categories)) {
        files.sort((a, b) => fs.statSync(path.join(gdir, b)).mtimeMs - fs.statSync(path.join(gdir, a)).mtimeMs)
        catalog.categories.unshift({
          id: '_generated', title: '🆕 AI 생성 (내가 저장한 효과음)',
          items: files.map(f => ({ id: `gen_${f}`, filename: f, purpose: f.replace(/\.[^.]+$/, '').replace(/_/g, ' '), scene: 'AI 생성', path: `_shared/sfx/_generated/${f}` })),
        })
      }
    } catch { /* 생성 폴더 읽기 실패해도 기본 카탈로그는 그대로 */ }
    res.json({ ok: true, catalog })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/generate-script — 마스터 코드 -> script_generator.py -> script_to_prompts.py -> prompts.json ──
app.post('/api/generate-script', (req, res) => {
  const { code } = req.body
  if (!code || !code.trim()) return res.status(400).json({ ok: false, error: '마스터 코드가 필요합니다' })

  const scriptsDir = path.join(CODE_ROOT, 'scripts')
  const tmpCodePath = path.join(scriptsDir, '.tmp_master_code.txt')
  const generatorPath = path.join(scriptsDir, 'script_generator.py')
  const converterPath = path.join(scriptsDir, 'script_to_prompts.py')

  try {
    fs.writeFileSync(tmpCodePath, code, 'utf-8')

    const genOut = execFileSync('python', [generatorPath, '--file', tmpCodePath], {
      cwd: scriptsDir, encoding: 'utf-8',
    })
    const m = genOut.match(/\[완료\]\s*(.+_script\.txt)/)
    if (!m) throw new Error(`script_generator.py 출력에서 결과 파일을 찾지 못했습니다: ${genOut}`)
    const scriptTxtName = path.basename(m[1].trim())

    const convOut = execFileSync('python', [converterPath, '--file', scriptTxtName], {
      cwd: scriptsDir, encoding: 'utf-8',
    })

    const promptsPath = mp.promptsJsonPath()
    const prompts = JSON.parse(fs.readFileSync(promptsPath, 'utf-8'))

    // script.txt 상단 SCRIPT META 헤더를 파싱해 함께 반환 (ScriptGenTab.jsx가 "실제 적용" 시
    // /api/update-script-history 호출에 재사용 — 버전/날짜/상태를 다시 계산하지 않고 그대로 사용)
    let meta = null
    const scriptTxtPath = path.join(CODE_ROOT, 'scripts_output', scriptTxtName)
    if (fs.existsSync(scriptTxtPath)) {
      const scriptContent = fs.readFileSync(scriptTxtPath, 'utf-8')
      const metaMatch = scriptContent.match(
        /# SCRIPT META\r?\n# EPISODE:\s*(.+?)\r?\n# VERSION:\s*(.+?)\r?\n# DATE:\s*(.+?)\r?\n# STATUS:\s*(.+?)\r?\n# CHANGES:\s*(.+?)\r?\n# CUTS:\s*(.+?)\r?\n/
      )
      if (metaMatch) {
        meta = {
          episode: metaMatch[1].trim(),
          version: metaMatch[2].trim(),
          date: metaMatch[3].trim(),
          status: metaMatch[4].trim(),
          changes: metaMatch[5].trim(),
          cuts: parseInt(metaMatch[6].trim(), 10),
        }
      }
    }

    res.json({ ok: true, prompts, meta, generatorLog: genOut, converterLog: convOut })
  } catch (err) {
    const detail = err.stderr?.toString() || err.stdout?.toString() || err.message
    console.error('[generate-script] 오류:', detail)
    res.status(500).json({ ok: false, error: detail })
  } finally {
    try { fs.unlinkSync(tmpCodePath) } catch {}
  }
})

// ── Codi_GEN(code_generator_v1.html) → 스튜디오(ScriptGenTab.jsx) 대본 핸드오프 ──
// 두 화면이 서로 다른 origin(file:// vs http://localhost:5173)이라 localStorage를
// 공유할 수 없어(content_matrix_v3.html↔code_generator_v1.html 사이의 기존
// 'codi_gen_candidate' localStorage 패턴은 둘 다 file://라서 가능했던 것) 서버 파일을
// 경유한다. GET이 읽음과 동시에 파일을 지워 1회성 소비를 보장(localStorage의
// getItem+removeItem 조합과 동일한 의도).
const CODI_GEN_HANDOFF_PATH = mp.statePath('codi_gen_handoff.json')

app.post('/api/codi-gen-handoff', (req, res) => {
  const { prompts, meta } = req.body || {}
  if (!prompts) return res.status(400).json({ ok: false, error: 'prompts가 필요합니다' })
  try {
    fs.mkdirSync(path.dirname(CODI_GEN_HANDOFF_PATH), { recursive: true })
    fs.writeFileSync(
      CODI_GEN_HANDOFF_PATH,
      JSON.stringify({ prompts, meta: meta || null, sentAt: new Date().toISOString() }, null, 2),
      'utf-8'
    )
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

app.get('/api/codi-gen-handoff', (req, res) => {
  try {
    if (!fs.existsSync(CODI_GEN_HANDOFF_PATH)) return res.json({ ok: true, pending: false })
    const data = JSON.parse(fs.readFileSync(CODI_GEN_HANDOFF_PATH, 'utf-8'))
    fs.unlinkSync(CODI_GEN_HANDOFF_PATH)
    res.json({ ok: true, pending: true, prompts: data.prompts, meta: data.meta })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/genline-log — yeori-genline(file:// 앱)이 이미지·영상 생성 현장 판단을
// 에이전트 리더 로그 DB 에 기록. postLeaderLog(source='genline') 로 위임. 인증 없음
// (/api/codi-gen-handoff 와 같은 패턴 — file:// 페이지가 직접 호출).
//   { episode, stage('G2'|'G4'), kind('생성시도'|'재생성'|'사람선택'|'반려감지'|...),
//     summary, rationale, result, humanInvolved }
app.post('/api/genline-log', async (req, res) => {
  const e = req.body || {}
  if (!e.summary) return res.status(400).json({ ok: false, error: 'summary 필요' })
  try {
    const r = await postLeaderLog({ ...e, source: 'genline' })
    res.json({ ok: !!r.ok, ...(r.ok ? {} : { error: r.body || r.error || r.skipped }) })
  } catch (err) {
    res.json({ ok: false, error: err.message })   // 실패해도 200 — genline 흐름 안 막음
  }
})

// ── POST /api/academy-log — CA_BANK 시뮬레이터 시도 기록 (아카데미 3단계).
// downloads/seoyeori/ca_bank/attempts.jsonl 에 한 줄 append (characters/ 와 분리). lookKey 는
// <이니셜2자>_LK## — 새 시도(lookKey 없음/미등록)면 서버가 다음 번호 발급, 기존 키면 결과 갱신 줄.
//   { character, category?('look'|'turnaround'|'expr', 기본 look), lookKey?, prompt, result('kept'|'discarded'|'pending'), note }
// turnaround/expr 는 lookKey 에 고정 슬롯 키(front/side/back · neutral/smile/surprise/sad/flustered)를 직접 보낸다.
// genline-log 처럼 내부 실패해도 200 + ok:false — CA_BANK 흐름을 막지 않음.
app.post('/api/academy-log', (req, res) => {
  const e = req.body || {}
  if (!e.character) return res.status(400).json({ ok: false, error: 'character 필요' })
  try {
    const entry = appendAcademyAttempt(mp.caBankDir(), loadCharacters(), e)
    res.json({ ok: true, lookKey: entry.lookKey, category: entry.category })
  } catch (err) {
    console.warn('[academy-log] 기록 실패:', err.message)
    res.json({ ok: false, error: err.message })
  }
})

// ── POST /api/academy-promote — kept 시도를 characters.json 의 looks{} 에 확정 룩으로 승격 (아카데미 4단계).
// 이 파일(characters/)을 쓰는 건 승격뿐. CA_BANK 는 프롬프트/코드 조합만 다루므로 이미지 파일은 옮기지 않는다.
//   { character, lookKey } → { ok:true, lookKey, look } | { ok:false, error }(400/404/409)
app.post('/api/academy-promote', (req, res) => {
  try {
    const chars = loadCharacters()
    const r = promoteAcademyAttempt(mp.caBankDir(), chars, req.body || {})
    if (!r.ok) return res.status(r.status).json({ ok: false, error: r.error })
    saveCharacters(chars)
    res.json({ ok: true, lookKey: req.body.lookKey, category: r.category, look: r.look })
  } catch (err) {
    console.warn('[academy-promote] 실패:', err.message)
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── GET /api/academy-summary — 캐릭터별 시도 집계 { [character]: { total, kept, discarded, pending, promoted } }
app.get('/api/academy-summary', (req, res) => {
  try { res.json(summarizeAcademy(readAcademyAttempts(mp.caBankDir()), loadCharacters())) }
  catch (err) { res.json({}) }
})

// ── GET/POST /api/ca-bank-identity-images — BASE_CHAR_/ID_* 코드별 레퍼런스 이미지 경로 영속화.
// (12/4) 전엔 클라 세션(cab.identityImages) 전용이라 새로고침마다 다시 붙여야 했다 — 성준님 피드백으로
// 서버 파일 하나(identity_images.json)에 저장해 재방문해도 유지되게 함. { "field:code": "상대경로" } 형태.
const CAB_IDENTITY_IMAGES_PATH = () => path.join(mp.caBankDir(), 'identity_images.json')
app.get('/api/ca-bank-identity-images', (req, res) => {
  try {
    const p = CAB_IDENTITY_IMAGES_PATH()
    res.json({ ok: true, images: fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : {} })
  } catch (err) { res.json({ ok: true, images: {} }) }
})
// ── GET /api/ca-bank-base-boards — base_boards/ 폴더 안의 이미지 파일명을 그대로 나열.
// (12/4) "파일 경로를 직접 복붙+파일명까지 타이핑해야 하냐" 피드백 — BASE_CHAR_0X_로 시작하는 파일명
// 규칙만 지키면(예: BASE_CHAR_01_urban_chic.png) 아무것도 입력 안 해도 코드가 자동으로 그 사진을 찾는다.
app.get('/api/ca-bank-base-boards', (req, res) => {
  try {
    const dir = mp.caBankDir('base_boards')
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.(png|jpe?g|webp)$/i.test(f)) : []
    res.json({ ok: true, files })
  } catch (err) { res.json({ ok: true, files: [] }) }
})
app.post('/api/ca-bank-identity-images', (req, res) => {
  const { key, path: imgPath } = req.body || {}
  if (!key) return res.status(400).json({ ok: false, error: 'key 필요' })
  try {
    const p = CAB_IDENTITY_IMAGES_PATH()
    const data = fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf-8')) : {}
    const v = (imgPath || '').trim()
    if (v) data[key] = v; else delete data[key]
    fs.mkdirSync(mp.caBankDir(), { recursive: true })
    fs.writeFileSync(p, JSON.stringify(data, null, 2), 'utf-8')
    res.json({ ok: true })
  } catch (err) { res.json({ ok: false, error: err.message }) }
})

// ── POST /api/genline-review — 컷별 현장 판단·반영을 파일로 떨군다 (도구는 결과만 남기고 빠짐).
// downloads/…/{code}/01_script/.genline-review.json 에 append. IP 초안·대본 수정안·재생성 노트.
//   { episodeId, cutNo, kind('ip'|'script'|'note'|'verdict'), value, meta }
app.post('/api/genline-review', (req, res) => {
  const { episodeId, cutNo, kind, value, meta } = req.body || {}
  if (!episodeId || cutNo == null || !kind) return res.status(400).json({ ok: false, error: 'episodeId, cutNo, kind 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const dir = mp.scriptDir(episodeCode)
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, '.genline-review.json')
    let store = {}
    try { store = JSON.parse(fs.readFileSync(file, 'utf-8')) || {} } catch { /* 새 파일 */ }
    const key = `cut_${cutNo}`
    if (!Array.isArray(store[key])) store[key] = []
    store[key].push({ kind, value: value ?? '', meta: meta ?? null, at: new Date().toISOString() })
    fs.writeFileSync(file, JSON.stringify(store, null, 2), 'utf-8')
    res.json({ ok: true, file, count: store[key].length })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/update-script-history — Notion 에피소드 DB에 스크립트 이력 행 추가 ──
// 주의: Notion 호출이 실패해도(토큰 없음/페이지 없음/네트워크 오류) 항상 200으로
// { success:false, error } 반환 — 호출부(script_generator.py, ScriptGenTab.jsx)가
// 이 실패로 자기 작업을 중단하지 않도록 하기 위함.
const NOTION_EPISODE_DB_ID = '2d093c5f-69c4-4e91-9d2d-0b997ddbe299'
const NOTION_VERSION = '2022-06-28'
const SCRIPT_HISTORY_HEADING = '📝 스크립트 이력'
// STATUS.md → Notion 미러: server/lib/statusMirror.js 참조 (페이지 ID·로직 거기 있음).
// 서여리 Claude 프로젝트를 그 Notion 페이지에 연결하면 프로젝트 지식이 자동 최신 유지.

app.post('/api/update-script-history', async (req, res) => {
  const { episodeCode, version, date, status, changes, cuts, cutDetail } = req.body
  if (!episodeCode) return res.json({ success: false, error: 'episodeCode가 필요합니다' })

  const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
  let notionToken = ''
  try {
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    notionToken = secrets.apiKeys?.notion || ''
  } catch { /* studio-secrets.json 읽기 실패 시 아래에서 토큰 없음으로 처리 */ }

  if (!notionToken) {
    console.warn('[update-script-history] Notion 토큰 없음 (studio-secrets.json apiKeys.notion) — 건너뜀')
    return res.json({ success: false, error: 'Notion API 키가 설정되어 있지 않습니다 (apiKeys.notion)' })
  }

  const notionHeaders = {
    'Authorization': `Bearer ${notionToken}`,
    'Notion-Version': NOTION_VERSION,
    'Content-Type': 'application/json',
  }
  const textCell = (v) => [[{ type: 'text', text: { content: String(v ?? '') } }]]
  const buildRow = () => ({
    object: 'block', type: 'table_row',
    table_row: { cells: [
      textCell(version)[0], textCell(date)[0], textCell(status)[0], textCell(cutDetail)[0], textCell(changes)[0],
    ] },
  })

  try {
    // 1. 에피소드 DB에서 title에 episodeCode가 포함된 페이지 검색
    const queryRes = await fetch(`https://api.notion.com/v1/databases/${NOTION_EPISODE_DB_ID}/query`, {
      method: 'POST', headers: notionHeaders,
      body: JSON.stringify({ filter: { property: 'title', title: { contains: episodeCode } } }),
    })
    const queryData = await queryRes.json()
    if (!queryRes.ok) throw new Error(queryData.message || `Notion 검색 실패 (${queryRes.status})`)

    const page = queryData.results?.[0]
    if (!page) {
      console.warn(`[update-script-history] 에피소드 페이지를 찾지 못함: ${episodeCode}`)
      return res.json({ success: false, error: `Notion에서 에피소드 페이지를 찾지 못함: ${episodeCode}` })
    }
    const pageId = page.id

    // 2. 페이지 블록에서 "스크립트 이력" 헤딩 바로 다음의 table 블록 탐색
    const blocksRes = await fetch(`https://api.notion.com/v1/blocks/${pageId}/children?page_size=100`, {
      headers: notionHeaders,
    })
    const blocksData = await blocksRes.json()
    if (!blocksRes.ok) throw new Error(blocksData.message || `Notion 블록 조회 실패 (${blocksRes.status})`)

    const blocks = blocksData.results || []
    let tableBlockId = null
    for (let i = 0; i < blocks.length; i++) {
      const headingText = (blocks[i].heading_2?.rich_text || []).map(t => t.plain_text).join('')
      if (headingText.includes('스크립트 이력')) {
        if (blocks[i + 1]?.type === 'table') tableBlockId = blocks[i + 1].id
        break
      }
    }

    if (tableBlockId) {
      // 3a. 기존 테이블에 행만 추가
      const appendRes = await fetch(`https://api.notion.com/v1/blocks/${tableBlockId}/children`, {
        method: 'PATCH', headers: notionHeaders,
        body: JSON.stringify({ children: [buildRow()] }),
      })
      const appendData = await appendRes.json()
      if (!appendRes.ok) throw new Error(appendData.message || `Notion 행 추가 실패 (${appendRes.status})`)
    } else {
      // 3b. 섹션 + 테이블(헤더 행 포함) 신규 생성
      const createRes = await fetch(`https://api.notion.com/v1/blocks/${pageId}/children`, {
        method: 'PATCH', headers: notionHeaders,
        body: JSON.stringify({
          children: [
            { object: 'block', type: 'heading_2',
              heading_2: { rich_text: [{ type: 'text', text: { content: SCRIPT_HISTORY_HEADING } }] } },
            { object: 'block', type: 'table',
              table: {
                table_width: 5, has_column_header: true, has_row_header: false,
                children: [
                  { object: 'block', type: 'table_row', table_row: { cells: [
                    textCell('버전')[0], textCell('날짜')[0], textCell('상태')[0], textCell('변경 컷')[0], textCell('변경 내용')[0],
                  ] } },
                  buildRow(),
                ],
              } },
          ],
        }),
      })
      const createData = await createRes.json()
      if (!createRes.ok) throw new Error(createData.message || `Notion 섹션 생성 실패 (${createRes.status})`)
    }

    res.json({ success: true, notionPageId: pageId, version })
  } catch (err) {
    console.warn('[update-script-history] Notion 연동 실패(무시하고 계속):', err.message)
    res.json({ success: false, error: err.message })
  }
})

// ── GET/POST/PATCH/DELETE /api/candidates — 후보 풀 Notion DB 연동 ───────
// 주의: Notion 호출이 실패해도(토큰 없음/네트워크 오류 등) 항상 200으로
// { success:false, error } 반환 — content_matrix_v3.html의 후보 풀 탭은 로컬
// 캐시(localStorage)만으로도 완전히 동작해야 하며, Notion 연동은 best-effort임.
const NOTION_CANDIDATE_DB_ID = 'c45d2b84-7522-4a2a-8cd7-3263bcbb2cef'

// 공통 13항목(4단계 반영도 SELECT) + 유형별 추가 3항목(MULTI_SELECT) — content_matrix_v3.html과 동일하게 유지
const CANDIDATE_CHECKLIST_ITEMS = [
  { key: 'script_msg',      agent: 'script', label: '핵심메시지 명확' },
  { key: 'script_3act',     agent: 'script', label: '3막구조 있음' },
  { key: 'script_tone',     agent: 'script', label: '서여리 톤 맞음' },
  { key: 'script_emotion',  agent: 'script', label: '감정흐름 자연스러움' },
  { key: 'image_scene',     agent: 'image',  label: '씬별 시각요소 있음' },
  { key: 'image_setting',   agent: 'image',  label: '의상·배경 설정 있음' },
  { key: 'image_mood',      agent: 'image',  label: '색감·분위기 설정됨' },
  { key: 'tts_emotion',     agent: 'tts',    label: '감정톤 지정됨' },
  { key: 'tts_length',      agent: 'tts',    label: '대사길이 적절' },
  { key: 'video_cut',       agent: 'video',  label: '컷분할 가능' },
  { key: 'video_8s',        agent: 'video',  label: '8초배수 고려됨' },
  { key: 'edit_transition', agent: 'edit',   label: '전환연출 있음' },
  { key: 'edit_bgm',        agent: 'edit',   label: 'BGM분위기 설정됨' },
]

const CANDIDATE_TYPE_EXTRA_ITEMS = {
  SF:   [ { key: 'sf_hook',       label: '훅 첫컷 있음' },        { key: 'sf_duration',     label: '15~60초 완결' },       { key: 'sf_noSubtitle', label: '자막없이 이해가능' } ],
  LF:   [ { key: 'lf_chapter',    label: '챕터구분 가능' },       { key: 'lf_density',      label: '정보밀도 적절' },       { key: 'lf_retention',  label: '중간이탈 방지장치' } ],
  IG_R: [ { key: 'igr_ratio',     label: '9:16구도 고려' },       { key: 'igr_hook3s',      label: '첫3초 훅 있음' },       { key: 'igr_musicsync', label: '음악싱크 포인트' } ],
  IG_P: [ { key: 'igp_thumbnail', label: '썸네일컷 있음' },       { key: 'igp_textoverlay', label: '텍스트오버레이 계획' }, { key: 'igp_carousel',  label: '캐러셀구성 가능' } ],
  IG_S: [ { key: 'igs_expire24h', label: '24시간 소멸 고려' },    { key: 'igs_swipeup',     label: '스와이프업 유도' },     { key: 'igs_sticker',   label: '스티커·인터랙션 요소' } ],
  TK:   [ { key: 'tk_trend',      label: '트렌드밈 요소' },       { key: 'tk_comment',      label: '댓글유도 요소' },       { key: 'tk_challenge',  label: '챌린지 연결 가능' } ],
}

const CANDIDATE_CHECK_STATUS_TO_NOTION = { '': '⬜ 미확인', no: '❌ 미반영', partial: '🟡 부분반영', full: '✅ 충분반영' }
const CANDIDATE_NOTION_STATUS_TO_CHECK = { '⬜ 미확인': '', '❌ 미반영': 'no', '🟡 부분반영': 'partial', '✅ 충분반영': 'full' }

function getNotionToken() {
  const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
  try {
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    return secrets.apiKeys?.notion || ''
  } catch {
    return ''
  }
}
function notionHeadersFor(token) {
  return {
    'Authorization': `Bearer ${token}`,
    'Notion-Version': NOTION_VERSION,
    'Content-Type': 'application/json',
  }
}
function richText(v) {
  const s = (v ?? '').toString()
  return s ? [{ type: 'text', text: { content: s } }] : []
}
function plainText(richTextArr) {
  return (richTextArr || []).map(t => t.plain_text).join('')
}

// 실제 Notion DB 필드명은 content_matrix_v3.html 내부 필드명과 다르고(예: '후보명' → '에피소드 후보명'),
// '현재 단계'는 내부 stage 키(step1 등)가 아니라 전체 라벨을 옵션으로 쓰고 있어 별도 매핑이 필요하다.
const CANDIDATE_STAGE_LABELS = {
  step1: 'STEP1 키워드수집', step2: 'STEP2 주제설정', step3: 'STEP3 에피소드기획',
  step4: 'STEP4 한글대본', approval: '승인대기', g1: 'G1투입',
}
const CANDIDATE_STAGE_LABELS_REVERSE = Object.fromEntries(
  Object.entries(CANDIDATE_STAGE_LABELS).map(([k, v]) => [v, k])
)

function candidateToNotionProperties(cand) {
  const props = {
    '에피소드 후보명': { title: richText(cand.title) },
    '콘텐츠 유형': cand.type ? { select: { name: cand.type } } : { select: null },
    '현재 단계': cand.stage ? { select: { name: CANDIDATE_STAGE_LABELS[cand.stage] || cand.stage } } : { select: null },
    '트렌드 소스': cand.source ? { select: { name: cand.source } } : { select: null },
    '핵심 키워드': { rich_text: richText(cand.keywords) },
    '주제 요약': { rich_text: richText(cand.topic) },
    '스토리 기획': { rich_text: richText(cand.story) },
    '한글 대본': { rich_text: richText(cand.script) },
    '메모': { rich_text: richText(cand.memo) },
  }
  CANDIDATE_CHECKLIST_ITEMS.forEach(it => {
    const status = cand.checklist?.[it.key] || ''
    props[it.label] = { select: { name: CANDIDATE_CHECK_STATUS_TO_NOTION[status] } }
  })
  const extraItems = CANDIDATE_TYPE_EXTRA_ITEMS[cand.type] || []
  if (extraItems.length) {
    props[`${cand.type} 추가항목`] = {
      multi_select: extraItems.filter(it => cand.checklist?.[it.key] === 'full').map(it => ({ name: it.label })),
    }
  }
  return props
}
function notionPageToCandidate(page) {
  const p = page.properties || {}
  const type = p['콘텐츠 유형']?.select?.name || 'SF'
  const checklist = {}
  CANDIDATE_CHECKLIST_ITEMS.forEach(it => {
    checklist[it.key] = CANDIDATE_NOTION_STATUS_TO_CHECK[p[it.label]?.select?.name] ?? ''
  })
  const extraItems = CANDIDATE_TYPE_EXTRA_ITEMS[type] || []
  if (extraItems.length) {
    const selected = new Set((p[`${type} 추가항목`]?.multi_select || []).map(o => o.name))
    extraItems.forEach(it => { checklist[it.key] = selected.has(it.label) ? 'full' : '' })
  }
  return {
    id: page.id,
    notionPageId: page.id,
    title: plainText(p['에피소드 후보명']?.title),
    type,
    stage: CANDIDATE_STAGE_LABELS_REVERSE[p['현재 단계']?.select?.name] || 'step1',
    source: p['트렌드 소스']?.select?.name || '',
    keywords: plainText(p['핵심 키워드']?.rich_text),
    topic: plainText(p['주제 요약']?.rich_text),
    story: plainText(p['스토리 기획']?.rich_text),
    script: plainText(p['한글 대본']?.rich_text),
    memo: plainText(p['메모']?.rich_text),
    checklist,
  }
}

app.get('/api/candidates', async (req, res) => {
  const notionToken = getNotionToken()
  if (!notionToken) {
    console.warn('[candidates] Notion 토큰 없음 (studio-secrets.json apiKeys.notion) — 건너뜀')
    return res.json({ success: false, error: 'Notion API 키가 설정되어 있지 않습니다 (apiKeys.notion)', candidates: [] })
  }
  try {
    const results = []
    let cursor
    do {
      const queryRes = await fetch(`https://api.notion.com/v1/databases/${NOTION_CANDIDATE_DB_ID}/query`, {
        method: 'POST', headers: notionHeadersFor(notionToken),
        body: JSON.stringify(cursor ? { start_cursor: cursor } : {}),
      })
      const queryData = await queryRes.json()
      if (!queryRes.ok) throw new Error(queryData.message || `Notion 조회 실패 (${queryRes.status})`)
      results.push(...(queryData.results || []))
      cursor = queryData.has_more ? queryData.next_cursor : null
    } while (cursor)

    res.json({ success: true, candidates: results.map(notionPageToCandidate) })
  } catch (err) {
    console.warn('[candidates] Notion 조회 실패(무시):', err.message)
    res.json({ success: false, error: err.message, candidates: [] })
  }
})

app.post('/api/candidates', async (req, res) => {
  const notionToken = getNotionToken()
  if (!notionToken) return res.json({ success: false, error: 'Notion API 키가 설정되어 있지 않습니다 (apiKeys.notion)' })

  try {
    const createRes = await fetch(`https://api.notion.com/v1/pages`, {
      method: 'POST', headers: notionHeadersFor(notionToken),
      body: JSON.stringify({
        parent: { database_id: NOTION_CANDIDATE_DB_ID },
        properties: candidateToNotionProperties(req.body || {}),
      }),
    })
    const createData = await createRes.json()
    if (!createRes.ok) throw new Error(createData.message || `Notion 생성 실패 (${createRes.status})`)
    res.json({ success: true, notionPageId: createData.id })
  } catch (err) {
    console.warn('[candidates] Notion 생성 실패(무시):', err.message)
    res.json({ success: false, error: err.message })
  }
})

app.patch('/api/candidates/:pageId', async (req, res) => {
  const notionToken = getNotionToken()
  if (!notionToken) return res.json({ success: false, error: 'Notion API 키가 설정되어 있지 않습니다 (apiKeys.notion)' })

  try {
    const updateRes = await fetch(`https://api.notion.com/v1/pages/${req.params.pageId}`, {
      method: 'PATCH', headers: notionHeadersFor(notionToken),
      body: JSON.stringify({ properties: candidateToNotionProperties(req.body || {}) }),
    })
    const updateData = await updateRes.json()
    if (!updateRes.ok) throw new Error(updateData.message || `Notion 수정 실패 (${updateRes.status})`)
    res.json({ success: true, notionPageId: req.params.pageId })
  } catch (err) {
    console.warn('[candidates] Notion 수정 실패(무시):', err.message)
    res.json({ success: false, error: err.message })
  }
})

app.delete('/api/candidates/:pageId', async (req, res) => {
  const notionToken = getNotionToken()
  if (!notionToken) return res.json({ success: false, error: 'Notion API 키가 설정되어 있지 않습니다 (apiKeys.notion)' })

  try {
    const archiveRes = await fetch(`https://api.notion.com/v1/pages/${req.params.pageId}`, {
      method: 'PATCH', headers: notionHeadersFor(notionToken),
      body: JSON.stringify({ archived: true }),
    })
    const archiveData = await archiveRes.json()
    if (!archiveRes.ok) throw new Error(archiveData.message || `Notion 삭제 실패 (${archiveRes.status})`)
    res.json({ success: true })
  } catch (err) {
    console.warn('[candidates] Notion 삭제 실패(무시):', err.message)
    res.json({ success: false, error: err.message })
  }
})

// ── POST /api/analyze-candidate — 대본/기획 내용으로 체크리스트 자동 판정 ──
// content_matrix_v3.html의 자동 플로우가 STEP4(한글 대본) 완료 직후 호출한다.
// 공통 13항목 + 해당 유형의 추가 3항목을 한번에 Claude에게 판정시켜 반환한다.
app.post('/api/analyze-candidate', async (req, res) => {
  const { type, topic, story, script } = req.body || {}
  if (!ANTHROPIC_API_KEY) return res.json({ success: false, error: 'ANTHROPIC_API_KEY 미설정 (.env.local 확인)' })
  if (!script) return res.json({ success: false, error: 'script(대본) 내용이 필요합니다' })

  const items = [...CANDIDATE_CHECKLIST_ITEMS, ...(CANDIDATE_TYPE_EXTRA_ITEMS[type] || [])]
  const itemList = items.map(it => `- ${it.key}: ${it.label}`).join('\n')

  const prompt = `다음은 서여리(20대 한국 여성 AI 버추얼 인플루언서) 채널 에피소드의 기획 내용입니다.

주제 요약: ${topic || '(없음)'}
스토리 기획: ${story || '(없음)'}
한글 대본:
${script}

아래 체크리스트 항목 각각에 대해, 위 내용이 해당 항목을 얼마나 반영하고 있는지 판단하세요.
각 항목마다 "없음"(전혀 반영 안 됨), "부분"(일부만 반영), "충분"(충분히 반영) 중 하나만 선택하세요.

항목 목록:
${itemList}

아래 형식의 JSON 객체만 출력하세요. key는 위 목록의 key를 그대로 쓰고, 다른 텍스트는 포함하지 마세요:
{"항목key": "충분", "항목key2": "부분", ...}`

  try {
    const raw = await callClaudeText(prompt, 1024)
    const clean = raw.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim()
    const parsed = JSON.parse(clean)
    const STATUS_MAP = { '없음': 'no', '부분': 'partial', '충분': 'full' }
    const checklist = {}
    items.forEach(it => { checklist[it.key] = STATUS_MAP[parsed[it.key]] || '' })
    res.json({ success: true, checklist })
  } catch (err) {
    console.error('[analyze-candidate]', err.message)
    res.json({ success: false, error: err.message })
  }
})

// ── GET/POST /api/gpoints — G포인트를 서버 경유로 공유 ───────────────────
// lib/gpoints.js는 localStorage('aca_gpoints_v1')에 저장하는데, content_matrix_v3.html
// 같은 다른 오리진(file://)에서는 localStorage를 절대 읽을 수 없어 이 엔드포인트로 중계한다.
app.get('/api/gpoints', (req, res) => {
  const gpPath = mp.statePath('gpoints.json')
  try {
    if (fs.existsSync(gpPath)) {
      res.json(JSON.parse(fs.readFileSync(gpPath, 'utf-8')))
    } else {
      res.json({})
    }
  } catch {
    res.json({})
  }
})

// 컷 단위로 updatedAt을 비교해서 더 최신 쪽만 반영하는 병합 — 예전엔 요청 바디로
// 파일을 통째로 덮어써서, 오래된 localStorage 캐시를 가진 브라우저 탭이 열리기만 해도
// 다른 곳(MCP 도구, 다른 탭)에서 이미 반영된 최신 진행상황을 지워버리는 사고가 실제로
// 두 차례 발생했다(2026-08-04, 2026-08-08 — ep4의 g1/g4 데이터 유실, 백업으로 복구함).
// episodeCode/cut 단위로 스코프를 좁혀 병합하면 클라이언트가 모르는 다른 에피소드·컷의
// 최신 데이터는 절대 건드리지 않는다.
function mergeGpointsData(existing, incoming) {
  const result = { ...existing }
  for (const epCode of Object.keys(incoming || {})) {
    const incomingEp = incoming[epCode] || {}
    const mergedEp = { ...(existing[epCode] || {}) }
    for (const cutKey of Object.keys(incomingEp)) {
      const incomingCut = incomingEp[cutKey]
      const existingCut = mergedEp[cutKey]
      if (!existingCut) { mergedEp[cutKey] = incomingCut; continue }
      const incomingTime = Date.parse(incomingCut?.updatedAt || '') || 0
      const existingTime = Date.parse(existingCut?.updatedAt || '') || 0
      // 필드 단위 병합(2026-09-25): 더 최신 쪽은 "자기가 들고 온 필드"만 덮어쓰고, 모르는 필드(g2·g3·selectedImage 등)는
      // 남긴다. 예전엔 컷을 통째로 교체해서, G1 만 아는 탭이 "전체 G1 승인"을 누르자 LF_T01 의 G2 16·G3 13·선택 이미지 15 가
      // 지워졌다(9/20 CUT17/20/21 G3 유실과 같은 계열). 승인 취소는 false 로 명시해 보내면 그대로 반영된다.
      mergedEp[cutKey] = incomingTime >= existingTime ? { ...existingCut, ...incomingCut } : { ...incomingCut, ...existingCut }
    }
    result[epCode] = mergedEp
  }
  return result
}

app.post('/api/gpoints', (req, res) => {
  const gpPath = mp.statePath('gpoints.json')
  try {
    fs.mkdirSync(path.dirname(gpPath), { recursive: true })
    const existing = fs.existsSync(gpPath) ? JSON.parse(fs.readFileSync(gpPath, 'utf-8')) : {}
    const merged = mergeGpointsData(existing, req.body || {})
    fs.writeFileSync(gpPath, JSON.stringify(merged, null, 2), 'utf-8')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── 유료 영상 API 사용 장부 (2026-09-20) — 대시보드 "이번 달 비용"·크레딧 탭 유료 배정이 읽는다 ──
// GET  /api/paid-usage/summary?month=YYYY-MM  → 월간 합계/공급자별/최근 기록 + 월 예산·잔여(원)
// POST /api/paid-usage/record   { provider, model, seconds, usd | usdPerSec, epCode?, cutNo?, clipNo?, note? }
// POST /api/paid-usage/rate     { usdKrw }
// GET  /api/paid-usage/check?estimateUsd=  → 이번 생성을 하면 월 예산을 넘는지(자동 생성 직전 가드)
const paidBudgetInfo = () => {
  try {
    const d = loadStudioState().dashboard || {}
    return { budgetKrw: Number(d.monthBudget) || 0, manualSpentKrw: Number(d.spent) || 0 }
  } catch { return { budgetKrw: 0, manualSpentKrw: 0 } }
}
app.get('/api/paid-usage/summary', (req, res) => {
  try {
    const sum = summarizeMonth(req.query.month || undefined)
    const b = paidBudgetInfo()
    res.json({ ok: true, ...sum, ...b, totalWithManualKrw: sum.totalKrw + b.manualSpentKrw, leftKrw: b.budgetKrw > 0 ? b.budgetKrw - sum.totalKrw - b.manualSpentKrw : null })
  } catch (e) { res.status(500).json({ ok: false, error: e.message }) }
})
app.post('/api/paid-usage/record', (req, res) => {
  try { res.json({ ok: true, entry: recordPaidUsage({ ...req.body, source: req.body?.source || 'manual' }) }) }
  catch (e) { res.status(400).json({ ok: false, error: e.message }) }
})
app.post('/api/paid-usage/rate', (req, res) => {
  try { res.json({ ok: true, usdKrw: setUsdKrw(req.body?.usdKrw) }) }
  catch (e) { res.status(400).json({ ok: false, error: e.message }) }
})
app.get('/api/paid-usage/check', (req, res) => {
  try { res.json({ ok: true, ...checkBudget({ estimateUsd: Number(req.query.estimateUsd) || 0, ...paidBudgetInfo() }) }) }
  catch (e) { res.status(500).json({ ok: false, error: e.message }) }
})

// ── Flow 클립 제출 (무료 경로 반자동화, 2026-09-21) ─────────────────────────────
// POST /api/flow/submit { epNum, cutNo, clipNo, prevClipPath?, model?, durationSec?, maxCredits?, dryRun?, overwrite?, profile? }
//   → scripts/flow-submit.js 를 자식 프로세스로 실행(시작 프레임·프롬프트 입력 → 검증 관문 → 생성 → 다운로드 → raw/cut_NN_clip_K.mp4)
// GET  /api/flow/job/:id  → { state: running|done|failed, steps[], result, error }
// GET  /api/flow/ready    → 전용 Chrome(main=9222, sub=9223 — ?profile=sub)에 Flow 프로젝트 탭이 열려 있는지
// Flow 화면은 프로필(계정)당 하나뿐이라 같은 프로필 안에서는 동시에 한 작업만 허용(진행 중이면 409) —
// main·sub는 서로 다른 Chrome 창이라 동시에 돌 수 있다(2026-10-15, 성준님 요청: "다른 계정 Flow 추가").
const FLOW_JOB_DIR = () => path.join(mp.runtimeDir(), 'flow-jobs')
const FLOW_PORTS = { main: 9222, sub: 9223 }
let activeFlowJobs = { main: null, sub: null } // profile → { id, child }
const flowProfileOf = (b) => (b?.profile === 'sub' ? 'sub' : 'main')
app.get('/api/flow/ready', async (req, res) => {
  const profile = req.query.profile === 'sub' ? 'sub' : 'main'
  try {
    const r = await fetch(`http://localhost:${FLOW_PORTS[profile]}/json/list`, { signal: AbortSignal.timeout(2500) })
    const tabs = await r.json()
    const flow = tabs.find(t => t.type === 'page' && String(t.url).includes('flow.google.com/project'))
    res.json({ ok: true, chrome: true, flowTab: !!flow, busy: !!activeFlowJobs[profile] })
  } catch { res.json({ ok: true, chrome: false, flowTab: false, busy: !!activeFlowJobs[profile] }) }
})
// 지금 돌고 있는 Flow 작업(있으면)의 실시간 상태 — 파이프라인 모니터 탭이 폴링해서
// "전류가 흐르는" 애니메이션을 실제 진행 상황에 맞춰 보여주는 용도(2026-10-08).
app.get('/api/flow/active', (req, res) => {
  const profile = req.query.profile === 'sub' ? 'sub' : 'main'
  const job = activeFlowJobs[profile]
  if (!job) return res.json({ ok: true, active: false })
  try {
    const sp = path.join(FLOW_JOB_DIR(), `${job.id}.status.json`)
    const st = fs.existsSync(sp) ? JSON.parse(fs.readFileSync(sp, 'utf-8')) : { steps: [] }
    res.json({ ok: true, active: true, jobId: job.id, state: st.state || 'running', steps: st.steps || [], error: st.error || null })
  } catch (e) { res.json({ ok: true, active: true, jobId: job.id, state: 'running', steps: [], error: null }) }
})
app.post('/api/flow/submit', (req, res) => {
  const b = req.body || {}
  const profile = flowProfileOf(b)
  const epNum = Number(b.epNum), cutNo = Number(b.cutNo), clipNo = Number(b.clipNo || 1)
  if (!Number.isInteger(epNum) || !Number.isInteger(cutNo) || !Number.isInteger(clipNo) || clipNo < 1) return res.status(400).json({ error: 'epNum, cutNo, clipNo(정수) 필요' })
  if (activeFlowJobs[profile]) return res.status(409).json({ error: `다른 Flow 작업이 진행 중입니다(${profile})`, jobId: activeFlowJobs[profile].id })
  if (b.prevClipPath) {
    const abs = path.resolve(String(b.prevClipPath))
    if (!abs.toLowerCase().startsWith(path.resolve(mp.DOWNLOADS).toLowerCase())) return res.status(400).json({ error: 'prevClipPath는 downloads 폴더 안이어야 합니다' })
  }
  const jobId = `flow_${Date.now()}`
  const dir = FLOW_JOB_DIR()
  fs.mkdirSync(dir, { recursive: true })
  const jobPath = path.join(dir, `${jobId}.json`)
  const job = { jobId, epNum, cutNo, clipNo, prevClipPath: b.prevClipPath || null, model: b.model || 'Omni 1.2 Flash', durationSec: Number(b.durationSec) || 8, ...(b.resolution ? { resolution: String(b.resolution) } : {}), draft: !!b.draft, ...(b.draftNo ? { draftNo: Number(b.draftNo) } : {}), ...(b.startFramePath ? { startFramePath: String(b.startFramePath) } : {}), ...(b.endFrame ? { endFrame: String(b.endFrame) } : {}), maxCredits: b.maxCredits != null ? Number(b.maxCredits) : 15, dryRun: !!b.dryRun, overwrite: !!b.overwrite, mode: b.mode === 'ingredients' ? 'ingredients' : 'frames', profile, promptOverride: b.promptOverride ? String(b.promptOverride) : '' }
  fs.writeFileSync(jobPath, JSON.stringify(job, null, 2), 'utf-8')
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'flow-submit.js'), `--job=${jobPath}`], { cwd: ROOT, stdio: 'ignore', windowsHide: true })
  activeFlowJobs[profile] = { id: jobId, child }
  child.on('exit', (code) => {
    activeFlowJobs[profile] = null
    // 스크립트가 상태 파일을 못 남기고 죽은 경우(예: 문법 오류)를 대비해 running 으로 남았으면 failed 로 표시
    try {
      const sp = path.join(dir, `${jobId}.status.json`)
      const st = fs.existsSync(sp) ? JSON.parse(fs.readFileSync(sp, 'utf-8')) : { jobId, steps: [] }
      if (st.state !== 'done' && st.state !== 'failed' && st.state !== 'cancelled') { st.state = 'failed'; st.error = st.error || `작업 프로세스가 비정상 종료됨(코드 ${code})`; fs.writeFileSync(sp, JSON.stringify(st, null, 2), 'utf-8') }
    } catch { /* noop */ }
  })
  child.on('error', (e) => { activeFlowJobs[profile] = null; try { fs.writeFileSync(path.join(dir, `${jobId}.status.json`), JSON.stringify({ jobId, state: 'failed', steps: [], error: '실행 실패: ' + e.message }), 'utf-8') } catch { /* noop */ } })
  res.json({ ok: true, jobId })
})
// POST /api/flow/image { episodeCode, cutNos:[..], count?, model?, ratio?, dryRun?, promptOverride? }  (2026-09-21)
//   → scripts/flow-image.js: Flow(Nano Banana) 이미지 모드로 컷당 N장 생성 → 02_images/cut_NN_<다음 빈 슬롯>.jpg. 진행은 /api/flow/job/:id 로 조회.
//   하루 장수 카운터·컷 간 20초 간격·프롬프트 일치 검증은 스크립트 안에서 처리. 영상 제출과 같은 Flow 화면을 쓰므로 동시에 한 작업만(409).
app.get('/api/flow/image-usage', (req, res) => {
  const profile = req.query.profile === 'sub' ? 'sub' : 'main'
  const fname = profile === 'sub' ? 'flow-image-usage-sub.json' : 'flow-image-usage.json'
  try { res.json({ ok: true, ...JSON.parse(fs.readFileSync(mp.statePath(fname), 'utf-8')) }) }
  catch { res.json({ ok: true, date: null, count: 0, lastSubmitAt: 0 }) }
})
app.post('/api/flow/image', (req, res) => {
  const b = req.body || {}
  const episodeCode = String(b.episodeCode || '').trim()
  const cutNos = Array.isArray(b.cutNos) ? b.cutNos.map(Number).filter(n => Number.isInteger(n) && n > 0) : []
  const count = Number(b.count || 2)
  if (!episodeCode || !cutNos.length) return res.status(400).json({ error: 'episodeCode, cutNos[] 필요' })
  if (!Number.isInteger(count) || count < 1 || count > 4) return res.status(400).json({ error: 'count 는 1~4' })
  if (b.model && !['Nano Banana Pro', 'Nano Banana 2', 'Nano Banana 2 Lite'].includes(b.model)) return res.status(400).json({ error: '알 수 없는 이미지 모델' })
  const profile = flowProfileOf(b)
  if (activeFlowJobs[profile]) return res.status(409).json({ error: `다른 Flow 작업이 진행 중입니다(${profile})`, jobId: activeFlowJobs[profile].id })
  const jobId = `flowimg_${Date.now()}`
  const dir = FLOW_JOB_DIR()
  fs.mkdirSync(dir, { recursive: true })
  const jobPath = path.join(dir, `${jobId}.json`)
  const job = { jobId, episodeCode, cutNos, count, model: b.model || 'Nano Banana 2', ratio: b.ratio || null, dryRun: !!b.dryRun, promptOverride: b.promptOverride || '', extraRefs: Array.isArray(b.extraRefs) ? b.extraRefs.map(String) : [], ...(Array.isArray(b.charIds) ? { charIds: b.charIds.map(String) } : {}), profile }
  fs.writeFileSync(jobPath, JSON.stringify(job, null, 2), 'utf-8')
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'flow-image.js'), `--job=${jobPath}`], { cwd: ROOT, stdio: 'ignore', windowsHide: true })
  activeFlowJobs[profile] = { id: jobId, child }
  child.on('exit', (code) => {
    activeFlowJobs[profile] = null
    try {
      const sp = path.join(dir, `${jobId}.status.json`)
      const st = fs.existsSync(sp) ? JSON.parse(fs.readFileSync(sp, 'utf-8')) : { jobId, steps: [] }
      if (st.state !== 'done' && st.state !== 'failed' && st.state !== 'cancelled') { st.state = 'failed'; st.error = st.error || `작업 프로세스가 비정상 종료됨(코드 ${code})`; fs.writeFileSync(sp, JSON.stringify(st, null, 2), 'utf-8') }
    } catch { /* noop */ }
  })
  child.on('error', (e) => { activeFlowJobs[profile] = null; try { fs.writeFileSync(path.join(dir, `${jobId}.status.json`), JSON.stringify({ jobId, state: 'failed', steps: [], error: '실행 실패: ' + e.message }), 'utf-8') } catch { /* noop */ } })
  res.json({ ok: true, jobId })
})
// ── 음성 검수(발음·애드립) 결과 조회 — scripts/voice-qa.js / flow-submit.js 가 downloads/state/voice-qa.json 에 기록 (2026-09-21) ──
// GET /api/voice-qa?episodeCode=IG_R04[&cutNo=2] → { ok, results: { [cutNo]: { [클립파일]: { verdict, ratio, heard, expected, flags[] } } } }
// POST /api/voice-qa/run { episodeCode, cutNo } → 그 컷의 raw 클립(cut_NN_clip_K.mp4)을 검수하고 결과 저장·반환(클립당 음성 인식 1회)
app.post('/api/voice-qa/run', async (req, res) => {
  try {
    const episodeCode = String(req.body?.episodeCode || ''), cutNo = Number(req.body?.cutNo)
    if (!episodeCode || !Number.isInteger(cutNo)) return res.status(400).json({ ok: false, error: 'episodeCode, cutNo 필요' })
    const state = loadStudioState()
    const ep = Object.values(state.episodes || {}).find(e => e.episode?.code === episodeCode)
    const cut = (ep?.cuts || []).find(c => c.no === cutNo)
    if (!cut) return res.status(404).json({ ok: false, error: '컷을 찾지 못했습니다' })
    const apiKey = process.env.ELEVENLABS_API_KEY || JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'studio-secrets.json'), 'utf-8')).apiKeys?.elevenLabs
    if (!apiKey) return res.status(400).json({ ok: false, error: 'ElevenLabs API 키 없음' })
    const rawDir = path.join(mp.makingDir(episodeCode), 'raw')
    const re = new RegExp(`^cut_${String(cutNo).padStart(2, '0')}_clip_(\\d+)\\.mp4$`, 'i')
    const files = (fs.existsSync(rawDir) ? fs.readdirSync(rawDir) : []).filter(f => re.test(f)).sort()
    const seen = new Set()
    const uniq = files.filter(f => { const sz = fs.statSync(path.join(rawDir, f)).size; if (seen.has(sz)) return false; seen.add(sz); return true })
    if (!uniq.length) return res.status(404).json({ ok: false, error: `raw 폴더에 cut_${String(cutNo).padStart(2, '0')}_clip_*.mp4 가 없습니다` })
    const qaPath = mp.statePath('voice-qa.json'), all = loadQa(qaPath)
    const out = {}
    for (const f of uniq) {
      const r = await checkClip({ videoPath: path.join(rawDir, f), expected: cut.dialogue || '', apiKey, partial: uniq.length > 1 })
      ;((all[episodeCode] ||= {})[cutNo] ||= {})[f] = r
      out[f] = r
    }
    saveQa(qaPath, all)
    res.json({ ok: true, results: out })
  } catch (e) { res.status(500).json({ ok: false, error: e.message }) }
})
app.get('/api/voice-qa', (req, res) => {
  try {
    const all = JSON.parse(fs.readFileSync(mp.statePath('voice-qa.json'), 'utf-8'))
    const ep = String(req.query.episodeCode || '')
    let r = ep ? (all[ep] || {}) : all
    if (ep && req.query.cutNo) r = { [req.query.cutNo]: r[req.query.cutNo] || {} }
    res.json({ ok: true, results: r })
  } catch { res.json({ ok: true, results: {} }) }
})
app.post('/api/flow/cancel', (req, res) => {
  const id = String(req.body?.jobId || '').replace(/[^\w-]/g, '')
  const matches = (p) => activeFlowJobs[p]?.id === id
  if (!id || (!matches('main') && !matches('sub'))) return res.status(404).json({ error: '진행 중인 해당 작업이 없습니다' })
  try { fs.writeFileSync(path.join(FLOW_JOB_DIR(), `${id}.cancel`), '1', 'utf-8'); res.json({ ok: true }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})
app.get('/api/flow/job/:id', (req, res) => {
  const id = String(req.params.id).replace(/[^\w-]/g, '')
  const sp = path.join(FLOW_JOB_DIR(), `${id}.status.json`)
  const stillActive = activeFlowJobs.main?.id === id || activeFlowJobs.sub?.id === id
  if (!fs.existsSync(sp)) return res.json({ ok: true, state: stillActive ? 'running' : 'unknown', steps: [], result: null, error: null })
  try { res.json({ ok: true, ...JSON.parse(fs.readFileSync(sp, 'utf-8')) }) } catch { res.json({ ok: true, state: 'running', steps: [] }) }
})

// ── POST /api/check-tool-credits — flow/pixverse-automation.js --check-credits 실행 후 파싱된 잔여 크레딧 반환 ──
// 이미 로그인돼 있는 전용 프로필 Chrome(9222/9223, --user-data-dir 필요, Chrome 136+ 정책)에
// CDP로 붙어서 화면을 읽어옴 — Chrome이 안 떠 있으면 실패 응답.
const CREDIT_CHECK_SCRIPTS = { flow: 'flow-automation.js', pixverse: 'pixverse-automation.js' }
app.post('/api/check-tool-credits', (req, res) => {
  const tool = CREDIT_CHECK_SCRIPTS[req.body?.tool] ? req.body.tool : 'flow'
  const profile = req.body?.profile === 'sub' ? 'sub' : 'main'
  const scriptPath = path.join(ROOT, 'scripts', CREDIT_CHECK_SCRIPTS[tool])
  const args = [scriptPath, '--check-credits', ...(profile === 'sub' ? ['--profile=sub'] : [])]

  const proc = spawn(process.execPath, args, { cwd: ROOT, env: process.env })
  let out = '', err = '', settled = false

  // 안전장치: Chrome이 멈춰있거나 예상 못한 화면 상태(로그인 대기 등)로 무한정 안 끝나는 경우 대비.
  // 정상적으로는 몇 초~수십 초면 끝나는 작업이라 45초로 충분히 여유를 둠.
  const timer = setTimeout(() => {
    if (settled) return
    settled = true
    proc.kill('SIGKILL')
    res.status(504).json({ ok: false, error: '45초 안에 응답이 없어 중단했습니다 (Chrome이 멈춰있거나 응답 없는 상태일 수 있음)' })
  }, 45000)

  proc.stdout.on('data', c => { out += c.toString() })
  proc.stderr.on('data', c => { err += c.toString() })

  proc.on('close', () => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    const m = out.match(/CREDIT_RESULT:(\{.*\})/)
    if (m) {
      try {
        const data = JSON.parse(m[1])
        if (data.remaining != null) return res.json({ ok: true, ...data })
        return res.status(422).json({ ok: false, error: '화면에서 크레딧 숫자를 못 찾음', ...data, log: out.slice(-1500) })
      } catch {}
    }
    res.status(500).json({ ok: false, error: `${tool}-automation 실행 결과 파싱 실패`, log: out.slice(-1500), stderr: err.slice(-500) })
  })

  proc.on('error', e => {
    if (settled) return
    settled = true
    clearTimeout(timer)
    res.status(500).json({ ok: false, error: `실행 실패: ${e.message}` })
  })
})

// ── GET /api/credits-status — G4(Flow) 크레딧 현황 조회 전용. studio-run-g4가 내부적으로
// 쓰는 두 소스(사람이 마지막으로 확인/입력한 studio-state.json의 creditTracker.main.flow.remaining
// + 오늘 자동화가 실제로 쓴 만큼을 세는 credit-usage-today.json)를 그대로 합쳐서 보여준다.
// costPerCut/available/canRun 계산은 studio-run-g4와 완전히 동일한 공식(포인트 단위로 통일).
// (2026-08-17 신규, 같은 날 costPerCut 단위 불일치 발견 후 수정.)
app.get('/api/credits-status', (req, res) => {
  const state = loadStudioState()
  const flowCredit = state.creditTracker?.main?.flow || {}
  const confirmed = flowCredit.remaining ?? 0
  const costPerCut = flowCredit.costPerCut || 12
  const usedToday = getUsedCount('main', 'flow')
  const usedTodayPoints = usedToday * costPerCut
  const available = confirmed - usedTodayPoints
  res.json({
    date: new Date().toISOString().slice(0, 10),
    main: {
      flow: {
        confirmed,
        costPerCut,
        usedToday,
        usedTodayPoints,
        available,
        canRun: available >= costPerCut,
      },
    },
  })
})

// ── POST /api/save-video-prompts — video-prompts.json 에피소드별 저장 ────────
app.post('/api/save-video-prompts', (req, res) => {
  const { epNum, prompts } = req.body
  if (!epNum || !Array.isArray(prompts)) return res.status(400).json({ error: 'epNum, prompts[] 필요' })
  const dir  = mp.videoDir(epNum)
  const dest = path.join(dir, 'video-prompts.json')
  try {
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(dest, JSON.stringify(prompts, null, 2), 'utf-8')
    res.json({ success: true, path: dest, count: prompts.length })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/build-edit-intent — 대본 필드(SH/CA/AT/MD) → 컷별 켄번스 편집 의도 ──
// 순수 로직(외부 AI 호출 없음). 결과는 editMeta의 각 컷 editIntent에 들어가고,
// run-cutter.js가 이중 모션 가드(motionBaked) 다음 우선순위로 이걸 읽어 켄번스를 정한다.
// 켄번스 값은 run-cutter의 내부 효과명으로 통일: zoomIn/zoomOut/leftToRight/
// rightToLeft/topToBottom/bottomToTop/none/random.
const EI_KB_ALIAS = { pan_right: 'leftToRight', pan_left: 'rightToLeft', pan_up: 'bottomToTop', pan_down: 'topToBottom', zoom_in: 'zoomIn', zoom_out: 'zoomOut' }
function resolveKenburns(cut) {
  // SH/CA는 "SH_MCU → SH_CU"처럼 전환형이면 끝값, AT는 "AT_SD_01 + AT_EM_01"처럼 복수
  const last = s => String(s || '').split(/\s*(?:→|->|—>|>|~|,)\s*/).map(x => x.trim()).filter(Boolean).pop() || ''
  const list = s => String(s || '').split(/[+,\s]+/).map(x => x.trim().toUpperCase()).filter(Boolean)
  const SH = last(cut.SH).toUpperCase()
  const CA = last(cut.CA).toUpperCase()
  const ATs = list(cut.AT)
  const MD = last(cut.MD).toUpperCase()
  const norm = (kb, reason) => ({ kenburns: EI_KB_ALIAS[kb] || kb, reason })

  // 1순위: 카메라 움직임 명시
  if (CA === 'CA_ZI') return norm('zoomIn', 'CA_ZI')
  if (CA === 'CA_PS') return norm('zoomIn', 'CA_PS')
  if (CA === 'CA_PAN') return norm('leftToRight', 'CA_PAN')
  if (CA === 'CA_TLD') return norm('topToBottom', 'CA_TLD')
  if (CA === 'CA_TR' && ATs.includes('AT_MW_01')) return norm('pan_right', 'CA_TR+AT_MW_01')
  if (CA === 'CA_TR') return norm('leftToRight', 'CA_TR')

  // 2순위: 샷 사이즈 + 감정/동작
  if (SH === 'SH_ECU' || SH === 'SH_CU') return norm('zoomIn', SH)
  if (SH === 'SH_MCU') {
    if (MD === 'MD_DRM' || MD === 'MD_SAD') return norm('bottomToTop', `SH_MCU+${MD}`)
    return norm('zoomIn', `SH_MCU+${MD || 'default'}`)
  }
  if (SH === 'SH_MS' || SH === 'SH_FS') {
    if (ATs.includes('AT_MW_01')) return norm('pan_right', `${SH}+AT_MW_01`)
    return norm('zoomOut', `${SH}+static`)
  }
  if (SH === 'SH_WS') return norm('leftToRight', 'SH_WS')

  // 샷이 안 잡혔을 때 감정 코드로 보정
  if (ATs.some(a => a.startsWith('AT_EM'))) return norm('zoomIn', 'AT_EM')

  return norm('random', 'fallback')
}
app.post('/api/build-edit-intent', (req, res) => {
  const cuts = Array.isArray(req.body?.cuts) ? req.body.cuts : null
  if (!cuts) return res.status(400).json({ error: 'cuts 배열 필요' })
  res.json({
    cuts: cuts.map(c => ({
      cutNo: c.cutNo,
      editIntent: { ...resolveKenburns(c), source: [c.SH, c.CA, c.AT, c.MD].filter(Boolean).join(' ') || null },
    })),
  })
})

// ── POST /api/save-edit-meta — yeori_edit_meta.json 서버 저장 ─────────────
app.post('/api/save-edit-meta', (req, res) => {
  const metaPath = mp.editMetaPath()
  try {
    fs.mkdirSync(path.dirname(metaPath), { recursive: true })
    fs.writeFileSync(metaPath, JSON.stringify(req.body, null, 2), 'utf-8')
    res.json({ ok: true, path: metaPath })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/checkup-layout — 체크업 탭 "배치 전용" 순서/갭 오버라이드 저장 ──
// 대본 본문(studio-state cuts)이나 editMeta의 다른 필드는 건드리지 않고, 각 컷의
// order/gapAfterSec만 patch한다 — run-cutter.js가 이 값으로 캡컷 배치 순서·간격을 정하고,
// 체크업 탭 자신도 같은 값으로 재생 순서를 정렬한다(2026-09-13, Tier2).
//   body: { order?: [cutNo,...] 새 순서 전체 배열, gaps?: { [cutNo]: gapAfterSec } }
app.post('/api/checkup-layout', (req, res) => {
  const { order, gaps } = req.body || {}
  const metaPath = mp.editMetaPath()
  try {
    const em = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf-8')) : []
    const list = Array.isArray(em) ? em : []
    const byCutNo = new Map(list.map(m => [String(Number(m.cutNo)), m]))

    if (Array.isArray(order)) {
      order.forEach((cutNo, idx) => {
        const key = String(Number(cutNo))
        let m = byCutNo.get(key)
        if (!m) { m = { cutNo: String(cutNo).padStart(2, '0') }; list.push(m); byCutNo.set(key, m) }
        m.order = idx
      })
    }
    if (gaps && typeof gaps === 'object') {
      for (const [cutNo, gapAfterSec] of Object.entries(gaps)) {
        const key = String(Number(cutNo))
        let m = byCutNo.get(key)
        if (!m) { m = { cutNo: String(cutNo).padStart(2, '0') }; list.push(m); byCutNo.set(key, m) }
        m.gapAfterSec = Number(gapAfterSec) || 0
      }
    }

    fs.mkdirSync(path.dirname(metaPath), { recursive: true })
    fs.writeFileSync(metaPath, JSON.stringify(list, null, 2), 'utf-8')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/checkup-effect — 체크업 효과 사이드바 켄번스 적용 ────────────
// /api/checkup-layout과 동일한 byCutNo upsert 패턴 — editMeta.json의 editIntent만 patch.
// run-cutter.js가 이미 editIntent.kenburns를 motionBaked 다음 우선순위로 읽으므로, 이 patch
// 하나만으로 다음 CapCut 배치부터 바로 반영된다(2026-09-13, Tier3).
app.post('/api/checkup-effect', (req, res) => {
  const { cutNo, kenburns } = req.body || {}
  if (cutNo == null) return res.status(400).json({ error: 'cutNo 필요' })
  const metaPath = mp.editMetaPath()
  try {
    const em = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf-8')) : []
    const list = Array.isArray(em) ? em : []
    const key = String(Number(cutNo))
    let m = list.find(x => String(Number(x.cutNo)) === key)
    if (!m) { m = { cutNo: String(cutNo).padStart(2, '0') }; list.push(m) }
    m.editIntent = { kenburns: kenburns || 'none', source: 'checkup-manual' }

    fs.mkdirSync(path.dirname(metaPath), { recursive: true })
    fs.writeFileSync(metaPath, JSON.stringify(list, null, 2), 'utf-8')
    res.json({ ok: true, editIntent: m.editIntent })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET/POST /api/checkup-timeline — 체크업 "타임라인 편집"(Tier3) 클립 상태 ──
// editMeta.json(cutNo 1:1, 실제 CapCut 배치용)과 완전히 분리된 미리보기 전용 레이어.
// 분할된 클립도 같은 sourceCutNo를 공유할 수 있어 cutNo 1:1 가정을 깨지 않고 저장 가능하다.
// epNum으로 키를 나눠 여러 에피소드를 오가도 서로 안 섞인다(editMeta.json은 전역 단일이라 다름).
// 지금 실제 컷 파일들 기준으로 "컷당 1클립" 기본 구성을 새로 만든다 — 저장된 게 전혀 없을 때,
// 또는 force=1로 재생성을 명시적으로 요청받았을 때 공용으로 쓴다.
function buildFreshCheckupClips(epNum, ep) {
  const videoDir = mp.videoDir(epNum)
  const videoFiles = (() => { try { return fs.readdirSync(videoDir) } catch { return [] } })()
  const cuts = (ep.cuts || []).slice().sort((a, b) => a.no - b.no)
  const clips = []
  let order = 0
  for (const c of cuts) {
    const p = String(c.no).padStart(2, '0')
    const savedFile = videoFiles.find(f => new RegExp(`^cut_${p}(_final|_overlay)?\\.mp4$`, 'i').test(f))
    if (!savedFile) continue
    const probed = mp.probeMedia(path.join(videoDir, savedFile), true)
    clips.push({
      clipId: `c-${epNum}-${p}-a`, sourceCutNo: c.no, sourceFile: savedFile,
      trimInSec: 0, trimOutSec: probed.durationUs / 1000000, effect: null, order: order++,
    })
  }
  return clips
}
app.get('/api/checkup-timeline', (req, res) => {
  const { epNum, force } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  const tlPath = mp.checkupTimelinePath()
  try {
    const { ep } = findEpisodeByNumOrThrow(epNum)
    const all = fs.existsSync(tlPath) ? JSON.parse(fs.readFileSync(tlPath, 'utf-8')) : {}
    const saved = all[String(epNum)]
    if (saved?.clips?.length && force !== '1') {
      // 저장된 편집본이 실제 현재 컷 파일들과 얼마나 어긋났는지 — "조용히 옛날 걸 계속 보여주는"
      // 사고를 막기 위한 탐지(2026-10-10, LF_T01 실측: 9/15에 저장된 10클립짜리 스냅샷이 지금의
      // 23컷 중 13개를 아예 빼먹은 채로, trimOutSec도 그때 길이 그대로 계속 내려오고 있었다 —
      // 체크업 타임라인이 실제 영상 내용과 안 맞아 보이던 신고의 근본 원인).
      const videoDir = mp.videoDir(epNum)
      const videoFiles = (() => { try { return fs.readdirSync(videoDir) } catch { return [] } })()
      const currentPlayableNos = new Set((ep.cuts || []).filter((c) => {
        const p = String(c.no).padStart(2, '0')
        return videoFiles.some((f) => new RegExp(`^cut_${p}(_final|_overlay)?\\.mp4$`, 'i').test(f))
      }).map((c) => c.no))
      const savedNos = new Set(saved.clips.map((c) => c.sourceCutNo))
      const missingCuts = [...currentPlayableNos].filter((n) => !savedNos.has(n))
      let durDriftCuts = []
      for (const c of saved.clips) {
        const p = String(c.sourceCutNo).padStart(2, '0')
        const f = videoFiles.find((vf) => new RegExp(`^cut_${p}(_final|_overlay)?\\.mp4$`, 'i').test(vf))
        if (!f) { durDriftCuts.push(c.sourceCutNo); continue }
        try {
          const probed = mp.probeMedia(path.join(videoDir, f), true)
          const actual = probed.durationUs / 1000000
          if (Math.abs(actual - c.trimOutSec) > 1.5) durDriftCuts.push(c.sourceCutNo)
        } catch { /* 프로브 실패는 드리프트 판정에서 제외 */ }
      }
      const stale = missingCuts.length > 0 || durDriftCuts.length > 0
      return res.json({
        clips: saved.clips, updatedAt: saved.updatedAt,
        stale, missingCuts, durDriftCuts: [...new Set(durDriftCuts)],
      })
    }

    const clips = buildFreshCheckupClips(epNum, ep)
    if (force === '1') {
      all[String(epNum)] = { updatedAt: new Date().toISOString(), clips }
      fs.mkdirSync(path.dirname(tlPath), { recursive: true })
      fs.writeFileSync(tlPath, JSON.stringify(all, null, 2), 'utf-8')
    }
    res.json({ clips, updatedAt: force === '1' ? new Date().toISOString() : null, stale: false, missingCuts: [], durDriftCuts: [] })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})
app.post('/api/checkup-timeline', (req, res) => {
  const { epNum, clips } = req.body || {}
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  if (!Array.isArray(clips)) return res.status(400).json({ error: 'clips 배열 필요' })
  const tlPath = mp.checkupTimelinePath()
  try {
    const all = fs.existsSync(tlPath) ? JSON.parse(fs.readFileSync(tlPath, 'utf-8')) : {}
    all[String(epNum)] = { updatedAt: new Date().toISOString(), clips }
    fs.mkdirSync(path.dirname(tlPath), { recursive: true })
    fs.writeFileSync(tlPath, JSON.stringify(all, null, 2), 'utf-8')
    res.json({ ok: true })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/checkup-waveform — 체크업 타임라인 클립 오디오 파형(Tier4) ──
// cutNo 소스 파일(cut_NN.mp4) 기준 파형 — 트림된 조각들은 프론트에서 같은 배열을
// trimIn/trimOut 비율로 슬라이스해서 재사용(서버는 컷당 1번만 계산).
app.get('/api/checkup-waveform', (req, res) => {
  const { epNum, cutNo } = req.query
  if (!epNum || !cutNo) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const videoDir = mp.videoDir(epNum)
    const files = fs.readdirSync(videoDir)
    const p = String(cutNo).padStart(2, '0')
    const savedFile = files.find(f => new RegExp(`^cut_${p}(_final|_overlay)?\\.mp4$`, 'i').test(f))
    if (!savedFile) return res.status(404).json({ error: `cut_${p}.mp4 없음` })
    const { peaks, ok } = getWaveformPeaks(path.join(videoDir, savedFile))
    res.json({ peaks, ok })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/checkup-filmstrip — 체크업 타임라인 클립 실제 프레임 스냅샷(Tier5) ──
// startFrame(G2 승인 이미지 1장)을 늘려서 배경으로 쓰면 클립이 넓어질수록 장면 변화를
// 구별할 수 없다는 피드백(2026-09-13) — cutNo 소스 파일에서 1초 간격 프레임을 실제로 뽑아
// URL 배열로 반환. 트림된 조각은 프론트에서 같은 배열을 trimIn/trimOut 비율로 슬라이스.
app.get('/api/checkup-filmstrip', (req, res) => {
  const { epNum, cutNo } = req.query
  if (!epNum || !cutNo) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const videoDir = mp.videoDir(epNum)
    const files = fs.readdirSync(videoDir)
    const p = String(cutNo).padStart(2, '0')
    const savedFile = files.find(f => new RegExp(`^cut_${p}(_final|_overlay)?\\.mp4$`, 'i').test(f))
    if (!savedFile) return res.status(404).json({ error: `cut_${p}.mp4 없음` })
    const { frames, ok } = getFilmstripFrames(path.join(videoDir, savedFile))
    res.json({ frames: frames.map(f => `http://localhost:3001${mp.toMediaUrl(f)}`), ok })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/checkup-bgm-preview — 체크업 탭 "BGM 미리듣기"(2026-11-18, 성준님 요청: "컷 장면
// 전개와 잘 맞는 곡인지, 부분 음량 조절 연출 검토 등 체크할 수 있는 마지막 단계") ──
// 실제 최종조립(reelFinalize.js)이 쓰는 것과 같은 우선순위: ①이 에피소드로 이미 한 번이라도
// G5를 돌렸으면 그때 쓴 곡을 그대로(가장 정확 — "재합성 때도 같은 곡 유지" 규칙과 동일,
// finalDir/{code}_finalize.json) ②아니면 selectBgm 단일곡 추천(allowGenerate:false — 유료
// ElevenLabs 생성은 여기서 절대 안 함, [[feedback_confirm_before_costly_generation]]).
// selectMultiSectionBgm(2구간 크로스페이드)은 호출할 때마다 ffmpeg로 새 remix 파일을 만들어내는
// 비용이 있어 미리듣기엔 안 씀 — "지금 선곡 기준으로 판단"이면 충분하고, 정확한 2구간 결합은
// 실제 최종본에서만 들어도 된다. _bgm.gainSegments(구간별 수동 음량, reelFinalize.js가 이미
// 읽고 있었지만 지금까지 UI가 없었음)도 같이 돌려줘 CheckupTab이 바로 편집할 수 있게 한다.
app.get('/api/checkup-bgm-preview', async (req, res) => {
  const { epNum } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const cuts = resolveEpisodeCuts(ep, code)
    const durSec = cuts.reduce((sum, c) => sum + (Number(c.duration) || 6), 0)
    const ov = loadReelOverrides(code)
    const gainSegments = Array.isArray(ov._bgm?.gainSegments) ? ov._bgm.gainSegments : []

    let bgmAbs = null, title = '', reason = '', tags = [], source = 'none'
    try {
      const prev = JSON.parse(fs.readFileSync(path.join(mp.finalDir(epNum), `${code}_finalize.json`), 'utf-8'))
      const name = prev.bgmFile || (String(prev.bgm || '').match(/^BGM:\s*(.+?)\s*\(/) || [])[1]
      if (name) {
        const root = mp.bgmFile('')
        const hit = path.isAbsolute(name) ? name : fs.readdirSync(root, { recursive: true }).map((f) => path.join(root, f)).find((f) => path.basename(f) === path.basename(name))
        if (hit && fs.existsSync(hit)) { bgmAbs = hit; title = path.basename(hit); reason = '이전 최종본과 같은 곡(재합성 시 유지됨)'; source = 'prev-finalize' }
      }
    } catch { /* 이전 최종본 없음 — 아래 추천으로 */ }
    if (!bgmAbs) {
      const { selectBgm } = await import('./lib/bgmSelect.js')
      const sel = await selectBgm({ code, cuts, durSec, allowGenerate: false, onLog: () => {} })
      tags = sel.tags || []
      reason = sel.reason || ''
      if (sel.source !== 'none' && sel.file) {
        const f = mp.bgmFile(sel.file)
        if (fs.existsSync(f)) { bgmAbs = f; title = sel.title; source = sel.source }
      }
    }
    res.json({
      ok: true, source, title, reason, tags, gainSegments, durSec,
      url: bgmAbs ? `http://localhost:3001${mp.toMediaUrl(bgmAbs)}` : null,
    })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── POST /api/confirm-image — G2 승인 이미지를 표준명(cut_NN.jpg)으로 저장 ──
app.post('/api/confirm-image', (req, res) => {
  const { ep, cutNo, imageUrl, instaContent, instaNum } = req.body
  if (!ep || !cutNo || !imageUrl) return res.status(400).json({ error: 'ep, cutNo, imageUrl 필요' })
  const padded  = String(cutNo).padStart(2, '0')
  const flowDir = mp.imagesDir(ep)
  try {
    fs.mkdirSync(flowDir, { recursive: true })
    const srcPath  = path.join(MEDIA_ROOT, imageUrl.replace(/^\//, ''))
    const destPath = path.join(flowDir, `cut_${padded}.jpg`)
    if (srcPath !== destPath) fs.copyFileSync(srcPath, destPath)

    // video-automation.js(G4)는 인스타 라우팅을 모르고 항상 downloads/flow/ep{N}/project_url.txt만
    // 본다 — G2 이미지가 실제로 만들어진 downloads/insta/{content}/{num}/의 Flow 프로젝트와
    // 전혀 다른(예전/무관한) 프로젝트로 G4가 연결돼버리는 사고가 있었다(2026-08-23 실측:
    // 레퍼런스 이미지도 없는 예전 프로젝트로 영상 생성을 시도할 뻔함). G2가 실제로 쓴 프로젝트를
    // 표준 위치로도 복사해서 G4가 항상 같은 프로젝트를 쓰게 한다.
    if (instaContent && instaNum) {
      const instaMarker = path.join(instaDir(instaContent, instaNum), 'project_url.txt')
      if (fs.existsSync(instaMarker)) {
        fs.copyFileSync(instaMarker, path.join(flowDir, 'project_url.txt'))
      }
    }

    res.json({ ok: true, saved: `cut_${padded}.jpg` })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/scan-images — 기존 생성 이미지 재조회 ──────────────
// /api/scan-media와 동일한 이유로 instaContent/instaNum이 오면 downloads/insta/{content}/{num}/을
// 스캔한다 — 안 보내면 예전처럼 downloads/flow/ep{N}/ 그대로(레거시 에피소드 회귀 없음).
app.get('/api/scan-images', (req, res) => {
  const { ep, instaContent, instaNum, episodeCode } = req.query
  if (!ep) return res.status(400).json({ error: 'ep 파라미터 필요' })
  const useInsta = instaContent && instaNum
  const epDir = useInsta ? instaDir(instaContent, instaNum, INSTA_SUBDIR[instaContent]) : mp.imagesDir(ep)
  const urlPrefix = mp.toMediaUrl(epDir)
  if (!fs.existsSync(epDir)) return res.json({ images: [] })

  // 사람이 스튜디오 탭에서 실제로 고른 이미지(gpoints.json의 selectedImage)가 있으면
  // 그 파일을 cut별 목록 맨 앞으로 — VideoTab.jsx가 images.find(cutNo===...)로 첫 매치를
  // 그대로 쓰기 때문에, 이게 없으면 알파벳순 첫 파일(_a)이 사람의 실제 선택(_b 등)을
  // 무시하고 영상 생성에 쓰이는 사고로 이어진다(2026-08-23 실측: cut_04_b.jpeg를 G2
  // 승인했는데 cut_04_a.jpg로 생성될 뻔함).
  let selectedByCut = {}
  if (episodeCode) {
    const gpEpData = loadGpointsFile()[episodeCode] || {}
    Object.entries(gpEpData).forEach(([cutKey, v]) => {
      const m = cutKey.match(/^cut_(\d+)$/)
      if (m && v?.selectedImage) selectedByCut[parseInt(m[1], 10)] = v.selectedImage
    })
  }

  const filesByCut = {}
  fs.readdirSync(epDir).sort().forEach(file => {
    // cut_NN.jpg / cut_NN_a.jpg / cut_NN_b2.png … 슬롯 이름은 [a-z0-9] 1~2자 허용
    const m = file.match(/^cut_(\d+)(?:_[a-z0-9]{1,2})?\.(jpg|jpeg|png|webp)$/i)
    if (m) {
      const cutNo = parseInt(m[1], 10)
      ;(filesByCut[cutNo] ??= []).push(file)
    }
  })
  const images = []
  Object.entries(filesByCut).forEach(([cutNo, files]) => {
    const preferred = selectedByCut[cutNo]
    const ordered = (preferred && files.includes(preferred))
      ? [preferred, ...files.filter(f => f !== preferred)]
      : files
    ordered.forEach(file => images.push({ cutNo: parseInt(cutNo, 10), url: `${urlPrefix}/${file}` }))
  })
  res.json({ images })
})

// ── GET /api/image-meta — genImageForCut이 남긴 진단용 사이드카(.meta.json) 조회 ──────────
// rel: /downloads/ 다음의 상대경로(이미지 자체의 url에서 그대로 추출 가능). 이미지 확장자를
// .meta.json으로 바꿔 같은 디렉토리에서 찾는다. Flow/수동업로드 이미지는 사이드카가 없으므로
// meta:null로 "진단 정보 없음"을 구분해서 알려준다(에러로 취급하지 않음).
app.get('/api/image-meta', (req, res) => {
  const rel = req.query.rel
  if (!rel || typeof rel !== 'string') return res.status(400).json({ error: 'rel 파라미터 필요' })
  const abs = path.resolve(mp.DOWNLOADS, '.' + path.sep + rel)
  if (!abs.startsWith(path.resolve(mp.DOWNLOADS) + path.sep)) return res.status(400).json({ error: '잘못된 경로' })
  const metaAbs = abs.replace(/\.(jpg|jpeg|png|webp)$/i, '.meta.json')
  if (!fs.existsSync(metaAbs)) return res.json({ meta: null })
  try {
    res.json({ meta: JSON.parse(fs.readFileSync(metaAbs, 'utf-8')) })
  } catch (e) {
    res.status(500).json({ error: e.message })
  }
})

// ── POST /api/upload-cut-image — "드래그 배정" 화면에서 파일 1개를 특정 컷의 후보(A/B/C...)로 저장 ──
// Flow가 만드는 A/B 후보와 같은 자리(cut_NN_a/_b)에 저장한다. /api/scan-media(스튜디오 탭이
// 실제 첫 렌더에서 쓰는 스캔, 위 2231행)는 `_[a-z0-9]{1,2}` 전부를 인식해 A/B를 넘는 슬롯도
// 새로고침 후 그대로 남는다(제너레이션 재시도 keepExisting 경로의 a~f 슬롯과 동일 패턴,
// 2457행 근처) — 그래서 여기도 a~z로 열어 둔다. 2026-10-15: 연출의도 채점 기능에 맞춰
// 3장 이상 후보 비교(가로/세로 스크롤 레이아웃)를 지원하며 이 제한을 없앰.
app.post('/api/upload-cut-image', (req, res) => {
  const { ep, cutNo, ext, instaContent, instaNum } = req.query
  if (!ep || !cutNo) return res.status(400).json({ error: 'ep, cutNo 필요' })
  const useInsta = instaContent && instaNum
  const dir = useInsta ? instaDir(instaContent, instaNum, INSTA_SUBDIR[instaContent]) : mp.imagesDir(ep)
  fs.mkdirSync(dir, { recursive: true })
  const padded = String(cutNo).padStart(2, '0')
  const safeExt = (String(ext || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').replace('jpeg', 'jpg')) || 'jpg'

  const used = new Set()
  let existing = []
  try { existing = fs.readdirSync(dir) } catch { /* noop */ }
  for (const f of existing) {
    const m = f.match(new RegExp(`^cut_${padded}(?:_([a-z]))?\\.[a-z0-9]+$`, 'i'))
    if (m) used.add((m[1] || 'a').toLowerCase())
  }
  const SLOT_LETTERS = 'abcdefghijklmnopqrstuvwxyz'
  const slot = [...SLOT_LETTERS].find(s => !used.has(s))
  if (!slot) return res.status(409).json({ error: `CUT ${cutNo}에 후보 이미지 슬롯이 가득 찼습니다(a~z). 기존 이미지를 먼저 정리해주세요.` })

  const destPath = path.join(dir, `cut_${padded}_${slot}.${safeExt}`)
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('error', () => res.status(400).json({ error: '업로드 스트림 오류' }))
  req.on('end', () => {
    const buf = Buffer.concat(chunks)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })
    try {
      fs.writeFileSync(destPath, buf)
      ensureThumbnail(dir, path.basename(destPath))
      const urlPrefix = mp.toMediaUrl(dir)
      res.json({ success: true, file: path.basename(destPath), slot, url: `${urlPrefix}/${path.basename(destPath)}` })
    } catch (e) {
      res.status(500).json({ error: e.message })
    }
  })
})

// ── POST /api/delete-cut-image — 스튜디오 탭 이미지 카드의 ✕ ─────────────────
// 예전엔 ✕가 화면 state 에서만 빼고 디스크 파일은 그대로 둬서, 탭 재진입/에피소드 전환 때
// /api/scan-media 가 그 파일을 다시 읽어와 "지웠는데 되살아나는" 현상이 났다(2026-09-23 IG_R04
// CUT2 실측). 디렉터리 결정은 upload-cut-image 와 동일(인스타 콘텐츠면 instaDir). 완전 삭제 대신
// 같은 폴더의 _trash/ 로 옮겨 되돌릴 수 있게 하고, gpoints 선택본이었으면 선택·G2 를 해제한다.
app.post('/api/delete-cut-image', (req, res) => {
  const { ep, cutNo, file, instaContent, instaNum, episodeCode } = req.body || {}
  if (!ep || cutNo == null || !file) return res.status(400).json({ ok: false, error: 'ep, cutNo, file 필요' })
  const p = String(cutNo).padStart(2, '0')
  if (!new RegExp(`^cut_${p}(?:_[a-z0-9]{1,2})?\\.(jpe?g|png|webp)$`, 'i').test(file)) {
    return res.status(400).json({ ok: false, error: `CUT ${cutNo} 이미지 파일명이 아닙니다: ${file}` })
  }
  const useInsta = instaContent && instaNum
  const dir = useInsta ? instaDir(instaContent, instaNum, INSTA_SUBDIR[instaContent]) : mp.imagesDir(ep)
  const abs = path.join(dir, file)
  if (!fs.existsSync(abs)) return res.json({ ok: true, deleted: null, note: '디스크에 파일 없음(화면에서만 제거)' })
  try {
    const trashDir = path.join(dir, '_trash')
    fs.mkdirSync(trashDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-')
    const trashed = file.replace(/(\.[a-z0-9]+)$/i, `.${stamp}$1`)
    fs.renameSync(abs, path.join(trashDir, trashed))
    if (episodeCode) {
      const gData = loadGpointsFile()
      const cd = gData[episodeCode]?.[`cut_${parseInt(cutNo, 10)}`]
      if (cd?.selectedImage === file) { cd.selectedImage = null; cd.g2 = false; saveGpointsFile(gData) }
    }
    res.json({ ok: true, deleted: file, trashed: `_trash/${trashed}` })
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message })
  }
})

// ── 02_images 폴더 파일명 일괄 정리 ──────────────────────────────
// Flow/외부 도구가 만든 제각각인 파일명을 cut_NN_<슬롯>.<ext> 규격으로 rename.
// 파일명에서 컷 번호 추출: "cut2" / "cut_02" / "02_v2" / "2-b" / "[002]" / 앞쪽 첫 숫자.
// 슬롯 = 해당 컷에 이미 있는 것 다음 문자(a,b,c...). 규격에 이미 맞는 파일은 건드리지 않음.
function normalizeCutImages(epNum, { validCutNos = null } = {}) {
  const dir = mp.imagesDir(epNum)
  if (!fs.existsSync(dir)) return { renamed: [], skipped: [], dir }
  const IMG = /\.(jpe?g|png|webp)$/i
  const CONFORMING = /^cut_\d+(?:_[a-z0-9]{1,2})?\.(jpe?g|png|webp)$/i
  const files = fs.readdirSync(dir)

  const usedSlots = {}
  for (const f of files) {
    let m = f.match(/^cut_(\d+)_([a-z])[0-9]?\./i)
    if (m) { (usedSlots[+m[1]] ??= new Set()).add(m[2].toLowerCase()); continue }
    m = f.match(/^cut_(\d+)\./i)
    if (m) (usedSlots[+m[1]] ??= new Set()).add('a')
  }
  const nextSlot = (cutNo) => {
    const s = (usedSlots[cutNo] ??= new Set())
    for (const c of 'abcdefghijklmnopqrstuvwxyz') if (!s.has(c)) { s.add(c); return c }
    return 'z' + Date.now().toString(36).slice(-2)
  }
  const cutNoFrom = (name) => {
    const base = name.replace(IMG, '')
    const m = base.match(/cut[ _-]?0*(\d+)/i)
      || base.match(/^0*(\d+)(?:[ _.\-]|$)/)
      || base.match(/[[(]0*(\d+)[\])]/)
      || base.match(/(\d{1,3})/)
    return m ? parseInt(m[1], 10) : null
  }

  const renamed = [], skipped = []
  for (const f of files) {
    if (!IMG.test(f) || CONFORMING.test(f)) continue
    const cutNo = cutNoFrom(f)
    if (cutNo == null) { skipped.push({ file: f, reason: '파일명에서 컷 번호를 못 찾음' }); continue }
    if (validCutNos && !validCutNos.includes(cutNo)) { skipped.push({ file: f, reason: `CUT ${cutNo}가 이 에피소드에 없음` }); continue }
    const ext = f.match(IMG)[1].toLowerCase().replace('jpeg', 'jpg')
    const dest = `cut_${String(cutNo).padStart(2, '0')}_${nextSlot(cutNo)}.${ext}`
    try { fs.renameSync(path.join(dir, f), path.join(dir, dest)); renamed.push({ from: f, to: dest, cutNo }) }
    catch (e) { skipped.push({ file: f, reason: e.message }) }
  }
  return { renamed, skipped, dir }
}

// 브라우저(스튜디오 탭)용 — 인증 없음, episode.number 기준
// (MCP 버전 mcpRouter.post('/import-cut-images') 는 mcpRouter 정의 이후에 있음)
app.post('/api/import-cut-images', (req, res) => {
  const { ep } = req.body || {}
  if (!ep) return res.status(400).json({ error: 'ep 필요' })
  try { res.json({ success: true, ...normalizeCutImages(ep) }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// normalizeCutImages와 동일 패턴 — 영상탭에도 "폴더에서 일괄 가져오기"가 없다는 지적
// (2026-09-13)에 대응. 05_video/ 폴더에 느슨한 이름으로 던져진 영상을 cut_NN_x.mp4
// 규격으로 리네임한다. 단, cut_NN.mp4(최종 합성본)/cut_NN_final.mp4는 예약된 산출물
// 이름이라 건드리지 않음(리네임 대상에서도 제외, 슬롯 점유만 인정).
function normalizeCutVideoClips(epNum) {
  const dir = mp.videoDir(epNum)
  if (!fs.existsSync(dir)) return { renamed: [], skipped: [], dir }
  const VID = /\.(mp4|mov|webm)$/i
  // 05_video/ 폴더는 02_images/와 달리 최종본·그래픽 스틸·검증샷·자막 프리뷰 등 목적이 다른
  // 파생 파일이 이미 "cut_NN_<이름>.ext" 컨벤션으로 잔뜩 섞여있다(예: cut_04_subtitle_preview.mp4,
  // cut_10_graphic.png는 다른 폴더지만 mp4 버전도 이 패턴을 씀) — cutNoFrom()의 느슨한 컷번호
  // 추측만 믿으면 이런 기존 관리 파일까지 실수로 리네임해버린다(실측 확인, 2026-09-13).
  // 그래서 "cut_숫자"로 이미 시작하는 파일은 그 이유를 따지지 않고 전부 건드리지 않는다 —
  // 느슨한 이름 추측은 그 프리픽스가 아예 없는 파일(카메라 파일명 등)에만 적용.
  const ALREADY_CUT_SCOPED = /^cut_\d+[_.]/i
  const CONFORMING = /^cut_\d+_[a-z0-9]{1,2}\.(mp4|mov|webm)$/i
  const files = fs.readdirSync(dir)

  const usedSlots = {}
  for (const f of files) {
    let m = f.match(/^cut_(\d+)_([a-z])[0-9]?\./i)
    if (m) { (usedSlots[+m[1]] ??= new Set()).add(m[2].toLowerCase()); continue }
    m = f.match(/^cut_(\d+)\./i)
    if (m) (usedSlots[+m[1]] ??= new Set()).add('a')
  }
  const nextSlot = (cutNo) => {
    const s = (usedSlots[cutNo] ??= new Set())
    for (const c of 'abcdefghijklmnopqrstuvwxyz') if (!s.has(c)) { s.add(c); return c }
    return 'z' + Date.now().toString(36).slice(-2)
  }
  const cutNoFrom = (name) => {
    const base = name.replace(VID, '')
    const m = base.match(/cut[ _-]?0*(\d+)/i)
      || base.match(/^0*(\d+)(?:[ _.\-]|$)/)
      || base.match(/[[(]0*(\d+)[\])]/)
      || base.match(/(\d{1,3})/)
    return m ? parseInt(m[1], 10) : null
  }

  const renamed = [], skipped = []
  for (const f of files) {
    if (!VID.test(f) || ALREADY_CUT_SCOPED.test(f) || CONFORMING.test(f)) continue
    const cutNo = cutNoFrom(f)
    if (cutNo == null) { skipped.push({ file: f, reason: '파일명에서 컷 번호를 못 찾음' }); continue }
    const ext = f.match(VID)[1].toLowerCase()
    const dest = `cut_${String(cutNo).padStart(2, '0')}_${nextSlot(cutNo)}.${ext}`
    try { fs.renameSync(path.join(dir, f), path.join(dir, dest)); renamed.push({ from: f, to: dest, cutNo }) }
    catch (e) { skipped.push({ file: f, reason: e.message }) }
  }
  return { renamed, skipped, dir }
}

app.post('/api/import-cut-videos', (req, res) => {
  const { ep } = req.body || {}
  if (!ep) return res.status(400).json({ error: 'ep 필요' })
  try { res.json({ success: true, ...normalizeCutVideoClips(ep) }) }
  catch (e) { res.status(500).json({ error: e.message }) }
})

// 리네임된(또는 이미 규격에 맞던) 원본 후보 클립들을 컷별로 스캔 — 이미 서버에 있는 파일이라
// stagedPath로 바로 참조 가능(로컬 업로드처럼 재업로드 필요 없음, "프록시"와 동일한 성격).
app.get('/api/scan-cut-videos', (req, res) => {
  const { epNum } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  const dir = mp.videoDir(epNum)
  if (!fs.existsSync(dir)) return res.json({ clips: [] })
  const urlPrefix = mp.toMediaUrl(dir)
  const clips = []
  fs.readdirSync(dir).sort().forEach(file => {
    const m = file.match(/^cut_(\d+)_([a-z0-9]{1,2})\.(mp4|mov|webm)$/i)
    if (m) {
      let mtime
      try { mtime = fs.statSync(path.join(dir, file)).mtimeMs } catch { /* noop */ }
      clips.push({
        cutNo: parseInt(m[1], 10), slot: m[2], name: file,
        url: `${urlPrefix}/${file}`, path: path.join(dir, file), mtime,
      })
    }
  })
  res.json({ clips })
})

// ── POST /api/scan-media — ep 전체 미디어 스캔 ─────────────────────
// 인스타 콘텐츠(IG_FD/IG_RL/IG_PT/IG_ST) 에피소드는 이미지 생성물이 downloads/flow/ep{N}/이
// 아니라 downloads/insta/{content}/{num}/에 저장된다(flow-automation.js의 resolveContentDir()
// 과 /api/run-flow의 라우팅 규칙을 그대로 따름). 클라이언트가 instaContent+instaNum을 같이
// 보내면 그쪽을 스캔한다 — 안 보내면(레거시 LF/SF 에피소드) 예전처럼 ep{N} 그대로 스캔.
// (2026-08-23 실측: 이걸 안 하면 episode.number가 예전에 다른 에피소드가 쓰던 번호와 겹칠 때
// 완전히 무관한 옛 에피소드의 이미지가 스튜디오 화면에 잘못 표시되는 사고가 남. 비디오/오디오는
// video-automation.js가 아직 인스타 라우팅이 없어 그대로 ep{N} 기준 유지.)
app.post('/api/scan-media', (req, res) => {
  const { epNum, instaContent, instaNum, episodeCode } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })

  const imageDir = (instaContent && instaNum)
    ? instaDir(instaContent, instaNum, INSTA_SUBDIR[instaContent])
    : mp.imagesDir(epNum)
  const videoDir = mp.videoDir(epNum)
  const audioDir = mp.audioDir(epNum)
  const styleGuidePath = path.join(mp.videoDir(epNum), 'episode_style_guide.json')

  const images = {}
  const videos = {}
  const audios = {}

  // /api/scan-images와 동일한 이유로, gpoints.json에 사람이 실제로 고른 selectedImage가
  // 있으면 그 파일을 배열 맨 앞(=화면의 기본 선택)으로 둔다 — 안 그러면 알파벳순 첫 파일(_a)이
  // 항상 기본 선택으로 보여서, B를 골라뒀어도 탭을 나갔다 돌아오면 다시 A가 선택된 것처럼
  // 보이는 혼동이 생긴다.
  // gpoints.json은 "cut_4"(패딩 없음), 이 스캔의 images 키는 "cut_04"(2자리 패딩)라 형식이
  // 다르다 — 컷 번호만 뽑아 동일한 패딩 형식으로 다시 만들어야 실제로 매칭된다.
  let selectedByCut = {}
  if (episodeCode) {
    const gpEpData = loadGpointsFile()[episodeCode] || {}
    Object.entries(gpEpData).forEach(([cutKey, v]) => {
      const m = cutKey.match(/^cut_(\d+)$/)
      if (m && v?.selectedImage) selectedByCut[`cut_${String(parseInt(m[1], 10)).padStart(2, '0')}`] = v.selectedImage
    })
  }

  // 컷당 이미지를 1개만 반환하면(예전 방식) A/B 두 후보 중 알파벳순 첫 번째(_a)만 스캔에
  // 잡히고, 사람이 실제로 화면에서 비교하며 고를 두 번째 후보(_b)는 새로고침/탭 재방문 시
  // 아예 안 보이게 된다 — 그러면 G2 승인 화면에서 A/B 비교 자체가 무의미해짐(2026-08-23
  // 실측). 컷당 파일을 전부 배열로 모아 반환한다.
  if (fs.existsSync(imageDir)) {
    const filesByKey = {}
    fs.readdirSync(imageDir).sort().forEach(file => {
      const m = file.match(/^cut_(\d+)(?:_[a-z0-9]{1,2})?\.(jpg|jpeg|png|webp)$/i)
      if (m) {
        const key = `cut_${String(parseInt(m[1], 10)).padStart(2, '0')}`
        ;(filesByKey[key] ??= []).push(file)
      }
    })
    Object.entries(filesByKey).forEach(([key, files]) => {
      const preferred = selectedByCut[key]
      const ordered = (preferred && files.includes(preferred))
        ? [preferred, ...files.filter(f => f !== preferred)]
        : files
      images[key] = ordered.map(file => path.join(imageDir, file))
    })
  }

  if (fs.existsSync(videoDir)) {
    fs.readdirSync(videoDir).sort().forEach(file => {
      const mFin  = file.match(/^cut_(\d+)_final\.mp4$/i)
      const mBase = file.match(/^cut_(\d+)\.mp4$/i)
      const m = mFin || mBase
      if (m) {
        const key = `cut_${String(parseInt(m[1], 10)).padStart(2, '0')}`
        if (mFin || !videos[key]) videos[key] = path.join(videoDir, file)
      }
    })
  }

  if (fs.existsSync(audioDir)) {
    fs.readdirSync(audioDir).sort().forEach(file => {
      const m = file.match(/^cut_(\d+)\.mp3$/i)
      if (m) {
        const key = `cut_${String(parseInt(m[1], 10)).padStart(2, '0')}`
        audios[key] = path.join(audioDir, file)
      }
    })
  }

  res.json({ images, videos, audios, styleGuide: fs.existsSync(styleGuidePath) })
})

// ── 캐릭터 레지스트리 (서여리 + 한지아 + …) ────────────────────────
// downloads/flow/characters.json — Flow 이미지 생성 시 컷의 CH 필드(YR_TX + JIA 등)에
// 등장하는 각 인물의 얼굴 레퍼런스·descriptor를 관리한다. flow-automation.js가 읽어서
// 컷 프롬프트에 인물별 descriptor를 주입하고 레퍼런스 이미지를 프로젝트에 업로드한다.
const CHARACTERS_PATH = mp.charactersJsonPath()
function loadCharacters() {
  try { return JSON.parse(fs.readFileSync(CHARACTERS_PATH, 'utf-8')) || {} }
  catch { return {} }
}
function saveCharacters(data) {
  fs.mkdirSync(path.dirname(CHARACTERS_PATH), { recursive: true })
  fs.writeFileSync(CHARACTERS_PATH, JSON.stringify(data, null, 2))
}
// CH 필드 토큰(예: "YR_TX", "지아") → 캐릭터 id. 못 찾으면 null.
function resolveCharacterToken(token, chars = loadCharacters()) {
  const t = String(token || '').trim().toUpperCase()
  if (!t) return null
  for (const [id, c] of Object.entries(chars)) {
    if (id.toUpperCase() === t) return id
    if (String(c.name || '').toUpperCase() === t) return id
    if ((c.aliases || []).some(a => String(a).toUpperCase() === t)) return id
  }
  return null
}
// "YR_TX + JIA" / "여리, 지아" → ["yeori","jia"]. 못 찾은 토큰은 버리되 하나도
// 못 찾으면 primary 캐릭터 1명으로 폴백.
function resolveChToCharacterIds(chRaw) {
  const chars = loadCharacters()
  const tokens = String(chRaw || '').split(/[+,/·]|\s{2,}/).map(s => s.trim()).filter(Boolean)
  const ids = []
  for (const tok of tokens) {
    const id = resolveCharacterToken(tok, chars)
    if (id && !ids.includes(id)) ids.push(id)
  }
  if (!ids.length) {
    const primary = Object.entries(chars).find(([, c]) => c.primary)
    if (primary) ids.push(primary[0])
  }
  return ids
}

// ── Nano Banana(Gemini image) 이미지 생성 — 캐릭터 얼굴 참조 지원 ──────
// 한국망에서 generativelanguage.googleapis.com 직접 접근 가능(2026-09-08 실측).
// Flow 웹 UI puppeteer(자주 깨짐) 대체. 무료 500장/일.
// 2026-09-08: 이미지 모델 무료 티어가 limit:0 으로 바뀜 — 결제 활성 필요(pay-per-use).
// 대략 gemini-2.5-flash-image ~$0.04/장, 3.1(Nano Banana 2)·3-pro 는 더 비쌈.
// -preview 접미사 모델은 404(폐기) — 정식 이름 사용. 캐릭터 일관성은 3.1 이상이 확연히 좋음.
const NANO_BANANA_MODELS = {
  'flash':   'gemini-2.5-flash-image',   // 가장 쌈
  'nb2':     'gemini-3.1-flash-image',   // Nano Banana 2 — 참조 얼굴 일관성 좋음 (권장)
  'pro':     'gemini-3-pro-image',       // Nano Banana Pro — 최고 품질/최고가
}
const NANO_BANANA_DEFAULT = 'nb2'
async function generateNanoBananaImage(apiKey, prompt, refImages = [], aspectRatio = null, modelKey = NANO_BANANA_DEFAULT) {
  const model = NANO_BANANA_MODELS[modelKey] || NANO_BANANA_MODELS[NANO_BANANA_DEFAULT]
  const parts = [
    ...refImages.filter(r => r?.data && r?.mimeType)
      .map(r => ({ inlineData: { mimeType: r.mimeType, data: r.data } })),
    { text: prompt },
  ]
  const generationConfig = { responseModalities: ['IMAGE', 'TEXT'] }
  if (aspectRatio) generationConfig.imageConfig = { aspectRatio }
  const r = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contents: [{ parts }], generationConfig }),
    },
  )
  if (!r.ok) {
    const body = (await r.text()).slice(0, 250)
    if (r.status === 429) throw new Error(`${model} 쿼터 초과(429) — 이미지 모델은 무료 티어 없음. Google Cloud 프로젝트에 결제 활성화 필요. ${body}`)
    throw new Error(`${model} HTTP ${r.status}: ${body}`)
  }
  const d = await r.json()
  const img = (d.candidates?.[0]?.content?.parts || []).find(p => p.inlineData?.mimeType?.startsWith('image/'))
  const finishReason = d.candidates?.[0]?.finishReason || null
  if (!img) {
    throw new Error(`${model}: 응답에 이미지 없음${finishReason ? ` (finishReason: ${finishReason})` : ''}`)
  }
  return { model, buffer: Buffer.from(img.inlineData.data, 'base64'), finishReason }
}

// 캐릭터 id 목록 → 참조 이미지(base64) + descriptor 문자열
function characterRefsAndDescriptors(charIds) {
  const chars = loadCharacters()
  const refImages = []
  const refFiles = []   // [{ id, file }] — 실제로 첨부된 레퍼런스 파일(진단용, genImageForCut 메타에 기록)
  const descriptors = []
  const negatives = []
  for (const id of charIds) {
    const c = chars[id]
    if (!c) continue
    // 2026-12-04 "더블체인 레퍼런스"(성준님 실전 노하우) — 전신/와이드 샷은 closeup 한 장만
    // 주면 얼굴이 작게 나와 identity가 흐트러지기 쉽다(IG_R14 cut_01 WIDE 실측: 레퍼런스·프롬프트
    // 전부 정상인데도 드리프트, 같은 레퍼런스의 cut_02 MEDIUM은 한 번에 정확히 나옴 — 거리 문제).
    // closeup과 face를 하나만 골라 붙이던 걸(first-found, break) 둘 다 체이닝해서 같은 얼굴을
    // 다른 크롭/각도로 두 번 보여준다 — nb2(2.1)가 전신샷에 pro보다 유리하다는 것도 성준님 경험.
    for (const rel of [c.closeup, c.face].filter(Boolean)) {
      const abs = path.join(MEDIA_ROOT, rel)
      if (fs.existsSync(abs)) {
        refImages.push({ mimeType: 'image/jpeg', data: fs.readFileSync(abs).toString('base64') })
        refFiles.push({ id, file: rel })
      }
    }
    if (c.descriptor) descriptors.push(`${c.name || id}: ${c.descriptor}`)
    if (c.negativePrompt) negatives.push(c.negativePrompt)
  }
  return { refImages, refFiles, descriptorText: descriptors.join('\n'), negativePromptText: negatives.join(', ') }
}

app.get('/api/characters', (req, res) => {
  res.json({ characters: loadCharacters() })
})
app.post('/api/characters', (req, res) => {
  const { id, ...patch } = req.body || {}
  if (!id) return res.status(400).json({ error: 'id 필요' })
  const chars = loadCharacters()
  chars[id] = { ...(chars[id] || {}), ...patch, id }
  saveCharacters(chars)
  res.json({ success: true, character: chars[id] })
})
// 얼굴 이미지 → Claude vision → "Consistent character face: …" descriptor 재생성
app.post('/api/characters/:id/analyze', async (req, res) => {
  const chars = loadCharacters()
  const c = chars[req.params.id]
  if (!c) return res.status(404).json({ error: '캐릭터 없음' })
  if (!ANTHROPIC_API_KEY) return res.status(503).json({ error: 'ANTHROPIC_API_KEY 미설정' })
  const facePath = path.isAbsolute(c.face) ? c.face : path.join(MEDIA_ROOT, c.face)
  if (!fs.existsSync(facePath)) return res.status(404).json({ error: `얼굴 이미지 없음: ${facePath}` })
  try {
    const ext = path.extname(facePath).toLowerCase()
    const mediaType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
    const b64 = fs.readFileSync(facePath).toString('base64')
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ANTHROPIC_API_KEY, 'Content-Type': 'application/json', 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({
        model: 'claude-sonnet-4-6', max_tokens: 250,
        messages: [{ role: 'user', content: [
          { type: 'image', source: { type: 'base64', media_type: mediaType, data: b64 } },
          { type: 'text', text: "Analyze this woman's face and output exactly two lines for AI image generation.\nLine 1, starting with 'Consistent character face:' — precisely describe: face shape, eye shape and color, eyebrows, nose, lips (shape and color), skin tone, hair (length, color, style, bangs), and any distinctive features (freckles, moles, eyeliner style). 1-2 sentences max.\nLine 2, starting with 'Avoid:' — a comma-separated list of the specific failure modes most likely for THIS face in a full-body/wide shot (e.g. losing a specific eye color, a specific mole/scar disappearing, face shape drifting generic, asymmetric feature becoming symmetric). Be specific to this character's unique features, not generic boilerplate.\nNo extra commentary, no markdown." },
        ] }],
      }),
    })
    if (!r.ok) return res.status(502).json({ error: `Claude API ${r.status}: ${(await r.text()).slice(0, 200)}` })
    const data = await r.json()
    const text = (data.content || []).find(b => b.type === 'text')?.text?.trim() || ''
    const descriptor = (text.match(/Consistent character face:.*/)?.[0] || '').trim()
    const negativePrompt = (text.match(/Avoid:\s*(.*)/)?.[1] || '').trim()
    if (!descriptor) return res.status(502).json({ error: 'descriptor 응답 없음', raw: text.slice(0, 300) })
    chars[req.params.id] = {
      ...c, descriptor, negativePrompt, descriptorSource: 'claude-vision', descriptorUpdatedAt: new Date().toISOString(),
    }
    saveCharacters(chars)
    res.json({ success: true, descriptor, negativePrompt })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── 컷 1개 이미지 생성 (Nano Banana) — studio-run-g2 루프와 genline 생성 잡이 공유하는 코어 ──
// ep: 스튜디오 상태의 에피소드 객체, cut: 그 컷. apiKey=gemini. promptOverride 있으면 그걸 씀
// (genline 현장 재생성: 조정된 IP 프롬프트). 파일은 cut_NN_a.jpg 로 저장(기존 있으면 _b, _c...).
// ── 컷 이미지 미리보기용 축소본(_thumb/) 생성 (2026-11-15) ──
// Studio 탭 비교 슬롯은 작은 고정 박스(수백px)인데 원본이 1536x2752까지 커지면서 축소율이
// 커져 object-fit:cover 축소 시 디테일 많은 배경(편의점 진열대 등)에서 앨리어싱이 두드러지는
// 문제가 실측됨(성준님 스크린샷 확인). 화면엔 이 축소본을, 실제 생성/합성엔 원본을 그대로 쓴다.
// ffmpeg는 이미 이 프로젝트 전역에서 PATH로 쓰고 있어 추가 설치 없음. 실패해도(ffmpeg 없음 등)
// 원본 서빙으로 조용히 폴백되므로(프런트 onError) 하드 에러를 던지지 않는다.
function ensureThumbnail(imgDir, filename) {
  try {
    const thumbDir = path.join(imgDir, '_thumb')
    fs.mkdirSync(thumbDir, { recursive: true })
    const src = path.join(imgDir, filename)
    const dst = path.join(thumbDir, filename)
    spawnSync('ffmpeg', ['-y', '-i', src, '-vf', "scale='min(800,iw)':-2", '-q:v', '4', dst], { stdio: 'ignore' })
  } catch { /* 썸네일 실패해도 원본엔 지장 없음 — 프런트가 원본으로 폴백 */ }
}

async function genImageForCut(ep, cut, { apiKey, modelKey = NANO_BANANA_DEFAULT, promptOverride = '', keepExisting = false, charIdsOverride = null } = {}) {
  const epNum = ep.episode?.number
  const imgDir = mp.imagesDir(epNum)
  fs.mkdirSync(imgDir, { recursive: true })
  const padded = String(cut.no).padStart(2, '0')
  const basePrompt = (promptOverride || cut.imagePrompt?.trim() || cut.ip?.trim() || '')
  if (!basePrompt) return { cutNo: cut.no, status: 'skipped', reason: 'imagePrompt 없음' }
  if (['GRAPHIC', 'CAPCUT'].includes(cut.cutType)) return { cutNo: cut.no, status: 'skipped', reason: `${cut.cutType} 컷` }

  const ratioMatch = basePrompt.match(/\b(16:9|9:16|1:1|4:5|3:4|4:3)\b/)
  const aspectRatio = ratioMatch ? ratioMatch[1] : null
  // charIdsOverride: CH 필드 자동 해석이 틀렸을 때(매칭 실패→primary 폴백 등) 사용자가 ℹ️
  // 생성정보 팝업에서 이 컷 한정으로 지정한 캐릭터. 지정됐으면 CH 해석을 건너뛴다.
  const charIds = charIdsOverride || resolveChToCharacterIds(cut.masterCode?.ch)
  const { refImages, refFiles, descriptorText, negativePromptText } = characterRefsAndDescriptors(charIds)
  // 얼굴 일관성 강화 3종(2026-10-12, Character Consistency Studio 레퍼런스 분석 기반):
  // ① 강한 지시문 ② 전신/와이드샷 망원렌즈 토큰(cut.shotType, scriptParserV3.js 기존 판별 재사용)
  // ③ 캐릭터별 네거티브 프롬프트(/api/characters/:id/analyze 에서 함께 생성·캐싱)
  let prompt = basePrompt
  if (descriptorText) {
    prompt += `\n\n[CRITICAL INSTRUCTION: you must strictly preserve the identical facial bone structure, facial features, eyes, hair color, and identity of each character shown in the reference image(s). Apply this exact face identity to the following scene and composition:]\n${descriptorText}`
  }
  if (cut.shotType === 'FULLBODY') {
    prompt += `\n\n[Camera: shot on an 85mm telephoto lens to minimize wide-angle facial distortion.]`
  }
  if (negativePromptText) {
    prompt += `\n\n[Avoid: ${negativePromptText}]`
  }
  // 2026-10-19: 우산 테스트(e-00 06.연출기법고도화) 성준님 실측 — descriptor를 프롬프트 맨 앞에서만
  // 1회 지시하는 것보다, 끝에 한 번 더(특히 negative prompt 뒤, 모델이 마지막으로 읽는 위치) 짧게
  // 재강조하면 극단적 동작/환경 프롬프트에서 identity 드리프트가 줄어듦 — 반복 배치로 고정.
  if (descriptorText) {
    prompt += `\n\n[Identity lock: every character's facial identity — eyes, nose shape, jawline, distinguishing marks — must exactly match their reference face image provided. Do not deviate from the reference faces.]`
    // 2026-11-18: 레퍼런스 얼굴 사진이 전부 정면이라 모델이 "정체성 유지=정면 유지"로 오해하고
    // 장면 묘사와 무관하게 정면 위주로 생성하는 편향 실측(성준님 지적) — 각도는 장면 지시를 그대로
    // 따르고, 정체성 고정은 각도와 무관하다는 걸 명시해 분리한다.
    prompt += `\n\n[Camera angle: the reference face photos are frontal, but that is only for identity matching — it does NOT mean the shot itself must be frontal. Follow whatever head/body angle the scene description above calls for (3/4 view, side profile, looking away, walking past camera, etc.); match the character's identity at that angle rather than defaulting to a straight-on frontal pose.]`
  }

  const gen = await generateNanoBananaImage(apiKey, prompt, refImages, aspectRatio, modelKey)
  // 기존 파일 유지 옵션(genline 재생성): _a 가 있으면 다음 빈 슬롯에
  let slot = 'a'
  if (keepExisting) {
    const existing = (() => { try { return fs.readdirSync(imgDir) } catch { return [] } })()
    for (const s of ['a', 'b', 'c', 'd', 'e', 'f']) {
      if (!existing.includes(`cut_${padded}_${s}.jpg`)) { slot = s; break }
    }
  }
  const file = `cut_${padded}_${slot}.jpg`
  fs.writeFileSync(path.join(imgDir, file), gen.buffer)
  ensureThumbnail(imgDir, file)
  // 진단용 사이드카(2026-12-04) — "레퍼런스가 실제로 붙었는지/프롬프트가 그대로 갔는지 확인할
  // 방법이 없다"는 지적(성준님)에 대응. 실제로 전송한 최종 프롬프트 전문과 첨부된 레퍼런스
  // 파일 경로, 모델 응답의 finishReason까지 그대로 남겨서 품질 문제가 레퍼런스 미첨부/프롬프트
  // 누락/모델 자체 중 어디서 난 것인지 사후에 구분할 수 있게 한다. 이미지 파일명과 1:1 대응.
  const metaFile = file.replace(/\.(jpg|jpeg|png|webp)$/i, '.meta.json')
  fs.writeFileSync(path.join(imgDir, metaFile), JSON.stringify({
    cutNo: cut.no, model: gen.model, finishReason: gen.finishReason,
    aspectRatio: aspectRatio || '(프롬프트 추론)',
    characters: charIds, charSource: charIdsOverride ? 'override' : 'ch-field', refFiles, prompt,
    generatedAt: new Date().toISOString(),
  }, null, 2))
  return {
    cutNo: cut.no, status: 'ok', file, model: gen.model,
    aspectRatio: aspectRatio || '(프롬프트 추론)', promptChars: prompt.length,
    characters: charIds, refCount: refImages.length,
  }
}

// ── genline(Field Gate) 생성 잡 — 이미지 배치 생성을 백그라운드로 돌리고 폴링으로 진행 조회 ──
const genlineJobs = new Map()   // jobId -> { id, kind, epNum, total, done, running, results, startedAt, error }
const GENLINE_JOB_TTL = 30 * 60 * 1000
function newGenlineJob(kind, epNum, cutNos) {
  const id = 'gj_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
  const job = { id, kind, epNum, total: cutNos.length, done: 0, running: true, results: [], startedAt: Date.now(), error: null }
  genlineJobs.set(id, job)
  // 오래된 잡 청소
  for (const [k, j] of genlineJobs) if (Date.now() - j.startedAt > GENLINE_JOB_TTL) genlineJobs.delete(k)
  return job
}

// POST /api/genline/generate — { episodeId, cutNos:[..], kind:'image', model?, promptOverride?, keepExisting?, charIdsOverride?, variantsPerCut? }
// charIdsOverride: ["yeori","jia"] 등 — CH 필드 자동 해석(resolveChToCharacterIds) 결과가 틀렸을 때
// (매칭 실패 → primary로 조용히 폴백되는 경우 등) 이 컷 한정으로 캐릭터를 직접 지정해서 재생성.
// cutNos.length===1 일 때만 적용(promptOverride와 동일 제약) — characters.json은 안 건드림.
// variantsPerCut: cutNos.length===1일 때만 적용 — 같은 컷을 한 번의 클릭/잡으로 여러 장(기본 1)
// 생성(2026-12-05, 성준님 요청: 스튜디오 탭 "이미지 생성" 버튼 기본 2장). keepExisting:true라
// 매 변형이 a,b,c... 로 계속 쌓인다.
// 인증 없음(file:// Field Gate 전용, /api/genline-* 와 같은 패턴). 잡 생성 후 { jobId } 반환.
app.post('/api/genline/generate', async (req, res) => {
  const { episodeId, cutNos, kind = 'image', model, promptOverride = '', keepExisting = true, charIdsOverride, variantsPerCut } = req.body || {}
  if (!episodeId || !Array.isArray(cutNos) || !cutNos.length) return res.status(400).json({ ok: false, error: 'episodeId, cutNos[] 필요' })
  if (kind !== 'image') return res.status(400).json({ ok: false, error: '현재 kind=image 만 지원 (영상은 외부 도구 — v0.3)' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const secrets = JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'studio-secrets.json'), 'utf-8'))
    const apiKey = secrets.apiKeys?.gemini
    if (!apiKey) return res.status(400).json({ ok: false, error: 'Gemini API 키 없음 (studio-secrets.json)' })
    const modelKey = ['flash', 'nb2', 'pro'].includes(model) ? model : NANO_BANANA_DEFAULT
    const cuts = (ep.cuts || []).filter(c => cutNos.includes(c.no))
    if (!cuts.length) return res.status(400).json({ ok: false, error: '해당 컷 없음' })
    const validCharOverride = cutNos.length === 1 && Array.isArray(charIdsOverride) && charIdsOverride.length
      ? charIdsOverride.filter(id => typeof id === 'string' && id.trim()).map(id => id.trim())
      : null
    const requestedVariants = Number.isInteger(variantsPerCut) && variantsPerCut > 0 ? variantsPerCut : 1
    // 단일 컷 지정일 때만 "여러 장"이 의미가 있다 — 배치(여러 컷) 요청에 variantsPerCut을 같이
    // 보내는 건 지원하지 않음(한 컷당 몇 장인지 모호해짐, promptOverride/charIdsOverride와 동일 제약).
    const genTargets = (cutNos.length === 1 && requestedVariants > 1)
      ? Array.from({ length: requestedVariants }, () => cuts[0])
      : cuts

    const job = newGenlineJob('image', ep.episode?.number, genTargets.map(c => c.no))
    res.json({ ok: true, jobId: job.id, total: job.total })

    // 백그라운드 순차 실행 (Google rate-limit 방지 간격)
    ;(async () => {
      const GAP = 18_000
      for (let i = 0; i < genTargets.length; i++) {
        try {
          const r = await genImageForCut(ep, genTargets[i], { apiKey, modelKey, promptOverride: cutNos.length === 1 ? promptOverride : '', keepExisting, charIdsOverride: validCharOverride })
          job.results.push(r)
        } catch (e) {
          job.results.push({ cutNo: genTargets[i].no, status: 'error', error: e.message })
        }
        job.done++
        if (i < genTargets.length - 1) await new Promise(r => setTimeout(r, GAP))
      }
      job.running = false
      // 결정 원장에 한 줄
      const ok = job.results.filter(r => r.status === 'ok').length
      postLeaderLog({
        episode: resolveEpisodeCode(ep.episode, episodeId), source: 'genline', stage: 'G2', kind: promptOverride ? '재생성' : '생성시도',
        summary: `이미지 ${ok}/${job.total}장 생성 (Field Gate)`, result: job.results.map(r => `CUT ${r.cutNo}:${r.status}`).join(' '),
        humanInvolved: false,
      }).catch(() => {})
    })().catch(e => { job.running = false; job.error = e.message })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// GET /api/genline/job/:jobId — 진행 조회
app.get('/api/genline/job/:jobId', (req, res) => {
  const job = genlineJobs.get(req.params.jobId)
  if (!job) return res.status(404).json({ ok: false, error: '잡 없음 (만료됐거나 잘못된 id)' })
  res.json({ ok: true, ...job })
})

// GET /api/genline/characters — 등록 캐릭터 + 음성 정보 (Field Gate 음성 변환 캐릭터 선택용)
app.get('/api/genline/characters', (req, res) => {
  try {
    const chars = loadCharacters()
    const state = loadStudioState()
    const speakerVoices = state.ttsSettings?.speakerVoices || {}
    const defaultVoiceId = state.ttsSettings?.voiceId || DEFAULT_YEORI_VOICE_ID
    const out = Object.entries(chars).filter(([id]) => !id.startsWith('_')).map(([id, c]) => {
      // TTS 탭에서 고른 값(speakerVoices) 이 최신 → 그게 우선, 없으면 characters.json 시드
      const svKey = [c.name, ...(c.aliases || [])].find(k => speakerVoices[k]) ||
        Object.keys(speakerVoices).find(k => (c.name && (k.includes(c.name) || c.name.includes(k))))
      const sv = svKey ? speakerVoices[svKey] : null
      const v = sv || c.voiceId || null
      return {
        id, name: c.name || id, aliases: c.aliases || [], primary: !!c.primary,
        voiceId: v, voiceName: c.voiceName || null, hasVoice: !!v,
        voiceSource: sv ? 'TTS탭(화자별 목소리)' : c.voiceId ? 'characters.json' : null,
        seedVoiceId: c.voiceId || null,
      }
    })
    res.json({ ok: true, defaultVoiceId, characters: out })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// POST /api/genline/sts — { episodeId, cutNo, character?, voiceId? }
// Veo 대사 영상(cut_NN.mp4)의 목소리를 캐릭터 음성으로 변환 → cut_NN_final.mp4. 백그라운드 잡.
// character 없으면: 컷 DL 의 첫 화자 → primary(서여리). voiceId 명시 시 그대로.
app.post('/api/genline/sts', async (req, res) => {
  const { episodeId, cutNo, character, voiceId } = req.body || {}
  if (!episodeId || cutNo == null) return res.status(400).json({ ok: false, error: 'episodeId, cutNo 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const epNum = ep.episode?.number
    const cut = (ep.cuts || []).find(c => c.no === cutNo)
    if (!cut) return res.status(404).json({ ok: false, error: `CUT ${cutNo} 없음` })

    const apiKey = process.env.ELEVENLABS_API_KEY ||
      (JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'studio-secrets.json'), 'utf-8')).apiKeys?.elevenLabs)
    if (!apiKey) return res.status(400).json({ ok: false, error: 'ElevenLabs API 키 없음' })

    // 캐릭터 미지정 시 컷 대사의 첫 화자 추론 ("지아 …" / "서여리 …")
    let charName = character
    if (!charName && cut.dialogue) {
      const m = String(cut.dialogue).match(/^\s*([가-힣]{2,4})\s*["'“]/)
      if (m) charName = m[1]
    }
    const chars = loadCharacters()
    const rv = resolveVoice({
      character: charName, voiceId, characters: chars,
      speakerVoices: state.ttsSettings?.speakerVoices || {},
      defaultVoiceId: state.ttsSettings?.voiceId || DEFAULT_YEORI_VOICE_ID,
    })
    if (!rv.voiceId) return res.status(400).json({ ok: false, error: `음성을 못 정함 (character=${charName || '?'}). 캐릭터에 voiceId 등록 필요` })

    const charTag = (rv.id || rv.name || 'conv').toString().replace(/[^a-z0-9가-힣]/gi, '').slice(0, 12) || 'conv'
    // TTS 탭 "캐릭터 목소리 미세조정"의 안정성·유사도를 STS에도 반영(0~100 → 0~1) — 2026-09-12.
    const speakerSettings = state.ttsSettings?.speakerSettings || {}
    const tuned = resolveSpeakerSetting(speakerSettings, charName, rv.name)
    let voiceSettings = tuned ? { stability: tuned.stability / 100, similarity_boost: tuned.similarity / 100 } : undefined
    // 목소리 결(register): 친한 친구와의 대화 컷은 텐션이 높은 설정으로(server/lib/voiceRegister.js)
    if (cutRegister(cut) === 'friend' && REGISTERS.friend.sts) voiceSettings = { ...REGISTERS.friend.sts }
    const job = newGenlineJob('sts', epNum, [cutNo])
    job.voice = { ...rv, charName: charName || rv.name }
    res.json({ ok: true, jobId: job.id, voice: job.voice })

    ;(async () => {
      job.logs = []
      try {
        const r = await runSts({
          epNum, cutNo, voiceId: rv.voiceId, apiKey, charTag, voiceSettings,
          onLog: (m) => { if (m) { job.logs.push(m); if (job.logs.length > 40) job.logs.shift() } },
        })
        job.results.push({ cutNo, status: 'ok', ...r.files, voiceSource: rv.source })
      } catch (e) {
        job.results.push({ cutNo, status: 'error', error: e.message })
      }
      job.done = 1; job.running = false
      const ok = job.results[0]?.status === 'ok'
      postLeaderLog({
        episode: resolveEpisodeCode(ep.episode, episodeId), source: 'genline', stage: 'G4',
        kind: ok ? '재생성' : '블로커',
        summary: `CUT ${cutNo} 음성 변환 — ${job.voice.charName || '기본'} (${ok ? 'OK' : '실패'})`,
        rationale: `voiceId=${rv.voiceId} (${rv.source})`,
        result: ok ? job.results[0].final : job.results[0].error, humanInvolved: false,
      }).catch(() => {})
    })().catch(e => { job.running = false; job.error = e.message })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/checkup-voice-fix — 체크업 탭 "즉석 조치: 목소리 보정"(2026-10-22 4차 보완) ──
// /api/genline/sts와 같은 로직(runSts)이지만, genline은 episodeId를 요구하는데 체크업 탭은
// epNum만 들고 있어서 — studio-state.json의 episodes에서 번호로 역매칭만 해주는 얇은 래퍼.
// 진행 상황은 같은 genline 잡 큐(/api/genline/job/:jobId)로 그대로 폴링한다.
app.post('/api/checkup-voice-fix', async (req, res) => {
  const { epNum, cutNo, character, voiceId } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ ok: false, error: 'epNum, cutNo 필요' })
  try {
    const state = loadStudioState()
    const episodeId = Object.keys(state.episodes || {}).find(id => Number(state.episodes[id]?.episode?.number) === Number(epNum))
    if (!episodeId) return res.status(404).json({ ok: false, error: `에피소드 번호 ${epNum}에 해당하는 항목을 찾을 수 없습니다` })
    const ep = state.episodes[episodeId]
    const cut = (ep.cuts || []).find(c => c.no === cutNo)
    if (!cut) return res.status(404).json({ ok: false, error: `CUT ${cutNo} 없음` })

    const apiKey = process.env.ELEVENLABS_API_KEY ||
      (JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'studio-secrets.json'), 'utf-8')).apiKeys?.elevenLabs)
    if (!apiKey) return res.status(400).json({ ok: false, error: 'ElevenLabs API 키 없음' })

    let charName = character
    if (!charName && cut.dialogue) {
      const m = String(cut.dialogue).match(/^\s*([가-힣]{2,4})\s*["'“]/)
      if (m) charName = m[1]
    }
    const rv = resolveVoice({
      character: charName, voiceId, characters: loadCharacters(),
      speakerVoices: state.ttsSettings?.speakerVoices || {},
      defaultVoiceId: state.ttsSettings?.voiceId || DEFAULT_YEORI_VOICE_ID,
    })
    if (!rv.voiceId) return res.status(400).json({ ok: false, error: `음성을 못 정함 (character=${charName || '?'}). 캐릭터에 voiceId 등록 필요` })

    const charTag = (rv.id || rv.name || 'conv').toString().replace(/[^a-z0-9가-힣]/gi, '').slice(0, 12) || 'conv'
    const speakerSettings = state.ttsSettings?.speakerSettings || {}
    const tuned = resolveSpeakerSetting(speakerSettings, charName, rv.name)
    let voiceSettings = tuned ? { stability: tuned.stability / 100, similarity_boost: tuned.similarity / 100 } : undefined
    if (cutRegister(cut) === 'friend' && REGISTERS.friend.sts) voiceSettings = { ...REGISTERS.friend.sts }

    const job = newGenlineJob('sts', epNum, [cutNo])
    job.voice = { ...rv, charName: charName || rv.name }
    res.json({ ok: true, jobId: job.id, voice: job.voice })

    ;(async () => {
      job.logs = []
      try {
        const r = await runSts({
          epNum, cutNo, voiceId: rv.voiceId, apiKey, charTag, voiceSettings,
          onLog: (m) => { if (m) { job.logs.push(m); if (job.logs.length > 40) job.logs.shift() } },
        })
        job.results.push({ cutNo, status: 'ok', ...r.files, voiceSource: rv.source })
      } catch (e) {
        job.results.push({ cutNo, status: 'error', error: e.message })
      }
      job.done = 1; job.running = false
    })().catch(e => { job.running = false; job.error = e.message })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// GET /api/genline/cut-files?episodeId=&cutNo= — 이 컷의 이미지/영상 후보 파일 목록.
// 폴더(02_images = flow dir, 05_video = video dir) 를 매개로 왔다갔다 하기 위한 조회.
app.get('/api/genline/cut-files', (req, res) => {
  const { episodeId, cutNo } = req.query
  if (!episodeId || cutNo == null) return res.status(400).json({ ok: false, error: 'episodeId, cutNo 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const epNum = ep.episode?.number
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const p = String(cutNo).padStart(2, '0')
    const imgDir = mp.imagesDir(epNum), vidDir = mp.videoDir(epNum)
    const gsel = loadGpointsFile()[episodeCode]?.[`cut_${cutNo}`]?.selectedImage || null
    const list = (dir, re) => {
      try {
        return fs.readdirSync(dir).filter(f => re.test(f)).map(f => {
          const st = fs.statSync(path.join(dir, f))
          return { file: f, url: `http://localhost:3001${mp.toMediaUrl(path.join(dir, f))}`, kb: Math.round(st.size / 1024), mtime: st.mtimeMs }
        }).sort((a, b) => b.mtime - a.mtime)
      } catch { return [] }
    }
    res.json({
      ok: true, imgDir, vidDir, selectedImage: gsel,
      images: list(imgDir, new RegExp(`^cut_${p}(_[a-z0-9]+)?\\.(jpe?g|png|webp)$`, 'i')),
      videos: list(vidDir, new RegExp(`^cut_${p}(_[a-z0-9]+)?(_final|_overlay)?\\.mp4$`, 'i')),
    })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// POST /api/genline/save-shot — { episodeId, cutNo, dataUrl } — 붙여넣은/드롭한 결과 이미지를
// 02_images/cut_NN_<빈슬롯>.jpg 로 저장 (후보로 편입). dataUrl = "data:image/png;base64,..."
app.post('/api/genline/save-shot', (req, res) => {
  const { episodeId, cutNo, dataUrl } = req.body || {}
  if (!episodeId || cutNo == null || !dataUrl) return res.status(400).json({ ok: false, error: 'episodeId, cutNo, dataUrl 필요' })
  const m = String(dataUrl).match(/^data:image\/(png|jpe?g|webp);base64,(.+)$/)
  if (!m) return res.status(400).json({ ok: false, error: '이미지 dataUrl 형식 아님' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const epNum = ep.episode?.number
    const imgDir = mp.imagesDir(epNum)
    fs.mkdirSync(imgDir, { recursive: true })
    const p = String(cutNo).padStart(2, '0')
    const existing = fs.readdirSync(imgDir)
    let slot = 'a'
    for (const s of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']) {
      if (!existing.some(f => new RegExp(`^cut_${p}_${s}\\.`, 'i').test(f))) { slot = s; break }
    }
    const ext = m[1] === 'jpeg' ? 'jpg' : m[1]
    const file = `cut_${p}_${slot}.${ext}`
    fs.writeFileSync(path.join(imgDir, file), Buffer.from(m[2], 'base64'))
    res.json({ ok: true, file, url: `http://localhost:3001${mp.toMediaUrl(path.join(imgDir, file))}` })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// POST /api/genline/delete-file — { episodeId, cutNo, file, kind:'image'|'video' } — 후보 파일 삭제.
// cut_NN 패턴·해당 폴더 안 파일만 허용. 선택본이면 gpoints 에서도 해제.
app.post('/api/genline/delete-file', (req, res) => {
  const { episodeId, cutNo, file, kind = 'image' } = req.body || {}
  if (!episodeId || cutNo == null || !file) return res.status(400).json({ ok: false, error: 'episodeId, cutNo, file 필요' })
  const p = String(cutNo).padStart(2, '0')
  if (!new RegExp(`^cut_${p}(_[a-z0-9]+)?(_final|_overlay)?\\.(jpe?g|png|webp|mp4)$`, 'i').test(file) || file.includes('/') || file.includes('\\')) {
    return res.status(400).json({ ok: false, error: `이 컷(CUT ${cutNo})의 파일명이 아닙니다: ${file}` })
  }
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const epNum = ep.episode?.number
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const dir = kind === 'video' ? mp.videoDir(epNum) : mp.imagesDir(epNum)
    const abs = path.join(dir, file)
    if (!fs.existsSync(abs)) return res.status(404).json({ ok: false, error: '파일 없음' })
    fs.unlinkSync(abs)
    // 선택본이었으면 해제
    const gData = loadGpointsFile()
    const cd = gData[episodeCode]?.[`cut_${cutNo}`]
    if (cd?.selectedImage === file) {
      cd.selectedImage = null; cd.g2 = false; saveGpointsFile(gData)
    }
    postLeaderLog({
      episode: episodeCode, source: 'genline', stage: kind === 'video' ? 'G4' : 'G2', kind: '사람선택',
      summary: `CUT ${cutNo} 후보 삭제: ${file}`, humanInvolved: true,
    }).catch(() => {})
    res.json({ ok: true, deleted: file })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// POST /api/genline/select — { episodeId, cutNo, file } — Field Gate 에서 고른 이미지를 G2 선택본으로.
// studio-approve-g2 와 같은 결과(gpoints selectedImage + g2:true + deliverables 복사), 인증 없음.
app.post('/api/genline/select', (req, res) => {
  const { episodeId, cutNo, file } = req.body || {}
  if (!episodeId || cutNo == null || !file) return res.status(400).json({ ok: false, error: 'episodeId, cutNo, file 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const cut = (ep.cuts || []).find(c => c.no === cutNo)
    if (!cut) return res.status(404).json({ ok: false, error: `CUT ${cutNo} 없음` })
    const epNum = ep.episode?.number
    const imgDir = mp.imagesDir(epNum)
    if (!fs.existsSync(path.join(imgDir, file))) return res.status(404).json({ ok: false, error: `파일 없음: ${file}` })

    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const gData = loadGpointsFile()
    const epData = { ...(gData[episodeCode] || {}) }
    epData[`cut_${cutNo}`] = { ...epData[`cut_${cutNo}`], g2: true, selectedImage: file, updatedAt: new Date().toISOString() }
    gData[episodeCode] = epData
    saveGpointsFile(gData)

    const ext = path.extname(file) || '.jpg'
    const deliverable = copyToDeliverables(episodeCode, path.join(imgDir, file), `cut_${String(cutNo).padStart(2, '0')}_image${ext}`)
    postLeaderLog({
      episode: episodeCode, source: 'genline', stage: 'G2', kind: '사람선택',
      summary: `CUT ${cutNo} G2 이미지 선택·승인 (Field Gate)`, result: file, humanInvolved: true,
    }).catch(() => {})
    res.json({ ok: true, cutNo, selectedImage: file, deliverable })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/genline/apply-ip-prompt — Field Gate "IP 프롬프트에 반영" 즉시 적용 (2026-09-16) ──
// 예전엔 이 버튼이 클립보드 복사 + .genline-review.json 로그만 남기고 실제 컷 데이터는
// 전혀 안 건드렸음(codi-gen-handoff 큐로도 안 보냄) — "반영됨" 표시만 보고 사용자는 실제
// 반영된 줄 알았는데 스튜디오 어디에도 안 남아있던 버그(실측 발견, CUT3 IP 프롬프트).
// IP 프롬프트는 자유 줄바꿈 텍스트라 V3_MAIN_FIELD_RE(줄 단위 필드 파서)에 태우기보다
// imagePrompt 하나만 곧바로 패치하는 전용 엔드포인트가 더 안전 — /api/genline/select와
// 동일한 getEpisodeOrThrow 패턴. episode 이중저장(최상위 cuts / episodes[id].cuts) 둘 다
// 갱신 — 최상위는 "지금 활성 에피소드"일 때만(다른 에피소드를 실수로 덮어쓰지 않도록).
app.post('/api/genline/apply-ip-prompt', (req, res) => {
  const { episodeId, cutNo, imagePrompt } = req.body || {}
  if (!episodeId || cutNo == null || !imagePrompt) return res.status(400).json({ ok: false, error: 'episodeId, cutNo, imagePrompt 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    const nestedCut = (ep.cuts || []).find(c => c.no === cutNo)
    if (!nestedCut) return res.status(404).json({ ok: false, error: `CUT ${cutNo} 없음` })
    nestedCut.imagePrompt = imagePrompt
    if (state.activeEpisodeId === episodeId && Array.isArray(state.cuts)) {
      const topCut = state.cuts.find(c => c.no === cutNo)
      if (topCut) topCut.imagePrompt = imagePrompt
    }
    saveStudioState(state)
    res.json({ ok: true, cutNo, imagePromptLen: imagePrompt.length })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/run-flow — prompts 저장 후 Flow 자동 실행 (SSE) ──
app.post('/api/run-flow', (req, res) => {
  const { ep, prompts, projectId, type, content, num } = req.body
  if (!prompts) return res.status(400).json({ error: 'prompts 데이터 필요' })
  const isInsta = type === 'insta'
  if (isInsta && (!content || !num)) {
    return res.status(400).json({ error: 'type=insta 사용 시 content(FD/RL/PT/ST)와 num(인스타 번호)이 모두 필요합니다' })
  }

  // 컷별 등장 인물(CH 필드) → 캐릭터 레코드로 해석해 prompts.json에 실어준다.
  // flow-automation.js가 인물별 얼굴 descriptor를 프롬프트에 주입하고 레퍼런스를 업로드한다.
  // 클라이언트가 cut.ch를 안 보내도 studio-state의 masterCode.ch에서 보강.
  try {
    const chars = loadCharacters()
    let stCuts = []
    try {
      const st = loadStudioState()
      const epNo = prompts.episode ?? ep
      const entry = Object.values(st.episodes || {}).find(e => String(e.episode?.number) === String(epNo))
      stCuts = entry?.cuts || []
    } catch { /* studio-state 없거나 매칭 실패 — cut.ch만으로 진행 */ }
    for (const c of (prompts.cuts || [])) {
      const chRaw = c.ch || c.chRaw
        || stCuts.find(sc => String(sc.no) === String(c.no))?.masterCode?.ch
        || ''
      const ids = resolveChToCharacterIds(chRaw)
      c.characters = ids.map(id => {
        const ch = chars[id] || {}
        return { id, name: ch.name || id, face: ch.face, closeup: ch.closeup, descriptor: ch.descriptor || '', flowCharacterName: ch.flowCharacterName || ch.name || id }
      })
    }
  } catch (e) {
    console.warn('[run-flow] 캐릭터 보강 경고:', e.message)
  }

  const promptsPath = mp.promptsJsonPath()
  fs.mkdirSync(path.dirname(promptsPath), { recursive: true })
  fs.writeFileSync(promptsPath, JSON.stringify(prompts, null, 2), 'utf-8')

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = data => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`) } catch {}
  }
  send({ type: 'saved', message: 'prompts.json 저장 완료' })

  // 에피소드 번호: prompts.episode 우선 (클라이언트 상태 싱크 문제 방지), ep는 fallback
  // insta 모드에서는 episode 번호가 아니라 content/num이 저장 위치를 결정한다.
  const episode = prompts.episode ?? ep ?? null
  const epDir = isInsta ? instaDir(content, num, INSTA_SUBDIR[content]) : mp.imagesDir(episode)
  // project_url.txt는 항상 콘텐츠 루트에 둔다(insta는 raw 하위가 아니라 {content}/{num}/ 바로 아래)
  const projectMarker = isInsta ? path.join(instaDir(content, num), 'project_url.txt') : path.join(epDir, 'project_url.txt')

  // project_url.txt 사전 확인 — 없으면 flow-automation.js가 stdin을 기다려 hang됨
  if (isInsta || episode != null) {
    // projectId가 요청에 포함된 경우 project_url.txt 자동 생성
    if (projectId && !fs.existsSync(projectMarker)) {
      fs.mkdirSync(path.dirname(projectMarker), { recursive: true })
      const projectUrl = `https://labs.google/fx/ko/tools/flow/project/${String(projectId).trim()}`
      fs.writeFileSync(projectMarker, projectUrl, 'utf-8')
      send({ type: 'log', level: 'info', message: `Flow 프로젝트 등록 완료: ${projectUrl}` })
    }

    if (!fs.existsSync(projectMarker)) {
      const label = isInsta ? `${content}/${num}` : `ep${episode}`
      const cliHint = isInsta ? `--type=insta --content=${content} --num=${num}` : `--ep=${episode}`
      send({ type: 'error', message: `Flow 프로젝트 미등록 (${label})\nproject_url.txt 없음 — 터미널에서 직접 실행하여 프로젝트 ID를 등록하세요:\n  node scripts/flow-automation.js ${cliHint}` })
      res.end()
      return
    }
  }

  const scriptPath = path.join(ROOT, 'scripts', 'flow-automation.js')
  const nodeArgs = [scriptPath]
  if (isInsta) {
    nodeArgs.push(`--type=insta`, `--content=${content}`, `--num=${num}`)
  } else if (episode != null) {
    nodeArgs.push(`--ep=${episode}`)
  }

  console.log(isInsta
    ? `[run-flow] INSTA content=${content} num=${num}`
    : `[run-flow] EP=${episode ?? 'all'} (req.ep=${ep ?? 'none'}, prompts.episode=${prompts.episode ?? 'none'})`)
  console.log(`[run-flow] spawn: ${process.execPath} ${nodeArgs.join(' ')}`)

  const proc = spawn(process.execPath, nodeArgs, { cwd: ROOT, env: process.env })

  const parseLine = line => {
    if (!line.trim()) return

    const progressMatch = line.match(/\[(\d+)\/(\d+)\].*CUT\s*(\d+)\s*생성/)
    if (progressMatch) {
      send({ type: 'progress', current: +progressMatch[1], total: +progressMatch[2], cutNo: +progressMatch[3] })
      return
    }
    const doneMatch = line.match(/\[(\d+)\/(\d+)\].*CUT\s*(\d+).*→/)
    if (doneMatch) {
      const cutNo = +doneMatch[3]
      send({ type: 'cut_done', current: +doneMatch[1], total: +doneMatch[2], cutNo })
      // cut 완료 시 파일 즉시 확인 후 cut_image 전송
      if (isInsta || episode != null) {
        const padded = String(cutNo).padStart(2, '0')
        const epUrlBase = mp.toMediaUrl(epDir)
        const epDirPath = epDir
        for (const suffix of ['_a', '_b', '']) {
          for (const ext of ['jpg', 'jpeg', 'png', 'webp']) {
            const fname = `cut_${padded}${suffix}.${ext}`
            if (fs.existsSync(path.join(epDirPath, fname))) {
              send({ type: 'cut_image', cutNo, url: `${epUrlBase}/${fname}` })
            }
          }
        }
      }
      return
    }
    const errMatch = line.match(/CUT\s*(\d+).*실패/)
    if (errMatch) {
      send({ type: 'cut_error', cutNo: +errMatch[1] })
      return
    }
    if (line.includes('성공') && line.includes('실패')) {
      send({ type: 'summary', message: line.trim() })
    }
  }

  // stdout / stderr 버퍼 분리 (혼합 시 라인 파싱 오류 방지)
  let outBuf = ''
  proc.stdout.on('data', chunk => {
    outBuf += chunk.toString()
    const lines = outBuf.split('\n')
    outBuf = lines.pop()
    lines.forEach(l => parseLine(l))
  })

  let errBuf = ''
  proc.stderr.on('data', chunk => {
    errBuf += chunk.toString()
    const lines = errBuf.split('\n')
    errBuf = lines.pop()
    lines.forEach(l => {
      const line = l.trim()
      if (!line) return
      console.error('[run-flow stderr]', line)
      // ExperimentalWarning 제외, 에러 관련 라인은 SSE로 전달
      if (!line.startsWith('ExperimentalWarning') &&
          (line.includes('Error') || line.includes('error') ||
           line.includes('오류') || line.includes('실패') || line.includes('치명'))) {
        send({ type: 'log', level: 'error', message: line })
      }
    })
  })

  proc.on('close', code => {
    if (outBuf.trim()) parseLine(outBuf)
    if (errBuf.trim()) {
      console.error('[run-flow stderr 잔여]', errBuf)
      send({ type: 'log', level: 'error', message: errBuf.trim() })
    }

    // code === null: 프로세스가 시그널로 강제 종료됨 (비정상)
    if (code === null) {
      console.error('[run-flow] 프로세스 비정상 종료 (signal kill)')
      send({ type: 'complete', success: false, code: null, reason: '프로세스가 예기치 않게 종료되었습니다 (signal)' })
    } else {
      console.log(`[run-flow] 종료 코드: ${code}`)
      send({ type: 'complete', success: code === 0, code })
    }

    // 완료 후 에피소드 디렉토리 전체 스캔 -> 누락된 cut_image 이벤트 전송
    if (episode != null) {
      const epDir = mp.imagesDir(episode)
      if (fs.existsSync(epDir)) {
        fs.readdirSync(epDir).sort().forEach(file => {
          const m = file.match(/^cut_(\d+)(?:_[a-z0-9]{1,2})?\.(jpg|jpeg|png|webp)$/i)
          if (m) send({ type: 'cut_image', cutNo: parseInt(m[1], 10), url: `${mp.toMediaUrl(mp.imagesDir(episode))}/${file}` })
        })
      }
    }

    res.end()
  })

  proc.on('error', err => {
    console.error('[run-flow] spawn 오류:', err.message)
    send({ type: 'error', message: `flow-automation 실행 실패: ${err.message}`, detail: err.code ?? '' })
    res.end()
  })

  // 클라이언트 연결 종료 시 proc.kill() 하지 않음
  // flow-automation.js는 20분 이상 걸리므로 SSE 연결 끊겨도 백그라운드에서 완료까지 실행
  req.on('close', () => {
    console.log('[run-flow] 클라이언트 연결 종료 (flow 프로세스는 계속 실행)')
  })
})

// ── ElevenLabs 목소리 목록 (클론 필터용) ─────────────────────
app.get('/api/elevenlabs/voices', async (req, res) => {
  const apiKey = req.headers['xi-api-key']
  if (!apiKey) return res.status(401).json({ error: 'API 키 없음' })
  try {
    const upstream = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': apiKey },
    })
    const body = await upstream.json()
    res.status(upstream.status).json(body)
  } catch (err) {
    res.status(502).json({ error: err.message })
  }
})

// ── POST /api/run-video — video-prompts 저장 후 Veo 자동 실행 (SSE) ──
// ⚠️ DEPRECATED (2026-09-02): video-automation.js(Flow/Veo puppeteer)는 벤더 UI 변경으로
//    반복적으로 깨져서 파이프라인에서 자동 호출을 중단했다. pipeline-leader의 G4 자동
//    트리거도 제거됨. 영상은 사람이 직접 제작 → "영상 만들기" 탭에서 /api/upload-cut-video로
//    업로드하는 수동 워크플로가 정식 경로. 이 엔드포인트/스크립트는 수동 재시도용으로만 남김.
app.post('/api/run-video', (req, res) => {
  const { ep, cut, ratio, prompts } = req.body
  if (!prompts) return res.status(400).json({ error: 'prompts 데이터 필요' })

  const promptsPath = mp.videoPromptsPath()
  fs.mkdirSync(path.dirname(promptsPath), { recursive: true })
  fs.writeFileSync(promptsPath, JSON.stringify(prompts, null, 2), 'utf-8')

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()

  const send = data => {
    try { res.write(`data: ${JSON.stringify(data)}\n\n`) } catch {}
  }
  send({ type: 'saved', message: 'video-prompts.json 저장 완료' })

  const episode    = prompts.episode ?? ep ?? null
  const scriptPath = path.join(ROOT, 'scripts', 'video-automation.js')
  const nodeArgs   = [scriptPath]
  if (episode != null) nodeArgs.push(`--ep=${episode}`)
  if (cut != null)     nodeArgs.push(`--cut=${cut}`)
  if (ratio)           nodeArgs.push(`--ratio=${ratio}`)

  console.log(`[run-video] EP=${episode ?? 'all'} CUT=${cut ?? 'all'} ratio=${ratio ?? '9:16'} (req.ep=${ep ?? 'none'}, prompts.episode=${prompts.episode ?? 'none'})`)
  console.log(`[run-video] spawn: ${process.execPath} ${nodeArgs.join(' ')}`)

  const proc = spawn(process.execPath, nodeArgs, { cwd: ROOT, env: process.env })

  const parseLine = line => {
    if (!line.trim()) return
    // 실제 로그: ⏳ [1/5] CUT 3 영상 생성 중…
    const progressMatch = line.match(/\[(\d+)\/(\d+)\].*CUT\s*(\d+)\s*영상\s*생성/)
    if (progressMatch) {
      send({ type: 'progress', current: +progressMatch[1], total: +progressMatch[2], cutNo: +progressMatch[3] })
      return
    }
    // 실제 로그: ✅ [1/5] CUT 3 → downloads\video\ep4\cut_03.mp4 (ok)
    const doneMatch = line.match(/\[(\d+)\/(\d+)\].*CUT\s*(\d+).*→\s*(\S+\.mp4)/i)
    if (doneMatch) {
      const cutNo = +doneMatch[3]
      const url   = '/' + doneMatch[4].replace(/\\/g, '/')
      send({ type: 'cut_done',  current: +doneMatch[1], total: +doneMatch[2], cutNo })
      send({ type: 'cut_video', current: +doneMatch[1], total: +doneMatch[2], cutNo, url })
      return
    }
    // .mp4 없는 → 라인 (예외 케이스 폴백)
    const doneBasic = line.match(/\[(\d+)\/(\d+)\].*CUT\s*(\d+).*→/)
    if (doneBasic) {
      send({ type: 'cut_done', current: +doneBasic[1], total: +doneBasic[2], cutNo: +doneBasic[3] })
      return
    }
    const errMatch = line.match(/CUT\s*(\d+).*실패/)
    if (errMatch) {
      send({ type: 'cut_error', cutNo: +errMatch[1] })
    }
  }

  let outBuf = ''
  proc.stdout.on('data', chunk => {
    outBuf += chunk.toString()
    const lines = outBuf.split('\n')
    outBuf = lines.pop()
    lines.forEach(l => parseLine(l))
  })

  let errBuf = ''
  proc.stderr.on('data', chunk => {
    errBuf += chunk.toString()
    const lines = errBuf.split('\n')
    errBuf = lines.pop()
    lines.forEach(l => {
      const line = l.trim()
      if (!line || line.startsWith('ExperimentalWarning')) return
      console.error('[run-video stderr]', line)
      if (line.includes('Error') || line.includes('error') ||
          line.includes('오류') || line.includes('실패') || line.includes('치명')) {
        send({ type: 'log', level: 'error', message: line })
      }
    })
  })

  proc.on('close', code => {
    if (outBuf.trim()) parseLine(outBuf)
    if (errBuf.trim()) {
      console.error('[run-video stderr 잔여]', errBuf)
      send({ type: 'log', level: 'error', message: errBuf.trim() })
    }
    if (code === null) {
      send({ type: 'complete', success: false, code: null, reason: '프로세스가 예기치 않게 종료되었습니다 (signal)' })
    } else {
      console.log(`[run-video] 종료 코드: ${code}`)
      send({ type: 'complete', success: code === 0, code })
    }
    res.end()
  })

  proc.on('error', err => {
    console.error('[run-video] spawn 오류:', err.message)
    send({ type: 'error', message: `video-automation 실행 실패: ${err.message}`, detail: err.code ?? '' })
    res.end()
  })

  req.on('close', () => {
    console.log('[run-video] 클라이언트 연결 종료 (video 프로세스는 계속 실행)')
  })
})

// ── /api/pipeline/* — scripts/pipeline-leader.js(G1~G5 MCP 체이닝 오케스트레이터,
// 실측 검증 완료 2026-08-10)를 웹에서 spawn/조회/중지하는 배관. /api/run-video와
// 동일한 child_process.spawn 패턴 — 다른 점은 pipeline-leader.js는 SSE 1회성 스트림이
// 아니라 --once 없이 계속 폴링하는 장시간 백그라운드 프로세스라, 응답을 바로 반환하고
// 로그는 별도 버퍼에 쌓아뒀다가 /status로 조회하는 구조로 뺐다.
let pipelineProc = null
let pipelineMeta = null   // { episodeId, startStage, endStage, startedAt, pid }
let pipelineLogs = []      // 최근 로그 라인 버퍼 (최대 200줄 유지, 조회 시 최근 20줄만 반환)

function pushPipelineLog(line) {
  if (!line) return
  pipelineLogs.push(line)
  if (pipelineLogs.length > 200) pipelineLogs = pipelineLogs.slice(-200)
}

// ① POST /api/pipeline/start
app.post('/api/pipeline/start', (req, res) => {
  const { episodeId, startStage, endStage, autoMaking } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  if (pipelineProc) {
    return res.status(409).json({ error: '이미 실행 중인 파이프라인이 있습니다', meta: pipelineMeta })
  }

  const from = startStage || 'g1'
  const to = endStage || 'g5'
  const scriptPath = path.join(ROOT, 'scripts', 'pipeline-leader.js')
  const nodeArgs = [scriptPath, `--episode=${episodeId}`, `--from=${from}`, `--to=${to}`]
  // 메이킹 컷(GRAPHIC/CAPCUT/BROLL) 자동 제작 — 기본 ON, 명시적으로 끌 때만 --making=off
  if (autoMaking === false) nodeArgs.push('--making=off')

  console.log(`[pipeline] spawn: ${process.execPath} ${nodeArgs.join(' ')}`)
  const proc = spawn(process.execPath, nodeArgs, { cwd: ROOT, env: process.env })

  pipelineLogs = []
  pipelineMeta = { episodeId, startStage: from, endStage: to, startedAt: new Date().toISOString(), pid: proc.pid }
  pipelineProc = proc

  proc.stdout.on('data', chunk => {
    chunk.toString().split('\n').filter(l => l.trim()).forEach(l => { console.log('[pipeline]', l); pushPipelineLog(l) })
  })
  proc.stderr.on('data', chunk => {
    chunk.toString().split('\n').filter(l => l.trim()).forEach(l => { console.error('[pipeline stderr]', l); pushPipelineLog(l) })
  })
  proc.on('close', code => {
    console.log(`[pipeline] 종료 코드: ${code}`)
    pushPipelineLog(`[프로세스 종료, 코드: ${code}]`)
    pipelineProc = null
  })
  proc.on('error', err => {
    console.error('[pipeline] spawn 오류:', err.message)
    pushPipelineLog(`[spawn 오류: ${err.message}]`)
    pipelineProc = null
  })

  res.json({ success: true, pid: proc.pid, episodeId, startStage: from, endStage: to })
})

// ② GET /api/pipeline/status
app.get('/api/pipeline/status', (req, res) => {
  res.json({
    running: !!pipelineProc,
    meta: pipelineMeta,
    logs: pipelineLogs.slice(-20),
  })
})

// ③ POST /api/pipeline/stop
app.post('/api/pipeline/stop', (req, res) => {
  if (!pipelineProc) return res.status(400).json({ error: '실행 중인 파이프라인이 없습니다' })
  pipelineProc.kill('SIGTERM')
  pipelineProc = null
  res.json({ success: true })
})

// ── 화면 녹화(screen-recorder.js) — G2/G3 등 자동화 진행 과정을 메이킹 영상으로 남기기 위함 ──
let recordingStartedAt = null // duration 계산용. screen-recorder.js 모듈은 이 값을 모름(관심사 분리).

// BROLL/CAPCUT 녹화 공용 대기 상태 — start()에서 body.broll 또는 body.capcut이 오면
// 여기 채워두고, stop() 시점에 raw 녹화본을 자동으로 트림+1080x1920 스케일 편집해서
// 최종 컷 영상으로 확정한다(editBrollRaw, 두 모드가 완전히 동일한 편집 로직 공유).
// 사용자 확정(2026-08-17): "녹화 후 편집을 거쳐 최종영상이 되어야 한다 + 편집도 사전 설정으로
// 수동 없이 자동 진행". raw 원본은 삭제하지 않고 downloads/making/에 보관(재편집 대비).
let pendingBrollEdit = null // { epNum, cutNo, targetDuration, trimMode, rawPath }

// CapCut 데스크톱 앱의 실행 여부 + 창 좌표를 조회. capcut-window.ps1은 ASCII 전용
// 파일(한글 주석이 Add-Type C# 파싱을 깨뜨린 전례가 있어 win-file-dialog-helper.ps1과
// 동일 관례 유지)이라 창 제목은 Base64로 받아 여기서 UTF-8로 디코딩한다.
function getCapCutWindow() {
  try {
    const helperPath = path.join(CODE_ROOT, 'scripts', 'capcut-window.ps1')
    const out = execFileSync('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helperPath,
    ], { encoding: 'utf-8' }).trim()
    const data = JSON.parse(out)
    if (!data.running) return { running: false }
    return {
      running: true,
      pid: data.pid,
      windowTitle: data.windowTitleB64 ? Buffer.from(data.windowTitleB64, 'base64').toString('utf-8') : '',
      region: { x: data.x, y: data.y, w: data.width, h: data.height },
    }
  } catch (err) {
    return { running: false, error: err.message }
  }
}

// GET /api/capcut-window — CapCut 실행 여부 확인(MakingTab CAPCUT 섹션의 "상태 확인" 버튼)
app.get('/api/capcut-window', (req, res) => {
  res.json(getCapCutWindow())
})

// 현재 포커스된(맨 앞) 창의 화면 좌표 — BROLL "화면 녹화"가 "전체화면" 모드로 데스크톱
// 전체(여러 모니터+겹친 창까지)를 그대로 찍어버리던 문제 수정용(2026-09-17, 사용자가
// 녹화해보니 스튜디오 창+유튜브 창이 다 같이 찍혀 있던 걸 발견). "대상 화면으로 전환하세요"
// 카운트다운이 끝나는 시점 = 클라이언트가 이 요청을 보내는 시점이므로, 그때 맨 앞 창을
// 그대로 크롭 영역으로 쓰면 사람이 좌표를 몰라도 항상 "지금 전환한 그 창만" 녹화된다.
function getForegroundWindow() {
  try {
    const helperPath = path.join(CODE_ROOT, 'scripts', 'foreground-window.ps1')
    const out = execFileSync('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', helperPath,
    ], { encoding: 'utf-8' }).trim()
    const data = JSON.parse(out)
    if (!data.found) return null
    return {
      processName: data.processName,
      windowTitle: data.titleB64 ? Buffer.from(data.titleB64, 'base64').toString('utf-8') : '',
      region: { x: data.x, y: data.y, w: data.width, h: data.height },
    }
  } catch {
    return null
  }
}

// ── 브라우저 열기(공용) ──────────────────────────────────────────────
// 사람이 직접 보고·검색·재생하는 평범한 새 Chrome 창(자동화 대상 아님 → CDP/9222 프로필과 별개).
// 2026-09-17 메이킹 탭 "윈도우 녹화 구조"의 유튜브 검색 창에서 시작 → 2026-09-24 레퍼런스 보드(핀터레스트)·
// 인스타 운영실에서도 쓰도록 공용화. 서버가 아무 주소나 열지 않게 target 프리셋 + 허용 도메인만.
const OPEN_BROWSER_HOSTS = /(^|\.)(youtube\.com|pinterest\.com|pinterest\.co\.kr|pin\.it|instagram\.com|tiktok\.com)$/i
function openBrowserUrl({ target = 'youtube', query = '', url = '' } = {}) {
  const q = String(query || '').trim()
  if (target === 'youtube') return q ? `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}` : 'https://www.youtube.com'
  if (target === 'pinterest') return q ? `https://kr.pinterest.com/search/pins/?q=${encodeURIComponent(q)}` : 'https://kr.pinterest.com'
  if (target === 'instagram') {
    const h = q.replace(/^@/, '')
    return /^[A-Za-z0-9._]{1,30}$/.test(h) ? `https://www.instagram.com/${h}/` : 'https://www.instagram.com'
  }
  if (target === 'instagram-signup') return 'https://www.instagram.com/accounts/emailsignup/'
  if (target === 'url') {
    let u; try { u = new URL(String(url)) } catch { return null }
    return (u.protocol === 'https:' && OPEN_BROWSER_HOSTS.test(u.hostname)) ? u.href : null
  }
  return null
}
// 인스타그램은 본계정(기본 Chrome 프로필)이 아니라 서여리로 로그인된 sub 프로필로 열어야
// 방문·좋아요·저장이 서여리 계정 신호로 쌓인다(2026-11-04 성준님 버그 리포트: 본계정으로 열리고 있었음).
// start_gen.bat이 Flow 서브 세션에 쓰는 것과 동일한 프로필(flowProfileDir('sub'))을 재사용 — 이미 로그인돼 있음.
function openChromeWindow(url, profileDir) {
  const chromePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find(p => fs.existsSync(p))
  if (!chromePath) { const e = new Error('Chrome 실행 파일을 찾을 수 없습니다'); e.statusCode = 404; throw e }
  const args = profileDir ? [`--user-data-dir=${profileDir}`, '--no-first-run', '--no-default-browser-check', '--new-window', url] : ['--new-window', url]
  const child = spawn(chromePath, args, { detached: true, stdio: 'ignore', windowsHide: false })
  child.unref()
}
// { target: youtube|pinterest|instagram|instagram-signup|url, query?, url? }
// 2026-11-15: "채널 연결 오류" 버그 수정 — 인스타그램처럼 studio.youtube.com(로그인 필요한 영상 편집·
// 분석 화면)도 기본 Chrome 프로필(서여리 계정 로그인 안 돼 있음)이 아니라 서여리로 로그인된 sub
// 프로필로 열어야 한다. www.youtube.com 공개 페이지(채널 열기 등)는 로그인이 필요 없어 기본 프로필 그대로.
const NEEDS_YEORI_PROFILE_HOSTS = /(^|\.)(instagram\.com|studio\.youtube\.com)$/i
app.post('/api/open-browser', (req, res) => {
  const url = openBrowserUrl(req.body || {})
  if (!url) return res.status(400).json({ error: '열 수 없는 주소입니다(유튜브·핀터레스트·인스타·틱톡만 허용)' })
  const needsYeoriProfile = NEEDS_YEORI_PROFILE_HOSTS.test(new URL(url).hostname)
  try { openChromeWindow(url, needsYeoriProfile ? mp.flowProfileDir('sub') : undefined); res.json({ success: true, url }) }
  catch (err) { res.status(err.statusCode || 500).json({ error: err.message }) }
})
// 기존 메이킹 탭 호환 — 유튜브 검색 창
app.post('/api/open-recording-browser', (req, res) => {
  const url = openBrowserUrl({ target: 'youtube', query: req.body?.query })
  try { openChromeWindow(url); res.json({ success: true, url }) }
  catch (err) { res.status(err.statusCode || 500).json({ error: err.message }) }
})

app.post('/api/recording/start', async (req, res) => {
  const { outputPath: bodyOutputPath, stage, cutNo, pl, options, broll, capcut } = req.body || {}
  const stageNum = stage != null ? String(stage).replace(/[^0-9]/g, '') : ''

  // stage+pl이 둘 다 오면 codebook.json의 PL.making_record["G{n}-R"][pl]로 이 조합이
  // 애초에 녹화 대상인지 조회 — null이면 ffmpeg를 띄우지 않고 skip 응답으로 끝낸다.
  let makingEntry
  if (stageNum && pl) {
    try {
      const codebookPath = path.join(CODE_ROOT, 'scripts', 'codebook.json')
      const codebook = JSON.parse(fs.readFileSync(codebookPath, 'utf-8'))
      const stepDef = codebook.PL?.making_record?.[`G${stageNum}-R`]
      makingEntry = stepDef ? stepDef[pl] : undefined
    } catch (err) {
      // codebook을 못 읽으면 검증 없이 기존처럼 녹화 진행(가용성 우선)
      makingEntry = undefined
    }
  }
  if (makingEntry === null) {
    return res.json({ success: true, skipped: true, reason: '해당 PL코드는 이 단계 녹화 불필요' })
  }

  // capcut 모드는 region을 body.options에서 받지 않고 CapCut 창을 자동 감지해 덮어쓴다
  // (창을 못 찾으면 null — screenRecorder가 전체화면으로 폴백).
  let recordOptions = options || {}
  let outputPath = bodyOutputPath
  if (broll) {
    if (cutNo == null || !broll.epNum) {
      return res.status(400).json({ error: 'broll 모드는 cutNo, broll.epNum이 필요합니다' })
    }
    const padded = String(cutNo).padStart(2, '0')
    outputPath = path.join(mp.makingDir(broll.epNum), 'raw', `broll_cut${padded}.mp4`)
    // 사람이 "전체화면" 모드를 고르면(region 명시 안 함) 진짜 데스크톱 전체(여러 모니터+겹친
    // 창까지)를 그대로 찍어서, 녹화 결과가 대상 영상이 아니라 스튜디오 창까지 같이 찍힌 화면이
    // 돼버리는 문제가 실측 확인됨(2026-09-17). "3초 후 대상 화면으로 전환하세요" 카운트다운이
    // 끝나는 시점 = 이 요청이 오는 시점이므로, 그때 맨 앞 창을 자동으로 크롭 영역으로 써서
    // "방금 전환한 그 창만" 찍히게 한다. 감지 실패 시에만 기존 전체화면으로 안전하게 폴백.
    if (!recordOptions.region) {
      const fg = getForegroundWindow()
      if (fg?.region?.w > 0 && fg?.region?.h > 0) recordOptions = { ...recordOptions, region: fg.region }
    }
  } else if (capcut) {
    if (cutNo == null || !capcut.epNum) {
      return res.status(400).json({ error: 'capcut 모드는 cutNo, capcut.epNum이 필요합니다' })
    }
    // CapCut 창을 못 찾으면(미실행 등) region만 null로 남겨 전체화면으로 폴백 — 여기서
    // 하드 에러로 막지 않는다(사전 상태 확인은 MakingTab의 "CapCut 상태 확인" 버튼이 담당).
    const win = getCapCutWindow()
    recordOptions = { ...recordOptions, region: win.running ? win.region : null }
    outputPath = path.join(mp.makingDir(capcut.epNum), 'raw', `capcut_cut${cutNo}.mp4`)
  } else if (outputPath) {
    outputPath = path.isAbsolute(outputPath) ? outputPath : path.join(MEDIA_ROOT, outputPath)
  } else {
    if (!stageNum || !cutNo) {
      return res.status(400).json({ error: 'outputPath가 없으면 stage, cutNo가 필요합니다' })
    }
    const state = loadStudioState()
    const activeEpNum = state.episode?.number
    if (!activeEpNum) return res.status(400).json({ error: '활성 에피소드가 없습니다' })
    outputPath = path.join(mp.makingDir(activeEpNum), `g${stageNum}r_cut${cutNo}.mp4`)
  }
  try {
    const result = await screenRecorder.start(outputPath, recordOptions)
    recordingStartedAt = Date.now()
    const editSpec = broll || capcut
    pendingBrollEdit = editSpec ? {
      epNum: editSpec.epNum,
      cutNo,
      targetDuration: parseFloat(editSpec.targetDuration) || null,
      trimMode: editSpec.trimMode === 'start' ? 'start' : 'end',
      rawPath: outputPath,
    } : null
    res.json({
      ...result,
      ...(makingEntry ? { source: makingEntry.source, target: makingEntry.target } : {}),
    })
  } catch (err) {
    res.status(409).json({ error: err.message })
  }
})

function ffprobeDuration(filePath) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', filePath,
    ])
    let out = ''
    proc.stdout.on('data', chunk => { out += chunk.toString() })
    proc.on('close', code => {
      const dur = parseFloat(out.trim())
      code === 0 && !isNaN(dur) ? resolve(dur) : reject(new Error('ffprobe 길이 조회 실패'))
    })
    proc.on('error', reject)
  })
}

// 입력 영상의 실제 픽셀 크기 [w, h] 조회 (자막 합성 등 "입력과 동일 규격 출력" 용도).
function ffprobeVideoSize(filePath) {
  return new Promise((resolve) => {
    const proc = spawn('ffprobe', [
      '-v', 'error', '-select_streams', 'v:0',
      '-show_entries', 'stream=width,height',
      '-of', 'csv=s=x:p=0', filePath,
    ])
    let out = ''
    proc.stdout.on('data', chunk => { out += chunk.toString() })
    proc.on('close', () => {
      const m = out.trim().match(/^(\d+)x(\d+)/)
      resolve(m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : null)
    })
    proc.on('error', () => resolve(null))
  })
}

// raw 녹화본을 목표 길이로 트림 + 컷 규격(에피소드 화면비율) 스케일/크롭해서 최종 컷 영상으로 확정.
// force_original_aspect_ratio=increase(짧은 변을 목표 이상으로 키움) 후 중앙 crop.
async function editBrollRaw({ rawPath, cutNo, epNum, targetDuration, trimMode }) {
  const rawDuration = await ffprobeDuration(rawPath)
  const target = targetDuration || rawDuration
  const ssOffset = rawDuration > target && trimMode === 'end' ? rawDuration - target : 0

  const { w: CW, h: CH } = episodeCutDims(epNum)
  const finalDir = mp.videoDir(epNum)
  fs.mkdirSync(finalDir, { recursive: true })
  const padded = String(cutNo).padStart(2, '0')
  const finalPath = path.join(finalDir, `cut_${padded}.mp4`)

  // 화면 녹화 당시 시스템/탭 볼륨이 낮으면 스테레오 믹스가 그대로 작게 잡아버림(2026-09-17
  // 실측: 평균 -52dB, 최대 -38dB — 재생하면 거의 무음처럼 들림). 매번 사람이 녹화 전 볼륨을
  // 최대로 맞추게 강제하는 대신, 최종 편집 단계에서 dynaudnorm으로 자동 보정 — 조용한 구간은
  // 키우고 원래 크던 구간은 클리핑 없이 유지(고정 dB 부스트보다 안전).
  const rawHasAudio = await hasAudioStream(rawPath)

  await new Promise((resolve, reject) => {
    const args = ['-y']
    if (ssOffset > 0) args.push('-ss', String(ssOffset))
    args.push('-i', rawPath, '-t', String(target))
    args.push('-vf', `scale=${CW}:${CH}:force_original_aspect_ratio=increase,crop=${CW}:${CH},format=yuv420p`)
    // 스테레오 믹스로 잡히는 실제 녹음이 워낙 작아서(실측 최대 -38dB) dynaudnorm 기본
    // 게인상한(약 +20dB, m=10)으로는 -19dB까지밖에 안 올라와 여전히 작게 들림(2026-09-17
    // 사용자 재확인) — m=50(약 +34dB 상한)으로 올려서 실측 최대 -4dB까지 확인, 이 정도면
    // 확실히 들리는 수준.
    if (rawHasAudio) args.push('-af', 'dynaudnorm=f=200:g=15:m=50:p=0.95', '-c:a', 'aac', '-b:a', '192k')
    args.push(
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '60', '-movflags', '+faststart',
      finalPath,
    )
    const proc = spawn('ffmpeg', args, { windowsHide: true })
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg 편집 종료 코드 ${code}`)))
    proc.on('error', reject)
  })

  const finalStat = fs.statSync(finalPath)
  // 화면녹화(BROLL/CapCut/URL 캡처) 결과 — 실사 푸티지라 커터 켄번스 대상 아님.
  recordCutMotion(epNum, cutNo, { method: 'record', motion: null, baked: true, duration: target })
  return { finalPath, finalSizeBytes: finalStat.size, finalDuration: target, rawDuration }
}

// /api/recording/stop(브라우저)과 MCP 도구 stop_capcut_recording이 공유하는 핵심 로직.
async function stopRecording() {
  let rawResult
  try {
    rawResult = await screenRecorder.stop()
  } catch (err) {
    err.statusCode = 400
    throw err
  }
  const duration = recordingStartedAt ? (Date.now() - recordingStartedAt) / 1000 : null
  recordingStartedAt = null

  const edit = pendingBrollEdit
  pendingBrollEdit = null
  if (!edit) {
    return { ...rawResult, duration }
  }
  if (!rawResult.success) {
    const e = new Error('원본 녹화 실패(파일 생성 안 됨)')
    e.statusCode = 500
    e.extra = { raw: rawResult }
    throw e
  }

  try {
    const editResult = await editBrollRaw(edit)
    return { rawPath: rawResult.path, rawSizeBytes: rawResult.sizeBytes, hasAudio: rawResult.hasAudio, ...editResult }
  } catch (err) {
    const e = new Error(`자동 편집 실패: ${err.message}`)
    e.statusCode = 500
    e.extra = { rawPath: rawResult.path }
    throw e
  }
}

app.post('/api/recording/stop', async (req, res) => {
  try {
    const result = await stopRecording()
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, ...(err.extra || {}) })
  }
})

// GET /api/making-files — downloads/making/ep{N}/ 폴더의 녹화본 목록 반환
app.get('/api/making-files', (req, res) => {
  const epNum = req.query.epNum
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  const dir = mp.makingDir(epNum)
  if (!fs.existsSync(dir)) return res.json({ files: [] })
  try {
    const files = fs.readdirSync(dir)
      .map(name => ({ name, stat: fs.statSync(path.join(dir, name)) }))
      .filter(({ stat }) => stat.isFile())
      .map(({ name, stat }) => ({ name, sizeBytes: stat.size, createdAt: stat.birthtime.toISOString() }))
    res.json({ files })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// G5-M: 컷 번호 순서대로 확정된 downloads/video/ep{N}/cut_{NN}.mp4(YEORI든
// BROLL/CAPCUT/GRAPHIC이든 이제 전부 이 위치·네이밍으로 모임 — 컷타입별로 분기할
// 필요 없이 "이 컷 번호 파일이 있는지"만 보면 됨)를 이어붙여
// downloads/making/ep{N}/ep{N}_making.mp4로 조립. /api/concat-video(G5, "_final" 우선)와
// 같은 ffmpeg concat 패턴이되 대상 폴더·의미가 다름(그쪽은 발행용, 여긴 메이킹 필름).
// /api/making-assemble(브라우저)과 MCP 도구 assemble_making_film이 공유하는 핵심 로직 —
// mcpRouter 쪽은 예전에 selfFetch로 이 라우트를 다시 호출했다가 터널 왕복 지연으로
// 실패한 적이 있어(위 mcpRouter 선언부 주석 참고) 함수 직접 호출로 공유한다.
async function assembleMakingFilm(epNum) {
  const state = loadStudioState()

  let epId, ep
  if (epNum) {
    const entry = Object.entries(state.episodes || {}).find(([, e]) => e.episode?.number === Number(epNum))
    if (!entry) { const e = new Error(`에피소드 번호 ${epNum} 없음`); e.statusCode = 404; throw e }
    ;[epId, ep] = entry
  } else {
    epId = state.activeEpisodeId
    ep = state.episodes?.[epId]
    if (!ep) { const e = new Error('활성 에피소드가 없습니다'); e.statusCode = 400; throw e }
    epNum = ep.episode?.number
  }
  const episodeCode = resolveEpisodeCode(ep.episode, epId)
  const cuts = (ep.cuts || []).slice().sort((a, b) => a.no - b.no)
  if (!cuts.length) { const e = new Error('컷이 없습니다'); e.statusCode = 400; throw e }

  const videoDir = mp.videoDir(epNum)
  // concat-video와 동일 이유 — 다른 컷의 PIP 배경 소스로만 쓰이는 컷은 독립된 컷으로 또
  // 나오면 안 됨(2026-09-17). 파일은 남겨두고 이 조립에서만 제외.
  const pipTargets = new Set()
  for (const c of cuts) {
    for (const spec of Object.values(c.pipSegments || {})) {
      if (spec?.target != null) pipTargets.add(Number(spec.target))
    }
  }
  const includedCuts = []
  const skippedCuts = []
  const files = []
  for (const c of cuts) {
    if (pipTargets.has(c.no)) continue
    const padded = String(c.no).padStart(2, '0')
    // 파생본 우선순위: 모션 자막(_subtitle) > 손글씨 오버레이(_overlay) > 원본 cut_NN.mp4.
    // (원본은 항상 보존 — 파생본은 그 위에 얹은 결과)
    // 최종 영상 조립과 같은 규칙(mp.pickCutSource) — 유효한 파생본 중 마지막에 만든 것, 없으면 원본.
    const p = mp.pickCutSource(videoDir, c.no).path
    if (p && fs.existsSync(p)) {
      files.push(p)
      includedCuts.push(c.no)
    } else {
      skippedCuts.push(c.no)
    }
  }
  if (!files.length) {
    const e = new Error('합칠 영상이 하나도 없습니다(모든 컷의 cut_NN.mp4 없음)')
    e.statusCode = 404
    e.extra = { skippedCuts }
    throw e
  }

  const makingDir = mp.makingDir(epNum)
  fs.mkdirSync(makingDir, { recursive: true })
  const outFile = path.join(makingDir, `ep${epNum}_making.mp4`)

  // 컷마다 해상도/픽셀포맷/프레임레이트/오디오 유무가 다를 수 있어(IG_R02 실측:
  // GRAPHIC/CAPCUT 캡처는 1080x1920/yuv444p/25fps/무음, G4 생성 영상은
  // 720x1280/yuv420p/24fps/오디오 있음 — 2026-08-28 확인) 예전처럼 concat 데뮤서 +
  // -c copy(스트림 복사)로 이어붙이면 내부 스트림 속성이 뒤섞여 재생 불가능하거나
  // 오디오가 통째로 사라진 파일이 나온다(실측 확인). 매 컷을 공통 규격
  // (1080x1920/yuv420p/30fps, 오디오 없으면 무음 채움)으로 맞춘 뒤 필터 concat으로
  // 재인코딩해서 합친다. 규격은 에피소드 화면비율(LF/SF=1920x1080).
  const { w: MK_W, h: MK_H } = episodeCutDims(epNum)
  const MK_FPS = 30
  const inputArgs = []
  const filterParts = []
  const concatLabels = []
  for (let i = 0; i < files.length; i++) {
    const f = files[i]
    inputArgs.push('-i', f)
    filterParts.push(
      `[${i}:v]scale=${MK_W}:${MK_H}:force_original_aspect_ratio=decrease,pad=${MK_W}:${MK_H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${MK_FPS}[v${i}]`
    )
    if (await hasAudioStream(f)) {
      filterParts.push(`[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo[a${i}]`)
    } else {
      const dur = await getMediaDuration(f)
      filterParts.push(`anullsrc=r=44100:cl=stereo,atrim=0:${dur || 1}[a${i}]`)
    }
    concatLabels.push(`[v${i}][a${i}]`)
  }
  filterParts.push(`${concatLabels.join('')}concat=n=${files.length}:v=1:a=1[vout][aout]`)

  const code = await new Promise((resolve) => {
    let errBuf = ''
    const proc = spawn('ffmpeg', [
      '-y', ...inputArgs,
      '-filter_complex', filterParts.join(';'),
      '-map', '[vout]', '-map', '[aout]',
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
      '-c:a', 'aac', '-b:a', '128k',
      outFile,
    ], { windowsHide: true })
    proc.stderr.on('data', d => { errBuf += d.toString() })
    proc.on('close', c => { if (c !== 0) console.error('[making-assemble]', errBuf.slice(-300)); resolve(c) })
    proc.on('error', () => resolve(1))
  })

  if (code !== 0) {
    const e = new Error('FFmpeg concat 실패')
    e.statusCode = 500
    e.extra = { includedCuts, skippedCuts }
    throw e
  }

  const duration = await getMediaDuration(outFile)

  const gData = loadGpointsFile()
  const epData = { ...gData[episodeCode] }
  epData.g5m = true
  epData.g5mUpdatedAt = new Date().toISOString()
  gData[episodeCode] = epData
  saveGpointsFile(gData)

  return { outputPath: outFile, includedCuts, skippedCuts, duration }
}

app.post('/api/making-assemble', async (req, res) => {
  try {
    const result = await assembleMakingFilm(req.body?.epNum)
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, ...(err.extra || {}) })
  }
})

// ── POST /api/promote-making-to-raw — 메이킹 필름을 발행 파이프라인 최종본 자리로 복사 ──
// finishMode='assemble' 흐름의 마지막 단계. assemble_making_film은
// downloads/making/ep{N}/ep{N}_making.mp4를 만드는데, 발행/패키징(check-final,
// package-final)은 downloads/output/ep{N}/ep{N}_raw.mp4를 찾는다 — 그 갭을 메운다.
app.post('/api/promote-making-to-raw', (req, res) => {
  const { epNum } = req.body || {}
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  const src = path.join(mp.makingDir(epNum), `ep${epNum}_making.mp4`)
  if (!fs.existsSync(src)) return res.status(404).json({ error: `메이킹 필름 없음: ${src}` })
  try {
    const outDir = mp.outputDir(epNum)
    fs.mkdirSync(outDir, { recursive: true })
    const dest = path.join(outDir, `ep${epNum}_raw.mp4`)
    fs.copyFileSync(src, dest)
    res.json({ success: true, from: src, to: dest, sizeKB: Math.round(fs.statSync(dest).size / 1024) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── 릴스 최종화 ────────────────────────────────────────────────────
// 파싱된 컷 + 05_video/cut_NN.mp4 → 컷별 편집 판단(레터박스/자막/SFX) → concat →
// 자막 번인 → SFX/BGM 믹스 → 07_output/{CODE}_final.mp4. lib/reelFinalize.js 참조.
// 대본(ep.cuts)이 state 에 없으면 01_script 의 v3 대본 파일을 직접 파싱한다.

// GET — 실행 없이 컷별 판단만 미리보기 (메이킹 탭 테이블용)
app.get('/api/reel-finalize/plan', async (req, res) => {
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(req.query.epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const cuts = resolveEpisodeCuts(ep, code)
    if (!cuts.length) return res.status(400).json({ error: '컷/대본이 없습니다 (스크립트 업로드 또는 01_script 확인)' })
    const { decideCut, sfxEffective, ffprobeDuration, overlaySuppressesCaption } = await import('./lib/reelFinalize.js')
    const vdir = mp.videoDir(req.query.epNum)
    // 실제 최종화(finalizeReel)와 같은 규칙으로 보여준다 — 메이킹 탭 자막·말풍선본을 쓰는 컷과
    // 텍스트카드 컷은 자막 번인 생략. (미리보기는 "자막 굽는다"인데 실제는 안 굽는 불일치 방지)
    // 2026-12-04(STS 배선누락 수정과 함께 정정): 이 미리보기는 지금까지 pk.derived가 있으면
    // 무조건 "번인 생략"으로 표시해서, 실제 finalizeReel(overlaySuppressesCaption — 말풍선
    // 노출구간과 안 겹치면 같이 번인)과 종종 어긋났다(그 함수를 공유하려던 2026-11-19 취지와
    // 반대). pickCutSource가 이제 'final'(STS, 화면엔 전혀 안 그림)도 derived로 반환하면서
    // 이 불일치가 더 눈에 띄게 돼 — 미리보기도 같은 함수로 판정하게 맞춘다.
    const mm = readCutManifest(req.query.epNum)
    const base = cuts.slice().sort((a, b) => a.no - b.no).map((c) => {
      const d = decideCut(c)
      const pk = mp.pickCutSource(vdir, c.no)
      let captionSkipReason = null
      if (pk.derived && overlaySuppressesCaption(vdir, c, pk.derived)) captionSkipReason = pk.derived === 'subtitle' ? '메이킹 탭 모션 자막본 사용' : '메이킹 탭 손글씨·말풍선본 사용'
      else if (mm[String(c.no)]?.selfText === true) captionSkipReason = '텍스트카드(화면 글자 포함)'
      if (captionSkipReason) d.caption = null
      // 효과음: 실제로 들어갈 시작 초·음량(%)을 같이 내려준다 — 메이킹 탭 표가 그대로 보여주고 고친다
      d.sfx = (d.sfx || []).map((x) => ({ ...x, ...sfxEffective(x, Number(c.duration) || 0) }))
      return { d, pk, declaredDuration: Number(c.duration) || null, captionSkipReason }
    })
    // 실제 파일 길이로 전체 타임라인 위치(startSec)를 계산 — finalizeReel의 cursor 누적과 같은 방식이라
    // "BGM 구간별 음량" 패널에서 쓰는 영상-전체-기준 초가 실제 최종본과 어긋나지 않는다(2026-10-31).
    const realDurs = await Promise.all(base.map(({ pk }) => (pk.path ? ffprobeDuration(pk.path) : Promise.resolve(0))))
    let cursor = 0
    const plan = base.map(({ d, pk, declaredDuration, captionSkipReason }, i) => {
      const durSec = realDurs[i] > 0 ? realDurs[i] : (declaredDuration || d.durSec || 0)
      const startSec = cursor
      cursor += durSec
      return {
        ...d, duration: declaredDuration, durSec: +durSec.toFixed(2), startSec: +startSec.toFixed(2),
        hasFile: !!pk.path, sourceFile: pk.path ? path.basename(pk.path) : null, derived: pk.derived, captionSkipReason, src: undefined,
      }
    })
    res.json({ code, epNum: Number(req.query.epNum), cuts: plan, totalDur: +cursor.toFixed(2) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// 대본 컷 확보 — state 의 ep.cuts 우선, 없으면 01_script/*.txt 파싱.
// raw 대본으로 CP(자막)·오디오를 보강한다(scriptParserV3 가 v3.0 포맷에서 놓치는 필드).
function resolveEpisodeCuts(ep, code) {
  let cuts = (Array.isArray(ep.cuts) && ep.cuts.length) ? ep.cuts : []
  let raw = ep.scriptRaw || ''
  if (!raw || !cuts.length) {
    try {
      const dir = scriptDir(code)
      const files = fs.readdirSync(dir).filter((f) => /\.txt$/i.test(f))
      for (const f of files) {
        const r = fs.readFileSync(path.join(dir, f), 'utf-8')
        if (isV3Format(r)) { raw = raw || r; if (!cuts.length) { const c = parseCutsV3(r); if (c.length) { cuts = c; raw = r } } }
      }
    } catch { /* noop */ }
  }
  if (cuts.length && raw) {
    try { cuts = enrichCutsFromScript(cuts, raw) } catch { /* noop */ }
  }
  // 브라우저 state와 완전히 분리된 수동 오버라이드(SFX/BGM 등) — studio-state.json 자동저장이
  // 덮어쓸 수 없는 별도 파일. reelOverrides.js 참조.
  try { cuts = applyReelOverrides(cuts, code) } catch { /* noop */ }
  return cuts
}

// GET — 이 에피소드의 오버라이드 전체(컷번호→patch)를 그대로 반환. VideoTab이 자기 미리보기
// (자막 입력칸·재생 화면)를 studio-state.json 대신 이 값으로 보정해서, "실제 최종본은 고쳤는데
// 화면 미리보기는 옛날 걸 보여준다" 불일치를 없앤다(2026-09-22, 성준님 지적).
app.get('/api/reel-finalize/overrides', (req, res) => {
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(req.query.epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    res.json({ code, overrides: loadReelOverrides(code) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// GET — 대본 원본 [엔딩 카드] 섹션 그대로(오버라이드 적용 전) — 영상 탭 입력창의 placeholder용
// (2026-11-16, §⑬-6). 사람이 직접 입력창에 안 적으면 reelFinalize.js가 이 값을 그대로 번인한다.
app.get('/api/reel-finalize/end-card-default', async (req, res) => {
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(req.query.epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const { extractEndCard, loadEpisodeScriptRaw } = await import('./lib/reelFinalize.js')
    // 2026-11-24 — kr/en/ja/bottom 로 분리(이전엔 lines 배열 하나뿐이라 어느 줄이 어느 언어인지
    // 호출부가 알 수 없었음). lines는 하위호환용으로 계속 같이 내려준다.
    const ec = extractEndCard(loadEpisodeScriptRaw(code))
    res.json({ code, ...ec, lines: Object.values(ec).filter(Boolean) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// GET — 대본 CUT 1의 "OSD(첫 3초 온스크린 텍스트): EN "..." / JP "..."" 줄 그대로(오버라이드
// 적용 전) — 엔딩 카드와 같은 패턴, 시작 카드(첫 몇 초 나타났다 사라지는 EN/JP 타이틀) 전용
// (2026-11-24, 성준님 지적 — "온스크린 자막은 스타트 카드로, 엔딩카드처럼 설정돼야 한다").
app.get('/api/reel-finalize/start-card-default', async (req, res) => {
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(req.query.epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const { extractStartCard, loadEpisodeScriptRaw } = await import('./lib/reelFinalize.js')
    res.json({ code, ...extractStartCard(loadEpisodeScriptRaw(code)) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// POST — SFX/BGM 등 컷별 수동 오버라이드 저장 (studio-state.json 과 분리된 별도 파일,
// 브라우저 자동저장이 절대 건드리지 않음 — reelOverrides.js 참조). patch 필드가 ''면 지정 해제.
app.post('/api/reel-finalize/override', (req, res) => {
  const { epNum, cutNo, patch } = req.body || {}
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const result = setReelOverride(code, cutNo, patch || {})
    res.json({ ok: true, code, cutNo, override: result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// POST { epNum } — 대사 자막 타이밍을 실제 발화(voice-qa 단어 시각)에 맞춰 오버라이드에 저장(2026-09-25).
// 영상 탭 미리보기와 최종본이 같은 captionSegTiming 을 쓰게 된다. 사람이 직접 정한 타이밍(captionTimingAuto 없음)은 건드리지 않는다.

// 에피소드 사건 원장(읽기 전용) — Codi_Gen 에피소드 탭 ①에서 [콜백: IG_R05 · IG_R06] 코드의
// 제목·모먼트를 보여줄 때 씀(2026-09-28, codigen-brief-r4). 쓰기는 없음 — yeoriActive.js가
// 관리하는 downloads/state/yeori-events.json 을 그대로 반환.
app.get('/api/yeori-events', (_req, res) => {
  try {
    const events = JSON.parse(fs.readFileSync(mp.statePath('yeori-events.json'), 'utf-8'))
    res.json(Array.isArray(events) ? events : [])
  } catch { res.json([]) }
})

// 오늘의 여리(감정이입 시스템 P2) — 3시간이 지났거나 ?refresh=1 이면 다시 계산, 규칙 기반 토큰 0 (2026-09-27)
app.get('/api/yeori-mood', async (req, res) => {
  try {
    const { computeMood } = await import('./lib/yeoriMood.js')
    let cur = null
    try { cur = JSON.parse(fs.readFileSync(mp.statePath('yeori-mood.json'), 'utf-8')).current } catch { /* 없음 */ }
    if (!cur || req.query.refresh || Date.now() - Date.parse(cur.at) > 3 * 3600e3) cur = await computeMood()
    res.json(cur)
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// 인스타 성과 자동 수집(Instagram API with Instagram Login) — 기동 1분 뒤 + 3시간마다(2026-11-02, 기존 6시간→3시간), 수동은 POST /api/ig-sync (2026-09-26)
app.post('/api/yt-sync', async (_req, res) => {
  try { const { syncYoutube } = await import('./lib/ytSync.js'); res.json(await syncYoutube({ log: console.log })) } catch (e) { res.status(500).json({ error: e.message }) }
})
app.post('/api/ig-sync', async (_req, res) => {
  try { const { syncInsights } = await import('./lib/igInsights.js'); res.json(await syncInsights({ log: console.log })) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
{
  const runIg = async () => { try { const { syncInsights, igConfigured } = await import('./lib/igInsights.js'); if (igConfigured()) await syncInsights({ log: (l) => console.log('[ig-sync]', l) }) } catch (e) { console.warn('[ig-sync] 실패:', e.message) } }
  setTimeout(runIg, 60 * 1000); setInterval(runIg, 3 * 3600 * 1000)
  // 유튜브 운영실 자동 동기화(2026-11-11) — 공개 채널 페이지 기준 게시 상태·조회수·구독자(server/lib/ytSync.js)
  const runYt = async () => { try { const { syncYoutube } = await import('./lib/ytSync.js'); await syncYoutube({ log: (l) => console.log('[yt-sync]', l) }) } catch (e) { console.warn('[yt-sync] 실패:', e.message) } }
  setTimeout(runYt, 180 * 1000); setInterval(runYt, 3 * 3600 * 1000)
  // 벤치마킹 트렌드 리서치 — 주 1회(2026-11-02 성준님 확정). 3시간 틱마다 7일 경과했는지만 확인(내부적으로 자체 게이트).
  const runTrend = async () => { try { const { maybeWeeklyTrendResearch } = await import('./lib/trendResearch.js'); await maybeWeeklyTrendResearch((l) => console.log('[trend-research]', l)) } catch (e) { console.warn('[trend-research] 실패:', e.message) } }
  setTimeout(runTrend, 90 * 1000); setInterval(runTrend, 3 * 3600 * 1000)
  // 계정 목록 — 팔로우한 계정 신규 소재 체크, 주 1회(2026-11-04 성준님: "계정목록이 벤치마킹 신규소재 체크·분석")
  const runAcctWatch = async () => { try { const { maybeWeeklyAccountWatch } = await import('./lib/accountWatch.js'); await maybeWeeklyAccountWatch((l) => console.log('[account-watch]', l)) } catch (e) { console.warn('[account-watch] 실패:', e.message) } }
  setTimeout(runAcctWatch, 150 * 1000); setInterval(runAcctWatch, 3 * 3600 * 1000)
  // 수집함 — 핀터레스트 보드·유튜브 재생목록 새 항목 가져오기 + 정리, 3시간마다(2026-11-06)
  const runCollectTick = async () => { try { const { runCollect } = await import('./lib/collectHub.js'); await runCollect({ log: (l) => console.log('[collect]', l) }) } catch (e) { console.warn('[collect] 실패:', e.message) } }
  setTimeout(runCollectTick, 210 * 1000); setInterval(runCollectTick, 3 * 3600 * 1000)
}

// ── 수집함(2026-11-06) — collectHub.js. 📥 북마클릿 → /collect-in(해시로 받은 목록을 같은 출처로 POST) ──
app.get('/collect-in', (_req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8')
  res.send(`<!doctype html><meta charset="utf-8"><title>수집함 담기</title><body style="font-family:system-ui,'Malgun Gothic',sans-serif;background:#16161a;color:#eee;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;font-size:15px;line-height:1.6"><div id="m">담는 중…</div><script>
(async()=>{const m=document.getElementById('m');try{const d=JSON.parse(decodeURIComponent(location.hash.slice(1)));history.replaceState(null,'',location.pathname);
const r=await fetch('/api/collect/ingest',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(d)});const j=await r.json();if(!r.ok)throw new Error(j.error||r.status);if(j.rejected){document.body.style.background='#3a2a10';m.innerHTML='⚠️ 담지 않았습니다<br><span style="opacity:.8;font-size:12px">'+j.rejected+'</span>';return}
document.body.style.background='#123524';m.innerHTML='✅ <b>'+j.total+'개</b> 중 새로 <b>'+j.added+'개</b> 담았습니다'+(j.updated?' · 기존 <b>'+j.updated+'개</b> 갱신':'')+'<br><span style="opacity:.75;font-size:12px">'+(d.list||'')+((j.added||j.updated)?' · 자동 정리 시작(1~2분)':'')+'</span>';setTimeout(()=>window.close(),2500)}
catch(e){document.body.style.background='#3a1414';m.textContent='❌ 담기 실패: '+e.message}})()</script>`)
})
app.post('/api/collect/ingest', async (req, res) => {
  try {
    const hub = await import('./lib/collectHub.js')
    const r = await hub.ingestFromBookmarklet(req.body || {})
    res.json(r)
    if (r.added || r.updated) hub.processInbox({ log: (l) => console.log('[collect]', l) }).catch((e) => console.warn('[collect] 정리 실패:', e.message))
  } catch (err) { res.status(400).json({ error: err.message }) }
})
app.get('/api/collect', async (req, res) => {
  try {
    const hub = await import('./lib/collectHub.js')
    let items = hub.loadInbox().filter((e) => !e.hidden || req.query.all)
    if (req.query.platform) items = items.filter((e) => String(req.query.platform).split(',').includes(e.platform))
    if (req.query.board) items = items.filter((e) => !e.registered && !e.hidden)
    res.json({ items, status: hub.collectStatus() })
  } catch (err) { res.status(500).json({ error: err.message }) }
})
app.get('/api/collect/keywords', async (_req, res) => {
  try { const { keywordCandidates } = await import('./lib/collectHub.js'); res.json({ keywords: keywordCandidates() }) } catch (err) { res.status(500).json({ error: err.message }) }
})
app.get('/api/collect/bookmarklet', async (_req, res) => {
  const { BOOKMARKLET } = await import('./lib/collectHub.js'); res.json({ href: BOOKMARKLET })
})
app.post('/api/collect/run', async (req, res) => {
  try { const { runCollect } = await import('./lib/collectHub.js'); res.json(await runCollect({ refresh: req.body?.refresh !== false, log: (l) => console.log('[collect]', l) })) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/collect/hide', async (req, res) => {
  const { setItem } = await import('./lib/collectHub.js'); const e = setItem(String(req.body?.id || ''), { hidden: req.body?.hidden !== false })
  e ? res.json({ ok: true }) : res.status(404).json({ error: '항목 없음' })
})
// 숨김과 달리 완전 삭제 — 같은 URL 을 다시 담을 수 있게 됨(12/20, 인스타 SPA 버그로 잘못 담긴 건 재수집하려면 이게 필요)
app.post('/api/collect/delete', async (req, res) => {
  const { deleteItem } = await import('./lib/collectHub.js'); const e = deleteItem(String(req.body?.id || ''))
  e ? res.json({ ok: true }) : res.status(404).json({ error: '항목 없음' })
})
// 레퍼런스 보드 "레퍼런스 등록" — ref-grab 에 수집함 항목을 넘긴다(핀터레스트 숫자형 핀은 영상·장면시트까지, 나머지는 링크 레퍼런스)
app.post('/api/collect/register', async (req, res) => {
  const id = String(req.body?.id || '').replace(/[^\w]/g, '')
  if (!id) return res.status(400).json({ error: 'id 필요' })
  // 비동기 spawn — 영상 다운로드·장면시트에 수십 초 걸려도 서버(다른 요청)가 멈추지 않게
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'ref-grab.mjs'), `--from-collect=${id}`], { windowsHide: true })
  let out = ''; p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { out += d })
  const timer = setTimeout(() => p.kill(), 5 * 60e3)
  p.on('close', (code) => {
    clearTimeout(timer)
    const tail = out.trim().split('\n').slice(-4)
    code === 0 ? res.json({ ok: true, log: tail }) : res.status(500).json({ error: tail.slice(-2).join(' / ') || '등록 실패' })
  })
})
app.post('/api/collect/unregister', async (req, res) => {
  const refId = String(req.body?.refId || '').replace(/[^\w-]/g, '')
  if (!refId) return res.status(400).json({ error: 'refId 필요' })
  const p = spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'ref-grab.mjs'), `--unregister=${refId}`], { windowsHide: true })
  let out = ''; p.stdout.on('data', (d) => { out += d }); p.stderr.on('data', (d) => { out += d })
  const timer = setTimeout(() => p.kill(), 30e3)
  p.on('close', (code) => {
    clearTimeout(timer)
    const tail = out.trim().split('\n').slice(-4)
    code === 0 ? res.json({ ok: true, log: tail }) : res.status(500).json({ error: tail.slice(-2).join(' / ') || '삭제 실패' })
  })
})
// 레퍼런스 보드 가운데 패널(.stage) "연출 분석·제작 적용 가이드" — 성준님이 직접 적는 메모,
// AI 호출 없음(2026-12-23, project_collect_hub 2단계 "메인 파이프라인 연결"의 첫 착수).
// index.json을 바로 고치고(화면은 즉시 반영), 다음 방문자를 위해 ref-grab --rebuild 를 비동기로 띄운다.
app.post('/api/references/update-notes', async (req, res) => {
  const cat = String(req.body?.cat || 'library').replace(/[^\w-]/g, '')
  const id = String(req.body?.id || '').replace(/[^\w-]/g, '')
  if (!id) return res.status(400).json({ error: 'id 필요' })
  const dir = path.join(mp.DOWNLOADS, '_shared', 'references', cat)
  const idxPath = path.join(dir, 'index.json')
  let list
  try { list = JSON.parse(fs.readFileSync(idxPath, 'utf-8')) } catch { return res.status(404).json({ error: '보드를 못 찾음' }) }
  const e = list.find((x) => x.id === id)
  if (!e) return res.status(404).json({ error: '항목 없음' })
  if (req.body.directionGuide !== undefined) e.directionGuide = String(req.body.directionGuide).slice(0, 4000)
  if (req.body.appliedTo !== undefined) e.appliedTo = String(req.body.appliedTo).slice(0, 2000)
  fs.writeFileSync(idxPath, JSON.stringify(list, null, 2))
  try {
    const metaPath = path.join(dir, e.dir, 'meta.json')
    const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
    if (req.body.directionGuide !== undefined) meta.directionGuide = e.directionGuide
    if (req.body.appliedTo !== undefined) meta.appliedTo = e.appliedTo
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
  } catch { /* link-only 등 meta.json 없는 항목도 있음 — index.json 저장만으로 충분 */ }
  spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'ref-grab.mjs'), '--rebuild', `--cat=${cat}`], { windowsHide: true })
  res.json({ ok: true })
})
// 레퍼런스 보드 .stage "🤖 기본분석" 버튼 — 이미 분류(usage/technique/techDetail/ideaNote)된 항목은 그 값을 그대로 요약해 넣을 뿐
// API 호출 0(답이 이미 있음, feedback_api_only_when_answer_unknown). 아직 분류 안 된 항목(technique 없음)일 때만
// ref-grab.mjs classify()와 같은 프롬프트로 Haiku 1건 호출. 2026-12-30 성준님 요청 — 기본 분석은 AI가 자동, 그 위에
// 성준님이 기획하며 떠오르는 내용은 수기로 이어 적는 용도. directionGuide 자체는 여기서 저장하지 않고 textarea만
// 채워서 돌려줌 — 실제 저장은 기존 "저장" 버튼(위 update-notes)으로, 성준님이 확인 후 결정.
const AUTO_BLOCK_MARK = '🤖 기본 분석(자동)'
const AUTO_BLOCK_SEP = '\n───\n'
function composeAutoAnalysisBlock(e) {
  const lines = []
  if (e.usage) lines.push('· 용도: ' + e.usage)
  if (e.technique) lines.push('· 기법: ' + e.technique + (e.techDetail ? ' › ' + e.techDetail : ''))
  if (e.summary) lines.push('· 요약: ' + e.summary)
  if (e.ideaNote) lines.push('· 적용 아이디어: ' + e.ideaNote)
  return AUTO_BLOCK_MARK + '\n' + (lines.join('\n') || '(분류 정보 없음)')
}
function mergeAutoAnalysisBlock(existing, autoBlock) {
  const cur = existing || ''
  let manual = cur
  if (cur.startsWith(AUTO_BLOCK_MARK)) {
    const idx = cur.indexOf(AUTO_BLOCK_SEP)
    manual = idx === -1 ? '' : cur.slice(idx + AUTO_BLOCK_SEP.length)
  }
  return autoBlock + AUTO_BLOCK_SEP + manual
}
app.post('/api/references/auto-direction', async (req, res) => {
  const cat = String(req.body?.cat || 'library').replace(/[^\w-]/g, '')
  const id = String(req.body?.id || '').replace(/[^\w-]/g, '')
  if (!id) return res.status(400).json({ error: 'id 필요' })
  const dir = path.join(mp.DOWNLOADS, '_shared', 'references', cat)
  const idxPath = path.join(dir, 'index.json')
  let list
  try { list = JSON.parse(fs.readFileSync(idxPath, 'utf-8')) } catch { return res.status(404).json({ error: '보드를 못 찾음' }) }
  const e = list.find((x) => x.id === id)
  if (!e) return res.status(404).json({ error: '항목 없음' })
  const { apiKey, parseArray } = await import('./lib/seedDiscovery.js')
  const { taxonomyPrompt, cleanClass } = await import('./lib/refTaxonomy.js')
  if (!e.technique) {
    if (!apiKey()) return res.status(400).json({ error: 'Anthropic API 키가 없어 분류할 수 없음' })
    const prompt = `서여리(20~40대 일상 공감 AI 버추얼 인플루언서 — 인스타 릴스·인스타툰, 유튜브 쇼츠) 채널의 연출 레퍼런스를 분류해줘.\n\n${taxonomyPrompt()}\n\n` +
      `운영자 메모(가장 정확함, 최우선): ${e.note || '-'}\n저장 보드: ${e.board || '-'} · 지정 용도: ${e.usage || '-'}\n제목: ${e.title || '-'}\n` +
      `소개: ${(e.summary || e.description || '-').slice(0, 400)}\n태그: ${(e.tags || []).join(', ') || '-'}\n` +
      `영상: ${e.duration ? e.duration.toFixed(1) + '초, 컷 ' + (e.sceneCount ?? '-') + '개' : '없음(이미지/링크)'}\n\n` +
      `제목이 내용과 무관한 검색용 문구로 보이면 무시하고 메모·소개 기준으로. detail 은 2~8자 짧은 이름만(설명 문장 금지).\n` +
      `설명 없이 JSON 배열만: [{"i":0,"usage":"","technique":"","detail":"","idea":"서여리에 적용할 아이디어 한국어 한 줄"}]`
    try {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: { 'x-api-key': apiKey(), 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 500, messages: [{ role: 'user', content: prompt }] }),
      })
      const j = await r.json(); if (j.error) throw new Error(j.error.message)
      const text = (j.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('')
      const [one] = parseArray(text)
      if (one) {
        const c = cleanClass(one)
        e.usage = e.usage || c.usage; e.technique = c.technique || '기타'; e.techDetail = c.techDetail
        e.ideaNote = String(one.idea || '').slice(0, 160)
      }
    } catch (err) { return res.status(500).json({ error: '분류 실패: ' + err.message }) }
    fs.writeFileSync(idxPath, JSON.stringify(list, null, 2))
    try {
      const metaPath = path.join(dir, e.dir, 'meta.json')
      const meta = JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
      meta.usage = e.usage; meta.technique = e.technique; meta.techDetail = e.techDetail; meta.ideaNote = e.ideaNote
      fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2))
    } catch { /* link-only 등 meta.json 없는 항목 */ }
    spawn(process.execPath, [path.join(__dirname, '..', 'scripts', 'ref-grab.mjs'), '--rebuild', `--cat=${cat}`], { windowsHide: true })
  }
  const directionGuide = mergeAutoAnalysisBlock(e.directionGuide, composeAutoAnalysisBlock(e))
  res.json({ ok: true, directionGuide, usage: e.usage, technique: e.technique, techDetail: e.techDetail, ideaNote: e.ideaNote })
})
// 관심사 설계 탭 후보 발굴(A 주간 AI 발굴 · C 링크 붙여넣기, 2026-09-28) — seedDiscovery.js
app.get('/api/seed-discovery', async (_req, res) => {
  try { const { discoveryStatus } = await import('./lib/seedDiscovery.js'); res.json(discoveryStatus()) } catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/seed-discovery/run', async (req, res) => {
  try { const { runDiscovery } = await import('./lib/seedDiscovery.js'); res.json(await runDiscovery({ groups: req.body?.groups, log: console.log })) } catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/seed-discovery/link', async (req, res) => {
  try { const { addFromLink } = await import('./lib/seedDiscovery.js'); const row = await addFromLink(req.body?.url); res.json({ ok: true, row }) } catch (err) { res.status(400).json({ error: err.message }) }
})
// (자동 주간 실행은 9/28 성준님 요청으로 뺌 — 직접 찾는 시간을 들이도록 버튼으로만 실행)

// PC 북마클릿 빠른 담기(2026-11-04, 성준님: "모바일 캡처 전, PC 인스타 접속으로 관심기록 수집") — 로컬(:3001)이라 Vercel 터널 무관.
// 인스타그램 둘러보다가 북마클릿 클릭 → 새 탭(window.open, CORS 없음)으로 이 GET을 호출 → 계정 링크면 후보, 게시물/릴스 링크면 벤치마킹 레퍼런스로 바로 저장하고 자동으로 닫힘.
app.get('/api/quick-capture', async (req, res) => {
  res.set('Content-Type', 'text/html; charset=utf-8')
  const page = (ok, msg) => res.send(`<!doctype html><meta charset="utf-8"><body style="font-family:system-ui,sans-serif;background:${ok ? '#123524' : '#3a1414'};color:#fff;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;text-align:center;padding:24px;font-size:15px;line-height:1.5">${msg}<script>setTimeout(()=>window.close(),${ok ? 1600 : 4000})</script></body>`)
  const raw = String(req.query.url || '').trim()
  if (!raw || !/instagram\.com/i.test(raw)) return page(false, '❌ 인스타그램 링크가 아닙니다')
  try {
    const segs = (raw.split(/instagram\.com\//i)[1] || '').split(/[/?#]/).filter(Boolean)
    const first = segs[0] || ''
    if (/^(p|reel|reels|stories|tv|explore|direct|accounts|highlights)$/i.test(first)) {
      const { loadOps, saveOps } = await import('./lib/instaOps.js')
      const ops = loadOps()
      const known = new Set((ops.benchmarks || []).map((b) => String(b.url || '').trim().toLowerCase()))
      if (known.has(raw.toLowerCase())) return page(true, '✅ 이미 담겨 있습니다')
      ;(ops.benchmarks ||= []).push({ url: raw, note: '', source: '인스타 저장', addedAt: new Date().toISOString() })
      saveOps({ ...ops })
      return page(true, '✅ 벤치마킹 레퍼런스에 저장했습니다<br><span style="opacity:.7;font-size:12px">운영실에서 한 줄 메모를 채워 주세요</span>')
    }
    const { addFromLink } = await import('./lib/seedDiscovery.js')
    const row = await addFromLink(raw)
    return page(true, `✅ 후보에 담았습니다<br><b>@${row?.handle || first}</b>${row?.group ? ' · ' + row.group : ''}`)
  } catch (e) {
    const already = /이미/.test(e.message)
    return page(already, (already ? '✅ ' : '❌ ') + e.message)
  }
})

// 벤치마킹 레퍼런스 — 트렌드/콘텐츠 자동 수집(주 1회, 2026-11-02) — trendResearch.js
app.get('/api/trend-research', async (_req, res) => {
  try { const { trendResearchStatus } = await import('./lib/trendResearch.js'); res.json(trendResearchStatus()) } catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/trend-research/run', async (req, res) => {
  try { const { runTrendResearch } = await import('./lib/trendResearch.js'); res.json(await runTrendResearch({ groups: req.body?.groups, log: console.log })) } catch (err) { res.status(500).json({ error: err.message }) }
})

// 계정 목록 — 팔로우한 계정 신규 소재 체크(주 1회, 2026-11-04) — accountWatch.js
app.get('/api/account-watch', async (_req, res) => {
  try { const { accountWatchStatus } = await import('./lib/accountWatch.js'); res.json(accountWatchStatus()) } catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/account-watch/run', async (req, res) => {
  try { const { runAccountWatch } = await import('./lib/accountWatch.js'); res.json(await runAccountWatch({ handles: req.body?.handles, log: console.log })) } catch (err) { res.status(500).json({ error: err.message }) }
})

// 서여리 능동 대응 큐(감정이입 P3 캡션·스토리 / P4 댓글 답장 / P5 콜백) — ig-sync 직후 6시간마다 + 수동 POST /api/yeori-queue/run (2026-09-27)
// 게시·답장은 항상 사람 승인: approve 시 reply 만 실제 게시(POST /{comment-id}/replies), caption·story 는 '승인(직접 게시)' 표시만
app.get('/api/yeori-queue', async (_req, res) => {
  try { const { loadOps } = await import('./lib/instaOps.js'); const { suggestCallbacks } = await import('./lib/yeoriActive.js'); let last = null; try { last = JSON.parse(fs.readFileSync(mp.statePath('yeori-comments-last.json'), 'utf-8')) } catch { /* 아직 없음 */ }
    res.json({ queue: (loadOps().yeoriQueue || []).slice().reverse(), callbacks: suggestCallbacks(), comments: last }) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/yeori-queue/run', async (_req, res) => {
  try { const { runAll } = await import('./lib/yeoriActive.js'); res.json(await runAll()) } catch (err) { res.status(500).json({ error: err.message }) }
})
// Meta 댓글 읽기 권한 반영 지연으로 숨겨진 일반 팔로워 댓글을 수동으로 붙여넣어 답장 초안 생성(2026-12-04)
app.post('/api/yeori-queue/manual', async (req, res) => {
  try { const { addManualComment } = await import('./lib/yeoriActive.js'); res.json(await addManualComment(req.body || {})) }
  catch (err) { res.status(err.statusCode || 500).json({ error: err.message }) }
})
app.post('/api/yeori-queue/:id/:action', async (req, res) => {
  if (!['approve', 'reject'].includes(req.params.action)) return res.status(400).json({ error: 'approve|reject' })
  try { const { decide } = await import('./lib/yeoriActive.js'); res.json(await decide(req.params.id, req.params.action, req.body?.text)) }
  catch (err) { res.status(err.statusCode || 500).json({ error: err.message }) }
})
{
  const runQ = async () => { try { const { runAll } = await import('./lib/yeoriActive.js'); console.log('[yeori-queue]', JSON.stringify(await runAll())) } catch (e) { console.warn('[yeori-queue] 실패:', e.message) } }
  setTimeout(runQ, 3 * 60 * 1000); setInterval(runQ, 6 * 3600 * 1000)
}

app.post('/api/reel-finalize/sync-captions', async (req, res) => {
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(req.body?.epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const epNum = ep.episode?.number
    const ovAll = loadReelOverrides(code)
    const results = []
    for (const cut of resolveEpisodeCuts(ep, code)) {
      if (!String(cut.dialogue || '').trim() || !String(cut.subtitle || '').trim()) continue
      const ov = ovAll[String(cut.no)] || {}
      if (ov.captionSegTiming && !ov.captionTimingAuto) { results.push({ cutNo: cut.no, status: 'manual-kept' }); continue }
      const vid = path.join(mp.videoDir(epNum), `cut_${String(cut.no).padStart(2, '0')}.mp4`)
      const dur = fs.existsSync(vid) ? await getMediaDuration(vid) : cut.duration
      const t = autoCaptionTimings(cut, code, dur)
      if (!t) { results.push({ cutNo: cut.no, status: 'no-speech-data' }); continue }
      setReelOverride(code, cut.no, { captionSegTiming: t, captionTimingAuto: true })
      results.push({ cutNo: cut.no, status: 'synced', timing: t })
    }
    res.json({ ok: true, code, results })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// GET — 07_output 최종본이 지금 05_video 컷들과 다른(옛날 채로 방치된) 상태인지 확인.
app.get('/api/reel-finalize/staleness', (req, res) => {
  try {
    res.json(checkFinalStale(Number(req.query.epNum)))
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// POST — 실제 생성 (SSE 진행)
app.post('/api/reel-finalize', async (req, res) => {
  // bgmMode: 'auto'(기본 — 보유 곡에서 고르고 없으면 생성) | 'library'(보유 곡만, 생성 안 함) | 'none'(BGM 없이)
  //          bgmFile 이 있으면 그 곡을 처음부터 깐다.
  const { epNum, bgmFile, bgmMode, order } = req.body || {}
  let ctx
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(epNum)
    const code = resolveEpisodeCode(ep.episode, epId)
    const cuts = resolveEpisodeCuts(ep, code)
    if (!cuts.length) return res.status(400).json({ error: '컷/대본이 없습니다' })
    const g4 = checkG4Complete(code, cuts)
    if (!g4.ok) return res.status(400).json({ error: `G4 미승인 컷이 있습니다 — 컷 ${g4.missing.join(', ')}을 영상 탭에서 먼저 확인·승인하세요`, missingG4: g4.missing })
    ctx = { code, cuts }
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: err.message })
  }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`) } catch { /* noop */ } }
  send({ type: 'start', code: ctx.code, cuts: ctx.cuts.length })

  try {
    const r = await finalizeReel({
      epNum: Number(epNum), cuts: ctx.cuts, bgmFile: bgmFile || undefined,
      noBgm: bgmMode === 'none', allowBgmGenerate: bgmMode !== 'library' && bgmMode !== 'none',
      order: Array.isArray(order) && order.length ? order : undefined,
      onLog: (line) => send({ type: 'log', line }),
    })
    const url = `http://localhost:3001${mp.toMediaUrl(r.finalPath)}?t=${Date.now()}`
    // GRAPHIC/CAPCUT 컷들이 이미 g4 인 상태에서 최종본까지 나오면 조립 완료로 볼 수 있음 (참고용)
    send({ type: 'done', ok: true, videoUrl: url, manifest: r.manifest })
  } catch (err) {
    send({ type: 'done', ok: false, error: err.message })
  }
  res.end()
})

// ── 트랙매트 연출(메이킹 탭 "🎬 트랙매트" 패널) — app/scripts/trackmatte.py 실행 ──────
// 2026-11-01: "SEOYEORI" 유튜브 인트로용 일회성 스크립트를 일반 연출 기능으로 분리.
// config 형태는 trackmatte.py 상단 주석(앞레이어/뒷레이어/연출효과) 참고.
app.post('/api/trackmatte/render', async (req, res) => {
  const { config, outputName } = req.body || {}
  if (!config || typeof config !== 'object') return res.status(400).json({ error: 'config 필요' })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`) } catch { /* noop */ } }
  send({ type: 'start' })
  try {
    const r = await renderTrackMatte({ config, outputName, onLog: (line) => send({ type: 'log', line }) })
    send({ type: 'done', ok: true, videoUrl: `http://localhost:3001${r.videoUrl}?t=${Date.now()}`, name: r.name })
  } catch (err) {
    send({ type: 'done', ok: false, error: err.message })
  }
  res.end()
})

// 지금까지 만든 트랙매트 결과물 목록(최근 생성순) — 메이킹 탭에서 지난 결과 다시 보기용.
// hasConfig:true인 항목만 "불러오기"로 설정을 복원할 수 있다(그 전에 만든 결과물엔 설정 json이 없음).
app.get('/api/trackmatte/list', (req, res) => {
  try {
    res.json({ files: listTrackMatteResults() })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 지난 결과물 하나의 설정(JSON) — "불러오기"가 폼에 그대로 채워 넣을 값.
app.get('/api/trackmatte/config', (req, res) => {
  try {
    const config = loadTrackMatteConfig(req.query.name)
    if (!config) return res.status(404).json({ error: '설정을 찾을 수 없습니다(이 결과물은 설정이 저장되기 전에 만들어졌을 수 있음)' })
    res.json({ config })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 빠른 미리보기(장면 하나, 정지 이미지) — 글자 크기 등을 전체 렌더 없이 바로 확인.
// frameIndex — 어느 장면을 볼지(2026-11-03: 장면마다 패널이 달라 편집하려면 장면별 미리보기 필요).
app.post('/api/trackmatte/preview', async (req, res) => {
  const { config, frameIndex } = req.body || {}
  if (!config || typeof config !== 'object') return res.status(400).json({ error: 'config 필요' })
  try {
    const r = await renderTrackMattePreview({ config, frameIndex: Number(frameIndex) || 0, onLog: () => {} })
    res.json({ ok: true, imageUrl: `http://localhost:3001${r.imageUrl}?t=${Date.now()}` })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 트랙매트 패널 소스 등 "경로를 직접 타이핑/붙여넣기" 대신 클릭으로 고를 수 있는 가벼운
// 파일 탐색기(2026-11-01, 성준님 요청: "입력창을 누르면 경로 찾기가 되도록"). 브라우저는
// 보안상 실제 파일의 절대경로를 알려주지 않아서(<input type=file>로는 불가) 서버가
// downloads/ 아래를 직접 읽어서 보여준다 — 이 프로젝트의 모든 영상·이미지 소스가 결국
// 여기 밑에 있으므로 범위를 downloads/로 제한해도 실사용엔 지장 없고, 더 안전하다.
app.get('/api/fs-browse', (req, res) => {
  const MEDIA_RE = /\.(mp4|mov|mkv|webm|m4v|jpg|jpeg|png|gif|webp)$/i
  const VIDEO_RE = /\.(mp4|mov|mkv|webm|m4v)$/i
  const rel = String(req.query.dir || '').replace(/\\/g, '/').replace(/\.\.+/g, '')
  const target = path.normalize(path.join(mp.DOWNLOADS, rel))
  const root = path.normalize(mp.DOWNLOADS)
  if (target !== root && !target.startsWith(root + path.sep)) {
    return res.status(400).json({ error: '허용되지 않은 경로' })
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isDirectory()) {
    return res.status(404).json({ error: '폴더를 찾을 수 없습니다' })
  }
  try {
    const entries = fs.readdirSync(target, { withFileTypes: true })
    const dirs = entries.filter(e => e.isDirectory() && !e.name.startsWith('.')).map(e => e.name).sort()
    const files = entries
      .filter(e => e.isFile() && MEDIA_RE.test(e.name))
      .map(e => {
        const full = path.join(target, e.name)
        const st = fs.statSync(full)
        return { name: e.name, path: full, isVideo: VIDEO_RE.test(e.name), mtimeMs: st.mtimeMs }
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs)
    const dirRel = path.relative(root, target).replace(/\\/g, '/')
    res.json({ dir: dirRel, dirs, files })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 파일 찾기 팝업에서 파일명만 보고는 뭐가 뭔지 알 수 없다는 피드백(2026-11-02, 성준님:
// "눈으로 원하는 내용을 확인해야 연출을 할 수 있다") — downloads/ 아래 영상·이미지의 작은
// 썸네일 JPG를 만들어 서빙한다. 영상은 ffmpeg로 1초 지점(짧은 클립 대비 실패하면 0초로
// 재시도) 프레임을 뽑아 축소, 이미지는 그대로 축소만. 같은 파일(경로+수정시각)은 다시 안
// 만들고 캐시(_shared/_fsthumb/)에서 바로 서빙한다.
const FS_THUMB_CACHE_DIR = path.join(mp.DOWNLOADS, '_shared', '_fsthumb')
function makeFsThumb(srcPath, isVideo, cachePath, ss, onDone) {
  const args = isVideo
    ? ['-y', '-v', 'error', '-ss', String(ss), '-i', srcPath, '-frames:v', '1', '-vf', 'scale=220:-2', '-q:v', '5', cachePath]
    : ['-y', '-v', 'error', '-i', srcPath, '-vf', 'scale=220:-2', '-frames:v', '1', '-q:v', '5', cachePath]
  const pr = spawn('ffmpeg', args, { windowsHide: true })
  let err = ''
  pr.stderr.on('data', (d) => { err += d.toString() })
  pr.on('close', (code) => onDone(code === 0 && fs.existsSync(cachePath), err))
  pr.on('error', (e) => onDone(false, e.message))
}
app.get('/api/fs-thumb', (req, res) => {
  const MEDIA_RE = /\.(mp4|mov|mkv|webm|m4v|jpg|jpeg|png|gif|webp)$/i
  const VIDEO_RE = /\.(mp4|mov|mkv|webm|m4v)$/i
  const target = path.normalize(String(req.query.path || ''))
  const root = path.normalize(mp.DOWNLOADS)
  if (target !== root && !target.startsWith(root + path.sep)) {
    return res.status(400).json({ error: '허용되지 않은 경로' })
  }
  if (!fs.existsSync(target) || !fs.statSync(target).isFile() || !MEDIA_RE.test(target)) {
    return res.status(404).json({ error: '파일을 찾을 수 없습니다' })
  }
  const st = fs.statSync(target)
  const key = createHash('md5').update(`${target}:${st.mtimeMs}`).digest('hex')
  fs.mkdirSync(FS_THUMB_CACHE_DIR, { recursive: true })
  const cachePath = path.join(FS_THUMB_CACHE_DIR, `${key}.jpg`)
  if (fs.existsSync(cachePath)) return res.sendFile(cachePath)

  const isVideo = VIDEO_RE.test(target)
  makeFsThumb(target, isVideo, cachePath, 1, (ok1, err1) => {
    if (ok1) return res.sendFile(cachePath)
    if (!isVideo) return res.status(500).json({ error: `썸네일 생성 실패: ${err1.slice(-500)}` })
    // 1초보다 짧은 클립이면 0초로 재시도
    makeFsThumb(target, true, cachePath, 0, (ok2, err2) => {
      if (ok2) return res.sendFile(cachePath)
      res.status(500).json({ error: `썸네일 생성 실패: ${err2.slice(-500)}` })
    })
  })
})

// orientation 요청을 Pexels 자체 orientation 파라미터로 1차 필터링한 뒤, 응답 항목의
// 실제 width/height도 다시 비교해 걸러낸다 — Pexels 태깅이 항상 정확하진 않아서
// (세로 요청인데 가로 파일이 섞여 나오는 경우가 있음) 2중으로 확인한다.
function matchesOrientation(width, height, orientation) {
  if (orientation === 'portrait') return height > width
  if (orientation === 'landscape') return width > height
  return true
}

// GET /api/source-search — Pexels 영상/이미지 검색(BROLL/CAPCUT 컷의 소스 소재 탐색용).
// Pexels 검색 API 자체는 무료이며 서버 사이드에서만 API 키를 사용(클라이언트에 노출 안 함).
app.get('/api/source-search', async (req, res) => {
  if (!PEXELS_API_KEY) return res.status(500).json({ error: 'PEXELS_API_KEY 미설정 (.env.local 확인)' })
  const { q, type = 'all', orientation = 'all', page = 1, perPage = 15 } = req.query
  if (!q) return res.status(400).json({ error: 'q(검색어) 필요' })

  try {
    const results = []

    if (type === 'video' || type === 'all') {
      const url = new URL('https://api.pexels.com/videos/search')
      url.searchParams.set('query', q)
      url.searchParams.set('page', String(page))
      url.searchParams.set('per_page', String(perPage))
      if (orientation !== 'all') url.searchParams.set('orientation', orientation)
      const r = await fetch(url, { headers: { Authorization: PEXELS_API_KEY } })
      if (!r.ok) throw new Error(`Pexels 영상 검색 실패: HTTP ${r.status}`)
      const data = await r.json()
      for (const v of data.videos || []) {
        // 여러 화질 변형(video_files) 중 orientation에 맞고 해상도가 가장 큰 것을 대표로 선택
        const candidates = (v.video_files || []).filter(f => matchesOrientation(f.width, f.height, orientation))
        const pick = candidates.sort((a, b) => (b.width * b.height) - (a.width * a.height))[0]
        if (!pick) continue
        results.push({
          id: `video-${v.id}`,
          type: 'video',
          title: v.user?.name ? `${v.user.name} · 영상` : `Pexels 영상 #${v.id}`,
          thumbnail: v.image,
          downloadUrl: pick.link,
          width: pick.width,
          height: pick.height,
          duration: v.duration,
          photographer: v.user?.name || '',
          pexelsUrl: v.url,
        })
      }
    }

    if (type === 'image' || type === 'all') {
      const url = new URL('https://api.pexels.com/v1/search')
      url.searchParams.set('query', q)
      url.searchParams.set('page', String(page))
      url.searchParams.set('per_page', String(perPage))
      if (orientation !== 'all') url.searchParams.set('orientation', orientation)
      const r = await fetch(url, { headers: { Authorization: PEXELS_API_KEY } })
      if (!r.ok) throw new Error(`Pexels 이미지 검색 실패: HTTP ${r.status}`)
      const data = await r.json()
      for (const p of data.photos || []) {
        if (!matchesOrientation(p.width, p.height, orientation)) continue
        results.push({
          id: `image-${p.id}`,
          type: 'image',
          title: p.alt || `Pexels 사진 #${p.id}`,
          thumbnail: p.src?.medium,
          downloadUrl: p.src?.original,
          width: p.width,
          height: p.height,
          duration: null,
          photographer: p.photographer || '',
          pexelsUrl: p.url,
        })
      }
    }

    res.json({ results })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 원격 URL → 로컬 파일로 받기(공용). /api/source-download와 아래 배경 영상 저장이 같이 쓴다.
async function downloadUrlToFile(url, destPath) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`다운로드 실패: HTTP ${r.status}`)
  const buf = Buffer.from(await r.arrayBuffer())
  fs.mkdirSync(path.dirname(destPath), { recursive: true })
  fs.writeFileSync(destPath, buf)
  return buf.length
}

// POST /api/source-download — 검색 결과의 실제 파일을 서버로 다운로드해 컷 작업용
// 소스 폴더에 저장. Pexels CDN 파일 자체는 인증 없이 받을 수 있다(API 키는 검색에만 필요).
app.post('/api/source-download', async (req, res) => {
  const { url, cutNo, epNum, filename } = req.body || {}
  if (!url || cutNo == null || !epNum || !filename) {
    return res.status(400).json({ error: 'url, cutNo, epNum, filename 필요' })
  }
  const safeFilename = String(filename).replace(/[/\\:*?"<>|]/g, '_')
  // 메이킹 탭 소스 규약: downloads/making/ep{N}/source/{studio|upload|stock}
  const dir = path.join(mp.makingDir(epNum), 'source', 'stock')
  const localPath = path.join(dir, safeFilename)
  try {
    const sizeBytes = await downloadUrlToFile(url, localPath)
    res.json({ success: true, localPath, sizeBytes })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// POST /api/download-broll-cut — Pexels 영상 직접 URL을 받아 BROLL 컷 산출물
// (downloads/video/ep{N}/cut_{NN}.mp4)로 확정. downloadBrollCut()을 그대로 공유하는
// 무인증 로컬 프론트엔드용 라우트 — 원격 브리지용 /api/mcp/download-broll-cut(Bearer
// 인증)과 /api/making-assemble ↔ /api/mcp/assemble-making-film과 똑같은 이원 구성.
// MakingTab.jsx의 BROLL 컷 [제작 실행](Pexels 소스)이 이 라우트를 호출한다.
// ── 화면 녹화 대체: URL 영상 헤드리스 캡처 ─────────────────────────────
// "화면 녹화" BROLL의 상당수는 "웹에 있는 영상을 재생시켜 녹화"하는 것이므로,
// 페이지에서 실제 미디어 URL(mp4/webm/m3u8)을 뽑아 ffmpeg로 직접 받으면
// 데스크톱 캡처 없이 처리된다. HLS(.m3u8)도 ffmpeg가 바로 받는다.
// 스트리밍이 blob:/DRM/canvas 렌더면 URL을 못 찾아 422 — 그건 수동 녹화로.
const MEDIA_EXT_RE = /\.(mp4|webm|mov|m4v|m3u8|mpd)(\?|#|$)/i
async function resolvePageVideoUrl(pageUrl) {
  let browser
  const found = new Set()
  try {
    browser = await puppeteer.launch({
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      headless: true,
      args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'],
    })
    const page = await browser.newPage()
    await page.setViewport({ width: 1280, height: 720 })
    await page.setUserAgent('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')
    page.on('response', (resp) => {
      try {
        const u = resp.url()
        const ct = (resp.headers()['content-type'] || '').toLowerCase()
        if (ct.startsWith('video/') || ct.includes('mpegurl') || ct.includes('dash+xml') || MEDIA_EXT_RE.test(u)) {
          if (!u.startsWith('blob:')) found.add(u)
        }
      } catch { /* noop */ }
    })
    await page.goto(pageUrl, { waitUntil: 'domcontentloaded', timeout: 30000 })
    await new Promise((r) => setTimeout(r, 2000))
    // 재생 버튼처럼 보이는 요소를 눌러 지연 로딩 소스를 깨운다
    await page.evaluate(() => {
      const clickish = document.querySelector(
        '[aria-label*="play" i],[class*="play" i] button,button[class*="play" i],.vjs-big-play-button,video')
      if (clickish && clickish.click) try { clickish.click() } catch { /* noop */ }
      const v = document.querySelector('video')
      if (v) { v.muted = true; const p = v.play(); if (p && p.catch) p.catch(() => {}) }
    }).catch(() => {})
    await new Promise((r) => setTimeout(r, 5000))
    const domSrcs = await page.evaluate(() => {
      const out = []
      document.querySelectorAll('video').forEach((v) => { if (v.currentSrc) out.push(v.currentSrc); if (v.src) out.push(v.src) })
      document.querySelectorAll('video source, source').forEach((s) => { if (s.src) out.push(s.src) })
      return out
    }).catch(() => [])
    domSrcs.forEach((u) => { if (u && !u.startsWith('blob:')) found.add(u) })
  } finally {
    if (browser) await browser.close()
  }
  const score = (u) => /\.mp4/i.test(u) ? 4 : /\.webm/i.test(u) ? 3 : /mpegurl|\.m3u8/i.test(u) ? 2 : /\.mpd|dash/i.test(u) ? 1 : 0
  return [...found].sort((a, b) => score(b) - score(a))[0] || null
}

function ffmpegGrabToFile(mediaUrl, outPath, seconds) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  const runOnce = (copyCodec) => new Promise((resolve, reject) => {
    const args = ['-y', '-user_agent', 'Mozilla/5.0', '-i', mediaUrl]
    if (seconds) args.push('-t', String(seconds))
    if (copyCodec) args.push('-c', 'copy', '-bsf:a', 'aac_adtstoasc')
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac')
    args.push('-movflags', '+faststart', outPath)
    const proc = spawn('ffmpeg', args, { windowsHide: true })
    let err = ''
    proc.stderr.on('data', (d) => { err += d.toString() })
    proc.on('error', reject)
    proc.on('close', (code) => code === 0 ? resolve() : reject(new Error(err.slice(-600) || `ffmpeg 종료 ${code}`)))
  })
  return runOnce(true).catch(() => runOnce(false))
}

app.post('/api/capture-video-url', async (req, res) => {
  const { url, cutNo, epNum, duration, trimMode } = req.body || {}
  if (!url || cutNo == null || epNum == null) {
    return res.status(400).json({ error: 'url, cutNo, epNum이 필요합니다' })
  }
  const target = parseFloat(duration) || 5
  try {
    let mediaUrl = null
    if (MEDIA_EXT_RE.test(url)) {
      mediaUrl = url
    } else {
      try {
        const h = await fetch(url, { method: 'HEAD' })
        if ((h.headers.get('content-type') || '').toLowerCase().startsWith('video/')) mediaUrl = url
      } catch { /* HEAD 실패는 무시하고 페이지 파싱으로 */ }
      if (!mediaUrl) mediaUrl = await resolvePageVideoUrl(url)
    }
    if (!mediaUrl) {
      return res.status(422).json({
        error: '이 페이지에서 영상 소스를 찾지 못했습니다. blob/DRM/캔버스 렌더링이면 URL 캡처가 불가하니 데스크톱 녹화로 진행하세요.',
      })
    }
    const rawDir = path.join(mp.makingDir(epNum), 'raw')
    fs.mkdirSync(rawDir, { recursive: true })
    const rawPath = path.join(rawDir, `urlcap_cut${String(cutNo).padStart(2, '0')}.mp4`)
    await ffmpegGrabToFile(mediaUrl, rawPath, target + 3)
    const result = await editBrollRaw({
      rawPath, cutNo, epNum,
      targetDuration: target,
      trimMode: trimMode === 'start' ? 'start' : 'end',
    })
    res.json({ success: true, mediaUrl, rawPath, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: `URL 캡처 실패: ${err.message}` })
  }
})

app.post('/api/download-broll-cut', async (req, res) => {
  const { epNum, cutNo, videoUrl, duration } = req.body || {}
  if (epNum == null || cutNo == null || !videoUrl) {
    return res.status(400).json({ error: 'epNum, cutNo, videoUrl이 필요합니다' })
  }
  try {
    const result = await downloadBrollCut({ epNum, cutNo, videoUrl, duration })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── 스튜디오 소스 → 메이킹 탭 컷 ─────────────────────────────────────────
// 스튜디오(Flow/Higgsfield/Veo)에서 만든 "약간 움직이는 초상 클립"이나 합성 이미지,
// 또는 임의의 로컬 영상/이미지를 컷 규격으로 확정한다 → cut_NN.mp4.
// 규격 = 에피소드 화면비율(LF/SF=1920x1080, 그 외=1080x1920). episodeCutDims()로 해석.
//   영상: 트림(시작 타임코드 또는 끝/처음 기준) + fit
//   이미지: 모션(zoompan/fade) + fit
const S2C_IMAGE_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.avif'])
const S2C_VIDEO_EXT = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm', '.m4v'])
const S2C_W = 1080, S2C_H = 1920   // 세로 기본(인스타/쇼츠). 16:9 는 아래 헬퍼가 override.

// 에피소드 번호 → 컷 픽셀 규격. 못 찾으면 세로 폴백.
function episodeCutDims(epNum) {
  try {
    const { ep } = findEpisodeByNumOrThrow(epNum)
    return cutDims(ep.episode || {})
  } catch { return { w: S2C_W, h: S2C_H } }
}

function s2cFitFilter(fit, w = S2C_W, h = S2C_H) {
  if (fit === 'contain') {
    return `scale=${w}:${h}:force_original_aspect_ratio=decrease,`
      + `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black`
  }
  if (fit === 'blur') {
    return `split=2[bg][fg];`
      + `[bg]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=36[bgb];`
      + `[fg]scale=${w}:${h}:force_original_aspect_ratio=decrease[fgs];`
      + `[bgb][fgs]overlay=(W-w)/2:(H-h)/2`
  }
  // cover (기본)
  return `scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h}`
}

// 줌/흔들림 zoompan 체인만 — 입력이 이미(또는 바로 다음 단계에서) w x h 프레임이라고 가정하고
// 2배 업스케일 후 zoompan으로 되돌린다. motion이 줌 계열이 아니면 null(적용 안 함).
// opts.anchorX/anchorY(0~1, 기본 0.5=중앙): 줌이 당겨지는 중심점을 화면 중앙이 아닌 곳으로
// 치우치게 함(예: 스틸컷 함축 포인트 쪽). opts.shake(boolean): 아날로그 핸드헬드 미세 흔들림을
// 얹음 — 서로 다른 주파수 사인파 2개를 합성해 똑딱거리지 않는 유기적 떨림을 만듦(±3~5px 수준).
// 2026-12-08: "스틸컷 미세동작(시네마그래프) 연출기법" 레이어A(카메라) 구현 — JR_P01에서 처음 사용.
// 이미지(s2cImageVf)·영상(source-to-cut video 경로) 양쪽이 공유 — "국소모션(레이어B) 합성을
// 먼저 끝낸 영상 전체"에도 똑같이 카메라 흔들림/줌을 입힐 수 있어야 하기 때문(두 레이어를 따로
// 흔들어 맞추는 것보다, 합성 다 끝난 영상에 마지막에 한 번만 입히는 쪽이 훨씬 간단·안전함).
function zoomPanChain(w, h, dur, fps, motion, opts = {}) {
  const m = motion || 'none'
  if (m !== 'zoom-in' && m !== 'zoom-out' && m !== 'zoom-in-fade') return null
  const frames = Math.max(2, Math.round(dur * fps))
  const ax = opts.anchorX == null || opts.anchorX === '' ? 0.5 : Math.min(1, Math.max(0, parseFloat(opts.anchorX)))
  const ay = opts.anchorY == null || opts.anchorY === '' ? 0.5 : Math.min(1, Math.max(0, parseFloat(opts.anchorY)))
  const shake = !!opts.shake
  const zin = m.startsWith('zoom-in')
  // 흔들림을 쓸 땐 첫 프레임(zoom=1.0 정확히)에 크롭 여유가 0이 되어 흔들림 오프셋이 자리가
  // 없으므로, 시작 줌을 살짝 올려(1.02) 항상 최소 여유를 확보 — 체감상 차이 없는 수준.
  const z0 = zin ? (shake ? 1.02 : 1.0) : 1.12
  const z1 = zin ? 1.08 : (shake ? 1.02 : 1.0)
  let xExpr = `(iw*${ax.toFixed(4)})-(iw/zoom/2)`
  let yExpr = `(ih*${ay.toFixed(4)})-(ih/zoom/2)`
  if (shake) {
    // 단일 사인파는 똑딱거리는 기계적 느낌이 남 — 서로 다른 주파수 2개를 합성해 유기적으로.
    // on = 출력 프레임 번호, fps로 나누면 초 단위 시간이 됨.
    xExpr += `+(3*sin(2*PI*0.7*on/${fps})+2*sin(2*PI*1.9*on/${fps}+1.3))`
    yExpr += `+(2.5*sin(2*PI*0.5*on/${fps}+0.6)+1.5*sin(2*PI*2.3*on/${fps}))`
  }
  // clip()으로 방어: 앵커/흔들림 조합이 어떤 값이어도 크롭 창이 캔버스 밖으로 안 나가게 고정.
  xExpr = `clip(${xExpr},0,iw-iw/zoom)`
  yExpr = `clip(${yExpr},0,ih-ih/zoom)`
  return `scale=${w * 2}:${h * 2}:force_original_aspect_ratio=increase,crop=${w * 2}:${h * 2},`
    + `zoompan=z='${z0}+(${z1 - z0})*on/${frames}':d=1:x='${xExpr}':y='${yExpr}':s=${w}x${h}:fps=${fps},format=yuv420p`
}

// 이미지용 vf: fit + 모션(zoom/fade).
function s2cImageVf(fit, motion, dur, fps = 30, w = S2C_W, h = S2C_H, opts = {}) {
  const m = motion || 'none'
  const chain = zoomPanChain(w, h, dur, fps, m, opts)
  let vf = chain || `${s2cFitFilter(fit, w, h)},format=yuv420p`
  if (m === 'fade' || m === 'zoom-in-fade') {
    vf += `,fade=t=in:st=0:d=${Math.min(0.5, dur / 4).toFixed(2)}`
  }
  return vf
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn('ffmpeg', args, { windowsHide: true })
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('error', reject)
    proc.on('close', code => code === 0 ? resolve() : reject(new Error(err.slice(-700) || `ffmpeg 종료 ${code}`)))
  })
}

function resolveS2CPath(srcPath) {
  const p = String(srcPath || '').trim().replace(/^["']|["']$/g, '')
  if (!p) { const e = new Error('srcPath 필요'); e.statusCode = 400; throw e }
  let abs
  if (path.isAbsolute(p)) {
    abs = p
  } else {
    const rel = p.replace(/^[/\\]+/, '')
    // 대본 SRC 필드 관례: "sources/<파일>" = ScreenRecorderPanel 저장 폴더
    // (downloads/seoyeori/YU/sources). 그 외 상대경로는 미디어 루트(C:\yeori-studio) 기준.
    const m = rel.match(/^sources[/\\](.+)$/i)
    abs = m ? mp.sourcesDir(m[1]) : path.join(MEDIA_ROOT, rel)
  }
  if (!fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
    const e = new Error(`파일 없음: ${abs}`); e.statusCode = 404; throw e
  }
  return abs
}

// ── 컷별 메이킹 매니페스트 ─────────────────────────────────────────
// 메이킹 탭이 cut_NN.mp4를 만들 때마다 그 컷의 제작 정보를
// downloads/video/ep{N}/.motion-manifest.json 에 기록한다.
//   { "3": { method, motion, baked, duration, producedAt, overlay, overlayAt }, ... }
// 용도:
//  · run-cutter.js(A Creative Cutter)가 baked:true 컷에는 켄번스를 안 얹는다
//    (그래픽 모션 / s2c 줌·페이드 / BROLL 실사 위 이중 모션 방지).
//  · buildStudioStatusPayload()가 읽어서 에이전트·리더 모니터링에 제작방식·시각·
//    손글씨 적용 여부·조립 대비 stale 여부를 노출한다.
function manifestPath(epNum) {
  return path.join(mp.videoDir(epNum), '.motion-manifest.json')
}
function readCutManifest(epNum) {
  try { return JSON.parse(fs.readFileSync(manifestPath(epNum), 'utf-8')) || {} }
  catch { return {} }
}

// ── 메이킹 컷 리뷰 상태 (.making-review.json) ──────────────────────
// 사람이 제작된 컷을 검수한 결과. { "<컷번호>": { status, note, at } }
//   status: 'approved' | 'rejected' | 'pending'  (없으면 미검토)
// buildStudioStatusPayload / pipeline-leader 가 읽어 "반려된 컷은 재제작 대상"으로 취급.
function reviewPath(epNum) {
  return path.join(mp.videoDir(epNum), '.making-review.json')
}
function readMakingReview(epNum) {
  try { return JSON.parse(fs.readFileSync(reviewPath(epNum), 'utf-8')) || {} }
  catch { return {} }
}
function writeMakingReviewEntry(epNum, cutNo, patch) {
  const p = reviewPath(epNum)
  const m = readMakingReview(epNum)
  m[String(cutNo)] = { ...(m[String(cutNo)] || {}), ...patch, at: new Date().toISOString() }
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify(m, null, 2), 'utf-8')
  return m[String(cutNo)]
}

app.get('/api/episode-making-review', (req, res) => {
  const { epNum } = req.query
  if (epNum == null) return res.status(400).json({ error: 'epNum 필요' })
  res.json({ review: readMakingReview(epNum) })
})

app.post('/api/episode-making-review', (req, res) => {
  const { epNum, cutNo, status, note } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  const patch = {}
  if (status !== undefined) {
    if (!['approved', 'rejected', 'pending'].includes(status)) return res.status(400).json({ error: 'status 는 approved|rejected|pending' })
    patch.status = status
  }
  if (note !== undefined) patch.note = String(note || '')
  try {
    const entry = writeMakingReviewEntry(epNum, cutNo, patch)
    res.json({ success: true, cutNo, ...entry })
  } catch (e) { res.status(500).json({ error: e.message }) }
})
// 컷 제작 성공 시 호출 — 그 컷 항목을 통째로 새로 쓴다(재제작이면 손글씨 등 이전 상태 리셋).
// 파생본(_overlay/_subtitle)이 원본 cut_NN.mp4 보다 나중에 만들어졌는지. 원본이 없으면
// 파생본만이라도 쓴다(기존 동작 유지).
function isFreshDerivative(derivedPath, basePath) {
  if (!fs.existsSync(derivedPath)) return false
  if (!fs.existsSync(basePath)) return true
  return fs.statSync(derivedPath).mtimeMs >= fs.statSync(basePath).mtimeMs
}
// 컷을 다시 만들기 직전, 지금의 cut_NN.mp4 를 _manual_work/cut_NN_prev.mp4 로 한 벌 남긴다
// (한 단계 되돌리기용 — 메이킹 탭의 여러 제작 버튼이 같은 파일을 덮어쓰기 때문).
function backupCutBeforeOverwrite(videoDir, padded) {
  try {
    const cur = path.join(videoDir, `cut_${padded}.mp4`)
    if (!fs.existsSync(cur)) return
    const dir = path.join(videoDir, '_manual_work')
    fs.mkdirSync(dir, { recursive: true })
    fs.copyFileSync(cur, path.join(dir, `cut_${padded}_prev.mp4`))
  } catch (e) { console.warn('[backupCutBeforeOverwrite]', e.message) }
}
function recordCutMotion(epNum, cutNo, info) {
  if (epNum == null || cutNo == null) return
  try {
    fs.mkdirSync(path.dirname(manifestPath(epNum)), { recursive: true })
    const m = readCutManifest(epNum)
    m[String(cutNo)] = { ...info, producedAt: new Date().toISOString() }
    fs.writeFileSync(manifestPath(epNum), JSON.stringify(m, null, 2))
  } catch (e) {
    console.warn('[recordCutMotion]', e.message)
  }
}
// 손글씨 오버레이 적용 성공 시 호출 — 기존 항목에 overlay 필드만 병합.
function recordCutOverlay(epNum, cutNo) {
  if (epNum == null || cutNo == null) return
  try {
    fs.mkdirSync(path.dirname(manifestPath(epNum)), { recursive: true })
    const m = readCutManifest(epNum)
    m[String(cutNo)] = { ...(m[String(cutNo)] || {}), overlay: true, overlayAt: new Date().toISOString() }
    fs.writeFileSync(manifestPath(epNum), JSON.stringify(m, null, 2))
  } catch (e) {
    console.warn('[recordCutOverlay]', e.message)
  }
}
// 모션 자막(yeori_subtitle.py) 적용 성공 시 호출 — 기존 항목에 subtitle 필드만 병합.
function recordCutSubtitle(epNum, cutNo, effect) {
  if (epNum == null || cutNo == null) return
  try {
    fs.mkdirSync(path.dirname(manifestPath(epNum)), { recursive: true })
    const m = readCutManifest(epNum)
    m[String(cutNo)] = {
      ...(m[String(cutNo)] || {}),
      subtitle: true, subtitleEffect: effect || null, subtitleAt: new Date().toISOString(),
    }
    fs.writeFileSync(manifestPath(epNum), JSON.stringify(m, null, 2))
  } catch (e) {
    console.warn('[recordCutSubtitle]', e.message)
  }
}

app.post('/api/source-to-cut', async (req, res) => {
  const { epNum, cutNo, srcPath, duration, trimStart, trimMode, motion, fit, anchorX, anchorY, shake } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const src = resolveS2CPath(srcPath)
    const ext = path.extname(src).toLowerCase()
    const isImage = S2C_IMAGE_EXT.has(ext)
    const isVideo = S2C_VIDEO_EXT.has(ext)
    if (!isImage && !isVideo) return res.status(400).json({ error: `지원하지 않는 형식: ${ext}` })

    const dur = Math.max(0.5, parseFloat(duration) || 5)
    const { w: CW, h: CH } = episodeCutDims(epNum)   // 에피소드 화면비율 규격
    const videoDir = mp.videoDir(epNum)
    fs.mkdirSync(videoDir, { recursive: true })
    const outPath = path.join(videoDir, `cut_${String(cutNo).padStart(2, '0')}.mp4`)
    backupCutBeforeOverwrite(videoDir, String(cutNo).padStart(2, '0'))
    const fitMode = ['cover', 'contain', 'blur'].includes(fit) ? fit : 'cover'

    let meta = {}
    if (isVideo) {
      let rawDur = null
      try { rawDur = await ffprobeDuration(src) } catch { /* noop */ }
      let ss = 0
      if (trimStart != null && trimStart !== '') ss = Math.max(0, parseFloat(trimStart) || 0)
      else if (trimMode === 'end' && rawDur && rawDur > dur) ss = rawDur - dur
      // 영상 소스에도 카메라 레이어(흔들림/줌) 적용 가능 — "스틸컷 미세동작" 파이프라인에서
      // 국소모션(레이어B) 합성을 먼저 끝낸 영상을 여기 넣고, 마지막으로 이 카메라 체인을
      // 한 번만 입히는 용도(2026-12-08). motion 없으면 기존 동작과 동일(fit만 적용).
      const camChain = zoomPanChain(CW, CH, dur, 30, motion, { anchorX, anchorY, shake })
      const vfVideo = camChain ? `${s2cFitFilter(fitMode, CW, CH)},${camChain}` : `${s2cFitFilter(fitMode, CW, CH)},format=yuv420p`
      const args = ['-y']
      if (ss > 0) args.push('-ss', String(ss))
      args.push('-i', src, '-t', String(dur),
        '-vf', vfVideo,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-r', '30', '-g', '60',
        '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', outPath)
      await runFfmpeg(args)
      meta = { kind: 'video', rawDuration: rawDur, trimStart: ss, motion: motion || 'none' }
    } else {
      await runFfmpeg(['-y', '-loop', '1', '-i', src, '-t', String(dur),
        '-vf', s2cImageVf(fitMode, motion, dur, 30, CW, CH, { anchorX, anchorY, shake }),
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-r', '30', '-g', '30',
        '-movflags', '+faststart', outPath])
      meta = { kind: 'image', motion: motion || 'none', anchorX: anchorX ?? null, anchorY: anchorY ?? null, shake: !!shake }
    }
    // 영상 소스거나(실사 모션) 이미지에 모션을 얹었으면 baked. 모션 없는 정지 이미지만
    // baked:false — 그건 커터가 켄번스를 얹어도 되는 "원래 켄번스 대상"이다.
    const baked = isVideo || (meta.motion && meta.motion !== 'none')
    recordCutMotion(epNum, cutNo, { method: isVideo ? 's2c-video' : 's2c-image', motion: meta.motion || null, baked, duration: dur, srcPath })
    const st = fs.statSync(outPath)
    res.json({ success: true, outputPath: outPath, sizeKB: Math.round(st.size / 1024), duration: dur, fit: fitMode, baked, srcPath, ...meta })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: `소스→컷 실패: ${err.message}` })
  }
})

// GET /api/source-scan?epNum=N — 메이킹 탭 소스 후보 목록
//   sources/                                   ← 대본 SRC 필드 관례 폴더(ScreenRecorderPanel 저장)
//   making/ep{N}/source/{studio,upload,stock}  ← 규약상 정식 소스 위치
//   flow/ep{N}, video/ep{N}                    ← 참고(스튜디오 확정본·이미 만든 컷)
app.get('/api/source-scan', (req, res) => {
  const epNum = req.query.epNum
  const roots = [
    { label: 'sources', dir: mp.sourcesDir() },   // 에피소드 무관 — 대본 "SRC: sources/<파일>"
  ]
  if (epNum != null) {
    const srcBase = path.join(mp.makingDir(epNum), 'source')
    roots.push(
      { label: 'source/studio', dir: path.join(srcBase, 'studio') },
      { label: 'source/upload', dir: path.join(srcBase, 'upload') },
      { label: 'source/stock', dir: path.join(srcBase, 'stock') },
      { label: 'source', dir: srcBase },
      { label: 'flow', dir: mp.imagesDir(epNum) },
      { label: 'video', dir: mp.videoDir(epNum) },
    )
  }
  const items = []
  const seen = new Set()
  for (const { label, dir } of roots) {
    if (!fs.existsSync(dir)) continue
    for (const f of fs.readdirSync(dir)) {
      const full = path.join(dir, f)
      let stat; try { stat = fs.statSync(full) } catch { continue }
      if (!stat.isFile()) continue            // source/ 스캔에서 하위폴더 제외
      const ext = path.extname(f).toLowerCase()
      if (!S2C_IMAGE_EXT.has(ext) && !S2C_VIDEO_EXT.has(ext)) continue
      if (seen.has(full)) continue
      seen.add(full)
      items.push({ group: label, name: f, path: full, kind: S2C_VIDEO_EXT.has(ext) ? 'video' : 'image', sizeKB: Math.round(stat.size / 1024) })
    }
  }
  res.json({ items })
})

// 컷 묘사(한글) → Pexels 스톡 영상 검색어(영어). 키 없으면 null 반환(호출부가 폴백).
async function aiPexelsQuery(desc, hint) {
  if (!ANTHROPIC_API_KEY || !String(desc || '').trim()) return null
  try {
    const raw = await callClaudeText(
      `세로 인스타 릴스의 한 컷 묘사입니다. 이 장면에 어울리는 Pexels 스톡 영상 검색어를\n`
      + `영어 2~4단어로 만드세요. 추상적 감정어 금지 — 구체적 피사체·행동·장소 위주.\n`
      + (hint ? `맥락(참고): ${hint}\n` : '')
      + `컷 묘사: ${String(desc).slice(0, 500)}\n\n검색어만 한 줄로 출력(따옴표·설명 없이).`,
      50,
    )
    const q = raw.split('\n')[0].replace(/["'`.]/g, '').trim().slice(0, 80)
    return q || null
  } catch {
    return null
  }
}

// POST /api/broll-auto — 컷 묘사로 BROLL 컷을 완전 자동 생성.
// AI 검색어(없으면 fallbackQuery) → Pexels 검색 → 길이 근접 상위 영상 → 규격화 다운로드.
// MakingTab 자동실행의 BROLL 경로 + "AI로 자동 선택" 버튼이 호출.
app.post('/api/broll-auto', async (req, res) => {
  const { epNum, cutNo, description, duration, hint, fallbackQuery, query: explicitQuery } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    // 대본 BQ: 필드로 검색어를 명시했으면 AI 번역·SC 추출·hint 덧붙이기 전부 건너뛰고 그대로 쓴다
    let query = String(explicitQuery || '').trim()
    let aiUsed = false
    if (!query) {
      query = await aiPexelsQuery(description, hint)
      aiUsed = !!query
    }
    if (!query) query = String(fallbackQuery || description || '').replace(/[가-힣]+/g, ' ').replace(/[^a-zA-Z ]+/g, ' ').trim().split(/\s+/).slice(0, 4).join(' ')
    if (!explicitQuery && query && hint && !query.toLowerCase().includes(String(hint).toLowerCase())) query = `${query} ${hint}`.trim()
    if (!query) return res.status(422).json({ error: '검색어를 만들 수 없습니다 — 컷 묘사가 비었거나 기본 검색어를 지정하세요' })

    const params = new URLSearchParams({ q: query, type: 'video', orientation: 'portrait', page: '1', perPage: '15' })
    const { status, body } = await selfFetch(`/api/source-search?${params}`)
    if (status !== 200) return res.status(502).json({ error: body?.error || 'Pexels 검색 실패', query })
    const vids = (body.results || []).filter(r => r.type === 'video')
    if (!vids.length) return res.status(422).json({ error: `Pexels 결과 없음 (검색어: "${query}")`, query, aiUsed })

    const target = parseFloat(duration) || 5
    const pick = [...vids].sort((a, b) =>
      Math.abs((a.duration || 99) - target) - Math.abs((b.duration || 99) - target))[0]
    const result = await downloadBrollCut({ epNum, cutNo, videoUrl: pick.downloadUrl, duration: target })
    res.json({ success: true, query, aiUsed, picked: pick.photographer || pick.id, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// 에피소드 소스 폴더의 .html 파일 목록/내용 조회 — /api/list-episode-html,
// /api/read-episode-html(브라우저)과 MCP 도구(list_episode_html_sources, make_graphic_cut)가
// 공유. 커스텀 목업 HTML(예: RL02_DM_mockup_v3.html)은 대본과 함께 01_script/에 둔다.
function resolveEpisodeHtmlDir({ instaContent, instaNum, episodeCode }) {
  const code = episodeCode || (instaContent && instaNum ? instaCode(instaContent, instaNum) : null)
  return code ? scriptDir(code) : null
}

// CAPCUT 컷을 HTML 캡처로 만들 때 쓸 커스텀 목업 파일(예: RL02_DM_mockup_v3.html)을
// 찾기 위함.
function listEpisodeHtmlFiles(params) {
  const dir = resolveEpisodeHtmlDir(params)
  if (!dir || !fs.existsSync(dir)) return { files: [] }
  return { files: fs.readdirSync(dir).filter(f => /\.html?$/i.test(f)) }
}

// 파일명만 받고(path.basename) listEpisodeHtmlFiles와 동일한 폴더 안에서만 찾아서
// 경로 탈출(디렉터리 트래버설)을 막는다.
function readEpisodeHtmlFile({ file, ...dirParams }) {
  const dir = resolveEpisodeHtmlDir(dirParams)
  if (!dir) { const e = new Error('instaContent/instaNum 또는 episodeCode 필요'); e.statusCode = 400; throw e }
  const safeName = path.basename(file)
  const filePath = path.join(dir, safeName)
  if (!fs.existsSync(filePath)) { const e = new Error('파일을 찾을 수 없습니다'); e.statusCode = 404; throw e }
  return { html: fs.readFileSync(filePath, 'utf-8') }
}

app.get('/api/list-episode-html', (req, res) => {
  res.json(listEpisodeHtmlFiles(req.query))
})

app.get('/api/read-episode-html', (req, res) => {
  if (!req.query.file) return res.status(400).json({ error: 'file 필요' })
  try {
    res.json(readEpisodeHtmlFile(req.query))
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── screen-scenario: 생성도구 화면을 스크립트로 조작·녹화 → 컷 mp4 ──────
// scripts/screen-scenario/run.js를 spawn하고 진행상황을 SSE로. 시나리오 파일은
// 명시(scenarioFile)하거나 컷 번호로 자동 매핑(scenario.for.cut). 에피소드별 커스텀
// 시나리오는 01_script/*.json에 두면 공유(scenarios/)보다 우선.
const SCENARIO_DIR = path.join(CODE_ROOT, 'scripts', 'screen-scenario', 'scenarios')

function listScenarios(epNum, cutNo) {
  const out = []
  let epCode = null
  if (epNum != null) { try { const { ep, epId } = findEpisodeByNumOrThrow(epNum); epCode = resolveEpisodeCode(ep.episode, epId) } catch { /* noop */ } }
  const scan = (dir, origin) => {
    let files
    try { files = fs.readdirSync(dir) } catch { return }
    for (const f of files) {
      if (!f.endsWith('.json') || f.startsWith('_')) continue
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'))
        const forCut = j.for?.cut
        const forCode = j.for?.episodeCode
        const codeOk = !forCode || !epCode || String(forCode).toUpperCase() === String(epCode).toUpperCase()
        out.push({
          file: f, id: j.id || f, note: j._note || '', origin,
          driver: j.driver || 'puppeteer', recorder: j.recorder || 'native',
          for: j.for || null,
          matched: cutNo != null && forCut != null && String(forCut) === String(cutNo) && codeOk,
        })
      } catch { /* 잘못된 json 스킵 */ }
    }
  }
  scan(SCENARIO_DIR, 'shared')
  if (epCode) scan(scriptDir(epCode), 'episode')
  return out
}

app.get('/api/screen-scenario/list', (req, res) => {
  res.json({ scenarios: listScenarios(req.query.epNum, req.query.cutNo) })
})

app.post('/api/screen-scenario', (req, res) => {
  const { epNum, cutNo, scenarioFile, driver, recorder } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })

  let file = scenarioFile
  if (!file) {
    const cand = listScenarios(epNum, cutNo).find(s => s.matched)
    if (!cand) return res.status(404).json({ error: `컷 ${cutNo}에 매핑되는 시나리오가 없습니다 (scenario.for.cut). scenarioFile을 지정하세요.` })
    file = cand.file
  }
  file = path.basename(file)
  let scPath = null
  let epCode = null
  try { const { ep, epId } = findEpisodeByNumOrThrow(epNum); epCode = resolveEpisodeCode(ep.episode, epId) } catch { /* noop */ }
  if (epCode) { const p1 = path.join(scriptDir(epCode), file); if (fs.existsSync(p1)) scPath = p1 }
  if (!scPath) scPath = path.join(SCENARIO_DIR, file)
  if (!fs.existsSync(scPath)) return res.status(404).json({ error: `시나리오 파일 없음: ${file}` })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  res.flushHeaders()
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`) } catch { /* noop */ } }

  const runJs = path.join(CODE_ROOT, 'scripts', 'screen-scenario', 'run.js')
  const args = [runJs, scPath, '--ep', String(epNum), '--cut', String(cutNo)]
  if (driver) args.push('--driver', driver)
  if (recorder) args.push('--recorder', recorder)
  send({ type: 'start', scenario: file, cmd: `node run.js ${file} --ep ${epNum} --cut ${cutNo}${driver ? ` --driver ${driver}` : ''}${recorder ? ` --recorder ${recorder}` : ''}` })

  const proc = spawn(process.execPath, args, { cwd: CODE_ROOT, env: process.env })
  let buf = ''
  let verify = null
  const onData = (d) => {
    buf += d.toString()
    const lines = buf.split('\n'); buf = lines.pop()
    for (const raw of lines) {
      const t = raw.trim(); if (!t) continue
      if (t.startsWith('{') && t.includes('outPath')) {
        try { const o = JSON.parse(t); verify = o.verify || null; send({ type: 'result', ...o }); continue } catch { /* noop */ }
      }
      send({ type: 'log', line: t })
    }
  }
  proc.stdout.on('data', onData)
  proc.stderr.on('data', onData)
  proc.on('close', (code) => {
    if (buf.trim()) send({ type: 'log', line: buf.trim() })
    if (code === 0) {
      recordCutMotion(epNum, cutNo, { method: 'screen-scenario', motion: null, baked: true })
      const pad = `cut_${String(cutNo).padStart(2, '0')}`
      const url = `http://localhost:3001${mp.toMediaUrl(path.join(mp.videoDir(epNum), `${pad}.mp4`))}?t=${Date.now()}`
      // 내용 검증 썸네일(runner가 프레임 추출로 단색/빈화면 아님을 확인 후 남김)
      const vjpg = path.join(mp.videoDir(epNum), `${pad}_verify.jpg`)
      const verifyUrl = fs.existsSync(vjpg) ? `http://localhost:3001${mp.toMediaUrl(vjpg)}?t=${Date.now()}` : null
      send({ type: 'done', ok: true, videoUrl: url, verifyUrl, verify })
    } else {
      send({ type: 'done', ok: false, error: `run.js 종료 코드 ${code} (검증 실패 포함 — 로그 확인)` })
    }
    res.end()
  })
  proc.on('error', (err) => { send({ type: 'done', ok: false, error: err.message }); res.end() })
  // 클라이언트 연결이 끊기면 자식 종료. req.on('close')는 Node 최신 버전에서 "요청 본문 수신 완료"
  // 시점에도 발생 → 스폰 직후 자식을 죽여버림. 응답 스트림 close 를 보고, 정상 완료가 아닐 때만 kill.
  res.on('close', () => { if (!res.writableEnded) { try { proc.kill() } catch { /* noop */ } } })
})

// GRAPHIC 컷의 HTML 소스를 헤드리스 Chrome으로 렌더링해 스크린샷 → ffmpeg로 정지화면
// mp4 변환. 라이브 자동화용 전용 Chrome(9222, Flow/CapCut 로그인 세션)과 완전히 분리된
// 독립 headless 인스턴스를 매번 새로 띄워서 그 세션에는 전혀 영향을 주지 않는다. 결과
// 파일명(cut_{패딩2자리}.mp4)은 buildStudioStatusPayload의 hasVideo 정규식
// (^cut_(\d{2})(_final)?\.mp4$)과 동일 규칙 — G4를 건너뛴 GRAPHIC 컷의 "영상"으로
// 그대로 인식되게 하기 위함. /api/graphic-capture(브라우저)와 MCP 도구
// make_graphic_cut이 공유하는 핵심 로직.
// 애니메이션 모션 — 프레임 캡처 경로. 나머지는 스크린샷 1장 + ffmpeg(zoompan/fade).
// self = "HTML 자체 CSS @keyframes 로 애니메이션함" — 템플릿 CSS 주입 없이 프레임 캡처만.
const ANIMATED_MOTIONS = new Set(['type-in', 'rise', 'pop', 'word-rise', 'self'])

// 자동 템플릿(.main-text)에 얹을 CSS 애니메이션. 커스텀 목업 파일이면 .main-text가
// 없어 무영향(그 파일 자체 애니메이션이 프레임 캡처됨).
function animationCss(motion, dur) {
  const d = Math.max(0.6, Math.min(dur * 0.7, 2.2))
  if (motion === 'type-in') {
    return `
.main-text{overflow:hidden;white-space:pre;border-right:.08em solid currentColor;
  width:max-content;max-width:92%;margin:0 auto;
  animation:hwType ${d}s steps(40,end) forwards, hwCaret .7s step-end infinite}
@keyframes hwType{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0 0 0 0)}}
@keyframes hwCaret{50%{border-color:transparent}}`
  }
  if (motion === 'pop') {
    return `.main-text{animation:hwPop ${Math.min(d, 0.9)}s cubic-bezier(.2,1.3,.4,1) forwards}
@keyframes hwPop{from{opacity:0;transform:scale(.7)}to{opacity:1;transform:scale(1)}}`
  }
  if (motion === 'word-rise') {
    // 줄 단위 stagger — .main-text 안 줄바꿈(white-space:pre-line)이라 줄별 분리는
    // 못 하지만 블록 전체를 아래에서 올라오며 페이드
    return `.main-text{animation:hwRise ${d}s cubic-bezier(.16,1,.3,1) forwards}
@keyframes hwRise{from{opacity:0;transform:translateY(64px)}60%{opacity:1}to{opacity:1;transform:translateY(0)}}`
  }
  // rise (기본 애니메이션)
  return `.main-text{animation:hwRise ${d}s cubic-bezier(.16,1,.3,1) forwards}
@keyframes hwRise{from{opacity:0;transform:translateY(40px)}to{opacity:1;transform:translateY(0)}}`
}

function injectAnimationCss(html, motion, dur) {
  const css = `<style>${animationCss(motion, dur)}</style>`
  return html.includes('</head>') ? html.replace('</head>', `${css}</head>`) : `${css}${html}`
}

// 정지 그래픽에 기본 모션을 입힌다(별도 CapCut 없이). motion:
//   none | zoom-in | zoom-out | fade | zoom-in-fade
function graphicMotionVf(motion, dur, W = 1080, H = 1920, fps = 30) {
  const frames = Math.max(2, Math.round(dur * fps))
  const m = motion || 'none'
  let vf
  if (m === 'zoom-in' || m === 'zoom-out' || m === 'zoom-in-fade') {
    const zin = m.startsWith('zoom-in')
    const z0 = zin ? 1.0 : 1.12
    const z1 = zin ? 1.12 : 1.0
    // 업스케일 후 zoompan — 픽셀 여유가 있어야 확대해도 뭉개지지 않음
    vf = `scale=${W * 2}:${H * 2},zoompan=z='${z0}+(${z1 - z0})*on/${frames}':d=1`
      + `:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${W}x${H}:fps=${fps},format=yuv420p`
  } else {
    vf = `scale=${W}:${H},format=yuv420p`
  }
  if (m === 'fade' || m === 'zoom-in-fade') {
    const fd = Math.min(0.5, dur / 4)
    vf += `,fade=t=in:st=0:d=${fd.toFixed(2)}`
  }
  return vf
}

async function runGraphicCapture({ html, cutNo, epNum, duration, motion, outputPath, skipMotionRecord, method = 'graphic', selfText = false, bgVideoPath = '', heavyBackground = false }) {
  const dur = parseInt(duration, 10) || 5
  const padded = String(cutNo).padStart(2, '0')
  // heavyBackground(배경 이미지 있음): 매 프레임(8초×30fps=240장) 큰 사진을 다시 합성하는
  // 비용이 1장당 ~1초까지 뛰어 240장이면 4분 가까이 걸린다(2026-11-21 실측 — "생성" 버튼이
  // 멈춘 것처럼 보이던 원인). 등장 애니메이션이 끝나면 화면은 어차피 고정이니, 정착된 상태로
  // 한 번만 찍어 정지 이미지로 전체 길이를 채운다(영상 배경 경로와 같은 절충, motion-vf는 유지).
  const animated = ANIMATED_MOTIONS.has(motion) && !heavyBackground
  const { w: CW, h: CH } = episodeCutDims(epNum)   // 에피소드 화면비율

  const videoDir = mp.videoDir(epNum)
  fs.mkdirSync(videoDir, { recursive: true })
  // outputPath 지정 시(미리보기 등) 그쪽에 쓰고 실제 cut_NN.mp4·대표 스틸은 건드리지 않는다.
  const videoPath = outputPath || path.join(videoDir, `cut_${padded}.mp4`)
  if (outputPath) fs.mkdirSync(path.dirname(outputPath), { recursive: true })
  else backupCutBeforeOverwrite(videoDir, padded)
  const imagePath = outputPath
    ? outputPath.replace(/\.mp4$/i, '.png')
    : path.join(videoDir, `cut_${padded}_graphic.png`)

  // 영상 배경(BROLL/화면녹화 쪽에서 받은 로컬 mp4) 위에 글자를 합성하는 별도 경로 —
  // 여기 html은 이미 transparentBackground 캡처용(글자+어둡게만)으로 생성돼 있다
  // (resolveGraphicFromGtpl/generate-graphic-html가 layout.transparentBackground=true로
  // generateHTML을 호출했음). CSS 애니메이션 프레임 스텝은 하지 않고 등장이 끝난 정지
  // 상태로 한 번만 투명 PNG로 뽑아 ffmpeg로 배경 영상에 얹는다.
  if (bgVideoPath) {
    return renderGraphicOverVideo({ html, bgVideoPath, videoPath, imagePath, dur, CW, CH, epNum, cutNo, method, selfText, skipMotionRecord })
  }

  // motion:'self' 는 HTML 이 스스로 애니메이션하므로 템플릿 CSS 를 주입하지 않는다.
  const pageHtml = (animated && motion !== 'self') ? injectAnimationCss(html, motion, dur) : html

  const FPS = 30
  let framesDir = null
  let browser
  try {
    browser = await puppeteer.launch({
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      headless: true,
    })
    const page = await browser.newPage()
    await page.setViewport({ width: CW, height: CH })
    await page.setContent(pageHtml, { waitUntil: 'networkidle0' })
    try { await page.evaluate(() => document.fonts && document.fonts.ready) } catch { /* noop */ }

    if (animated) {
      // 애니메이션 클럭을 프레임마다 수동 진행 → 헤드리스에서도 매끄럽고 결정적
      framesDir = fs.mkdtempSync(path.join(os.tmpdir(), `gcut_${padded}_`))
      await page.evaluate(() => { document.getAnimations().forEach(a => { try { a.pause() } catch (e) { /* noop */ } }) })
      const total = Math.max(2, Math.round(dur * FPS))
      for (let i = 0; i < total; i++) {
        const tMs = (i / FPS) * 1000
        await page.evaluate((t) => {
          document.getAnimations().forEach(a => { try { a.currentTime = t } catch (e) { /* noop */ } })
        }, tMs)
        await page.screenshot({ path: path.join(framesDir, `f_${String(i).padStart(5, '0')}.png`) })
      }
      // 대표 스틸(썸네일) — 첫 프레임(0번)은 등장 애니메이션(페이드인) 시작 전이라 텍스트카드류는
      // 제목·부제가 전부 안 보이는 빈 화면이었다(2026-11-21 실측: 메이킹 탭에 썸네일을 항상
      // 보이게 했더니 그 빈 화면이 "썸네일이 작동 안 한다"는 버그 리포트로 처음 드러남 — 전부터
      // 있던 문제였는데 아무도 이 스틸을 눈에 띄게 보여준 적이 없어서 안 보였던 것). 마지막
      // 프레임(등장 애니메이션이 이미 끝난 정착 상태)을 대신 쓴다.
      try { fs.copyFileSync(path.join(framesDir, `f_${String(total - 1).padStart(5, '0')}.png`), imagePath) } catch { /* noop */ }
    } else {
      // 등장 애니메이션이 있으면 끝난 상태로 고정해서 찍는다(없으면 no-op, 안전).
      try { await page.evaluate(() => { document.getAnimations().forEach(a => { try { a.finish() } catch (e) { /* noop */ } }) }) } catch { /* noop */ }
      await page.screenshot({ path: imagePath })
    }
  } catch (err) {
    const e = new Error(`HTML 렌더링/캡처 실패: ${err.message}`)
    e.statusCode = 500
    throw e
  } finally {
    if (browser) await browser.close()
  }

  try {
    await new Promise((resolve, reject) => {
      const args = animated
        ? ['-y', '-framerate', String(FPS), '-i', path.join(framesDir, 'f_%05d.png'),
           '-vf', `scale=${CW}:${CH},format=yuv420p`]
        : ['-y', '-loop', '1', '-i', imagePath, '-t', String(dur),
           '-vf', graphicMotionVf(motion, dur, CW, CH)]
      const proc = spawn('ffmpeg', [
        ...args,
        // PNG→yuv444p 재생불가 방지 + -g 30(1초마다 키프레임).
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', '-g', '30',
        '-movflags', '+faststart',
        videoPath,
      ], { windowsHide: true })
      proc.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg 종료 코드 ${code}`)))
      proc.on('error', reject)
    })
  } catch (err) {
    const e = new Error(`mp4 변환 실패: ${err.message}`)
    e.statusCode = 500
    e.extra = { imagePath }
    throw e
  } finally {
    if (framesDir) { try { fs.rmSync(framesDir, { recursive: true, force: true }) } catch { /* noop */ } }
  }

  // 그래픽 컷은 전체화면 텍스트/캡션 카드 — 그 위에 커터 켄번스가 얹히면 글씨가
  // 흐르듯 밀려 아마추어처럼 보인다. 모션이 필요하면 "유형별 기본 모션"으로 여기서
  // 굽는다. 따라서 그래픽은 항상 baked 처리. (미리보기 렌더는 기록하지 않음)
  if (!skipMotionRecord) {
    // selfText: 자동 텍스트카드(화면 글자가 곧 자막)인지 — 릴스 최종화가 자막을 또 굽지 않게 하는 근거.
    recordCutMotion(epNum, cutNo, { method, selfText: !!selfText, motion: motion || 'none', baked: true, duration: dur })
  }

  return { imagePath, videoPath, animated: !!animated }
}

// ── 영상 배경 위 텍스트 합성(2026-11-21) — BROLL/화면녹화 쪽에서 받은 로컬 mp4를
// 배경으로 쓰고, 글자(제목/부제/하단문구+어둡게)는 Puppeteer로 투명 PNG 한 장만 뽑아
// ffmpeg overlay로 얹는다. PIP 합성(renderPipComposite)과 같은 overlay 패턴이되, 저쪽은
// 영상 위에 영상(불투명 박스)이고 이쪽은 영상 위에 알파 PNG라는 점이 다르다.
// 등장 애니메이션(페이드인 등)은 일부러 생략 — 배경 영상 자체가 이미 움직이므로 매
// 프레임 다시 그릴 필요가 적고(프레임 시퀀스 방식보다 훨씬 가볍다), HTML/ffmpeg 두
// 타이밍을 맞출 필요도 없어진다. 배경 영상이 컷 길이보다 짧으면 looped, 길면 앞부분만 사용.
async function renderGraphicOverVideo({ html, bgVideoPath, videoPath, imagePath, dur, CW, CH, epNum, cutNo, method, selfText, skipMotionRecord }) {
  if (!fs.existsSync(bgVideoPath)) {
    const e = new Error(`배경 영상 파일을 찾을 수 없습니다: ${bgVideoPath}`); e.statusCode = 400; throw e
  }
  const overlayPng = path.join(os.tmpdir(), `gcut_overlay_${cutNo}_${Date.now()}.png`)
  let browser
  try {
    browser = await puppeteer.launch({
      executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      headless: true,
    })
    const page = await browser.newPage()
    await page.setViewport({ width: CW, height: CH })
    await page.setContent(html, { waitUntil: 'networkidle0' })
    try { await page.evaluate(() => document.fonts && document.fonts.ready) } catch { /* noop */ }
    // 등장 애니메이션이 있어도 전부 끝난 "정착" 상태로 고정해서 찍는다(정적 오버레이이므로).
    try { await page.evaluate(() => { document.getAnimations().forEach(a => { try { a.finish() } catch (e) { /* noop */ } }) }) } catch { /* noop */ }
    await page.screenshot({ path: overlayPng, omitBackground: true })
  } catch (err) {
    const e = new Error(`텍스트 오버레이 렌더링 실패: ${err.message}`); e.statusCode = 500; throw e
  } finally {
    if (browser) await browser.close()
  }

  try {
    const bgDur = await getMediaDuration(bgVideoPath) || dur
    const needsLoop = bgDur < dur
    await new Promise((resolve, reject) => {
      const args = [
        '-y',
        ...(needsLoop ? ['-stream_loop', '-1'] : []),
        '-i', bgVideoPath,
        '-loop', '1', '-i', overlayPng,
        '-filter_complex',
        `[0:v]scale=${CW}:${CH}:force_original_aspect_ratio=increase,crop=${CW}:${CH},setsar=1,fps=30[bg];` +
        `[1:v]scale=${CW}:${CH}[ov];` +
        `[bg][ov]overlay=0:0:shortest=1[vout]`,
        '-map', '[vout]', '-t', String(dur), '-an',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', '-g', '30',
        '-movflags', '+faststart',
        videoPath,
      ]
      const proc = spawn('ffmpeg', args, { windowsHide: true })
      let errBuf = ''
      proc.stderr.on('data', d => { errBuf += d.toString() })
      proc.on('close', code => code === 0 ? resolve() : reject(new Error(`ffmpeg 종료 코드 ${code}: ${errBuf.slice(-400)}`)))
      proc.on('error', reject)
    })
    // 대표 스틸(썸네일) — 합성 결과 mp4의 첫 프레임을 그대로 추출(기존 관례와 동일).
    await new Promise((resolve) => {
      const proc = spawn('ffmpeg', ['-y', '-i', videoPath, '-frames:v', '1', imagePath], { windowsHide: true })
      proc.on('close', () => resolve())
      proc.on('error', () => resolve())
    })
  } catch (err) {
    const e = new Error(`영상 배경 합성 실패: ${err.message}`); e.statusCode = 500; throw e
  } finally {
    try { fs.unlinkSync(overlayPng) } catch { /* noop */ }
  }

  if (!skipMotionRecord) {
    recordCutMotion(epNum, cutNo, { method, selfText: !!selfText, motion: 'video-bg', baked: true, duration: dur })
  }
  return { imagePath, videoPath, animated: false }
}

app.post('/api/graphic-capture', async (req, res) => {
  const { html, cutNo, epNum, duration, motion, selfText, align } = req.body || {}
  if (!html || cutNo == null || !epNum) return res.status(400).json({ error: 'html, cutNo, epNum 필요' })
  try {
    // 커스텀 목업 HTML(.phone-wrap 여러 컷 포함, 예: RL02_DM_mockup_v3.html)이면 이 컷만
    // 남기고 나머지 .phone-wrap은 숨긴다 — MCP make_graphic_cut 경로와 동일 처리.
    // 자동 템플릿엔 .phone-wrap이 없어 isolateCutInHtml이 무영향(원본 그대로 반환).
    const result = await runGraphicCapture({ html: isolateCutInHtml(html, cutNo, { align }), cutNo, epNum, duration, motion, selfText: !!selfText })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, ...(err.extra || {}) })
  }
})

// POST /api/image-sequence-cut — 사진 1~N장을 크로스페이드/켄번즈 줌으로 이어붙여
// 컷 mp4를 만든다(2026-09-30 신설, IG_R02 컷1/5 재작업 계기). graphicGen.js
// buildImageSequenceHtml + 위 runGraphicCapture(motion:'self')를 그대로 재사용.
// preview:true(기본)면 05_video/_manual_work/에만 쓰고 실제 cut_NN.mp4는 안 건드린다 —
// 메이킹 탭에서 여러 조합을 테스트→리뷰하다가 마음에 든 것만 preview:false로 확정.
// 이미지 시퀀스 캡처(무음) 뒤에 선택적으로 나레이션 mp3를 입혀준다. 캡처 자체는
// 헤드리스 브라우저 화면 녹화라 오디오가 없다 — 컷1/5류 타이틀카드는 나레이션이
// 필요한 경우가 많아서(2026-09-30, IG_R02 컷5 재작업 중 발견) 바로 이어붙일 수 있게 함.
function muxAudioIntoVideo(videoPath, audioPath) {
  return new Promise((resolve, reject) => {
    const tmp = videoPath.replace(/\.mp4$/i, `_a${Date.now()}.mp4`)
    // apad + -shortest → 길이는 항상 "영상" 기준. 예전엔 -shortest만 써서 나레이션이
    // 영상보다 짧으면 영상이 나레이션 길이로 잘렸다(실측 2026-10-07: 5초 지정 → 2.6초).
    // 스테레오 48k로 맞추는 이유: 릴스 최종화가 모노 오디오 컷을 무음으로 만들던 문제와 같은 계열.
    const proc = spawn('ffmpeg', [
      '-y', '-i', videoPath, '-i', audioPath,
      '-map', '0:v', '-map', '1:a', '-c:v', 'copy',
      '-af', 'aresample=48000,aformat=channel_layouts=stereo,apad',
      '-c:a', 'aac', '-b:a', '160k', '-shortest',
      tmp,
    ], { windowsHide: true })
    let err = ''
    proc.stderr.on('data', d => { err += d })
    proc.on('close', code => {
      if (code !== 0) return reject(new Error(`오디오 합성 실패: ${err.slice(-500)}`))
      fs.renameSync(tmp, videoPath)
      resolve()
    })
    proc.on('error', reject)
  })
}

// POST /api/cut-derived/clear — 컷에 얹은 자막·말풍선본을 떼고 원본 cut_NN.mp4 로 되돌린다.
// 지우지 않고 _manual_work/ 로 옮긴다(되돌릴 수 있게).
app.post('/api/cut-derived/clear', (req, res) => {
  const { epNum, cutNo } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const vdir = mp.videoDir(epNum)
    const padded = String(cutNo).padStart(2, '0')
    const keep = path.join(vdir, '_manual_work')
    fs.mkdirSync(keep, { recursive: true })
    const moved = []
    for (const kind of ['subtitle', 'overlay']) {
      const f = path.join(vdir, `cut_${padded}_${kind}.mp4`)
      if (!fs.existsSync(f)) continue
      fs.renameSync(f, path.join(keep, `cut_${padded}_${kind}_removed.mp4`))
      moved.push(path.basename(f))
    }
    res.json({ success: true, moved })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.get('/api/scan-audio', (req, res) => {
  const { ep } = req.query
  if (!ep) return res.status(400).json({ error: 'ep 파라미터 필요' })
  const dir = mp.audioDir(ep)
  if (!fs.existsSync(dir)) return res.json({ files: [] })
  const files = fs.readdirSync(dir).filter(f => /\.(mp3|wav|m4a|aac)$/i.test(f)).sort()
  res.json({ files })
})

// 사진 시퀀스 컷 제작의 단일 구현 — 메이킹 탭 버튼(/api/image-sequence-cut), 자동실행·MCP·
// run-making(makeGraphicCutForMcp 가 컷의 imageSeq 레시피를 보고 호출), CLI
// (scripts/make-image-sequence-cut.js) 가 전부 이 함수를 거친다.
async function makeImageSequenceCut({ epNum, cutNo, images, duration, effect, fit, audioFile, preview = true }) {
  if (!Array.isArray(images) || !images.length) { const e = new Error('images(파일명 배열) 필요'); e.statusCode = 400; throw e }
  const imgDir = mp.imagesDir(epNum)
  const dataUris = images.map(name => {
    const safe = path.basename(String(name))
    const abs = path.join(imgDir, safe)
    if (!fs.existsSync(abs)) { const e = new Error(`이미지 없음: ${safe}`); e.statusCode = 404; throw e }
    const ext = path.extname(safe).toLowerCase()
    const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
    return `data:${mime};base64,${fs.readFileSync(abs).toString('base64')}`
  })
  const { w: CW, h: CH } = episodeCutDims(epNum)
  const dur = parseFloat(duration) || 3
  const html = buildImageSequenceHtml({ images: dataUris, w: CW, h: CH, durationSec: dur, effect: effect || 'auto', fit: fit === 'contain' ? 'contain' : 'cover' })

  const padded = String(cutNo).padStart(2, '0')
  const outputPath = preview
    ? path.join(mp.videoDir(epNum), '_manual_work', `cut_${padded}_preview.mp4`)
    : undefined
  const result = await runGraphicCapture({
    html, cutNo, epNum, duration: dur, motion: 'self',
    outputPath, skipMotionRecord: !!preview, method: 'imgseq',
  })

  // 대본에 음성 나레이션이 있는 컷은 최종본이 TTS 음성(G3)을 직접 믹스한다 — 컷 영상에 또 합치면
  // 두 번 들린다. 그런 컷은 여기서 합치지 않는다(정식 절차: 나레이션 칸 → TTS 탭 → 최종본).
  let audioApplied = false
  let audioSkipped = null
  if (audioFile) {
    try {
      const { hasVoiceNarration } = await import('./lib/reelFinalize.js')
      const { ep } = findEpisodeByNumOrThrow(epNum)
      const cut = (ep.cuts || []).find(c => Number(c.no) === Number(cutNo))
      if (cut && hasVoiceNarration(cut)) audioSkipped = '대본에 나레이션이 있어 최종본에서 TTS 음성으로 들어갑니다'
    } catch { /* 컷을 못 찾으면 요청대로 합친다 */ }
  }
  if (audioFile && !audioSkipped) {
    const audioAbs = path.join(mp.audioDir(epNum), path.basename(String(audioFile)))
    if (!fs.existsSync(audioAbs)) { const e = new Error(`오디오 없음: ${audioFile}`); e.statusCode = 404; throw e }
    await muxAudioIntoVideo(result.videoPath, audioAbs)
    audioApplied = true
  }
  return { preview: !!preview, audioApplied, audioSkipped, ...result, previewUrl: mp.toMediaUrl(result.videoPath) }
}

app.post('/api/image-sequence-cut', async (req, res) => {
  const { epNum, cutNo } = req.body || {}
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo, images(배열, 파일명) 필요' })
  try {
    res.json({ success: true, ...(await makeImageSequenceCut(req.body)) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// POST /api/make-graphic-cut — GRAPHIC/CAPCUT 컷을 makeGraphicCutForMcp()로 제작.
// htmlFile 지정 시 그 목업에서 해당 컷만 isolate, 생략 시 서버 자동 템플릿
// (fillTemplateForMcp — 자막/캡션 섹션 추출 등 클라이언트 fillTemplate보다 강력).
// /api/mcp/make-graphic-cut(Bearer 인증, 원격 브리지)과 로직 공유하는 무인증 로컬용 —
// /api/making-assemble ↔ /api/mcp/assemble-making-film과 같은 이원 구성.
app.post('/api/make-graphic-cut', async (req, res) => {
  const { epNum, cutNo, htmlFile, motion } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const result = await makeGraphicCutForMcp({ epNum, cutNo, htmlFile, motion })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, ...(err.extra || {}) })
  }
})

// ── 그래픽 카드 생성기 (MakingTab GraphicCardGenerator) ──────────────────
// 템플릿 카테고리×스타일로 HTML을 만들어 01_script/(scriptDir)에 저장 —
// 그래야 htmlFile로 넘기면 위 /api/make-graphic-cut·readEpisodeHtmlFile이
// 그대로 찾아 읽는다(list-episode-html과 같은 폴더 규칙).
app.get('/api/graphic-templates', (req, res) => {
  res.json(getTemplateList())
})

app.post('/api/generate-graphic-html', async (req, res) => {
  try {
    const { epNum, cutNo, type, style, fields, duration, autoGenerate, gtpl, retryNote } = req.body || {}
    if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })

    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    const dir = scriptDir(episodeCode)
    fs.mkdirSync(dir, { recursive: true })
    const fileName = `cut_${String(cutNo).padStart(2, '0')}_graphic.html`
    const filePath = path.join(dir, fileName)

    let genMethod = ''
    let genBgVideoPath = ''
    let genHeavyBackground = false
    if (gtpl) {
      // 통합 경로 — 대본 GTPL: 과 동일 로직(템플릿/ai/ai-template). 저장까지 여기서.
      const cut = { ...(ep.cuts || []).find(c => c.no === Number(cutNo)), no: Number(cutNo), graphicTemplate: gtpl }
      const g = await resolveGraphicFromGtpl({ epNum, cut, retryNote })
      genMethod = g.method
      genBgVideoPath = g.bgVideoPath || ''
      genHeavyBackground = !!g.hasImageBg
    } else {
      // 레거시 템플릿 경로 — 클라 fields 가 컷 자동채움 위에 덮어씀
      const cut = (ep.cuts || []).find(c => c.no === Number(cutNo)) || {}
      const bg = getCutBackground(episodeCode, Number(cutNo))
      const cfg = effectiveTemplateConfig(type, style)
      const isVideoBg = bg?.type === 'video' && bg.localPath
      if (isVideoBg) genBgVideoPath = bg.localPath
      genHeavyBackground = !isVideoBg && bg?.type !== 'video' && !!bg?.imageUrl
      const merged = { ...fieldsFromCut(cut, type), ...(genHeavyBackground ? { backgroundImage: bg.imageUrl } : {}), ...(fields || {}) }
      const layoutWithBg = {
        ...cfg.layout,
        ...(bg?.overlayOpacity != null ? { overlayOpacity: bg.overlayOpacity } : {}),
        ...(isVideoBg ? { transparentBackground: true } : {}),
      }
      const html = generateHTML(type, style, merged, duration, cutDims(ep.episode || {}), { layout: layoutWithBg, colors: cfg.colors })
      fs.writeFileSync(filePath, html, 'utf-8')
      genMethod = `template:${type}${style ? '/' + style : ''}${isVideoBg ? ' · video-bg' : ''}`
    }

    if (autoGenerate) {
      const makeResult = await makeGraphicCutForMcp({ epNum, cutNo, htmlFile: fileName, motion: 'self', bgVideoPath: genBgVideoPath, heavyBackground: genHeavyBackground })
      return res.json({ success: true, filePath, fileName, method: genMethod, makeResult })
    }
    res.json({ success: true, filePath, fileName, method: genMethod })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message, ...(err.extra || {}) })
  }
})

// 서브라인 3-1 — 대본에 GTPL 없이 UI 에서 AI 생성만 미리 돌려보고 싶을 때(파일 저장 X, 미리보기용).
app.post('/api/graphic-ai-preview', async (req, res) => {
  try {
    const { epNum, cutNo, retryNote } = req.body || {}
    if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
    if (!ANTHROPIC_API_KEY) return res.status(503).json({ error: 'ANTHROPIC_API_KEY 미설정' })
    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const cut = (ep.cuts || []).find(c => c.no === Number(cutNo)) || { no: Number(cutNo) }
    const dims = cutDims(ep.episode || {})
    const raw = await callClaudeText(buildGraphicPrompt(cut, dims, { retryNote }), 8000)
    const v = validateGraphicHtml(raw, dims)
    res.json({ ok: v.ok, html: v.html, issues: v.issues })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

app.get('/api/graphic-recommend', (req, res) => {
  res.json(getRecommendation(req.query.md))
})

// ── 그래픽 카드 디자인 설정(크기·위치·색상) — 메이킹 탭 ⚙️ 패널 ──────────────────
// GET: 지금 효과적으로 쓰일 값(코드 기본값 + 저장된 덮어쓰기 병합)을 돌려줌(입력창 초기값용).
app.get('/api/graphic-template-settings', (req, res) => {
  const { type, style } = req.query || {}
  if (!type) return res.status(400).json({ error: 'type 필요' })
  if (!TEMPLATES[type]) return res.status(404).json({ error: `알 수 없는 템플릿: ${type}` })
  const cfg = effectiveTemplateConfig(type, style)
  res.json({ type, style: cfg.styleKey, layout: cfg.layout, colors: cfg.colors })
})

// POST: type+style 조합으로 layout/colors 덮어쓰기를 저장. 파일 기반이라 서버 재시작 없이
// 다음 생성(run-making 포함)부터 바로 반영된다.
app.post('/api/graphic-template-settings', (req, res) => {
  const { type, style, layout, colors } = req.body || {}
  if (!type) return res.status(400).json({ error: 'type 필요' })
  const tmpl = TEMPLATES[type]
  if (!tmpl) return res.status(404).json({ error: `알 수 없는 템플릿: ${type}` })
  const styleKey = style && tmpl.styles[style] ? style : Object.keys(tmpl.styles)[0]
  try {
    const all = loadGraphicSettings()
    all[type] = all[type] || {}
    all[type][styleKey] = {
      layout: { ...(all[type][styleKey]?.layout || {}), ...(layout || {}) },
      colors: { ...(all[type][styleKey]?.colors || {}), ...(colors || {}) },
    }
    saveGraphicSettings(all)
    const cfg = effectiveTemplateConfig(type, styleKey)
    res.json({ success: true, type, style: styleKey, layout: cfg.layout, colors: cfg.colors })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 저장된 덮어쓰기를 그 type+style만 기본값으로 되돌림.
app.post('/api/graphic-template-settings/reset', (req, res) => {
  const { type, style } = req.body || {}
  if (!type) return res.status(400).json({ error: 'type 필요' })
  const tmpl = TEMPLATES[type]
  if (!tmpl) return res.status(404).json({ error: `알 수 없는 템플릿: ${type}` })
  const styleKey = style && tmpl.styles[style] ? style : Object.keys(tmpl.styles)[0]
  try {
    const all = loadGraphicSettings()
    if (all[type]) delete all[type][styleKey]
    saveGraphicSettings(all)
    const cfg = effectiveTemplateConfig(type, styleKey)
    res.json({ success: true, type, style: styleKey, layout: cfg.layout, colors: cfg.colors })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 실제 영상 캡처 없이 HTML만 즉시 렌더해서 돌려준다(메이킹 탭이 iframe srcDoc으로 바로
// 보여줌) — 값 하나 바꿀 때마다 Puppeteer 캡처를 기다릴 필요 없이 즉시 미리보기.
app.post('/api/graphic-template-preview', (req, res) => {
  try {
    const { type, style, fields, duration, dims } = req.body || {}
    if (!type) return res.status(400).json({ error: 'type 필요' })
    const d = dims && dims.w && dims.h ? dims : { w: 1080, h: 1920 }
    const html = generateHTML(type, style, fields || {}, duration || 8, d, effectiveTemplateConfig(type, style))
    res.json({ success: true, html, dims: d })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── 컷별 배경 이미지 — 메이킹 탭 "🖼 배경 이미지" 패널 ─────────────────────────
// 이미지 검색 자체는 기존 GET /api/source-search?type=image(Pexels)를 그대로 재사용한다.
// 여기는 "이 컷엔 어떤 배경을 쓸지" 선택 결과만 저장/조회한다.
app.get('/api/graphic-cut-background', (req, res) => {
  const { epNum, cutNo } = req.query || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    res.json({ background: getCutBackground(episodeCode, Number(cutNo)) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

app.post('/api/graphic-cut-background', async (req, res) => {
  // type:'image' → imageUrl(원격 URL도 OK, CSS background-image로 그대로 씀, 다운로드 불필요).
  // type:'video' → videoUrl 필요. ffmpeg가 실제 파일을 읽어야 해서, 원격 URL이면 로컬로
  // 받아 downloads/making/ep{N}/background/에 저장하고 그 localPath를 쓴다(매번 네트워크
  // 의존 없이 재생성 가능하도록). 이미 /downloads/… 로 서빙되는 로컬 URL이면 그대로 재사용.
  const { epNum, cutNo, type, imageUrl, videoUrl, overlayOpacity, source, attribution } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    const all = loadGraphicBackgrounds()
    all[episodeCode] = all[episodeCode] || {}

    if (imageUrl === null || videoUrl === null) {
      delete all[episodeCode][`cut_${cutNo}`]
    } else if (type === 'video') {
      if (!videoUrl) return res.status(400).json({ error: 'videoUrl 필요' })
      let localPath
      const localMatch = String(videoUrl).match(/^https?:\/\/[^/]+\/downloads\/(.+)$/)
      if (localMatch) {
        // 이미 이 서버가 서빙 중인 로컬 파일(업로드 결과 등) — 그대로 재사용.
        localPath = path.join(mp.DOWNLOADS, decodeURIComponent(localMatch[1]))
      } else {
        const dir = path.join(mp.makingDir(epNum), 'background')
        localPath = path.join(dir, `cut_${String(cutNo).padStart(2, '0')}_bg_${Date.now()}.mp4`)
        await downloadUrlToFile(videoUrl, localPath)
      }
      all[episodeCode][`cut_${cutNo}`] = {
        type: 'video', videoUrl, localPath,
        ...(overlayOpacity != null ? { overlayOpacity } : {}),
        source: source || 'url', attribution: attribution || '',
        savedAt: new Date().toISOString(),
      }
    } else {
      all[episodeCode][`cut_${cutNo}`] = {
        type: 'image', imageUrl: imageUrl || '',
        ...(overlayOpacity != null ? { overlayOpacity } : {}),
        source: source || 'url', attribution: attribution || '',
        savedAt: new Date().toISOString(),
      }
    }
    saveGraphicBackgrounds(all)
    res.json({ success: true, background: getCutBackground(episodeCode, Number(cutNo)) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// POST /api/upload-graphic-background?epNum=&cutNo=&ext= — 로컬 파일을 배경으로 업로드.
// /api/upload-cut-image(2137행)와 같은 raw-stream 패턴. downloads/making/ep{N}/background/에
// 저장하고 express.static('/downloads')로 바로 서빙되는 URL을 돌려준다(Puppeteer가 캡처 시
// 같은 로컬 서버에서 그대로 읽는다).
app.post('/api/upload-graphic-background', (req, res) => {
  const { epNum, cutNo, ext } = req.query
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  const dir = path.join(mp.makingDir(epNum), 'background')
  fs.mkdirSync(dir, { recursive: true })
  const safeExt = (String(ext || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').replace('jpeg', 'jpg')) || 'jpg'
  const destPath = path.join(dir, `cut_${String(cutNo).padStart(2, '0')}_bg_${Date.now()}.${safeExt}`)
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('error', () => res.status(400).json({ error: '업로드 스트림 오류' }))
  req.on('end', () => {
    const buf = Buffer.concat(chunks)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })
    try {
      fs.writeFileSync(destPath, buf)
      res.json({ success: true, url: `http://localhost:3001${mp.toMediaUrl(destPath)}` })
    } catch (e) {
      res.status(500).json({ error: e.message })
    }
  })
})

// POST /api/generate-graphic-background-ai — 배경 꾸미기 "🤖 AI 생성" 탭.
// 검색/업로드/URL과 달리 실제 비용이 발생하는 호출(Nano Banana — 무료 티어 없음, 과금됨)이라
// 사람이 프롬프트를 직접 쓰고 버튼을 눌러야만 실행된다(자동 트리거 없음). 인물(서여리 등)
// 합성은 범위 밖 — 스튜디오 탭의 기존 G2(캐릭터 참조 포함) 파이프라인이 그 용도이고, 여긴
// 배경/풍경 생성 전용의 가벼운 경로다.
app.post('/api/generate-graphic-background-ai', async (req, res) => {
  const { epNum, cutNo, prompt, model } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  if (!String(prompt || '').trim()) return res.status(400).json({ error: 'prompt 필요' })
  try {
    const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    const apiKey = secrets.apiKeys?.gemini
    if (!apiKey) return res.status(400).json({ error: 'Gemini API 키가 studio-secrets.json에 없습니다(스튜디오 앱 상단 GEMINI 칸에 입력 후 확인)' })

    const { ep } = findEpisodeByNumOrThrow(epNum)
    const dims = cutDims(ep.episode || {})
    const aspectRatio = dims.w === dims.h ? '1:1' : (dims.h > dims.w ? '9:16' : '16:9')
    const modelKey = ['flash', 'nb2', 'pro'].includes(model) ? model : NANO_BANANA_DEFAULT

    const fullPrompt = `${prompt.trim()}, photorealistic 8K cinematic, vertical ${dims.w}x${dims.h}, no text, no logos, no watermark, no people unless explicitly described above`
    const { buffer } = await generateNanoBananaImage(apiKey, fullPrompt, [], aspectRatio, modelKey)

    const dir = path.join(mp.makingDir(epNum), 'background')
    fs.mkdirSync(dir, { recursive: true })
    const destPath = path.join(dir, `cut_${String(cutNo).padStart(2, '0')}_ai_${Date.now()}.jpg`)
    fs.writeFileSync(destPath, buffer)
    res.json({ success: true, url: `http://localhost:3001${mp.toMediaUrl(destPath)}`, model: NANO_BANANA_MODELS[modelKey] || modelKey, prompt: fullPrompt })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── POST /api/save-audio — WAV blob → MP3 변환 후 저장 ──
app.post('/api/save-audio', async (req, res) => {
  const ep    = req.query.ep
  const cutNo = req.query.cutNo
  if (!ep || !cutNo) return res.status(400).json({ error: 'ep, cutNo 필요' })

  const audioDir = mp.audioDir(ep)
  fs.mkdirSync(audioDir, { recursive: true })

  // 2026-11-18 수정(성준님 제보 — 컷2 TTS 나레이션 합치기 후 영상탭에서 안 들림): 이 엔드포인트는
  // 항상 cut_NN.mp3로만 저장했는데, reelFinalize.js(실제 최종 믹싱)는 그 컷에 대사(dialogue)가
  // 있으면 나레이션을 cut_NN_nr.mp3에서만 찾는다(server/lib/reelFinalize.js d.nrFileExpected,
  // studio-run-g3의 자동생성 경로는 이미 이 규칙을 지킴 — TTS탭의 수동 "합치기" 경로만 안 지키고
  // 있었음). 클라이언트(TTSTab.jsx)가 "합친 게 나레이션뿐이고 이 컷에 대사도 있는지"를 이미
  // 알고 있으니 그대로 넘겨받아 같은 규칙을 적용한다 — 안 보내면(구버전 클라 호환) 예전처럼 .mp3.
  const useNrSuffix = req.query.nr === '1'
  const wavPath = path.join(audioDir, `cut_${String(cutNo).padStart(2,'0')}_tmp.wav`)
  const mp3Path = path.join(audioDir, `cut_${String(cutNo).padStart(2,'0')}${useNrSuffix ? '_nr' : ''}.mp3`)

  const chunks = []
  req.on('data', chunk => chunks.push(chunk))
  req.on('end', () => {
    fs.writeFileSync(wavPath, Buffer.concat(chunks))

    const ffmpeg = 'ffmpeg'
    const proc = spawn(ffmpeg, [
      '-y', '-i', wavPath,
      '-codec:a', 'libmp3lame', '-qscale:a', '2',
      mp3Path
    ])

    proc.on('close', code => {
      fs.unlinkSync(wavPath)
      if (code === 0) {
        res.json({ ok: true, path: mp3Path })
      } else {
        res.status(500).json({ error: 'FFmpeg 변환 실패' })
      }
    })

    proc.on('error', err => {
      res.status(500).json({ error: 'FFmpeg 실행 오류: ' + err.message })
    })
  })
})

// ── POST /api/save-voice-insert — 사용자 업로드 음성 파일 원본 그대로 저장 ──
app.post('/api/save-voice-insert', (req, res) => {
  const ep      = req.query.ep
  const cutNo   = req.query.cutNo
  const idx     = req.query.idx
  const ext     = (req.query.ext || 'mp3').replace(/[^a-z0-9]/gi, '') || 'mp3'
  if (!ep || cutNo == null || idx == null) return res.status(400).json({ error: 'ep, cutNo, idx 필요' })

  const dir = mp.voiceInsertDir(ep)
  fs.mkdirSync(dir, { recursive: true })
  const fileName = `cut_${String(cutNo).padStart(2,'0')}_${idx}.${ext}`
  const filePath = path.join(dir, fileName)

  const chunks = []
  req.on('data', chunk => chunks.push(chunk))
  req.on('end', () => {
    try {
      fs.writeFileSync(filePath, Buffer.concat(chunks))
      res.json({ ok: true, url: `${mp.toMediaUrl(mp.voiceInsertDir(ep))}/${fileName}` })
    } catch (err) {
      res.status(500).json({ error: err.message })
    }
  })
})

// ── POST /api/save-tts-track — TTS 트랙 미리듣기 "확정" 저장 (2026-09-12) ──
// TTSTab의 개별 트랙 미리듣기는 blob:URL(브라우저 메모리 전용, 새로고침하면 사라짐)이라
// 마음에 든 순간 이 파일로 영구 저장해두지 않으면 그 느낌이 유실됨(사용자 요청).
// ElevenLabs/무료TTS 응답이 이미 mp3 바이트라 변환 없이 그대로 받아 쓴다.
// { ep, cutNo, trackId } 쿼리 + 바디는 raw 오디오 바이트.
app.post('/api/save-tts-track', (req, res) => {
  const ep      = req.query.ep
  const cutNo   = req.query.cutNo
  const trackId = req.query.trackId
  if (!ep || cutNo == null || !trackId) return res.status(400).json({ error: 'ep, cutNo, trackId 필요' })
  const safeTrackId = String(trackId).replace(/[^a-zA-Z0-9_-]/g, '')

  const dir = path.join(mp.audioDir(ep), 'tts-previews')
  fs.mkdirSync(dir, { recursive: true })
  const fileName = `cut_${String(cutNo).padStart(2, '0')}_${safeTrackId}.mp3`
  const filePath = path.join(dir, fileName)

  const chunks = []
  req.on('data', chunk => chunks.push(chunk))
  req.on('end', () => {
    try {
      fs.writeFileSync(filePath, Buffer.concat(chunks))
      res.json({ ok: true, url: `http://localhost:3001${mp.toMediaUrl(dir)}/${fileName}?t=${Date.now()}` })
    } catch (err) {
      res.status(500).json({ error: err.message })
    }
  })
})

// ── POST /api/run-ffmpeg — 영상+음성 FFmpeg 합성 (SSE) ──
// subtitle(선택, 2026-11-03 추가): { segments:[{text,start,end}], font, fontSize, color,
// bgStyle, boxColor, position } — 영상 탭 "자막 디자인 설정" 그대로. 있으면 drawtext로
// 실제 cut_NN_final.mp4에 굽는다(SF/LF 전용, 릴스는 안 씀 — 클라이언트가 isReel일 때
// 이 필드를 아예 안 보냄).
app.post('/api/run-ffmpeg', async (req, res) => {
  const { ep, cutNo, duration, sfxFile: sfxFileIn, sfxName, sfxStart, audioStart, audioEnd, bgVolume, narrationVolume, sfxVolume, subtitle } = req.body
  if (!ep || cutNo == null) return res.status(400).json({ error: 'ep, cutNo 필요' })
  // 대본 탭에서 고른 효과음은 이름만 있다(sfxName) → 라이브러리에서 찾아 절대경로로(9/29)
  const sfxRel = !sfxFileIn && sfxName ? mp.findSfxByName(sfxName) : null
  const sfxFile = sfxFileIn || (sfxRel ? mp.sfxFile(sfxRel) : undefined)
  const dur = parseFloat(duration) || 8

  const padded   = String(cutNo).padStart(2, '0')
  const videoDir = mp.videoDir(ep)
  const audioDir = mp.audioDir(ep)
  const outDir   = mp.outputDir(ep)
  fs.mkdirSync(outDir, { recursive: true })

  // 2026-11-18 수정(성준님 제보 — 메이킹 탭에서 말풍선/손글씨 효과(cut_NN_overlay.mp4)를
  // 얹은 컷이 이 미리듣기에선 그 효과가 안 보임): 항상 cut_NN.mp4(원본)만 읽고 있어서,
  // reelFinalize.js(진짜 최종 조립)가 쓰는 mp.pickCutSource(최신 _overlay/_subtitle 파생본
  // 우선)와 서로 다른 영상을 보고 있었다. 같은 기준으로 통일 — 덮어씀/충돌이 아니라, 이
  // 미리듣기 하나만 효과를 "못 보고" 있던 것뿐이었다(cut_NN_overlay.mp4 자체는 안전함).
  const videoFile = mp.pickCutSource(videoDir, cutNo).path || path.join(videoDir, `cut_${padded}.mp4`)
  // 대사(DL) 있는 컷은 영상(Flow/Veo) 자체 음성을 이미 쓴다 — TTSTab 미리듣기 "합치기"가
  // 대사 트랙까지 같이 cut_NN.mp3 로 저장해버린 경우, 그걸 "나레이션"으로 여기서 또 얹으면
  // 영상에 이미 있는 대사 위에 TTS 대사가 겹쳐 들려 대사가 꼬인다(2026-09-29, IG_R06 컷1 실측
  // — reelFinalize.js 가 최종 합성에서 이미 쓰던 것과 동일한 규칙: 대사 있는 컷은
  // cut_NN_nr.mp3 만 나레이션으로 인정, cut_NN.mp3 는 옛 대사 TTS일 수 있어 무시).
  // 2026-11-07 수정(성준님 제보 — SF_E01 컷5~8 실측: "영상 생성시 음성 생성"과 TTS 탭 대사
  // 입력 두 목소리가 겹쳐서 번인됨): 이 가드가 `/^IG_R/` 코드일 때만 걸려있어서 SF/LF
  // 대사 컷(cut.dialogue 있는 컷)엔 전혀 적용이 안 됐다 — 릴스만의 특수 사정이 아니라
  // "대사 있는 컷은 영상 자체 음성을 쓴다"는 규칙 자체가 콘텐츠 유형과 무관하므로 전체로 확장.
  let hasDialogue = false
  try {
    const { ep: epEntry } = findEpisodeByNumOrThrow(ep)
    const cut = (epEntry.cuts || []).find(c => Number(c.no) === Number(cutNo))
    hasDialogue = !!String(cut?.dialogue || '').trim()
  } catch { /* 조회 실패해도 기존 동작(대사 없음 취급) 유지 */ }
  const nrFile    = path.join(audioDir, `cut_${padded}_nr.mp3`)
  const plainFile = path.join(audioDir, `cut_${padded}.mp3`)
  // 대사 있는 컷은 nr.mp3 만 인정 — 없으면 plainFile(옛 대사 TTS 의심)로 폴백하지 않고
  // 그대로 nrFile(미존재) 경로를 넘겨 아래 existsSync 체크가 자연히 실패하게 둔다.
  const audioFile = hasDialogue ? nrFile : plainFile
  const outFile   = path.join(outDir,   `cut_${padded}_final.mp4`)

  if (!fs.existsSync(videoFile)) return res.status(404).json({ error: `영상 파일 없음: ${videoFile}` })
  // sfxFile이 없을 땐 기존 그대로 나레이션 필수(하위호환). sfxFile이 있으면
  // 나레이션 파일이 없어도(효과음만 있는 컷일 수 있으므로) 막지 않는다.
  const hasVoice = fs.existsSync(audioFile)
  // 자막만 굽고 나레이션·효과음은 없는 컷(예: 대사 없는 장면 설명 자막)도 막지 않는다
  // (2026-11-03 — 전엔 나레이션/효과음 중 하나가 꼭 있어야만 이 엔드포인트가 동작했음).
  const hasSubtitle = !!(subtitle?.segments?.length)
  if (!sfxFile && !hasVoice && !hasSubtitle) return res.status(404).json({ error: `음성 파일 없음: ${audioFile}` })

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection', 'keep-alive')
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`)

  send({ type: 'progress', message: 'FFmpeg 합성 시작…' })

  // 자막 번인 — 세그먼트별 텍스트를 임시 .txt로 써서 drawtext textfile=로 참조(인라인
  // text= 이스케이프 지옥을 피함). ffmpeg 종료 후(성공/실패 무관) 정리.
  let subtitleTempFiles = []
  let subtitleFilter = ''
  const subtitleWorkDir = path.join(os.tmpdir(), `subtitle_burn_${ep}_${padded}_${Date.now()}`)
  if (hasSubtitle) {
    // 컷마다 원본 Veo 클립 해상도가 다를 수 있어(실측: SF_E01 컷5~8은 720x1280, 컷2/4는
    // 1080x1920) fontSize를 실제 세로폭 기준으로 보정 — 2026-11-07, 아래 buildSubtitleDrawtextFilter 참고.
    const videoSize = await ffprobeVideoSize(videoFile)
    const built = buildSubtitleDrawtextFilter(subtitle.segments, subtitle, subtitleWorkDir, videoSize?.[1], videoSize?.[0])
    subtitleFilter = built.filter
    subtitleTempFiles = built.tempFiles
  }
  const cleanupSubtitleTemp = () => {
    if (!subtitleTempFiles.length) return
    try { fs.rmSync(subtitleWorkDir, { recursive: true, force: true }) } catch { /* noop */ }
  }

  const bgHasAudio = await hasAudioStream(videoFile)
  // 2026-11-07 수정(성준님 제보 — SF_E01 "최종 OUTPUT" 영상에 자막이 2중으로 보임, 업로드
  // 직전 발견): cut_NN_final.mp4(이 outFile)는 이름 그대로 "최종" 파일이라, 성공 직후
  // 클라이언트가 자동으로 05_video/cut_NN.mp4(원본 자리)에 그대로 덮어쓴다(2026-10-09
  // 의도적 설계 — "나레이션이 최종 업로드에 반영 안 됨" 문제를 고치려고 만든 것, 그
  // 자체는 맞는 설계). 문제는 2026-11-03에 자막 번인을 "같은 파일"에 같이 구워 넣기
  // 시작하면서, 이 05_video/cut_NN.mp4를 원본으로 읽는 **다른 독립 파이프라인**
  // (reelFinalize.js — 릴스뿐 아니라 SF_E01 같은 비릴스 "최종본 생성"에도 쓰임, 자기
  // 나름의 손글씨 오버레이 자막을 또 굽는다)이 이미 자막 박힌 영상 위에 자기 자막을
  // 또 구워서 2중으로 보였다. CheckupTab도 같은 이유로 겹쳐 보였었다(바로 전에 고침).
  // 근본 수정: outFile(= 05_video로 복사될 "진짜 최종" 파일)은 항상 자막 없이(오디오만
  // 합쳐서) 만들고, 자막은 그 위에 "미리보기 전용" 두 번째 파일(previewFile)에만 입혀서
  // 05_video/reelFinalize 등 다른 파이프라인에는 전혀 섞이지 않게 분리한다.
  const args = buildAudioMergeArgs({
    videoFile, outFile, dur,
    audioFile: hasVoice ? audioFile : null, audioStart, audioEnd,
    sfxFile: sfxFile || null, sfxStart,
    resolvePath: (p) => path.isAbsolute(p) ? p : path.join(mp.DOWNLOADS, p),
    bgHasAudio, bgVolume, narrationVolume, sfxVolume,
    // subtitleFilter는 여기 안 넘김 — outFile(05_video로 흘러가는 "진짜" 파일)엔 자막을
    // 절대 안 구움. 자막 미리보기는 아래에서 outFile 위에 따로 한 번 더 입힌다.
  })

  const previewFile = hasSubtitle ? path.join(outDir, `cut_${padded}_preview.mp4`) : null

  const runFfmpeg = (ffmpegArgs) => new Promise((resolve) => {
    const proc = spawn('ffmpeg', ffmpegArgs, { windowsHide: true })
    let errBuf = ''
    proc.stderr.on('data', chunk => { errBuf += chunk.toString() })
    proc.on('close', code => resolve({ code, errBuf }))
    proc.on('error', err => resolve({ code: 1, errBuf: err.message }))
  })

  const { code, errBuf } = await runFfmpeg(args)
  if (code !== 0) {
    cleanupSubtitleTemp()
    send({ type: 'complete', success: false, message: 'FFmpeg 실패', detail: errBuf.slice(-300) })
    console.error('[run-ffmpeg] 실패:', errBuf.slice(-300))
    return res.end()
  }

  let previewOk = true
  if (hasSubtitle) {
    // outFile(방금 만든, 자막 없는 오디오 합성본) 위에 자막만 한 번 더 입혀 미리보기 전용
    // 파일로 — 비디오만 재인코딩, 오디오는 그대로 복사(이미 최종 믹스 끝났으므로).
    const previewArgs = [
      '-i', outFile,
      '-filter_complex', `[0:v]${subtitleFilter}[vout]`,
      '-map', '[vout]', '-map', '0:a?',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'copy', previewFile, '-y',
    ]
    const r2 = await runFfmpeg(previewArgs)
    previewOk = r2.code === 0
    if (!previewOk) console.error('[run-ffmpeg] 자막 미리보기 실패:', r2.errBuf.slice(-300))
  }

  cleanupSubtitleTemp()
  const url = `${mp.toMediaUrl(mp.outputDir(ep))}/cut_${padded}_final.mp4`
  const previewUrl = (hasSubtitle && previewOk)
    ? `${mp.toMediaUrl(mp.outputDir(ep))}/cut_${padded}_preview.mp4` : null
  // outputPath(절대경로)도 같이 내려줌 — 클라이언트가 이 클립의 stagedPath를 못 채워서
  // 파일이 멀쩡히 만들어졌는데도 "⚠ 서버 미반영" 경고가 뜨던 문제(2026-09-18, 사용자
  // 실측: 컷20 성공 뒤에도 경고 표시)의 원인.
  send({ type: 'complete', success: true, url, outputPath: outFile, previewUrl, message: '합성 완료!' })
  console.log(`[run-ffmpeg] 완료: ${outFile}${previewUrl ? ' (+ 자막 미리보기 ' + previewFile + ')' : ''}`)
  res.end()
})

// ── ffprobe 길이 측정 헬퍼 ──────────────────────────────────────────
const FFPROBE = 'ffprobe'
function getMediaDuration(filePath) {
  return new Promise((resolve) => {
    const proc = spawn(FFPROBE, [
      '-v', 'error', '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1', filePath,
    ])
    let out = ''
    proc.stdout.on('data', d => { out += d.toString() })
    proc.on('close', () => resolve(parseFloat(out.trim()) || 0))
    proc.on('error', () => resolve(0))
  })
}

// 컷마다 오디오 트랙 유무가 다를 수 있어(GRAPHIC/CAPCUT 캡처는 무음) concat 전에
// 확인이 필요하다 — assembleMakingFilm()에서 사용.
function hasAudioStream(filePath) {
  return new Promise((resolve) => {
    const proc = spawn(FFPROBE, [
      '-v', 'error', '-select_streams', 'a',
      '-show_entries', 'stream=index',
      '-of', 'csv=p=0', filePath,
    ])
    let out = ''
    proc.stdout.on('data', d => { out += d.toString() })
    proc.on('close', () => resolve(out.trim().length > 0))
    proc.on('error', () => resolve(false))
  })
}

function toSRTTimecode(sec) {
  const h  = Math.floor(sec / 3600)
  const m  = Math.floor((sec % 3600) / 60)
  const s  = Math.floor(sec % 60)
  const ms = Math.round((sec % 1) * 1000)
  return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')},${String(ms).padStart(3,'0')}`
}

// ── POST /api/generate-srt — audio/ep{N}/*.mp3 → ep{N}.srt 생성 ──────
app.post('/api/generate-srt', async (req, res) => {
  const { epNum } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })

  const audioDir = mp.audioDir(epNum)
  const metaPath = mp.editMetaPath()
  const srtPath  = path.join(audioDir, `ep${epNum}.srt`)

  try {
    if (!fs.existsSync(audioDir)) return res.status(404).json({ error: `audioDir 없음: ${audioDir}` })

    const mp3Files = fs.readdirSync(audioDir)
      .filter(f => /^cut_\d+\.mp3$/.test(f))
      .sort()
    if (!mp3Files.length) return res.status(404).json({ error: `cut_NN.mp3 파일 없음` })

    // 자막 텍스트는 studio-state.json의 현재 컷(진실)에서 정제해서 쓴다.
    // editMeta 는 다른 에피소드/이전 버전 내용으로 stale 해질 수 있어(2026-09-08 실측: 편집메타
    // CUT1 에 이전 IG_R98 훅이 남아 SRT 1번이 엉뚱하게 나옴) 폴백으로만 사용.
    // 2026-11-03, 성준님 요청("SRT도 CP 우선으로 맞춰줘") — 영상 탭 미리보기/자막 번인
    // (effectiveCaptionValue, VideoTab.jsx)과 똑같이 CP(cut.subtitle)를 1순위로 본다(CP가
    // "없음"이거나 비어있을 때만 대사/나레이션 폴백). 전엔 SRT가 CP를 아예 안 봐서, CP를
    // 따로 짧게 다듬어 쓴 컷은 SRT와 영상 탭 미리보기·번인 자막이 서로 다른 문구로 나왔음.
    // CP가 "대사1 / 대사2"처럼 "/"로 여러 구간을 담고 있으면 splitCaptionString으로 쪼개
    // SRT 항목도 그만큼 나눈다(한 줄에 슬래시가 그대로 보이는 것 방지, 구간 타이밍은
    // cut.captionSegTiming 수동값이 있으면 그걸, 없으면 글자수 비례).
    let stateCuts = {}
    try {
      const st = loadStudioState()
      const ep = Object.values(st.episodes || {}).find(e => String(e.episode?.number) === String(epNum))
      for (const c of (ep?.cuts || [])) {
        stateCuts[String(c.no).padStart(2, '0')] = c
      }
    } catch { /* studio-state 못 읽으면 editMeta 폴백 */ }

    const editMeta = fs.existsSync(metaPath)
      ? JSON.parse(fs.readFileSync(metaPath, 'utf-8'))
      : []
    const metaMap = {}
    for (const m of (Array.isArray(editMeta) ? editMeta : [])) {
      metaMap[String(m.cutNo).padStart(2, '0')] = m
    }

    let cursor = 0
    let srtIdx = 1
    const lines = []

    for (const file of mp3Files) {
      const match = file.match(/^cut_(\d+)\.mp3$/)
      if (!match) continue
      const padded = String(parseInt(match[1], 10)).padStart(2, '0')
      const filePath = path.join(audioDir, file)
      const dur = await getMediaDuration(filePath) || 8

      const c = stateCuts[padded]
      const m = metaMap[padded]
      let segs
      if (c && !isCpEmpty(c.subtitle)) {
        segs = splitCaptionString(c.subtitle, dur, c.captionSegTiming)
      } else {
        const raw = c ? (c.dialogue?.trim() || c.narration?.trim() || '')
          : (m?.narration?.trim() || m?.dialogue?.trim() || '')
        const text = raw ? dialogueToSubtitle(raw) : ''
        segs = text ? [{ start: 0, end: dur, text }] : []
      }

      for (const seg of segs) {
        const text = String(seg.text || '').replace(/\n/g, ' ').trim()
        if (!text) continue
        lines.push(`${srtIdx}`)
        lines.push(`${toSRTTimecode(cursor + seg.start)} --> ${toSRTTimecode(cursor + seg.end)}`)
        lines.push(text)
        lines.push('')
        srtIdx++
      }
      cursor += dur
    }

    fs.writeFileSync(srtPath, lines.join('\n'), 'utf-8')

    const mm = String(Math.floor(cursor / 60)).padStart(2, '0')
    const ss = String(Math.floor(cursor % 60)).padStart(2, '0')
    res.json({ success: true, srtPath, cutCount: mp3Files.length, totalDuration: `${mm}:${ss}` })
  } catch (err) {
    console.error('[generate-srt]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/concat-video — cut_NN_final.mp4 순서대로 concat ─────────
app.post('/api/concat-video', async (req, res) => {
  const { epNum } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })

  const videoDir  = mp.videoDir(epNum)
  const outputDir = mp.outputDir(epNum)
  const concatTxt = path.join(videoDir, 'concat_list.txt')
  const outFile   = path.join(outputDir, `ep${epNum}_raw.mp4`)

  try {
    if (!fs.existsSync(videoDir)) return res.status(404).json({ error: `videoDir 없음: ${videoDir}` })
    fs.mkdirSync(outputDir, { recursive: true })

    // cut_NN_final.mp4 우선, 없으면 cut_NN.mp4
    const allFiles = fs.readdirSync(videoDir)
    const cutNums = new Set()
    for (const f of allFiles) {
      const m = f.match(/^cut_(\d+)(?:_final)?\.mp4$/)
      if (m) cutNums.add(parseInt(m[1], 10))
    }
    // 다른 컷의 PIP 배경 소스로만 쓰이는 컷(예: CUT4가 CUT3 세그3의 PIP 배경)은 최종
    // 타임라인에 독립된 컷으로 또 나오면 같은 내용이 두 번 보인다 — 최종 조립에서 제외.
    // 파일은 그대로 둠(PIP 합성이 계속 그 파일을 배경으로 읽어야 함), 이어붙이기에서만 스킵.
    try {
      const st = loadStudioState()
      const pipTargets = new Set()
      for (const c of st.cuts || []) {
        for (const spec of Object.values(c.pipSegments || {})) {
          if (spec?.target != null) pipTargets.add(Number(spec.target))
        }
      }
      for (const n of pipTargets) cutNums.delete(n)
    } catch { /* studio-state 못 읽으면 필터 없이 기존 동작 */ }
    const sortedNums = [...cutNums].sort((a, b) => a - b)
    if (!sortedNums.length) return res.status(404).json({ error: `cut_NN.mp4 파일 없음` })

    const selectedFiles = sortedNums.map(n => {
      const p = String(n).padStart(2, '0')
      const fin = path.join(videoDir, `cut_${p}_final.mp4`)
      const base = path.join(videoDir, `cut_${p}.mp4`)
      return fs.existsSync(fin) ? fin : base
    })

    const listContent = selectedFiles.map(f => `file '${f.replace(/\\/g, '/')}'`).join('\n')
    fs.writeFileSync(concatTxt, listContent, 'utf-8')

    const ffmpeg = 'ffmpeg'
    const code = await new Promise((resolve) => {
      let errBuf = ''
      const proc = spawn(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', concatTxt, '-c', 'copy', outFile])
      proc.stderr.on('data', d => { errBuf += d.toString() })
      proc.on('close', c => { console.error('[concat-video]', errBuf.slice(-200)); resolve(c) })
      proc.on('error', () => resolve(1))
    })

    try { fs.unlinkSync(concatTxt) } catch {}

    if (code !== 0) return res.status(500).json({ error: 'FFmpeg concat 실패' })

    const totalSec = await getMediaDuration(outFile)
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0')
    const ss = String(Math.floor(totalSec % 60)).padStart(2, '0')

    res.json({ success: true, outputPath: outFile, cutCount: sortedNums.length, totalDuration: `${mm}:${ss}` })
  } catch (err) {
    console.error('[concat-video]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/restart-capcut — CapCut 종료 후 재실행 ─────────────────
// CapCut.exe 설치 경로 탐색 — /api/restart-capcut, /api/launch-capcut(MCP launch_capcut)이
// 공유. 흔한 설치 위치를 순서대로 찾고, capcut_exe_path.txt에 사용자가 저장해둔
// 커스텀 경로가 있으면 그것도 후보에 포함한다.
function findCapCutExe() {
  const exePathTxt = mp.capcutExePath()
  const candidates = [
    'C:\\Program Files\\CapCut\\CapCut.exe',
    path.join('C:\\Users', process.env.USERNAME || '', 'AppData', 'Local', 'CapCut', 'Apps', 'CapCut.exe'),
    path.join('C:\\Users', process.env.USERNAME || '', 'AppData', 'Local', 'CapCut', 'CapCut.exe'),
  ]
  if (fs.existsSync(exePathTxt)) candidates.push(fs.readFileSync(exePathTxt, 'utf-8').trim())
  return candidates.find(p => fs.existsSync(p)) || null
}

app.post('/api/restart-capcut', (req, res) => {
  if (process.platform !== 'win32') {
    return res.status(400).json({ error: 'Windows 전용 기능입니다' })
  }

  spawn('taskkill', ['/F', '/IM', 'CapCut.exe', '/T'], { shell: true })
    .on('error', () => {})

  setTimeout(() => {
    const capCutExe = findCapCutExe()
    if (!capCutExe) {
      return res.json({ success: false, message: 'CapCut.exe 경로를 찾을 수 없습니다. capcut_exe_path.txt에 경로를 저장하세요.' })
    }

    const proc = spawn(capCutExe, [], { detached: true, stdio: 'ignore' })
    proc.unref()
    res.json({ success: true, message: 'CapCut 재시작 완료. 프로젝트 로딩 대기 중...' })
  }, 1000)
})

// CapCut 데스크톱 앱을 실행만 한다(재시작 아님, 기존 프로세스를 안 죽임). 이미 떠
// 있으면 중복 실행하지 않고 그대로 성공 처리한다. /api/launch-capcut(브라우저)과
// MCP 도구 launch_capcut(mcpRouter POST /launch-capcut)이 공유.
function launchCapCut() {
  if (process.platform !== 'win32') {
    return { success: false, message: 'Windows 전용 기능입니다' }
  }
  if (getCapCutWindow().running) {
    return { success: true, message: 'CapCut이 이미 실행 중입니다.' }
  }
  const capCutExe = findCapCutExe()
  if (!capCutExe) {
    return { success: false, message: 'CapCut.exe 경로를 찾을 수 없습니다. capcut_exe_path.txt에 경로를 저장하세요.' }
  }
  const proc = spawn(capCutExe, [], { detached: true, stdio: 'ignore' })
  proc.unref()
  return { success: true, message: 'CapCut 실행 요청 완료.' }
}

app.post('/api/launch-capcut', (req, res) => {
  try {
    res.json(launchCapCut())
  } catch (err) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// ── POST /api/run-script — scripts/{name}.js 실행 ─────────────────────
app.post('/api/run-script', (req, res) => {
  const { script, args = [] } = req.body
  if (!script) return res.status(400).json({ error: 'script 필요' })

  const scriptPath = path.join(CODE_ROOT, 'scripts', `${script}.js`)
  if (!fs.existsSync(scriptPath)) {
    return res.status(404).json({ error: `스크립트 없음: ${scriptPath}` })
  }

  let stdout = ''
  let stderr = ''
  const proc = spawn(process.execPath, [scriptPath, ...args], { cwd: CODE_ROOT, env: process.env })
  proc.stdout.on('data', d => { stdout += d.toString() })
  proc.stderr.on('data', d => { stderr += d.toString() })
  proc.on('close', code => {
    if (code === 0) {
      res.json({ success: true, output: stdout.trim() })
    } else {
      res.status(500).json({ success: false, error: stderr.trim() || stdout.trim() })
    }
  })
  proc.on('error', err => {
    res.status(500).json({ success: false, error: err.message })
  })
})

// ── POST /api/read-file — 텍스트 파일 읽기 ─────────────────────────
app.post('/api/read-file', (req, res) => {
  const { path: filePath } = req.body
  if (!filePath) return res.status(400).json({ success: false, error: 'path 필요' })
  try {
    const content = fs.readFileSync(filePath, 'utf8')
    res.json({ success: true, content })
  } catch (err) {
    res.json({ success: false, error: err.message })
  }
})

// ── POST /api/read-file-binary — 바이너리 파일 읽기 ────────────────
app.post('/api/read-file-binary', (req, res) => {
  const { path: filePath } = req.body
  if (!filePath) return res.status(400).json({ success: false, error: 'path 필요' })
  const mimeMap = { '.mp4': 'video/mp4', '.srt': 'text/plain', '.mp3': 'audio/mpeg', '.jpg': 'image/jpeg', '.png': 'image/png' }
  try {
    const buffer = fs.readFileSync(filePath)
    const ext = path.extname(filePath).toLowerCase()
    const mimeType = mimeMap[ext] || 'application/octet-stream'
    res.setHeader('Content-Type', mimeType)
    res.send(buffer)
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})


// ── POST /api/write-file — 텍스트 파일 쓰기(덮어쓰기) ──────────────
// downloads/ 바깥 경로나 .txt/.md 외 확장자는 거부 — 임의 경로 쓰기(원격 코드 실행급 위험) 방지.
app.post('/api/write-file', (req, res) => {
  const { path: filePath, content } = req.body
  if (!filePath) return res.status(400).json({ success: false, error: 'path 필요' })
  const abs = path.resolve(filePath)
  if (!abs.toLowerCase().startsWith(path.resolve(mp.DOWNLOADS).toLowerCase())) {
    return res.status(400).json({ success: false, error: 'path는 downloads 폴더 안이어야 합니다' })
  }
  if (!/\.(txt|md)$/i.test(abs)) {
    return res.status(400).json({ success: false, error: '.txt/.md 파일만 쓸 수 있습니다' })
  }
  try {
    fs.writeFileSync(abs, content ?? '', 'utf8')
    res.json({ success: true })
  } catch (err) {
    res.json({ success: false, error: err.message })
  }
})

// ── POST /api/open-folder — 에피소드 폴더를 탐색기로 연다(2026-10-22 4차 보완) ──
// "파일 업로드와 관련있는 탭은 상단바에 해당 폴더 열기 기능이 있어야겠다 — 업로드 현황
// 수시로 확인 가능하게". 인스턴스 루트(01_script~07_output 전부 보이는 폴더)를 연다.
app.post('/api/open-folder', (req, res) => {
  const { epNum } = req.body || {}
  if (epNum == null) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const dir = mp.instanceDir(epNum)
    if (!fs.existsSync(dir)) return res.status(404).json({ error: `폴더 없음: ${dir}` })
    // explorer.exe는 정상 실행돼도 0이 아닌 종료 코드를 낼 때가 있어 execFileSync 대신
    // spawn(detached)으로 띄우고 완료를 기다리지 않는다.
    spawn('explorer', [dir], { detached: true, stdio: 'ignore' }).unref()
    res.json({ ok: true, path: dir })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/script-files?code=EP_CODE — 해당 에피소드 01_script 폴더의 .txt/.md 목록 ──
app.get('/api/script-files', (req, res) => {
  const { code } = req.query
  if (!code) return res.status(400).json({ success: false, error: 'code 필요' })
  try {
    const dir = scriptDir(code)
    const files = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter(f => /\.(txt|md)$/i.test(f)).sort()
      : []
    res.json({ success: true, dir, files })
  } catch (err) {
    res.json({ success: false, error: err.message })
  }
})

// ── POST /api/generate-capcut-spec — 편집 메타 → capcut compile 스펙 생성 ──
app.post('/api/generate-capcut-spec', (req, res) => {
  const { epNum } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })

  const specScriptPath = path.join(CODE_ROOT, 'scripts', 'generate-capcut-spec.js')
  const specOutputPath = mp.statePath('capcut_spec.json')

  let output = ''
  try {
    output = execSync(`node "${specScriptPath}" ${epNum}`, {
      cwd:      CODE_ROOT,
      env:      process.env,
      encoding: 'utf-8',
    })
    console.log('[generate-capcut-spec]', output.trim())
  } catch (err) {
    return res.status(500).json({ error: `generate-capcut-spec.js 실행 실패: ${err.stderr || err.message}` })
  }

  if (!fs.existsSync(specOutputPath)) {
    return res.status(500).json({ error: 'capcut_spec.json 생성 실패' })
  }

  res.json({
    success:  true,
    specPath: specOutputPath,
    message:  'capcut_spec.json 생성 완료',
    log:      output.trim(),
  })
})

// ── POST /api/send-to-cutter — run-cutter.js(데스크톱 커터+켄번스) 실행 + CapCut 재시작 ──
// 데스크톱 CapCut 프로젝트(draft_content.json)에 컷을 배치하고 켄번스 키프레임을
// 굽는 게 최종 산출물이다. capcut-web-automation.js(웹버전)는 별개 시스템이라
// 이 흐름에서 제외했다 — 필요하면 직접 실행: node scripts/capcut-web-automation.js --ep=N
// ── CapCut 프로젝트 관리 (finishMode='cutter' 흐름) ─────────────────
// 에피소드마다 별도 CapCut 데스크톱 프로젝트를 둔다(혼선 방지). 첫 실행 시
// 템플릿 프로젝트를 복제해 draft_meta_info.json만 새로 쓰고, run-cutter.js가
// draft_content.json에 컷+켄번스를 굽는다.
//
// 설정: downloads/video/capcut_config.json
//   { "draftRoot": "<com.lveditor.draft 폴더>", "templateProject": "<빈 프로젝트 폴더명>" }
//   draftRoot 생략 시 %LOCALAPPDATA%\CapCut\User Data\Projects\com.lveditor.draft 자동.
//   templateProject: CapCut에서 클립 1개짜리 빈 프로젝트를 한 번 만들어 그 폴더명을 넣는다
//   (run-cutter가 그 클립을 세그먼트 템플릿으로 복제하므로 최소 1개 필요).
function capcutConfigPath() {
  return mp.capcutConfigPath()
}
function readCapcutConfig() {
  let cfg = {}
  try { cfg = JSON.parse(fs.readFileSync(capcutConfigPath(), 'utf-8')) || {} } catch { /* 없음 */ }
  const localAppData = process.env.LOCALAPPDATA
    || path.join('C:\\Users', process.env.USERNAME || 'user', 'AppData', 'Local')
  const draftRoot = cfg.draftRoot
    || path.join(localAppData, 'CapCut', 'User Data', 'Projects', 'com.lveditor.draft')
  return { draftRoot, templateProject: cfg.templateProject || '' }
}
function folderSafe(s) {
  return String(s || '').replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '') || 'ep'
}
// 에피소드 전용 CapCut 프로젝트 폴더를 보장. 없으면 템플릿 복제 + 메타 갱신.
function ensureEpisodeCapcutProject(episodeCode) {
  const { draftRoot, templateProject } = readCapcutConfig()
  if (!fs.existsSync(draftRoot)) {
    const e = new Error(`CapCut 프로젝트 폴더를 찾을 수 없습니다: ${draftRoot} — capcut_config.json에 draftRoot 지정`)
    e.statusCode = 400; throw e
  }
  const projectName = `yeori_${folderSafe(episodeCode)}`
  const projectDir = path.join(draftRoot, projectName)
  if (fs.existsSync(path.join(projectDir, 'draft_content.json'))) {
    return { projectDir, projectName, created: false }
  }
  if (!templateProject) {
    const e = new Error('capcut_config.json의 templateProject 미설정 — CapCut에서 클립 1개짜리 빈 프로젝트를 만들고 그 폴더명을 넣으세요')
    e.statusCode = 400; throw e
  }
  const tplDir = path.join(draftRoot, templateProject)
  if (!fs.existsSync(path.join(tplDir, 'draft_content.json'))) {
    const e = new Error(`템플릿 프로젝트를 찾을 수 없습니다: ${tplDir}`)
    e.statusCode = 400; throw e
  }
  fs.cpSync(tplDir, projectDir, { recursive: true })
  // draft_meta_info.json — 폴더 경로·이름·id·타임스탬프 갱신, 클라우드 동기화 흔적 제거
  try {
    const metaP = path.join(projectDir, 'draft_meta_info.json')
    const meta = JSON.parse(fs.readFileSync(metaP, 'utf-8'))
    const nowUs = Date.now() * 1000
    meta.draft_fold_path = projectDir.replace(/\\/g, '/')
    meta.draft_name = projectName
    meta.draft_id = randomUUID().toUpperCase()
    meta.tm_draft_create = nowUs
    meta.tm_draft_modified = nowUs
    meta.tm_draft_removed = 0
    for (const k of Object.keys(meta)) {
      if (k.startsWith('tm_draft_cloud') || k === 'draft_cloud_last_action_download') {
        meta[k] = typeof meta[k] === 'boolean' ? false : (typeof meta[k] === 'number' ? 0 : '')
      }
    }
    meta.cloud_draft_sync = false
    fs.writeFileSync(metaP, JSON.stringify(meta, null, 2))
  } catch (e) {
    console.warn('[capcut] draft_meta_info 갱신 경고:', e.message)
  }
  return { projectDir, projectName, created: true }
}
// cutter_input.json 생성 — run-cutter.js / a_creative_cutter.html이 읽는다.
function writeCutterInputJson({ epNum, projectDir, kenburns, gapSec, bgm, bgmVolume }) {
  const { epId, ep } = findEpisodeByNumOrThrow(epNum)
  const episodeCode = resolveEpisodeCode(ep.episode, epId)
  const outDir = mp.outputDir(epNum)
  fs.mkdirSync(outDir, { recursive: true })
  const KB = new Set(['none', 'random', 'zoom_in', 'zoom_out', 'pan_left', 'pan_right', 'pan_up', 'pan_down'])
  const gapNum = Number(gapSec)
  const volNum = Number(bgmVolume)
  const input = {
    epNum: Number(epNum),
    mode: 'yeori',
    episodeCode,
    rawVideo: path.join(outDir, `ep${epNum}_raw.mp4`),
    srt: path.join(mp.audioDir(epNum), `ep${epNum}.srt`),
    editMeta: mp.editMetaPath(),
    // 컷 사이 공백(초) — 0/미지정이면 기존처럼 바로 이어붙임
    gapSec: Number.isFinite(gapNum) && gapNum > 0 ? gapNum : 0,
    // BGM — downloads/_shared/bgm/ 기준 상대경로(GET /api/bgm-library 의 file 필드 그대로).
    // 없으면 원래 템플릿 오디오를 유지한다(run-cutter.js 쪽에서 처리).
    bgm: bgm || null,
    bgmVolume: Number.isFinite(volNum) ? volNum : 0.22,
    // run-cutter.js / a_creative_cutter.html은 draft = draft_content.json '파일' 경로를 기대한다.
    draft: path.join(projectDir, 'draft_content.json'),
    projectDir,
    kenburns: KB.has(kenburns) ? kenburns : 'random',
    timestamp: new Date().toISOString(),
  }
  fs.writeFileSync(path.join(outDir, 'cutter_input.json'), JSON.stringify(input, null, 2))
  return input
}

app.get('/api/capcut-config', (req, res) => {
  res.json(capcutConfigStatus())
})
function capcutConfigStatus() {
  const { draftRoot, templateProject } = readCapcutConfig()
  let projects = []
  try {
    projects = fs.readdirSync(draftRoot, { withFileTypes: true })
      .filter(d => d.isDirectory() && fs.existsSync(path.join(draftRoot, d.name, 'draft_content.json')))
      .map(d => d.name)
  } catch { /* 폴더 없음 */ }
  return {
    draftRoot, templateProject,
    draftRootExists: fs.existsSync(draftRoot),
    templateOk: !!templateProject && projects.includes(templateProject),
    projects,
  }
}
app.post('/api/capcut-config', (req, res) => {
  const { draftRoot, templateProject } = req.body || {}
  const cur = (() => { try { return JSON.parse(fs.readFileSync(capcutConfigPath(), 'utf-8')) } catch { return {} } })()
  if (draftRoot !== undefined) cur.draftRoot = String(draftRoot || '') || undefined
  if (templateProject !== undefined) cur.templateProject = String(templateProject || '')
  fs.mkdirSync(path.dirname(capcutConfigPath()), { recursive: true })
  fs.writeFileSync(capcutConfigPath(), JSON.stringify(cur, null, 2))
  res.json({ success: true, ...capcutConfigStatus() })
})

// 데스크톱 CapCut 프로젝트(draft_content.json)에 컷을 배치하고 켄번스 키프레임을
// 굽는 게 최종 산출물이다. capcut-web-automation.js(웹버전)는 별개 시스템이라
// 이 흐름에서 제외했다 — 필요하면 직접 실행: node scripts/capcut-web-automation.js --ep=N
app.post('/api/send-to-cutter', async (req, res) => {
  const { epNum, kenburns, gapSec, bgm, bgmVolume } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })

  const cutterScriptPath = path.join(CODE_ROOT, 'scripts', 'run-cutter.js')

  // ⓪ 에피소드 전용 CapCut 프로젝트 보장 + cutter_input.json 생성
  let projectInfo
  try {
    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    projectInfo = ensureEpisodeCapcutProject(episodeCode)
    writeCutterInputJson({ epNum, projectDir: projectInfo.projectDir, kenburns, gapSec, bgm, bgmVolume })
    console.log(`[send-to-cutter] 프로젝트 ${projectInfo.projectName} (${projectInfo.created ? '신규 복제' : '기존'}) + cutter_input.json`)
  } catch (err) {
    return res.status(err.statusCode || 500).json({ error: `CapCut 프로젝트 준비 실패: ${err.message}` })
  }

  // ① CapCut 먼저 종료 — 실행 중이면 draft_content.json을 물고 있어(락/종료 시 덮어쓰기)
  //    run-cutter의 편집이 씹힐 수 있다. 반드시 커터 실행 전에 닫는다.
  const username = process.env.USERNAME || process.env.USER || 'user'
  try {
    execSync('taskkill /F /IM CapCut.exe /T', { shell: true, stdio: 'ignore' })
    console.log('[send-to-cutter] 기존 CapCut 종료')
    await new Promise(r => setTimeout(r, 1500))
  } catch {
    // CapCut 실행 중 아님 — 정상
  }

  // ② run-cutter.js 실행 — draft_content.json에 컷+켄번스 직접 기록 (CapCut 닫힌 상태)
  let cutterOut
  try {
    cutterOut = execSync(`node "${cutterScriptPath}" ${epNum}`, {
      cwd:      CODE_ROOT,
      env:      process.env,
      encoding: 'utf-8',
    })
    console.log('[send-to-cutter] run-cutter 완료:', cutterOut.trim())
  } catch (err) {
    return res.status(500).json({ error: `커터 실행 실패: ${err.stderr || err.message}` })
  }

  // ③ CapCut 재실행 (run-cutter.js가 방금 갱신한 프로젝트를 사람이 직접 열어 마무리)
  const exePathTxt = mp.capcutExePath()
  const candidates = [
    path.join('C:\\Users', username, 'AppData', 'Local', 'CapCut', 'Apps', 'CapCut.exe'),
    path.join('C:\\Users', username, 'AppData', 'Local', 'CapCut', 'CapCut.exe'),
    'C:\\Program Files\\CapCut\\CapCut.exe',
  ]
  if (fs.existsSync(exePathTxt)) candidates.unshift(fs.readFileSync(exePathTxt, 'utf-8').trim())

  const capCutExe = candidates.find(p => fs.existsSync(p))
  if (capCutExe) {
    const proc = spawn(capCutExe, [], { detached: true, stdio: 'ignore' })
    proc.unref()
    console.log('[send-to-cutter] CapCut 실행:', capCutExe)
  } else {
    console.warn('[send-to-cutter] CapCut.exe 경로를 찾을 수 없습니다 (capcut_exe_path.txt에 경로 저장 필요)')
  }

  // run-cutter.js가 마지막 줄에 남긴 RESULT_JSON:{...}을 파싱해 프론트엔드에 전달
  let cutterResult = null
  const resultLine = cutterOut.trim().split('\n').find(l => l.startsWith('RESULT_JSON:'))
  if (resultLine) {
    try { cutterResult = JSON.parse(resultLine.slice('RESULT_JSON:'.length)) } catch {}
  }

  res.json({
    success:      true,
    message:      `커터 실행 완료 + CapCut ${capCutExe ? '실행' : '경로 미확인'}. 프로젝트 "${projectInfo.projectName}"을 열어 BGM/색보정/내보내기를 마무리하세요.`,
    cutterLog:    cutterOut.trim(),
    cutterResult, // { segCount, durationSec, draftPath, projectName } | null
    project:      projectInfo, // { projectName, projectDir, created }
    capCutExe:    capCutExe || null,
  })
})

// ── CapCut 웹 세미오토(CDP 9222) ─────────────────────────────────────────
// 헤어라인 리셰이프처럼 ffmpeg로 못 하는 CapCut 툴 전용 효과를, 이미 로그인된
// 전용 프로필 Chrome(9222)의 열린 CapCut 에디터 탭에 CDP로 붙어 자동 편집한다.
// 편집만 자동 — 내보내기는 사람이 CapCut에서. 결과 mp4를 cut_NN.mp4로 저장하면
// videoStatus가 자동 인식.
const CAPCUT_CDP_PORT = 9222

// GET /api/capcut-cdp — CDP 가동 여부 + 열린 CapCut 에디터 탭 목록
app.get('/api/capcut-cdp', async (req, res) => {
  try {
    const r = await fetch(`http://localhost:${CAPCUT_CDP_PORT}/json/list`, { signal: AbortSignal.timeout(3000) })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    const tabs = await r.json()
    const editors = (tabs || [])
      .filter(t => t.type === 'page' && /capcut\.com\/editor/.test(t.url || ''))
      .map(t => ({ url: t.url, title: t.title }))
    const anyCapcut = (tabs || []).some(t => /capcut\.com/.test(t.url || ''))
    res.json({ cdpUp: true, port: CAPCUT_CDP_PORT, editors, anyCapcut })
  } catch (err) {
    res.json({ cdpUp: false, port: CAPCUT_CDP_PORT, editors: [], error: err.message })
  }
})

const CAPCUT_SEMIAUTO_SCRIPTS = {
  hairline: 'capcut-hairline-reveal.js',
  reel: 'capcut-reel-automation.js',
}
// POST /api/capcut-semiauto { epNum, cutNo, effect, points, editorUrl, transition, clip, spec }
app.post('/api/capcut-semiauto', (req, res) => {
  const { epNum, cutNo, effect, points, editorUrl, transition, clip, spec } = req.body || {}
  const script = CAPCUT_SEMIAUTO_SCRIPTS[effect]
  if (!script) return res.status(400).json({ error: `effect는 ${Object.keys(CAPCUT_SEMIAUTO_SCRIPTS).join('/')} 중 하나` })

  const scriptPath = path.join(CODE_ROOT, 'scripts', script)
  if (!fs.existsSync(scriptPath)) return res.status(500).json({ error: `${script} 없음` })

  const args = [scriptPath]
  if (effect === 'hairline') {
    if (!points || !/^\s*[\d.]+:\d+(\s*,\s*[\d.]+:\d+)*\s*$/.test(String(points))) {
      return res.status(400).json({ error: 'points 형식: "0:0,1.7:50,3.3:100" (시간:헤어라인값)' })
    }
    args.push(`--points=${String(points).replace(/\s+/g, '')}`)
    if (editorUrl) args.push(`--editorUrl=${editorUrl}`)
    if (clip != null && clip !== '') args.push(`--clip=${Number(clip) || 0}`)
    if (transition) args.push(`--transition=${transition}`)
  } else if (effect === 'reel') {
    if (!spec) return res.status(400).json({ error: 'reel은 spec(파일 경로) 필요' })
    const specPath = path.isAbsolute(spec) ? spec : path.join(MEDIA_ROOT, spec)
    if (!fs.existsSync(specPath)) return res.status(404).json({ error: `spec 파일 없음: ${specPath}` })
    args.push(`--spec=${specPath}`)
  }

  const proc = spawn(process.execPath, args, { cwd: CODE_ROOT, env: process.env })
  let out = '', err = '', settled = false
  const timer = setTimeout(() => {
    if (settled) return
    settled = true
    try { proc.kill('SIGKILL') } catch { /* noop */ }
    res.status(504).json({ error: '4분 안에 끝나지 않아 중단 — CapCut 에디터 상태를 확인하세요', log: out.slice(-2000) })
  }, 240000)
  proc.stdout.on('data', c => { out += c.toString() })
  proc.stderr.on('data', c => { err += c.toString() })
  proc.on('error', e => {
    if (settled) return
    settled = true; clearTimeout(timer)
    res.status(500).json({ error: `실행 실패: ${e.message}` })
  })
  proc.on('close', code => {
    if (settled) return
    settled = true; clearTimeout(timer)
    const padded = String(cutNo ?? 0).padStart(2, '0')
    if (code === 0) {
      res.json({
        success: true,
        message: `CapCut 자동편집 완료. 이제 CapCut 에디터에서 미리보기 확인 → 내보내기 → `
          + `${path.join(mp.videoDir(epNum), `cut_${padded}.mp4`)} 로 저장하세요.`,
        expectedOutput: path.join(mp.videoDir(epNum), `cut_${padded}.mp4`),
        log: out.slice(-3000),
      })
    } else {
      res.status(500).json({ error: `자동편집 실패 (종료 ${code})`, log: (out + '\n' + err).slice(-3000) })
    }
  })
})

// ── Claude API + Higgsfield MCP 헬퍼 ─────────────────────────────
async function callClaudeWithMCP(systemPrompt, userContent, maxTokens = 4096) {
  if (!ANTHROPIC_API_KEY) throw new Error('ANTHROPIC_API_KEY 미설정 (.env.local에 VITE_ANTHROPIC_API_KEY 확인)')
  const body = {
    model: 'claude-sonnet-4-6',
    max_tokens: maxTokens,
    mcp_servers: [{ type: 'url', url: 'https://mcp.higgsfield.ai/mcp', name: 'higgsfield' }],
    system: systemPrompt,
    messages: [{ role: 'user', content: userContent }],
  }
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
      'anthropic-beta': 'mcp-client-2025-04-04',
    },
    body: JSON.stringify(body),
  })
  if (!r.ok) {
    const t = await r.text()
    throw new Error(`Claude API 오류 (${r.status}): ${t.slice(0, 300)}`)
  }
  return r.json()
}

function extractJsonFromClaude(claudeRes) {
  const blocks = claudeRes.content || []
  const textBlock = [...blocks].reverse().find(b => b.type === 'text')
  if (!textBlock) throw new Error('Claude 응답에 text 블록 없음')
  const raw = textBlock.text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim()
  return JSON.parse(raw)
}

// ── POST /api/analyze-video — Claude + Higgsfield MCP 경유 분석 시작 ──
app.post('/api/analyze-video', async (req, res) => {
  const { epNum, cutNo } = req.body
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })

  const padded   = String(cutNo).padStart(2, '0')
  const videoDir = mp.videoDir(epNum)
  const finalP   = path.join(videoDir, `cut_${padded}_final.mp4`)
  const rawP     = path.join(videoDir, `cut_${padded}.mp4`)
  const videoFile = fs.existsSync(finalP) ? finalP : fs.existsSync(rawP) ? rawP : null
  if (!videoFile) return res.status(404).json({ error: '영상 파일을 찾을 수 없습니다' })

  const buf = fs.readFileSync(videoFile)
  if (buf.length > 10 * 1024 * 1024) {
    return res.status(400).json({ error: '영상 파일이 너무 큽니다. 10MB 이하의 파일을 사용하세요' })
  }
  const base64Data = buf.toString('base64')

  try {
    const systemPrompt = `You are a video analysis assistant.
Your job is to:
1. Upload the provided video to Higgsfield using media_upload
2. Start video analysis using video_analysis_create
3. Return ONLY a JSON object with this structure:
{"analysisId":"...","mediaId":"...","status":"queued"}
Do not include any other text.`

    const userContent = [
      { type: 'image', source: { type: 'base64', media_type: 'video/mp4', data: base64Data } },
      { type: 'text', text: 'Upload this video to Higgsfield and start video analysis. Return only the JSON with analysisId and mediaId.' },
    ]

    const claudeRes = await callClaudeWithMCP(systemPrompt, userContent, 4096)
    const parsed = extractJsonFromClaude(claudeRes)

    res.json({
      success: true,
      analysisId: parsed.analysisId,
      mediaId: parsed.mediaId,
      status: 'queued',
      message: '분석 시작됨. /api/analysis-status로 폴링하세요',
    })
  } catch (err) {
    console.error('[analyze-video]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/analysis-status — Claude + Higgsfield MCP 상태 폴링 → episode_style_guide.json ──
app.post('/api/analysis-status', async (req, res) => {
  const { analysisId, epNum, cutNo } = req.body
  if (!analysisId || !epNum) return res.status(400).json({ error: 'analysisId, epNum 필요' })

  try {
    const systemPrompt = `You are a video analysis assistant.
Check the status of a Higgsfield video analysis.
If status is not "completed", return:
{"status":"in_progress"}

If status is "completed", extract from scenes data and return ONLY this JSON structure:
{
  "status": "completed",
  "extracted": {
    "ageAppearance": "approximately 20-25 years old",
    "skin": "피부 특징",
    "hair": "헤어 특징",
    "outfit": {"top":"상의","bottom":"하의","shoes":"신발","cap":null},
    "accessories": {"necklace":"목걸이","bracelet":"팔찌","earrings":null},
    "lighting": "조명 특징",
    "colorPalette": "색감",
    "background": "배경 특징",
    "shotType": "샷 타입",
    "cameraStyle": "카메라 스타일"
  }
}
Do not include any other text. Return only JSON.`

    const userContent = `Check video analysis status for analysisId: ${analysisId}
Use video_analysis_status tool to get the result.
Extract all character and cinematography details from scenes.`

    const claudeRes = await callClaudeWithMCP(systemPrompt, userContent, 8192)
    const parsed = extractJsonFromClaude(claudeRes)

    if (parsed.status !== 'completed') {
      return res.json({ success: true, status: 'in_progress' })
    }

    // ── completed → episode_style_guide.json 생성 ────────────
    const e = parsed.extracted || {}
    const age  = e.ageAppearance || 'approximately 20-25 years old'
    const hair = e.hair || ''
    const skin = e.skin || ''
    const neck = e.accessories?.necklace || ''
    const brac = e.accessories?.bracelet || ''
    const light = e.lighting || ''

    const promptPrefix = [
      `Young Korean woman ${age}`,
      hair ? `${hair} NOT short` : '',
      'small natural beauty mark on right cheek',
      skin,
      neck,
      brac,
      'K-model proportions small face long legs slim delicate frame',
      'effortlessly photogenic not posing just existing beautifully',
      light,
      'shallow depth of field',
      'Photorealistic 8K cinematic 9:16',
    ].filter(Boolean).join(', ')

    const styleGuide = {
      epNum, generatedAt: new Date().toISOString(),
      sourceCut: `cut_${String(cutNo || 1).toString().padStart(2, '0')}`,
      analysisId,
      character: {
        face: {
          ageAppearance: age,
          skin,
          beautyMark: 'small natural beauty mark on right cheek',
          hair,
        },
        body: {
          proportions: 'K-model proportions, small face to body ratio',
          build: 'slim delicate frame, tall, long legs',
          height: 'tall, long-legged silhouette',
        },
      },
      outfit: e.outfit || {},
      accessories: e.accessories || {},
      cinematography: {
        lighting: light,
        colorPalette: e.colorPalette || '',
        background: e.background
          ? `${e.background}, background people must not interact with subject`
          : 'background people must not interact with subject',
        shotType: e.shotType || '',
        cameraStyle: e.cameraStyle || '',
      },
      promptPrefix,
    }

    const savePath = path.join(mp.videoDir(epNum), 'episode_style_guide.json')
    fs.mkdirSync(path.dirname(savePath), { recursive: true })
    fs.writeFileSync(savePath, JSON.stringify(styleGuide, null, 2), 'utf-8')

    res.json({ success: true, status: 'completed', styleGuide, savedPath: savePath })
  } catch (err) {
    console.error('[analysis-status]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/save-draft — draft_content.json을 CapCut 프로젝트 경로에 저장 ──
app.post('/api/save-draft', (req, res) => {
  const { path: filePath, data } = req.body
  if (!filePath || !data) return res.status(400).json({ error: 'path, data 필요' })
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true })
    fs.writeFileSync(filePath, JSON.stringify(data), 'utf-8')
    res.json({ ok: true, path: filePath })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/save-thumbnail — 썸네일 JPEG 저장 (downloads/final/ep{N}/thumb.jpg) ──
app.post('/api/save-thumbnail', (req, res) => {
  const { epNum, dataUrl } = req.body
  if (!epNum || !dataUrl) return res.status(400).json({ error: 'epNum, dataUrl 필요' })
  try {
    const base64 = dataUrl.replace(/^data:image\/\w+;base64,/, '')
    const buffer = Buffer.from(base64, 'base64')
    const dir = mp.finalDir(epNum)
    fs.mkdirSync(dir, { recursive: true })
    const outPath = path.join(dir, 'thumb.jpg')
    fs.writeFileSync(outPath, buffer)
    res.json({ success: true, path: outPath })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/thumbnail-ai-copy — 썸네일 탭 "AI 후킹 문구 제안"(Gemini, studio-secrets의
// apiKeys.gemini 사용). ThumbTrend Studio(성준님 별도 도구) geminiService.ts 포팅, 키 없거나
// 호출 실패 시 알고리즘 폴백으로 항상 결과를 돌려준다 ──
app.post('/api/thumbnail-ai-copy', async (req, res) => {
  const { title, scriptSummary, platform, currentText } = req.body || {}
  try {
    const result = await generateThumbnailHooks(CODE_ROOT, { title, scriptSummary, platform, currentText })
    res.json(result)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/yt-chapter-suggestion?code=SF_E14 — "조치 가이드"의 챕터 등록 항목을 실제 컷 길이로
// 계산해 보여준다(복사용 챕터 목록 또는 조건 미달 사유) ──
app.get('/api/yt-chapter-suggestion', (req, res) => {
  const code = String(req.query.code || '')
  if (!code) return res.status(400).json({ error: 'code 필요' })
  try {
    res.json(buildChapterSuggestion(code))
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/yt-action-copy — 유튜브 운영실 "조치 가이드"의 에피소드별 실제 입력문구 생성
// (고정댓글·설명 첫문장·태그5개·시의성 키워드). Gemini 사용, 키 없거나 실패 시 알고리즘 폴백 ──
app.post('/api/yt-action-copy', async (req, res) => {
  const { title, scriptSummary, channelKeywords } = req.body || {}
  try {
    const result = await generateActionCopy(CODE_ROOT, { title, scriptSummary, channelKeywords })
    res.json(result)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// 최종본 경로 결정 — 두 가지 파이프라인이 서로 다른 이름 규칙을 쓴다:
//   · reel-finalize.js(IG_R/SF 등 릴스 파이프라인, 현재 주로 쓰는 경로): 07_output/{코드}_final.mp4
//   · 구 LF 수동 CapCut 내보내기 경로(레거시): 06_video/ep{N}_final.mp4
// 퍼블리싱 탭 ③패키징이 레거시 경로만 확인하고 있어서, 릴스로 완성된 에피소드(IG_R05 등)가
// 전부 "없음"으로 잘못 표시되는 버그가 있었다(2026-10-15, 성준님 실측: IG_R05 둘 다 ❌인데
// 07_output/IG_R05_final.mp4는 실재함). 코드 기반 경로를 먼저 찾고, 없으면 레거시로 폴백.
function resolveFinalVideoPath(epNum) {
  const code = mp.resolveCode(epNum)
  const byCode = path.join(mp.finalDir(epNum), `${code}_final.mp4`)
  if (fs.existsSync(byCode)) return byCode
  return path.join(mp.videoDir(epNum), `ep${epNum}_final.mp4`)
}

// ── POST /api/check-final-assets — 최종 산출물(영상/썸네일) 존재 확인 ──
app.post('/api/check-final-assets', (req, res) => {
  const { epNum } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  const videoPath = resolveFinalVideoPath(epNum)
  const thumbPath = path.join(mp.finalDir(epNum), 'thumb.jpg')
  res.json({
    videoExists: fs.existsSync(videoPath), videoPath,
    thumbExists: fs.existsSync(thumbPath), thumbPath,
  })
})

// ── GET /api/check-final?epNum={N} — 최종 영상/썸네일 존재 확인 (video/thumb 개별 { exists, path }) ──
// ep{N}_final.mp4(CapCut 등에서 마무리 편집해 export한 진짜 최종본)가 없으면 G5 산출물인
// downloads/output/ep{N}/ep{N}_raw.mp4를 대신 확인 — 있으면 isRaw:true로 구분해서 알려준다
// (2026-08-17 발견: G5가 만드는 파일과 이 엔드포인트가 찾던 파일이 이름부터 달라서, G5까지
// 다 끝난 에피소드도 여기선 항상 "없음"으로 나오던 갭).
app.get('/api/check-final', (req, res) => {
  const epNum = req.query.epNum
  if (!epNum) return res.status(400).json({ error: 'epNum 쿼리 파라미터 필요' })
  const videoPath = resolveFinalVideoPath(epNum)
  const rawPath   = path.join(mp.outputDir(epNum), `ep${epNum}_raw.mp4`)
  const thumbPath = path.join(mp.finalDir(epNum), 'thumb.jpg')

  let video
  if (fs.existsSync(videoPath)) {
    video = { exists: true, path: videoPath }
  } else if (fs.existsSync(rawPath)) {
    video = { exists: true, path: rawPath, isRaw: true }
  } else {
    video = { exists: false, path: videoPath }
  }

  res.json({
    video,
    thumb: { exists: fs.existsSync(thumbPath), path: thumbPath },
  })
})

// ── POST /api/package-final — ep{N}_final.mp4(없으면 raw)을 downloads/final/ep{N}/로 복사 ──
// (thumb.jpg는 /api/save-thumbnail이 이미 같은 폴더에 저장해두므로 별도 복사 불필요)
app.post('/api/package-final', (req, res) => {
  const { epNum } = req.body
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  const videoPath = resolveFinalVideoPath(epNum)
  const rawPath   = path.join(mp.outputDir(epNum), `ep${epNum}_raw.mp4`)
  const finalDir  = mp.finalDir(epNum)
  const thumbPath = path.join(finalDir, 'thumb.jpg')

  const isRaw = !fs.existsSync(videoPath) && fs.existsSync(rawPath)
  const srcPath = fs.existsSync(videoPath) ? videoPath : rawPath

  if (!fs.existsSync(srcPath)) {
    return res.status(404).json({ error: `${videoPath} 없음 — 먼저 편집(G5)을 완료하세요` })
  }
  try {
    fs.mkdirSync(finalDir, { recursive: true })
    const destVideo = path.join(finalDir, `ep${epNum}_final.mp4`)
    fs.copyFileSync(srcPath, destVideo)
    res.json({
      success: true,
      finalDir,
      isRaw,
      files: { video: destVideo, thumb: fs.existsSync(thumbPath) ? thumbPath : null },
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/instagram/publish — 퍼블리싱 탭 ④업로드(1단계: 인스타 릴스), 2026-10-15 ──
// 패키징된 ep{N}_final.mp4 + ②에서 준비한 캡션을 그대로 올린다. 공개 URL은 이미 떠 있는
// MCP용 Cloudflare 터널을 재사용(server/lib/igPublish.js 주석 참고). 영상 처리 대기 포함
// 최대 4분 걸릴 수 있어 응답을 그만큼 들고 있음 — 프런트는 로딩 스피너로 대기.
app.post('/api/instagram/publish', async (req, res) => {
  const { epNum, caption } = req.body || {}
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const { publishReel } = await import('./lib/igPublish.js')
    const result = await publishReel({ epNum, caption })
    const { markPublished } = await import('./lib/publishStatus.js')
    // code/title을 게시 시점에 같이 저장 — studio-state.json에서 이 에피소드가 나중에 지워지거나
    // 다른 레코드로 대체돼도 "뭘 올렸는지" 이력이 남는다(퍼블리싱 탭 ⑤업로드 현황 표시용, 2026-10-18:
    // 과거 게시물(T01/T02/P01)이 레코드 없어 현황에서 빠졌던 문제 재발 방지).
    const epEntry = Object.values(loadStudioState().episodes || {}).find(e => e?.episode?.number === Number(epNum))
    const meta = epEntry ? { code: epEntry.episode.code, title: epEntry.episode.title } : {}
    markPublished(epNum, 'instagram', { ...result, caption, ...meta })
    // 운영실 즉시 반영(성준님 요청 2026-11-02): 6시간/3시간 주기 동기화를 기다리지 않고 바로 '게시'+링크 반영,
    // 실제 지표(도달 등)는 뒤이어 ig-sync 가 비동기로 채움(응답 지연 없게 await 하지 않음)
    if (meta.code) {
      try { const { upsertEpisodePost } = await import('./lib/instaOps.js'); upsertEpisodePost({ code: meta.code, title: meta.title, status: '게시', link: result.permalink }) }
      catch (e) { console.warn('[ig-publish] 운영실 즉시 반영 실패:', e.message) }
    }
    import('./lib/igInsights.js').then(({ syncInsights }) => syncInsights({ log: (l) => console.log('[ig-sync]', l) })).catch((e) => console.warn('[ig-sync] 게시 직후 동기화 실패:', e.message))
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/publish-status — 전체 에피소드 게시 기록(플랫폼별), 2026-10-16 ──
// 퍼블리싱 탭 "업로드된 현황" 표시 + 에피소드 목록 사이드바 "게시됨" 배지가 함께 쓴다.
app.get('/api/publish-status', async (req, res) => {
  const { getAllPublishStatus } = await import('./lib/publishStatus.js')
  res.json(getAllPublishStatus())
})

// ── GET /api/trend-candidates, POST /api/trend-to-candidate ──────────
// TREND RADAR(localhost:3000) 파이프라인 탭의 "후보풀로 전송" 버튼이 호출한다.
// content_matrix_v3.html(file://)과는 origin이 달라 localStorage를 직접 공유할 수
// 없으므로, 이 엔드포인트(파일 저장)를 거쳐야 두 앱 사이에 실제로 데이터가 전달된다.
const TREND_CANDIDATES_PATH = mp.statePath('trend_candidates.json')

app.get('/api/trend-candidates', (req, res) => {
  try {
    if (!fs.existsSync(TREND_CANDIDATES_PATH)) return res.json({ candidates: [] })
    const all = JSON.parse(fs.readFileSync(TREND_CANDIDATES_PATH, 'utf-8'))
    res.json({ candidates: Array.isArray(all) ? all : [] })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.post('/api/trend-to-candidate', (req, res) => {
  try {
    const { id, title, source, score, keyword, topic, steps } = req.body
    if (!title) return res.status(400).json({ error: 'title 필요' })

    let list = []
    if (fs.existsSync(TREND_CANDIDATES_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(TREND_CANDIDATES_PATH, 'utf-8'))
        if (Array.isArray(parsed)) list = parsed
      } catch { /* 손상된 파일이면 새로 시작 */ }
    }

    const entry = {
      id: id || `trend_${Date.now()}`,
      title, source: source || '', score: Number(score) || 0,
      keyword: keyword || title, topic: topic || '',
      steps: steps || {},
      createdAt: new Date().toISOString(),
    }
    const idx = list.findIndex(c => c.id === entry.id)
    if (idx >= 0) list[idx] = entry; else list.unshift(entry)

    fs.writeFileSync(TREND_CANDIDATES_PATH, JSON.stringify(list, null, 2), 'utf-8')
    console.log(`[trend-to-candidate] "${title.slice(0, 40)}" → 후보풀 전송 (누적 ${list.length}건)`)
    res.json({ success: true, candidate: entry, total: list.length })
  } catch (err) {
    console.error('[trend-to-candidate]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/trend-episodes — trend_episodes.json 최신 20개 반환 ──────
app.get('/api/trend-episodes', (req, res) => {
  const savePath = mp.statePath('trend_episodes.json')
  try {
    if (!fs.existsSync(savePath)) return res.json({ entries: [] })
    const all = JSON.parse(fs.readFileSync(savePath, 'utf-8'))
    res.json({ entries: (Array.isArray(all) ? all : []).slice(0, 20) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/trend-to-episode — 트렌드 → 서여리 에피소드 후보 3개 생성 ──
// 2026-12-19: strategy(선택) 추가 — 트렌드레이더 "분석" 탭(채널 레이더 벤치마킹 + AI 분석
// → 교차분석 전략)에서 "스토리 아카이브로 보내기"를 누르면 그 전략 요약(블루오션 각도·추천
// 제목·포맷 등)을 같이 보내 에피소드 후보가 제목 한 줄이 아니라 이미 도출된 전략을 반영하게 함.
// 안 보내도(기존 호출부) 그대로 동작 — 하위호환.
app.post('/api/trend-to-episode', async (req, res) => {
  const { title, score, source, heat, strategy } = req.body
  if (!title) return res.status(400).json({ error: 'title 필요' })
  if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY 미설정 (.env.local 확인)' })

  const prompt = `트렌드 정보:
- 제목: ${title}
- 출처: ${source || '불명'}
- 열기: ${heat || '불명'}
- 트렌드 점수: ${score || 0}
${strategy ? `\n트렌드레이더에서 이미 도출한 전략(채널 레이더 벤치마킹 + AI 교차분석 결과) — 이 방향을 반영할 것:\n${strategy}\n` : ''}
위 트렌드를 기반으로 서여리(20대 한국 여성 AI 버추얼 인플루언서) 채널에 적합한 에피소드 후보 3개를 생성하세요.
각 후보마다 "이 트렌드 키워드가 어떤 주제·장르에 해당하는지"도 함께 판단해 topicCode/scnCode로 분류하세요
(성준님 요청, 2026-10-08 — 기획 단계에서 주제 방향을 바로 확인할 수 있어야 함. 화면에서 다시 고를 수
있으니 애매하면 가장 가까운 걸로, 완벽하지 않아도 됨).

JSON 배열만 출력하고 다른 텍스트는 포함하지 마세요:
[
  { "title": "에피소드 제목", "category": "LF", "angle": "트렌드를 서여리 관점에서 다루는 방향 한 문장", "topicCode": "PSY", "scnCode": "ENT" },
  { "title": "에피소드 제목", "category": "SF", "angle": "...", "topicCode": "...", "scnCode": "..." },
  { "title": "에피소드 제목", "category": "IG_R", "angle": "...", "topicCode": "...", "scnCode": "..." }
]

카테고리 규칙:
- LF: 유튜브 롱폼 (10분+, 깊이 있는 이야기, 서여리의 일상/경험 연결)
- SF: 유튜브 숏츠 (60초 이내, 강한 훅, 트렌드 핵심만)
- IG_R: 인스타그램 릴스 (30-60초, 감성적·트렌디, 비주얼 중심)

topicCode (주제 — 이 콘텐츠가 "무엇에 관한" 것인지):
- PSY 심리: 인물의 내면 심리·감정 변화가 서사의 중심
- SOC 사회: 또래·세대·사회적 현상을 개인 경험으로 보여줌
- LIF 라이프스타일: 루틴·취향·일상 활동 자체가 중심
- REL 관계: 다른 인물과의 상호작용·그 관계의 감정이 중심
- TRD 트렌드: 화제의 밈·챌린지·이슈 자체가 소재

scnCode (시나리오 장르 — "어떤 식으로 전개"할지):
- DOC 다큐: 담담한 관찰, 극적 과장 지양
- MYS 미스터리: 궁금증을 걸고 끝에 풀리는 구조
- NEWS 뉴스: 정보 전달 목적, 사실·배경 설명 중심
- EDU 교육: 문제제기 → 설명 → 적용 가능한 결론
- ENT 엔터테인먼트: 가볍고 유쾌한 톤, 유머·반전 위주
- REL 릴레이션십: 대사·티키타카가 서사를 끌고 감`

  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'x-api-key': ANTHROPIC_API_KEY,
        'Content-Type': 'application/json',
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: 'claude-haiku-4-5-20251001',
        max_tokens: 1024,
        messages: [{ role: 'user', content: prompt }],
      }),
    })

    if (!r.ok) {
      const t = await r.text()
      throw new Error(`Claude API 오류 (${r.status}): ${t.slice(0, 200)}`)
    }

    const claudeRes = await r.json()
    const textBlock = (claudeRes.content || []).find(b => b.type === 'text')
    if (!textBlock) throw new Error('Claude 응답에 text 블록 없음')

    const raw = textBlock.text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim()
    const episodes = JSON.parse(raw)

    // downloads/trend_episodes.json에 누적 저장 (최신순)
    const savePath = mp.statePath('trend_episodes.json')
    let existing = []
    if (fs.existsSync(savePath)) {
      try { existing = JSON.parse(fs.readFileSync(savePath, 'utf-8')) } catch {}
    }
    const entry = {
      id: Date.now(),
      createdAt: new Date().toISOString(),
      trend: { title, score, source, heat, ...(strategy ? { strategy } : {}) },
      episodes,
    }
    existing.unshift(entry)
    fs.mkdirSync(path.dirname(savePath), { recursive: true })
    fs.writeFileSync(savePath, JSON.stringify(existing, null, 2), 'utf-8')

    console.log(`[trend-to-episode] "${title.slice(0, 40)}" → ${episodes.length}개 후보 생성`)
    res.json({ ok: true, episodes, savedCount: existing.length })
  } catch (err) {
    console.error('[trend-to-episode]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/generate-candidate-flow — 후보 풀 STEP1~4 자동 생성(SSE) ──
// content_matrix_v3.html의 "🤖 자동 플로우 실행" 버튼이 호출. 콘텐츠 유형 하나를
// 받아 키워드→주제→스토리→대본을 순서대로 Claude에게 생성시키고, 각 단계가 끝날
// 때마다 SSE로 진행상황을 흘려보낸다. Notion 저장은 프론트가 완료 이벤트를 받은
// 뒤 기존 /api/candidates 엔드포인트로 별도 수행한다.
const CANDIDATE_FLOW_TYPE_LABEL = {
  SF: 'SF — 유튜브 숏폼', LF: 'LF — 유튜브 롱폼', IG_R: 'IG_R — 인스타 릴스',
  IG_P: 'IG_P — 인스타 피드', IG_S: 'IG_S — 인스타 스토리', TK: 'TK — 틱톡',
}

// LF만 롱폼(10분+)이라 컷 수가 압도적으로 많음 — 나머지는 전부 60초 내외 숏폼이라 SF와 동일 범위 적용
const CANDIDATE_CUT_SPEC_BY_TYPE = {
  LF: '12~20개 컷',
}
const CANDIDATE_CUT_SPEC_DEFAULT = '5~8개 컷(컷당 약 8초 분량)'
const CANDIDATE_SCRIPT_MAX_TOKENS_BY_TYPE = { LF: 4096 }
const CANDIDATE_SCRIPT_MAX_TOKENS_DEFAULT = 1024

// STEP1~4 각 호출이 서로 독립된 Claude API 요청(대화 맥락 공유 안 됨)이라
// 매 단계 프롬프트에 이 컨텍스트를 반복 포함시켜야 한다. "SF"를 콘텐츠 유형이
// 아닌 공상과학(Science Fiction) 장르로 오인해 미래도시/홀로그램/평행우주 같은
// 소재를 생성하는 문제가 실제로 발생해 명시적 금지 문구를 추가함.
const YEORI_CHANNEL_CONTEXT = `서여리는 20대 한국 여성 컨셉의 AI 버추얼 인플루언서로, 친근하고 공감가는 "일상 감성 채널"입니다. 항상 현실적인 20대 여성의 일상과 감정을 다루는 콘텐츠를 만듭니다.

참고할 톤/분위기 예시(아래 항목 중 하나를 그대로 고르라는 뜻이 아니라 분위기 참고용입니다):
- 연애 / 짝사랑 / 이별
- 친구관계 / 외로움
- 취업 / 자기계발
- 일상 속 소소한 공감
- 감정 정리 / 힐링
- MZ세대 트렌드 공감

주의사항: 콘텐츠 포맷 코드 중 "SF"는 "숏폼(Short Form, 짧은 영상)"의 약자일 뿐인 정상적인 분류값입니다 — 이 코드 자체를 보고 거부하거나 경고할 필요는 전혀 없습니다. 다만 실제 에피소드 소재로 미래 도시, 홀로그램, 평행우주, 타임리프, AI 로봇, 우주 탐험, 사이버펑크 같은 공상과학(Science Fiction) 장르 요소는 이 채널과 맞지 않으니 사용하지 마세요.

당신은 지금 사용자와 대화하는 것이 아니라, 자동 콘텐츠 생성 파이프라인의 한 단계로 동작하고 있습니다. 이 요청에는 사람이 실시간으로 응답할 수 없으므로, 정보가 부족하거나 요청이 이상해 보이더라도 절대 되묻거나 거부하거나 경고만 출력하지 말고, 주어진 내용만으로 완전히 새로운 구체적인 결과물을 스스로 창작해 최종 결과만 출력하세요.`

async function callClaudeText(prompt, maxTokens = 512) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: maxTokens,
      messages: [{ role: 'user', content: prompt }],
    }),
  })
  if (!r.ok) {
    const t = await r.text()
    throw new Error(`Claude API 오류 (${r.status}): ${t.slice(0, 200)}`)
  }
  const data = await r.json()
  const textBlock = (data.content || []).find(b => b.type === 'text')
  if (!textBlock) throw new Error('Claude 응답에 text 블록 없음')
  return textBlock.text.trim()
}

// downloads/trend_episodes.json에 실제 수집된 "신선한" 트렌드가 있으면 그걸 우선 사용하고,
// 없으면 Claude의 web_search 서버 도구로 최신 트렌드를 직접 검색해 대체한다.
//
// 2026-09-29 수정 — 근본 원인: trend_episodes.json은 TREND RADAR(외부 사이트)나
// create_trend_episode MCP 도구로 "수동으로" 채워지는 파일인데, 실측 결과 2026-07-12
// 항목 1건에서 몇 달째 갱신이 멈춰 있었다. 예전 코드는 entries가 "1건이라도" 있으면
// 무조건 그 1건(항상 같은 과거 트렌드)을 그대로 재사용했기 때문에, "자동 플로우 실행"을
// 몇 번을 돌려도 같은 소재 → 같은 계열의 키워드(걸크러시/자신감 회복 등)만 반복 생성됐다.
// 신선도 기준(TREND_STALE_HOURS)을 넘는 항목은 버리고 웹검색 폴백으로 넘어가게 하고,
// 신선한 항목이 여러 개면 매번 무작위로 섞어서 다양성을 확보한다.
const TREND_STALE_HOURS = 48
function shuffleArray(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}
async function fetchTrendData() {
  try {
    const { status, body } = await selfFetch('/api/trend-episodes')
    if (status === 200 && Array.isArray(body?.entries) && body.entries.length) {
      const now = Date.now()
      const fresh = body.entries.filter(e => {
        const t = Date.parse(e?.createdAt || '')
        return Number.isFinite(t) && (now - t) < TREND_STALE_HOURS * 3600 * 1000
      })
      if (fresh.length) {
        console.log(`[generate-candidate-flow] 신선한 트렌드 ${fresh.length}건 중 무작위 샘플 사용`)
        return shuffleArray(fresh).slice(0, 5)
      }
      console.log(`[generate-candidate-flow] trend_episodes.json 전부 ${TREND_STALE_HOURS}시간 초과(stale) → 웹검색 폴백`)
    }
  } catch { /* 무시하고 웹 검색 fallback으로 진행 */ }
  return []
}

function formatTrendEntries(entries) {
  return entries.slice(0, 5).map(e =>
    `- [${e.trend?.source || '?'}] ${e.trend?.title || ''} (점수: ${e.trend?.score ?? '?'}, ${e.trend?.heat || ''})`
  ).join('\n')
}

async function searchWebTrends(typeLabel) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'x-api-key': ANTHROPIC_API_KEY,
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: 'claude-sonnet-4-6',
      max_tokens: 1024,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
      messages: [{
        role: 'user',
        content: `지금 한국 20대 여성들 사이에서 화제인 SNS/유튜브 트렌드, 밈, 화제의 소재를 웹 검색으로 찾아서 5개 이내로 간결하게 정리해줘. ${typeLabel} 포맷에 어울리는 소재 위주로.`,
      }],
    }),
  })
  if (!r.ok) {
    const t = await r.text()
    throw new Error(`Claude 웹 검색 API 오류 (${r.status}): ${t.slice(0, 200)}`)
  }
  const data = await r.json()
  const text = (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('')
  if (!text.trim()) throw new Error('웹 검색 결과에서 텍스트를 추출하지 못함')
  return text.trim()
}

app.post('/api/generate-candidate-flow', async (req, res) => {
  const { type } = req.body || {}
  const typeLabel = CANDIDATE_FLOW_TYPE_LABEL[type]
  if (!typeLabel) return res.status(400).json({ error: '유효하지 않은 콘텐츠 유형' })
  if (!ANTHROPIC_API_KEY) return res.status(500).json({ error: 'ANTHROPIC_API_KEY 미설정 (.env.local 확인)' })

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
  })
  const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`)

  try {
    let trendContext
    const trendEntries = await fetchTrendData()
    if (trendEntries.length) {
      trendContext = `다음은 TREND RADAR가 실제로 수집한 최신 트렌드 데이터입니다. 이를 참고해서 키워드를 뽑으세요:\n${formatTrendEntries(trendEntries)}`
    } else {
      const webTrends = await searchWebTrends(typeLabel)
      trendContext = `내부에 수집된 트렌드 데이터가 없어 웹 검색으로 최신 트렌드를 직접 조회했습니다. 이를 참고해서 키워드를 뽑으세요:\n${webTrends}`
    }

    const keywords = await callClaudeText(
      `${YEORI_CHANNEL_CONTEXT}\n\n${trendContext}\n\n새 에피소드 후보를 기획합니다.\n콘텐츠 유형: ${typeLabel}\n\n위 트렌드를 참고하되 서여리 채널 톤에 맞게, 이 유형에 어울리는 핵심 키워드를 5~8개, 쉼표로 구분해서만 출력하세요. 다른 설명은 하지 마세요.`,
      250
    )
    send({ step: 'step1', label: '키워드 수집', value: keywords })

    const topic = await callClaudeText(
      `${YEORI_CHANNEL_CONTEXT}\n\n핵심 키워드: ${keywords}\n\n위 키워드들을 조합해서 완전히 새로운 에피소드 하나를 직접 창작하고, 그 핵심 주제를 2~3문장으로 작성하세요. 서여리 채널 톤(친근하고 공감가는 20대 여성 관점)에 맞게 작성하고, 다른 설명 없이 요약문만 출력하세요.`,
      300
    )
    send({ step: 'step2', label: '주제 설정', value: topic })

    const story = await callClaudeText(
      `${YEORI_CHANNEL_CONTEXT}\n\n핵심 키워드: ${keywords}\n주제 요약: ${topic}\n\n위 내용을 바탕으로 이어지는 3막 구조(사건→감정변화→선택) 기준 스토리 기획을 직접 창작해 3~5문장으로 작성하세요. 다른 설명 없이 기획 내용만 출력하세요.`,
      400
    )
    send({ step: 'step3', label: '에피소드 기획', value: story })

    const cutSpec = CANDIDATE_CUT_SPEC_BY_TYPE[type] || CANDIDATE_CUT_SPEC_DEFAULT
    const scriptMaxTokens = CANDIDATE_SCRIPT_MAX_TOKENS_BY_TYPE[type] || CANDIDATE_SCRIPT_MAX_TOKENS_DEFAULT
    const scriptRaw = await callClaudeText(
      `${YEORI_CHANNEL_CONTEXT}\n\n핵심 키워드: ${keywords}\n주제 요약: ${topic}\n스토리 기획: ${story}\n\n위 내용을 바탕으로 서여리 채널의 [CUT] 포맷 한글 대본 초안을 ${cutSpec}으로 작성하세요. 각 컷은 씬/액션/대사 또는 나레이션을 포함하세요.\n\n반드시 첫 줄에 "제목: <에피소드 제목>" 형식으로 제목을 먼저 출력하고, 그 다음 줄부터 대본을 출력하세요.`,
      scriptMaxTokens
    )
    const titleMatch = scriptRaw.match(/^제목:\s*(.+)$/m)
    const title = titleMatch ? titleMatch[1].trim() : `${typeLabel} 자동 생성 에피소드`
    const script = titleMatch ? scriptRaw.slice(titleMatch.index + titleMatch[0].length).trim() : scriptRaw
    send({ step: 'step4', label: '한글 대본', value: script, title })

    send({ step: 'complete' })
  } catch (err) {
    console.error('[generate-candidate-flow]', err.message)
    send({ step: 'error', message: err.message })
  }
  res.end()
})

// ── BGM 레이더 — Chosic.com 무료 BGM 검색 + 다운로드 ──────────────
// Bensound는 현재 완전 유료 카탈로그(라이선스 구매 필요)로 전환되어 있어
// 자동 다운로드 대상에서 제외한다. Chosic은 CC BY 4.0(크레딧 표기 조건) 무료
// 다운로드를 실제로 제공하므로 이것만 스크레이핑한다.
const CHOSIC_UA_HEADERS = {
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
  'Accept-Language': 'en-US,en;q=0.9',
}

// Chosic은 Cloudflare 봇 감지로 Node fetch(undici)의 TLS 핑거프린트를 차단한다
// (헤더를 아무리 브라우저처럼 꾸며도 403 "Just a moment..." 발생).
// Windows 기본 curl.exe(Schannel)는 통과하므로 HTML 페이지 요청은 curl로 우회한다.
// (mp3 실 파일 다운로드는 Cloudflare 챌린지 대상이 아니라 fetch로 그대로 받는다)
function curlFetchHtml(url) {
  return execFileSync('curl', [
    '-s', '-L',
    '-A', CHOSIC_UA_HEADERS['User-Agent'],
    '-H', `Accept-Language: ${CHOSIC_UA_HEADERS['Accept-Language']}`,
    '--max-time', '15',
    url,
  ], { encoding: 'utf-8', maxBuffer: 20 * 1024 * 1024 })
}

const CHOSIC_MOOD_TAG = {
  BGM_EMO:  'emotional',   // 감성
  BGM_INFO: 'corporate',   // 정보전달/설명
  BGM_HOOK: 'energetic',   // 훅/임팩트
  BGM_CALM: 'calm',        // 차분
}

function sanitizePathSegment(s) {
  return String(s || '').replace(/[\\/:*?"<>|]/g, '').replace(/\.\./g, '').trim()
}

async function fetchChosicListing(tag, limit = 8) {
  const listUrl = `https://www.chosic.com/free-music/${encodeURIComponent(tag)}/`
  let html
  try {
    html = curlFetchHtml(listUrl)
  } catch (err) {
    throw new Error(`Chosic 목록 조회 실패: ${err.message}`)
  }
  if (!html || !html.includes('track-info track')) throw new Error('Chosic 목록 조회 실패 (빈 응답 또는 차단됨)')

  const blocks = html.split('class="track-info track"').slice(1, limit + 1)
  const items = []
  for (const block of blocks) {
    const idMatch       = block.match(/data-track="(\d+)"/)
    const titleMatch    = block.match(/trackF-title-inside"[^>]*>\s*<a href="([^"]+)"[^>]*>([^<]+)<\/a>/)
    const artistMatch   = block.match(/artist-name"\s+href="[^"]*">([^<]+)<\/a>/)
    const durationMatch = block.match(/time-full">([^<]+)<\/div>/)
    if (!idMatch || !titleMatch) continue
    items.push({
      id: idMatch[1],
      title: titleMatch[2].trim(),
      artist: artistMatch ? artistMatch[1].trim() : '',
      detailUrl: titleMatch[1],
      duration: durationMatch ? durationMatch[1].trim() : '',
    })
  }
  return items
}

async function fetchChosicDetail(detailUrl) {
  let html
  try {
    html = curlFetchHtml(detailUrl)
  } catch {
    return null
  }
  if (!html) return null

  const mainIdx = html.indexOf('main-track')
  const scope = mainIdx >= 0 ? html.slice(mainIdx, mainIdx + 6000) : html

  const mp3Match   = scope.match(/data-url="([^"]+\.mp3)"/)
  const attrMatch  = scope.match(/data-attribution="([\s\S]*?)"\s*>/)
  const tagsBlock  = scope.match(/tagcloud-names">([\s\S]*?)<\/div>/)
  const tags = tagsBlock
    ? [...tagsBlock[1].matchAll(/tag-cloud-link-names"[^>]*>([^<]+)</g)].map(m => m[1].trim())
    : []

  const attribution = attrMatch ? attrMatch[1].replace(/<br\s*\/?>/g, ' ').replace(/\s+/g, ' ').trim() : ''
  const license = attribution.includes('CC BY')
    ? 'CC BY 4.0 — 크레딧 표기 시 무료 사용 가능'
    : (attribution || 'Chosic 라이선스 (원본 페이지 확인 필요)')

  return {
    mp3: mp3Match ? mp3Match[1] : null,
    tags,
    license,
    attribution,
  }
}

// ── POST /api/bgm-search — Chosic 무드/키워드 기반 BGM 검색 ──────────
app.post('/api/bgm-search', async (req, res) => {
  // tag: Chosic 태그를 직접 지정(예: lofi, happy, chill) — 정해진 4개 무드로는 "로파이·밝은" 같은 곡을 못 찾는다(2026-10-07).
  const { mood, keywords, source, tag: rawTag } = req.body || {}
  if (!mood && !rawTag) return res.status(400).json({ error: 'mood 또는 tag 필요' })

  if (source === 'bensound') {
    return res.json({
      results: [],
      message: 'Bensound는 현재 유료 라이선스 카탈로그로 전환되어 자동 검색/다운로드를 지원하지 않습니다. Chosic을 이용하세요.',
    })
  }

  const tag = rawTag ? String(rawTag).toLowerCase().replace(/[^a-z0-9-]/g, '') : CHOSIC_MOOD_TAG[mood]
  if (!tag) return res.status(400).json({ error: `알 수 없는 mood: ${mood} (BGM_EMO/BGM_INFO/BGM_HOOK/BGM_CALM 중 하나)` })

  try {
    const listing = await fetchChosicListing(tag, 8)
    const results = await Promise.all(listing.map(async item => {
      const detail = await fetchChosicDetail(item.detailUrl).catch(() => null)
      return {
        title: item.title,
        artist: item.artist,
        url: item.detailUrl,
        bpm: null, // Chosic은 트랙별 BPM을 제공하지 않음
        duration: item.duration,
        mood: detail?.tags?.length ? detail.tags.join(', ') : mood,
        license: detail?.license || 'Chosic 라이선스 (원본 페이지 확인 필요)',
        previewUrl: detail?.mp3 || null,
        downloadUrl: detail?.mp3 || null,
      }
    }))

    console.log(`[bgm-search] mood=${mood} tag=${tag} keywords=${JSON.stringify(keywords)} → ${results.length}건`)
    res.json({ results })
  } catch (err) {
    console.error('[bgm-search]', err.message)
    res.status(502).json({ error: err.message })
  }
})

// ── POST /api/bgm-download — Chosic mp3 다운로드 + index.json 갱신 ────
app.post('/api/bgm-download', async (req, res) => {
  // tags: 자동 선곡(bgmSelect)이 대본 문구와 맞춰볼 태그(lofi·bright 등). license: 출처 표기 의무 확인용으로 같이 남긴다.
  const { url, mood, filename, tags, license, title: givenTitle } = req.body || {}
  if (!url || !mood) return res.status(400).json({ error: 'url, mood 필요' })

  try {
    let mp3Url = url
    if (!/\.mp3(\?.*)?$/i.test(mp3Url)) {
      const detail = await fetchChosicDetail(url)
      if (!detail?.mp3) return res.status(404).json({ error: '다운로드 가능한 mp3 URL을 찾을 수 없습니다' })
      mp3Url = detail.mp3
    }

    const upstream = await fetch(mp3Url, { headers: CHOSIC_UA_HEADERS })
    if (!upstream.ok) return res.status(502).json({ error: `원본 파일 다운로드 실패 (${upstream.status})` })
    const buffer = Buffer.from(await upstream.arrayBuffer())

    const moodDir = sanitizePathSegment(mood) || 'misc'
    const baseName = filename
      ? path.basename(sanitizePathSegment(filename))
      : path.basename(new URL(mp3Url).pathname)
    const safeName = /\.mp3$/i.test(baseName) ? baseName : `${baseName}.mp3`

    const dir = path.join(mp.bgmDir(), moodDir)
    fs.mkdirSync(dir, { recursive: true })
    const destPath = path.join(dir, safeName)
    fs.writeFileSync(destPath, buffer)

    // index.json 갱신 (최신순 배열)
    const indexPath = path.join(mp.bgmDir(), 'index.json')
    let index = []
    if (fs.existsSync(indexPath)) {
      try { index = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) } catch {}
    }
    index.unshift({
      id: Date.now(),
      title: givenTitle || safeName.replace(/\.mp3$/i, ''),
      mood: moodDir,
      ...(Array.isArray(tags) && tags.length ? { tags } : {}),
      ...(license ? { license } : {}),
      sourceUrl: url,
      mp3Url,
      file: path.join('bgm', moodDir, safeName).replace(/\\/g, '/'),
      downloadedAt: new Date().toISOString(),
    })
    fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf-8')

    console.log(`[bgm-download] ${mp3Url} → ${destPath}`)
    res.json({ success: true, path: destPath })
  } catch (err) {
    console.error('[bgm-download]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/bgm-library — 다운로드된 BGM 목록(downloads/bgm/index.json) ──
// TrendRadar "BGM 레이더"로 검색·다운로드한 트랙을 메이킹 탭 BGM 패널이 고를 수 있게 노출.
app.get('/api/bgm-library', (_req, res) => {
  const indexPath = path.join(mp.bgmDir(), 'index.json')
  try {
    if (!fs.existsSync(indexPath)) return res.json({ tracks: [] })
    const index = JSON.parse(fs.readFileSync(indexPath, 'utf-8'))
    const tracks = (Array.isArray(index) ? index : [])
      .filter(t => t.file && fs.existsSync(mp.bgmFile(t.file)))
      .map(t => ({ ...t, file: path.relative(mp.DOWNLOADS, mp.bgmFile(t.file)).replace(/\\/g, '/') }))
    res.json({ tracks })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/bgm-remix — 라이브러리에 있는 두 BGM 트랙을 크로스페이드로 이어붙여
// 새 트랙 하나로 저장(가장 기본적인 형태 — 트랙별 시작초/길이 + 크로스페이드 길이만 지정).
// 2026-09-15, 사용자 요청: "CUT11/12용으로 만든 리믹스 같은 기술을 메이킹 탭에도 넣어달라".
// 결과물은 bgm/remix/ 아래 저장되고 index.json에 등록돼, 라이브러리 목록·making-bgm 적용에
// 다른 트랙과 똑같이 골라 쓸 수 있다.
// body: { trackA, startA?=0, durA, trackB, startB?=0, durB, crossfade?=1.5, filename }
//   trackA/trackB: bgm-library GET이 돌려주는 file 값("bgm/<mood>/<name>.mp3")
app.post('/api/bgm-remix', async (req, res) => {
  const { trackA, startA = 0, durA, trackB, startB = 0, durB, crossfade = 1.5, filename } = req.body || {}
  if (!trackA || !trackB || !durA || !durB) {
    return res.status(400).json({ error: 'trackA, durA, trackB, durB 필요' })
  }
  const pathA = mp.bgmFile(String(trackA).replace(/\\/g, '/').replace(/\.\.+/g, ''))
  const pathB = mp.bgmFile(String(trackB).replace(/\\/g, '/').replace(/\.\.+/g, ''))
  if (!fs.existsSync(pathA)) return res.status(404).json({ error: 'trackA 파일 없음', path: pathA })
  if (!fs.existsSync(pathB)) return res.status(404).json({ error: 'trackB 파일 없음', path: pathB })

  const safeName = path.basename(sanitizePathSegment(filename) || `remix_${Date.now()}`)
  const outName = /\.mp3$/i.test(safeName) ? safeName : `${safeName}.mp3`
  const dir = path.join(mp.bgmDir(), 'remix')
  fs.mkdirSync(dir, { recursive: true })
  const destPath = path.join(dir, outName)

  try {
    const { crossfadeTracks } = await import('./lib/bgmSelect.js')
    try {
      await crossfadeTracks({ pathA, startA, durA, pathB, startB, durB, crossfade, destPath })
    } catch (e) {
      console.error('[bgm-remix] ffmpeg:', e.message)
      return res.status(500).json({ error: 'ffmpeg 리믹스 실패' })
    }
    if (!fs.existsSync(destPath)) return res.status(500).json({ error: 'ffmpeg 리믹스 실패' })

    const outDur = await getMediaDuration(destPath).catch(() => null)
    const indexPath = path.join(mp.bgmDir(), 'index.json')
    let index = []
    if (fs.existsSync(indexPath)) { try { index = JSON.parse(fs.readFileSync(indexPath, 'utf-8')) } catch {} }
    index.unshift({
      id: Date.now(),
      title: outName.replace(/\.mp3$/i, ''),
      mood: 'remix',
      sourceUrl: null,
      mp3Url: null,
      file: path.join('bgm', 'remix', outName).replace(/\\/g, '/'),
      downloadedAt: new Date().toISOString(),
      remixOf: [trackA, trackB],
    })
    fs.writeFileSync(indexPath, JSON.stringify(index, null, 2), 'utf-8')

    console.log(`[bgm-remix] ${trackA} + ${trackB} → ${destPath} (${outDur?.toFixed?.(1)}s)`)
    res.json({ success: true, path: destPath, file: path.join('bgm', 'remix', outName).replace(/\\/g, '/'), duration: outDur })
  } catch (err) {
    console.error('[bgm-remix]', err.message)
    res.status(500).json({ error: err.message })
  }
})

// ── 시그니처 컷 레퍼런스(2026-10-10) — lib/signatureRefs.js 참조 ──────────────
// GET  목록 / POST 저장(또는 id 있으면 갱신) / DELETE 제거 / POST apply 는 v3 스크립트
// 스니펫(CH/LOOK_ID/SP/BEAT 줄)을 돌려줄 뿐 studio-state를 직접 건드리지 않는다.
app.get('/api/signature-refs', (_req, res) => {
  try { res.json({ signatures: listSignatures() }) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/signature-refs', (req, res) => {
  try { res.json({ ok: true, saved: saveSignature(req.body || {}) }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.delete('/api/signature-refs/:id', (req, res) => {
  try { deleteSignature(req.params.id); res.json({ ok: true }) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/signature-refs/apply', (req, res) => {
  try { res.json(applySignatureAsSnippet(req.body?.id)) }
  catch (err) { res.status(404).json({ error: err.message }) }
})

// ── 카메라 이동연출 레퍼런스(2026-11-08) — lib/cameraMoves.js 참조 ────────────
// 시그 레퍼런스와 동일 패턴(GET 목록/POST 저장/DELETE 제거)이지만 저장 축이 CH/LOOK/SP가
// 아니라 캐릭터·사건·의상과 무관한 "카메라 무브 자체" — build는 snippet이 아니라 완성된
// IP/VP까지 돌려준다(체인지·프리즈 build와 동일하게, studio-state는 직접 안 건드림).
app.get('/api/camera-moves', (_req, res) => {
  try { res.json({ techniques: listCameraMoves() }) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/camera-moves', (req, res) => {
  try { res.json({ ok: true, saved: saveCameraMove(req.body || {}) }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.delete('/api/camera-moves/:id', (req, res) => {
  try { deleteCameraMove(req.params.id); res.json({ ok: true }) }
  catch (err) { res.status(500).json({ error: err.message }) }
})
app.post('/api/camera-moves/build', (req, res) => {
  try { res.json(buildCameraMoveCut(req.body || {})) }
  catch (err) { res.status(400).json({ error: err.message }) }
})

// ── 컷 끼워넣기(2026-11-08) — 시그/체인지/프리즈/카메라 4모드 공유 "연결루트" ────────
// lib/insertCut.js 참조. commit:false(기본)면 디스크 안 건드리고 계획만 반환(미리보기),
// commit:true면 대본 번호 재배열+파일 이동+gpoints 이동까지 실제 실행.
app.post('/api/insert-cut', (req, res) => {
  const { episodeCode, afterCutNo, newCutBlockText, scriptFileName, commit } = req.body || {}
  try {
    const plan = insertCut({ episodeCode, afterCutNo, newCutBlockText, scriptFileName }, { dryRun: !commit })
    res.json({ ok: true, committed: !!commit, plan })
  } catch (err) {
    res.status(400).json({ error: err.message })
  }
})

// ── 체인지(트랜지션) 조합 생성기(2026-10-11) — lib/changeEffects.js 참조 ──────
// GET 옵션 목록(트리거/VFX/패션 Scene B 스타터) / POST build 는 리빌 컷 패치(imagePrompt·
// videoPrompt·subtitle·beat·audioNote)와 미리보기 시나리오를 돌려줄 뿐, studio-state는
// 프론트에서 UPDATE_CUT으로 반영(signature-refs와 동일 원칙 — 여기선 studio-state 안 건드림).
app.get('/api/change-combo/options', (_req, res) => {
  // 2026-10-13: 내장 프리셋 + 사용자가 추가한 커스텀 트리거/VFX를 합쳐서 반환(custom:true로 구분
  // 가능) — customChangePresets.js 참조. 순서 유지를 위해 커스텀은 항상 내장 뒤에 이어붙인다.
  res.json({
    triggers: [...TRIGGER_ACTIONS, ...listCustomTriggers()],
    vfx: [...VFX_PRESETS, ...listCustomVfx()],
    sceneBFashionPresets: SCENE_B_FASHION_PRESETS,
    lkSpaceCodes: LK_SPACE_CODES,
    lkSeasonCodes: LK_SEASON_CODES,
  })
})
// 커스텀 트리거/VFX 추가 — body: { nameKo, descKo?, en, icon? } / { nameKo, en, type? }
app.post('/api/change-combo/custom-trigger', (req, res) => {
  try { res.json({ ok: true, trigger: addCustomTrigger(req.body || {}) }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.post('/api/change-combo/custom-vfx', (req, res) => {
  try { res.json({ ok: true, vfx: addCustomVfx(req.body || {}) }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.delete('/api/change-combo/custom-trigger/:id', (req, res) => {
  try { deleteCustomTrigger(req.params.id); res.json({ ok: true }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})

// ── 스토리 아카이브 영구 저장소(2026-10-14) — lib/storyArchive.js 참조 ──────────
// type 쿼리로 필터: idea / series / benchmark
app.get('/api/story-archive', (req, res) => {
  try { res.json({ entries: listArchiveEntries(req.query.type) }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.post('/api/story-archive', (req, res) => {
  try { res.json({ ok: true, entry: saveArchiveEntry(req.body || {}) }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.delete('/api/story-archive/:id', (req, res) => {
  try { deleteArchiveEntry(req.params.id); res.json({ ok: true }) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
// 체인지 생성기 결과를 characters.json 의 캐릭터 룩(CA_BANK)으로 등록(2026-10-11, 성준님 설계:
// LK_{공간}_{계절}{번호}). file 은 비워도 됨 — G2 이미지가 아직 없으면 나중에 CA_BANK 화면에서
// 채운다. loadCharacters/saveCharacters 는 /api/characters 와 동일 함수(proxy.js:2198).
app.post('/api/characters/:id/looks', (req, res) => {
  try {
    // 2026-12-01: descEn/env/envEn/lighting/lightingEn 추가 — 체인지 생성기에서 대본의 SCENE_B를
    // 그대로 불러와 등록할 때(ChangeComboPanel) 영문 설명까지 같이 저장해, 나중에 이 룩을 다시
    // 꺼내 쓸 때 IP/VP용 영문 프롬프트를 다시 타이핑할 필요가 없게 한다. 전부 선택값 — 기존
    // 수동 등록(한글 desc만)도 그대로 동작.
    const { spaceCode, seasonCode, desc, descEn = '', env = '', envEn = '', lighting = '', lightingEn = '', file = '', season = '' } = req.body || {}
    const chars = loadCharacters()
    const c = chars[req.params.id]
    if (!c) return res.status(404).json({ error: `캐릭터 없음: ${req.params.id}` })
    c.looks = c.looks || {}
    const lookId = nextLookId(Object.keys(c.looks), spaceCode, seasonCode)
    c.looks[lookId] = {
      file, desc: desc || '', season,
      ...(descEn ? { descEn } : {}), ...(env ? { env } : {}), ...(envEn ? { envEn } : {}),
      ...(lighting ? { lighting } : {}), ...(lightingEn ? { lightingEn } : {}),
    }
    saveCharacters(chars)
    res.json({ ok: true, lookId, look: c.looks[lookId] })
  } catch (err) { res.status(400).json({ error: err.message }) }
})
app.post('/api/change-combo/build', (req, res) => {
  try {
    const { triggerId, vfxIndex, sceneA, sceneB, durationSec, beat, cpLine } = req.body || {}
    // 커스텀 트리거/VFX도 선택 가능해야 하므로 /options와 동일하게 내장+커스텀을 합쳐서 찾는다
    // (클라이언트의 vfxIndex는 /options가 내려준 합쳐진 배열 기준 인덱스).
    const trigger = [...TRIGGER_ACTIONS, ...listCustomTriggers()].find((t) => t.id === triggerId)
    const vfx = [...VFX_PRESETS, ...listCustomVfx()][vfxIndex]
    if (!trigger) return res.status(400).json({ error: `알 수 없는 triggerId: ${triggerId}` })
    if (!vfx) return res.status(400).json({ error: `알 수 없는 vfxIndex: ${vfxIndex}` })
    res.json(buildRevealCut({ trigger, vfx, sceneA, sceneB, durationSec, beat, cpLine }))
  } catch (err) { res.status(400).json({ error: err.message }) }
})
// 2026-10-15 — 프리즈 비트(돌발상황 정지) 전용 빌드 — buildRevealCut()과 달리 trigger/sceneB
// (의상 리빌) 없이 action(돌발상황 묘사)만 받는다. changeEffects.js 주석 참고.
app.post('/api/change-combo/build-freeze', (req, res) => {
  try {
    const { action, sceneA, durationSec, beat, cpLine, orbitDegrees, openOnCloseUp, techniqueRig } = req.body || {}
    res.json(buildFreezeBeatCut({ action, sceneA, durationSec, beat, cpLine, orbitDegrees, openOnCloseUp, techniqueRig }))
  } catch (err) { res.status(400).json({ error: err.message }) }
})
// 2026-10-22 4차 보완 — 프리즈 비트 "연출 기법 설정값"(불릿타임/3D패럴랙스 등) 프리셋 목록.
app.get('/api/change-combo/freeze-technique-presets', (req, res) => {
  res.json({ presets: FREEZE_TECHNIQUE_PRESETS })
})
// 2026-10-16 — 불릿타임 멀티앵글 키프레임 프롬프트 세트. LongTake AI Studio(성준님 자작 도구)의
// Gemini API 키프레임 렌더링이 무료 티어 할당량 0(RESOURCE_EXHAUSTED)이라 막혀서, API 과금 없이
// Gemini 앱(AI Pro 웹)에 수동으로 붙여넣을 각도별 프롬프트 텍스트만 생성한다 — 이미지 자체는
// 여기서 만들지 않는다(changeEffects.js buildFreezeKeyframeAngles() 참고).
app.post('/api/change-combo/build-freeze-keyframes', (req, res) => {
  try {
    const { action, sceneA, angles, techniqueRig } = req.body || {}
    res.json({ keyframes: buildFreezeKeyframeAngles({ action, sceneA, angles, techniqueRig }) })
  } catch (err) { res.status(400).json({ error: err.message }) }
})
// 2026-10-16 — 프리즈 비트 커스텀 사건 목록/추가. 내장 라이브러리(FREEZE_EVENT_LIBRARY, 클라이언트)는
// 코드에 고정, 사람이 직접 입력한 조합만 여기 누적 저장(customChangePresets.js 참고).
app.get('/api/change-combo/freeze-events', (req, res) => {
  res.json({ events: listCustomFreezeEvents() })
})
app.post('/api/change-combo/freeze-events', (req, res) => {
  try { res.json(addCustomFreezeEvent(req.body || {})) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.delete('/api/change-combo/freeze-events/:id', (req, res) => {
  deleteCustomFreezeEvent(req.params.id)
  res.json({ ok: true })
})
// 2026-10-22 — "추가할 수 있는 기능이 각 창마다 있어야겠다": 프리즈 비트 장소-1(일상)/
// 장소-2(번외) 리스트도 사건 리스트처럼 즉석 추가가 되게(customChangePresets.js 참고).
app.get('/api/change-combo/freeze-locations', (req, res) => {
  res.json({ locations: listCustomFreezeLocations() })
})
app.post('/api/change-combo/freeze-locations', (req, res) => {
  try { res.json(addCustomFreezeLocation(req.body || {})) }
  catch (err) { res.status(400).json({ error: err.message }) }
})
app.delete('/api/change-combo/freeze-locations/:id', (req, res) => {
  deleteCustomFreezeLocation(req.params.id)
  res.json({ ok: true })
})

// ── 연출기법 공통 레퍼런스 이미지(시그/체인지/프리즈) — 2026-10-16 ──────────────
// group: 'signature' | 'change' | 'freeze', key: 그 그룹 안 기법 항목 이름(예: 프리즈 사건
// nameKo, 시그 프리셋 name, 체인지 트리거 id). server/lib/directionRefs.js 참고.
app.get('/api/direction-refs', (req, res) => {
  const { group, key } = req.query
  if (!group) return res.status(400).json({ error: 'group 필요' })
  if (key) return res.json({ images: listRefImages(group, key) })
  res.json({ all: listAllRefs(group) })
})
app.post('/api/direction-refs/upload', (req, res) => {
  const { group, key, ext, caption } = req.query
  if (!group || !key) return res.status(400).json({ error: 'group, key 필요' })
  const safeExt = (String(ext || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').replace('jpeg', 'jpg')) || 'jpg'
  const chunks = []
  req.on('data', (c) => chunks.push(c))
  req.on('error', () => res.status(400).json({ error: '업로드 스트림 오류' }))
  req.on('end', () => {
    const buf = Buffer.concat(chunks)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })
    try {
      const rec = addRefImage(group, key, buf, safeExt, caption || '')
      res.json({ success: true, ...rec })
    } catch (err) { res.status(500).json({ error: err.message }) }
  })
})
app.delete('/api/direction-refs', (req, res) => {
  const { group, key, filename } = req.query
  if (!group || !key || !filename) return res.status(400).json({ error: 'group, key, filename 필요' })
  deleteRefImage(group, key, filename)
  res.json({ ok: true })
})
// 2026-10-22 4차 보완 — "이미지 먼저 등록, 설명은 나중에" 흐름: 업로드 직후 filename을 받아
// caption만 따로 채워 넣는다(파일 재업로드 없이).
// 2026-10-22 재재점검 — "기법 이름을 먼저 안 받고 이미지부터 등록"하려면, 임시 키(미분류)로
// 올려둔 걸 나중에 진짜 기법 이름으로 옮길 수 있어야 한다. newKey가 오면 먼저 실제 파일을
//옮기고(moveRefImage), 그 다음 caption을 반영한다.
app.patch('/api/direction-refs', (req, res) => {
  const { group, key, filename, caption, newKey } = req.body || {}
  if (!group || !key || !filename) return res.status(400).json({ error: 'group, key, filename 필요' })
  try {
    let rec
    if (newKey && newKey !== key) {
      rec = moveRefImage(group, key, filename, newKey)
      if (rec && caption !== undefined) rec = updateRefCaption(group, newKey, filename, caption)
    } else {
      rec = updateRefCaption(group, key, filename, caption)
    }
    if (!rec) return res.status(404).json({ error: '레코드 없음' })
    res.json({ success: true, ...rec })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/making-bgm — 메이킹 필름(ep{N}_making.mp4) 밑에 BGM 트랙을 깐다 ──
// body: { epNum, bgmFile('bgm/<mood>/<name>.mp3'), volume?=0.22, fadeOut?=2, duck?=true }
// duck=true면 sidechaincompress로 컷 자체 오디오(대사/나레이션)가 있을 때 BGM을 자동으로
// 눌러준다("컷별 볼륨 연출"의 1차 자동 버전). 결과: ep{N}_making_bgm.mp4 (원본 보존).
app.post('/api/making-bgm', async (req, res) => {
  const { epNum, bgmFile, volume = 0.22, fadeOut = 2, duck = true } = req.body || {}
  if (epNum == null || !bgmFile) return res.status(400).json({ error: 'epNum, bgmFile 필요' })

  const safeRel = String(bgmFile).replace(/\\/g, '/').replace(/\.\.+/g, '')
  const bgmPath = mp.bgmFile(safeRel)
  const makingDir = mp.makingDir(epNum)
  const inputPath  = path.join(makingDir, `ep${epNum}_making.mp4`)
  const outputPath = path.join(makingDir, `ep${epNum}_making_bgm.mp4`)

  if (!fs.existsSync(inputPath)) return res.status(404).json({ error: '메이킹 필름 없음 — 먼저 전체 조립을 실행하세요', path: inputPath })
  if (!fs.existsSync(bgmPath)) return res.status(404).json({ error: 'BGM 파일 없음', path: bgmPath })

  const vol = Math.max(0, Math.min(1, Number(volume) || 0.22))
  try {
    const dur = await getMediaDuration(inputPath)
    const fadeStart = Math.max(0, (dur || 0) - (Number(fadeOut) || 0))
    const bgChain = [
      `[1:a]volume=${vol}`,
      Number(fadeOut) > 0 ? `afade=t=out:st=${fadeStart.toFixed(2)}:d=${Number(fadeOut)}` : null,
      'aformat=sample_rates=44100:channel_layouts=stereo[bg]',
    ].filter(Boolean).join(',')

    const filter = duck
      ? `${bgChain};[0:a]aformat=sample_rates=44100:channel_layouts=stereo,asplit=2[v0][sc];` +
        `[bg][sc]sidechaincompress=threshold=0.02:ratio=8:attack=5:release=350[bgd];` +
        `[v0][bgd]amix=inputs=2:duration=first:dropout_transition=0[a]`
      : `${bgChain};[0:a]aformat=sample_rates=44100:channel_layouts=stereo[v0];` +
        `[v0][bg]amix=inputs=2:duration=first:dropout_transition=0[a]`

    const code = await new Promise((resolve) => {
      let errBuf = ''
      const proc = spawn('ffmpeg', [
        '-y', '-i', inputPath, '-stream_loop', '-1', '-i', bgmPath,
        '-filter_complex', filter,
        '-map', '0:v', '-map', '[a]',
        '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k',
        '-t', `${(dur || 0).toFixed(3)}`,
        outputPath,
      ], { windowsHide: true })
      proc.stderr.on('data', d => { errBuf += d.toString() })
      proc.on('close', c => { if (c !== 0) console.error('[making-bgm]', errBuf.slice(-500)); resolve(c) })
      proc.on('error', () => resolve(1))
    })
    if (code !== 0 || !fs.existsSync(outputPath)) {
      return res.status(500).json({ error: 'BGM 합성 실패 (ffmpeg)' })
    }
    const stat = fs.statSync(outputPath)
    res.json({ success: true, outputPath, sizeKB: Math.round(stat.size / 1024), duration: dur })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── /api/mcp/* — 원격 MCP 브리지 전용 (Cloudflare Tunnel 경유, Bearer 토큰 필요) ──
// Vercel(api/mcp.js)의 Streamable HTTP MCP 서버가 이 라우터를 호출한다.
// 로컬 프론트엔드(VideoTab 등)가 쓰는 /api/* 원본 엔드포인트는 그대로 무인증 유지.
function requireMcpAuth(req, res, next) {
  if (!MCP_BRIDGE_SECRET) {
    return res.status(503).json({ error: 'MCP_BRIDGE_SECRET 미설정 -- .env.local에 추가 후 서버 재시작 필요' })
  }
  const auth = req.headers['authorization'] || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  if (token !== MCP_BRIDGE_SECRET) return res.status(401).json({ error: 'unauthorized' })
  next()
}

async function selfFetch(pathAndQuery, opts) {
  const r = await fetch(`http://127.0.0.1:${PORT}${pathAndQuery}`, opts)
  const text = await r.text()
  let body
  try { body = JSON.parse(text) } catch { body = { raw: text } }
  return { status: r.status, body }
}

// run-flow는 SSE라 오래 열려있음 -- 첫 이벤트만 읽고 끊는다("SSE 스트림 대신 완료 여부만 반환" 원래 의도와 동일)
async function readFirstSSEEvent(pathAndQuery, opts) {
  try {
    const r = await fetch(`http://127.0.0.1:${PORT}${pathAndQuery}`, opts)
    const reader = r.body.getReader()
    const decoder = new TextDecoder()
    let buf = ''
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true })
      const idx = buf.indexOf('\n\n')
      if (idx !== -1) {
        const line = buf.slice(0, idx).split('\n').find(l => l.startsWith('data: '))
        reader.cancel().catch(() => {})
        if (line) return JSON.parse(line.slice(6))
        break
      }
    }
  } catch (err) {
    return { type: 'error', message: err.message }
  }
  return { type: 'error', message: '응답 스트림에서 이벤트를 읽지 못함' }
}

// 배열 인자로 spawn하여 셸 문자열 결합을 거치지 않는다(명령 인젝션 방지) —
// git commit -m 등 사용자 입력이 인자로 들어가는 도구는 반드시 이 헬퍼를 통해서만 실행한다.
function runCmdCapture(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, opts)
    let stdout = ''
    let stderr = ''
    proc.stdout?.on('data', d => { stdout += d.toString() })
    proc.stderr?.on('data', d => { stderr += d.toString() })
    proc.on('error', (err) => resolve({ code: 1, stdout, stderr: stderr + err.message }))
    proc.on('close', (code) => resolve({ code, stdout, stderr }))
  })
}

const mcpRouter = express.Router()
mcpRouter.use(requireMcpAuth)

// studio-state/list-episodes와 동일하게 파일을 직접 읽는다 -- 이전에는 selfFetch로
// 자기 자신에게 루프백 HTTP 요청을 보내는 방식이었는데, 터널을 통한 호출 시
// 이 추가 왕복에서 응답이 지연/누락되어 "The connector's server isn't responding"
// 오류가 발생했다.
mcpRouter.get('/trend-episodes', (_req, res) => {
  const savePath = mp.statePath('trend_episodes.json')
  try {
    if (!fs.existsSync(savePath)) return res.json({ entries: [] })
    const all = JSON.parse(fs.readFileSync(savePath, 'utf-8'))
    res.json({ entries: (Array.isArray(all) ? all : []).slice(0, 20) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

mcpRouter.post('/trend-to-episode', async (req, res) => {
  const { status, body } = await selfFetch('/api/trend-to-episode', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.body),
  })
  res.status(status).json(body)
})

// studio-secrets.json(API 키)은 절대 병합하지 않는 전용 핸들러 -- /api/studio-state와 달리 secrets 미포함
mcpRouter.get('/studio-state', (_req, res) => {
  const statePath = path.join(CODE_ROOT, 'studio-state.json')
  try {
    const state = fs.existsSync(statePath) ? JSON.parse(fs.readFileSync(statePath, 'utf-8')) : {}
    res.json(state)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

mcpRouter.post('/run-flow', async (req, res) => {
  const ev = await readFirstSSEEvent('/api/run-flow', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.body),
  })
  res.json(ev)
})

mcpRouter.post('/generate-srt', async (req, res) => {
  const { status, body } = await selfFetch('/api/generate-srt', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.body),
  })
  res.status(status).json(body)
})

mcpRouter.post('/concat-video', async (req, res) => {
  const { status, body } = await selfFetch('/api/concat-video', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.body),
  })
  res.status(status).json(body)
})

// mcp-server.js가 직접 fs로 읽던 것을 서버 엔드포인트로 이전 (Vercel에서도 쓸 수 있도록)
mcpRouter.get('/list-episodes', (_req, res) => {
  const statePath = path.join(CODE_ROOT, 'studio-state.json')
  if (!fs.existsSync(statePath)) return res.json({ episodes: [] })
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))
    const episodes = Object.values(state.episodes || {}).map(ep => {
      const e = ep.episode || {}
      return {
        id: ep.id,
        contentType: e.contentType || '?',
        number: e.number || 1,
        title: e.title || '제목 없음',
        cutCount: (ep.cuts || []).length,
        isActive: ep.id === state.activeEpisodeId,
      }
    })
    res.json({ episodes })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// GET /api/mcp/video-checklist?episodeId= — G4(영상) 진행 현황 (에이전트 리더 모니터링용).
// 지금은 영상이 수동 제작(a안)이라 "무엇을 만들어야 하는지 + 무엇이 올라왔는지"를 보여준다.
// videoSource 는 현재 전부 'manual' — 나중에 Veo API 자동화가 붙으면 'veo-api' 등이 섞인다.
mcpRouter.get('/video-checklist', (req, res) => {
  const { episodeId } = req.query
  try {
    const state = loadStudioState()
    const ep = episodeId ? getEpisodeOrThrow(state, episodeId) : state.episodes?.[state.activeEpisodeId]
    if (!ep) return res.status(404).json({ error: '에피소드를 찾을 수 없습니다' })
    const epId = ep.id
    const epNum = ep.episode?.number
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    const gData = loadGpointsFile()[episodeCode] || {}
    const videoDir = mp.videoDir(epNum)
    const imgDir = mp.imagesDir(epNum)
    const audioDir = mp.audioDir(epNum)
    const ls = d => { try { return fs.readdirSync(d) } catch { return [] } }
    const vFiles = ls(videoDir), iFiles = ls(imgDir)
    let manifest = {}
    try { manifest = JSON.parse(fs.readFileSync(path.join(videoDir, '.motion-manifest.json'), 'utf-8')) || {} } catch { /* 없음 */ }

    const cuts = (ep.cuts || []).slice().sort((a, b) => a.no - b.no).map(c => {
      const p = String(c.no).padStart(2, '0')
      const g = gData[`cut_${c.no}`] || {}
      const mode = serverCutVideoMode(c, ep.episode)
      const savedFile = vFiles.find(f => new RegExp(`^cut_${p}(_final|_overlay)?\\.mp4$`, 'i').test(f)) || null
      const hasImage = !!(g.selectedImage || iFiles.find(f => new RegExp(`^cut_${p}(_[a-z0-9]{1,2})?\\.(jpe?g|png|webp)$`, 'i').test(f)))
      return {
        no: c.no,
        cutType: c.cutType || 'YEORI',
        videoMode: mode,                       // veo | motion | still
        needsVideo: mode === 'veo' && !['GRAPHIC', 'CAPCUT'].includes(c.cutType),
        videoPrompt: ensureDialogueInVP({
          videoPrompt: c.vp?.trim() || c.videoPrompt?.trim() || '',
          dialogue: c.dialogue, narration: c.narration, duration: c.duration || c.sec, cutType: c.cutType,
          segments: c.segments, segTiming: c.segTiming, segPrompts: c.segPrompts,
        }),
        segClipPrompts: Array.isArray(c.segments) ? c.segments.map((_, i) => buildSegClipPrompt(c, i)) : null,
        durationTarget: serverCutTargetDuration(c),
        hasImage,                              // 시작 프레임 준비됨
        hasAudio: fs.existsSync(path.join(audioDir, `cut_${p}.mp3`)),
        hasVideo: !!savedFile,
        savedFile,
        videoSource: savedFile ? (manifest[String(c.no)]?.method || 'manual') : null,
        g2: !!g.g2, g4: !!g.g4,
      }
    })
    const need = cuts.filter(c => c.needsVideo)
    res.json({
      episode: { code: episodeCode, title: ep.episode?.title, number: epNum },
      policy: serverVideoPolicy(ep.episode),
      videoDir,
      uploadEndpoint: 'POST /api/upload-cut-video?epNum&cutNo&trimTo&keepAudio=1',
      summary: {
        total: cuts.length,
        needVideo: need.length,
        videoDone: need.filter(c => c.hasVideo).length,
        readyToShoot: need.filter(c => !c.hasVideo && c.hasImage).length,   // 이미지 있어 바로 제작 가능
        blockedNoImage: need.filter(c => !c.hasVideo && !c.hasImage).map(c => c.no),
        g4Approved: cuts.filter(c => c.g4).length,
      },
      cuts,
    })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// MCP(에이전트)용 이미지 파일명 일괄 정리 — 활성 에피소드 기준, 에피소드에 없는 컷 번호는 스킵
mcpRouter.post('/import-cut-images', (req, res) => {
  const { episodeId } = req.body || {}
  try {
    const state = loadStudioState()
    const ep = episodeId ? getEpisodeOrThrow(state, episodeId) : state.episodes?.[state.activeEpisodeId]
    if (!ep) return res.status(404).json({ error: '에피소드를 찾을 수 없습니다' })
    const r = normalizeCutImages(ep.episode?.number, { validCutNos: (ep.cuts || []).map(c => c.no) })
    res.json({ success: true, episode: resolveEpisodeCode(ep.episode, ep.id), ...r })
  } catch (e) { res.status(e.statusCode || 500).json({ error: e.message }) }
})

// ── 컷 번호 재정렬 (1..N 순차) ──────────────────────────────────
// cuts 배열 순서 = 시퀀스. no/id 를 배열순서 1..N 로 재부여하고, 연동된 것 전부 이동:
//   생성 파일(02_images/03_audio/05_video/deliverables 의 cut_NN*), gpoints 키,
//   ttsTabState/videoTabState/studioTabState 의 cut-id 키, scene/action 텍스트의 "CUT N" 참조.
// dryRun(기본): 매핑표만. apply:true 여야 실제 변경.
function renumberEpisodeCuts(state, ep, { apply = false } = {}) {
  const epNum = ep.episode?.number
  const episodeCode = resolveEpisodeCode(ep.episode, ep.id)
  const cuts = ep.cuts || []

  // 매핑: 배열 index → { old, new }
  const map = {}          // oldNo(str) → newNo(int)
  const plan = cuts.map((c, i) => {
    const oldNo = c.no
    const newNo = i + 1
    map[String(oldNo)] = newNo
    return { index: i, oldNo, newNo, changed: String(oldNo) !== String(newNo) }
  })
  const anyChange = plan.some(p => p.changed)

  const pad = (n) => String(n).padStart(2, '0')
  const dirs = [mp.imagesDir(epNum), mp.audioDir(epNum), mp.videoDir(epNum), mp.deliverablesDir(epNum)]
  const FILE_RE = /^cut_(\d+)(.*)$/i

  // 파일 rename 계획
  const fileOps = []
  for (const dir of dirs) {
    let files = []
    try { files = fs.readdirSync(dir) } catch { continue }
    for (const f of files) {
      const m = f.match(FILE_RE)
      if (!m) continue
      const newNo = map[String(parseInt(m[1], 10))]
      if (newNo == null) continue
      const to = `cut_${pad(newNo)}${m[2]}`
      if (to !== f) fileOps.push({ dir, from: f, to })
    }
  }

  // 텍스트 "CUT N" 참조 치환기
  const fixText = (s) => typeof s === 'string'
    ? s.replace(/CUT\s*(\d+)/gi, (mm, n) => (map[n] != null ? `CUT ${map[n]}` : mm))
    : s

  const keyRemapCount = { gpoints: 0, tts: 0, video: 0, studio: 0 }
  const remapObjKeys = (obj, keyFn) => {
    if (!obj || typeof obj !== 'object') return obj
    const out = {}
    for (const [k, v] of Object.entries(obj)) out[keyFn(k)] = v
    return out
  }
  const idKeyFn = (k) => k.replace(/^cut-(\d+)(.*)$/, (mm, n, rest) => (map[n] != null ? `cut-${map[n]}${rest}` : mm))
  const gpKeyFn = (k) => k.replace(/^cut_(\d+)$/, (mm, n) => (map[n] != null ? `cut_${map[n]}` : mm))

  if (!apply) {
    return {
      applied: false, anyChange, episodeCode,
      mapping: plan,
      fileRenames: fileOps.map(o => `${path.basename(o.dir)}/${o.from} → ${o.to}`),
      note: anyChange ? 'apply:true 로 실제 적용' : '이미 1..N 순차 — 변경 없음',
    }
  }

  // ── 실제 적용 ──
  // 1) 파일: 2단계(temp) rename 으로 충돌 방지
  const renamed = []
  for (const o of fileOps) {
    const tmp = path.join(o.dir, `__RENUM__${o.to}`)
    fs.renameSync(path.join(o.dir, o.from), tmp)
    o._tmp = tmp
  }
  for (const o of fileOps) {
    fs.renameSync(o._tmp, path.join(o.dir, o.to))
    renamed.push(`${path.basename(o.dir)}/${o.from} → ${o.to}`)
  }

  // 2) cuts: no / id / 텍스트
  cuts.forEach((c, i) => {
    c.no = i + 1
    if (typeof c.id === 'string' && /^cut-\d+$/.test(c.id)) c.id = `cut-${i + 1}`
    if (c.scene) c.scene = fixText(c.scene)
    if (c.action) c.action = fixText(c.action)
    if (c.cutTitle) c.cutTitle = fixText(c.cutTitle)
  })

  // 3) tab state 키
  if (state.ttsTabState) {
    for (const f of ['voiceTabs', 'tracks', 'audioUrls', 'audioTexts', 'g3Confirmed', 'mergedUrls']) {
      if (state.ttsTabState[f]) { state.ttsTabState[f] = remapObjKeys(state.ttsTabState[f], idKeyFn); keyRemapCount.tts++ }
    }
    if (state.ttsTabState.activeVoiceTab) state.ttsTabState.activeVoiceTab = remapObjKeys(state.ttsTabState.activeVoiceTab, idKeyFn)
    if (typeof state.ttsTabState.activeVoiceTab === 'string') state.ttsTabState.activeVoiceTab = idKeyFn(state.ttsTabState.activeVoiceTab)
  }
  if (state.videoTabState) {
    for (const f of ['videoClips', 'g4Approved', 'subtitles']) {
      if (state.videoTabState[f]) { state.videoTabState[f] = remapObjKeys(state.videoTabState[f], idKeyFn); keyRemapCount.video++ }
    }
    if (typeof state.videoTabState.selectedCutId === 'string') state.videoTabState.selectedCutId = idKeyFn(state.videoTabState.selectedCutId)
  }
  if (state.studioTabState?.imageRatio) {
    state.studioTabState.imageRatio = remapObjKeys(state.studioTabState.imageRatio, idKeyFn)
    keyRemapCount.studio++
  }

  // 4) gpoints.json
  try {
    const gpPath = mp.statePath('gpoints.json')
    const gp = JSON.parse(fs.readFileSync(gpPath, 'utf-8'))
    if (gp[episodeCode]) {
      gp[episodeCode] = remapObjKeys(gp[episodeCode], gpKeyFn)
      // selectedImage 파일명도 새 번호로
      for (const [, v] of Object.entries(gp[episodeCode])) {
        if (v?.selectedImage) v.selectedImage = v.selectedImage.replace(FILE_RE, (mm, n, rest) => {
          const nn = map[String(parseInt(n, 10))]; return nn != null ? `cut_${pad(nn)}${rest}` : mm
        })
      }
      fs.writeFileSync(gpPath, JSON.stringify(gp, null, 2), 'utf-8')
      keyRemapCount.gpoints = Object.keys(gp[episodeCode]).length
    }
  } catch (e) { /* gpoints 없으면 스킵 */ }

  // 5) studio-state 저장
  saveStudioState(state)

  return {
    applied: true, anyChange, episodeCode,
    mapping: plan.filter(p => p.changed),
    filesRenamed: renamed,
    keyRemapCount,
    note: 'edit_meta 는 다음 studio_run_g5 에서 재생성됨. 브라우저 열려있으면 새로고침 필요.',
  }
}

mcpRouter.post('/renumber-cuts', (req, res) => {
  const { episodeId, apply } = req.body || {}
  try {
    const state = loadStudioState()
    const ep = episodeId ? getEpisodeOrThrow(state, episodeId) : state.episodes?.[state.activeEpisodeId]
    if (!ep) return res.status(404).json({ error: '에피소드를 찾을 수 없습니다' })
    if (apply === true) requireActiveEpisode(state, ep.id)
    res.json({ success: true, ...renumberEpisodeCuts(state, ep, { apply: apply === true }) })
  } catch (e) { res.status(e.statusCode || 500).json({ error: e.message }) }
})

mcpRouter.post('/export-pipeline', (req, res) => {
  const { episodeId } = req.body || {}
  const statePath = path.join(CODE_ROOT, 'studio-state.json')
  if (!fs.existsSync(statePath)) return res.status(404).json({ error: 'studio-state.json 없음' })
  try {
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))
    const ep = state.episodes?.[episodeId]
    if (!ep) return res.status(404).json({ error: `에피소드 ID ${episodeId} 없음` })
    // 이전엔 studio-state.json의 존재하지 않는 state.gData를 읽어서 항상 빈 값이었던
    // 버그가 있었음(클라이언트가 gData를 studio-state.json에 쓴 적이 없음) — 실제
    // g포인트 저장소(downloads/gpoints.json, 에피소드 코드로 중첩됨)를 읽도록 수정.
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const gData = loadGpointsFile()[episodeCode] || {}
    const approvedCuts = (ep.cuts || []).filter(c => gData[`cut_${c.no}`]?.g1)
    if (!approvedCuts.length) return res.status(400).json({ error: 'G1 승인된 컷이 없습니다' })

    const getFlags = c => {
      switch (c.cutType || 'YEORI') {
        case 'BROLL':   return { run_g2:true,  run_g3:true,  g3_track:'나레이션', run_g4:true,  run_g5:true }
        case 'PIP':     return { run_g2:true,  run_g3:true,  g3_track:'대사',    run_g4:true,  run_g5:true, ...(parseInt(c.pipTarget)>0 ? {pip_target:parseInt(c.pipTarget)} : {}) }
        case 'GRAPHIC': return { run_g2:false, run_g3:true,  g3_track:'나레이션', run_g4:false, run_g5:true, g5_tool:'browser_record', ...(c.graphicTool ? {graphic_tool:c.graphicTool} : {}) }
        case 'CAPCUT':  return { run_g2:false, run_g3:false, run_g4:false, run_g5:true, g5_tool:'capcut_only' }
        default:        return { run_g2:true,  run_g3:true,  g3_track:'대사',    run_g4:true,  g4_mode:'lipsync', run_g5:true }
      }
    }

    const pipeline = approvedCuts.map(c => ({ no: c.no, imagePrompt: c.imagePrompt || '', ...getFlags(c) }))
    const savePath = mp.statePath('pipeline_export.json')
    fs.writeFileSync(savePath, JSON.stringify(pipeline, null, 2), 'utf-8')

    res.json({ success: true, savePath, pipeline })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── G1~G5 스튜디오 자동화 오케스트레이션 (Claude MCP가 직접 호출) ──────────
// gpoints.json은 에피소드로 구분되지 않고 cut_N 키 하나만 쓰므로(studio 브라우저와
// 동일한 제약), studio-set-episode로 대상 에피소드를 studio-state.json의 최상위
// (episode/cuts/activeEpisodeId)로 먼저 옮긴 뒤 이후 단계를 진행하는 것을 전제로 한다.
const STUDIO_STATE_PATH = path.join(CODE_ROOT, 'studio-state.json')
const GPOINTS_PATH = mp.statePath('gpoints.json')
const DEFAULT_YEORI_VOICE_ID = 'RmYuvmCbqOMBJxDLW4k8'

// ── 그래픽 카드 템플릿 디자인 설정(크기·위치·색상) — 메이킹 탭에서 수정 ──────────
// graphicTemplates.js의 layout/colors는 코드에 박힌 "기본값"이고, 여기(JSON 파일)는
// 사람이 메이킹 탭에서 저장한 "덮어쓰기 값"이다. 파일로 분리해둔 이유: 코드(server/*.js)는
// 고쳐도 떠있는 proxy.js 프로세스가 재시작 전까지 반영 안 되지만([[feedback_node_server_needs_restart_after_edit]]
// 패턴, 2026-11-21 P05 그래픽 작업 중 실측), 이 파일은 매 요청마다 fs.readFileSync로
// 새로 읽으므로 서버 재시작 없이 바로 반영된다 — "메이킹 탭에서 저장 → 즉시 화면 반영"을
// 만족시키려면 이 분리가 필수.
const GRAPHIC_SETTINGS_PATH = mp.statePath('graphicTemplateSettings.json')
function loadGraphicSettings() {
  if (!fs.existsSync(GRAPHIC_SETTINGS_PATH)) return {}
  try { return JSON.parse(fs.readFileSync(GRAPHIC_SETTINGS_PATH, 'utf-8')) } catch { return {} }
}
function saveGraphicSettings(data) {
  fs.mkdirSync(path.dirname(GRAPHIC_SETTINGS_PATH), { recursive: true })
  fs.writeFileSync(GRAPHIC_SETTINGS_PATH, JSON.stringify(data, null, 2), 'utf-8')
}
// 템플릿 기본값(graphicTemplates.js) 위에 사람이 저장한 덮어쓰기 값을 얹어 "지금 실제로
// 쓰일 값"을 만든다. type+style 조합으로 저장(스타일별로 다르게 조절 가능).
// ── 컷별 배경 이미지(검색/업로드/URL) — 메이킹 탭 "🖼 배경 이미지" 패널 ──────────
// 위 설정(layout/colors)은 템플릿·스타일 단위로 공유되지만, 배경 이미지는 컷마다 다르므로
// 에피소드 코드+컷 번호로 따로 저장한다.
const GRAPHIC_BG_PATH = mp.statePath('graphicCutBackgrounds.json')
function loadGraphicBackgrounds() {
  if (!fs.existsSync(GRAPHIC_BG_PATH)) return {}
  try { return JSON.parse(fs.readFileSync(GRAPHIC_BG_PATH, 'utf-8')) } catch { return {} }
}
function saveGraphicBackgrounds(data) {
  fs.mkdirSync(path.dirname(GRAPHIC_BG_PATH), { recursive: true })
  fs.writeFileSync(GRAPHIC_BG_PATH, JSON.stringify(data, null, 2), 'utf-8')
}
function getCutBackground(episodeCode, cutNo) {
  return loadGraphicBackgrounds()?.[episodeCode]?.[`cut_${cutNo}`] || null
}

function effectiveTemplateConfig(type, style) {
  const tmpl = TEMPLATES[type]
  if (!tmpl) return { layout: {}, colors: {} }
  const styleKey = style && tmpl.styles[style] ? style : Object.keys(tmpl.styles)[0]
  const baseColors = tmpl.styles[styleKey]?.colors || {}
  const baseLayout = tmpl.layout || {}
  const saved = loadGraphicSettings()?.[type]?.[styleKey] || {}
  return {
    styleKey,
    layout: { ...baseLayout, ...(saved.layout || {}) },
    colors: { ...baseColors, ...(saved.colors || {}) },
  }
}

function loadStudioState() {
  return fs.existsSync(STUDIO_STATE_PATH) ? JSON.parse(fs.readFileSync(STUDIO_STATE_PATH, 'utf-8')) : {}
}

// 수동으로 고정한 필드("overrides")는 자동화(run-making/pipeline-leader)나 옛 브라우저 탭의
// 통짜 저장이 덮어쓰지 못하게 지켜준다. cut.overrides = { [field]: {value, at, reason} } —
// 저장 직전에 디스크의 override가 들어오는 값과 같거나 더 최신이면 그 값을 강제로 되살린다.
// (2026-09-20, 사용자 요청: "수동 조정을 로그로 남겨서 자동화 흐름이 존중하게 하자" — 컷
// 시간을 손으로 조정할 때마다 run-making/pipeline-leader나 오래된 탭의 자동저장이 며칠째
// 반복해서 되돌리는 사고가 있었음, 이 가드가 근본 해결책.)
const OVERRIDABLE_CUT_FIELDS = ['duration', 'segments', 'narration', 'dialogue', 'imagePrompt', 'videoPrompt', 'segPrompts', 'directionNote', 'register']
function enforceManualOverrides(incomingState) {
  try {
    if (!fs.existsSync(STUDIO_STATE_PATH)) return incomingState
    const onDisk = JSON.parse(fs.readFileSync(STUDIO_STATE_PATH, 'utf-8'))
    for (const epId of Object.keys(incomingState.episodes || {})) {
      const incomingCuts = incomingState.episodes[epId]?.cuts
      const onDiskCuts = onDisk.episodes?.[epId]?.cuts
      if (!Array.isArray(incomingCuts) || !Array.isArray(onDiskCuts)) continue
      for (const inCut of incomingCuts) {
        const diskCut = onDiskCuts.find(c => c.no === inCut.no)
        if (!diskCut?.overrides) continue
        for (const field of OVERRIDABLE_CUT_FIELDS) {
          const diskOv = diskCut.overrides[field]
          if (!diskOv) continue
          const inOv = inCut.overrides?.[field]
          const diskAt = Date.parse(diskOv.at || '') || 0
          const inAt = Date.parse(inOv?.at || '') || 0
          // 엄격히 "더 최신"일 때만 통과 — 같은 시각이면 들어오는 쪽이 override 객체는 그대로
          // 베껴왔으면서 실제 필드값만 슬쩍 다르게 보낸(오래된 탭의 낡은 값을 그대로 실어보낸)
          // 경우이므로 신뢰하지 않는다.
          const valuesMatch = JSON.stringify(inOv?.value) === JSON.stringify(inCut[field]) // 배열/객체 필드(segPrompts 등) 대비 깊은 비교
          if (inAt > diskAt && valuesMatch) continue
          inCut[field] = diskOv.value
          inCut.overrides = { ...(inCut.overrides || {}), [field]: diskOv }
        }
      }
    }
    // 최상위 cuts는 episodes[activeId].cuts와 항상 동기화되므로 보정 결과도 그대로 반영
    if (incomingState.activeEpisodeId && Array.isArray(incomingState.cuts)) {
      incomingState.cuts = incomingState.episodes?.[incomingState.activeEpisodeId]?.cuts || incomingState.cuts
    }
  } catch { /* 보호 로직 자체가 실패해도 저장을 막지는 않음 */ }
  return incomingState
}

function saveStudioState(state) {
  // 브라우저(AppContext.jsx의 MARK_SAVED)는 저장할 때마다 savedAt을 직접 찍는데, MCP/에이전트
  // 리더/파이프라인 경로(이 함수)는 그동안 안 찍고 있었음 — smart-sync-state.ps1이 PC간 동기화를
  // 정확히 이 필드로 "최신 쪽" 판단하므로, 여기서 안 찍으면 MCP로만 만든 변경이 사람이 브라우저에서
  // 한 번도 저장 안 누르면 "최신"으로 인식 안 돼서 나중에 오래된 클라우드 사본에 덮어써질 위험이 있었음
  // (2026-08-15 발견). 브라우저 저장 경로(POST /api/studio-state)는 이 함수를 안 거치고 클라이언트가
  // 보낸 savedAt을 그대로 쓰므로 여기서 건드리지 않는다.
  state.savedAt = new Date().toISOString()
  // 최상위 cuts(작업 중인 배열)를 activeEpisodeId의 nested 스냅샷(episodes[id].cuts)에도
  // 동기화 — 이 함수(MCP/서버 경로)로 top-level만 고치고 nested를 안 건드리면 Field Gate가
  // 계속 옛 데이터를 보여주는 문제가 반복 발견됨(2026-09-16). 안전망으로 항상 맞춰둔다.
  if (state.activeEpisodeId && state.episodes?.[state.activeEpisodeId] && Array.isArray(state.cuts)) {
    state.episodes[state.activeEpisodeId].cuts = state.cuts
  }
  enforceManualOverrides(state)
  fs.writeFileSync(STUDIO_STATE_PATH, JSON.stringify(state, null, 2), 'utf-8')
}
// v2(2026-08-02): { cut_N: {...} } 평면 구조 -> { [episodeCode]: { cut_N: {...} } } 중첩
// 구조로 변경(에피소드 구분이 없어 서로 다른 에피소드의 같은 컷 번호가 덮어쓰던 문제
// 수정). 기존 평면 데이터는 어느 에피소드 것인지 알 길이 없으므로 유실 방지 차원에서
// "_LEGACY" 키 밑에 통째로 보존만 하고 더 이상 읽지는 않는다.
const GPOINTS_LEGACY_KEY = '_LEGACY'
function isLegacyFlatGpoints(data) {
  return Object.keys(data).some(k => /^cut_\d+$/.test(k))
}
function loadGpointsFile() {
  if (!fs.existsSync(GPOINTS_PATH)) return {}
  const raw = JSON.parse(fs.readFileSync(GPOINTS_PATH, 'utf-8'))
  if (!isLegacyFlatGpoints(raw)) return raw
  const migrated = { [GPOINTS_LEGACY_KEY]: raw }
  saveGpointsFile(migrated)
  return migrated
}
function saveGpointsFile(data) {
  fs.mkdirSync(path.dirname(GPOINTS_PATH), { recursive: true })
  fs.writeFileSync(GPOINTS_PATH, JSON.stringify(data, null, 2), 'utf-8')
}

// ── 코드 작업 큐 — claude.ai가 queue_code_task로 등록 → 스튜디오 UI(TaskQueueTab)에서
// 사람이 승인/거절 → 승인된 항목은 Claude Code 세션이 주기적으로 큐 파일을 직접
// 읽고 처리한다(같은 PC 안이라 HTTP 왕복 불필요). status: pending/approved/rejected/
// done/failed.
const TASK_QUEUE_PATH = mp.statePath('code-task-queue.json')
function loadTaskQueue() {
  if (!fs.existsSync(TASK_QUEUE_PATH)) return []
  try {
    const raw = JSON.parse(fs.readFileSync(TASK_QUEUE_PATH, 'utf-8'))
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}
function saveTaskQueue(tasks) {
  fs.mkdirSync(path.dirname(TASK_QUEUE_PATH), { recursive: true })
  fs.writeFileSync(TASK_QUEUE_PATH, JSON.stringify(tasks, null, 2), 'utf-8')
}

// GET /api/episode-video-status — 에피소드의 컷별 cut_NN.mp4 존재 여부(제작완료 뱃지용).
// buildStudioStatusPayload()가 이미 계산하는 hasVideo(파일 존재 여부 실시간 확인, 별도
// 플래그 저장 없음)를 그대로 재사용 — MakingTab.jsx/EpisodeInfoSidebar.jsx가 브라우저에서
// 인증 없이 부르는 용도라 mcpRouter(Bearer 인증) 대신 일반 라우트로 둔다.
app.get('/api/episode-video-status', (req, res) => {
  const { epNum } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const { epId } = findEpisodeByNumOrThrow(epNum)
    const payload = buildStudioStatusPayload(epId)
    const videoByCut = {}
    payload.cuts.forEach(c => { videoByCut[c.no] = c.hasVideo })
    // finalByCut: 최종 영상 조립이 실제로 쓸 파일(메이킹 탭 자막·말풍선본 포함) — 컷 카드의
    // "이 컷의 최종 결과" 미리보기와 배지가 이걸 본다(탭마다 다른 파일을 보여주던 문제 방지).
    const finalByCut = {}
    const vdir = mp.videoDir(epNum)
    payload.cuts.forEach(c => {
      const pk = mp.pickCutSource(vdir, c.no)
      if (!pk.path) return
      const st = fs.statSync(pk.path)
      finalByCut[c.no] = { file: path.basename(pk.path), derived: pk.derived, mtimeMs: Math.round(st.mtimeMs) }
    })
    res.json({ videoByCut, finalByCut })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// GET /api/episode-making-status — 리더 대시보드 "메이킹" 위젯용. 메이킹 유형
// (GRAPHIC/BROLL/CAPCUT) 컷의 제작 현황을 buildStudioStatusPayload에서 뽑아 브라우저에
// 인증 없이 넘긴다(episode-video-status와 같은 취지).
const MAKING_CUT_TYPES = new Set(['GRAPHIC', 'BROLL', 'CAPCUT'])
app.get('/api/episode-making-status', (req, res) => {
  const { epNum } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const { epId } = findEpisodeByNumOrThrow(epNum)
    const payload = buildStudioStatusPayload(epId)
    const cuts = payload.cuts
      .filter(c => MAKING_CUT_TYPES.has((c.cutType || '').toUpperCase()))
      .map(c => ({
        no: c.no,
        cutType: c.cutType,
        hasVideo: c.hasVideo,
        g4: !!c.g4,
        review: c.review?.status || null,   // approved | rejected | pending | null
        overlay: !!c.making?.overlay,
        method: c.making?.method || null,
        motion: c.making?.motion || null,
        producedAt: c.making?.producedAt || null,
        dirtyVsAssemble: !!c.making?.dirtyVsAssemble,
      }))
    res.json({
      total: cuts.length,
      done: cuts.filter(c => c.hasVideo).length,
      approved: cuts.filter(c => c.g4).length,
      rejected: cuts.filter(c => c.review === 'rejected').length,
      overlay: cuts.filter(c => c.overlay).length,
      dirty: cuts.filter(c => c.dirtyVsAssemble).length,
      cuts,
    })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// GET /api/cut-timing — "컷 싱크" 패널용. 컷별 영상/음성 실측 길이(ffprobe)와 차이,
// 그리고 처방(영상 재생성 / TTS 배속 / 여운 수용)을 계산해 넘긴다.
//   delta = audioDur - videoDur  (양수 = 음성이 더 김 = 영상이 짧음)
const SYNC_TOLERANCE = 0.4   // 이 이내면 정합으로 간주(초)
// ov: reel-overrides의 이 컷 패치({duration, ...}) — studio-state(c.duration)는 브라우저
// 자동저장이 덮어쓸까봐 안 고치고 reel-overrides 전용 파일에만 길이를 고치는 경우가 있어서
// (2026-10-10, R07 컷3·5 10초 실측), override.duration을 studio-state 값보다 먼저 본다.
function serverCutTargetDuration(c, ov) {
  const overridden = Number(ov?.duration)
  if (overridden > 0) return overridden
  const explicit = Number(c.sec) || Number(c.duration)
  if (explicit > 0) return explicit
  const txt = String(c.script || c.text || c.narration || c.dialogue || '').replace(/\s/g, '')
  return txt ? Math.max(4, Math.round((txt.length / 300) * 60)) : 5
}
app.get('/api/cut-timing', async (req, res) => {
  const { epNum } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const { ep, epId } = findEpisodeByNumOrThrow(epNum)
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    const reelOv = loadReelOverrides(episodeCode)
    const cuts = (ep.cuts || []).slice().sort((a, b) => a.no - b.no)
    const videoDir = mp.videoDir(epNum)
    const audioDir = mp.audioDir(epNum)

    const out = []
    for (const c of cuts) {
      const p = String(c.no).padStart(2, '0')
      const overlayMp4 = path.join(videoDir, `cut_${p}_overlay.mp4`)
      const baseMp4 = path.join(videoDir, `cut_${p}.mp4`)
      const mp4 = isFreshDerivative(overlayMp4, baseMp4) ? overlayMp4 : (fs.existsSync(baseMp4) ? baseMp4 : null)
      const mp3 = path.join(audioDir, `cut_${p}.mp3`)
      const hasMp3 = fs.existsSync(mp3)

      const videoDur = mp4 ? await getMediaDuration(mp4) : null
      const audioDur = hasMp3 ? await getMediaDuration(mp3) : null
      const targetDur = serverCutTargetDuration(c, reelOv[String(c.no)])
      const hasText = !!(String(c.dialogue || '').trim() || String(c.narration || '').trim())

      let status, delta = null, suggestSpeed = null, suggestVideoDur = null
      if (!mp4) status = 'no-video'
      else if (hasText && !hasMp3) status = 'no-audio'
      else if (!hasText) status = 'no-text'          // 자막 없는 컷 — 싱크 대상 아님
      else {
        delta = +(audioDur - videoDur).toFixed(2)
        if (Math.abs(delta) <= SYNC_TOLERANCE) status = 'ok'
        else if (delta > 0) {                        // 음성이 더 김 → 영상 짧음
          status = delta > 3 ? 'audio-much-longer' : 'audio-longer'
          suggestSpeed = +(audioDur / videoDur).toFixed(2)        // TTS를 이 배속으로
          suggestVideoDur = Math.ceil(audioDur * 10) / 10         // 영상을 이 길이로
        } else {                                     // 영상이 더 김 → 여운/트림
          status = delta < -3 ? 'video-much-longer' : 'video-longer'
          suggestVideoDur = Math.ceil(audioDur * 10) / 10
        }
      }

      // 세그(cut.segments) 컷만: 세그별 오디오 cut_NN_s{k}.mp3 존재 여부 — "3개 중 2개 생성됨" 표시용
      const segAudio = (Array.isArray(c.segments) && c.segments.length > 1)
        ? c.segments.map((_, i) => {
            const sp = path.join(audioDir, `cut_${p}_s${i + 1}.mp3`)
            return { seg: i + 1, path: sp, exists: fs.existsSync(sp) }
          })
        : null

      out.push({
        no: c.no, cutType: c.cutType || 'YEORI', hasText,
        videoDur: videoDur != null ? +videoDur.toFixed(2) : null,
        audioDur: audioDur != null ? +audioDur.toFixed(2) : null,
        targetDur,
        overlayUsed: mp4 === overlayMp4,
        delta, status, suggestSpeed, suggestVideoDur,
        ...(segAudio ? { segAudio, segAudioDone: segAudio.filter(x => x.exists).length, segAudioTotal: segAudio.length } : {}),
      })
    }
    const needsWork = out.filter(c => ['audio-longer', 'audio-much-longer', 'video-much-longer', 'no-audio'].includes(c.status)).length
    res.json({ tolerance: SYNC_TOLERANCE, needsWork, cuts: out })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── 영상 정책 (server 사본 — src/lib/videoPolicy.js와 동기 유지) ──────
function serverVideoPolicy(ep) {
  if (ep?.videoPolicy) return ep.videoPolicy
  const ct = String(ep?.contentType || '').toUpperCase()
  if (ct === 'LF') return 'video-first'
  if (ct === 'SF') return 'mixed'
  return 'image-first'
}
// 2026-10-14: {mode, confirmed} 로 변경 — confirmed:false는 "대사 유무+에피소드 정책"만 보고
// 찍은 추측(실제 그 컷이 어떻게 만들어졌는지와 무관)이라, 화면 개별 컷 카드에 추측을 확정값처럼
// 보여주면 "안 맞는다"는 혼선이 생긴다(성준님 리포트). 집계용(veoNeeded 등)엔 추측도 여전히
// 쓰지만, 컷 카드 배지는 confirmed일 때만 보여주도록 VideoTab.jsx에서 분기.
function serverCutVideoMode(cut, ep) {
  if (['veo', 'motion', 'still'].includes(cut?.videoMode)) return { mode: cut.videoMode, confirmed: true }
  const ctype = String(cut?.cutType || 'YEORI').toUpperCase()
  if (['GRAPHIC', 'CAPCUT', 'BROLL'].includes(ctype)) return { mode: 'motion', confirmed: true }
  const policy = serverVideoPolicy(ep)
  const hasSpeech = !!(String(cut?.dialogue || '').trim() || String(cut?.narration || '').trim())
  let mode
  if (policy === 'video-first') mode = hasSpeech ? 'veo' : 'motion'
  else if (policy === 'mixed') mode = hasSpeech ? 'veo' : 'still'
  else mode = hasSpeech ? 'motion' : 'still'
  return { mode, confirmed: false }
}

// GET /api/episode-video-checklist?epNum — VideoTab "영상 체크리스트" 데이터.
// 컷별: 영상 방식(veo/motion/still), 진짜 Veo 필요 여부, VP 프롬프트, 시작 프레임
// 이미지 URL(G2 승인본), 현재 영상 유무, 대사, 길이. 수동 제작을 위한 정보 묶음.
app.get('/api/episode-video-checklist', (req, res) => {
  const { epNum } = req.query
  if (!epNum) return res.status(400).json({ error: 'epNum 필요' })
  try {
    const { epId, ep } = findEpisodeByNumOrThrow(epNum)
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    const cuts = (ep.cuts || []).slice().sort((a, b) => a.no - b.no)
    const flowDir = mp.imagesDir(epNum)
    const videoDir = mp.videoDir(epNum)
    const audioDir = mp.audioDir(epNum)

    // 체크업 탭 "배치 전용 순서/갭" 오버라이드 — editMeta.json(order/gapAfterSec)에서 읽어와
    // 병합. 대본 본문(studio-state)은 건드리지 않고 캡컷 배치·체크업 재생 순서에만 영향 준다
    // (2026-09-13, 사용자 확정 — Tier2 "재배열=배치 전용 오버라이드", "갭=컷별 개별 조정").
    const editMetaByCutNo = {}
    try {
      const em = JSON.parse(fs.readFileSync(mp.editMetaPath(), 'utf-8'))
      for (const m of (Array.isArray(em) ? em : [])) editMetaByCutNo[String(Number(m.cutNo))] = m
    } catch { /* editMeta 없음 — order/gap 전부 기본값 */ }
    const gData = loadGpointsFile()[episodeCode] || {}
    const reelOv = loadReelOverrides(episodeCode)
    const listDir = d => { try { return fs.readdirSync(d) } catch { return [] } }
    const flowFiles = listDir(flowDir)
    const videoFiles = listDir(videoDir)

    // 체크업 탭 "캡컷 배치 가능 여부" 뱃지용 — run-cutter.js와 동일한 이중 모션 가드 기준
    // (.motion-manifest.json baked 플래그 → 없으면 cutType) 재사용.
    const MOTION_BAKED_TYPES = new Set(['GRAPHIC', 'BROLL', 'CAPCUT'])
    let motionManifest = {}
    try {
      const mmPath = path.join(videoDir, '.motion-manifest.json')
      if (fs.existsSync(mmPath)) motionManifest = JSON.parse(fs.readFileSync(mmPath, 'utf-8')) || {}
    } catch { /* 무시 */ }
    const isMotionBaked = (c) => {
      const mm = motionManifest[String(c.no)]
      if (mm && typeof mm.baked === 'boolean') return mm.baked
      return MOTION_BAKED_TYPES.has((c.cutType || '').toUpperCase())
    }

    const out = cuts.map(c => {
      const p = String(c.no).padStart(2, '0')
      const vm = serverCutVideoMode(c, ep.episode)
      const mode = vm.mode
      const g = gData[`cut_${c.no}`] || {}
      // 시작 프레임 = G2에서 사람이 고른 이미지 우선, 없으면 cut_NN(_a).jpg
      let startFrame = null
      if (g.selectedImage && flowFiles.includes(g.selectedImage)) startFrame = g.selectedImage
      if (!startFrame) startFrame = flowFiles.find(f => new RegExp(`^cut_${p}(_[a-z0-9]{1,2})?\\.(jpe?g|png|webp)$`, 'i').test(f))
      // 2026-11-18 수정(성준님 지적 — "체크업 탭에 배치되는 파일 경로가 실제로 맞는지 점검하자"):
      // 이 필드가 이전엔 videoFiles 배열에서 regex.find()로 "cut_NN(_final|_overlay)?.mp4"만
      // 찾았는데, ① _subtitle.mp4(메이킹 탭 "자막 효과" 합성 결과)는 전혀 인식 못 했고 ②
      // find()는 mtime을 안 보고 배열 순서상 먼저 나오는 파일을 반환하므로, base(cut_NN.mp4)가
      // 있으면 그보다 새로 만들어진 _final/_overlay가 있어도 항상 base를 먼저 찾아버렸다(실측
      // 확인됨) — 즉 체크업 탭 미리보기(videoUrl)가 실제 최종 조립(reelFinalize.js, 아래
      // finalSource와 동일 로직)과 다른, 더 오래된 영상을 보여줄 수 있었다. mp.pickCutSource를
      // 그대로 써서 둘을 아예 같은 값으로 통일한다 — 미리보기≠실제발행 가능성을 원천 차단.
      const picked = mp.pickCutSource(videoDir, c.no)
      const savedFile = picked.path ? path.basename(picked.path) : null
      const targetSec = serverCutTargetDuration(c, reelOv[String(c.no)])
      // 체크업 탭 뱃지용 실측 — 대본 목표(targetSec)보다 실제 렌더 파일이 짧으면(Veo 8/10초
      // 생성단위 제약 등으로) run-cutter가 캡컷 배치 시 자동으로 길이를 잘라낸다 — 사전에 표시.
      const probed = picked.path ? mp.probeMedia(picked.path, true) : null
      const actualDurationSec = probed ? probed.durationUs / 1000000 : null
      return {
        no: c.no,
        cutType: c.cutType || 'YEORI',
        videoMode: mode,
        videoModeConfirmed: vm.confirmed,
        needsManualVideo: mode === 'veo',
        cutMark: c.cutMark || 'NORMAL',
        dialogue: String(c.dialogue || '').replace(/^없음$/i, '').trim(),
        narration: String(c.narration || '').replace(/^없음$/i, '').trim(),
        videoPrompt: ensureDialogueInVP({
          videoPrompt: c.videoPrompt || '',
          dialogue: c.dialogue, narration: c.narration, duration: c.duration || c.sec, cutType: c.cutType,
          segments: c.segments, segTiming: c.segTiming, segPrompts: c.segPrompts,
        }),
        segClipPrompts: Array.isArray(c.segments) ? c.segments.map((_, i) => buildSegClipPrompt(c, i)) : null,
        // 2026-10-09: 성준님이 "VP 복사"로 화면에 보이는 videoPrompt(위, 한글 라벨·STS 메모 섞인
        // 사람용 요약)를 그대로 Flow 입력창에 붙여넣어도 되는지 질문 — 답은 아니오였음. 실제
        // flow-submit.js가 Flow에 넣는 건 clipPrompt.js의 buildClipPrompt() 출력(영문 지시문 +
        // 인용된 한국어 대사만, "유형:"/"후처리(STS):" 같은 라벨 없음)이라 서로 다른 텍스트였다.
        // 세그 컷은 이미 segClipPrompts로 노출돼 있었으니, 비세그 컷도 같은 값을 노출해
        // 화면에서 "이게 Flow에 실제로 들어가는 텍스트"를 바로 복사할 수 있게 한다.
        clipPrompt: (!Array.isArray(c.segments) || c.segments.length <= 1)
          ? (() => { try { return buildClipPrompt(c, 1, 1).prompt } catch { return null } })()
          : null,
        duration: targetSec,   // 트림 목표(초) — 명시값 없으면 글자수 추정, 최소 4
        startFrame: startFrame ? `http://localhost:3001${mp.toMediaUrl(path.join(mp.imagesDir(epNum), startFrame))}` : null,
        startFrameName: startFrame || null,
        hasImage: !!startFrame,
        // 2026-11-18 수정: 예전엔 cut_NN.mp3만 봤는데, reelFinalize.js(진짜 최종 조립)는 대사가
        // 있는 컷은 cut_NN_nr.mp3를, 없는 컷은 cut_NN.mp3를 찾는다(d.nrFileExpected) — 또한
        // voiceSource==='video'(나레이션이 Flow/Veo 영상 자체에 내장된 컷, ⑬-4)는 TTS 파일을
        // 아예 안 쓰므로 needsNarration 자체가 false. 이 셋을 그대로 반영해 "오디오 파일이 실제로
        // 최종본에 쓰일 것"만 true가 되게 한다(03_audio에 예전 방식 흔적 mp3가 남아있어도 무시).
        needsNarration: hasVoiceNarration(c) && c.voiceSource !== 'video',
        hasAudio: (hasVoiceNarration(c) && c.voiceSource !== 'video')
          ? fs.existsSync(path.join(audioDir, String(c.dialogue || '').trim() ? `cut_${p}_nr.mp3` : `cut_${p}.mp3`))
          : false,
        hasVideo: !!savedFile,
        mtimeMs: picked.path ? fs.statSync(picked.path).mtimeMs : null,
        // finalSource/finalDerived — 위 picked와 완전히 같은 호출 결과(이제 videoUrl도 이걸 씀) —
        // 필드명은 호환을 위해 유지하되 중복 fs.stat은 없앤다.
        finalSource: savedFile, finalDerived: picked.derived || null, finalMtimeMs: picked.path ? fs.statSync(picked.path).mtimeMs : null,
        savedFile,                              // 실제 쓰일 파일명(cut_NN.mp4 / _overlay / _subtitle) — finalSource와 동일
        videoUrl: picked.path ? `http://localhost:3001${mp.toMediaUrl(picked.path)}` : null,
        savePath: mp.toMediaUrl(path.join(mp.videoDir(epNum), `cut_${p}.mp4`)).replace(/^\//, ''),   // 업로드 시 정규화되어 저장되는 위치
        g2: !!g.g2, g4: !!g.g4,
        motionBaked: isMotionBaked(c),           // true면 캡컷 켄번스 적용 안 됨(메이킹 탭에서 이미 모션 내장)
        madeBy: motionManifest[String(c.no)]?.method || null,   // graphic·imgseq·s2c-* = 메이킹 탭에서 만든 컷
        actualDurationSec,                        // 실제 렌더된 파일 길이(초) — hasVideo일 때만
        lengthMismatch: actualDurationSec != null && actualDurationSec < targetSec - 0.05,
        order: Number.isFinite(editMetaByCutNo[String(c.no)]?.order) ? editMetaByCutNo[String(c.no)].order : c.no,
        gapAfterSec: Number.isFinite(editMetaByCutNo[String(c.no)]?.gapAfterSec) ? editMetaByCutNo[String(c.no)].gapAfterSec : 0,
        editIntent: editMetaByCutNo[String(c.no)]?.editIntent || null,   // 체크업 효과 사이드바가 "현재 적용된 켄번스" 표시에 씀
      }
    })
    const veoCuts = out.filter(c => c.needsManualVideo)
    res.json({
      policy: serverVideoPolicy(ep.episode),
      contentType: ep.episode?.contentType || null,
      total: out.length,
      veoNeeded: veoCuts.length,
      veoDone: veoCuts.filter(c => c.hasVideo).length,
      videoDir,   // 절대 경로 — 업로드본이 여기 cut_NN.mp4로 정규화 저장됨. 조립 단계도 여기서 읽음
      cuts: out,
    })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// POST /api/upload-cut-video?epNum=&cutNo=&trimTo=&keepAudio=1&fit=cover — 수동 제작한 mp4를
// 컷 규격(에피소드 화면비율)으로 정규화 저장. body = 파일 raw stream(save-audio와 동일 방식).
//   trimTo   : 초 단위. 지정 시 앞부분만 남기고 자름(Veo 8초 → 컷 길이).
//   keepAudio: '1'이면 원본 오디오 유지(립싱크 컷), 기본은 오디오 제거(-an).
//   fit      : cover(기본, 채우고 크롭) | contain(레터박스, 로고 등 잘리면 안 되는 경우) | blur
app.post('/api/upload-cut-video', (req, res) => {
  const { epNum, cutNo, trimTo, keepAudio, fit } = req.query
  if (!epNum || !cutNo) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  const padded = String(cutNo).padStart(2, '0')
  const videoDir = mp.videoDir(epNum)
  fs.mkdirSync(videoDir, { recursive: true })
  const { w: CW, h: CH } = episodeCutDims(epNum)   // 에피소드 화면비율(LF만 16:9, 나머지 9:16)
  const fitMode = ['cover', 'contain', 'blur'].includes(fit) ? fit : 'cover'
  const tmpPath = path.join(videoDir, `cut_${padded}_upload_tmp.mp4`)
  const outPath = path.join(videoDir, `cut_${padded}.mp4`)

  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('error', () => res.status(400).json({ error: '업로드 스트림 오류' }))
  req.on('end', () => {
    const buf = Buffer.concat(chunks)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })
    fs.writeFileSync(tmpPath, buf)
    const args = ['-y']
    if (trimTo && parseFloat(trimTo) > 0) args.push('-t', String(parseFloat(trimTo)))
    args.push('-i', tmpPath,
      '-vf', `${s2cFitFilter(fitMode, CW, CH)},format=yuv420p`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-r', '30', '-g', '60', '-movflags', '+faststart')
    if (keepAudio === '1') args.push('-c:a', 'aac', '-b:a', '192k')
    else args.push('-an')
    args.push(outPath)
    const proc = spawn('ffmpeg', args, { windowsHide: true })
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => {
      try { fs.unlinkSync(tmpPath) } catch { /* noop */ }
      if (code !== 0 || !fs.existsSync(outPath)) {
        return res.status(500).json({ error: `정규화 실패: ${err.slice(-300)}` })
      }
      const st = fs.statSync(outPath)
      // 수동 제작 영상도 매니페스트에 기록(이중 모션 가드 대상 — 켄번스 스킵)
      recordCutMotion(epNum, cutNo, { method: 'veo-manual', motion: null, baked: true })
      res.json({ success: true, outputPath: outPath, sizeKB: Math.round(st.size / 1024), trimmed: !!(trimTo && parseFloat(trimTo) > 0), keptAudio: keepAudio === '1' })
    })
    proc.on('error', e => {
      try { fs.unlinkSync(tmpPath) } catch { /* noop */ }
      res.status(500).json({ error: `ffmpeg 실행 오류: ${e.message}` })
    })
  })
})

// ── POST /api/replace-cut-audio-segment — 컷 영상(cut_NN.mp4) 안 [start,end] 구간 오디오만
// 교체. 두 캐릭터가 번갈아 말하는 대사 컷에서 한쪽 목소리만 이상하게 생성됐을 때, 그 구간만
// TTS로 다시 만들어 끼워넣는 용도(2026-11-23) — 동시발화(겹침) 구간엔 못 쓴다(화자분리 아님).
// body = 교체용 오디오 raw stream(mp3). 비디오는 손대지 않는다(-c:v copy). 항상 원본 cut_NN.mp4만
// 대상으로 한다 — 덮어쓰면 mtime이 갱신돼 pickCutSource가 기존 _subtitle/_overlay 파생본을
// 자동으로 무효화한다(mediaPaths.js 규칙 재사용, 파생본 쪽은 따로 손댈 필요 없음).
app.post('/api/replace-cut-audio-segment', (req, res) => {
  const { epNum, cutNo } = req.query
  const start = parseFloat(req.query.start)
  const end = parseFloat(req.query.end)
  if (!epNum || !cutNo) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  if (!Number.isFinite(start) || !Number.isFinite(end) || !(end > start) || start < 0) {
    return res.status(400).json({ error: 'start/end 구간이 올바르지 않습니다' })
  }

  const padded = String(cutNo).padStart(2, '0')
  const videoDir = mp.videoDir(epNum)
  const target = path.join(videoDir, `cut_${padded}.mp4`)
  if (!fs.existsSync(target)) return res.status(404).json({ error: `cut_${padded}.mp4 없음` })

  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('error', () => res.status(400).json({ error: '업로드 스트림 오류' }))
  req.on('end', async () => {
    const buf = Buffer.concat(chunks)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })

    const totalDur = await getMediaDuration(target)
    if (!totalDur || end > totalDur + 0.05) {
      return res.status(400).json({ error: `구간이 영상 길이(${totalDur.toFixed(2)}s)를 벗어납니다` })
    }

    const newAudioPath = path.join(videoDir, `cut_${padded}_seg_new.mp3`)
    fs.writeFileSync(newAudioPath, buf)
    const newDur = await getMediaDuration(newAudioPath)
    if (!newDur) {
      try { fs.unlinkSync(newAudioPath) } catch { /* noop */ }
      return res.status(500).json({ error: '교체 오디오 길이를 읽지 못했습니다' })
    }

    const targetDur = end - start
    // TTS가 구간보다 짧으면 "속도는 그대로 두고" 뒤를 무음으로 채워 구간 길이를 맞춘다 — 예전엔
    // atempo<1(배속<1배)로 늘려 재생해서, 방금 미리들은 속도보다 부자연스럽게 느려져 들렸다
    // (2026-11-24, 성준님 실측 제보: "구간 교체 적용본이 미리듣기보다 많이 느리게 들린다").
    // TTS가 구간보다 길 때만 배속(atempo>1)으로 압축한다 — 영상은 안 건드리므로(위 -c:v copy)
    // 구간을 늘릴 방법이 없어, 이 경우엔 불가피하게 속도를 올린다. ffmpeg atempo 유효범위
    // (0.5~100)보다 훨씬 좁게 최대 3배까지만 쓰고, 그보다 더 길면(TTS가 너무 김) 배속만으론
    // 알아듣기 힘들어지므로 최후 수단으로 자른다.
    const factor = newDur / targetDur
    const AFMT = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo'
    const segCore = newDur <= targetDur
      ? `apad=whole_dur=${targetDur.toFixed(3)}`
      : (factor <= 3.0 ? `atempo=${factor.toFixed(4)}` : `atrim=0:${targetDur.toFixed(3)}`)
    // 응답에 보고할 "실제 적용된 배속" — apad/atrim 분기는 속도를 안 건드리므로 1(또는 null)로
    // 보고해야 위 factor(원시 newDur/targetDur 비율)와 혼동되지 않는다(UI 이력 표시용).
    const appliedTempo = newDur <= targetDur ? 1 : (factor <= 3.0 ? +factor.toFixed(3) : null)

    const backupDir = path.join(videoDir, '_backup')
    fs.mkdirSync(backupDir, { recursive: true })
    const backupPath = path.join(backupDir, `cut_${padded}_${Date.now()}.mp4`)
    fs.copyFileSync(target, backupPath)

    const parts = []
    if (start > 0) parts.push(`[0:a]atrim=0:${start.toFixed(3)},asetpts=PTS-STARTPTS,${AFMT}[a0]`)
    parts.push(`[1:a]${segCore},asetpts=PTS-STARTPTS,${AFMT}[aseg]`)
    if (end < totalDur) parts.push(`[0:a]atrim=${end.toFixed(3)}:${totalDur.toFixed(3)},asetpts=PTS-STARTPTS,${AFMT}[a2]`)
    const labels = [start > 0 ? '[a0]' : null, '[aseg]', end < totalDur ? '[a2]' : null].filter(Boolean)
    const fullFilter = `${parts.join(';')};${labels.join('')}concat=n=${labels.length}:v=0:a=1[aout]`

    const outPath = path.join(videoDir, `cut_${padded}_audiofix_tmp.mp4`)
    const args = ['-y', '-i', target, '-i', newAudioPath, '-filter_complex', fullFilter,
      '-map', '0:v', '-map', '[aout]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', outPath]
    const proc = spawn('ffmpeg', args, { windowsHide: true })
    let err = ''
    proc.stderr.on('data', d => { err += d.toString() })
    proc.on('close', code => {
      try { fs.unlinkSync(newAudioPath) } catch { /* noop */ }
      if (code !== 0 || !fs.existsSync(outPath)) {
        try { fs.unlinkSync(outPath) } catch { /* noop */ }
        return res.status(500).json({ error: `오디오 교체 실패: ${err.slice(-500)}` })
      }
      fs.renameSync(outPath, target)
      const st = fs.statSync(target)
      res.json({ success: true, mtimeMs: st.mtimeMs, backupPath: mp.toMediaUrl(backupPath), factor: appliedTempo })
    })
    proc.on('error', e => {
      try { fs.unlinkSync(newAudioPath) } catch { /* noop */ }
      res.status(500).json({ error: `ffmpeg 실행 오류: ${e.message}` })
    })
  })
})

// ── POST /api/rename-clip-files — 스테이징된 클립 파일명을 cut_NN_clip_<슬롯번호>.mp4 로 표준화 ──
// body: { epNum, renames: [{ from, to }] } — from/to 는 04_making/raw 안의 절대경로.
// 안전장치: ① raw 폴더 밖·cut_NN_clip_*.mp4 형식이 아닌 이름은 거부 ② 목적지에 "이 요청과 무관한"
// 기존 파일이 있으면 덮어쓰지 않고 건너뜀 ③ 서로 이름이 맞물리는 경우(1↔2 교환 등)를 위해 임시 이름을
// 거치는 2단계 이동. 삭제는 절대 하지 않는다.
app.post('/api/rename-clip-files', express.json({ limit: '1mb' }), (req, res) => {
  const { epNum, renames } = req.body || {}
  if (epNum == null || !Array.isArray(renames)) return res.status(400).json({ error: 'epNum, renames 필요' })
  const rawDir = path.resolve(path.join(mp.makingDir(epNum), 'raw'))
  const NAME_RE = /^cut_\d{2}_clip_[\w-]+\.mp4$/i
  const inRaw = (p) => path.dirname(path.resolve(p)).toLowerCase() === rawDir.toLowerCase()
  const results = [], plan = []
  const fromSet = new Set(renames.map(r => path.resolve(String(r?.from || '')).toLowerCase()))
  for (const r of renames) {
    const from = path.resolve(String(r?.from || '')), to = path.resolve(String(r?.to || ''))
    if (!inRaw(from) || !inRaw(to) || !NAME_RE.test(path.basename(from)) || !NAME_RE.test(path.basename(to))) {
      results.push({ from, to, status: 'rejected', reason: 'raw 폴더 밖이거나 cut_NN_clip_*.mp4 형식이 아님' }); continue
    }
    if (from.toLowerCase() === to.toLowerCase()) { results.push({ from, to, status: 'same' }); continue }
    if (!fs.existsSync(from)) { results.push({ from, to, status: 'missing', reason: '원본 파일 없음' }); continue }
    if (fs.existsSync(to) && !fromSet.has(to.toLowerCase())) { results.push({ from, to, status: 'blocked', reason: '목적지에 다른 파일이 이미 있음(덮어쓰지 않음)' }); continue }
    plan.push({ from, to })
  }
  try {
    const stamp = Date.now()
    plan.forEach((p, i) => { p.tmp = path.join(rawDir, `.__ren_${stamp}_${i}.tmp`); fs.renameSync(p.from, p.tmp) })
    plan.forEach(p => { fs.renameSync(p.tmp, p.to); results.push({ from: p.from, to: p.to, status: 'renamed', path: p.to }) })
    res.json({ success: true, results })
  } catch (err) {
    // 중간 실패 시 임시 이름으로 남은 파일을 원래 이름으로 되돌린다
    plan.forEach(p => { try { if (fs.existsSync(p.tmp)) fs.renameSync(p.tmp, p.from) } catch { /* noop */ } })
    res.status(500).json({ error: err.message, results })
  }
})

// ── 컷별 카드의 "로컬 업로드" 클립을 실제 서버 파일로 스테이징 ──────────
// /api/upload-cut-video와 같은 raw-stream 패턴이되, ffmpeg 정규화 없이 원본 그대로 저장
// (여러 클립을 합칠 때 한 번만 정규화하기 위해 — /api/render-cut-clips 참고, 2026-09-13).
app.post('/api/stage-cut-clip', (req, res) => {
  const { epNum, cutNo, idx } = req.query
  if (!epNum || !cutNo || idx == null) return res.status(400).json({ error: 'epNum, cutNo, idx 필요' })
  const padded = String(cutNo).padStart(2, '0')
  const rawDir = path.join(mp.makingDir(epNum), 'raw')
  fs.mkdirSync(rawDir, { recursive: true })
  const outPath = path.join(rawDir, `cut_${padded}_clip_${idx}.mp4`)
  const chunks = []
  req.on('data', c => chunks.push(c))
  req.on('error', () => res.status(400).json({ error: '업로드 스트림 오류' }))
  req.on('end', () => {
    const buf = Buffer.concat(chunks)
    if (!buf.length) return res.status(400).json({ error: '빈 파일' })
    fs.writeFileSync(outPath, buf)
    res.json({ success: true, path: outPath, sizeBytes: buf.length })
  })
})

// ── PIP 합성 (2026-09-17) — YEORI 컷의 한 세그먼트를 다른(보통 BROLL MV) 컷 영상 위에
// 작은 창으로 얹는다. [[project_script_prompt_qc_guards]]에서 설계만 되고 안 지어졌던
// "PIP" 개념(pipTarget/pipLayout/pipScale)의 실제 구현. 배경(뮤비) 원음은 BGM처럼 낮은
// 볼륨으로 깔고, 서여리 대사(PIP 클립 자체 오디오, Veo lipsync 결과라 이미 대사가 담겨있음)를
// 주 음성으로 믹스 — reelFinalize.js의 BGM 덕킹 패턴과 동일 원리(대사=풀볼륨, 배경=낮은볼륨,
// amix normalize=0으로 추가 감쇠 없이 그대로 합산).
const PIP_LAYOUTS = {
  bottom_right: (CW, CH, pw, ph) => ({ x: CW - pw - Math.round(CW * 0.025), y: CH - ph - Math.round(CH * 0.04) }),
  bottom_left:  (CW, CH, pw, ph) => ({ x: Math.round(CW * 0.025),           y: CH - ph - Math.round(CH * 0.04) }),
  top_right:    (CW, CH, pw, ph) => ({ x: CW - pw - Math.round(CW * 0.025), y: Math.round(CH * 0.04) }),
  top_left:     (CW, CH, pw, ph) => ({ x: Math.round(CW * 0.025),           y: Math.round(CH * 0.04) }),
}
async function renderPipComposite({ bgFile, pipFile, outPath, layout, scale, CW, CH, bgVolume, delay }) {
  const pw = Math.round(CW * (scale || 0.3) / 2) * 2   // even 픽셀(H.264 요구)
  const ph = Math.round(CH * (scale || 0.3) / 2) * 2
  const { x, y } = (PIP_LAYOUTS[layout] || PIP_LAYOUTS.bottom_right)(CW, CH, pw, ph)
  // 배경(뮤비) 볼륨 — 기본 0.42(2026-09-17, "너무 작게 들린다" 피드백으로 0.18→0.42 상향).
  // 사람마다/컷마다 원하는 밸런스가 다를 수 있어 클라에서 넘겨받은 값을 우선 사용, 없으면
  // 이 기본값. UI 슬라이더가 이 값을 cut.pipSegments[idx].bgVolume로 저장해뒀다가 재사용.
  const bgVol = (typeof bgVolume === 'number' && bgVolume >= 0 && bgVolume <= 1) ? bgVolume : 0.42
  const pipDur = await getMediaDuration(pipFile) || 8
  const bgDur = await getMediaDuration(bgFile) || pipDur
  // 배경(화면녹화) 길이가 최종 컷 길이의 기준 — 예전엔 PIP(리액션) 길이에 전체를 맞춰 잘라서
  // 배경의 나머지 구간이 통째로 버려졌음(2026-09-17, 사용자 지적: "원래 화면녹화 시간으로
  // 필요한 구간을 정했다"). delay를 안 넘기면 "PIP가 배경 끝과 동시에 끝나도록" 자동 계산
  // (예: 배경 10s + 리액션 8s → 2초 뒤에 PIP 등장, 배경 끝까지 유지).
  const pipDelay = (typeof delay === 'number' && delay >= 0) ? delay : Math.max(0, bgDur - pipDur)
  const bgHasAudio = await hasAudioStream(bgFile)
  const pipHasAudio = await hasAudioStream(pipFile)

  const filters = [
    `[0:v]scale=${CW}:${CH}:force_original_aspect_ratio=increase,crop=${CW}:${CH},setsar=1,fps=30[bg]`,
    `[1:v]scale=${pw}:${ph}:force_original_aspect_ratio=increase,crop=${pw}:${ph},setsar=1,fps=30[pipv]`,
    `[bg][pipv]overlay=x=${x}:y=${y}:enable='gte(t,${pipDelay})':shortest=0[vout]`,
  ]
  let aInputs = 0
  if (bgHasAudio) { filters.push(`[0:a]volume=${bgVol}[bga]`); aInputs++ }
  // -itsoffset로 PIP 입력을 밀어두면 화면(overlay)은 enable 게이트 덕에 정확히 delay초부터
  // 나오는데, 오디오는 amix가 각 입력을 PTS 정렬 없이 그냥 처음부터 섞어버려서 목소리가
  // 화면보다 먼저(0초부터) 들리는 어긋남이 있었다(2026-09-18, 사용자 실측: "PIP 대사 시작이
  // 2초 후인데 시작부터 대사가 나온다" — volumedetect로 합성본 0~2구간이 리액션 단독
  // 0~2구간과 거의 동일 dB인 걸로 확인). adelay로 오디오도 화면과 같은 시점에 시작하게 명시.
  if (pipHasAudio) { filters.push(`[1:a]adelay=${Math.round(pipDelay * 1000)}|${Math.round(pipDelay * 1000)},volume=1.0[pipa]`); aInputs++ }
  const aLabels = [bgHasAudio ? '[bga]' : null, pipHasAudio ? '[pipa]' : null].filter(Boolean)
  if (aInputs > 1) filters.push(`${aLabels.join('')}amix=inputs=${aInputs}:duration=longest:normalize=0[aout]`)
  else if (aInputs === 1) filters.push(`${aLabels[0]}anull[aout]`)
  else filters.push(`anullsrc=r=44100:cl=stereo[aout]`)

  const args = [
    '-y', '-i', bgFile,
    // -itsoffset로 PIP 입력 자체를 pipDelay만큼 뒤로 밀어서, 화면에 등장하는 순간 PIP
    // 클립의 0초(처음)부터 재생되게 한다 — overlay의 enable만으로는 시작 시점만 가려질 뿐,
    // 내부적으로는 같은 타임라인을 공유해서 이미 pipDelay초만큼 지난 프레임이 나온다.
    '-itsoffset', String(pipDelay), '-i', pipFile,
    '-filter_complex', filters.join(';'),
    '-map', '[vout]', '-map', '[aout]', '-t', String(bgDur),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-r', '30', '-g', '60',
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart',
    outPath,
  ]
  const code = await new Promise((resolve) => {
    const proc = spawn('ffmpeg', args, { windowsHide: true })
    let errBuf = ''
    proc.stderr.on('data', d => { errBuf += d.toString() })
    proc.on('close', c => { if (c !== 0) console.error('[render-pip-composite]', errBuf.slice(-400)); resolve(c) })
    proc.on('error', () => resolve(1))
  })
  if (code !== 0 || !fs.existsSync(outPath)) throw new Error('PIP 합성 ffmpeg 실패')
  return { outPath, pipDelay, bgDur }
}

app.post('/api/render-pip-composite', async (req, res) => {
  const { epNum, cutNo, segIdx, targetCutNo, targetSegIdx, pipSourceCutNo, pipSourceClipIdx, layout, scale, bgVolume, delay } = req.body || {}
  const usingPipSource = pipSourceCutNo != null && pipSourceClipIdx != null
  if (!epNum || cutNo == null || segIdx == null || (!usingPipSource && !targetCutNo && targetSegIdx == null)) {
    return res.status(400).json({ error: 'epNum, cutNo, segIdx, (pipSourceCutNo+pipSourceClipIdx 또는 targetCutNo 또는 targetSegIdx) 필요' })
  }
  try {
    const state = loadStudioState()
    const cut = (state.cuts || []).find(c => c.no === Number(cutNo))
    if (!cut) return res.status(404).json({ error: `CUT ${cutNo} 없음` })
    const clips = (state.videoTabState?.videoClips || {})[cut.id] || []
    const padded = String(cutNo).padStart(2, '0')
    const rawDir = path.join(mp.makingDir(epNum), 'raw')
    fs.mkdirSync(rawDir, { recursive: true })

    // 2026-09-18 재설계 — PIP 리액션은 이제 컷3/5/7(발화 컷)의 클립을 "그대로 재사용"한다.
    // 필드게이트가 요구하는 3클립 세트(대사·자막 완결성)는 컷3/5/7에 그대로 유지되고,
    // 컷4/6/8은 배경 하나만 자기 세그로 올리고, 어느 클립을 PIP로 쓸지만 가리킨다
    // (중복 업로드 제거, 사용자 확정: "재사용하면 된다" — 아래는 이 새 경로 전용).
    if (usingPipSource) {
      const bgClip = clips[Number(segIdx)]
      let bgFile
      if (bgClip?.stagedPath && fs.existsSync(bgClip.stagedPath)) {
        bgFile = bgClip.stagedPath
      } else {
        const alreadyProduced = path.join(mp.videoDir(epNum), `cut_${padded}.mp4`)
        if (fs.existsSync(alreadyProduced)) bgFile = alreadyProduced
        else return res.status(400).json({ error: `배경 세그먼트 ${Number(segIdx) + 1}이 비어있습니다 — 세그1에 업로드하거나, 메이킹 탭에서 이 컷(cut_${padded}.mp4)을 먼저 제작하세요.` })
      }
      const srcCut = (state.cuts || []).find(c => c.no === Number(pipSourceCutNo))
      if (!srcCut) return res.status(404).json({ error: `CUT ${pipSourceCutNo} 없음(PIP 소스)` })
      const srcClips = (state.videoTabState?.videoClips || {})[srcCut.id] || []
      const srcClip = srcClips[Number(pipSourceClipIdx)]
      if (!srcClip?.stagedPath || !fs.existsSync(srcClip.stagedPath)) {
        return res.status(400).json({ error: `CUT${pipSourceCutNo}의 클립${Number(pipSourceClipIdx) + 1}이 아직 없습니다 — 먼저 그 컷에 업로드하세요.` })
      }
      const outPath2 = path.join(rawDir, `cut_${padded}_pip_seg${Number(segIdx) + 1}.mp4`)
      const { w: CW2, h: CH2 } = episodeCutDims(epNum)
      const { pipDelay: pipDelay2 } = await renderPipComposite({ bgFile, pipFile: srcClip.stagedPath, outPath: outPath2, layout: layout || 'bottom_right', scale: scale || 0.3, CW: CW2, CH: CH2, bgVolume, delay: (typeof delay === 'number' ? delay : undefined) })
      const duration2 = await getMediaDuration(outPath2)
      return res.json({ success: true, outputPath: outPath2, duration: duration2, delay: pipDelay2, bgVolume: (typeof bgVolume === 'number' ? bgVolume : 0.42) })
    }

    const pipClip = clips[Number(segIdx)]
    if (!pipClip?.stagedPath || !fs.existsSync(pipClip.stagedPath)) {
      return res.status(400).json({ error: `세그먼트 ${Number(segIdx) + 1}의 스테이징된 클립 파일이 없습니다 — 먼저 업로드/스테이징하세요.` })
    }
    let bgFile
    if (targetSegIdx != null) {
      // 2026-09-17 재설계 — 배경(화면녹화)과 리액션을 CUT3처럼 같은 컷의 클립1/클립2로 각각
      // 업로드받아서, 서로 다른 파일이라 self-ref 걱정이 없다(예전 targetCutNo 자기참조 방식은
      // cut_NN.mp4를 배경이자 출력으로 같이 써서 pristine 백업이 필요했는데 이제 불필요).
      const bgClip = clips[Number(targetSegIdx)]
      if (bgClip?.stagedPath && fs.existsSync(bgClip.stagedPath)) {
        bgFile = bgClip.stagedPath
      } else {
        // 메이킹 탭의 "스튜디오 소스로 컷 제작"(source-to-cut)은 이 컷의 videoClips 세그가
        // 아니라 05_video/cut_NN.mp4를 곧장 만든다 — 두 경로가 서로 연결이 안 돼서 세그
        // 슬롯이 비어 보이던 문제(2026-09-17, 사용자 실측 "새로고침하면 계속 날아간다"의
        // 진짜 원인). 세그에 스테이징된 게 없으면 이미 완성된 cut_NN.mp4를 배경으로 폴백.
        const padded2 = String(cutNo).padStart(2, '0')
        const alreadyProduced = path.join(mp.videoDir(epNum), `cut_${padded2}.mp4`)
        if (fs.existsSync(alreadyProduced)) {
          bgFile = alreadyProduced
        } else {
          return res.status(400).json({ error: `배경 세그먼트 ${Number(targetSegIdx) + 1}이 비어있습니다 — 세그1에 업로드하거나, 메이킹 탭에서 이 컷(cut_${padded2}.mp4)을 먼저 제작하세요.` })
        }
      }
    } else {
      const targetPadded = String(targetCutNo).padStart(2, '0')
      bgFile = path.join(mp.videoDir(epNum), `cut_${targetPadded}.mp4`)
      // 자기 자신 위에 합성하는 구식 경로(다른 컷 번호를 배경으로 삼되 그 컷 번호가 곧 이 컷
      // 자신인 경우) — bgFile과 최종 출력이 같은 파일이 될 수 있어 pristine 백업 필요.
      if (Number(targetCutNo) === Number(cutNo)) {
        const pristineBg = path.join(mp.videoDir(epNum), `cut_${targetPadded}_pip_bg_source.mp4`)
        if (!fs.existsSync(pristineBg)) {
          if (!fs.existsSync(bgFile)) {
            return res.status(400).json({ error: `배경으로 쓸 CUT${targetCutNo}(${bgFile})이 아직 없습니다 — 먼저 그 컷 자체를 제작하세요.` })
          }
          fs.copyFileSync(bgFile, pristineBg)
        }
        bgFile = pristineBg
      } else if (!fs.existsSync(bgFile)) {
        return res.status(400).json({ error: `배경 컷 CUT${targetCutNo}(${bgFile})이 아직 없습니다 — 먼저 그 컷을 제작/합성하세요.` })
      }
    }
    const outPath = path.join(rawDir, `cut_${padded}_pip_seg${Number(segIdx) + 1}.mp4`)
    const { w: CW, h: CH } = episodeCutDims(epNum)
    const { pipDelay } = await renderPipComposite({ bgFile, pipFile: pipClip.stagedPath, outPath, layout: layout || 'bottom_right', scale: scale || 0.3, CW, CH, bgVolume, delay: (typeof delay === 'number' ? delay : undefined) })
    const duration = await getMediaDuration(outPath)
    res.json({ success: true, outputPath: outPath, duration, delay: pipDelay, bgVolume: (typeof bgVolume === 'number' ? bgVolume : 0.42) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── 컷의 videoClips(여러 클립+트림)를 실제로 이어붙여 cut_NN.mp4를 생성 ──────
// 예전엔 "완성본 mp4 하나 업로드"만 실제 서버 파일을 만들었고, 컷별 카드의 클립
// 편집(로컬 업로드/트림)은 브라우저 blob: URL일 뿐 아무것도 서버에 남기지 않았다
// (2026-09-13, 사용자 지적 — "로컬 클립 편집이 실제 출력을 만들어야 한다"). 이 엔드포인트가
// 그 갭을 메운다. 정규화+concat 방식은 assembleMakingFilm()(위)과 동일한 근거 —
// 클립마다 해상도/코덱/오디오 유무가 다를 수 있어 스트림카피 concat은 깨진다.
app.post('/api/render-cut-clips', async (req, res) => {
  const { epNum, cutNo, clips } = req.body || {}
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  if (!Array.isArray(clips) || !clips.length) return res.status(400).json({ error: 'clips 배열 필요' })
  for (const c of clips) {
    if (!c.file || !fs.existsSync(c.file)) return res.status(400).json({ error: `클립 파일 없음: ${c.file}` })
  }

  const padded = String(cutNo).padStart(2, '0')
  const videoDir = mp.videoDir(epNum)
  fs.mkdirSync(videoDir, { recursive: true })
  const outPath = path.join(videoDir, `cut_${padded}.mp4`)
  backupCutBeforeOverwrite(videoDir, padded)   // 메이킹 탭 결과를 덮어쓰는 경우 대비 — 직전본 1벌 보관
  const { w: CW, h: CH } = episodeCutDims(epNum)

  // 지금 만들려는 출력 파일 자체를 입력으로 참조하는 클립("프록시"로 이미 있는 cut_NN.mp4를
  // 그대로 다시 넣는 경우)이 있으면, ffmpeg가 읽으면서 동시에 같은 파일에 쓸 수 없으므로
  // 임시 경로로 먼저 복사해서 입력을 바꿔치기한다.
  const rawDir = path.join(mp.makingDir(epNum), 'raw')
  fs.mkdirSync(rawDir, { recursive: true })
  const resolvedClips = clips.map((c, i) => {
    if (path.resolve(c.file) === path.resolve(outPath)) {
      const safeCopy = path.join(rawDir, `cut_${padded}_selfref_${i}.mp4`)
      fs.copyFileSync(c.file, safeCopy)
      return { ...c, file: safeCopy, _selfRefCopy: safeCopy }
    }
    return c
  })

  try {
    let code
    if (resolvedClips.length === 1 && (resolvedClips[0].useFullDuration ?? true)) {
      // 클립 1개 + 트림 없음 — 불필요한 트림/필터 없이 정규화만 한 번.
      const clip = resolvedClips[0]
      const args = ['-y', '-i', clip.file,
        '-vf', `${s2cFitFilter('cover', CW, CH)},format=yuv420p`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-r', '30', '-g', '60', '-movflags', '+faststart']
      if (clip.keepAudio !== false && await hasAudioStream(clip.file)) args.push('-c:a', 'aac', '-b:a', '192k')
      else args.push('-an')
      args.push(outPath)
      code = await new Promise((resolve) => {
        const proc = spawn('ffmpeg', args, { windowsHide: true })
        proc.on('close', resolve)
        proc.on('error', () => resolve(1))
      })
    } else {
      // 클립 여러 개 또는 트림 있음 — assembleMakingFilm과 동일한 정규화 후 concat.
      const inputArgs = []
      const filterParts = []
      const concatLabels = []
      for (let i = 0; i < resolvedClips.length; i++) {
        const clip = resolvedClips[i]
        const trimStart = parseFloat(clip.trimStart) || 0
        const useFullDuration = clip.useFullDuration ?? true
        const trimEnd = parseFloat(clip.trimEnd)
        const usedDur = useFullDuration ? null : Math.max(0.1, trimEnd - trimStart)
        // -ss/-t는 반드시 -i 앞에 둬야 "이 입력만" 트림된다 — 뒤에 두면 여러 입력이 섞일 때
        // ffmpeg가 출력 옵션으로 잘못 해석해 엉뚱한 입력이 잘리는 문제가 실측으로 확인됨
        // (2026-09-13, clip0을 트림했는데 clip1이 대신 잘리는 버그).
        if (!useFullDuration && trimStart > 0) inputArgs.push('-ss', String(trimStart))
        if (!useFullDuration) inputArgs.push('-t', String(usedDur))
        inputArgs.push('-i', clip.file)
        filterParts.push(
          `[${i}:v]scale=${CW}:${CH}:force_original_aspect_ratio=decrease,pad=${CW}:${CH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30[v${i}]`
        )
        const wantAudio = clip.keepAudio !== false && await hasAudioStream(clip.file)
        if (wantAudio) {
          filterParts.push(`[${i}:a]aformat=sample_rates=44100:channel_layouts=stereo[a${i}]`)
        } else {
          const dur = usedDur || await getMediaDuration(clip.file) || 1
          filterParts.push(`anullsrc=r=44100:cl=stereo,atrim=0:${dur}[a${i}]`)
        }
        concatLabels.push(`[v${i}][a${i}]`)
      }
      filterParts.push(`${concatLabels.join('')}concat=n=${resolvedClips.length}:v=1:a=1[vout][aout]`)

      code = await new Promise((resolve) => {
        const proc = spawn('ffmpeg', [
          '-y', ...inputArgs,
          '-filter_complex', filterParts.join(';'),
          '-map', '[vout]', '-map', '[aout]',
          '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
          '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart',
          outPath,
        ], { windowsHide: true })
        let errBuf = ''
        proc.stderr.on('data', d => { errBuf += d.toString() })
        proc.on('close', c => { if (c !== 0) console.error('[render-cut-clips]', errBuf.slice(-300)); resolve(c) })
        proc.on('error', () => resolve(1))
      })
    }

    if (code !== 0 || !fs.existsSync(outPath)) {
      return res.status(500).json({ error: 'FFmpeg 합성 실패' })
    }

    // 스테이징된 raw 클립(로컬 업로드로 올라온 것)만 정리 — "프록시" 등 기존 서버 파일은 안 지움.
    // path.resolve로 정규화해서 비교(슬래시 표기가 섞여 들어와도 안전하게 매칭).
    for (const c of resolvedClips) {
      const isStaged = path.resolve(c.file).startsWith(path.resolve(rawDir))
        && /cut_\d+_(clip|selfref)_/.test(path.basename(c.file))
      // 삭제하지 않고 raw/_composed/ 로 보관 — Flow 로 크레딧 들여 만든 원본까지 지워져 재편집·검수 불가였음(2026-09-25 IG_R05)
      if (isStaged) {
        try {
          const keepDir = path.join(rawDir, '_composed'); fs.mkdirSync(keepDir, { recursive: true })
          const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)
          fs.renameSync(c.file, path.join(keepDir, path.basename(c.file).replace(/\.mp4$/i, `.${stamp}.mp4`)))
        } catch { /* noop */ }
      }
    }

    const st = fs.statSync(outPath)
    const duration = await getMediaDuration(outPath)
    recordCutMotion(epNum, cutNo, { method: 'multi-clip-compose', motion: null, baked: true })
    res.json({ success: true, outputPath: outPath, sizeKB: Math.round(st.size / 1024), duration })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/checkup-trim-commit — 체크업 타임라인 트림을 실제 cut_NN.mp4에 반영 ──
// 2026-10-14 발견: finalizeReel()이 각 컷 길이를 cut.duration이 아니라 cut_NN.mp4를 ffprobe로
// 실측한 값으로 항상 덮어쓴다(d.durSec = realDur > 0 ? realDur : d.durSec — realDur은 거의
// 항상 있으므로 사실상 무조건 덮어씀). 즉 cut.duration(UPDATE_CUT)만 바꾸는 건 메타 테이블/SRT
// 타이밍 등 "서류상"으로만 반영되고 실제 발행 영상 길이엔 전혀 영향이 없었다(실측: cut.duration=7
// 로 고쳤는데 cut_03.mp4 실제 길이는 그대로 8초). 진짜 반영하려면 파일 자체를 다시 잘라야 하므로,
// 이미 있는 /api/render-cut-clips(자동 백업 + self-ref 안전 복사 포함)를 그대로 재사용해 같은
// cut_NN.mp4를 입력이자 출력으로 넘긴다. trimStart>0을 허용해 왼쪽(시작점) 트림도 실제로
// 반영되게 한다 — 체크업 탭에서 "왼쪽/오른쪽 중 살릴 쪽 선택"(성준님 요청)이 여기서 해결된다.
app.post('/api/checkup-trim-commit', async (req, res) => {
  const { epNum, cutNo, trimStart, trimEnd } = req.body || {}
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  const ts = Number(trimStart) || 0
  const te = Number(trimEnd)
  if (!(te > ts)) return res.status(400).json({ error: 'trimEnd가 trimStart보다 커야 합니다' })
  try {
    const videoDir = mp.videoDir(epNum)
    const padded = String(cutNo).padStart(2, '0')
    const videoFiles = (() => { try { return fs.readdirSync(videoDir) } catch { return [] } })()
    const savedFile = videoFiles.find(f => new RegExp(`^cut_${padded}(_final|_overlay)?\\.mp4$`, 'i').test(f))
    if (!savedFile) return res.status(400).json({ error: `cut_${padded}.mp4 가 없습니다` })
    const filePath = path.join(videoDir, savedFile)
    const r = await selfFetch('/api/render-cut-clips', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ epNum, cutNo, clips: [{ file: filePath, trimStart: ts, trimEnd: te, useFullDuration: false, keepAudio: true }] }),
    })
    if (r.status !== 200) return res.status(r.status).json(r.body)
    res.json({ success: true, duration: r.body.duration })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/checkup-trim-undo — 방금 트림 커밋한 실제 cut_NN.mp4를 백업본으로 되돌림 ──
// backupCutBeforeOverwrite()가 _manual_work/cut_NN_prev.mp4에 "덮어쓰기 직전 1벌"만 보관하므로
// (슬롯 하나, 누적 안 됨), 이 복구도 가장 최근 트림 1단계만 되돌릴 수 있다 — 체크업 탭의
// 실행취소(↩)가 미리보기는 여러 단계 되돌리지만, 실제 파일은 이 한 단계만 따라간다(2026-10-14,
// 성준님 요청: "↩ 버튼에 실제 파일도 같이 복구하는 기능").
app.post('/api/checkup-trim-undo', async (req, res) => {
  const { epNum, cutNo } = req.body || {}
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const videoDir = mp.videoDir(epNum)
    const padded = String(cutNo).padStart(2, '0')
    const backupPath = path.join(videoDir, '_manual_work', `cut_${padded}_prev.mp4`)
    if (!fs.existsSync(backupPath)) return res.status(404).json({ error: '복구할 백업이 없습니다(이미 복구했거나 트림 이력이 없음)' })
    const outPath = path.join(videoDir, `cut_${padded}.mp4`)
    fs.copyFileSync(backupPath, outPath)
    const duration = await getMediaDuration(outPath)
    res.json({ success: true, duration })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── 체크업 "비주얼 효과" 프리셋 — PDF 13페이지 "마스킹 및 색상 수정 / 오버레이 및 이펙트
// (모션블러·필터링·스타일효과) / 프레임 동결(Freeze) / 역재생(Reverse)" 신규 구현(2026-10-23).
// 값은 src/lib/checkupVisualEffects.js와 동일하게 유지할 것. 클라이언트가 임의 ffmpeg 필터
// 문자열을 보낼 수 없도록 value→filter 매핑을 서버 화이트리스트로만 고정한다.
const CHECKUP_COLOR_FILTERS = {
  vignette: 'vignette=PI/4',
  bw: 'hue=s=0',
  sepia: 'colorbalance=rs=.3:gs=.1:bs=-.2,colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131:0:0:0:0:1',
  highContrast: 'eq=contrast=1.35:saturation=1.15',
  coolTone: 'colorbalance=rs=-.15:gs=0:bs=.18',
  warmTone: 'colorbalance=rs=.15:gs=.05:bs=-.15',
  vintage: 'curves=vintage,vignette=PI/5',
}
const CHECKUP_OVERLAY_FILTERS = {
  // weights는 따옴표 없이: spawn()은 셸을 거치지 않아 리터럴 큰따옴표가 그대로 ffmpeg 필터
  // 파서에 전달돼 "Invalid syntax for weights[0]"로 깨짐(2026-10-23 실측 — 합성 테스트 클립으로 확인).
  motionBlur: 'tmix=frames=3:weights=1 1 1',
  softGlow: 'gblur=sigma=1.2,eq=brightness=0.03:saturation=1.1',
  filmGrain: 'noise=alls=12:allf=t+u',
  vhs: 'curves=vintage,noise=alls=6:allf=t,hue=s=0.85',
}

// ── POST /api/checkup-visual-effect — 위 4종을 실제 cut_NN.mp4에 즉시 반영 ──────────────
// 켄번스(/api/checkup-effect)는 아직 CapCut 배치 전 "의도"만 editMeta.json에 저장해 run-cutter.js가
// 나중에 적용하지만, 이 4종(특히 프레임 동결·역재생)은 "다음 배치 때 반영"할 중간 표현이 마땅치
// 않아 — /api/checkup-trim-commit과 똑같이 이미 다 구워진 파일 자체를 바로 재인코딩한다.
// backupCutBeforeOverwrite로 직전 1벌만 보관하므로, 기존 /api/checkup-trim-undo를 그대로 재사용해
// 되돌릴 수 있다(별도 undo 엔드포인트 불필요 — 트림이든 효과든 "덮어쓰기 직전 1벌" 규칙은 같음).
app.post('/api/checkup-visual-effect', async (req, res) => {
  const { epNum, cutNo, category, value, freezeSec } = req.body || {}
  if (!epNum || cutNo == null) return res.status(400).json({ error: 'epNum, cutNo 필요' })
  try {
    const videoDir = mp.videoDir(epNum)
    const padded = String(cutNo).padStart(2, '0')
    const videoFiles = (() => { try { return fs.readdirSync(videoDir) } catch { return [] } })()
    const savedFile = videoFiles.find(f => new RegExp(`^cut_${padded}(_final|_overlay)?\\.mp4$`, 'i').test(f))
    if (!savedFile) return res.status(400).json({ error: `cut_${padded}.mp4 가 없습니다` })
    const inPath = path.join(videoDir, savedFile)
    const outPath = path.join(videoDir, `cut_${padded}.mp4`)

    let vf = null, af = null
    if (category === 'color') {
      vf = CHECKUP_COLOR_FILTERS[value]
      if (!vf) return res.status(400).json({ error: `알 수 없는 색상 효과: ${value}` })
    } else if (category === 'overlay') {
      vf = CHECKUP_OVERLAY_FILTERS[value]
      if (!vf) return res.status(400).json({ error: `알 수 없는 오버레이 효과: ${value}` })
    } else if (category === 'reverse') {
      vf = 'reverse'; af = 'areverse'
    } else if (category === 'freeze') {
      const n = Math.min(5, Math.max(0.5, Number(freezeSec) || 1.5))
      vf = `tpad=stop_mode=clone:stop_duration=${n}`
      af = `apad=pad_dur=${n}`
    } else {
      return res.status(400).json({ error: `알 수 없는 category: ${category}` })
    }

    // 입력=출력 파일이 같은 경우(항상 그렇다 — cut_NN.mp4를 그대로 다시 씀) ffmpeg가 읽으면서
    // 동시에 같은 파일에 쓸 수 없으므로 /api/render-cut-clips와 동일하게 임시 복사로 피해간다.
    const rawDir = path.join(mp.makingDir(epNum), 'raw')
    fs.mkdirSync(rawDir, { recursive: true })
    const srcPath = path.join(rawDir, `cut_${padded}_effectsrc_${Date.now()}.mp4`)
    fs.copyFileSync(inPath, srcPath)

    backupCutBeforeOverwrite(videoDir, padded)

    const withAudio = await hasAudioStream(srcPath)
    const args = ['-y', '-i', srcPath, '-vf', vf]
    if (withAudio) {
      if (af) args.push('-af', af)
      args.push('-c:a', 'aac', '-b:a', '192k')
    } else {
      args.push('-an')
    }
    args.push('-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-movflags', '+faststart', outPath)

    const code = await new Promise((resolve) => {
      const proc = spawn('ffmpeg', args, { windowsHide: true })
      let errBuf = ''
      proc.stderr.on('data', d => { errBuf += d.toString() })
      proc.on('close', c => { if (c !== 0) console.error('[checkup-visual-effect]', errBuf.slice(-400)); resolve(c) })
      proc.on('error', () => resolve(1))
    })
    try { fs.unlinkSync(srcPath) } catch { /* noop */ }
    if (code !== 0 || !fs.existsSync(outPath)) return res.status(500).json({ error: 'FFmpeg 효과 적용 실패' })

    const duration = await getMediaDuration(outPath)
    res.json({ success: true, duration })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

app.get('/api/code-task-queue', (req, res) => {
  res.json({ tasks: loadTaskQueue() })
})

app.post('/api/code-task-queue/approve', (req, res) => {
  const { id } = req.body || {}
  if (!id) return res.status(400).json({ error: 'id 필요' })
  const tasks = loadTaskQueue()
  const task = tasks.find(t => t.id === id)
  if (!task) return res.status(404).json({ error: '작업을 찾을 수 없습니다' })
  task.status = 'approved'
  task.resolvedAt = new Date().toISOString()
  saveTaskQueue(tasks)
  res.json({ success: true, task })
})

app.post('/api/code-task-queue/reject', (req, res) => {
  const { id } = req.body || {}
  if (!id) return res.status(400).json({ error: 'id 필요' })
  const tasks = loadTaskQueue()
  const task = tasks.find(t => t.id === id)
  if (!task) return res.status(404).json({ error: '작업을 찾을 수 없습니다' })
  task.status = 'rejected'
  task.resolvedAt = new Date().toISOString()
  saveTaskQueue(tasks)
  res.json({ success: true, task })
})
function getEpisodeOrThrow(state, episodeId) {
  const ep = state.episodes?.[episodeId]
  if (!ep) { const e = new Error(`에피소드 ID ${episodeId} 없음`); e.statusCode = 404; throw e }
  return ep
}
// cutIds: cut.id("cut-3") 또는 cut.no(3) 어느 쪽으로 와도 매칭
function filterCutsByIds(cuts, cutIds) {
  if (!Array.isArray(cutIds) || !cutIds.length) return cuts
  const idSet = new Set(cutIds.map(String))
  return cuts.filter(c => idSet.has(String(c.id)) || idSet.has(String(c.no)))
}
function scanFlowImagesByCut(epNum) {
  const dir = mp.imagesDir(epNum)
  const byCut = {}
  if (fs.existsSync(dir)) {
    fs.readdirSync(dir).sort().forEach(file => {
      const m = file.match(/^cut_(\d+)(?:_[a-z0-9]{1,2})?\.(jpg|jpeg|png|webp)$/i)
      if (m) {
        const no = parseInt(m[1], 10)
        if (!byCut[no]) byCut[no] = []
        byCut[no].push(file)
      }
    })
  }
  return byCut
}
// 승인(G2~G4)/완료(G5) 시점에 확정된 산출물의 복사본을 downloads/deliverables/{code}/에 쌓는다.
// 원본(작업 후보 파일)은 그대로 두고 복사만 함 — 실패해도(파일이 아직 없는 등) 승인 자체는
// 막지 않고 경고만 남긴다(2026-08-15 신규, "업로드 준비된 산출물 모음소" 필요 요청).
function copyToDeliverables(episodeCode, srcPath, destFilename) {
  try {
    if (!fs.existsSync(srcPath)) return { copied: false, reason: `원본 없음: ${srcPath}` }
    const dir = deliverablesDir(episodeCode)
    fs.mkdirSync(dir, { recursive: true })
    const destPath = path.join(dir, destFilename)
    fs.copyFileSync(srcPath, destPath)
    return { copied: true, path: destPath }
  } catch (err) {
    return { copied: false, reason: err.message }
  }
}

// 2026-11-16(성준님 지적 — "G4가 관문 역할을 안 한다는게 말이 안 된다"): G4는 "다음 단계로
// 넘기는 관문"이라는 이름인데, 실제로는 G5(최종 영상 조립)를 막는 코드가 어디에도 없었다 —
// 메이킹 탭 버튼이든 자동화 경로든 G4 승인 여부와 무관하게 그냥 눌리면 조립됐다. 영상생성이
// 필요한 컷(VideoTab.jsx needsFlowVideo와 동일 규칙 — GRAPHIC/CAPCUT은 메이킹 탭 자체 리뷰
// 게이트라 제외)에 미승인 컷이 있으면 G5를 막는다.
function needsG4(cutType) { return !['GRAPHIC', 'CAPCUT'].includes(cutType || 'YEORI') }
function checkG4Complete(episodeCode, cuts) {
  const gData = loadGpointsFile()[episodeCode] || {}
  const missing = cuts.filter((c) => needsG4(c.cutType) && !gData[`cut_${c.no}`]?.g4).map((c) => c.no)
  return { ok: missing.length === 0, missing }
}

function approveGForCuts(episodeCode, cuts, gKey) {
  const gData = loadGpointsFile()
  const epData = { ...gData[episodeCode] }
  const now = new Date().toISOString()
  cuts.forEach(c => {
    const key = `cut_${c.no}`
    epData[key] = { ...epData[key], [gKey]: true, updatedAt: now }
  })
  gData[episodeCode] = epData
  saveGpointsFile(gData)
  return cuts.length
}
// gpoints.json이 cut_N 키만 쓰고 에피소드로 구분되지 않으므로, 승인/실행 계열 엔드포인트는
// 항상 "요청한 episodeId가 지금 활성 에피소드와 같다"를 강제해서 다른 에피소드의 gpoints를
// 실수로 덮어쓰는 사고를 막는다. studio_set_episode를 먼저 호출하지 않으면 여기서 막힌다.
function requireActiveEpisode(state, episodeId) {
  if (state.activeEpisodeId !== episodeId) {
    const e = new Error(`episodeId(${episodeId})가 현재 활성 에피소드(${state.activeEpisodeId || '없음'})와 다릅니다 — 먼저 studio_set_episode를 호출하세요`)
    e.statusCode = 409
    throw e
  }
}
// v3 대본의 대사/나레이션 필드에 촬영·제작 메모가 괄호로 섞여 들어오는 경우가 있어
// (예: "아~ 살 것 같다 (음성 오버레이 — Veo3 대사 포함 금지)") TTS가 그대로 읽지 않도록 제거한다.
function stripStageDirections(text) {
  const removed = []
  const clean = text.replace(/\s*\([^)]*\)/g, (m) => { removed.push(m.trim()); return '' }).trim()
  return { clean, removed }
}

// v3 대본 원문(raw) 하나를 파싱해서 지정 에피소드의 cuts/scriptRaw/마스터코드에 반영.
// studio-upload-script(MCP, scriptPath로 파일을 읽어옴)와 /api/script-upload(에이전트
// 리더 채팅, scriptText를 직접 받음) 둘이 파일을 얻는 방식만 다르고 나머지는 완전히
// 동일해서 공유. state는 호출부가 loadStudioState()로 미리 로드해서 넘기고,
// saveStudioState까지 이 함수가 책임진다.
function applyScriptToEpisode(state, episodeId, raw) {
  if (!isV3Format(raw)) {
    const e = new Error('v3 표준 포맷([CUT N] + SC/SP/PL 필드 + KR(한글 컨펌본) 섹션)이 아닙니다')
    e.statusCode = 400
    throw e
  }
  const cuts = parseCutsV3(raw)
  if (!cuts.length) {
    const e = new Error('v3 포맷 파싱 실패 — [CUT N] 블록을 확인하세요')
    e.statusCode = 400
    throw e
  }
  const { masterCode, epHeaderRaw } = parseV3GlobalHeader(raw)

  const ep = getEpisodeOrThrow(state, episodeId)
  ep.cuts = cuts
  ep.scriptRaw = raw
  if (masterCode || epHeaderRaw) {
    ep.episode = { ...ep.episode, ...(masterCode ? { masterCode } : {}), ...(epHeaderRaw ? { epHeaderRaw } : {}) }
  }
  state.episodes[episodeId] = ep

  if (state.activeEpisodeId === episodeId) {
    state.cuts = ep.cuts
    state.scriptRaw = ep.scriptRaw
    state.episode = ep.episode
  }
  saveStudioState(state)
  // episode.code(생성 시 확정한 정식 식별자)와 대본에서 파싱된 masterCode가 다르면 경고만 —
  // 어느 쪽 값도 여기서 되돌리거나 덮어쓰지 않는다(둘 다 위에서 이미 그대로 저장됨).
  const codeMismatch = !!(ep.episode?.code && masterCode && ep.episode.code !== masterCode)
  return { cuts, cutCount: cuts.length, masterCode, epHeaderRaw, codeMismatch }
}

// ① studio-set-episode — 대상 에피소드를 studio-state.json 최상위(활성 에피소드)로 전환
mcpRouter.post('/studio-set-episode', (req, res) => {
  const { episodeId } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    swapServerTabState(state, episodeId)
    state.activeEpisodeId = episodeId
    state.episode = ep.episode
    state.cuts = ep.cuts
    state.scriptRaw = ep.scriptRaw || ''
    saveStudioState(state)
    res.json({ success: true, episodeId, episode: state.episode, cutCount: (state.cuts || []).length })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── 에피소드별 탭 상태(클라이언트 AppContext.swapTabState 와 같은 규칙, 2026-09-21) ──────────────
// videoTabState 등은 컷 id("cut-1")로 키를 잡아 에피소드끼리 겹치므로, 활성 에피소드의 값만 최상위에 두고
// 비활성 에피소드의 값은 episodes[id].tabState 에 보관한다. 활성 에피소드를 바꿀 때 반드시 함께 맞바꿀 것.
const TAB_STATE_DEFAULTS = () => ({
  videoTabState: { videoClips: {}, g4Approved: {}, selectedCutId: null, subtitles: {} },
  ttsTabState: { audioUrls: {}, audioTexts: {}, g3Confirmed: {}, focusCutId: null },
  voiceInsertState: { tracks: {} },
  studioTabState: { imageRatio: {} },
})
function swapServerTabState(state, toId) {
  const cur = state.activeEpisodeId
  if (cur === toId) return
  const defs = TAB_STATE_DEFAULTS()
  if (cur && state.episodes?.[cur]) {
    const stash = {}
    for (const k of Object.keys(defs)) stash[k] = state[k] ?? defs[k]
    state.episodes[cur] = { ...state.episodes[cur], tabState: stash }
  }
  const src = state.episodes?.[toId]?.tabState || {}
  for (const k of Object.keys(defs)) state[k] = { ...defs[k], ...(src[k] || {}) }
}

// ── GET /api/episodes · GET /api/episodes/:episodeId — 에피소드 목록/컷 요약(읽기전용) ──
// code_generator_v1.html(Codi_GEN, file://) 사이드바·컷 목록 전용(2026-09-27 코디젠 개편).
// /api/studio-state 는 studio-secrets.json(apiKeys)까지 병합해 내려주므로 정적 페이지에 쓰기엔
// 과함 — 필요한 필드만 추려 준다. 상태를 바꾸지 않는다(활성 전환은 /api/set-active-episode).
function episodeSummaryForList(id, ep) {
  const e = ep?.episode || {}
  return {
    id,
    code: resolveEpisodeCode(e, id),
    title: e.title || '',
    contentType: e.contentType || '',
    number: e.number ?? null,
    topicCode: e.topicCode || '',
    scnCode: e.scnCode || '',
    cutCount: (ep?.cuts || []).length,
    masterCode: typeof e.masterCode === 'string' ? e.masterCode : '',
    createdAt: ep?.createdAt || null,
  }
}

app.get('/api/episodes', (req, res) => {
  try {
    const state = loadStudioState()
    const episodes = Object.entries(state.episodes || {}).map(([id, ep]) => episodeSummaryForList(id, ep))
    res.json({ ok: true, activeEpisodeId: state.activeEpisodeId || null, episodes })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

app.get('/api/episodes/:episodeId', (req, res) => {
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, req.params.episodeId)
    const hasText = (v) => typeof v === 'string' && v.trim() !== ''
    const cuts = (ep.cuts || []).map(c => ({
      no: c.no,
      cutTitle: c.cutTitle || '',
      cutType: c.cutType || '',
      scene: c.scene || '',
      character: c.character || '',
      duration: Number(c.duration) || null,
      segCount: Array.isArray(c.segments) && c.segments.length > 1 ? c.segments.length : 1,
      hasDialogue: hasText(c.dialogue),
      hasNarration: hasText(c.narration),
      hasImagePrompt: hasText(c.imagePrompt),
      hasVideoPrompt: hasText(c.videoPrompt),
      masterCode: c.masterCode && typeof c.masterCode === 'object' ? c.masterCode : null,
    }))
    res.json({ ok: true, episode: episodeSummaryForList(req.params.episodeId, ep), cuts })
  } catch (err) {
    res.status(err.statusCode || 500).json({ ok: false, error: err.message })
  }
})

// ── POST /api/episodes/:episodeId/delete — 코디젠 사이드바에서 에피소드 삭제(2026-09-28 성준님) ──
// 안전장치: 스튜디오에서 지금 열린(LIVE) 에피소드·마지막 1개는 거부, 지우기 전 휴지통(downloads/state/episode-trash)에
// 에피소드 전체를 저장(복구용), 미디어 폴더는 건드리지 않음. 파일을 바꾸면 열린 스튜디오는 다음 저장 때 409 → 최신본을
// 다시 불러오므로(mtime 가드) 지운 에피소드가 되살아나지 않는다.
app.post('/api/episodes/:episodeId/delete', (req, res) => {
  try {
    const statePath = path.join(CODE_ROOT, 'studio-state.json')
    const state = JSON.parse(fs.readFileSync(statePath, 'utf-8'))
    const id = req.params.episodeId
    const ep = state.episodes?.[id]
    if (!ep) return res.status(404).json({ error: '에피소드를 찾을 수 없어요' })
    if (state.activeEpisodeId === id) return res.status(409).json({ error: '스튜디오에서 지금 열려 있는(LIVE) 에피소드라 지울 수 없어요 — 스튜디오에서 다른 에피소드를 연 뒤 다시 시도해 주세요' })
    if (Object.keys(state.episodes).length <= 1) return res.status(409).json({ error: '마지막 남은 에피소드는 지울 수 없어요' })
    const code = resolveEpisodeCode(ep.episode, id) || id
    const trashDir = mp.statePath('episode-trash')
    fs.mkdirSync(trashDir, { recursive: true })
    const trashFile = path.join(trashDir, `${String(code).replace(/[^\w.-]/g, '_')}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`)
    fs.writeFileSync(trashFile, JSON.stringify({ episodeId: id, deletedAt: new Date().toISOString(), episode: ep }, null, 2), 'utf-8')
    delete state.episodes[id]
    state.openTabIds = (state.openTabIds || []).filter((t) => t !== id)
    fs.writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf-8')
    console.log(`[episodes] 삭제: ${code} (${id}) → 휴지통 ${path.basename(trashFile)}`)
    res.json({ ok: true, code, trash: path.relative(mp.DOWNLOADS, trashFile) })
  } catch (err) { res.status(500).json({ error: err.message }) }
})

// ── POST /api/episodes — 신규 에피소드 생성(에이전트 리더 채팅의 create_episode 액션 전용,
// content_matrix_v3.html의 file:// 페이지가 직접 호출하므로 /api/script-upload·/api/pipeline/*와
// 같은 패턴으로 인증 없이 둠). 지금까지 에피소드 생성은 스튜디오 UI의 "+ 새 에피소드 추가"
// 폼(사람이 직접)으로만 가능했고 채팅/MCP 어디에도 없었던 걸 처음 채움(2026-08-17).
//
// 번호는 반드시 "전체 에피소드 통틀어 최댓값+1"(전역 유일 카운터)로 매긴다 — App.jsx/
// AppContext.jsx의 ADD_EPISODE와 동일한 계산. 콘텐츠유형별로 독립 계산하면 안 됨: 바로 오늘
// 오전에 episode.number가 유형별 독립이라 서로 다른 에피소드가 같은 번호를 가져서
// downloads/flow/ep{N}/ 폴더를 실제로 공유하는 사고를 겪고 전역 카운터로 되돌렸는데, 여기서
// 다시 유형별로 매기면 그 버그가 그대로 재발한다.
app.post('/api/episodes', (req, res) => {
  const { contentType, title, storyBrief, cuts: cutsIn } = req.body || {}
  const VALID_TYPES = ['SF', 'LF', 'IG_R', 'IG_P', 'IG_S', 'IG_H', 'IG_M', 'TK', 'JR_P', 'JR_R']
  if (!VALID_TYPES.includes(contentType)) {
    return res.status(400).json({ error: `contentType은 ${VALID_TYPES.join('/')} 중 하나여야 합니다` })
  }
  try {
    const state = loadStudioState()
    if (!state.episodes) state.episodes = {}
    const nextNumber = Math.max(0, ...Object.values(state.episodes).map(e => e.episode.number)) + 1
    // 인스타(IG_R/IG_P)는 실제 운영 코드 체계(IG_R04 → IG_R05)를 따른다 — 전역 번호로 IG_R_E100 이 되어 폴더·운영실과
    // 어긋났다(2026-09-25 IG_R05). body.code 로 직접 지정도 가능(중복이면 거부).
    const codes = Object.values(state.episodes).map(e => String(e.episode.code || ''))
    let code
    if (req.body?.code) {
      code = String(req.body.code).trim()
      if (!/^[A-Z_]+\d{2,3}$/.test(code)) return res.status(400).json({ error: `code 형식 오류: ${code} (예: IG_R06)` })
      if (codes.includes(code)) return res.status(409).json({ error: `이미 있는 코드: ${code}` })
    } else if (contentType === 'IG_R' || contentType === 'IG_P') {
      const nn = Math.max(0, ...codes.map(c => (c.match(new RegExp(`^${contentType}(\\d{2,3})$`)) || [])[1]).filter(Boolean).map(Number).filter(n => n < 90))
      code = `${contentType}${String(nn + 1).padStart(2, '0')}`
    } else {
      code = `${contentType}_E${String(nextNumber).padStart(2, '0')}`
    }
    const id = `ep_${Date.now()}`

    const makeCut = (no, seed) => ({
      id: `cut-${no}`, no,
      scene: seed?.scene || '', action: seed?.action || '', character: seed?.character || '서여리',
      dialogue: seed?.dialogue || '', narration: seed?.narration || '', imagePrompt: seed?.imagePrompt || '',
      duration: seed?.duration || 5, cutType: seed?.cutType || 'YEORI', cutMark: 'NORMAL',
    })
    // 후보 풀에서 이미 컷 단위로 완성된 한글대본을 코드로 파싱해 보낸 경우(2026-09-29,
    // "API는 정답이 보이는 상황에서만 쓴다" — 성준님 원칙) — Claude 호출 없이 그대로 반영.
    // 형식이 안 맞는 필드만 있어도(scene/action 등) 그냥 받아들이고, 없으면 기본값으로 채움.
    const cuts = Array.isArray(cutsIn) && cutsIn.length
      ? cutsIn.map((c, i) => makeCut(i + 1, c))
      : Array.from({ length: 7 }, (_, i) => makeCut(i + 1))

    const newEp = {
      id,
      episode: {
        number: nextNumber,
        title: title || '',
        location: '카페',
        mood: '감성',
        cutCount: cuts.length,
        contentType,
        topicCode: 'PSY',
        scnCode: 'DOC',
        instaNum: /^IG_/.test(code) ? (code.match(/(\d+)$/) || [])[1] || '' : '',
        character: '서여리 - 20대 초반 한국 여성, 긴 웨이비 다크 브라운 헤어, 자연스러운 피부결, 골드 목걸이, K-모델 포스, 차분하지만 가끔은 엉뚱한 반전매력, AI 크리에이터',
        code,
        // 후보 풀(content_matrix_v3.html)에서 "대본생성으로 바로" 보낼 때 스토리 기획/
        // 한글대본을 여기 심어두면, 대본 생성 탭의 "AI로 스토리 디벨롭"/"Claude로 대본 생성"이
        // 그대로 이어받는다(2026-09-29, ScriptGenTab의 storyBrief 사용 배선과 동일 필드).
        ...(storyBrief ? { storyBrief } : {}),
      },
      cuts,
      scriptRaw: '',
      createdAt: new Date().toISOString(),
    }

    state.episodes[id] = newEp
    swapServerTabState(state, id)
    state.activeEpisodeId = id
    state.episode = newEp.episode
    state.cuts = newEp.cuts
    state.scriptRaw = ''
    if (!Array.isArray(state.openTabIds)) state.openTabIds = []
    if (!state.openTabIds.includes(id)) state.openTabIds.push(id)

    saveStudioState(state)
    res.json({ success: true, episodeId: id, code, title: newEp.episode.title, number: nextNumber })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── POST /api/set-active-episode — content_matrix_v3.html(file://) 사이드바에서 스튜디오
// 활성 에피소드를 전환. /api/mcp/studio-set-episode 와 동일 로직이나 인증 없음
// (/api/episodes·/api/script-upload 와 같은 패턴 — file:// 페이지가 직접 호출).
app.post('/api/set-active-episode', (req, res) => {
  const { episodeId } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    swapServerTabState(state, episodeId)
    state.activeEpisodeId = episodeId
    state.episode = ep.episode
    state.cuts = ep.cuts
    state.scriptRaw = ep.scriptRaw || ''
    saveStudioState(state)
    res.json({ success: true, episodeId, title: ep.episode?.title, cutCount: (state.cuts || []).length })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ② studio-upload-script — v3 표준 포맷 대본 파일을 읽어 해당 에피소드의 cuts로 반영
mcpRouter.post('/studio-upload-script', (req, res) => {
  const { episodeId, scriptPath } = req.body || {}
  if (!episodeId || !scriptPath) return res.status(400).json({ error: 'episodeId, scriptPath 필요' })
  try {
    const resolvedPath = path.isAbsolute(scriptPath) ? scriptPath : path.join(CODE_ROOT, scriptPath)
    if (!fs.existsSync(resolvedPath)) return res.status(404).json({ error: `파일 없음: ${resolvedPath}` })
    const raw = fs.readFileSync(resolvedPath, 'utf-8')

    const state = loadStudioState()
    const { cutCount, masterCode, epHeaderRaw, codeMismatch } = applyScriptToEpisode(state, episodeId, raw)
    res.json({ success: true, cutCount, masterCode, epHeaderRaw, codeMismatch })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ②-b /api/script-upload — 에이전트 리더 채팅(content_matrix_v3.html, file:// 정적 페이지)
// 전용 공개 엔드포인트. studio-upload-script(위)는 MCP_BRIDGE_SECRET Bearer 인증이 필요한데
// file://로 여는 채팅 페이지는 그 시크릿을 안전하게 보관할 수 없어서(스튜디오 연동 탭의
// /api/studio-status-public과 같은 이유), 파이프라인 제어(/api/pipeline/*)와 같은 패턴으로
// 인증 없는 로컬 전용 엔드포인트를 별도로 둔다. scriptText(채팅에 붙여넣은 원문)와 scriptPath
// (로컬 파일 경로, studio-upload-script와 동일한 절대/상대경로 해석) 둘 다 지원 — 어느 쪽이든
// 최종적으로 downloads/script/{episodeCode}/script_v3.txt에 정식 저장. 지금까지 대본 파일을
// 어디에 둘지 정해진 위치가 없어 사람이 임의 경로를 만들던 문제를 같이 해결한다.
// 사용자 확정(2026-08-15): 채팅 업로드는 G1(대본) 승인까지 자동으로 같이 처리한다 — G1은
// (G2/G3/G4와 달리) 검토할 생성물이 없는 단계라 "사람이 붙여넣은 대본을 그대로 채택" 이상의
// 의미가 없다고 판단.
app.post('/api/script-upload', (req, res) => {
  const { episodeId, scriptText: bodyScriptText, scriptPath: inputScriptPath } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  if (!bodyScriptText && !inputScriptPath) {
    return res.status(400).json({ error: 'scriptText 또는 scriptPath 중 하나가 필요합니다' })
  }

  let scriptText = bodyScriptText
  if (!scriptText) {
    const resolvedPath = path.isAbsolute(inputScriptPath) ? inputScriptPath : path.join(CODE_ROOT, inputScriptPath)
    if (!fs.existsSync(resolvedPath)) return res.status(404).json({ error: `파일 없음: ${resolvedPath}` })
    try {
      scriptText = fs.readFileSync(resolvedPath, 'utf-8')
    } catch (err) {
      return res.status(500).json({ error: `파일 읽기 실패: ${err.message}` })
    }
  }

  try {
    const state = loadStudioState()
    requireActiveEpisode(state, episodeId)
    const { cuts, cutCount, masterCode, epHeaderRaw, codeMismatch } = applyScriptToEpisode(state, episodeId, scriptText)

    const ep = getEpisodeOrThrow(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const dir = scriptDir(episodeCode)
    fs.mkdirSync(dir, { recursive: true })
    const scriptPath = path.join(dir, 'script_v3.txt')
    fs.writeFileSync(scriptPath, scriptText, 'utf-8')

    const approvedCount = approveGForCuts(episodeCode, cuts, 'g1')

    res.json({ success: true, scriptPath, cutCount, masterCode, epHeaderRaw, codeMismatch, approvedCount })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ③ studio-approve-g1 — G1(대본) 승인 (cutIds 생략 시 전체 컷)
mcpRouter.post('/studio-approve-g1', (req, res) => {
  const { episodeId, cutIds } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const targetCuts = filterCutsByIds(ep.cuts || [], cutIds)
    const approvedCount = approveGForCuts(episodeCode, targetCuts, 'g1')
    res.json({ success: true, approvedCount })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ④ studio-run-g2 — Nano Banana(Gemini image) API 로 컷별 이미지 생성.
//    (2026-09-08 재구현) Flow 웹 puppeteer 폐기 → API 직접 호출. 무료 500장/일, 크레딧 게이트 없음.
//    각 컷의 CH(masterCode.ch)로 등장 캐릭터를 해석 → characters.json 의 얼굴 이미지를 참조로 첨부해
//    서여리/한지아 일관성 유지. GRAPHIC/CAPCUT/인서트(ip 없음) 컷은 대상 아님.
mcpRouter.post('/studio-run-g2', async (req, res) => {
  const { episodeId, cutIds, force, model } = req.body || {}
  const modelKey = ['flash', 'nb2', 'pro'].includes(model) ? model : NANO_BANANA_DEFAULT
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)

    const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    const apiKey = secrets.apiKeys?.gemini
    if (!apiKey) return res.status(400).json({ error: 'Gemini API 키가 studio-secrets.json 에 없습니다 (스튜디오 앱 상단 GEMINI 칸에 입력 후 확인)' })

    const epNum = ep.episode?.number
    const imgDir = mp.imagesDir(epNum)
    fs.mkdirSync(imgDir, { recursive: true })
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const gData = loadGpointsFile()[episodeCode] || {}
    const imgFiles = (() => { try { return fs.readdirSync(imgDir) } catch { return [] } })()
    const hasImageAlready = (c) => {
      const p = String(c.no).padStart(2, '0')
      const g = gData[`cut_${c.no}`] || {}
      if (g.selectedImage && imgFiles.includes(g.selectedImage)) return true
      return imgFiles.some(f => new RegExp(`^cut_${p}(_[a-z0-9]+)?\\.(jpe?g|png|webp)$`, 'i').test(f))
    }

    // imagePrompt(우선) 또는 ip. GRAPHIC/CAPCUT 및 프롬프트 없는 인서트(201~206 등) 제외.
    const promptOf = (c) => (c.imagePrompt?.trim() || c.ip?.trim() || '')
    const eligible = filterCutsByIds(ep.cuts || [], cutIds)
      .filter(c => promptOf(c) && !['GRAPHIC', 'CAPCUT'].includes(c.cutType))
    if (!eligible.length) return res.status(400).json({ error: '이미지 생성 대상 컷이 없습니다 (imagePrompt 없음 또는 GRAPHIC/CAPCUT)' })

    // 이미 이미지가 등록된 컷은 제외 (force:true 면 전부 재생성)
    const skippedExisting = force ? [] : eligible.filter(hasImageAlready).map(c => c.no)
    const targetCuts = force ? eligible : eligible.filter(c => !hasImageAlready(c))
    if (!targetCuts.length) {
      return res.json({ success: true, generatedCount: 0, failCount: 0, results: [], skippedExisting,
        note: `대상 컷 ${eligible.length}개 전부 이미 이미지가 있습니다 — 재생성하려면 force:true` })
    }

    // 구글 rate-limit/제재 방지 — 앞 컷 완료 후 다음 컷 시작까지 최소 간격.
    const GAP_MS = 20_000

    const results = []
    for (let i = 0; i < targetCuts.length; i++) {
      const c = targetCuts[i]
      try {
        // 재생성이 아니라 최초 생성이므로 항상 cut_NN_a.jpg 에 (keepExisting=false)
        results.push(await genImageForCut(ep, c, { apiKey, modelKey, keepExisting: false }))
      } catch (err) {
        results.push({ cutNo: c.no, status: 'error', error: err.message })
      }
      // 마지막 컷이 아니면 다음 시작 전 대기
      if (i < targetCuts.length - 1) await new Promise(r => setTimeout(r, GAP_MS))
    }
    const failCount = results.filter(r => r.status === 'error').length
    res.json({
      success: failCount === 0,
      generatedCount: results.filter(r => r.status === 'ok').length,
      failCount,
      gapMs: GAP_MS,
      ...(skippedExisting.length ? { skippedExisting } : {}),
      results,
      note: 'G2 승인은 별도 — studio_approve_g2 로 컷별 선택본 지정',
    })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ⑤ studio-approve-g2 — 지정한 컷의 생성된 이미지 중 하나를 G2 선택본으로 승인
mcpRouter.post('/studio-approve-g2', (req, res) => {
  const { episodeId, cutId, imageIndex } = req.body || {}
  if (!episodeId || cutId == null) return res.status(400).json({ error: 'episodeId, cutId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const cut = (ep.cuts || []).find(c => String(c.id) === String(cutId) || String(c.no) === String(cutId))
    if (!cut) return res.status(404).json({ error: `컷을 찾을 수 없음: ${cutId}` })

    const epNum = ep.episode?.number
    const byCut = scanFlowImagesByCut(epNum)
    const files = byCut[cut.no] || []
    if (!files.length) return res.status(404).json({ error: `CUT ${cut.no}의 생성된 이미지가 없습니다 (${mp.imagesDir(epNum)})` })
    const idx = Number.isInteger(imageIndex) && imageIndex >= 0 && imageIndex < files.length ? imageIndex : 0
    const filename = files[idx]

    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const gData = loadGpointsFile()
    const epData = { ...gData[episodeCode] }
    const key = `cut_${cut.no}`
    epData[key] = { ...epData[key], g2: true, selectedImage: filename, updatedAt: new Date().toISOString() }
    gData[episodeCode] = epData
    saveGpointsFile(gData)

    const ext = path.extname(filename) || '.jpg'
    const deliverable = copyToDeliverables(
      episodeCode,
      path.join(mp.imagesDir(epNum), filename),
      `cut_${String(cut.no).padStart(2, '0')}_image${ext}`,
    )
    res.json({ success: true, cutNo: cut.no, selectedImage: filename, availableImages: files, deliverable })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ElevenLabs TTS 한 세그먼트 → Buffer
async function elevenLabsTTS(apiKey, voiceId, text) {
  const upstream = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
    method: 'POST',
    headers: { 'xi-api-key': apiKey, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
  })
  if (!upstream.ok) {
    const errBody = await upstream.json().catch(() => ({}))
    throw new Error(errBody.detail?.message || `ElevenLabs HTTP ${upstream.status}`)
  }
  return Buffer.from(await upstream.arrayBuffer())
}

// mp3 여러 개 → 하나로 이어붙이기 (다중 화자 대사: 화자별 세그먼트를 순서대로)
async function concatMp3Files(files, dest) {
  if (files.length === 1) { fs.copyFileSync(files[0], dest); return }
  const inputs = files.flatMap(f => ['-i', f])
  const filter = files.map((_, i) => `[${i}:a]`).join('') + `concat=n=${files.length}:v=0:a=1[out]`
  const code = await runFFmpegCmd([...inputs, '-filter_complex', filter, '-map', '[out]', '-y', dest])
  if (code !== 0 || !fs.existsSync(dest)) throw new Error(`mp3 concat 실패 (ffmpeg code ${code})`)
}

// 세그(cut.segments, 예 [8,8,10]) 컷의 TTS 슬라이스 계산 — 세그 개수 > 1 일 때만 배열, 아니면 null.
// buildSegClipPrompt(vpDialogue.js)와 같은 규칙(트림 반영 segSecs 가중치 + splitDialogueBySeg)으로
// 원문을 나눠, 영상 클립 k 의 립싱크 대사와 오디오 세그 k 의 텍스트가 일치하게 한다.
// 각 슬라이스는 기존 파이프라인(splitSpeakerSegments → cleanForTTS)을 그대로 통과시킨다.
// 화자는 정제된 화자 세그 기준으로 보존한다(아래 (2)).
function planSegmentTTS(cut, raw) {
  const combo = Array.isArray(cut?.segments)
    ? cut.segments.map(s => (s && typeof s === 'object' ? Number(s.sec) : Number(s))).filter(n => SEG_UNITS.includes(n))
    : []
  if (combo.length <= 1) return null
  const DU = Number(cut.duration) || 0
  const trimTotal = Math.max(0, combo.reduce((a, b) => a + b, 0) - DU)
  const trimStart = Math.floor(trimTotal / 2), trimEnd = Math.ceil(trimTotal / 2)
  const segSecs = combo.map((sec, k) => sec - (k === 0 ? trimStart : 0) - (k === combo.length - 1 ? trimEnd : 0))
  const n = combo.length
  // (1) 수동 "||" 분할이 세그 수와 맞으면 그대로 존중(splitDialogueBySeg 와 동일 규칙) — 각 조각을 개별 정제
  if (String(raw).includes('||') && String(raw).split('||').length === n) {
    let lastSpeaker = null
    return splitDialogueBySeg(raw, n, { segSecs }).map((txt, i) => {
      const segs = splitSpeakerSegments(txt).map(sg => ({ ...sg }))
      for (const sg of segs) { if (sg.speaker) lastSpeaker = sg.speaker; else if (lastSpeaker) sg.speaker = lastSpeaker }
      return { k: i + 1, segs }
    })
  }
  // (2) 화자 표기가 있는 원문을 문장 단위로 자르면 따옴표·화자명이 끊겨 화자 인식이 깨지므로,
  //     먼저 화자 세그(정제본)로 만든 뒤 그 이어붙인 텍스트를 splitDialogueBySeg 로 나누고,
  //     각 조각이 걸친 화자 구간으로 되돌려 매핑한다(화자 보존).
  const spk = splitSpeakerSegments(raw)
  let full = '', ranges = []
  for (const sg of spk) {
    if (full) full += ' '
    ranges.push({ start: full.length, end: full.length + sg.text.length, speaker: sg.speaker })
    full += sg.text
  }
  const parts = splitDialogueBySeg(full, n, { segSecs })
  let cursor = 0
  return parts.map((txt, i) => {
    let start = txt ? full.indexOf(txt, cursor) : -1
    if (start < 0) start = cursor
    const end = txt ? Math.min(full.length, start + txt.length) : start
    cursor = end
    const segs = []
    for (const r of ranges) {
      const a = Math.max(start, r.start), b = Math.min(end, r.end)
      if (b <= a) continue
      const text = full.slice(a, b).trim()
      if (!text) continue
      const prev = segs[segs.length - 1]
      if (prev && prev.speaker === r.speaker) prev.text += ' ' + text
      else segs.push({ speaker: r.speaker, text })
    }
    return { k: i + 1, segs }
  })
}

// ⑥ studio-run-g3 — ElevenLabs TTS로 대사/나레이션 오디오 생성 (컷당 1개 파일)
//    cut.segments 가 2개 이상이면 추가로 세그별 cut_NN_s{k}.mp3 도 만들고 합본 cut_NN.mp3 는 그것들을 이어붙여 만든다.
//    다중 화자 대사(`지아 "…" / 여리 "…"`)는 화자별로 쪼개 각자 목소리로 생성 후 이어붙임.
//    화자별 목소리: state.ttsSettings.speakerVoices[화자] → 없으면 기본 voiceId.
//    지문·화자명·따옴표·슬래시는 server/lib/ttsText.js(cleanForTTS)로 정제 — 클라 TTS 탭과 동일.
mcpRouter.post('/studio-run-g3', async (req, res) => {
  const { episodeId, cutIds } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const secretsPath = path.join(CODE_ROOT, 'studio-secrets.json')
    const secrets = fs.existsSync(secretsPath) ? JSON.parse(fs.readFileSync(secretsPath, 'utf-8')) : {}
    const apiKey = secrets.apiKeys?.elevenLabs
    if (!apiKey) return res.status(400).json({ error: 'ElevenLabs API 키가 studio-secrets.json에 없습니다 (스튜디오 앱에서 먼저 연동하세요)' })

    const defaultVoice = state.ttsSettings?.voiceId || DEFAULT_YEORI_VOICE_ID
    const speakerVoices = state.ttsSettings?.speakerVoices || {}
    const readingMap = state.ttsSettings?.readingMap || {}   // 읽기 교정 (TTS 탭과 동일 사전)
    const voiceFor = (speaker) => {
      if (!speaker) return defaultVoice
      if (speakerVoices[speaker]) return speakerVoices[speaker]
      // 별칭 느슨 매칭: 스크립트의 '지아' ↔ 탭에 등록된 '한지아' 등
      const k = Object.keys(speakerVoices).find(key => key.includes(speaker) || speaker.includes(key))
      return (k && speakerVoices[k]) || defaultVoice
    }
    const epNum = ep.episode?.number
    // 릴스(IG_R): 대사는 Flow 영상 자체 음성을 쓰므로 TTS 는 나레이션(NR)만 — 최종본(reelFinalize)이 컷 시작에 믹스한다.
    // 대사+나레이션이 같이 있는 컷은 cut_NN_nr.mp3 로 따로 저장(대사 TTS 와 섞이지 않게). 2026-09-25
    const narrOnly = req.body?.narrationOnly ?? /^IG_R/i.test(String(resolveEpisodeCode(ep.episode, episodeId) || ''))
    const targetCuts = filterCutsByIds(ep.cuts || [], cutIds).filter(c => narrOnly ? c.narration?.trim() : (c.dialogue?.trim() || c.narration?.trim()))
    if (!targetCuts.length) return res.status(400).json({ error: narrOnly ? '나레이션(NR)이 있는 컷이 없습니다(릴스는 대사 TTS 를 만들지 않음)' : '대사/나레이션이 있는 컷이 없습니다' })

    // 화자별 세그먼트로 분리 (+ 지문/화자명/따옴표 정제). 세그먼트 text 는 이미 정제본.
    const prepared = targetCuts.map(c => {
      const raw = narrOnly ? (c.narration?.trim() || '') : (c.dialogue?.trim() || c.narration?.trim() || '')
      const segs = splitSpeakerSegments(raw)
      const removed = cleanForTTS(raw).removed
      return { cut: c, segs, removed, segSlices: planSegmentTTS(c, raw) }
    })
    const empties = prepared.filter(p => !p.segs.length)
    const toGenerate = prepared.filter(p => p.segs.length)
    if (!toGenerate.length) return res.status(400).json({ error: '정제 후 남는 텍스트가 없습니다 (대사가 전부 지문/메모였음)' })

    // ── ElevenLabs 잔여 글자수 사전 체크 ──
    const totalChars = toGenerate.reduce((sum, p) => sum + (p.segSlices
      ? p.segSlices.reduce((a, sl) => a + sl.segs.reduce((s, seg) => s + seg.text.length, 0), 0)
      : p.segs.reduce((s, seg) => s + seg.text.length, 0)), 0)
    try {
      const userRes = await fetch('https://api.elevenlabs.io/v1/user', { headers: { 'xi-api-key': apiKey } })
      if (userRes.ok) {
        const userData = await userRes.json()
        const limit = userData.subscription?.character_limit
        const used = userData.subscription?.character_count
        if (Number.isFinite(limit) && Number.isFinite(used) && (limit - used) < totalChars) {
          return res.status(400).json({ error: `ElevenLabs 잔여 글자수 부족 (필요: ${totalChars}자, 잔여: ${limit - used}자)`, remaining: limit - used, needed: totalChars })
        }
      }
    } catch { /* 잔여량 조회 실패해도 생성은 막지 않음 */ }

    const audioDir = mp.audioDir(epNum)
    fs.mkdirSync(audioDir, { recursive: true })

    const results = empties.map(p => ({ cutNo: p.cut.no, status: 'skipped', reason: '정제 후 텍스트 없음 (지문/메모만 있었음)', removed: p.removed }))
    for (const p of toGenerate) {
      const c = p.cut
      const padded = String(c.no).padStart(2, '0')
      const dest = path.join(audioDir, narrOnly && c.dialogue?.trim() ? `cut_${padded}_nr.mp3` : `cut_${padded}.mp3`)
      if (p.segSlices) {
        // ── 세그 컷: 세그별 mp3(cut_NN_s{k}.mp3) 생성 → 순서대로 이어붙여 합본 ──
        const segResults = []
        const segFiles = []
        const segTmp = []
        try {
          for (const sl of p.segSlices) {
            const segDest = path.join(audioDir, `cut_${padded}_s${sl.k}.mp3`)
            if (!sl.segs.length) {   // 이 세그에 읽을 텍스트가 없음 — 묵음 세그, 낡은 파일 정리
              try { fs.unlinkSync(segDest) } catch { /* 없으면 무시 */ }
              segResults.push({ seg: sl.k, status: 'empty', path: null })
              continue
            }
            const sparts = []
            for (let i = 0; i < sl.segs.length; i++) {
              const sg = sl.segs[i]
              const buf = await elevenLabsTTS(apiKey, voiceFor(sg.speaker), applyReadings(sg.text, readingMap))
              const pf = path.join(audioDir, `.cut_${padded}_s${sl.k}_p${i}.mp3`)
              fs.writeFileSync(pf, buf)
              sparts.push(pf); segTmp.push(pf)
            }
            await concatMp3Files(sparts, segDest)
            segFiles.push(segDest)
            const spk = [...new Set(sl.segs.map(x => x.speaker).filter(Boolean))]
            segResults.push({ seg: sl.k, path: segDest, speakers: spk, voices: spk.map(voiceFor) })
          }
          await concatMp3Files(segFiles, dest)
          const speakers = [...new Set(p.segSlices.flatMap(sl => sl.segs.map(x => x.speaker)).filter(Boolean))]
          results.push({
            cutNo: c.no, status: 'ok', path: dest,
            ...(speakers.length ? { speakers, voices: speakers.map(voiceFor) } : {}),
            ...(p.removed.length ? { removedNotes: p.removed } : {}),
            segments: segResults,
          })
        } catch (err) {
          results.push({ cutNo: c.no, status: 'error', error: err.message, segments: segResults })
        } finally {
          segTmp.forEach(f => { try { fs.unlinkSync(f) } catch { /* 임시파일 정리 실패 무시 */ } })
        }
        continue
      }
      const parts = []
      try {
        for (let i = 0; i < p.segs.length; i++) {
          const seg = p.segs[i]
          const buf = await elevenLabsTTS(apiKey, voiceFor(seg.speaker), applyReadings(seg.text, readingMap))
          const pf = path.join(audioDir, `.cut_${padded}_p${i}.mp3`)
          fs.writeFileSync(pf, buf)
          parts.push(pf)
        }
        await concatMp3Files(parts, dest)
        const speakers = [...new Set(p.segs.map(s => s.speaker).filter(Boolean))]
        results.push({
          cutNo: c.no, status: 'ok', path: dest,
          ...(speakers.length ? { speakers, voices: speakers.map(voiceFor) } : {}),
          ...(p.removed.length ? { removedNotes: p.removed } : {}),
        })
      } catch (err) {
        results.push({ cutNo: c.no, status: 'error', error: err.message })
      } finally {
        parts.forEach(f => { try { fs.unlinkSync(f) } catch { /* 임시파일 정리 실패 무시 */ } })
      }
    }
    const failCount = results.filter(r => r.status === 'error').length
    const skippedCount = results.filter(r => r.status === 'skipped').length
    res.json({ success: failCount === 0, results, generatedCount: results.filter(r => r.status === 'ok').length, failCount, skippedCount })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ⑦ studio-approve-g3 — G3(TTS) 승인 (cutIds 생략 시 전체 컷)
mcpRouter.post('/studio-approve-g3', (req, res) => {
  const { episodeId, cutIds } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const epNum = ep.episode?.number
    const targetCuts = filterCutsByIds(ep.cuts || [], cutIds)
    const approvedCount = approveGForCuts(episodeCode, targetCuts, 'g3')
    const deliverables = targetCuts.map(c => {
      const padded = String(c.no).padStart(2, '0')
      const result = copyToDeliverables(
        episodeCode,
        path.join(mp.audioDir(epNum), `cut_${padded}.mp3`),
        `cut_${padded}_audio.mp3`,
      )
      return { cutNo: c.no, ...result }
    })
    res.json({ success: true, approvedCount, deliverables })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ⑧ studio-run-g4 — video-automation.js 호출(영상 생성). G2 승인된 컷만 대상으로 함
// (video-automation.js가 gpoints.json의 selectedImage를 자체적으로 읽어 스타트 프레임으로 사용)
// ⚠️ DEPRECATED (2026-09-02): pipeline-leader는 더 이상 이걸 자동 호출하지 않는다(수동 영상 전환).
//    영상 진행 현황은 GET /api/episode-video-checklist, 업로드는 POST /api/upload-cut-video.
//    수동 재시도 목적으로만 남김 — video-automation.js는 벤더 UI 변경 시 자주 깨진다.
mcpRouter.post('/studio-run-g4', async (req, res) => {
  const { episodeId, cutIds, ratio } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const gData = loadGpointsFile()[episodeCode] || {}
    let targetCuts = filterCutsByIds(ep.cuts || [], cutIds).filter(c => gData[`cut_${c.no}`]?.g2)
    if (!targetCuts.length) return res.status(400).json({ error: 'G2 승인된 컷이 없습니다 — 먼저 studio_approve_g2를 실행하세요' })

    // ── 크레딧 게이트(G2는 크레딧 소모가 없어 대상 아님, G4만) ──────────────────
    // creditTracker.main.flow.remaining은 사람이 마지막으로 확인/입력한 값(실시간 아님).
    // G4를 실제로 보낼 때마다 여기서 예상 소모량만큼 creditUsage.js에 직접 차감해두므로,
    // 폴링마다 브라우저를 안 건드리고도 어느 정도 정확도를 유지한다(2026-08-16, 사용자 확정
    // 설계 — "남은 만큼만 일부 진행", 완전히 막지 않음).
    const flowCredit = state.creditTracker?.main?.flow
    let skippedForCredit = []
    if (flowCredit) {
      const costPerCut = flowCredit.costPerCut || 12
      const usedToday = getUsedCount('main', 'flow')
      const affordable = Math.max(0, Math.floor((flowCredit.remaining - usedToday * costPerCut) / costPerCut))
      if (affordable <= 0) {
        return res.status(400).json({
          error: '오늘 Flow 크레딧이 부족해서 영상 생성을 진행할 수 없습니다 — 크레딧 탭에서 "자동 확인" 또는 리셋 후 다시 시도하세요',
          remaining: flowCredit.remaining, usedToday, costPerCut,
        })
      }
      if (targetCuts.length > affordable) {
        skippedForCredit = targetCuts.slice(affordable).map(c => c.no)
        targetCuts = targetCuts.slice(0, affordable)
      }
    }

    const epNum = ep.episode?.number
    const prompts = {
      episode: epNum,
      episodeCode, // video-automation.js가 gpoints.json(코드 키 기준)에서 G2 선택 이미지를 찾을 때 씀 —
      // epNum(숫자)만 있으면 gpoints[String(epNum)]이 존재하지 않아 항상 조회 실패 → cut_NN.jpg
      // 폴백으로 빠지는데 실제 생성 파일명은 항상 cut_NN_a/b.jpg라 "입력 이미지 없음"으로 실패함
      // (2026-08-09 실측 테스트에서 발견 — 이 필드가 빠져있던 게 원인).
      cuts: targetCuts.map(c => {
        const dl = c.dialogue?.trim()
        const cleanDl = dl && !/^없음$/i.test(dl) ? cleanForTTS(dl).clean : ''
        return {
          no: c.no,
          imagePrompt: c.imagePrompt || '',
          ...(c.videoPrompt?.trim() ? { videoPrompt: c.videoPrompt.trim() } : {}),
          duration: c.duration || 8,
          ...(cleanDl ? { dialogue: cleanDl } : {}),
        }
      }),
    }

    const ev = await readFirstSSEEvent('/api/run-video', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ep: epNum, ratio: ratio || '9:16', prompts }),
    })
    if (flowCredit && targetCuts.length) recordUsage(targetCuts.length, 'main', 'flow')
    res.json({ ...ev, requestedCuts: targetCuts.map(c => c.no), ...(skippedForCredit.length ? { skippedForCredit } : {}) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ⑨ studio-approve-g4 — G4(영상) 승인 (cutIds 생략 시 전체 컷)
const studioApproveG4Handler = (req, res) => {
  const { episodeId, cutIds } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const epNum = ep.episode?.number
    const requested = filterCutsByIds(ep.cuts || [], cutIds)
    const videoDir = mp.videoDir(epNum)
    const hasVideo = (c) => {
      const padded = String(c.no).padStart(2, '0')
      return fs.existsSync(path.join(videoDir, `cut_${padded}_final.mp4`)) ||
             fs.existsSync(path.join(videoDir, `cut_${padded}.mp4`))
    }
    // 영상 파일이 없는 컷은 승인하지 않는다 (approve_g2 는 이미지 스캔하는데 g4 는
    // 검증이 없어서, 영상 없는 컷도 G4 통과 → G5 concat 에서 깨지던 문제. 2026-09-08)
    const targetCuts = requested.filter(hasVideo)
    const missing = requested.filter(c => !hasVideo(c)).map(c => c.no)
    if (!targetCuts.length) {
      return res.status(400).json({ error: `영상 파일(cut_NN.mp4)이 있는 컷이 없습니다`, missing })
    }
    const approvedCount = approveGForCuts(episodeCode, targetCuts, 'g4')
    const deliverables = targetCuts.map(c => {
      const padded = String(c.no).padStart(2, '0')
      // 편집(_final) 버전이 있으면 그걸, 없으면 원본 생성본을 사용 — buildStudioStatusPayload의
      // videoDir 스캔(mFin 우선)과 동일한 우선순위.
      const finalPath = path.join(videoDir, `cut_${padded}_final.mp4`)
      const basePath  = path.join(videoDir, `cut_${padded}.mp4`)
      const srcPath = fs.existsSync(finalPath) ? finalPath : basePath
      const result = copyToDeliverables(episodeCode, srcPath, `cut_${padded}_video.mp4`)
      return { cutNo: c.no, ...result }
    })
    res.json({ success: true, approvedCount, deliverables, ...(missing.length ? { skippedMissingVideo: missing } : {}) })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
}
mcpRouter.post('/studio-approve-g4', studioApproveG4Handler)
app.post('/mobile/studio-approve-g4', studioApproveG4Handler)

// ⑩ studio-run-g5 — 최종 영상 조립(자막 번인·SFX·BGM, assembleEpisode) + (IG_R만) 게시 준비
mcpRouter.post('/studio-run-g5', async (req, res) => {
  const { episodeId } = req.body || {}
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const epNum = ep.episode?.number
    const cuts = ep.cuts || []
    const g5Code = resolveEpisodeCode(ep.episode, episodeId)

    // 2026-11-16(성준님 지적): 이전엔 포맷·비율로 갈라서 IG_R·9:16만 assembleEpisode(옛 이름
    // finalizeReel — 이름만 "Reel"이고 실제 로직은 포맷 분기가 전혀 없는 범용 엔진, 2026-10-09
    // 성준님 피드백)를 타고, LF(16:9)는 자막 번인이 전혀 없는 옛 경로(SRT+단순 concat)로
    // 조용히 떨어졌다 — 사람이 메이킹 탭에서 수동으로 조립할 땐 항상 범용 엔진을 탔는데
    // 자동화(이 라우트) 경로만 LF를 구버전에 묶어두고 있던 구멍. 이제 포맷·비율 무관하게
    // 항상 이 엔진 하나만 쓴다 — g4 미승인 컷이 있으면 조립 자체를 막는다(G4를 실제 관문으로).
    const g4 = checkG4Complete(g5Code, cuts)
    if (!g4.ok) return res.status(400).json({ error: `G4 미승인 컷이 있습니다 — 컷 ${g4.missing.join(', ')}을 영상 탭에서 먼저 확인·승인하세요`, missingG4: g4.missing })
    // 2026-11-29(성준님 지적 — "bgm.decided → finalize 배선이 호출부마다 다르게 구현돼 있다"):
    // 이 MCP 경로(에이전트 리더 pipeline-leader.js 587행이 호출)는 episodeId만 넘기고 끝이라,
    // 메이킹 탭에서 사람이 직접 고르고 저장해 둔 곡(_bgm.choice, EditMetaTab.jsx의 같은 수정과
    // 동일 원리)을 전혀 반영하지 못했다. 저장된 선곡이 있으면 bgmFile/bgmMode 로 명시 전달 —
    // 없으면 finalizeReel 쪽 기본값(allowBgmGenerate 명시 안 함 = 생성 거부, 바로 아래 참고)대로
    // 자동 선곡(라이브러리 한정)만 시도한다. allowBgmGenerate 는 일부러 안 보낸다 — 자동화 경로에서
    // 사람 확인 없이 유료 생성이 트리거되면 안 되고, reelFinalize.js도 이제 이 값을 명시로 true를
    // 받을 때만 생성을 허용하도록 고쳐져 있다([[feedback_confirm_before_costly_generation]]).
    const BGM_MODE_CHOICES = new Set(['auto', 'library', 'none'])
    const bgmChoice = String(loadReelOverrides(g5Code)._bgm?.choice || '').trim()
    const bgmBody = !bgmChoice ? {} : BGM_MODE_CHOICES.has(bgmChoice) ? { noBgm: bgmChoice === 'none' } : { bgmFile: bgmChoice }
    const r = await finalizeReel({ epNum: Number(epNum), cuts: resolveEpisodeCuts(ep, g5Code), ...bgmBody })
    const deliverable = copyToDeliverables(g5Code, r.finalPath, `${g5Code}_final.mp4`)
    const approvedCount = approveGForCuts(g5Code, cuts, 'g5')
    // 게시 준비(인스타그램 전용: [게시 캡션]·격자 썸네일·운영실 등록)는 IG_R에서만 — SF_E/LF_T는
    // 별도의 "유튜브 운영실" 경로가 있어 여기서 인스타 전용 로직을 같이 태우면 안 된다.
    let publish = null
    if (/^IG_R/i.test(String(g5Code || ''))) {
      try {
        const { extractPublishCaption, upsertEpisodePost } = await import('./lib/instaOps.js')
        let raw = ep.scriptRaw || ''
        if (!raw) { const sf = path.join(scriptDir(g5Code), 'script_v3.txt'); if (fs.existsSync(sf)) raw = fs.readFileSync(sf, 'utf-8') }
        const caption = extractPublishCaption(raw)
        if (caption) fs.writeFileSync(path.join(path.dirname(r.finalPath), `${g5Code}_caption.txt`), caption, 'utf-8')
        const grid = path.join(path.dirname(r.finalPath), `${g5Code}_grid.jpg`)
        await new Promise((ok) => { const pr = spawn('ffmpeg', ['-y', '-v', 'error', '-ss', '3', '-i', r.finalPath, '-frames:v', '1', '-vf', 'crop=iw:iw*4/3,scale=1080:1440', '-q:v', '3', grid], { windowsHide: true }); pr.on('close', ok); pr.on('error', ok) })
        publish = upsertEpisodePost({ code: g5Code, title: ep.episode?.title, caption, gridSrc: grid })
      } catch (e) { publish = { error: e.message } }
    }
    try { (await import('./lib/yeoriActive.js')).recordEpisodeEvent({ code: g5Code, title: ep.episode?.title, cuts: resolveEpisodeCuts(ep, g5Code) }) } catch (e) { console.warn('[yeori-events]', e.message) }  // 감정이입 P5 사건 원장
    return res.json({ success: true, mode: 'reel-finalize', concat: { outputPath: r.finalPath }, deliverable, approvedCount, publish })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ⑪ studio-status — 현재(또는 지정) 에피소드의 컷별 G1~G5 진행 상태 + 산출물 존재 여부
function buildStudioStatusPayload(episodeId) {
  const state = loadStudioState()
  const ep = episodeId ? getEpisodeOrThrow(state, episodeId) : state.episodes?.[state.activeEpisodeId]
  if (!ep) {
    const e = new Error('에피소드를 찾을 수 없습니다 (episodeId 지정 또는 studio_set_episode 먼저 실행)')
    e.statusCode = 404
    throw e
  }

  const epNum = ep.episode?.number
  const episodeCode = resolveEpisodeCode(ep.episode, episodeId ?? state.activeEpisodeId)
  const cuts = ep.cuts || []
  const gData = loadGpointsFile()[episodeCode] || {}

  const flowDir  = mp.imagesDir(epNum)
  const videoDir = mp.videoDir(epNum)
  const audioDir = mp.audioDir(epNum)
  const hasFile = (dir, re) => fs.existsSync(dir) && fs.readdirSync(dir).some(f => re.test(f))

  // 메이킹 매니페스트 + 리뷰 + 조립본 mtime — 컷별 제작방식·손글씨·검수상태·조립 대비 stale 여부용
  const madeManifest = readCutManifest(epNum)
  const madeReview = readMakingReview(epNum)
  let makingFilmMtime = 0
  try {
    makingFilmMtime = fs.statSync(
      path.join(mp.makingDir(epNum), `ep${epNum}_making.mp4`)
    ).mtimeMs
  } catch { /* 아직 조립 안 함 */ }

  const cutStatus = cuts.map(c => {
    const g = gData[`cut_${c.no}`] || {}
    const padded = String(c.no).padStart(2, '0')
    const mm = madeManifest[String(c.no)] || null
    let making = null
    if (mm) {
      const changedAt = Date.parse(mm.overlayAt || mm.producedAt || 0) || 0
      making = {
        method: mm.method || null,
        motion: mm.motion || null,
        baked: !!mm.baked,
        duration: mm.duration ?? null,
        producedAt: mm.producedAt || null,
        overlay: !!mm.overlay,
        overlayAt: mm.overlayAt || null,
        // 조립본보다 최근에 (재)제작·오버레이됨 → 다시 조립 필요
        dirtyVsAssemble: makingFilmMtime > 0 && changedAt > makingFilmMtime,
      }
    }
    return {
      no: c.no,
      g1: !!g.g1, g2: !!g.g2, g3: !!g.g3, g4: !!g.g4, g5: !!g.g5,
      selectedImage: g.selectedImage || null,
      hasImage: hasFile(flowDir, new RegExp(`^cut_${padded}(_[a-z0-9]{1,2})?\\.(jpg|jpeg|png|webp)$`, 'i')),
      hasAudio: fs.existsSync(path.join(audioDir, `cut_${padded}.mp3`)) || fs.existsSync(path.join(audioDir, `cut_${padded}_nr.mp3`)),
      hasVideo: hasFile(videoDir, new RegExp(`^cut_${padded}(_final)?\\.mp4$`, 'i')),
      hasOverlayVideo: fs.existsSync(path.join(videoDir, `cut_${padded}_overlay.mp4`)),
      cutType: c.cutType,
      making,
      review: madeReview[String(c.no)] || null,   // { status, note, at } | null(미검토)
      hasDialogue: c.dialogue?.trim() ? true : false,
      hasNarration: c.narration?.trim() ? true : false,
      // pipeline-leader G4 자동 제출용(2026-09-25): 생성 길이·세그(클립) 수
      duration: Number(c.duration) || null,
      segCount: Array.isArray(c.segments) && c.segments.length > 1 ? c.segments.length : 1,
      segments: Array.isArray(c.segments) && c.segments.length > 1 ? c.segments : null,
    }
  })

  const summary = ['g1', 'g2', 'g3', 'g4', 'g5'].reduce((acc, k) => {
    acc[k] = cutStatus.filter(c => c[k]).length
    return acc
  }, {})
  summary.hasVideo = cutStatus.filter(c => c.hasVideo).length
  summary.made = cutStatus.filter(c => c.making).length
  summary.overlay = cutStatus.filter(c => c.making?.overlay).length
  summary.dirtyVsAssemble = cutStatus.filter(c => c.making?.dirtyVsAssemble).length

  return {
    episodeId: episodeId || state.activeEpisodeId,
    episode: ep.episode,
    cutCount: cuts.length,
    summary,
    cuts: cutStatus,
  }
}

mcpRouter.get('/studio-status', (req, res) => {
  try {
    res.json(buildStudioStatusPayload(req.query.episodeId))
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── POST /api/mcp/git-commit-push — git add -A && commit && push origin master ──
// 실행 전 git status --porcelain으로 변경분을 먼저 확인해서, .env류/키파일이
// 섞여 있으면 자동 커밋을 막고 사람이 직접 확인하게 한다(민감정보 실수 커밋 방지).
// GIT_ROOT는 MEDIA_ROOT(C:\yeori-studio) — STATUS.md에 명시된 실제 git 루트.
const GIT_ROOT = MEDIA_ROOT
const SENSITIVE_FILE_RE = /(^|[\\/])\.env(\.[^\\/]*)?$|\.pem$|id_rsa|secrets?\.json$/i
const SENSITIVE_EXCLUDE_RE = /\.env.*\.example$/i

mcpRouter.post('/git-commit-push', async (req, res) => {
  const { message } = req.body || {}
  if (!message || typeof message !== 'string') {
    return res.status(400).json({ success: false, error: 'message가 필요합니다' })
  }
  try {
    const statusOut = execFileSync('git', ['status', '--porcelain'], { cwd: GIT_ROOT, encoding: 'utf-8' })
    const suspicious = statusOut.split('\n')
      .map(l => l.slice(3))
      .filter(f => f && SENSITIVE_FILE_RE.test(f) && !SENSITIVE_EXCLUDE_RE.test(f))
    if (suspicious.length > 0) {
      return res.status(409).json({
        success: false,
        error: `민감해 보이는 파일이 변경사항에 포함되어 있어 자동 커밋을 중단했습니다 — 직접 확인 후 커밋하세요: ${suspicious.join(', ')}`,
      })
    }

    await runCmdCapture('git', ['add', '-A'], { cwd: GIT_ROOT })
    const commitResult = await runCmdCapture('git', ['commit', '-m', message], { cwd: GIT_ROOT })
    if (commitResult.code !== 0) {
      return res.json({ success: false, error: (commitResult.stdout + commitResult.stderr).trim() || '커밋할 변경사항이 없습니다' })
    }
    const pushResult = await runCmdCapture('git', ['push', 'origin', 'master'], { cwd: GIT_ROOT })
    if (pushResult.code !== 0) {
      return res.status(500).json({ success: false, error: (pushResult.stdout + pushResult.stderr).trim() })
    }
    const commitHash = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: GIT_ROOT, encoding: 'utf-8' }).trim()
    res.json({ success: true, commitHash, message })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── POST /api/mcp/update-status-md — STATUS.md 끝에 날짜+내용 append ──
mcpRouter.post('/update-status-md', async (req, res) => {
  const { content } = req.body || {}
  if (!content || typeof content !== 'string') {
    return res.status(400).json({ success: false, error: 'content가 필요합니다' })
  }
  const statusPath = path.join(CODE_ROOT, 'STATUS.md')
  try {
    const today = new Date().toISOString().slice(0, 10)
    fs.appendFileSync(statusPath, `\n\n---\n### ${today} (MCP 자동 기록)\n${content}\n`, 'utf-8')
    const notion = await syncLatestStatusToNotion('MCP 실시간')   // Notion 미러 (실패 무시)
    res.json({ success: true, path: statusPath, notionMirror: notion.ok })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── POST /api/mcp/run-sts — pipeline-leader 용 (인증). Veo 대사 영상 목소리 → 캐릭터 음성 변환. 동기. ──
mcpRouter.post('/run-sts', async (req, res) => {
  const { episodeId, cutNo, character, voiceId } = req.body || {}
  if (!episodeId || cutNo == null) return res.status(400).json({ error: 'episodeId, cutNo 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const epNum = ep.episode?.number
    const cut = (ep.cuts || []).find(c => c.no === cutNo)
    if (!cut) return res.status(404).json({ error: `CUT ${cutNo} 없음` })
    const apiKey = process.env.ELEVENLABS_API_KEY ||
      (JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'studio-secrets.json'), 'utf-8')).apiKeys?.elevenLabs)
    let charName = character
    if (!charName && cut.dialogue) {
      const m = String(cut.dialogue).match(/^\s*([가-힣]{2,4})\s*["'“]/)
      if (m) charName = m[1]
    }
    const rv = resolveVoice({
      character: charName, voiceId, characters: loadCharacters(),
      speakerVoices: state.ttsSettings?.speakerVoices || {},
      defaultVoiceId: state.ttsSettings?.voiceId || DEFAULT_YEORI_VOICE_ID,
    })
    if (!rv.voiceId) return res.status(400).json({ error: `음성 미정 (character=${charName || '?'})` })
    const charTag = (rv.id || rv.name || 'conv').toString().replace(/[^a-z0-9가-힣]/gi, '').slice(0, 12) || 'conv'
    // TTS 탭 "캐릭터 목소리 미세조정"에서 저장한 안정성·유사도를 STS에도 반영(0~100 → 0~1).
    // 예전엔 STS가 이 설정을 아예 안 읽고 고정값만 썼음(사용자 지적, 2026-09-12).
    const speakerSettings = state.ttsSettings?.speakerSettings || {}
    const tuned = resolveSpeakerSetting(speakerSettings, charName, rv.name)
    let voiceSettings = tuned ? { stability: tuned.stability / 100, similarity_boost: tuned.similarity / 100 } : undefined
    // 목소리 결(register): 친한 친구와의 대화 컷은 텐션이 높은 설정으로(server/lib/voiceRegister.js)
    if (cutRegister(cut) === 'friend' && REGISTERS.friend.sts) voiceSettings = { ...REGISTERS.friend.sts }
    const r = await runSts({ epNum, cutNo, voiceId: rv.voiceId, apiKey, charTag, voiceSettings })
    res.json({ success: true, cutNo, voice: rv, files: r.files })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// ── POST /api/mcp/leader-log — 에이전트 리더 로그 DB 에 한 행 (P1) ──
// pipeline-leader / genline 이 자율 판단을 할 때마다 호출. 설계: "에이전트 리더 백본" §04.
// { episode, stage, kind, source, summary, rationale, result, humanInvolved }
const leaderLogHandler = async (req, res) => {
  const e = req.body || {}
  if (!e.summary) return res.status(400).json({ success: false, error: 'summary가 필요합니다' })
  const r = await postLeaderLog(e)
  res.json({ success: r.ok, ...(r.ok ? {} : { error: r.body || r.error || r.skipped || r.status }) })
}
mcpRouter.post('/leader-log', leaderLogHandler)
app.post('/mobile/leader-log', leaderLogHandler)

// ── POST /api/mcp/leader-episode-sync — 에피소드 파이프라인 DB 행 갱신 (P2) ──
// { episodeCode, episodeTitle, currentGate, agentState, nextAction, blocker, cutCount, isLong }
mcpRouter.post('/leader-episode-sync', async (req, res) => {
  const p = req.body || {}
  if (!p.episodeCode) return res.status(400).json({ success: false, error: 'episodeCode가 필요합니다' })
  const r = await syncEpisodeState(p)
  res.json({ success: r.ok, mode: r.mode, ...(r.ok ? {} : { error: r.body || r.error || r.skipped || r.status }) })
})

// ── GET /api/mcp/leader-status?episode=LF_T01 — 에이전트가 상황을 읽는다 (모니터링) ──
// 에피소드 파이프라인 행(현재 게이트·에이전트 상태·다음 액션·블로커·보류·자동승인) +
// 최근 리더 로그 + 사람 개입 대기 항목. episode 생략 시 활성 에피소드.
const leaderStatusHandler = async (req, res) => {
  try {
    let code = String(req.query.episode || '').trim()
    if (!code) {
      const state = loadStudioState()
      const ep = state.episodes?.[state.activeEpisodeId]
      if (ep) code = resolveEpisodeCode(ep.episode, state.activeEpisodeId)
    }
    const r = await getLeaderStatus(code)
    res.json(r)
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
}
mcpRouter.get('/leader-status', leaderStatusHandler)
app.get('/mobile/leader-status', leaderStatusHandler)

// ── GET /api/external/virtal-line-status — Virtal 스튜디오(포트 3100)+트렌드레이더(포트 3000)
// 산출물을 서버사이드로 모아 content_matrix_v3.html "에이전트 리더" 탭에서 유형별로 교차확인할 수
// 있게 정규화해서 돌려준다(2026-12-19, 성준님 "콘텐츠 유형별 기획·진행관리 자동화" 확장 1호 —
// Virtal 라인부터. 블렌더 VFX 라인은 1~2주 심화테스트 후 별도 착수). 트렌드레이더 이슈 id와
// Virtal 프로젝트 id가 같은 포맷(issue_<ts>_<rand>)을 공유해서 id로 바로 조인 가능(실측 확인).
// 둘 다 로컬 전용 dev 서버라 꺼져 있을 수 있음 — 한쪽이 죽어도 나머지는 그대로 보여준다(fail-soft).
async function fetchJsonWithTimeout(url, ms = 4000) {
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(), ms)
  try {
    const r = await fetch(url, { signal: ctrl.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return { ok: true, data: await r.json() }
  } catch (err) {
    return { ok: false, error: err.message }
  } finally {
    clearTimeout(t)
  }
}
function virtalStageLabel(p) {
  if (p.scriptConfirmed) return '대본 확정'
  if (p.script) return '대본 작성중'
  if (p.prep) return '원본 준비중'
  return '가져오기만'
}
app.get('/api/external/virtal-line-status', async (req, res) => {
  const [virtal, radar] = await Promise.all([
    fetchJsonWithTimeout('http://localhost:3100/api/projects'),
    fetchJsonWithTimeout('http://localhost:3000/api/issues'),
  ])
  const projects = virtal.ok ? (virtal.data?.projects || []) : []
  const projectById = new Map(projects.map(p => [p.id, p]))
  const items = (radar.ok ? (radar.data?.items || []) : [])
    .filter(it => it.status !== 'dropped')
    .map(it => {
      const p = projectById.get(it.id)
      return {
        id: it.id,
        title: it.title,
        category: it.extra?.category || null,
        platform: it.extra?.platform || null,
        channel: it.extra?.channel || null,
        viewCount: it.extra?.viewCount ?? null,
        velocity: it.extra?.velocity ?? null,
        status: it.status,
        verdict: it.analysis?.verdict || null,
        modeRecommended: it.analysis?.mode_recommended || null,
        rawFootage: it.analysis?.raw_footage ?? null,
        participationScore: it.analysis?.participation?.score ?? null,
        whyQuestion: it.analysis?.why_question || null,
        production: p ? { stage: virtalStageLabel(p), updatedAt: p.updatedAt, overlayMode: !!p.overlayMode } : null,
      }
    })
  res.json({
    ok: true,
    generatedAt: new Date().toISOString(),
    virtal: { ok: virtal.ok, error: virtal.error, projectCount: projects.length },
    radar: { ok: radar.ok, error: radar.error },
    items,
  })
})

// ── GET /api/mcp/active-episode — 모바일 상황실용: 활성 에피소드의 episodeId+코드 (2026-10-11) ──
// gate-eligibility/leader-status 는 코드(episodeCode)만 돌려줘서, studio-approve-g4/mobile-hold 가
// 요구하는 episodeId(studio-state.json 의 episodes 키)를 모바일 화면이 따로 알아낼 방법이 필요했음.
const activeEpisodeHandler = (_req, res) => {
  try {
    const state = loadStudioState()
    const epKey = state.activeEpisodeId
    const ep = state.episodes?.[epKey]
    if (!ep) return res.json({ ok: false, error: '활성 에피소드 없음' })
    res.json({ ok: true, episodeId: epKey, episodeCode: resolveEpisodeCode(ep.episode, epKey) })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
}
mcpRouter.get('/active-episode', activeEpisodeHandler)
app.get('/mobile/active-episode', activeEpisodeHandler)

// ── POST /api/mcp/mobile-hold — 모바일 상황실 "⏸ 지금 전부 보류" 토글 (2026-10-11) ──
// { episodeId?, hold } — episodeId 생략 시 활성 에피소드. episodeId 는 studio-state.json 의
// 에피소드 키(leader-status 와 동일 resolve 패턴), Notion 쪽은 episodeCode(title contains) 로 찾는다.
const mobileHoldHandler = async (req, res) => {
  try {
    const { episodeId, hold } = req.body || {}
    const state = loadStudioState()
    const epKey = episodeId || state.activeEpisodeId
    const ep = state.episodes?.[epKey]
    if (!ep) return res.status(400).json({ ok: false, error: '활성 에피소드를 찾을 수 없음' })
    const episodeCode = resolveEpisodeCode(ep.episode, epKey)
    const r = await setHold(episodeCode, !!hold)
    res.json({ ...r, episodeCode })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
}
mcpRouter.post('/mobile-hold', mobileHoldHandler)
app.post('/mobile/mobile-hold', mobileHoldHandler)

// ── GET /mobile/cut-video?no=2 — 모바일 상황실 "판단" 탭 미리보기 (2026-10-12) ──
// 활성 에피소드의 해당 컷 영상 1개만 스트리밍. /downloads 전체를 열어주는 대신
// 꼭 필요한 파일 하나만 narrow하게 노출(기존 보안 원칙 유지). 용량 큰 파일은 거절 —
// Vercel 함수가 전체를 버퍼링해서 중계하므로 너무 크면 응답 크기 한도에 걸림.
const CUT_VIDEO_MAX_BYTES = 8 * 1024 * 1024
app.get('/mobile/cut-video', (req, res) => {
  try {
    const no = Number(req.query.no)
    if (!no) return res.status(400).json({ error: 'no 필요' })
    const state = loadStudioState()
    const epKey = state.activeEpisodeId
    const ep = state.episodes?.[epKey]
    if (!ep) return res.status(400).json({ error: '활성 에피소드 없음' })
    const epNum = ep.episode?.number
    const videoDir = mp.videoDir(epNum)
    const padded = String(no).padStart(2, '0')
    const finalPath = path.join(videoDir, `cut_${padded}_final.mp4`)
    const basePath = path.join(videoDir, `cut_${padded}.mp4`)
    const file = fs.existsSync(finalPath) ? finalPath : (fs.existsSync(basePath) ? basePath : null)
    if (!file) return res.status(404).json({ error: '영상 파일 없음' })
    const size = fs.statSync(file).size
    if (size > CUT_VIDEO_MAX_BYTES) {
      return res.status(413).json({ error: `파일이 너무 커서(${(size / 1024 / 1024).toFixed(1)}MB) 모바일 미리보기 불가 — PC에서 확인해주세요` })
    }
    res.setHeader('content-type', 'video/mp4')
    res.sendFile(file)
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /mobile/veo-generate (+ /api/mcp/veo-generate) — Veo API 긴급 생성 (2026-10-12) ──
// "평소엔 무료 Flow 경로(scripts/flow-submit.js), 급할 때만 API" — 사람이 그때그때 누르는
// 비상 수단(자동 모드전환 아님). body: { episodeId?, cutNo, clipNo?, tier? }.
const veoGenerateHandler = async (req, res) => {
  try {
    const { episodeId, cutNo, clipNo = 1, tier } = req.body || {}
    if (!cutNo) return res.status(400).json({ error: 'cutNo 필요' })
    const state = loadStudioState()
    const epKey = episodeId || state.activeEpisodeId
    const ep = state.episodes?.[epKey]
    if (!ep) return res.status(400).json({ error: '활성 에피소드를 찾을 수 없음' })
    const episodeCode = resolveEpisodeCode(ep.episode, epKey)
    const epNum = ep.episode?.number
    const cut = (ep.cuts || []).find(c => c.no === Number(cutNo))
    if (!cut) return res.status(404).json({ error: `CUT ${cutNo} 없음` })
    const durationSec = Number(cut.duration) || 8
    if (!VEO_ALLOWED_DURATIONS.includes(durationSec)) {
      return res.status(400).json({ error: `DU=${durationSec}초는 Veo API 미지원(4/6/8초만) — 10초 세그는 이 경로로 못 만듦` })
    }
    const prompt = (cut.videoPrompt || cut.imagePrompt || '').trim()
    if (!prompt) return res.status(400).json({ error: '영상/이미지 프롬프트 없음' })

    // 시작 프레임 = G2 선택 이미지
    const gData = loadGpointsFile()[episodeCode] || {}
    const selected = gData[`cut_${cutNo}`]?.selectedImage
    let startFrameBase64 = null, mimeType = 'image/jpeg'
    if (selected) {
      const imgPath = path.join(mp.imagesDir(epNum), selected)
      if (fs.existsSync(imgPath)) {
        startFrameBase64 = fs.readFileSync(imgPath).toString('base64')
        const ext = path.extname(selected).toLowerCase()
        mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg'
      }
    }

    const secrets = JSON.parse(fs.readFileSync(path.join(CODE_ROOT, 'studio-secrets.json'), 'utf-8'))
    const apiKey = secrets.apiKeys?.gemini
    if (!apiKey) return res.status(400).json({ error: 'Gemini API 키 없음 (studio-secrets.json)' })

    const useTier = VEO_MODELS[tier] ? tier : VEO_DEFAULT_TIER
    const m = VEO_MODELS[useTier]
    const estimateUsd = m.usdPerSec * durationSec
    const budget = checkBudget({ estimateUsd, ...paidBudgetInfo() })
    if (!budget.ok) {
      return res.status(402).json({
        error: `월 예산 초과 — 이번 호출($${estimateUsd.toFixed(2)}) 포함 시 ${budget.afterKrw.toLocaleString()}원 (예산 ${budget.budgetKrw.toLocaleString()}원)`,
        budget,
      })
    }

    const aspectRatio = ep.episode?.contentType === 'LF' ? '16:9' : '9:16'
    const result = await generateVeoVideo({ apiKey, tier: useTier, prompt, startFrameBase64, mimeType, aspectRatio, durationSec })

    const rawDir = path.join(mp.makingDir(epNum), 'raw')
    fs.mkdirSync(rawDir, { recursive: true })
    const outPath = path.join(rawDir, `cut_${String(cutNo).padStart(2, '0')}_clip_${clipNo}.mp4`)
    fs.writeFileSync(outPath, result.buffer)

    const entry = recordPaidUsage({
      provider: 'veo-api', model: result.modelId, seconds: result.seconds, usdPerSec: result.usdPerSec,
      epCode: episodeCode, cutNo: Number(cutNo), clipNo: Number(clipNo), note: '모바일/챗 긴급 생성', source: 'manual',
    })
    res.json({ ok: true, outPath, model: result.modelId, tier: useTier, usd: entry.usd, krw: entry.krw })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
}
mcpRouter.post('/veo-generate', veoGenerateHandler)
app.post('/mobile/veo-generate', veoGenerateHandler)

// GET /mobile/veo-estimate?no=N — 호출 전 예상 비용만 (확인 다이얼로그용, 실제 호출 없음)
app.get('/mobile/veo-estimate', (req, res) => {
  try {
    const cutNo = Number(req.query.no)
    const tier = VEO_MODELS[req.query.tier] ? req.query.tier : VEO_DEFAULT_TIER
    const state = loadStudioState()
    const ep = state.episodes?.[state.activeEpisodeId]
    const cut = (ep?.cuts || []).find(c => c.no === cutNo)
    const durationSec = Number(cut?.duration) || 8
    const m = VEO_MODELS[tier]
    const usd = m.usdPerSec * durationSec
    res.json({ ok: true, tier, model: m.id, durationSec, usd: Math.round(usd * 100) / 100, supported: VEO_ALLOWED_DURATIONS.includes(durationSec) })
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── GET /api/mcp/leader-context?episode=LF_T01 — 리더가 매 사이클 읽는 정책 (P3) ──
// 에피소드 파이프라인 행의 사람이 토글하는 값: 보류(checkbox) · 에이전트 자동승인(multi).
// pipeline-leader 가 사이클 시작 시 호출 → 보류면 스킵, 자동승인 스테이지는 shouldAutoApprove 통과.
mcpRouter.get('/leader-context', async (req, res) => {
  try {
    let code = String(req.query.episode || '').trim()
    if (!code) {
      const state = loadStudioState()
      const ep = state.episodes?.[state.activeEpisodeId]
      if (ep) code = resolveEpisodeCode(ep.episode, state.activeEpisodeId)
    }
    const r = await getLeaderContext(code)
    res.json(r)
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message })
  }
})

// ── GET /api/mcp/gate-eligibility?gate=G4 — 승인 게이트 검수 판정(승인은 하지 않음, 2026-09-21) ──
// 컷별 verdict: approved / auto_ok / recommend / blocked / not_ready / n/a. 리더가 위임받은 스테이지의 자동 승인 근거로 쓴다.
// 기준 상세: docs/gate-approval-policy.md · 코드: server/lib/gatePolicy.js. ffmpeg 를 쓰므로 서버를 막지 않게 자식 프로세스로 실행.
const runGateEval = (gate) => new Promise((resolve, reject) => {
  const child = spawn(process.execPath, [path.join(ROOT, 'scripts', 'gate-eval.js'), String(gate), '--json'], { cwd: ROOT, windowsHide: true })
  let out = '', err = ''
  const timer = setTimeout(() => { child.kill(); reject(new Error('검수 시간 초과(120초)')) }, 120000)
  child.stdout.on('data', d => { out += d }); child.stderr.on('data', d => { err += d })
  child.on('close', (code) => { clearTimeout(timer); if (code !== 0) return reject(new Error((err || out).trim().slice(0, 300) || `검수 실패(코드 ${code})`)); try { resolve(JSON.parse(out)) } catch { reject(new Error('검수 결과 파싱 실패')) } })
})
const gateEligibilityHandler = async (req, res) => {
  const gate = String(req.query.gate || 'G4').toUpperCase()
  if (!['G1', 'G2', 'G3', 'G4', 'G5', 'ALL'].includes(gate)) return res.status(400).json({ ok: false, error: 'gate 는 G1~G5 또는 ALL' })
  try { res.json({ ok: true, ...(gate === 'ALL' ? { results: await runGateEval(gate) } : await runGateEval(gate)) }) }
  catch (e) { res.status(500).json({ ok: false, error: e.message }) }
}
mcpRouter.get('/gate-eligibility', gateEligibilityHandler)
app.get('/api/gate-eligibility', gateEligibilityHandler)
// 모바일 상황실(/mobile)에서도 같은 핸들러 재사용 — 터널에 새로 노출되는 건 이 경로 하나뿐.
app.get('/mobile/gate-eligibility', gateEligibilityHandler)

// ── POST /api/mcp/restart-proxy — 새 프로세스를 먼저 detached로 띄운 뒤
// (포트 경합은 startServer()의 기존 EADDRINUSE 재시도 로직이 흡수) 응답 후 자기 자신 종료 ──
mcpRouter.post('/restart-proxy', (req, res) => {
  try {
    const logFd = fs.openSync(LOG_PATH, 'a')
    const child = spawn(process.execPath, [path.join(__dirname, 'proxy.js')], {
      cwd: CODE_ROOT,
      env: process.env,
      detached: true,
      stdio: ['ignore', logFd, logFd],
    })
    child.unref()
    logToFile(`[restart_proxy] 새 프로세스 PID ${child.pid} 기동, 기존 PID ${process.pid} 종료 예정`)
    res.json({ success: true, pid: child.pid })
    setTimeout(() => process.exit(0), 300)
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── POST /api/mcp/vercel-redeploy — 유비 디렉터(C:\yubi-director) 프로덕션 재배포 ──
// 이 proxy.js가 속한 여리 스튜디오 앱은 Vercel 배포 대상이 아니라서(별도 프로젝트),
// 대상 경로를 유비 디렉터로 고정한다. 인자가 전부 고정 리터럴이라 shell:true 사용해도
// 인젝션 경로가 없다(Windows에서 vercel.cmd 셸 셔임을 spawn으로 직접 못 찾는 문제 회피).
const YUBI_DIRECTOR_ROOT = 'C:\\yubi-director'

mcpRouter.post('/vercel-redeploy', async (req, res) => {
  try {
    const result = await runCmdCapture(
      'vercel',
      ['deploy', '--prod', '--yes', '--scope', 'won566800-7736s-projects'],
      { cwd: YUBI_DIRECTOR_ROOT, shell: true }
    )
    if (result.code !== 0) {
      return res.status(500).json({ success: false, error: (result.stdout + result.stderr).trim() })
    }
    const urls = (result.stdout + result.stderr).match(/https:\/\/\S+\.vercel\.app/g) || []
    res.json({ success: true, deployUrl: urls.pop() || null })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── POST /api/mcp/read-file — downloads/ 또는 app/ 하위 파일만 읽기 허용 ──
const READ_FILE_ALLOWED_ROOTS = [
  mp.DOWNLOADS,
  CODE_ROOT,
]
const READ_FILE_MAX_BYTES = 2 * 1024 * 1024

mcpRouter.post('/read-file', (req, res) => {
  const { path: relPath } = req.body || {}
  if (!relPath || typeof relPath !== 'string') {
    return res.status(400).json({ success: false, error: 'path가 필요합니다' })
  }
  const resolved = path.resolve(MEDIA_ROOT, relPath)
  const allowed = READ_FILE_ALLOWED_ROOTS.some(root => resolved === root || resolved.startsWith(root + path.sep))
  if (!allowed) {
    return res.status(403).json({ success: false, error: 'downloads/ 또는 app/ 하위 경로만 읽을 수 있습니다' })
  }
  try {
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      return res.status(404).json({ success: false, error: '파일을 찾을 수 없습니다' })
    }
    if (fs.statSync(resolved).size > READ_FILE_MAX_BYTES) {
      return res.status(413).json({ success: false, error: `파일이 너무 큽니다(최대 ${READ_FILE_MAX_BYTES / 1024 / 1024}MB)` })
    }
    const content = fs.readFileSync(resolved, 'utf-8')
    res.json({ success: true, content })
  } catch (err) {
    res.status(500).json({ success: false, error: err.message })
  }
})

// ── 메이킹 탭 GRAPHIC/CAPCUT 자동화 MCP 도구 7개 ──────────────────────────────
// GRAPHIC_TEMPLATE/fillTemplate은 src/tabs/MakingTab.jsx:24-76의 서버사이드 사본이다.
// 클라이언트 쪽은 "캡처 전 사람이 항상 수정 가능한 시작점"이라는 기존 관례를 위해
// 그대로 두고, 이 사본은 MCP가 htmlFile 없이 자동 호출할 때 쓰는 fallback 전용이다.
function graphicTemplateMcp({ w = 1080, h = 1920 } = {}) {
  return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<style>
* { margin:0; padding:0; box-sizing:border-box; }
body {
  width:${w}px; height:${h}px;
  background:#0a0a0a;
  display:flex; flex-direction:column;
  align-items:center; justify-content:center;
  font-family:'Noto Sans KR', sans-serif;
  color:white;
}
.main-text {
  font-size:${w >= h ? 72 : 80}px; font-weight:700;
  text-align:center; line-height:1.4;
  padding:0 ${Math.round(w * 0.08)}px;
  white-space:pre-line;
  word-break:keep-all;
}
</style>
</head>
<body>
<div class="main-text">{narration}</div>
</body>
</html>`
}

function escapeHtmlForMcp(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// 대본의 "CP(자막)" 필드는 studio-state.json 컷 객체에 존재하지 않는다(scriptParserV3.js가
// 파싱하지 않음 — 2026-08-29 실측: IG_R02 실제 컷 객체를 직접 확인해도 cp/script.cp
// 필드 없음). 대신 videoPrompt 안에 따옴표로 감싼 문구가 있으면(실제 대본 관례 — CAPCUT
// 컷의 실제 화면 문구를 여기 적어두는 경우가 많음) 그게 CP의 가장 가까운 대용이라 우선
// 추출한다 — MakingTab.jsx의 extractQuotedLine과 동일 로직. 그 문구도 없으면 CP→DL→NR
// 순서 요청에 따라 dialogue를 narration보다 먼저 본다.
function extractQuotedLineForMcp(text) {
  const m = String(text || '').match(/"([^"]+)"/)
  return m ? m[1] : ''
}

// cut.subtitle: codebook.json의 CP 필드 정의(script_to_prompts_key: "subtitle",
// "자막(Caption) — DL 대사와 별도", 2026-08-01 신규 추가)를 대비한 자리 — 아직
// scriptParserV3.js가 "CP: ..." 줄을 파싱해서 이 필드를 채우는 코드가 없어(실측
// 확인, 2026-08-29) 지금은 항상 undefined지만, 나중에 파서가 지원하게 되면 별도
// 수정 없이 최우선으로 쓰이게 자리를 미리 잡아둔다.
// 최후 수단으로 cut.scene을 쓴다 — IG_R02 CUT5처럼 quote/DL/NR이 전부 비어 있고
// (실측 확인: imagePrompt엔 에피소드 전체 캡션/체크리스트만 있고 CUT5 고유 문구
// 없음) scriptRaw도 비어 있어 재파싱으로 복구할 수 없는 경우, 완전히 빈 화면보다
// 장면 설명이라도 보이는 게 낫다.
// CAPCUT 텍스트 컷은 대본 작성자가 실제 화면 문구를 imagePrompt 안 "[캡션 + 해시태그]"
// 섹션에 자유 텍스트로 적어두는 관례가 있다(실측 확인: IG_R02 CUT5의 "다음화에서
// 제가 어떻게 만들어졌는지 공개해요 👀"가 정확히 이 섹션의 마지막 줄에 있었음 —
// 2026-08-29, studio-state.json cuts[4].imagePrompt 직접 확인). 그 섹션에서 다음
// "[...]" 헤더가 나오기 전까지의 텍스트 중 마지막 비어있지 않은 줄을 뽑는다.
function extractCaptionSectionLastLineForMcp(text) {
  const m = String(text || '').match(/\[캡션[^\]]*\]([\s\S]*?)(?=\n\s*\[|$)/)
  if (!m) return ''
  const lines = m[1].split('\n').map(l => l.trim()).filter(Boolean)
  return lines.length ? lines[lines.length - 1] : ''
}

function fillTemplateForMcp(cut, dims) {
  const mainText = cut.subtitle
    || extractQuotedLineForMcp(cut.videoPrompt)
    || extractCaptionSectionLastLineForMcp(cut.imagePrompt)
    || cut.dialogue || cut.narration || cut.scene || ''
  return graphicTemplateMcp(dims).replace('{narration}', escapeHtmlForMcp(mainText))
}

// RL02_DM_mockup_v3.html처럼 컷 여러 개(.phone-wrap, 각각 .label에 "CUT N — ..." 텍스트)를
// 한 파일에 나란히 담아둔 참고용 시트가 있다 — page.setContent()로 그대로 캡처하면
// 전부 다 찍혀 나온다(실측 확인: CUT2/CUT3가 같은 파일을 써서 둘 다 한 화면에 나옴).
// 순수 정적 HTML이라 자체적으로 컷을 가릴 방법이 없으므로, 캡처 직전에 대상 컷이
// 아닌 .phone-wrap을 숨기는 스크립트를 주입한다 — 원본 파일은 건드리지 않고
// 메모리상에서만 변형. .phone-wrap 구조가 없는 일반 HTML(단일 그래픽 카드 등)에는
// 영향 없음.
function isolateCutInHtml(html, cutNo, opts = {}) {
  if (!/class="phone-wrap"/.test(html)) return html
  // 목업의 "CUT 2 — 협찬 문의" 같은 .label 은 제작 확인용 표식 — 완성 컷에 찍히면 안 된다
  // (2026-10-07 실측: 캡처본 상단에 그대로 보임). align:'top' 이면 휴대폰을 잘라내지 않고
  // 프레임 위쪽으로 붙여서 아래에 자막 자리를 만든다.
  const top = opts.align === 'top'
  const script = `<script>
(function(){
  var re = new RegExp('^CUT\\\\s*${cutNo}\\\\b');
  document.querySelectorAll('.phone-wrap').forEach(function(el){
    var label = el.querySelector('.label');
    var text = label ? label.textContent : '';
    if (!re.test(text.trim())) el.style.display = 'none';
    if (label) label.style.display = 'none';
  });
  ${top ? "document.body.style.alignItems='flex-start';document.body.style.paddingTop='40px';document.querySelectorAll('.phone-wrap').forEach(function(el){el.style.transformOrigin='top center';el.style.transform='scale(2.0)';});" : ''}
})();
</script>`
  return html.includes('</body>') ? html.replace('</body>', `${script}</body>`) : html + script
}

// masterCode.pl → insta 콘텐츠 폴더 매핑은 scriptParserV3.js의 pipelineCodeToInstaContent를
// 그대로 재사용(위 import 참고). contentType 폴백만 MakingTab.jsx의
// episodeContentTypeToInsta를 이식.
function episodeContentTypeToInstaForMcp(contentType) {
  const map = { IG_R: 'RL', IG_F: 'FD', IG_P: 'PT', IG_S: 'ST' }
  return map[(contentType || '').toUpperCase()] || null
}

// MakingTab.jsx의 instaRouteParams()를 서버로 이식 — cuts의 masterCode.pl을 우선 보고,
// 없으면 episode.contentType으로 폴백해 insta 폴더 라우팅 파라미터를 도출한다.
function resolveInstaRouteParamsForMcp(ep) {
  const instaContent = (ep.cuts || []).map(c => pipelineCodeToInstaContent(c.masterCode?.pl)).find(Boolean)
    || episodeContentTypeToInstaForMcp(ep.episode?.contentType)
  const instaNum = instaContent ? (ep.episode?.instaNum?.trim() || '') : ''
  return { instaContent: instaContent || '', instaNum }
}

function findEpisodeByNumOrThrow(epNum) {
  const state = loadStudioState()
  const entry = Object.entries(state.episodes || {}).find(([, e]) => e.episode?.number === Number(epNum))
  if (!entry) { const e = new Error(`에피소드 번호 ${epNum} 없음`); e.statusCode = 404; throw e }
  return { epId: entry[0], ep: entry[1] }
}

async function getEpisodeHtmlSources(epNum) {
  const { epId, ep } = findEpisodeByNumOrThrow(epNum)
  const episodeCode = resolveEpisodeCode(ep.episode, epId)
  const { instaContent, instaNum } = resolveInstaRouteParamsForMcp(ep)
  const { files } = listEpisodeHtmlFiles({ instaContent, instaNum, episodeCode })

  const videoDir = mp.videoDir(epNum)
  const cuts = (ep.cuts || [])
    .filter(c => c.cutType === 'GRAPHIC' || c.cutType === 'CAPCUT')
    .sort((a, b) => a.no - b.no)
    .map(c => ({
      cutNo: c.no,
      cutType: c.cutType,
      outputExists: fs.existsSync(path.join(videoDir, `cut_${String(c.no).padStart(2, '0')}.mp4`)),
    }))

  return { cuts, availableHtmlFiles: files }
}

// ── 서브라인 3-1: 대본 GTPL: 필드 → 01_script/cut_NN_graphic.html 생성 ──────────
// GRAPHIC/CAPCUT 컷이 HTML: 파일 없이 GTPL: 만 있을 때, 템플릿 또는 Claude 로 HTML 을
// 만들어 파일로 저장하고 파일명을 돌려준다. 그 다음은 기존 makeGraphicCutForMcp 가
// htmlFile 로 그대로 캡처한다. 결과물은 항상 G4 리뷰 패널을 거친다(자동 승인 아님).
async function resolveGraphicFromGtpl({ epNum, cut, retryNote }) {
  const gtpl = parseGtpl(cut.graphicTemplate)
  if (!isGtplValid(gtpl)) {
    const e = new Error(`GTPL 해석 불가: "${cut.graphicTemplate}"`); e.statusCode = 400; throw e
  }
  const { epId, ep } = findEpisodeByNumOrThrow(epNum)
  const episodeCode = resolveEpisodeCode(ep.episode, epId)
  const dims = cutDims(ep.episode || {})
  const dur = serverCutTargetDuration(cut)
  let html, method

  let bgVideoPath = ''
  let hasImageBg = false
  if (gtpl.mode === 'template') {
    const cfg = effectiveTemplateConfig(gtpl.type, gtpl.style)
    const bg = getCutBackground(episodeCode, cut.no)
    const isVideoBg = bg?.type === 'video' && bg.localPath
    if (isVideoBg) bgVideoPath = bg.localPath
    hasImageBg = !isVideoBg && bg?.type !== 'video' && !!bg?.imageUrl
    // 영상 배경은 ffmpeg가 바깥에서 합성하므로(renderGraphicOverVideo), 여기 HTML은
    // 글자+어둡게만 투명 배경으로 뽑아가는 캡처용 — backgroundImage/Video 필드는 안 넣는다.
    const fieldsWithBg = { ...fieldsFromCut(cut, gtpl.type), ...(hasImageBg ? { backgroundImage: bg.imageUrl } : {}) }
    const layoutWithBg = {
      ...cfg.layout,
      ...(bg?.overlayOpacity != null ? { overlayOpacity: bg.overlayOpacity } : {}),
      ...(isVideoBg ? { transparentBackground: true } : {}),
    }
    html = generateHTML(gtpl.type, gtpl.style, fieldsWithBg, dur, dims, { layout: layoutWithBg, colors: cfg.colors })
    method = `template:${gtpl.type}${gtpl.style ? '/' + gtpl.style : ''}${isVideoBg ? ' · video-bg' : ''}`
  } else {
    // ai | ai-template — Claude 로 생성 후 검증
    if (!ANTHROPIC_API_KEY) { const e = new Error('AI 생성 불가 — ANTHROPIC_API_KEY 미설정'); e.statusCode = 503; throw e }
    const skeleton = gtpl.mode === 'ai-template' && gtpl.type
      ? generateHTML(gtpl.type, gtpl.style, {}, dur, dims, effectiveTemplateConfig(gtpl.type, gtpl.style)) : null
    const prompt = buildGraphicPrompt(cut, dims, { skeleton, retryNote })
    let raw
    try { raw = await callClaudeText(prompt, 8000) }
    catch (e) { const err = new Error(`Claude 생성 실패: ${e.message}`); err.statusCode = 502; throw err }
    const v = validateGraphicHtml(raw, dims)
    if (!v.ok) {
      try { fs.writeFileSync(path.join(scriptDir(episodeCode), `cut_${String(cut.no).padStart(2, '0')}_graphic.ai-reject.txt`), String(raw), 'utf-8') } catch { /* noop */ }
      const e = new Error(`AI HTML 검증 실패: ${v.issues.join(' · ')}`); e.statusCode = 422; e.extra = { issues: v.issues }; throw e
    }
    html = v.html
    method = gtpl.mode === 'ai-template' ? `ai-template:${gtpl.type}` : 'ai'
    if (v.issues.length) method += ` (정리: ${v.issues.join(', ')})`
  }

  const dir = scriptDir(episodeCode)
  fs.mkdirSync(dir, { recursive: true })
  const fileName = `cut_${String(cut.no).padStart(2, '0')}_graphic.html`
  fs.writeFileSync(path.join(dir, fileName), html, 'utf-8')
  logToFile(`[gtpl] CUT ${cut.no} → ${fileName} (${method})`)
  return { fileName, method, bgVideoPath, hasImageBg }
}

async function makeGraphicCutForMcp({ epNum, cutNo, htmlFile, motion, bgVideoPath, heavyBackground }) {
  const { epId, ep } = findEpisodeByNumOrThrow(epNum)
  const cut = (ep.cuts || []).find(c => c.no === Number(cutNo))
  if (!cut) { const e = new Error(`컷 번호 ${cutNo} 없음`); e.statusCode = 404; throw e }

  // htmlFile 인자가 없으면 컷 자체에 지정된 HTML 목업(대본 HTML: 필드 → cut.htmlFile)을 쓴다.
  // .html 파일이 아닌 값(예: "AE_제작대상_수동" 수동 마커)은 무시하고 자동 템플릿으로.
  // 컷에 사진 시퀀스 레시피(메이킹 탭에서 확정할 때 저장됨)가 있으면 그대로 재현한다 —
  // 자동실행·MCP·run-making 이 수동으로 정한 연출을 검은 텍스트카드로 되돌리지 않게.
  // 호출자가 htmlFile 을 직접 지정한 경우만 그쪽이 우선.
  if (!htmlFile && Array.isArray(cut.imageSeq?.images) && cut.imageSeq.images.length) {
    return makeImageSequenceCut({
      epNum, cutNo: cut.no, images: cut.imageSeq.images, duration: cut.duration,
      effect: cut.imageSeq.effect, fit: cut.imageSeq.fit, audioFile: cut.imageSeq.audio || undefined, preview: false,
    })
  }
  const cand = htmlFile || cut.htmlFile
  const effectiveHtmlFile = /\.html?$/i.test(String(cand || '')) ? cand : null
  let html
  if (effectiveHtmlFile) {
    const episodeCode = resolveEpisodeCode(ep.episode, epId)
    const { instaContent, instaNum } = resolveInstaRouteParamsForMcp(ep)
    html = isolateCutInHtml(readEpisodeHtmlFile({ file: effectiveHtmlFile, instaContent, instaNum, episodeCode }).html, cut.no)
  } else {
    html = fillTemplateForMcp(cut, cutDims(ep.episode || {}))
  }

  // selfText — "화면 글자가 곧 자막"인지. 예전엔 "htmlFile이 아예 없을 때만"으로 판정했는데,
  // GTPL/수동 템플릿 경로는 항상 cut_NN_graphic.html로 저장해서 넘기므로(resolveGraphicFromGtpl·
  // /api/generate-graphic-html) 이 조건이 거의 항상 false가 되어, 우리 템플릿이 만든 카드까지
  // "화면 글자=자막 아님"으로 잘못 기록되고 있었다 — 릴스 최종화가 이미 화면에 큼직하게 박힌
  // 제목/부제 위에 같은 문구를 자막으로 또 구워서 2중 표시되는 버그로 실측됨(2026-11-21).
  // 우리 시스템이 직접 생성해 저장한 파일은 전부 "cut_NN_graphic.html" 패턴이고(사람이 올린
  // 커스텀 목업은 다른 파일명), 그 경우도 true여야 한다.
  const selfText = !effectiveHtmlFile || /_graphic\.html?$/i.test(String(effectiveHtmlFile))
  return runGraphicCapture({ html, cutNo: cut.no, epNum, duration: cut.duration, motion: motion || cut.motion, selfText, bgVideoPath, heavyBackground })
}

// ── BROLL "CLIP:" — 웹 영상의 한 구간을 screen-scenario 화면녹화로 컷 만들기 ──────
// ⚠️ 저작권 주의: 이 경로는 타인의 영상을 화면녹화한다. **리뷰·비평·해설 목적의
//    짧은 인용(공정이용/인용 항변)** 전제로만 사용할 것 — 클립 길이는 필요 최소한,
//    원본 대체가 아니라 논평 대상이어야 하고, 출처 표기를 권장한다. 자동화는
//    "사람이 대본 CLIP: 필드에 URL을 명시적으로 넣은" 컷에서만 동작하며(전면 크롤링
//    아님), 사용 판단·책임은 대본 작성자에게 있다. 상업적/재배포 목적이면 라이선스 확인.
function buildBrollClipScenario({ cut, durationSec, dims }) {
  const dur = Math.max(2, Math.min(30, Number(cut.clipDuration) || Number(durationSec) || 8))
  const seek = Math.max(0, Number(cut.clipSeek) || 0)
  const u = new URL(cut.clipUrl)   // 형식 오류면 throw
  const isYt = /(?:^|\.)youtube\.com$|(?:^|\.)youtu\.be$/i.test(u.hostname)
  if (isYt && seek > 0 && !u.searchParams.has('t')) u.searchParams.set('t', String(Math.floor(seek)))
  const { w: CW, h: CH } = dims && dims.w ? dims : { w: 1080, h: 1920 }
  return {
    id: `clip_${cut.id || cut.no}`,
    _note: '자동생성(BROLL CLIP) — 웹 영상 구간 화면녹화. ⚠️ 리뷰·비평 목적 짧은 인용(공정이용) 전제.',
    driver: 'cdp', recorder: 'native', duration: dur, fit: 'crop',
    viewport: { width: CW, height: CH },   // runner.normalize 규격 = 에피소드 화면비율
    record: { fps: 30 },
    target: { url: u.href, timeout: 45000 },
    // preSteps: 녹화 시작 전 — 광고 스킵/시크가 결과물에 안 담기게
    preSteps: [
      { action: 'wait', ms: 3000 },
      { action: 'eval', name: 'skip-ads',
        fn: `async () => {
          const player = document.querySelector('.html5-video-player');
          const t0 = Date.now();
          while (Date.now() - t0 < 40000) {
            const adOn = player && player.classList.contains('ad-showing');
            if (!adOn) break;
            const sk = document.querySelector('.ytp-ad-skip-button-modern,.ytp-ad-skip-button,.ytp-skip-ad-button,button.ytp-ad-skip-button-modern');
            if (sk) { try { sk.click(); } catch(e){} }
            const av = document.querySelector('video');
            if (av && isFinite(av.duration) && av.duration > 0) { try { av.currentTime = av.duration; } catch(e){} }
            await new Promise(r => setTimeout(r, 700));
          }
          return player ? (player.classList.contains('ad-showing') ? 'ad-timeout' : 'ads-done') : 'no-player';
        }` },
      { action: 'eval', name: 'seek-buffer',
        fn: `async () => {
          const v = document.querySelector('video'); if (!v) return 'no-video';
          v.muted = true;
          ${seek > 0 ? `try { v.currentTime = ${seek}; } catch(e){}` : ''}
          const p = v.play && v.play(); if (p && p.catch) p.catch(()=>{});
          const t0 = Date.now();
          while (v.readyState < 3 && Date.now() - t0 < 12000) await new Promise(r => setTimeout(r, 300));
          ${seek > 0 ? `if (Math.abs(v.currentTime - ${seek}) > 2) { try { v.currentTime = ${seek}; } catch(e){} }` : ''}
          await new Promise(r => setTimeout(r, 700));
          return { rs: v.readyState, t: +v.currentTime.toFixed(1), dur: +(v.duration||0).toFixed(0) };
        }` },
      { action: 'eval', name: 'fullbleed', optional: true,
        fn: "() => { const hide='ytd-masthead,#masthead-container,tp-yt-app-header,#secondary,#below,ytd-watch-metadata,#related,.ytp-chrome-top,.ytp-chrome-bottom,.ytp-gradient-top,.ytp-gradient-bottom,.ytp-ce-element,.ytp-pause-overlay,.ytp-popup,.iv-branding,.ytp-caption-window-container,.captions-text,tp-yt-iron-overlay-backdrop'; document.querySelectorAll(hide).forEach(e=>e.style.setProperty('display','none','important')); const cc=document.querySelector('.ytp-subtitles-button[aria-pressed=\"true\"]'); if(cc)cc.click(); const v=document.querySelector('video'); if(v){v.style.cssText='position:fixed!important;top:0!important;left:0!important;width:100vw!important;height:100vh!important;object-fit:cover!important;z-index:2147483647!important;background:#000'} const st=document.createElement('style'); st.textContent='html,body{overflow:hidden!important;margin:0!important}#page-manager,ytd-app{margin:0!important;padding:0!important}'; document.head.appendChild(st); if(v&&v.paused)v.play&&v.play().catch(()=>{}); }" },
    ],
    steps: [
      { action: 'wait', ms: (Number(dur) * 1000) + 700 },
    ],
    for: { cut: cut.no },
    _duration: dur,
  }
}

async function runBrollClipScenario({ epNum, cut, durationSec }) {
  let scenario
  try { scenario = buildBrollClipScenario({ cut, durationSec, dims: episodeCutDims(epNum) }) }
  catch { return { ok: false, error: `CLIP URL 형식 오류: ${cut.clipUrl}` } }

  const tmp = path.join(os.tmpdir(), `broll_clip_${epNum}_${cut.no}_${Date.now()}.json`)
  fs.writeFileSync(tmp, JSON.stringify(scenario, null, 2), 'utf-8')
  const runJs = path.join(CODE_ROOT, 'scripts', 'screen-scenario', 'run.js')

  return await new Promise((resolve) => {
    const proc = spawn(process.execPath, [runJs, tmp, '--ep', String(epNum), '--cut', String(cut.no), '--driver', 'cdp', '--recorder', 'native'], { cwd: CODE_ROOT, env: process.env })
    let out = ''
    proc.stdout.on('data', d => { out += d.toString() })
    proc.stderr.on('data', d => { out += d.toString() })
    const killer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* noop */ } }, 150000)
    proc.on('close', (code) => {
      clearTimeout(killer)
      try { fs.rmSync(tmp) } catch { /* noop */ }
      if (code === 0) {
        recordCutMotion(epNum, cut.no, { method: 'clip-record', motion: null, baked: true, duration: scenario._duration })
        resolve({ ok: true, outputPath: path.join(mp.videoDir(epNum), `cut_${String(cut.no).padStart(2, '0')}.mp4`) })
      } else {
        const last = out.trim().split('\n').slice(-3).join(' | ').slice(0, 300)
        resolve({ ok: false, error: `clip-record 실패 (code ${code}) — ${last || '로그 없음'}` })
      }
    })
    proc.on('error', (e) => { clearTimeout(killer); try { fs.rmSync(tmp) } catch { /* noop */ } ; resolve({ ok: false, error: e.message }) })
  })
}

// POST /api/broll-clip (SSE) — MakingTab BROLL 패널의 "웹 영상 구간 녹화" 수동 실행.
// body: { epNum, cutNo, clipUrl, clipSeek?, clipDuration? }.
// ⚠️ 공정이용(리뷰·비평 인용) 전제 — runBrollClipScenario 주석 참고.
app.post('/api/broll-clip', (req, res) => {
  const { epNum, cutNo, clipUrl, clipSeek, clipDuration } = req.body || {}
  if (epNum == null || cutNo == null || !clipUrl) return res.status(400).json({ error: 'epNum, cutNo, clipUrl 필요' })
  let scenario
  try { scenario = buildBrollClipScenario({ cut: { no: cutNo, id: `cut-${cutNo}`, clipUrl, clipSeek, clipDuration }, durationSec: clipDuration, dims: episodeCutDims(epNum) }) }
  catch { return res.status(400).json({ error: `CLIP URL 형식 오류: ${clipUrl}` }) }

  res.setHeader('Content-Type', 'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.flushHeaders?.()
  const send = (o) => { try { res.write(`data: ${JSON.stringify(o)}\n\n`) } catch { /* noop */ } }

  const tmp = path.join(os.tmpdir(), `broll_clip_${epNum}_${cutNo}_${Date.now()}.json`)
  fs.writeFileSync(tmp, JSON.stringify(scenario, null, 2), 'utf-8')
  const runJs = path.join(CODE_ROOT, 'scripts', 'screen-scenario', 'run.js')
  send({ type: 'start', target: scenario.target.url, duration: scenario._duration })

  const proc = spawn(process.execPath, [runJs, tmp, '--ep', String(epNum), '--cut', String(cutNo), '--driver', 'cdp', '--recorder', 'native'], { cwd: CODE_ROOT, env: process.env })
  let buf = ''
  const onData = (d) => {
    buf += d.toString()
    const lines = buf.split('\n'); buf = lines.pop()
    for (const raw of lines) { const t = raw.trim(); if (t) send({ type: 'log', line: t }) }
  }
  proc.stdout.on('data', onData)
  proc.stderr.on('data', onData)
  const killer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* noop */ } }, 150000)
  proc.on('close', (code) => {
    clearTimeout(killer)
    if (buf.trim()) send({ type: 'log', line: buf.trim() })
    try { fs.rmSync(tmp) } catch { /* noop */ }
    if (code === 0) {
      recordCutMotion(epNum, cutNo, { method: 'clip-record', motion: null, baked: true, duration: scenario._duration })
      const pad = `cut_${String(cutNo).padStart(2, '0')}`
      send({ type: 'done', ok: true, videoUrl: `http://localhost:3001${mp.toMediaUrl(path.join(mp.videoDir(epNum), `${pad}.mp4`))}?t=${Date.now()}` })
    } else {
      send({ type: 'done', ok: false, error: `run.js 종료 코드 ${code} — 로그 확인 (검증 실패·Chrome 미기동 포함)` })
    }
    res.end()
  })
  proc.on('error', (e) => { clearTimeout(killer); send({ type: 'done', ok: false, error: e.message }); res.end() })
})

// ── 메이킹 컷(GRAPHIC/CAPCUT/BROLL) 헤드리스 제작 ──────────────────────
// MakingTab "유형별 자동실행"(runAutoByType)의 컷별 판단을 서버로 이식한 축약판.
// scripts/pipeline-leader.js 와 MCP 도구(run_making) 가 공유한다. 브라우저 전용 상태
// (소스모드 토글·typeStyles localStorage)는 못 쓰므로 소스는 대본 컷 필드
// (htmlFile / sourcePath / brollUrl / brollQuery / clipUrl, scriptParserV3 가 채움) + 자동 유추만.
const MAKING_AUTO_TYPES = new Set(['GRAPHIC', 'CAPCUT', 'BROLL'])

async function produceMakingCut({ epNum, cut }) {
  const type = String(cut.cutType || 'YEORI').toUpperCase()
  const cutNo = cut.no
  const dur = serverCutTargetDuration(cut)
  let motion = String(cut.motion || '').trim() || undefined

  if (!MAKING_AUTO_TYPES.has(type)) return { cutNo, type, status: 'skipped', reason: '메이킹 유형 아님' }

  // 1) 로컬 소스 파일 지정(SRC:) → 유형 무관 source-to-cut 규격화.
  //    경로 해석·존재 검증은 resolveS2CPath(=/api/source-to-cut)에 위임한다
  //    ("sources/<파일>" → downloads/seoyeori/YU/sources/<파일> 매핑 포함).
  const srcPath = String(cut.sourcePath || cut.studioSource || '').trim()
  if (srcPath) {
    const r = await selfFetch('/api/source-to-cut', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ epNum, cutNo, srcPath, duration: dur, trimMode: 'start', motion, fit: cut.fit || 'cover' }),
    })
    // SRC 파일이 없으면(아직 녹화 전) — CLIP 이 지정돼 있으면 아래 CLIP 경로로 폴백, 없으면 스킵
    if (r.status === 404) {
      if (!cut.clipUrl) return { cutNo, type, status: 'skipped', method: 'source-to-cut', reason: r.body?.error || `소스 파일 없음: ${srcPath}` }
      // fall through
    } else if (r.status !== 200) {
      return { cutNo, type, status: 'error', method: 'source-to-cut', reason: r.body?.error || `HTTP ${r.status}` }
    } else {
      return { cutNo, type, status: 'produced', method: 'source-to-cut', outputPath: r.body?.outputPath }
    }
  }

  // 2) BROLL: CLIP(웹 영상 구간 화면녹화) → URL(직접 미디어 캡처) → 검색어/AI(Pexels)
  if (type === 'BROLL') {
    // CLIP: 사람이 대본에 명시한 영상 URL 의 한 구간을 screen-scenario 로 녹화.
    // ⚠️ 리뷰·비평 목적의 짧은 인용(공정이용) 전제 — runBrollClipScenario 주석 참고.
    if (cut.clipUrl) {
      const r = await runBrollClipScenario({ epNum, cut, durationSec: dur })
      if (!r.ok) return { cutNo, type, status: 'error', method: 'clip-record', reason: r.error }
      return { cutNo, type, status: 'produced', method: 'clip-record', outputPath: r.outputPath, note: '공정이용 전제(리뷰·비평 인용)' }
    }
    const url = String(cut.brollUrl || cut.sourceUrl || '').trim()
    if (url) {
      const r = await selfFetch('/api/capture-video-url', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ url, cutNo, epNum, duration: dur, trimMode: 'end' }),
      })
      if (r.status !== 200) return { cutNo, type, status: 'error', method: 'url-capture', reason: r.body?.error || `HTTP ${r.status}` }
      return { cutNo, type, status: 'produced', method: 'url-capture', outputPath: r.body?.finalPath }
    }
    const description = `${cut.scene || ''} ${cut.narration || cut.dialogue || ''} ${cut.videoPrompt || ''}`.trim()
    const explicitQuery = String(cut.brollQuery || '').trim()
    const r = await selfFetch('/api/broll-auto', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ epNum, cutNo, description, duration: dur, query: explicitQuery || undefined, fallbackQuery: explicitQuery }),
    })
    if (r.status === 422) return { cutNo, type, status: 'skipped', method: 'pexels', reason: r.body?.error || 'Pexels 검색어/결과 없음' }
    if (r.status !== 200) return { cutNo, type, status: 'error', method: 'pexels', reason: r.body?.error || `HTTP ${r.status}` }
    return { cutNo, type, status: 'produced', method: r.body?.aiUsed ? 'pexels-ai' : 'pexels', outputPath: r.body?.outputPath || r.body?.finalPath, query: r.body?.query }
  }

  // 3) GRAPHIC / CAPCUT: HTML 목업(HTML: <파일>.html) 또는 자동 템플릿.
  //    HTML: 값이 .html 이 아니면(예: "AE_제작대상_수동") = 수동 제작 마커 → 스킵.
  //    CAPCUT 은 목업 없으면 대개 데스크톱 녹화(수동)라 스킵.
  const htmlRaw = String(cut.htmlFile || '').trim()
  let htmlFile = /\.html?$/i.test(htmlRaw) ? htmlRaw : ''
  if (htmlRaw && !htmlFile) {
    return { cutNo, type, status: 'skipped', reason: `HTML: ${htmlRaw} — 수동 제작 대상(자동 캡처 안 함)` }
  }
  // 3-1) HTML: 파일이 없고 GTPL: 지시가 있으면 여기서 HTML 을 생성해 파일로 만든다.
  let gtplMethod = ''
  let bgVideoPath = ''
  let heavyBackground = false
  if (!htmlFile && cut.graphicTemplate) {
    try {
      const g = await resolveGraphicFromGtpl({ epNum, cut })
      htmlFile = g.fileName
      gtplMethod = ` · ${g.method}`
      bgVideoPath = g.bgVideoPath || ''
      heavyBackground = !!g.hasImageBg
      if (!motion) motion = 'self'   // GTPL 생성물은 CSS @keyframes 자체 애니 → 프레임 스텝 캡처
    } catch (e) {
      return { cutNo, type, status: e.statusCode === 422 || e.statusCode === 400 ? 'skipped' : 'error', method: 'gtpl', reason: e.message }
    }
  }
  if (type === 'CAPCUT' && !htmlFile) {
    return { cutNo, type, status: 'skipped', reason: 'CAPCUT — HTML 목업(HTML:/GTPL:) 없음, 데스크톱 녹화는 수동' }
  }
  try {
    const result = await makeGraphicCutForMcp({ epNum, cutNo, htmlFile: htmlFile || undefined, motion, bgVideoPath, heavyBackground })
    return { cutNo, type, status: 'produced', method: (htmlFile ? 'html-capture' : 'template-capture') + gtplMethod, outputPath: result?.outputPath }
  } catch (e) {
    return { cutNo, type, status: 'error', method: 'graphic-capture', reason: e.message }
  }
}

// 에피소드당 메이킹 일괄 제작 재진입 방지 락(폴링 간격보다 오래 걸릴 때 중복 실행 → 같은
// cut_NN.mp4 에 ffmpeg 2개가 쓰는 사고 방지). 키 = episodeCode.
const _makingRunLocks = new Set()

// POST /api/mcp/run-making — 대기 중인 메이킹 컷(g1 승인 · 영상 없음)을 순차 헤드리스 제작.
// pipeline-leader / claude.ai 에이전트가 호출. 제작만 함(승인 게이트는 studio-approve-g4 별도).
mcpRouter.post('/run-making', async (req, res) => {
  const { episodeId, cutIds, force } = req.body || {}   // force: 이미 영상 있어도 재제작
  if (!episodeId) return res.status(400).json({ error: 'episodeId 필요' })
  try {
    const state = loadStudioState()
    const ep = getEpisodeOrThrow(state, episodeId)
    requireActiveEpisode(state, episodeId)
    const episodeCode = resolveEpisodeCode(ep.episode, episodeId)
    const epNum = ep.episode?.number
    const gData = loadGpointsFile()[episodeCode] || {}
    const videoDir = mp.videoDir(epNum)
    const hasVideo = (no) => {
      const p = String(no).padStart(2, '0')
      return fs.existsSync(path.join(videoDir, `cut_${p}_final.mp4`)) || fs.existsSync(path.join(videoDir, `cut_${p}.mp4`))
    }
    const targets = filterCutsByIds(ep.cuts || [], cutIds).filter(c =>
      MAKING_AUTO_TYPES.has(String(c.cutType || 'YEORI').toUpperCase())
      && gData[`cut_${c.no}`]?.g1
      && (force === true || !hasVideo(c.no)))

    if (!targets.length) return res.json({ success: true, produced: [], message: '대기 중인 메이킹 컷 없음' })
    if (_makingRunLocks.has(episodeCode)) return res.json({ success: true, produced: [], skipped: 'already-running' })

    _makingRunLocks.add(episodeCode)
    const results = []
    try {
      for (const cut of targets.sort((a, b) => a.no - b.no)) {
        results.push(await produceMakingCut({ epNum, cut }))
      }
    } finally { _makingRunLocks.delete(episodeCode) }

    const produced = results.filter(r => r.status === 'produced')
    const skipped = results.filter(r => r.status === 'skipped')
    const errored = results.filter(r => r.status === 'error')
    res.json({ success: true, results, producedCount: produced.length, skippedCount: skipped.length, errorCount: errored.length, produced, skipped, errored })
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// 컷과 무관한 전역 CapCut 데스크톱 앱 상태(getCapCutWindow) + 서버 메모리상의 "지금
// 녹화 중인지"(screenRecorder.isRecording/pendingBrollEdit) + (cutNo가 오면) 최종
// 컷 영상 산출 여부를 한번에 반환. studio-state.json에는 컷별 recording 상태가
// 저장되지 않으므로(순간 상태만 서버 메모리에 존재) 이 셋을 합쳐서 보여주는 게 전부다.
function getCapcutWindowStatusForMcp({ epNum, cutNo }) {
  const win = getCapCutWindow()
  const result = {
    capcutRunning: win.running,
    windowTitle: win.windowTitle || null,
    region: win.region || null,
    isRecording: screenRecorder.isRecording(),
    recordingFor: pendingBrollEdit ? { epNum: pendingBrollEdit.epNum, cutNo: pendingBrollEdit.cutNo } : null,
  }
  if (epNum != null && cutNo != null) {
    const outputPath = path.join(mp.videoDir(epNum), `cut_${String(cutNo).padStart(2, '0')}.mp4`)
    result.outputPath = outputPath
    result.outputExists = fs.existsSync(outputPath)
  }
  return result
}

// CapCut 창의 현재 화면을 단발 스크린샷으로 캡처 — 연속 녹화(screen-recorder.js)와
// 동일한 gdigrab 좌표계(getCapCutWindow가 이미 가상 데스크톱 원점 보정까지 끝낸 값을
// 반환)를 쓰되 -frames:v 1로 프레임 하나만 뽑는다. 사람이 CapCut 데스크톱 녹화 진행
// 상황을 실시간으로 화면 앞에 있지 않아도 확인하고 필요시 직접 개입할 수 있게 하기
// 위한 용도(1차: 시각화만, 클릭/타이핑 대행은 범위 밖).
async function captureCapcutScreenshot() {
  const win = getCapCutWindow()
  if (!win.running) {
    const e = new Error('CapCut 앱이 실행 중이 아닙니다')
    e.statusCode = 404
    throw e
  }
  const tmpPath = path.join(os.tmpdir(), `capcut-shot-${Date.now()}.png`)
  const args = ['-f', 'gdigrab', '-framerate', '1', '-i', 'desktop']
  if (win.region) {
    args.push('-vf', `crop=${win.region.w}:${win.region.h}:${win.region.x}:${win.region.y}`)
  }
  args.push('-frames:v', '1', '-y', tmpPath)

  const result = await runCmdCapture('ffmpeg', args)
  if (result.code !== 0 || !fs.existsSync(tmpPath)) {
    const e = new Error(`스크린샷 캡처 실패: ${result.stderr.slice(-300)}`)
    e.statusCode = 500
    throw e
  }
  const data = fs.readFileSync(tmpPath).toString('base64')
  fs.unlinkSync(tmpPath)
  return { data, mimeType: 'image/png', windowTitle: win.windowTitle, region: win.region }
}

// /api/recording/start의 capcut 분기(코드북 stage/pl 스킵 로직 등 무관한 관심사가
// 섞여 있어 그대로 재사용하지 않고 필요한 부분만 독립시킴)와 동일한 동작 —
// CapCut 창을 못 찾으면 region만 null로 남겨 전체화면으로 폴백한다.
function startCapcutRecordingForMcp({ epNum, cutNo, targetDuration, trimMode }) {
  const win = getCapCutWindow()
  const outputPath = path.join(mp.makingDir(epNum), 'raw', `capcut_cut${cutNo}.mp4`)
  const result = screenRecorder.start(outputPath, {
    fps: 30,
    quality: 'medium',
    region: win.running ? win.region : null,
  })
  recordingStartedAt = Date.now()
  pendingBrollEdit = {
    epNum,
    cutNo,
    targetDuration: parseFloat(targetDuration) || null,
    trimMode: trimMode === 'start' ? 'start' : 'end',
    rawPath: outputPath,
  }
  return { ...result, capcutWindowFound: win.running }
}

// Pexels 영상 직접 다운로드 URL을 받아 mp4를 받고 → (duration 지정 시) 앞부분만
// 남기도록 trim → 1080x1920 스케일+패딩(assemble_making_film과 동일 규격: 짧은 변을
// 화면 안에 맞추고 여백은 검정 패딩) → downloads/video/ep{N}/cut_{NN}.mp4로 확정.
// BROLL 컷을 CapCut/화면녹화 없이 소스 영상만으로 바로 컷 산출물로 만들기 위한 용도.
// 결과 파일명(cut_{패딩2자리}.mp4)은 assemble_making_film / buildStudioStatusPayload가
// 그대로 "이 컷의 영상"으로 인식한다. 소스 오디오는 버린다(BROLL은 G3 나레이션을 별도로 얹음).
async function downloadBrollCut({ epNum, cutNo, videoUrl, duration }) {
  if (epNum == null || cutNo == null || !videoUrl) {
    const e = new Error('epNum, cutNo, videoUrl이 필요합니다'); e.statusCode = 400; throw e
  }
  const wantTrim = Number(duration) > 0
  const { w: CW, h: CH } = episodeCutDims(epNum)

  const finalDir = mp.videoDir(epNum)
  fs.mkdirSync(finalDir, { recursive: true })
  const padded = String(cutNo).padStart(2, '0')
  const finalPath = path.join(finalDir, `cut_${padded}.mp4`)

  const tmpPath = path.join(os.tmpdir(), `broll-ep${epNum}-cut${padded}-${Date.now()}.mp4`)
  try {
    // 1) 원본 mp4 다운로드 — Pexels CDN 파일은 인증 없이 받을 수 있다(API 키는 검색에만 필요).
    const r = await fetch(videoUrl)
    if (!r.ok) { const e = new Error(`영상 다운로드 실패: HTTP ${r.status}`); e.statusCode = 502; throw e }
    fs.writeFileSync(tmpPath, Buffer.from(await r.arrayBuffer()))

    const srcDuration = await ffprobeDuration(tmpPath)
    const target = wantTrim ? Math.min(Number(duration), srcDuration) : srcDuration

    // 2~3) 앞부분 trim(-t) + 컷 규격 스케일+패딩(assemble_making_film과 동일 필터)
    await new Promise((resolve, reject) => {
      const args = ['-y', '-i', tmpPath]
      if (wantTrim) args.push('-t', String(target))
      args.push(
        '-vf', `scale=${CW}:${CH}:force_original_aspect_ratio=decrease,pad=${CW}:${CH}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`,
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast',
        '-an',
        finalPath,
      )
      let errBuf = ''
      const proc = spawn('ffmpeg', args, { windowsHide: true })
      proc.stderr.on('data', d => { errBuf += d.toString() })
      proc.on('close', code => code === 0
        ? resolve()
        : reject(new Error(`ffmpeg 변환 실패 (code ${code}): ${errBuf.slice(-300)}`)))
      proc.on('error', reject)
    })
  } finally {
    if (fs.existsSync(tmpPath)) { try { fs.unlinkSync(tmpPath) } catch {} }
  }

  const outDuration = await ffprobeDuration(finalPath)
  // BROLL 실사 푸티지 — 커터 켄번스 대상 아님.
  recordCutMotion(epNum, cutNo, { method: 'broll', motion: null, baked: true, duration: outDuration })
  return { outputPath: finalPath, duration: outDuration }
}

mcpRouter.post('/make-graphic-cut', async (req, res) => {
  const { epNum, cutNo, htmlFile } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ success: false, error: 'epNum, cutNo가 필요합니다' })
  try {
    const result = await makeGraphicCutForMcp({ epNum, cutNo, htmlFile })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message })
  }
})

mcpRouter.get('/episode-html-sources', async (req, res) => {
  if (req.query.epNum == null) return res.status(400).json({ success: false, error: 'epNum이 필요합니다' })
  try {
    const result = await getEpisodeHtmlSources(req.query.epNum)
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message })
  }
})

mcpRouter.post('/assemble-making-film', async (req, res) => {
  try {
    const result = await assembleMakingFilm(req.body?.epNum)
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message, ...(err.extra || {}) })
  }
})

mcpRouter.post('/download-broll-cut', async (req, res) => {
  const { epNum, cutNo, videoUrl, duration } = req.body || {}
  if (epNum == null || cutNo == null || !videoUrl) {
    return res.status(400).json({ success: false, error: 'epNum, cutNo, videoUrl이 필요합니다' })
  }
  try {
    const result = await downloadBrollCut({ epNum, cutNo, videoUrl, duration })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message })
  }
})

mcpRouter.get('/capcut-window-status', (req, res) => {
  try {
    const result = getCapcutWindowStatusForMcp({ epNum: req.query.epNum, cutNo: req.query.cutNo })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message })
  }
})

mcpRouter.post('/launch-capcut', (req, res) => {
  try {
    res.json(launchCapCut())
  } catch (err) {
    res.status(500).json({ success: false, message: err.message })
  }
})

// claude.ai가 "Claude Code를 거쳐야 하는 코드 작업"을 큐에 등록 — 즉시 실행되지
// 않고 사람이 스튜디오 UI(TaskQueueTab)에서 승인해야 Claude Code 세션이 처리한다.
mcpRouter.post('/queue-code-task', (req, res) => {
  const { description } = req.body || {}
  if (!description || typeof description !== 'string') {
    return res.status(400).json({ success: false, error: 'description이 필요합니다' })
  }
  const tasks = loadTaskQueue()
  const task = {
    id: `task_${Date.now()}`,
    description,
    status: 'pending',
    createdAt: new Date().toISOString(),
    resolvedAt: null,
    completedAt: null,
    result: null,
  }
  tasks.push(task)
  saveTaskQueue(tasks)
  res.json({ success: true, id: task.id })
})

mcpRouter.get('/capcut-screenshot', async (req, res) => {
  try {
    const result = await captureCapcutScreenshot()
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message })
  }
})

mcpRouter.post('/start-capcut-recording', (req, res) => {
  const { epNum, cutNo, targetDuration, trimMode } = req.body || {}
  if (epNum == null || cutNo == null) return res.status(400).json({ success: false, error: 'epNum, cutNo가 필요합니다' })
  try {
    const result = startCapcutRecordingForMcp({ epNum, cutNo, targetDuration, trimMode })
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(409).json({ success: false, error: err.message })
  }
})

mcpRouter.post('/stop-capcut-recording', async (_req, res) => {
  try {
    const result = await stopRecording()
    res.json({ success: true, ...result })
  } catch (err) {
    res.status(err.statusCode || 500).json({ success: false, error: err.message, ...(err.extra || {}) })
  }
})

app.use('/api/mcp', mcpRouter)

// GET /api/studio-status-public — content_matrix_v3.html(정적 파일, 시크릿 보관 불가) 전용
// 읽기전용 상태 조회. /api/mcp/studio-status와 로직은 동일하나 인증 없이 노출한다
// (로컬 전용 서버라 실질 위험은 낮음). 상태를 변경하는 studio-run-*/approve-* 계열은
// 여기 노출하지 않고 Bearer 인증이 걸린 /api/mcp 경로로만 유지한다.
app.get('/api/studio-status-public', (req, res) => {
  try {
    res.json(buildStudioStatusPayload(req.query.episodeId))
  } catch (err) {
    res.status(err.statusCode || 500).json({ error: err.message })
  }
})

// POST /api/handwriting-overlay — 확정된 컷 영상(cut_NN.mp4) 위에 손글씨 주석
// 오버레이(scripts/handwriting_overlay.py)를 합성해 cut_NN{suffix}.mp4로 저장한다.
// GRAPHIC/CAPCUT 컷 제작 후 "필요할 때만" 선택적으로 적용(파이프라인 자동 아님).
// body: { epNum, cutNo, scenes:[{text,position|x|y,bubble,color,deco,arrow,arrow_direction,arrow_target,underline,backing,font_size,time}], outputSuffix?='_overlay' }
const HW_IMG_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp'])
const HW_VID_EXTS = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm'])

app.post('/api/handwriting-overlay', async (req, res) => {
  const { epNum, cutNo, scenes, outputSuffix = '_overlay', inputPath: inputRel, outputSize, signature } = req.body || {}
  if (!Array.isArray(scenes) || !scenes.length) {
    return res.status(400).json({ error: 'scenes(1개 이상) 필요' })
  }
  const suffix = String(outputSuffix).replace(/[^\w-]/g, '') || '_overlay'
  const scriptPath = path.join(CODE_ROOT, 'scripts', 'handwriting_overlay.py')
  if (!fs.existsSync(scriptPath)) return res.status(500).json({ error: 'handwriting_overlay.py 없음', path: scriptPath })

  // 입력: inputPath(임의 이미지/영상 — 썸네일·스틸용) 우선, 없으면 컷 영상(cut_NN.mp4).
  let inputPath, isImage, workDir, outStem, configPath
  if (inputRel) {
    const rel = String(inputRel).replace(/\\/g, '/').replace(/\.\.+/g, '')
    inputPath = path.isAbsolute(rel)
      ? rel
      : path.join(MEDIA_ROOT, rel.startsWith('downloads/') ? rel : `downloads/${rel}`)
    if (!path.resolve(inputPath).startsWith(path.resolve(MEDIA_ROOT))) {
      return res.status(400).json({ error: '경로 범위 밖' })
    }
    if (!fs.existsSync(inputPath)) return res.status(404).json({ error: '입력 파일 없음', path: inputPath })
    const ext = path.extname(inputPath).toLowerCase()
    isImage = HW_IMG_EXTS.has(ext)
    if (!isImage && !HW_VID_EXTS.has(ext)) {
      return res.status(400).json({ error: `지원하지 않는 입력 형식: ${ext}` })
    }
    workDir = epNum != null
      ? path.join(mp.makingDir(epNum), 'hw_stills')
      : mp.hwStillsDir()
    fs.mkdirSync(workDir, { recursive: true })
    const stem = path.basename(inputPath, ext).replace(/[^\w.-]/g, '_')
    outStem = path.join(workDir, `${stem}${suffix}`)
    configPath = path.join(workDir, `${stem}_overlay_config.json`)
  } else {
    if (epNum == null || cutNo == null) {
      return res.status(400).json({ error: 'inputPath 또는 (epNum, cutNo) 필요' })
    }
    const padded = String(cutNo).padStart(2, '0')
    workDir = mp.videoDir(epNum)
    inputPath = path.join(workDir, `cut_${padded}.mp4`)
    isImage = false
    outStem = path.join(workDir, `cut_${padded}${suffix}`)
    configPath = path.join(workDir, `cut_${padded}_overlay_config.json`)
    if (!fs.existsSync(inputPath)) {
      return res.status(404).json({ error: '입력 영상 없음 — 먼저 이 컷을 제작하세요', path: inputPath })
    }
  }

  const outputPath = isImage ? `${outStem}.png` : `${outStem}.mp4`
  const toUrl = (abs) =>
    mp.toMediaUrl(abs)

  try {
    fs.mkdirSync(workDir, { recursive: true })
    // output_size — 예전엔 [1080,1920](9:16) 고정이었다. 이 엔드포인트가 지금까지는 세로형
    // 썸네일/릴스용으로만 쓰여서 문제가 없었지만, 16:9 가로 컷(LF_T01류)에 그대로 쓰면 원본이
    // 세로 캔버스로 강제 리사이즈되며 찌그러진다(2026-09-20, CUT22 손글씨 연동 중 발견). 요청
    // 바디에 outputSize가 있으면 그걸 쓰고, 없으면 기존 기본값(9:16)을 그대로 유지 — 기존
    // 세로형 호출부는 변경 없이 그대로 동작한다.
    const outSize = Array.isArray(outputSize) && outputSize.length === 2 ? outputSize : [1080, 1920]
    // signature — 서여리 시그니처(프레임+워터마크)를 영상 내내 얹는 옵션. 릴스/스틸처럼 단독
    // 콘텐츠엔 기본값(true)이 맞지만, 에피소드 중간 컷(LF_T01류)에 CTA 손글씨만 살짝 얹을 땐
    // 필요 없다 — false를 명시하면 생략(handwriting_overlay.py가 config.signature를 읽음).
    const cfgBody = { output_size: outSize, scenes }
    if (signature === false) cfgBody.signature = false
    fs.writeFileSync(configPath, JSON.stringify(cfgBody, null, 2), 'utf-8')

    // 이미지 모드: 씬 수가 줄었을 때 잔여 _sceneNN 파일이 남지 않게 먼저 정리
    const base = path.basename(outStem)
    if (isImage) {
      for (const f of fs.readdirSync(workDir)) {
        if (f.startsWith(`${base}_scene`)) { try { fs.unlinkSync(path.join(workDir, f)) } catch { /* noop */ } }
      }
    }

    const result = await new Promise((resolve) => {
      const proc = spawn('python', [scriptPath, '--config', configPath, '--input', inputPath, '--output', outputPath],
        { cwd: path.join(CODE_ROOT, 'scripts') })
      let out = '', err = ''
      const killer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* noop */ } }, 180000)
      proc.stdout.on('data', d => { out += d.toString() })
      proc.stderr.on('data', d => { err += d.toString() })
      proc.on('error', e => { clearTimeout(killer); resolve({ code: 1, out, err: err + e.message }) })
      proc.on('close', code => { clearTimeout(killer); resolve({ code, out, err }) })
    })

    if (isImage) {
      // process_image는 {base}_scene01.png ~ _sceneNN.png 로 씬마다 저장한다.
      const reEsc = base.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      const outs = fs.readdirSync(workDir)
        .filter(f => new RegExp(`^${reEsc}_scene\\d+\\.(png|jpe?g)$`, 'i').test(f))
        .sort()
        .map(f => {
          const abs = path.join(workDir, f)
          return { path: abs, url: toUrl(abs), sizeKB: Math.round(fs.statSync(abs).size / 1024) }
        })
      if (result.code !== 0 || !outs.length) {
        return res.status(500).json({ error: `오버레이 합성 실패: ${(result.err || result.out || '').slice(-800)}` })
      }
      return res.json({ success: true, mode: 'image', count: outs.length, outputs: outs })
    }

    if (result.code !== 0 || !fs.existsSync(outputPath)) {
      return res.status(500).json({ error: `오버레이 합성 실패: ${(result.err || result.out || '').slice(-800)}` })
    }
    const stat = fs.statSync(outputPath)
    // 컷 영상(cut_NN.mp4) 위에 오버레이한 경우만 매니페스트에 기록(임의 스틸은 제외).
    if (!inputRel && cutNo != null && suffix === '_overlay') recordCutOverlay(epNum, cutNo)
    res.json({ success: true, mode: 'video', outputPath, url: toUrl(outputPath), sizeKB: Math.round(stat.size / 1024) })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── POST /api/subtitle/render — 확정된 컷 영상 위에 CapCut식 모션 자막(effect)을
// 합성(scripts/yeori_subtitle.py)해 cut_NN_subtitle.mp4로 저장한다. 손글씨(_overlay)와 별개.
// body: {
//   epNum, cutNo, mode?='longform', effect?='slam',
//   style?: { font_size, color, position, outline, glow, glow_color, glow_radius },
//   entries: [{ text, start, end, effect?, position?, color?, font_size? }],
//   inputPath?  — 임의 입력(없으면 cut_NN.mp4; _overlay.mp4 있으면 그 위에 얹음)
//   stackOnOverlay?=true, preview?=false
// }
const SUB_VID_EXTS = new Set(['.mp4', '.mov', '.mkv', '.avi', '.webm'])

app.post('/api/subtitle/render', async (req, res) => {
  const {
    epNum, cutNo, mode = 'longform', effect = 'slam', style = {}, entries,
    inputPath: inputRel, stackOnOverlay = true, preview = false,
  } = req.body || {}
  if (!Array.isArray(entries) || !entries.length) {
    return res.status(400).json({ error: 'entries(1개 이상) 필요' })
  }
  const scriptPath = path.join(CODE_ROOT, 'scripts', 'yeori_subtitle.py')
  if (!fs.existsSync(scriptPath)) return res.status(500).json({ error: 'yeori_subtitle.py 없음', path: scriptPath })

  let inputPath, workDir, outStem, configPath
  if (inputRel) {
    const rel = String(inputRel).replace(/\\/g, '/').replace(/\.\.+/g, '')
    inputPath = path.isAbsolute(rel)
      ? rel
      : path.join(MEDIA_ROOT, rel.startsWith('downloads/') ? rel : `downloads/${rel}`)
    if (!path.resolve(inputPath).startsWith(path.resolve(MEDIA_ROOT))) {
      return res.status(400).json({ error: '경로 범위 밖' })
    }
    if (!fs.existsSync(inputPath)) return res.status(404).json({ error: '입력 파일 없음', path: inputPath })
    if (!SUB_VID_EXTS.has(path.extname(inputPath).toLowerCase())) {
      return res.status(400).json({ error: `영상 파일만 지원: ${path.extname(inputPath)}` })
    }
    workDir = epNum != null ? mp.makingDir(epNum) : mp.hwStillsDir()
    const stem = path.basename(inputPath, path.extname(inputPath)).replace(/[^\w.-]/g, '_')
    outStem = path.join(workDir, `${stem}_subtitle`)
    configPath = path.join(workDir, `${stem}_subtitle_config.json`)
  } else {
    if (epNum == null || cutNo == null) {
      return res.status(400).json({ error: 'inputPath 또는 (epNum, cutNo) 필요' })
    }
    const padded = String(cutNo).padStart(2, '0')
    workDir = mp.videoDir(epNum)
    const overlayP = path.join(workDir, `cut_${padded}_overlay.mp4`)
    const finalP = path.join(workDir, `cut_${padded}_final.mp4`)
    const baseP = path.join(workDir, `cut_${padded}.mp4`)
    // 손글씨본(_overlay)·STS 목소리교체본(_final)은 "지금의 cut_NN.mp4 위에 만든 것"일 때만 쓴다.
    // 컷을 다시 만들면 예전 파생본은 옛 화면/목소리 그대로라, 그 위에 자막을 얹으면 그 옛 내용이
    // 되살아난다(_overlay는 실측 2026-10-07: R02 컷2 — 8/30 깨진 말풍선본 위에 자막이 올라감).
    // 2026-12-04(STS 배선누락 수정과 함께): mediaPaths.js pickCutSource와 같은 "신선한 파생본 중
    // 더 나중에 만든 쪽" 규칙을 여기도 맞춘다 — _subtitle 자신은 제외(자막을 자막 위에 쌓지 않음).
    const freshOverlay = stackOnOverlay && isFreshDerivative(overlayP, baseP)
    const freshFinal = stackOnOverlay && isFreshDerivative(finalP, baseP)
    inputPath = (freshOverlay && freshFinal)
      ? (fs.statSync(overlayP).mtimeMs >= fs.statSync(finalP).mtimeMs ? overlayP : finalP)
      : freshOverlay ? overlayP : freshFinal ? finalP : baseP
    outStem = path.join(workDir, `cut_${padded}_subtitle`)
    configPath = path.join(workDir, `cut_${padded}_subtitle_config.json`)
    if (!fs.existsSync(inputPath)) {
      return res.status(404).json({ error: '입력 영상 없음 — 먼저 이 컷을 제작하세요', path: inputPath })
    }
  }

  // 미리보기도 컷 전체를 렌더한다. 예전엔 앞 2.5초만 잘라서, 자막 시작을 그 뒤로 잡으면
  // 미리보기에 자막이 아예 안 나와 "시작시간 설정이 안 먹는다"로 보였다(2026-10-07 실측).
  const previewSec = preview ? Math.max(0, parseFloat(req.body?.previewSec) || 0) : 0
  const outputPath = preview ? `${outStem}_preview.mp4` : `${outStem}.mp4`

  // 출력 규격 = 입력 영상 실측 크기(자막은 항상 원본과 동일 비율로). 실패 시 에피소드
  // 화면비율 → 최후 세로 기본값. (예전엔 [1080,1920] 고정이라 16:9 컷이 레터박스됨)
  let outSize = await ffprobeVideoSize(inputPath)
  if (!outSize && epNum != null) {
    const d = episodeCutDims(epNum); outSize = [d.w, d.h]
  }
  if (!outSize) outSize = [1080, 1920]

  try {
    fs.mkdirSync(workDir, { recursive: true })
    fs.writeFileSync(configPath, JSON.stringify({
      output_size: outSize, fps: 30, mode, effect,
      style: { font_size: 72, color: '#FFFFFF', position: 'bottom', outline: true, ...style },
      entries,
    }, null, 2), 'utf-8')

    const pyArgs = [scriptPath, '--config', configPath, '--input', inputPath, '--output', outputPath]
    if (previewSec) pyArgs.push('--preview', String(previewSec))

    const result = await new Promise((resolve) => {
      const proc = spawn('python', pyArgs, { cwd: path.join(CODE_ROOT, 'scripts') })
      let out = '', err = ''
      const killer = setTimeout(() => { try { proc.kill('SIGKILL') } catch { /* noop */ } }, 240000)
      proc.stdout.on('data', d => { out += d.toString() })
      proc.stderr.on('data', d => { err += d.toString() })
      proc.on('error', e => { clearTimeout(killer); resolve({ code: 1, out, err: err + e.message }) })
      proc.on('close', code => { clearTimeout(killer); resolve({ code, out, err }) })
    })

    if (result.code !== 0 || !fs.existsSync(outputPath)) {
      return res.status(500).json({ error: `자막 합성 실패: ${(result.err || result.out || '').slice(-900)}` })
    }
    const stat = fs.statSync(outputPath)
    if (!inputRel && !preview && cutNo != null) recordCutSubtitle(epNum, cutNo, effect)
    res.json({
      success: true, preview: !!preview, effect,
      outputPath, url: mp.toMediaUrl(outputPath), sizeKB: Math.round(stat.size / 1024),
    })
  } catch (err) {
    res.status(500).json({ error: err.message })
  }
})

// ── GET /api/hw-source-images — 손글씨 스틸에 쓸 이미지 후보(캐릭터 레퍼런스 + 최근 flow 생성물) ──
app.get('/api/hw-source-images', (_req, res) => {
  const roots = [
    mp.charactersDir(),
    mp.flowLooseRefsDir(),
  ]
  const seen = new Set()
  const images = []
  for (const root of roots) {
    if (!fs.existsSync(root)) continue
    let files
    try { files = fs.readdirSync(root, { withFileTypes: true }) } catch { continue }
    for (const d of files) {
      if (!d.isFile()) continue
      const ext = path.extname(d.name).toLowerCase()
      if (!HW_IMG_EXTS.has(ext)) continue
      if (/^debug_|^download\./i.test(d.name)) continue // Flow 자동화 디버그 스크린샷 제외
      const rel = mp.toMediaUrl(path.join(root, d.name)).replace(/^\/downloads\//, '')
      if (seen.has(rel)) continue
      seen.add(rel)
      images.push(rel)
      if (images.length >= 60) break
    }
    if (images.length >= 60) break
  }
  res.json({ images })
})

// start_yeori.bat가 [0] 단계에서 기존 프로세스를 taskkill한 직후(1초 대기) 바로 이
// 프록시를 재기동하는데, OS가 소켓을 즉시 회수하지 못하면 EADDRINUSE가 날 수 있다.
// 즉시 죽는 대신 잠깐 재시도해서 이런 타이밍 경합을 흡수한다.
const LISTEN_RETRY_MAX = 5
const LISTEN_RETRY_DELAY_MS = 1000
let listenAttempt = 0

function startServer() {
  const server = app.listen(PORT, () => {
    console.log('')
    console.log('  ✦ 여리 Studio 프록시 서버')
    console.log(`  → http://localhost:${PORT}`)
    console.log('  → Claude / ElevenLabs API 요청을 중계합니다')
    console.log('')
    logToFile(`포트 ${PORT} 바인딩 성공 (attempt ${listenAttempt + 1})`)
  })

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE' && listenAttempt < LISTEN_RETRY_MAX) {
      listenAttempt++
      console.error(`  ⚠ 포트 ${PORT} 아직 사용 중 -- ${LISTEN_RETRY_DELAY_MS}ms 후 재시도 (${listenAttempt}/${LISTEN_RETRY_MAX})`)
      logToFile(`EADDRINUSE, 재시도 ${listenAttempt}/${LISTEN_RETRY_MAX}`)
      setTimeout(startServer, LISTEN_RETRY_DELAY_MS)
      return
    }
    if (err.code === 'EADDRINUSE') {
      console.error(`\n  ❌ 포트 ${PORT} 이미 사용 중입니다 (재시도 ${LISTEN_RETRY_MAX}회 실패).`)
      console.error(`  → 기존 프록시 프로세스를 종료 후 다시 실행하세요.\n`)
      logToFile(`FATAL EADDRINUSE, 재시도 ${LISTEN_RETRY_MAX}회 모두 실패, 종료`)
    } else {
      console.error(`\n  ❌ 서버 오류: ${err.message}\n`)
      logToFile(`FATAL server error: ${err.stack || err.message}`)
    }
    process.exit(1)
  })
}

startServer()
