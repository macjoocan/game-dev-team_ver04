# 기능을 뺄 때 무엇이 막히는지 확인하기

비행선 게임에서 여행 일지를 빼면 엽서도 만들 수 없다.
엽서는 일지에 기록한 항로를 쓰기 때문이다.
엽서를 먼저 빼면 일지를 계속 쓸 수 있다.
[예제](scope-example.json)에서 이 순서를 바꿔 본다.

## 바로 실행하기

저장소 루트에서 Node.js로 실행한다. 외부 패키지나 API 키는 필요 없다.

```sh
node skills/gdd-completeness-checker/scripts/scope-check.mjs skills/gdd-completeness-checker/references/scope-example.json
node skills/gdd-completeness-checker/scripts/scope-check.mjs skills/gdd-completeness-checker/references/scope-example.json --cut journal
```

첫 명령은 엽서와 일지를 차례로 뺀다. 종료 코드는 0이다.
두 번째 명령은 원래 계획과 별개로 일지만 빼 본다.
엽서가 막혀 종료 코드 1이 나온다. 파일은 바뀌지 않는다.
여러 기능을 함께 빼려면 `--cut journal --cut postcard`처럼 쓴다.

## 기획서에서 시작하기

[기획 표](qa-trace.md)의 ID를 그대로 쓴다.
이미 `trace.json`이 있으면 첫 줄을 건너뛴다.

```sh
node skills/gdd-completeness-checker/scripts/trace-draft.mjs design.md trace.json
node skills/gdd-completeness-checker/scripts/scope-check.mjs --draft trace.json scope.json
node skills/gdd-completeness-checker/scripts/scope-check.mjs scope.json --trace trace.json --json
```

두 번째 명령은 새 파일에 기능 ID만 옮긴다.
규칙과 수용 기준은 복제하지 않는다. 사람이 아래 항목을 채운 뒤 마지막 줄을 실행한다.

| 항목 | 기획자가 정할 내용 |
|---|---|
| `owner` | 제외를 결정할 역할 |
| `pillars` | 이번 게임에서 지킬 핵심 경험 3~4개 |
| `features[].id` | 기능을 식별하는 기획 표의 ID |
| `features[].pillars` | 이 기능이 지원하는 핵심 경험 목록 |
| `features[].priority` | 필수 `must`, 중요 `should`, 선택 `could`, 이번 범위 밖 `wont` |
| `features[].dependsOn` | 하나라도 빠지면 이 기능이 작동하지 않는 선행 기능 ID 목록 |
| `cutOrder` | 선택 기능을 먼저 뺄 순서대로 한 번씩 적은 ID 목록 |

기능 ID는 한 번만 쓴다. 선행 기능이 없으면 빈 배열을 쓴다.
선택 기능이 하나도 없을 때만 제외 순서를 빈 배열로 둔다.
이번에 만들지 않는 기능도 목록에 남기고 `wont`로 표시한다.
그 기능은 필러를 뒷받침하는 기능 수에 넣지 않는다.

## 결과 읽기

항상 현재 범위부터 확인한다. 이후에는 순서대로 하나씩 더 뺀다.
제외한 기능에 의존하면 직접 빼지 않은 기능도 막힌다.
보고서는 막힌 기능부터 원인까지 가장 짧은 경로 하나를 보여 준다.
같은 기능에 원인이 여럿이면 계획을 고친 뒤 다시 실행한다.

- **0 충족**. 입력한 범위와 각 단계에서 기능 연결을 유지했다.
- **1 미달**. 순환 의존, 필러 누락, 제외 순서 오류가 있거나 남길 기능이 막혔다.
- **3 측정 불가**. 파일 형식, 중복 ID, 선행 기능 이름이나 기획 표와의 일치 여부를 확인한다.

`--trace`를 붙이면 두 목록의 ID가 일치해야 한다.
제외하거나 차단한 기능에 연결된 QA 사례 ID도 출력한다.
`cases: null`은 추적 파일을 주지 않은 경우다.
빈 목록은 연결된 사례가 없다는 뜻이다.
기획 원문 변경과 QA 증거는 `trace-check.mjs`로 따로 검사한다.
필수 기능만 남겨도 재미가 있는지, 우회 수단이 있는지는 사람이 플레이하며 판단한다.

## 설계 근거

- [Ruth Tomandl의 GDC 발표](https://media.gdcvault.com/gdc2015/presentations/Tomandl_Ruth_how_to_prioritize.pdf)에서 기능을 핵심 경험과 대조하는 방법을 참고했다.
- [Agile Business Consortium의 MoSCoW 가이드](https://www.agilebusiness.org/resource/what-is-moscow-prioritization/)에서 이번 범위 밖의 기능을 기록하고 선택 기능부터 빼는 방법을 참고했다.
- [GitHub 기획서 예제](https://github.com/Milkeles/software-doc-templates/blob/main/game-development/foundations/game-design-document.md)를 참고해 기획 원문과 검사용 목록을 분리했다.
  필러 개수는 기존 데브팀 기준을 따랐다. 외부 코드는 가져오지 않았다.
