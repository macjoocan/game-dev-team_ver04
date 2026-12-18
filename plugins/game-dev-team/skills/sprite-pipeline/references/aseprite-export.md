# Aseprite 원본 편집과 내보내기

`.aseprite`를 편집 원본으로 두고 프레임 길이는 타임라인, 클립은 태그, 피벗은 이름 있는 slice에 저장한다. 피벗 좌표는 slice 기준이므로 엔진 임포터의 좌표계에 맞춰 변환한다.

## 편집 연결 (선택)

[letsagents/aseprite-mcp](https://github.com/letsagents/aseprite-mcp)는 Node.js 20 이상과 Aseprite 실행 파일이 필요하다. `aseprite`가 PATH에 없으면 호스트에 `ASEPRITE_PATH`를 실제 바이너리 경로로 설정한다. macOS 앱의 경우 보통 `/Applications/Aseprite.app/Contents/MacOS/aseprite`다.

```sh
codex mcp add aseprite -- npx -y @letsagents/aseprite-mcp@1.0.0
claude mcp add --scope local aseprite -- npx -y @letsagents/aseprite-mcp@1.0.0
```

두 호스트에서 같은 원본을 동시에 편집할 때는 각자 복사본에서 작업한다. 이 서버의 레이어·프레임 편집을 사용해도 내보내기는 아래 CLI를 공통으로 쓴다.
기존 `palette-force`가 생성한 Lua를 이 서버에 넘길 때는 `script_execute`의 `lua_code` 인자를 쓴다.

## 내보내기와 QA

```sh
node skills/sprite-pipeline/scripts/export-aseprite.mjs art/hero.aseprite --out out/hero
node skills/sprite-pipeline/scripts/sprite-qa.mjs out/hero/sheet.json --aseprite-tag walk --out out/hero-walk-qa
```

내보내기는 새 출력 폴더에 같은 크기의 가로 프레임 PNG와 Aseprite JSON을 함께 저장한다. JSON의 `duration`, `meta.frameTags`, `meta.slices`를 엔진 적용에 사용한다. QA는 선택한 태그의 원본 프레임 순서를 검사한다. 태그가 없으면 PNG에 대해 `--frames N`으로 검사할 수 있다. 한 장짜리 동작은 시퀀스 QA의 최소 2장 조건을 충족하지 않으므로 실제 표시 크기에서 육안 확인한다.

[공식 Aseprite CLI 문서](https://aseprite.org/docs/cli/)
