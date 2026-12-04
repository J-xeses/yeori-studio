import { contentRatio } from './videoPolicy'

// ── 최종 조립 방식 ────────────────────────────────────────────────
// 'assemble' — assemble_making_film(ffmpeg concat)로 컷을 이어붙여 바로 완성.
//              인스타 릴스·틱톡처럼 빠른 전개가 핵심이고 정밀 연출이 소모적인 콘텐츠.
// 'cutter'   — 서여리 에피소드 시리즈처럼 서사 비중이 큰 콘텐츠(값 이름은 하위호환으로 유지).
//              2026-11-16(성준님 결정) 이전엔 cutter_input.json → CapCut 데스크톱에서
//              수동 마무리(켄번스·트랜지션·색보정)했으나, 오류·실패 반복 + 메이킹/체크업 탭이
//              사실상 그 역할을 대신하게 돼 CapCut 연동을 폐지 — 이제 'assemble'과 마찬가지로
//              EditMetaTab이 바로 최종 영상 조립(reelFinalize)까지 끝낸다. 정밀한 추가 편집이
//              필요하면 체크업 탭(타임라인 편집기)에서. send-to-cutter/run-cutter.js/CapCut
//              연동 코드 자체는 남아있지만 이 흐름에서 더 이상 호출되지 않는다.
//
// 에피소드에 finishMode가 명시돼 있으면 그 값, 없으면 contentType으로 유추:
//   LF(YouTube 롱폼) → 'cutter'  (서사 시리즈 홈)
//   그 외             → 'assemble'

export const FINISH_MODES = [
  { value: 'assemble', label: '빠른 조립 (ffmpeg)' },
  { value: 'cutter',   label: '최종 영상 조립 (서사형, CapCut 폐지)' },
]

export function resolveFinishMode(episode = {}) {
  if (episode.finishMode === 'assemble' || episode.finishMode === 'cutter') {
    return episode.finishMode
  }
  return (episode.contentType || '').toUpperCase() === 'LF' ? 'cutter' : 'assemble'
}

// 2026-12-04(2차 템플릿 작업 Phase 3 — "템플릿을 에피소드에 배포"): 이 에피소드엔 4개
// pipeline-templates/{assemble,cutter}-{16x9,9x16}.json 중 어떤 게 맞는지, finishMode(위)×
// contentRatio(videoPolicy.js, 이미 16:9/9:16 둘 중 하나만 반환)를 그대로 합쳐 자동으로 정한다 —
// episode.finishMode/aspectRatio 명시 오버라이드가 있으면 그 값이 그대로 반영됨. 새 필드 없음.
export function resolveTemplateId(episode = {}) {
  const ratio = contentRatio(episode) === '16:9' ? '16x9' : '9x16'
  return `${resolveFinishMode(episode)}-${ratio}`
}

export const TEMPLATE_LABELS = {
  'assemble-16x9': '빠른조립형 · 16:9',
  'assemble-9x16': '빠른조립형 · 9:16',
  'cutter-16x9': '본조립형 · 16:9',
  'cutter-9x16': '본조립형 · 9:16',
}
