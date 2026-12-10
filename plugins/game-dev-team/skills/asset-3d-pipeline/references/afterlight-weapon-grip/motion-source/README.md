# 은발 전령의 한손검 베기 두 동작

`courier-melee.glb`에는 전령의 관절 이름으로 저장한 애니메이션 두 개가 들어 있다. 전령 모델을 불러온 뒤 이 파일의 두 `AnimationClip`을 같은 모델의 `AnimationMixer`에서 재생한다. 몸 관절 22개의 회전과 골반 위치를 담았다. 손가락은 장비별 쥐는 자세를 그대로 쓸 수 있다.

| 재생 클립 | KayKit 원본 | 준비 자세 | 검이 지나가는 시점 | 회수 |
|---|---|---|---|---|
| `CourierSlashDown` | `Melee_1H_Attack_Chop` | 0.50~0.53초에 머리 위로 든다. | 0.57~0.60초에 앞쪽으로 내려온다. | 0.67~0.80초에 낮게 멎은 뒤 1.07초에 끝난다. |
| `CourierSlashAcross` | `Melee_1H_Attack_Slice_Horizontal` | 0.20초에 반대편 어깨 쪽으로 감는다. | 0.23~0.33초에 몸 앞을 가로지른다. | 0.40초에 팔이 옆으로 빠지고 약 1.10초에 가드로 돌아온다. 원본은 1.37초까지 자세를 유지한다. |

시각은 30fps 원본에 맞췄다. 피격을 붙일 때는 게임의 검 궤적과 상대 위치로 실제 접촉 시간을 정한다. 옆에서 보면 가로베기 중 칼이 카메라 쪽을 향할 때 짧게 보인다. 비스듬한 시점에서 보면 팔과 칼이 몸 앞을 통과하는 방향도 읽을 수 있다.

## 재생성

저장소 루트에서 실행한다. 기존 손 리그 제작에 쓰는 NumPy와 SciPy가 필요하다. [의존성](../requirements.txt)

```powershell
$motion = 'skills/asset-3d-pipeline/references/afterlight-weapon-grip/motion-source'
python "$motion/retarget.py" "KayKit-Character-Animations-Free-1.1.zip" "out/rig-action-silver/hand-bones/finger-grip.glb" "$motion/courier-melee.glb"
```

Kay Lousberg의 **KayKit Character Animations Free 1.1**을 사용했다. 배포본의 `License.txt`는 CC0 1.0을 명시한다. [저자 설명](https://kaylousberg.com/game-assets/character-animations) · [공식 다운로드](https://kaylousberg.itch.io/kaykit-character-animations) · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/)

| 확인할 파일 | SHA-256 |
|---|---|
| Free 1.1 ZIP | `65882f31f905ad2e953819648a59287cdeab8f623908d5ef701971d3758be20f` |
| 원본 `Rig_Medium_CombatMelee.glb` | `c55e6ec1c79e83ae21d46fe1cd921c1b64be8b9a524a24517e51c6ba99231459` |
| 이번 전령의 `finger-grip.glb` | `aef292f12fa4d680d9249fa9eb56654364e4a3eba198e6758fa282740071cced` |
| 결과 `courier-melee.glb` (119,324바이트) | `5f24bf4c912cd7da48b29112fedfae0adad4930664d6c1b62ca655703b00b2bf` |

ZIP 대신 그 안의 `KayKit_Character_Animations_1.1/Animations/gltf/Rig_Medium/Rig_Medium_CombatMelee.glb`를 첫 번째 인자로 줘도 된다. 스크립트가 이 파일의 해시를 확인한다. 같은 ZIP은 고정된 공개 보관본에서도 받을 수 있다. [Free 1.1 ZIP 보관본](https://media.githubusercontent.com/media/MightyBubble/Ludots-Assets/fab331eff1cb9c552c60399ea10186ef675cd460/animations/KayKit-Character-Animations-Free-1.1.zip) · [보관본 출처 및 해시](https://github.com/MightyBubble/Ludots-Assets/blob/fab331eff1cb9c552c60399ea10186ef675cd460/manifest.animations.json)

## 전령 리그에 맞춘 부분

두 리그 모두 미터 단위이며 Y가 위, +Z가 정면이다. 관절마다 기본 자세에서 얼마나 돌았는지 월드 좌표로 구하고, 그 회전을 전령의 기본 자세에 적용한다. 원본의 척추 동작을 전령의 세 마디에 나누고 어깨뼈가 팔의 움직임을 일부 따라가게 했다.

검을 쥔 손은 KayKit의 `handslot.r`를 따른다. 기본 자세에서 이 소켓의 +Y와 전령 `StudySword_Blade`의 +Z가 같은 방향인지 검사한다. 다른 길이의 검도 같은 소켓으로 교체할 수 있다.

원래 내려베기는 칼이 오른쪽 어깨 앞을 곧게 지난다. 전령은 준비할 때 칼을 몸 뒤로 넘기고, 디딜 때 상체를 안쪽으로 틀어 정면의 상대에게 닿게 했다. 가로베기는 타격을 지난 뒤 칼끝을 낮춰 손과 검이 겹쳐 보이는 시간을 줄였다.

준비 자세에서는 디딜 발을 앞으로, 뒤쪽 발을 뒤로 벌렸다. 전령의 허벅지와 종아리 길이로 무릎을 다시 굽혀 두 발끝을 맞춘다. 원본의 한 프레임을 네 구간으로 나눠 장화 정점의 실제 높이를 계산한다. 가장 낮은 밑창이 기본 자세의 바닥에 오도록 골반을 옮긴다. 이 보정은 서서 치는 두 동작에 적용했다.
