// 파이프라인 워크벤치(모니터 탭 캔버스) 노드 배치 저장 — 2026-11-11.
//
// 성준님 요구: "노드가 계속 붙을 것이므로 배치 조정(드래그)과 배선 조절이 수반돼야 한다". 드래그로 옮긴 좌표를
// downloads/state/pipeline-layout.json 에 { positions: { nodeId: { x, y } } } 로 저장해 새로고침·다른 세션에서도 유지한다.
// 에피소드와 무관한 "화면 배치"라 studio-state.json(브라우저 자동저장이 통째로 덮어쓰는 파일)과 분리한 별도 파일.
// 저장 안 된 노드(나중에 추가된 노드 포함)는 프론트(src/lib/pipelineNodes.js autoLayout)가 자동 배치한다.

import fs from 'node:fs'
import path from 'node:path'
import * as mp from './mediaPaths.js'

export const PIPELINE_LAYOUT_PATH = mp.statePath('pipeline-layout.json')
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const MAX_NODES = 500
const MAX_COORD = 1e6
const MAX_PORTS_PER_SIDE = 64

// 2026-11-29(성준님 요청 — "포트 순서를 직접 드래그로 조정하고 싶다"): positions와 같은 파일에
// 같은 패턴(검증 → sanitize → 저장)으로 포트 순서 커스터마이징을 추가한다. 형태:
// { [nodeId]: { inputs: [portName,...], outputs: [portName,...] } } — 어느 한쪽만 바꿨어도
// 되게 각각 선택(없으면 그 방향은 기본 순서 그대로, pipelineNodes.js 의 def 순서를 그대로 씀).
function sanitizePortNameList(list, label) {
  if (list === undefined) return undefined
  if (!Array.isArray(list)) throw Object.assign(new Error(`${label} 은 배열이어야 합니다`), { statusCode: 400 })
  if (list.length > MAX_PORTS_PER_SIDE) throw Object.assign(new Error(`${label} 포트가 너무 많습니다(최대 ${MAX_PORTS_PER_SIDE})`), { statusCode: 400 })
  const out = []
  for (const name of list) {
    if (!ID_RE.test(String(name))) throw Object.assign(new Error(`잘못된 포트 이름: ${String(name).slice(0, 64)}`), { statusCode: 400 })
    out.push(String(name))
  }
  return out
}
export function sanitizePortOrder(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Object.assign(new Error('portOrder 는 { nodeId: { inputs?, outputs? } } 객체여야 합니다'), { statusCode: 400 })
  const ids = Object.keys(input)
  if (ids.length > MAX_NODES) throw Object.assign(new Error(`노드가 너무 많습니다(최대 ${MAX_NODES})`), { statusCode: 400 })
  const out = {}
  for (const id of ids) {
    if (!ID_RE.test(id)) throw Object.assign(new Error(`잘못된 노드 id: ${String(id).slice(0, 64)}`), { statusCode: 400 })
    const entry = input[id]
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw Object.assign(new Error(`잘못된 portOrder 항목: ${id}`), { statusCode: 400 })
    const inputs = sanitizePortNameList(entry.inputs, `${id}.inputs`)
    const outputs = sanitizePortNameList(entry.outputs, `${id}.outputs`)
    // 둘 다 비어있으면(= 기본값으로 되돌리기) 아예 키 자체를 안 둬서 파일이 계속 가벼운 상태를 유지한다.
    if (inputs === undefined && outputs === undefined) continue
    out[id] = { ...(inputs !== undefined ? { inputs } : {}), ...(outputs !== undefined ? { outputs } : {}) }
  }
  return out
}

// 요청 본문 검증 — 통과한 좌표만 정수로 반올림해 돌려준다. 형식이 틀리면 throw(400).
export function sanitizePositions(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Object.assign(new Error('positions 는 { nodeId: { x, y } } 객체여야 합니다'), { statusCode: 400 })
  const ids = Object.keys(input)
  if (ids.length > MAX_NODES) throw Object.assign(new Error(`노드가 너무 많습니다(최대 ${MAX_NODES})`), { statusCode: 400 })
  const out = {}
  for (const id of ids) {
    const p = input[id]
    const x = Number(p?.x), y = Number(p?.y)
    if (!ID_RE.test(id) || !p || typeof p !== 'object' || !Number.isFinite(x) || !Number.isFinite(y) || Math.abs(x) > MAX_COORD || Math.abs(y) > MAX_COORD) {
      throw Object.assign(new Error(`잘못된 노드 좌표: ${String(id).slice(0, 64)}`), { statusCode: 400 })
    }
    out[id] = { x: Math.round(x), y: Math.round(y) }
  }
  return out
}

// 2026-12-03(성준님 — "콘텐츠 유형별 템플릿" 2차 작업): disabledNodes — 템플릿에서 "이 노드는
// 이 유형엔 안 쓰인다"를 표시하는 용도(예: 본조립형 템플릿의 makingAssemble). positions·portOrder와
// 같은 패턴(검증 → sanitize → 저장)으로 세 번째 필드로 추가. 전역 pipeline-layout.json 도 같은
// 로더를 쓰지만 거기선 그냥 항상 빈 배열([])로 남는다(그 파일엔 이 개념이 없음 — 보내는 쪽이 없음).
function sanitizeNodeIdList(list) {
  if (list === undefined) return undefined
  if (!Array.isArray(list)) throw Object.assign(new Error('disabledNodes 는 배열이어야 합니다'), { statusCode: 400 })
  if (list.length > MAX_NODES) throw Object.assign(new Error(`노드가 너무 많습니다(최대 ${MAX_NODES})`), { statusCode: 400 })
  const out = []
  for (const id of list) {
    if (!ID_RE.test(String(id))) throw Object.assign(new Error(`잘못된 노드 id: ${String(id).slice(0, 64)}`), { statusCode: 400 })
    out.push(String(id))
  }
  return out
}

export function loadPipelineLayout(file = PIPELINE_LAYOUT_PATH) {
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf-8'))
    return {
      positions: j && typeof j.positions === 'object' && j.positions ? j.positions : {},
      portOrder: j && typeof j.portOrder === 'object' && j.portOrder && !Array.isArray(j.portOrder) ? j.portOrder : {},
      disabledNodes: Array.isArray(j?.disabledNodes) ? j.disabledNodes.filter(x => typeof x === 'string') : [],
      savedAt: j?.savedAt || null,
    }
  } catch { return { positions: {}, portOrder: {}, disabledNodes: [], savedAt: null } }   // 한 번도 저장 안 됨(또는 파일 손상) → 프론트가 자동 배치/기본 순서
}

// positions는 통째 교체(프론트가 항상 화면의 전체 노드 좌표를 보낸다 — 기존 그대로).
// portOrderPatch는 노드 단위 병합: 보낸 노드 id만 덮어쓰고 나머지 노드의 저장된 순서는 그대로 둔다
// (포트 하나 드래그할 때마다 전체 캔버스 좌표를 다시 보낼 필요 없게). 값이 { inputs:[], outputs:[] }도
// 아니고 아예 빈 객체({})면(= sanitizePortOrder가 걸러낸 "기본값으로 되돌리기") 그 노드 키를 지운다.
// 임시 파일에 쓰고 rename — 쓰다 죽어도 반쪽 파일이 남지 않게.
export function savePipelineLayout(positions, portOrderPatch, file = PIPELINE_LAYOUT_PATH, disabledNodes) {
  const prev = loadPipelineLayout(file)
  const nextPositions = positions !== undefined ? sanitizePositions(positions) : prev.positions
  let nextPortOrder = prev.portOrder
  if (portOrderPatch !== undefined) {
    const patch = sanitizePortOrder(portOrderPatch)
    nextPortOrder = { ...prev.portOrder }
    for (const id of Object.keys(portOrderPatch)) {
      if (patch[id]) nextPortOrder[id] = patch[id]
      else delete nextPortOrder[id]   // 그 노드는 inputs·outputs 둘 다 없는 패치 = 기본값으로 되돌리기
    }
  }
  const nextDisabled = disabledNodes !== undefined ? sanitizeNodeIdList(disabledNodes) : prev.disabledNodes
  const out = { positions: nextPositions, portOrder: nextPortOrder, disabledNodes: nextDisabled, savedAt: new Date().toISOString() }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(out, null, 2), 'utf-8')
  fs.renameSync(tmp, file)
  return out
}

// 2026-12-03 신설 — 콘텐츠 유형별 템플릿(2차 작업). 축 2개만: 빠른조립형/본조립형(finishMode,
// 기존 src/lib/finishMode.js 값 재사용) × 16:9/9:16(ratio) = 4개 고정 조합(롱폼·숏폼·릴스·포스트가
// "처음부터 끝까지 정상 진행됐을 때"를 반영). "스크립트 불필요형" 등은 템플릿 축이 아니라 에피소드별
// 진행 조건이라 여기 포함 안 함(성준님 확정, 2026-12-02). id 는 파일명·URL에 그대로 쓰이므로
// ID_RE 통과하는 영문 조합만 — 라벨은 화면 표시용.
export const PIPELINE_TEMPLATES = [
  { id: 'assemble-16x9', label: '빠른조립형 · 16:9', finishMode: 'assemble', ratio: '16:9' },
  { id: 'assemble-9x16', label: '빠른조립형 · 9:16', finishMode: 'assemble', ratio: '9:16' },
  { id: 'cutter-16x9',   label: '본조립형 · 16:9',   finishMode: 'cutter',   ratio: '16:9' },
  { id: 'cutter-9x16',   label: '본조립형 · 9:16',   finishMode: 'cutter',   ratio: '9:16' },
]
const PIPELINE_TEMPLATE_DIR = mp.statePath('pipeline-templates')
function pipelineTemplateFile(id) {
  const def = PIPELINE_TEMPLATES.find(t => t.id === id)
  if (!def) throw Object.assign(new Error(`알 수 없는 템플릿 id: ${String(id).slice(0, 64)}`), { statusCode: 404 })
  return path.join(PIPELINE_TEMPLATE_DIR, `${id}.json`)
}

// GET /api/pipeline-templates·/api/pipeline-templates/:id·PUT /api/pipeline-templates/:id 등록.
// loadPipelineLayout/savePipelineLayout 을 그대로 재사용(file 인자가 이미 범용이라 템플릿별
// 파일 경로만 바꿔 호출하면 된다 — 검증·sanitize·atomic write 전부 공용).
export function mountPipelineTemplates(app) {
  app.get('/api/pipeline-templates', (_req, res) => {
    res.json({ ok: true, templates: PIPELINE_TEMPLATES.map(t => ({ ...t, savedAt: loadPipelineLayout(pipelineTemplateFile(t.id)).savedAt })) })
  })
  app.get('/api/pipeline-templates/:id', (req, res) => {
    try { res.json({ ok: true, ...loadPipelineLayout(pipelineTemplateFile(req.params.id)) }) }
    catch (e) { res.status(e.statusCode || 500).json({ ok: false, error: e.message }) }
  })
  app.put('/api/pipeline-templates/:id', (req, res) => {
    const { positions, portOrder, disabledNodes } = req.body || {}
    if (positions === undefined && portOrder === undefined && disabledNodes === undefined) {
      return res.status(400).json({ ok: false, error: 'positions·portOrder·disabledNodes 중 하나는 필요합니다' })
    }
    try { res.json({ ok: true, ...savePipelineLayout(positions, portOrder, pipelineTemplateFile(req.params.id), disabledNodes) }) }
    catch (e) { res.status(e.statusCode || 500).json({ ok: false, error: e.message }) }
  })
}

// GET/PUT /api/pipeline-layout 등록. file 인자는 테스트용(임시 파일로 같은 라우트 코드를 검증).
// PUT 본문은 { positions? , portOrder? } — 최소 하나는 있어야 한다(둘 다 없으면 저장할 게 없음).
export function mountPipelineLayout(app, { file = PIPELINE_LAYOUT_PATH } = {}) {
  app.get('/api/pipeline-layout', (_req, res) => res.json({ ok: true, ...loadPipelineLayout(file) }))
  app.put('/api/pipeline-layout', (req, res) => {
    const { positions, portOrder } = req.body || {}
    if (positions === undefined && portOrder === undefined) return res.status(400).json({ ok: false, error: 'positions 또는 portOrder 중 하나는 필요합니다' })
    try { res.json({ ok: true, ...savePipelineLayout(positions, portOrder, file) }) }
    catch (e) { res.status(e.statusCode || 500).json({ ok: false, error: e.message }) }
  })
}
