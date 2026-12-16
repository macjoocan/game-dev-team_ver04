# 사람형 캐릭터 보정 도구 2.1.1

선택 검사와 두 손 동시 보정은 [Baku 검수 절차](baku-review.md)를 참고한다.

기존 뼈와 스킨이 있는 GLB 또는 FBX 한 개를 사용한다.
Blender 5.3에서 시험했다. 원본은 보존하고 실행마다 새 폴더를 만든다.
열린 장면에서 편집했다면 입력 파일을 따로 내보낸다.

## 시작하기

저장소 루트에서 다음 명령으로 ZIP을 만든다.
이미 같은 이름의 파일이 있으면 새 이름을 쓴다.

```sh
python skills/asset-3d-pipeline/scripts/package-courier.py out/character-workbench-2.zip
python skills/asset-3d-pipeline/scripts/test-workbench.py
```

Blender의 Preferences에서 Add-ons를 연다.
Install from Disk로 ZIP을 선택한다. 기존 전령 도구와 모듈 이름이 같다.
이전 버전이 있다면 두 버전을 함께 켜지 않는다.
3D 뷰에서 N을 누르고 AFTERLIGHT 탭을 연다.

1. **사람형 · 원본 유지**를 선택한다. 기본값이다.
2. 입력 파일과 출력 폴더를 지정한다. 몸통 폭 배율은 1, 달리기 보정은 0mm로 시작한다.
3. Godot 검사를 원하면 실행 파일을 지정한다. 비워 두면 미실행으로 기록한다.
4. **보정 · 검사 · GLB 출력**을 누른다. 완료 후 결과 폴더를 연다.
5. `inventory.json`의 뼈, 메시, 동작 이름을 확인한다. `manifest.json`의 경고와 `intersections.json`의 교차 시점을 본다.

자동 판별은 등록한 전령 원본의 SHA-256이 일치할 때만 전용 의상을 만든다.
다른 파일은 사람형으로 처리한다.
[전령 의상 생성](night-post.md)은 상세형과 경량형을 지원한다.
외부 애드온 연동은 전령 모드에서 사용한다.

## 연결을 직접 정할 때

뼈 이름이 생소하면 입력에 맞춘 JSON 파일을 **연결 JSON**에서 선택한다.
아래 항목은 필요할 때만 넣는다. 오른쪽 값은 실제 파일 이름에 맞춘다.

```json
{
  "bones": {"LeftForeArm": "StudioElbow.L"},
  "body": "Body",
  "clothes": ["Shirt", "Pants"],
  "run": "Sprint"
}
```

- 필수 역할은 Hips, Spine과 좌우 Arm, ForeArm, Hand, UpLeg, Leg다. 좌우는 Left와 Right를 앞에 붙인다.
- 뼈 이름은 그대로 유지한다. 익숙한 이름도 계층이 맞지 않으면 중단한다.
- 몸체는 연결된 역할 수와 정점 수 순으로 찾는다. 몸체가 여러 조각이면 보정할 메시 하나를 명시한다.
- 몸체와 의상은 스킨이 있는 서로 다른 메시여야 한다. 옷 이름으로 찾지 못하면 직접 지정한다. 빈 배열을 쓰면 밀착을 생략한다.
- 밀착은 가까운 정점만 옮긴다. 한 번에 키의 0.3%까지만 옮긴다. 헐렁한 옷이나 단단한 장식은 목록에서 뺀다.
- 관절 가중치는 선택한 몸체에만 적용한다. 동작이 없거나 측정량이 한도를 넘으면 섞지 않는다.
- 달리기 보정은 양팔이 위팔, 아래팔, 손 순으로 직접 연결된 쿼터니언 리그에 적용한다. 동작 후보가 여러 개면 run을 지정한다.

## 명령줄 실행

```sh
blender -b --factory-startup --disable-autoexec --python-exit-code 1 -P skills/asset-3d-pipeline/scripts/courier_workbench/worker.py -- --profile humanoid --source model.glb --dest out/model-review --mode full
```

선택 인자는 `--mapping roles.json`, `--godot <실행파일>`, `--arm-mm 15`, `--width 1.02`다.
`--mode original`은 체형과 의상, 관절 보정을 생략한다. 팔 보정값은 별도로 0을 준다.
CLI는 기존 호출과 호환되도록 프로필을 생략하면 자동 판별한다.

## 검수 범위

편집 파일은 `character.blend`, 게임 파일은 `character.glb`다.
GLB는 메시, 스킨, 뼈, 표정 타깃 수와 이름 있는 클립의 누락을 확인한다.
FBX는 Blender로 읽은 뒤 출력 수를 비교한다. 외부 텍스처가 빠졌다면 경로부터 복구한다.
Godot은 내보낸 GLB를 별도 프로젝트에서 읽는다. 클립마다 31곳의 뼈 좌표를 확인한다.
STATIC은 동작 없는 정적 반입이다. REVIEW는 뼈 움직임을 확인하지 못한 동작이 있다는 뜻이다.

손 교차 검사는 손과 몸통, 지정한 의상의 표면만 비교한다.
동작마다 최대 32곳을 표본으로 고른다. 표본 사이의 교차와 옷 안쪽은 놓칠 수 있다.
정지 자세 하나로 품질을 판정하지 않는다.
여러 뼈대, 리그 없는 원화, 사족 보행, 복잡한 제어 리그는 지원 범위 밖이다.
