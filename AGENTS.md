# Game Dev Team for Codex

이 작업 공간은 GPT/Codex 모델이 게임 개발 역할 팀을 안정적으로 조율하도록 맞춘다.
Claude 전용 지시문은 참고만 하고, Codex에서는 이 파일과 `skills/`, `.codex-plugin/` 메타데이터를 우선한다.

## Codex에서 실제로 되는 것 (먼저 읽어라)

플러그인 컴포넌트 중 **Codex로 배포되는 건 스킬뿐이다.** 이걸 모르면 없는 기능을 있다고 가정한다.

| 컴포넌트 | Codex | 뜻 |
|---|---|---|
| **스킬 31개** (판정 도구 전부 포함) | **된다** | `.codex-plugin`이 `"skills": "./skills/"`로 배선. 아래 도구를 그대로 쓴다 |
| 역할 에이전트 6개 | **안 된다** | Codex 커스텀 에이전트는 TOML이고 플러그인 배포가 미지원이다. `## 역할`은 **메인 세션이 직접 지키는 규칙**으로 읽어라 |
| 훅 4종 | **일부** | 실행은 된다(0.46.2부터 셸 무관 명령). 매처가 Claude 도구 이름 기준이라 Codex 에서 어떤 훅이 실제로 걸리는지는 미확인 - 아래 수동 절차를 계속 지킨다 |
| `/gate` 커맨드 | **안 된다** | 게이트 판정은 이 파일의 `## 게이트`를 보고 손으로 한다 |

**훅이 없다는 게 실무에서 뜻하는 것 세 가지:**
1. **`docs/pipeline/state.json`이 자동 주입되지 않는다.** 작업 시작 전에 직접 읽어 `openGates`를
   확인한다. 안 읽으면 열린 게이트를 모른 채 진행한다.
2. **밸런스 하드코딩 경고가 안 뜬다.** 수치를 데이터 테이블로 분리하는 건 스스로 지켜야 한다.
3. **감사 로그(`audit.log`)가 안 쌓인다.** 무엇을 했는지는 **완료 보고가 유일한 기록**이다.

Claude Code 세션과 병행한다면 파일 소유권 계약을 먼저 확인한다 → `ORCHESTRATION.md` §10.
특히 **`palette.json`·`VISUAL_DESIGN.md`·`state.json`은 정본이므로 양산 세션이 고치지 않는다.**

## 모델 라우팅
- 기본 모델: 현재 Codex 세션의 GPT/Codex 계열 기본 모델.
- 장기 구현, 설계 검토, 게이트 판정: 높은 추론 설정을 사용한다.
- 단순 정리, 릴리즈 노트, 파이프라인 브리핑: 중간 추론 설정을 사용한다.
- 역할 파일의 `model:` 값은 로더 호환성을 위해 `inherit`로 둔다.
- GPT 계열 라우팅은 이 문서에서 관리한다. 깊은 판단/장기 구현은 높은 추론 설정, 일반 실행/검증은 중간 추론 설정을 사용한다.

## 오케스트레이션

- 세션 재개 시 `node <플러그인>/scripts/team-work.mjs brief --project <프로젝트>`로 로컬 작업 기록과 열린 게이트·검수 피드백을 함께 읽는다. 원장 없음/손상은 미확인으로 남긴다.
- 연결한 프로젝트에서 새 작업을 시작할 때는 `brief`에 `--focus "작업 주제"`를 붙인다. `personal`의 출처와 누락 사유를 확인한다. 취향과 교훈은 참고만 하며 스킬 초안은 사람 검토 전까지 적용하지 않는다. [개인 기록 안내](scripts/team-personal.md)
- 장기 작업은 `add`로 등록하고 중단 전 `checkpoint`, 역할을 바꿀 때 `handoff`, 검증 뒤 `evidence`를 기록한다. 사용법: `scripts/team-work.md`. 기존 검증 도구를 실행한 원시 자료를 첨부하며 첨부만으로 통과를 주장하지 않는다.
- 기존 작업 원장 변경에는 brief에서 읽은 `work.revision`을 `--revision`으로 전달한다. 충돌하면 최신 번호만 자동 재주입하지 말고 변경된 지시부터 읽는다. 실험 폴더는 정본·공용 스킬과 분리한다. 담당 범위: `scripts/team-architecture.md`.
- `done`은 담당 작업 완료 기록일 뿐 사람 승인이나 게이트 통과가 아니다. 교훈은 `lesson` 제안으로 남기고 공통 규칙은 기존 review-loop의 사람 승인 기록만 재사용한다.
- 최종 권위자는 항상 사람이다.
- 메인 세션은 허브 역할을 한다. 역할 에이전트 결과를 모아 다음 단계로 넘기고, 게이트마다 사람 승인을 받는다.
- 사람과 여러 턴 왕복해야 하는 `concept-discovery`는 메인 세션이 직접 진행한다.
- 구현 전에는 기획 게이트와 게임성 지표가 있어야 한다.

## 역할
- `pm`: 태스크 분해, 우선순위, 진행 현황.
- `game-designer`: core 기획, 밸런스, 게임성 성공 지표, `balance-sim` 해석.
- `developer`: 프로토타입, 본구현, 헤드리스 시뮬 하네스, 엔진 통합.
- `qa`: 정확성 검증, 회귀, 코드 리뷰. 재미/밸런스 판정은 하지 않는다.
- `artist`: 비주얼 방향, UI 톤, 에셋 파이프라인, 시각 QA, 연출 디렉션.
- `meta-economy-designer`: core 통과 후 성장, 수익화, 리텐션, 경제 검증.

## 게이트
- 게이트 모드: lean(기본, 코어 확정·게임성 검증·머지) / full(전 게이트 — 정식·출시 준비 시 명시 선택) / solo(게이트 없음, 잼·실험 — 사람이 명시 선택 시). 프로젝트 AGENTS.md에 기록.
- 게이트 통과 이력·현재 단계는 프로젝트 루트 `PIPELINE_STATE.md`에 기록한다.
- 진행 중인 프로젝트 온보딩 시: 현재 상태를 진단해 올바른 단계로 중간 진입, 충족된 게이트는 근거와 함께 백필. ⓪부터 재시작하지 않는다.
- 0→1 코어 확정.
- 1→2 기획 게이트: 근거 없는 수치 0, 미결 명시, 핵심 수치 공란 0, 게임성 지표 정의.
- 3↔4 통과는 사람 플레이와 사람 승인으로 정한다. 자동 검사는 논리적 클리어 가능성뿐이다. 밸런스 시뮬은 요청형이다. 사람 플레이 기록 이후 시뮬 2회까지 허용한다.
- 5→6 본구현 후 정확성 QA.
- 재미 통과 후에만 메타 경제/수익화 트랙으로 이동한다.

## 검증 도구 (게이트 근거를 만드는 곳)

- 다른 PC의 3D 검사는 `node scripts/run-tests.mjs --motion --report out/motion-checks.json`으로 실행한다. Three.js 장착과 Blender 접지의 통과·실패·미실행 수를 각각 확인한다.
- 은발 전령의 달리기·연타·장비 교체는 `node scripts/courier-replay.mjs --review out/rig-action-silver`로 비교한다. 첫 상태 차이와 첫 자세 차이를 각각 기록한다. [재생·녹화 안내](skills/asset-3d-pipeline/references/afterlight-weapon-grip/combat-replay.md)
- 기획 수치가 바뀌면 `skills/gdd-completeness-checker/scripts/trace-impact.mjs`로 영향표를 확인한다. 재검토 대상으로 나온 파일과 QA 사례를 바탕으로 해당 검사를 다시 실행한다. [영향표 사용법](skills/gdd-completeness-checker/references/qa-trace.md)

**하네스를 처음부터 만들지 마라.** 스캐폴드가 계약만 프로젝트에 남기고 나머지를 다 가져간다.
전부 종료 코드를 낸다: `0` 충족 / `1` 미달 / `3` 측정 불가.

### 클리어 가능성 검사 (3↔4 자동 검사)
```bash
node skills/balance-sim/scripts/clearability-check.mjs sim/clearability.mjs --out clear-out
node skills/playtest-capture/scripts/playfeel.mjs record --felt "실제 사람 피드백"
node skills/playtest-capture/scripts/playfeel.mjs log
```
- 공급·필수 소비량 합계, 잠금 도달성, 순서 제약을 검사한다. 어댑터는 실제 게임 데이터를 읽는다. 미제공 축과 잘못된 매핑을 통과로 숨기지 않는다.
- 사람 플레이 뒤 2회 예산은 `run.mjs`가 직접 확인한다. `playfeel.md`가 없는 프로젝트는 예산 검사를 쓰지 않는다. 중단된 실행도 1회를 소비한다.
- 사람 피드백을 지어내지 않는다. 기록 성공은 게이트 승인이나 충분한 표본을 뜻하지 않는다.

### 요청형 밸런스 측정 (봇 기준)
```bash
node skills/balance-sim/scripts/sim-scaffold.mjs --out sim   # sim/ 골격 생성 (10파일, 자기완결적)
node sim/run.mjs --seed 42 --runs auto --margin 0.02          # 목표 오차에서 판수 역산
node sim/run.mjs --seed 42 --runs 1000 --ab damageMax=25      # 공통 난수 A/B
node sim/curve-check.mjs sim-out/results.json                 # 난이도 곡선 판정
```
- 프로젝트가 구현할 건 `sim/game.mjs`의 `simulateRun` 하나다. 시드·배치·집계·신뢰구간·판정·
  리포트·커밋 스탬핑은 스캐폴드가 한다 — **손으로 적을 칸이 없는 게 요점이다.**
- `game.mjs`의 `PLACEHOLDER`가 `true`인 동안 판정은 무조건 `측정 불가`(exit 3)로 강제된다.
  자리표시자가 만든 숫자를 미달로 보고하면 기획이 멀쩡한 밸런스를 흔든다.
- **판정은 점추정이 아니라 95% 구간으로 한다.** 목표 35~55%에서 100판의 52%는 구간이 42~62%라
  측정 불가다. 같은 52%를 1000판에서 얻으면 49~55%로 좁아져 충족이 된다.
- 난수는 인자로 받은 `rng`만 쓴다. `Math.random()`을 한 군데라도 부르면 재현이 깨진다.

### 사람 플레이테스트 (3↔4 게이트의 판단 근거)
```bash
node skills/playtest-capture/scripts/funnel-report.mjs <events.jsonl> --steps steps.json
```
- 봇은 승률·픽률·난이도 곡선을 재지만 **첫 인상·이해 실패·학습 곡선은 구조적으로 못 잰다.**
  봇 승률 ≠ 사람 승률이다(봇은 규칙을 알고 시작한다).
- RITE 루프: 3명 → **수정** → 3명. 회차 사이에 안 고치면 RITE가 아니다.
- **표본 수를 반드시 밝힌다.** 발견률은 문제와 참가자 구성에 따라 달라져 인원만으로 보장할 수 없다.
  문제가 발견되지 않아도 문제가 없다는 뜻은 아니다. 1명은 통과가 아니라 측정 불가다.
- FTUE는 **평균이 아니라 단계 퍼널**로 본다. 세션1→2 전환이 D1 리텐션의 선행지표다.
- 설문은 새로 만들지 말고 GEQ/PENS 중 골라 **어느 척도인지 적는다**. 자작 설문은 비교가 안 된다.
- 상세: `skills/playtest-capture/references/session-protocol.md`·`ftue-telemetry.md`

### 경제 검증 (8→9 게이트, core 통과 후에만)
```bash
node skills/econ-sim/scripts/econ-scaffold.mjs --out econ-sim
node econ-sim/econ-run.mjs --seed 7 --cohort 10000 --days 30
```
- **평균 1명을 시뮬하지 않는다.** 무과금/소과금/하이브리드/고래를 따로 돌려야 "무과금도 완주
  가능한가"에 답할 수 있다. 평균으로 뭉개면 격차가 사라지고 그게 판정 대상이다.
- 자동 판정: 무과금 완주율·완주 소요 일수(완주자 0이면 페이월)·진행 막힘 비율·
  **페이투윈 격차**(최다 과금 진행도 ÷ 무과금)·D1 리텐션·재화 수지.
- **컴플라이언스와 다크패턴은 시뮬로 판정되지 않는다.** 확률 공개(한국 등 법적 의무)·미성년
  지출 보호는 사람이 확인하고, 출시 전 실제 법률 검토가 필요하다.
- 페르소나 파라미터는 **가정**이다. 하네스는 그 가정의 타당성을 검증하지 못한다.

### 연출 (P1·P2 게이트) — 도구 2종
```bash
# 연출 상수 감사 — 논리 모순·예산 초과·접근성 누락
node skills/polish/scripts/feel-audit.mjs <feel.json>

# 광과민성 플래시 안전 판정 — **안전 게이트**
node skills/polish/scripts/flash-check.mjs <fx manifest.json>
node skills/polish/scripts/flash-check.mjs <프레임폴더> --fps 30 --loop
```
- 연출 상수는 `feel.json` 한 곳에 모은다(뼈대: `art-direction/references/starter-kit/feel.json`).
  코드에 숫자를 따로 박아두면 감사가 장식이 된다.
- `feel-audit`의 **미달**은 취향이 아니라 틀린 것이다 — 무게역전(강한 쪽이 더 약함) ·
  예산초과(피드백이 액션 간격을 넘어 다음 입력이 묻힘) · 접근성(모션 감소 경로 없음).
  **경고**는 업계 관행 이탈이라 게이트를 막지 않는다 — 이유를 한 줄 적으면 된다.
- `flash-check`는 **WCAG 2.3.1**(1초 안 3회 초과 금지) 판정이다. 광과민성 발작은 실제로
  사람을 해치고 콘솔 심의도 같은 종류를 본다 — **미달은 출하 차단 사유로 다룬다.**
  `조건부`는 면적이 25% 이하라 화면 크기에 따라 면제될 수 있다는 뜻이고, 그 판단은 사람이 한다.
- **"느낌이 좋은가"는 두 도구 다 판정하지 않는다.** 사람 사인오프가 P1·P2 게이트의 본체다.

### 기획 게이트 (1→2)
`gdd-completeness-checker` 스킬로 검수한다. 수치 근거 등급·미결·지표 정의 외에 세 가지를 본다:
- 기획 표에서 `node skills/gdd-completeness-checker/scripts/trace-draft.mjs <기획.md> <trace.json>`으로 검토용 초안을 만들고, `node skills/gdd-completeness-checker/scripts/trace-check.mjs <trace.json>`으로 정본 행과 QA 기록의 연결을 확인한다. 0은 기록 연결 충족, 1은 근거가 연결된 실패 기록, 3은 미실행·누락·재검토다. 테스트 실행이나 증거 진위를 대신하지 않는다.
- **필러 ↔ 기능 추적성**: 필러 3~4개, 모든 기능이 최소 1개 필러에 걸려야 한다.
  어떤 필러도 지지하지 않는 기능은 컷 후보다 — **필러는 기능을 거절하는 도구다.**
- **컷 규칙**: 일정이 밀렸을 때 버릴 순서가 미리 정해져 있나.
- **문서 비대함**: 빠진 것만 보면 절반이다. 주 단위로 갱신 가능한 분량인가, 이중 관리는 없나.

## 아트 게이트
- 아트 제작 전 `VISUAL_DESIGN.md` 또는 동등한 시각 기준을 만든다.
- 에셋은 stable ID, 승인 상태, 출처/라이선스, 최종 파일 경로를 manifest에 남긴다.
- 스프라이트는 seed frame 승인 후 시트/스트립으로 만들고, 프레임 크기·피벗·baseline을 통일한다.
- UI 아트는 HUD, 버튼, 카드, 아이콘, 상태/피해 숫자의 상태별 변형과 작은 화면 가독성을 확인한다.
- 3D 에셋은 scale, pivot, material name, collision proxy, LOD/export format을 엔진 반영 전에 확인한다.
- 리타깃·리깅·가중치·줄이기·굽기·임포트 설정처럼 방법이 여러 개면 후보 2~3개를 같은 조건으로 돌려 같은 지표 표로 비교한다. 시작 전에 `lessons/`를 읽고, 끝나면 교훈을 남긴다. 절차: [`skills/asset-3d-pipeline/references/propose-probe-compose.md`](skills/asset-3d-pipeline/references/propose-probe-compose.md)
- visual-qa는 실제 게임 화면, 가장 작은 목표 화면, 바쁜 전투/상태 화면에서 증거를 남긴다.

## 아트 트랙 운용 (Codex에 가장 잘 맞는 구간)

**규격화·판정 도구는 의존성 0의 결정론적 Node 스크립트다.** ComfyUI 생성 도구는 실행 중인 서버와 설치 모델에 의존하므로 사전 검사를 거친다. 손으로 묘사하지 말고 도구를 써라.

### 생성
```bash
# UI 스프라이트 (버튼·패널·프레임·바) — 9-slice 보더까지 든 PNG + manifest
node skills/ui-art-system/scripts/ui-kit-gen.mjs <ui-spec.json> --out out
# 외부 아이콘 원본·PNG·출처를 concept 상태로 반입
node skills/ui-art-system/scripts/icon-import.mjs <icons.json> --out out
# 이펙트 시퀀스 + 스트립 시트
node skills/fx-art-system/scripts/fx-gen.mjs <fx-spec.json> --out out
# 2D·3D 공통 제작과 규격 검사 — 실제 엔진·사람 승인은 별도
node skills/fx-art-system/scripts/fx-build.mjs <fx-pipeline-spec.json> --out fx-v1
node skills/fx-art-system/scripts/fx-check.mjs fx-v1/manifest.json --out fx-v1-qa
# 스프라이트 정규화·컷아웃·아틀라스 (char-art-system 에 모여 있다)
node skills/char-art-system/scripts/sprite-normalize.mjs frames --out normalized
node skills/char-art-system/scripts/cutout.mjs <폴더> --out cut
node skills/char-art-system/scripts/atlas-pack.mjs normalized --out atlas.png --trim
# ComfyUI API 그래프의 노드·모델 선택지 검증. 모델 해시는 manifest를 준 경우에만 확인
node skills/char-art-system/scripts/comfy-preflight.mjs <graph.api.json> --model-manifest <models.json> --model-root <ComfyUI-root>
node skills/char-art-system/scripts/comfy-run.mjs <graph.api.json> --out out --seed 42 --model-manifest <models.json> --model-root <ComfyUI-root>
```
출발 스펙은 `skills/art-direction/references/starter-kit/`에 있다(`ui-spec.json`·`fx-spec.json`).
**색은 `@group.key` 토큰만 쓴다.** hex를 스펙에 박으면 `palette.json`이 정본이 아니게 된다.

### 레퍼런스 측정 (감으로 정하지 않는다)
```bash
node skills/art-direction/scripts/ref-classify.mjs <폴더> --out classify --sort sorted
node skills/art-direction/scripts/contact-sheet.mjs sorted --out sheet.png
node skills/art-direction/scripts/ref-analyze.mjs sorted/<라벨> --out ref-analysis   # -> profile.json
node skills/art-direction/scripts/style-score.mjs <생성폴더> --profile ref-analysis/profile.json \
  --palette <palette.json> --pass 70
```
`ref-classify`를 건너뛰면 "이 게임의 그림"이 아니라 "리소스 폴더 평균"이 나온다.

### 판정 — **한 명령으로 모은다** (공동 컨트롤 표면)
```bash
node scripts/art-gate.mjs --init            # 프로젝트에 art-gate.json 생성 (커밋한다)
node scripts/art-gate.mjs --out art-out     # CVD·오버플로·회귀·규격·예산 한 번에
```
Claude Code 세션과 **같은 명령**이다. 리포트에 어느 하네스에서 돌렸는지와 대상 커밋이 박히므로
두 세션의 판정을 비교할 수 있다. 종료 코드 0 충족 / 1 미달 / 3 측정 불가.

**작업 시작 전에 한 번 돌려라.** 남이 깨놓은 걸 내가 깬 것으로 오해하지 않으려면 그게 먼저다.
그리고 `state.json` 의 `openGates` 를 직접 읽어라 — Codex 는 자동 주입이 없다.

개별 도구를 따로 돌릴 수도 있다:

### 스프라이트 정합성 판정
```bash
node skills/sprite-pipeline/scripts/sprite-qa.mjs <프레임폴더> [--atlas atlas.json] [--aerial]
node skills/sprite-pipeline/scripts/motion-qa.mjs <프레임폴더> --gait walk --out motion-out
```
`sprite-normalize`·`atlas-pack`은 **만드는** 도구고 이건 **판정하는** 도구다.
- **측정 불가**: 빈 피사체·배경 부족·캔버스 크기 혼합·읽기 실패. 문제 프레임을 빼고 계산하지 않는다.
- **미달**: **정체성 드리프트**(프레임 간 색 분포 — 이 축의 1번 위험) · 형태 드리프트 · 아틀라스 점유율
- 잘림 의심은 경고만 낸다. `--tight-crop`은 지정한 방향에 모든 프레임이 닿을 때만 면제한다.
- `motion-qa`는 관찰 전용이다. `liftRange`는 하단 윤곽 변화량이며 발 들기·품질 점수가 아니다. exit 0은 관찰 완료, exit 3은 측정 불가다. 자동 차단이나 등급 승격은 없다.
- **경고**: 떨림 · baseline 산포 · 알파 품질(고아 섬·구멍·프린지) · 축소 판독성.
  동작 종류에 따라 정상이다 — 점프는 baseline이 움직이고 던진 무기는 덩어리가 떨어져 있다.
- 떨림은 무게중심 **2차 차분**으로 본다(1차=속도는 걷기에서도 크다). 절대 px가 아니라
  스프라이트 최소변 대비 비율 + 중위값 대비 이상치 배수를 같이 본다.
- **애니메이션 타이밍은 여기서 판정하지 않는다** → `polish`의 `feel-audit`.

### 캐스트 구분 판정 — `sprite-qa` 와 **반대 질문**
```bash
node skills/visual-qa/scripts/cast-distinct.mjs <캐릭터폴더> [--size 48] [--sizes a.json] [--cvd]
```
`sprite-qa` 는 한 캐릭터의 프레임이 서로 **같은가**를 보고, 이건 서로 다른 캐릭터가 **다른가**를 본다.
적·아군을 여러 종 만들면 반드시 돌려라 — 원본 512px 에서는 다 달라 보인다.
- **게임 크기로 잰다.** 화면에 실제로 그려지는 크기(39~56px)로 줄여야 판별력이 나온다.
  축소하면 세부가 사라지고 **색과 실루엣만** 남는다
- 두 축 중 **하나만 통과해도 구분된다**: 색(축소본 대표색 Lab dE) 또는 형태(실루엣 IoU).
  색이 같아도 실루엣이 다르면 사람은 알아본다
- `--cvd` 로 색각이상 4종에서도 잰다. 색에만 기댄 구분은 여기서 무너진다

### 도트(픽셀아트) — 모델 바깥에서 격자·팔레트·알파를 강제한다
**맨** 확산 모델은 도트를 못 만든다 — VAE 가 연속 RGB 를 뱉어 색이 10만 개 넘고 경계가 부드럽다.
**픽셀아트 LoRA 를 끼우면 만든다**(`nerijs/pixel-art-xl`, 무료, 2026-10-02 실측).
LoRA 출력도 격자는 아니므로 축소·양자화는 그대로 필요하다 — 달라지는 건 **원본 구조가 도트
모양이라 축소해도 살아남는다**는 점이다. LoRA 없이 일러스트를 줄이면 48px 에서 얼굴이 6x6 이라 뭉갠다.
```bash
# 변환: 알파 이진화 -> 알파 가중 축소 -> Lab k-means -> 외톨이 정리 (순서를 바꾸지 마라)
node skills/char-art-system/scripts/pixel-quantize.mjs <입력> --cell 48 --colors 24 --clean 2
# 판정: 0 충족 / 1 미달 / 3 측정 불가
node skills/char-art-system/scripts/pixel-contract.mjs <스프라이트|폴더> [--cell 48]
```
- 순서를 바꾸면 반투명 테두리 색이 본체에 섞여 탁해진다. `--clean 2` 가 레퍼런스 대역
- **하드 게이트와 화풍 지표를 섞지 마라**: 미달 사유는 색 수·반투명 비율뿐이다.
  외톨이·평평 픽셀은 **보고만** 한다 — 도트 전용 모델 출력(외톨이 21~26%)과
  축소한 일러스트(36.5%)가 종이 한 장 차이라 이 지표로는 못 가른다
- 팔레트는 프레임이 아니라 **시트 속성**이다(후면 컷이 14색인 건 정상)
- `cutout --binary-alpha` · `walk-composite --nearest` 를 같이 써라 —
  `--feather 0` 만으로는 반투명이 1.1% 남고, 선형 보간은 없던 색을 만들어 팔레트를 깬다

### 화풍 통일 — 팔레트는 캐스트 단위로 강제한다
`pixel-quantize` 는 **이미지마다** 자기 색을 뽑는다(팔레트 입력이 없다). 그래서 주인공·적·보스가
전부 다른 24색이 되고 나란히 놓으면 결이 다르다. 이게 "화풍이 갈린다"의 기계적 원인이다.
```bash
# 팔레트 고르기: Lospec 후보들의 적합도 순위 (0 정상 / 2 입력 오류 / 3 네트워크 등 측정 불가)
node skills/char-art-system/scripts/palette-fetch.mjs --match <캐스트폴더> --out-dir cand
node skills/char-art-system/scripts/palette-fetch.mjs --slug endesga-32 --out pal.json
# 강제 + 자기 검사: 0 통과 / 1 미달
node skills/char-art-system/scripts/palette-force.mjs <캐스트폴더> --out forced --colors 24 --apply
```
- **순위 1등이 정답이 아니다.** 평균 dE 가 낮다 = 원본과 가깝다이지 "도트로 더 낫다"가 아니다.
  실측: dE 1위 `vinik24` 를 먹였더니 얼굴이 초록빛으로 뜨고 장화가 분홍으로 돌았다
- **`pixel-contract` 는 그림이 남았는지 안 본다.** 색과 알파만 본다 — 캐릭터가 사라진 결과가
  "31색·반투명 0%" 로 통과할 뻔했다. `palette-force --verify-only`(실루엣·dE)를 같이 돌려라
- `--apply`(Node, Lab)와 Aseprite(RGB)는 **같은 작업이 아니다**. 같은 팔레트에서 픽셀 29% 가 다르다

### 보정 규칙은 레퍼런스에서 재서 뽑는다
```bash
node skills/char-art-system/scripts/dot-rules.mjs <레퍼런스폴더> --sample 800 --out rules.json
node skills/char-art-system/scripts/dot-rules.mjs <우리결과> --against rules.json
```
계약이 안 보는 축(계단 런렝스·외곽선·명암 단계)의 **분포**를 낸다. 게이트가 아니다.
- 상용 755장 실측: 계단 cv 0.52~0.89 · 외곽선 어두움 중앙값 **-0.012**(사실상 없음) · **색군 1~5**
- **색군은 한 장당 수치다.** 캐스트에 `--hues` 로 강제하면 캐릭터 고유색이 서로 끌려간다 —
  기사 파랑이 오거 보라로 빨려 들어가 얼굴이 뭉갰다(dE 4.5 로 낮은데 눈으로는 나빴다)

### 걷기 애니메이션 — 생성이 아니라 **코드 합성**
```bash
node skills/char-art-system/scripts/walk-composite.mjs <파츠폴더> --out dir --nearest
```
생성 모델 세 경로(i2i·비디오·프레임별)가 다 막혔고 코드 합성이 답이었다(REVIEW.md B-15).
파츠를 쪼개 스켈레톤으로 돌린다 — 프레임 간 정체성이 **구조적으로** 유지된다.

### 판정 도구 — **게이트 근거는 이 출력이다**
```bash
# 색각이상에서 색 신호가 살아 있나 (0 충족 / 1 미달)
node skills/visual-qa/scripts/cvd-check.mjs <palette.json>
node skills/visual-qa/scripts/cvd-check.mjs <palette.json> --image screen.png --out dir

# 텍스트가 슬롯에 들어가나 (0 충족 / 1 미달 / 3 측정 불가)
node skills/ui-art-system/scripts/pseudo-loc.mjs <strings.json> --spec <ui-spec.json>

# 재생성이 규격을 바꿨나 (0 충족·조건부 / 1 미달)
node skills/asset-pipeline/scripts/asset-baseline.mjs snap  <에셋폴더> --out baseline.json
node skills/asset-pipeline/scripts/asset-baseline.mjs check <에셋폴더> --baseline baseline.json

# 용량·텍스처 메모리 예산 (실서비스 출구 게이트)
node skills/asset-budget/scripts/scan-textures.mjs <경로>
```
- **팔레트를 고치거나 확정할 때마다 `cvd-check`를 돌린다.** 색각이상 구분은 눈으로 판정할 수 없다.
- 한국어는 **짧은** 언어다. 한국어로 폭을 맞추면 영어·독일어(+20~35%)에서 터진다 —
  `pseudo-loc`이 "영문이 원문보다 15% 이상 넓은 문자열"을 따로 뽑아준다.
- 에셋 재생성 전에 `snap`, 후에 `check`. 크기·피벗·9-slice가 바뀌면 엔진에서 정렬이 깨지는데
  눈으로는 안 보인다.

## 완료 보고 규칙 (훅이 없으므로 더 엄격하다)

### 사람 검수 공동 루프

Codex와 Claude Code가 만든 검토 대상은 `review-loop`로 프로젝트의 `.review-loop/`에 등록한다.
대화 메모리나 하네스별 별도 목록을 정본으로 쓰지 않는다.

```bash
node <플러그인>/skills/review-loop/scripts/review-loop.mjs summary --project <프로젝트>
node <플러그인>/skills/review-loop/scripts/review-loop.mjs serve --project <프로젝트> --port 4177
```

- 작업 시작 전 `summary`에서 `revise` 피드백과 활성 규칙을 읽는다.
- 산출물을 만든 쪽이 stable ID·버전·프리뷰·원본·QA 경로와 `--harness codex`를 등록한다.
- 사람의 `approve` 전에는 프로덕션 manifest로 승격하지 않는다.
- 한 번의 피드백은 해당 에셋 수정에만 쓴다. 반복 항목도 사람이 승격해야 공통 규칙이 된다.

Claude Code 세션은 하네스가 시드·판수·커밋을 출력에 박아준다. **Codex에는 그게 없어서 손으로
채워야 하고, 손으로 적는 칸이 늘면 위조 여지도 늘어난다.** 그래서 규칙을 좁힌다.

- **도구 출력을 그대로 붙인다. 요약해서 옮겨 적지 않는다.** 요약은 증거가 아니다.
- 판정 도구는 전부 종료 코드를 낸다: `0` 충족 / `1` 미달 / `3` 측정 불가.
  **`3`을 `1`로 보고하지 마라** — 미달은 기획으로, 측정 불가는 도구·표본으로 되돌아간다.
- 대상 커밋을 직접 적는다: `git rev-parse --short HEAD`. 없으면 다음 회차와 비교할 수 없다.
- 5섹션(주장·증거·기준·공백·잔여 위험)을 채운다. 상세는 `ORCHESTRATION.md` §5.
  **[공백]을 비우면 "전부 검증했다"는 주장이 된다.**
- 안 돌린 검증을 통과로 쓰지 않는다. 안 돌렸으면 판정이 아니라 미실행이다.

## 엔진 연동
- Unity 프로젝트는 Unity MCP가 연결되어 있으면 에디터 작업, 테스트, 빌드 확인에 활용한다.
- 자동 플레이/강화학습 기반 검증이 필요한 Unity 프로젝트는 Unity ML-Agents 도입을 검토한다.
- Godot, Unreal, Web 프로젝트는 먼저 로컬 실행/테스트 명령을 확인하고, MCP는 선택 확장으로 둔다.

## 작업 원칙
- 저장소 원본이나 원격 GitHub에 자동 반영하지 않는다.
- 밸런스 수치는 코드에 흩뿌리지 않고 데이터 객체나 테이블에 모은다.
- 전투/런 로직은 UI와 분리해 헤드리스 시뮬레이션이 가능하게 한다.
- 완료 보고는 실행, 테스트, 시뮬레이션 등 확인 가능한 근거와 함께 한다.
- **이 플러그인을 Codex에 설치·갱신하려면 손으로 복사하지 마라.** 번들 루트에서
  `sh ./install.sh` (또는 Windows `install.ps1`) 하나면 된다 — 하네스를 자동 감지한다.
  수동으로 한다면 마켓플레이스 이름은 **`game-dev-team-local`** 이다(레포명·플러그인명과 다르다):
  `codex plugin marketplace add <번들경로>` -> `codex plugin add game-dev-team@game-dev-team-local`.
  다른 하네스의 캐시(`~/.claude/plugins/cache/...`)를 복사하는 건 **금지다** — 그쪽이 더 오래된
  버전일 수 있다(실제로 18버전 뒤처진 0.16.0 을 복사하려던 적이 있다. REVIEW.md B-18).
- **설치본은 스냅샷이다.** 소스를 고치거나 push 해도 이미 설치된 프로젝트는 안 바뀌고
  아무도 알려주지 않는다(실측: project 스코프가 12버전 뒤처진 채 5일 방치 — 그동안
  `art-gate`·`cast-distinct`·`sprite-qa` 가 **없는** 플러그인을 쓰고 있었다).
  `node scripts/check-plugin-version.mjs --source .`로 하네스별 버전·배포 파일 해시를 확인한다. 0 로컬 소스와 일치 / 1 차이 / 3 측정 불가. 같은 버전이어도 누락·변경·추가 파일을 보고한다.
- 이 레포(플러그인 개발) 자체를 고쳤으면 `node scripts/validate-plugin.mjs`,
  CI(`.github/workflows/`)를 고쳤으면 `node scripts/ci-local.mjs`를 돌려라.
  후자는 워크플로를 **`bash -e`로** 실행한다 — 맨 `bash`로 재현하면 통과하는데
  CI에서는 죽는 부류가 있다(`; code=$?`, REVIEW.md B-13).

## Dooray 위키 문서 연결

로컬 문서를 정본으로 관리한다. 위키를 갱신하기 전에 기존 본문을 읽는다.

| 로컬 파일 | 부모 페이지 | 공유 페이지 |
|---|---|---|
| `docs/art/2d-pipeline-dooray-2026-11-12.md` | [0. AI 아트 연구](https://nhncorp.dooray.com/wiki/2668173571253827735/4417785114667292244) | [GPT 기반 2D 제작과 은발 액션](https://nhncorp.dooray.com/wiki/2668173571253827735/4464164626167386440) |
