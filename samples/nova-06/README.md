# 노바 06 · 세 방향 원화와 보정 도구

[원화](nova.png) · [작업 메모](../../docs/art/3d-character-current-memory.md) · [이전 모델](../nova-05/README.md)

![노바 정면과 측면, 뒷모습](nova.png)

## 공유 범위

GPT로 만든 원화와 직접 작성한 보정 코드, 비교 화면을 공유한다.
실험에 쓴 [Hunyuan3D-2mini 약관](https://huggingface.co/tencent/Hunyuan3D-2mini/blob/main/LICENSE)의 제1조 l항은 한국을 허용 지역에서 제외한다.
제5조 c항은 출력물과 결과에도 지역 제한을 둔다.
추가 API 결제 없이 실행했어도 한국에서 계속 쓸 수 있다는 뜻은 아니다.
따라서 생성 메시와 렌더, 모델 가중치는 이 샘플에 넣지 않았다.
내부 연구용 리그와 동작도 제외했다.

## 비교 화면 열기

저장소 루트에서 아래 명령을 실행한다.
원화는 바로 볼 수 있다. 동작 비교에는 별도로 준비한 GLB 두 개가 필요하다.
사용 권한을 확인한 파일만 이 폴더에 둔다.
이전 모델 이름은 `before.glb`, 새 모델 이름은 `after.glb`다.

```sh
npm ci --ignore-scripts
python -m http.server 58656 --bind 127.0.0.1 --directory .
```

[비교 화면](http://127.0.0.1:58656/samples/nova-06/)에서 두 모델 비교를 누른다.
드래그로 돌리고 휠로 확대한다.

두 모델에서 대기·걷기·달리기·공격·피격 클립의 이름은
각각 `Idle`, `Walk`, `Run`, `Attack`, `Hit`로 시작해야 한다.
같은 길이의 동작을 같은 시점에서 비교한다.

## 제작 코드의 입력

원화 크기와 관절 위치를 노바에 맞춘 예제다.
별도의 작업 폴더에 코드와 `nova.png`를 복사한다.
원본과 결과 폴더를 분리한다.
일반 캐릭터에는 [사람형 보정 도구](../../skills/asset-3d-pipeline/references/character-workbench.md)를 먼저 쓴다.

- Python 3.12에서 NumPy, SciPy, Pillow, trimesh 5.2.5와 fast-simplification 0.2.0을 썼다.
- `score.py`는 같은 방향으로 정렬한 `raw416.ply`와 `raw932.ply`를 비교한다.
  두 이름은 실험 후보를 구분한다. 이 파일은 직접 준비한다.
  앞과 옆의 윤곽 겹침률을 비교하고 떨어진 조각도 센다.
- `python fit.py 932`는 두 번째 입력에 세 방향 원화를 입힐 좌표를 계산한다.
  팔과 허리의 가중치를 나눠 `bind.npz`에 저장한다.
- `build.py`는 Blender 5.3 백그라운드에서 실행한다.
  기존 70본, 장갑 두 개와 대기 동작이 있는 작업용 장면이 필요하다.
  장갑 외의 메시를 지우므로 반드시 사본을 쓴다.
- `qa.py`는 새 장면에서 실행한다. `--` 뒤에 대조용 GLB 경로를 넣는다.
  동작 트랙을 비교하고 반 프레임마다 손의 교차를 검사한다.
  손목을 감싸는 소매 끝은 집계에서 제외하므로 따로 확인한다.
- `export_static.py`는 `--` 뒤에 새 GLB 경로를 받는다.
  대기 자세의 32프레임에서 뼈와 애니메이션을 뺀다.

내부 장면 없이 원화만으로 같은 리깅과 동작을 재현할 수는 없다.
비교 화면은 미터 단위 모델을 사용한다.
목과 가슴에 `bip_neck`, `bip_spine02`가 필요하다.
양손에는 `bip_handL_base`, `bip_handL_middle01`와 오른손의 R 쌍이 필요하다.
