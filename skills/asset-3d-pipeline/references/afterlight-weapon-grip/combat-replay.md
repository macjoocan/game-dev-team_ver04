# 은발 전령 전투 리플레이

은발 전령이 달려와 두 번 베는 장면이다. 첫 공격은 양쪽 모두 수정 전 베기다. 연타를 누르면 오른쪽 전령이 수정본의 가로베기로 잇는다. 장비 교체와 연타 입력, 카메라, 재생 속도는 양쪽이 같다.

## 재생과 녹화

저장소에서 `npm ci`를 실행한다. Windows PowerShell이 npm 스크립트를 차단하면 `npm.cmd ci`를 쓴다. 첫 베기 검수 폴더의 `impact-review`와 손 보정본 `hand-bones/finger-grip.glb`가 필요하다. 원본 모델과 모션의 준비 순서는 설치 안내에 있다. [다른 PC의 설치와 원본 준비](setup.md)

```powershell
node scripts/courier-replay.mjs --review out/rig-action-silver --serve
```

터미널에 나온 주소를 열면 두 전신 동작이 반복된다. 재생 바를 움직이면 같은 프레임에 멈춘다. 손을 크게 보려면 **비교 대상**에서 손가락 보정 전후를 고른다. **첫 차이**에는 연타 예약도 포함된다. **첫 자세 차이**는 손목·손가락·검날·장비가 처음 달라진 프레임을 보여준다.

**내 입력으로 비교**에서 녹화를 시작한다. D나 오른쪽 방향키를 누르는 동안 달리고 J로 벤다. 숫자 1·2·3은 기존 검·넓은 손잡이·짧은 검이다. 녹화를 끝내면 같은 입력으로 두 장면을 재생한다. **입력 JSON 저장**으로 다른 PC에 가져갈 수 있다. [기본 입력 140프레임](combat-input.json)

## 자동 비교

```powershell
node scripts/courier-replay.mjs --review out/rig-action-silver --out out/courier-combat-replay
node scripts/courier-replay.mjs --review out/rig-action-silver --input my-input.json --out out/my-replay
```

Chrome 경로는 `--chrome` 또는 `CHROME_BIN`으로 지정한다. 같은 뼈 이름과 클립을 가진 모델끼리 비교할 때는 `--baseline`과 `--candidate`에 GLB 경로를 준다. 결과 폴더에는 입력, 모델 해시, 각 프레임의 양 손목·오른손 손가락·검날 측정값, 비교 화면과 `report.json`이 생긴다.

| 비교 | 확인하는 내용 |
|---|---|
| 수정 전 1타 + 수정 후 2타 | 한 번만 누르면 원래 첫 베기를 끝까지 재생하는지, 연타하면 가로베기로 이어지는지 |
| 두 타 모두 수정한 버전 | 수정 전 콤보와 내려베기·가로베기 조합(v2)을 같은 시점에서 비교 |
| 같은 모델 두 번 | 서로 다른 인스턴스의 상태와 자세가 140프레임 내내 일치하는지 |
| 손가락 보정 전후 | 같은 손잡이를 쥘 때 손가락과 검날이 처음 달라지는 시점 |
| 둘째 입력을 놓친 경우 | 같은 입력에서 연타 예약을 누락했을 때 둘째 동작과 명중이 사라지는지 |

예제는 초당 60프레임이다. 기본 조합(v3)은 전령의 원래 첫 베기를 쓴다. 한 번만 누르면 기존 회수 동작을 마친다. 연타를 예약하면 첫 베기가 시작된 지 0.46초부터 수정본의 `CourierSlashAcross`로 이어진다. 그 뒤라도 첫 베기를 회수하는 중에 누르면 그때의 자세에서 잇는다. 가로베기의 재생 속도와 타격 구간은 v2와 같다. [재생 시점과 전환 길이](combat-phrasing.json) · [두 수정 동작의 출처](motion-source/README.md)

검날이 훈련 상대의 판정 상자를 가로지를 때 명중을 센다. 장비를 바꾼 순간에는 두 무기의 궤적을 따로 계산한다. 기본 입력의 기준은 두 번 명중이다. 연타 입력을 누락한 대조군은 한 번만 명중한다. 수정본은 한 번만 눌렀을 때, 사거리 밖에 섰을 때, 맨손일 때도 검사한다.

자동 비교의 종료 코드는 0이면 검사 충족, 1이면 실행 오류나 회귀, 3이면 모델·브라우저 등 실행 조건 누락이다. 손잡이 행렬의 일치는 장착 위치를 뜻한다. 손가락이 파고드는지와 타격감은 확대 화면에서 사람이 확인한다.

같은 입력을 고정해 두 후보를 비교하는 방식은 Claude Code Game Studios의 프로토타입 실험 절차를 참고했다. [원본 실험 절차](https://github.com/Donchitos/Claude-Code-Game-Studios/blob/abc0de79d6ceb0b5d7aa693945849b3937afbe6a/.claude/skills/prototype/references/one-shot-5-grow.md)
