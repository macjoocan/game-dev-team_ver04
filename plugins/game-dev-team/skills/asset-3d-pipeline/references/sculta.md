# Sculta로 정적 소품 만들기

건물이나 가로등처럼 모양을 수치로 정할 수 있는 소품에 쓴다.
기본 예제는 AFTERLIGHT 야간 작업장, 가로등, 상자, 결정이다.
조립식 원본과 UV를 펼친 모델을 따로 남긴다.

## Windows에서 준비하기

저장소 루트에서 PowerShell로 실행한다. Blender 5.3과 Node.js를 사용했다.
Sculta는 외부 도구로 설치한다. 패키지에 표시된 라이선스는 GPL-3.0-or-later다.

```powershell
npm.cmd install --prefix .art-tools/sculta --ignore-scripts --no-audit --no-fund --save-exact sculta-3d@0.4.6
python -m venv .art-tools/sculta/pixel
$py = '.art-tools/sculta/pixel/Scripts/python.exe'
& $py -m pip install --no-deps pixeloe==1.0.0
& $py -m pip install numpy pillow requests opencv-python-headless imageio-ffmpeg
& $py -m pip install torch --index-url https://download.pytorch.org/whl/cpu
if (!(Test-Path .art-tools/blender-skills)) { python scripts/setup-art-tools.py --only blender-skills }
```

이 설치는 PixelOE의 `legacy.pixelize`만 쓴다.
전체 패키지의 선택 기능과 다른 실행 경로는 검증하지 않았다.
검사 도구를 다른 곳에 설치했다면 검사할 때 `--checkout`으로 지정한다.

Codex에서 직접 호출하려면 먼저 `codex.cmd mcp list`로 등록 여부를 확인한다.
같은 이름의 서버가 없을 때만 다음 명령을 실행한다. 새 세션에서 도구 목록을 확인한다.

```powershell
$server = (Resolve-Path .art-tools/sculta/node_modules/sculta-3d/bin/sculta-mcp.mjs).Path
codex.cmd mcp add sculta -- node $server
```

## 제작과 검사

최종 GLB 검사는 `scripts/blender-prop-qa.py`가 맡는다.
소품마다 같은 이름의 메시를 다시 불러온다.

```powershell
$s = 'skills/asset-3d-pipeline/scripts'
$b = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
$py = '.art-tools/sculta/pixel/Scripts/python.exe'
$out = 'out/sculta-lab'
node "$s/sculta-props.mjs" --mcp --out $out --blender $b --python $py
if ($LASTEXITCODE -ne 0) { throw '소품 제작 중단' }
node "$s/sculta-verify.mjs" --out $out --blender $b
if ($LASTEXITCODE -ne 0) { throw '검사 로그와 qa.json 확인 필요' }
```

- `scripts/sculta-props.mjs`가 제작을 맡는다. `--pkg`로 sculta-3d 패키지 폴더를 지정할 수 있다.
- `scripts/sculta-mcp-check.mjs`는 `--mcp`를 지정하면 별도 표준 입출력 연결로 서버를 검사한다. CLI 제작은 Codex 등록 없이도 된다.
- `scripts/sculta-yard.mjs`가 예제 네 개를 만든다. 직접 쓴 파일은 `--recipes 폴더`로 넘긴다. 소문자로 시작하고 소문자, 숫자, 밑줄, 붙임표로만 구성한 이름에 `.sculta`를 붙인다. 소품 구성이 바뀌면 새 출력 폴더를 쓴다.
- `scripts/sculta-blender.py`는 별도 Blender에서 소품별로 부품을 합친다. UV를 펼치고 GLB와 8방향 투명 PNG를 내보낸다.
- `scripts/sculta-report.mjs`는 두 도트 시트와 원본 렌더를 읽는다. `index.html`에서 세 결과의 방향을 함께 돌려 본다. 각 소품의 96px 피벗은 루트 `manifest.json`의 `assets[].pivot`을 따른다.
- `scripts/sculta-verify.mjs`가 최종 GLB를 다시 연다. 두 시트의 색과 알파도 검사한다. `qa.json`에서 항목별 0은 충족, 1은 미달, 3은 측정 불가다. 실행 오류가 나면 해당 로그부터 확인한다.

시트 규격을 통과해도 얇은 선과 창틀은 직접 살핀다.
[작업장 검사 기록](lessons/2026-12-14-sculta.md)을 참고한다.
충돌체, 추가 LOD, 엔진 배치와 사람 승인은 별도로 진행한다.
