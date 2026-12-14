// 일회성 스타일 테스트(12/14) — 에피소드/컷에 묶이지 않은 독립 Flow NB2 이미지 생성.
// 결과는 Downloads 폴더에 저장. 실행 후 삭제할 임시 스크립트.
import fs from 'fs'
import os from 'os'
import path from 'path'
import { attachFlow, flowKit, sleep, ensureProject, connectChrome, newFlowTab, FLOW_DASHBOARD_URL } from './lib/flowDriver.js'

const PROMPT = `A massive fragment of glacial ice, several hundred meters across, cradled and bound by a complex network of industrial steel cables and mechanical harness struts, being towed through deep space by a small weathered cargo tug ship at the lower edge of frame — the tug's small scale makes the ice mass read as colossal. Architectural concept art, physically-based 3D render, Unreal Engine 5 / Octane render quality, hyperrealistic visualization. Cinematic teal-and-orange color grading with volumetric rim light tracing the ice's jagged ridges. In the foreground, a soft out-of-focus silhouette (a control-room window frame or antenna strut) partially occludes the lower corner, adding a depth layer; thin light beams cut diagonally across the frame from the tug's engine glow. A distant gas-giant planet with faint ring fragments looms in the lower background for additional scale layering. Vertical 9:16 composition, the ice mass filling the frame diagonally corner-to-corner. No painterly brushwork, no flat cel-shaded anime look, no text overlays, no logos.`

const OUT = path.join('C:/Users/user/Downloads', `flow_style_test_megastructure_harness_${Date.now()}.jpg`)

async function main() {
  console.log('Flow 탭에 연결 시도…')
  const projectUrlFile = path.join(os.tmpdir(), 'flow-adhoc-style-test-project.txt')
  let projectId
  {
    const browser = await connectChrome({ port: 9222 })
    const page = await newFlowTab(browser)
    await page.goto(`${FLOW_DASHBOARD_URL}?hl=en`, { waitUntil: 'networkidle2', timeout: 60000 })
    await sleep(1500)
    const { projectId: pid, created } = await ensureProject({ port: 9222, projectUrlFile, title: 'style-test-megastructure', lang: 'en', page })
    projectId = pid
    console.log(`Flow 프로젝트 ${created ? '새로 생성' : '재사용'}: ${projectId}`)
    try { browser.disconnect() } catch {}
  }
  const { page, release, emulated } = await attachFlow({ port: 9222, projectId, lang: 'en' })
  const kit = flowKit(page)
  try {
    if (emulated) console.log('창 크기 임시 보정')
    await kit.backToList()
    await kit.setImageMode()
    console.log('이미지 모드 전환 완료')
    await kit.setImageModel('Nano Banana 2')
    await kit.setImageRatio('9:16')
    await kit.setImageCount(1)
    await kit.closeImagePopup()
    await kit.resetPromptBar()
    await kit.fillPrompt(PROMPT)
    console.log(`프롬프트 입력 완료 (${PROMPT.length}자)`)
    const gate = await kit.verifyImageGate({ model: 'Nano Banana 2', ratio: '9:16', count: 1, refs: 0, prompt: PROMPT })
    console.log('검증 관문:', gate.ok, gate.pill, gate.problems)
    if (!gate.ok) throw new Error('검증 실패 — 전송하지 않음: ' + gate.problems.join(' / '))
    const before = await kit.imageSnapshot()
    await kit.submit()
    console.log('전송 완료 — 생성 대기 중')
    await sleep(3000)
    const res = await kit.waitForImages(before, 1, { onTick: (s) => { if (s.sec % 15 === 0) console.log(`생성 중… ${s.sec}초`) } })
    if (res.status !== 'done') throw new Error('생성 실패/타임아웃: ' + JSON.stringify(res))
    const bytes = await kit.saveImage(res.srcs[0], OUT)
    console.log('저장 완료:', OUT, bytes, 'bytes')
  } finally {
    await kit.clearPromptBar().catch(() => {})
    await kit.closeImagePopup().catch(() => {})
    await release()
  }
}

main().catch(e => { console.error('ERROR:', e.message); process.exit(1) })
