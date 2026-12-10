# 은발 전령의 첫 베기 검수

두 화면에서 같은 공격을 재생한다. **베기 모션**을 고르면 몸과 손의 회수 자세만 바뀐다. **손목 가중치**를 고르면 두 화면이 같은 클립을 재생한다.

## 실행

AFTERLIGHT의 `web` 작업본과 손목 보정 후보 GLB를 준비한다. 게임 작업본의 `web` 폴더에서 해당 프로젝트의 패키지를 설치한 뒤 데브팀 저장소 루트로 돌아온다. 아래 명령은 [설치 안내](../afterlight-weapon-grip/setup.md)에서 만든 Python 환경을 쓴다.

```powershell
$web = Read-Host 'AFTERLIGHT web 폴더의 전체 경로'
$wrist = Read-Host '손목 보정 후보 GLB의 전체 경로'
$py = (Resolve-Path .venv-afterlight/Scripts/python.exe).Path
node skills/asset-3d-pipeline/references/afterlight-hit-review/prepare.mjs --web "$web" --candidate "$wrist" --python "$py" --out out/rig-action-silver/impact-review
& $py -m http.server 4196 --bind 127.0.0.1 --directory out/rig-action-silver
```

브라우저에서 `http://127.0.0.1:4196/impact-review/`를 연다. 손목 보정 GLB가 없으면 [손목 후보 만들기](../combat-motion-review.md)에서 원본 캐릭터의 `RightForeArm`과 `RightHand`를 지정해 만든다. 배포 폴더 안에 세 모델, 상대역, 이펙트 시트, Three.js가 들어간다. 모션을 적용할 때는 `follow-through.glb` 안의 `AttackDot_FollowThrough` 클립을 고른다.

## 손목과 타격 읽기

- **손목**을 누르면 클립 0.65초로 이동한다. 주황색 선은 원본에서 아래팔과 손이 만나는 경계다. 두 모델의 같은 정점 쌍을 기본 자세와 비교한다. 1보다 작으면 눌렸고, 1보다 크면 늘어났다. 정점 순서나 기본 형태가 바뀐 모델은 비교할 수 없다. [손목 측정 모듈](../../scripts/wrist-strain.mjs)
- **검 접촉**은 공격 판정 구간에서 검이 상대의 몸통 판정 상자에 처음 닿은 표본이다. 상대는 전투 검수 씬의 `Hit` 클립을 쓰며, 피격 자세는 머리가 시작점에서 1mm 넘게 움직인 첫 표본이다. 첫 이펙트는 화면에 그릴 픽셀이 있는 첫 시트 프레임이다. 사거리 밖으로 옮기면 같은 입력으로 빗나가는 경우를 볼 수 있다. [타격 시점 측정 모듈](../../scripts/blade-contact-review.mjs)
- **베기 회수**를 누르면 클립 0.70초를 비교한다. 모션 후보는 접촉 다음부터 가슴·어깨·팔의 회전을 나눠 원래 회수 자세에 합류한다. 검끝 이동은 직전 표시 자세에서 잰 직선거리다. [보정에 쓴 관절과 시각](follow-through.json)
- 시간 눈금은 클립 기준이다. 이 씬은 공격을 2배속으로 재생하므로 클립 0.60초는 입력 후 0.30초다. 접촉 전후 그림을 누르면 양쪽 화면이 같은 프레임으로 이동한다.

## 결과를 다시 기록하기

`node verify.cjs <Playwright 모듈의 절대 경로> <검수 화면 주소> <증거 폴더> --frames`를 실행한다. Chrome에서 명중, 헛스윙, 역방향 탐색과 두 후보 전환을 검사한다. 프레임별 측정값은 `frames.json`, 검사 결과는 `checks.json`에 남긴다. 결과는 이 훈련 상대와 카메라에서 얻은 값이다.
