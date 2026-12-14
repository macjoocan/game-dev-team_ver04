# Sculta 야간 작업장 소품

![Blender와 두 가지 도트 방식](comparison.png)

[index.html](index.html)을 로컬 브라우저에서 연다.
모델과 방향을 선택하면 Blender 렌더, 단순 축소, PixelOE를 같은 각도에서 볼 수 있다.
[수정항](../sculta-village/README.md)은 이 소품 네 가지를 조합한 마을이다.

## 파일 선택

- 루트의 `.sculta`와 `.glb`는 부품별 원본이다.
- `models/`에는 UV를 펼친 GLB가 있다. [yard.blend](yard.blend)에서 모두 열어 볼 수 있다.
- `renders/`는 384px 원본이다. `nearest/`와 `pixeloe/`에는 96px 프레임과 시트가 있다.
- [manifest.json](manifest.json)의 `assets[].pivot`은 왼쪽 위가 기준이다. 각 프레임의 파일명과 각도도 여기서 확인한다.

## 제작과 검증

[Sculta 설치와 실행 방법](../../skills/asset-3d-pipeline/references/sculta.md)에 따라 새 결과는 `out/sculta-lab`에 만든다.
원본 소품을 바꾸고 싶다면 별도 폴더에서 레시피를 수정하고 `--recipes`로 지정한다.
검증한 GLB만 마을의 입력 폴더인 `samples/sculta-lab/models`에 반영한다.

부품별 검사에서 잡지 못한 창틀 겹침은 Blender에서 다시 열어 찾았다.
창 간격을 조정한 뒤 [최종 검사](qa.json)를 통과했다.
중복 정점과 일부 내부 면 경고는 남았다.
[용량과 도트 비교 기록](../../skills/asset-3d-pipeline/references/lessons/2026-12-14-sculta.md)에 측정치를 정리했다.

```text
qa-crate 0
qa-crystal 0
qa-factory 0
qa-lamp 0
check-nearest 0
check-pixeloe 0
```

소품 검사에는 Sculta 0.4.6, Blender 5.3, PixelOE 1.0.0의 legacy 경로를 썼다.
[MCP 검사 원문](mcp/mcp.json)에 연결 결과와 시험용 모델 정보가 있다.
