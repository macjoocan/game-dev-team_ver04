# 구름섬 체험실

[직접 플레이](index.html) · [기획 설정](plan.json) · [다른 기획안 적용하기](../../skills/concept-discovery/references/genre-play.md)

`index.html`을 열고 장르와 A·B·C 중 하나를 고른다.
다른 안으로 옮겨도 원래 진행 상황을 유지한다.
세 안 비교에서 같은 판의 최근 시도를 살펴본다.

| 게임 | 조작 | 비교할 선택 |
|---|---|---|
| 노을 지붕 달리기 | 시작 후 스페이스바나 점프 버튼 | 별을 얻으려고 점프 시점을 바꾸는가? |
| 이끼탑의 열쇠 | 방향키나 화살표 버튼 | 유령을 피해 돌아갈까, 보호막으로 통과할까? |
| 별빛 수리소 | 칸을 누르면 상하좌우도 바뀐다 | 틀린 수를 취소할까, 힌트를 쓸까? |
| 태양 조각 공방 | 시작 후 설비 구매와 가속 | 초반 투자와 가속 중 어느 쪽을 먼저 고르는가? |

## 검사 재현

저장소 루트에서 실행한다. 브라우저 검사는 Chrome과 `playwright-core`가 필요하다.
기본 설치 경로가 다르면 `CHROME_PATH`를 지정한다. 검사 결과 폴더는 새 경로를 쓴다.

```sh
node --test test/genre-play.test.mjs
node samples/genre-play/browser-check.mjs out/genre-check
node scripts/genre-play.mjs samples/genre-play/plan.json --verify out/genre-check/log.json
```

예제 수치는 조작과 규칙을 확인하기 위해 정했다. 실제 플레이테스트 결과는 아직 없다.
