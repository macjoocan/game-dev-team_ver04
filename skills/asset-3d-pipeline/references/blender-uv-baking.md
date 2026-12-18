# Blender 리토폴로지·UV·베이킹

[EL4CTEO/blender-skills](https://github.com/EL4CTEO/blender-skills)의 Blender 5.2 이상용 절차를 참고한다. 아래 경로는 Blender 5.3.0에서 검증한 [리비전](https://github.com/EL4CTEO/blender-skills/tree/ab601e27a247c18773924188eb580f81c561b249) 기준이다. Codex와 Claude Code 모두 동일한 Blender 백그라운드 명령을 사용할 수 있다.

- [blender-retopology-uv](https://github.com/EL4CTEO/blender-skills/tree/ab601e27a247c18773924188eb580f81c561b249/skills/blender-retopology-uv) — 원본을 보존하고 복사본에서 Decimate·Planar를 비교한다. 변형이 큰 캐릭터는 관절 루프와 실루엣을 먼저 확인한다. UV 해상도·여백·텍셀 밀도는 프로젝트 예산에 맞춘다.
- [blender-texture-baking](https://github.com/EL4CTEO/blender-skills/tree/ab601e27a247c18773924188eb580f81c561b249/skills/blender-texture-baking) — 로우폴리 UV와 노멀을 먼저 검사한다. 로우에서 재질만 굽는 경우와 하이폴리에서 노멀을 투영하는 경우를 구분한다. 엔진 임포트에서 노멀 방향과 AO·Roughness·Metallic 채널을 확인한다.

## 공용 실행 예시

외부 저장소의 해당 리비전을 별도 경로에 체크아웃한다. 아래 `<upstream>`은 그 복제본 경로, `blender`는 Blender 실행 파일이다. macOS에서는 `/Applications/Blender.app/Contents/MacOS/Blender`를 쓸 수 있다. `Crate`는 실제 메시 이름으로 바꾼다.

```sh
blender --background model.blend --python-exit-code 1 --python "<upstream>/skills/blender-retopology-uv/scripts/uv_pack.py" -- --objects Crate --method smart --res 1024 --margin-px 8 --save crate-uv.blend
blender --background crate-uv.blend --python-exit-code 1 --python "<upstream>/skills/blender-texture-baking/scripts/bake_maps.py" -- --low Crate --maps basecolor roughness --res 1024 --margin-px 8 --out //baked
```

두 스크립트의 `@@JSON@@` 결과에서 `ok`와 저장 경로를 확인한다. 하이폴리 투영이 필요하면 두 번째 명령에 `--high Crate_high --maps normal ao`를 사용하고 투영 누락·이음매를 비교한다. 최종 GLB에는 기존 익스포트 체크리스트와 Khronos 검사를 적용한다.
