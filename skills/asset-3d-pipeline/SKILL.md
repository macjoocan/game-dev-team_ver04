---
name: asset-3d-pipeline
description: >
  3D 에셋을 엔진에 깨끗하게 안착시킨다. 스케일·피벗·머티리얼 명명·콜리전 프록시·LOD·
  glTF/GLB/FBX 익스포트를 다룬다. Blender MCP가 붙어 있으면 그것으로 작업한다.
  "3D 모델 만들어줘", "Blender로 작업", "GLB 내보내줘", "LOD", "콜리전 프록시", "텍스처 예산"
  같은 요청에 사용. 소유: artist + developer.
---

# 3D 에셋 파이프라인

메시와 UV를 비교하거나 동작의 정면·측면·후면을 확인할 때는 [Baku 검수 절차](references/baku-review.md)를 따른다.
다른 사람형 GLB와 FBX는 [캐릭터 보정 도구](references/character-workbench.md)에서 원본 의상과 뼈를 유지하며 검사한다.
은발 전령 v2의 의상과 배달 가방은 [제작 절차](references/night-post.md)와 [Blender 애드온](scripts/night_post.py)으로 만든다.
체형과 가중치를 함께 보정하고 Godot에서 확인할 때는 [전령 통합 패널](references/night-post.md#통합-패널로-만들기)을 쓴다.

엔진에 깨끗하게 안착해야 하는 3D 게임 에셋에 쓴다.

## 필요한 스펙
- 엔진과 단위 스케일.
- 카메라 거리와 타깃 플랫폼.
- 폴리/삼각형 예산과 텍스처 크기.
- 피벗/원점과 forward/up 축.
- 콜리전 요구사항과 LOD 개수.
- 익스포트 포맷: 프로젝트가 FBX를 요구하지 않으면 **GLB/glTF**를 기본으로.

## Blender MCP 사용
Blender MCP가 붙어 있으면 모델링·머티리얼 세팅·리깅/애니메이션 확인·익스포트·검증 스크린샷을
그것으로 한다. 안 붙어 있으면 **정확한 Blender 조작과 임포트 설정을 담은 핸드오프 문서**를 낸다.
"할 수 없다"로 끝내지 않는다.

## Sculta 정적 소품

건물과 소품을 코드로 만들 때는 [Sculta 설치·제작·검사](references/sculta.md)를 따른다.
같은 모델을 Blender에서 다시 열어 검사한다. 8방향 도트는 96px에서 두 방식을 비교한다.
창틀처럼 반복되는 부품은 [겹침 사례](references/lessons/2026-12-14-sculta.md)도 확인한다.

## 익스포트 체크리스트
- 원점/피벗이 **게임플레이 기준**으로 잡혀 있다.
- 스케일이 엔진 단위와 맞는다.
- 머티리얼 이름이 예측 가능하다.
- 텍스처가 패킹돼 있거나 경로가 문서화돼 있다.
- 콜리전 프록시가 포함되거나 명시돼 있다.
- LOD 명명이 일관되다.
- 애니메이션 클립 이름이 붙고 트림돼 있다.
- 엔진 안 스크린샷으로 스케일·라이팅을 확인했다.

GLB/glTF를 내보낸 후 [Khronos validator](https://github.com/KhronosGroup/glTF-Validator)로 파일과 참조 리소스를 검사한다.
프로젝트에서 아래 명령을 실행한다. 버전과 원본 해시를 담은 JSON이 stdout에 남는다.

```sh
npm install --no-save --no-package-lock gltf-validator@2.0.0-dev.3.10
node skills/asset-3d-pipeline/scripts/gltf-check.mjs model.glb > gltf-report.json
```

`art-gate.json`의 선택 항목 `"gltf": "model.glb"`로 공동 게이트에 연결할 수 있다.
종료 코드 0은 Khronos 오류 0건, 1은 파일 검증 오류, 3은 입력이나 도구를 읽지 못한 경우다.
경고는 보고서에 남긴다. 엔진 임포트·스케일·피벗·리그 검사는 위 절차로 확인한다.

메시를 정리하거나 텍스처를 굽는 작업은 [공용 Blender UV·베이킹 레퍼런스](references/blender-uv-baking.md)를 참고한다.

## 방법이 여러 개면 후보로 비교한다
- 리타깃·리깅·가중치·줄이기 비율·굽기·임포트 설정처럼 결과를 수치·렌더로 비교할 수 있으면, 하나를 바로 고르지 않는다.
- 후보 2~3개를 같은 입력·카메라·프레임으로 돌리고 같은 지표 표로 비교한다(`scripts/blender-dump-frames.py` → `scripts/probe-metrics.py`).
- 리그·동작 결과는 `scripts/blender-rig-check.py`로 잰다. 판정 기준(접지 0.5cm, 이족은 발 속도, 디딘 구간 양 끝 1프레임 제외, 부위 영역은 기본 자세 위치)이 고정돼 있다. 새 모델도 바로 같은 표로 비교한다(`probe-metrics.py --rig-check`). 과제마다 검사 스크립트를 새로 만들지 않는다.
- 시작 전에 `references/lessons/`를 훑고, 끝나면 채택 이유와 교훈을 같은 형식으로 남긴다. 검사 통과는 외형 승인이 아니다.
- 절차·지표 표준표·입력 형식: [references/propose-probe-compose.md](references/propose-probe-compose.md)

## 모션 중 메시가 늘어날 때

[피부 변형 비교와 경량화](references/lessons/2026-12-15-skin-review.md)에서 원본과 보정본을 같은 시점에 본다. 손 자세와 경량화 후보는 따로 검수한다.

- [변형 비교](scripts/skin-review.mjs)는 [모서리와 이음새 계산](scripts/skin-strain.mjs)을 이용해 보정 후보와 열 지도를 만든다.
- [캐릭터 경량화](scripts/protected-lod.mjs)는 이음새와 관절 부근의 정점을 보호한다.
- 사람형 GLB의 자세와 장착을 함께 보정할 때는 [자동 검수 절차](references/rig-pipeline.md)를 따른다. [실행 도구](scripts/rig-pipeline.mjs)가 [뼈와 관절](scripts/rig-solver.mjs), [손과 소품](scripts/rig-contact.mjs)을 검사한다. [비교 화면](scripts/rig-review.html)에서 세 후보를 확인한다.
- [동작 원형](scripts/rig-fidelity.mjs), [팔과 발 IK](scripts/rig-ik.mjs), [손가락](scripts/rig-grip.mjs), [리깅과 메시 변형](scripts/rig-calibrate.mjs)을 함께 비교한다. [은발 검수 설정](references/rig-focus.json)으로 네 시점을 확인한다.
- [전환 예제](references/rig-transition.json)를 [동작 연결 도구](scripts/rig-transition.mjs)에 전달한다. Godot에서는 [엔진 검사](scripts/rig-godot.mjs)와 [재생 코드](scripts/rig-godot.gd)로 반입 전후를 확인한다. [모델 제작과 도구 선택](references/godot-modeling.md)도 참고한다.
- [손 표면 접촉 검사](scripts/hand-contact.mjs)는 은발 전령과 구형 소품의 간격을 잰다. [비교 화면](scripts/hand-contact.html)에서 손가락별 거리와 손목 변형을 확인한다.
- [오른손 자세 시험](scripts/hand-fit.mjs)은 엄지를 유지하고 네 손가락의 굽힘을 조절한다. 은발 전령 리그에서 쓴다.
- [동작 보정](scripts/motion-filter.mjs)은 지정한 프레임의 자세를 보존하며 회전 변화를 줄인다.

## 전투 모션과 손목 보정

게임에서 쓰는 체형·무기·연타 순서를 먼저 고정한다. 손목이 접히는 프레임에서 두 뼈의 가중치만 바꾼 후보를 원본과 비교한다. 무기가 몸을 통과하면 장착 위치와 공격 궤적도 따로 확인한다. [보정 도구와 인게임 비교 방법](references/combat-motion-review.md)

베기가 닿은 뒤 손이 멈췄다가 튀면 손목 가중치와 모션을 각각 비교한다. 같은 입력으로 검 접촉, 피격 자세, 첫 이펙트가 나온 프레임을 기록한다. [은발 전령의 첫 베기 검수 화면 만들기](references/afterlight-hit-review/README.md)

다른 캐릭터에는 원본의 아래팔·손 뼈를 지정한다. 검이 닿는 시점은 해당 게임의 충돌 함수로 구한다. [손목 선분 계측](scripts/wrist-strain.mjs) · [첫 접촉 계측](scripts/blade-contact-review.mjs)

- 몸과 옷이 같은 기본 자세에 있으면 [가중치 전사 도구](scripts/transfer-skin-weights.py)로 최근접 표면과 신뢰도 기반 보정을 비교한다. 별도 Blender 파일에 저장한다.
- [Toyxyz 베이크 도구](scripts/bake-toyxyz.py)는 같은 기준 자세와 뼈 매핑으로 회전 복사와 보정 후보를 만든다. 원본에서 디딘 구간을 한 번 정하고 두 후보의 같은 발끝을 잰다. 검사기 `--contact-reference`는 원본 검사 JSON을 받는다. `--embedded-world`는 클립에 월드 이동이 들어 있을 때 쓴다. 게임이 캐릭터를 이동시키면 `--stage-motion`으로 프레임별 이동·회전을 전달한다.
- [동작 전환 도구](scripts/bake-motion-transition.py)는 재생 순서를 정한 JSON을 받아 기본 전환과 관성 보정 클립을 GLB에 추가한다. 도트 모션은 게임 표시 속도에서 `STEP`으로 비교한다. 베기 진입과 대기 복귀는 각각 판정한다. [은발 전령 실측과 후보 선택](references/lessons/2026-12-04-afterlight-courier.md)
- [장비 표 연결](scripts/equipment-catalog.mjs)은 캐릭터에 맞는 장비 ID를 고른다. [예제 표](references/afterlight-weapon-grip/courier-equipment.json)에서 손별 모델과 자세를 지정한다.
- [무기 교체 모듈](scripts/weapon-attachment.mjs)은 무기의 손잡이 기준점을 캐릭터의 장착 뼈에 맞춘다. 검과 방패를 함께 바꿀 수 있다. 손잡이 굵기가 바뀌면 그 규격의 손가락 자세를 고른다. [은발 전령의 검 두 자루와 방패로 확인하기](references/afterlight-weapon-grip/README.md)
- 장착 무기가 깜빡이면 칼날·손잡이·가드를 함께 검사한다. Blender 검사는 같은 평면에 겹친 삼각형과 UV 누락을 보고한다. 수정 후에는 같은 입력을 재생해 손과 칼끝의 궤적도 비교한다. [장비 메시 검사](scripts/blender-prop-qa.py) · [선택 도구 설치와 실행](../../scripts/art-tools-guide.md#장착-무기의-면-겹침-검사)
- 달리기·연타·무기 교체는 같은 입력으로 두 번 재생한다. 처음 갈리는 프레임에서 전신과 손을 함께 본다. [은발 전령 3D 전투 리플레이](references/afterlight-weapon-grip/combat-replay.md)

## 3D 모델로 도트 스프라이트 만들기

정사영 카메라와 조명을 고정하고, 모델을 돌려 방향별 프레임을 렌더한다. 팔레트와 부위 경계를 정리한 뒤 게임 크기에서 실루엣을 비교한다. [제작 순서와 단계별 스킬](../pixel-art-3d-pipeline/SKILL.md)

## 흔한 실수
| 실수 | 교정 |
|---|---|
| 잘 만든 모델이 엉뚱한 스케일로 임포트됨 | 익스포트 전에 단위 스케일을 고정한다 |
| 피벗 때문에 배치가 괴로움 | 원점을 모델링 편의가 아니라 게임플레이 기준으로 잡는다 |
| 임포트에서 머티리얼이 깨짐 | 단순한 이름의 머티리얼 + 문서화된 텍스처 경로 |
| 콜리전을 잊음 | 핸드오프 전에 프록시나 명시적 콜리전 메모를 붙인다 |
| 텍스처 예산을 눈대중 | `asset-budget`으로 실측해 목표치와 대조한다 |

## 생성 모델 메시·리깅 함정 (2026-10 실전)
| 함정 | 교정 |
|---|---|
| 생성 모델(Meshy 등)을 줄이면 표면이 조각나 "자글자글한 실선"이 보임 | 텍스처 이음매마다 정점이 갈라져 있다. **줄이기 전에 정점 합치기**(1e-4), 내보낸 뒤 열린 모서리 수를 센다 |
| 정점을 합치니 평평한 면에 삼각형 얼룩 | 원래 노멀이 남았다. 사용자 노멀을 지우고 각도 기준(30°)으로 다시 부드럽게 준다. `shade_auto_smooth`는 모디파이어라 내보내기에서 빠진다 |
| 자동 가중치(heat)가 0을 냄 | 조각난 표면이면 정점을 합친 복사본으로 계산해 옮긴다. 작은 메시(약 0.35m)면 아마추어+메시 복사본을 10배로 키워 계산한다. 실패해도 조용히 끝나니 가중치 받은 정점 수를 센다 |
| 굽기 뒤 이음매에 검은 실금 | 같은 자리 정점의 가중치를 같게 맞춘다. 위상 기반 smooth 대신 위치 이웃 평균을 쓴다. "이음매 벌어짐" 지표를 처음부터 넣는다 |
| 메시를 바꾸니 동작이 안 먹음(Blender 5) | `obj.data`를 바꾸면 정점 그룹 이름이 사라진다. 같은 순서로 그룹을 다시 만든다. 동작 확인은 `action`과 `action_slot`을 같이 넣고 렌더로 실제 움직임부터 본다 |
| Blender MCP 스크립트 중 Blender가 꺼짐 | 임시 물체를 바로 지우거나 화면에 안 띄운 장면을 움직이면 꺼진다. 컬렉션에서 빼고 갱신한 뒤 다음 호출에서 지운다. 단계마다 저장한다 |
| Humanoid 동작에서 다리 뒤집힘·발 떨림 | Avatar 기준 자세의 다리를 곧게 편다. 바닥 보정은 동작 시작 때 한 번만 정한다. [교훈](references/lessons/2026-10-29-unity-humanoid-avatar-legs-and-floor.md) |
| 손가락 뼈가 실제 손가락과 어긋남 | 가중치가 아니라 메시 모양으로 손가락을 찾아 뼈를 맞춘다. 손바닥 방향은 렌더로 확인한다. [교훈](references/lessons/2026-10-28-hand-finger-normalize.md) |
| 체형이 다른 캐릭터끼리 동작 공유 | 크게 다르면 공유하지 않는다. 자기 동작 + 발 고정·팔 보정. [교훈](references/lessons/2026-10-31-biped-body-shape-foot-lock.md) |
| 네발 캐릭터 발 미끄러짐·관통 | 뼈대는 두고 다리만 보행 생성 + 클립 기반 굽기. [교훈](references/lessons/2026-10-30-quadruped-gait-and-clip-weights.md) |
| 원본 동작부터 고치려 함 | 먼저 "도구 프리뷰에서도 이상한지"를 가른다. 게임에서만 이상하면 엔진 쪽 원인이다 |

## 이 레포에서의 위치
- **소유**: artist(방향) + developer(엔진 반영).
- 산출물은 `asset-pipeline`의 manifest에 ID로 등록한다.
- Blender MCP가 없으면 **정확한 Blender 조작과 임포트 설정을 담은 핸드오프 문서**를 남긴다.
  "할 수 없다"로 끝내지 않는다.
