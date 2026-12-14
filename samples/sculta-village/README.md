# AFTERLIGHT 수정항

![수정항 도트 전경](../sculta-pixel/harbor.png)

저장소를 내려받고 아래 HTML 파일을 브라우저에서 연다.
첫 실행에는 설치나 API 키가 필요 없다. 마을을 둘러보려면 WebGL 2가 필요하다.

| 화면 | 열 파일 | 확인할 내용 |
|---|---|---|
| [도트와 3D 비교](../sculta-pixel/index.html) | `samples/sculta-pixel/index.html` | 같은 구도에서 도트 크기를 세 단계로 바꾼다 |
| [마을 원본](index.html) | `samples/sculta-village/index.html` | 광장과 시장을 지나 선착장까지 조명을 확인한다 |
| [소품 비교](../sculta-lab/index.html) | `samples/sculta-lab/index.html` | 네 소품을 8방향에서 비교한다 |

화면을 드래그하면 마을이 돌아간다. 휠로 확대하고 오른쪽 버튼을 누른 채 이동한다.
아래 메뉴를 누르면 전경, 수정 광장, 야시장, 선착장으로 시점이 바뀐다.
오른쪽 위 버튼으로 물결과 입자 움직임을 멈춘다.

![수정항 3D 전경](harbor.png)

## 마을을 만든 순서

1. Sculta로 벽돌 작업장, 가로등, 상자, 수정 동력원을 만들었다.
2. Blender에서 부품을 합치고 UV를 펼쳤다. [소품 검사 기록](../sculta-lab/README.md)에 겹친 창틀을 고친 과정을 남겼다.
3. [마을 조립 코드](build.mjs)에서 집 네 채와 작업장 두 채를 배치했다. 시계탑 뒤로 깃발이 잘려 전경 카메라의 중심을 높였다.
4. [브라우저 장면](view.js)에 물결과 반사, 굴뚝 연기를 넣었다. 조명과 그림자는 마을을 바라보는 방향에 맞춰 표시한다.
5. [도트 셰이더](../sculta-pixel/ink.js)에서 화면을 격자로 나누고 깊이 차이로 윤곽을 그렸다. [도트 검사 기록](../sculta-pixel/README.md)에 크기별 결과를 정리했다.

## 모델 편집

[GLB](harbor.glb)와 [Blender 파일](harbor.blend)은 정적 모델이다.
GLB는 미터 단위이고 Y축이 위다. 광장 지면을 높이 0으로 잡았다.
구역별로 메시를 합쳤다. 소품의 위치를 바꾸려면 조립 코드에서 수정한다.
배치와 소품 이름은 [manifest.json](manifest.json)에 있다.

주민 여덟 명은 고정 포즈다. 충돌체와 추가 LOD는 없다.
반사와 입자는 브라우저에서 재생한다. 엔진에서의 성능과 조명은 확인하지 않았다.

## 다시 만들기

아래 명령은 저장소 루트에서 실행한다.
HTML을 열어 보기만 한다면 이 단계는 건너뛴다.
제작 명령은 해당 샘플의 결과물을 다시 쓴다. 편집한 파일이 있으면 별도 작업 사본에서 실행한다.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd install --prefix .art-tools/sculta-village --ignore-scripts --no-audit --no-fund --save-exact esbuild@0.25.12
node samples/sculta-village/build.mjs
node samples/sculta-pixel/build.mjs
```

마을을 먼저 만든다. 도트 빌드가 마을의 GLB와 HTML에서 조명 정보를 읽는다.
Blender 파일을 새로 만들 때만 다음 명령을 실행한다.

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' -b --factory-startup --python-exit-code 3 --python samples/sculta-village/blender_check.py
```

## 검사

Chrome을 사용한다. 기본 설치 경로가 다르면 `CHROME_PATH`에 실행 파일 경로를 지정한다.
브라우저 검사는 같은 이름의 PNG를 다시 저장한다.

```powershell
node samples/sculta-lab/test-ui.mjs
node samples/sculta-village/test.mjs
node samples/sculta-pixel/test.mjs
node samples/sculta-pixel/verify.mjs
node skills/visual-qa/scripts/cvd-check.mjs samples/sculta-pixel/palette.json --pairs samples/sculta-pixel/pairs.json --image samples/sculta-pixel/harbor.png --out out/sculta-cvd
```

Blender에서 다시 읽은 모델과 브라우저 검사 결과다.

```text
Re-import OK 26 meshes 70570 triangles
offline local page, WebGL2, errors: 0
```

기준 커밋은 `5df9d9b`다. 이 샘플을 만든 로컬 변경분을 포함했다.
검토용 결과이며 실제 기기 성능과 사람 승인은 별도다.
