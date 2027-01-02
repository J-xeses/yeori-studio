# 서여리 채널 — 현재 상태 스냅샷
> 마지막 업데이트: 2027-01-01
> 다음 채팅 시작 시: "STATUS.md 읽고 이어서" 한 마디면 OK
>
> ⚠️ 이 파일은 **append-only 로그**. 최신 상황은 이 상단 요약이 아니라 아래
> 날짜순 로그의 **맨 끝(가장 최근 날짜 절)**을 봐야 함. 상단 요약도 갱신하지만
> 세부는 항상 하단 로그 기준. 최신 로그(2026-09-09) = 맨 끝 "### 2026-09-09 —
> 룰셋 v1.4.1 피부 개정 + 생성 라인 착수 + 명세 코드화" 절.

---

## 🔌 yeori-studio MCP 도구가 실패할 때 (필독)

`studio_get_status` 등 yeori-studio MCP 도구가 오류를 내면 — **"연결 안 됨"으로 단정하고
"지금까지 작업 기준으로 정리할게요"라고 넘어가지 말 것.** Cloudflare Quick Tunnel 이
가끔 끊기지만 **워치독이 90초 간격으로 자동 재연결**한다(2026-09-08 추가).

1. **30~60초 뒤 같은 도구를 다시 호출.** 대개 복구돼 있음.
2. 2~3회 재시도해도 계속 실패하면 → 사용자에게 "PC에서 `YeoriMcpTunnel` 작업 상태 확인,
   또는 `start_yeori.bat` 실행" 요청.
3. 그 전까지는 **스튜디오 상태를 모른다고 답할 것.** 기억·추측으로 파이프라인 상태를
   보고하지 말 것 (컷 승인 현황 등은 실시간이라 기억이 틀림).

터널 URL 은 `.tunnel-state.json` / Vercel Edge Config `yeori-mcp-bridge` 의 `mcpBridgeUrl`
에 있고, `api/mcp.js` 가 요청 시점에 읽어 재배포 없이 반영된다.

---

## 📌 현재 작업 중 / 다음 (2026-09-05 기준)

**2026-09-05: 그래픽 카드 생성기 구축 + LF_T01 배경장면 초상권/부정경쟁방지법 리스크 정리.**
- **그래픽 카드 생성기 신규** (`server/lib/graphicTemplates.js`, `d39b442`) — 템플릿×스타일
  조합으로 HTML 카드 자동 생성. `mv-intro`/`text-card`/`stat-card`/`info-source`/
  `fiction-disclaimer` 5종 + `/api/graphic-templates`·`/api/generate-graphic-html`·
  `/api/graphic-recommend`(proxy.js) + MakingTab CAPCUT 컷 카드 안 `GraphicCardGenerator`.
  설계 원칙은 `graphicTemplates.md`(신규) — 실존 인물 재현 금지, 컴플라이언스 문구는
  fields 아닌 템플릿에 고정, MD 코드는 codebook.json 8종만 사용.
- **MD 무드 자동추천 버그 수정** (`fa85cfa`) — `cut.md`가 아니라 `cut.masterCode.md`가
  실제 위치였음(750행 `c.masterCode?.pl`과 동일 자리). `MD_RECOMMEND`도 codebook.json
  실제 8종(JOY/SUR/STR/REL/CUR/DRM/SAD/INT)으로 재정비(전에 있던 MD_COM/MD_EMO는
  존재하지 않는 코드였음).
- **LF_T01 배경장면 초상권/부정경쟁방지법 리스크 발견·정리** — 실존 걸그룹(KATSEYE·ILLIT·
  르세라핌) AI 재현 배경장면 3개가 무대 화면에 실제 그룹명·곡명을 노출한 걸 확인
  (2025 판례 판단기준 5개 중 5개 전부 고위험 해당). 결론: **비주얼은 실명·로고 없이
  장르로 프롬프트**(재생성 샘플 확인 완료), **대사의 실명 언급은 유지**
  (명예훼손은 별개 법리, 사실 서술이면 안전). 원 배경장면 3개 교체는 아직 안 함.
  - **⚠️ 정정(같은 날)**: 이 에피소드가 "가상 콜라보 설정"이라고 전제했던 게 틀렸음.
    마스터코드 `[LF_TREND_01] :: [YR_VD] :: [LOOK_ST01] ICONIC BY MISTAKE`를 확인한
    결과, **KATSEYE×LE SSERAFIM×ILLIT "ICONIC BY MISTAKE"는 실제 협업 디지털 싱글**
    (2026.06.12 발매, KATSEYE 공식 Weverse 공지 + 공식 유튜브 MV 존재 — 허구 아님).
    → **`fiction-disclaimer` 템플릿은 이 에피소드에 쓰면 안 됨**(실제 뉴스를 허구라고
    잘못 고지하게 됨). 대신 `info-source`로 "ICONIC BY MISTAKE · 2026.06.12 발매 ·
    출처: KATSEYE 공식 Weverse 공지" 식 표기. **비주얼 원칙은 안 바뀜** — 실제 뉴스여도
    AI로 그들의 가짜 공연 장면을 사진처럼 재현하는 건 여전히 별개 문제(초상권은 사실
    여부와 무관). 오히려 진짜 공식 MV가 있으니 재연 없이 그 링크/사실을 그래픽 카드로
    전달하거나, 짧은 장면을 화면녹화로 인용(저작권법 28조, 최소 분량+명확한 해설
    맥락)하는 쪽이 맞음 — yt-dlp 전체 다운로드는 여전히 안 됨(유튜브 약관 위반 별개 문제).
- **flow-automation 캐릭터 라벨 정규식 버그 수정** (`0944980`) — `WOMAN\s*\d+`가 숫자만
  받아 "WOMAN LEFT/RIGHT" 라벨 매칭에 실패 → 두 인물 descriptor가 프롬프트 맨 앞에
  뭉쳐 붙으면서 여리 얼굴이 안 나오던 원인이었음. `WOMAN\s*[\w-]*`로 확장, 기존
  "WOMAN 1/2" 포맷도 회귀 없이 통과.
- **sync-content.bat 무한 재시도 수정** (`3bfcd05`) — `chrome-profile-main`이 켜진 채로
  robocopy가 돌면 crashpad_handler.exe가 `CrashpadMetrics.pma`를 잡고 있어 30초 재시도가
  무한 반복 → `start_yeori.bat`이 `[pre-2]` 단계에서 계속 멈춤. 좀비 프로세스 정리 +
  동기화 대상에서 해당 폴더 `/XD` 제외.
- **범용 화면 녹화 패널 추가** (`ScreenRecorderPanel`, `fd67536`) — 컷·에피소드에 안 묶인
  화면 녹화 UI. 기존 `screenRecorder.js`(ffmpeg gdigrab) + `/api/recording/start`의
  `outputPath` 직접 지정 분기를 그대로 재사용(백엔드 변경 없음). 메이킹 탭 상단에 카드로
  배치, 저장 위치 고정 `downloads/seoyeori/YU/sources/`. LF_T01 배경 클립 작업 중
  "화면에 보이는 걸 녹화해 sources/에 저장"이 반복될 일이라 판단해 만듦 — 유튜브 전용이
  아니라 범용(무엇을 녹화할지는 항상 사용자가 판단).

### 지금 이어할 것
- **LF_T01 배경장면 재생성** — KATSEYE/ILLIT/르세라핌 배경 3개를 실명·로고 없는 일반
  버전으로 교체(방향은 확정, 실행만 남음). **+ 실제 공식 MV("ICONIC BY MISTAKE")
  활용 검토** — 재연 대신 `info-source` 카드로 사실 전달, 또는 짧은 구간만 화면녹화로
  인용(전체 다운로드 금지, 최소 분량+해설 필수). `fiction-disclaimer`는 이 편에 안 씀.
- **다중 캐릭터 puppeteer 검증** — Phase 1·2 로직/API는 검증됨, Flow 캐릭터 페이지
  클릭·업로드 자동화(`ensureFlowCharactersRegistered`)는 실제 Flow 실행 시 확인 필요.
  라벨 매칭 버그(위)는 고쳐졌으니 다음 실제 생성 때 함께 검증.
- **ScriptGen 캐릭터 UI** — 레지스트리 목록·상태·새 캐릭터 추가 (지금은 API/JSON만).
- **손글씨 애니메이션 회사 PC 다듬기** — grim1 리워크는 완료, 남은 미세조정은 회사 PC.

### 이월 (여전히 유효)
- **G6 업로드 자동화** — MCP 도구 없음, 퍼블리싱 탭 패키지·썸네일까지만.
- **SF_E07 codebook v1.0.0** — 실데이터 검증 미완료.
- **크레딧 게이트 완전 정합** — `server/lib/creditUsage.js`, 날짜 바뀔 때만 자동 리셋.
- ~~**VideoTab AI 영상 자동생성 UI 버튼**~~ — 폐기(2026-09-02, 영상 수동 전환). `/api/run-video`는 DEPRECATED.
- **editIntent → 메이킹 탭 모션(graphic/s2c) 연동** (assemble 경로), run-cutter 컷 단위 재조립.

---

### (이전) 2026-09-04 기준

**2026-09-03~04: 화면녹화 + 릴스 최종화 파이프라인 구축.** screen-scenario(생성도구
화면을 스크립트로 조작·녹화, CDP `Page.startScreencast` + `cdp` 드라이버) + 릴스
최종화 모듈(`server/lib/reelFinalize.js` — 컷별 편집 판단 + concat + 손글씨 오버레이
자막 + SFX → `07_output/{CODE}_final.mp4`). 레퍼런스 `0808.mp4`, 검증 IG_R03(ep98).
상세 = 하단 "2026-09-02(영상=수동전환)" 로그의 `### 릴스 최종화 모듈`~`### 실행 이원화` 소절.

---

### (이전) 2026-09-02 기준

**2026-09-02: 영상 생성 = 수동 전환.** Flow/Veo puppeteer가 벤더 UI 변경으로 계속 깨져서
파이프라인 자동 영상 생성을 접음. 이제 사람이 Veo/Flow에서 직접 만들고 "영상 만들기" 탭
"영상 체크리스트"에서 mp4 업로드. 이미지는 자동 유지 방침이나 Gemini API 브로커는 미착수
(현재도 실질 Flow 수동). 상세 = 하단 "2026-09-02" 로그.

**2026-09-02: downloads 폴더 위계 전면 개편 완료 (구조 v3 — 브랜드 래퍼).**
```
downloads/
├── seoyeori/                            브랜드 (미래 멀티브랜드 대비)
│   ├── {YU,IG,TK}/{series}/{code}/{01_script..07_output}
│   │     YU: SF_E/LF_E(에피소드) SF_T/LF_T(트렌드)  ·  IG: IG_P/IG_R/IG_S/IG_T
│   ├── _etc/{code}/                     패턴 안 맞는 옛/테스트 (ep3·TEST_OVERLAY 등)
│   └── characters/  hw_stills/          브랜드별
├── _shared/{sfx, hooks}                 브랜드 무관 공용
├── runtime/{prompts, video-prompts}.json          전역 (Flow 실행)
├── state/{gpoints,trend_episodes,code-task-queue,credit-usage,capcut_config,yeori_edit_meta}.json
│                                         전역 (⚠️ 멀티브랜드 시 분리 필요)
├── flow/chrome-profile-*  (이동 안 함)   ← insta/ 는 seoyeori/IG/로 통합됨(`c1825b0`)
```
`{code}/` 안: `01_script 02_images 03_audio 04_making 05_video 06_publishing 07_output`
(06 = 편집·CapCut·raw·deliverables, 07 = 완성본·썸네일·업로드패키지 = 퍼블리싱 결과물).
경로 조립은 전부 `mediaPaths.js`(server+client): `BRAND='seoyeori'` + `parseCode()`
(`/^(SF|LF|IG|TK)_([ETPRS])(\d{2,})/`). 에피소드 코드 형식도 이에 맞춤(`EPISODE_CODE_RE`,
`659a6c9`). 코드 중복 입력 차단(`f8bc545`). `downloads/` git 추적 해제.
되돌리기: `migrate-downloads-v3.js --undo` → `-v2 --undo` → mediaPaths.js revert.
커밋: v1 `92bfe42` → 중복가드 `f8bc545` → v2 `e3583e5`·`659a6c9` → v3 `3ebd7f6`. 상세 = 하단 로그.


지난 이틀(8/31~9/1) 세션에서 메이킹 탭 자동 편집 파이프라인을 대거 완성함
(손글씨 재작업, 유형별 자동실행, source-to-cut, 이중 모션 가드, finishMode 콘텐츠별
분기, editIntent 컷별 켄번스, 다중 캐릭터 시스템 등 — 아래 해당 날짜 로그 참조).
**메이킹 탭 가이드 아티팩트**(사용법 + 화면 지도 + 릴스 최종본 판단 규칙 + 9/3~4 작업 로그 +
문제해결): https://claude.ai/code/artifact/f9dc4b8e-b70c-4aa5-bd38-ed0284e09abb

### 지금 이어할 것
- **다중 캐릭터 puppeteer 검증** — Phase 1·2 로직/API는 검증됨, Flow 캐릭터 페이지
  클릭·업로드 자동화(`ensureFlowCharactersRegistered`)는 실제 Flow 실행 시 확인 필요.
- **LF_T01 (서여리 + 한지아)** — 대본 `downloads/script/LF_T01_script_v3.txt` 준비됨.
  LF 에피소드 만들어 업로드 → 이미지 생성 테스트가 첫 실사용.
- **ScriptGen 캐릭터 UI** — 레지스트리 목록·상태·새 캐릭터 추가 (지금은 API/JSON만).
- **손글씨 애니메이션 회사 PC 다듬기** — grim1 방향 리워크는 이번 세션에 완료
  (`handwriting.js`/`-preview.js`/`handwriting_overlay.py`, "많이 개선됨" 확인).
  `draw_cloud` 겹친 원 문제도 이때 손봄. 남은 미세조정은 회사 PC.

### 이월 (이번 세션 범위 밖 — 여전히 유효)
- **G6 업로드 자동화** — MCP 도구 없음, 퍼블리싱 탭 패키지·썸네일까지만.
- **SF_E07 codebook v1.0.0** — 실데이터 검증 미완료.
- **크레딧 게이트 완전 정합** — `server/lib/creditUsage.js`, 날짜 바뀔 때만 자동 리셋.
- ~~**VideoTab AI 영상 자동생성 UI 버튼**~~ — 폐기(2026-09-02, 영상 수동 전환). `/api/run-video`는 DEPRECATED.
- **editIntent → 메이킹 탭 모션(graphic/s2c) 연동** (assemble 경로), run-cutter 컷 단위 재조립.

---

## 🎯 On the Horizon (예정 작업)

- **SF_E01 CUT2~8 G2~G4 수동 승인 대기** — CUT1은 2026-08-16에 실제로 확인 후 승인 완료(`downloads/deliverables/SF_E01/cut_01_image.jpeg` 생성 확인). 나머지 7컷도 같은 방식으로 스튜디오/TTS/영상 탭에서 눈으로 확인 후 승인만 누르면 됨.
- **크레딧 게이트 완전 정합 미완** — `downloads/credit-usage-today.json`(오늘 G4 소모량 자체 추적)이 사람이 "자동 확인" 눌러도 즉시 리셋되진 않음, 날짜 바뀔 때만 자동 초기화. 다음에 완전 정합 붙일 것(2026-08-16 설계 노트: `server/lib/creditUsage.js`).
- **4차(파일경로를 episode.code 기준 전면교체)는 보류** — proxy.js 약 25곳 + scripts/*.js 11개 + 클라이언트 탭 8개로 범위가 너무 커서(2026-08-15 전수조사 완료, 상세는 아래 핵심 메모 참고) 당장은 손 안 댐. 대신 `episode.number`를 전역 유일 카운터로 되돌려 충돌 자체를 막는 우회로 대응. 나중에 필요해지면 이 조사 결과부터 참고할 것.
- ~~**VideoTab.jsx AI 영상 자동생성 UI 연결**~~ — 폐기(2026-09-02). 영상은 수동 제작 + `/api/upload-cut-video` 업로드로 전환. `/api/run-video`·`studio_run_g4`는 DEPRECATED 주석만 남김.
- **서여리 의상 프롬프트 카탈로그 고도화** — 15룩, 7카테고리(A~G), 계절별 태그 분류
- **OneDrive 미디어 동기화** — 집 PC `C:\Users\user\OneDrive\yeori-studio-sync` 폴더 없음, 확인 필요

---

## ✅ 완료된 것

### 스튜디오 전 기능 점검 + 메이킹 탭 완성 (고도화-12, 2026-08-17)

**버그 수정 9건:**

| 항목 | 커밋 |
|------|------|
| `studio_get_status` 컷별 응답에 `cutType`/`hasDialogue`/`hasNarration` 필드 추가 | `8cb8604` |
| G5 완료 후 gpoints 미기록 수정(concat 성공해도 G5 완료로 안 잡히던 버그) | `7edeed3` |
| `pipeline-leader.js` G5 완료 후에도 `running` 상태가 안 꺼지던 버그 | `63180ce` |
| 이미 완료된 단계 재실행 방지 — G1~G5 전 단계 스킵 로직 | `a50837f` |
| G3 스킵/자동종료 판정에서 무음(대사·나레이션 없음) 컷 제외 | `b1c27e2`, `baf9171` |
| `check-final`/`package-final` 파라미터명 통일 + G5 raw 산출물 폴백 | `fe6cb26` |
| `credits-status` 크레딧 단위 불일치(컷수 vs 포인트) 수정 | `db7f65e` |
| 코디젠(Codi_GEN) "스튜디오로 전달" 버튼에 활성 에피소드 배지 + confirm | `efc9dff` |
| 🆕 auto-sync: 2026-12-01 17:36 | 커밋 2e41695 |
| 🆕 auto-sync: 2026-12-01 16:36 | 커밋 8288f4d |
| 🆕 auto-sync: 2026-12-01 15:36 | 커밋 0382c3d |
| 🆕 auto-sync: 2026-12-01 14:36 | 커밋 b0b7868 |
| 🆕 auto-sync: 2026-12-01 13:36 | 커밋 71f286f |
| 🆕 auto-sync: 2026-12-01 13:01 | 커밋 96dd85f |
| 🆕 auto-sync: 2026-12-01 11:36 | 커밋 5c41388 |
| 🆕 auto-sync: 2026-12-01 09:36 | 커밋 73841bd |
| 🆕 auto-sync: 2026-12-01 08:36 | 커밋 7328deb |
| 🆕 auto-sync: 2026-12-01 08:22 | 커밋 7eb4268 |
| 🆕 auto-sync: 2026-12-01 00:36 | 커밋 bc8f8c6 |
| 🆕 auto-sync: 2026-11-30 23:36 | 커밋 c92e689 |
| 🆕 auto-sync: 2026-11-30 21:36 | 커밋 e27c378 |
| 🆕 auto-sync: 2026-11-30 20:36 | 커밋 af93626 |
| 🆕 auto-sync: 2026-11-30 17:36 | 커밋 c24bd89 |
| 🆕 auto-sync: 2026-11-30 15:36 | 커밋 4e19a27 |
| 🆕 auto-sync: 2026-11-30 15:16 | 커밋 6fb3def |
| 🆕 auto-sync: 2026-11-29 18:36 | 커밋 086b4f0 |
| 🆕 auto-sync: 2026-11-29 16:36 | 커밋 d053e07 |
| 🆕 auto-sync: 2026-11-29 15:36 | 커밋 5af3e08 |

**신규 기능:**

| 항목 | 커밋 |
|------|------|
| 에이전트 리더 채팅 `create_episode` 액션 + `POST /api/episodes` | `b2048e6` |
| `script_upload`에 `scriptPath`(파일 경로) 방식 추가 | `ddd83ab` |
| 채팅 3단계 체이닝(에피소드 생성→대본 업로드→G2 실행) 검증 완료 | - |
| `PIP_VD` 컷타입 + `pipTarget`/`pipLayout`/`pipScale` 필드 | `f27e122` |
| codebook `G2-R`/`G3-R`/`G4-R`/`G5-M` making_record 매트릭스 확정 | `5169556` |
| `screen-recorder.js` + `POST /api/recording/start·stop` | `29ffe35`, `b1085cb` |
| MakingTab.jsx 완성 — GRAPHIC 편집기(HTML→헤드리스 캡처→mp4) | `1be7e1f` |
| MakingTab.jsx 완성 — BROLL 녹화(녹화→자동 트림+스케일 편집) | `31960f4` |
| MakingTab.jsx 완성 — CAPCUT 녹화(창 자동감지) + 듀얼모니터 좌표 보정 | `17c8ff6` |
| MakingTab.jsx 완성 — G5-M 메이킹 필름 조립 | `2a98586` |
| MakingTab.jsx 완성 — Pexels 소스 검색/다운로드 | `8ba35b4` |

### G4 크레딧 게이트 + start_yeori.bat 버그 수정 + 시스템 지도 (2026-08-16)

| 항목 | 내용 |
|------|------|
| **G4 크레딧 게이트 신규** | `server/lib/creditUsage.js`(신규) — 오늘 G4가 실제 소모한 컷 수를 `downloads/credit-usage-today.json`에 자체 기록(클라이언트가 studio-state.json을 통째로 덮어써도 안 건드려지는 별도 파일). `studio-run-g4`가 요청 전에 "사람이 확인해둔 크레딧 − 오늘 이미 쓴 만큼"으로 감당 가능한 컷 수 계산 → 부족하면 배치 전체가 아니라 **감당되는 만큼만 일부 진행**, 0이면 아예 차단. `pipeline-leader.js`는 `skippedForCredit` 응답을 로그로 표시. G2는 크레딧 소모가 없는 구조라 게이트 대상 아님(사용자 확인). |
| **CreditsTab(일일 크레딧 모니터링) 실측 검증** | "🔄 자동 확인" 버튼이 실제로 Flow 대시보드(Chrome CDP 9222)를 읽어서 정확한 값을 파싱하는 것 라이브로 확인(스크린샷 교차검증). 서브 계정(PixVerse, 포트 9223)은 코드는 정상이나 서브 Chrome이 안 떠있어 미검증. |
| **`start_yeori.bat` 트렌드레이더 버그 수정** | `.next` 폴더 존재만 체크해서 "빌드된 걸로 착각 → npm run start가 즉시 크래시"하던 버그 발견(실측: `Could not find a production build`). `.next\BUILD_ID` 파일 존재로 체크 방식 변경. 실제로 `npm run build` 돌려서 트렌드레이더(:3000) 정상화까지 확인. |
| **SF_E01 CUT1 실제 승인** | 이미지 직접 확인(카페 테라스 B-roll, 서여리 미등장 컷 — 대본 의도와 실제 이미지 일치 확인) 후 G2 승인, `downloads/deliverables/SF_E01/cut_01_image.jpeg` 자동 생성 확인. |
| **시스템 지도 아티팩트** | 트렌드레이더/후보풀/코디젠/스튜디오/에이전트리더 도구 관계 + G1~G6 자동화 성숙도를 다이어그램으로 정리(claude.ai 아티팩트, 대화 내 링크). |

**검증**: `node --check server/proxy.js`, 크레딧 0원 상태에서 `studio-run-g4` 실제 호출 → `/api/run-video` 자체가 안 불리고(video-automation.js 프로세스 확인 안 뜸) 명확한 에러로 차단되는 것 확인. 부분배치 트림 계산식은 별도 스크립트로 수식 검증(실제 Veo 크레딧 소모하는 라이브 배치 테스트는 안 함 — 사용자가 준비됐을 때 직접 확인 예정).

### 에피소드 번호 충돌 발견 → 스튜디오 리셋 + deliverables 산출물 모음 시스템 (2026-08-15)

**배경**: StudioTab.jsx의 "목록과 화면이 안 맞는다" 버그를 조사하다가, `ep_1`(LF)/`IG_R_E01_AI`(IG_R)/`SF_E01`(SF) 세 에피소드가 전부 `episode.number:1`이라 `downloads/flow/ep1/` 등 같은 폴더를 실제로 공유하고 있던 걸 발견(2026-08-08에 "콘텐츠유형별 독립 번호"로 바꾼 게 원인). 근본 해법(4차: 파일경로를 episode.code 기준 전면교체)은 proxy.js 약 25곳+scripts/*.js 11개+클라이언트 탭 8개로 범위가 너무 커서 보류.

| 항목 | 내용 |
|------|------|
| 번호 자동제안 → 전역 유일 카운터로 전환 | `App.jsx`(nextNumber)·`AppContext.jsx`(`ADD_EPISODE`/`RENUMBER_EPISODE`) — 콘텐츠유형별 필터 제거. 트레이드오프: 코드의 "E0N"이 유형별로 1부터 안 시작할 수 있음(사용자 승인) |
| 스튜디오 전면 리셋 | `studio-state.json`/`gpoints.json`을 `downloads/_archive_2026-08-15/`에 백업 후, 앱 최초실행 기본상태(에피소드 1개, `ep_1`)로 초기화. `downloads/{flow,video,audio,output}` 밑 번호기반 ep폴더 전부 아카이브로 이동 |
| **`downloads/deliverables/{episodeCode}/` 신규** | G2/G3/G4 승인 시 자동으로 `cut_NN_image/audio/video.ext` 복사, G5 완료 시 `{code}_edit_raw.mp4` 복사(`server/lib/mediaPaths.js`의 `deliverablesDir()`, `proxy.js`의 `copyToDeliverables()`). 원본은 그대로 두고 복사만 함, 실패해도 승인 자체는 안 막음(비파괴적) |
| `script_upload` 채팅 액션 신규 | 에이전트 리더 채팅(`content_matrix_v3.html`)에 대본을 붙여넣고 "업로드해줘"라고 하면 `POST /api/script-upload`(인증 없음, `/api/pipeline/*`와 같은 패턴)로 G1까지 자동 승인. 대본 원문의 정식 저장 위치도 처음 생김: `downloads/script/{code}/script_v3.txt` |
| G2 CAPCUT 오분류 버그 수정 | IG_RL 등 인스타 콘텐츠는 PL이 전부 `IG_RL` 하나뿐이라 텍스트 전용 컷(이미지 불필요)도 `imagePrompt`가 안 비어서 G2 대상에 잘못 잡히던 버그. IP에 "이미지 생성 불필요" 문구 있으면 `CAPCUT` 타입으로 분류(`scriptParserV3.js`+`ScriptGenTab.jsx`) + `studio-run-g2`/`StudioTab.jsx`의 `runFlow()` 둘 다 GRAPHIC/CAPCUT 제외하도록 수정 |
| `studio-run-g2` 인스타 라우팅 누락 수정 | MCP 경로가 `type:'insta'` 파라미터를 안 보내서 인스타 콘텐츠도 숫자 폴더로 잘못 저장될 뻔한 걸 발견·수정 |
| 에이전트 리더 채팅 G1~G5 카운트 표시 버그 수정 | `studioState.cuts`엔 g1~g5 필드가 원래 없어서(gpoints.json에만 있음) 항상 0으로 잘못 보고하던 버그 — `/api/studio-status-public`의 `summary`를 쓰도록 수정 |
| `saveStudioState()` savedAt 미갱신 버그 수정 | MCP/에이전트 리더 경로로 저장할 때 `savedAt`을 안 찍어서, PC간 동기화(`smart-sync-state.ps1`)가 최신 변경을 못 알아볼 위험이 있던 걸 발견·수정 |
| SF_E01 재등록 | 리셋 때 아카이브된 SF_E01(8컷, 실제 이미지·영상 완결본 있음)을 `episode.number:4`로 교정해서 재등록, media 폴더도 원위치 복구, gpoints G1 기록도 복원 |

**⚠️ 사고 기록(재발 방지용)**: 서버 코드(`proxy.js`) 수정 후 재시작을 안 하고 테스트 요청을 보냈다가, 예전(버그 있는) 코드가 그대로 돌면서 실제로 열려있던 Chrome(원격 디버깅 9222)에 `flow-automation.js`가 진짜로 붙어서 자동화를 시작한 사고가 있었음(10~15초 내 강제종료, 실제 생성까지 갔는지는 불확실). **서버 코드를 고친 뒤엔 반드시 재시작하고 나서 테스트할 것.**

**검증**: `vite build` 통과, MCP 엔드포인트 실측(더미 테스트 에피소드로 G2/G3/G4 승인→deliverables 복사 확인 후 정리), `git status`로 의도한 파일만 변경됐는지 확인.

### ScriptGenTab.jsx — pc.ac → pc.at 마이그레이션 완료 (2026-08-11)

| 항목 | 커밋 |
|------|------|
| `mapPromptsCutsToAppCuts` 3곳(action, masterCode.ac, masterCode.kr.ac) 전부 `pc.at`/`pc.kr?.at` 참조로 변경 — codebook v1.0.0 AC→AT 통일에 맞춤 | bb7cae0 + 본 커밋 |

**참고**: `script_to_prompts.py`가 내려주던 `ac`(레거시 별칭, at와 동일값) 듀얼 출력은 이 JSX 마이그레이션이 끝났으니 이제 제거 가능(별도 작업).

### 고도화-11 (2026-08-10)

| 항목 | 커밋 |
|------|------|
| POST /api/pipeline/start + GET /api/pipeline/status + POST /api/pipeline/stop (영구 락 버그 선제 처리 포함) | 7867f4c |
| 에이전트 리더 탭 — 구간 선택(G1~G5) + 파이프라인 실행/중지 버튼 + 3초 폴링 실시간 로그 | a30caf2 |
| 에이전트 리더 채팅 UI — 컨텍스트 자동주입 + 대화 히스토리 + 액션 파싱(pipeline_start/stop 실행) | 4f07f65 |

**검증 완료**: 에이전트 리더 탭 UI → `/api/pipeline/start` → `pipeline-leader.js` MCP 체이닝 실제 관통 확인
**버그 수정**: `studioState.episode?.id` → `studioState.activeEpisodeId` (조용한 실패 방지), pipelineStatus.meta?.xxx 구조 수정

### 고도화-10 (2026-08-07~09)

| 항목 | 커밋 |
|------|------|
| codebook_v1.0.0.json — SF_E01~E06 47컷 역설계, 전 필드 확정(SC/SP/PL/CH/DL/NR/SH/CA/MD/AT/DU/KR/IP/VP/CP) | d5613c3 |
| script_generator.py 재작성 — 외부 codebook.json 로드 방식 | d5613c3 |
| script_to_prompts.py — AT/CP 필드 대응, at+ac 듀얼 출력 하위 호환 | d5613c3 |
| /api/generate-candidate-flow 모델 업그레이드(haiku→sonnet-4-6) + LF/SF 컷 수 분기(LF=12~20컷 4096토큰) | 별도 커밋 |
| video-automation.js 팝업 트리거 하드코딩("Nano Banana 2") → 구조적 패턴으로 교체 | 별도 커밋 |
| 프롬프트 \n\n → 공백 치환 (Flow Enter=전송 조기제출 버그 수정) | 별도 커밋 |
| pipeline-leader.js — G1~G5 MCP 체이닝 오케스트레이터 검증 완료 (--episode/--from/--to 인자 추가) | 7867f4c 포함 |

### 고도화-9 (2026-07-14~30)

| 항목 | 내용 |
|------|------|
| MCP 브릿지 구축 | claude.ai → Vercel api/mcp.js → Cloudflare Quick Tunnel → proxy.js(3001) |
| MCP 도구 11개 완성 | studio_set_episode, studio_upload_script, studio_approve_g1, studio_run_g2~g4, studio_approve_g2~g4, studio_run_g5, studio_get_status |
| content_matrix_v3.html 후보 풀 탭 | 좌우 분할 패널, 4단계 체크리스트(⬜❌🟡✅), 코디젠 핸드오프 연결 |
| code_generator_v1.html (코디젠) | 에피소드/컷 설계/워크플로우 탭, /api/generate-script 연결 |
| ScriptGenTab.jsx v3 파서 | SC/SP/PL/CH/DL/NR/SH/CA/MD/AT/DU/KR/IP/VP 필드 파싱 |

### 인스타 릴스 제작 기능 (2026-08-07)

| 항목 | 내용 |
|------|------|
| handwriting_overlay.py | 인스타 릴스용 손글씨 오버레이 생성 |
| yeori_signature.py | 서여리 시그니처 자동 삽입 |

### start_yeori.bat 자동 동기화 (2026-08-08)

- bat 실행 시 이 PC에 1시간 자동 동기화 작업 등록 여부 확인 → 없으면 자동 등록, 있으면 스킵
- 회사 PC에서도 git pull 후 bat 실행만으로 동일 설정 자동 적용 (별도 명령어 불필요)
- "없으면 등록 / 있으면 스킵" 양쪽 경로 실제 검증 완료

### 고도화-8 이전 완료 항목 (06-21 기준)

<details>
<summary>펼치기</summary>

- 영상 만들기 탭 자막 시스템 전면 구축 (423b668 ~ f00d617)
- 다중 클립 트림 시스템 (8928265 ~ e7b46ef)
- G4 스타트 프레임 자동 연결 (gpoints.json selectedImage 필드)
- VideoTab 전체 일괄 합성 버튼 (/api/ffmpeg 연동)
- EP3 실전 테스트 완주 (G1~G2, 경로 버그 해결)
- A Creative Cutter CapCut draft_content.json 외부 조작 경로 폐기 → FFmpeg 직접 합성으로 전환
- studio-state.json OneDrive 동기화 전환 (git 추적 제외)
- TTS 탭 — 전역 상태 보존 + 영상 자막 자동 동기화 (eca548a)

</details>

---

## 🗺️ 자동화 전체 현황 (2026-08-16 기준)

| 단계 | 상태 | 비고 |
|------|------|------|
| Step 0 트렌드 수집 | 🟡 부분 자동화 | TREND RADAR v7, 후보풀 탭 연결 완료 |
| Step 1 후보 선정 | ✅ 완료 | 후보풀 → 코디젠 핸드오프 |
| G1 대본 생성 | ✅ 완료 | /api/generate-script, codebook v1.0.0 |
| G2 이미지 생성 | ✅ 완료 | flow-automation.js, MCP studio_run_g2 |
| G3 TTS | ✅ 완료 | ElevenLabs 연동, 자막 자동 동기화 |
| G4 영상 생성 | 🟡 부분 자동화 | video-automation.js 완성, VideoTab UI 미연결. 타임아웃(15분) 처리는 완료. **크레딧 게이트 신규(2026-08-16)** |
| G5 편집 | 🟡 부분 자동화 | FFmpeg 합성 완성, pipeline-leader G5 체이닝 확인 |
| G6 업로드 | ⬜ 미구현 | |
| **오케스트레이터** | ✅ **완료** | **에이전트 리더 탭 ↔ pipeline-leader.js 연결, 채팅 소통 기능** |
| **산출물 모음(deliverables)** | ✅ **완료(2026-08-16)** | **G2~G5 승인/완료 시 `downloads/deliverables/{code}/`에 자동 수집** |

---

## ⚠️ 핵심 메모

### MCP 브릿지
- Quick Tunnel URL은 PC 재시작마다 변경 → `MCP_BRIDGE_URL` 갱신 + Vercel redeploy 필요
- 브릿지 끊김 시 `get_studio_state` 실패 → `recent_chats(n=3)` 폴백으로 컨텍스트 재구성
- `MCP_PUBLIC_SECRET`: 값은 문서에 적지 말 것 — Vercel 환경변수에서 직접 확인 (⚠️ 과거 버전의 이 문서에 평문으로 실려 GitHub public 저장소에 노출된 이력 있음 — 로테이션 권장, 2026-08-10 확인)

### 3개 도구 연결 구조 (2026-08-10 완성)
```
트렌드레이더(후보풀 탭)
    ↓ promoteCandidateToG1() — localStorage → code_generator_v1.html
코디젠 → /api/generate-script
    ↓ (스튜디오 에피소드 등록)
에이전트 리더 탭
    ↓ /api/pipeline/start (채팅 액션 파싱 또는 직접 버튼)
pipeline-leader.js — MCP G1→G5 체이닝
```

### 실행 환경
- `start_yeori.bat` — proxy.js(3001) + Vite(5173) + Chrome CDP(9222) + 1시간 자동동기화 등록
- ⚠️ Chrome CDP 포트 9222: `/api/run-video`와 에이전트 리더 영상 에이전트 동시 실행 금지 (Puppeteer 세션 충돌)
- ⚠️ node 스크립트 실행 전 `$env:NODE_OPTIONS=""` 초기화 필요 (양 PC 공통)
- Claude API 모델명: `claude-sonnet-4-6`

### 경로
- **`downloads/deliverables/{episodeCode}/`(신규, 2026-08-15)**: G2~G5 승인 시 자동 수집되는 산출물 모음 — `downloads/final/ep{N}/`(퍼블리싱 탭의 CapCut 편집 끝난 발행용 파일)과는 다른 폴더이니 혼동 주의
- **`downloads/_archive_2026-08-15/`**: 리셋 때 옮긴 옛 ep번호 폴더들(ep2/ep3/ep98/ep99 등 테스트 데이터, SF_E01/IG_R_E01_AI는 복원해서 뺐음) + 리셋 전 studio-state.json/gpoints.json 백업
- 집 PC: `C:\yeori-studio\` (git 루트) / `C:\yeori-studio\app\`
- 회사 PC: `C:\Users\won56\OneDrive - CTEC\문서\GitHub\yeori-studio\yeori-studio`
- GitHub: `J-xeses/yeori-studio` (master 브랜치)
- Vercel: `yeori-studio.vercel.app`

### 캐릭터 일관성
- 헤어: `hair is long, NOT short` 이중 강조 유지
- ElevenLabs 보이스 ID: `RmYuvmCbqOMBJxDLW4k8`
- Google Flow 프롬프트 내 "서여리"/"Seo Yeori" 직접 사용 금지 → "20대 초반 한국 여성"

---

## 🔄 이 파일 업데이트 방법
세션 끝날 때 "STATUS 업데이트해줘" → 완료된 것 이동 + 새 작업 추가


---
### 2026-08-27 (MCP 자동 기록)
proxy.js MCP 라우터에 5개 도구 추가: git_commit_push, update_status_md, restart_proxy, vercel_redeploy(유비 디렉터 대상), read_file(downloads/·app/ 하위 제한). 전부 실제 호출로 검증 완료.


---
### 2026-08-30 (MCP 자동 기록)
### 2026-08-30 (고도화-13 완료 기록)

**Worker 버그 수정 및 MakingTab 재구성:**

| 항목 | 커밋 |
|------|------|
| MakingTab.jsx 컷 목록 중심 UI 재구성 — 타입별(GRAPHIC/BROLL/CAPCUT/YEORI) 제작 버튼 + proxy.js `/api/download-broll-cut` 추가 | d87e72a |
| task-queue-worker.js stdin 방식으로 수정 (shell:true + argv → stdin pipe) — Windows 공백 파싱 버그 수정 | 1d08e74 |
| task-queue-worker.js shell:false로 변경 — DEP0190 경고 제거 | 011e198 (push 필요) |

**Worker 정상 작동 확인**: worker-test.txt 생성 성공 (2026-08-29 07:20)

**미완료:**
- shell:false 커밋 git push 누락 → push 필요
- MakingTab 브라우저 실제 동작 검증 미완료
- GRAPHIC/BROLL 타입 실제 제작 검증 미완료
- /api/file-info + /api/extract-frame 엔드포인트 추가 필요 (Claude AI가 직접 영상 내용 확인용)



---
### 2026-08-30 (MCP 자동 기록)
### 2026-08-30 (Worker 버그 추가 수정)

**Worker ENOENT 버그 수정 (9ed4169, push 완료):**
- shell:false + claude.cmd 조합 → ENOENT 확정 (CVE-2024-27980 이후 Windows 제약)
- resolveClaudeExe() 추가: (a) TASK_QUEUE_CLAUDE_PATH 환경변수 → (b) claude.exe 직접 경로 → (c) 폴백 shell:true
- @임시파일 방식 실측 검증 완료 (claude.exe + shell:false + -p @tmpfile → 정상 동작 확인)
- Worker 실제 e2e 테스트 통과 (close code:0, parsed result 정상)

**현재 Worker 상태: 정상 작동 확인 ✅**

**STATUS.md 정정:**
- "shell:false 커밋 push 필요" → 이미 완료 (9ed4169)
- "shell:false 수정 커밋 push 누락" → 수정됨



---
### 2026-08-30 (MCP 자동 기록)
### 2026-08-30 (고도화-14 MakingTab 완성)

**MakingTab 유형별 제작 기능 완성 (성준님 직접 구현, 478f697 / a90a9b3, push 완료):**

| 항목 | 내용 |
|------|------|
| fillTemplate 서버 통일 | 문구 선택 순서: subtitle → videoPrompt 따옴표 → imagePrompt [캡션] → dialogue → narration → scene. white-space:pre-line, word-break:keep-all, 80px, sub-text 제거 |
| 유형별 기본 제작 스타일 등록 | localStorage making_type_styles_v1. 기본 제작 방식(CAPCUT: HTML캡처/CapCut녹화, BROLL: Pexels/녹화), 기본 HTML 파일 지정, 자동 템플릿 시각 스타일(배경색·글자색·크기·굵기·정렬) + 라이브 미리보기 |
| renderHtmlCapturePanel 통합 | GRAPHIC/CAPCUT(html) 패널 단일화. [제작 실행]은 항상 /api/graphic-capture로 단일화 |
| CAPCUT 기본 HTML 등록 | RL02_DM_mockup_v3.html 등록 → 새로고침 후에도 유지. CUT 2 제작 실행 → DM 목업 isolate 캡처 성공 ✅ |

**검증 완료:**
- CUT 1 GRAPHIC 자동 템플릿 제작 실행 ✅
- CUT 2 CAPCUT + RL02_DM_mockup_v3.html 커스텀 HTML 제작 실행 ✅ (DM 목업 isolate 캡처)
- npm run build 통과 ✅

**큐 미처리 작업 (성준님 직접 해결로 불필요):**
- task_1788063011854 (file-info/extract-frame) — 취소
- task_1788064486191 (HTML 드롭다운 연동) — 성준님 방식으로 대체
- task_1788065164779 (instaNum 폴백) — 성준님 방식으로 대체

**다음 작업:**
- CUT 3, 5 CAPCUT 제작 검증
- BROLL CUT 4 (YEORI 타입) 확인
- 메이킹 필름 전체 조립 실행 검증



---
### 2026-08-30 (MCP 자동 기록)
### 2026-08-30 (고도화-14 손글씨 오버레이 + Worker 완전 정상화)

**Worker spawn EINVAL 수정 (a5097d5, push 완료):**
- 원인: TASK_QUEUE_CLAUDE_PATH=claude.cmd + shell:false → Windows CVE-2024-27980 제약
- 수정: override 경로 옆 claude.exe 우선 시도, .cmd/.bat/.ps1이면 shell:true 경유
- 검증: 06:39 사이클에 실제 작업 처리 완료 ✅

**손글씨 오버레이 기능 완성 (55c5f7f, push 완료):**
- proxy.js: POST /api/handwriting-overlay (scenes → config JSON → handwriting_overlay.py → cut_NN_overlay.mp4)
- MakingTab.jsx: 씬별 텍스트/위치/말풍선/색상/데코/화살표+방향/시간 설정 UI + [오버레이 적용]
- handwriting_overlay.py: ffprobe 베이스 길이 측정 + -t 명시 + veryfast preset (4초 클립 1.8초 처리)
- Pillow 12.3.0 설치 완료
- 검증: cut_02_overlay.mp4 63KB 생성, 구름 말풍선+화살표+✨+서여리 시그니처 확인 ✅

**유형별 기본 제작 스타일 (localStorage making_type_styles_v1):**
- GRAPHIC: 자동 템플릿 스타일 설정
- CAPCUT: HTML 캡처 기본, RL02_DM_mockup_v3.html 등록
- BROLL: Pexels 검색 기본

**다음 작업:**
- CAPCUT 기본 HTML을 컷별로 다르게 설정하는 방법 필요 (CUT 1은 자동템플릿, CUT 2/3은 DM 목업)
- CUT 3, 5 제작 검증
- 메이킹 필름 전체 조립 실행 검증
- IG_R02 손글씨 오버레이 컷별 씬 설정 (CUT 1~5)



---
### 2026-08-30 (MCP 자동 기록)

## 고도화-15 세션 완료 (2026-08-30)

### 확인된 것
- Worker 완전 정상 (a5097d5 이후, 마지막 EINVAL 06:14, 이후 clean)
- VideoTab AI 영상 UI / FFmpeg 합성 — STATUS.md와 달리 이미 구현되어 있었음 (코드 피드백 확인)
- TEST_OVERLAY 에피소드 생성 완료 (G1:3컷 승인, 이미지/영상 파일 존재)

### 구조 변경
- Project Instructions 3개 프로젝트(AI 고도화 / 서여리 채널 / AI 유튜브)에 세션 시작/종료 루프 강제화
- 세션 시작: Notion 마스터 허브 + 에피소드 DB + studio_get_status 먼저 읽기
- 세션 종료: Notion + STATUS.md 업데이트 완료 후 종료

### 다음 세션 즉시 할 것
1. TEST_OVERLAY — CP 필드 포함 v3 표준 대본으로 GRAPHIC/CAPCUT 실제 제작 검증
2. 손글씨 오버레이 (/api/handwriting-overlay) 구현
3. ScriptGenTab.jsx pc.ac → pc.at 마이그레이션


---
### 2026-08-31 ~ 09-01 (메이킹 탭 자동 편집 파이프라인 완성 + 유비 디렉터 정비)

#### 손글씨 오버레이 재작업 — "그림1" 수준 (커밋 계열, push 완료)
- 자막 버블스러운 인위적 표현 → 손으로 쓴 느낌. 다크 헤일로(다층 블러 섀도) +
  소프트 라디얼 비네트 + 얇은 컬러 스트로크, 검정 아웃라인 제거. 폰트 Gaegu-Bold(OFL,
  번들) → Nanum Pen 폴백. seeded mulberry32 결정적 2-pass.
- 3벌 동기화: `yubi-director/lib/handwriting.js` + `lib/handwriting-preview.js` +
  `yeori-studio/app/scripts/handwriting_overlay.py`. 장면당 손글씨 주석 2~3개(사물
  자기소개 라벨 포함) 산포.

#### 유비 디렉터
- 사용 매뉴얼 독립 HTML 3벌 동기화(`~/Desktop/유비 디렉터 매뉴얼.html`,
  `yubi-director/docs/manual.html`, 아티팩트). "인물 흰 테두리(누끼)" 내용 전부 제외.
  성준이 유비 의도 받아 "콘텐츠 틀" 잡아주는 5단계 핸드오프 포함.
- AI 소스 생성 무드 + 디렉터 UI를 유비 실제 인스타(모노톤 어반)로 조정. `app/globals.css`
  로즈/골드 → 무채색(검정 그라운드·실버 강조). `proposals` 프롬프트 가짜"Swan Beauty" 삭제.
  AI 이미지 스타일가이드 `…/03. 제작엔진/유비_이미지_스타일가이드.md` 신규.

#### 메이킹 탭 자동실행 — 제작유형별 (커밋 `b2af9d1` → `db5b81c`)
- **유형별 자동실행 카드**: MANUAL_TYPES(GRAPHIC/BROLL/CAPCUT) 컷 순회 일괄 제작.
- **정지 그래픽 기본 모션** (`8234859`): `graphicMotionVf` none/zoom-in/-out/fade/zoom-in-fade.
- **애니메이션 그래픽 캡처** (`d24ee0a`): rise/pop/type-in — CSS 애니 클럭을 프레임마다
  `a.currentTime=t`로 수동 진행 → 스크린샷 N장 → ffmpeg. CAPCUT 데스크톱 녹화 컷을
  "HTML+애니 모션"으로 대체 가능.
- **`POST /api/broll-auto`** (`8234859`): 컷 묘사 → `aiPexelsQuery`(claude-sonnet-4-6)
  영어 검색어 → Pexels → 길이 근접 클립 자동.
- **`POST /api/capture-video-url`** (`8fe61ee`): 페이지/미디어 URL → puppeteer 헤드리스
  미디어 URL 추출 → ffmpeg. 봇차단(Pexels)·blob·canvas는 실패(422) → 수동.
- **CapCut 세미오토** (`db5b81c`): `/api/capcut-cdp` + `/api/capcut-semiauto` —
  헤어라인 리셰이프 등 편집만 자동, 내보내기는 수동. 전용 Chrome 9222 + 에디터 탭 전제.

#### 스튜디오 소스 → 메이킹 탭 컷 (커밋 `9d0939f`)
- RL03 분석: 약간 움직이는 초상 클립은 **스튜디오(영상생성)가 만들고** 메이킹 탭은
  규격화+손글씨. 편집효과로 동작 흉내내지 않음(사용자 피드백).
- **`POST /api/source-to-cut {epNum,cutNo,srcPath,duration,trimStart,trimMode,motion,fit}`**:
  로컬 이미지/영상 → `downloads/video/ep{N}/cut_NN.mp4`(1080×1920). 영상=trim+fit,
  이미지=fit+모션. `GET /api/source-scan?epNum` 소스 후보 목록. CP 있으면 손글씨 이어짐.
- 미리보기 "지지직" 플리커 수정: `?t=${Date.now()}` JSX 렌더 → `_ts` result state 저장 +
  videoStatus 폴링 dedup.

#### downloads 폴더 규약 통일 (커밋 `185349b`)
- `downloads/making/ep{N}/source/{studio,upload,stock}/` + `raw/` + `hw_stills/`.
  최종 컷은 `downloads/video/ep{N}/cut_NN.mp4`(불변). 규약 문서
  `downloads/making/README.md`(downloads/는 gitignore).
- `source-scan` 재작성(중복 제거·isFile 체크·group 라벨). `scene/ep99` → `source/studio` 이동.
- 루트 디버그 잔해(`bisect*.log`, `debug_*.png` 38개 등) 정리 (`dc0992d`).

#### 이중 모션 가드 (커밋 `f479cc4`)
- 메이킹 탭 자동 편집효과(그래픽 모션·s2c 줌·BROLL 실사) 위에 A Creative Cutter가
  켄번스를 또 얹던 문제.
- `recordCutMotion()` → `downloads/video/ep{N}/.motion-manifest.json`에 컷별
  `{method,motion,baked}` 기록. s2c 정지+모션없음만 `baked:false`, 나머지 메이킹 산출물
  `baked:true`. G4 YEORI는 기록 안 함(켄번스 유지).
- `run-cutter.js`가 (1)매니페스트 baked (2)editMeta cutType∈{GRAPHIC,BROLL,CAPCUT}로
  컷별 켄번스 스킵. `EditMetaTab.buildMeta()`에 cutType 추가.

#### 자동 커버리지 현황
텍스트/그래픽/모션 = 완전자동 ✅ / BROLL = AI자동(검토권장) 🟢 / 화면녹화URL = 자동 🟢 /
스튜디오 소스 컷 = source-to-cut 🟢 / CapCut 헤어라인 = 세미오토(편집 자동, export 수동) 🟡 /
순수 수동 색보정만 남음.

#### 다음 후보 4건 완료 (커밋 `f0877fd`)
- **메이킹 매니페스트 확장**: `.motion-manifest.json`에 `duration·producedAt`,
  손글씨 시 `overlay/overlayAt`. `buildStudioStatusPayload`가 컷별 `making{...}` +
  `hasOverlayVideo` + `dirtyVsAssemble`(조립본 mtime 대비) 노출. summary에
  `hasVideo·made·overlay·dirtyVsAssemble` 집계.
- **G4 자동 연동**: MakingTab useEffect — GRAPHIC/BROLL/CAPCUT 컷은 `cut_NN.mp4`
  확인되면 G4 자동. 리더 대시보드·매트릭스가 메이킹 진행 반영. YEORI는 제외(사람 승인).
- **길이 단일 규칙**: `src/lib/cutDuration.js` — `sec→duration→estimateDuration(대본)→5`.
  MakingTab 8곳 + EditMetaTab buildMeta 공유.
- **편집메타 컷분석 미리보기**: `analyzeCut`이 `cut_NN_overlay.mp4→cut_NN.mp4` HEAD
  확인해 자동 로드. 수동 파일선택은 폴백.

#### 메이킹 컷 진행 위젯 완료 (커밋 `209e797`)
- `GET /api/episode-making-status`(무인증) — GRAPHIC/BROLL/CAPCUT 컷의 done/overlay/
  dirty + 컷별 상세. `DashboardTab`에 "메이킹 컷" 카드(유형색 칩, ✍ 손글씨, ↻ 재조립,
  5초 폴링). 매니페스트 없는 구컷은 hasVideo만으로 완료 표시.

#### 컷 싱크 패널 완료 (커밋 `30a4e65`)
- `GET /api/cut-timing?epNum` — 컷별 ffprobe 실측(영상/음성/Δ) + status + 처방값
  (suggestSpeed = audio/video, suggestVideoDur = ceil(audio)). 이전 컷분석의
  "음성 길이"(글자수÷5 추정) → 실측으로 대체.
- EditMetaTab 컷분석 탭 상단 "컷 싱크" 표 — 처방 버튼:
  "영상 Ns로"(cut.duration 갱신 + VideoTab 딥링크) / "TTS ×R"(TTSTab 딥링크) /
  "여운 수용"(cut.duration = 음성 길이). `cutDuration()` 통해 자막·조립 자동 반영.
- 딥링크: `ttsTabState.focusCutId` 추가(TTSTab 소비 후 해제), VideoTab은 기존
  `selectedCutId` 재사용.

#### 콘텐츠별 최종 조립 분기 — 1단계 완료 (커밋 `6dd906e`)
- **`finishMode`** 에피소드 필드 — `src/lib/finishMode.js` `resolveFinishMode()`:
  명시값 우선, 없으면 `contentType==='LF' → cutter`, 그 외 `assemble`.
  ScriptGenTab 에피소드 설정에 "완성 방식" 셀렉트.
- **EditMetaTab `runACC` 분기**:
  · `assemble`(인스타·틱톡): 메타→저장→SRT(음성없으면 skip)→`/api/making-assemble`
    →`/api/promote-making-to-raw`(→`output/ep{N}/ep{N}_raw.mp4`, 발행이 찾는 자리)→G5 자동.
    이중 모션 가드·손글씨본 우선·규격 재인코딩 다 반영됨. **end-to-end 무인 완성.**
  · `cutter`(서여리 시리즈): 메타→저장→SRT→concat-video(raw)→send-to-cutter.
- 죽은 `generate-capcut-spec` 단계 양쪽 다 제거. `POST /api/promote-making-to-raw` 신설.
- 검증: ep99 assemble — making-assemble(cuts 1~3, 11s)→promote→check-final이 raw 인식.

#### CapCut 연동 2단계 완료 (커밋 `e26550b`)
사용자 결정: **에피소드별 프로젝트 분리**(혼선 방지).
- `downloads/video/capcut_config.json` `{ draftRoot?, templateProject }`.
  draftRoot 생략 시 `%LOCALAPPDATA%\CapCut\...\com.lveditor.draft` 자동.
- `ensureEpisodeCapcutProject(episodeCode)` — `yeori_{code}` 폴더 없으면 템플릿
  프로젝트 `fs.cpSync` 복제 + `draft_meta_info.json` 갱신(경로·이름·id·타임스탬프·
  클라우드 흔적 제거). run-cutter가 세그먼트 템플릿으로 쓸 클립 1개는 템플릿에 있어야 함.
- `writeCutterInputJson()` → `output/ep{N}/cutter_input.json`.
  `draft` = `프로젝트/draft_content.json` **파일** 경로(run-cutter가 folder 아닌 file 기대 — 옛 ep2 json이 folder라 원래 안 됐던 것).
- `send-to-cutter`가 run-cutter 전에 위 둘 실행 + `kenburns` 파라미터, 응답에 `project`.
- `GET/POST /api/capcut-config`. EditMetaTab "최종 조립" 패널에 cutter 전용 블록
  (프로젝트명 표시 · 켄번스 셀렉트 · 템플릿 미설정 시 드롭다운+저장).
- 검증: 템플릿=0614 → ep99 send-to-cutter → `yeori_TEST_OVERLAY` 복제 + cutter_input.json
  + run-cutter 3세그먼트 정상(이중모션가드로 켄번스 스킵).
- **전제(사용자 1회 작업):** CapCut에서 클립 1개짜리 빈 프로젝트 만들어 templateProject로 지정.
- `send-to-cutter` 순서 수정(`26550b` 후속): CapCut 종료 → run-cutter → 재실행.
  (기존엔 편집 후 종료라 CapCut이 파일 물고 있으면 씹힘.)
- CapCut 재실행 시 뜨는 팝업은 자동화와 무관 — 편집은 CapCut 닫힌 상태에서 끝남,
  재실행은 사람이 프로젝트 여는 용도.

#### editIntent 컷별 켄번스 자동결정 (커밋 `f0269ff`)
지시서 `…\04. 편집영상 제작기능 고도화\claude_code_task_edit_intent.md` 기준 + 저장소 실제 조정.
- `POST /api/build-edit-intent` (무인증, 순수) — 대본 SH/CA/AT/MD → `{kenburns, reason, source}`.
  우선순위 CA > SH(+MD) > AT_EM. 전환형(`SH_MCU → SH_CU`) 끝값·복수(`AT_x + AT_y`) 리스트 파싱.
  켄번스명은 run-cutter 내부 효과명으로 통일.
- `run-cutter.js`: `cutKbMode = motionBaked ? 'none' : (intentKb || kbMode)`.
  **우선순위: 이중모션가드 > editIntent > 전역 kbMode.**
- `EditMetaTab`: buildMeta에 editIntent+SH/CA/AT/MD, "🎬 편집 의도 생성" 버튼, 메타표 "연출" 칸.
- 지시서 대비 수정: 경로(src/tabs), 필드(masterCode.sh 등), dispatch UPDATE_CUT, 코드 파싱, 값 정규화.
- 검증: ep99 seg1 zoomIn / seg2 leftToRight / seg3(GRAPHIC) keyframe 0.

#### 이미지 생성 진행 신호 2건 수정 (커밋 `e4f3e96`)
- **ScriptGenTab `approveG1`**: 전체 G1 승인 → 스튜디오 탭 자동 이동이 다중 컷에서
  안 됐음. `fe94711` 마이그레이션이 `gData[cut_N]` → `gData[episodeCode][cut_N]`로
  여러 곳 고쳤는데 `approveG1`의 `allDone` 체크 한 줄을 놓침. → `updated[episodeCode]?.[...]`로 수정.
- **StudioTab**: Flow/Gemini 이미지 생성·업로드·재조회 8곳이 `g3`(음성)를 자동
  마킹하고 있었음(`g2` 아님). Flow 이미지 있는 컷이 대시보드·에이전트에서 "G3 음성 완료"로
  표시되던 원인. 전부 제거 — "생성됨"은 `hasImage`(파일)가, `g2`는 사람 승인 버튼만.
- 기존 에피소드의 잘못 찍힌 `g3`는 이 커밋으로 정리 안 됨(재작업 시 자연 해소).

#### 다중 캐릭터 시스템 Phase 1 (커밋 `2f05b47`)
Flow 이미지 생성이 서여리 단일 하드코딩 → 2인 이상 등장 컷(한지아 등) 지원.
- `downloads/flow/characters.json`(gitignore) — 캐릭터별 name/aliases/face/closeup/
  descriptor/flowCharacterName. 서여리 마이그레이션 + 한지아 추가(얼굴=시그니처
  클로즈업, descriptor=Claude vision).
- `GET/POST /api/characters`, `POST /api/characters/:id/analyze`(vision → descriptor).
- `run-flow`가 컷 CH 필드(`YR_TX + JIA`)를 캐릭터 레코드로 해석해 prompts.json
  `cut.characters`에 실음. 못 찾으면 primary 폴백.
- `flow-automation.js`: `injectCharacterDescriptors` — IP의 `WOMAN N (Name):` 라벨 뒤에
  해당 인물 descriptor 삽입(라벨 없으면 맨 앞). `uploadReferenceImages`가 에피소드
  등장 인물 전원 얼굴 레퍼런스 업로드.
#### 다중 캐릭터 Phase 2 (커밋 `ab9b5c5`)
- `ensureFlowCharactersRegistered(page, charIds)` — 이미지 생성 흐름 프로젝트 생성 직전,
  에피소드 등장 캐릭터 중 `flowRegistered` 아닌 것을 Flow "캐릭터" 라이브러리에 순회 등록,
  성공 시 characters.json에 기록. 실패해도 생성 계속(미디어 풀 폴백). `--no-char-register` 스킵.
- `registerCharacterWithImage(page, img, {name, matchNames})` 파라미터화(서여리 하드코딩 제거).
- `--register-character[=id] [--force]` characters.json 순회로 일반화.
- `findReferenceThumbs`/`processCut` — `yeori-face/closeup` 하드코딩 → `wantedRefBasenames()`
  (등장 캐릭터 refBasename)로 다중 인물 썸네일 탐색·드래그. `result.found{basename:pos}`.
- jia 레퍼런스 flatten(`jia-face.jpg` 등, yeori 규칙 통일) + `refBasename` 필드.
- puppeteer 부분은 실제 Flow 실행 시 검증 필요.

## 2026-09-02 (영상 = 수동 제작 전환 · 스튜디오는 추적/업로드만) — 커밋 `4fcbe4e`

**배경**: Flow/Veo puppeteer 자동화(`flow-automation.js` 이미지 · `video-automation.js` 영상)가
Google `labs.google/fx` UI 변경 때마다 깨져서(2026-09-01 테스트: `createNewFlowProject`가
"새 프로젝트" 클릭 후 `/project/` 이동 감지 15초 타임아웃, `/characters` 페이지는 빈 화면)
파이프라인 신뢰성을 못 지킴. 결정: **이미지는 자동(추후 Gemini API 브로커), 영상은 당분간 수동**.
사용자가 브라우저에서 직접 Veo/Flow 제작 → 스튜디오는 진행현황 추적 + 완성본 업로드만.
서여리 차별화 요소가 "대부분 영상으로 움직이는 실사 장면"이라 LF는 영상 비중 높게, IG는 낮게.

- **`src/lib/videoPolicy.js` (신규)** — `finishMode.js`와 같은 패턴.
  - `resolveVideoPolicy(episode)` → `episode.videoPolicy` 우선, 없으면 contentType:
    LF→`video-first`, SF→`mixed`, 그 외(IG_R/IG_P/IG_S/TK)→`image-first`.
  - `resolveCutVideoMode(cut, episode)` → `veo`|`motion`|`still`. 우선순위: `cut.videoMode`
    명시 > GRAPHIC/CAPCUT/BROLL은 항상 `motion` > 정책 + 대사유무.
    video-first: 대사있으면 veo/없으면 motion · mixed: veo/still · image-first: motion/still.
  - `needsManualVideo(cut, episode)` = `resolveCutVideoMode === 'veo'`.
- **proxy.js**
  - `GET /api/episode-video-checklist?epNum` — `{policy, contentType, total, veoNeeded,
    veoDone, cuts:[{no, cutType, videoMode, needsManualVideo, cutMark, dialogue, narration,
    videoPrompt, duration, startFrame, hasImage/hasAudio/hasVideo, g2, g4}]}`. startFrame =
    G2 선택 이미지(flowDir) 또는 `cut_NN(_a).jpg`.
  - `POST /api/upload-cut-video?epNum=&cutNo=&trimTo=&keepAudio=1` — raw body 스트림,
    ffmpeg로 1080×1920 cover 정규화 + `-t trimTo` 트림 + (keepAudio=1이면 aac 유지/아니면 -an),
    `cut_NN.mp4` 저장, `recordCutMotion(method:'veo-manual', baked:true)` 기록.
  - `serverVideoPolicy`/`serverCutVideoMode` — videoPolicy.js 서버 사본(동기 유지).
  - `/api/run-video`, `mcp /studio-run-g4`, MCP 도구 `studio_run_g4` → **DEPRECATED 주석**.
    수동 재시도용으로만 남김, 파이프라인 자동 호출 없음.
- **VideoTab.jsx** — 스크롤 상단에 "영상 체크리스트" 접이식 패널. 정책·veoNeeded/Done 표시,
  컷별 `videoMode` 셀렉트(→ `UPDATE_CUT {videoMode}`), veo 컷은 "VP 복사" · "시작 프레임 저장"
  (`<a download>`) · "Veo 오디오 유지(립싱크)" 체크(기본=대사 유무) · "완성본 mp4 업로드".
- **pipeline-leader.js** — **G2·G4 둘 다** 자동 트리거 블록 제거(G2는 커밋 `<G2fix>`에서).
  `stageInRange('g2'|'g4')`면 "수동 제작 대기 — 컷 N,M" 로그만. `g2/g4InFlight`·`*StartedAt`·
  `*_TIMEOUT_MS` 죽은 코드 정리. "승인대기" 알림(hasImage/hasVideo && !g2/g4)은 유지.
- `mcp /studio-run-g2`·`studio_run_g2`도 DEPRECATED 표기. 수동 재시도용만.

### 이미지·영상 수동 전환 후 나머지 파이프라인 자동화 상태 (2026-09-02 점검 + 실측)
- **자동으로 도는 것**: G1 대본생성(script_generator.py)+사람승인 · G3 TTS(ElevenLabs API 직접,
  이미지와 독립 — 대사만 있으면 병렬 진행) · 메이킹 탭 GRAPHIC/CAPCUT/BROLL 컷(Flow/Veo 안 씀,
  직접 `cut_NN.mp4`) · editIntent·컷싱크(`cut-timing`, 영상+오디오 있어야 측정) ·
  G5 편집메타→SRT→concat(전 컷 g4 승인 시) · `assemble_making_film`/`run-cutter`.
- **게이트는 사람 대기로 정상**: G2 승인 없으면 다음 단계 대기, G4 승인 없으면 G5 대기 — 올바른 동작.
- **의존성**: G3는 G2 불필요(병렬 가능) / G5·컷싱크는 수동 영상 업로드가 선행돼야 함.
- **버그 발견+수정 (`<G3fix>`)**: `pipeline-leader.isG3Complete`가 `c.dialogue`(원문)를 봤는데
  MCP 페이로드는 `c.hasDialogue`(불리언)만 줌 → 항상 "G3 완료"로 오판 → 리더가 TTS를 영영
  자동 트리거 안 했음. `hasDialogue`/`hasNarration`로 수정. LF_T01 실측: 수정 후 리더가
  TTS 2건 생성 → `seoyeori/YU/LF_T/LF_T01/03_audio/cut_0N.mp3` 정상.
- **미해결(사소, 기존)**: 멀티스피커 대사(`지아 "..." / 여리 "..."`)를 TTS가 화자명·`/`까지
  읽음. 화자별 분리 TTS나 라벨 스트립 필요 — 별건.

### R99/R03 파이프라인 테스트 (2026-09-03)
**1차(R99, R03)**: 이미지·영상을 더미로 채워 배관/게이팅/파서 로직만 검증 → 보고를
"성공/생성"으로 과장했다가 정정(R99는 스크립트만, R03은 스크립트+실제 TTS만 남기고 정리).
**2차(R03)**: `make_graphic_cut` MCP로 GRAPHIC/CAPCUT 컷 실제 자동 생성 + 사용자 Veo 클립 →
진짜 60초 `ep98_raw.mp4` 완주 (아래 R03 항목 참조).
→ 스튜디오 자동화는 있고 동작함. GRAPHIC/CAPCUT(html모드)=`make_graphic_cut`,
BROLL=`download_broll_cut`, TTS=`studio_run_g3`, concat=`studio_run_g5` 전부 API/헤드리스.
이미지·영상(veo)만 수동.

**R99** (RL02 복제, `ep_test_r99`, 5컷 CAPCUT4+YEORI1, 음성 없음) — 발견·수정한 버그:
- **pipeline-leader가 모든 컷이 G1~G5 다 거친다고 가정** → GRAPHIC/CAPCUT/BROLL 컷도
  "이미지 수동 제작 대기"로 잘못 보고, `isStageComplete`가 영영 false로 매 사이클 재시도.
  → `MAKING_TYPES`(GRAPHIC/CAPCUT/BROLL) · `needsGenImage` · `needsG3` · `stageApplies` ·
  `cutStageDone`(메이킹 컷 g4는 mp4 존재로 완료 취급) 도입.
  · G2 대기 = 생성 이미지 필요 컷만 · "제작" 로그 신규(메이킹 탭 대기, 유형별) ·
    G4 대기 = Veo 필요 컷만 · G5 게이트/승인대기도 메이킹 컷 반영.
- **`studio-run-g5`가 음성 없는 에피소드에서 전체 실패** — SRT 생성이 `audioDir` 없어 404 →
  G5 중단. → 음성 있는 컷 0개면 SRT 생략(자막은 CapCut CP 텍스트로 직접).
- (앞서) `isG3Complete`가 `c.dialogue` vs 페이로드 `c.hasDialogue` 불일치.

더미 입력으로 확인: 파서 컷타입 · 유형별 게이팅 로그 · G5 무음성 SRT 스킵 후 concat 배관 ·
멱등(재실행 "G5 이미 완료"). concat 산출물은 검정 더미 10초 — 내용 무의미.

**R03** (RL03 v3.0, `ep_test_r03`, 7컷 GRAPHIC3+CAPCUT2+YEORI2, 컷1 GRAPHIC+나레이션) —
- **버그**: V3 파서 `inferCutType`이 `[CUT 1]  GRAPHIC — 훅 텍스트` 헤더나 IP의
  "GRAPHIC 타입 — …" 마커를 안 읽어 7컷 전부 YEORI로 파싱(v3.0 포맷). →
  우선순위: ① 헤더 타입 토큰(parseCutHeaderMeta.headerType) ② IP "GRAPHIC|CAPCUT|BROLL 타입"
  / "이미지 생성 불필요" ③ PL 접두사. (`0183988`)
- **2차: 실제 콘텐츠로 완주 (2026-09-03)** — cut 4,5는 사용자가 8s Veo 클립 제작해서
  `04_making/`에 넣음 → `/api/upload-cut-video`로 `05_video/cut_0N.mp4` 정규화(1080×1920).
  cut 1,2,3,6,7은 **`/api/make-graphic-cut`(MCP `make_graphic_cut`)로 자동 생성** —
  htmlFile 생략 시 CP/나레이션으로 검정배경+텍스트 템플릿 자동 채움 → HTML→헤드리스 캡처→mp4.
  G3(cut1 TTS)·G4(cut4,5)·메이킹 컷 자동완료 → **G5 concat → `ep98_raw.mp4` 진짜 60초 3.3MB**
  (스크립트 목표 60s 정확히 일치) + `ep98.srt`.
- **영상 직접 제작 컷 G2 스킵** (`b24f839`): YEORI 컷을 시작프레임 없이 text→video로 만들면
  스틸이 없어 "G2 이미지 대기"로 남던 것 → `stageApplies(c,'g2') = needsGenImage && !hasVideo`.
- **CAPCUT 컷 2,3 = 화면 녹화 대신 HTML 재현 (커밋 `98b612d`)**: Flow/ElevenLabs
  화면을 실제 녹화 안 하고 CSS @keyframes 재현 HTML(`01_script/rl03_screen.html`)을
  `make_graphic_cut`(htmlFile + motion=type-in)이 프레임 단위 캡처 → cut_02(9s, Flow 프롬프트
  타이핑+이미지 그리드 스크롤) · cut_03(14s, ElevenLabs 타이핑+재생+파형+"⚠Adam(남성)" 반전+💧).
  벤더 UI 의존 없음, 결정적. 가이드·예시 = `app/assets/screen-scenario/`.
- **R03 최종**: 7컷 전부 실제 → G5 재concat `ep98_raw.mp4` **정확히 60.0초** (script 목표 일치).
  cut1(5s auto텍스트)·cut2(9s Flow재현)·cut3(14s ElevenLabs재현)·cut4·5(7·8s 사용자 Veo)·
  cut6·7(8·9s auto텍스트) + ep98.srt(cut1 나레이션).
- **남은 것**: pipeline-leader가 GRAPHIC/CAPCUT 컷에 `make_graphic_cut`을 자동 호출하도록 배선
  (현재는 MakingTab UI 또는 수동 curl). 화면 재현 HTML은 컷마다 손으로 작성(템플릿화 여지).

### 실제 화면조작+녹화 모듈형 아키텍처 (2026-09-03, `8916822`)
HTML 재현(위) 말고 **실제 사이트를 조작·녹화**할 때. `app/scripts/screen-scenario/`:
- **시나리오 = 도구 무관 액션 JSON** (`scenarios/*.json`): `{action:'type', target:'text_field',
  text, cps}` 등. `target`은 `selectors` 맵으로 해석(브라우저=CSS/xpath/text,
  pyautogui=image/coord). 실행엔진만 바꾸면 다른 도구로.
- **Driver 교체가능** (`registry.js` 한 줄 + `Driver` 상속): `puppeteer` 구현,
  playwright/pyautogui는 클래스만 추가. `execute(step, selectors)` action별 매핑.
- **Recorder 교체가능**: `native`(page.screencast, 검증됨) / `gdigrab`(ffmpeg 창·영역) /
  `gamebar`(Win+Alt+R) / `obs`(WebSocket v5).
- `node scripts/screen-scenario/run.js <s.json> --ep 98 --cut 3 [--driver x --recorder y --debug-port N]`
  → `mediaPaths.videoDir(ep)/cut_NN.mp4` 정규화 저장.
- **target 자동 접속 (`2504cff`)**: 시나리오 `"target":"flow"|"elevenlabs"|{tool,path}` →
  새 Chrome 대신 **디버깅 Chrome(9222, 로그인된 flow 프로필)에 접속**(connectBrowser 패턴),
  도구 탭 재사용/새 탭. `{url}`/`{html}`이면 격리된 새 Chrome. teardown은 disconnect(안 닫음).
- 검증: `_selftest`(launch+native) 통과 · connect 모드(9222 Chrome → elevenlabs 탭 접속·생성) 확인.
  실사이트 셀렉터·gamebar/obs는 실기. connect+native는 불안정 → gdigrab.

### 메이킹 탭 '자동 녹화' 배선 (2026-09-03, 커밋 `8f15ef8`)
- **proxy**: `GET /api/screen-scenario/list?epNum&cutNo` — `scenarios/*.json` + 에피소드
  `01_script/*.json` 스캔, `for:{cut,episodeCode}`로 컷 매칭(`matched`) 표시. `POST
  /api/screen-scenario` — `run.js` spawn, 진행상황 SSE(`start/log/result/done`), 종료 0이면
  `recordCutMotion(...,{method:'screen-scenario',baked:true})` + `videoUrl`.
- **MakingTab**: CAPCUT 컷 record 모드에 "시나리오 자동 녹화" 패널 — 시나리오 select(자동
  매칭 선택)·↻·**자동 녹화** 버튼, 실시간 로그(`<pre>`), 완료 영상 미리보기(`<video>`).
  record 라디오 선택 시 목록 로드. 완료 후 videoStatus 폴링이 g4 자동 마킹.
- **시나리오 매핑**: `rl03_cut2_flow.json`→컷2, `rl03_cut3_elevenlabs.json`→컷3
  (`for:{cut,episodeCode:"IG_R03"}`).
### 녹화 방식 근본 수정 — CDP screencast (2026-09-03, 커밋 `3016d13`)
- **문제**: 8f15ef8의 gdigrab 검증은 틀렸음. gdigrab은 **데스크톱 좌표 영역**을 캡처 →
  그 자리에 다른 창(파일 탐색기 등)이 있으면 그게 녹화됨. `cut_02.mp4`가 Flow가 아닌
  탐색기 화면이었음. "파일 크기만으로 검증"도 오류(엉뚱한 창도 파일은 생성됨).
- **해결**: `recorder:"native"` 를 **CDP `Page.startScreencast`** 로 재구현(puppeteer 드라이버
  `nativeRecorder()`). 렌더러가 그리는 **페이지 픽셀을 직접** 수신 → OS 창 z-order·포커스·
  겹친 창·Chrome이 최상위가 아님 전부 무관(탭이 자기 창의 활성 탭이면 됨). 프레임별 수신
  타임스탬프로 concat → 고정 fps 정규화. connect 모드 기본 레코더로 채택.
- **내용 검증 단계 추가**(`runner.verifyContent`): 결과 mp4에서 10/50/90% 지점 프레임 3장
  추출 → JPEG 크기로 단색/빈 화면 판별(peak <5KB면 실패로 throw). 중간 프레임을
  `cut_NN_verify.jpg` 로 남김. SSE `done`에 `verifyUrl`·`verify`, MakingTab이 썸네일 표시.
- **proxy 버그**: `req.on('close')`가 최신 Node에서 "요청 본문 수신 완료"에도 발생 → 스폰
  직후 자식 kill(그래서 버튼 경로가 애초에 동작 안 했음). `res.on('close')` + `!writableEnded`
  체크로 수정.
- gdigrab는 잔존(브라우저 크롬/OS UI 녹화용): region + 짝수 픽셀 보정 + stop() 다단계.
- **검증(실측)**: IG_R03 컷2 — proxy `POST /api/screen-scenario` → connect 모드 Flow 탭
  → CDP screencast → 1080×1920 9s `cut_02.mp4`. **추출 프레임 육안 확인 = Google Flow
  웹 UI**(좌측 네비·서여리 이미지 그리드·프롬프트바). 프레임 JPEG ~230KB(단색 아님).

### screen-scenario 안정화 (2026-09-03~04, 커밋 `ec7f892`)
- `puppeteer.connect()` 하드 타임아웃 40s + 1회 재시도 → 실패 시 "디버깅 Chrome 재시작" 안내(hint).
- **프레임 하트비트**: `Page.startScreencast` 는 화면 변화 시에만 프레임을 줌 → 정적 wait 구간에
  결과 영상이 짧아짐. 130ms 갭이면 `Page.captureScreenshot` 강제(최소 ~8fps). duration 정확.
- **선택 스텝**: `step.optional=true` 면 실패해도 계속(재생 버튼처럼 생성 여부에 따라 없을 수 있는 것).
- `rl03_cut3_elevenlabs`: 한국어 UI 셀렉터('주요 텍스트 영역' / '음성 생성'), 로그인 필요.

### connect 8분→1초 — cdp 드라이버 (2026-09-03, 커밋 `eb5f4b2`)
- **문제**: `puppeteer.connect()` 가 브라우저 전체 attach 하면서 Flow/ElevenLabs 의
  stripe·recaptcha OOPIF·service_worker 에 붙으려다 **간헐적으로 수 분(실측 8분+) 멈춤**.
  MakingTab 버튼이 얼어붙은 것처럼 보임.
- **해결: `drivers/cdp-page.js`** — puppeteer 안 거치고 **대상 탭 하나의 CDP WebSocket**
  (`ws://…/devtools/page/<id>`)에만 직결. Page/Runtime/Input/DOM 도메인만. Node 전역
  WebSocket(무의존) + 최소 CDP JSON-RPC 클라이언트 내장. click=요소 중심좌표→
  `Input.dispatchMouseEvent`, type=`execCommand(selectAll→delete)`+`Input.insertText` 한 글자씩.
  nativeRecorder=`Page.startScreencast`+하트비트. teardown=소켓만 닫음(탭 유지).
  `registry`: connect 모드(target:'flow'|'elevenlabs') **기본 드라이버 = cdp**.
- `runner.normalize`: `fit='contain'` 추가(데스크톱 웹앱은 잘림 없이 흰 배경 레터박스),
  connect 모드 기본 contain.
- **검증(실측 IG_R03 cut3)**: connect **1초** · 실제 ElevenLabs 텍스트 음성 변환 페이지 ·
  서여리 보이스 · 텍스트 정상 입력 · '음성 생성' 클릭 → **실제 생성 트리거**('음성 다시 생성'
  상태, 플레이어 오디오 로드) · 1080×1920 16s `cut_03.mp4` · 프레임 육안 확인.
- **CUT 2(Flow)**: Flow 탭이 **프로젝트 안**(`.../flow/project/…`)에 있어야 프롬프트 입력창
  존재. 랜딩/목록 페이지면 실패. Flow 생산 경로는 결정적 `rl03_screen.html` 유지.
- **start_gen.bat 재작성**: LF→**CRLF**(LF면 cmd 괄호블록/for 루프 깨져 **클릭 즉시 종료**),
  ASCII 전용, 프로필 경로 드라이버와 일치(`downloads/flow/chrome-profile-main`),
  `timeout`→`ping`(stdin 안전). `.gitattributes`에 `*.bat eol=crlf` 강제.

### 릴스 최종화 모듈 (2026-09-03~04, 커밋 `d3f8c79` → `dc3fa71`)
파싱된 컷 + `05_video/cut_NN.mp4` → **컷별 편집 판단 → 자막 번인 → SFX → `07_output/{CODE}_final.mp4`**.
- **`server/lib/reelFinalize.js`**:
  - `decideCut(cut)`: **fit**(화면녹화 SP=IN.SC/SH_SCR → 레터박스 contain, 나머지 채움 cover)
    · **caption**(CP 있고 SH_TEXT 그래픽 아니면 번인; " / " 세그먼트 분할, "N단계:" 제거,
    화살표에서 줄바꿈; 반전 MD SUR→COM/"잠깐"이면 멀티세그의 **펀치라인 세그만 빨강** Punch)
    · **sfx**(대본 "효과음:" 키워드 → `_shared/sfx` 매핑: 타이핑/깜짝반전/분할전환/팝업/클릭/
    whoosh/긴장/글리치; "정적 N초"·"없음" → 없음)
  - `enrichCutsFromScript(cuts, raw)`: **scriptParserV3 가 v3.0 포맷**(오디오 헤더 콜론 없음,
    BGM 열0, CP 가 KR 블록에만)에서 **놓치는 CP·오디오를 raw 에서 직접 보강**. 파서 자체는 안 건드림.
  - 규격화(fit별) → concat → `.ass` 번인 → SFX/BGM `amix`. `{CODE}_finalize.json` 매니페스트
    (컷별 판단 내역) + `{CODE}_captions.ass`. `06_publishing/ep{N}_raw.mp4` 도 최신 concat 갱신.
  - BGM: `bgmFile` 파라미터 또는 `_shared/bgm` 자동. 없으면 스킵+매니페스트 기록.
  - ⚠ `ff()` 헬퍼 `-y` 필수 — 없으면 "Overwrite? [y/N]" 에서 영구 정지(실측 10분 행).
- **proxy**: `GET /api/reel-finalize/plan?epNum`(판단만) · `POST /api/reel-finalize {epNum,bgmFile?}`(SSE).
- **MakingTab**: "🎬 릴스 최종본" 카드(메이킹 필름 조립 아래) — "컷별 판단 미리보기"(테이블) +
  "릴스 최종본 생성"(SSE 로그 + 영상).
- **검증(IG_R03 실측)**: 63s 1080×1920, 자막 6개 번인, SFX 4개, 26초 소요. cut3 punchline
  "잠깐, 남자 목소리?!" 빨강 렌더·cut2 레터박스·cut1/7 자막 skip 프레임 육안 확인.
- **레퍼런스 스타일 반영**(2026-09-04, 커밋 `0752a62`): 손제작 R03 `0808.mp4` 대조 →
  자막 폰트 `Gaegu` 손글씨체 · `"..."` 래핑 · 멀티세그 누적 스택.
- **SFX 전면 확장 + 자막 컬러 이모지**(2026-09-04, 커밋 `dc3fa71`):
  · `SFX_RULES` 8→60개+ ("AI연구소 효과음 모음집" 가이드 = `_shared/sfx/SFX_GUIDE.md`,
    10개 카테고리 전 파일 매핑). `decideCut` 이 "효과음:" 필드 + SC/MD 추론. 같은 파일 3회+
    금지(SFX_ALTS 변주), 자연소리 layer(-18dB, 컷 길이 페이드).
  · **자막 = handwriting_overlay.py 경로**(captionMode 'overlay', 기본). libass 대신 PIL 로
    렌더 → **컬러 이모지·손글씨체·데코 스티커(♡✨💧)**. 실패 시 ass 폴백. `enrichCutsFromScript`
    가 대본 "손글씨 오버레이" 섹션에서 말풍선/색/데코 힌트 추출. `backing:false`(판/비네트 없이
    흰 손글씨 + 외곽선). `handwriting_overlay.py` 에 `"signature":false`(채널 프레임 생략) 옵션.
  · 검증(IG_R03): cut2 ✨ · cut3 😱🎙️💧 컬러 렌더, 배경 워시아웃 없음.
- 남은 것: BGM 트랙 자산(CapCut) · 웹툰 GRAPHIC 소스(cut6/7) · 말풍선/데코 배치 미세조정 ·
  회상 진입/종료 SFX 페어링·빌드업 시퀀스(가이드 팁, 미구현).

### 실행 이원화 (커밋 `8bf37b1`, 재작성 `eb5f4b2`)
- **`start_yeori.bat`** (제작 코어): git sync · TREND RADAR(:3000) · Cloudflare Tunnel ·
  **task-queue-worker**(에이전트, 신규) · `npm run studio`(:3001+:5173) · 제작 탭(스튜디오/커터/
  매트릭스/트렌드)을 기본 브라우저로. **Flow Chrome 안 엶.**
- **`start_gen.bat`** (생성/편집): 제작 코어 `:3001` 확인 · Chrome 디버깅 세션(9222,
  `--user-data-dir=downloads/flow/chrome-profile-main` — **cdp 드라이버가 접속하는 그 프로필**)로
  Flow + ElevenLabs + 스튜디오 탭 · CapCut. 서버·git 없음. 루트 래퍼도 추가.
- ⚠ **CRLF 필수**(`eb5f4b2`): LF 줄바꿈이면 cmd 가 `if()` 괄호블록·`for` 루프를 못 파싱해
  **더블클릭 즉시 종료**. `.gitattributes` `*.bat *.cmd eol=crlf` 로 강제. ASCII 전용,
  `timeout`→`ping`(stdin 안전). `app/start_yeori.bat`·`sync-content.bat` 도 CRLF 로 정규화.
- 백업: 구 통합본은 git 히스토리(`fa7508d` 직전).

**이월/다음**:
- **Gemini 이미지 자동 생성 브로커** — 이미지는 자동 유지 방침이나 `api/gemini.js`가 아직
  레퍼런스 이미지 파트 미지원(text-only). `/api/generate-cut` + Vercel US 릴레이 + StudioTab
  버튼 재연결 필요. 미착수.
- **도구 실행 이원화** — ✅ 완료(`8bf37b1`/`eb5f4b2`). 큐 폴더 OneDrive 동기 방식은 미채택
  (대신 화면 자동화 = screen-scenario + cdp 드라이버).
- **유료 Veo API**(~$32~80/mo) / Google AI Pro $19.99/mo 구독 결정 — 보류("당분간 수동").
- LF_T01(서여리+한지아) 실사용 테스트는 이미지 생성 경로 정리 후.
- **BGM 트랙 자산** — `_shared/bgm/` 비어있음. 로파이 트랙 몇 개 넣으면 릴스 최종화가 자동 믹싱
  (`bgmFile` 파라미터·자동탐색 배선됨, -18dB 루프+페이드).
- **릴스 최종화 다음** — 말풍선/데코 배치 미세조정 · 회상 진입/종료 SFX 페어링 · drum roll→impact
  빌드업 시퀀스(효과음 가이드 심화 팁) · 웹툰 GRAPHIC 컷 소스 품질(`make_graphic_cut`).
- **screen-scenario 다음** — Flow 실사이트 셀렉터는 프로젝트 페이지 기준으로 실기 검증 필요
  (Flow 생산은 결정적 `rl03_screen.html` 유지) · gamebar/obs 레코더 실기 미검증.

### 남은 후보
- ScriptGen 캐릭터 UI(목록·상태·새 캐릭터 추가), 컷 카드 CH 옆 인물 뱃지
- editIntent를 메이킹 탭 모션(graphicMotionVf/s2cImageVf)에도 연동(assemble 경로) — v2
- editIntent에 transition/filter 추가 → CapCut CDP 세미오토 연동
- run-cutter가 여전히 에피소드 통짜 실행 — 컷 단위 재조립은 별개 과제
- 데스크톱 CapCut 자동 내보내기(CLI 부재로 화면자동화뿐, 현실적으로 사람이 Export)

---

## 2026-09-02 (downloads 폴더 위계 개편 v3 — 브랜드/플랫폼/시리즈/코드/번호폴더)

**동기**: `C:\yeori-studio\downloads` 최상위에 에피소드 산출물(`flow/audio/video/making/output/
final/deliverables/script`) + 공유 라이브러리(`sfx/hooks/flow-character`) + 앱 상태 json +
디버그 잡동사니가 위계 없이 40개 뒤섞여 있었음. 목표 = 스튜디오 관련 단일 위계.

**커밋 이력 (시간순)**:
`43f7421` P1(아카이브+P2·3 설계) → `56482c2` P2 proxy.js → `c7961ed`(auto-sync에 P2 scripts 14개)
→ `5288d13` P2 scripts+client 마무리 → `416614b` P3 준비(migrate 스크립트) →
`92bfe42` P3 실행(--go 173건 + HIER=true) → `686c717` startFrame URL 수정 →
`b5ee823` setup.bat → `3de9e42` STATUS → `f8bc545` 코드 중복 방지 가드 → `419d7f8` STATUS.

### Phase 1 — 잡동사니 아카이브 (완료 `43f7421`, 코드 변경 0)
`downloads/_archive/2026-09-02/`로 이동(삭제 안 함, 총 238MB):
- `logs/` — bisect*.log, start_yeori_*.log(6), px*.log(10), temp_capcut_chrome_launch.log
- `capcut-debug/` — capcut_*.png(7), capcut_spec*.json(3)
- `misc/` — out.txt, worker-test.txt, gpoints.json.backup-preflight-2026-08-02,
  studio-state.json(루트 stale — 라이브는 `app/studio-state.json`)
- 디렉터리 — `temp_capcut/`, `pixverse/`, `Creative studio/`(53MB), `scripts/`(test 파일 1개),
  `_archive_2026-08-15/`(107MB)
- `legacy-subdirs/` — `flow/OLD`, `flow/ep99_*_backup`(4), `audio/OLD`, `video/OLD`, `output/OLD`

루트 40개 → 19개. **건드리지 않은 라이브 파일**: `gpoints.json`, `trend_episodes.json`,
`code-task-queue.json`, `credit-usage-today.json`, `task-queue-worker.log`, `_app-data/`(secrets 포함),
실제 에피소드 폴더 전부(SF_E01 포함). git-tracked 44개(`downloads/flow/` 루트 얼굴 레퍼런스 등)
이동 없음 → `git status` clean. proxy 스모크(health/video-checklist/trend-episodes) 통과.

### Phase 2 — 경로 조립 일원화 (완료, 커밋 56482c2·c7961ed·5288d13)
`path.join(MEDIA_ROOT,'downloads',...)` 직접 조립 ~375곳을 `server/lib/mediaPaths.js` +
`src/lib/mediaPaths.js` 헬퍼 경유로 전환(`HIER=false`, 동작 불변). proxy.js 95곳 자동
치환 + 잔여 수동, scripts/*.js 14개(auto-sync에 휩쓸림), 클라 탭(EditMetaTab/MakingTab/
ExtractTab). `/api/sfx-catalog`·`/api/bgm-library`가 item.path/t.file을 현재 구조 상대경로로
재작성. 클라 `epMediaUrl(episode, kind)`.

### Phase 3 — episodes/{code}/ 위계 + 마이그레이션 (커밋 416614b·92bfe42·686c717·b5ee823)
1차 목표였던 `downloads/episodes/{code}/{images,audio,...}` 구조로 173건 이동.
→ **곧바로 v2로 재개편됨(아래).** epKey() number→code 매핑, downloads/ git 추적 해제,
코드 중복 방지 가드(`f8bc545`)는 v2에서도 그대로 유효.

### 구조 v2 — 플랫폼/시리즈/코드/번호폴더 (커밋 `e3583e5`, 사용자 리뷰 반영)
`node scripts/migrate-downloads-v2.js --go` (31건, episodes/{code}/{sub} → 아래). 최종:
```
downloads/
├── YU/                     유튜브
│   ├── SF_E/{SF_E01,..}    (숏폼 에피소드)   LF_E/  (롱폼 에피소드)
│   └── SF_T/  LF_T/{LF_T01,..}                (트렌드)
├── IG/                     인스타그램
│   └── IG_P/ IG_R/{IG_R02,..} IG_S/ IG_T/     (피드/릴스/스토리/트렌드릴스)
├── TK/                     틱톡 (빈 폴더, 규칙 미정)
├── _etc/{code}/            패턴 안 맞는 옛/테스트 (ep3·ep4·ep98·ep100·ep998·epT02·
│                            TEST_OVERLAY·IG_RL_E02·test_chat_flow)
├── library/{characters, sfx, hooks, hw_stills}
├── runtime/{prompts.json, video-prompts.json}
├── state/{gpoints, trend_episodes, code-task-queue, credit-usage-today,
│          capcut_config, yeori_edit_meta, migrate-manifest(+v2)}.json
├── flow/chrome-profile-*   ← 이동 안 함(실행중 잠김 + 실행 단축키 연동)
├── insta/{FD,RL,PT,ST}/{num}/  ← 구 "인스타 번호" 시스템, 이번 개편에서 안 건드림
└── _archive/2026-09-02/
```
각 `{code}/` 안 (워크플로 순서, `NN_` 언더스코어 프리픽스):
```
01_script  02_images  03_audio  04_making  05_video  06_publishing  07_output
  06_publishing = 구 output/(cutter_input·CapCut·raw) + deliverables/(하위폴더)
  07_output     = 구 final/(완성본 mp4·썸네일·업로드 패키지) — "퍼블리싱 단계의 결과물"
```
- **코드 → 경로**: `mediaPaths.parseCode()` = `/^(SF|LF|IG|TK)_([A-Z])(\d{2,})/`.
  `SF|LF→YU, IG→IG, TK→TK` 플랫폼. series = 코드에서 숫자 뗀 것(`LF_T01`→`LF_T`).
  안 맞으면 `_etc/{code}/`. 서버 `instanceDir(epRef)` / 클라 `instanceUrl(episode)`.
- 호출부는 여전히 `epNum` 그대로 넘김 — 헬퍼가 number→code→platform/series 해석.
- 에피소드 코드 형식도 이에 맞춤 — `EPISODE_CODE_RE = /^(SF|LF|IG|TK)_([ETPRS])(\d{2,})/`
  (`659a6c9`, 구 `_E` 형식은 LEGACY 정규식으로 계속 허용). `formatEpisodeCode('IG_R',2)`→`IG_R02`.

### 구조 v3 — 브랜드 래퍼 (커밋 `3ebd7f6`, 미래 멀티브랜드 대비)
`migrate-downloads-v3.js --go` (8건). v2 구조를 `downloads/seoyeori/` 아래로:
```
downloads/
├── seoyeori/{YU,IG,TK,_etc}/…        콘텐츠 (v2 구조 그대로, 브랜드 하위로)
│   └── characters/  hw_stills/        브랜드별 (캐릭터 레퍼런스)
├── _shared/{sfx, hooks}              브랜드 무관 공용 (구 library/)
├── runtime/  state/  flow/  insta/   전역·불변
```
- `mediaPaths.js`: `export const BRAND='seoyeori'`. `instanceDir/instanceUrl`에 브랜드
  세그먼트. `charactersDir/hwStillsDir`→브랜드 하위, `sfxDir/hooksDir`→`_shared/`.
  `sfxFile/bgmFile` 접두어 매칭에 `_shared/`·`library/`(레거시)·bare 모두 허용.
  vestigial HIER 분기 전부 제거.
- **state는 여전히 전역** — 진짜 멀티브랜드는 studio-state.json/gpoints 상태 계층까지
  나눠야 함(폴더 정리와 별개, 그때 착수).
- **되돌리기**: `migrate-downloads-v3.js --undo` → `-v2 --undo` → mediaPaths.js revert.
- **스모크 통과**: scan-media(ep2→`seoyeori/IG/IG_R/IG_R02/02_images`) + video-checklist +
  sfx-catalog(→`_shared/sfx/..`) + 정적파일(`seoyeori/characters`, `_shared/sfx`) 200 + build.
- **insta 서브시스템 통합 (커밋 `c1825b0`)**: 별도 `downloads/insta/{content}/{num}/`
  폐기 → `seoyeori/IG/{series}/{code}/`. `mediaPaths.instaCode(content,num)` = `IG_{K}{NN}`
  (FD/PT→P, RL→R, ST→S). `instaDir()`는 시그니처 유지하고 새 위치로 리다이렉트 —
  proxy의 `isInsta` 분기 ~20곳이 코드 삭제 없이 자동 적용. `migrate-insta.js --go`(14건).
  RL02(=라이브 IG_R02의 구 아티팩트)의 DM 목업·G1 스크립트가 `IG_R02/01_script/`로 병합.
  + Phase2 때 놓친 클라 하드코딩 URL 5곳(StudioTab·VideoTab) 정리, `/api/ffmpeg`가
  `workDir` 대신 `epNum` 받도록.
- **미해결**: `state` 계층 멀티브랜드화(별도 작업). `TK/` 틱톡 코드 규칙.

---

## 2026-09-05 (그래픽 카드 생성기 + LF_T01 초상권 리스크 정리)

### 그래픽 카드 생성기 (신규)
- **`server/lib/graphicTemplates.js`**(`d39b442`) — 템플릿(카테고리) × 스타일 조합으로
  1920×1080 HTML 카드를 생성하는 순수 함수 모듈. `generateHTML(type, style, fields, duration)` /
  `getRecommendation(mdCode)` / `getTemplateList()`.
  - `mv-intro`(neon-dark/pastel-dream/bold-impact) — 무드 인트로, beam+particle 애니메이션.
  - `text-card`(minimal/gradient/dark-minimal) — 일반 텍스트 카드.
  - `stat-card`(infographic/versus) — 통계·비교.
  - `info-source`(`12b2df6`, news-light/news-dark) — **실존 그룹 사실 정보 카드**. "ℹ️ 정보
    제공 목적의 인용" 문구를 fields가 아니라 템플릿에 고정 — 사람이 빼먹을 수 있는 자리에
    안 둠. 채우는 건 title/fact1~3/source뿐.
  - `fiction-disclaimer`(`1477dd2`, notice-dark/notice-light) — **가상 설정 고지 카드**.
    "이 영상은 AI로 제작된 가상의 이야기입니다…" 면책 문구를 통째로 템플릿에 고정.
    title/subtitle(에피소드 설정 설명)만 채움.
- **proxy.js 라우트 3개**(`d39b442`) — `GET /api/graphic-templates`(목록),
  `POST /api/generate-graphic-html`(HTML 생성 → `01_script/cut_NN_graphic.html` 저장,
  `autoGenerate:true`면 `makeGraphicCutForMcp()` 직접 호출해 컷까지 완성 — 기존
  `/api/make-graphic-cut`과 같은 내부 함수 재사용, 자기 자신에 HTTP 왕복 안 함),
  `GET /api/graphic-recommend?md=`(추천).
- **MakingTab.jsx `GraphicCardGenerator`**(`d39b442`) — CAPCUT 컷 카드(`renderCapcutPanel`)
  안에 렌더링. 템플릿·스타일 선택 → 필드 입력 → 미리보기 없이 바로 "생성 + 영상 변환".
  `YEORI_SERVER` 절대경로 fetch, `cutDuration(cut)` 헬퍼 재사용, CSS는 `index.css` 실제
  토큰(`--accent`/`--bg-panel` 등) 사용 — 이 파일 스타일 관례와 일치시킴.
- **MD 무드 자동추천 버그 수정**(`fa85cfa`) — 처음엔 `cut.md`를 봤는데 실제로는
  `cut.masterCode.md`에 있었음(대본 원문 "MD:" 필드 → `ScriptGenTab.jsx:359` 파싱 →
  `masterCode.md`, `MakingTab.jsx:750`의 `c.masterCode?.pl`과 같은 자리). `MD_RECOMMEND`도
  `app/data/codebook.json`의 실제 8종(JOY/SUR/STR/REL/CUR/DRM/SAD/INT)으로 재정비 —
  이전에 있던 `MD_COM`/`MD_EMO`는 codebook에 없는, 지어낸 코드였음.
- **설계 원칙 문서**(`app/server/lib/graphicTemplates.md`, `1477dd2`) — 템플릿을 계속
  늘려갈 예정이라 기준을 코드 옆에 문서화: 실존 인물 재현 금지, 컴플라이언스 문구는
  fields 아닌 템플릿 고정, MD 코드는 codebook.json 8종만, 공통 구조(캔버스/폰트/애니메이션),
  추가 전 체크리스트.

### LF_T01 배경장면 — 초상권/부정경쟁방지법 리스크 검토
`downloads/seoyeori/YU/LF_T/LF_T01/배경장면/`에 있던 AI 생성 배경 영상 3개
(Katseye_performing…, ILLIT_concert_performance…, Group_performing_with_blurred_figures…)를
프레임 캡처해서 검토:
- **문제**: 실제 무대 스크린에 "KATSEYE", "ILLIT · IT'S ME"(실제 곡명까지)가 그대로 노출.
  얼굴 블러는 있었지만 브랜드 텍스트가 그대로라 식별 가능성 자체가 안 없어짐.
- **법적 근거**: 부정경쟁방지법 2조(식별 표지 무단 상업적 이용) + 2025년 실제 판례 분석
  — 식별 가능성은 얼굴이 아니라 "헤어스타일+의상+배경+맥락" 결합으로 판단, 프롬프트에
  실명이 있으면 의도성 증거, 민사 위자료 최대 2천만원 사례 있음. 대사 속 실명 언급은
  별개 법리(명예훼손 — 사실 서술이면 안전)라 그대로 유지 가능.
- **해결 방향**: 배경장면 프롬프트에서 실존 그룹명을 빼고 "한국 유명 걸그룹" 같은 **장르
  단위**로 서술. 실제 재생성 결과(대형 라인업 실루엣, 로고 없는 추상 LED 패턴) 확인함 —
  브랜드 노출 없이도 "여러 그룹이 합동 무대에 섰다"는 설정을 인원 규모로 시각화해 오히려
  스토리텔링이 명확해짐.
- **⚠️ 정정(같은 날, 세션 후반)**: 이 에피소드를 "가상 콜라보 설정"으로 전제하고 위
  결론(+`fiction-disclaimer` 템플릿)을 냈는데, 확인해보니 틀렸음. 마스터코드
  `[LF_TREND_01] :: [YR_VD] :: [LOOK_ST01] ICONIC BY MISTAKE`가 가리키는 그대로,
  **KATSEYE×LE SSERAFIM×ILLIT "ICONIC BY MISTAKE"는 실제 협업 디지털 싱글**
  (2026.06.12 발매). KATSEYE 커뮤니티 매니저 명의 공식 Weverse 공지(`weverse.io/katseye/
  notice/36522`)에 발매 정보 + 공식 유튜브 MV 링크가 그대로 있음 — 허구 아니라 실제 뉴스.
  - 비주얼 원칙(실명·로고 없이 프롬프트)은 **그대로 유효** — 뉴스가 진짜여도 AI로 그들의
    가짜 공연 장면을 사진처럼 재현하는 문제는 별개(초상권은 사실 여부와 무관하게 적용).
  - 다만 고지 카드는 `fiction-disclaimer`가 아니라 **`info-source`가 정답** — "ICONIC BY
    MISTAKE · 2026.06.12 발매 · 출처: KATSEYE 공식 Weverse 공지" 식으로.
  - 진짜 공식 MV가 있으니 AI 재연 자체가 불필요할 수 있음 — 링크·사실을 그래픽 카드로
    전달하거나, 저작권법 28조 인용 요건(최소 분량 + 명확한 해설 맥락) 지켜서 짧은 구간만
    화면녹화로 인용하는 것도 검토 가능(단, `yt-dlp` 전체 다운로드는 여전히 안 됨 — 유튜브
    약관 위반은 뉴스 진위와 무관한 별개 문제).
- **남은 일**: 원래 KATSEYE/ILLIT 배경 영상 2개를 실명·로고 없는 버전으로 교체 + 위 정정
  반영해 `info-source` 카드로 발매 사실 안내 추가 검토.

### flow-automation / sync 버그 2건
- **캐릭터 라벨 정규식**(`app/scripts/flow-automation.js`, `0944980`) — `injectCharacterDescriptors()`의
  `labelRe`가 `WOMAN\s*\d+\s*\(...)`  라 숫자 라벨("WOMAN 1")만 받았음. "WOMAN LEFT (Jia):" /
  "WOMAN RIGHT (Yeori):"는 매칭 실패 → 전체 폴백 모드로 빠져 두 인물 descriptor가 각자
  라벨 옆이 아니라 프롬프트 맨 앞에 뭉쳐 붙음. 여리는 본문에 얼굴 묘사가 없고 이 주입
  descriptor에만 의존해서, 사실상 얼굴 정보가 사라지는 결과로 이어졌음(LF_T01 2인 장면
  생성 시 발견). `WOMAN\s*[\w-]*\s*\(...)` 로 확장 — 숫자/LEFT·RIGHT/빈값 모두 받음,
  기존 포맷 회귀 없음(실제 characters.json 데이터로 재현 테스트 완료).
- **sync-content.bat 무한 대기**(`3bfcd05`) — Flow 자동화 크롬(`chrome-profile-main`,
  `--remote-debugging-port=9222`)이 종료 안 된 채 `downloads/` robocopy가 돌면,
  `crashpad_handler.exe`가 `CrashpadMetrics.pma`를 계속 잡고 있어 "Access denied → 30초
  대기 → 재시도"가 무한 반복 → `start_yeori.bat`의 `[pre-2] Sync on start` 단계에서
  영구 정지. 해당 프로필에 묶인 프로세스 15개 종료 + robocopy에 `chrome-profile-main`
  `/XD` 제외(살아있는 브라우저 세션이라 애초에 동기화 대상이 아님).



---
### 2026-09-07 (MCP 자동 기록)

## 2026-09-07 — 스크립트 컷 코드 등록 규칙 확정

### v3 파서 컷 번호 체계 (LF_T01 검증 완료)
- 파서는 `[CUT N]` 숫자 형식만 인식 — 알파벳 포함 시 파싱 실패
- 확정 번호 체계:
  - 1~12 → YEORI 메인 컷
  - 91, 92 → 시그니처 서브컷 (9A→91, 9B→92)
  - 101, 102 → GRAPHIC 컷 (인트로/엔드카드)
  - 201~206 → BROLL/MV클립
- 각 컷 `CT:` 필드 필수 (YEORI / BROLL / GRAPHIC)
- 업로드 전 체크: 알파벳 헤더 없는지, CT 필드 전체 존재하는지 확인

### LF_T01 대본 등록 완료
- v7 스크립트 기준 22컷 전체 대본탭 등록 완료
- 자막 기능 8종 메이킹탭 추가 완료 (커밋 57e3d85)
- B-04, B-05 GRAPHIC HTML 완성
- 다음: MV 화면녹화(B-컷 201~206) → G2 이미지 생성 진입



---
### 2026-09-09 — 룰셋 v1.4.1 피부 개정 + 생성 라인 착수 + 명세 코드화

**① 룰셋 v1.4.1 — 피부 항목 전면 개정 (긴급).**
- 실측 이미지에서 서여리 우뺨이 여드름·잡티·붉은기로 심하게 망가진 것 확인.
- 원인: 베이스 프롬프트 `❗a very subtle natural skin texture on her right cheek
  (subtle, never exaggerated)`. ① "skin texture on cheek" = 뺨에 뭔가 올리라는 지시로
  읽힘 ② 괄호 부정 수식어 무시됨 ③ `❗`가 오히려 증폭.
- 수정: `clear healthy skin, smooth even complexion with a soft natural finish` +
  베이스 끝에 `avoid: acne, pimples, blemishes, skin blotches, rough or bumpy skin,
  uneven skin tone, redness, oily shine`. ①/⑥ 체크리스트·즉시재생성·OK기준 동반 수정.
  `yeori_ruleset_v1.3.md` → `yeori_ruleset_v1.4.md` 로 파일명도 정리(내용 버전 일치).

**② 메이킹 라인 자동화 마무리 (커밋 7dac190 등).**
- GTPL 필드 — GRAPHIC/CAPCUT HTML 자동 생성: `GTPL: text-card/minimal`(결정형) ·
  `GTPL: ai`(Claude 맞춤) · `GTPL: ai:relation/yeori`(템플릿 골격+AI). `server/lib/graphicGen.js` 신규.
  신규 템플릿 `cards-3col`·`relation` + `yeori` 브랜드 스타일.
- B04/B05 를 `MOTION: self` 로 전환 재제작(등장 애니 캡처). 자막 시드가 IP/VP "자막 오버레이:" 읽도록.
- `/api/subtitle/render` · `/api/upload-cut-video` 도 에피소드 화면비율 인식(16:9 레터박스 수정).
- 서여리 로고 오프닝 영상 3비율본(16:9/9:16/4:3) → `downloads/seoyeori/YU/sources/`.

**③ 대본생성 탭 Claude 수정요청(handleRevision) v3 전환 (커밋 1a72dde).**
- 옛 "씬:/액션:" 포맷 → v3 코드 필드. 이제 수정 요청으로 SP/PL/SH/CA/MD/AC 코드 +
  CT/HTML/GTPL/SRC/CLIP/MOTION 메이킹 필드까지 편집 가능. `generateScript` 는 1차 완료 후.

**④ 코드화된 명세를 버전관리 대상으로 (커밋 6dc2028).**
- `.gitignore`: `downloads/` 전면 무시 → 미디어만 무시. `**/01_script/**`(대본·그래픽 목업),
  `state/*.json`, `.motion-manifest.json`, `app/studio-state.json` 추적 시작. "AI 소통 배제" 대응.
- `yeori_ruleset_v1.4` §⑬-1 메이킹 라인 컷 필드 신설 (CT/HTML/GTPL/SRC/URL/BQ/CLIP/MOTION + run-making 흐름).

**⑤ yeori-genline (G2/G4 생성 라인) 설계 착수.**
- 별도 독립 앱 `C:\yeori-genline\` (유비 디렉터 패턴). 스튜디오와 downloads/ 경로로만 결합.
- 방향: 후보보드 아님 → **"현장 창구"** — 생성 결과를 옆에서 같이 보며 대본↔결과 대조,
  즉시 반영 3방향(IP 프롬프트 / 대본 CUT N / 재생성 프롬프트). 대본 피드백 경로가 핵심.
- 설계 스펙 + P1 화면 시안 아티팩트 완료. 시안 확정 후 repo 생성 → 구현.

**Codi_Gen 방향**: 제작 과정·대본·프롬프트 전부 코드화. AI 사용 원칙 = "파일로 떨궈주고
빠지는 도구는 수용, 실행 부품이면 배제". 명세 원본 = git 추적 대본/HTML/state + ruleset §⑬.

**다음**: genline 현장창구 시안 확정 → repo 착수. LF_T01 이미지 v1.4.1 프롬프트로 재생성.


---
### 2026-09-12 (MCP 자동 기록)
## Field Gate (yeori-genline) 대규모 실사용 버그픽스 + 세그 빌더 신설

어제 CUT2 실사용 중 발견된 3단 구조적 문제를 전부 추적·수정하고 실사용 검증 완료.

- **원인 1**: `diagnose()`가 매턴 단발 API 호출이라 이전 턴 합의(분할·초 배분)를 기억 못함 → 대화 이력을 실제 멀티턴으로 API에 전달하도록 수정.
- **원인 2**: "대본에 반영 → 적용"해도 스튜디오 파서(`ScriptGenTab.jsx`)가 `SEG|DL|NR` 3개 필드만 인식해서 genline이 쓴 `SC:/SH:/DU:/CLIP A-B` 형식은 조용히 무시됨 → 전체 v3 필드 어휘(`V3_MAIN_FIELD_RE`) + 검증된 매퍼(`v3RevisionPatch`) 재사용으로 교체.
- **원인 3**: genline 시스템 프롬프트가 유효 필드명을 제한 안 해 "CLIP A/B" 같은 비표준 필드를 지어냄 → SEG 필드(8/10초 조합) 사용 규칙 명시.
- 부가 수정: 대화 초기화 시 서버 백업(전체 스레드 소실 방지), Veo 2클립 우선 진단(8초 단위로만 셈해 3클립부터 제안하던 편향 수정), 발화 시점 초단위 정밀화.
- **세그 분할 탭 전면 개편**: 하드코딩 후보 나열 → 2컷/3컷 유형 선택 + 슬롯별 생성초(8/10) 선택 + 원문 대사 드래그선택·직접편집 배정 인터랙티브 빌더.
- LF_T01 CUT2 실데이터(scene/duration/segments/videoPrompt)를 어제 합의안(SEG 10+8, 18초)으로 동기화.
- 사용자 실사용 검증: "탭과 앱간 연동 관계 확인 — 중복·누락 없이 상호 맞물려 반영됨", "굉장히 핵심적인 연출기능이 될 것".

커밋: yeori-genline `640c7ad`, yeori-studio `2da71b7`.


---
### 2026-09-12 (MCP 자동 기록)
## Field Gate 세그 빌더 후속 수정 + segPrompts 구조화 (같은 날 이어서)

- `cut.segPrompts`(세그별 영문 비주얼 프롬프트) 신규 필드 도입, `SEGP:` v3 필드로 입출력 왕복 지원(ScriptGenTab.jsx + scriptParserV3.js). `ensureDialogueInVP`가 segPrompts 있으면 세그별 비주얼+한국어 발화(SEGT 구간 포함)를 인터리브해서 재구성, 없으면 기존 방식 유지(하위호환).
- `buildSegClipPrompt(cut, i)` 신설 — "그 세그 하나만"의 완성 프롬프트 추출, 체크리스트 응답에 `segClipPrompts[]`로 노출. Field Gate 세그 빌더에 슬롯별 비주얼 입력창 + "SEG N만 복사" 버튼 추가.
- 버그 수정 2건: (1) `ensureSegState()`가 재오픈 시 `cut.segments`/`segTiming`을 무시하고 매번 기본값 재계산 — 적용된 조합·발화구간이 화면에서 사라지는 문제였음, 이제 저장값 우선. (2) `/api/codi-gen-handoff`가 GET 시 큐를 삭제하는 1회성 구조라, 디버깅 중 조회만 해도 대기 중이던 패치가 유실될 수 있음 확인(재발 방지 위해 인지해둠).
- 스튜디오 앱의 **3초 디바운스 자동저장**이 열린 브라우저 탭의 예전 상태로 direct-patch를 덮어쓰는 위험을 확인 — CUT2 videoPrompt(지아 등장 비트)가 이 때문에 두 번 유실됐다가 복구됨. 앞으로 studio-state.json 직접 patch 전엔 브라우저 탭 상태 확인 필수.
- 대본생성 탭 VP 카드에 "실제 생성용 최종본" 읽기 전용 미리보기 추가(폭/다크배경·밝은텍스트/폰트크기 보완 포함) — segPrompts 사용 컷에서 원본 텍스트박스와 헷갈리지 않도록.

커밋: yeori-genline `9f42bee`, yeori-studio `3f9fdd2` (+ `bff7f08` auto-sync가 vpDialogue.js/scriptParserV3.js/proxy.js 선반영).


---
### 2026-09-20 (MCP 자동 기록)
## 영상 생성 반자동화(Flow 무료 경로) 구축 + 영상탭·크레딧·대시보드 정비 (2026-09-20~21 세션)

※ 9/13~9/19 작업은 이 절에 포함하지 않음(STATUS 공백 구간 — 필요 시 메모리/커밋 기준 별도 보완).

### 1. Flow 반자동 제출 시스템 (신규, 전 구간 실측)
- `scripts/lib/flowDriver.js`(화면 조작) · `scripts/flow-submit.js`(한 클립 제출 잡) · 서버 `POST /api/flow/submit`·`GET /api/flow/job/:id`·`GET /api/flow/ready`·`POST /api/flow/cancel` · 영상탭 빈 슬롯/단일 클립 컷 "⚡ Flow 제출"·"✋ 취소" 버튼.
- 흐름: VP에서 클립별 프롬프트 추출 → 시작 프레임(클립1=G2 승인 이미지, 클립2+=앞 클립 마지막 프레임, 업로드명에 sha1 지문) → 프롬프트 한 줄 입력(개행=Enter=제출이라 공백 치환) → **검증 관문**(모델·비율·길이·x1·예상 크레딧 상한·시작프레임·프롬프트 원문 일치, 하나라도 어긋나면 전송 안 함) → 전송 → 완료 감지 → 뷰어 다운로드("720p 원본 크기"만, 1080p/4K는 업그레이드 필요) → `raw/cut_NN_clip_K.mp4` 저장 → 슬롯 자동 배정 + Flow 크레딧 자동 차감.
- 실측: 컷14 클립2 실제 생성(Omni 1.1 Flash 8초 12크레딧, 152초), 자동 다운로드가 사용자 수동 다운로드와 md5 동일. 드라이런으로 컷22(8초 12)·컷12(10초 15)·취소 검증. 첫 시도는 사유 없이 "생성할 수 없습니다"(미청구) 후 재시도 성공 → 간헐 실패 가능.
- Flow 화면 구조: 서브모드 프레임(시작⇄종료)/소재, 모델 Omni 1.1 Flash·Veo 3.1 Lite/Fast/Quality, 길이(4/6/8/10초)·해상도는 Omni에서만 선택(Veo는 8초 고정으로 보임), Veo Quality 8초=100크레딧, "생성 시 N 크레딧" 줄은 팝업 열려있을 때만 표시.
- 🚨 **사고(9/20, 복구 완료)**: 입력칸 포커스 확인 없이 Ctrl+A→Backspace를 눌러 Flow 프로젝트 66개 항목이 휴지통으로 이동 → 토스트 "실행취소"로 즉시 복구. 이후 모든 키 입력은 입력칸 포커스 검증 후에만. 규칙: Flow에서 Ctrl+A/Backspace/Delete 계열은 포커스 검증 없이 절대 금지.
- 이번 에피소드(LF_T01)는 클립 31개가 사용자 수동 업로드로 이미 모두 채워져 있어 **UI 버튼 통합 시험은 미실시** → 다음 에피소드 첫 빈 슬롯에서 확인 필요.

### 2. 영상탭 수정
- **자막 근본 수정(CUT14)**: TTS탭 "합치기"가 subtitles[cutId]에 대사 전체 문자열을 덮어써 필드게이트 세그별 자막(CPP)을 가리던 문제 → TTS는 CPP 있는 컷엔 안 씀, 영상탭은 CPP 있는 컷의 문자열 오버라이드 무시, 일부 슬롯만 채운 컷에서 자막 수정해도 나머지 세그 자막 보존.
- **클립 파일명 표준화**: 슬롯 없는 업로드(`new<타임스탬프>`)는 저장 후 화면 순서 기준 `cut_NN_clip_<번호>`로 자동 정리 + 상단 "🏷 클립 파일명 정리" 버튼(`POST /api/rename-clip-files`, raw 폴더·cut_NN_clip_* 한정, 덮어쓰기 차단·삭제 없음).
- **유실 클립 복원**: 컷 9/11/12/13/18/19의 raw 사본 11개가 사라져 "재생할 수 없습니다" → 사용자 원본 폴더에서 stagedPath로 복원(사본이 사라진 원인은 미확인).
- 수동 조정 보호(override) 가드: UPDATE_CUT이 duration/segments/narration/dialogue/imagePrompt/videoPrompt/segPrompts/directionNote 수정 시 자동 기록, 서버 저장 시 오래된 탭/자동화의 되돌리기 차단(전 세션 작업, 이번 세션에서 실동작 확인).
- 컷카드 "🔍 AI 진단" 패널 신규(`DiagnosisPanel.jsx`, Field Gate 진단 챗 이식, 반영은 UPDATE_CUT + SEG 8/10 가드) — 로드맵 ① 완료, 반영 버튼 실사용은 미검증.

### 3. 메이킹탭 효과음
- 릴스 최종본 표 SFX열에서 컷별 효과음 직접 지정(masterCode.audio.sfxFile/sfxAt, 서버 decideCut이 키워드 규칙보다 우선, `__none__`=없음), AI 생성 효과음이 SfxPicker 카탈로그 "🆕 AI 생성" 카테고리로 노출(대본생성·편집메타 탭 포함).

### 4. 유료 영상 API 준비 + 크레딧/비용
- 서버 유료 사용 장부(`server/lib/paidUsage.js`, `/api/paid-usage/*`: 요약·기록·환율·예산 검사) — 별도 파일이라 탭 저장이 덮어쓰지 못함. 대시보드 "이번 달 비용"이 직접 입력 + 자동기록 합산, 예산 초과 경고.
- 크레딧 탭: 배정처 메인/부/유료 API/내일로 미룸 + "🧮 무료 우선 자동 배정"(G4 미승인 서여리 컷을 클립 단위로, 이미 채워진 슬롯 제외) + 유료 API 사용 카드(수동 기록·환율). 공급자 미정 — 연결부는 교체형으로 설계, Veo API 공식가(2026-09-20): Lite 720p $0.05/s · Fast $0.10~0.12/s · Standard $0.40/s(무료 구간 없음, 구독과 API 결제는 별개), 이번 에피소드 서여리 컷 약 256초 ≈ Fast 720p 1회 생성 약 $26.
- 로드맵(Field Gate 통합): ①진단 패널 완료, ②세그 빌더 영상탭 통합·③Veo/유료 API 자동생성·④Field Gate 축소는 남음.

### 남은 것
Flow 버튼 실사용 통합 검증(다음 에피소드), 유료 API 연결(계정 결정 후), 실패 자동 재시도, PixVerse 자동화, 진단 패널 반영 버튼 실사용 검증, CheckupTab은 세그별 자막 미사용(별개 로직).

커밋: 이번 세션 변경은 hourly auto-sync(매시 36분)가 커밋 — 개별 해시 미기록.


---
### 2026-09-20 (MCP 자동 기록)
## [사후 보완] 2026-09-13 ~ 09-19 작업 요약 (STATUS 공백 구간 재구성)

※ 이 절은 9/21에 메모리 노트·git 기록·소스 주석을 근거로 **사후 재구성**한 것. 날짜별 세부는 원 세션 기록이 아니라 근거 기준이라 일부 누락·일자 오차 가능. (직전 절 "2026-09-12 Field Gate 세그 빌더" 이후, "2026-09-20~21 Flow 반자동화" 이전)

### 09-13 — CapCut 커터 재구축 + 체크업 탭 고도화
- `run-cutter.js`(CapCut draft_content.json 직접 기입 방식) 6개 기능 실측: CapCut 실행·새 프로젝트 복제(템플릿)·컷별 개별 클립 배열·켄번스는 이미 자동화, **대사 앞/뒤 패딩·BGM 배열은 없음**(BGM은 템플릿 audio 트랙 확장 가능). 설계 원칙: "배치까지 자동, BGM·색보정·내보내기는 사람".
- 체크업 탭(`CheckupTab.jsx`) Tier 3~5 구현·실측: 타임라인 편집기(분할/트림/드래그 재배치/삭제/실행취소·재실행), CapCut 스타일 툴바, 실시간 눈금자+연속 줌, 오디오 파형 라인, 1초 단위 스틸컷 필름스트립, 목업 기준 레이아웃(플레이어 우측 고정+좌측 "추후 반영"+통합 사이드바). 사용자: "몇 차례만 더 고도화하면 캡컷 못지않은 도구".
- 장기 방향 확정: 스튜디오가 캡컷급 편집기까지 흡수(AI 생성만 외부 API). 백로그 3건 지목: 사이드바 라이브러리(에셋), 효과연출(GRAPHIC_MOTIONS 재사용), **G5 생성파일 합성(체크업 탭이 최종 영상 생성)**. 미수정 잔존: SRT 폴백의 크로스에피소드 오염 버그.

### 09-15 — 로드맵 확정 + 대본/프롬프트 QC
- 사용자 로드맵: 며칠간 스튜디오 점검·필드게이트·트렌드레이더·에이전트 연동 보완 → **~9/22 인스타 피드·릴스 업로드 가능, ~9/29 현 단계 자동화 완료 + 유튜브 숏폼·롱폼 준비**.
- CUT2 "맨발 버전" 이미지에서 배경 인물·얼굴 drift 발생 → 근본 원인 조사: 룰셋에 "실내는 신발 벗는다" 지시가 없어 영문 프롬프트에 sneakers 등이 명시돼 있었음. **`applyIndoorBarefootGuard()`** 신설(ScriptGenTab.jsx + scriptParserV3.js 양쪽): 실내 거주공간 키워드+신발 연출 신호 없음이면 쉼표 절 단위로 신발 절만 제거하고 "Barefoot or socks only" 추가(첫 버전이 줄째 지워 의상 묘사가 날아가는 버그 → 절 단위로 재작성). StudioTab TOOL_SUFFIX 죽은 코드 발견, CUT1/2 이미지 뒤섞임 반복 버그와 md5 비교법 기록.

### 09-16 — ElevenLabs 부가기능·드래그 배정·Field Gate 안정화
- **ElevenLabs Starter 부가기능 4종**: Sound Effects(생성+`_shared/sfx/_generated` 라이브러리 저장, 실API 검증), Instant Voice Cloning(TTS탭 캐릭터별 "이 목소리로 클론"), Voice Isolator·Speech-to-Text(음성삽입 탭 "노이즈 제거"/"스크립트 추출", 권한 수정 후 실동작 검증). Pronunciation Dictionary만 보류. 서버는 `forwardMultipartToElevenLabs()` 공용 헬퍼.
- **스튜디오 이미지 "드래그 배정"**(`POST /api/upload-cut-image`): Flow 다운로드 파일명이 해시라 자동 컷 추정 위험 → 사람이 썸네일 보고 배정. **A/B 슬롯 2개 제약**(scan-media 정규식이 `_c` 이상을 새로고침 시 지움). 영상 탭 드래그 배정에서 stale-closure로 배정 클립이 통째로 사라지는 치명 버그 수정(UPDATE_TAB_FIELD 리듀서 방식). TTSTab에 동일 버그 미수정 잔존.
- **Field Gate 안정화**: studio-state를 boot 때 한 번만 캐시해 옛 프롬프트를 보여주던 문제 → 컷 전환마다 자동 새로고침, SEG 캐시(segState) 초기화. studio-state.json이 컷 배열을 `cuts`와 `episodes[활성].cuts` 두 곳에 중복 보관해 직접 patch가 한쪽만 반영되던 근본 원인 발견 → 저장 경로 2곳에 동기화 안전망. "IP 프롬프트에 반영" 버튼이 실제로는 복사만 하던 결함 → `POST /api/genline/apply-ip-prompt`로 즉시 반영.
- 커밋 `ab60ffd`: 카카오 5초 타임아웃 비동기 응답 처리.

### 09-17 — 동기화 중단·화면녹화·PIP·에이전트 리더
- **OneDrive 양방향 동기화 중단**: `sync-content.bat`의 robocopy가 `/E /XO`뿐(삭제 미전파)이라 로컬에서 지운 파일이 다음 사이클에 OneDrive 사본으로 되살아나 "고쳐졌다 며칠 뒤 재발"하던 버그(CUT1/2 이미지 뒤섞임 등)의 진짜 원인. 회사 PC를 더 안 써서 `start_yeori.bat`의 호출을 주석 처리(1대 PC 체제).
- **화면 녹화 무음 버그 수정**: `screen-recorder.js`가 오디오 입력이 없어 모든 BROLL/CapCut 화면녹화가 무음이었음 → 이 PC의 "스테레오 믹스" dshow 장치로 시스템 오디오 캡처(없으면 영상만 폴백), `hasAudio` 표시, 실녹화 ffprobe 검증. 신규: 윈도우 녹화 구조, 검색메타+브라우저 열기 UI.
- **PIP 합성 신규**(`cut.pipSegments`): 서여리 리액션 세그를 뮤비 컷(BROLL) 위 우하단 약 30% 창으로 합성, 서여리 대사 풀볼륨+뮤비 원음 18%(BGM처럼), CUT3/5/7 적용. 설계만 있던 pipTarget/pipLayout/pipScale에 실제 합성 코드 구현. 엔드투엔드는 synthetic만 검증.
- 에이전트 리더 백본: pipeline-leader/genline이 Notion을 결정 원장으로 사용 — P1(리더 로그 DB)·P2(에피소드 파이프라인 DB 매 사이클 동기화) 완료, 다음 P3(읽기·정책, `shouldAutoApprove` 배선). (정확한 구현 일자는 9/9 설계~9/17 사이)
- 사용자 요청: 웬만한 확인은 생략하고 되돌릴 수 있는 작업은 바로 실행.

### 09-18 — PIP 재설계 + 영상탭 정비 (소스 주석 기준)
- **PIP 재설계**: 리액션은 컷3/5/7(발화 컷)의 클립을 그대로 재사용(중복 업로드 제거), PIP 대사가 화면보다 먼저 들리던 시작 타이밍 어긋남 수정.
- 영상탭: 컷카드 영상 박스가 옆 패널 높이만큼 늘어나 레터박스가 생기면서 자막 오버레이가 화면 밖처럼 밀리던 진짜 원인(`.cutCardRow` stretch) → 박스를 영상 비율로 고정. 자막 줄바꿈 반영, 자막 편집창이 재생 버튼과 겹치던 위치 문제, "⚠ 서버 미반영" 오경고(stagedPath 미기록), 스트림 파싱 "처리중" 멈춤, 컷17 파일 없을 때 404 처리, 썸네일 누락, 최종 합성본 미리보기의 자막 라이브 오버레이 제거(사용자 확정).
- 컷20 믹스: BGM이 나레이션으로 대체돼 음악이 안 들리던 문제 수정, 세 트랙(배경/나레이션/효과음) 시작시간·음량 UI를 한 줄에 정리.

### 09-19 — 제작 작업일 (소스 변경 없음)
- git 기록상 코드 변경 없이 상태·미디어 파일만 갱신: `05_video`의 컷 파일(컷2~9, 11~13, 18, 19; 14:30~19:00)과 `studio-state.json`·`gpoints.json`. 클립 배정·합성 등 사용자 제작 작업일로 보임.

### 이 구간에서 남은 미해결
TTSTab stale-closure 클립 소실(미수정), SRT 폴백 크로스에피소드 오염, PIP 자막 좌측정렬 미구현, PIP 엔드투엔드 미검증, 에이전트 리더 P3~P4, Pronunciation Dictionary 보류.


---
### 2026-09-20 (MCP 자동 기록)
## Notion 마스터 허브 정리 + 토큰 0 자동 갱신 규칙 구축 (2026-09-21)

- **허브 정리**: 마지막 편집이 9/7이라 컷 번호 체계(1~12/91·92/101·102/201~206 → 9/8 순차 번호로 폐기)·G2/G4 자동화 현황·동기화(OneDrive 중단)·Notion 갱신 담당 등이 현재와 어긋나 있었음. 최상단을 개정(확정 규칙 = 컷 1번부터 순차·`renumber_cuts`, 자동화 현황 표, 구조·환경·핵심 원칙, 업데이트 규칙)하고, 7~8월 세션 기록 381블록(하위 포함 401블록)은 삭제하지 않고 맨 끝 "📁 보관" 접기 블록으로 이동. 이동은 백업(`downloads/state/_hub-backup-20260921.json`) → 복사 → 재귀 검증(블록 수·종류별 수·글자 수 일치) → 원본 삭제 순서. 하위 DB 4개와 STATUS 미러 페이지는 건드리지 않음.
- **업데이트 규칙(토큰 0)**: 허브 맨 위 "🔄 자동 갱신 — 현재 상태" 블록을 코드만으로 갱신(`server/lib/hubSnapshot.js`, LLM 호출 없음). 원천은 로컬 파일(studio-state.json·gpoints.json·paid-usage.json·STATUS.md), 내용이 직전과 같으면 Notion에 쓰지 않음. 호출 지점은 기존 훅 재사용 — `syncLatestStatusToNotion()` 맨 앞(= `update_status_md` MCP 실시간 + 시간별 git-auto-sync의 `mirror-status-notion.js`). 수동 실행/규칙 검토일 기록: `node scripts/hub-refresh.js [--mark-reviewed|--print|--set-block=<ID>]`.
- **자동 경고**: STATUS.md 최신 절이 3일 이상 묵으면, 허브 "확정 규칙" 검토가 14일 이상 묵으면 상태 블록에 ⚠️ 표시(9/12~9/20 STATUS 공백 같은 일 재발 방지).
- 역할 분담 원칙: 반복 갱신=코드(토큰 0) / 사람·Claude=판단이 필요한 요약(`update_status_md` 1회)과 규칙 변경 시 "확정 규칙" 수정 + `--mark-reviewed`. 새 자동 갱신은 LLM 호출 금지.
- 잔여: 허브 "환경 정보"/"자동화 현황"은 수동 갱신 섹션(구조가 바뀔 때만), Notion 페이지 육안 확인은 사용자 몫.


---
### 2026-09-20 (MCP 자동 기록)
## 승인 게이트 정책 정리 + 결정론적 검수기 (2026-09-21)

- **배경**: G4 승인이 1/23 인데 영상은 이미 전부 올라가 있었음(수동 업로드·드래그 배정은 승인을 안 찍음, G4 승인은 G5 자동 실행의 조건). 기존 리더 자동승인은 메이킹 컷 G4 한 가지(mp4 존재·매니페스트·미반려)뿐이고 G2/G3/G4(서여리)는 검수 로직 없음 → 항상 사람 대기였음.
- **정책 문서**: `app/docs/gate-approval-policy.md` — 승인 정의(사람의 확정 신호, 파일 존재와 별개), 판정 5단계(approved/auto_ok/recommend/blocked/not_ready), 게이트별 하드·소프트·수동 검사표, 리더 위임 규칙, 사람 승인 절차, 후속(P4). 허브에도 요약 섹션 추가.
- **검수기(토큰 0)**: `server/lib/gatePolicy.js` + `scripts/gate-eval.js`(CLI) + `GET /api/gate-eligibility`·`GET /api/mcp/gate-eligibility`(자식 프로세스 실행, 서버 비차단, 디스크 캐시 `.gate-cache.json`로 재검수 2초). 기준: G3 = 파일 정상·길이≤DU+0.5초·무음 아님·클리핑·대본 최신성(위임 가능) / G4 = 비디오 스트림·화면 비율·길이 DU±1초·세그 슬롯 충족·반려 없음·대사 컷 오디오·검정 화면(메이킹 컷만 위임, 서여리 컷은 립싱크·연기가 시각 판단이라 사람 1클릭) / G1·G2·G5 사람 전용.
- **리더 연결(`pipeline-leader.js`)**: 메이킹 G4 자동승인이 검수 `auto_ok`까지 요구(fail-closed), G3 위임 시 검수 통과 컷만 자동 승인하는 호출부 추가, blocked 컷은 리더 로그 블로커로 기록. 위임 스위치(Notion "에이전트 자동승인", 기본 비어 있음)가 꺼져 있으면 기존과 동일하게 아무것도 승인하지 않음. 리더 재시작 시 반영.
- **LF_T01 검수 결과**: G4 승인 1 · 권고(recommend) 13 · 위임 가능(auto_ok) 4(BROLL) · **막힘 3** · 산출물 없음 2. 막힘 = 컷14(최종 영상이 9/9 옛 파일 10초·오디오 없음 → 3클립 24초 합성 필요), 컷10·15(GRAPHIC 영상 길이가 DU와 불일치). 산출물 없음 = 컷16·21(클립은 채워졌으나 합성본 없음). G3 위임 가능 2. 허브 상태 블록에 "승인 현황" 줄 추가.
- **승인 자체는 하지 않음**(사용자 판단 몫): 일괄 승인 여부·시점은 사용자가 결정.
- 잔여: 영상 탭 "검수 통과 컷 일괄 승인" 버튼, 승인 주체 기록(approvedBy), 프레임 QC·STT 립싱크 점검(P4), G5 검수.


---
### 2026-09-21 (MCP 자동 기록)
## 2026-09-21 이미지·영상 자동화 구축 + 음성 검수 + IG_R04 제작

### IG 시작 준비 (첫 업로드 9/25 금)
- IG_R02 자막(CP) 연결·제목 확정("AI인지 모르고 DM 보낸 사람들, 이거 실화?"). IG_R04(서여리 채널소개 1화_저 사실... ㅇㅇ로 만들어요.) 대본 확정(3컷 8/10/8초, A안 대사, 나레이션은 자막)·스튜디오 에피소드 연결. 기획 자료 2개 통합(instagram-launch-plan.md v0.3, AI 표시 의무 반영).
- R04 컷1: 기존 영상 재사용(자막은 3.5초 이후 나레이션 — `captionStartSec` 신설, 미리보기·최종본 렌더 반영). 이미지 확정: 컷1 cut_01_b / 컷2 cut_02_d / 컷3 cut_03_b(G2 승인 기록). 영상: 컷2 Flow 반자동 성공(cut_02_clip_1.mp4), 컷3은 사용자가 Flow 에이전트로 제작(cut_03_clip_1.mp4).

### Flow 이미지 자동 생성(신규)
- `scripts/flow-image.js` + flowDriver 이미지 모드(Nano Banana 2, 9:16, x2, 레퍼런스 첨부 — 얼굴 클로즈업+추가 의상 레퍼런스 extraRefs, 한 줄 입력·일치 검증, 하루 180장 카운터·컷 간 20초 간격, 다음 빈 슬롯 저장). `POST /api/flow/image`, `GET /api/flow/image-usage`. 이미지 생성은 0 크레딧(하루 한도 내 무료). 이미지용 Flow 프로젝트는 downloads/state/flow-image-project.json.
- 화면 언어는 `?hl=` 로 고정(이미지 en / 영상 ko). 참조 썸네일은 프롬프트 창 안만 센다(툴팁 오검출 수정).

### Flow 영상 제출 개선
- 비율 자동(IG=9:16)·x1 고정·영상 모드 전환·소재 모드(참조 2장)·종료 프레임·시작 프레임/프롬프트 직접 지정. 컷2 성공(재시도 1회), 컷3은 자체 제출 6회 실패.
- **Flow 경고 발견**: 실패 타일에 "비정상적인 활동이 감지되었습니다" 표시 → 감지 시 자동 제출 중단·잠금(`flow-video-blocked.json`) 로직 추가(사용자 확인 후 잠금 해제함). 반복 자동 제출은 계정 제한 위험 → 제출 간격 확대·하루 횟수 제한 설계 필요.

### 에피소드별 탭 상태 분리(중대 버그 수정)
- videoTabState·ttsTabState·voiceInsertState·studioTabState 가 컷 id("cut-1")로 앱 전체 공유 → 다른 에피소드 컷1 업로드가 모든 에피소드에 덮어써지던 문제. 활성 에피소드만 최상위, 나머지는 episodes[id].tabState 로 전환 시 맞바꿈(클라이언트+서버). 기존 저장본은 stagedPath 로 소유자 분리, 기본값 공유 객체 오염(내 마이그레이션 실수) 수정·정리. 관련 화면: 9:16 미리보기 2/3 크기, 컷목록 세로 썸네일(thumbAspect), 자막 시작 지연 미리보기.

### 음성 연구·검수기
- 실측: STS 는 발음 오류를 못 고침(입력 억양·발음 추종). STS 설정 차이는 실행 간 변동보다 작음. Veo 원본끼리 음색 유사도 0.79~0.83 = 귀로 "거의 같음"(사용자 확인), Veo↔서여리 TTS(Sian) 0.6~0.75. → 발음 통과 컷은 원본 그대로, STS 는 예외.
- 서여리 TTS 탭 값 안정성 45·유사도 75(속도 0.9 유지; STS 속도 1.0 고정)로 변경, 기존 값은 voice_presets.json 에 보관. 한지아는 현행(20/70) 유지.
- **음성 검수기**: `server/lib/voiceQa.js`·`scripts/voice-qa.js`(STT 대본 비교·신뢰도·애드립), `voice_embed.py`(음색 일관성, 기준 0.75), 영상 저장 직후 자동 실행, `GET /api/voice-qa`·`POST /api/voice-qa/run`, 게이트 G4 `voice-qa` soft 검사, 영상탭 🎙 배지·"음성 검수" 버튼. 오류 사례 2건(중심으로→중십프로 = warn, 한지아 애드립 = fail) 검증.
- **말투(register)**: viewer(시청자·나레이션, 차분) / friend(친한 친구 대화, 텐션↑). 컷 `register` 수동 지정(영상탭 🎭 선택) 우선, 미지정 시 CH 에 HJ 있으면 friend. 영상 프롬프트 "Vocal delivery" 문장·STS 설정에 반영.

### 남은 일 / 주의
- 음성 검수 결과는 다음 진행에서 사용자 확인 예정. 게이트 화면에서 음성 검수 경고 실표시 확인. TTS 생성은 아직 말투 미구분. friend 수치 귀 확인. 한지아 별도 결.
- Flow 영상 자동 제출: 간격·일일 횟수 제한 설계 후 재개. 스튜디오 이미지 탭 "Flow로 생성" 버튼 미구현. 컷1 영상(6/23 기존)이 컷2·3과 조명·의상 이질 시 cut_01_b 로 재생성 검토.
- 파이프라인 리더 위임 정책은 서여리 컷 G4 사람 1클릭 유지. R02 컷4·R03 제목/번호/컷3 길이 등 이전 미결 항목 유지.


---
### 2026-09-22 (MCP 자동 기록)
## R03·R04 릴스 최종본 정리 마무리 (2026-09-22)

**R04(채널소개 1화)**
- 자막 순차분리 버그 수정(구간별 "/" 안 나뉘던 것), 컷1·3 나레이션/대사 TTS 추가·립싱크 타이밍 동기화
- 컷3 정지→후반부 립싱크 반전 연출 확인 후 나레이션은 생략, 속마음 자막만 복원
- 컷1 누락됐던 대사 자막("어, 왔어요?") 복원, 영상탭 미리보기 재생위치 버그 수정
- SFX/자막을 studio-state.json과 완전히 분리된 오버라이드 파일로 저장하는 구조 신설 → 브라우저 자동저장이 되돌리는 사고 원천 차단
- 최종본 스테일 자동감지, 영상/오디오 길이 드리프트 자동보정 파이프라인에 반영
- IG_R 콘텐츠가 실제 대사영상도 "이미지+모션"으로 오분류되던 문제 수정(videoPolicy 지정)

**R03(AI 크리에이터 비용 0원)**
- 컷5가 실은 정지 일러스트가 아니라 후반부(6.1~7.6초)에 립싱크하는 반전 연출이었음을 재확인, 원본 소스로 교체·재동기화
- 컷4·5 영상탭 클립 참조가 옛 원본 파일을 가리켜 재생 안 되던 문제 수정
- 컷4·5 videoMode 오분류 수정

**다음 일정**: 9/25 첫 업로드 예정 티저 시리즈 제작 시작(내일).


## 2026-09-27 — 9/23~27 누적 정리 (인스타 채널 개설·자동 파이프라인·감정이입 시스템)

**9/23 티저·레퍼런스 도구**
- IG_T01 티저(Se ye ri → 서여리) HTML→mp4 렌더(render-teaser, 글꼴·ㅇ모양 변형), ref-grab(핀터레스트 링크 → 영상·장면시트·갤러리, 토큰 0)
- 스튜디오 이미지 ✕삭제·카드 업로드가 디스크에 반영 안 되던 버그 수정(_trash 이동)

**9/24 인스타 운영실·캐릭터**
- 인스타 운영실(localhost:3001/insta-ops): 계정 세팅·운영 보드(30일 캘린더)·성과 분석·관심사 설계 탭, ops.json rev 저장
- 신규 친구 캐릭터 지유(jiyu) 레퍼런스 v2·룩 등록, AI 표시 규정 정리(웹툰은 선택, 실사형 AI 영상은 라벨)
- .bat 한글 섞이면 cmd 가 줄을 잘라 실행하던 문제 수정(start_yeori git pull 조용히 실패했었음)

**9/25 대본→최종본 자동 파이프라인 (IG_R05 논스톱 시험, 34초)**
- pipeline-leader G2·G4 Flow 자동 실행 재연결(start_gen.bat), 릴스 G5 = reel-finalize(손글씨 자막·효과음·A/V 보정·게시 캡션 → 운영실)
- Flow 안정화: 백그라운드 탭 bringToFront, 720p 강제+검증, 결과 타일 한 칸 밀림 → flow-video-tile 감지+첫 프레임 SSIM 대조+md5 중복 검사
- 서여리 묶은머리 변형(yeori_nt), 지유 목소리(ElevenLabs '김지유 목소리'), 지아 voiceId Sian 으로 정정
- 클립별 프롬프트 분리(clipPrompt.js: 이 클립에서 보일 것·말할 것만), Veo 목소리 전략(인물별 목소리 고정 문구+화자 임베딩 이탈 감지 0.6)
- 영상 탭 자막 = 최종본 자막(전체 9:16 레이어, 크기·위치 슬라이더), 대사 자막 발화 싱크, 릴스 나레이션(G3 는 NR 만 TTS)
- BGM 자동 선택(대본 문구→태그→라이브러리, 없으면 ElevenLabs 음악 생성), 승인 기록(gpoints) 필드 단위 병합 — '전체 G1 승인'이 G2·G3·선택이미지를 지우던 버그
- 파이프라인 자가 점검 selftest(selftest.bat) — 고친 항목마다 증거 수치 재확인

**9/26 인스타 성과 자동 수집**
- Instagram API(Instagram Login, Meta 앱 yeori-insights) → 6시간마다 운영실 성과·팔로워 갱신, 토큰 주 1회 자동 연장

**9/27 표시 역할 정리 + 서여리 감정이입 시스템 P1~P5 + P01**
- TTS 연출 문구가 영상 탭 자막으로 복사되던 것 제거, 컷 카드 대사/나레이션 역할별 표시, 릴스는 자막 비면 대사로 채우지 않음, TTS 탭 옛 트랙 화면 멈춤 수정
- 감정이입 시스템(docs/yeori-empathy-system.md): 캐논 = 막 시작한 AI 크리에이터, 시청자 존댓말(영어 댓글은 영어)
  - P1 대본 점검(여운 엔딩·존댓말·말버릇) / P2 오늘의 여리(날씨·요일·성과 → 기분·캡션 한 줄, 토큰 0)
  - P3 캡션·스토리 초안 / P4 댓글 → 안전선(악플·링크·홍보 봇 무대응) → 답장 초안 → 승인 시 실제 답글 / P5 에피소드 사건 원장 → 콜백 제안
  - 운영실 보드: 오늘의 여리 + 여리의 초안함(접기/펼치기). 초안 문장은 Haiku API 하루 10회 상한(성준님 결정: API 방식 유지)
- Meta 앱 yeori-insights 라이브 전환(개발 모드에선 역할 없는 사람 댓글이 숨겨짐 → 초안함 경고로 감지), 개인정보처리방침 = 노션 공개 페이지
- IG_P01 피드툰(웹툰 자기소개) 5장 캐러셀 완성: 표지 영상 + C01~C04 문구 합성(make_p01.py), B안 캡션, 9/27 18:00 게시 예정
- selftest 현재: 통과 21 / 실패 0 / 건너뜀 2(최종본 포함 시 22/0/1)

**남은 일**: Flow 캐릭터 목소리 A/B 측정, 인스타 운영 현황 검토, 롱폼 최종본 경로 추천안, LF_T01 컷16·22 화자 표기, 첫 답글 실게시 확인

## 2026-09-28 — 유비봇 복구·R04 게시·자막 역할 표시·코디젠 브리프·관심사 발굴

- **유비 카카오 챗봇**: '잠깐만요' 무한반복(응답 후 비동기 작업이 Vercel 에서 멈춤) 재현·수정, 원장님 연결 버튼 → 상담 전환이 실제로 안 넘어와서 **챗봇 연결 임시 해제**(1:1 채팅 직접 수신). 재연결 전 상담 전환 조사 필요
- **R04 게시(18:00)**: 자막 따옴표 제거 → 대사=어두운 반투명 직각 바탕(글자 줄에 딱 맞게), 나레이션·장면 자막=바탕 없음. 재합성 때 이전 BGM 유지. 캡션 신규 작성
- **영상 탭**: 연기 텍스트 '🎭 연기' 줄 분리(자막 칸 오염 10칸 정리), 릴스 상·중·하 버튼 연결, 투명 띠가 재생 버튼 가리던 문제, 자막 Enter 줄바꿈·표시시간 막대(클라우드)
- **클립 프롬프트**: 현장음 → Audio 문단, 두 인물 좌/우 앵커(클라우드, R06 컷2·3 실증 기반)
- **운영실**: 관심사 후보 발굴(버튼 실행, 10분야 순환, 근거 링크) + 사용량 링크, R04·P01 연결
- **후보 풀**: 📝 기획 붙여넣기로 등록(정해진 형식, API 없음), 이미 투입된 후보 '코디젠에 다시 보내기'. SF_E12 = R05·R06 콜백 버전
- **코디젠**: 사이드바 에피소드 삭제(휴지통 백업), 에피소드 탭 → 기획서 5구역(소스 팩·자동 기본정보·CA_BANK 위계 출연 고르기·톤 규칙·점검→컷 뼈대) — 성준님 상세 확인 9/29 오전
- **클라우드 크레딧**: 누적 $34(잔액 약 $66). 4차는 서비스 장애 중 헛돌아 $15 → 지시서에 '3회 실패 시 중단' 규칙
- selftest 29/0/2

**내일(9/29)**: 코디젠 브리프 상세 확인(E12 → 컷 뼈대), 유비봇 상담 전환 조사, Flow 캐릭터 목소리 A/B(Veo 기준 목소리 재설정), P02 제작(10/1), R06 마무리


---
### 2026-10-11 (MCP 자동 기록)
## 2026-09-29 ~ 10-11 누적 정리 (STATUS 공백 구간 재구성)

**9/29** 기획→대본 파이프라인 개선(SF_E01~11 등록, 트렌드캐시 버그 수정, DirectionSettingsPanel). 대본 생성 탭 단독 포맷 원칙 확정.

**10/7** 파이프라인 안정화 목표 확정(입원 공백 계기) — 전 제작과정 연동 오류 1~2일 내 해결 → 에피소드 자동화 검증 → 학습 시스템 구축 순서로 진행. 메이킹 탭 효과음 설정을 최종본 표 한 곳으로 통합.

**10/8** Flow "비정상 활동 감지" 패턴 실측 — 사람 클릭처럼 변경 + 실패 타일 성공 오판 버그 수정. SF_E109 G2 이미지 검토(컷별 구도·의상·배경 수정).

**10/9** 채널 차별화 3대 축(시그니처 컷·반복 배경기법·오디오 시그널) 정리. "3개월 유튜브 조인조건 승부처"(~내년 1월, 오차 0 목표) 확정.

**10/10** 유튜브 개설일 10/12로 조정(테스트 일정+입원 회복 반영). CheckupTab 파형 가시성·BeatSummaryBar 챕터 텍스트 내보내기, VideoTab 9:16/16:9 비율 균형(5:5) 수정. 스토리 전개연출 도구화 위시리스트 작성(서사비트 체크·시그컷 레퍼런스·챕터 표시바).

**10/11** 직업 체인지 에피소드 기획(R07 기준점×변신 구조), "연출 재료 창고" 문서화(app/docs/direction-material-bank.md). 사용자 자작 Change Prompt Studio 검토 → 체인지 조합 생성기 네이티브 리빌드(트리거10·VFX8, 기존 G2 얼굴 레퍼런스 파이프라인에 올라타는 구조, 리텐션 훅 탭 신규 모드). CA_BANK LK_{공간}{계절}{번호} 룩코드 체계 확정. **모바일 상황실(/mobile) 구축** — 외출 중 상황 정리·판단(보류·G4 1클릭 승인)·공유(메모) 전용 화면, Vercel 터널 경유 고정 URL, PIN 게이트. 개발 탭에서 이 STATUS.md 를 그대로 읽어 "최근 변화" 피드로 사용.

**남은 일**: 체인지 생성기 실사용 검증(사용자), 모바일 상황실 배포(git push)+PIN 설정+폰 실접속 확인, STATUS.md 공백(9/28→10/11, 13일) 재발 방지 — 작업 끝낼 때마다 update_status_md 호출 습관화.



---
### 2026-10-13 (MCP 자동 기록)
## 2026-10-13 작업 기록

**IG_R08 점검 & 데이터 정합성**
- G2/G3 완료 상태 확인, G4(영상)는 CapCut 모션 대상이라 보류 확인
- "시그니처 컷 마크" 기능 조사 → 버그 아님, 실제 대본에 BEAT 필드가 들어간 게 IG_R08이 처음이라 데이터가 없었을 뿐으로 결론

**영상 생성 품질 버그 수정**
- 나레이션 컷 VP 문구가 룰셋 표준("NO dialogue. NO speaking. NO lip movement. MOUTH STAYS CLOSED. SILENT FILM.")과 다르게 작성됐던 걸 발견 → `scriptParserV3.js`에 `applyNarrationSilentGuard` 가드 신설(클라/서버 동기), `changeEffects.js` VP 템플릿도 동일 표준으로 수정
- K-model proportions 생성거부 의심 건은 라이브 테스트 필요 — 미해결로 남김(원인 후보: "same Korean woman, same face" 문구 쪽이 더 유력할 수 있음)

**리텐션 훅 탭 — 실기능 점검 및 수정**
- "훅 CUT 스크립트 자동 생성" 버튼이 브라우저에서 api.anthropic.com 직접 호출(잘못된 키 참조 + CORS)로 상시 실패하던 걸 발견 → `claudeMessages()` 헬퍼(서버 프록시 경유)로 교체, 실제 생성 확인
- 시그 레퍼런스: "연출 재료 창고" 실제 기법 기반 프리셋 피커 신설(완전 백지 작성 구조 보완)
- 체인지 생성기: 커스텀 트리거/VFX 추가 기능 신설(`server/lib/customChangePresets.js`) — 코드 수정 없이 화면에서 바로 연출 기법 확장 가능
- 시그·체인지 두 탭 레이아웃을 "섹션헤더(열)+섹션헤더(열), 각각 아래로 전개"하는 칸반 구조로 재배치(매트릭스 비교 용이)
- UI 테스트 과정에서 production 컷 데이터가 2회 오염됨(overrides 필드 잔존 등) → 원본 대본 파일 기준으로 전체 재검증 후 복구 완료

**전략 방향 합의**
- "G4 품질 고도화"는 장기과제 아닌 시급 과제로 재확인(시장 품질기준 급상승)
- "고도화 = 쉽게 볼 수 없는 장면연출 기술의 보유"로 정의 확정, AI만 가능한 연출(①)에 집중 투자하기로 합의
- 시나리오도 "모든 에피소드 명작화" 대신 일관 운영 위에 승부처(훅·시그) 집중 전략으로 합의

**연출 재료 창고 — 1차 정기 리서치**
- 웹 리서치 + 로컬 원본 도구(Instagram Change Prompt Studio) 재확인으로 신규 기법 8건 발굴(신화적 변신, 메이크업 모핑, 피규어화, 흑백→컬러 리빌, 무빙워크 체인지, 콜라주 플라이인, 가짜 CCTV 포맷(⚠️채널 원칙과 충돌 소지), 만화 패널 변환)
- `app/docs/direction-material-bank.md`에 영감 메모·출처와 함께 입고, 체인지 생성기 실제 반영은 별도 판단 단계로 분리
- "연출 재료 정기 리서치"를 제작 과정의 정규 단계로 확립(성준님 SNS 스크랩 + 구조적 웹리서치 역할 분담)

**다음**: 연출 재료 창고 ②④⑤ 카테고리 추가 조사, G4 기술부채(K-model 리스크 등) 정리, 체인지 생성기 실제 반영 여부 판단

---
### 2026-10-16 (수동 기록 — MCP 터널 미연결로 update_status_md 호출 실패, 직접 파일 편집)
## 불릿타임/프리즈 비트 연출 고도화 + 퍼블리싱 현황 표시

**불릿타임(프리즈 비트) 생성기 — `buildFreezeBeatCut()` 2차례 교정**
- v1(10/15, 3단계 시간분할 "평소→사건→정지→재생") 실패 — Veo가 "정지" 전환을 못 받아들이고 평범한 연속 동작으로 생성
- v2(10/16): 성준님 제공 불릿타임 레퍼런스 영상 프레임 분석 → "처음부터 끝까지 이미 정지된 포즈 + 카메라 오빗만"으로 단순화 → 부분 성공
- v3(10/16): 성준님이 직접 구축한 전용 도구 "LongTake AI Studio"(Veo 2 롱테이크 & 360° 불릿타임 웹앱, 카메라 리그/셔터각/궤도 수치 고정 템플릿 보유)로 만든 커피잔 리테이크 분석 → ①실제 카메라 장비 어휘(셔터각 30°/1500fps 등) 앵커링 ②"줌아웃 리빌" 오프닝(평온한 클로즈업→줌아웃하며 이미 얼어붙은 장면 리빌, 포즈 전환 대신 카메라 움직임으로 우회) 2가지 반영. `openOnCloseUp`·`orbitDegrees` 파라미터 추가
- `app/docs/direction-material-bank.md`에 경과·기법 기록. 남은 과제: LongTake AI Studio의 "카메라 어레이"(멀티 키프레임 합성) 방식은 범위가 커서 보류

**퍼블리싱 탭 — 업로드 현황 추적 신설**
- 지금까지 게시 성공 여부가 React state(새로고침하면 사라짐)에만 있어 "이미 올렸나?" 확인 불가했던 문제 수정
- `downloads/state/publish-status.json`에 플랫폼별 게시 기록 영속화(`server/lib/publishStatus.js`), `GET /api/publish-status` 신설
- 퍼블리싱 탭 ④업로드에 "업로드된 현황" 패널(게시 시각·링크) 추가, 재게시 시 중복 경고
- 에피소드 목록 사이드바(모든 탭 공통)에 게시된 플랫폼 아이콘 배지(📤) 표시 — 성준님 요청 "모든단계 목록에 일괄 적용" 반영

**다음**: 새 불릿타임 프롬프트(v3) 실제 Flow 생성 테스트로 추가 검증


---
### 2026-10-16 (이어서) — 불릿타임 v3 실측 성공 + Flow 제출 길이 버그 수정

**프리즈비트/불릿타임 v3 — 실제 4초 생성 결과 확인**
- `SF_E99_TEST` 테스트 컷(서류 돌풍 정지, 4초)으로 Flow 실제 생성 → ffprobe로 4.000000초 정확히 확인
- 프레임 분석: 평온한 클로즈업 오프닝 → 줌아웃 리빌로 서류·머리카락이 허공에 정지된 혼돈 장면 등장 → 카메라 소폭 오빗까지 확인 — v3 기법(줌아웃 리빌+실제 카메라 장비 어휘 앵커링) 실측 성공
- `direction-material-bank.md`의 불릿타임 경과 섹션과 연결되는 첫 성공 사례

**VideoTab.jsx Flow 제출 길이 버그 발견·수정**
- "⚡ Flow 제출" 버튼이 세그먼트 없는 단일 클립 컷에서 `cut.duration > 8 ? 10 : 8`로만 판정 — 8초 이하 실제 길이(4·5·6·7초)가 전부 무시되고 무조건 8초로 제출되고 있었음(성준님 실측 발견, 4초 설정 컷이 계속 8초로 나가던 현상)
- `scripts/flow-submit.js`(전체 AI 생성 경로)와 동일한 "Omni 지원값 중 가장 가까운 상위로 올림" 로직으로 통일 수정
- 과거 6초로 설정했던 컷들도 전부 영향받았을 가능성 있음 — 필요시 재확인 권장

**리텐션 훅 탭 — 프리즈 비트 패널 버그 2건 수정**
- v2 수정이 미리보기 UI(step2/step3 참조)를 깨뜨렸던 것 수정, 오빗각도·줌아웃리빌 토글 UI 추가
- "대상 컷 선택해도 멀티앵글 키프레임 생성이 안 먹힘" — 돌발상황 입력칸이 컷 선택과 연동 안 되던 구조적 문제 발견·수정(컷에 freezeBeatAction 저장 → 재선택 시 자동 복원)
- 멀티앵글 키프레임(8각도) 프롬프트 생성 + 결과 이미지 업로드(/api/upload-cut-image 재사용) 기능 신설

**퍼블리싱 탭 — 업로드 현황 추적 신설**
- `downloads/state/publish-status.json`에 플랫폼별 게시 기록 영속화, 퍼블리싱 탭·에피소드 목록 사이드바에 반영

**에피소드 상한 10→99 변경** (기존 데이터가 이미 10개를 넘어서 UI에서 추가가 막혀있었음)

**다음**: 과거 6초 설정 컷들 중 실제로 8초로 잘못 생성된 게 있는지 점검, 불릿타임 v3을 실제 에피소드 기획에 반영

---
### 2026-10-28 (수동 기록 — MCP 터널 연결 실패로 update_status_md 호출 불가, 직접 파일 편집)
## 10/17~10/28 소급 기록 (12일 공백 — update_status_md 미호출 기간)

**공백 사유**: 이 기간 실제 작업 비중이 대부분 stereo-morph-pipeline(별도 레포, C:\stereo-morph-pipeline) 쪽 R&D에 쏠려 있었고, yeori-studio 레포 자체에는 10/17~10/27 사이 auto-sync 외 실작업 커밋이 없었음. 아래는 메모리 기록 기준 소급 정리.

**10/21 — 불릿타임/시간정지 연출 최종 결론 확정**
- 10/15~21 엿새간 `buildFreezeBeatCut()` 반복 시도(우산 뒤집힘 트리거 v1~v4, 명화 플라이스루, 폭발 회피 등) 끝에 3갈래로 결론
- 메인 채널(서여리 일상 톤)은 "오빗형 리빌"만 사용 — 재현성 있게 성공한 유일한 메커니즘
- 번외/파격 콘텐츠는 스타일화 액션 장르 불릿타임 가능(사무라이·폭발회피 영상 2건 성공) — 단 일상 톤과 장르 충돌이라 메인에는 못 씀
- "포토리얼 인물+일상 배경+시간정지" 조합은 공식 폐기(v1~v4 전부 실패) — Veo 구조적 한계가 아니라 장르 충돌이 원인으로 결론
- 상세: `app/docs/direction-material-bank.md` ① 카테고리, 2026-10-19~21 구간

**10/24~10/28 — stereo-morph-pipeline(입체 모핑 파이프라인) 구축, 별도 레포 병행**
- 10/26: 유튜브 업로드를 10/27→약 10/29로 재연기, "워크플로우 완성 단계화"를 우선순위로 전환(건강 상태 고려한 본인 판단)
- WanVaceToVideo 네이티브 노드의 구조적 한계(소스 분석으로 확인: control_video+reference identity 동시유지 불가, control_masks도 막다른길) 최종 확정(10/27)
- IP-Adapter FaceID(SD1.5+AnimateDiff) 백엔드로 피벗, Colab 기반 생성 파이프라인 구축 — 실제 버그 3건 발견·수정(InsightFace 로더 클래스명, CLIPVision 누락, denoise 튜닝) 후 end-to-end 생성 성공(41분 소요, Gemini 분석으로 정체성 유지 확인·카메라 회전은 추가 조정 중)
- Colab 무료 GPU 쿼터 소진으로 현재 재시도 대기 중 — 자체 완결된 레포라 yeori-studio 코드베이스에는 영향 없음

**10/28 (오늘) — yeori-studio 자체 작업 재개**
- 진단 패널(DiagnosisPanel) 판정 버튼(통과/재작업) + 턴·반영 서버 기록 구현
- `.gitignore`에 백업 폴더/시크릿 파일 패턴 추가(`*.bak`, `_rename-backup-*/`, `studio-secrets.json` 등) — 10/14 API 키 노출 사고 재발 방지
- 클라우드 세션 크레딧 활용용 지시서 3종 작성(`app/docs/cloud-task-*.md`) — 진단패널 판정, CA_BANK 3/4단계용

**남은 일**: 유튜브 업로드(10/29 전후 예정) 전 stereo-morph-pipeline 워크플로우 완성, 불릿타임 오빗형 리빌 기법을 실제 에피소드 기획에 반영, STATUS.md/Notion 업데이트를 작업 종료 시점마다 즉시 호출하는 습관 재확립.


---
### 2026-10-28 (MCP 자동 기록)
## 10/17~10/28 소급 기록 (12일 공백 — update_status_md 미호출 기간, 수동 파일편집분 Notion 미러)

**공백 사유**: 이 기간 실제 작업 비중이 대부분 stereo-morph-pipeline(별도 레포, C:\stereo-morph-pipeline) 쪽 R&D에 쏠려 있었고, yeori-studio 레포 자체에는 10/17~10/27 사이 auto-sync 외 실작업 커밋이 없었음.

**10/21 — 불릿타임/시간정지 연출 최종 결론 확정**
- 메인 채널(서여리 일상 톤)은 "오빗형 리빌"만 사용 — 재현성 있게 성공한 유일한 메커니즘
- 번외/파격 콘텐츠는 스타일화 액션 장르 불릿타임 가능(사무라이·폭발회피 영상 2건 성공), 메인 채널에는 장르 충돌로 미적용
- "포토리얼 인물+일상 배경+시간정지" 조합은 공식 폐기(v1~v4 전부 실패)

**10/24~10/28 — stereo-morph-pipeline 구축, 별도 레포 병행**
- 10/26: 유튜브 업로드를 10/27→약 10/29로 재연기, "워크플로우 완성 단계화" 우선
- WanVaceToVideo 네이티브 노드 구조적 한계 최종 확정(10/27) → IP-Adapter FaceID(SD1.5+AnimateDiff) 백엔드 피벗
- 버그 3건 발견·수정 후 end-to-end 생성 성공(41분), 정체성 유지 확인·카메라 회전은 추가 조정 중, Colab GPU 쿼터 소진으로 재시도 대기

**10/28 — yeori-studio 자체 작업 재개**
- 진단 패널 판정 버튼(통과/재작업) + 서버 기록 구현
- `.gitignore` 보안 패턴 추가(10/14 API 키 노출 사고 재발 방지)
- 클라우드 세션 크레딧 활용 지시서 3종 작성

**남은 일**: 유튜브 업로드(10/29 전후) 전 stereo-morph-pipeline 완성, 불릿타임 오빗형 리빌 실제 기획 반영.


---
### 2026-11-03 (수동 기록 — MCP 터널 "claude.ai yeori-studio" 402 Payment Required 로 update_status_md 호출 불가, 직접 파일 편집)
## 10/29~11/3 소급 기록 + Notion 미러 정지 원인 확정

**공백 사유**: 이 기간 실작업은 있었으나 update_status_md 미호출로 기록 누락. 아래는 메모리 기록 기준 소급 정리(세부 일자·수치 오차 가능).

**10/29 — 유튜브 채널 개설 착수**
- accountCreated:false 확인, 재고 7건 발견(IG_R02~07·SF_E12 완성 미게시, 이 중 5건은 이후 IG 게시 완료)
- 운영실에 재고 자동감지 배너 구축

**10/30 — 로고 재제작 + 운영 방침**
- 번개 로고 아이콘 도용 문제로 `seoyeori_logo_*.mp4` 폐기·재제작, 이미 게시된 콘텐츠엔 해당 워터마크 미노출 코드 grep으로 확인
- 유튜브 운영실 검토로그 자동기록 방침 확정(수동 입력 비효율 지적 → 이후 Claude가 세션 중 주요 작업을 직접 reviewLog에 기록)

**10/31 — IG_R07 오디오 수정 + 메이킹 탭 오디오 UI**
- IG_R07 BGM/효과음/나레이션이 안 들리던 문제 수정(BGM 1곡 전체재생 구조, 나레이션 narration 필드 게이트)
- 메이킹 탭에 오디오 조절 UI 3종 신설(구간별 음량 패널·구간 컬럼 등), 영상 탭은 순수 뷰어로 역할 분리

**11/1 — 메이킹 탭 "트랙매트 연출" 기능 + Meta 앱 조사**
- 파이썬 trackmatte.py(앞레이어/뒷레이어/효과 3단 구조) 신설, Node 래퍼·API·UI 카드까지 연결, 부동소수점 버그 실측 수정
- yeori-insights Meta 앱 라이브 댓글 숨김 문제 조사 — 개발모드가 아니라 권한(instagram_business_manage_comments) 누락이 원인으로 확인, 권한 추가+토큰 재발급 완료했으나 아직 미해결(11/2 재테스트 예정이었음)

**11/2~11/3 — 서여리 썸네일/후킹카드 재설계 진행 중**
- 인스타 초반 이탈 개선 목적, 레퍼런스 벤치마킹 → 타이포 프리셋 3종 → 시그니처 페이스 Flow샷 → 포스터 합성 순서로 진행
- 11/3 피드백: 얇은 캡션형 타이포 금지, 굵은 손글씨+여백 채우는 포스터 구도로 전환(Poor Story → Gamja Flower 폰트 교체), 사진의 네거티브 스페이스 따라 분산 배치

**11/3 — Notion 허브/STATUS 미러 정지 원인 확정 (이번 세션)**
- 노션 "마스터 허브"·"STATUS 자동 미러" 페이지 둘 다 2026-10-13 이후 정지 확인(최종편집시각 그대로)
- 원인: `app/logs/auto-sync.log`에서 매시간 돌아가는 `mirror-status-notion.js`가 10/30~11/3 전 사이클 동일한 404(`Could not find block... Make sure the relevant pages... are shared with your integration "yeori-studio"`) 확인 — Notion 쪽에서 "yeori-studio" 인티그레이션이 해당 페이지 연결(Connections) 권한을 잃은 상태. 실패해도 auto-sync 자체는 계속되도록 설계돼 있어 20일간 조용히 누적됨
- 10/28 소급 기록 커밋이 "Notion 미러 포함"이라 적었던 것도 이 404 때문에 실제로는 반영 안 됐던 것으로 확인(기록 오류)
- **미해결 — 사람 조치 필요**: Notion에서 "STATUS 자동 미러 (yeori-studio)" 페이지와 "여리 스튜디오 마스터 허브" 페이지 각각의 "..." → 연결(Connections) 메뉴에서 "yeori-studio" 인티그레이션 재추가 필요(API로는 재부여 불가, Notion UI 전용 작업). 재연결 후 다음 git-auto-sync 사이클(매시 36분)에서 자동으로 밀린 절이 올라갈 것으로 예상
- 별도로 이번 세션에서 "claude.ai yeori-studio" MCP 서버 자체가 402 Payment Required로 연결 불가 확인(404와는 별개 증상, 터널/결제 쪽 확인 필요) — 해결 전까지는 update_status_md 실시간 호출도 막혀 있음

**남은 일**: Notion 인티그레이션 재연결(사람 조치), MCP 402 원인 확인, Meta 앱 댓글 숨김 재테스트, 썸네일 재설계 마무리.

---
### 2026-11-13 (수동 기록 — MCP "claude.ai yeori-studio" 402로 update_status_md 호출 불가, 직접 파일 편집)
## 트렌드 레이더 대개편 — 엔터·화제 소스 확장, 한글 요약 부활, 니치 바이럴 클립 큐레이션(신규 쇼츠 채널용)

저장소: `C:\Users\user\Documents\GitHub\trend-radar` (GitHub J-xeses/trend-radar). 커밋 29fdb28 → ff85eb4 (8건, 전부 push). 라이브(trend-radar-gamma.vercel.app)는 Vercel 팀 배포정지(~11/30)로 미반영 — 로컬 :3000(`next start`)에서 사용 중.

**1) 검색 소스 재편 — 교양·기술·경제 편중 → SNS 화제 위주**
- 실제로는 5개 소스만 수집되고 있었고 네이버뉴스·Google Trends KR/US/글로벌은 필터만 있고 수집 코드가 없던 "죽은 필터"였음 → 실제 연동
- 신규: 시그널(signal.bz) 실시간 검색어+톱기사, Google 뉴스 연예/화제·밈, 유튜브 엔터 급상승, Reddit 흥미글(테크와 분리), 네이버뉴스(키 설정 시)
- 카테고리에 "화제·이슈" 신설, 엔터·연예를 테크·경제보다 앞으로

**2) 한글 요약 주석 부활**
- 원래 기능은 있었으나 브라우저 저장 Claude 키가 없으면 조용히 꺼지는 구조 → 서버 키 폴백 + 헤더 💬 활성/비활성 배지
- Fable 5.2 교체 후 모든 AI 기능(한글요약·AI분석·1차분석)이 200인데 빈 결과였던 버그 발견·수정(응답 첫 블록이 thinking 블록인데 content[0].text만 읽음)
- 번역은 Haiku 5.5(effort low) + 15개×4동시: 실측 115개 약 25초(이전 순차 30개 묶음 25~28초씩, 3분+), 제목 기준 캐시로 재번역 방지, 40개 이후 영영 미번역되던 버그 수정

**3) 신규 쇼츠 채널(부계정 트랙C) 발굴 파이프라인**
- 1차로 "월드 이슈"(Google 뉴스 WORLD+국가별 급상승)를 만들었으나 성준님 피드백 "그냥 뉴스, 스토리로 못 만든다" → 폐기
- "니치 바이럴 클립"으로 전환: 6개 카테고리(이색테크·발명/미스터리·미제사건/해외바이럴·장인/심리·행동실험/틈새상식·역발상/팩트체크·탐사), 유튜브 쇼츠 검색(카테고리당 15개, 총 90개 실측) + Reddit 14개 서브레딧, 조회수÷경과시간 ⚡바이럴 속도
- 후보풀(content_matrix_v3.html) 대체로 트렌드레이더 안에 "이슈 후보" 탭 신설: 중복등록 방지, 상태추적(신규/검토중/채택/제작완료/드랍), 1차분석(3초 후킹·시청지속 비결·재구성 앵글·신선도 — 이미 다뤄진 소재도 감점 안 함)
- 틱톡·인스타 릴스는 공식 무료 수집 경로 없음 확인(틱톡 Creative Center "no permission", 인스타 Graph API는 자사 계정만)

**4) UI 버그 수정**
- 사이드바 소스그룹 펼침 시 `ReferenceError: scrollTop` 로 페이지 전체가 깨지던 기존 버그
- 클릭할 때마다 사이드바가 통째로 재생성돼 스크롤이 맨 위로 튀던 문제(실측: 클릭 전후 위치 유지 확인), "콘텐츠 유형" 섹션 독립 스크롤
- 니치 클립이 24시간 기간필터·60초 쇼츠 기준(현재 3분)에 걸려 숫자만 보이고 목록이 비던 문제

**정정 기록**: 세션 중 Vercel `YOUTUBE_API_KEY`를 "빈 값"이라 오판 → Sensitive 변수라 `vercel env pull`이 값을 안 내려줄 뿐이었음(성준님 스크린샷으로 정정). 로컬 테스트용 유튜브 키는 Yeori Project에 새로 발급해 trend-radar/.env.local에 넣음.

**남은 일**: Reddit 403(로컬 기준) — 배포 재개 후 Vercel에서 재확인 / 이슈후보 저장소가 로컬 JSON이라 배포 시 Vercel Blob·KV로 교체 필요 / 채택 후보→대본·제작 2단계 / 실제 영상 시청 기반 심층 분석 / 저작권 안전한 비주얼 소스 방식 결정.

---
### 2026-11-04 ~ 11-12 (소급 기록 — 11/13 작성. update_status_md 미호출로 누락된 구간을 메모리 노트·yeori-studio 커밋 기준으로 재구성, 세부 일자·수치 오차 가능)
## 11/4~11/12: 첫 유튜브 업로드, 수집함, SF 자막/최종본 버그 정리, 부계정 수익화 착수, 파이프라인 워크벤치

**11/4 — 채널 첫 업로드 + 도구 정비**
- LF_E00(채널 첫 유튜브 영상) 엔딩 나레이션 "열가지"→"열까지" 발음 교정(ttsText.js 발음사전 추가 + 재생성), 카라오케 자막 타이밍 재동기화, 성준님 요청으로 나레이션 0.8배속(피치 유지) → FINAL_v4 확정 → 비공개 업로드 + 11/5 19:27 공개 예약(youtu.be/fd7zbBTekWE). 정식 썸네일 교체는 공개 전 과제로 남김
- 퍼블리싱 탭 썸네일 도구 고도화(ThumbTrend Studio 벤치마킹): Gemini 후킹 문구, 바이럴 텍스트·트렌드 뱃지 프리셋, 세이프존/CTR 검증, 1:1·4:5 비율, 1x/2x/4x 출력 — 브라우저 실측 확인
- 리더 채팅 강화(판단 상태·게이트 검수 컨텍스트, approve_g4/set_hold/log_decision 액션), 리더 탭 사람확인 대기를 현재 에피소드로 한정
- Vercel 팀 fair-use 초과로 배포 전체 일시정지(10/31~11/30) 확인 = MCP 402의 정체. YeoriMcpTunnel 무한 재시작 루프 중지, 성준님 결정: Pro 업그레이드 안 하고 11/30까지 대기
- task-observer 기록이 10/12 이후 23일간 끊겨 있던 것 발견 — 성준님이 핵심 학습 기능으로 지정
- Notion STATUS 미러 404(인티그레이션 연결 끊김) 해소 — 11/4 정오 이후 정상(로그 확인)

**11/6~11/8 — 수집함(Collect Hub)**
- 인스타 저장 컬렉션(📥 북마클릿)·유튜브 "벤치마킹 영상" 재생목록·핀터레스트 지정 보드(RSS 3시간 자동)를 한 저장소(_shared/collect/inbox.json)로 모아 Haiku로 요약·용도×기법 분류 → 퍼블리싱 키워드 칩·운영실 수집함·스토리 아카이브·레퍼런스 보드 4곳에 분배
- 실측 함정 수정: 유튜브 재생목록 아래 추천영상 93개 섞임, 핀터레스트 "이 보드를 위한 아이디어" 추천 핀 섞임, RSS 링크가 매 요청 바뀌어 중복 생성
- 11/8 사용 가이드 페이지(localhost:3001/collect-guide, 실시간 상태 표시)
- 세부 디자인 보완은 실사용 안정 후로 보류(성준님)

**11/6~11/9 — SF/LF 자막 번인·최종본 버그 연쇄 (SF_E01·E02 업로드 준비)**
- 나레이션 시작시각 기본값(captionSegTiming 연동), 자막 2중 표시(번인된 클립 위에 캔버스가 또 그림 → captionBurnedIntoBase 영속 플래그), 해상도별 글씨 크기 차이(720p/1080p 혼재 → 해상도 비례 스케일), 긴 자막 줄바꿈, 대사 컷에 옛 TTS가 나레이션으로 겹쳐 구워지던 문제(릴스 전용이던 가드를 전체로)
- 근본 원인 하나로 수렴: 05_video/cut_NN.mp4가 번인 결과로 계속 덮어써지는 구조. 06_publishing/deliverables/가 "가장 오래된 무결 원본" 보관소임을 발견해 복구에 사용
- 11/7 범위 확대로 토큰 2/3 소모 → 성준님 지적, "같은 뿌리 증상은 보고하고 범위부터 물을 것" 원칙 확정
- 11/8 SF_E02: 메이킹 탭 "릴스 최종본"(reelFinalize)이 영상 탭 결과에 나레이션 2중 믹스 + 자막 설정 무시 → 당일 수동 concat으로 우회 업로드
- 11/9 reelFinalize 수정(영상 탭 처리 결과는 재믹스·재번인 생략), 06_publishing/05_video 오디오 스트림 소실 발견·복구(코드는 이미 고쳐져 있었고 파일만 옛 상태), SF_E01·E02 업로드 준비 완료
- 11/11 영상 탭 "나레이션·효과음 입히기"를 미리듣기 전용으로 격하 — 05_video 원본 덮어쓰기 제거(위 근본 원인 해소)

**11/9~11/10 — 부계정 수익화 파이프라인 착수**
- 서여리 메인과 결이 다른 수익화 콘텐츠를 별도 계정으로: 트랙A 인스타 사진 보너스(저작권은 재가공보다 소스 선택 우선 — 자작 문구+AI 무드 이미지 방향 1차 제안, 미확정), 트랙B 유튜브 수면/앰비언스(니치 "비+벽난로" 확정, 공간은 특이함보다 자기투사 가능한 평범한 공간)
- 11/10 트랙B: Google Flow로 6컷 루프 영상(잔잔→폭풍→피크+번개→유지→해소→잔잔) 완성, 이어붙여 끊김 없음 확인. 기법 정리(하늘 분위기 일치, 전환 컷 오버슈트 방지, 프레임 선택 버그 우회, Omni 1.1 Flash 10초 세그가 크레딧 효율 최적)
- BGM은 유료 생성 대신 파이썬 알고리즘 작곡(비용 0) — 피아노 어택·코드톤 제한·음역 C4~C5·영상 주기의 배수 피하기
- 원칙: 크레딧이 드는 단계 전엔 반드시 중간 결과 승인받기(11/9 질책)

**11/11~11/12 — 운영실 동기화 + 파이프라인 워크벤치**
- 유튜브 운영실 공개 채널 자동 동기화(ytSync.js, 3시간·로그인/API키 없음) — 스튜디오 밖에서 올린 SF_E01·E02·IG_R05가 '기획'으로 남아있던 문제, 인스타도 스튜디오 밖 게시물 자동 등록
- 파이프라인 모니터 탭 → React Flow 워크벤치: 노드 색을 승인 플래그가 아니라 실파일 실측(ffprobe)으로 판정, 이름 붙은 포트 배선, 커스텀 노드 아이콘, 트렌드레이더·에이전트 앱(Field Gate)·pipeline-leader 노드 편입(11노드·16배선), 좌측 아이콘 바
- 성준님 정정: "에이전트 앱" = genline 단독이 아니라 리더+단계별 에이전트 지휘체계
- 다음 단계 지시(11/12): 기능 추가가 아니라 ①실측 신뢰성 검증 ②성준님 본인의 체계 이해 ③소통 오류 제거 ④운영 안정화 메커니즘

**남은 일(이 구간 기준)**: 수집함 화면 같이 확인(북마클릿 설치 등), 영상 탭 stale closure 수정의 실제 클릭 검증, 05_video 원본/번인 분리 후속 점검, 워크벤치 4갈래 후속, 부계정 트랙A 소스 방향 확정·트랙B 오디오/업로드, Vercel 배포 재개(11/30) 후 MCP 터널 재가동.



---
### 2026-11-15 (MCP 자동 기록)
**IG_R09 — 나레이션·대사 영상 내장(V.O.) 생성 성공, 절차 재정립**

기존 혼선 정리:
- Flow 이미지 자동화 언어/모델 판정 버그 2건 수정(flowDriver.js)
- 이미지 생성 기본 경로를 Flow 브라우저 자동화 → Gemini API 직접 호출(genImageForCut)로 전환, Studio 탭 버튼 통합("🤖 이미지 생성" 하나로)
- SF_E12 최종본 음성 2중 합성 버그 수정(reelFinalize.js dropOwnAudio를 imgseq 전용 → 실제 나레이션 믹스 여부 기준으로 일반화)
- 썸네일 과다 축소 앨리어싱 수정(_thumb/ 자동 생성)

오늘 새로 확립한 절차(⑬-4, yeori_ruleset v1.4.7):
- 나레이션/대사를 Veo3 생성 시 "off-screen voice-over"로 명시하면 ElevenLabs TTS보다 훨씬 자연스러운 목소리로 영상 자체에 포함 가능 — IG_R09 CUT1~4 전부 실측 성공(조연 지아 목소리 포함)
- 함정: 숫자+시간 표기는 고유어로 풀어쓸 것("1시"→"한 시"), 의상 유지 문구 반복 필요
- cut.voiceSource='video' 필드 신설 — 이 컷은 G3(TTS) 승인이 자동으로 해당없음 처리(getRunFlags/reelFinalize/TTSTab 배지 3곳 수정), 기존 'NR 컷 무발화+TTS' 기본값은 유지(조건부 선택지로 추가된 것)
- Flow 자체엔 캐릭터별 음성 등록 기능 없음(Characters 패널 실측 확인, 외모만 가능)

---
### 2026-11-16 ~ 12-01 (소급 기록 — 12/1 작성. 기간 중 update_status_md 미호출로 누락된 구간을 메모리 노트 기준 재구성, 세부 일자·수치 오차 가능)
## 11/16~12/1: 체크업 탭 버그 4종, VP 나레이션 표준 확정, 레이스버그·VFX 버그 다수 수정, 캐러셀 업로드 수정, Wan-Move 결론(실패), 3주차 대본 재구성 + 체인지 조합생성기, Vercel 일시정지 해제

**11/18~11/19 — 체크업 탭 버그 4종 + 모니터 원칙**
- 파일경로 전수점검, BGM 곡 위치 슬라이더 매칭, 엔딩카드 폰트스케일 버그·음량 UX, 자막바+BGM+엔딩카드 UI 3종 수정
- G2 이미지생성 실제경로 재확인(자동=Flow·수동=Gemini) + B타일 스크롤 버그가 "A컷 안 나옴" 신고의 진범이었음
- 말풍선+자막 동시표시 지원, SFX 제거, BGM 재조정 — overlaySuppressesCaption 함수 공유로 모니터 오탐 해소
- 원칙 확정: 모니터는 "고쳤다"로 끝내지 말고 같은 결함의 재발 감지 로직까지 같이 넣을 것
- R10 CUT3 자막 누락 실측 — 엉뚱한 말풍선이 진짜 자막을 가리던 문제, 모니터에 오버레이 경고 신설

**11/19~11/20 — VP(나레이션) 표준 확정 + 영상탭 레이스버그 2건**
- 나레이션 VP의 Visual/Audio 분리 기준 확정(블록분리, Visual 구간표기 금지, 음색 고정, 자막 설명 제거) — 11/26·12/1 두 차례 세부 교정
- Veo 와이드→미들샷 전환 시 "크래시줌" 되던 문제 — 텍스트 지시만으론 안 되고 시작/종료 레퍼런스 이미지(키프레임) 입력으로 최종 해결
- 영상탭 H02/R10 컷 뒤섞임 수정(cut.id 에피소드간 중복 + 비동기가드 누락) — addCandidateClip 수정 + 셀프테스트. 원칙: 레이스버그 발견 시 형제 함수도 같이 점검(한 곳만 고치면 재발)

**11/21~11/22 — 그래픽카드/캐러셀 업로드/워크벤치 오탐**
- 그래픽카드 디자인설정(메이킹탭 크기·색상 즉시반영) + BROLL 연동 배경 합성(renderGraphicOverVideo)
- 캐러셀 [패널N] 포맷 업로드 400에러 — P05·P06만 [CUT N]+KR섹션으로 교정(P01은 script 없음, P02~04는 보류)
- 워크벤치 나레이션 배선 오탐 수정 — 배선 색이 도착 노드만 보던 버그, 나레이션 없는 캐러셀(P05)에서 발견

**11/25~11/27 — 트렌드레이더·대본템플릿·캐릭터실명 가드·힉스필드 조사·Flow 캐릭터스왑**
- 트렌드레이더에 틱톡/키워드 탭 추가(틱톡 수집함→이슈후보 합류, 키워드 Trends 추적) — 아직 미커밋
- 대본 템플릿 영/일 자막을 K문화소개 목적상 기본 입력으로, 특정 편만 비활성하는 opt-out 원칙으로 전환
- IP/VP 생성 프롬프트에 캐릭터 실명 금지 보강 — 위치 라벨만 쓰면 컷마다 인물이 뒤바뀌는 것을 R12 CUT2에서 실측
- 힉스필드 API 셀프서비스 종량제(Seedance2.5·Kling4.0 등) 실사용 확인, MAGI-2는 403 model_unavailable로 Contact Sales 필수
- Flow 캐릭터스왑: Gemini Omni Flash 1.2 + 3뷰 레퍼런스로 롤러스케이팅 소스영상 인물→서여리 교체 1차 성공(2단계 착수)

**11/26 — 편집메타/엔딩카드/일본어자막 버그 3건**
- 편집메타 자동실행 버그 2건, 둘 다 CapCut 폐지 잔재: 버튼 멈춤(죽은 참조 setCutterResult), SRT 실패가 최종조립까지 막던 죽은 게이트
- 나레이션 시작 슬라이더가 사실 미리듣기 전용(TTS 경로만 연결)이었던 눈속임 버그, 엔딩카드 한 칸 수정 시 나머지 칸이 소실되는 버그 수정
- 일본어 자막 줄바꿈 미작동 — widthScale은 증상일 뿐, 진범은 띄어쓰기 없는 문장에서 wrap 함수 가드가 비활성화된 것

**11/29 — Wan-Move GGUF 파이프라인 시도 최종 결론**
- depth 패럴랙스 2종 완전 정지화면, dolly-in 진단은 ComfyUI OOM→런타임 통째 끊김으로 미완 — 10/30부터 4연속 실패 끝에 중단. 정체성·화질 자체는 매번 완벽했음(모션만 실패)

**11/30~12/1 — 3주차 브리프→대본 재구성 + 체인지 조합생성기**
- IG_R13·IG_R14·IG_P07 생성, 겨울 외출룩으로 룩 재설정(레퍼런스 이미지 기반). 엔딩A/B·MD코드는 열린 결정으로 남김
- 체인지 조합생성기 신설 — 트리거×VFX 조합으로 리빌컷 IP/VP 자동생성, 대본에 SCENE_A/B 필드 신설 + CA_BANK 룩 등록 연결(서버 재시작 필요)

**12/1 — Vercel Hobby fair-use 일시정지 해제 확인 + 업로드 기록 누락분 백필**
- 10/31~11/30 Vercel 전체 배포 일시정지가 예정대로 풀린 것을 실측 확인(trend-radar 402→200, yeori-studio/yubi-director 200) → `.tunnel-paused` 플래그 삭제 + `YeoriMcpTunnel` 재가동
- IG_R10·R11·R12·IG_P05·P06 — 스튜디오 밖에서 직접 게시 후 인스타 동기화로 ops.json엔 반영됐지만 `publish-status.json`(퍼블리싱 탭이 참조)엔 전혀 안 남아있던 5건 발견 → 실제 게시일시·링크 기준으로 백필 완료
- task-observer observation-log가 11/19 이후 12일째 session-start 기록이 없음(11/4에도 15일 공백을 스스로 감지한 전례 있음, 같은 패턴 재발 가능성) — 별도 점검 필요

**남은 일(이 구간 기준)**: 트렌드레이더 틱톡/키워드탭 커밋, 캐러셀 P02~04 포맷 교정, 체인지 조합생성기 서버 재시작 후 실사용 검증, task-observer session-start 트리거 재점검, Wan-Move 대안 경로 판단.

### 2026-12-10 (수동 기록 — MCP "claude.ai yeori-studio" 미인증으로 update_status_md 호출 불가, 직접 파일 편집)
## IG_H02 몽타주 편집+BGM 완성 — 파이프라인 모니터링 사각지대 발견·보정, 업로드 전 압축 점검, 옵저버·노션 상태 점검

- IG_H02 "뉴욕 프리덤" 컷별 편집+BGM 자동화 완성: 컷6~9 구간분할·교차편집 몽타주(+컷2/3/4 플래시 재삽입), 컷3/9 숏 슬로우모션(2~3초로 제한), ElevenLabs Music v2(강렬버전) BGM 볼륨 자동화, 컷10 2초 시선고정~컷11 흑백 엔딩(필름그레인+대비 강화, BGM 완전무음 전환과 동기화). 표준 reelFinalize의 "cut.no순=화면순" 가정과 안 맞아 바깥에서 bespoke ffmpeg EDL로 직접 조립(07_output/IG_H02_final.mp4).
- 이 과정에서 pipelineHealth.js의 compose/checkup 노드가 bespoke 제작물을 전혀 인식 못 하던 사각지대 발견(state: null) → 05_video/cut_NN.mp4(교차편집 컷은 등장분 전부 concat) + reel-overrides _bgm.gainSegments + finalize.json 문구 보정으로 모니터링에 반영. 잔여 ~2.5초 길이 불일치(컷2/3/4 플래시 재사용분 미집계)는 사용자 승인 하에 보류.
- finalizeReel()이 체크업 "재생성"이나 G5 승인 시 이 몽타주 최종본을 표준 cut.no순 concat으로 조용히 덮어쓸 수 있는 실제 위험을 코드 추적으로 확인 → reel-overrides `_manualFinal.locked` 구조적 가드를 reelFinalize.js에 설치(force:true 없인 거부). 앞으로 bespoke 최종본을 쓰는 에피소드마다 재사용 가능한 안전장치로 기록.
- 업로드 전 용량 점검: 흑백 엔딩 그레인 필터가 h264 압축효율을 비정상적으로 떨어뜨려 44.9초/130MB/23Mbps → CRF23 재인코딩으로 54.5MB/9.7Mbps(그레인 구간 프레임 직접 비교로 화질 체감차 없음 확인), 정본 교체 완료.
- task-observer 점검: observation-log 3건 open(0022/0023/0025)·1건 actioned, last-review-date=never — 전체 리뷰가 한 번도 안 돌았음(이번엔 실행 안 하고 다음 세션 제안으로 미룸).
- Notion 점검: 마스터 허브 "현재 상태" 블록은 git-sync가 정상 자동 갱신 중. IG_H02가 G2 2/11·G3~G5 0/11로 보이는 건 정상 — IG_H는 "즉흥 훅" 코드로 설계부터 G-게이트·에피소드 파이프라인 DB 스캔 대상이 아님(IG_H01 설계 메모 기준, 대본·기획 없이 즉흥 제작 허용). STATUS.md 최신 절만 12/1 이후 9일 공백이어서 이번 절로 백필.

**남은 일**: yeori-studio MCP 커넥터 재인증(지금 세션엔 미인증 상태 — 재인증 전까진 update_status_md 직접 호출 불가, 직접 파일편집+git-sync 경로로 대체), task-observer 첫 전체 리뷰 실행 여부 결정.


---
### 2026-12-23 (MCP 자동 기록)
## "성준's 잡" 마케팅 부계정 — 기획~첫 에피소드(IG_M01) 제작까지 통합 기록 (메모리에 분산돼 있던 진행내용을 STATUS.md로 일원화)

**기획 배경 (12/2)**
- 새 부계정 포지션 확정: "AI 콘텐츠 자동화 노하우 × 마케팅" — 여리 스튜디오·코디젠 자산을 통째로 공개하지 않고 범용 조각(fragment) 단위로 재구성해 소개
- 대본 포맷(5단 고정): 훅(0~3s)→왜?-공감유도(3~6s)→핵심전개·전후비교(6~16s)→교훈·콜백(16~20s, 훅 단어 재사용)→CTA(20~23s)
- 소재 카테고리 A~E 확정(E=바이럴마케팅 사진 분석, 타 브랜드 자료는 재게시 금지·재해석 필수), 프로필명 "성준's 잡 | AI 자동화로 마케팅 콘텐츠 만드는 법"
- 제작 파이프라인 설계: 새 앱 대신 여리 스튜디오를 2번째 콘텐츠타입(IG_M)·브랜드(sj-marketing)로 확장 — `episodeCode.js`/`mediaPaths.js`(SERIES_BRAND)/`proxy.js` VALID_TYPES 등 라우팅 체계는 12/8에 먼저 구현됨(실사용은 이번이 최초)

**뮤즈-Claude 협업 파이프라인 확정 (12/21)**
- 타 계정 게스트로 열람한 "복붙 프롬프트 20개" 문서를 계기로, 인스타 특화 AI "뮤즈"와 역할분담 확정: ①원재료 생성(뮤즈) ②5단 구조변환(Claude) ③QC(Claude, 금칙어·원작 치환 확인) ④제작반영(Claude, IG_M 에피소드+TTS+Before/After) ⑤승인(성준님)
- 고정 핸드오프 포맷(소재명/핵심메시지/근거데이터) 확정 — API 자동화 없이 수동 복붙 중계(기존 "수동 기획=비자동화" 원칙 적용)

**첫 실제 에피소드 IG_M01 제작 (12/23)**
- 소재: 수집함 썸네일이 며칠 뒤 깨지는 버그(인스타 CDN 서명 URL 만료, 12/5 실측 13/14건 403) — 뮤즈 없이 직접 ①~④ 전 단계를 모의 실행해 기준 예시로 제작
- **AppContext.jsx의 makeEpisode()는 여전히 contentType 무관 cutCount:7/cutType:YEORI 고정(미구현 상태 변함없음)이지만, 서버 REST `POST /api/episodes`에 cuts 배열을 직접 담아 호출하면 cutCount/cutType이 정확히 반영됨을 확인 — UI "+" 버튼 대신 이 경로로 수동교정 없이 5컷/GRAPHIC 에피소드 생성 성공(우회 경로 실측 확인, 코드 자체는 미수정)**
- `downloads/sj-marketing/IG/IG_M/IG_M01/` 폴더 최초 생성(이 브랜드 폴더가 쓰인 첫 사례), 01_script/script_v3.txt 작성 후 studio_upload_script로 반영, 04_making/cut3_before_after.html(Before/After 비교 카드, 중립 일러스트 — 벤치마킹 계정 썸네일은 저작권상 미사용) 제작 완료
- 성준님이 별도 구축해둔 로컬 TTS 앱 "VoiceBox Studio"(단일화자/2인 팟캐스트, 서연·민준·지우 음성) 발견 — 기존 기록된 보이스클론 앱과 별개 도구, 이번 cut_01~05.mp3 생성에 사용 예정

**남은 일**: VoiceBox Studio로 cut_01~05.mp3 생성 후 `03_audio/`에 저장, CUT1/2/4/5 텍스트카드 비주얼 제작(메이킹 탭), IG_M01 G5 조립·실제 업로드까지 엔드투엔드 1건 검증(IG_M 콘텐츠로는 최초), AppContext.jsx의 IG_M 전용 makeEpisode 분기는 여전히 미구현 상태(우회 경로로 당장은 대체 가능).


---
### 2027-01-01 (MCP 자동 기록)
## 누락 구간 소급 기록: 12/2~12/9, 12/11~12/22, 12/24~1/1 (1/1 작성)

기간 중 update_status_md 를 호출하지 않아 빠진 내용을 메모리와 실제 폴더 기준으로 다시 정리함. 12/10(IG_H02)과 12/23(IG_M01)은 이미 위에 기록됨. 세부 날짜는 하루 정도 차이가 있을 수 있음.

**[여리 스튜디오] 12/2~12/9**
- 파이프라인 회로도: "회로도 세팅" 전용 페이지, 대사(dialogue) 포트 3곳, 포트 순서를 바꾼 뒤 배선이 안 붙던 버그 수정(12/2). 빠른조립/본조립 × 16:9/9:16 템플릿 4종을 만들고 에피소드별로 자동 적용(12/3~12/4). 이후 STS·PIP 조건부 경로 표시 1차 구현, STS 결과가 최종 조립에 안 들어가던 누락도 발견.
- CA_BANK: 룩북 제품화 1차 기획(12/3), BASE_CHAR_01~08 얼굴 일관성 해결, 1차 캐스트를 성별×인종 4종으로 확정(12/4).
- 스튜디오 이미지 생성: 저품질 옛 경로 제거, 캐릭터당 참조 2장으로 와이드샷 얼굴 흐트러짐 해결, 검토함 방식 진단 화면(12/4).
- 운영보드: 유튜브 댓글 읽기 연동(12/4), 성과 데이터 버그 4건 수정, 수집함 썸네일 만료 문제 해결(12/5).
- 일본 레트로 채널: 쇼와 70년대와 헤이세이 버블~Y2K 를 함께 다루는 구조 확정. JR_P·JR_R·IG_M 코드 등록, 스틸컷 시네마그래프 기능 구축(12/8).
- "지아는 다 알아" EP1~EP8 대본 초안(12/8), 사실 확인 완료(12/10).

**[여리 스튜디오] 12/11~12/24**
- IG_R15 얼죽아: 의상 확정(12/12), G1~G5 통과해 최종본 완성(12/16). 분할화면을 "지아가 말할 때 여리 정지" 연출로 바꿔 32초. 남은 버그: 일본어 한자 일부가 깨짐(글자 교체로 우회), 대본 파서의 character 값이 늘 서여리로 나옴.
- IG_R16 온돌·IG_R17 동지팥죽·IG_R18 크리스마스 케이크 대본 완성(12/13). IG_R16 CUT3 은 공간 구조가 맞지 않아 수정(12/21).
- 트렌드레이더: "채널 레이더" 탭 신설, 탭 11개를 4개 묶음으로 정리, 배포 완료(12/13).
- Flow 자동 입력(flowDriver.js): Flow 화면 개편 뒤 모델 확인이 비율 글자를 잘못 읽는 버그 발견, 당시 미수정(12/14).
- 수집함: 인스타 썸네일 누락 수정(12/14), 레퍼런스 등록 오류 3종 수정과 삭제 버튼 추가(12/21).
- 할 일 목록 8개 구두 정리, 에이전트 리더 탭에 Virtal 스튜디오 현황 1차 연결(12/19).
- 레퍼런스 보드에 연출 가이드·적용 현황 메모 패널 신설(12/23), "기본분석" 버튼 추가(12/30).
- JR_P01 최종 조립: 빈 자막 자리에 구분선이 화면에 찍히던 버그와 작은 BGM 음량 수정(12/23~12/24).

**[신세계·메가스트럭쳐 영상] 12/11~12/24**
- 디자인 자동화: Krita 를 화면 없이 구동하는 1단계 기술 검증(12/11).
- "접근 → 무대화" 2단 연출 구조 확정(12/13). 사막 거대탑 무대를 "재회"와 "정비" 두 편으로 나누고 재회편 클로즈업과 접근 샷 제작(12/21).
- 심해 관측소: Blender 구도 → Flow 실사화 첫 성공(12/22). 시작·종료 프레임 방식은 카메라 이동만 성공, 바닷속 광경 연출은 실패로 평가하심(12/24).

**[3D 애니메이션 제작 라인] 12/24~1/1 — 여리 스튜디오와 별개, C:\3d-anim-pipeline, STATUS 에는 처음 기록**
- 01 움직이는 대성당, 02 펼쳐지는 성당: 시험 제작. 실사 질감보다 연출의 감흥이 먼저라는 기준을 얻음(12/24~12/25).
- 03 궤도의 새벽: v3 를 기준본으로 확정(12/25).
- 05 「고리 너머의 지구」: 제작 라인의 자산으로 인정받고 10편 시리즈로 기획(12/25~12/26). 저장소와 관리 구조 정리(12/26).
- 확정된 것: 에미터 원디자인과 전개 방식(12/27), 전개 장면의 움직임과 연출, 40년 세계관(12/28), 점화·집속 장면, 1편 순서 "갈색 지구 → 과거 → 고리"(12/30), 워프 장막과 지지직 전환, 외곽 링만 실제 주기의 절반 속도로 회전(12/31).
- 외부 렌더: blender.farm 은 무료 크레딧만 사용(잔액 1.25), GarageFarm 체험 크레딧 시험 성공(12/31).
- 1/1: 회전을 넣은 고리 세 장면 최종 합성 65초 완성(소리 없음). 위치는 projects/05_other_earth/renders/보기_영상모음/8_고리 회전 최종 합성 (65초).mp4, 성준님 확인 대기.

**[크리타 작화 타임랩스] 12/30~1/1 — C:\krita-auto_claude**
- 단계 이미지 추출 → 연출 스크립트 v2 → AI 로 단계 이미지를 만드는 방식까지 확장. 추출형·혼합형·생성형을 모두 유형으로 쓰기로 결정(12/31).
- 실사 인물화 유형 추가, 04_portrait_necklace 185초 재제작, 성준님 확인 대기(1/1).

**[서여리] 12/31~1/1**
- 3D 모델의 목적 확정: 3D 모습 그대로 돌려 보고 동작시키는 것(12/31).
- IG_R16 온돌: 다섯 컷 이미지 선정, CUT5 는 이미지 줌인 엔딩(1/1).
- 서여리 채널의 Flow 워터마크는 일단 그대로 유지(1/1).

**[기록 체계] 1/1**
- 관찰 기록 누락분 5건(0027~0031) 보충. 시작 알림이 자기 기록을 최신으로 착각하던 오류 수정.
- 작업을 마칠 때 관찰 기록과 STATUS 를 확인해, 빠졌으면 마치기 전에 멈춰 세우는 장치 추가. 여리 스튜디오뿐 아니라 모든 프로젝트에 적용.

**남은 일**: 05 의 65초 합성본 확인과 씨앗선 등장 장면, 1편 조립과 소리. IG_R16 영상화, IG_R17·IG_R18 이미지. IG_M01 음성·카드 제작. 크리타 인물화 평가. task-observer 주간 점검(마지막 12/10).


---
### 2027-01-01 (MCP 자동 기록)
### 3D 라인 05 「고리 너머의 지구」: 10편 기획 1고 (평가 대기)

- 성준님 지시: 2편 제작 전에 10편 시나리오를 치밀하게 구상하고, 일정·투입 물량·파이프라인 가동 계획을 세워 적용하기로 함.
- 작성: `C:\3d-anim-pipeline\projects\05_other_earth\series\` 의 `series.md`(편별 장면표), `load.md`(물량, `series.py`가 장면표에서 자동 계산), `operation.md`(일정과 가동 계획), 읽는 페이지 `시리즈_기획.html`.
- 추정 물량: 전체 약 18분 25초, 이 PC 렌더 약 247시간(밤 27회), 플로우 영상 약 120회, 약 1,200크레딧(8초 10크레딧 기준, 쓰기 전 확인).
- 제안: 기존 2편(과거)과 3편(빈 배)의 순서를 바꿈. 1~3편 공개 뒤 반응을 보고 4편 이후를 결정.
- 16:9 검토: 장면과 합성 코드가 가로 화면도 만들 수 있게 됨(세로 기본값은 그대로). 비교용 정지 화면 3장은 이 PC에서 렌더 중.
- 결정 대기: 줄거리, 2·3편 순서, 화면 비율, 영상 생성 크레딧 한도.


---
### 2027-01-01 (MCP 자동 기록)
- 3D 라인 05: 세로와 가로(16:9) 비교 정지 화면 3장(전개, 점화, 워프 장막) 완성. `05_other_earth/renders/보기_영상모음/9_세로와 가로 비교.png`. 기존 세로 합성 결과는 바뀌지 않음(점화 1장 재합성 차이 0). 화면 비율은 성준님 결정 대기, 2편 첫 렌더 전까지.


---
### 2027-01-01 (MCP 자동 기록)
- 3D 라인 05 업로드 일정(성준님): 매주 월요일 예고편, 수요일 본편. **1편 예고 1/11(월), 본편 1/13(수).** 1/10까지 편별 시나리오·설정과 2편 일부 진행. 2편은 1편 다음 주 또는 그다음 주부터 같은 주기. Claude 제안은 2편 1/25·1/27 시작(10편 본편 3/24). `series/operation.md`, `load.md` 에 반영.


---
### 2027-01-01 (MCP 자동 기록)
- 3D 라인 05 가로 구도 수정: **성준님 규칙 "가로에서도 링은 눕히지 않고 수레바퀴처럼 세로비행을 유지"** 를 설정(`elements.md`)에 기록. 앞서의 눕힌 비교 3장은 탈락, 링을 세운 정식 화질 3장을 새로 제작(`renders/보기_영상모음/9_세로와 가로 비교 (링을 세움).png`, 낱장 9-1~9-3). 비율 결정 대기.


---
### 2027-01-01 (MCP 자동 기록)
- 3D 라인 05 **화면 비율 확정(성준님): 1편은 세로, 2편부터 본편은 16:9 가로, 예고편은 세로 쇼츠.**
- C 드라이브 관리: 남은 용량 51GB(전체 476GB). 점검 도구 `C:\3d-anim-pipeline\tools\disk.py` 추가(보기만 함). 외부 렌더 결과의 똑같은 사본 약 6GB를 정리 후보로 확인, 삭제는 성준님 승인 대기.


---
### 2027-01-01 (MCP 자동 기록)
- 정정(C 드라이브): 위의 "똑같은 사본 약 6GB"는 한 파일을 두 이름으로 공유하는 것이라 지워도 용량이 늘지 않음. 점검 도구를 공유 파일은 한 번만 세도록 수정. 실제 정리 후보는 회전 전 고리 렌더 자료와 중간 그림 약 15GB(완성 영상은 남김), 8번 영상 확인과 삭제 승인 대기.


---
### 2027-01-01 (MCP 자동 기록)
- 3D 라인 05: **고리 회전 최종 합성(8번 영상, 65초) 성준님 확정.** 승인받은 회전 전 렌더 자료와 중간 그림 약 15GB 삭제(완성 영상과 새 자료는 유지). `C:\!Ahn`은 성준님이 직접 정리하고 구글 드라이브로 옮겨 두신 상태.


---
### 2027-01-01 (MCP 자동 기록)
- 3D 라인 05 참고 분석: "3D 리그로 AI 배우를 연기시키는 방식"(X 아티클, Tancredi)과 성준님이 받은 영상 3편을 분석. 요약 `05_other_earth/reference/리그로_연기시키기_분석.md`. 2편 이후 인물 컷에 쓰는 3초 시험을 제안, 승인 대기(크레딧 사용 없음).


---
### 2027-01-01 (MCP 자동 기록)
## 서여리 3D 머리 시험 (2027-01-01, C:\3d-anim-pipeline\projects\06_yeori_head)
- 성준님 승인("시험해보자!")으로 진행. ICT-FaceKit(MIT) 얼굴 모델을 서여리 정면, 측면, 후면 사진에 맞추고 피부를 입힘. Blender 로컬, 크레딧 0.
- 시험 정지컷으로 확인: 고개 좌우 38도, 눈 감기, 웃음, 놀람에서 겉모습이 유지됨. 회색 모델과 같은 동작.
- 부족한 점: 옆모습의 닮은 정도, CG 느낌, 귀 둘레, 턱 아래 경계, 감은 눈의 눈꼬리. 몸과 옷 없음.
- 진행 중: 8초(192장) 영상 렌더. 끝나면 비교 영상 3개로 묶어 확인 예정. 아직 완성 아님.
- 대기: 플로우 실사 시험은 영상을 보신 뒤 성준님이 결정(크레딧 사용).


---
### 2027-01-01 (MCP 자동 기록)
## 서여리 3D 머리 시험: 8초 영상 완성 (2027-01-01)
- 06_yeori_head\결과 에 비교 그림 1장, 8초 영상 3개(회색+서여리 비교, 서여리만, 회색만). 192장 모두 렌더됐고 빠진 장이나 갑자기 튀는 장면 없음.
- 성준님 확인 대기. 플로우 실사 시험은 확인 뒤 결정.


---
### 2027-01-01 (MCP 자동 기록)
## 서여리 3D 머리: 턱 왜곡 수정 (2027-01-01)
- 성준님 지적(c3.png 턱 왜곡). 원인은 설정 잘못 2가지: 고개를 돌릴 때 턱 끝이 73%만 따라 돎, 턱 밑이 옆 사진보다 처짐. jaw.py 로 수정, 턱선 100% 따라 돎. 정지컷으로 확인.
- 고친 턱으로 8초 영상 다시 렌더 중. 이전 영상은 결과\이전_턱수정전 에 보관.


---
### 2027-01-01 (IG_R16 최종본)
## IG_R16 "온돌 바닥이 제일 좋아" 최종 조립 완료, 게시 전 확인 대기
- 컷1·2는 360p 초안 클립 사용, 컷3·4는 Omni 1.2 720p 본 생성, 컷5는 이미지+나레이션. 26.7초, G1~G5 완료. 오늘 Flow 76크레딧 사용(사용량 장부 기록함).
- 리더 한도: 이 에피소드(1012)만 하루 120·클립당 24. 다른 편은 50·15 그대로.
- 고친 것: 게시 글이 [캡션]·[해시태그] 대본에서 비던 문제, 카드의 일본어 글꼴, 영어·일본어 자막의 문장별 타이밍, 워크벤치 TTS 오탐(영상 내장 나레이션), 무료 음성 403(msedge-tts 2.1.1).
- 남은 것: 성준님 확인 → 게시. 대본의 고정 댓글은 다음 편 날짜가 12/21로 적혀 있어 수정 필요. 자가점검 H1·M2·M4 실패는 미해결.


---
### 2027-01-01 (MCP 자동 기록)
## 서여리 3D 머리: 턱 고친 8초 영상 완성 (2027-01-01)
- 06_yeori_head\결과 의 영상 3개와 비교 그림을 새 것으로 교체. 192장 이상 없음. 남은 거친 부분: 귀 윗부분, 감은 눈의 눈꼬리, 전체적인 CG 느낌.
- 성준님 확인 대기. 플로우 실사 시험은 확인 뒤 결정.


---
### 2027-01-01 (MCP 자동 기록)
## 서여리 플로우 실사 시험 준비 완료 (2027-01-01)
- 06_yeori_head\결과\플로우_시험: 3초 회색 머리 영상(1280x720, 고개 돌림, 깜빡임, 웃음), 서여리 정면과 옆 사진, 순서와 프롬프트.
- 생성은 성준님이 직접. 약 9크레딧(12/25 화면 기준, 누르기 전 확인). 결과가 오면 움직임 일치도를 잴 예정.
