# Blender에서 만들고 Godot에서 확인하는 3D 모델

## 도구 선택

2026년 12월 16일에 Windows에서 확인했다.
Blender 5.3.0과 Godot 4.7.2를 썼다.
Blender 원본은 별도 폴더에 두고 GLB로 전달한다.
[Godot 반입 형식](https://docs.godotengine.org/en/4.8/tutorials/assets_pipeline/importing_3d_scenes/available_formats.html)과
[Blender Studio 제작 사례](https://studio.blender.org/blog/our-workflow-with-blender-and-godot/)를 참고했다.

| 도구 | 쓰임 | 이번 판단 |
|---|---|---|
| [Blender Dock](https://godotengine.org/asset-library/asset/5629) | Godot 안에서 Blender 편집과 양방향 미리보기 | Windows용이다. 안내에는 Blender 5.1이 필요하다. 현재 설치본과의 호환성은 미확인이다. |
| [Blendot](https://godotengine.org/asset-library/asset/5504) | 소품을 Blender로 열고 저장할 때 다시 반입 | 원본 파일을 바꾸므로 복제한 소품에서 먼저 시험한다. |
| [Godot 4.8](https://godotengine.org/releases/4.8/) | BoneSpaceAdjuster3D로 체형별 뼈 크기 조절 | 별도 사본에서 비교할 후보다. 4.7.2에는 이 노드가 없다. |

위 두 플러그인은 설치하지 않았다.
설치된 엔진에서는 [TwoBoneIK3D](https://docs.godotengine.org/en/4.7/classes/class_twoboneik3d.html)와
[BoneTwistDisperser3D](https://docs.godotengine.org/en/4.7/classes/class_bonetwistdisperser3d.html)를 확인했다.
현재는 GLB에 보정을 굽는다. 같은 보정을 런타임에서 또 적용하면 동작이 달라질 수 있다.

## 먼저 자동화할 모델

**배경과 소품**은 치수와 재질이 정해진 모듈부터 시작한다.
Blender의 Python으로 기둥 두 개와 가로대 한 개를 만들었다.
이름에 [충돌체 접미사](https://docs.godotengine.org/en/4.8/tutorials/assets_pipeline/importing_3d_scenes/node_type_customization.html) `-col`을 붙여 GLB로 내보냈다.
Godot에서 메시 3개와 충돌체 3개를 확인했다.
다음 후보는 문틀과 문짝이다. 경첩 피벗, 열린 상태의 충돌, 작은 화면에서 보이는 실루엣을 비교한다.
작은 장식에는 충돌체를 생략한다. 복잡한 모델은 단순한 충돌용 메시를 따로 둔다.

**캐릭터**는 원화와 체형을 먼저 확정한다.
앞·옆·뒤 비율을 맞춘 뒤 관절 주변의 면 흐름을 확인한다.
기본 메시, UV, 재질, 스켈레톤과 가중치를 Blender 원본에 남긴다.
[리깅 검수](rig-pipeline.md)에서 같은 동작을 체형별로 재생한다.
손가락과 의상처럼 겹치는 부위는 확대해 확인한다.
LOD를 만들 때 관절과 손가락을 보호하고 같은 동작으로 다시 검사한다.
이번 시험은 기존 캐릭터의 리깅과 동작을 다뤘다.
원화 한 장으로 새 캐릭터를 자동 제작하는 품질은 확인하지 않았다.

## 전달할 파일

원본 .blend, 엔진용 GLB, 재질과 텍스처를 구분한다.
에셋별로 ID, 출처, 사용 범위, 단위, 피벗, LOD, 충돌체, 검수 상태를 기록한다.
애니메이션이 있으면 Godot용 .res와 두 반입 경로의 오차 기록도 보관한다.
엔진 쪽 게임 로직은 재반입으로 덮어쓰지 않도록 별도 장면에 둔다.
