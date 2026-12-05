// ── 인스타 성과 자동 수집(Instagram API with Instagram Login, graph.instagram.com) — 2026-09-26 ──
// 토큰: app/studio-secrets.json → apiKeys.instagram = { token, userId? }  (장기 토큰 60일, 여기서 자동 갱신)
// 하는 일: 내 게시물 목록 → 운영실 게시물과 연결(링크 shortcode, 없으면 날짜) → 상태 '게시'·링크 채움 →
//          게시물 인사이트(도달·조회·좋아요·댓글·공유·저장·프로필방문·팔로우·평균시청) → post.metrics + 시점별 기록(metricsLog)
// LLM 호출 없음(토큰 0). 프록시가 기동 시 + 3시간마다(2026-11-02, 기존 6시간) 호출, 인스타 업로드 직후에도 즉시 호출됨(igPublish.js).
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadOps, saveOps } from './instaOps.js'

// 영상 길이(duration, 2026-12-05) — 11/1~2에 ffprobe로 한 번 수동 백필한 뒤 자동화가 안 돼서,
// 그 뒤 올라온 릴스는 전부 duration 공란 → "초반 이탈 체크"(완주율=평균시청/길이) 계산이 안 됐던 문제.
// Graph API의 media_url(원본 영상 CDN 링크)에 ffprobe를 바로 돌려 구함 — 스튜디오 밖(폰 앱)에서
// 올린 릴스도 로컬 파일 없이 동일하게 처리 가능.
const FFPROBE = (process.env.FFMPEG_PATH || 'ffmpeg').replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1')
function probeDurationFromUrl(url) {
  if (!url) return null
  try {
    const out = execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', url], { encoding: 'utf-8', windowsHide: true, timeout: 15000 })
    const sec = Number(out.trim())
    return Number.isFinite(sec) ? +sec.toFixed(1) : null
  } catch { return null }   // CDN 링크 만료 등 — 다음 동기화 주기에 재시도
}

const SECRETS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'studio-secrets.json')
const G = 'https://graph.instagram.com'
export const readSecrets = () => { try { return JSON.parse(fs.readFileSync(SECRETS, 'utf-8')) } catch { return {} } }
export const igConfigured = () => !!readSecrets().apiKeys?.instagram?.token

async function gget(url) {
  const r = await fetch(url); const j = await r.json().catch(() => ({}))
  if (!r.ok || j.error) throw new Error(j.error?.message || `HTTP ${r.status}`)
  return j
}

// 장기 토큰 갱신(발급 24시간 이후~만료 전). 7일에 한 번만 시도.
export async function maybeRefresh(sec) {
  const ig = sec.apiKeys.instagram
  if (ig.refreshedAt && Date.now() - Date.parse(ig.refreshedAt) < 7 * 864e5) return ig.token
  try {
    const j = await gget(`${G}/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(ig.token)}`)
    ig.token = j.access_token; ig.refreshedAt = new Date().toISOString(); ig.expiresIn = j.expires_in
    fs.writeFileSync(SECRETS, JSON.stringify(sec, null, 2))
  } catch { /* 발급 직후(24h 미만)면 실패 — 다음 주기에 재시도 */ }
  return ig.token
}

// 게시물 종류별로 지원 지표가 달라, 묶음 요청 실패 시 하나씩 받아 되는 것만 모은다.
async function mediaInsights(id, type, token) {
  const base = ['reach', 'views', 'likes', 'comments', 'shares', 'saved', 'total_interactions']
  const want = type === 'VIDEO' || type === 'REELS' ? [...base, 'ig_reels_avg_watch_time'] : [...base, 'profile_visits', 'follows']
  const toObj = (data) => Object.fromEntries((data || []).map(m => [m.name, m.values?.[0]?.value ?? m.total_value?.value]))
  try { return toObj((await gget(`${G}/${id}/insights?metric=${want.join(',')}&access_token=${token}`)).data) } catch {
    const out = {}
    for (const m of want) { try { Object.assign(out, toObj((await gget(`${G}/${id}/insights?metric=${m}&access_token=${token}`)).data)) } catch { /* 미지원 지표 */ } }
    return out
  }
}

// 에피소드 제목 → 코드 사전(유튜브 운영실 게시물 목록 = SF/LF/IG 코드와 제목이 다 들어 있음)
const titleKey = (s) => String(s || '').replace(/[^0-9A-Za-z가-힣]/g, '')
function codeByTitle(caption) {
  const head = titleKey(String(caption || '').split('\n')[0])
  if (!head) return null
  try {
    const yt = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'downloads', 'seoyeori', 'YU', '_account', 'ops.json'), 'utf-8'))
    const hit = (yt.posts || []).find(p => { const t = titleKey(p.title); return t.length >= 4 && head.startsWith(t) })
    return hit ? { code: hit.code, title: hit.title } : null
  } catch { return null }
}
function newPostFromMedia(m, day) {
  const reel = m.media_product_type === 'REELS' || m.media_type === 'VIDEO'
  const hit = codeByTitle(m.caption)
  const first = String(m.caption || '').split('\n')[0].trim().slice(0, 60)
  const kst = new Date(Date.parse(m.timestamp) + 9 * 36e5).toISOString()
  return {
    id: 'ig_' + m.id, date: kst.slice(0, 10) || day, time: kst.slice(11, 16), type: reel ? '일상 Reel' : '사진 Carousel',
    title: hit ? `${hit.code.replace(/^IG_/, '')} ${hit.title}` : (first || '인스타 게시물'), code: hit?.code || '',
    status: '게시', img: '', link: m.permalink, note: '자동 등록(인스타 동기화 — 스튜디오 밖에서 올린 게시물)', metrics: {},
  }
}

export async function syncInsights({ log = () => {} } = {}) {
  const sec = readSecrets()
  if (!sec.apiKeys?.instagram?.token) return { ok: false, skipped: '인스타 토큰 없음(studio-secrets.json apiKeys.instagram.token)' }
  const token = await maybeRefresh(sec)
  const me = await gget(`${G}/me?fields=user_id,username,followers_count,follows_count,media_count&access_token=${token}`)
  const media = (await gget(`${G}/me/media?fields=id,caption,media_type,media_product_type,permalink,timestamp,like_count,comments_count,media_url&limit=50&access_token=${token}`)).data || []
  // 지표를 먼저 다 받아 두고, 불러오기→반영→저장은 await 없이 한 번에 — 도중에 다른 저장(여리 초안함 등)과 rev 충돌 방지(9/27 I1 실패)
  const insById = {}
  for (const m of media) insById[m.id] = await mediaInsights(m.id, m.media_product_type === 'REELS' ? 'REELS' : m.media_type, token)
  const ops = loadOps()
  const now = new Date().toISOString()
  const short = (u) => (String(u || '').match(/\/(?:p|reels?)\/([^/?#]+)/) || [])[1]
  let linked = 0, updated = 0
  for (const m of media) {
    const code = short(m.permalink)
    const day = m.timestamp?.slice(0, 10)
    let post = ops.posts.find(p => short(p.link) === code)
    if (!post) post = ops.posts.find(p => !p.link && p.date === day && ['완성', '예약', '제작중'].includes(p.status))
    // 스튜디오 밖(인스타 앱 등)에서 올린 게시물도 운영실에 자동 등록(2026-11-11: SF_E01·SF_E02 릴스가 목록에 없어
    // 성과가 아예 안 잡히던 문제). 캡션 첫 줄을 에피소드 제목과 대조해 코드도 붙인다.
    if (!post) { post = newPostFromMedia(m, day); ops.posts.push(post); linked++ }
    if (!post.link) { post.link = m.permalink; linked++ }
    if (post.status !== '게시') post.status = '게시'
    const ins = insById[m.id]
    const isVideo = m.media_type === 'VIDEO' || m.media_product_type === 'REELS'
    const needDuration = isVideo && post.metrics?.duration == null
    const metrics = {
      reach: ins.reach ?? null, views: ins.views ?? null, likes: ins.likes ?? m.like_count ?? null, comments: ins.comments ?? m.comments_count ?? null,
      shares: ins.shares ?? null, saves: ins.saved ?? null, visits: ins.profile_visits ?? null, follows: ins.follows ?? null,
      avgWatch: ins.ig_reels_avg_watch_time != null ? +(ins.ig_reels_avg_watch_time / 1000).toFixed(1) : null,
      duration: needDuration ? probeDurationFromUrl(m.media_url) : null,   // CDN URL 만료 등으로 실패하면 null → 다음 주기 재시도
    }
    post.metrics = { ...(post.metrics || {}), ...Object.fromEntries(Object.entries(metrics).filter(([, v]) => v != null)) }
    const ageH = Math.round((Date.now() - Date.parse(m.timestamp)) / 36e5)
    ;(post.metricsLog ||= []).push({ at: now, ageH, ...metrics })
    post.metricsLog = post.metricsLog.slice(-40)
    updated++
  }
  ops.account = { ...(ops.account || {}), username: me.username, followers: me.followers_count, following: me.follows_count, mediaCount: me.media_count, syncedAt: now }
  ;(ops.followersLog ||= []).push({ at: now, followers: me.followers_count })
  ops.followersLog = ops.followersLog.slice(-200)
  saveOps({ ...ops })
  log(`인스타 성과 동기화: 팔로워 ${me.followers_count} · 게시물 ${media.length} · 연결 ${linked} · 지표 갱신 ${updated}`)
  return { ok: true, followers: me.followers_count, media: media.length, linked, updated }
}
