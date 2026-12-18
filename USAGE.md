# 사용법 (game-dev-team 플러그인 · Claude Code 중점, Codex 겸용)

## 기획·개발 대안 비교

"현재 방식과 대안 1~2개를 같은 과제·평가 기준으로 비교해줘"라고 요청한다. 공통 실행 도구와 기존 시뮬레이션·QA를 연결하는 [후보 비교 지침](skills/balance-sim/references/candidate-harness.md)을 따른다. workflow 실험은 메인 세션이 실제로 수행한 trace가 필요하며, 자동 모델 실행·자동 사람 승인은 제공하지 않는다.

게임 개발 역할 에이전트 팀을 어느 프로젝트에서든 재사용하기 위한 플러그인.
목적: **기획 → 게임성 검증 → 프로토타입**을 데이터 기반으로. 최종 권위자는 항상 사람(당신)이다.

## 개발팀 품질 점검

저장소 루트에서 실행한다. 네 검사는 프로젝트에서 필요할 때 선택한다. 공통 승인 게이트는 바뀌지 않는다.

- `node skills/review-loop/scripts/review-loop.mjs verify --project . --json`은 최신 버전의 누락·변경 경로와 해시를 표시한다. `--history`는 이전 버전까지 포함한다. 조회는 원장을 수정하지 않는다.
- `npm run qa:benchmark -- --repeat 5 --baseline <이전 소스 폴더>`는 신뢰하는 로컬 소스 두 벌에서 같은 원장·플레이 로그·UI 규격을 검사하고 실행별 시간과 성공 수를 낸다. `--trials 기록.json`에는 같은 task·inputHash·reviewer·rubric으로 수행한 plain, previous, current 세 variant의 행을 배열로 전달한다. 각 행에 trace 상대 경로, traceHash와 durationMs, tokens, rework, defects, firstApproval(참거짓), quality(1~5)를 넣는다. 해시는 SHA-256이다. 실제 기록이 없으면 모델 성능 비교는 비워 둔다.
- `node samples/genre-play/browser-check.mjs <새 폴더>`로 Web 샘플을 실행한다. `npm run qa:game -- <새 폴더>/quality.json --html`로 같은 폴더에 검수 화면을 만들고 플레이 후 저장한 의견은 `--feedback feedback.json`으로 읽는다. 0은 지정 범위 충족, 1은 실패 기록, 3은 근거 또는 사람 평가 누락이다. 샘플 시간은 추가 퍼즐의 자동 생성·실행 시간만 잰다.
- 다른 게임은 같은 quality.json 구조에 빌드 SHA-256, 플랫폼, 기능 지원 여부와 항목별 result(pass/fail)·file·sha256을 넣는다. scope가 release면 install·rollback과 추가 콘텐츠 제작 기록(production의 item·minutes·newCodeLines·manualSteps와 근거 파일)이 필요하다. save·background·update는 지원 시 점검한다. 실기기 결과와 사람 검수는 직접 기록한다.
- `npm ci`와 격리된 Python 3.14 환경에서 `python -m pip install -r scripts/qa-requirements.txt`로 준비한다. `npm run qa:env -- --strict --installed`는 Blender·Chrome·PixelFX와 두 하네스의 설치본까지 확인한다. 경로를 지정하려면 PYTHON_BIN, BLENDER_BIN, CHROME_PATH를 쓴다. `npm run qa:strict`는 건너뛴 테스트도 미확인으로 보고한다.

## 1. 설치 — 어느 게임 프로젝트에든 붙이기

Claude Code는 세 가지 경로가 있다. **팀에 배포할 거면 A, 플러그인을 직접 고치며 쓸 거면 B,
게임 레포에 못 박아 팀원 전원에게 적용하려면 C.** Codex는 D.
**팀원에게 그냥 나눠줄 거면 아래 0번(압축 번들)이 제일 간단하다** — 사외망이 막혀 GitHub에
못 붙는 환경에서도 된다.

### 0. 압축 번들 — 팀원 배포용 (설치 스크립트 동봉)
배포자가 번들을 만든다:
```powershell
.\scripts\make-bundle.ps1        # -> dist\game-dev-team-v<version>.zip
```
받은 사람은 계속 둘 폴더에 압축을 풀고 스크립트 하나만 실행한다:
```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\install.ps1   # Windows
sh ./install.sh                                                     # macOS/Linux
```
스크립트가 준비물 확인 → 같은 이름의 이전 등록 정리 → 마켓플레이스 등록 → 설치까지 한다.
**재실행이 곧 업데이트**이고(캐시 스냅샷을 다시 뜬다), `-Scope project|local`·`-Uninstall`을 받는다.
푼 폴더가 플러그인의 실제 소스이므로 지우거나 옮기면 등록이 깨진다(옮겼으면 그 폴더에서 재실행).
팀원용 안내문은 [INSTALL.md](./INSTALL.md).

### A. GitHub 마켓플레이스 (권장)
```
/plugin marketplace add macjoocan/game-dev-team_ver04
/plugin install game-dev-team@game-dev-team
```
- 첫 줄은 **카탈로그 등록**이고 둘째 줄이 **실제 설치**다. 등록만으로는 아무것도 설치되지 않는다.
- 설치할 때 스코프를 고른다: **User**(내 모든 프로젝트) · **Project**(이 레포 협업자 전원,
  `.claude/settings.json`에 기록됨) · **Local**(이 레포에서 나만).
- 설치 요약에 `Run /reload-plugins to activate.` 가 뜨면 그 명령을 실행한다.
- 셸에서 비대화형으로: `claude plugin install game-dev-team@game-dev-team --scope project`

`game-dev-team@game-dev-team` 에서 앞은 **플러그인 이름**, 뒤는 **마켓플레이스 이름**이다.
마켓플레이스 이름은 레포 이름이 아니라 `.claude-plugin/marketplace.json` 의 `name` 을 따른다.

### B. 로컬 디렉터리 (플러그인을 직접 고치며 쓸 때)
```bash
git clone https://github.com/macjoocan/game-dev-team_ver04.git
```
```
/plugin marketplace add ./game-dev-team_ver04
/plugin install game-dev-team@game-dev-team
```
> **설치본은 디렉터리 소스여도 스냅샷이다.** `~/.claude/plugins/cache/<마켓>/<플러그인>/<버전>/` 으로
> 복사된다. 소스를 고치거나 push 해도 **이미 설치된 것은 안 바뀐다.**
> 실측(2026-09-09): user 스코프 0.27.2 / hex-danmaku project 스코프 **0.17.0**(12버전 뒤처짐, 5일간 방치).
> 도구가 "없다"고 말하지 않으므로 세션은 정상으로 보인다 — 그래서 조용히 틀린 결과가 나온다.

설치 없이 한 세션만 시험하려면:
```bash
claude --plugin-dir ./game-dev-team_ver04
```

### 업데이트 — 고쳤으면 덮어써야 반영된다

```bash
claude plugin marketplace update game-dev-team      # 소스 갱신(디렉터리/GitHub 공통)
claude plugin update game-dev-team@game-dev-team --scope user
claude plugin update game-dev-team@game-dev-team --scope project   # 그 프로젝트 폴더에서
```
**갱신 뒤 재시작해야 적용된다.** 스코프를 나눠 설치했으면 **스코프마다 따로** 갱신해야 한다 —
user 만 올리고 project 를 두면 그 프로젝트는 계속 옛 버전을 쓴다(실제로 그랬다).

번들(zip)로 설치했으면 새 zip 을 같은 폴더에 덮어쓰고 `install.ps1` / `install.sh` 를 다시 돌린다.

지금 뒤처졌는지 확인:
```bash
node scripts/check-plugin-version.mjs      # 0 최신 · 1 뒤처짐 · 3 알 수 없음
```
**SessionStart 훅이 자동으로 확인한다** — 뒤처졌을 때만 스코프별 갱신 명령과 함께 알린다.
최신이면 아무 말도 안 한다.

### C. 게임 레포에 고정해 팀원 전원에게 적용
게임 레포의 `.claude/settings.json` 에 넣고 커밋한다. 팀원이 그 폴더를 신뢰하면 마켓플레이스가
자동 등록된다.

```json
{
  "extraKnownMarketplaces": {
    "game-dev-team": {
      "source": { "source": "github", "repo": "macjoocan/game-dev-team_ver04" }
    }
  },
  "enabledPlugins": {
    "game-dev-team@game-dev-team": true
  }
}
```

> **자동 설치까지는 안 된다.** 위 설정은 마켓플레이스 등록만 자동으로 해준다. GitHub 같은 외부
> 소스에서 오는 플러그인은 `enabledPlugins` 에 적어도 **팀원이 직접 설치하기 전까지 로드되지
> 않는다**(Claude Code v2.1.195 이후). 그때까지 Claude Code는 "설치 안 됨"으로 표시하고 실행할
> `claude plugin install` 명령을 보여준다. 팀원이 한 번만 그걸 실행하면 된다.

버전을 고정하려면 source에 `"ref": "v0.12.0"` 을 추가한다(브랜치·태그 모두 가능).

### D. Codex 로컬 마켓플레이스
레포를 클론한 뒤, **클론한 경로**를 마켓플레이스로 등록한다.

```powershell
git clone https://github.com/macjoocan/game-dev-team_ver04.git
codex plugin marketplace add <클론한-경로>   # 예: .\game-dev-team_ver04
codex plugin add game-dev-team@game-dev-team-local
```

Codex 설정의 기본 모델은 GPT 계열을 사용한다. 역할 파일의 `model:` 값은 설치 안정성을 위해
`inherit`로 두고, 깊은 판단/일반 실행 같은 GPT 라우팅 기준은 `AGENTS.md`에서 관리한다.

#### Codex 에서 무엇이 되고 무엇이 안 되나 (설치 전에 알아둘 것)

Codex 플러그인으로 배포되는 건 **스킬뿐이다.** 나머지는 Claude Code 전용 기능이다.

| 컴포넌트 | Claude Code | Codex |
|---|---|---|
| **스킬 31개** (판정·생성 도구 전부) | O | **O** |
| 역할 에이전트 6개 | O | **X** — Codex 커스텀 에이전트는 TOML이고 플러그인 배포 미지원 |
| 훅 4종 (하드코딩 감시·커밋 게이트·상태 주입·감사 로그) | O | **조건부** — 아래 참고 |
| `/gate` 커맨드 | O | **X** |
| 에이전트 메모리 (`memory: project`) | O | **X** |

> **훅에 대한 정정(v0.36.0).** 예전에 여기 "Codex는 훅이 안 된다 — 이벤트명이 Claude 체계"라고
> 적혀 있었는데 **틀렸다.** Codex도 `SessionStart`·`PreToolUse`·`SubagentStop`을 같은 이름으로 쓰고,
> `hooks/hooks.json`을 관례로 읽는다. 실제 차이는 **플러그인 루트 환경변수 하나**였다 —
> Claude는 `CLAUDE_PLUGIN_ROOT`, Codex는 `PLUGIN_ROOT`. 그래서 Codex에 설치하면 훅이
> 전부 `exit 1`로 깨졌다(REVIEW.md B-19). 지금은 명령이 둘 다 받아들인다.
> Windows Codex는 훅을 `cmd`로 돌려 bash 문법 경로가 그대로 남는 문제가 또 있었다.
> v0.46.2부터 명령이 `node -e`로 플러그인 루트를 읽어 셸과 무관하게 실행된다.
>
> 다만 **훅이 안 깨지는 것**과 **훅이 제 일을 하는 것**은 다르다. 우리 훅은 Claude 스키마
> (`hookSpecificOutput.additionalContext`)로 출력하는데, Codex가 그걸 읽어 컨텍스트로
> 주입하는지는 **확인하지 못했다(측정 불가).** 확인 전까지 Codex에서는 `AGENTS.md`가
> 여전히 유일하게 믿을 수 있는 규칙 전달 경로다.

**그래서 Codex 세션은**: 도구는 다 쓸 수 있지만 게이트 상태(`state.json`)가 자동 주입되지 않고,
감사 로그가 안 쌓이고, 밸런스 하드코딩 경고가 안 뜬다. `AGENTS.md`가 유일한 규칙 전달 경로이므로
**작업 시작 전에 `AGENTS.md`를 읽는 게 전제다.**

두 하네스를 병행한다면 **파일 소유권 계약**을 먼저 정한다 → `ORCHESTRATION.md` §10.
아트 트랙은 실행부가 하네스 무관(결정론적 Node 스크립트)이라 양산을 Codex로 넘기기 좋지만,
`palette.json`·`VISUAL_DESIGN.md`·`state.json`은 정본이므로 한쪽만 고쳐야 한다.

### 설치 확인
```
/plugin      # Installed 탭에 game-dev-team이 있고 Errors 탭이 비어 있는지
/agents      # pm · game-designer · developer · qa · artist · meta-economy-designer
/game-dev-team:gate
```
Codex(`codex plugin list`)에서는 스킬만 보인다 — `/agents`·`/gate`가 없는 게 정상이다.
훅은 **Node가 PATH에 있어야** 돈다. 없으면 훅만 조용히 실패하고 나머지 기능은 정상 동작한다.

## 2. 게임 프로젝트에 팀 세팅
게임 레포에서:
```
게임 팀 세팅해줘
```
→ `setup-game-team`이 엔진·언어·컨벤션·게임성 지표를 물어보고(또는 감지) 하네스에 맞는
팀 규칙을 생성한다: **Claude Code면 `CLAUDE.md` + `.claude/rules/`(코어 로직·밸런스 데이터
path-scoped 규칙)**, Codex면 `AGENTS.md`.

이 스킬은 팀 규칙 파일만 만들지 않는다. **붙이는 데 필요한 나머지도 같이 만든다**:
`.claude/settings.json`(위 C 방식 — 팀원에게 자동 적용), `docs/pipeline/state.json`(세션 시작 훅이
읽는 기계용 상태), `PIPELINE_STATE.md`(사람용 게이트 이력 장부), `.gitignore` 항목. 이미 있는
파일은 덮어쓰지 않고 병합 여부를 먼저 묻는다.

**이미 진행 중인 프로젝트면**:
```
기존 프로젝트에 팀 붙여줘
```
→ 현재 상태(기획·코드·검증·아트)를 진단해 **올바른 파이프라인 단계로 중간 진입**시킨다.
이미 충족된 게이트는 `통과(백필)`로 소급 인정하고, 갭(게임성 지표 없음·밸런스 하드코딩·
헤드리스 시뮬 불가 등)은 담당 역할의 태스크로 만든다. ⓪부터 다시 시작하지 않는다.

**에이전트 메모리 (Claude Code)**: 역할 에이전트는 게임 레포의 `.claude/agent-memory/<agent>/`에
프로젝트별 메모리를 자동 축적한다 — 단, **일하는 방식·함정·교정만**. 파이프라인 상태값의 정본은
`docs/pipeline/state.json`이다. 메모리를 팀과 공유하려면 커밋하고, 개인용으로 두려면 gitignore한다.

## 3. 파이프라인 (각 화살표 = 사람 승인 게이트)
```
⓪ 컨셉 발굴 → ① 기획+게임성지표 → ② 태스크분해 → ③ 프로토 → ④ 게임성 검증(balance-sim) → ⑤ 본구현 → ⑥ 정확성 QA → ⑦ 아트/시각 QA
재미(④) 통과 후 → ⑧ 메타/수익화 설계 → ⑨ 경제 검증(econ-sim) → ⑩ 구현 → P2 파이널 연출
```
- ③↔④ 반복: 지표 미달이면 ①로 되돌려 재조정. 재미 나오기 전엔 ⑤로 안 감.
- 재미(④) 통과해야 라이브 서비스 트랙(⑧⑨⑩) 시작. ⑨(경제) ≠ ④(재미) ≠ ⑥(정확성).

**레퍼런스 이식 트랙(R)** — 배포 빌드에서 데이터를 뜯어 유니티로 옮겨 보는 별도 트랙:
`R0 합법성 확인 → R1 추출 → R2 데이터 정합성 → R3~R5 이식·실행 → R6 재현 정합성 → R7 에셋 교체`.
R0에서 목적·취득 경로·기술적 보호조치를 사람이 확인하고, **암호화/DRM이 걸려 있으면 멈춘다.**
R7(추출 에셋 → 자체 에셋 교체)은 배포 전 하드 게이트다. 규칙은 ORCHESTRATION.md §9.

## 4. 역할별 호출 예시
- `game-designer로 이 기획서 검수하고 게임성 목표 지표 정의해줘`
- `기획 게이트 통과되나 봐줘` (gdd-completeness-checker — 근거 없는 수치·미결·빠진 섹션)
- `pm으로 이 변경을 태스크로 분해해줘`
- `developer로 이 메커니즘 프로토(스파이크) 만들어줘` (worktree 격리)
- `balance-sim으로 1000판 자동 플레이해서 승률·런 길이·픽률 뽑아줘` (게임성 검증)
- `qa로 이 변경 정확성 리뷰하고 회귀 확인해줘`
- `art-direction으로 VISUAL_DESIGN.md 만들어줘` (아트 기준 — 에셋 제작 전에 먼저)
- `artist로 카드 UI 시안 2~3안 만들고 ui-art-system 기준도 잡아줘`
- `sprite-pipeline으로 캐릭터 idle/walk/attack 시트 제작 기준 만들어줘`
- `visual-qa로 모바일 화면에서 HUD 겹침과 알파/피벗 문제 봐줘` (아트 단계 출구 게이트)
- `asset-budget으로 텍스처 예산 스캔해줘` (엔진 없이 실측 — 무압축·과대해상도·ASTC 불가 검출)
- `ui-kit-gen으로 버튼 3상태랑 팝업 프레임 뽑아줘` (스펙→PNG+9-slice, 외부 API 불필요)
- `fx-art-system으로 타격·소멸·콤보·획득 이펙트 만들어줘` (프레임 시퀀스+스트립 시트)
- `char-art-system으로 채택된 시안 15장으로 캐릭터 LoRA 학습시켜줘` (정체성 고정 — 학습기 없으면 측정 불가)
- `meta-economy-designer로 성장 구조·수익화(가챠+광고+F2P) 설계해줘` (core 통과 후)
- `econ-sim으로 리텐션·재화수지·LTV 뽑아줘` (경제 검증)
- `resource-extract로 이 APK에서 레벨 뽑아줘` (레퍼런스 트랙 R1 — 추출 전 R0 합법성 확인 필수)
- `port-parity로 추출본 개수·실패 기준치랑 대조해줘` (R2)
- `unity-port로 유니티 프로젝트 만들고 표본 20개 이식해줘` (R3~R5, PortKit MCP)
- `port-parity로 이식한 보드가 원본이랑 같은지 셀 단위로 봐줘` (R6)
- `/game-dev-team:gate` — 현재 게이트 판정(증거 확인 포함) + state.json 갱신

## 5. 훅 (자동으로 켜짐, 차단은 안 함)
플러그인을 켜면 훅 4개가 같이 붙는다. 전부 **경고만** 하고 작업을 막지 않는다.

| 언제 | 무엇을 |
|---|---|
| 코드 쓸 때 | 밸런스 수치가 로직에 하드코딩되면 경고 (`sim/`·`data/`·`*Config*`·테스트는 면제) |
| `git commit` 직전 | 열린 게이트 · 기본 브랜치 직접 커밋 · `--no-verify` 알림 |
| 세션 시작 | 현재 단계·대기 게이트·반복 예산을 자동 주입 |
| 역할 에이전트 종료 | 감사 로그 기록 |

세션 시작 주입을 쓰려면 게임 레포에 `docs/pipeline/state.json`을 만든다(형식은
[pipeline-brief 스킬](./skills/pipeline-brief/SKILL.md)). 없으면 훅은 조용히 넘어간다.
`docs/pipeline/audit.log`는 자동 생성되니 `.gitignore`에 넣을지 정해두면 좋다.

### 경고 하나만 끄기 — `.claude/game-dev-team.json`
`/hooks`는 훅 **전체**를 끈다. 경고 하나만 빼려면 프로젝트에 이 파일을 둔다.

```json
{ "commitGate": { "warnDefaultBranch": false } }
```

| 키 | 기본 | 끄면 |
|---|---|---|
| `commitGate.warnDefaultBranch` | `true` | `main`/`master`/`develop` 직접 커밋 알림만 끈다 |

**트렁크 기반 레포라면 끄는 게 맞다.** 모든 커밋에서 발화하는 경고는 정보량이 0이고,
같이 뜬 열린 게이트·`--no-verify` 경고까지 묻는다. 끄는 건 이 항목 하나뿐이고
나머지 커밋 게이트는 그대로 돈다. 파일이 없으면 전부 켜진 상태다.

훅이 시끄러우면 `/hooks`에서 개별로 끄거나 플러그인 자체를 비활성화한다.
Node가 PATH에 있어야 동작한다(없으면 훅만 조용히 실패하고 나머지 기능은 정상).

## 6. 권장 확장 (선택)
- Unity: Unity MCP, Unity ML-Agents(자동 플레이/검증).
- Godot/Unreal/Web: 로컬 실행/테스트 명령 우선, 엔진 MCP는 선택.
- 3D 아트: Blender MCP. 시안/보드: Figma/Canva.
- 문서·트래커: GitHub · Linear · Notion · Dooray(사내 위키 — 사외망 막힌 환경에서 Notion 대체)

## 7. 게이트 체크(사람용 요약)
- **게이트 모드**: `lean`(핵심 게이트만: 코어 확정·게임성 검증·머지, **기본**) / `full`(모든 게이트 — 정식·출시 준비 시 명시 선택) / `solo`(게이트 없음, 잼/실험용). 세팅 시 또는 진행 중 언제든 변경 가능 — AGENTS.md에 기록된다.
- 기획 게이트: 근거 없는 수치 0 · 미결 명시 · 게임성 지표 정의 (`gdd-completeness-checker`로 검수).
- 게임성 검증: balance-sim 실측이 목표 충족(미달 시 기획으로 되돌림). 증거는 시드·판수·커밋 포함(5섹션 리포트).
- 경제 검증(core 통과 후): econ-sim이 리텐션·재화수지·무과금 공정·컴플라이언스 충족.
- 정확성/머지: 콘솔·빌드 에러 0, 회귀 없음, QA 판정 통과.
- 아트/시각 QA: `VISUAL_DESIGN.md`, asset manifest, 실제 화면 증거, 작은 화면 가독성 확인.
- 판정은 `/game-dev-team:gate` — **미달**(측정했는데 못 미침 → 기획 반환)과 **측정 불가**(하네스
  없음 → 개발 반환)를 구분한다.

## 8. 플러그인 수정 시 (개발자용)
- **정본은 레포 루트**(`agents/`, `skills/`, `scripts/`, `hooks/`, `commands/`, 문서, 매니페스트)다.
  `plugins/game-dev-team/`은 Codex 로컬 마켓플레이스용 미러이므로 직접 수정하지 않는다.
- 루트 수정 후 `scripts/sync-plugin.ps1`을 실행해 미러를 재생성한다. 드리프트 확인만 하려면 `scripts/sync-plugin.ps1 -Check`.
- **기능 추가/수정 후 `node scripts/validate-plugin.mjs`** — 스킬·에이전트·훅·매니페스트의 참조
  무결성을 기계 검사한다(커밋 훅과 CI에서도 자동 실행).
