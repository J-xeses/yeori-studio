/**
 * 여리 스튜디오 - Flow 이미지 생성 (무료 경로 반자동화, 2026-09-21)
 *
 * 컷의 이미지 프롬프트(IP)와 캐릭터 레퍼런스를 Flow(Nano Banana)에 입력해 컷당 N장을 생성하고, 1K 원본을
 * 02_images/cut_NN_<슬롯>.jpg 로 저장한다. 화면 조작은 scripts/lib/flowDriver.js 의 이미지 모드.
 *
 * 사용법: node scripts/flow-image.js --job=<job.json 경로>
 *   job.json: { jobId, episodeCode, cutNos:[..], count?(2), model?('Nano Banana 2'), ratio?, dryRun?, maxPerDay?(180),
 *               minIntervalSec?(20), promptOverride?, projectId?, charIds?([..] 레퍼런스 캐릭터 직접 지정) }
 *
 * 안전장치
 *  - 하루 생성 장수 카운터(downloads/state/flow-image-usage.json). 한도(기본 180, Flow 무료 200장/일 여유분)를 넘기면 중단.
 *  - 컷 사이 최소 간격(기본 20초, 마지막 전송 시각은 같은 파일에 기록 → 다른 작업과 겹쳐도 지켜짐). 연속 생성 제재 방지.
 *  - 프롬프트는 한 줄로 입력하고 읽어서 원문과 일치하는지 검증한 뒤에만 전송(문장 단위로 잘려 엉뚱한 이미지가 대량 생성되던 사고 방지).
 *  - 전송 후에는 프롬프트·레퍼런스가 비워지므로 컷마다 레퍼런스를 다시 붙인다. 이미 있는 슬롯은 덮어쓰지 않고 다음 빈 슬롯(a~f)에 저장.
 *  - 진행 상황은 job.json 옆 <jobId>.status.json (서버 /api/flow/job/:id 가 읽음), 취소는 <jobId>.cancel 파일.
 */

import fs from 'fs'
import path from 'path'
import * as mp from '../server/lib/mediaPaths.js'
import { attachFlow, flowKit, sleep, ensureProject } from './lib/flowDriver.js'

const SERVER = 'http://localhost:3001'
const args = Object.fromEntries(process.argv.slice(2).map(a => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true] }))
if (!args.job) { console.error('--job=<경로> 필요'); process.exit(2) }
const job = JSON.parse(fs.readFileSync(args.job, 'utf-8'))
const statusPath = path.join(path.dirname(args.job), `${job.jobId}.status.json`)
const cancelPath = path.join(path.dirname(args.job), `${job.jobId}.cancel`)
// 2026-10-15: 서브 계정 지원(flow-automation.js --profile=sub 와 동일 규약) — job.profile='sub'면
// 메인과 분리된 Chrome(9223)·일일 사용량 카운터·Flow 프로젝트(project_url_sub.txt)를 쓴다.
// 계정이 다르면 하루 장수 한도·프로젝트도 서로 안 섞여야 "두 계정 몫을 다 쓴다"는 의미가 있다.
const PROFILE_PORTS = { main: 9222, sub: 9223 }
const profile = job.profile === 'sub' ? 'sub' : 'main'
const flowPort = PROFILE_PORTS[profile]
const status = { jobId: job.jobId, state: 'running', startedAt: new Date().toISOString(), steps: [], result: { cuts: [] }, error: null }
const save = () => fs.writeFileSync(statusPath, JSON.stringify(status, null, 2), 'utf-8')
const step = (msg) => { status.steps.push({ at: new Date().toISOString(), msg }); save(); console.log(msg) }
class Cancelled extends Error {}
const checkCancel = (where) => { if (fs.existsSync(cancelPath)) throw new Cancelled(where) }

const pad = (n) => String(n).padStart(2, '0')
const USAGE_PATH = mp.statePath(profile === 'sub' ? 'flow-image-usage-sub.json' : 'flow-image-usage.json')
const today = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` }
const readUsage = () => {
  try { const u = JSON.parse(fs.readFileSync(USAGE_PATH, 'utf-8')); return u.date === today() ? u : { date: today(), count: 0, lastSubmitAt: u.lastSubmitAt || 0 } }
  catch { return { date: today(), count: 0, lastSubmitAt: 0 } }
}
const writeUsage = (u) => { fs.mkdirSync(path.dirname(USAGE_PATH), { recursive: true }); fs.writeFileSync(USAGE_PATH, JSON.stringify(u, null, 2), 'utf-8') }

// ── 캐릭터 레퍼런스·descriptor (server/proxy.js 의 resolveChToCharacterIds/characterRefsAndDescriptors 와 같은 규칙) ──
const MEDIA_ROOT = path.resolve(mp.DOWNLOADS, '..')
function loadCharacters() { try { return JSON.parse(fs.readFileSync(mp.charactersJsonPath(), 'utf-8')) || {} } catch { return {} } }
function resolveCharIds(chRaw, chars) {
  const tokens = String(chRaw || '').split(/[+,/·]|\s{2,}/).map(s => s.trim().toUpperCase()).filter(Boolean)
  const ids = []
  for (const t of tokens) {
    for (const [id, c] of Object.entries(chars)) {
      if (id.toUpperCase() === t || String(c.name || '').toUpperCase() === t || (c.aliases || []).some(a => String(a).toUpperCase() === t)) { if (!ids.includes(id)) ids.push(id); break }
    }
  }
  if (!ids.length) { const p = Object.entries(chars).find(([, c]) => c.primary); if (p) ids.push(p[0]) }
  return ids
}
function refsAndDescriptors(ids, chars) {
  const refs = [], desc = [], neg = []
  for (const id of ids) {
    const c = chars[id]; if (!c) continue
    for (const rel of [c.closeup, c.face].filter(Boolean)) { const abs = path.join(MEDIA_ROOT, rel); if (fs.existsSync(abs)) { refs.push(abs); break } }
    if (c.descriptor) desc.push(`${c.name || id}: ${c.descriptor}`)
    if (c.negativePrompt) neg.push(c.negativePrompt)
  }
  return { refs, descriptorText: desc.join('\n'), negativePromptText: neg.join(', ') }
}

function nextSlots(imgDir, no, n) {
  const existing = (() => { try { return fs.readdirSync(imgDir) } catch { return [] } })()
  const used = new Set(existing.map(f => (f.match(new RegExp(`^cut_${pad(no)}_([a-z0-9]{1,2})\\.`)) || [])[1]).filter(Boolean))
  const free = []
  for (const s of 'abcdefghijklmnopqrstuvwxyz'.split('')) { if (!used.has(s)) free.push(s); if (free.length === n) break }
  return free
}

async function main() {
  const { episodeCode, cutNos = [] } = job
  const count = job.count || 2
  const model = job.model || 'Nano Banana 2'
  const maxPerDay = job.maxPerDay ?? 180
  const minIntervalSec = job.minIntervalSec ?? 20
  try {
    const blk = JSON.parse(fs.readFileSync(mp.statePath('flow-image-blocked.json'), 'utf-8'))
    if (!job.ignoreBlock) throw new Error(`Flow 자동 이미지 생성이 잠겨 있습니다(${blk.at}): ${blk.reason} — 확인 후 downloads/state/flow-image-blocked.json 을 지우면 풀립니다`)
  } catch (e) { if (String(e.message).startsWith('Flow 자동 이미지 생성이 잠겨')) throw e }
  if (!episodeCode || !cutNos.length) throw new Error('episodeCode, cutNos 필요')

  const st = await (await fetch(`${SERVER}/api/studio-state`)).json()
  const S = st.d || st
  const ep = Object.values(S.episodes || {}).find(e => e.episode?.code === episodeCode)
  if (!ep) throw new Error(`에피소드 ${episodeCode} 를 찾지 못했습니다`)
  const imgDir = mp.imagesDir(episodeCode)
  const chars = loadCharacters()

  // 2026-10-08: 모든 에피소드가 공용 Flow 프로젝트(flow-image-project.json)를 같이 써서 미디어가
  // 계속 쌓이던 걸 에피소드 전용 프로젝트로 전환(성준님 지시) — 에피소드 폴더에 project_url.txt가
  // 있으면 그대로 쓰고, 없으면 지금 새로 만든다.
  let projectId = job.projectId
  if (!projectId) {
    const projectUrlFile = path.join(mp.episodeDir(episodeCode), profile === 'sub' ? 'project_url_sub.txt' : 'project_url.txt')
    const { projectId: pid, created } = await ensureProject({ port: flowPort, projectUrlFile, title: episodeCode, lang: 'en' })
    projectId = pid
    step(`Flow 프로젝트 ${created ? '새로 생성' : '재사용'}: ${episodeCode}${profile === 'sub' ? ' (서브 계정)' : ''}`)
  }
  if (!projectId) throw new Error('이미지용 Flow 프로젝트를 준비하지 못했습니다')

  // 대상 컷·프롬프트를 먼저 전부 만들어 문제가 있으면 화면 조작 전에 중단
  const plan = []
  for (const no of cutNos) {
    const cut = (ep.cuts || []).find(c => c.no === no)
    if (!cut) throw new Error(`컷 ${no} 를 찾지 못했습니다`)
    // promptOverride 가 있으면 GRAPHIC 컷도 생성(목업에 넣을 사진 소재 — IG_R05 피드 사진 등)
    if (['GRAPHIC', 'CAPCUT'].includes(cut.cutType) && !(job.promptOverride && cutNos.length === 1)) { step(`컷 ${no}: ${cut.cutType} 컷이라 건너뜀`); continue }
    const base = (job.promptOverride && cutNos.length === 1 ? job.promptOverride : (cut.imagePrompt || cut.ip || '')).trim()
    if (!base) { step(`컷 ${no}: 이미지 프롬프트가 없어 건너뜀`); continue }
    // job.charIds: 컷 CH 대신 레퍼런스 캐릭터를 직접 지정(예: 서여리 컷 목업 속 친구 사진 → ['jia']). [] 이면 레퍼런스 없이.
    const ids = Array.isArray(job.charIds) ? job.charIds.filter(id => chars[id]) : resolveCharIds(cut.masterCode?.ch, chars)
    const { refs, descriptorText, negativePromptText } = refsAndDescriptors(ids, chars)
    // 추가 레퍼런스(의상·분위기 기준 이미지): 캐릭터 얼굴 레퍼런스 뒤에 붙이고, 프롬프트에 역할을 알려 준다.
    const extra = (job.extraRefs || []).map(r => path.resolve(String(r))).filter(r => r.toLowerCase().startsWith(path.resolve(mp.DOWNLOADS).toLowerCase()) && fs.existsSync(r))
    if ((job.extraRefs || []).length !== extra.length) throw new Error('extraRefs 는 downloads 폴더 안의 존재하는 파일이어야 합니다')
    const allRefs = [...refs, ...extra]
    const roleNote = extra.length ? ' The first attached image is the reference face; the other attached image(s) are the outfit/room reference — match their clothing, hairstyle, and background/furniture exactly, while following the pose and scene described above.' : ''
    // 얼굴 일관성 강화 3종(2026-10-12, proxy.js genImageForCut 과 동일 — 무료 Flow 경로도 같은 혜택 받게 포팅)
    let prompt = base
    if (descriptorText) {
      prompt += `\n\n[CRITICAL INSTRUCTION: you must strictly preserve the identical facial bone structure, facial features, eyes, hair color, and identity of each character shown in the reference image(s). Apply this exact face identity to the following scene and composition:]\n${descriptorText}${roleNote}`
    } else if (roleNote) {
      prompt += roleNote
    }
    if (cut.shotType === 'FULLBODY') {
      prompt += `\n\n[Camera: shot on an 85mm telephoto lens to minimize wide-angle facial distortion.]`
    }
    if (negativePromptText) {
      prompt += `\n\n[Avoid: ${negativePromptText}]`
    }
    // 2026-10-19: proxy.js genImageForCut 과 동일 패치(우산 테스트 실측 근거) — 무료 Flow 경로도 같은 혜택
    if (descriptorText) {
      prompt += `\n\n[Identity lock: every character's facial identity — eyes, nose shape, jawline, distinguishing marks — must exactly match their reference face image provided. Do not deviate from the reference faces.]`
      // proxy.js genImageForCut 과 동일(2026-11-18, 정면 편향 수정) — 무료 Flow 경로도 같은 혜택
      prompt += `\n\n[Camera angle: the reference face photos are frontal, but that is only for identity matching — it does NOT mean the shot itself must be frontal. Follow whatever head/body angle the scene description above calls for (3/4 view, side profile, looking away, walking past camera, etc.); match the character's identity at that angle rather than defaulting to a straight-on frontal pose.]`
    }
    const ratio = job.ratio || (base.match(/\b(16:9|9:16|1:1|4:3|3:4)\b/) || [])[1] || (/^LF_/.test(episodeCode) ? '16:9' : '9:16')
    plan.push({ no, prompt, refs: allRefs, ratio, ids })
  }
  if (!plan.length) throw new Error('생성할 컷이 없습니다')
  step(`대상 ${plan.length}컷 · 컷당 ${count}장 · ${model}`)

  const { page, release, emulated } = await attachFlow({ port: flowPort, projectId, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) step('Flow 창이 작아 화면 크기를 임시 보정')
    for (const p of plan) {
      checkCancel(`컷 ${p.no} 시작 전`)
      const u = readUsage()
      if (u.count + count > maxPerDay && !job.dryRun) throw new Error(`오늘 생성 한도 도달(${u.count}/${maxPerDay}장) — 내일 다시 시도하세요`)
      const cutRes = { no: p.no, files: [], refs: p.refs.length }
      status.result.cuts.push(cutRes)

      await kit.backToList()
      await kit.setImageMode()
      await kit.setImageModel(model)
      await kit.setImageRatio(p.ratio)
      await kit.setImageCount(count)
      await kit.closeImagePopup()
      await kit.resetPromptBar()
      for (const r of p.refs) { const a = await kit.attachReference(r); step(`컷 ${p.no}: 레퍼런스 첨부(${path.basename(r)}, 현재 ${a.refCount}개)`) }
      await kit.fillPrompt(p.prompt)
      step(`컷 ${p.no}: 프롬프트 ${p.prompt.length}자 입력`)
      const gate = await kit.verifyImageGate({ model, ratio: p.ratio, count, refs: p.refs.length, prompt: p.prompt })
      step(`컷 ${p.no}: 검증 관문 ${gate.ok ? '통과' : '실패'} (${gate.pill})`)
      if (!gate.ok) throw new Error('검증 관문 실패 — 전송하지 않음: ' + gate.problems.join(' / '))
      if (job.dryRun) { step(`컷 ${p.no}: dryRun — 전송 없이 비움`); await kit.clearPromptBar(); await kit.clearPrompt().catch(() => {}); continue }

      // 컷 사이 최소 간격
      const wait = Math.max(0, minIntervalSec * 1000 - (Date.now() - (readUsage().lastSubmitAt || 0)))
      if (wait > 0) { step(`연속 생성 제재 방지: ${Math.ceil(wait / 1000)}초 대기`); await sleep(wait) }
      checkCancel(`컷 ${p.no} 전송 직전`)

      const before = await kit.imageSnapshot()
      await kit.submit()
      const u2 = readUsage(); u2.lastSubmitAt = Date.now(); u2.count += count; writeUsage(u2)     // 전송한 순간 차감(실패해도 한도 보수적으로)
      step(`컷 ${p.no}: 전송(오늘 ${u2.count}/${maxPerDay}장) — 생성 대기`)
      await sleep(3000)
      const res = await kit.waitForImages(before, count, { onTick: (s) => { if (s.sec % 15 === 0) step(`컷 ${p.no}: 생성 중… ${s.sec}초 (새 타일 ${s.fresh}/${count})`) } })
      if (res.status === 'failed') {
        // Flow가 "비정상적인 활동" 경고를 띄우면 자동 생성을 잠시 막는다(flow-submit.js와 동일 패턴) — 사람이 확인한 뒤 파일을 지우면 풀린다.
        if (res.abuse) { try { fs.writeFileSync(mp.statePath('flow-image-blocked.json'), JSON.stringify({ at: new Date().toISOString(), reason: res.reason, jobId: job.jobId, cutNo: p.no }, null, 2), 'utf-8') } catch { /* noop */ } }
        throw new Error(res.reason)
      }
      if (res.status !== 'done') throw new Error(`컷 ${p.no}: 4분 안에 ${count}장이 나오지 않았습니다(Flow 화면을 확인하세요)`)
      const slots = nextSlots(imgDir, p.no, res.srcs.length)
      // 2026-11-18: 타일 중 하나(보통 B)의 다운로드 단계가 DOM 변화로 가끔 깨질 때, 예전엔 그
      // 예외가 for 루프 밖으로 그대로 던져져 이 컷(이미 저장된 A 포함)뿐 아니라 이후 plan의
      // 다른 컷까지 전부 조용히 실패 처리되던 사고 실측 — 타일별로 잡아서 성공한 건 남기고,
      // 실패한 타일만 1회 재시도 후 포기·명시적으로 로그에 남긴다(다음 컷은 계속 진행).
      for (let i = 0; i < res.srcs.length; i++) {
        const out = path.join(imgDir, `cut_${pad(p.no)}_${slots[i]}.jpg`)
        let bytes = null, lastErr = null
        for (let attempt = 0; attempt < 2 && bytes == null; attempt++) {
          try { bytes = await kit.saveImage(res.srcs[i], out) }
          catch (e) { lastErr = e; if (attempt === 0) await sleep(2000) }
        }
        // 2027-01-01: 이미 있는 이미지와 바이트까지 같으면 새 결과가 아니라 예전 타일을 집은 것 — 남기지 않고 실패로 알린다.
        if (bytes != null) {
          const saved = fs.readFileSync(out)
          const dup = fs.readdirSync(imgDir).find(f => f !== path.basename(out) && /\.(jpe?g|png|webp)$/i.test(f) && fs.statSync(path.join(imgDir, f)).size === saved.length && fs.readFileSync(path.join(imgDir, f)).equals(saved))
          if (dup) { fs.unlinkSync(out); bytes = null; lastErr = new Error(`기존 ${dup}와 같은 이미지(예전 결과를 잘못 집음)`) }
        }
        if (bytes == null) {
          step(`컷 ${p.no}: 타일 ${i + 1}/${res.srcs.length} 저장 실패(2회 시도) — ${lastErr?.message || '알 수 없는 오류'}. 나머지 타일은 계속 진행`)
          cutRes.files.push({ file: path.basename(out), status: 'failed', error: lastErr?.message || String(lastErr) })
          continue
        }
        cutRes.files.push({ file: path.basename(out), bytes })
        step(`컷 ${p.no}: 저장 ${path.basename(out)} (${Math.round(bytes / 1024)}KB)`)
      }
      const failedTiles = cutRes.files.filter(f => f.status === 'failed').length
      if (failedTiles) cutRes.partial = true
      save()
    }
  } finally {
    await kit.clearPromptBar().catch(() => {})
    await kit.closeImagePopup().catch(() => {})
    await release()
  }
}

main()
  .then(() => { status.state = 'done'; status.finishedAt = new Date().toISOString(); save(); process.exit(0) })
  .catch((e) => { status.state = e instanceof Cancelled ? 'cancelled' : 'failed'; status.error = e instanceof Cancelled ? `취소됨(${e.message})` : e.message; status.finishedAt = new Date().toISOString(); save(); console.error('ERROR:', e.message); process.exit(1) })
