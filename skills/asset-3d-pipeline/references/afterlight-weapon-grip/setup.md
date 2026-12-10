# 다른 PC에서 은발 전령의 무기 교체 실행하기

**무기 교체부터 시험하려면 Node.js와 이 저장소만 있으면 된다.** 아래 테스트는 작은 캐릭터 뼈대와 무기를 직접 만든다. 완성된 은발 전령의 동작은 GitHub에서 GIF로 바로 볼 수 있다. [무기 교체 GIF](https://github.com/macjoocan/game-dev-team_ver04/blob/main/samples/afterlight-courier/preview/weapon-swap.gif)

## 1. 새로 받은 폴더에서 무기 교체 시험하기

Node.js와 함께 설치되는 npm을 쓴다. GitHub Actions는 Node 20으로 검사한다. 설치 후 `package-lock.json`이 있는 저장소 또는 배포 ZIP의 최상위 폴더에서 실행한다. [Node.js 다운로드](https://nodejs.org/en/download) · [데브팀 저장소](https://github.com/macjoocan/game-dev-team_ver04)

```sh
node --version
npm ci
npm run test:grip
```

`npm ci`가 Three.js 0.186.1과 브라우저 검수 도구인 Playwright Core 1.65.2를 설치한다. 무기 교체 검사 14건이 모두 통과하면 손과 방패의 장착 위치, 장비 해제, 교체 실패 시 복구까지 확인한 것이다. PowerShell에서 `npm.ps1` 실행을 차단하면 `npm.cmd ci`와 `npm.cmd run test:grip`을 쓴다. [Three.js](https://github.com/mrdoob/three.js) · [무기 교체 테스트](../../tests/weapon-attachment.test.mjs)

## 2. 은발 전령의 손가락 동작 다시 굽기

Python 3.12 환경에서 NumPy와 SciPy로 GLB를 굽고 Pillow로 GIF를 만든다. 세 패키지의 버전은 설치 파일에 고정했다. [Python 다운로드](https://www.python.org/downloads/) · [설치 버전](requirements.txt)

**Windows PowerShell**

```powershell
py -3.12 -m venv .venv-afterlight
$py = (Resolve-Path .venv-afterlight/Scripts/python.exe).Path
& $py -m pip install -r skills/asset-3d-pipeline/references/afterlight-weapon-grip/requirements.txt
& $py -c "import numpy, scipy, PIL; print(numpy.__version__, scipy.__version__, PIL.__version__)"
```

**macOS와 Linux**

```sh
python3.12 -m venv .venv-afterlight
.venv-afterlight/bin/python -m pip install -r skills/asset-3d-pipeline/references/afterlight-weapon-grip/requirements.txt
.venv-afterlight/bin/python -c "import numpy, scipy, PIL; print(numpy.__version__, scipy.__version__, PIL.__version__)"
```

원본은 AFTERLIGHT 작업본의 `web/assets/afterlight-character-3d/v2-motion/final/courier-dot-motion.glb`다. 이 파일이 있으면 샘플의 두 명령으로 `finger-grip.glb`를 만들 수 있다. LIVE CARGO 모션의 재배포 권리는 미확인 상태여서 GitHub에는 보정값과 결과 GIF를 담았다. 다른 캐릭터를 쓰려면 그 캐릭터의 장착 뼈와 손잡이 마커를 지정한다. [은발 전령 재생성](https://github.com/macjoocan/game-dev-team_ver04/tree/main/samples/afterlight-courier#같은-glb-만들기) · [다른 캐릭터에 장착하기](README.md#게임에서-장비-바꾸기)

## 3. 브라우저에서 손과 무기 위치 검수하기

첫 베기 화면까지 재현하려면 AFTERLIGHT의 `web` 작업본과 손목 보정 후보 GLB도 준비한다. 준비 스크립트가 그 작업본의 상대역 GLB, 타격 이펙트 시트, 씬 설정, Three.js를 읽는다. `web`에 있는 잠금 파일에 맞춰 그 프로젝트의 의존성도 먼저 설치한다. [첫 베기 화면 준비](../afterlight-hit-review/README.md) · [손목 GLB 만들기](../combat-motion-review.md)

첫 베기 화면을 준비한 뒤 다음 명령을 저장소 루트에서 실행한다. 아래는 Windows 예시다. macOS와 Linux에서는 `& $py` 자리에 `.venv-afterlight/bin/python`을 쓴다.

```powershell
& $py skills/asset-3d-pipeline/references/afterlight-weapon-grip/prepare.py out/rig-action-silver
& $py -m http.server 4196 --bind 127.0.0.1 --directory out/rig-action-silver
```

브라우저에서 `http://127.0.0.1:4196/hand-bones/viewer.html`을 열고 검과 방패를 교체한다. 자동 검사까지 하려면 서버를 켜 둔 채 저장소 루트에서 두 번째 터미널을 연다. Playwright에 맞는 Chromium을 한 번 설치한 뒤 실행한다. [Playwright 브라우저 설치](https://playwright.dev/docs/browsers)

```sh
node node_modules/playwright-core/cli.js install chromium
node skills/asset-3d-pipeline/references/afterlight-weapon-grip/verify-viewer.cjs --url http://127.0.0.1:4196/hand-bones/viewer.html --assets out/rig-action-silver --out out/hand-viewer-evidence
```

Linux에서 시스템 라이브러리가 필요하면 설치 명령 끝의 `install chromium`을 `install --with-deps chromium`으로 바꾼다. 이미 설치한 Chrome을 쓰려면 검사 명령에 `--chrome`과 실행 파일 경로를 준다. 한글 GIF를 조립할 때는 맑은 고딕이나 Noto Sans CJK를 사용한다. 다른 경로의 글꼴은 `--font`와 `--bold-font`로 지정한다. [GIF 조립 도구](compose-evidence.py)

## 4. 뼈대와 가중치까지 작업할 때 쓰는 도구

| 작업 | 도구와 버전 | 설치와 확인 |
|---|---|---|
| Blender에서 뼈와 발 접지 검사 | Blender 5.3 | 설치한 뒤 GitHub에서 받은 전체 저장소에서 `python test/rig-contact.test.py`를 실행한다. `Ran 3 tests`와 `OK`를 확인한다. `SKIP`이 나오면 검사에 쓸 Blender를 찾지 못한 것이다. [Blender 다운로드](https://www.blender.org/download/) |
| 다른 뼈대로 동작 옮기기 | Toyxyz Blender Retargeter v0.4.38 | 릴리스의 애드온 ZIP을 푼다. `bake-toyxyz.py`의 `--addon`에 애드온의 `__init__.py`가 있는 폴더를 준다. [고정 릴리스](https://github.com/toyxyz/toyxyz-blender-retargeter/releases/tag/v0.4.38) · [실행 예제](../../scripts/bake-toyxyz.py) |
| 기존 팀 방식과 리타깃 결과 비교 | Levelscope Motion Remap 0.2.0 | GitHub에 보관한 ZIP과 사용 설명서를 함께 받는다. [플러그인 ZIP과 설명서](https://github.com/macjoocan/game-dev-team_ver04/tree/main/docs/art/motion-remap-0.2-2026-10-16) |
| 몸체의 가중치를 옷으로 옮기기 | RobustSkinWeightsTransferCode, libigl 2.5.1 | 아래 고정 커밋과 별도 Python 3.12 환경을 사용한다. [저자 코드](https://github.com/rin-23/RobustSkinWeightsTransferCode/tree/a60263c17f38625b98a62bea09c91f61f7b865f0) · [가중치 전사 실행 예제](../../scripts/transfer-skin-weights.py) |

가중치 전사 도구는 NumPy 1.26.4와 SciPy 1.12.0을 쓴다. Windows에서는 손가락 모션용 환경과 별도로 다음과 같이 준비한다. macOS와 Linux에서는 `python3.12`와 `.venv-weights/bin/python`을 사용한다.

```powershell
git clone https://github.com/rin-23/RobustSkinWeightsTransferCode.git .art-tools/RobustSkinWeightsTransferCode
git -C .art-tools/RobustSkinWeightsTransferCode checkout --detach a60263c17f38625b98a62bea09c91f61f7b865f0
py -3.12 -m venv .venv-weights
.venv-weights/Scripts/python.exe -m pip install numpy==1.26.4 scipy==1.12.0 libigl==2.5.1
.venv-weights/Scripts/python.exe -c "import igl, numpy, scipy; print(numpy.__version__, scipy.__version__)"
```

가중치 전사 명령의 `--python`에는 이 환경의 Python 실행 파일을, `--reference`에는 내려받은 저자 코드 폴더를 준다. [은발 전령 비교 결과](../lessons/2026-12-04-afterlight-courier.md)

## 이 PC에서 실행된 검사 확인

저장소나 설치 번들 루트에서 패키지를 설치한 뒤 실행한다.

```powershell
node scripts/run-tests.mjs --motion --report out/motion-checks.json
```

결과에는 Three.js 장착 검사와 Blender 접지·리그 검사가 따로 나온다. 각 항목의 `passed`, `failed`, `skipped`는 사례 수다. 한 묶음에서 일부만 실행하면 `partial`로 표시한다. Blender 실행 파일이 없으면 해당 사례를 미실행으로 남긴다. Python을 찾지 못하면 그 검사는 측정 불가로 표시한다. `PYTHON_BIN`, `BLENDER_BIN`으로 실행 파일을 지정할 수 있다.

모션 검사 종료 코드 0은 요청한 검사를 모두 실행해 통과한 경우다. 1은 검사 실패, 3은 미실행이나 환경 누락이다. 저장소 전체 검사는 선택 도구가 빠져도 나머지를 실행한다. 전체 검사에서도 미실행을 종료 코드에 반영하려면 `--require-all`을 쓴다. 검수용 모델이 있으면 실제 전투도 돌릴 수 있다. [3D 전투 재생 방법](combat-replay.md)
