# Blender 캐릭터 리그 도구

기존 Crew Rig를 비활성화하고 아래 ZIP 하나만 설치한다.

| 용도 | 설치 파일 | 사용법 |
|---|---|---|
| FBX, GLB/glTF, Blend 캐릭터의 뼈와 가중치, 동작 보정 | [Character Rig 0.3.0](character_rig_tools-0.3.0.zip) | [범용판 가이드](character_rig_tools/GUIDE.md) |

GitHub에서 파일을 골랐다면 **Download raw file**을 누른다.
저장소 전체를 받았다면 이 폴더의 ZIP을 그대로 쓴다.

## 설치

1. Blender에서 **Edit > Preferences > Add-ons**를 연다.
2. 오른쪽 위 메뉴에서 **Install from Disk**를 누른다.
3. 위 표의 ZIP을 선택하고 해당 애드온을 활성화한다.
4. 3D 뷰에서 `N`을 누른다. **Character Rig** 탭을 연다.
5. 원본의 복사본으로 시작한다. 저장한 파일은 대상 엔진에서 다시 확인한다.

애드온은 Blender에 따로 설치한다. 데브팀의 Claude·Codex 설치 명령은 Blender 설정을 바꾸지 않는다.
다른 회사의 리깅 도구나 모델, 사용자 설정은 이 ZIP에 들어 있지 않다.

## 확인한 범위

Blender 5.3.0에서 등록과 해제를 두 번 반복하고 46동작 마네킹으로 GLB의 동작 이름과 뼈 개수를 확인한다.
한 개 선택, 두 개 선택, 선택 없음, 동작 포함 해제, 전체 선택을 검사한다. 선택한 동작 하나를 FBX로 내보내 다시 읽는다. 실제 캐릭터의 손 모양과 Unity 임포트 결과는 별도 검수가 필요하다.

## 다시 만들기

저장소 루트에서 실행한다. Python 표준 라이브러리만 쓴다.
첫 명령은 ZIP과 소스를 대조한다. 두 번째 명령은 ZIP을 다시 쓴다.

```sh
python blender-addons/build_zips.py --check
python blender-addons/build_zips.py
blender --background --factory-startup --python-exit-code 1 --python blender-addons/smoke.py
```

`UPSTREAM.json`은 범용판을 분리했을 때의 크루 소스 해시를 담는다.
