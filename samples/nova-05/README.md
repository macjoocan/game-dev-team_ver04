# 노바 05 · 비행선 항해사

[정적 모델](nova.glb) · [얼굴 원화](reference.png) · [의상 원화](long.png) · [제작 기록](../../docs/art/3d-character-current-memory.md)

![노바 05의 네 방향](turnaround.png)

## 새 PC에서 보기

Blender의 파일 메뉴에서 가져오기를 선택한다.
glTF 2.0으로 `nova.glb`를 연다.
재질 미리보기에서 머리카락과 제복을 확인한다.
Godot에서는 프로젝트에 GLB를 복사해 장면으로 연다.
텍스처는 GLB에 들어 있다. 이 파일에는 뼈와 애니메이션이 없다.

## 제작 소스

`model.py`는 노바 전용 모델 생성 코드다.
`material.py`가 표면 재질과 UV를 만들고 GLB와 Blender 파일을 저장한다.
`names.py`는 내보낸 메시 이름을 정리한다.
`export_static.py`는 대기 동작의 32프레임에서 외형만 내보낸다.

원본 동작과 리그는 내부 연구용이다.
같은 70본 보정본이 있는 PC에서만 아래 절차를 쓸 수 있다.
일반 모델에는 [사람형 보정 도구](../../skills/asset-3d-pipeline/references/character-workbench.md)를 사용한다.

### 보정본이 있는 PC에서 재생성

Blender 5.3을 사용했다. 아래 명령은 저장소 루트에서 실행한다.
작업용 사본을 만들고 기존 출력 경로는 덮어쓰지 않는다.

```powershell
$job = Join-Path (Get-Location) "out/nova-rebuild"
if (Test-Path $job) { throw "새 출력 폴더를 지정하세요" }
New-Item -ItemType Directory -Path $job, "$job/maps", "$job/final" -Force | Out-Null
Copy-Item samples/nova-05/*.py, samples/nova-05/reference.png $job
blender -b --factory-startup --disable-autoexec out/crew-fit/final/character.blend --python-exit-code 1 -P "$job/model.py"
if ($LASTEXITCODE) { throw "모델 생성 실패" }
blender -b --factory-startup --disable-autoexec "$job/final/character.blend" --python-exit-code 1 -P "$job/export_static.py" -- "$job/nova.glb"
```

[검사 출력](checks.txt)의 `nova`는 내부 애니메이션 검수본이다.
`source`는 보정 전 동작을 같은 외형에 적용한 대조군이다.
정적 GLB는 마지막 내보내기 검사에서 따로 확인했다.
표정 변화와 게임용 LOD, 충돌체는 아직 없으며 외형은 검수 중이다.
