---
name: review-loop
description: >
  Codex와 Claude Code가 만든 2D·3D 아트와 기타 산출물을 같은 로컬 대시보드에 등록하고,
  사람의 승인·수정·거절과 구조화된 피드백을 공유해 다음 작업과 규칙 개선에 반영한다.
  "검수 대시보드", "결과 올려서 평가", "A/B 검토", "피드백 반영", "승인 목록" 요청에 사용.
---

# Review Loop

사람의 판정을 Codex와 Claude Code가 함께 읽는 로컬 검수 루프로 만든다. 데이터 정본은 대상
프로젝트의 `.review-loop/`이며 대화 메모리는 정본으로 쓰지 않는다.

## 공통 명령

```bash
node <플러그인>/skills/review-loop/scripts/review-loop.mjs init --project <프로젝트>
node <플러그인>/skills/review-loop/scripts/review-loop.mjs add --project <프로젝트> \
  --id chr.hero.walk --type sprite-animation --title "Hero walk" \
  --preview art/previews/hero-walk.png --artifact art/final/hero-walk.png --harness codex
node <플러그인>/skills/review-loop/scripts/review-loop.mjs summary --project <프로젝트>
node <플러그인>/skills/review-loop/scripts/review-loop.mjs serve --project <프로젝트> --port 4177
node <플러그인>/skills/review-loop/scripts/review-loop.mjs verify --project <프로젝트>
```

## 승인은 그 시점의 파일에 대한 승인이다

`add` 와 승인 시점에 산출물의 **내용 해시**(파일은 바이트, 폴더는 정렬된 경로+내용)를 기록한다.
조회는 원장을 변경하지 않는다. `summary`와 보드는 ID별 최신 버전을 표시한다. 변경·누락·기준 해시가 없는 승인은 검토 대상으로 보인다. 원본 경로가 있으면 프리뷰로 대체하지 않는다. 이전 버전과 사람 의견은 `summary --history --json`으로 조회한다.

```
node ... verify --project .     # 0 일치 · 1 변경 · 3 누락 또는 미확인
node ... reconcile --project .  # 변경된 승인만 review로 되돌리고 사유 기록
```

누락 파일은 기존 경로에 복구하고 다시 검사한다. 기준 해시가 없으면 사람이 원본을 확인해 다시 승인한다. 보드는 화면을 열 때 읽은 해시가 일치하는 최신 원본에만 결정을 기록한다.

`add`의 경로는 프로젝트 상대 경로로 기록한다. 3D 원본은 `--artifact`로 지정한다. `--preview`에 텍스처와 동작을 내장한 GLB를 넣으면 보드에서 회전·확대하고 클립을 골라 재생할 수 있다. 그림이나 턴테이블 영상도 쓸 수 있다. `--compare`에 이전 버전을 넣으면 두 결과를 나란히 본다.

## 작업 계약

1. 산출물을 만든 세션은 같은 stable ID의 새 버전을 `add`한다. `--harness codex|claude-code|human`을 남긴다.
2. 작업 시작 전과 피드백 반영 전 `summary`를 읽는다.
3. `revise` 피드백의 태그·점수·의견을 다음 버전에서 처리하고 새 버전으로 다시 등록한다.
4. `approve`가 있어야 manifest의 프로덕션 상태로 승격한다. 대시보드 승인은 파일을 자동 배포하지 않는다.
5. 한 번의 취향 피드백은 해당 에셋만 고친다. 반복 피드백은 대시보드의 규칙 후보로 모으고,
   사람이 직접 승격한 항목만 `.review-loop/rules.json`의 공통 규칙으로 사용한다.

## 판정 분리

- 자동 QA는 규격·회귀·접근성을 판정한다.
- 사람 검수는 스타일·정체성·가독성·동작과 최종 승인을 판정한다.
- 두 결과가 다르면 둘 다 보존한다. 자동 통과를 사람 승인으로 바꾸거나 사람 승인을 자동 QA 통과로 쓰지 않는다.

세부 데이터 형식은 [references/schema.md](references/schema.md)를 필요할 때 읽는다.

