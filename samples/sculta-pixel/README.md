# 수정항 도트와 3D 비교

![수정 광장](square.png)

[index.html](index.html)을 로컬 브라우저에서 연다.
오른쪽 아래 버튼으로 같은 장면의 도트 크기와 3D 표시를 바꾼다.
[마을 제작과 검사 방법](../sculta-village/README.md)에서 실행 명령을 확인한다.

| 1536×960 화면 기준 | 도트 격자 |
|---|---|
| [큰 도트](chunky.png) | 256×160 |
| [기본 도트](harbor.png) | 384×240 |
| [작은 도트](fine.png) | 512×320 |

마을 전체에는 [80색 팔레트](palette.json)를 쓴다. 화면 크기에 맞춰 정수 배율을 고른다.
원본 카메라와 조명은 함께 쓴다. [야시장](market.png)과 [선착장](pier.png)에서도 같은 팔레트를 적용한다.
화면 글자와 버튼은 격자 검사에서 제외했다.

## 검사 기록

```text
Offline WebGL2, 4 styles, 4 views, 390 x 844, errors: 0
harbor 384 240 colors 74 outside 0 grid errors 0
square 384 240 colors 77 outside 0 grid errors 0
market 384 240 colors 76 outside 0 grid errors 0
pier 384 240 colors 77 outside 0 grid errors 0
chunky 256 160 colors 73 outside 0 grid errors 0
fine 512 320 colors 77 outside 0 grid errors 0
```

첫 검사에서 수정과 시계판은 전색맹 모의 화면의 색차가 8.1이었다.
수정은 밝게 하고 시계판은 호박색을 짙게 했다. 같은 조건에서 색차가 13.1로 올랐다.
[검사 대상 네 쌍](pairs.json)은 모두 색차 기준 10 이상을 충족했다.

여섯 장의 정지 화면을 검사했다. 회전 중 얇은 선이 깜빡일 수 있다.
모바일에서는 브라우저의 작은 화면만 확인했다. 실제 기기의 속도는 측정하지 않았다.
