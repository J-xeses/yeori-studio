// Google Flow(flow.google.com) 화면 조작 모듈 — 스튜디오의 프롬프트/시작 프레임을 Flow에 "입력"하고
// 생성 직전 상태를 검증하는 데 쓴다(2026-09-20 신규, 무료 경로 반자동화의 기반).
//
// 이 모듈은 2026-09-20 실측(Chrome 153, Flow 화면)에서 확인한 구조에 맞춰 만들었다:
//  - 프롬프트 창 오른쪽의 "설정 요약 버튼"(예: "동영상 · 720p · 8초 crop_16_9 x1")을 누르면 팝업이 열린다.
//  - 팝업: 상위 모드(이미지/동영상) → 서브모드(프레임/소재) → 비율 → 모델 드롭다운 → (Omni만) 해상도·길이 → 개수 → "생성 시 N 크레딧" 줄.
//  - 모델: Omni 1.1 Flash / Veo 3.1 - Lite / Fast / Quality. Veo 모델에서는 길이·해상도 선택 줄이 없다.
//  - 버튼 텍스트에 Material 아이콘 이름이 접두사로 붙는다(crop_free프레임, chrome_extension소재, volume_upOmni…, crop_16_916:9).
// 화면이 바뀌면 깨질 수 있으므로 모든 동작은 "다시 읽어서 확인"하고, 실패하면 예외를 던진다 — 호출자는
// 예외 시 수동 경로(프롬프트 복사 + 도구 열기)로 넘어가야 한다.
//
// ⚠️ 안전: 이 모듈은 Enter 키를 절대 누르지 않는다(Flow는 Enter = 제출). 전송은 submit()의 버튼 클릭뿐이고,
//    submit()은 verifyGate()가 통과한 뒤에만 호출하는 것이 규칙이다.

import puppeteer from 'puppeteer-core'
import fs from 'fs'
import os from 'os'
import path from 'path'
import crypto from 'crypto'
import { spawnSync } from 'child_process'

export const sleep = (ms) => new Promise(r => setTimeout(r, ms))

// 영상 첫 프레임 ↔ 이미지 SSIM(흑백 360x640). 실패 시 null.
export function firstFrameSsim(video, image) {
  try {
    const out = spawnSync('ffmpeg', ['-hide_banner', '-i', video, '-i', image, '-filter_complex',
      '[0:v]trim=end_frame=1,scale=360:640,format=gray[a];[1:v]scale=360:640,format=gray[b];[a][b]ssim', '-f', 'null', '-'], { encoding: 'utf-8' })
    const m = String(out.stderr || '').match(/All:([0-9.]+)/)
    return m ? Number(m[1]) : null
  } catch { return null }
}

// 2026-11-30: 12/5부터 Omni 1.2만 서비스 제공 정책으로 바뀔 예정(project_flow_character_swap_
// source_footage_2026_11_27.md 참고) — 실제 Flow 화면 표기를 아직 확인 못 해 'Omni 1.2 Flash'로
// 추정해 미리 추가해둔다. 정책 전환 후 첫 실행에서 모델 드롭다운 실제 문구를 확인해 이름이 다르면
// 여기를 고칠 것.
export const MODELS = ['Omni 1.1 Flash', 'Omni 1.2 Flash', 'Veo 3.1 - Lite', 'Veo 3.1 - Fast', 'Veo 3.1 - Quality']
const TARGET_SEL = 'button, [role="tab"], [role="menuitem"], [role="radio"]'

// ── 브라우저 안에서 실행되는 탐색 함수들(page.evaluate로 넘기므로 바깥 변수를 참조하면 안 됨) ──
// 2026-11-29 통합(1단계): flow-automation.js와 이 모듈이 같은 화면 요소를 각자 다르게 찾던 것을 여기로 합침.

// 프롬프트 입력칸 찾기. 반환 형태는 mode로 고름: 'rect' → {x,y} | 'text' → 입력된 글 | 'refCount' → 붙은 레퍼런스 썸네일 수.
// 탐색 순서(두 파일의 방식을 합침):
//  ① <flow-rich-text-editor class="prompt-input"> — flow-automation.js 2026-10-12 실측: Flow가 입력칸을 이 커스텀
//     엘리먼트로 바꿨고, 그 안의 ProseMirror(contenteditable, role=textbox)가 실제 입력칸(2026-11-29 재확인: light DOM).
//     안쪽 편집 요소를 우선 쓰고(읽기 시 placeholder 글자가 섞이지 않게), 못 찾으면 호스트 자체의 위치를 쓴다.
//  ② 이 모듈의 기존 방식 — 화면 아래쪽 60% 안의 [role=textbox]/contenteditable/textarea 중 가장 아래 것.
//  ③ flow-automation.js의 Shadow DOM 재귀 탐색(열린 shadowRoot 안까지) — 에디터가 shadow 안으로 숨어도 찾도록.
function promptBoxProbe(mode) {
  const SEL = '[role="textbox"], [contenteditable="true"], textarea'
  const ok = (e) => { const r = e.getBoundingClientRect(); return r.width > 100 && r.height > 0 && r.top > innerHeight * 0.4 && !e.classList.contains('g-recaptcha-response') }
  const find = () => {
    for (const h of document.querySelectorAll('flow-rich-text-editor.prompt-input, flow-rich-text-editor')) {
      const inner = h.querySelector('[contenteditable="true"], [role="textbox"]') || (h.shadowRoot && h.shadowRoot.querySelector('[contenteditable="true"], [role="textbox"]'))
      if (inner && ok(inner)) return inner
      const r = h.getBoundingClientRect()
      if (r.width >= 50 && r.height >= 10) return h
    }
    const light = [...document.querySelectorAll(SEL)].filter(ok).sort((a, b) => b.getBoundingClientRect().top - a.getBoundingClientRect().top)[0]
    if (light) return light
    let best = null
    const walk = (root) => {
      for (const el of root.querySelectorAll('*')) {
        if (!el.shadowRoot) continue
        for (const c of el.shadowRoot.querySelectorAll(SEL)) if (ok(c) && (!best || c.getBoundingClientRect().top > best.getBoundingClientRect().top)) best = c
        walk(el.shadowRoot)
      }
    }
    walk(document)
    return best
  }
  const box = find()
  if (mode === 'text') return box ? (box.innerText || box.value || '') : null
  if (mode === 'refCount') {
    // 프롬프트 창(입력칸 + 전송 버튼을 함께 담은 가장 가까운 상위 요소) 안의 작은 썸네일만 센다. 화면 전체에서 세면 마우스를 올린
    // 타일의 툴팁 썸네일(소재 이미지)까지 세어 오검출한다(2026-09-21 실측).
    if (!box) return 0
    let el = box
    while (el && el.parentElement && !([...el.querySelectorAll('button')].some(b => (b.textContent || '').trim() === 'arrow_forward'))) el = el.parentElement
    if (!el) return 0
    return [...el.querySelectorAll('img')].filter(i => { const r = i.getBoundingClientRect(); return r.width >= 20 && r.width <= 90 }).length
  }
  if (!box) return null
  const r = box.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
}

// 생성(전송) 버튼 — flow-automation.js의 clickGenerate 탐색 규칙: 화면 아래 40% 안, 비활성 아님, 글자/aria-label로 판별,
// Shadow DOM 재귀. (이 모듈의 기존 submit()은 'arrow_forward' 글자 버튼만 봤음 — 그걸 먼저 시도하고 이건 보조로 쓴다.)
function generateBtnProbe() {
  function search(root) {
    for (const el of root.querySelectorAll('button')) {
      if (el.disabled) continue
      const r = el.getBoundingClientRect()
      if (r.top < innerHeight * 0.6 || r.width < 1) continue
      const txt = (el.textContent || '').trim()
      const label = (el.getAttribute('aria-label') || '').toLowerCase()
      if (txt === '→' || txt === '▶' || /arrow_forward/.test(txt) ||
          label.includes('send') || label.includes('전송') || label.includes('보내기') ||
          label.includes('submit') || label.includes('generate') || label.includes('만들기')) {
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }
    }
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) { const res = search(el.shadowRoot); if (res) return res }
    }
    return null
  }
  return search(document)
}

// "프롬프트에 추가" 버튼(자산 패널) — flow-automation.js clickAddToPrompt의 규칙(한/영 문구, 비활성 제외, Shadow DOM 재귀).
function addToPromptBtnProbe() {
  const re = /프롬프트에 추가|add to prompt/i
  function search(root) {
    for (const el of root.querySelectorAll('button, [role="button"]')) {
      const r = el.getBoundingClientRect()
      if (re.test(el.textContent || '') && !el.disabled && r.width > 0 && r.height > 0) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }
    for (const el of root.querySelectorAll('*')) {
      if (el.shadowRoot) { const res = search(el.shadowRoot); if (res) return res }
    }
    return null
  }
  return search(document)
}

// 프롬프트 입력칸 중심 좌표(없으면 null) — flowKit 없이도 쓸 수 있게 따로 내보낸다.
export const findPromptBoxPos = (page) => page.evaluate(promptBoxProbe, 'rect')
export const IMAGE_RATIO_ICONS = { '16:9': 'crop_16_9', '9:16': 'crop_9_16', '4:3': 'crop_landscape', '1:1': 'crop_square', '3:4': 'crop_portrait' }

// ── 생성 결과 이미지 판별·저장 (2026-11-29 통합 3단계: flow-automation.js와 공용) ─────────────────
// (구) 생성물 CDN: flow-content.google/image/<uuid>.
// 2026-11-29 실측(flow.google.com 도메인 이전 후): 생성 결과 타일이 <flow-image-tile> 안의
// <img class="image" src="https://flow.google.com/asb/…=s512-rw" data-media-id="<uuid>"> 로 바뀌고 옛 CDN 주소는 사라짐.
// 이 모듈의 imageSnapshot()은 옛 CDN만 봐서 flow-image.js(스튜디오 컷별 이미지 생성)가 새 이미지를 영영 못 찾고 4분 타임아웃
// 났었다(같은 날 flow-automation.js에서 먼저 발견·수정된 버그 — 여기로 옮겨 공용화).
//  · asb/ 주소엔 UUID가 없어서 중복 판별 키는 data-media-id를 쓴다(imageIdOf).
//  · 업로드한 레퍼런스(얼굴 사진)도 같은 asb/ 타일로 갤러리에 섞인다 — 타일 묶음(flow-grid-tile-container)의
//    aria-label이 파일명(…jpg/png/webp)이면 업로드본이라 생성 결과에서 뺀다(2026-08-22/23 "레퍼런스를 생성 결과로 저장" 사고 재발 방지).
//  · 타일 src는 "=s512-rw" 미리보기(286×512 WebP)라, 저장은 "=s0" 원본(768×1376 PNG — 다운로드 메뉴 "1K"와 같은 해상도·형식, 실측)으로 받는다.
//  · .jpg로 저장할 땐 실제 JPEG로 변환한다(다운로드 메뉴 1K도 PNG가 내려옴 — 예전엔 PNG/WebP 바이트가 .jpg 이름으로 저장됐음).
export const GENERATED_IMAGE_URL_RE = /flow-content\.google\/image\//
export const ASB_IMAGE_URL_RE = /^https:\/\/flow\.google\.com\/asb\//
// Flow가 생성 요청 자체를 거부했을 때의 토스트 문구(flow-automation.js 2026-08-22 실측: 이 토스트가 뜨면 새 이미지는 영영 안 생김)
export const FLOW_REJECTION_KEYWORDS = ['너무 빨리 요청', '대기열에 추가할']
const _mediaIdBySrc = new Map()
export function imageIdOf(src) {
  if (_mediaIdBySrc.has(src)) return _mediaIdBySrc.get(src)
  const m = String(src).match(/\/image\/([a-f0-9-]{36})/)
  return m ? m[1] : src
}
export function fullResSrc(src) {
  if (!ASB_IMAGE_URL_RE.test(src)) return src
  return src.replace(/=[a-z0-9-]+$/i, '') + '=s0'
}
export function isJpegBytes(buf) { return buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff }
// 이미지 바이트 쓰기 — .jpg/.jpeg 경로인데 JPEG가 아니면(WebP/PNG) ffmpeg로 JPEG 변환. 스튜디오·서버·편집 스크립트 20여 곳이
// cut_NN*.jpg를 JPEG 전제로 찾으므로 확장자를 바꾸는 대신 여기서 변환한다. 이미 JPEG면 그대로. 변환 실패 시 원본 바이트라도 남긴다.
export function writeImageFile(outPath, buf, { onLog } = {}) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true })
  if (!/\.jpe?g$/i.test(outPath) || isJpegBytes(buf)) { fs.writeFileSync(outPath, buf); return { converted: false } }
  const fmt = buf.slice(8, 12).toString('latin1') === 'WEBP' ? 'WebP' : buf.slice(1, 4).toString('latin1') === 'PNG' ? 'PNG' : '알 수 없음'
  const tmpSrc = `${outPath}.src.tmp`
  fs.writeFileSync(tmpSrc, buf)
  try {
    const r = spawnSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', tmpSrc, '-q:v', '2', '-f', 'image2', '-c:v', 'mjpeg', outPath], { encoding: 'utf-8' })
    if (r.status !== 0) throw new Error(String(r.stderr || r.error || 'ffmpeg 실패').split('\n')[0])
    if (!isJpegBytes(fs.readFileSync(outPath))) throw new Error('변환 결과가 JPEG가 아님')
    onLog && onLog(`비-JPEG 원본(${fmt}) → JPEG 변환 저장: ${path.basename(outPath)}`, 'info')
    return { converted: true, from: fmt }
  } catch (err) {
    onLog && onLog(`JPEG 변환 실패(원본 바이트로 저장): ${err.message}`, 'warn')
    fs.writeFileSync(outPath, buf)
    return { converted: false, error: err.message }
  } finally {
    try { fs.unlinkSync(tmpSrc) } catch { /* noop */ }
  }
}
// 최신순 정렬: 서명 URL의 Expires(옛 CDN)가 있으면 그걸로, 없으면(asb/) 갤러리 DOM 순서(맨 앞 = 최신, rank 0)로.
export function byRecency(items) {
  return [...items].sort((a, b) => (b.expires || 0) - (a.expires || 0) || (a.rank ?? 0) - (b.rank ?? 0))
}

// ── Flow 주소 판별 (2026-11-29 도메인 이전: labs.google/flow → flow.google.com, 옛 주소는 리다이렉트) ──
export const FLOW_DASHBOARD_URL = 'https://flow.google.com/'
export function isFlowUrl(url) {
  return url.includes('flow.google.com') || url.includes('labs.google/fx') || url.includes('labs.google/flow')
}
export function isFlowDashboardRoot(url) {
  return /^https:\/\/flow\.google\.com\/?(\?|#|$)/.test(url) ||
         /^https:\/\/labs\.google\/fx\/[a-z-]+\/tools\/flow\/?(\?|#|$)/.test(url)
}

// 전용 Chrome(원격 디버깅 포트)에 붙는다. protocolTimeout: 긴 CDP 호출(스크린샷 등) 대기 한도 — flow-automation.js는 5분을 쓴다.
export async function connectChrome({ port = 9222, protocolTimeout } = {}) {
  return puppeteer.connect({ browserURL: `http://localhost:${port}`, defaultViewport: null, ...(protocolTimeout ? { protocolTimeout } : {}) })
}

// 새 탭 열기 — navigator.webdriver 숨김(flow-automation.js에서 가져옴) + 다운로드 폴더 지정(downloadPath 있을 때).
export async function newFlowTab(browser, { downloadPath = null } = {}) {
  const page = await browser.newPage()
  await page.evaluateOnNewDocument(() => { Object.defineProperty(navigator, 'webdriver', { get: () => undefined }) })
  if (downloadPath) await setDownloadPath(page, downloadPath)
  return page
}
async function setDownloadPath(page, downloadPath) {
  const client = await page.createCDPSession()
  await client.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath })
  page._cdpClient = client
}

// Flow 탭 확보. 반환: { browser, page, release, emulated, originalViewport }
//  · projectId: 그 프로젝트 탭을 찾고, 없으면(다른 Flow 탭이 열려 있을 때) 새 탭으로 연다(2026-09-27).
//  · allowAnyFlowTab: 프로젝트를 안 정했을 때 대시보드 등 아무 Flow 탭이나 재사용(flow-automation.js setupPage 방식).
//  · openIfMissing: Flow 탭이 하나도 없으면 빈 새 탭을 만든다(호출자가 이동시킴).
//  · browser: 이미 붙어 있는 연결을 재사용(없으면 port로 새로 붙음). downloadPath: CDP 다운로드 폴더.
//  · 같은 조건의 탭이 여러 개면 지금 화면에 보이는 탭을 우선한다.
export async function attachFlow({ port = 9222, projectId = null, lang = null, browser = null, protocolTimeout, allowAnyFlowTab = false, openIfMissing = false, downloadPath = null, emulate = true } = {}) {
  browser = browser || await connectChrome({ port, protocolTimeout })
  const pages = await browser.pages()
  const pickVisible = async (list) => {
    for (const p of list) { if ((await p.evaluate(() => document.visibilityState).catch(() => 'hidden')) === 'visible') return p }
    return list[0] || null
  }
  let page = await pickVisible(pages.filter(p => p.url().includes('flow.google.com/project') && (!projectId || p.url().includes(projectId))))
  // 지정 프로젝트 탭이 없으면 전용 Chrome 에 새 탭으로 연다(이미지·영상 프로젝트가 달라 "탭을 찾지 못함"이 반복됐음, 2026-09-27)
  if (!page && projectId && pages.some(p => isFlowUrl(p.url()))) {
    page = await newFlowTab(browser)
    await page.goto(`https://flow.google.com/project/${projectId}${lang ? `?hl=${lang}` : ''}`, { waitUntil: 'networkidle2', timeout: 60000 }).catch(() => {})
    await sleep(3000)
  }
  if (!page && !projectId && allowAnyFlowTab) page = await pickVisible(pages.filter(p => isFlowUrl(p.url())))
  if (!page && openIfMissing) page = await newFlowTab(browser)
  if (!page) { browser.disconnect(); throw new Error('Flow 프로젝트 탭을 찾지 못했습니다(전용 Chrome에서 Flow 프로젝트를 열어두세요)') }
  if (downloadPath) await setDownloadPath(page, downloadPath)
  // 백그라운드 탭(visibilityState hidden)이면 설정 팝업이 안 열려 "설정 팝업이 열리지 않습니다"로 실패 — 앞으로 가져온다(2026-09-25 실측).
  // flow-automation.js도 2026-11-29 같은 증상(팝업 안 열림 + page.screenshot() 무한 대기)을 겪어 같은 처리를 하고 있었음.
  if (await page.evaluate(() => document.visibilityState).catch(() => 'visible') !== 'visible') { await page.bringToFront().catch(() => {}); await sleep(1200) }
  // 화면 언어 고정(2026-09-21): 같은 프로젝트라도 탭에 따라 한글/영어로 열린다. 영상 조작은 한글 버튼명, 이미지 조작은 영어 버튼명에
  // 맞춰져 있어서 주소의 ?hl= 로 맞춘다(다르면 그 언어로 다시 불러온다).
  if (lang && isFlowUrl(page.url())) {
    const u = new URL(page.url())
    if (u.searchParams.get('hl') !== lang) {
      u.searchParams.set('hl', lang)
      await page.goto(u.toString(), { waitUntil: 'domcontentloaded' })
      await sleep(5000)
    }
  }

  // 창이 작으면(실측: 높이 208px에서 설정 팝업이 화면 밖으로 밀려 클릭이 빗나감) 뷰포트를 임시로 키우고, release()에서 원복한다.
  // 창 자체의 크기는 건드리지 않는 CDP 에뮬레이션이라 사용자의 창 배치에는 영향이 없다.
  const size = await page.evaluate(() => ({ w: innerWidth, h: innerHeight }))
  let cdp = null
  if (emulate && (size.h < 800 || size.w < 1200)) {
    cdp = await page.createCDPSession()
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 1600, height: 950, deviceScaleFactor: 1, mobile: false })
    await sleep(800)
  }
  const release = async () => {
    try { if (cdp) await cdp.send('Emulation.clearDeviceMetricsOverride') } catch { /* noop */ }
    try { browser.disconnect() } catch { /* noop */ }
  }
  return { browser, page, release, emulated: !!cdp, originalViewport: size }
}

// ── 에피소드 전용 Flow 프로젝트 보장 ───────────────────────────────────
// 2026-10-08: G2(이미지)·G4(영상)가 2026-09-21부터 모든 에피소드를 단일 공용 Flow 프로젝트
// (downloads/state/flow-image-project.json · flow-video-project.json)에 몰아넣고 있었다 —
// 미디어가 쌓일수록 레퍼런스 썸네일 탐색·모델/비율 검증이 더 자주 엉뚱한 걸 집어내는 사고로
// 이어졌다. 성준님 지시로 에피소드마다 독립된 프로젝트를 쓰도록 전환 — projectUrlFile이 이미
// 있으면 그대로 읽고, 없으면 Flow 대시보드에서 "새 프로젝트"를 직접 만들어 저장한다.
// 2026-11-29 통합(2단계): 만드는 절차는 flow-automation.js createNewFlowProject(2026-08-23 라이브 확정)를 가져왔다 —
//   ① 대시보드 "루트"로 이동(/characters 등에선 버튼이 없음) ② "새 프로젝트"를 사람 손 클릭, 15초 안에 이동이 없으면
//   좌표를 다시 찾아 한 번 더(클릭이 씹히는 경우 실측) ③ 자동으로 붙는 제목 "{날짜} {오전/오후 시각}"에서 날짜만 남기고
//   "{날짜} {title}"로 바꾼 뒤 "완료" 클릭.
//   예전 이 함수의 방식은 버렸다: 버튼 문구 패턴이 넓어("시작하기"/"blank") 엉뚱한 버튼을 누를 수 있었고, 제목을
//   input.value 직접 대입으로 넣어 Angular가 못 알아들었으며, 확인 버튼 패턴의 "만들기"가 사이드바 "도구 만들기"와 겹쳤다.
//   이 모듈의 안전 규칙(Enter 금지, 키 입력 전 포커스 확인)은 그대로 지킨다 — 제목 칸 포커스를 못 얻거나 "완료"가 없으면
//   이름 바꾸기만 건너뛰고 프로젝트 자체는 그대로 쓴다.
//   page를 넘기면 그 탭에서 진행(연결도 끊지 않음), 아니면 port로 붙어서 진행 후 연결을 끊는다.
export async function ensureProject({ port = 9222, projectUrlFile, title, lang = null, page: givenPage = null, onLog = null }) {
  if (fs.existsSync(projectUrlFile)) {
    const url = fs.readFileSync(projectUrlFile, 'utf-8').trim()
    const m = url.match(/\/project\/([a-zA-Z0-9-]+)/)
    if (url && m) return { url, projectId: m[1], created: false }
    // 파일은 있는데 형식이 깨졌으면(빈 파일 등) 새로 만든다 — 아래로 진행.
  }
  const say = (m) => { try { onLog && onLog(m) } catch { /* noop */ } }
  let browser = null
  let page = givenPage
  try {
    if (!page) {
      browser = await connectChrome({ port })
      page = (await browser.pages()).find(p => isFlowUrl(p.url())) || await newFlowTab(browser)
    }
    await page.bringToFront().catch(() => {})
    if (!isFlowDashboardRoot(page.url())) {
      await page.goto(`${FLOW_DASHBOARD_URL}${lang ? `?hl=${lang}` : ''}`, { waitUntil: 'networkidle2', timeout: 60000 })
      await sleep(1500)
    }
    const kit = flowKit(page)
    const findNewBtn = () => page.evaluate(() => {
      for (const el of document.querySelectorAll('button, [role="button"], a')) {
        const txt = (el.textContent || '').trim()
        const r = el.getBoundingClientRect()
        if (r.width > 0 && r.height > 0 && /새.{0,3}프로젝트|new project|create.{0,10}project/i.test(txt)) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }
      return null
    })
    const btn = await findNewBtn()
    if (!btn) throw new Error('"새 프로젝트" 버튼을 찾지 못했습니다')
    await kit.clickAt(btn)
    try {
      await page.waitForFunction(() => location.href.includes('/project/'), { timeout: 15000 })
    } catch {
      say('"새 프로젝트" 클릭 후 이동 없음 → 좌표 재탐색 후 재시도')
      const again = await findNewBtn()
      if (again) await kit.clickAt(again)
      await page.waitForFunction(() => location.href.includes('/project/'), { timeout: 15000 })
    }
    await sleep(1500)

    if (title) {
      try {
        const cur = await page.$eval('input', el => el.value).catch(() => '')
        // 자동 제목에서 시각 떼기: 예전 "8월 23일 오후 01:41", 2026-11-29 실측 "11월 29 - 02:44"(24시간제·대시 구분)
        const dateOnly = cur.replace(/\s*(오전|오후|AM|PM).*$/i, '').replace(/\s*[-–]?\s*\d{1,2}:\d{2}(:\d{2})?\s*$/, '').trim()
        const newTitle = dateOnly ? `${dateOnly} ${title}` : String(title)
        const titlePos = await page.evaluate(() => { const el = document.querySelector('input'); if (!el) return null; const r = el.getBoundingClientRect(); return r.width > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null })
        if (!titlePos) throw new Error('프로젝트 제목 입력칸 없음')
        await page.mouse.click(titlePos.x, titlePos.y); await sleep(300)
        if (!(await kit.editableFocused())) throw new Error('제목 칸에 포커스가 없음')
        await page.keyboard.down('Control'); await page.keyboard.press('KeyA'); await page.keyboard.up('Control')
        if (!(await kit.editableFocused())) throw new Error('제목 칸 포커스 잃음')
        await page.keyboard.type(newTitle, { delay: 20 }); await sleep(300)
        const done = await page.evaluate(() => {
          for (const el of document.querySelectorAll('button')) {
            const t = (el.textContent || '').trim()
            const r = el.getBoundingClientRect()
            if (r.width > 0 && /^(check\s*)?(완료|done)$/i.test(t.replace(/\s+/g, ' '))) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          }
          for (const el of document.querySelectorAll('button')) {
            const r = el.getBoundingClientRect()
            if (r.width > 0 && (el.textContent || '').includes('완료')) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          }
          return null
        })
        if (!done) throw new Error('"완료" 버튼 없음')
        await page.mouse.click(done.x, done.y); await sleep(1500)
        say(`새 프로젝트 이름: "${newTitle}"`)
      } catch (err) {
        say(`프로젝트 이름 바꾸기 건너뜀(${err.message}) — 프로젝트는 그대로 사용`)
      }
    }

    const url = page.url().split('?')[0].split('#')[0]
    const m = url.match(/\/project\/([a-zA-Z0-9-]+)/)
    fs.mkdirSync(path.dirname(projectUrlFile), { recursive: true })
    fs.writeFileSync(projectUrlFile, url, 'utf-8')
    return { url, projectId: m ? m[1] : null, created: true }
  } finally {
    if (browser) { try { browser.disconnect() } catch { /* noop */ } }
  }
}

export function flowKit(page) {
  // 화면에서 조건에 맞는 요소의 중심 좌표를 찾는다. match: exact | includes | startsWith | pill
  const rectOf = (text, match = 'exact', sel = TARGET_SEL) => page.evaluate((text, match, sel) => {
    for (const el of document.querySelectorAll(sel)) {
      const r = el.getBoundingClientRect()
      if (r.width <= 0 || r.height <= 0) continue
      const t = (el.textContent || '').trim()
      const ok = match === 'exact' ? t === text : match === 'includes' ? t.includes(text) : match === 'startsWith' ? t.startsWith(text) : (/x[1-4]$/.test(t) && t.length < 60)
      if (ok) return { x: r.left + r.width / 2, y: r.top + r.height / 2, t }
    }
    return null
  }, text, match, sel)

  // 2026-10-08: 기존엔 좌표로 순간이동(move 없이 click)해서 매번 버튼 정중앙을 정확히, 0ms 만에
  // 눌렀음 — 사람 클릭과 달리 이동 경로·타이밍 편차가 전혀 없는 뚜렷한 패턴. 스크립트로 "생성"을
  // 누른 두 번은 Flow가 "비정상적인 활동"으로 막았는데 사람이 직접 누른 한 번은 통과한 걸 보고
  // (성준님 2026-10-08 실측), 클릭 메커니즘을 사람 손 움직임에 더 가깝게 바꿔본다 — 원인이
  // 이것 하나라고 확정할 순 없지만(간격·빈도도 같이 의심됨) 비용 없는 개선이라 적용.
  const jitter = (n) => Math.round((Math.random() - 0.5) * n)
  let _cdp = null   // generatedImages()용 CDP 세션(페이지당 1개)
  const clickAt = async (pos) => {
    const x = pos.x + jitter(12), y = pos.y + jitter(8)
    // 어딘가 근처(실제 이전 좌표는 모르니 대략적인 출발점)에서 목표까지 여러 스텝으로 이동 —
    // 순간이동 대신 궤적을 남겨서 "클릭 직전까지 멈춰있다 찍은" 패턴을 피한다.
    await page.mouse.move(x + jitter(260) + 120, y + jitter(160) + 60)
    await page.mouse.move(x, y, { steps: 12 + Math.floor(Math.random() * 10) })
    await sleep(120 + Math.random() * 280)
    await page.mouse.down(); await sleep(40 + Math.random() * 90); await page.mouse.up()
    await sleep(700 + Math.random() * 500)
  }
  const click = async (text, match = 'exact', sel) => {
    const pos = await rectOf(text, match, sel)
    if (!pos) throw new Error(`Flow 화면에서 "${text}" 요소를 찾지 못했습니다`)
    await clickAt(pos); return pos.t
  }
  const norm = (s) => String(s || '').replace(/\s+/g, ' ').trim()

  // ⚠️ 안전 규칙(2026-09-20 사고): 포커스가 입력칸이 아닌 상태에서 Ctrl+A → Backspace를 누르면 Flow가 "전체 미디어 선택 → 삭제"로
  // 받아들여 프로젝트의 모든 항목이 휴지통으로 간다(실제로 66개가 이동됨, 실행취소로 복구). 그래서 Ctrl+A/Backspace/타이핑은
  // 반드시 아래 함수로만 하고, 포커스가 입력칸(input/textarea/contenteditable)이 아니면 예외를 던져 아무 키도 누르지 않는다.
  const editableFocused = () => page.evaluate(() => {
    let a = document.activeElement
    // 입력칸이 열린 shadowRoot 안에 있으면 document.activeElement는 호스트를 가리킨다 — 안쪽까지 따라 들어간다.
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement
    return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable === true || a.getAttribute('role') === 'textbox')
  })
  const requireEditableFocus = async (what) => { if (!(await editableFocused())) throw new Error(`${what}: 입력칸에 포커스가 없어 키 입력을 중단했습니다(오삭제 방지)`) }
  const selectAllAndDelete = async (what) => {
    await requireEditableFocus(what)
    await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control')
    await requireEditableFocus(what)          // 선택 직후에도 여전히 입력칸인지 재확인
    await page.keyboard.press('Backspace')
  }
  const typeInto = async (text, what) => { await requireEditableFocus(what); await page.keyboard.type(text, { delay: 8 }) }

  const kit = {
    rectOf, click, clickAt, selectAllAndDelete, editableFocused,

    // ── 공용 조작(2026-11-29 flow-automation.js에서 합쳐 옴) ─────────
    // 프롬프트 입력칸 중심 좌표(없으면 null)
    async promptBoxPos() { return page.evaluate(promptBoxProbe, 'rect') },
    // 드래그(레퍼런스 썸네일 → 입력칸). 끝점은 정확히 유지(빗나가면 드롭이 안 먹음)하고, clickAt과 같은 이유로
    // 스텝 수·간격·멈춤 시간에만 사람 손 같은 편차를 준다(기존 flow-automation.js dragToPrompt는 고정 12스텝·25ms).
    async drag(from, to) {
      await page.mouse.move(from.x + jitter(200) + 80, from.y + jitter(120) + 40)
      await page.mouse.move(from.x, from.y, { steps: 8 + Math.floor(Math.random() * 6) })
      await sleep(180 + Math.random() * 150)
      await page.mouse.down()
      await sleep(130 + Math.random() * 120)
      const steps = 12 + Math.floor(Math.random() * 9)
      for (let i = 1; i <= steps; i++) {
        await page.mouse.move(Math.round(from.x + (to.x - from.x) * (i / steps)), Math.round(from.y + (to.y - from.y) * (i / steps)))
        await sleep(18 + Math.random() * 25)
      }
      await sleep(180 + Math.random() * 150)
      await page.mouse.up()
      await sleep(600 + Math.random() * 300)
    },
    // 생성(전송) 버튼 위치: 기존 'arrow_forward' 글자 버튼 → 못 찾으면 flow-automation.js의 넓은 규칙
    async generateBtnPos() { return (await rectOf('arrow_forward', 'exact', 'button')) || page.evaluate(generateBtnProbe) },
    // 생성 클릭(사람 손 클릭). 버튼을 못 찾으면 enterFallback일 때 Enter로 전송. 반환: 'button' | 'enter'
    async generate({ enterFallback = true } = {}) {
      const pos = await this.generateBtnPos()
      if (pos) { await clickAt(pos); return 'button' }
      if (!enterFallback) throw new Error('Flow 화면에서 생성(전송) 버튼을 찾지 못했습니다')
      await page.keyboard.press('Enter'); return 'enter'
    },
    // 자산 패널의 "프롬프트에 추가" 클릭. 반환: 눌렀으면 true
    async clickAddToPrompt() {
      const pos = await page.evaluate(addToPromptBtnProbe)
      if (!pos) return false
      await clickAt(pos); return true
    },

    // ── 읽기 ────────────────────────────────────────────────────────
    async pill() { const p = await rectOf('', 'pill', 'button'); return p ? norm(p.t) : null },
    // 2026-12-17 실측: Veo 모델 팝업의 크레딧 문구가 "생성 시 N 크레딧"에서 "발전에는 N크레딧이 소모됩니다"로
    // 바뀌어(문구 전체가 다름, 접두사 가정 깨짐) 기존 정규식이 못 잡았다 — 문구 전체를 가정하지 말고 숫자+크레딧이
    // 있는 줄만 느슨하게 찾는다.
    async costLine() { return page.evaluate(() => (document.body.innerText.match(/[^\n]*\d+\s*크레딧[^\n]*/) || [''])[0].replace(/\s+/g, ' ').trim()) },
    async credits() { const m = (await this.costLine()).match(/([0-9]+)\s*크레딧/); return m ? Number(m[1]) : null },
    // 2027-01-01 실측: 이미지 모드 팝업에는 crop_free 버튼이 없어, 열려 있는데도 닫힌 것으로 보고 다시 눌러 닫던 문제 — 상단 이미지/동영상 전환 버튼으로도 판별
    async popupOpen() { return !!(await rectOf('crop_free', 'includes', 'button')) || !!(await rectOf('videocam', 'startsWith', 'button[role="radio"]')) },
    async modelLabel() {
      // 2026-12-14 실측(메모리 project_flow_driver_modellabel_ratio_bug_2026_12_14): 이미지 모드에서
      // 비율 드롭다운도 "arrow_drop_down"을 포함하게 되면서, 아래 일반 검색이 비율 pill을 모델 pill보다
      // 먼저 집어 "9:16" 같은 비율을 모델명으로 잘못 돌려주는 사고가 있었다 — 🍌 이모지로 모델 pill만
      // 먼저 찾고, 없으면(영상 모드 등 🍌가 없는 화면) 기존 방식으로 폴백한다.
      const banana = await rectOf('🍌', 'includes', 'button')
      if (banana) return norm(banana.t).replace('arrow_drop_down', '').replace(/🍌/g, '').trim()
      const p = await rectOf('arrow_drop_down', 'includes', 'button')
      return p ? norm(p.t).replace('arrow_drop_down', '').replace(/🍌/g, '').trim() : null
    },
    async promptText() { return page.evaluate(promptBoxProbe, 'text') },

    // ── 팝업 조작 ───────────────────────────────────────────────────
    async openPopup() {
      for (let i = 0; i < 3; i++) {
        if (await this.popupOpen()) return
        const p = await rectOf('', 'pill', 'button')
        if (!p) throw new Error('설정 요약 버튼을 찾지 못했습니다')
        await page.mouse.click(p.x, p.y); await sleep(1800)
      }
      if (!(await this.popupOpen())) throw new Error('설정 팝업이 열리지 않습니다')
    },
    async closePopup() { if (await this.popupOpen()) { await page.keyboard.press('Escape'); await sleep(600) } },

    async setSubMode(kind) { // 'frame' | 'ingredients'
      await this.openPopup()
      await click(kind === 'frame' ? 'crop_free프레임' : 'chrome_extension소재')
    },
    async setRatio(r) { await this.openPopup(); await click(r === '9:16' ? 'crop_9_169:16' : 'crop_16_916:9') },
    async setCount(n = 1) { await this.openPopup(); await click(`x${n}`) },
    // 2026-12-17 실측: 모델 메뉴 항목에 "volume_up" 아이콘 접두사가 붙던 구조가 없어지고(평범한 버튼
    // 텍스트), 현재 이 프로젝트엔 "Omni 1.2 플래시"/"Veo 3.1 - 라이트" 2개만 보인다(Fast/Quality는 안 보임
    // — 계정·프로젝트에 따라 다를 수 있음). 이미지 모델처럼 한글 라벨 매핑 + matchesModelLabel로 교체.
    modelsKo: { 'Omni 1.2 Flash': 'Omni 1.2 플래시', 'Veo 3.1 - Lite': 'Veo 3.1 - 라이트' },
    async setModel(name) {
      if (!MODELS.includes(name)) throw new Error(`알 수 없는 모델: ${name}`)
      await this.openPopup()
      const cur = await this.modelLabel()
      if (cur === name || this.matchesModelLabel(cur, name)) return
      const dd = await rectOf('arrow_drop_down', 'includes', 'button')
      if (!dd) throw new Error('모델 드롭다운을 찾지 못했습니다')
      await clickAt(dd)
      await sleep(500)
      const item = await page.evaluate((name, koName) => {
        const matches = (label) => {
          for (const cand of [name, koName].filter(Boolean)) {
            if (label === cand) return true
            const rest = label.slice(cand.length)
            if (label.startsWith(cand) && /^[\d.]/.test(rest)) return true
          }
          return false
        }
        for (const e of document.querySelectorAll('button, [role="menuitem"], [role="option"], li')) {
          const r = e.getBoundingClientRect()
          const t = (e.textContent || '').replace(/\s+/g, ' ').replace('arrow_drop_down', '').replace('volume_up', '').trim()
          if (r.width > 0 && r.height > 0 && r.height < 70 && matches(t)) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }
        return null
      }, name, this.modelsKo?.[name] || null)
      if (!item) throw new Error(`모델 메뉴에서 ${name} 를 찾지 못했습니다`)
      await clickAt(item)
      await sleep(500)
      const now = await this.modelLabel()
      if (!this.matchesModelLabel(now, name)) throw new Error(`모델 선택 실패(현재: ${now})`)
    },
    // 길이·해상도는 Omni 모델에서만 선택 가능
    async setDuration(sec) {
      await this.openPopup()
      // 2027-01-01 실측(Omni 1.2): 길이가 버튼 줄에서 슬라이더(input[type=range], aria-label "길이")로 바뀜 — 키보드로 1칸씩 맞춘다
      const slider = () => page.evaluate(() => {
        for (const e of document.querySelectorAll('input[type="range"]')) {
          const r = e.getBoundingClientRect()
          if (r.width > 0 && /길이|duration|length/i.test(e.getAttribute('aria-label') || '')) return { v: Number(e.value), min: Number(e.min), max: Number(e.max), step: Number(e.step) || 1 }
        }
        return null
      })
      if (await slider()) {
        // 슬라이더 값은 초가 아니라 칸 번호(0=3초 …)라 요약 버튼에 표시되는 "N초"를 기준으로 맞춘다
        const shown = async () => Number(((await this.pill()) || '').match(/(\d+)초/)?.[1]) || null
        let cur = await shown()
        await page.evaluate(() => { [...document.querySelectorAll('input[type="range"]')].find(e => e.getBoundingClientRect().width > 0 && /길이|duration|length/i.test(e.getAttribute('aria-label') || ''))?.focus() })
        for (let i = 0; i < 30 && cur && cur !== sec; i++) { await page.keyboard.press(cur < sec ? 'ArrowRight' : 'ArrowLeft'); await sleep(250); cur = await shown() }
        if (cur !== sec) throw new Error(`길이 슬라이더를 ${sec}초로 맞추지 못했습니다(현재 ${cur}초)`)
        return
      }
      if (!(await rectOf(`${sec}초`, 'exact'))) throw new Error(`이 모델에는 ${sec}초 선택 줄이 없습니다(Veo 모델은 8초 고정으로 보임)`)
      await click(`${sec}초`)
    },
    async setResolution(res = '720p') { await this.openPopup(); await click(res, 'startsWith', 'button[role="radio"]') },   // 360p 는 안내 아이콘이 붙어 "360pinfo"(2027-01-01)

    // ── 프롬프트 ────────────────────────────────────────────────────
    // 줄바꿈은 Enter(=제출)로 처리되므로 공백으로 바꿔 한 줄로 넣는다(2026-08-10 사고 이력). 넣은 뒤 읽어서 검증한다.
    async fillPrompt(text) {
      const one = norm(String(text).replace(/\s*\n+\s*/g, ' '))
      await this.closePopup()
      const box = await this.promptBoxPos()
      if (!box) throw new Error('프롬프트 입력창을 찾지 못했습니다')
      await page.mouse.click(box.x, box.y); await sleep(300)
      await selectAllAndDelete('프롬프트 입력'); await sleep(200)
      await typeInto(one, '프롬프트 입력'); await sleep(500)
      const got = norm(await this.promptText())
      if (got !== one) throw new Error(`프롬프트 입력 검증 실패(입력 ${one.length}자 / 읽힌 값 ${got.length}자)`)
      return one
    },
    async clearPrompt() {
      const box = await this.promptBoxPos()
      if (!box) return
      await page.mouse.click(box.x, box.y); await sleep(200)
      await selectAllAndDelete('프롬프트 지우기'); await sleep(300)
    },

    // ── 시작 프레임 ─────────────────────────────────────────────────
    // 실측(2026-09-20): 프레임 모드의 "시작" 슬롯은 파일 선택창이 아니라 "프레임 이미지 선택" 패널(프로젝트에 이미
    // 올라간 이미지 목록 + 검색창)을 연다. 그래서 ① 이미지를 프로젝트에 업로드(상단 + → 업로드) ② 패널에서 파일명으로
    // 검색해 클릭 — 이 순서. 업로드된 이미지는 파일명이 그대로 라벨로 남는다.
    // ⚠️ 같은 파일명으로 다시 만든 이미지가 옛 이미지로 잘못 선택되지 않게, 업로드 이름에 내용 지문(sha1 앞 8자)을 붙인다.
    async startFrameFilled() { return !(await rectOf('시작', 'exact', 'button, [role="button"], div')) },

    async _uploadToProject(filePath) {
      let up = await rectOf('upload업로드', 'exact', 'button, [role="menuitem"]')
      if (!up) {
        const plus = await rectOf('add', 'exact', 'button')
        if (!plus) throw new Error('상단 + 버튼을 찾지 못했습니다')
        await page.mouse.click(plus.x, plus.y); await sleep(1200)
        up = await rectOf('upload업로드', 'exact', 'button, [role="menuitem"]')
      }
      if (!up) throw new Error('업로드 메뉴를 찾지 못했습니다')
      let chooser = null
      const waiter = page.waitForFileChooser({ timeout: 8000 }).then(c => { chooser = c }).catch(() => {})
      await page.mouse.click(up.x, up.y); await waiter
      if (!chooser) throw new Error('파일 선택창이 열리지 않았습니다')
      await chooser.accept([filePath])
    },

    // 슬롯을 열고 이름으로 검색해 그 항목이 있으면 클릭한다. 반환: 선택했으면 true
    async _searchAndPick(name, label = '시작') {
      const slot = await rectOf(label, 'exact', 'button, [role="button"], div')
      if (!slot) throw new Error('시작 슬롯을 찾지 못했습니다(프레임 모드가 아니거나 이미 채워짐)')
      await page.mouse.click(slot.x, slot.y); await sleep(1500)
      // 검색창이 열려 포커스를 받았는지 먼저 확인한다(안 받았으면 키를 누르지 않고 닫는다). 검색창은 열릴 때 비어 있으므로
      // Ctrl+A/Backspace는 쓰지 않고 그대로 타이핑한다.
      if (!(await editableFocused())) { await page.keyboard.press('Escape'); await sleep(700); throw new Error('프레임 패널 검색창에 포커스가 없습니다') }
      await page.keyboard.type(name, { delay: 25 }); await sleep(1800)
      const hit = await page.evaluate((name) => {
        for (const e of document.querySelectorAll('[role="listbox"] [role="option"], [role="listbox"] button, [role="option"]')) {
          const r = e.getBoundingClientRect()
          if (r.width > 0 && (e.innerText || '').includes(name)) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }
        return null
      }, name)
      if (!hit) { await page.keyboard.press('Escape'); await sleep(700); return false }
      await page.mouse.click(hit.x, hit.y); await sleep(800)
      // 2026-12-17 실측: 검색결과를 고르기만 해선 패널이 안 닫힌다(예전엔 그걸로 끝이었던 듯) — attachReference()의
      // findAddBtn과 같은 "프롬프트에 추가" 버튼을 한 번 더 눌러야 실제 슬롯에 들어간다. 업로드 처리가 덜 끝난
      // 이미지는 버튼이 안 눌리거나 패널이 안 닫히므로, 버튼이 더 안 보일 때까지(=패널이 닫힐 때까지) 재시도한다.
      for (let i = 0; i < 8; i++) {
        const addBtn = await rectOf('프롬프트에 추가', 'includes', 'button')
        if (!addBtn) return true
        await clickAt(addBtn); await sleep(700)
        if (!(await rectOf('프롬프트에 추가', 'includes', 'button'))) return true
      }
      await page.keyboard.press('Escape'); await sleep(700)
      return false
    },

    // 시작 프레임 지정. filePath의 내용 지문으로 만든 고유 이름으로 올린 뒤 선택한다. 반환: 프로젝트 내 자산 이름
    async attachStartFrame(filePath) {
      const buf = fs.readFileSync(filePath)
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8)
      const ext = path.extname(filePath) || '.jpg'
      const uniqueName = `${path.basename(filePath, ext)}__${hash}${ext}`
      const tmp = path.join(os.tmpdir(), uniqueName)
      if (!fs.existsSync(tmp)) fs.writeFileSync(tmp, buf)

      await this.setSubMode('frame'); await this.closePopup()
      // 프레임 모드 전환 직후에는 슬롯이 그려지기까지 시간이 걸린다 — 나타날 때까지 기다린다. 끝내 안 보이면
      // 이미 썸네일로 채워진 상태일 수 있으니 비운 뒤 다시 기다린다.
      const waitSlot = async () => { for (let i = 0; i < 10; i++) { if (await rectOf('시작', 'exact', 'button, [role="button"], div')) return true; await sleep(500) } return false }
      if (!(await waitSlot())) {
        await this.clearStartFrame()
        if (!(await waitSlot())) throw new Error('프레임 모드의 시작 슬롯이 나타나지 않습니다')
      }
      let picked = await this._searchAndPick(uniqueName)     // 이미 올려둔 같은 내용이면 재업로드 없이 사용
      if (!picked) {
        await this._uploadToProject(tmp)
        for (let i = 0; i < 8 && !picked; i++) { await sleep(3000); picked = await this._searchAndPick(uniqueName) }
      }
      if (!picked) throw new Error(`업로드한 이미지(${uniqueName})를 프레임 패널에서 찾지 못했습니다`)
      // 화면 갱신(라벨 "시작" → 썸네일)을 최대 6초 기다리며 확인
      let filled = false
      for (let i = 0; i < 12 && !filled; i++) { filled = await this.startFrameFilled(); if (!filled) await sleep(500) }
      if (!filled) throw new Error('시작 프레임 지정 검증 실패(슬롯이 채워지지 않음)')
      return uniqueName
    },
    // 종료 프레임 지정(프레임 모드의 "종료" 슬롯) — 시작 프레임을 지정한 뒤에 호출한다. 같은 방식(업로드 → 패널 검색·선택).
    async endFrameFilled() { return !(await rectOf('종료', 'exact', 'button, [role="button"], div')) },
    async attachEndFrame(filePath) {
      const buf = fs.readFileSync(filePath)
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8)
      const ext = path.extname(filePath) || '.jpg'
      const uniqueName = `${path.basename(filePath, ext)}__${hash}${ext}`
      const tmp = path.join(os.tmpdir(), uniqueName)
      if (!fs.existsSync(tmp)) fs.writeFileSync(tmp, buf)
      let seen = false
      for (let i = 0; i < 10 && !seen; i++) { seen = !!(await rectOf('종료', 'exact', 'button, [role="button"], div')); if (!seen) await sleep(500) }
      if (!seen) throw new Error('프레임 모드의 종료 슬롯이 나타나지 않습니다')
      let picked = await this._searchAndPick(uniqueName, '종료')
      if (!picked) {
        await this._uploadToProject(tmp)
        for (let i = 0; i < 8 && !picked; i++) { await sleep(3000); picked = await this._searchAndPick(uniqueName, '종료') }
      }
      if (!picked) throw new Error(`업로드한 이미지(${uniqueName})를 종료 프레임 패널에서 찾지 못했습니다`)
      let filled = false
      for (let i = 0; i < 12 && !filled; i++) { filled = await this.endFrameFilled(); if (!filled) await sleep(500) }
      if (!filled) throw new Error('종료 프레임 지정 검증 실패(슬롯이 채워지지 않음)')
      return uniqueName
    },
    async clearStartFrame() {
      const x = await rectOf('close', 'exact', 'button')
      if (x) { await page.mouse.click(x.x, x.y); await sleep(900) }
    },

    // ── 이미지 모드 (2026-11-15 실측 정정: ?hl=en 강제가 더 이상 안 먹혀 화면이 한글로 뜬다 —
    // document.documentElement.lang이 강제 리로드 후에도 ko로 고정됨을 확인. 아래 pill/label
    // 비교가 전부 영어 "Nano Banana" 리터럴에 의존했던 탓에, 실제로는 모드·모델이 이미 정확히
    // 맞게 설정돼 있는데도 "모드 전환 실패"로 오판해 자동화가 스스로 중단되는 버그가 있었음
    // (IG_R09 CUT2 실측 — aria-checked로 직접 확인하니 image 라디오는 이미 true였음). 🍌 이모지
    // (언어 무관)와 한글 모델명을 함께 받아들이도록 수정.
    // 프롬프트 창 오른쪽 요약 버튼 "🍌 나노 바나나 2.1 crop_9_16 x2" → 팝업: 이미지/동영상 · 비율 5종 · 모델 드롭다운(프로/2/2 라이트) · x1~x4.
    // 이미지 모드는 "생성 시 0 크레딧"(하루 한도 내 무료). 전송하면 프롬프트와 레퍼런스가 함께 비워지므로 매번 다시 붙여야 한다.
    // 2026-12-16 실측: "Nano Banana Pro"는 메뉴에서 사라졌고(구버전 전용), 현재 메뉴엔 2 라이트/2.1/3이 있다.
    imageModels: ['Nano Banana Pro', 'Nano Banana 2', 'Nano Banana 2 Lite', 'Nano Banana 2.1', 'Nano Banana 3'],
    imageModelsKo: { 'Nano Banana Pro': '나노 바나나 프로', 'Nano Banana 2': '나노 바나나 2', 'Nano Banana 2 Lite': '나노 바나나 2 라이트', 'Nano Banana 2.1': '나노 바나나 2.1', 'Nano Banana 3': '나노 바나나 3' },
    async imagePopupOpen() { return !!(await rectOf('x1', 'exact', 'button')) },
    async openImagePopup() {
      for (let i = 0; i < 3; i++) {
        if (await this.imagePopupOpen()) return
        const p = await rectOf('', 'pill', 'button')
        if (!p) throw new Error('설정 요약 버튼을 찾지 못했습니다')
        await page.mouse.click(p.x, p.y); await sleep(1500)
      }
      if (!(await this.imagePopupOpen())) throw new Error('설정 팝업이 열리지 않습니다')
    },
    async closeImagePopup() { if (await this.imagePopupOpen()) { await page.keyboard.press('Escape'); await sleep(600) } },
    // 결과 뷰어가 열려 있으면(사용자가 직접 보고 있던 경우 등) 목록 화면으로 돌아간다 — 뷰어에는 프롬프트 요약 버튼이 없다.
    async backToList() {
      for (let i = 0; i < 2; i++) {
        const dl = await rectOf('download', 'exact', 'button')
        const back = await rectOf('arrow_back', 'exact', 'button')
        if (!dl || !back) return
        await page.mouse.click(back.x, back.y); await sleep(1500)
      }
    },
    // 2026-12-01 실측: 하단 요약 pill 텍스트("동영상 · 720p · 8초")가 실제 모드 전환과 무관하게
    // 고정되어 있어(이미지 모드로 토글해도 안 바뀜) pill 기반 판정이 항상 false로 나와 매번
    // "이미지 모드 전환 실패"로 조기 실패하던 버그 발견. 토글 자체의 aria-checked(role="radio")가
    // 유일하게 신뢰 가능한 신호라 이걸로 직접 판정.
    async isImageMode() {
      return page.evaluate(() => {
        const el = Array.from(document.querySelectorAll('button[role="radio"]')).find(e => /^image/.test((e.textContent || '').trim()))
        return el ? el.getAttribute('aria-checked') === 'true' : false
      })
    },
    // 2026-10-15 실측(LF_T01 서브계정, 기존 갤러리가 쌓인 프로젝트에서 처음 발견): Flow가 최근
    // 좌측에 "전체 미디어/이미지/동영상/캐릭터/장면/업로드/도구" 내비게이션을 추가했는데, 그 안의
    // "이미지"/"동영상" 항목도 텍스트가 "image 이미지"/"videocam 동영상"로 시작해 기존
    // 'button, [role="tab"]' + startsWith 매칭과 겹친다. document 순서상 좌측 내비(MAT-SIDENAV)가
    // 설정 팝업(FLOW-PROMPT-BOX-SETTINGS)보다 먼저 나와 매번 내비 쪽을 눌러버려서 갤러리 필터만
    // 바뀌고 실제 생성 모드는 그대로였음("동영상 모드 전환 실패" 반복, 크레딧 소모 없이 조기 실패).
    // 진짜 토글은 role="radio"인 버튼(Material 버튼 토글 그룹)이고 내비 항목엔 이 role이 없어
    // 이걸로만 좁혀 찾는다 — 내비가 없던 새 프로젝트에서도 role="radio"는 토글에만 쓰이므로 안전.
    async setImageMode() {
      await this.openImagePopup()
      if (await this.isImageMode()) return
      await click('image', 'startsWith', 'button[role="radio"]')
      await sleep(800)
      if (!(await this.isImageMode())) throw new Error('이미지 모드 전환 실패')
    },
    // 이미지 모드에서 동영상 모드로 되돌린다(영상 제출 전에 호출). 이미지 팝업에는 프레임 아이콘이 없어 openPopup() 이 열림을 못 알아본다.
    async setVideoMode() {
      // 2027-01-01: 모드 토글은 팝업 안에만 있어 닫힌 상태에서는 isImageMode()가 항상 false — 이미 동영상으로 오인하고
      // 전환을 건너뛰던 문제. 먼저 열고 판정한다.
      await this.openPopup()
      if (!(await this.isImageMode())) return
      await click('videocam', 'startsWith', 'button[role="radio"]')
      await sleep(1000)
      if (await this.isImageMode()) throw new Error('동영상 모드 전환 실패')
      // 2026-12-17 실측: 전환 직후 Escape로 팝업을 닫으면(예전 코드) Flow가 모드 전환 자체를 취소한 것처럼
      // 되돌아가 버린다 — 바닥 요약 pill이 계속 이미지 모델(🍌)로 보이고, 이후 openPopup()이 그 pill을
      // 다시 눌러 팝업을 열면 "이미지" 탭이 선택된 채로 열려 isImageMode()가 다시 true로 돌아왔다(동영상
      // 전환이 전부 무효화됨). Escape 없이 팝업을 열어둔 채로 두면(뒤 호출들이 openPopup()으로 이미 열린
      // 팝업을 그대로 재사용) 전환이 그대로 유지된다 — 그래서 여기서는 닫지 않는다.
    },
    async setImageRatio(r) {
      await this.openImagePopup()
      // 2026-12-07: Flow 개편으로 비율도 모델처럼 pill→드롭다운 메뉴 방식이 됐고, 아이콘 리게처 이름
      // (crop_9_16 등)이 없어지고 "9:16 Stories" 같은 사람이 읽는 라벨로 바뀌었다. pill 자체 텍스트도
      // "9:16arrow_drop_down"처럼 비율 숫자를 포함하므로, 메뉴항목만 매치하려면 라벨 뒤 공백까지
      // 포함해 startsWith 매칭해야 pill 재클릭(메뉴가 다시 닫힘)을 피할 수 있다.
      const pillLabel = async () => {
        const t = await page.evaluate(() => {
          for (const e of document.querySelectorAll('button')) {
            const rect = e.getBoundingClientRect()
            const txt = (e.textContent || '').replace(/\s+/g, ' ').trim()
            if (rect.width > 0 && rect.height > 0 && txt.includes('arrow_drop_down') && !txt.includes('🍌')) return txt
          }
          return null
        })
        return t ? t.replace('arrow_drop_down', '').trim() : null
      }
      if ((await pillLabel()) === r) return
      const pill = await page.evaluate(() => {
        for (const e of document.querySelectorAll('button')) {
          const rect = e.getBoundingClientRect()
          const txt = (e.textContent || '').replace(/\s+/g, ' ').trim()
          if (rect.width > 0 && rect.height > 0 && txt.includes('arrow_drop_down') && !txt.includes('🍌')) {
            return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
          }
        }
        return null
      })
      if (!pill) throw new Error('이미지 비율 드롭다운을 찾지 못했습니다')
      await clickAt(pill)
      // 2026-12-16 실측: 한국어 화면에선 라벨에 공백이 없다("16:9와이드스크린") — 공백 기준 매칭(`${r} `)이
      // 깨져서 "요소를 찾지 못했습니다"로 실패했다. pill도 메뉴가 열린 동안 같이 보이고 숫자가 겹칠 수
      // 있으니(예: 현재 비율이 r로 시작) 공백 대신 pillLabel()과 같은 "arrow_drop_down 제외" 규칙으로
      // 메뉴 항목만 집는다.
      const item = await page.evaluate((r) => {
        for (const e of document.querySelectorAll('button')) {
          const rect = e.getBoundingClientRect()
          const txt = (e.textContent || '').replace(/\s+/g, ' ').trim()
          if (rect.width > 0 && rect.height > 0 && rect.height < 70 && txt.startsWith(r) && !txt.includes('arrow_drop_down')) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
        }
        return null
      }, r)
      if (!item) throw new Error(`이미지 비율 메뉴에서 ${r} 를 찾지 못했습니다`)
      await clickAt(item)
      // 2027-01-01 실측(IG_R16): 선택은 됐는데 표시 갱신이 0.6초보다 늦어 옛 값(16:9)을 읽고 실패 처리됨 — 최대 4초 확인.
      for (let i = 0; i < 10; i++) { await sleep(400); if ((await pillLabel()) === r) break }
      if ((await pillLabel()) !== r) throw new Error(`이미지 비율 선택 실패(현재: ${await pillLabel()})`)
    },
    // 2027-01-01 실측(IG_R16): 앞 단계 메뉴가 닫히는 중이면 클릭이 먹지 않아 x1 로 남았다 — aria-checked 로 확인하고 안 됐으면 다시 누른다.
    async setImageCount(n = 1) {
      const checked = () => page.evaluate((t) => [...document.querySelectorAll('button[role="radio"]')].some(e => (e.textContent || '').trim() === t && e.getAttribute('aria-checked') === 'true'), `x${n}`)
      for (let i = 0; i < 4; i++) {
        await this.openImagePopup()
        if (await checked()) return
        await click(`x${n}`, 'exact', 'button')
        await sleep(600)
      }
      if (!(await checked())) throw new Error(`이미지 개수 x${n} 선택 실패`)
    },
    // Flow가 모델명에 소수점 버전을 붙이는 경우가 있다(2026-10-08 실측: 요청은 "Nano Banana 2"인데
    // 화면 표시는 "Nano Banana 2.1" — 정확히 똑같은 글자가 아니라고 "모델을 못 찾았다"며 실패 처리되던
    // 버그. "2.1"도 "2" 계열의 같은 모델이므로, 요청한 이름으로 시작하면(붙어서 Lite 같은 다른 단어가
    // 아니라 숫자/점으로 이어지면) 같은 모델로 인정한다.
    matchesModelLabel(label, name) {
      if (!label) return false
      for (const cand of [name, this.imageModelsKo?.[name], this.modelsKo?.[name]].filter(Boolean)) {
        if (label === cand) return true
        const rest = label.slice(cand.length)
        if (label.startsWith(cand) && /^[\d.]/.test(rest)) return true
      }
      return false
    },
    async setImageModel(name) {
      if (!this.imageModels.includes(name)) throw new Error(`알 수 없는 이미지 모델: ${name}`)
      await this.openImagePopup()
      // 2026-12-07: Flow 화면이 바뀌어 비율 pill도 이제 "arrow_drop_down" 아이콘을 쓴다(비율 pill이
      // 모델 pill보다 DOM 순서상 앞) — 'arrow_drop_down'만 보고 찾으면 비율("9:16")을 모델로 오인해
      // "이미지 모델 선택 실패(현재: 9:16)"로 매번 실패했음. 모델 pill에만 있는 🍌 이모지로 특정.
      const label = async () => { const p = await rectOf('🍌', 'includes', 'button'); return p ? norm(p.t).replace('arrow_drop_down', '').replace(/🍌/g, '').trim() : null }
      if (this.matchesModelLabel(await label(), name)) return
      const dd = await rectOf('🍌', 'includes', 'button')
      if (!dd) throw new Error('이미지 모델 드롭다운을 찾지 못했습니다')
      await clickAt(dd)
      const item = await page.evaluate((name, koName) => {
        const matches = (label) => {
          for (const cand of [name, koName].filter(Boolean)) {
            if (label === cand) return true
            const rest = label.slice(cand.length)
            if (label.startsWith(cand) && /^[\d.]/.test(rest)) return true
          }
          return false
        }
        for (const e of document.querySelectorAll('button, [role="menuitem"], [role="option"], li')) {
          const r = e.getBoundingClientRect()
          const t = (e.textContent || '').replace(/\s+/g, ' ').replace(/🍌/g, '').trim()
          if (r.width > 0 && r.height > 0 && matches(t) && !(e.textContent || '').includes('arrow_drop_down')) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }
        return null
      }, name, this.imageModelsKo?.[name] || null)
      if (!item) throw new Error(`모델 메뉴에서 ${name} 를 찾지 못했습니다`)
      await clickAt(item)
      if (!this.matchesModelLabel(await label(), name)) throw new Error(`이미지 모델 선택 실패(현재: ${await label()})`)
    },
    // 프롬프트 창에 붙은 레퍼런스 썸네일 수(창 아래쪽의 작은 이미지)
    async refCount() { return page.evaluate(promptBoxProbe, 'refCount') },
    // 레퍼런스 이미지 1장 첨부: '+' → 자산 패널 → (이미 올려둔 같은 내용이면 검색해서 재사용, 아니면 업로드) → "프롬프트에 추가".
    // 업로드 이름에 내용 지문(sha1 8자)을 붙여 같은 파일명의 옛 이미지가 잘못 선택되는 것을 막는다.
    async attachReference(filePath) {
      const buf = fs.readFileSync(filePath)
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8)
      const ext = path.extname(filePath) || '.jpg'
      const uniqueName = `${path.basename(filePath, ext)}__${hash}${ext}`
      const tmp = path.join(os.tmpdir(), uniqueName)
      if (!fs.existsSync(tmp)) fs.writeFileSync(tmp, buf)

      await this.closeImagePopup()
      const before = await this.refCount()
      const plus = await page.evaluate(() => {
        // 2027-01-01 실측(IG_R16): 결과가 쌓이면 갤러리 항목의 "재료" + 버튼이 화면 밖 더 아래에 있어 그걸 집었다 —
        // 화면 안에 있는 것만 보고, 프롬프트 상자 라벨이 붙은 버튼을 우선한다.
        const c = [...document.querySelectorAll('button')].filter(e => (e.textContent || '').trim() === 'add').map(e => { const r = e.getBoundingClientRect(); return { w: r.width, x: r.left + r.width / 2, y: r.top + r.height / 2, box: /프롬프트 상자|prompt box/i.test(e.getAttribute('aria-label') || '') } })
          .filter(b => b.w > 0 && b.y > 0 && b.y < innerHeight)
        return c.find(b => b.box) || c.sort((a, b) => b.y - a.y)[0] || null
      })
      if (!plus) throw new Error('프롬프트 창의 + 버튼을 찾지 못했습니다')
      await page.mouse.click(plus.x, plus.y); await sleep(1500)

      // "프롬프트에 추가" 버튼: 먼저 정확한 문구(한/영, 비활성 제외, Shadow DOM 포함 — flow-automation.js 규칙)로 찾고,
      // 없을 때만 이 함수의 예전 느슨한 규칙("추가" 포함)으로 찾는다(2026-11-29 통합: 넓은 규칙이 다른 "추가" 버튼을 먼저 집는 일 방지).
      const findAddBtn = async () => (await page.evaluate(addToPromptBtnProbe)) || page.evaluate(() => {
        for (const e of document.querySelectorAll('button')) {
          const t = (e.innerText || '').trim()
          const r = e.getBoundingClientRect()
          if (r.width > 0 && (/^Add to prompt$/i.test(t) || t.includes('추가')) && !e.disabled) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }
        return null
      })
      // ① 이미 올려둔 자산인지 검색(검색창은 열릴 때 포커스를 받는다 — 포커스가 없으면 키를 누르지 않는다)
      let picked = false
      if (await editableFocused()) {
        await page.keyboard.type(uniqueName, { delay: 20 }); await sleep(1800)
        const hit = await page.evaluate((name) => {
          for (const e of document.querySelectorAll('button, [role="option"], mat-list-item')) {
            const r = e.getBoundingClientRect()
            if (r.width > 0 && (e.innerText || '').includes(name) && !/Uploading/i.test(e.innerText)) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          }
          return null
        }, uniqueName)
        if (hit) {
          // 검색 결과의 첫 항목은 자동 선택되어 "프롬프트에 추가"가 이미 켜져 있다 — 이때 항목을 다시 누르면 선택이 풀리므로 꺼져 있을 때만 누른다.
          if (!(await findAddBtn())) { await page.mouse.click(hit.x, hit.y); await sleep(900) }
          picked = true
        }
      }
      // ② 없으면 업로드(업로드가 끝난 항목은 자동 선택되어 "프롬프트에 추가"가 켜진다)
      if (!picked) {
        const up = await rectOf('upload', 'startsWith', 'button')
        if (!up) throw new Error('업로드 버튼을 찾지 못했습니다')
        let chooser = null
        const waiter = page.waitForFileChooser({ timeout: 8000 }).then(c => { chooser = c }).catch(() => {})
        await page.mouse.click(up.x, up.y); await waiter
        if (!chooser) throw new Error('파일 선택창이 열리지 않았습니다')
        await chooser.accept([tmp])
      }
      let add = null
      for (let i = 0; i < 45 && !add; i++) { add = await findAddBtn(); if (!add) await sleep(1000) }
      if (!add) throw new Error('"프롬프트에 추가" 버튼이 켜지지 않았습니다(업로드 지연 또는 화면 언어 차이)')
      await page.mouse.click(add.x, add.y); await sleep(1800)
      let n = before
      for (let i = 0; i < 8 && n <= before; i++) { n = await this.refCount(); if (n <= before) await sleep(500) }
      if (n <= before) throw new Error('레퍼런스가 프롬프트에 붙지 않았습니다')
      return { uniqueName, refCount: n }
    },
    // 프롬프트 창 오른쪽 위의 X(레퍼런스·입력 비우기) — 정리용
    async clearPromptBar() {
      const x = await page.evaluate(() => {
        const c = [...document.querySelectorAll('button')].filter(e => (e.textContent || '').trim() === 'close' && e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().top > innerHeight * 0.25).map(e => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
        return c.sort((p, q) => q.y - p.y)[0] || null
      })
      if (x) { await page.mouse.click(x.x, x.y); await sleep(700) }
    },
    // 시작 전 정리: 이전 작업이 남긴 레퍼런스·입력을 X로 비우고 0개인지 확인(남아 있으면 다른 컷의 레퍼런스가 섞인다)
    async resetPromptBar() {
      for (let i = 0; i < 4 && (await this.refCount()) > 0; i++) await this.clearPromptBar()
      const n = await this.refCount()
      if (n > 0) throw new Error(`이전 레퍼런스 ${n}개를 비우지 못했습니다(Flow 프롬프트 창을 직접 비워 주세요)`)
    },
    // 생성 직전 검증(이미지): 모드·모델·비율·개수·레퍼런스 수·프롬프트 원문 일치
    // 2026-12-01 실측: 하단 요약 pill 텍스트가 실제 모드/비율/개수 전환과 무관하게 고정값("Video ·
    // 720p · 8s crop_9_16 x1" 등)을 보여줘서, pill 기반 검증이 실제로는 아무 상태도 검증 못 하고
    // 항상 "이미지 모드가 아님"으로 조기 실패하던 버그(isImageMode()와 같은 근본원인). 팝업을 닫지
    // 않고 그 안의 진짜 토글(role="radio", aria-checked)을 직접 읽어 판정하도록 교체.
    async verifyImageGate(expect) {
      const problems = []
      if (!(await this.imagePopupOpen())) await this.openImagePopup()
      const state = await page.evaluate(() => {
        const radios = Array.from(document.querySelectorAll('button[role="radio"]'))
        const checkedWithPrefix = (prefix) => radios.some(e => (e.textContent || '').trim().startsWith(prefix) && e.getAttribute('aria-checked') === 'true')
        const countEl = radios.find(e => /^x\d$/.test((e.textContent || '').trim()) && e.getAttribute('aria-checked') === 'true')
        const count = countEl ? Number(countEl.textContent.trim().slice(1)) : null
        const imageMode = checkedWithPrefix('image')
        // 2026-12-16 실측(메모리 project_flow_driver_modellabel_ratio_bug_2026_12_14): 비율 선택이
        // role="radio" 아이콘 그룹(crop_16_9 등)에서 일반 드롭다운 버튼으로 바뀌어 저 아이콘들이 더 이상
        // 없다 — modelLabel() 수정과 같은 규칙(🍌 없는 arrow_drop_down 버튼)으로 숫자비율 접두만 읽는다.
        let ratio = null
        for (const e of document.querySelectorAll('button')) {
          const r = e.getBoundingClientRect()
          const txt = (e.textContent || '').replace(/\s+/g, ' ').trim()
          if (r.width > 0 && r.height > 0 && txt.includes('arrow_drop_down') && !txt.includes('🍌')) {
            const m = txt.replace('arrow_drop_down', '').trim().match(/^(\d+:\d+)/)
            ratio = m ? m[1] : null
            break
          }
        }
        return { ratio, count, imageMode }
      })
      if (!state.imageMode) problems.push('이미지 모드가 아님')
      else {
        const curModel = (await this.modelLabel() || '').trim()
        if (!this.matchesModelLabel(curModel, expect.model)) problems.push(`모델 불일치: 기대 ${expect.model} / 현재 ${curModel}`)
        if (expect.ratio && state.ratio !== expect.ratio) problems.push(`비율 불일치: 기대 ${expect.ratio} / 현재 ${state.ratio || '알 수 없음'}`)
        if (expect.count && state.count !== expect.count) problems.push(`개수 불일치: 기대 x${expect.count} / 현재 ${state.count != null ? 'x' + state.count : '알 수 없음'}`)
      }
      if (expect.refs != null) { const n = await this.refCount(); if (n !== expect.refs) problems.push(`레퍼런스 수 불일치: 기대 ${expect.refs} / 현재 ${n}`) }
      if (expect.prompt != null) {
        const want = norm(String(expect.prompt).replace(/\s*\n+\s*/g, ' ')), got = norm(await this.promptText())
        if (got !== want) problems.push('프롬프트가 스튜디오 원문과 다름')
      }
      const summary = `image=${state.imageMode} ratio=${state.ratio || '?'} count=${state.count != null ? 'x' + state.count : '?'}`
      return { ok: problems.length === 0, problems, pill: summary }
    },

    // ── 이미지 결과 감지·저장 ───────────────────────────────────────
    // 갤러리 그리드를 맨 위/왼쪽으로 스크롤(flow-automation.js 2026-10-12 IG_R08 실측): 그리드가 가상화 렌더링이라 지금
    // 뷰포트에 걸친 타일만 DOM에 있다 — 스크롤이 흐트러진 채 before/after를 찍으면 엉뚱한 옛 타일을 "새 이미지"로 집는다.
    // 새 결과는 맨 앞(위)에 생기므로 매 조회 전 맨 위로 고정한다. 재렌더 한두 틱을 기다려야 옛 노드가 안 잡힌다.
    async scrollGalleryToTop() {
      await page.evaluate(() => {
        function walk(root) {
          for (const el of root.querySelectorAll('*')) {
            if (el.scrollHeight > el.clientHeight + 50 || el.scrollWidth > el.clientWidth + 50) { el.scrollTop = 0; el.scrollLeft = 0 }
            if (el.shadowRoot) walk(el.shadowRoot)
          }
        }
        window.scrollTo(0, 0)
        walk(document)
      })
      await sleep(400)
    },
    // 지금 갤러리에 보이는 생성 결과 이미지 목록(최신이 앞). 반환: [{ src, id, rank, expires, w, h }]
    // CDP DOM.getFlattenedDocument(pierce)로 찾는다(flow-automation.js 2026-10-12 실측: page 안의 querySelectorAll은
    // 결과 썸네일을 0~2개만 찾던 때가 있었고, DevTools 권한인 CDP pierce는 전부 보였음 — 더 넓게 보는 쪽을 공용으로 채택).
    async generatedImages({ scrollTop = true } = {}) {
      if (scrollTop) await this.scrollGalleryToTop()
      if (!_cdp) { _cdp = await page.target().createCDPSession(); await _cdp.send('DOM.enable') }
      const doc = await _cdp.send('DOM.getFlattenedDocument', { depth: -1, pierce: true })
      const byId = new Map(doc.nodes.map(n => [n.nodeId, n]))
      const attr = (n, k) => { const a = n.attributes || []; const i = a.indexOf(k); return i === -1 ? null : a[i + 1] }
      const out = []
      const seenKeys = new Set()
      for (const n of doc.nodes) {
        if (n.nodeName !== 'IMG') continue
        const src = attr(n, 'src')
        if (!src) continue
        let id = null
        if (GENERATED_IMAGE_URL_RE.test(src)) id = imageIdOf(src)
        else if (ASB_IMAGE_URL_RE.test(src)) {
          id = attr(n, 'data-media-id')
          if (!id) continue
          // 업로드한 레퍼런스 타일은 묶음 aria-label이 파일명 → 생성 결과 아님
          let p = byId.get(n.parentId), label = null
          for (let k = 0; k < 8 && p; k++, p = byId.get(p.parentId)) { if (p.nodeName === 'FLOW-GRID-TILE-CONTAINER') { label = attr(p, 'aria-label'); break } }
          if (label && /\.(jpe?g|png|webp|gif|heic)$/i.test(label.trim())) continue
          _mediaIdBySrc.set(src, id)
        } else continue
        if (seenKeys.has(id)) continue
        seenKeys.add(id)
        const exp = src.match(/[?&]Expires=(\d+)/)
        // 9:16 세로 생성물 전제 — w/h는 flow-automation.js의 3분할 크롭 판정(w > h*1.3)에만 쓰이므로 안 걸리는 값으로 고정
        out.push({ src, id, rank: out.length, expires: exp ? Number(exp[1]) : 0, w: 900, h: 1600, top: 0, left: 0 })
      }
      return out
    },
    // Flow가 생성 요청 자체를 거부한 토스트 문구(없으면 null)
    async rejectionText() {
      return page.evaluate((keywords) => {
        for (const el of document.querySelectorAll('li, div')) {
          const txt = (el.textContent || '').trim()
          if (txt.length > 0 && txt.length < 150 && keywords.some(k => txt.includes(k))) return txt
        }
        return null
      }, FLOW_REJECTION_KEYWORDS)
    },
    async imageSnapshot() {
      const items = await this.generatedImages()
      const page_ = await page.evaluate(() => ({
        progress: (document.body.innerText.match(/[0-9]+\s*%/g) || []).length,
        // "활동이 감지되었습니다"(배너)·"활동 감지됨"(타일 배지) 둘 다 잡도록 완화(2026-10-08,
        // 영상 쪽에서 좁은 정규식이 타일 배지를 못 잡아 실패를 성공으로 오보고한 사고 이후 통일 수정).
        abuse: /비정상적인\s*활동.{0,6}감지/.test(document.body.innerText),
      }))
      return { srcs: items.map(i => i.src), items, ...page_, rejection: await this.rejectionText() }
    },
    // before: 전송 전 imageSnapshot()(또는 generatedImages() 배열). 결과:
    //   { status:'done', srcs:[새 타일…], items } | { status:'failed', abuse?, rejection?, reason } | { status:'timeout', items }
    // excludeIds: 이번 실행에서 이미 본 결과(재시도로 버려진 이전 컷 결과 등)를 새 결과로 오인하지 않게 뺄 id 집합.
    // 끝 판정: 새 타일이 count개 이상 + 진행률(%) 표시가 없는 상태가 연속 2회(이 모듈 기존 규칙 — 그리는 중인 타일을 집지 않게).
    async waitForImages(before, count, { timeoutMs = 4 * 60 * 1000, intervalMs = 3000, onTick, excludeIds = null } = {}) {
      const beforeItems = Array.isArray(before) ? before : (before.items || (before.srcs || []).map(src => ({ src, id: imageIdOf(src) })))
      const seen = new Set(beforeItems.map(i => i.id || i.src))
      const beforeAbuse = !Array.isArray(before) && !!before.abuse
      const t0 = Date.now()
      let calm = 0, last = []
      while (Date.now() - t0 < timeoutMs) {
        const s = await this.imageSnapshot()
        // 2027-01-01 실측(IG_R16 컷3): 목록 아래쪽에서 늦게 로드된 예전 타일(컷1)을 새 결과로 오인해 저장했다.
        // 갤러리는 최신이 맨 앞 — 전송 전에 이미 있던 타일보다 앞(rank 작음)에 있는 것만 새 결과로 본다.
        // (Expires가 있는 옛 CDN 주소는 byRecency가 시각으로 가리므로 제외)
        const firstOld = Math.min(...s.items.filter(i => seen.has(i.id)).map(i => i.rank))
        const fresh = s.items.filter(i => !seen.has(i.id) && !(excludeIds && excludeIds.has(i.id)) && (i.expires || i.rank < firstOld))
        last = fresh
        if (onTick) onTick({ sec: Math.round((Date.now() - t0) / 1000), fresh: fresh.length, progress: s.progress })
        if (s.abuse && !beforeAbuse) return { status: 'failed', abuse: true, reason: 'Flow가 "비정상적인 활동이 감지되었습니다"라고 표시했습니다 — 자동 제출을 중단합니다(요금 미청구)' }
        if (s.rejection && fresh.length < count) return { status: 'failed', rejection: s.rejection, reason: `Flow 요청 거부: ${s.rejection}` }
        calm = (fresh.length >= count && s.progress === 0) ? calm + 1 : 0
        if (calm >= 2) { const pick = byRecency(fresh).slice(0, count); return { status: 'done', srcs: pick.map(i => i.src), items: pick } }
        await sleep(intervalMs)
      }
      return { status: 'timeout', items: last }
    },
    // 결과 이미지 1장을 outPath로 저장. 반환: 바이트 수.
    // ① 브라우저 안에서 원본 주소(=s0)를 직접 받아 저장 — 다운로드 메뉴 "1K"와 같은 768×1376 원본(2026-11-29 실측 동일)이고,
    //    결과 뷰어를 열고 메뉴를 누르는 화면 조작이 없어 더 견고하다(flow-automation.js가 쓰던 방식).
    // ② 실패하면 예전 방식(타일 열기 → 다운로드 → "1K 원본")으로. 둘 다 .jpg면 실제 JPEG로 변환해서 쓴다.
    async saveImage(src, outPath, opts = {}) {
      try {
        const b64 = await page.evaluate(async (u) => {
          const r = await fetch(u, { credentials: 'include' })
          if (!r.ok) throw new Error('HTTP ' + r.status)
          const buf = new Uint8Array(await r.arrayBuffer())
          let s = ''
          for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
          return btoa(s)
        }, fullResSrc(src))
        const data = Buffer.from(b64, 'base64')
        if (data.length < 1024) throw new Error(`받은 파일이 너무 작음(${data.length}B)`)
        writeImageFile(outPath, data, { onLog: opts.onLog })
        return fs.statSync(outPath).size
      } catch (err) {
        opts.onLog && opts.onLog(`원본 직접 받기 실패(${err.message}) → 다운로드 메뉴로 재시도`, 'warn')
      }
      return this.saveImageViaMenu(src, outPath, opts)
    },
    // 결과 타일 1개를 열어 다운로드 메뉴의 "1K 원본"을 받아 outPath 로 저장(2K·4K 업스케일은 받지 않음). 반환: 바이트 수
    async saveImageViaMenu(src, outPath, { timeoutMs = 60000, onLog } = {}) {
      const browser = page.browser()
      const cdp = await browser.target().createCDPSession()
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowimg-'))
      let behaviorSet = false
      try {
        // 2026-11-18: 타일 2개 이상일 때 두 번째부터 getBoundingClientRect가 스크롤 밖 좌표를
        // 돌려줘 클릭이 빗나가던 문제(결국 다운로드 버튼을 못 찾고 그 컷 전체가 실패 처리되며
        // 앞서 저장된 타일 A만 남는 사고) 실측 — 클릭 전에 반드시 뷰포트 안으로 스크롤한다.
        const pos = await page.evaluate((src) => {
          const i = [...document.querySelectorAll('img')].find(i => (i.currentSrc || i.src) === src)
          if (!i) return null
          i.scrollIntoView({ block: 'center', inline: 'center' })
          const r = i.getBoundingClientRect()
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }, src)
        if (!pos) throw new Error('결과 타일을 찾지 못했습니다')
        await page.mouse.click(pos.x, pos.y)
        let dl = null
        for (let i = 0; i < 15 && !dl; i++) { await sleep(1000); dl = await rectOf('download', 'exact', 'button') }
        if (!dl) throw new Error('결과 뷰어의 다운로드 버튼을 찾지 못했습니다')
        await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmpDir })
        behaviorSet = true
        await page.mouse.click(dl.x, dl.y); await sleep(1500)
        const item = await page.evaluate(() => {
          for (const e of document.querySelectorAll('button, [role="menuitem"], .mat-mdc-menu-item, div')) {
            const r = e.getBoundingClientRect()
            if (r.width > 0 && r.height > 0 && r.height < 90 && /^1K/.test((e.innerText || '').trim())) return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
          }
          return null
        })
        if (!item) throw new Error('다운로드 메뉴에서 1K 원본을 찾지 못했습니다(메뉴 구조가 바뀜)')
        await page.mouse.click(item.x, item.y)
        const t0 = Date.now()
        let got = null
        while (Date.now() - t0 < timeoutMs && !got) {
          await sleep(1000)
          const files = fs.readdirSync(tmpDir)
          if (files.some(f => /\.crdownload$|\.tmp$/i.test(f))) continue
          got = files.find(f => /\.(jpe?g|png|webp)$/i.test(f)) || null
        }
        if (!got) throw new Error('다운로드 파일이 생기지 않았습니다')
        // 2026-11-29 실측: "1K" 다운로드도 PNG로 내려옴 — .jpg 경로면 실제 JPEG로 변환해서 쓴다
        writeImageFile(outPath, fs.readFileSync(path.join(tmpDir, got)), { onLog })
        return fs.statSync(outPath).size
      } finally {
        if (behaviorSet) { try { await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' }) } catch { /* noop */ } }
        try { await cdp.detach() } catch { /* noop */ }
        try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { /* noop */ }
        try { await page.keyboard.press('Escape'); await sleep(500) } catch { /* noop */ }
        const back = await rectOf('arrow_back', 'exact', 'button')
        if (back) { await page.mouse.click(back.x, back.y); await sleep(1500) }
      }
    },

    // ── 생성 직전 검증 관문 ─────────────────────────────────────────
    // expect: { model, ratio?, durationSec?, maxCredits, prompt }. 문제 목록을 돌려준다(빈 배열 = 통과).
    async verifyGate(expect) {
      const problems = []
      // "생성 시 N 크레딧" 줄은 설정 팝업이 열려 있을 때만 화면에 있으므로, 열어둔 채로 모델·크레딧을 함께 읽는다.
      await this.openPopup()
      const model = await this.modelLabel()
      const credits = await this.credits().catch(() => null)
      await this.closePopup()
      const pill = await this.pill()
      // 2026-10-08: 이미지 모델과 같은 이유(Flow가 "Omni 1.1 Flash" 같은 이름에 소수점 버전을
      // 덧붙이는 경우)로 정확히 같은 글자가 아니면 실패하던 문제 — matchesModelLabel로 통일.
      if (!this.matchesModelLabel(model, expect.model)) problems.push(`모델 불일치: 기대 ${expect.model} / 현재 ${model}`)
      if (!pill || !pill.includes('동영상')) problems.push(`동영상 모드가 아님: ${pill}`)
      if (expect.ratio && pill && !pill.includes(expect.ratio === '9:16' ? 'crop_9_16' : 'crop_16_9')) problems.push(`비율 불일치: 기대 ${expect.ratio} / ${pill}`)
      if (expect.durationSec && pill && !pill.includes(`${expect.durationSec}초`)) problems.push(`길이 불일치: 기대 ${expect.durationSec}초 / ${pill}`)
      // 해상도: 지정 안 하면 Flow에 남아 있던 값(320p 등)으로 생성됨 — IG_R05 컷1이 320p·6크레딧으로 나온 사고(2026-09-25)
      if (expect.resolution && pill && !pill.includes(expect.resolution)) problems.push(`해상도 불일치: 기대 ${expect.resolution} / ${pill}`)
      if (pill && !/x1$/.test(pill)) problems.push(`생성 개수가 x1이 아님: ${pill}`)
      if (expect.startFrame && !(await this.startFrameFilled())) problems.push('시작 프레임이 지정되지 않음(프레임 모드 슬롯이 비어 있음)')
      if (expect.endFrame && !(await this.endFrameFilled())) problems.push('종료 프레임이 지정되지 않음(프레임 모드 종료 슬롯이 비어 있음)')
      if (expect.refs != null) { const n = await this.refCount(); if (n !== expect.refs) problems.push(`참조 이미지 수 불일치: 기대 ${expect.refs} / 현재 ${n}`) }
      if (credits == null) problems.push('예상 크레딧을 읽지 못함')
      else if (expect.maxCredits != null && credits > expect.maxCredits) problems.push(`예상 크레딧 초과: ${credits} > 허용 ${expect.maxCredits}`)
      if (expect.prompt != null) {
        const want = norm(String(expect.prompt).replace(/\s*\n+\s*/g, ' ')), got = norm(await this.promptText())
        if (got !== want) problems.push('프롬프트가 스튜디오 원문과 다름')
      }
      return { ok: problems.length === 0, problems, pill, model, credits }
    },

    // 전송 버튼 클릭(Enter 사용 안 함). verifyGate 통과 후에만 호출할 것.
    async submit() { await this.generate({ enterFallback: false }) },

    // ── 생성 결과 감지·저장 ─────────────────────────────────────────
    // 실측(2026-09-20): 목록의 생성 결과는 <video>가 아니라 alt="생성된 동영상 썸네일" 이미지 타일이고, 실패하면 타일에
    // "죄송합니다. 동영상을 생성할 수 없습니다. 이 생성에 대한 요금이 청구되지 않았습니다." 문구가 뜬다(사유는 표시되지 않음).
    // 타일 목록은 <flow-video-tile> 요소를 화면(DOM) 순서대로 본다 — 최신이 맨 앞. 썸네일 <img> 는 재생·호버 시 <video> 로
    // 바뀌고 목록은 가상 스크롤이라, alt="생성된 동영상 썸네일" img 목록으로 보면 예전 타일이 새것처럼 보였다(2026-09-25 한 칸 밀림).
    // 키 = 그 타일의 img 또는 video 주소. 호버로 바뀌지 않게 스냅샷 전에 마우스를 구석으로 치운다.
    async mediaSnapshot() {
      try { await page.mouse.move(2, 2) } catch { /* noop */ }
      return page.evaluate(() => {
        const tiles = [...document.querySelectorAll('flow-video-tile')]
        // 2026-10-08 발견: 타일 자체에 "실패 / 비정상적인 활동 감지됨" 배지가 뜨는 경우가 있는데,
        // 이건 이전 waitForResult 로직이 "새 타일이 생김 + 진행률 사라짐"만 보고 성공으로 오판했던
        // 사고(성준님 실측 — Flow 화면엔 실패 타일 2개가 떠 있는데 스크립트는 "생성 완료"라고 보고함).
        // 타일 단위로 실패 여부를 같이 읽어서, 새로 생긴 타일이 실패 타일이면 성공 취급하지 않는다.
        const thumbs = tiles.map(t => {
          const i = t.querySelector('img'), v = t.querySelector('video')
          const src = (i && (i.currentSrc || i.src)) || (v && (v.currentSrc || v.src)) || ''
          const failed = /실패/.test(t.textContent || '')
          return { src, failed }
        }).filter(x => x.src)
        return {
          thumbs: thumbs.map(x => x.src),
          failedThumbs: thumbs.filter(x => x.failed).map(x => x.src),
          fails: (document.body.innerText.match(/이 생성에 대한 요금이 청구되지 않았습니다/g) || []).length,
          // "활동이 감지되었습니다"(배너)와 "활동 감지됨"(타일 배지) 두 표현 다 잡도록 완화(2026-10-08,
          // 좁은 정규식이 타일 배지를 못 잡아 실패를 성공으로 오보고한 사고 이후 수정).
          abuse: /비정상적인\s*활동.{0,6}감지/.test(document.body.innerText),
          progress: (document.body.innerText.match(/[0-9]+\s*%/g) || []).slice(0, 3),
        }
      })
    },
    // before: 전송 전 mediaSnapshot(). 결과: { status: 'done', thumbSrc } | { status: 'failed', reason } | { status: 'timeout' }
    async waitForResult(before, { timeoutMs = 6 * 60 * 1000, intervalMs = 4000, onTick, shouldStop } = {}) {
      const seen = new Set(before.thumbs)
      const t0 = Date.now()
      while (Date.now() - t0 < timeoutMs) {
        const snap = await this.mediaSnapshot()
        const fresh = snap.thumbs.filter(s => !seen.has(s))
        if (onTick) onTick({ sec: Math.round((Date.now() - t0) / 1000), thumbs: snap.thumbs.length, newThumbs: fresh.length, fails: snap.fails, progress: snap.progress })
        if (shouldStop && shouldStop()) return { status: 'cancelled' }
        if (snap.abuse && !before.abuse) return { status: 'failed', abuse: true, reason: 'Flow가 "비정상적인 활동이 감지되었습니다"라고 표시했습니다 — 자동 제출을 중단합니다(요금 미청구)' }
        if (snap.fails > before.fails) return { status: 'failed', reason: '동영상을 생성할 수 없습니다(Flow가 사유를 표시하지 않음, 요금 미청구)' }
        // 새 결과는 목록 맨 앞(최신순)에 생긴다. "before 에 없던 타일"만 보면, 제출 시점에 덜 로드됐다가 늦게 나타난
        // 예전 타일을 새 결과로 오인한다 — 2026-09-25 IG_R05 컷3 이 컷1 영상을, 컷5 가 컷3 영상을 받아 한 칸씩 밀린 사고.
        // → 맨 앞 타일이 새것이고, 진행률(%) 표시가 사라졌을 때만 완료로 본다.
        const head = snap.thumbs[0]
        // 2026-10-08: 새로 생긴 맨 앞 타일이 실패 배지("실패")를 달고 있으면 완료가 아니라 실패다 —
        // 전엔 "새 타일 생김 + 진행률 없음"만 보고 성공으로 오판해서, 실제로는 실패한 타일을 "생성
        // 완료"로 잘못 보고한 사고가 있었음(성준님 실측 발견, 2026-10-08).
        const headFailed = head && (snap.failedThumbs || []).includes(head)
        if (headFailed) return { status: 'failed', reason: '결과 타일이 실패 상태입니다(Flow 화면의 "실패" 배지, 요금 미청구 여부는 화면에서 직접 확인 필요)' }
        if (head && !seen.has(head) && !(snap.progress || []).length) return { status: 'done', thumbSrc: head, tileIndex: 0 }
        await sleep(intervalMs)
      }
      return { status: 'timeout' }
    },
    // 새 결과 타일을 열고 뷰어의 다운로드 버튼으로 "720p 원본 크기"를 받아 outPath에 저장한다(2026-09-20 실측).
    // 뷰어의 영상은 iframe 안에 있어 <video> 주소를 직접 읽을 수 없다. 다운로드 메뉴: 270p GIF / 720p 원본 크기 /
    // 1080p·4K 업스케일링(업그레이드 필요) — 항상 무료인 "720p 원본 크기"만 고른다. 임시 폴더로 받도록 다운로드 위치를
    // 잠깐 바꿨다가 반드시 원복한다. 반환: 저장 바이트 수
    async saveResult(thumbSrc, outPath, { timeoutMs = 90000 } = {}) {
      const browser = page.browser()
      const cdp = await browser.target().createCDPSession()
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowdl-'))
      let behaviorSet = false
      try {
        // thumbSrc 가 숫자면 N번째 <flow-video-tile>(0=최신), 문자열이면 img/video 주소가 같은 타일
        const pos = await page.evaluate((key) => {
          const tiles = [...document.querySelectorAll('flow-video-tile')]
          const t = typeof key === 'number' ? tiles[key] : tiles.find(t => [...t.querySelectorAll('img, video')].some(m => (m.currentSrc || m.src) === key))
          if (!t) return null
          t.scrollIntoView({ block: 'center' })
          const r = t.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }, thumbSrc)
        if (!pos) throw new Error('결과 타일을 찾지 못했습니다')
        await page.mouse.click(pos.x, pos.y)
        let inViewer = false
        for (let i = 0; i < 15 && !inViewer; i++) { await sleep(1000); inViewer = await page.evaluate(() => /현재 시간|Current time/i.test(document.body.innerText)) }
        if (!inViewer) throw new Error('결과 뷰어가 열리지 않았습니다')

        await cdp.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: tmpDir })
        behaviorSet = true
        const dl = await rectOf('download', 'exact', 'button')
        if (!dl) throw new Error('다운로드 버튼을 찾지 못했습니다')
        await page.mouse.click(dl.x, dl.y); await sleep(1500)
        // 메뉴가 1.5초 안에 안 뜨는 경우가 있어(2026-09-25 IG_R05 컷1, 생성은 끝났는데 다운로드만 실패) 최대 8초 기다린다. 영어 화면 문구도 인식.
        let item = null
        for (let i = 0; i < 16 && !item; i++) {
          item = await rectOf('720p 원본 크기', 'includes', '[role="menuitem"], .mat-mdc-menu-item, flow-menu-item button, button')
            || await rectOf('720p Original size', 'includes', '[role="menuitem"], .mat-mdc-menu-item, flow-menu-item button, button')
            // 320p 등으로 생성된 결과는 그 해상도의 "원본 크기"만 무료 — 해상도 무관하게 원본 크기 항목을 받는다
            || await rectOf('원본 크기', 'includes', 'flow-menu-item button, [role="menuitem"], .mat-mdc-menu-item')
            || await rectOf('Original size', 'includes', 'flow-menu-item button, [role="menuitem"], .mat-mdc-menu-item')
          if (!item) await sleep(500)
        }
        if (!item) throw new Error('"720p 원본 크기" 메뉴를 찾지 못했습니다(메뉴 구조가 바뀜)')
        await page.mouse.click(item.x, item.y)

        // 다운로드 완료 대기(.crdownload가 사라지고 mp4가 생김)
        const t0 = Date.now()
        let got = null
        while (Date.now() - t0 < timeoutMs && !got) {
          await sleep(1000)
          const files = fs.readdirSync(tmpDir)
          if (files.some(f => /\.crdownload$|\.tmp$/i.test(f))) continue
          got = files.find(f => /\.mp4$/i.test(f)) || null
        }
        if (!got) throw new Error('다운로드 파일이 생기지 않았습니다')
        fs.mkdirSync(path.dirname(outPath), { recursive: true })
        fs.copyFileSync(path.join(tmpDir, got), outPath)
        return fs.statSync(outPath).size
      } finally {
        if (behaviorSet) { try { await cdp.send('Browser.setDownloadBehavior', { behavior: 'default' }) } catch { /* noop */ } }
        try { await cdp.detach() } catch { /* noop */ }
        try { fs.rmSync(tmpDir, { recursive: true, force: true }) } catch { /* noop */ }
        // 메뉴가 열려 있으면 닫고 목록 화면으로 복귀
        try { await page.keyboard.press('Escape'); await sleep(500) } catch { /* noop */ }
        const back = await rectOf('arrow_back', 'exact', 'button')
        if (back) { await page.mouse.click(back.x, back.y); await sleep(1500) }
      }
    },
    // 받은 영상의 첫 프레임이 시작 프레임(G2 이미지/이전 클립 마지막 프레임)과 같은지 SSIM 으로 확인하며 맞는 타일을 찾는다.
    // 실측(IG_R05): 같은 컷 0.61~0.86, 다른 컷(같은 방·같은 인물 포함) 0.29 이하 → 기준 0.45. 맨 앞부터 maxTiles 개까지 시도.
    async saveVerified(outPath, refImage, { maxTiles = 6, threshold = 0.45, onTry } = {}) {
      const tmp = outPath.replace(/.mp4$/i, '.verify.mp4')
      let best = null
      for (let i = 0; i < maxTiles; i++) {
        try { await this.saveResult(i, tmp) } catch (e) { if (onTry) onTry({ index: i, error: e.message }); break }
        const score = firstFrameSsim(tmp, refImage)
        if (onTry) onTry({ index: i, ssim: score })
        if (score != null && score >= threshold) { fs.renameSync(tmp, outPath); return { index: i, ssim: score, bytes: fs.statSync(outPath).size } }
        if (score != null && (!best || score > best.ssim)) best = { index: i, ssim: score }
      }
      try { fs.unlinkSync(tmp) } catch { /* noop */ }
      throw new Error(`시작 프레임과 맞는 결과 타일을 찾지 못했습니다(최고 SSIM ${best ? best.ssim.toFixed(2) + ' @' + best.index : '없음'}) — Flow 화면을 확인하세요(생성은 완료됨)`)
    },
    // 브라우저(로그인 쿠키 포함) 안에서 영상 주소를 fetch해 파일로 저장한다. 반환: 저장한 바이트 수
    async saveVideo(src, outPath) {
      const b64 = await page.evaluate(async (src) => {
        const r = await fetch(src, { credentials: 'include' })
        if (!r.ok) throw new Error('영상 다운로드 HTTP ' + r.status)
        const buf = new Uint8Array(await r.arrayBuffer())
        let s = ''
        for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
        return btoa(s)
      }, src)
      const data = Buffer.from(b64, 'base64')
      fs.mkdirSync(path.dirname(outPath), { recursive: true })
      fs.writeFileSync(outPath, data)
      return data.length
    },
  }
  return kit
}
