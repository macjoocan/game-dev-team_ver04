# 2D·3D 아트 제작 이력과 재사용 방법

이 저장소에서 이어갈 작업은 세 가지다. 캐릭터 동작을 만들 때는 은발·적발 실험, 조명과 가림을 만들 때는 AFTERLIGHT v4, 기존 3D 모델을 고칠 때는 리그·가중치 비교 기록부터 본다. 아래 링크는 다른 PC에서도 같은 원본과 결과를 열 수 있도록 저장소 안의 파일을 가리킨다.

| 시기 | 무엇을 확인했나 | 결과와 근거 |
|---|---|---|
| 10월 16일 | 기존 동작을 쓸 3D 캐릭터는 그림을 그릴 때부터 리그의 체형과 기본 자세를 맞춘다. 동작을 옮길 때는 소수 프레임에 찍힌 키도 보존한다. | [3D 제작 이력](3d-production-handoff-2026-10-16.md) · [스키닝과 모션 보존](character-skinning-motion-2026-10-16.md) |
| 11월 5~6일 | 엔진 공통 규격으로 2D 프레임·시트와 3D 링 메시·파티클 동작 데이터를 제작했다. 샘플 4종의 파일 구조와 예산을 검사했다. | [공통 이펙트 제작 방법](../../skills/fx-art-system/references/fx-pipeline.md) · [샘플 검사 원문](../../out/fx-common-v2-qa/fx-check.json) |
| 11월 5~11일 | 은발 걷기는 한 주기의 다리 교차와 칼 든 팔의 흔들림을 같은 속도로 비교했다. PixelOE는 같은 원본과 팔레트로 크기를 바꿔 봤다. | [걷기 v3 기록](../handoffs/2026-11-11.md) · [도트 변환 결과](../../out/pixel-probe-20261106/REPORT.md) |
| 11월 10~13일 | 은발 베기는 317ms의 여분 팔을 찾은 뒤 v8에서 팔과 검이 이어지는 자세를 고쳤다. 적발 3등신은 이동과 연타 사이에 발을 디디는 자세를 넣고 먼지를 인물 다음에 그렸다. | [은발 v8 GIF](../../out/experiments/silver-impact-20261113/impact-v8.gif) · [적발 연타 GIF](../../out/experiments/red-combat-3h-20261113/gifs/combo.gif) · [모션 연결 기록](../handoffs/2026-11-13.md) |
| 11월 17일 | AFTERLIGHT에서는 건물과 원경을 분리해 카메라 이동 중 기둥이 휘는 문제를 해결했다. 같은 전구 좌표로 인물을 비추고 기둥과 겹친 인물 픽셀만 46% 강도로 덧그렸다. | [최종 GIF](../../samples/afterlight-scene/preview/afterlight.gif) · [조명·가림 비교와 제작 노하우](afterlight-lessons-2026-11-17.md) |
| 11월 17일 | 펭귄과 곰 인형 외형에 기존 동작을 입혔다. 같은 체형·기본 자세에서는 기존 뼈대에 새 메시를 묶고 기존 가중치를 옮긴 후보를 채택했다. | [후보별 수치와 남은 검수](../../skills/asset-3d-pipeline/references/lessons/2026-11-17-new-look-on-existing-rig.md) |
| 11월 18일 | AFTERLIGHT 아트풍의 어드벤처에 재사용할 파일, 새 원화의 분할 기준, 탐색·대화·퍼즐을 넣을 첫 장면 제안을 정리했다. | [어드벤처 제작 인수인계](../handoffs/2026-11-18-afterlight-adventure.md) |
| 11월 19일~12월 4일 | Blender 모델의 방향별 도트 제작 가이드 6개와 GLB 손목 보정 도구를 v0.55.0에 모았다. 검수 보드에서 원본과 후보를 돌려 보고 같은 동작을 비교할 수 있다. | [도트 제작 가이드](../../skills/pixel-art-3d-pipeline/SKILL.md) · [전투 모션 보정](../../skills/asset-3d-pipeline/references/combat-motion-review.md) · [검수 보드](../../skills/review-loop/SKILL.md) |

## 다음 캐릭터에서 써 볼 방법

**은발 원화와 도트 변환**에서는 집에서 만든 Ludo 걷기 한 주기를 비교 기준으로 삼았다. GPT 원화와 보존한 모션을 다시 써서 유료 영상 호출을 추가하지 않고 후보를 비교했다. PixelOE의 64·96·128px는 캔버스 높이다. 축소 결과는 같은 팔레트와 배율에서 나란히 본다. [2D 제작 기록과 GIF](2d-pipeline-dooray-2026-11-12.md)

**걷기·연타**는 게임 크기에서 원본과 후보의 같은 시점을 맞춰 본다. 속도를 바꾸기 전에 팔·다리의 교차, 손과 무기의 연결, 마지막 자세에서 다음 동작으로 넘어가는 발 위치를 본다. 적발 실험에서는 발 먼지가 인물 뒤에 가려져 그리는 순서를 바꿨다. [이동·연타·스킬 연결 화면](../../out/experiments/red-flow-3h-20261113/index.html)

**AFTERLIGHT 조명**은 원본 포즈를 고정한 채 그늘과 전구 아래를 오가며 비교한다. 전경 기둥은 불투명도를 유지하고, 가림 마스크는 본 렌더와 같은 카메라·발 기준점을 쓴다. v4의 주인공 형태 검사는 미달, 화면 플래시는 조건부였다. [같은 포즈의 조명 비교](../../samples/afterlight-scene/preview/character-lighting.png) · [v4 검증 원문](../../samples/afterlight-scene/REPORT.md)

**3D 손목**은 손과 아래팔에 동시에 영향을 받는 정점만 골라 두 뼈의 비율을 조절한다. 원본과 다른 이름으로 GLB를 저장하고 같은 클립·카메라·재생 시각에서 비교한다. 장착 위치, 피부 접힘, 연타 전환은 원인이 달라 따로 살핀다. 도구는 스킨·메시·삼각형 프리미티브가 각각 하나인 GLB를 받는다. Blender에서는 Smooth Weights를 활성화한다. [입력 조건과 실행 예제](../../skills/asset-3d-pipeline/references/combat-motion-review.md)

**3D에서 도트로 변환**할 때는 먼저 목표 화면에서 캐릭터 크기와 공통 팔레트를 정한다. 카메라와 광원을 고정해 방향별로 렌더하고, 부위를 구분하는 마스크를 함께 뽑는다. 같은 팔레트로 정리한 뒤 모든 방향에서 손·소품·몸통이 구분되는지 확인한다. 가이드의 64px·8방향·26색은 참고 사례의 값이다. [렌더 방법](../../skills/pixel-art-render-directions/SKILL.md) · [후처리](../../skills/pixel-art-cleanup/SKILL.md) · [프레임 검수](../../skills/pixel-art-design-review/SKILL.md)

## 12월 4일에 다시 확인한 범위

Blender 5.3에서 정점 10개의 시험용 GLB를 보정했다. 선택된 6개 정점에서 두 뼈의 가중치만 바뀌었고 원본은 그대로였다. Chrome에서는 46개 클립을 담은 GLB를 두 칸에 열어 클립 전환·일시정지·재생을 확인했다. 은발·적발 리소스 947개와 AFTERLIGHT 리소스 100개는 Git에 저장된 내용과 로컬 파일 모두 기존 SHA-256 목록과 일치했다. 실제 캐릭터의 최종 외형은 사람 검수로 남아 있다. [검증 결과](../verification/art-sync-2026-12-04.json)

## 다른 PC에서 이어가기

저장소의 `skills/`가 정본이다. Codex는 `plugins/game-dev-team/`의 배포 사본을 설치한다. Windows에서 이 저장소를 받은 뒤 루트에서 실행한다.

```powershell
git pull --ff-only
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1 -Harness codex
node scripts/check-plugin-version.mjs --source . --harness codex
```

새 Codex 세션에서 `game-dev-team:asset-3d-pipeline` 또는 `game-dev-team:pixel-art-3d-pipeline`을 열면 된다. 원화·프레임·GIF를 찾을 때는 파일 목록의 경로와 SHA-256을 사용한다. [은발·적발 리소스](2d-resources-2026-11-13.json) · [AFTERLIGHT 리소스](afterlight-resources-2026-11-17.json)
