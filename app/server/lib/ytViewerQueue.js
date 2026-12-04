// 유튜브 시청자 대응(2026-12-04) — 인스타 '여리의 초안함'(yeoriActive.js)과 같은 목적이지만,
// 유튜브는 아직 댓글 API 연동이 없음(성과 현황 탭 "48시간/30일 조회수와 댓글은 API 연동 필요" 참고).
// 그래서 성준님이 유튜브 스튜디오/영상에서 직접 본 댓글을 붙여넣으면 서여리 말투로 답장 초안을
// 만들어주는 수동 입력 경로만 우선 제공한다. 실제 게시는 유튜브 쪽에서 직접(복사해서 붙여넣기).
import fs from 'node:fs'
import * as mp from './mediaPaths.js'
import { loadOps, saveOps } from './youtubeOps.js'

// LLM 하루 호출 상한 — 인스타와 같은 카운터 파일을 공유해 전체 사용량 한도를 같이 지킨다.
const LLM_DAILY_CAP = 10
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return d } }
const persona = () => { try { return JSON.parse(fs.readFileSync(mp.charactersJsonPath(), 'utf-8')).yeori?.persona || {} } catch { return {} } }
const mood = () => { try { return JSON.parse(fs.readFileSync(mp.statePath('yeori-mood.json'), 'utf-8')).current || {} } catch { return {} } }
const isEnglish = (t) => { const s = String(t || ''); const lat = (s.match(/[A-Za-z]/g) || []).length, ko = (s.match(/[가-힣]/g) || []).length; return lat > 3 && lat > ko * 2 }
const RISKY = /(씨발|병신|꺼져|죽어|fuck|shit|bitch|http[s]?:\/\/|카톡|오픈채팅|DM\s*주세요|번호\s*알려|share\s+(me\s+)?(this|your)\s+post|promot(e|ion)|collab|send\s+(us\s+)?(a\s+)?dm|dm\s+(us|me)|check\s+(my|our)\s+(bio|page)|brand\s+ambassador)/i

async function llm(prompt) {
  const key = process.env.ANTHROPIC_API_KEY || process.env.VITE_ANTHROPIC_API_KEY
  if (!key) return null
  const up = mp.statePath('yeori-llm-usage.json'); const today = new Date().toLocaleDateString('sv-SE')
  const u = readJson(up, {}); if (u.date !== today) { u.date = today; u.count = 0 }
  if (u.count >= LLM_DAILY_CAP) return null
  try {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 200, messages: [{ role: 'user', content: prompt }] }),
    })
    const j = await r.json(); const text = j.content?.[0]?.text?.trim()
    if (text) { u.count++; fs.writeFileSync(up, JSON.stringify(u)) }
    return text || null
  } catch { return null }
}
function voiceBrief() {
  const p = persona(), m = mood()
  return `너는 AI 크리에이터 "서여리"(20대 초반, 막 시작한 채널, AI임을 숨기지 않음)다. 시청자에게는 존댓말, 영어 댓글에는 영어로. ` +
    `말버릇은 한 번에 1개까지(${(p.speech?.habits || []).join(', ')}). 과한 친밀감·연애 암시·개인 연락 유도 금지. ` +
    `오늘의 기분: ${m.mood || '차분'}(${m.face || ''}), 주제: ${m.topic || ''}. 한두 문장, 이모지는 0~1개. 결과 문장만 출력.`
}

export async function addManualComment({ author, text, postCode }) {
  const comment = String(text || '').trim()
  if (!comment) { const e = new Error('댓글 내용을 입력하세요'); e.statusCode = 400; throw e }
  const uname = String(author || '').trim() || '알 수 없음'
  const ops = loadOps(); ops.viewerQueue = ops.viewerQueue || []
  if (RISKY.test(comment)) {
    const d = { id: 'vq' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), status: '무대응', createdAt: new Date().toISOString(), author: uname, comment, postCode: postCode || '', text: '', by: '안전선' }
    ops.viewerQueue.push(d); ops.viewerQueue = ops.viewerQueue.slice(-100)
    saveOps({ ...ops }); return d
  }
  const en = isEnglish(comment)
  const tpl = en ? 'Thank you so much for watching! It really means a lot to me.' : '와… 봐 주셔서 고마워요. 근데 있잖아요, 이런 댓글 하나에 하루가 괜찮아져요.'
  const g = await llm(`${voiceBrief()}\n참고: "여리 스튜디오(Yeori Studio)"는 실제 공간이 아니라 서여리가 AI로 콘텐츠를 만드는 채널 브랜드다. 모르는 사실은 지어내지 말 것.\n유튜브 댓글(@${uname}): "${comment}"\n${en ? 'Reply in natural English, 1-2 sentences.' : '서여리의 답장(존댓말, 1~2문장):'}`)
  const d = { id: 'vq' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), status: '대기', createdAt: new Date().toISOString(), author: uname, comment, postCode: postCode || '', text: g || tpl, by: g ? 'LLM(Haiku)' : '템플릿' }
  ops.viewerQueue.push(d); ops.viewerQueue = ops.viewerQueue.slice(-100)
  saveOps({ ...ops })
  return d
}

export async function decideManual(id, action, editedText) {
  const ops = loadOps(); const q = (ops.viewerQueue || []).find((x) => x.id === id)
  if (!q) { const e = new Error('항목 없음'); e.statusCode = 404; throw e }
  if (q.status !== '대기') { const e = new Error(`이미 처리됨(${q.status})`); e.statusCode = 409; throw e }
  q.text = editedText != null ? String(editedText) : q.text
  q.status = action === 'approve' ? '승인(직접 게시용)' : '반려'
  q.decidedAt = new Date().toISOString()
  saveOps({ ...ops })
  return q
}
