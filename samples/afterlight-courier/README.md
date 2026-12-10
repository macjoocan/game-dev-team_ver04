# 은발 전령의 무기 교체와 첫 베기

아래 GIF는 베기 도중 검과 방패를 바꾸는 4초 장면이다. 왼쪽은 캐릭터 전신, 오른쪽은 같은 프레임의 손이다. 기존 검과 방패에서 새 한손검, 넓은 손잡이, 맨손을 거쳐 원래 장비로 돌아온다.

![베는 도중 장비를 교체하는 은발 전령의 전신과 오른손](preview/weapon-swap.gif)

검은 오른손, 방패는 왼쪽 아래팔에 붙는다. 검을 바꿔도 베기 시간과 손목 자세를 유지한다. 손잡이 폭이 달라지면 열다섯 마디가 그 폭에 맞는 자세를 취한다. 화면에서 무장을 해제한 31개 시점 모두 기본 손가락 자세와 일치했다. [투시 비교](preview/grip-transparent-065.png) · [손잡이 폭 비교](preview/grip-profiles.png) · [브라우저 검수 기록](qa/viewer-validation.json)

타격 순간 엄지 주변 모서리 621개 중 기본 길이의 두 배를 넘는 모서리는 최종 후보에서 0개였다. 더 짧은 모서리까지 포함한 2,080개에서는 1개가 남았다. 검지 표면이 손잡이 안으로 들어간 최대 깊이는 기본 폭에서 7.8mm, 넓은 폭에서 12.6mm였다. 검증 범위는 한손검과 아래팔 방패다. [손가락별 실측](qa/grip-validation.json) · [피부 늘어짐](qa/thumb-shape-validation.json) · [손 표면 추가 검사](qa/skin-smooth-surface-audit.json)

## 동작별 비교

| 동작 | 화면 | 측정 |
|---|---|---|
| 수정 전 1타 + 수정 후 2타 | [선택 조합 영상](preview/combat-combo-v3.mp4) · [같은 입력의 비교 GIF](preview/combat-combo-v3.gif) | [원본 자세와 실제 명중 비교](qa/combat-combo-v3.md) |
| 내려베기에서 가로베기로 잇기 | [이전·수정 전신 GIF](preview/combat-motion-v2.gif) · [수정본만 보기](preview/combat-motion-v2.mp4) | [동작 전환과 명중 검사](qa/combat-motion-v2.md) |
| 달리기 중 연속 베기와 무기 교체 | [연타 비교 GIF](preview/combat-replay.gif) · [둘째 베기가 갈리는 69프레임](preview/combat-replay.png) | [140프레임 입력 비교 결과](qa/combat-replay.json) · [직접 녹화하고 비교하기](../../skills/asset-3d-pipeline/references/afterlight-weapon-grip/combat-replay.md) |
| 첫 베기의 타격과 회수 | [첫 베기 GIF](preview/first-slash.gif) | [명중·빗나감 검사](qa/first-slash.json) |
| 대기에서 베기로 전환 | [동작 전환 GIF](preview/transition.gif) | [프레임별 비교](qa/transition.json) |
| 달리기와 구르기 | [달리기 GIF](preview/run.gif) · [구르기 GIF](preview/roll.gif) | [발 접지](qa/run-contact.json) · [리타깃 비교](qa/retarget-comparison.json) |
| 손목 가중치 | [시험 소매 비교](preview/wrist-comparison.png) | [가중치 측정](qa/wrist-comparison.json) |

첫 베기의 명중 허용 구간을 조정할 때는 검날 충돌·표적 피격·섬광·기준 GIF·회귀 검사를 다시 본다. 정본은 검수 폴더를 준비할 때 생성한 `impact-review/scenario.json`이다. 3D 검수 장면에는 타격음이 없으며, 소리까지 연결한 예제는 은빛 잔향 2D 스테이지에 있다. [전령의 영향표](impact-map.json) · [2D 타격음과 이펙트](../silver-stage-01/README.md#첫-베기-타이밍을-바꿀-때)

## 같은 GLB 만들기

[다른 PC에서 처음 실행하기](../../skills/asset-3d-pipeline/references/afterlight-weapon-grip/setup.md)에서 무기 교체 테스트, Python 설치, 브라우저 검수에 필요한 파일을 확인할 수 있다.

모델은 기존 AFTERLIGHT 작업본의 `v2-motion/final/courier-dot-motion.glb`를 사용한다. 그 작업본의 매니페스트에는 GPT 원화, Hunyuan3D 모델, LIVE CARGO 모션, Quaternius 리그 레퍼런스가 기록돼 있다. LIVE CARGO 원본 모션의 재배포 권리는 미확인 상태다. 이 저장소에는 새 손가락 자세와 가중치 보정값, 렌더 결과, 검수 기록을 담았다.

설치 안내에서 만든 Python 환경으로 저장소 루트에서 실행한다. 첫 줄에 자기 PC의 원본 GLB 경로를 넣는다.

```powershell
$courier = Read-Host 'courier-dot-motion.glb의 전체 경로'
$py = (Resolve-Path .venv-afterlight/Scripts/python.exe).Path
& $py skills/asset-3d-pipeline/scripts/bake-motion-transition.py $courier skills/asset-3d-pipeline/references/afterlight-hit-review/follow-through.json out/rig-action-silver/impact-review/follow-through.glb
& $py skills/asset-3d-pipeline/references/afterlight-weapon-grip/prepare.py out/rig-action-silver
```

최종 파일은 `out/rig-action-silver/hand-bones/finger-grip.glb`다. 새 폴더에서 재생성한 결과가 검수한 GLB와 바이트 단위로 일치했다. 브라우저에서 직접 교체하려면 첫 베기 검수 화면의 Three.js 파일도 준비한다. [재생성 해시](qa/rebuild.json) · [검수 화면 준비](../../skills/asset-3d-pipeline/references/afterlight-hit-review/README.md) · [장착 코드와 손잡이 설정](../../skills/asset-3d-pipeline/references/afterlight-weapon-grip/README.md)
