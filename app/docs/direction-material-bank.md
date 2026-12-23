# 연출 재료 창고 (Direction Material Bank)

**목적**: 예측 가능한 최적화(훅 강도·CTA 등 — 이쪽은 [[gate-approval-policy]]·에피소드 체크리스트에서 계속 관리)와는 별개로, 강한 인상을 남기기 위한 "연출 재료"를 미리 쌓아두는 창고. 기획 단계마다 여기서 골라 조합한다. 재료 하나하나가 "다음 에피소드 전체 기획"일 필요는 없음 — 훅 1개, 반전 장치 1개처럼 부품 단위로 채워나간다.

**시작**: 2026-10-11, 인스타 운영실 실측 데이터 리뷰 중 성준님 제안 — "예측할 수 있는 대응 외에 강한 인상을 줄 수 있는 연출 재료들을 최대한 준비해야겠다."

---

## ① AI만 할 수 있는 '불가능한 비주얼'
실사 크리에이터는 예산·물리적으로 못 하는 연출. 서여리의 진짜 무기.

- **멀티 서여리** — 한 프레임에 같은 인물 여러 명 (지아·지유 등 [[yeori_ruleset_v1.4]] 캐릭터 레지스트리 구조 확장으로 기술적 기반 있음)
- **중력 무시** — 공중부양, 역재생 낙하
- **시공간 순간전환** — 한 동작 안에서 배경이 완전히 바뀜 (현재 '체인지' 포맷의 배경 리빌 기법의 극단화)
- **타임슬립** — 한 영상 안에서 과거-현재-미래를 오가는 구성
- **수중/반수면 초근접 포트레이트** — 얼굴이 물에 반쯤 잠긴 채 수면 굴절·물방울·기포 속에서 눈빛만
  또렷. 2026-10-12, 성준님이 인스타 레퍼런스(`kirin.cookie` 나노바나나 프로필 이미지 예시)에서 발견.
  **용도 3갈래**:
  - **체인지 리빌**: 물속에서 떠오르며 의상/배경이 완성되는 트리거 — `changeEffects.js`의
    `TRIGGER_ACTIONS`에 "수면 위로 떠오름(emerge from water)" 한 종 추가하면 바로 조합 가능
    ([[project_change_combo_generator]] 구조 그대로 — Scene B만 바뀌는 게 아니라 트리거 자체가 교체).
  - **시그 컷**: 에피소드 오프닝/엔딩에 반복 등장시켜 "물속 눈빛" 구도·컬러를 고정하면
    [[project_channel_signature_differentiation]](③ 채널 고유 시그널)과 직결.
  - **감정 비트**: "숨 참고 버티는 중" 류 자기비하·고백성 캡션과 결합한 비하인드/감성 컷.
  - **기술 메모**: 동영상 모션 불필요 — G2 단일 이미지(나노바나나)로 끝나는 정지컷이라 기존 얼굴
    레퍼런스 파이프라인 그대로 사용 가능, 새 생성 경로 불필요. 단 물 굴절이 심하면 레퍼런스 매칭이
    흔들릴 수 있어 프롬프트에 "눈매·눈동자 색은 선명하게 유지, 나머지 윤곽은 수면 굴절로 흐려짐"
    식으로 핵심 특징만 명시적으로 보존하라고 지시할 것.
  - **초안 프롬프트 패턴**: `{character descriptor}, extreme close-up, half-submerged underwater
    portrait, face breaking the water surface, light caustics rippling across skin, scattered
    air bubbles, cool blue underwater lighting, keep eyes and eye color sharply in focus as the
    one clear anchor, rest of face softly distorted by water refraction, cinematic, shallow
    depth of field` — 기존 characterRefsAndDescriptors() 얼굴 레퍼런스 문구와 그대로 이어붙이면 됨.

### 2026-10-15 — 성준님 Instagram 저장 컬렉션("벤치마킹") 1차 선별
전체 19개 저장물 훑어봄 — 영상 전환 VFX 참고 7, 정지컷/포트레이트 참고 5, 제작 프로세스/트렌드
교육성 포스트 6, 브랜딩 그래픽 참고 1. 아래 두 개는 ①에 바로 추가할 만큼 구체적이고 구현
가능한 재료였음(출처 게시물은 전부 프롬프트 원문을 댓글-게이트로 잠가둬서, 비주얼 묘사로 역추적한
패턴 — 원문 그대로 베낀 것 아님).

- **극적 줌아웃 리빌("지구까지 빠지기")** — 가까운 피사체(사진 속 식당 간판)에서 시작해 카메라가
  빠르게 뒤로/위로 빠지며 대기권을 뚫고 올라가 지구 전체가 보이는 데까지 한 번에 이어지는 돌리줌.
  스피드램프(가속)+방사형 모션블러, 음악 없이 시네마틱 SFX(휙 소리)만. "①불가능한 비주얼"의
  "시공간 순간전환"과 같은 축이지만 **배경 전환이 아니라 스케일(카메라 거리) 자체를 극단으로
  미는** 변종 — 에피소드 오프닝 훅(0~2초 안에 "뭐지?" 유발)이나 엔딩 임팩트에 바로 쓸 수 있음.
  **초안 프롬프트 패턴**: `extreme continuous dolly-zoom-out, starting tight on {subject}, camera
  rapidly pulls back and ascends through atmosphere, cloud layers with realistic atmospheric
  scattering, city lights fading into daylight, terrain and roads shrinking with accurate
  perspective, reveal full planet Earth from space, speed ramp acceleration, radial motion blur,
  no music — cinematic whoosh SFX only`. 출처: Instagram @bibi_syedaa(2026-10-01 게시).
- **프리즈프레임/불릿타임** — 동작 중 한 순간이 완전히 정지하고 카메라만 주변을 도는(또는 소재가
  공중에 얼어붙은 채 흐르는) 연출. 참고 2건: ① 유리공예 장인 — 녹인 유리가 리본처럼 공중에
  얼어붙은 채 조명이 반사되는 구도, ② 커피잔이 깨지며 파편·커피 방울이 전부 정지한 구도. 둘 다
  "Parte 11"·"Swipe" 같은 연속 시리즈 포맷으로 운영돼 반복 노출 전략과도 맞물림. 서여리 쪽에서는
  "체인지 생성기"의 VFX_PRESETS에 새 카테고리로 추가할 후보 — 트리거 직후 1프레임을 완전 정지시켜
  보여주는 강조 비트로 쓸 수 있음(기존 VFX는 전부 "계속 움직이는" 전환이라 결이 다름).
  출처: Instagram @akapepinho(유리공예, 2026-10-06), 커피잔 깨짐(출처 미확인, 동일 컬렉션).

  **구현·실측 경과(2026-10-15~16)**: `server/lib/changeEffects.js`의 `buildFreezeBeatCut()`로 실제
  생성기화함. v1(평소→사건→정지→재생 3단계 시간분할 프롬프트)은 실패 — Veo가 "정지" 전환 지시를
  못 받아들이고 평범한 연속 동작으로 밀어버림(10/15 커피잔 실측). v2(10/16)는 레퍼런스 영상(성준님
  제공 불릿타임 예시) 프레임 분석으로 "영상 시작부터 끝까지 이미 정지된 포즈만 유지 + 카메라만
  오빗"으로 단순화 → 부분 성공. v3(10/16, 현재 버전)은 성준님이 직접 구축한 전용 도구
  **"LongTake AI Studio"**(`00. 콘텐츠 제작 자동화/09. 구글 AI PRO 이용/03. 연속동영상 제작/`,
  Veo 2 롱테이크 & 360° 불릿타임 전용 웹앱 — 카메라 리그·셔터각·궤도 반경/각속도를 수치로 고정하는
  "연속성 유지 템플릿" 보유, 예: "720° 나선 헬릭스" = 반경 2.0m·+144°/s·셔터 30°(1/3000s)·1500fps)
  로 만든 커피잔 리테이크를 분석해 두 가지를 추가 반영:
  ① **실제 카메라 장비 어휘로 앵커링** — 막연한 "bullet-time style"보다 "30-degree shutter angle,
  1/3000s, 1500fps time-freeze" 같은 고속촬영 수치가 모델의 실사 레퍼런스를 훨씬 더 강하게 끌어옴.
  ② **"줌아웃 리빌" 오프닝** — 평온한 클로즈업 표정에서 시작해 카메라가 빠르게 줌아웃하며 이미
  얼어붙은 혼돈 장면을 리빌하는 구조. 이건 v1이 실패했던 "평소→정지 전환"을 포즈가 아니라 **카메라
  움직임으로 숨겨 우회**한 것 — 모델이 "표정/포즈 전환"은 못 하지만 "줌아웃 리빌"은 흔한 광고
  기법이라 잘한다. `buildFreezeBeatCut()`의 `openOnCloseUp`(기본 true)·`orbitDegrees`(기본 120)
  파라미터로 반영됨.
  **남은 과제**: LongTake AI Studio는 "카메라 어레이"(여러 각도의 정지 스틸을 Gemini 이미지모델로
  각각 렌더링 후 이어붙이는 진짜 불릿타임 리그 방식)까지 지원하는 더 큰 도구인데, 지금 우리
  파이프라인은 Veo 단일 호출(연속 영상 1개) 방식만 반영함 — 멀티 키프레임 합성 파이프라인은
  범위가 커서 별도 판단 필요.

  **새 트리거 Tier 1 테스트: 우산 뒤집힘(비바람) — 2026-10-19, 승격 게이트 1회차**: 성준님이
  "비바람 치는 날 거리에서 우산이 뒤집히는 순간 시간이 멈추고 카메라가 도는 장면"을 신규 제안.
  완전히 새 기법이 아니라 기존 `buildFreezeBeatCut()`(v3, 10/16 — 카메라 리그 어휘 앵커링 +
  줌아웃 리빌 오프닝 두 교훈 반영됨)을 **처음 쓰는 트리거(우산/폭우)로 실제 호출**한 것 — 함수
  자체는 검증된 패턴이지만 이 구체적 트리거로 Flow/Veo 생성은 아직 한 번도 안 해봤으므로 ①②③④
  평가 기준과 별개로 승격 게이트(2~3회)를 새로 카운트한다.

  `node`로 `buildFreezeBeatCut({ action: { nameKo: '우산 뒤집힘', ko: '비바람에 우산이 순간
  뒤집히는', en: "her umbrella suddenly flipping inside-out in a violent gust of wind and rain" },
  sceneA: { envEn: '...rain-soaked city street at night...', lightingEn: '...cool blue-toned
  streetlight and neon reflections...' }, durationSec: 6, orbitDegrees: 120, openOnCloseUp: true })`
  직접 호출해 생성한 실제 출력:

  **IP(첫 프레임, Flow/Veo 이미지 생성용)**:
  `MEDIUM SHOT — same Korean woman, same face, natural skin texture, never exaggerated, frozen
  mid-action — her umbrella suddenly flipping inside-out in a violent gust of wind and rain —
  her pose held at its most dramatic peak, shot on a high-speed cine camera rig, 30-degree
  shutter angle (1/3000s shutter speed), time dilated to an extreme 1500fps super-slow-motion
  freeze, shallow anamorphic depth of field, in a rain-soaked city street at night, wet asphalt
  reflecting neon signs and streetlights, heavy rain falling in sheets, strong gusting wind
  blowing her coat and hair sideways, photorealistic 8K cinematic, natural Korean beauty,
  effortlessly photogenic not posing just existing beautifully, avoid: acne, pimples, blemishes,
  skin blotches, rough or bumpy skin, uneven skin tone, redness, oily shine, lighting: cool
  blue-toned streetlight and neon reflections scattered across wet pavement, high-contrast rim
  light from passing car headlights, never legible text or UI, vertical 9:16`

  **VP(카메라 무브)**:
  `Opens on an extreme close-up of her calm, natural expression, a rain-soaked city street at
  night, wet asphalt reflecting neon signs and streetlights, heavy rain falling in sheets, strong
  gusting wind blowing her coat and hair sideways, cool blue-toned streetlight and neon
  reflections scattered across wet pavement, high-contrast rim light from passing car headlights.
  / The camera rapidly pulls back and zooms out, revealing — A frozen, suspended-in-time
  bullet-time moment, shot on a high-speed cine camera rig, 30-degree shutter angle (1/3000s
  shutter speed), time dilated to an extreme 1500fps super-slow-motion freeze, shallow
  anamorphic depth of field: she is caught mid-action — her umbrella suddenly flipping
  inside-out in a violent gust of wind and rain — her pose held perfectly still at its most
  dramatic peak for the rest of the shot, only her hair and loose fabric gently drifting in the
  air, every falling object and droplet suspended mid-air with faint motion-trail ripples around
  it. The camera orbits roughly 120 degrees around her frozen pose along a smooth arc, revealing
  the frozen scene from a new angle by the end. a rain-soaked city street at night, wet asphalt
  reflecting neon signs and streetlights, heavy rain falling in sheets, strong gusting wind
  blowing her coat and hair sideways. cool blue-toned streetlight and neon reflections scattered
  across wet pavement, high-contrast rim light from passing car headlights. NO dialogue. NO
  speaking. NO lip movement. MOUTH STAYS CLOSED. SILENT FILM.`

  **참고**: 함수가 같이 뽑아준 `audioNote`의 SFX 기본값("유리 파쇄음")은 깨지는 유리/컵
  시나리오용 디폴트라 우산 트리거와 안 맞음 — Veo 프롬프트 자체엔 오디오 지시가 섞여 들어가지
  않으니 생성에는 영향 없고, 후반 편집(CapCut SFX 레이어)에서 "돌풍/천둥/우산 뒤집히는 파삭임"
  계열로 직접 교체할 것. **평가 기준**: 기존 ①②③④(전환 매끄러움·프레임밖 공간·identity·조명)
  대신 이 트리거 고유 기준 사용 — ① 정지 포즈가 실제로 "얼어붙은" 것처럼 보이는가(흐르는 동작
  아님) ② 줌아웃 리빌 타이밍이 매끄러운가(1.5초 전환점에서 하드컷처럼 튀지 않는가) ③ 오빗 120도
  동안 identity·의상이 깨지지 않는가 ④ 빗방울·물보라가 "정지"로 표현되는가(계속 흐르면 실패).

  **v1 실측 결과(2026-10-19) — IP 2장 생성, identity 실패**: 성준님이 얼굴 고정 문구(descriptor)
  + 레퍼런스 얼굴 이미지 첨부해 IP 2장 생성(`Woman_holding_umbrella_in_rain_2K_*.jpg`). 실제
  `yeori-closeup.jpg`와 대조 분석 — **얼굴 identity 불일치 확인**. 코·턱선이 레퍼런스보다 뚜렷이
  다르고, 같은 배치로 뽑은 두 장끼리도 서로 다른 사람처럼 보일 정도로 흔들림(1번은 턱이 좁고
  갸름, 2번은 턱·볼이 확연히 더 넓고 둥긂). **원인 2가지**: ① 코드 버그 — `buildFreezeBeatCut()`의
  `imagePrompt`가 `FREEZE_RIG`(셔터각 30도·1/3000s·1500fps 등 **비디오 촬영 장비 어휘**)를 정지
  이미지 프롬프트에도 그대로 포함시켜, 사진엔 무의미한 기술 디테일이 얼굴 고정 지시의 상대적
  비중을 희석함(오늘 VP 과적합과 같은 축 — 억제지시 대신 무관한 기술지시 과다 버전). ②
  바람에 날리는 머리·격한 표정·야간 네온 거리처럼 복잡한 동작/환경은 먼저 성공한 "차분한
  초상화"(①명화 플라이스루) 패턴보다 모델이 훨씬 더 많은 걸 새로 창작해야 해서 얼굴 레퍼런스
  고정력이 원래도 더 약해지는 구간.
  **v2 패치(다음 시도, 미검증)**: IP에서 `FREEZE_RIG` 제거(VP엔 유지 — 비디오 쪽은 실제로 의미
  있음), 프롬프트 끝에 `her facial identity — eyes, nose shape, jawline, cheek freckles — must
  exactly match the provided reference face image, do not deviate from the reference face` 추가해
  얼굴 고정 지시를 맨 앞(descriptor)·맨 끝 두 번 배치. `buildFreezeBeatCut()`의 `imagePrompt`
  템플릿 자체도 `FREEZE_RIG`를 빼도록 코드 수정이 필요해 보임(별도 판단 — 지금은 수동 테스트
  프롬프트만 패치). 승격 게이트 1/2~3회차 소진(identity 실패로 재시도).

  **v2 실측 결과(2026-10-19) — identity 유지 확인, 승격 게이트 통과**: 성준님이 IP 2장을
  직접 A/B 비교(`02. 이미지 생성 테스트/02. 비바람 속에서/`) — 1번(끝에 identity lock 문구
  없음)·2번(문구 있음) **둘 다 identity 정상 유지**. 이전 v1 실패(코·턱선 불일치)가 재현되지
  않음 — ①`FREEZE_RIG`(셔터각 등 비디오 전용 어휘)를 IP에서 뺀 효과 ②identity 지시를 맨 앞
  + 맨 끝 두 번 배치한 효과 둘 다 기여한 것으로 추정(이번 테스트는 둘을 분리하지 않아 어느 쪽
  기여도가 더 큰지는 미분리 — 필요하면 다음에 분리 테스트).
  **→ 코드에 바로 반영**: `server/proxy.js`의 `genImageForCut()`과 `scripts/flow-image.js`의
  `main()` 양쪽에 동일하게, descriptor가 있으면 프롬프트 맨 끝(네거티브 프롬프트 뒤)에
  `[Identity lock: every character's facial identity — eyes, nose shape, jawline, distinguishing
  marks — must exactly match their reference face image provided. Do not deviate from the
  reference faces.]`를 자동으로 덧붙이도록 패치함(2026-10-19) — **이제 수동으로 안 붙여도 스튜디오
  정상 경로(G2)·무료 Flow 경로 둘 다 자동으로 따라붙음**. 다만 이 효과 자체도 descriptor
  원문과 마찬가지로 이번 1회 A/B가 전부라 "효과 있어 보임" 수준 — 추후 동일한 "검증됐나?"
  질문이 다시 나오면 이 기록을 근거로 삼을 것.

  **VP(영상) 실측 2회 — 시간정지 자체는 실패, 그러나 레퍼런스 소스 오판 발견(2026-10-19)**:
  성준님이 IP를 레퍼런스/시작프레임으로 넣어 VP 2종 생성(`Woman_holding_umbrella_in_rain_
  20261019201004.mp4`, `..._203026.mp4`). ffmpeg 프레임 분석 결과 **둘 다 "시간정지"는 전혀
  안 됨** — 빗방울이 계속 흐르는 스트릭으로 떨어지고, 우산은 "뒤집히는 순간"이 아니라 처음부터
  끝까지 이미 뒤집힌 채 들고 있는 상태로만 나옴. 다만 **카메라가 정면→측면으로 실제 이동하는
  건 확인**(오빗 요소는 일부 작동). 이 시점에 성준님이 "비슷한 이유를 계속 들을 거냐"고 지적 —
  Claude가 성급하게 "Veo는 시간정지를 구조적으로 못 한다, 0/6 성공"이라고 결론 내렸으나(기록은
  안 함, 구두로만 전달), **같은 폴더의 `Cyber_samurai_holding_sword_jumping_20261017001756.mp4`
  (성준님이 별도 진행, 확인 요청)를 못 보고 내린 성급한 결론이었음** — 재검토 필요.

  **샘러이 영상 재검토 — 이론 정정**: 프레임 분석 결과 이건 **실제로 성공 사례**. 0.3~5.7초
  구간에서 카메라가 정면→측면→뒷모습→측면으로 180도 가까이 실제로 돌고, 주변 총알(속도 링
  그래픽 포함)·유리 파편이 매 프레임 거의 같은 상대 위치를 유지(진짜 정지에 가까움). 캐릭터
  본인의 칼 든 손만 슬로우모션으로 계속 움직임 — "환경은 멈추고 인물만 슬로우모션"이라는 진짜
  영화적 불릿타임 문법(매트릭스식)에 더 가까움. **"0/6 성공"은 틀린 결론이었음 — 정정.**
  **왜 이건 되고 비/서류/우산은 안 됐는가**: 공통 요인 추정 — ① 스타일화된 CG/VFX 장르(포토리얼
  아님) ② 총알·파편에 "속도 링" 그래픽이 붙어 물리적 낙하체가 아니라 VFX 그래픽 요소로 렌더링됨
  ③ 캐릭터 자체가 공중에 떠 있는 설정이라 중력 전제가 약함. 이런 게임 시네마틱/VFX쇼릴 장르는
  학습 데이터에 "멈춘 디테일+도는 카메라" 레퍼런스가 실제로 많은 반면, "포토리얼 인물+일상적
  배경(비·서류)+시간정지"라는 조합은 학습 데이터에 사실상 없어 계속 실패한 것으로 추정.

  **v3 VP 패치(2026-10-19, 다음 시도) — 샘러이 교훈을 포토리얼에 이식**: 장르 앵커 문구
  ("cinematic video-game-trailer slow-motion style", "VFX showcase reel")와 빗방울을
  "crystalline suspended particles"(그래픽 파티클처럼)로 재서술 + 캐릭터는 머리카락/옷자락만
  슬로우모션으로 계속 움직이게(샘러이의 "환경 정지+인물만 슬로우모션" 문법) 패치. `IP`는 여전히
  `FREEZE_RIG`(셔터각 어휘) 제외 + identity lock 문구 끝에 유지.
  `buildFreezeBeatCut({ action: { nameKo: '우산 뒤집힘(VFX 스타일)', en: "her umbrella caught at
  the exact instant of flipping inside-out in a violent gust — the raindrops around her rendered
  as crystalline suspended particles, frozen completely motionless in the air like a cinematic
  VFX slow-motion breakdown shot, while only her hair and coat fabric keep rippling in continuous
  slow motion, her grip and pose on the umbrella held at the dramatic peak" }, sceneA: { envEn:
  'a rain-soaked city street at night, cinematic video-game-trailer slow-motion style, wet
  asphalt reflecting neon signs and streetlights, strong gusting wind', lightingEn: 'cool
  blue-toned streetlight and neon reflections, high-contrast cinematic rim light, dramatic
  volumetric lighting typical of a VFX showcase reel' }, durationSec: 6, orbitDegrees: 160,
  openOnCloseUp: true })`로 생성. 승격 게이트는 이 트리거(우산) 전용으로 VP 쪽만 따로 카운트—
  IP(identity)는 이미 통과, VP(시간정지+오빗)는 이번이 3회차(1·2회 완전실패, 이번은 이론을
  새로 반영한 재시도) — 다음 결과로 게이트 통과 여부 결정.

  **v3 VP 실측 결과(2026-10-20) — 시간정지 또 실패, 오빗만 작동**: ffmpeg 2fps(16프레임) 분석.
  VFX 장르 앵커(crystalline particles·video-game-trailer 문구)를 추가했는데도 빗방울은 여전히
  평범하게 흐르고, 우산도 끝까지 한 번도 안 뒤집힘(기울어지기만 함). 유일하게 작동한 건 카메라
  오빗(정면→측면→측후면으로 실제 회전, 매 구간 다른 간판/거리 디테일이 드러남 — 명화 숏과 같은
  패턴). 승격 게이트 3회차도 실패로 소진.

  **v4 패치(2026-10-20, 설계 전환) — "시간정지" 포기, "오빗형 리빌"을 메인 페이로드로 승격**:
  명화 숏의 성공 레시피(억제지시 최소화 + 카메라 동작을 2s/4s/6s 구간별로 구체적 재명령)를 VP에
  그대로 이식, "frozen/suspended in time" 표현을 전부 제거하고 "umbrella stays flipped inside-out
  throughout" 정도로 요구 수준을 낮춤. IP는 이미 통과한 기존 버전 재사용.

  **v4 실측 결과(2026-10-21) — 사건 자체가 증발**: ffmpeg 2fps(16프레임) 분석. ①카메라 타임비트
  (2s/4s/6s)는 이번에도 정확히 작동 — 매 구간 새 상점가·행인·차량이 드러남. 하지만 ②우산 뒤집힘
  (이 샷의 핵심 사건)은 8초 내내 단 한 번도 안 일어남 — 그냥 정상 모양 우산을 든 여자가 카메라
  오빗에 따라 도는 영상이 됨. ③네거티브로 막으려던 "완전히 돌아서기"도 6초부터 그대로 발생,
  얼굴이 끝까지 안 보임. **추정 원인**: 카메라 타이밍 지시(2s/4s/6s, 문장 3개 분량)에 비해
  "뒤집히는 순간" 지시는 짧은 절 하나로 묻혀있어 상대적 비중이 희석됨 — IP에서 FREEZE_RIG
  장비어휘가 identity 지시를 희석시켰던 것과 같은 축의 "프롬프트 희석" 패턴.

  **→ 최종 결론(2026-10-21): "포토리얼+일상 배경+시간정지" 조합 공식 폐기.** 우산 트리거로
  총 4차례(v1~v4) 시도, VP(시간정지) 쪽은 전부 실패. 오빗형 리빌만 4번 전부(명화 숏 포함)
  재현성 있게 성공 — 이게 지금 스킬로 믿을 수 있는 유일한 "강한 인상" 메커니즘으로 확정됨.
  메인 채널(일상/공감 톤)에서는 앞으로 "시간정지·극적사건" 계열은 시도하지 않고, 오빗형 리빌만
  반복 재사용한다.

  **단, 스타일화 액션 장르에서는 "시간정지에 가까운" 효과도 재현됨 — 독립 2건째 확인
  (2026-10-20, `Woman_dodging_backward_from_explosion_20261020204909.mp4`)**: 폭발 직후 공중에서
  뒤로 피하는 액션 사건 + 카메라 오빗 조합. ffmpeg 4fps(24프레임) 분석 — 포즈(공중에 뜬 자세)가
  거의 그대로 유지되고 주변 파편이 비슷한 상대위치로 떠 있는 상태를 유지하며, 동시에 카메라가
  측면→후면→정면으로 실제로 돌면서 골목 안쪽 디테일(네온 간판·셔터문·쓰레기통)이 매번 새로
  드러남(명화 숏과 동일 패턴) — 얼굴 identity도 끝까지 유지. 3초 지점(뒷모습)에서 머리가 묶인
  것처럼 보이는 디테일은 **성준님이 의도한 설정**(첩보요원 캐릭터 — 동작 중 머리가 장애가
  안 되도록 묶고 수행 중이라는 설정)이었음, 생성 오류 아님.
  **→ 사무라이 영상(10/19 재검토)이 우연 1건이 아니었다는 걸 독립적으로 재확인.** 공통 패턴:
  **스타일화 액션/VFX 장르 + 공중에 뜬 역동적 포즈 + 카메라 오빗**이면 "정지에 가까운" 효과까지
  같이 성공. 포토리얼+일상 배경 조합에서만 계속 실패 — 즉 Veo의 구조적 한계가 아니라 **장르
  충돌**(서여리 일상 톤 vs 물리를 거스르는 액션 장르)이 진짜 벽이었던 것으로 결론.
  **적용 범위**: 메인 채널(서여리 일상 톤)에는 이 액션형 시간정지를 못 씀 — 톤 불일치. 대신
  번외/파격 콘텐츠(카테고리 ⑤ 포맷 파격, 패러디 라인)용 확정 무기로 등록. 레시피 = 폭발/액션
  등 스타일화 사건 + `buildFreezeBeatCut()` 패턴(장비어휘 유지, orbitDegrees 120~160) 조합.

  **정리 — 불릿타임 계열 최종 3갈래 결론(2026-10-21)**:
  1. **메인 채널(일상 톤)**: 오빗형 리빌만 사용 — 증명됨(명화 숏 + 우산 시도 전체에서 재현).
  2. **번외/파격 콘텐츠**: 스타일화 액션 장르 불릿타임 — 증명됨(사무라이 + 폭발회피 2건 독립 성공).
  3. **포토리얼+일상+시간정지(우산 등)**: 공식 폐기 — 4차례 시도 전부 사건 자체가 구현 안 됨.
 — 회색 컨테이너 수십 개 사이 주황색 컨테이너 하나만("One needs
  attention.") — 2026-10-12에 이미 입고한 "단색 테마 강렬 대비" 재료와 같은 원리를 "다수 속
  하나만 다른 색"으로 변주한 버전. 체인지 생성기 Scene B 프리셋이 아니라, **썸네일/오프닝 1컷
  구도용**으로 더 적합(서여리 혼자 색이 다른 배경 속에 있는 정지컷).

- **명화/그림 속으로 파고드는 카메라 플라이스루** — Mike Staniforth(@mikestaniforth, 에미상 후보
  경력의 실제 촬영감독, 현재 "Cinematography + practical AI for filmmakers"로 피봇)의 "Inside
  Nighthawks"(Hopper 그림을 인터랙티브하게 걸어 들어가는 웹 경험 + 같은 소재의 AI 생성 루프 영상,
  2백만+ 뷰)에서 영감. 2026-10-18 성준님이 "그림을 3D로 구현해 카메라가 깊게 들어가 안 보이던
  그 너머까지 쓸고 회전"하는 연출에 경이로움을 느껴 조사 요청 → 조사 결과 3단계 기법 중 **Tier 1
  (정지 이미지를 Veo/Flow 첫 프레임으로 넣고 카메라 무브+환각 생성만으로 시도, 추가 인프라 0)**이
  지금 파이프라인으로 바로 테스트 가능하다고 판단, 1컷 테스트 진행 예정(상태: 테스트 대기).
  Tier 2(깊이맵+아웃페인팅 조합)·Tier 3(완전 3D 재구성+엔진 렌더)는 Tier 1 결과가 부족할 때만
  검토 — 지금은 투자 보류.

  **IP (첫 프레임 정지컷) 프롬프트 패턴** (`{character descriptor}` = `characters.json`의
  `yeori.descriptor` 그대로, Flow 정상 경로에선 `flow-image.js`의 `refsAndDescriptors()`가
  얼굴 레퍼런스 이미지와 함께 자동 삽입함 — Flow/Veo 웹에서 수동 테스트할 때만 직접 붙여넣을 것):
  `{character descriptor}, painterly oil-painting style portrait, seated inside a warmly-lit
  room, classical painting aesthetic reminiscent of Edward Hopper, visible brushstroke texture,
  single motivated light source from an off-frame window, soft shadow falloff, composition
  slightly flattened as if viewed as a framed artwork hanging on a wall, rich warm color
  palette, subtle depth cues suggesting the room continues beyond the visible frame`

  **VP (카메라 무브) 프롬프트 패턴**:
  `starting exactly on the painting as the still frame, camera begins a slow continuous push-in
  directly into the canvas, breaking through the flat picture plane into a fully dimensional
  version of the same room, foreground objects drift past camera creating parallax, midground
  character turns slightly as the camera passes, background reveals previously unseen depth
  beyond what the original frame showed — a continuation of the room not visible in the still,
  camera gently arcs as it goes deeper revealing a new angle, lighting stays motivated from the
  same source throughout, consistent color grade, one continuous unbroken shot, slow deliberate
  camera speed, no cuts`

  **네거티브 프롬프트** (카탈로그 하단 "표준 네거티브 세트"에 + 워핑 방어 2개 추가):
  `flickering, face morphing distortion, extra limbs, duplicate human, melting eyes, glitchy
  artifacts, jerky frames, sudden cut, warped geometry, inconsistent lighting direction`

  **평가 기준(테스트 후 체크)**: ① 캔버스→3D 전환이 매끄러운가(경계에서 끊기거나 워핑되는가)
  ② 프레임 밖으로 "있을 법한" 공간이 생성되는가, 아니면 반복/뭉개짐인가 ③ 얼굴이 포함된 경우
  identity가 끝까지 유지되는가(위 "체인지 생성기" 실측 교훈 — 한 샷 안 변형에서 얼굴이 깨진
  전례 있음, §2026-10-11 항목 참고) ④ 조명 방향이 샷 내내 동일 광원에서 동기부여되는가.
  성공하면 서여리 쪽은 명화 패러디/오마주 번외 콘텐츠(`e-00 번외 소재 창고`)로 등록할 후보.

  **v1 실측 결과(2026-10-19)**: IP(정지컷)·VP(8초, 720x1280, 24fps) 둘 다 생성 완료, ffmpeg로
  1fps 프레임 추출해 분석. **②프레임 밖 공간 생성은 성공** — 5초 지점부터 원본에 없던 복도(괘종
  시계·콘솔테이블·열린 문 너머 공간)가 만들어짐, 하드컷 없이 매끄럽게 이어짐(①도 합격). **④조명/
  스타일 동기부여는 실패** — 0~4초의 "따뜻한 모던 카페풍 방"이 5초 이후 전혀 다른 톤(19세기풍
  목재 패널·앤티크 사극 세트장 느낌)으로 튐. **③얼굴 identity는 검증 불가** — 5초부터 인물이
  완전히 돌아서서 뒷모습만 보임(의도한 "얼굴 유지 연속샷"이 아니라 "그녀가 보는 걸 따라가는 1인칭
  트래블링"으로 틀어짐), 덤으로 의상도 뒷모습 구간에서 미세하게 변함. **원인**: VP가 "the room
  continues beyond the frame"이라고만 하고 그 방의 구체적 스타일(가구·벽재·창틀)을 반복 주입하지
  않아서, 모델이 빈 공간을 "Hopper풍 초상화"에서 가장 흔히 연상되는 고전적 인테리어로 채움.
  **v2 패치(다음 시도용, 아직 미검증)**: VP 끝에
  `the revealed space beyond the frame must match the exact same decor style as the original
  room — same warm cafe-style wood paneling, same window glass and frame style, no shift to a
  different era, antique style, or genre, character's dark green boat-neck dress and gold
  necklace remain unchanged throughout, character's face remains visible in profile or
  three-quarter view and never fully turns away from camera` 추가, 네거티브에
  `style drift to different era or decor, costume change, character fully turning away from
  camera` 추가.

  **v2 실측 결과(2026-10-19)**: 6초(요청대로 길이는 정확), 720x1280. ffmpeg 1초 3프레임 추출해
  18프레임 분석 — **카메라가 사실상 거의 안 움직임**(푸시인도 리빌도 없이 거의 동일 구도가 6초
  내내 유지). **원인**: v1 실패를 고치려 "똑같은 방 스타일 유지"·"의상 그대로"·"얼굴 완전히
  안 돌아서게" 같은 억제 지시를 VP에 과하게 쌓은 게 역효과 — 네거티브 과적합으로 모델이 "안전하게
  아무것도 안 바꾸는" 쪽에 수렴, 메인 이벤트(과감한 푸시인)가 묻혀버림. **v3 패치(다음 시도,
  미검증)**: 억제 지시를 필수 1개(얼굴 완전히 안 돌아서기)만 남기고 전부 제거, 대신
  `camera performs a bold, continuous dolly push-in straight into the canvas — by 2 seconds the
  camera has moved noticeably closer, by 4 seconds it breaks through the flat picture plane...
  This is a dramatic, confident camera move, not a static shot`처럼 **동작 자체를 강하게 재명령**.
  네거티브도 `static shot with no camera movement, frozen camera` 추가해 "안 움직이는 것"도
  명시적으로 막음. 승격 게이트(2~3회) 중 2회차 소진 — 다음이 사실상 마지막 기회.

  **v3 실측 결과(2026-10-19) — 승격 게이트 통과**: 6초, 720x1280. 0~3초는 정지에 가깝다가
  4초부터 리빌 시작 — 책장·사이드테이블·꽃병·찻잔·열린 문 너머 공간이 원본에 없던 디테일로
  드러남. ①전환 매끄러움 ②프레임 밖 공간 생성 ③얼굴 유지(끝까지 완전히 안 돌아섬, 유일하게
  남긴 억제 지시가 정확히 작동) ④조명·스타일 일관성(라운드1의 "사극풍" 드리프트 없이 따뜻한
  서재 톤 유지) **4개 기준 전부 통과**. 단, 의도한 "캔버스를 뚫는 포워드 푸시인"보다는 **"카메라가
  인물 옆으로 돌며 공간을 드러내는 오빗형 리빌"**에 가까움 — 체감 효과는 동일하게 달성했으나
  기법 명칭은 "파고드는 푸시인"보다 "측면 오빗 리빌"이 더 정확한 표현.
  **→ 스포·후킹용 숏(5~6초) 채널 시그니처로 확정**([[⑦ 채널 시그니처 역할분담]] 참고). 최종
  레시피 = IP(①항목 원본) + v3 VP(동작 강조, 억제지시 "얼굴 안 돌아서기"만 유지) + v3 네거티브.

  **실제 콘텐츠 적용 기획(2026-10-19)**: 추상 데모가 아니라 실제 번외 소재에 바로 연결 —
  `00. 서여리 번외 에피소드 기획/서여리 번외 확장기획.txt`의 "🌙계절/감성 계열 · 비 오는 날"
  라인과 묶어 **"비 오는 날" 번외 스포 2부작**으로 기획:
  - **Shot A(이 레시피, 수정 없이 그대로 재사용)**: 창가 카페/서재에서 비 내리는 창밖을 보며
    앉아있는 서여리. IP·VP·네거티브 전부 위 확정본 그대로 — 레시피를 다시 손대면 승격 게이트를
    처음부터 다시 통과시켜야 하므로, "빗방울 흐르는 창문" 같은 장식 디테일만 IP에 선택적으로
    얹고 VP 동작 지시는 절대 건드리지 않을 것.
  - **Shot B(아래 신규 기법 1차 테스트)**: 거리에서 우산이 뒤집히는 순간 시간이 멈추고 카메라가
    도는 장면. 두 숏을 "고요함(실내)과 혼돈(실외)이 공존하는 서여리"라는 한 컨셉으로 묶어 틔저
    2종 업로드.

**메타/교육성 포스트(재료 아님, 참고만)**: "AI 영상 만들 때 필수 카메라 연출 18가지"(돌리/줌/오빗/
돌리줌 등 기본기 정리), "무조건 끝까지 보게 만드는 스토리텔링 6단계 공식", "전 세계 조회수 1위
유튜버가 말하는 조회수 안 나오는 영상 특징" — 이런 건 "연출 재료"라기보다 **제작 공정 지식**이라
카탈로그엔 안 넣음. 캐릭터 일관성·VP 프롬프트 설계([[reference_script_parser_v3]],
`clipPrompt.js`)할 때 배경지식으로 참고할 가치는 있음.

- **월드 콜라주 연속 비행(가짜 끊김없는 롱테이크)** — 2026-12-06, Pinterest(@Edits Arman's,
  Google Flow 활용법 소개 콘텐츠)에서 발견. 지리적으로 떨어진 세계 랜드마크(에펠탑·피사의 사탑·
  콜로세움 등)를 한 장의 가상 스카이라인 레퍼런스 이미지로 합성 → 그 위에 손으로 카메라 경로(화살표)를
  그려 플래닝만 함(Flow엔 입력 안 함) → 경로를 지형지물 순서대로 서술하는 프롬프트로 Flow에 넣어
  "하나의 끊김없는 FPV 드론 연속 샷"처럼 보이게 만드는 기법. 위 "명화 속으로 파고드는 카메라
  플라이스루"와 같은 축("정지 이미지 한 장 + 경로 서술 프롬프트로 가짜 연속 롱테이크")이지만, 저쪽은
  "한 공간 속으로 파고들기"이고 이쪽은 "여러 개별 장소를 하나로 이어붙이기"라는 차이.

  **프롬프트 공식(재사용용)**: ①샷 선언("A single continuous [카메라종류] shot... [해상도]")
  ②클린 지시(레퍼런스에 화살표/주석을 그렸다면 "no red lines, text, or graphics" 필수) ③시작점을
  이미지 내 좌표로 고정 ④경유지를 경로 순서 그대로 나열(공간 추론을 모델에 맡기지 않음) ⑤랜드마크
  전환마다 다른 동사(curves/swoops up/swoops down 등) ⑥정점(클라이맥스) 명시 ⑦종료점+시간대 재확인
  ⑧고정 스타일 태그(Photorealistic / warm golden sunlight / seamless camera motion / 8k /
  cinematic lighting).

  **원문 프롬프트**: `A single continuous 4K FPV drone camera shot moving along a specific flight
  path through a surreal world cityscape during golden hour. Clean video with no red lines, text,
  or graphics. The camera starts low over the river at the foreground bottom center, flies towards
  the Leaning Tower of Pisa on the left, then curves smoothly around it and moves forward over the
  river towards the right, passing above the cute golden character building, and towards the
  Colosseum. It then flies past the Colosseum and swoops up sharply, ascending high over the peak
  of the Eiffel Tower in the center. From the top of the Eiffel Tower, the drone swoops smoothly
  down towards the left over the distant city buildings, and finishes near the horizon on the far
  left where the sun sets. Photorealistic, warm golden sunlight, seamless camera motion, 8k
  resolution, cinematic lighting.`

  **적용 영감**: CA_BANK 가상 도시 세트나 서여리 세계관에서 여러 장소를 하나로 이어붙인 "불가능한
  여정" 컷에 쓸 수 있음.

  **실측 결과(2026-12-07, v1 성공)**: 서여리 번외 "해외여행(도쿄/파리/뉴욕)" 기획([[project_yeori_studio]]
  연계 — e-00 번외 확장기획 문서의 ✈️여행 계열)을 테스트 소재로 선정해 Google Flow 웹에서 직접
  재현. ①Nano Banana 2.1로 도쿄타워+황금돔 캐릭터 건물(좌)·자유의여신상+맨해튼 스카이라인(우)·
  에펠탑(중앙)을 한 프레임에 합성한 골든아워 레퍼런스 이미지 1장 생성(첫 시도에 성공) → ②그 이미지를
  시작 프레임으로 넣고 위 프롬프트 공식 그대로(랜드마크만 교체) 작성한 프롬프트로 Omni 1.2 Flash(Veo
  계열) 10초/720p 영상 생성. ffmpeg로 0/1.5/3/4.5/6/7.5/9/9.8초 구간 프레임을 뽑아 QA한 결과:
  시작(강 위)→도쿄타워/황금돔 건물 접근→곡선 전환→자유의여신상 저공 통과→에펠탑 정상 급상승
  (클라이맥스)→맨해튼 스카이라인으로 하강→노을 진 거리에서 종료까지, 지시한 경로·전환 동사·정점을
  전부 정확히 반영했고 구간 간 끊김(seam)이나 조명 불일치 없이 골든아워 톤이 끝까지 일관되게
  유지됨. **결론**: 공식이 그대로 재사용 가능함을 1차 검증 — "테스트 대기" 해제, **실사용 가능**으로
  승격. 산출물: `Aerial_view_of_blended_cityscape_e780f37b.png`(레퍼런스), `Drone_flying_over_
  city_landmarks_9e80499d.mp4`(10초 결과 영상).

  **v2 실측 결과(2026-12-07, 실사진 버전 — "실제 명소" 고도화 테스트)**: v1이 AI 합성 레퍼런스
  1장(가상 스카이라인)이었던 것과 달리, 이번엔 **시작/종료 프레임 둘 다 실제 항공사진**(합성 없음)을
  썼을 때도 공식이 그대로 통하는지 검증. 제주 성산일출봉→우도(지리적으로 실제 인접, 번외 소재
  창고([[project_yeori_studio]])의 "국내 여행(제주/부산)" 계열 후보지) 선정. 레퍼런스는 Wikimedia
  Commons에서 라이선스 확인된 실사진 2장(①성산일출봉 항공뷰 — CC BY-SA 2.0, 출처 Korea.net ②우도봉
  등대 항공뷰 — 공공누리 제1유형, EXIF상 Hasselblad L2D-20c/DJI Mavic 3 드론 촬영 확인) — 생성이 아닌
  순수 실사 소스만 사용. 시작/종료 프레임으로 업로드 후 동일 8파트 공식 프롬프트(랜드마크명만 교체,
  "실제 두 랜드마크를 잇는 단일 연속 4K FPV 드론샷", "다큐멘터리 항공 촬영 톤"으로 조정)를 Omni 1.2
  Flash로 16:9·720p·10초 생성. ffmpeg로 0/1.5/2/2.3/2.6/3/4.5/6/7.5/9/9.8초 프레임 추출해 QA —
  시작(성산일출봉 분화구, 레퍼런스와 거의 동일 구도)→2~3초 구간에서 성산 포구 마을을 스치며 열린
  바다 위를 가로지르는 움직임이 **끊김(컷) 없이 연속적으로** 확인됨(0.3초 단위로 추가 프레임을
  뽑아 재확인)→우도가 점점 가까워지며 등대 쪽으로 상승·접근→종료(우도봉 등대 정상, 레퍼런스와 거의
  일치하는 구도)까지 전 구간 맑은 한낮 조명이 일관되게 유지되고 색보정 튐도 없음. **결론**: 실사진
  2장만으로도(AI 합성 레퍼런스 없이) 공식이 동일하게 작동함을 확인 — "실제 명소/도시/대자연을 실감나는
  비행영상으로" 고도화하는 방향의 1차 검증 완료, **실사용 가능**. 산출물: `Drone_flight_over_Jeju_
  landmarks_3788e960.mp4`(10초 결과 영상). 다음 후보: 부산(해운대↔광안대교 등) 또는 더 넓은 스케일의
  대자연 공간(한라산↔오름 군락 등)으로 확장 테스트.

  **카메라 문법(기법) 서브카탈로그 — "강약 조절용 전환 동사" 테스트(2026-12-07)**: 연속비행 기법을
  재사용 가능한 "기법" 단위로 쪼개 쌓아두기 위한 테스트. 같은 성산일출봉↔우도 실사진 세트에 전환 동사만
  바꿔 비교.
  - **기법 A — 급선회 접근(Hard Turn Approach)**: 첫 타겟에 다가가며 급격히 방향을 꺾어 전환하는 긴장감
    있는 연출.
  - **기법 B — 사이드 리빌 글라이드(Side-Reveal Glide)**: 표면에 가깝게 활강하며 두 번째 타겟이 화면
    "정면"이 아니라 **프레임 가장자리에서 서서히 등장**해 완전히 들어오는 동시에 거리도 좁혀지는 연출.

  **실측 결과(2026-12-07) — Omni 1.1 Flash(15크레딧)로 테스트, 모델 교체발 아티팩트 발견**: 성준님
  제안으로 Omni 1.2(30크레딧) 대신 Omni 1.1 Flash(15크레딧, 지원 중단 예정 모델)로 같은 실사진 2장+
  신규 프롬프트(기법 A+B 결합 서술) 생성. ffmpeg로 0~9.8초 사이 14개 프레임 QA한 결과:
  ①기법 A(급선회)는 방향 전환 자체는 일어남. ②**그런데 1~5초 구간에 쿼드콥터 드론 기체 자체가 화면
  중앙에 계속 보임** — "FPV 드론 카메라 시점"이 아니라 "드론을 뒤에서 쫓는 3인칭 추적샷"처럼 나옴.
  프롬프트의 "FPV drone camera shot" 문구를 Omni 1.1이 드론을 피사체로 그려 넣는 쪽으로 해석한 것으로
  추정 — Omni 1.2로 돌린 v1·v2 두 테스트에서는 이 현상이 전혀 없었음. ③기법 B(사이드 리빌)는 드론
  기체가 사라지는 6~7초부터 우도가 보이긴 하지만 가장자리에서 서서히 드러나기보다 정면에서 평범하게
  접근 — 의도한 "프레임 사이드 리빌"은 뚜렷하게 구현되지 않음. ④종료부(9~9.8초)는 등대 구도로 무난히
  마무리되나 v2(Omni 1.2)보다 클로즈업이 약함. **1차 결론(아래서 정정됨)**: 저가 모델(Omni 1.1)이 비용은
  절반이지만 "실사 다큐 톤" 신뢰도를 깨는 드론-기체-노출 아티팩트를 만든 것으로 추정.

  **정정(2026-12-07, 같은 날) — 원인은 모델이 아니라 프롬프트 문구였음**: 성준님이 모델을 그대로 Omni
  1.1 Flash(15크레딧)에 둔 채 프롬프트만 3군데 수정해 재생성 → **드론 기체 노출 완전히 사라지고 기법
  A·B 둘 다 의도대로 구현됨**(ffmpeg 0.3~0.5초 간격 콘택트시트로 0~10초 전 구간 재확인, 1080p 업스케일
  산출물 `Drone_flying_over_Jeju_Island_14749d1f_1080p.mp4`). 수정한 3곳: ①`"FPV drone camera shot"`
  → `"first-person aerial camera shot"`("드론"·"FPV" 단어 자체를 제거) ②`"banks and pivots"`(카메라
  외부의 물체가 기울고 선회하는 것처럼 읽힐 수 있는 동사) → `"makes one sharp, decisive turn"` +
  `"curving its path"`(카메라 자신의 움직임임을 명확히 하는 동사로 교체) ③프롬프트 앞부분에 명시적
  네거티브 `"no drone, aircraft, or propellers visible in frame"`을 추가. **결론**: Omni 1.1 Flash
  (15크레딧) 자체는 문제가 아니었음 — 실사 레퍼런스 + "FPV 드론" 같은 단어가 모델에 따라 "카메라 시점"이
  아니라 "드론이라는 피사체"로 오해될 수 있다는 게 진짜 원인. **How to apply**: 앞으로 이 계열 프롬프트를
  쓸 때 모델 등급과 무관하게 기본적으로 ①"drone"·"FPV" 대신 "first-person aerial camera" 류 표현 사용
  ②전환 동사는 카메라 자신의 동작으로 명확히 서술(외부 물체의 동작처럼 읽히는 동사 피하기) ③
  "no drone/aircraft/propellers visible" 네거티브를 기본 포함 — 이렇게 하면 Omni 1.1(15크레딧)도 실사용
  가능, 반드시 1.2(30크레딧)를 쓸 필요는 없음. 기법 B(사이드 리빌)도 이 수정판에서 정확히 검증됨(2~3.5초
  구간 저공 활강 중 3.5~4초 지점에 우도가 프레임 오른쪽 가장자리에서 등장해 점점 커지며 화면을 채움).

  **화풍 재해석 레이어(3축) — 배경 디테일·의도 설정(2026-12-10, 아직 테스트 대기)**: 성준님 제안 —
  "저속/정지 구간 배경이 영상미 차별화의 핵심"이라는 통찰을 "리얼리티 디테일"에서 "화풍 자체 재해석"으로
  확장. 서로 독립적인 3개 축으로 설계해 혼합도, 단독 집중도 가능:
  - **축1 — 씨네마틱 조명**: 틸-오렌지 또는 네온 블루 색보정.
  - **축2 — 애니메이션풍 메커닉 디테일**: 배관·금속질감·거대구조물 (최근 일본 SF 애니메이션 계열의
    초현실+극한 메커닉 도시 배경).
  - **축3 — 판타지적 스케일**: 공중섬·비정상적 건축.

  **핵심 입장**: 실사진 트랙(성산일출봉↔우도 등)을 "대체"하는 게 아니라 **"재해석"** — 같은 실제 지형·
  구도를 베이스로 두고 그 위에 3축 중 하나 또는 복수를 입혀 전혀 다른 인상의 장면을 만드는 방향.
  실무적으로는 시작/종료 키프레임을 실사진 그대로 쓰는 게 아니라, 실사진의 구도·지형은 유지한 채 선택한
  축으로 재해석한 AI 생성 이미지로 교체하는 단계가 하나 추가됨(기법/카메라 문법 레이어는 화풍과 무관하게
  그대로 재사용).

  **실측 결과(2026-12-10, 3축 전체 동시 결합 — 최대 묘사력 테스트)**: 축을 하나씩 테스트하기 전에 "프롬프트
  묘사만으로 3축을 동시에 어디까지 구현할 수 있는지" 먼저 확인하는 선행 테스트를 진행. 제주 실사진과는
  무관하게 순수 신규 구도(판타지 하늘도시)로 Nano Banana 2.1(Flow, 사고 수준 "높음", 16:9, x1)에 3축을
  모두 녹인 영문 프롬프트 1개 투입 — ①거대 암석 섬들이 공중에 떠 있고 뒤집힌 탑·나선계단으로 연결된
  판타지 스케일(축3), ②모든 표면에 배관·기어·리벳·스팀·네온 도관이 뒤덮인 애니메이션풍 메커닉 디테일
  (축2), ③틸-오렌지 색보정(노을의 암버 키라이트 vs 그림자의 틸-블루+네온, 볼류메트릭 광선)의 씨네마틱
  조명(축1)을 각각 한 문단씩 명시. **결과**: 3축이 서로 충돌 없이 한 이미지 안에 또렷이 공존 — 거대
  톱니바퀴·증기·리벳 디테일(축2)이 또렷하고, 틸-오렌지 그레이딩과 역광 광선이 전체를 지배하며(축1),
  뒤집힌 구조물과 공중섬 스케일감도 뚜렷함(축3). **결론**: "할 수 있는 최대치"는 한 프롬프트 안에 3축을
  각각 한 문단씩 구체적으로(색상값·재질어·스케일 비유까지) 명시하면 충분히 구현됨 — 축소·단독 테스트가
  필수는 아니고, 바로 조합형 프롬프트로 가도 됨이 확인됨. 산출물: `Floating_islands_with_mechanical
  _infrastructure..._8747fe84_2K.png`(2K, 16:9). **다음 단계**: 이 화풍을 제주 실사진 구도(성산일출봉/
  우도) 위에 "재해석"으로 입히는 테스트 — 지형 실루엣은 유지한 채 3축 디테일을 입힌 키프레임을 생성해
  실제 연속비행 영상까지 이어가 볼 것.

  **Nano Banana 3 비교 테스트(2026-12-10)**: 성준님 제안 — NB3는 이미지 구성요소를 자연어로 지정해
  선택적으로 수정/가공할 수 있어 생성 원본을 "재해석 작업의 기반"으로 재사용하기 좋다는 가설을 검증.
  동일 프롬프트(위 3축 결합)를 NB3(사고 수준 높음, 16:9, 2K, x1)로 재생성 → ①**화풍 차이**: NB2.1은
  페인터리+포토리얼 혼합 렌더인 반면 NB3는 뚜렷하게 더 "플랫한 애니메이션 채색" 쪽으로 기움(윤곽선이
  또렷하고 음영이 단순화) — **모델 선택 자체가 "애니메이션풍" 축의 강도를 조절하는 또 하나의 변수**임을
  확인. ②**선택적 수정 기능 검증**: NB3 결과물에 "수정" 버튼으로 "오른쪽의 거대 톱니바퀴/배관 구조물만
  제거하고 민짜 암벽으로 교체, 나머지(왼쪽 디테일·다리·조명)는 그대로 유지"를 영문으로 지시 → **정확히
  지정한 영역만 교체되고 나머지 전 영역(왼쪽 배관 디테일, 다리, 나선계단, 조명, 색보정)은 거의 동일하게
  보존됨**을 확인(별도 "레이어 패널" UI는 없고 자연어 지정 방식이지만 결과는 레이어 분리 편집과 동등).
  **결론**: 성준님 가설 확인 — NB3 베이스 이미지는 이후 지형/구도는 고정한 채 축2(메커닉)·축3(판타지
  구조물) 요소만 선택적으로 추가/제거/교체하는 "재해석 반복 작업"의 기반으로 실사용 가능. 산출물:
  `Floating_islands_with_mechanical..._29852ce3.png`(NB3 원본), `Floating_islands_with_mechanical
  ..._954ac653.png`(선택적 수정본). **How to apply**: 모델을 NB2.1(포토리얼+페인터리 혼합)과 NB3
  (애니메이션 채색, 선택적 재수정 가능) 중 목적에 맞게 고를 것 — 반복 수정이 필요한 베이스 이미지는
  NB3, 단발성 레퍼런스는 NB2.1도 충분.

  **정정(2026-12-10, 같은 날) — 품질 기준 재설정: "애니메이션 화풍"이 아니라 포토리얼 CGI 렌더였음**:
  성준님이 본인 레퍼런스 라이브러리(`00. 관련 사례(최신 트렌드)/06. 판타지 월드`)의 사진 3장을 제시하며
  "지금 결과물은 수준이 부족하다"고 지적 — 세 장 모두 ①일러스트/페인팅이 아니라 **언리얼엔진/옥테인
  렌더급 포토리얼 완성도**(패널 이음새·재질 반사·창문 개별 색온도까지 실사 수준), ②**작은 항공기/차량으로
  스케일을 증명**하는 구도, ③폭포 물안개·구름층의 **물리적으로 그럴듯한 빛 산란**이 특징. 즉 "일본 SF
  애니메이션 스타일"이라는 원래 표현은 **메커닉/메가스트럭처라는 소재·세계관**을 뜻한 것이었지, 평면적인
  "애니메이션 셀 채색 화풍"을 뜻한 게 아니었음 — 이 오해 때문에 이전 프롬프트의 "anime key visuals",
  "painterly" 류 단어가 결과물을 평면적 일러스트 쪽으로 밀어붙인 것으로 진단. **수정 프롬프트**: "anime
  key visuals"·"painterly" 전부 제거 → "architectural concept art", "physically-based 3D render
  (Unreal Engine 5 / Octane render quality)", "hyperrealistic visualization", "shot like a real
  architectural visualization render"로 교체. 스케일 증명용으로 "tiny aircraft/transit platforms visible
  for scale"를 명시 문구로 추가. 끝에 명시적 네거티브 "no painterly brushwork, no flat cel-shaded anime
  look"을 추가. NB2.1(사고 수준 높음, 16:9, 2K)로 재생성 → **레퍼런스 수준에 근접한 포토리얼 메가스트럭처
  확보**(구름을 뚫는 타워 군집, 항공기 다수로 스케일 증명, 개별 조명 디테일, 폭포+정글 베이스, 역광
  빛줄기). 산출물: `Megastructure_spires_piercing_cl..._301e22dc_2K.png`. **How to apply**: 이 시리즈의
  화풍 레이어 프롬프트에서 "anime"·"painterly" 단어는 절대 쓰지 말 것 — 메커닉/SF 세계관을 원할 땐
  "architectural concept art"·"physically-based render"·"Unreal Engine/Octane render quality" 같은
  CGI/건축 시각화 어휘를 쓰고, 스케일 증명용 소형 오브젝트(항공기·차량·인물)를 프롬프트에 명시적으로
  포함할 것.

  **재현 테스트 + 감정 전달 2축(2026-12-11)**: 포토리얼 기준이 재현 가능한지 확인하기 위해, 성준님이
  제시한 "감각있는 사람이 감동을 느끼게 하는" 두 상반된 전략으로 각각 1장씩 NB2.1(16:9, 2K)로 재테스트.

  - **A. 현실성 있는 디테일로 발 묶기**: 비현실적 스케일의 메가스트럭처 안에, 사람이 실제로 거주 중임을
    증명하는 아주 평범한 디테일(빨래 줄, 녹슨 양철판, 화분, 김이 나는 노점, 손글씨 간판, 서 있는 사람)을
    중간 높이 발코니/통로에 배치 — 스케일의 비현실성과 디테일의 현실성이 충돌하며 "설마 이거 진짜 아니야?"
    하는 순간을 만드는 전략. 결과물(`Megastructure_featuring_human_life_ac72b86a_2K.png`)이 의도를 정확히
    구현 — 빨래·화분·스팀 나는 노점·사람 실루엣까지 전부 포토리얼 질감으로 표현됨.
  - **B. 완전한 무중력 초현실**: 전체는 물리적으로 정상이되, 구조물 일부(다리/플랫폼 파편)만 지지대 없이
    허공에 완전히 정지한 채 떠 있고 클라우드 위로 선명한 그림자를 드리우는 — "말이 안 되는데 눈을 뗄 수
    없는" 전략. 결과물(`Futuristic_megastructure_hoverin..._e24992ff_2K.png`)에서 부유하는 구조물 파편·
    잔해·그림자까지 모두 성공적으로 구현. 다만 "물이 위로 흐른다"는 지시는 폭포가 비스듬히 휘어지는
    정도로만 반영되어, 완전한 역중력 수류 효과를 원하면 문구를 더 직접적으로("water defying gravity,
    flowing straight upward like a reverse waterfall") 강화할 필요가 있음.

  **결론**: 포토리얼 CGI 렌더 품질 기준은 일회성이 아니라 **반복 재현 가능**함이 확인됨 — "anime"·
  "painterly" 제거 + CGI 렌더 어휘 + 스케일 증명 소품이라는 공식에, 감정 전략(그라운딩 디테일 vs
  물리 법칙 위반)을 레이어로 얹으면 매번 의도한 결과가 나옴. **How to apply**: 이후 이 시리즈에서
  "경이로움"을 노릴 때는 이 두 전략 중 하나(또는 혼합)를 프롬프트에 명시적 지시문으로 넣을 것 — ①
  인간 스케일의 생활감 디테일을 특정 위치에 배치하는 지시, 또는 ② "그 외 전부는 물리적으로 정상, 단
  하나의 요소만 명확히 불가능"이라는 식으로 범위를 좁힌 반중력 지시. 두 전략을 뭉뚱그려 넣으면 효과가
  희석되므로 한 장에는 하나씩 집중하는 편이 낫다는 것이 이번 테스트로 확인됨.

  **시리즈 연출 구조 — "접근-무대화"(Approach-to-Stage) 2단 문법(2026-12-13)**: 성준님이 "원경에서
  고속비행으로 목적지 도달 → 그 목적지가 배경이 되어 사건·조우가 이어지는" 멀티에피소드 시리즈를
  구상, A(연속샷)/B(컷시퀀스) 혼합으로 결론. 구조:

  1. **접근(연속 샷)**: 원경 와이드 → 고속 비행 → 목적지 도달까지 카메라가 끊기지 않는 하나의 흐름
     (Flow 비디오 생성, 기존 "연속비행" 카메라 문법 적용).
  2. **무대화(컷 시퀀스)**: 도착한 목적지가 "배경"이 되고, 그 안에서 전개되는 사건들을 나노바나나 3의
     **부분 수정("수정" 기능)으로 특정 구역만 반복 세밀화**해가며 — 세밀화된 구역마다 줌인하여 "사건의
     현장"으로 포착. 리듬은 **줌인(사건·조우, 움직임 과격) ↔ 줌아웃(여백+원경의 잔잔한 움직임으로 완화)**을
     번갈아, 주제마다 고유하게 설계.

  **핵심 포인트**: 배경이 그냥 배경이 아니라 — 같은 단일 베이스 이미지를 유지한 채 NB3로 구역별 디테일을
  쌓아가며, 그 구역들이 카메라가 줌인할 때마다 서사의 발생 지점으로 기능하게 만드는 것. 베이스 이미지의
  일관성(동일 지형·구도)은 유지하되, 사건이 벌어지는 구역만 선택적으로 교체/추가.

  **파일럿 테스트 결과(2026-12-13)**: 기존 확보한 `Megastructure_featuring_human_life`(그라운딩 전략 A)를
  단일 무대 배경으로 NB3 "수정" 기능을 2회 연속 적용(첫 수정 결과물 위에 두 번째 수정을 다시 적용 — 각
  수정은 "그 외 전부 동일 유지" 지시로 베이스를 보존) —
  ①발코니에 두 번째 인물이 다가와 노점 상인과 조우하는 장면, ②중경 하부 통로에서 정비공이 로프에
  매달려 스파크 튀는 배관을 수리하는 장면. 두 사건 모두 베이스 이미지(메가스트럭처·폭포·항공기·조명)를
  그대로 유지한 채 성공적으로 추가됨 — **"같은 무대, 다른 구역을 반복 세밀화"** 방식이 실제로 작동함을
  확인. 와이드(전체 확립)→줌인①(조우)→와이드(완화)→줌인②(정비사건)→와이드(엔딩) 5컷 리듬 뼈대를
  완성(`pilot_rhythm_strip.png`). 산출물: `Megastructure_featuring_human_life_2c7b0ae1.png`(최종,
  두 사건 모두 포함), 줌인 크롭 `pilot_zoomin_1_encounter.png`·`pilot_zoomin_2_maintenance.png`.

  **주의사항**: NB3 2K+사고수준 높음 수정 1건당 약 40~60초 소요(기존 생성보다 느림) — 여러 수정을
  순차 적용할 때 대기시간 누적 고려할 것. 또한 Flow UI에서 다운로드 직후 바로 메뉴를 다시 열어 클릭하면
  이전 버전이 다운로드될 수 있어(현재 선택된 미디어 상태 확인 없이 연속 다운로드 시 발생), **다운로드
  전 반드시 화면에 표시된 이미지가 의도한 최신 버전인지 줌으로 확인**할 것 — 실제로 이번 세션에서
  1회 오다운로드(이전 버전) 발생 후 재확인으로 정정.

  **How to apply**: 새 에피소드/주제를 기획할 때 ①접근 구간의 카메라 문법(원경→속도감), ②무대가 될
  단일 베이스 이미지(포토리얼 CGI 메가스트럭처 공식 적용), ③그 안에서 NB3로 세밀화할 구역들(각각이
  사건/조우), ④줌인-줌아웃 리듬 설계(사건당 1쌍) 순서로 설계할 것. 줌인 구역은 A(그라운딩 현실감)와
  B(반중력 초현실) 전략을 섞어 배치해도 됨 — 단, [[project_flow_style_reinterpretation_layers_2026_12_10]]에서
  확인했듯 한 샷에는 하나의 전략만 집중할 것.

  **외부 레퍼런스 — 동일 컨셉의 실제 인스타 계정 3종(2026-12-14)**: 성준님이 "거대 배경을 구현하는
  영상이 인상깊었다"며 공유. 모두 이 프레임워크를 뒷받침하는 사례:
  - **metronovon** (검증계정) — 사막 위 거대한 탑 하나가 무대. 캡션이 1인칭 내레이션으로 "터빈 샤프트가
    서로 다른 속도로 돌며 도시를 밝힌다 / 누군가는 배를 타러 서두르고, 어떤 여행자는 낙타 옆에서 걷는다
    — 각자 자기 속도로 밤을 맞이한다"고 묘사 — **한 배경 안 여러 속도의 동시다발 움직임**을 정확히
    언어화한 사례. "Part of an ongoing sci-fi story about futures yet to be written"라고 지속
    시리즈임을 명시. 같은 포스트의 2번째 슬라이드는 **같은 배경을 조종석 내부 POV로 재구성**한 샷 —
    탈것 내부(근경)+창 밖 무대(원경)를 한 프레임에 결합하는 구도.
  - **aifictional** — 격납고 안 거대 우주선+왜소한 인물 스케일 대비 멀티 디자인 캐러셀. 그라운딩
    현실감 전략(위 A)과 동일 원리를 "비교 전시" 포맷으로 반복.
  - **ash.ember.anim** (#AshAndEmber 세계관 시리즈) — 창문 너머로 거대 얼음 견인선을 바라보는 정적 POV,
    캐릭터가 창가에 앉아 "한숨 돌리며 책을 마저 읽는다"는 생활감 있는 1인칭 캡션.

  **How to apply (추가)**: 캡션 작성 시 "지금 이 순간 배경 속에서 벌어지는 여러 사건을 1인칭으로 짧게
  나열 + 열린 질문으로 마무리" 패턴을 참고할 것(metronovon 식). 또한 "접근" 연속샷 자체를 탈것 내부
  POV(조종석/창문)로 설계하면 근경(캐릭터·조작패널)과 원경(무대 배경)을 자연스럽게 한 프레임에
  결합할 수 있음 — 무대화 단계의 줌인 샷뿐 아니라 접근 단계에도 적용 가능한 구도.

  **깊이감·원근 표현 차이 + 원경 조밀 디테일(2026-12-14, 아직 테스트 대기)**: 성준님이 위 3개 레퍼런스를
  보며 "아득한 깊이감(원근에 따른 표현차이)"과 "원경의 조밀한 상세표현"을 이 시리즈에도 재구현하고
  싶다고 요청. 이는 일반적인 공기원근법(먼 것일수록 흐려지고 디테일이 사라지는 효과)과는 결이 다름 —
  레퍼런스(특히 metronovon 탑)는 **원경도 디테일 밀도는 유지한 채, 색/대비/채도만 거리에 따라 달라지는**
  쪽에 가까움(근경은 선명·고대비, 원경은 약한 안개·desaturation+쿨톤이되 구조물의 미세 디테일—창문·
  배관·조명 하나하나—은 여전히 식별 가능).

  **프롬프트 어휘 제안**:
  - 깊이 레이어를 근경(foreground)/중경(midground)/원경(background) 3단으로 나눠 **각각 별도 문장**으로
    묘사 — 한 문장에 뭉뚱그리면 NB가 레이어를 혼동하거나 원경을 뭉개버릴 위험이 큼.
  - 원경 depth cue: "subtle atmospheric haze and desaturation with distance, cooler color
    temperature in far planes" 류 문구.
  - 단, 그 직후 반드시 디테일 밀도 유지 지시를 짝으로 넣을 것: "even at great distance, background
    structures retain dense micro-detail — individual windows, pipes, lights, and architectural
    seams remain visible" — 이게 없으면 공기원근법 문구만으로 원경이 흐릿한 실루엣으로 단순화될 위험.
  - 추가 어휘 후보: "deep atmospheric perspective", "multi-plane depth", "matte painting precision
    at every depth layer", "parallax-rich layered depth".

  **How to apply**: 베이스 이미지 프롬프트를 쓸 때 근/중/원경 3단을 각각 문단으로 분리하고, 원경 문단에
  "색/대비로 깊이감을 주되 디테일은 뭉개지 않는다"는 지시를 한 쌍으로 넣을 것 — 스케일 증명용 소형
  오브젝트(항공기·인물)도 원경 디테일의 일부로 배치하면 깊이감과 스케일 증명을 동시에 노릴 수 있음.

  **실측 테스트(2026-12-14)** — 같은 세션에, 성준님이 기존 사막 메가타워 테스트 산출물
  (`flow_style_test_desert_megatower_1797238397848.jpg`)을 지적: "녹슨 느낌의 칙칙한 배관, 요철
  많은 표면"으로 구식 공장 느낌이 강하다는 피드백. metronovon 레퍼런스 스크린샷(`스크린샷 2026-12-14
  181107.jpg`, 매끈한 백색 외관+조밀한 창문격자)의 느낌을 살려 재시도 요청. 위 깊이감 기법 + "no exposed
  rusty steel truss scaffolding, no visible exterior pipework, no corroded/grimy metal surfaces, no
  industrial refinery aesthetic" 네거티브를 추가한 영문 프롬프트로 NB2.1(사고 수준 높음, 16:9, 2K)
  재생성 → **3개 산출물 중 2개는 목표 달성**: 매끈한 단일 외관+조밀한 창문격자(외부 철골/배관 노출
  없음), 탑 상부로 갈수록 색이 옅어지고 쿨톤으로 변하면서도 창문 디테일이 상당히 먼 거리까지 식별
  가능(공기원근법+디테일 유지 동시 구현 확인). **단 1개는 여전히 베이스 부분에 노출된 X자 트러스+사다리
  구조로 회귀** — 네거티브 프롬프트가 100% 일관되게 지켜지지는 않음(약 2/3 성공률). 부수적으로 Flow
  입력창에 빈 줄 포함 멀티패러그래프를 타이핑하자 x1 설정에도 3건이 한꺼번에 제출된 현상 발견(NB2.1은
  0크레딧이라 피해 없음, [[feedback_flow_prompt_box_blank_line_multisubmit_2026_12_14]] 참고).
  **How to apply (갱신)**: "no exposed rusty steel truss/scaffolding" 류 네거티브는 효과가 있지만
  보장되지 않으므로, 여러 장 생성 후 베이스 외관이 매끈한 것만 골라 쓸 것 — 한 장만 생성해 바로 확정
  짓지 말고 최소 2~3장 비교할 것.

  **보완 테스트 — 근/중/원경에 "스토리"를 심기(2026-12-14)**: 위 결과(메가타워 단독+낙타 행렬)를 보고
  성준님이 "주변 인프라 없이 건물 하나 서있는 느낌+낙타행렬만으로는 엉성한 연출"이라고 지적 — 깊이
  레이어 분리는 됐지만 각 레이어에 **서사적 내용**이 없어서 비어 보인다는 것. 프롬프트를 다음과 같이
  보강해 재생성(NB2.1, 사고 수준 높음, 16:9, 2K, x1):
  - **근경**: 낙타 행렬이 막연히 걷는 게 아니라 **목적지(탑 기슭의 체크포인트 성문)로 향하는 중**이고,
    성문 앞엔 이미 다른 여행자·천막·노점이 모여 대기 중 — "이곳이 교역로상 알려진 정류장"이라는 서사.
  - **중경**: 탑 기슭 주변에 **보조 인프라 군집**(낮은 부속건물, 탑으로 연결되는 구름다리/통로, 소형
    항공기가 정박한 플랫폼, 화물 상자, 작은 조명들)을 배치해 "탑 혼자가 아니라 그 발치에 작은 정착지가
    딸려있다"는 느낌을 명시.
  - **원경**: 같은 디자인의 **자매 타워 2~3개**가 흐린 안개 속에 희미하게 보여 "더 넓은 네트워크의 일부"
    임을 암시 + 서로 다른 고도·거리에서 움직이는 소형 항공기 여러 대(metronovon식 동시다발 움직임).
  - 네거티브에 "not an isolated single building with empty surroundings" 추가.

  **결과**: 의도 그대로 구현 — 근경(성문 앞 대기 중인 사람들·천막·낙타 행렬), 중경(탑 기슭의 부속건물·
  벽·작은 항공기 플랫폼·옆에 보이는 보조 타워), 원경(흐릿하지만 식별되는 자매 타워 2개+여러 고도의
  소형 항공기, 탑 외관은 매끈한 조밀 창문격자 유지, 트러스/배관 노출 없음)이 한 프레임에 자연스럽게
  공존. **결론**: 깊이 레이어 분리(색/디테일)만으로는 부족하고, **레이어마다 서사적 기능**(근경=도착
  중인 사람 이야기, 중경=정착지라는 공간 맥락, 원경=세계관 스케일의 네트워크)을 명시적으로 지정해야
  "연출이 엉성하지 않은" 장면이 됨. **How to apply**: 이후 베이스 이미지 프롬프트를 쓸 때 근/중/원경
  3단 분리에 그치지 말고, 각 레이어에 "지금 무슨 일이 벌어지고 있는지/무엇이 존재하는지"를 한 문장씩
  반드시 채울 것 — 특히 중경(보조 인프라)과 원경(네트워크 암시)을 비워두면 "건물 하나 덩그러니" 인상이
  됨.

  **추가 보정 — 비율+지상 교통수단(2026-12-14)**: 성준님이 위 결과에 "컨셉은 잘 보이나, 타워 비율상
  16:9보다 3:2 구도가 낫겠고, 지상 교통수단(차량) 1~2기가 더 있으면 효과적"이라고 코멘트. 비율을
  3:2로 바꾸고, 근경 문단에 "one or two rugged all-terrain ground vehicles parked near the gate
  among the travelers" 한 문장을 추가해 재생성(NB2.1, 높음, 3:2, 2K, x1) → 3:2로 타워의 수직감이
  살아나고, 성문 앞 노점 옆에 오프로드 버기 2대가 자연스럽게 배치됨 — 의도대로 구현 확인. **How to
  apply**: 수직성이 강조되는 메가스트럭처 구도엔 16:9보다 3:2가 더 유리할 수 있음(사진 매체 느낌과도
  맞음) — 피사체 비율에 맞춰 종횡비를 먼저 점검할 것. 또한 근경의 "생활감" 요소에 탈것(지상 차량)도
  낙타/인물과 함께 섞어 넣으면 시대/세계관의 혼성감(전통 교역수단+SF 차량 공존)이 더해져 설득력이
  높아짐.

  **무대화 2차 파일럿 — 이 베이스로 사건 2비트 완성(2026-12-14)**: 위 3:2+지상차량 확정 베이스를
  "무대"로 삼아 NB3(2K, 사고 수준 높음) "수정"을 2회 연속 적용(각 회차 "그 외 전부 동일 유지" 명시) —
  ①성문 앞에서 두 번째 상인이 다가와 도착한 캐러밴 대장과 악수하며 조우하는 장면, ②중경 항공기
  플랫폼에서 정비공이 리프트에 올라 기체를 수리하며 스파크+연기가 나는 장면. 두 사건 모두 베이스(타워·
  자매타워·지상차량·성문·천막)를 그대로 유지한 채 성공적으로 추가됨 — 12/13 파일럿과 동일한 "같은
  무대, 다른 구역을 반복 세밀화" 패턴이 이번 "깊이감+서사 레이어" 베이스에서도 그대로 작동함을 재확인.
  **How to apply**: NB3 선택적 수정 시 모델 전환(NB2.1→NB3) 후 설정(2K·높음)이 같은 세션 내 다음
  수정에도 유지되는 것을 확인 — 매번 재설정할 필요 없음. 단, 이미지를 클릭해 생기는 "오브젝트 선택"
  박스(펜/패턴/팔레트/삭제 아이콘)는 원치 않는 삭제로 이어질 수 있으니 쓰지 말고, 항상 하단의 일반
  "어떤 내용을 변경하려 하시나요?" 텍스트 입력창에 자연어로 구역을 지정할 것.

  **수직 색보정 대비 — 사막(흙빛) ↔ 타워 중상층(블루/빛)(2026-12-14)**: 사용자가 "사막·저층=흙빛,
  건물 중상층=블루/빛의 대비, 색상 그라데이션으로 삭막함↔최신시설 내부의 감정 대비를 연출"하자고 제안.
  위 2비트 완성 베이스에 NB3 "수정"으로 **전역 색보정 전용 지시**를 1회 적용 — "레이아웃·오브젝트·인물은
  그대로, 지상/저층은 흙빛(dusty sun-baked earth tone)·타워 중간 높이부터 위로 갈수록 쿨블루+인공광
  (crisp sci-fi blue-white)으로 점진 전환, 바닥부터 꼭대기까지 하나의 연속된 그라데이션"만 지정(구역
  편집이 아니라 이미지 전체 대상 색보정 지시였다는 점이 기존 "구역 세밀화" 편집과 다름). 결과: 1회
  시도로 성공 — 저층(캐러밴·성문·차량·천막)은 흙빛 그대로, 타워 중상층은 하늘까지 쿨블루로 자연스럽게
  전환, 창문 조명이 차갑게 빛나며 "삭막한 지상 ↔ 첨단 시설" 대비가 뚜렷해짐. 레이아웃·오브젝트는 전부
  유지됨(줌 확인).
  **How to apply**: NB3 "수정"은 구역 지정 편집뿐 아니라, "레이아웃/오브젝트는 그대로, 색보정·조명만
  이러이러하게 바꿔라"는 식의 **전역 색보정 전용 지시**에도 그대로 쓸 수 있다 — 구역을 말하지 않고
  "전체 이미지에 걸친"(across the whole image) 변화라고 명시하면 됨. 수직 방향의 감정적 대비(예:
  지상=삭막, 상층=첨단)를 주고 싶을 때는 색상 온도(warm earth ↔ cool blue)와 광원(자연광 haze ↔
  인공조명 glow)을 높이에 따라 명시적으로 교차시키는 어휘가 유효.

  **완성도 보정 2종 — 사건 가독성 강화 + 시네마틱 분위기(2026-12-14)**: 사용자가 "무대 베이스를 더
  다듬어 완성도를 최대한 높이자"고 요청. 완성 베이스를 줌으로 전수 점검한 결과 두 가지 약점 발견: ①
  항공기 정비 사건(스파크·연기·정비공)이 색보정 패스 이후 너무 작고 흐릿해져 스토리 비트로 거의 안
  읽힘, ② 전체적으로 대기 디테일(흙먼지, 빛줄기)이 없어 평면적. NB3 "수정"으로 순차 보완:
  ①"정비 사건을 더 밝고 또렷하게(orange-white 스파크, 회색 연기, 정비공 명확히)" 지시 → 성공, 줌
  확인 결과 스파크·연기·정비공이 뚜렷한 포컬 디테일로 보임. ②"캐러밴·차량 발밑에 옅은 흙먼지 궤적 +
  타워 사이 하늘에 부드러운 빛줄기(god ray) 추가, 레이아웃·기존 사건·색보정은 그대로" 지시 → 성공,
  낙타·버기카 뒤로 은은한 먼지, 하늘에 빛줄기 생김. 두 보정 모두 기존 요소(타워·자매타워·성문·캐러밴·
  차량·정비사건·색보정) 전부 유지됨(줌 전수 확인).
  **How to apply**: "완성도를 높이자"는 막연한 요청을 받으면, 먼저 완성 이미지를 구역별로 줌 점검해
  "약해진/안 읽히는 디테일"과 "없는 분위기 요소"를 구체적으로 짚어낸 뒤 각각 한 번의 NB3 지시로
  보완하는 방식이 효과적 — 여러 차례 연속 편집(사건 추가→색보정→사건 보강→분위기 보정) 후에는 초반
  사건이 이후 패스에 묻혀 약해질 수 있으니, 매 편집 후 줌으로 기존 사건들이 여전히 또렷한지 재확인할 것.

  **무대 베이스 확정 + 다운로드(2026-12-21)**: 위 완성도 보정까지 끝난 버전을 "무대" 최종본으로 확정,
  Flow에서 2K PNG로 다운로드 완료(`C:\Users\user\Downloads\Caravan_approaches_futuristic_de…_e8876ac5.png`,
  2480×1664) — 다운로드 즉시 화면 표시 버전과 픽셀 단위로 동일한지 재확인함
  ([[feedback_verify_flow_download_matches_displayed_version_2026_12_13]] 원칙 적용).

  **외부 레퍼런스 — SF 메가스트럭처 연출영상 카메라문법(2026-12-21)**: 사용자가 로컬 Instagram 레퍼런스
  영상을 공유, watch 스킬(Gemini)로 분석. 카메라 무브먼트 시퀀스: 공중 슬로우 전진+패닝(오프닝, 스케일
  각인) → 수평 사이드 트래킹(인물 동선) → 디테일 푸시인/슬로우줌(반전 순간) → 다층 레이어 트래킹(전경에
  구조물 걸치고 측면 추적) → 로우앵글 그라운드 트래킹(속도감) → 달리아웃 후 1점투시 고정(긴장 조성).
  조명은 황혼 역광+렌즈 플레어, 지상=웜톤/실내·인공광=쿨톤 대비 — 이미 적용한 "사막 흙빛↔타워 쿨블루"
  수직 색보정과 동일 원리의 실사례로 확인됨. 세계관 장치로 "첨단기술(타워·셔틀) vs 원시노동(지상 인력)"
  계급 대비, 신체변조 반전 컷, 프레임인프레임+증기로 긴장감 고조 등을 사용.
  **How to apply**: 이 무브먼트 시퀀스(전진패닝→사이드트래킹→디테일푸시인→로우앵글→달리아웃+1점투시)는
  "접근-무대화"의 줄 리듬 스틸 크롭 설계에 그대로 템플릿으로 재사용 가능 — 다음 단계(리듬 스틸 크롭)에서
  이 순서를 참고해 줌인/줌아웃 비트를 배치할 것. 상세 카탈로그는
  [[reference_sf_megastructure_camera_grammar_video_2026_12_21]] 참고.

  **리듬 스틸 5컷 크롭 완료(2026-12-21)**: 위 확정 무대 베이스(2480×1664 PNG)에서 Python/PIL로 분할
  크롭(비율 기준 박스 좌표) 생성, 각 컷을 다시 읽어 프레이밍 확인 — `C:\Users\user\Downloads\stage_rhythm_cuts\`
  에 5개 PNG 저장: ①cut1_wide_establishing(줌아웃·오프닝, 풀샷) ②cut2_gate_handshake_zoomin(줌인·
  사건①, 성문 앞 악수) ③cut5_gate_onepoint(줌아웃·긴장전환, 성문 1점투시 너머 공간감) ④cut3_maintenance_pushin
  (줌인·사건②, 정비 스파크/정비공) ⑤cut4_scale_contrast_vertical(줌아웃·스케일감, 세로 9:16 가능,
  타워 최상단~낙타까지 수직 한 컷). 추천 컷 순서: ①→②→③→④→⑤ (줌아웃→줌인→줌아웃/긴장→줌인→줌아웃
  패턴, 레퍼런스 영상의 전진패닝→사이드트래킹→달리아웃1점투시→디테일푸시인→스케일대비 문법 반영).
  **How to apply**: 무대 하나로 리듬 스틸을 만들 때는 브라우저 줌으로 미리 프레이밍만 확인하고, 실제
  배포용 크롭 파일은 Python/PIL로 원본 다운로드본에서 직접 잘라 저장하는 편이 Flow UI 줌 스크린샷보다
  해상도·화질이 보존됨(원본 2480×1664 그대로 크롭됨). 비율 기준(0~1 fraction) 박스로 지정하면 해상도가
  달라져도 같은 스크립트를 재사용 가능.

  **스토리 적용 + 2에피소드 분기 확정(2026-12-21)**: 위 5컷 리듬 스틸로 "이 장면들로 스토리를 만들 수
  있나" 질문에 "관문"(가제) 트리트먼트로 응답 — ①③⑤(와이드/긴장/스케일)를 액자 삼아 ②(성문 악수=재회,
  느린 감정선)와 ④(정비=긴급 기술 사건, 빠른 긴장선)가 같은 시간·다른 속도로 동시 진행되는 구조
  (metronovon식 "동시-다른속도 사건" 기법, 이전 세션 외부 레퍼런스 재적용). 사용자가 이 두 갈래를 한
  무대에 압축하지 않고 **각각 별도 에피소드로 확장**하기로 결정.

  - **에피소드 A — "재회"(가제)**: 스테이지 포커스 = 성문 앞 광장(cut2/cut5 구역). 톤 = 웜/인간적.
    카메라 리듬(레퍼런스 무브먼트 시퀀스 전체 재사용): 공중 전진패닝(캐러밴이 성문에 다가서는 와이드)
    → 사이드트래킹(대장이 인파를 헤치고 앞으로) → 디테일 푸시인(손을 맞잡는 순간, 표정) → 다층 레이어
    트래킹(주변 인파·낙타가 전경에 걸치며 둘을 따라감) → 달리아웃+1점투시(성문 너머로 함께 걸어 들어가며
    안쪽에 먼저 온 이들의 실루엣이 드러남). 관계(재회/빚 청산/임무 보고 등)는 대사 없이 행동·소품으로만
    암시.
  - **에피소드 B — "정비"(가제)**: 스테이지 포커스 = 착륙 플랫폼(cut3/cut4 구역). 톤 = 쿨블루/긴장.
    카메라 리듬: 수직 스케일 와이드(타워 최상단~작은 기체, 거대함 강조) → 로우앵글 그라운드 트래킹(크루가
    플랫폼으로 뛰어오는 속도감) → 디테일 푸시인(스파크·연기·정비공의 손) → 다층 레이어 트래킹(다른 크루·
    장비가 전경에 겹치며 긴박감) → 달리아웃(수리 완료 직후, 출발 신호/경보 같은 무언가가 울리는 순간을
    멀리서 포착). "왜 급한가"는 환경 디테일(깜빡이는 경고등, 모여드는 크루 수)로만 암시.

  공통 설계: 두 에피소드 모두 "접근(연속 비행 샷)+무대화(컷 시퀀스)" 구조를 유지하되, 같은 무대(동일
  메가타워)를 다른 접근 경로/고도로 들어와 다른 구역에 줌인하는 방식으로 세계관 일관성과 에피소드
  차별화를 동시에 확보. 자막·내레이션 없이 비주얼 연출만으로 상황을 설명하는 원칙(전역 지침)을 그대로
  적용.

  **How to apply**: 한 무대에서 "다른 속도의 동시 사건" 2개가 나오면, 리듬 스틸 하나에 압축하기보다
  각 사건을 별도 에피소드로 분리하는 쪽이 레퍼런스의 5박자 카메라 문법을 사건마다 온전히 적용할 수 있어
  서사 밀도가 높아짐 — 다음에 비슷한 "한 무대, 여러 동시 사건" 구도가 나오면 압축보다 분기부터 검토할 것.

  **에피소드 A("재회") 1차 제작 — 클로즈업 품질감사 + 재생성(2026-12-21)**: "재회"를 먼저 제작하기로
  결정, 영상화 전 이미지 세팅 단계로 cut1/cut2/cut5를 Python/PIL로 실제 픽셀 단위까지 타이트하게
  크롭해 품질 감사 수행. **cut2(성문 악수)에서 치명적 문제 2건 발견**: ①손을 맞잡는 지점의 실제 원본
  해상도가 약 173×150px에 불과해 클로즈업 푸시인에 못 쓸 수준으로 뭉개짐 ②청록 로브 인물이 카메라에
  등/후드만 보여 표정이 전혀 안 드러남(재회의 감정선에 치명적). 기존 크롭을 업스케일하는 대신, Flow에서
  동일 무대·동일 인물·동일 색보정을 유지한 채 "이 핸드셰이크 지점을 클로즈업 푸시인으로 재구성, 손가락이
  또렷하게 보이도록, 청록 로브 인물은 고개를 살짝 카메라 쪽으로 돌려 얼굴 일부가 보이게" 지시하는 **새
  NB3 생성**(기존 수정이 아니라 재구성/리프레이밍 요청)으로 교체 — 1회 시도로 성공: 양쪽 얼굴 모두
  표정이 선명하게 보이고, 손 그립도 해부학적으로 정확하게 나옴. 2K 다운로드 후
  `C:\Users\user\Downloads\episode_A_reunion\cut2_gate_handshake_closeup_v2.png`로 저장, 원본과 픽셀
  단위로 동일 확인.
  **How to apply**: NB3의 "수정"은 보통 기존 구도 안에서의 추가/보정이지만, "이 장면을 클로즈업
  푸시인으로 재구성해줘"처럼 **카메라 프레이밍 자체를 바꾸는 지시**도 한 번에 성공할 수 있다 — 리듬
  스틸을 크롭이 아니라 블러/저해상도/표정부재 문제로 못 쓸 때는, 업스케일 대신 같은 세계관·인물·색감을
  유지 지시와 함께 새로 재구성 생성을 시도할 것. 영상 제작 전에는 리듬 스틸 전체를 실제 픽셀 크기로
  검수(해상도 + 해부학 + 표정/정보 전달력)하는 것을 표준 절차로 삼을 것.

  **"접근" 샷 1차 제작 — 극원경 시작 프레임 + 전진/하강 영상(2026-12-21)**: 이 프로젝트에서 "접근-무대화"
  구조 중 "접근(연속 비행 샷)"을 처음으로 실제 생성. 동일 무대(cut1 베이스)를 NB3로 **정반대 방향
  리프레이밍**(클로즈업과 같은 기법, 방향만 줌아웃) 요청해 "초고고도 항공뷰 — 타워는 지평선 위 작은
  실루엣, 캐러밴은 사구 사이 가느다란 점의 행렬" 형태의 시작 프레임을 1회 생성 성공. 이 프레임에
  "애니메이션"(동영상·720p·8초, 모델: Omni 1.2 Flash)으로 "슬로우 전진+점진적 하강, 캐러밴 방향을
  따라, 타워가 서서히 커짐, 급격한 컷/줌 없음" 지시 → 1회 생성 성공. ffmpeg로 1fps 프레임 추출해 비교한
  결과, 8초 동안 타워가 실제로 조금씩 커지고 중앙으로 이동하며 전경의 캐러밴이 서서히 프레임 하단 밖으로
  빠져나감 — 진짜 전진+하강 패럴랙스가 걸려 있음을 확인(정지 루프 아님). 다만 8초 끝에도 여전히 매우
  먼 거리라, 무대화 cut1(지상 근접 샷)과는 스케일 격차가 큼 — 둘 사이를 하드컷으로 연결할지, 하강을
  더 이어가는 2번째 접근 세그먼트(이 영상의 마지막 프레임에서 이어서 cut1 근처까지 더 내려오는 것)를
  추가할지는 다음 결정 필요. 저장: `C:\Users\user\Downloads\episode_A_reunion\approach_01_distant_aerial_flyover.mp4`.
  **How to apply**: "접근" 시작 프레임은 무대 베이스를 리프레이밍(줌아웃)해서 만들면 동일 세계관이
  보장됨 — 매번 새로 생성하지 않고 확정 무대에서 파생시킬 것. "애니메이션" 생성 후에는 재생 스크럽이
  아니라 **다운로드 후 ffmpeg로 1fps 프레임 추출 비교**로 실제 카메라 무브먼트 여부를 검증할 것(Flow
  편집기의 타임라인 스크럽 클릭은 신뢰할 수 없고 0초/끝 지점으로 튐).

  **"접근" 샷 2차 제작 — Flow "연장"(Extend)으로 속도감 있는 근접 세그먼트 추가(2026-12-21)**: 위
  1차 접근 영상(8초, 끝까지 극원경)의 스케일 격차 문제를 Flow 편집기 자체의 **"연장"(Extend)** 기능으로
  해결. 타임라인에서 클립 끝의 "+"를 누르면 "클립 추가"(새 소스)와 "연장"(기존 클립의 마지막 프레임에서
  이어서 생성, 같은 씬으로 취급됨) 두 옵션이 나오는데, 후자를 선택하면 새 시작 프레임을 따로 준비할
  필요 없이 그대로 이어 붙는다. 길이는 슬라이더로 4~10초 사이 조절 가능(6초=18크레딧 선택). 프롬프트:
  "카메라가 급격히 가속하며 전진, 지평선의 타워까지 거리를 빠르게 좁힘, 사구 능선이 빠르게 스쳐 지나가며
  속도감/모션블러, 계속 하강하며 타워가 훨씬 크고 선명해짐, 자매 타워들이 보이기 시작, 동일 세계관·색감
  유지, 같은 접근 비행의 연속이지 새 장면이 아님"(영어 1문단, 공백줄 없이) → 1회 생성 성공. 결과: 총
  14초 영상이 되었고, 8초 지점(극원경 실루엣)→11초(타워 전체 윤곽 선명, 자매탑 보임)→14초(타워 단지
  정면 근접, 진입로/성문까지 보일 정도)로 ffmpeg 1fps 프레임 비교에서 뚜렷한 가속+근접 패럴랙스 확인.
  14초 끝 프레임이 거의 지상 근접 샷에 가까워져 무대화 cut1과의 스케일 격차가 사실상 해소됨. 저장:
  `C:\Users\user\Downloads\episode_A_reunion\approach_02_speed_closein_full14s.mp4`(1차+2차 세그먼트가
  하나로 합쳐진 14초 전체본).
  **How to apply**: Flow에서 기존 생성 영상에 카메라 무브먼트를 이어가거나 스케일/거리를 더 좁히고
  싶을 때는 새 이미지로 재생성하지 말고 타임라인의 "+" → **"연장"**을 우선 시도할 것 — 시작 프레임
  연속성이 자동 보장되고 세계관 드리프트 위험이 없다. "클립 추가"는 별도 소스/장면 전환이 필요할 때만.

  **"접근" 샷 재설계 — 시작+종료 프레임 동시 지정으로 근본 해결(2026-12-21)**: 2차 세그먼트(위 항목)를
  성준님이 검수하면서 두 가지 문제를 지적: ①"급가속" 프롬프트는 출격/전투기 상황에나 맞는 수식어이고,
  실제로는 근경일수록 패럴랙스 효과만으로 체감 속도가 자연히 올라가므로 불필요했음. ②더 결정적으로,
  "스케일 격차를 해소했다"고 판단했던 2차 세그먼트의 도착 프레임이 **cut1과 완전히 다른 타워 디자인**
  (단일 거대 원뿔 타워+성벽+성문+활주로 vs 금속 타워 5개 클러스터, 성문 없음)이었음 — 원인은 1차
  접근샷의 시작 프레임이 "실루엣만 보이는 극원경"이라 구체적 디자인 정보가 없었고, "연장"은 직전
  프레임과의 연속성만 보장할 뿐 확정 무대 디자인 자체를 참조하지 않아서, 근접하는 동안 모델이 타워를
  통째로 "새로 지어낸" 것. 성준님 피드백: "컷마다 시작→도착 이미지를 제대로 세팅하면 된다 — 물 흐르듯
  이어지는 연출이 아니라면 장면전환까지 고려해 시작/끝 이미지를 만들고, 연출되는 시간소요를 판단해
  컷별 생성시간을 설정하라."
  **해결**: Flow 생성 패널 하단 "동영상" 모드에 숨어있던 **"프레임"**(소재 탭 옆) 서브모드를 사용 —
  "시작"/"종료" 이미지를 각각 지정하고 그 사이를 보간(interpolate)하는 기능. 시작 = 1차 접근샷에 쓴
  극원경 이미지(라이브러리에 이미 있음, 재업로드 불필요), 종료 = **cut1과 사실상 동일한, 이미 확정된
  타워+성문+활주로+캐러밴 디자인의 라이브러리 이미지**(cut1 생성 당시의 소스 애셋)를 그대로 사용 —
  도착 디자인이 100% 확정 설계와 일치하도록 강제. 길이는 "프레임" 모드의 최대값인 10초로 설정(이
  정도 거리를 압축해 보여주는 연출적 선택). 프롬프트는 "급가속" 대신 "일정한 속도로 꾸준히 하강,
  근접할수록 지나가는 사구가 자연히 빠르게 보이며 패럴랙스만으로 속도감 발생, 극적인 가속/출격이
  아니라 차분하고 확신에 찬 도착"으로 서술. 결과: ffmpeg 2fps 프레임 비교에서 0.5초(극원경 실루엣)→
  5초(타워 전체 윤곽, 성문·활주로 식별 가능)→7.5초(세부 디테일 선명)→10초(cut1과 사실상 동일한 구도·
  디자인·색감)로, **드리프트 없이** 타워 디자인이 시종일관 유지됨을 확인. 1차 생성에서 성공. 저장:
  `C:\Users\user\Downloads\episode_A_reunion\approach_final_frame_interpolated_10s.mp4`. 디자인이
  어긋났던 2차 세그먼트는 `DEPRECATED_approach_02_tower_mismatch.mp4`로 보관(참고용, 사용 안 함).
  **How to apply**: "접근" 같이 물 흐르듯 한 장소로 수렴해야 하는 샷은 Flow "동영상" 생성 패널의
  **"프레임"(시작/종료 이미지 보간) 서브모드**를 기본으로 쓸 것 — 도착 디자인을 반드시 이미 확정된
  애셋(무대화 cut의 원본 이미지)으로 지정해 드리프트를 구조적으로 차단한다. "연장"(Extend)은 직전
  프레임 연속성만 보장하므로, 목적지 디자인 자체가 중요한 샷(장소에 도착하는 샷)에는 "연장"보다
  "프레임" 모드가 더 안전하다. 또한 카메라 무브먼트를 서술할 때 "가속/급가속" 같은 수식어는 실제
  의도(출격/액션 vs 차분한 도착)와 톤이 맞는지 항상 재확인할 것 — 근접 시 패럴랙스만으로 체감 속도가
  오르는 경우 별도 가속 서술은 불필요하거나 톤을 해칠 수 있다.

  **"접근"→"무대화" 전환 — 중간 '측면 트래킹' 샷을 2단계로 삽입(2026-12-23)**: "접근" 완성 후
  cut1(와이드, 접근 종료 지점)에서 cut2(성문 악수 클로즈업)로 바로 넘어가는지 질문받고 검토한 결과,
  둘 사이에 스케일 점프가 큼(와이드 전신·얼굴 식별 불가 → 특정 두 인물 익스트림 클로즈업)과, 원래
  카메라 문법 설계상 cut1↔cut2 사이에는 하드컷이 아니라 **"측면 트래킹"**(연속 카메라 무브) 비트가
  있었다는 점을 확인. 성준님 지시: 측면 트래킹 중간샷을 먼저 만들어 연속 흐름을 유지하되, 와이드→
  익스트림클로즈업을 한 번에 보간하지 않고 **단계적으로**(cut1→중간점, 중간점→cut2) 적용.
  **중간점 이미지 생성**: NB3 이미지 편집에, cut2(두 인물 디자인: 로프 쥔 후드 청년 + 턴번 두른 노년
  문지기)와 cut1(성채 타워·벽·성문·캐러밴 세계관)을 **동시에 레퍼런스로 첨부**(클립보드 붙여넣기로
  업로드 — 파일 업로드 버튼은 네이티브 OS 다이얼로그라 자동화 불가, 메인 프롬프트 입력창에 이미지를
  Ctrl+V로 붙이면 라이브러리 애셋으로 업로드되면서 즉시 참조로 잡힘)해 "두 캐릭터가 몇 미터 거리를
  두고 서로를 향해 걸어오는, 측면·눈높이 카메라의 미디엄샷(전신, 얼굴 식별 가능, 익스트림클로즈업은
  아님)" 프롬프트로 1회 생성 성공(`Traveler and gatekeeper meeting`, 저장:
  `midpoint_lateral_tracking_meeting.png`) — 캐릭터 디자인·건축·색감 모두 cut1/cut2와 정확히 일치.
  **2단계 영상 생성**: Flow "프레임"(시작/종료) 모드로 ①Stage1: 시작=접근 영상의 실제 마지막 프레임
  (ffmpeg로 추출, cut1과 동일), 종료=중간점 이미지, 프롬프트는 "측면 트래킹, 일정한 속도, 급가속 없음"
  → 1회 성공(`transition_stage1_lateral_tracking_10s.mp4`). ②Stage2: 시작=중간점 이미지, 종료=cut2
  클로즈업, 프롬프트는 "디테일 푸시인, 일정한 속도, 차분한 재회 톤" → 1회 성공
  (`transition_stage2_detail_pushin_10s.mp4`). 두 단계 모두 ffmpeg 2fps 프레임 비교로 시작·중간·종료
  지점에서 드리프트 0, 중간점/cut2와 거의 동일한 합성 확인.
  **How to apply**: 두 확정 디자인(예: 와이드 cut ↔ 클로즈업 cut) 사이의 스케일 격차가 커서 한 번에
  보간하면 모델이 중간 내용을 지어내야 하는 경우, **중간 지점 이미지를 NB3로 먼저 별도 생성**(양쪽
  확정 애셋을 레퍼런스로 동시 첨부)한 뒤, "프레임" 모드를 두 번 나눠 적용할 것 — 각 단계의 시작/종료가
  모두 이미 확정된 애셋이므로 드리프트가 구조적으로 차단된다. Flow 메인 프롬프트 입력창은 클립보드
  이미지 붙여넣기(Ctrl+V)를 지원해 로컬 파일을 업로드하면서 동시에 레퍼런스로 첨부할 수 있다 — "프레임"
  모드의 시작/종료 선택 다이얼로그 자체는 붙여넣기를 지원하지 않으므로, 메인 입력창에 먼저 붙여넣어
  라이브러리 애셋화한 뒤 그 다이얼로그에서 선택하는 2단계 경로를 쓸 것.

## ② 구조적 반전 재료
- **루프 구조** — 끝이 처음과 같아 보이지만 디테일 하나가 달라져 있어 "다시 봄" 유도
- **숨은 메타 리빌** — 직업 에피소드 CUT6 안으로 짚었던 "사실 난 이미 직업이 있지, AI 인플루언서야" 식 정체성 반전
- **분기형** — "너라면?" 두 갈래 결말을 한 영상에 다 보여주기

## ③ 채널 고유 시그널
반복될수록 "이건 서여리다"로 각인되는 요소. [[project_channel_signature_differentiation]] (시그니처 컷·반복 배경기법·오디오 시그널) 3대 축과 직결.

- 매 에피소드 등장하는 고유 SFX (예: 손가락 스냅)
- 고유 오브제 / 고유 컬러
- 고유 카메라 구도 — 보는 즉시 "이 각도다" 인지되는 프레이밍

## ④ 감정적 어택
- **예상 밖의 솔직함** — AI라는 사실을 유머·자기비하로 먼저 치고 나가기 (P01 캡션에서 시도, 반응률 나쁘지 않았음 — reach 7에 댓글 1, 저장은 0이라 완전 검증은 아님)
- **"나만 그런 줄 알았는데"** 류 공감 포맷

## ⑤ 포맷 파격
- 가짜 광고 / 뉴스 패러디
- 일부러 넣은 '글리치'로 믿게 했다가 반전 주기
- 화면분할로 두 모습 동시 노출

---

## ⑥ 엔딩 연속성 훅 (다음편 연결 연출)
**시작**: 2026-10-18, SF_E01~E12 대본 점검 중 성준님 제안 — 엔딩에 "여운 대사"만 바꾸는 것보다
"다음 상황이 이미 진행 중인 듯한 장면/연출"이 훅으로 더 강력하다. 대사가 아니라 **미해결 물리적
사건**을 엔딩에 남기는 쪽이 궁금증 유발력이 큼.

**핵심 원리**: E05_FOODPIC의 기존 엔딩(친구가 어깨 치며 끼어들어 먹방 시작 직전에 컷오프)이
실증 사례. "외부에서 뭔가가 그녀에게 도달하는데, 처리하는 걸 보여주지 않고 끝낸다."

### 장치 5종 (+클린 옵션)
- **0. 클린 엔딩** — 장치 없음, 기존처럼 완전히 닫힌 위로형/펀치라인형. 이것도 선택지 중 하나로
  유지해야 장치 자체가 식상해지지 않음.
- **A. 외부개입 신호** — 알림/벨/진동이 마지막 비트에 울리고 미해결로 페이드. 반응 안 보여줌.
- **B. 디테일 플래시컷** — 0.5초짜리 클로즈업 인서트, 끝까지 못 읽게(블러/짧음) 처리.
- **C. 미완성 행동 컷오프** — 동작이 끝나기 전에 외부개입으로 잘림 (E05 원형).
- **D. 루프/매치컷 반향** — 엔딩 프레이밍이 오프닝을 은근히 반향하되 디테일 하나가 다름.
- **E. 침묵 롱테이크 연장** — 정리 없이 타이밍만 어색하게 길게 늘려 끝.

**배치 규칙** (성준님 제안 — "몇 편 건너 간헐적으로, 패턴 자체를 예측 못 하게"):
① 전체 에피소드의 약 60%에만 장치 적용, 나머지는 클린 유지.
② 같은 장치를 연속된 편에 배치하지 않음.
③ 장치 종류·적용 여부 결정은 에피소드 코드를 시드로 쓰는 결정론적/랜덤 로직으로 충분
   (Claude 재호출 불필요 — [[feedback_token_free_maintenance]] 원칙, `changeEffects.js` 트리거
   랜덤 로직과 같은 패턴으로 구현 가능).

A·B는 SFX/그래픽 오버레이 추가 수준(기존 GRAPHIC 목업·CapCut 오디오 트랙 레이어)이라 재생성
비용이 거의 없음. C·D는 VP 연출 지시 단계에서 반영, E는 편집 타이밍 조정만으로 가능.

**2026-10-18 적용 1차**(SF_E01~E12, E09 없음 — 실제 업로드 순서 기준):
| 편 | 장치 | 비고 |
|---|---|---|
| E01 신발 | A | 손 뻗는 여운 끝에 초인종/벨 — "쉼도 결국 다시 불려나간다" 주제와 결합 |
| E02 핫플 | 0 클린 | |
| E03 찜질방 | 0 클린 | 코미디 펀치라인 희석 안 함 |
| E04 공공장소 | D | 엔딩 프레이밍이 C01 "밝은 인사" 포즈를 은근히 반향 — 마스크 재착용 암시 |
| E05 음식 | C (기존) | 베스트 프랙티스 원형 |
| E06 이어폰 | 0 클린 | |
| E07 한강 | B | 블루아워 강 건너편 설명 없는 짧은 불빛/실루엣 |
| E08 배터리 | D | 쉘터 들어올 때 프레이밍을 나갈 때 거울처럼 반전 |
| E10 편지 | A+B 복합 | 플래그십 — 테이블 폰 알림 플래시 + 반응 안 함 |
| E11 가을 | 0 클린 | |
| E12 챌린지 | E | 업로드 버튼 누른 뒤 미소가 어색하게 오래 지속 |

## ⑦ 채널 시그니처 역할분담 (2026-10-19 결정)
**배경**: 성준님이 "벤치마킹한 고품질 채널들과 경쟁력을 갖추되, 서여리만의 이야기·철학은 변함없이
유지하고 싶다"는 방향 재확인. 모든 연출 기법을 동시에 고도화하기보다, **콘텐츠 유형별로 시그니처를
나눠 반복 노출시키는 쪽**으로 확정.

**역할분담**:
- **본편(SF_E 시리즈) = ⑥엔딩 연속성 훅** — 서사·철학 축. 이미 6편 적용 완료, 추가 투자는 배치
  규칙(60% 적용·장치 로테이션) 유지만 하면 됨.
- **스포·후킹용 숏(5~6초, 성준님이 틈틈이 별도 제작해 업로드할 티저/볼거리) = ①깊이감 카메라워크
  (명화 속으로 파고드는 기법)** — 비주얼·스펙터클 축. 실패해도 리스크가 작은 짧은 포맷이라
  실험하기 적합, 아직 v1 단계(스타일 드리프트 문제 있음 — ①항목 2026-10-19 실측 기록 참고).

**시그니처 승격 게이트** (새 규칙): 어떤 기법이든 "반복 노출용 채널 시그니처"로 확정하기 전에
**최소 2~3회 실패→보완 반복 테스트를 통과**해야 함(오늘 v1→v2→v3 패치처럼). 다듬어지지 않은
기법을 그대로 반복 노출하면 "어설프다"는 인상만 쌓인다는 성준님 지적 반영 — 기존 G1~G5 승인
게이트와 같은 결의 체크포인트.

**2026-10-19 게이트 통과**: 깊이감 카메라워크(①항목 "명화 속으로 파고드는 카메라 플라이스루")가
v1(스타일 드리프트)→v2(과적합으로 동작 정지)→v3(4개 기준 전부 통과) 3회차 만에 게이트 통과 —
**스포·후킹용 숏 채널 시그니처로 확정**. 다음 단계는 추상적 데모가 아니라 실제 번외/스포 콘텐츠에
이 레시피를 적용해보는 것.

## 실행 우선순위 메모
①(불가능한 비주얼)과 ③(고유 시그널)은 다중 캐릭터 레지스트리·PIP 합성·BEAT 시스템 등 이미 구축된 파이프라인 발판이 있어 상대적으로 빠르게 시도 가능. ②·④·⑤는 대본/연출 설계 단계에서 먼저 다듬어야 함.

## 실측 데이터 근거 (2026-10-11 기준)
| 게시물 | reach | avgWatch | 비고 |
|---|---|---|---|
| T01 티저 | 11 | 14.5s | follow +2 (reach 대비 18%) |
| T02 티저 | 6 | - | 댓글 3 (reach 대비 50%) |
| R04 실사소개 | 32 | 5.9s | 좋아요 2, 저장 0 |
| R02 스토리텔링 | 147 | 57.9s | 좋아요 2, 댓글 0 — 끝까지 봤지만 반응 안 함 |
| R03 제작비용0원 | 68 | 2.9s | 좋아요 0 — 훅 실패(즉시 이탈) |

**시사점**: 캐릭터·비주얼 자체가 거부당한다는 증거는 아직 없음(티저 반응률이 오히려 가장 높음) — 지금 병목은 품질보다 노출 콜드스타트 + 훅/반응유도 설계. 이 창고의 재료들은 "병목 해소" 이후 차별화 단계에서 쓰임.

---

## 추가된 무기 (성준님 투입분)

### 2026-10-12 — 단색 테마 스튜디오 강렬 대비 (인스타 레퍼런스, kirin.cookie 나노바나나 프롬프트)
배경·바닥·소품까지 전부 한 가지 강렬한 솔리드 컬러(예: 레드)로 통일하고, 그 위에 광택 블랙 레더 같은
고대비 소재의 의상 하나만 얹는 구도 — 색 하나로 몰아붙이는 "컬러 블로킹" 임팩트. 체인지의 "After"
리빌처럼 극적 전환이 필요한 장면에 잘 맞는 **강한 대비 룩 스타일**(트리거가 아니라 Scene B 쪽 재료).
`changeEffects.js`의 `SCENE_B_FASHION_PRESETS`에 5번째 프리셋으로 바로 추가함(블랙 레더 트렌치+레드
스튜디오+레드 빈티지 전화기 소품) — 체인지 생성기에서 바로 랜덤/선택 가능.

### 2026-10-11 — Instagram Change Effect Prompt Studio (성준님 자작 도구)에서 포팅
성준님이 별도 Vite 프로젝트로 만든 "체인지(트랜지션) 프롬프트 무한 생성기"의 연출 백과사전에서
가져온 3가지 — 트리거×VFX 조합 생성 로직 자체는 `server/lib/changeEffects.js`로 리빌드해
리텐션 훅 탭 "체인지 생성기" 모드에 들어감([[reference_direction_material_bank]] 참고).

- **"3초 내 체인지" 완청률 과학** — 1.8~2.1초 구간에 모핑을 몰아넣는 정밀 프레임싱크
  (1.2~1.8s 준비 → 1.8~2.1s 드롭 모핑 → 2.2s+ 락인)가 기존 R07의 0~2s/2~6s 2단 구조보다
  더 세밀함. `changeEffects.js`의 `FRAME_SYNC` 상수로 코드화.
- **무한 루프 완청률 트릭** — 컷의 마지막 동작이 영상 첫 프레임(도입부)과 실루엣/위치가
  이어지게 설계하면 인스타 알고리즘이 "반복 시청"으로 인식해 추천탭에 더 민다. 아직 코드로
  반영 안 됨 — 에피소드 설계 단계(CUT 구성)에서 수동으로 챙길 것.
- **실측 교훈(식별 유지의 한계)**: 같은 원리(한 샷 안에서 의상+배경 통째 모핑)를 Veo로 실제
  테스트(`Clothing_transformation_in_urban..._20261011111426.mp4`)해보니 비주얼/VFX 퀄리티는
  훌륭했지만 **얼굴 identity가 끝까지 안 붙잡힘**(0초·5초 얼굴이 미묘하게 다른 사람) — 룰셋
  §① 캐릭터 일관성 최우선과 충돌. 그래서 "체인지 생성기"는 한 샷 모핑이 아니라 "트리거+VFX
  = 리빌 컷 하나의 AC/VP, Scene B = 그 컷의 IP"로 분해해 기존 G2(얼굴 레퍼런스 자동 첨부)
  파이프라인에 올라타는 구조로 리빌드함 — **이 창고의 "①AI만 가능한 불가능한 비주얼"도 같은
  한계가 있을 수 있다는 뜻**: 멀티 서여리·시공간 전환 등을 실제 시도할 때도 얼굴 레퍼런스를
  끼워 넣는 기존 G2 경로를 거치는 쪽이 안전하다.

### 2026-10-13 — "고도화 = 쉽게 볼 수 없는 장면연출 기술의 보유" 전략 확정 후 1차 입고
성준님과 "제작비로 못 이기는 싸움 대신 AI만 할 수 있는 연출에 집중"으로 방향 확정. 리서치(웹 서치
에이전트 + 로컬 원본 "Instagram Change Effect Prompt Studio"의 `src/data/transitions.ts` 재확인)로
찾은 것들. **아직 체인지 생성기 코드엔 안 심음 — 영감 메모만 남겨두고, 실제 반영은 별도 판단 단계.**

- **신화적 변신(날개·인어·마법사)** — 로컬 원본의 "초현실 판타지" 카테고리(사람 모습에서 황금빛
  날개 달린 신적 존재, 심해 인어, 어둠의 마법사로). 지금 창고엔 "불가능한 비주얼" 축이 중력무시·
  시공간전환·멀티서여리뿐이었는데, 이건 아예 **종(種)을 바꾸는** 더 과격한 변형이라 결이 다름 —
  시그 컷의 "진짜 나"를 신화적 존재로 과장해서 보여주는 식의 클라이맥스용 재료로 영감.
- **메이크업/뷰티 모핑(민낯→글램)** — 의상이 아니라 **얼굴 꾸밈 자체**가 변하는 축. 지금까지의
  체인지는 전부 "의상+배경" 세트가 바뀌는 거였는데 이건 다른 변수(얼굴)를 건드리는 거라 룰셋
  §① 캐릭터 일관성 원칙과 더 깊게 부딪힐 수 있음 — 다만 "꾸안꾸 vs 풀메" 서사는 공감형 포맷(④)
  과 결합하면 "나만 그런 줄 알았는데"류 캡션과 궁합이 좋을 것 같다는 영감.
- **피규어화(Figurine Box)** — 본인을 1/6 스케일 피규어+블리스터 패키징으로. 2025~26년 "가장 많이
  공유된 AI 이미지 스타일"(Nano Banana Pro 특화, 여러 매체 반복 확인). G2 단일 정지컷으로 끝나서
  제작 부담이 가장 낮은 후보 — 시그보다는 가벼운 단독 포스트·비하인드용 영감.
  출처: [Miraflow](https://miraflow.ai/blog/ai-action-figure-toy-box-prompts-2026) ·
  [BudgetPixel](https://budgetpixel.com/blog/the-ai-figurine-revolution-how-viral-ai-art-is-turning-people-and-characters-into-collectible-toys)
- **흑백→컬러 리빌** — 무채색에서 컬러로 번지는 전환. 기존 VFX_PRESETS(글리치·파티클·모핑 계열)와
  결이 달라서, "감정이 되살아나는" 느낌의 더 차분한 리빌에 쓸 수 있겠다는 영감(고조보다 안정~고조
  전환부에 맞을 듯). 출처: [DomoAI Transitions](https://www.domoai.app/scenarios/ai-transition)
- **무빙워크/에스컬레이터 체인지** — 배경(에스컬레이터 등)이 흐르는 리듬에 맞춰 비트마다 의상이
  전환. "음악 비트에 정확히 맞는 전환이 재시청을 유도한다"는 논리 — 기존 트리거들은 전부 순간
  전환(스냅/줌/워크스루)인데 이건 **지속적 리듬 전환**이라 롱폼 중간 리텐션 훅(§리텐션훅탭 mid1/
  mid2)에 어울릴 것 같다는 영감. 출처: [Quinn.live](https://quinn.live/clone/formats/outfit-transition/)
- **콜라주 플라이인 셀렉터** — 여러 의상 썸네일이 화면 가장자리에서 날아들어 하나로 수렴("비주얼
  옷장 선택기"). 체인지 생성기의 Scene B "여러 프리셋 중 고르기" UX 자체를 영상 안에서 보여주는
  메타적 연출 — "이번엔 어떤 모습일까" 기대감 조성용 훅 오프닝 영감.
  출처: [aiidelist Seedance](https://aiidelist.com/blog/female-outfit-director-seedance-2-5.md)
- **가짜 CCTV/보안캠 포맷** ⚠️ — "이게 진짜인가" 당혹감이 바이럴 동력(2025 Veo 사례). **서여리는
  AI임을 숨기지 않는 채널 원칙(§safety)과 직접 충돌** — 그대로 쓰면 안 되고, 쓴다면 "가짜 CCTV
  처럼 찍다가 바로 정체를 밝히는" 자기 폭로형 반전으로만 변형 가능하다는 제약 조건 메모.
- **만화 패널 변환** — 사진 한 장을 말풍선 포함 만화 컷으로. 예고편·비하인드 캡션 포맷(루틴 밖
  가벼운 컨텐츠)에 어울린다는 영감 — 시그·클라이맥스용은 아님.
- **표준 네거티브 프롬프트 세트** (기법 아님, 프로세스 개선 메모) — 로컬 원본 Encyclopedia에서
  확인: `flickering, face morphing distortion, extra limbs, duplicate human, melting eyes,
  glitchy artifacts, jerky frames, sudden cut`. 지금 체인지 생성기 VP엔 이런 방어 문구가 전혀
  없음 — 생성 품질(②)과 직결되는 부분이라, 연출 재료 추가보다 먼저 챙길 가치가 있어 보인다는 영감.
