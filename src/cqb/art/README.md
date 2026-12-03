# 交界行动美术接入

收到素材后，统一放进 `public/assets/cqb/`，在 [catalog.js](catalog.js) 绑定对应项。路径相对于这个目录。各项可以分批替换，空项沿用内置素材。

| 清单项 | 文件和约定 |
| --- | --- |
| `cover` | 大厅封面。可替换 `cover.webp`，或更新文件名和原图尺寸。 |
| `icons` | HUD、指令和镜头图标。用对应图标名绑定 SVG 或透明 PNG/WebP，镜头图标名以 `camera-` 开头。 |
| `models.operator` | `stand`、`crouch`、`prone` 各可绑定一份 GLB。模型默认朝 +X，使用 Y 轴向上。可选 `yaw` 以弧度修正朝向。 |
| `models.structures` | 墙、掩体、货架、车头、车尾和箱子等单格 GLB，使用相同的 Y 轴与朝向约定。 |
| `textures` | 室内外地面底色纹理，按每格重复。可用 PNG、WebP 或 JPEG。 |

GLB 建议内嵌材质和纹理。替换模型显示在现有格位，游戏代码继续处理碰撞、视野、阵营标记和回放。Canvas 回退使用内置图形。

开发时用 `npm run dev` 查看大厅、对局和地图编辑器。试玩包用 `npm run build:cqb-preview` 构建，素材会一并打包到 `dist-cqb-preview/cqb/assets/cqb/`。
