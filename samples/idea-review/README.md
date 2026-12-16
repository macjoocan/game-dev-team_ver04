# 항로 예제

[비교 결과](report.md) · [관찰 계획](protocol.md) · [기획안](ideas.json) · [실제 프로젝트 연결 방법](../../skills/balance-sim/references/idea-review.md)

두 구간을 모두 안전하게 지나면 화물을 배달한다.
봇은 예보가 가리키는 안전한 길을 따른다.
기준안의 예보 정확도는 60%다.
구름 방향은 70%, 폭풍 위치는 95%로 가정했다.
그림을 보여 주면 사람이 이렇게 행동한다는 뜻은 아니다.

봇 승률 목표는 35~55%로 설정했다.
우회 선택률의 목표는 10%p 증가, 최소 표본은 집단별 30명으로 두었다.
도구의 경계 처리를 확인하려고 정한 합성 조건이다.
실제 프로젝트에 그대로 쓰지 않는다.

## 실행

저장소 루트에서 실행한다. 첫 명령은 새 폴더가 필요하다.
실제 프로젝트의 플레이 기록과 분리된 샘플에서만 돌린다.

```sh
node samples/idea-review/demo.mjs out/route-demo
node scripts/idea-review.mjs out/route-demo/ideas.json --protocol
node scripts/idea-review.mjs out/route-demo/ideas.json
```

첫 명령은 기존 스캐폴드를 만든 뒤 예제의 게임 로직과 목표를 넣는다.
대안별로 기준안과 같은 시드에서 1,000쌍을 실행한다.
마지막 명령은 폭풍 위치 안의 승률이 상한을 넘어 1로 끝난다.
구름 방향 안은 사람 플레이를 확인할 후보다.
실제 사람 기록은 생성하지 않는다.
