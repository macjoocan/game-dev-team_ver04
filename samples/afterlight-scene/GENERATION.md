# GPT 이미지 생성 기록

내장 `imagegen`으로 생성했다. 별도 과금 API나 영상 생성 서비스를 호출하지 않았다. 원본은 `assets/source/`, 실행용 가공본은 `assets/`에 보관한다. 생성 이미지는 검토 상태다.

| 안정 ID | 원본 | 용도 | 생성 출력 ID |
|---|---|---|---|
| afterlight.environment.source | environment.png | 배경 원안, 보존용 | exec-a426bff7-03b2-46e2-b811-0c726ca36b5a |
| afterlight.hero.source | hero.png | 주인공 24포즈 | exec-5afdccef-d745-4534-ac88-b3ff674e36e1 |
| afterlight.enemy.source | enemy.png | 경비 8포즈 | exec-16e5ccc8-68d5-45a6-8398-39744fda9a2a |
| afterlight.foreground.source | foreground.png | 전경 기둥 | exec-af675422-effc-4796-a653-09c6a7768eaa |
| afterlight.architecture.source | architecture.png | 원경을 투명하게 분리한 건물 | exec-7c7b1a1a-34a1-4e04-b01d-df6dbaf3703d |
| afterlight.city.source | city.png | 별도 원경 도시 | exec-94499138-68a4-45fc-b654-d5b593203f76 |

## 생성에 사용한 프롬프트

### 배경 원안

Create an ORIGINAL production game background asset, cinematic high-bit pixel art for a 2.5D side-scrolling game. Landscape wide 16:9 composition. An abandoned industrial tram depot underneath an elevated railway, at rainy blue hour. Deep desaturated blue-green shadows, glowing amber sodium lamps in the upper right, a narrow warm-lit service doorway on the far right, beautifully intricate weathered brick and corrugated metal, hanging cables, large girders, ivy, steaming vents, distant smoky city glimpsed between structures. Two broad light shafts slope down across the scene. Rich, believable pixel clusters, detailed environmental storytelling, atmospheric depth, confident art direction. Side-on camera, orthographic gameplay perspective, NO perspective road leading into distance. CRITICAL: clear uninterrupted horizontal walkable pavement baseline at 79 percent image height across the whole width; bottom 21 percent is wet dark pavement with subtle amber reflections. Keep walking lane empty of obstacles. Architecture fills upper area, strongest detail in middle-distance. Small amber electrical service cabinet near right doorway. Dark corners, restrained bright highlights. No characters, no enemies, no UI, no readable text, no watermark, no borders or letterbox. Render an original place with cinematic pixel-art lighting; not a copied game screenshot. Background should remain readable, not crushed into black.

### 주인공

A production 2D GAME CHARACTER ANIMATION SPRITE SHEET on genuinely transparent background. Original adult female courier, natural six-head tall proportions, silver-white short bob hair, dark rust-red cropped leather jacket, muted teal scarf, black fitted cargo pants, dark boots, a small messenger satchel, holding a short straight shock baton in right hand. Cinematic high-bit pixel art, clean discrete pixel clusters, grounded anatomy, strong readable silhouette, warm subtle rim light, matches moody industrial cyberpunk environment. Strict right-facing SIDE VIEW for EVERY pose. Exactly 24 separate full-body poses arranged precisely in a regular SIX COLUMN by FOUR ROW grid of equal square cells. Every character fully inside their own cell with generous transparent margin. NO overlap, no text, no grid lines, no background, no ground or shadows. Same body size, costume, weapon and foot-baseline in every cell. Row 1: SIX distinct frames of a full WALK cycle, alternate left and right leg crossing, arms counter-swing, baton low. Row 2: SIX distinct frames of a full RUN cycle, forward torso lean, large stride, airborne passing poses. Row 3: SIX successive frames of a powerful short baton melee attack: ready, rear windup, sharp forward swing, full forward extension, follow-through, recovery. Right hand stays attached to baton, only TWO arms. Row 4: two calm standing idle poses, then two recoiling hurt poses, then two low forward dodging poses. Carefully drawn anatomically consistent hand animation; NOT an illustration poster, this is an animation texture atlas. Each character about 68 percent cell height, evenly spaced, center of body at cell center. Landscape sheet with aspect ratio 3:2.

### 경비

Production high-bit pixel art animation SPRITE SHEET, genuinely TRANSPARENT background. Exactly EIGHT full-body poses in a FOUR COLUMN, TWO ROW regular equal-square-cell grid, landscape 2:1. An original bulky industrial security android, cream-white armored helmet and shoulder plates, a single narrow amber visor, dark steel mechanical joints, ochre utility coat panels, thick dark boots, empty hands with heavy gauntlets. Adult human-sized but broad shoulders, no human face. All facing RIGHT in strict SIDE VIEW, consistent scale and foot baseline, generous clear transparent margin, no intercell overlap. Row1: idle standing alert, left-leg-forward walking, passing walk, right-leg-forward walking. Row2: combat windup gauntlet pulled back, fully extended forward punch, recoil from being hit, kneeling defeated powered-down pose. Exactly two arms and two legs attached naturally. Sharp readable pixel clusters and restrained cinematic warm rim light, dark blue shadow colors. No text, no grid lines, NO painted background, NO ground shadow, no glow cloud outside silhouette. Texture atlas usable directly in side-scrolling industrial game. Character standing height 73 percent cell height; all full figures and hands inside cells.

### 전경 기둥

A single foreground scenery asset for a cinematic industrial pixel-art side-scroller, isolated on genuinely TRANSPARENT background. A tall narrow dark steel railway support girder with diagonal braces, two hanging cable loops and a small clump of ivy wrapped around the lower section. Rust chips, rivets and worn paint, almost silhouette dark desaturated blue steel with subtle amber edge light on right side, high-bit pixel-art clusters. Full object visible from top to bottom, vertical portrait composition, generous transparent margin around entire object. No scenery behind it, no floor, no people, no text, no drop shadow, no gradient background. This is a reusable 2D foreground parallax layer; object has see-through gaps between braces. Detailed restrained texture, chunky readable silhouette.

### 건물 분리 편집

입력은 새로 생성한 `environment.png`이며 투명 배경 옵션을 사용했다.

Edit this game background into a layered 2.5D scene foreground architecture plate. Preserve the exact original full composition, dimensions, framing, color, pixel-art style and all architecture, pavement, warm lights, plants, train shed, elevated railway bridge and central riveted support column. ONLY remove the distant blue SKY AND DISTANT CITY SKYLINE seen THROUGH the open area under the bridge behind the central column, and the tiny visible open sky areas above the bridge. Those distant sky/city regions must become genuinely transparent holes. Keep the central column intact and opaque, keep both near buildings and walls intact and opaque, keep all the wet ground completely opaque. The openings through which the distant city was visible should now show transparent alpha so another moving skyline layer can be composited behind this plate. Do NOT replace the removed region with a color or painted checkerboard. No other changes, no crop, no new objects, no text.

### 원경 도시

Original distant skyline BACKGROUND LAYER for a cinematic high-bit pixel art industrial game, landscape 16:9. Rainy blue-hour city: layered silhouettes of brick factory towers, chimneys and old apartment blocks, scattered tiny amber-lit windows, soft desaturated blue teal fog, a few chimney smoke wisps. Entire image distant environmental panorama with no near objects. Tall smokestacks clustered in middle, lower broad roofs below. Upper third is overcast dark blue sky, center and lower two thirds are layered distant city architecture. Subtle readable pixel clusters, moody cinematic atmosphere, restrained contrast so this sits BEHIND a darker detailed railway depot. The architecture is a postindustrial retro-futurist original city, no recognizable landmark, no characters, no text, no logos, no street foreground, no UI. Slight warmer light on the right edge, cool blue left.
