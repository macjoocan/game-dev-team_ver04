---
name: sprite-pipeline
description: >
  2D 스프라이트를 프레임 간 일관성이 유지되게 만든다. seed 프레임 승인 → 시트/스트립 생성 →
  캔버스 크기·피벗·baseline 통일 → 알파 정리 → 아틀라스/엔진 반영.
  "스프라이트 만들어줘", "캐릭터 시트", "애니메이션 스트립", "아틀라스", "피벗 맞춰줘",
  "프레임 정규화" 같은 요청에 사용. 소유: artist + developer.
  주의: 개별 프레임을 따로 뽑지 않는다 — 프레임마다 캐릭터 정체성이 흔들린다.
---

# 스프라이트 파이프라인

선택적 sprite-gen 걷기 QA와 2dimg2motion 키 포즈 절차는 [4종 아트 도구 가이드](../../scripts/art-tools-guide.md)를 참조한다. 자동 출력은 사람의 모션 승인을 대신하지 않는다.

깔끔하게 움직이고 프레임 간 일관성이 유지돼야 하는 2D 게임 스프라이트에 쓴다.

## 핵심 규칙
**seed 프레임 하나를 먼저 승인한다.** 그 seed에서 스트립/시트를 만들어야 정체성·팔레트·의상·
실루엣·방향이 흔들리지 않는다. 프레임을 하나씩 따로 뽑으면 프레임마다 다른 캐릭터가 나온다.

## 필요한 스펙
- 게임플레이 표시 크기와 카메라 거리.
- 프레임 크기와 프레임 수.
- 방향과 액션 목록.
- 피벗/앵커 — 캐릭터는 보통 bottom-center.
- 배경: 엔진이 다른 키를 요구하지 않으면 투명.
- 명명: `<entity>_<action>_<direction>_<frame>.png`.

## 절차
1. 승인된 seed 포즈를 만들거나 고른다.
2. 액션 전체를 **스트립/시트로** 생성한다 — 서로 무관한 단일 프레임을 모으지 않는다.
3. 모든 프레임을 같은 캔버스 크기로 정규화한다.
4. 발/baseline과 피벗을 프레임 간 정렬한다.
5. 알파 경계를 정리하고 떠 있는 픽셀을 지운다.
6. 프리뷰 콘택트 시트나 GIF를 낸다.
7. manifest ID로 임포트하고 **게임플레이 크기에서** 엔진 안에서 확인한다.

## 도구 — 3~6단계는 손으로 하지 않는다

절차 3~6은 기계가 하는 일이다. 실체는 `char-art-system/scripts/`에 있다(생성 축과 같은 스킬에
모여 있어서, 이 스킬만 열면 안 보인다 — `Skill` 툴로 `char-art-system`을 함께 열어라):

```bash
# 시트/스트립을 프레임으로 쪼갠다 (2단계 산출물 -> 개별 프레임)
node skills/char-art-system/scripts/sheet-split.mjs <시트.png> --out frames

# 캔버스 크기·피벗·baseline 통일 (3~4단계)
node skills/char-art-system/scripts/sprite-normalize.mjs frames --out normalized

# 배경 제거·알파 정리 (5단계)
node skills/char-art-system/scripts/cutout.mjs <이미지폴더> --out cut

# 아틀라스로 묶는다 (7단계 입력)
node skills/char-art-system/scripts/atlas-pack.mjs normalized --out atlas.png --max 2048 --pad 2 --trim

# 프리뷰 격자 (6단계)
node skills/art-direction/scripts/contact-sheet.mjs normalized --out sheet.png
```

정규화를 눈으로 맞추면 애니메이션에서 캐릭터가 떨린다. **`sprite-normalize`를 건너뛰지 마라.**

## 스프라이트 QA — 기계가 판정한다

```bash
node skills/sprite-pipeline/scripts/sprite-qa.mjs <프레임폴더> [--atlas atlas.json] [--aerial]
node skills/sprite-pipeline/scripts/sprite-qa.mjs <시트.png> --frames 8
```

위 도구들은 **만드는** 도구다. 이건 **판정하는** 도구다 — `sprite-normalize`는 규격을 통일하고
`atlas-pack`은 점유율을 출력하지만, 둘 다 "이게 괜찮은가"를 말하지 않는다.

| 판정 | 무엇 | 등급 |
|---|---|---|
| **공통 입력** | 빈 피사체·배경 부족·크기 혼합·프레임 부족·읽기 실패 | 측정 불가(exit 3) |
| 잘림 의심 | 바깥쪽 행·열의 연속 접촉. 일부 프레임과 모든 프레임의 접촉을 구분 | 경고만 |
| **정체성 드리프트** | 프레임 간 색 분포(Lab 히스토그램) 유사도. **이 스킬의 1번 위험** | 미달 |
| 떨림 | 무게중심 **2차 차분** — 격렬함(최소변 대비) 또는 이상치 배수 | 경고 |
| baseline 정렬 | 발 위치 산포. 공중 동작은 `--aerial` | 경고 |
| 알파 품질 | 고아 섬 · 구멍 · 프린지 | 경고 |
| 축소 판독성 | 50% 축소 실루엣 대비 | 경고 |
| 아틀라스 점유율 | `--atlas`를 주면 낭비되는 텍스처 메모리 | 미달 |

**떨림 판정이 왜 2차 차분인가**: 1차 차분(속도)이 크다고 떨림이 아니다 — 걷기·돌진은 원래
움직인다. **프레임마다 가속이 튀는 게 떨림**이다. 그리고 절대 px로 재면 안 된다:
진폭 3px 걷기 사이클도 2차 차분이 1.9px 나온다(정상). 그래서 **스프라이트 최소변 대비 비율**과
**중위값 대비 이상치 배수**를 같이 본다 — 앞은 전체가 격렬한 경우, 뒤는 한 프레임만 튀는 경우.

- **경고는 게이트를 막지 않는다.** 동작 종류에 따라 정상이다 — 점프는 baseline이 움직이고,
  잔상 이펙트는 반투명 비율이 원래 높고, 던진 무기는 떨어진 덩어리가 의도적이다.
- **공격/피격/대기 프레임의 타이밍은 여기서 판정하지 않는다** → `polish`의 `feel-audit` 소관.
- 색은 같고 **형태만** 바뀌는 드리프트는 못 잡는다(색 분포로만 재기 때문에). 그건 사람이 본다.

## 잘림 경고와 모션 관찰

Aseprite 원본은 [편집·내보내기 절차](references/aseprite-export.md)를 따른다. 원본에서 PNG와 메타데이터를 함께 내보내고, `sprite-qa`에서 태그별로 검사할 수 있다.

```bash
node skills/sprite-pipeline/scripts/sprite-qa.mjs frames --out sprite-out
node skills/sprite-pipeline/scripts/sprite-qa.mjs frames --tight-crop bottom --out sprite-out
node skills/sprite-pipeline/scripts/motion-qa.mjs frames --gait walk --out motion-out
node skills/sprite-pipeline/scripts/motion-qa.mjs sheet.png --frames 24 --gait run --out motion-out
```

두 명령은 `lib-sprite-sequence.mjs`의 입력 검사를 공유한다.
피사체는 알파 **128 이상**, 배경은 알파 **20 미만**이다.
그 사이 값은 피사체·배경 어느 쪽에도 세지 않는다.
각 프레임에 피사체와 배경 **2% 이상**이 있어야 한다.
하나라도 조건을 어기면 전체 측정을 멈춘다. 문제 프레임을 빼고 통과시키지 않는다.
`sprite-qa`는 최소 2장, `motion-qa`는 최소 4장이 필요하다.
PNG 이름은 숫자 순서로 정렬한다. 시트는 폭이 프레임 수로 나누어떨어져야 한다.

잘림 검사는 네 방향을 따로 기록한다. 캔버스 바깥쪽 행·열에서 피사체가
**2px 이상 연속**이면 접촉으로 센다. 접촉한 파일명과 프레임별 여백도 JSON에 남긴다.
일부 프레임만 닿으면 잘림 의심이다. 모든 프레임이 닿으면 잘림과 여백 제거를 구별할 수 없다.
둘 다 **경고**이며 종료 코드를 바꾸지 않는다.
`--tight-crop top,bottom,left,right`에서 사람이 지정한 방향은 모든 프레임이 닿을 때만 면제한다.
일부 프레임 접촉에는 적용하지 않는다. 접촉이 없어도 내부 손상이나 이미 잘린 원본은 잡지 못한다.

`motion-qa`의 `--gait`는 `walk`, `slow-walk`, `run`, `other` 중 직접 지정한다.
동작을 자동 추정하지 않는다. `liftRange`는 **하단 윤곽 변화량**이며 발 들기나 품질 점수가 아니다.
프레임마다 피사체 너비를 64구간으로 나눠 바닥 윤곽을 높이로 정규화한다.
절반 이상의 프레임에 값이 있는 구간별 최대·최소 차이를 평균한다.
망토·치마·무기도 이 수치를 키울 수 있다.
인접 윤곽 변화와 피사체 상단 위치 범위도 관찰용으로 남긴다.
마지막과 첫 프레임의 연결, 재생 시간, 발 접지는 측정하지 않는다.

`motion-qa`의 exit 0은 **관찰 완료**, exit 3은 **측정 불가**다.
합격선·자동 반려·자동 등급 승격·학습용 라벨 수집은 구현하지 않았다.
`sprite-qa`의 기존 색·형태·아틀라스 실패는 계속 exit 1이다.
다만 빈 피사체와 크기 혼합은 이제 계산 전 입력 오류(exit 3)로 분리한다.
색 분포도 알파 128 이상을 사용한다. 반투명 프레임의 과거 수치와 비교할 때 이 변경을 고려한다.
입력 해시와 측정 설정은 결과 JSON의 `input`에 남긴다.

## 흔한 실수
OpenPose와 고정 캐릭터 레퍼런스로 포즈를 개별 생성하는 시안은 [선택적 2D 포즈 파일럿](../char-art-system/references/pose-reference-pilot.md)을 따른다. 공통 캔버스·baseline과 실제 크기 검수까지 해도 2프레임만으로 동작 연속성·타이밍을 판정하지 않는다.

| 실수 | 교정 |
|---|---|
| 프레임마다 정체성이 흔들림 | seed 프레임 + 스트립 통째 생성 |
| 애니메이션 중 캐릭터가 떨림 | 캔버스·baseline 정규화 (`sprite-normalize`) |
| 프리뷰는 좋은데 게임에선 나쁨 | 실제 카메라 줌에서 확인 |
| 아틀라스 임포트에서 의미가 사라짐 | manifest ID와 프레임 배치 메모를 유지 |
| 정규화를 손으로 함 | 도구를 쓴다. 눈으로는 1픽셀 밀림을 못 잡는다 |

## 이 레포에서의 위치
- **소유**: artist(방향) + developer(엔진 반영).
- `art-direction` 승인 → seed 프레임 승인 → 시트 생성 순서를 건너뛰지 않는다.
- 산출물은 `asset-pipeline`의 manifest에 ID로 등록한다.
- 애니메이션 **타이밍·타격감**은 이 스킬이 아니라 `polish` 소관이다. 여기선 프레임 정합만 본다.

### 주의 — 색 분포만으로는 **형태 붕괴**를 못 잡는다 (실측 2026-09-08)

`sprite-qa` 의 정체성 드리프트는 프레임 간 **색 히스토그램** 거리다. 영상 모델(WAN)로 뽑은 시퀀스에서
캐릭터가 파편으로 흩어져 알아볼 수 없게 됐는데도 **충족**이 나왔다 — 색 구성이 그대로였기 때문이다.
색은 같고 실루엣만 무너지는 경우가 여기 해당한다. **생성 시퀀스는 판정 통과 후에도 사람이 한 번 본다.**

## 애니메이션 타이밍은 fps 하나로 안 된다

`atlas-pack` 의 manifest 에 **프레임별 `durationMs`** 를 넣는다.

```bash
node .../atlas-pack.mjs <폴더> --out atlas.png --fps 8                       # 균등
node .../atlas-pack.mjs <폴더> --out atlas.png --durations 200,80,80,200,...  # 비균등
```

`fps` 만 쓰면 **균일 타이밍밖에 못 적는다.** 공격은 anticipation 을 길게 끌고 타격 프레임을
짧게 치는 식으로 프레임마다 길이가 다르다 — 그게 타격감이다.
**둘이 충돌하면 `durationMs` 가 이긴다**(더 구체적인 쪽이 의도에 가깝다). 임포터도 같은 규칙을 따른다.
개수가 프레임 수와 다르면 exit 2 로 거부한다 — 조용히 맞춰주면 어느 프레임이 밀렸는지 모른다.

## 전신 모션 제작과 게임 연결

[모션 스프라이트 워크플로](../char-art-system/references/motion-sprite-workflow.md)를 따른다. 승인된 모션을 Blender 전신 리그에서 먼저 확인하고, 검·모자·깃털을 가이드와 카메라 범위에 포함한다. 출력은 장비·발 접지·평가된 측면 방향을 프레임별로 검수한다.

캐릭터 프레임에는 먼지를 굽지 않는다. FX는 별도 월드 좌표·수명·끄기 옵션으로 연결한다. 이동 공격은 월드 root 이동과 시각 이동을 분리하고 회복 후 최종 위치를 유지한다. 색 보정은 원본을 보존하며 알파·크기·포즈 불변을 검사한다. 루프 재배열은 프레임 매핑·FPS를 기록하고 idle 전환과 seam을 실제 게임 크기에서 본다. 일반 sprite-qa 통과는 모션·장비의 사람 승인을 대신하지 않는다.
