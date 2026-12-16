# game-dev-team

## v0.57.0 기획안 비교와 플레이

저장소를 내려받으면 아래 HTML 파일을 브라우저에서 바로 열 수 있다.
별도 서버나 유료 API는 필요 없다.

| 해 보고 싶은 일 | 시작할 곳 |
|---|---|
| 액션·로그라이크·퍼즐·방치형의 세 안을 각각 조작하기 | [구름섬 체험실](samples/genre-play/README.md) · `samples/genre-play/index.html` |
| 같은 날씨에서 배달 경로 바꿔 보기 | [새벽 우체국](samples/reference-ideas/README.md) · `samples/reference-ideas/play.html` |
| 게임에서 확인한 선택 세 가지를 새 규칙으로 조합하기 | [조사표와 비교 화면](skills/concept-discovery/references/reference-ideas.md) |
| 기획 수치를 바꾸고 새 시제품 만들기 | [장르별 시제품 생성](skills/concept-discovery/references/genre-play.md) |
| 기능을 뺄 때 막히는 선행 조건과 QA 사례 찾기 | [범위 검사](skills/gdd-completeness-checker/references/scope-check.md) |
| 봇 결과와 실제 참가자의 행동 기록을 구분해서 비교하기 | [기획안 비교](skills/balance-sim/references/idea-review.md) |

예제 수치와 자동 조작 기록은 도구를 검증하는 데 썼다.
사람이 플레이한 결과와 채택 여부는 따로 기록한다.

## 이전 제작 사례


**[AFTERLIGHT 수정항](https://github.com/macjoocan/game-dev-team_ver04/tree/main/samples/sculta-village)**에서 Sculta 소품으로 만든 마을을 둘러볼 수 있다.
저장소를 내려받고 `samples/sculta-pixel/index.html`을 열면 같은 장면을 도트 세 가지와 3D로 비교할 수 있다.

v0.55.0에서는 기존 GLB의 손목 가중치를 보정하고 검수 보드에서 원본과 후보의 동작을 비교할 수 있다. Blender 모델을 여러 방향의 도트 스프라이트로 만드는 가이드 6개도 함께 설치된다. [아트 제작 이력과 재사용 노하우](https://github.com/macjoocan/game-dev-team_ver04/blob/main/docs/art/art-production-history-2026-12-04.md)

v0.54.0은 스프라이트 공통 입력 검사, 잘림 경고와 모션 관찰을 추가한다. [2026-11-11 인수인계](docs/handoffs/2026-11-11.md)에 검사 결과와 새 은발 v3의 팔·다리 수정 기록이 있다. [전후 비교 화면](out/experiments/silver-gpt-qa-20261111/review.html)은 새 생성 없이 재생할 수 있다.

은발 검사 액션 샘플 **은빛 잔향**은 [실행 안내](samples/silver-stage-01/README.md)에서 시작한다. GPT 아트, 연속 베기, 큰 검 궤적, 피격 반응, 달리기와 세 전투 구간을 연결했다. [2026-11-10 성과·기술 인수인계](docs/handoffs/2026-11-10.md)에 검사 결과와 남은 과제를 정리했다. [Unity Particle System 활용 검토](docs/art/unity-particle-vfx-research-2026-11-10.md)는 다음 엔진 연동을 위한 설계안이다.

0.52.0은 원격의 테스트 자동 탐지와 로컬의 게임성·설치 검사·공통 FX 제작을 통합한 버전이다. `node scripts/run-tests.mjs`가 `test/`의 Node·Python 테스트를 모두 찾는다.

v0.51.0은 사람 플레이 중심의 게임성 검증, 설치 파일 해시 비교, 2D·3D 공통 이펙트 제작·검수를 추가한다. 사용법은 [클리어 검사](skills/balance-sim/references/clearability.md)와 [이펙트 파이프라인](skills/fx-art-system/references/fx-pipeline.md)에 있다.

PixelFX·sprite-gen·2dimg2motion·PixelOE의 로컬 사용과 검수 경계는 [4종 아트 도구 가이드](scripts/art-tools-guide.md)를 참고한다.

Hermes·Harness²에서 참고한 구조가 실제로 어떻게 이어지는지는 [데브팀 구조와 충돌 방지](scripts/team-architecture.md)에 정리되어 있다.

현재 구조의 강점·수정한 결함·검증 공백은 [객관적 점검 기록](scripts/team-assessment.md)을 참고한다.

세션이 끊기거나 Codex·Claude 사이에서 일을 넘길 때는 [데브팀 작업 재개·인계](scripts/team-work.md)를 사용한다. `node scripts/team-work.mjs brief --project <경로>`로 다음 행동·담당 역할·블로커·증거 최신성·검수 피드백을 함께 확인한다. 별도 에이전트 설치나 추가 모델 호출이 필요 없다. [Hermes 연결 조사](scripts/hermes-integration.md)는 선택적 참고 자료다.

기획·개발의 대안을 같은 조건에서 비교하려면 [후보 비교 실행 지침](skills/balance-sim/references/candidate-harness.md)을 사용한다. `scripts/candidate-run.mjs`가 원시 로그·해시·0/1/3 판정·안전 재개·채택 제안을 기록한다. [비용 없는 합성 예제](samples/candidate-harness/README.md)로 먼저 확인할 수 있다.

게임 개발용 **역할 에이전트 팀**과 **사람 승인 게이트 기반 파이프라인**을 어느 게임
프로젝트에서든 재사용하도록 묶은 플러그인. 목적은 **기획 → 게임성 검증 → 프로토타입**을
데이터 기반으로 굴리는 것. 최종 권위자는 항상 사람(당신)이다.

**Claude Code와 GPT/Codex 겸용 — 현재 작업은 Claude Code 중점.**
Claude Code에서는 `CLAUDE.md`·`.claude/rules/`(path-scoped 규칙)·**에이전트 메모리**(`memory: project`)를
활용하고, Codex에서는 `AGENTS.md`·`.codex-plugin/`·`.agents/plugins/marketplace.json`을 사용한다.

## 무엇이 들어있나

### 역할 에이전트 6개 (`agents/`)
| 에이전트 | 역할 |
|---|---|
| `pm` | 태스크 분해·우선순위·추적 |
| `game-designer` | 기획/밸런스 설계·검토, **게임성 지표 정의·검증**(게이트: 근거 없는 수치 0) |
| `developer` | 프로토(스파이크)·본구현·시뮬 하네스 (worktree 격리) |
| `qa` | **정확성** 검증·코드 리뷰·버그 리포트 (재미/밸런스는 담당 아님) |
| `artist` | 비주얼 방향·톤 관리, 에셋 파이프라인, 시각 QA, 연출(폴리싱) 디렉션 |
| `meta-economy-designer` | 성장 구조·수익화·리텐션 설계·경제 검증 (core 통과 후) |

에이전트는 **허브-앤-스포크**로 동작. 서로 직접 대화하지 않고 오케스트레이터(메인 세션)가
결과를 모아 다음 역할로 전달하며 각 단계는 사람 승인을 거친다. (조율 규칙: ORCHESTRATION.md)

전 에이전트가 **`memory: project`**(Claude Code) — 프로젝트별 메모리(`.claude/agent-memory/<agent>/`)에
**일하는 방식·함정·교정**이 세션을 넘어 축적된다(상태값의 정본은 `docs/pipeline/state.json`).

### 스킬 31개 (`skills/`)
- **`pixel-art-3d-pipeline`** — 3D 모델에서 도트 스프라이트 시트까지의 제작 순서와 공통 규격.
- **`pixel-art-modeling`** — 작은 화면에서도 구분되는 모델 형태와 실루엣.
- **`pixel-art-camera-lighting`** — 정사영 카메라와 공통 조명 설정.
- **`pixel-art-render-directions`** — 방향별 동작 프레임과 부위 구분용 마스크 렌더.
- **`pixel-art-cleanup`** — 공통 팔레트 적용, 외곽선과 고립 픽셀 정리.
- **`pixel-art-design-review`** — 방향과 프레임별로 겹침과 캐릭터 가독성 확인.
- **`concept-discovery`** — 초기 아이디어·코어 규칙을 사람과 대화하며 유사 사례 검색·제안으로 다듬어 **코어 컨셉 확보**(0단계, 오케스트레이터 대화형).
- **`setup-game-team`** — 게임 레포에 팀 규칙(`CLAUDE.md`/`AGENTS.md`)과 상태 파일·설정을 세팅. 진행 중 프로젝트 온보딩(중간 진입) 포함.
- **`gdd-completeness-checker`** — 기획 문서를 **기획 게이트**로 검수(근거 없는 수치·공란·숨은 미결·정의 안 된 지표). designer/meta 소유.
- **`polish-writing`** — AI 문체를 사람 말투로. 번역투·명사화·모호 수식어 제거, 팀 문체 모드. **수치는 건드리지 않는다.**
- **`balance-sim`** — 전투/런 자동 플레이로 승률·런길이·픽률·난이도곡선을 목표와 대조하는 **게임성 검증(봇)**. `sim-scaffold`로 하네스 골격을 깔고, 판정은 점추정이 아니라 **95% 신뢰구간**으로 한다.
- **`playtest-capture`** — 사람 실플레이를 구조화해 받는 **게임성 검증(사람)**. RITE 루프(3명→수정→3명)·think-aloud·검증된 척도(GEQ/PENS)·FTUE 단계 퍼널. 봇이 구조적으로 못 재는 축(첫 인상·이해 실패·학습 곡선)을 맡는다.
- **`econ-sim`** — 성장/수익화/리텐션을 **페르소나별** 코호트 시뮬로 검증하는 **경제 검증**(core 통과 후). 무과금 완주율·페이투윈 격차·재화 수지를 기계 판정한다.
- **`art-direction`** — 아트 스타일·팔레트·실루엣·UI 톤을 정해 `VISUAL_DESIGN.md`로 고정. 아트 단계의 **입구**. `references/starter-kit/`에 팔레트+UI/FX 스펙 출발점 동봉.
- **`asset-pipeline`** — 에셋 요청 접수·폴더 구조·manifest(안정 ID·승인 상태·출처/라이선스)·엔진 핸드오프.
- **`review-loop`** — Codex·Claude Code 산출물을 같은 로컬 대시보드에 등록하고 사람의 승인·수정·거절과 구조화된 피드백을 다음 버전과 규칙 후보에 연결.
- **`sprite-pipeline`** — 2D 스프라이트를 프레임 간 일관성이 유지되게(seed 프레임 → 시트 → 정규화 → 아틀라스). `sprite-qa`가 **정합성을 판정**한다 — 캔버스·정체성 드리프트·떨림(2차 차분)·알파 품질·축소 판독성·아틀라스 점유율.
- **`ui-art-system`** — HUD·버튼·카드·아이콘·희귀도 프레임을 **상태별 변형**까지 설계. `ui-kit-gen`으로 스펙→PNG+9-slice 자동 생성(외부 API 불필요).
- **`fx-art-system`** — 이펙트(임팩트·소멸·글로우·획득)를 스펙에서 프레임 시퀀스+스트립 시트로 생성. 어두운 배경 프리뷰로 검수.
- **`tile-art-system`** — 배경 타일셋. 이음매 없는 바닥(주기 노이즈)과 재질 경계를 잇는 전이 타일(코너 16장)을 내고 오토타일 프리뷰로 검수. 캐릭터 팔레트를 공유한다.
- **`char-art-system`** — 캐릭터를 로컬 ComfyUI로 생성하고 **스프라이트까지**: 배경 제거(알파)·규격 통일·아틀라스·부위 분해. 커스텀 노드 없이 돈다. **캐릭터 LoRA 학습**(데이터셋→kohya 학습→에폭×강도 격자 평가)으로 정체성을 고정하고, **스타일 LoRA**로 레퍼런스 화풍만 빌린다(캐릭터당 1장·내용 캡션). LoRA+ControlNet OpenPose로 키프레임 포즈까지 실측 완료.
- **`asset-3d-pipeline`** — 3D 에셋 스케일·피벗·콜리전·LOD·glTF/FBX 익스포트 (Blender MCP 연동).
- **`visual-qa`** — 가독성·알파·UI 겹침·모바일 세이프에어리어 검수. 아트 단계의 **출구 게이트**.
- **`asset-budget`** — 앱 용량·텍스처 메모리·아틀라스 낭비·드로우콜을 실측해 예산과 대조. 엔진 없이 도는 스캐너 동봉. 실서비스 아트의 출구 게이트.
- **`polish`** — 연출/주스(타격감·hit-stop·흔들림·이징) 2패스 설계·구현. 연출 상수를 `feel.json`에 모으고 논리 모순·예산 초과·접근성 누락을 기계 판정. **광과민성 플래시 안전 판정(WCAG 2.3.1)** 포함 — 미달은 출하 차단 사유.
- **`pr-review`** — 게임 코드 PR을 정확성 관점으로 리뷰(로직·회귀·밸런스 하드코딩·게임 특화 위험). qa 소유.
- **`release-notes`** — 머지된 PR·이슈를 모아 릴리즈/패치노트(사용자용+개발자용) 초안. pm 소유.
- **`pipeline-brief`** — 파이프라인 현황·대기 게이트·블로커 브리핑. 예약 작업으로 상시화.
- **`resource-extract`** — 배포 빌드(APK/XAPK)에서 레벨·스프라이트·씬 계층 추출(levelscope). 레퍼런스 트랙 **R1**.
- **`unity-port`** — 추출본을 실제 유니티 프로젝트로 이식(PortKit MCP). 골격→팔레트→레벨→컴파일→플로우. **R3~R5**.
- **`port-parity`** — 이식 결과가 원본과 같은지 셀 단위 대조. **R2·R6** 게이트. qa 소유.

### 커맨드 1개 (`commands/`)
| 커맨드 | 하는 일 |
|---|---|
| `/game-dev-team:gate` | 현재 단계의 게이트를 판정하고 `state.json`을 갱신. 수치 주장에 **시드·판수·대상 커밋**이 붙어 있는지까지 확인한다 |

### 훅 4개 (`hooks/`)
규칙을 프롬프트 부탁이 아니라 **실제 게이트**로 만든다. 모두 Node 기반(크로스플랫폼)이고
**아무것도 차단하지 않는다** — 최종 판단은 언제나 사람 몫이므로 경고만 띄운다.
해당 없는 상황에서는 즉시 조용히 종료하므로 게임 프로젝트가 아니면 소음이 0이다.

| 이벤트 | 하는 일 |
|---|---|
| `PreToolUse(Write\|Edit)` | 게임 로직 코드에 **밸런스 수치가 하드코딩**되면 경고. `sim/`·`data/`·`*Config*`·테스트는 면제 |
| `PreToolUse(Bash: git commit)` | 열린 승인 게이트·기본 브랜치 직접 커밋·`--no-verify`를 커밋 직전에 알림 |
| `SessionStart` | `docs/pipeline/state.json`의 현재 단계·열린 게이트·반복 예산을 세션 시작 시 주입 |
| `SubagentStop(game-dev-team:*)` | 역할 에이전트 실행을 `docs/pipeline/audit.log`에 감사 기록 |

상태 파일 형식은 [pipeline-brief](./skills/pipeline-brief/SKILL.md)에 있다. `state.json`이 없으면
SessionStart 훅은 아무것도 하지 않는다.

## 판정 도구 인덱스 — 무엇이 무엇을 기계로 판정하나

이 플러그인의 게이트는 산문이 아니라 **종료 코드**다. 전부 `0` 충족 / `1` 미달 / `3` 측정 불가.
의존성 0(Node 내장만) — 설치할 게 없다.

### 아트 — 한 명령으로 6축 (`scripts/art-gate.mjs`)
```bash
node scripts/art-gate.mjs --init          # 프로젝트에 art-gate.json 생성 (커밋한다)
node scripts/art-gate.mjs --out art-out   # 6축을 한 번에, 5섹션 리포트 하나로
```
**두 하네스(Claude Code·Codex)가 같은 명령을 돌리는 공동 컨트롤 표면**이다 — 리포트에
하네스·브랜치·대상 커밋이 박혀 판정을 비교할 수 있다. 상세: `ORCHESTRATION.md` §10.

| 축 | 도구 | 무엇을 판정하나 |
|---|---|---|
| 색각이상 | `visual-qa/cvd-check` | 의미가 다른 색쌍이 4가지 색각이상에서 구분되나. **유병률로 우선순위**(정상 시야 > 적/녹색맹 > 드문 유형) |
| 텍스트 | `ui-art-system/pseudo-loc` | 의사 로케일로 슬롯 넘침. **한국어는 짧은 언어**라 영어·독일어에서 터진다 |
| 에셋 회귀 | `asset-pipeline/asset-baseline` | 재생성이 크기·피벗·9-slice를 바꿨나 (픽셀만 바뀐 건 조건부) |
| 스타일 규격 | `art-direction/style-score` | 생성물이 레퍼런스 프로필 + 프로젝트 팔레트 안에 있나 |
| 예산 | `asset-budget/scan-textures` | 용량·텍스처 메모리·압축 설정 (Unity `.meta` 기준) |
| 스프라이트 | `sprite-pipeline/sprite-qa` | 캔버스 정합 · **정체성 드리프트** · 떨림(2차 차분) · 알파 · 축소 판독성 |

### 캐릭터 (`skills/visual-qa/` · `skills/char-art-system/`)
| 도구 | 무엇을 판정하나 |
|---|---|
| `visual-qa/cast-distinct` | 캐릭터 여럿이 **게임 크기에서 서로 구분되나**. `sprite-qa`와 반대 질문(같은가↔다른가). 색(Lab dE) 또는 실루엣(IoU) **하나만 통과해도 구분**, `--cvd`로 색각이상까지 |
| `char-art-system/pixel-contract` | **이게 진짜 도트인가.** 상용 픽셀아트 300장 실측이 기준선. 미달 사유는 색 수·반투명 비율뿐 — 외톨이·평평 픽셀은 **보고만** 한다(화풍 지표를 게이트로 쓰면 멀쩡한 걸 반려한다) |

### 연출 (`skills/polish/`)
| 도구 | 무엇을 판정하나 |
|---|---|
| `flash-check` | **광과민성 플래시 안전 (WCAG 2.3.1)** — 1초 3회 초과 금지. **미달은 출하 차단 사유** |
| `feel-audit` | `feel.json`의 논리 모순(무게역전)·예산 초과·접근성(모션 감소) 누락. 관행 이탈은 경고 |

### 검증 하네스 — 스캐폴드로 깔고 프로젝트가 계약만 구현
| 도구 | 무엇 |
|---|---|
| `balance-sim/sim-scaffold` | 게임성(봇). 시드·배치·**95% 신뢰구간**·판정·리포트·커밋 스탬핑을 스캐폴드가 소유 |
| `balance-sim/clearability-check` | 실제 데이터의 자원 수지·잠금·순서 제약 검사. 판수 0 |
| `playtest-capture/playfeel` | 실제 피드백 기록과 플레이당 시뮬 2회 예산 |
| `econ-sim/econ-scaffold` | 경제. **페르소나별** 코호트 — 무과금 완주율·**페이투윈 격차**·재화 수지 |
| `playtest-capture/funnel-report` | 게임성(사람). FTUE **단계 퍼널** + 세션1→2 전환 + 사망 뭉침 |

**판정은 점추정이 아니라 구간으로 한다.** 목표 35~55%에서 100판의 52%는 구간이 42~62%라
`측정 불가`고, 같은 52%를 1000판에서 얻으면 49~55%로 좁아져 `충족`이 된다.
미달은 기획으로, 측정 불가는 판수·도구로 되돌린다 — 되돌릴 곳이 다르다.

### 생성 도구 (판정 아님)
`ui-art-system/ui-kit-gen`(9-slice UI 스프라이트) · `fx-art-system/fx-gen`(이펙트 시트) ·
`art-direction`의 레퍼런스 측정 4종 · `char-art-system`의 생성·정규화·아틀라스 10종
(도트 변환 `pixel-quantize` · 걷기 합성 `walk-composite` 포함 — **생성 모델이 못 하는 것을 코드로 한다**).
출발 스펙은 `skills/art-direction/references/starter-kit/`에 있다 —
**동봉 기준값은 자기 검사를 통과한다**(CI가 강제한다).

## 무결성 검사 (`scripts/validate-plugin.mjs`)
```bash
node scripts/validate-plugin.mjs
```
에이전트 frontmatter의 `skills:` 참조, 훅이 가리키는 스크립트 경로, 스킬 `name` ↔ 디렉터리명,
README가 말하는 개수 — 전부 **틀려도 런타임에서는 조용히 무시된다.** v0.8.0에서 실제로 존재하지
않는 스킬 4개를 참조하고 있었다(REVIEW.md B-2). 그래서 사람 눈이 아니라 기계가 대조한다.
훅과 달리 이건 차단하는 게이트로, 실패하면 exit 1이다. GitHub Actions에서 push·PR마다 돈다.

## 이 플러그인이 하지 않는 것 (그리고 무엇과 같이 쓰나)

**엔진·장르 지식이 없다.** Unity/Godot/Unreal API, 장르별 구현 패턴, 셰이더 작성법 같은 건
여기 없고 앞으로도 안 넣는다 — 그건 프로젝트 `CLAUDE.md`/`AGENTS.md` 몫이거나, 엔진·장르
지식을 모은 별도 스킬 컬렉션 몫이다. 실제로 그런 컬렉션들은 **게이트·검증·경제가 비어 있고**,
이 플러그인은 정확히 그 반대다. 겹치지 않으니 **같이 쓰면 된다.**

| | 이 플러그인 | 엔진·장르 스킬 컬렉션 |
|---|---|---|
| 무엇 | 사람 승인 게이트 · 검증 무결성 · 밸런스/경제 하네스 · 아트 규격 판정 | 엔진 API · 장르 구현 패턴 · 셰이더 |
| 엔진 | 무관 (하드코딩 금지 원칙) | 엔진별 특화 |

**재미를 만들어주지 않는다.** 게이트가 해줄 수 있는 말은 "수치가 목표 구간 안에 있다"와
"표본이 이만큼이다"까지다. 무엇을 만들지, 왜 재밌는지는 사람이 정한다.
이 플러그인이 하는 일은 **품질이 새는 구멍을 막는 것**이다 — 검증하지 않은 걸 통과라고
말하는 것, 재미와 정확성을 섞는 것, 무과금이 막히는 것, 색각이상에서 신호가 사라지는 것,
에셋이 조용히 어긋나는 것.

**바닥을 올리고 천장은 올리지 않는다.** 그걸 알고 쓰면 값을 한다.
## 파이프라인 (각 화살표 = 사람 승인 게이트)
```
⓪ 컨셉 발굴 → ① 기획+게임성지표 → ② 태스크분해 → ③ 프로토 → ④ 게임성검증(사람 플레이 + clearability) → [버티컬 슬라이스] → ⑤ 본구현 → ⑥ 정확성 QA → ⑦ 아트 → P1 코어연출
재미(④) 통과 후 → ⑧ 메타/수익화 → ⑨ 경제검증(econ-sim) → ⑩ 구현 → 출시 전 P2 파이널연출
```
- **③↔④ 반복 루프.** 논리적 클리어 불가는 기획으로 되돌린다. 측정 불가는 데이터·어댑터를 확인한다.
- **④ 통과는 사람 플레이와 사람 승인으로 정한다.** 밸런스 시뮬은 요청형이며 사람 난이도를 판정하지 않는다. 플레이 기록 이후 시뮬은 2회까지다.
- **4→5 버티컬 슬라이스.** ④ 통과 후 최종 품질 기준을 증명한 한 조각이 먼저다. 없으면 "재미는 검증됐는데 품질 바를 못 맞추는" 실패가 본구현을 다 끝낸 뒤에 드러난다.
- **④(게임성) ≠ ⑥(QA, 정확성) ≠ ⑨(경제) ≠ 폴리싱(연출)** — 검증 축이 모두 별개.
- **게이트 모드**: `lean`(기본, 핵심 게이트만) / `full`(전 게이트 — 정식·출시 준비) / `solo`(잼/실험용). 초기 품질은 이터레이션 횟수에서 나오므로 기본이 lean이다. (ORCHESTRATION.md 참고)
- **⑦ 아트**는 내부에 자체 흐름이 있다: `art-direction`(기준) → `asset-pipeline`(manifest) →
  제작(스프라이트·UI·3D) → `visual-qa`+`asset-budget`(출구). 기준 없이 에셋을 늘리면 뒤에 전부 다시 만들고,
  예산 없이 늘리면 저사양 기기에서 죽는다 — **보이는가(visual-qa)와 감당 가능한가(asset-budget)는 다른 축이다.**
- **검증 주장 무결성**: 안 돌린 검증은 통과가 아니다. 수치 보고는 시드·판수·대상 커밋을 달고,
  증거를 못 만들면 판정은 미달이 아니라 **측정 불가**(→ 하네스 수리). 규칙: ORCHESTRATION.md §5.

### 레퍼런스 이식 트랙 (R) — 배포 빌드에서 뜯어 유니티로
```
R0 합법성·목적 확인(사람) → R1 추출(resource-extract) → R2 데이터 정합성(port-parity)
 → R3 골격 → R4 데이터 이식(unity-port) → R5 실행 확인 → R6 재현 정합성(port-parity) → R7 에셋 교체
```
경쟁작·레퍼런스의 **데이터 구조를 실제로 돌려 보며** 배우는 별도 트랙. 산출물은 ①(기획)의 근거나
③(프로토)의 입력으로 들어간다. **R0에서 목적·취득 경로·기술적 보호조치를 사람이 확인하고,
암호화·DRM이 걸려 있으면 멈춘다.** **R7**은 배포 전 하드 게이트 — 추출 원본 에셋이 프로덕션
경로에 하나도 없어야 하며 `asset-pipeline` manifest로 증명한다. 자세한 규칙: ORCHESTRATION.md §9.

## 사용법
1. 플러그인을 설치한다:
   ```
   /plugin marketplace add macjoocan/game-dev-team_ver04
   /plugin install game-dev-team@game-dev-team
   ```
   **팀원에게 배포할 땐 압축 번들이 더 간단하다**(사외망 환경 포함). 배포자가
   `scripts\make-bundle.ps1`로 zip을 만들고, 받은 사람은 압축을 푼 뒤 `install.ps1`(Windows) ·
   `install.sh`(macOS/Linux)만 실행하면 등록·설치가 끝난다 — 안내문은 [INSTALL.md](./INSTALL.md).
   팀 전체에 적용하거나 로컬에서 고쳐 쓰는 방법은 [USAGE.md](./USAGE.md#1-설치--어느-게임-프로젝트에든-붙이기).
2. 게임 레포에서 `게임 팀 세팅해줘` → `setup-game-team`이 `CLAUDE.md`/`AGENTS.md`와
   `PIPELINE_STATE.md`·`docs/pipeline/state.json`을 생성. 진행 중 프로젝트는 `기존 프로젝트에 팀 붙여줘`.
3. 초기 아이디어를 `concept-discovery`로 다듬어 코어 확보 후, 각 게이트를 plan 모드로 확인.

**이미 진행 중인 프로젝트에 붙일 때**: 같은 명령(`기존 프로젝트에 팀 붙여줘`)으로 온보딩 —
현재 상태를 진단해 올바른 단계로 중간 진입시키고(대개 ④ 게임성 검증), 이미 충족된 게이트는
근거와 함께 소급 인정(백필), 부족한 것(지표 없음·밸런스 하드코딩 등)은 갭 태스크로 만든다.
기존 코드 스타일·구조는 유지한다.

설치·사용법 [USAGE.md](./USAGE.md) · 조율 규칙 [ORCHESTRATION.md](./ORCHESTRATION.md) · 품질 리뷰 [REVIEW.md](./REVIEW.md).

## 권장 확장 (선택)
- Unity: Unity MCP, Unity ML-Agents(자동 플레이/검증).
- Godot/Unreal/Web: 로컬 실행/테스트 명령 우선, 엔진 MCP는 선택.
- Blender MCP(3D 아트), Figma/Canva(시안/보드).
- 문서·트래커: GitHub · Linear · Notion · Dooray(사내 위키 — 사외망 막힌 환경에서 Notion 대체).
- 기획 파이프라인 MCP(`gdd-pipeline` 등)가 붙어 있으면 기획 게이트 채점을 위임할 수 있다.

## 플러그인 개발 (기여자용)
정본은 레포 루트다. `plugins/game-dev-team/`은 Codex 로컬 마켓플레이스용 미러이며,
루트 수정 후 `scripts/sync-plugin.ps1`로 재생성한다(`-Check`로 드리프트 검사).
기능 추가/수정 후에는 `node scripts/validate-plugin.mjs`로 참조 무결성을 검사한다(커밋 훅·CI 자동 실행).

## v0.46.0 — 전신 모션과 회사 PC 재현

- Blender authored 전신 모션 + 장비 가이드 + ComfyUI 연속 생성의 제작·검수 규칙.
- 색만 보정, 명시적 프레임 매핑, idle 루프, root 이동 정렬 도구.
- 걷기/달리기/베기/찌르기/피격/구르기/idle이 들어 있는 `samples/motion-court` concept 샘플.
- 회사 모델 복원: [models/README.md](models/README.md). 가중치는 별도 Release이며 플러그인 설치에 자동 다운로드되지 않는다.
