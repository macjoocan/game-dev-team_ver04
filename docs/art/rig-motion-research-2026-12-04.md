# 캐릭터 리깅 보정과 모션 이식 개선 조사

2026년 12월 4일 · 확인한 커밋 `5a3b7d3` · Blender 5.3.0

후속 실험에서는 은발 전령에게 검과 방패를 장착하고, 베는 도중 장비를 바꿔 손목과 손가락을 확인했다. [무기 교체 GIF와 검수 기록](../../samples/afterlight-courier/README.md)

**첫 작업은 재질이 여러 개인 GLB의 손목 보정 지원과 발 미끄러짐 측정 보완이다.** 둘 다 현재 도구에서 재현했다. 이 두 곳을 고치면 저장소에 있는 캐릭터와 46개 클립으로 외부 도구의 효과를 비교할 수 있다.

## 현재 도구에서 확인한 점

| 항목 | 확인한 결과 | 개선 방법 |
|---|---|---|
| 손목 보정 입력 | 저장소의 모션 GLB에는 스킨 1개, 메시 1개, 재질별 프리미티브 2개가 있다. 현재 도구는 프리미티브를 하나만 꺼내므로 Blender에서 종료 코드 1로 멈췄다. 오른손목의 기존 선택 조건에 맞는 정점은 몸체에 39개, 관절 재질에 15개 있었다. | 두 부위의 가중치를 처리하고 재질 경계 양쪽의 틈을 확인한다. 선택하지 않은 가중치, 재질, 기본 자세, 46개 클립의 키 시각과 값도 원본과 대조한다. |
| 발 미끄러짐 | 현재 `slip_cm`은 디딘 구간의 발 경로가 직선에서 벗어난 정도다. 11프레임 내내 접지한 합성 입력에서 정지한 발과 10cm 등속 이동한 발이 모두 0.00cm였다. | 기존 지표에 발끝이 첫 접지 지점에서 벗어난 최대 거리(cm)를 추가한다. 제자리 클립은 게임의 루트 이동과 회전을 적용한 뒤 잰다. 이동 속도를 모르는 경우 월드 기준 미끄러짐은 미측정으로 둔다. |

[입력 GLB](../../samples/motion-court/source-motion/AnimationLibrary_Godot_Standard.glb) · [손목 보정 코드](../../skills/asset-3d-pipeline/scripts/smooth-joint-transition.py) · [접지 검사 코드](../../skills/asset-3d-pipeline/scripts/blender-rig-check.py)

## 오픈소스와 기술 자료에서 가져올 방법

**옷과 장갑의 가중치 보정.** 현재 방식은 원본 캐릭터의 가까운 면에서 가중치를 옮긴다. 같은 체형의 펭귄·곰 외형에서 이 방식이 좋은 결과를 냈다. 코트처럼 몸에서 뜬 부위에는 *Robust Skin Weights Transfer*를 비교 후보로 둔다. 표면 거리와 방향이 맞는 정점에 먼저 가중치를 옮기고, 대응이 불확실한 곳은 주변 메시를 따라 채운다. 논문 저자의 예제 코드는 MIT, Blender 애드온은 GPL-3.0이다. 애드온 v1.1.9는 Blender 5.1용 패키지를 따로 안내하며, 이 PC의 5.3에서 실행할 수 있는지는 추가 확인이 필요하다. [기존 외형 비교](../../skills/asset-3d-pipeline/references/lessons/2026-11-17-new-look-on-existing-rig.md) · [논문 저자의 구현](https://github.com/rin-23/RobustSkinWeightsTransferCode) · [Blender 애드온 배포본](https://github.com/sentfromspacevr/robust-weight-transfer/releases/tag/v1.1.9)

**체형이 다른 캐릭터의 발과 손.** 저장소에 보관한 Motion Remap 0.2에는 이미 기준 자세 보정, 발 잠금, 골반 보정이 있다. 비교 후보인 *Toyxyz Blender Retargeter*는 다리 길이에 맞춰 루트 이동과 팔다리가 뻗는 거리를 조절하고, 발 접촉 구간을 편집한 뒤 Blender Action으로 굽는다. v0.4.38은 Blender 5.0 이상을 명시한다. 손바닥으로 체중을 지탱하는 동작에는 제약이 있다고 개발자가 밝힌다. 게임 소품의 손잡이는 잡는 구간을 원본에서 한 번 표시한 뒤, 대상 캐릭터의 손과 손잡이 사이 거리·방향을 같은 프레임에서 재는 편이 좋다. 기존 실험에서도 골반을 내리자 발은 좋아졌지만 손이 몸에 더 깊이 들어간 후보가 있었다. [Motion Remap 수신 기록](motion-remap-0.2-2026-10-16.md) · [이족 캐릭터 실험](../../skills/asset-3d-pipeline/references/lessons/2026-10-31-biped-body-shape-foot-lock.md) · [Toyxyz v0.4.38 사용법](https://github.com/toyxyz/toyxyz-blender-retargeter/blob/v0.4.38/docs/USER_GUIDE.md) · [개발자가 밝힌 지원 범위](https://github.com/toyxyz/toyxyz-blender-retargeter/tree/v0.4.38) · [발 접촉과 IK 해설](https://www.theorangeduck.com/page/inverse-kinematics-foot-locking)

**동작 사이의 끊김.** 관성 블렌딩(inertialization)은 전환 순간의 자세·속도 차이를 다음 클립 위에서 서서히 줄인다. 게임에서는 공격 시작·타격 이벤트 시각을 고정하고 손목과 골반이 이어지는 구간에 먼저 시험한다. 타격 직전까지 길게 섞으면 동작이 무뎌질 수 있다. Unreal에서는 전환이 시작된 뒤 이전 클립의 알림이 멈추므로, 타격·발소리 이벤트가 실제로 한 번씩 발생하는지도 검증 대상이다. [GDC 발표](https://www.youtube.com/watch?v=BYyv4KTegJI) · [오픈소스 C++ 구현](https://github.com/orangeduck/Motion-Matching/blob/main/controller.cpp) · [Epic의 전환·이벤트 설명](https://dev.epicgames.com/documentation/unreal-engine/animation-blueprint-blend-nodes-in-unreal-engine)

이미 설치된 도구로는 Blender 5.3 사용자 확장 폴더에서 Easy Weight 1.1.3을 확인했다. 이 도구의 **Weight Islands** 화면은 한 뼈의 가중치가 서로 떨어진 부위에 칠해진 곳을 찾는다. 장갑을 고친 뒤 몸통에 잘못 남은 가중치를 눈으로 점검할 때 쓸 수 있다. [Blender Studio 사용법](https://studio.blender.org/tools/addons/easy_weights)

## 첫 비교 실험

| 비교 | 입력과 후보 | 같은 시점에 볼 값 |
|---|---|---|
| 손목·소매 | 같은 메시·뼈대에 현재 최근접 전사와 신뢰도 기반 전사를 각각 적용한다. | 움직일 때 표면이 늘어난 길이 상위 1%(mm), 재질 경계의 벌어짐(mm), 나머지 관절 가중치 보존 |
| 발 접지 | 같은 원본과 대상 체형으로 현재 방식·Motion Remap 0.2·Toyxyz를 비교한다. `Walk_Loop`은 게임 이동 속도를 고정하고, `Roll_RM`은 클립의 루트 이동을 적용한다. | 원본에서 발을 디딘 구간에만 재는 월드 발끝 이동(cm), 바닥 관통(cm), 골반 높이 변화 |
| 손잡이와 전환 | 같은 소품·카메라·입력 시각으로 `Sword_Idle` → `Sword_Attack_RM` → `Sword_Idle`을 재생한다. 현재 전환과 관성 블렌딩을 비교한다. | 손과 손잡이의 거리(cm)·방향 오차(°), 전환 직후 손끝 속도 변화, 타격 이벤트 프레임과 호출 횟수 |

실제 캐릭터에 외부 도구를 적용한 A/B와 엔진 화면 검수는 남아 있다. 발이 땅에 붙었어도 무릎이 튀거나 팔의 실루엣이 바뀔 수 있어 정면과 측면을 같은 속도로 재생해 본다.

## 로컬 확인 출력

GLB 메타데이터와 두 뼈의 기본 선택 조건을 읽고, Blender 배치에서 기존 보정기를 실행했다. 발 시험에서는 기존 검사기의 `spans`와 `line_dev`를 그대로 호출했다. 아래는 현행 도구의 입력 처리와 경로 측정 결과다.

```text
asset: 1 skin, 1 mesh, 2 primitives, 46 clips
primitive 0 R default-pair-selected 39 any mixed 55
primitive 0 L default-pair-selected 39 any mixed 55
primitive 1 R default-pair-selected 15 any mixed 22
primitive 1 L default-pair-selected 15 any mixed 22
current-entry-exit 1 candidate-file False
prim, = doc["meshes"][0]["primitives"]
ValueError: too many values to unpack (expected 1)
current line_dev: start-end world shift = 0.00 cm, current slip output = 0.00 cm
current line_dev: start-end world shift = 10.00 cm, current slip output = 0.00 cm
```
