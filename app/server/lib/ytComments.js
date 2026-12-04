// 유튜브 댓글 API 연동(2026-12-04) — 인스타 '여리의 초안함'(yeoriActive.js)과 같은 목적.
// 유튜브는 쓰기(답글 게시)에는 OAuth(채널 소유자 인증)가 필요하지만, 공개 영상의 댓글 읽기는
// API 키만으로 충분하다(commentThreads.list). 메타 앱 심사처럼 무거운 절차 없이 "자동 감지 +
// 답장 초안"까지만 우선 구축 — 실제 게시는 ytViewerQueue.js의 기존 흐름대로 복사해서 직접.
// (나중에 자동 게시까지 원하면 OAuth 확장이 별도로 필요함 — Google 쪽도 심사/토큰 만료 이슈가 있음)
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import * as mp from './mediaPaths.js'
import { loadOps, saveOps } from './youtubeOps.js'

const SECRETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'studio-secrets.json')
const readJson = (p, d) => { try { return JSON.parse(fs.readFileSync(p, 'utf-8')) } catch { return d } }
const persona = () => { try { return JSON.parse(fs.readFileSync(mp.charactersJsonPath(), 'utf-8')).yeori?.persona || {} } catch { return {} } }
const mood = () => { try { return JSON.parse(fs.readFileSync(mp.statePath('yeori-mood.json'), 'utf-8')).current || {} } catch { return {} } }
const isEnglish = (t) => { const s = String(t || ''); const lat = (s.match(/[A-Za-z]/g) || []).length, ko = (s.match(/[가-힣]/g) || []).length; return lat > 3 && lat > ko * 2 }
const RISKY = /(씨발|병신|꺼져|죽어|fuck|shit|bitch|http[s]?:\/\/|카톡|오픈채팅|DM\s*주세요|번호\s*알려|share\s+(me\s+)?(this|your)\s+post|promot(e|ion)|collab|send\s+(us\s+)?(a\s+)?dm|dm\s+(us|me)|check\s+(my|our)\s+(bio|page)|brand\s+ambassador)/i
const LLM_DAILY_CAP = 10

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

const apiKey = () => readJson(SECRETS, {}).apiKeys?.youtube?.apiKey
const videoIdFromLink = (link) => (String(link || '').match(/(?:youtu\.be\/|v=|shorts\/)([\w-]{11})/) || [])[1]
const normHandle = (s) => String(s || '').replace(/^@/, '').trim().toLowerCase()

export async function pullYtComments() {
  const key = apiKey()
  if (!key) return { skipped: '유튜브 API 키 없음(⚙️ 계정·크리에이터 설정 탭 안내 참고)' }
  const ops = loadOps()
  const myHandle = normHandle(ops.settings?.handle)   // 채널 본인 댓글(고정댓글 등)은 "시청자" 댓글이 아니므로 답장 대상에서 제외
  const videos = (ops.posts || [])
    .filter((p) => p.status === '게시' && p.link)
    .map((p) => ({ post: p, id: videoIdFromLink(p.link) }))
    .filter((x) => x.id)
  const known = new Set((ops.viewerQueue || []).map((x) => x.commentId).filter(Boolean))
  let seen = 0, drafts = 0, apiError = null
  const out = []
  for (const { post, id } of videos) {
    let data
    try {
      const r = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&videoId=${id}&maxResults=50&order=time&textFormat=plainText&key=${key}`)
      data = await r.json()
    } catch { continue }
    if (data.error) { apiError = data.error.message; continue }   // 댓글 사용 중지된 영상 등은 개별 오류 — 계속 진행
    for (const item of data.items || []) {
      const sn = item.snippet?.topLevelComment?.snippet
      const commentId = item.snippet?.topLevelComment?.id
      if (!sn || !commentId) continue
      seen++
      if (known.has(commentId)) continue
      const author = sn.authorDisplayName || '알 수 없음'
      const text = sn.textDisplay || sn.textOriginal || ''
      if (!text) continue
      if (myHandle && normHandle(author) === myHandle) continue   // 채널 본인(고정댓글 등) — 답장 대상 아님
      if (RISKY.test(text)) {
        out.push({ id: 'vq' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), status: '무대응', createdAt: new Date().toISOString(), author, comment: text, postCode: post.code, commentId, by: '안전선', source: 'api' })
        continue
      }
      const en = isEnglish(text)
      const tpl = en ? 'Thank you so much for watching! It really means a lot to me.' : '와… 봐 주셔서 고마워요. 근데 있잖아요, 이런 댓글 하나에 하루가 괜찮아져요.'
      const g = await llm(`${voiceBrief()}\n영상 제목(맥락): "${post.title || ''}"\n유튜브 댓글(@${author}): "${text}"\n${en ? 'Reply in natural English, 1-2 sentences.' : '서여리의 답장(존댓말, 1~2문장):'}`)
      out.push({ id: 'vq' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), status: '대기', createdAt: new Date().toISOString(), author, comment: text, postCode: post.code, commentId, text: g || tpl, by: g ? 'LLM(Haiku)' : '템플릿', source: 'api' })
      drafts++
    }
  }
  if (out.length) {
    const ops2 = loadOps()   // 네트워크 호출 동안 저장됐을 수 있으니 저장 직전 최신본 재로드(rev 충돌 방지)
    ops2.viewerQueue = [...(ops2.viewerQueue || []), ...out].slice(-150)
    saveOps({ ...ops2 })
  }
  return { comments: seen, drafts, videosChecked: videos.length, error: apiError }
}
