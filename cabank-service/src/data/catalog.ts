// CA_BANK 쇼케이스 1차 카탈로그 데이터.
// 가격·라이선스 수량·크레딧 등은 아직 미정이라 넣지 않음 — 그 필드들이 정해지면
// CharacterStyle/Character 타입에 그냥 추가하면 되도록 구조만 열어둔다.

export type CharacterStyle = {
  code: string
  label: string
  image: string // public/catalog/.. 기준 경로
}

export type Character = {
  code: string
  label: string
  gender: 'female' | 'male'
  region: 'east_asian' | 'western'
  summary: string
  cover: string // 갤러리 카드용 대표 이미지
  styles: CharacterStyle[]
  demo?: DemoScene[] // 실시간 조합생성 데모 — 검증된 실제 생성 결과만 등록
}

export type DemoScene = {
  code: string
  label: string
  image: string
}

export const CATALOG: Character[] = [
  {
    code: 'east_asian_female',
    label: '동양 여성',
    gender: 'female',
    region: 'east_asian',
    summary: '8가지 스타일 아카타입으로 검증된 기본 캐릭터 — 얼굴·체형이 모든 스타일에서 동일하게 유지됩니다.',
    cover: '/catalog/east_asian_female/BASE_CHAR_01_urban_chic.jpg',
    styles: [
      { code: 'BASE_CHAR_01', label: '어반 시크', image: '/catalog/east_asian_female/BASE_CHAR_01_urban_chic.jpg' },
      { code: 'BASE_CHAR_02', label: '내추럴 캐주얼', image: '/catalog/east_asian_female/BASE_CHAR_02_natural_casual.jpg' },
      { code: 'BASE_CHAR_03', label: '미니멀 오피스', image: '/catalog/east_asian_female/BASE_CHAR_03_minimal_office.jpg' },
      { code: 'BASE_CHAR_04', label: '러블리 페미닌', image: '/catalog/east_asian_female/BASE_CHAR_04_lovely_feminine.jpg' },
      { code: 'BASE_CHAR_05', label: '스트릿 캐주얼', image: '/catalog/east_asian_female/BASE_CHAR_05_street_casual.jpg' },
      { code: 'BASE_CHAR_06', label: '럭셔리 글램', image: '/catalog/east_asian_female/BASE_CHAR_06_luxury_glam.jpg' },
      { code: 'BASE_CHAR_07', label: '스포티 액티브', image: '/catalog/east_asian_female/BASE_CHAR_07_sporty_active.jpg' },
      { code: 'BASE_CHAR_08', label: '빈티지 레트로', image: '/catalog/east_asian_female/BASE_CHAR_08_vintage_retro.jpg' },
    ],
    demo: [
      { code: 'cafe', label: '카페', image: '/catalog/east_asian_female/demo/scene_cafe.png' },
      { code: 'street', label: '거리', image: '/catalog/east_asian_female/demo/scene_street.png' },
      { code: 'office', label: '오피스', image: '/catalog/east_asian_female/demo/scene_office.png' },
    ],
  },
  {
    code: 'east_asian_male',
    label: '동양 남성',
    gender: 'male',
    region: 'east_asian',
    summary: '기본 정체성 검증 완료 — 스타일 아카타입은 다음 단계에서 추가될 예정입니다.',
    cover: '/catalog/east_asian_male/anchor.jpg',
    styles: [
      { code: 'EAST_ASIAN_MALE', label: '기본', image: '/catalog/east_asian_male/anchor.jpg' },
    ],
  },
  {
    code: 'western_male',
    label: '서양 남성',
    gender: 'male',
    region: 'western',
    summary: '기본 정체성 검증 완료 — 스타일 아카타입은 다음 단계에서 추가될 예정입니다.',
    cover: '/catalog/western_male/anchor.jpg',
    styles: [
      { code: 'WESTERN_MALE', label: '기본', image: '/catalog/western_male/anchor.jpg' },
    ],
  },
  {
    code: 'western_female',
    label: '서양 여성',
    gender: 'female',
    region: 'western',
    summary: '기본 정체성 검증 완료 — 스타일 아카타입은 다음 단계에서 추가될 예정입니다.',
    cover: '/catalog/western_female/anchor.jpg',
    styles: [
      { code: 'WESTERN_FEMALE', label: '기본', image: '/catalog/western_female/anchor.jpg' },
    ],
  },
]

export function getCharacter(code: string): Character | undefined {
  return CATALOG.find((c) => c.code === code)
}
