# 은발 전령의 무기 교체와 손가락 자세

검과 방패를 든 상태에서 베기를 재생하고 장비를 바꾼다. 원본과 보정본을 같은 시각에 비교한다. 오른손 검, 왼쪽 아래팔 방패, 맨손을 따로 볼 수 있다.

## 재생하기

달리면서 베거나 공격 도중 검을 교체하는 문제는 입력을 녹화해 두 모델로 재생한다. [전투 리플레이와 첫 차이 찾기](combat-replay.md)

[다른 PC에서 처음 실행하기](setup.md)에 도구별 설치 명령과 필요한 원본 파일이 있다. 무기 교체 테스트부터 실행해 환경을 확인할 수 있다.

[첫 베기 검수](../afterlight-hit-review/README.md)를 준비한 PC에서 실행한다. Python 환경에는 NumPy와 SciPy가 필요하다. 아래 경로는 데브팀 저장소 루트를 기준으로 한다.

```powershell
python skills/asset-3d-pipeline/references/afterlight-weapon-grip/prepare.py out/rig-action-silver
python -m http.server 4196 --bind 127.0.0.1 --directory out/rig-action-silver
```

브라우저에서 `http://127.0.0.1:4196/hand-bones/viewer.html`을 연다. 클립 0.60초는 검이 훈련 상대에 닿았던 자세다. 같은 손잡이로 칼날만 바꾸거나, 손잡이가 굵은 검으로 바꿔 손가락을 비교한다. 방패는 왼쪽 아래팔에 고정했다.

[브라우저 검사](verify-viewer.cjs)는 실행 중 장비 교체, 양손 해제, 클립 시각, 손목과 손잡이의 월드 좌표를 기록한다. `--playwright`에는 Playwright 모듈 경로, `--chrome`에는 Chrome 실행 파일을 준다. `--assets`는 위의 `out/rig-action-silver` 폴더다. `--out`으로 지정한 곳에 측정값과 손 확대 그림이 들어간다. [검수 그림과 GIF 조립](compose-evidence.py)

## 게임에서 장비 바꾸기

캐릭터에는 장착할 뼈나 소켓을 지정한다. 무기 모델에는 손잡이 중심과 방향을 나타내는 노드를 둔다. 모델마다 피벗이나 제작 축이 달라도 이 노드를 소켓에 맞춘다. 아래 예제의 소켓과 손잡이 노드는 해당 모델에 있어야 한다. [Three.js 장착 코드](../../scripts/weapon-attachment.mjs)

```js
import { createWeaponAttachments } from './weapon-attachment.mjs';

const equipment = createWeaponAttachments(character, {
  right: { bone: 'weapon_attach_r' },
  left: { bone: 'shield_attach_l' }
});
const sword = { id: 'courier-sword', template: swordModel, grip: 'RightGrip' };
const shield = { id: 'courier-shield', template: shieldModel, grip: 'LeftGrip' };
equipment.replaceLoadout({ right: sword, left: shield });
equipment.replaceLoadout({ right: sword });
equipment.replaceLoadout({});
```

`replaceLoadout`은 새 세트에서 빠진 손의 장비를 해제한다. 어느 한쪽의 모델이나 기준점이 잘못됐으면 기존 세트를 유지한다. 같은 슬롯에 `equip`을 쓰면 그 슬롯만 바뀐다. 모델 전체 배율은 장비 설정의 `scale`로 전달한다. 좌우에 다른 기준축이 필요하면 각 손에 맞춘 모델이나 마커를 지정한다.

손가락 자세는 무기 손잡이 단면에 맞춰 선택한다. 은발 전령은 원래 굵기와 1.3배 굵기에 각각 다른 클립을 쓴다. 장비가 빠진 손은 현재 재생 중인 기본 클립의 손가락 자세로 돌아간다. [은발 전령의 소품과 장착 위치](hand-props.mjs) · [그립 두 종류의 보정값](courier-grips.json)

## Silent Hope에서 확인한 장착 규칙

로컬 추출본은 Steam 빌드 `12507627`이다. `DT_Weapon`은 장비 ID별 좌우 모델을 정하고, `DT_WeaponType`은 손별 장착 뼈를 정한다. 플레이어 장비 448개에서 실제로 쓰는 손은 640건이다. 이 손들의 장비 쪽 이동·회전은 모두 0이었다. 위치와 방향은 캐릭터 소켓의 기본 자세에 이미 들어 있다.

| 원작에서 확인한 장비 | 모델이 붙는 위치 |
|---|---|
| Traveler 검·방패 | 오른손의 `weapon_attach_r`와 왼쪽 아래팔의 `shield_attach_l` |
| Fighter 대검 | 오른손의 `weapon_attach_r`. 장비 모델 전체 배율 1.3 |
| Hunter 활 | 장비 행에서 왼손 모델만 사용 |
| Thief 쌍검, Monk 너클 | 좌우 모델을 각각 장착. 원작의 반전 축은 미확인 |

Traveler 첫 베기 37프레임에서는 손가락이 같은 쥐기 자세를 유지했다. 전령의 손가락이 굽는 양은 우리 모델의 손과 손잡이에서 구했다. 원작 Traveler는 한 손에 일곱 마디, 전령은 열다섯 마디다.

## 은발 전령에서 잰 값

오른 엄지 끝의 고유 표면점 35곳에는 아래팔 가중치가 평균 46.2% 들어 있었다. 그 영향을 없애고 엄지와 손바닥 사이의 가중치를 고르게 조정했다. 기본 손잡이를 쥔 타격 자세에서 엄지 끝 피부 중심과 끝마디 뼈 사이 거리는 76.7mm에서 24.8mm로 줄었다.

첫 보정에서는 엄지가 가드까지 길게 펴졌다. 엄지가 검지 쪽을 감싸게 고치고 손등의 늘어짐도 줄였다. 같은 타격 자세에서 엄지 주변 모서리 621개를 기본 자세와 대조했다. 길이가 두 배를 넘은 모서리는 첫 보정 85개, 두 번째 33개, 최종 후보 0개였다. 이때 엄지 끝과 가드 사이에 검 길이 방향으로 5.4mm 여유가 생겼다.

| 게임 크기에서 잰 손잡이 폭 | 타격 자세에서 검지 표면이 손잡이에 들어간 최대 깊이 |
|---|---|
| 41.5mm | 17.8mm에서 7.8mm |
| 54.0mm | 24.1mm에서 12.6mm |

이 깊이는 같은 검지 표면 정점을 사각 손잡이와 비교한 값이다. 손잡이 폭을 바꾼 실험에서는 길이를 유지했다. 두 손이 같은 무기를 쥐는 대검과 활시위는 별도의 보조손 목표와 모션 검수가 필요하다.

## 장비 ID로 양손을 함께 바꾸기

[장비 표 예제](courier-equipment.json)는 은발 전령의 모델 네 개로 여섯 조합을 만든다.
[장비 표 연결 도구](../../scripts/equipment-catalog.mjs)는 캐릭터에 맞는 항목만 반환한다.
Silent Hope의 직업별 장비 종류와 손별 연결 구조를 참고했다.
모델과 자세는 은발 전령의 것을 쓴다. 원본 게임 자료는 필요 없다.

`heroTypes`는 캐릭터별 장비 종류를 정한다.
`types`는 종류별 좌우 연결점 이름을 정한다.
`models`는 모델마다 허용하는 손을 지정한다.
`entries`의 ID를 고르면 양손 모델을 한 번에 교체한다.
손을 생략하거나 null로 두면 해당 손에서 장비를 뺀다.

```js
import {bindEquipmentCatalog} from '../../scripts/equipment-catalog.mjs';

const rig = {weapon_attach_r:'right', shield_attach_l:'left'};
const sets = bindEquipmentCatalog(data, 'courier', rig, gear.getTemplate, gear.mounts);
const profile = sets.equip('light');
```

data는 예제 JSON을 읽은 값이다. gear는 makeEquipment가 반환한 객체다.
재생 중인 동작을 그대로 두고 반환값 profile에 맞는 손가락 자세를 적용한다.
모델은 미리 불러온다. 오른손은 RightHand, 왼쪽 방패는 LeftForeArm을 따른다.
모델이 없거나 손이 뒤바뀐 경우에는 교체 전에 오류를 낸다.
모델 크기를 바꾸면 기존 ID와 겹치지 않는 별도 모델 ID를 쓴다.
양손 연결 검사와 손가락이 모델에 파묻히는 검사는 따로 진행한다.
