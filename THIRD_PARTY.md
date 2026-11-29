# Credits and licenses

## Dark Tavern baseline

The game derives from [zsf11221/pixel-dungeon-shooter at b4d57c55](https://github.com/zsf11221/pixel-dungeon-shooter/tree/b4d57c55abf4a40cf8fdf8d895f4cc7228949d86). The source tree contained only `index.html` and `README.md`, with no standalone license. Pre-existing inline pixel sprites, screenshots and other artwork retain their original rights and provenance. This branch grants no new license to baseline material.

## Rendering references

OpenPixel's root and the six demo-specific license files are all the same MIT license, © 2026 喵老弟 / MarkMFFF. See [the reference revision](https://github.com/ma1902056219-coder/openpixel/tree/1ab8e4b24c1c42760987961f52be538782a4fb96), the [recorded MIT notice](licenses/OpenPixel-MIT.txt) and the original source for the individual works. Dark Tavern ships its own effects implementation and does not bundle the demo pages, assets or source code.

| OpenPixel study | Applied in Dark Tavern |
| --- | --- |
| iron-flower | Velocity, fade and downsampling of forge embers |
| plasma-globe | Branching, high-contrast arc silhouettes as a prototype reference for lightning |
| light-painting | Inward portal particles around staggered light trails |
| rose-window | Gothic window framing and colored light placement for the tavern |
| ferrofluid | Advancing highlights and edge contrast in the corrosive cloud |
| bell-at-dawn | Timing and light changes that make world events visibly distinct |

## FreeGameSprites — Boss warning icons

The three native-size PNGs below ship with the browser version and are embedded in the single-file offline build. Their item records and the [Dungeon Tileset and Props pack](https://freegamesprites.com/zh/packs/dungeon) declare CC0. The pack's [license notice](licenses/FreeGameSprites-Dungeon-CC0.txt) is included here.

| Project icon | Pack record | Native size |
| --- | --- | --- |
| `assets/boss/inferno.png` | [Dungeon Wall Torch](https://freegamesprites.com/zh/assets/dungeon-wall-torch) | 16 × 28 |
| `assets/boss/frost.png` | [Magic Crystal](https://freegamesprites.com/zh/assets/dungeon-magic-crystal) | 14 × 20 |
| `assets/boss/summon.png` | [Skull Pile](https://freegamesprites.com/zh/assets/dungeon-skull-pile) | 24 × 16 |

## New assets

- `assets/iron-and-ember.webp` — original environment image generated for this game and resized for the 1000 × 620 world canvas.
- `assets/catacomb-masonry.png` and `assets/vault-props.png` — original tile and prop atlases authored in the included Python generators.
- `assets/icons/` — original HUD icons. The baseline referenced the four files but its Git tree did not contain them.
- `src/entities.js` — original pixel silhouettes. It includes six class bodies and three monster sprites previously using aliases.
