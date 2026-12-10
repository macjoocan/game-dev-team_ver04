# 기획–QA 추적

정본 Markdown에 명시적 표를 작성한다. 각 칸은 한 줄이며 `|`를 포함하지 않는다. 표 밖의 문장은 추출하지 않으므로 사람이 누락을 확인한다.

```markdown
| ID | 규칙 | 수용 기준 |
| --- | --- | --- |
| R1 | 보상은 한 번 지급 | 재접속해도 중복 지급되지 않음 |
```

`node skills/gdd-completeness-checker/scripts/trace-draft.mjs design.md trace.json`은 덮어쓰기 없이 초안을 만든다. 각 행은 `reviewed: false`, 사례는 빈 배열이다. 사람이 정본을 대조하고 `reviewed: true`로 변경한 뒤 사례를 작성한다.

`node skills/gdd-completeness-checker/scripts/trace-check.mjs trace.json`은 정본 행과 요구사항, 관련 사례 및 결과를 확인한다. 요구사항을 검토한 뒤 도구가 출력하는 `requirementHash`를 사례에 기록한다. 사례는 `id`, `requirementId`, `steps`, `expected`, `status`(`pass`, `fail`, `not_run`)를 가진다. 실행 사례는 추가로 `build`(git 커밋), `evidence`(추적 파일 기준 상대 JSON 경로), `evidenceHash`(결과 파일의 SHA-256)를 기록한다. 결과 JSON은 `caseId`, 전체 커밋 SHA인 `build`, `status`, `requirementHash`를 포함해야 한다.

정본 행이 바뀌거나 사라지면 연결된 사례를 재검토로 표시한다. 다른 줄에 있는 기획 변경은 감지하지 못한다. 종료 코드 0은 기록과 연결이 일치함, 1은 근거가 연결된 실패 기록, 3은 누락·미실행·재검토다. 결과 파일의 실제 실행 여부, 진위, 사례의 충분성과 사람 승인은 이 검사로 증명할 수 없다. 실패와 공백이 함께 있으면 1이며 둘 다 출력한다.

## 설정 변경의 영향

`scripts/trace-impact.mjs`는 기획 설정 두 벌을 비교한다. 영향표에는 규칙의 `requirementId`, 설정 위치를 가리키는 JSON Pointer, 다시 볼 파일과 확인 방법을 적는다. 대상 파일에 코드 표식인 `contains`를 지정하면 해당 구문이 남아 있는지도 확인한다.

```bash
node skills/gdd-completeness-checker/scripts/trace-impact.mjs samples/silver-stage-01/impact-map.json --before 이전-config.json --out out/impact.json
```

기본 비교 대상은 영향표가 가리키는 현재 설정이다. 변경안을 따로 시험하려면 `--after 변경안.json`을 준다. `--trace trace.json`을 붙이면 같은 요구사항 ID를 가진 기존 QA 사례도 출력한다.

Markdown 기획서는 이전 판과 수정판에서 각각 `trace-draft.mjs`로 JSON을 만든다. 이 둘을 비교할 때는 영향표에서 `pointer`를 생략한다. 도구는 같은 `requirementId`의 규칙과 수용 기준을 대조한다. 표의 행 순서나 줄 번호만 달라지면 재검토를 요청하지 않는다.

결과가 `unchanged`면 추적하는 설정값이 같고 종료 코드는 0이다. `review_required`면 변경 전후 값과 다시 볼 대상을 출력하며 종료 코드는 3이다. 파일·설정·QA 연결이 빠진 경우에도 3이며 `incomplete`와 누락 이유를 기록한다. 실제 검사 결과와 사람 승인은 기존 QA 기록에서 관리한다.
