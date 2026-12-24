/**
 * Building views.
 *
 * A building is a Container sitting on the centre of its footprint: the
 * rendered sprite (or a coloured diamond when there is no art), plus the
 * little overlays that change over time — construction site, progress bar,
 * health bar, rubble.
 */

import Phaser from 'phaser';
import type { Age, BuildingData, BuildingDefinition, BuildingType } from '@shared/types';
import { BUILDINGS, TILE_WIDTH_HALF, TILE_HEIGHT_HALF } from '@shared/constants';
import { formatDuration } from '@shared/game/formulas';
import { getBuildingTexture } from '../ui/buildingCatalog';
import { depthOf, gridToWorld } from '../iso';
import { WALL_CORNER_KEY, propKey, spriteBox } from '../assets';
import { cellKey, shouldMirrorWall, wallVariant } from '../systems/wallTiling';

/**
 * Sprite alignment calibration.
 *
 * The sprites are building-only renders (no baked ground or shadow), cropped
 * tight and centred on a square with a uniform margin, so the building is
 * horizontally centred and its base sits at ~SPRITE_BASE_Y down the image.
 *
 * We anchor that base point at the footprint's front (south) vertex so the
 * building's base diamond covers the selected tiles, and scale the sprite so
 * its width roughly matches the footprint's isometric width.
 */
/** Width of the building's base as a multiple of the footprint's width. */
const BASE_FOOTPRINT_FACTOR = 1.09;
// Fences: sized so the merlon pattern lands an INTEGER number of crenellations
// per tile-step (≈2). Adjacent wall cells are one tile apart, so identical
// sprites a tile apart only line up when (tile-step / merlon-period) is a whole
// number — otherwise the crenellation phase drifts and bunches at every seam.
const WALL_FOOTPRINT_FACTOR = 1.25;
const WALL_BASE_Y = 0.92;            // wall base position within the cropped image
/** Tall, narrow art must not tower over the map: cap height as a multiple of footprint width. */
const MAX_HEIGHT_FACTOR = 2;
const HEIGHT_CAP: Partial<Record<BuildingType, number>> = { tower: 1.35 };

function isoWidthOf(def: BuildingDefinition): number {
  return (def.width + def.height) * TILE_WIDTH_HALF;
}

function isoHeightOf(def: BuildingDefinition): number {
  return (def.width + def.height) * TILE_HEIGHT_HALF;
}

/**
 * Place and scale a building sprite within its container.
 *
 * Sprites are building-only renders on a transparent square. We measure the
 * opaque area, scale it so the building's base matches the footprint, and
 * stand its lowest point on the front (south) vertex of its base diamond.
 */
function placeSprite(sprite: Phaser.GameObjects.Image, def: BuildingDefinition): void {
  if (def.allowAdjacent) {
    sprite.setOrigin(0.5, WALL_BASE_Y);
    sprite.setScale((isoWidthOf(def) * WALL_FOOTPRINT_FACTOR) / sprite.width);
    sprite.y = isoHeightOf(def) / 2;
    return;
  }
  const box = spriteBox(sprite.scene, sprite.texture.key);
  if (!box) return;
  const contentWidth = box.x1 - box.x0;
  const contentHeight = box.y1 - box.y0;
  let scale = (isoWidthOf(def) * BASE_FOOTPRINT_FACTOR) / contentWidth;
  const maxHeight = isoWidthOf(def) * (HEIGHT_CAP[def.type] ?? MAX_HEIGHT_FACTOR);
  if (contentHeight * scale > maxHeight) scale = maxHeight / contentHeight;
  sprite.setOrigin((box.x0 + box.x1) / 2 / box.width, box.y1 / box.height);
  sprite.setScale(scale);
  // A base diamond is half as tall as it is wide; its front vertex sits a
  // quarter of the width below the centre.
  sprite.y = Math.min(isoHeightOf(def) / 2, (contentWidth * scale) / BASE_FOOTPRINT_FACTOR / 4);
}

/** Fit a ground prop (rubble, construction site) onto a footprint. */
function placeProp(sprite: Phaser.GameObjects.Image, def: BuildingDefinition, factor = 1.05): void {
  sprite.setOrigin(0.5, 0.8);
  sprite.setScale((isoWidthOf(def) * factor) / sprite.width);
  sprite.y = isoHeightOf(def) / 4;
}

export function drawDiamond(
  graphics: Phaser.GameObjects.Graphics,
  definition: BuildingDefinition,
  color: number,
  alpha: number,
  outline = 0x000000
): void {
  graphics.clear();
  const w = isoWidthOf(definition) / 2;
  const h = isoHeightOf(definition) / 2;
  graphics.fillStyle(color, alpha);
  graphics.lineStyle(2, outline, alpha);
  graphics.beginPath();
  graphics.moveTo(0, -h);
  graphics.lineTo(w, 0);
  graphics.lineTo(0, h);
  graphics.lineTo(-w, 0);
  graphics.closePath();
  graphics.fillPath();
  graphics.strokePath();
}

export function footprintCentre(type: BuildingType, row: number, col: number): { x: number; y: number } {
  const def = BUILDINGS[type];
  return gridToWorld(row + def.height / 2, col + def.width / 2);
}

export class BuildingView extends Phaser.GameObjects.Container {
  public info: BuildingData;
  public readonly definition: BuildingDefinition;
  private age: Age;
  private sprite: Phaser.GameObjects.Image | null = null;
  private fallback: Phaser.GameObjects.Graphics | null = null;
  private site: Phaser.GameObjects.Image | null = null;
  private overlay: Phaser.GameObjects.Container;
  private bar: Phaser.GameObjects.Graphics;
  private label: Phaser.GameObjects.Text;
  private wallKey: string | null = null;
  private wallFlip = false;
  private ruined = false;

  constructor(scene: Phaser.Scene, info: BuildingData, age: Age) {
    const centre = footprintCentre(info.type, info.row, info.col);
    super(scene, centre.x, centre.y);
    this.info = { ...info };
    this.age = age;
    this.definition = BUILDINGS[info.type];

    this.bar = scene.add.graphics();
    this.label = scene.add.text(0, -9, '', {
      fontFamily: 'system-ui, sans-serif',
      fontSize: '11px',
      fontStyle: 'bold',
      color: '#ffffff',
      stroke: '#10151c',
      strokeThickness: 3,
    }).setOrigin(0.5, 1).setResolution(2);
    this.overlay = scene.add.container(0, -isoHeightOf(this.definition) / 2 - 10, [this.bar, this.label]);

    this.buildVisual();
    this.add(this.overlay);
    this.setDepth(depthOf(info.row + this.definition.height / 2, info.col + this.definition.width / 2));
    scene.add.existing(this);
  }

  get buildingId(): string {
    return this.info.id;
  }

  get buildingType(): BuildingType {
    return this.info.type;
  }

  private buildVisual(): void {
    const texture = getBuildingTexture(this.info.type, this.age);
    if (texture && this.scene.textures.exists(texture.key)) {
      this.sprite = this.scene.add.image(0, 0, texture.key);
      placeSprite(this.sprite, this.definition);
      this.addAt(this.sprite, 0);
    } else {
      this.fallback = this.scene.add.graphics();
      drawDiamond(this.fallback, this.definition, this.definition.color, 1);
      this.addAt(this.fallback, 0);
    }
    this.refreshState();
  }

  /** Bring the view in line with fresh data (new position, level, age, timers). */
  sync(info: BuildingData, age: Age): void {
    const moved = info.row !== this.info.row || info.col !== this.info.col;
    const ageChanged = age !== this.age;
    this.info = { ...info };
    this.age = age;
    if (moved) {
      const centre = footprintCentre(info.type, info.row, info.col);
      this.setPosition(centre.x, centre.y);
      this.setDepth(depthOf(info.row + this.definition.height / 2, info.col + this.definition.width / 2));
    }
    if (ageChanged && this.sprite && !this.wallKey) {
      const texture = getBuildingTexture(info.type, age);
      if (texture && this.scene.textures.exists(texture.key) && this.sprite.texture.key !== texture.key) {
        this.sprite.setTexture(texture.key);
        placeSprite(this.sprite, this.definition);
      }
    }
    this.refreshState();
  }

  private refreshState(): void {
    const building = !!this.info.constructionEndsAt;
    const main = this.sprite ?? this.fallback;
    if (building) {
      const key = propKey('construction');
      if (!this.site && this.scene.textures.exists(key)) {
        this.site = this.scene.add.image(0, 0, key);
        placeProp(this.site, this.definition, 1.15);
        this.addAt(this.site, 0);
      }
      main?.setAlpha(this.site ? 0.28 : 0.5);
    } else {
      this.site?.destroy();
      this.site = null;
      main?.setAlpha(1);
    }
  }

  /** Redraw the construction / upgrade countdown. */
  updateProgress(now: number): void {
    const start = this.info.constructionStartedAt ?? this.info.upgradeStartedAt;
    const end = this.info.constructionEndsAt ?? this.info.upgradeEndsAt;
    if (!start || !end || this.ruined) {
      if (this.label.text !== '') {
        this.bar.clear();
        this.label.setText('');
      }
      return;
    }
    const progress = Phaser.Math.Clamp((now - start) / Math.max(1, end - start), 0, 1);
    this.drawBar(progress, this.info.upgradeEndsAt ? 0x5ec8ff : 0xffc94d);
    this.label.setText(formatDuration((end - now) / 1000));
  }

  private drawBar(fraction: number, color: number): void {
    const width = 46;
    this.bar.clear();
    this.bar.fillStyle(0x10151c, 0.85);
    this.bar.fillRoundedRect(-width / 2 - 2, -8, width + 4, 9, 3);
    this.bar.fillStyle(color, 1);
    this.bar.fillRoundedRect(-width / 2, -6, Math.max(2, width * fraction), 5, 2);
  }

  /** Keep overlays readable at any zoom. */
  setOverlayScale(scale: number): void {
    this.overlay.setScale(scale);
  }

  /**
   * Set the sprite texture and horizontal mirror (wall autotiling). The two
   * isometric wall orientations are the same well-lit art mirrored across X.
   */
  setSpriteTexture(key: string, flipX = false): void {
    if (!this.sprite || !this.scene.textures.exists(key)) return;
    if (this.wallKey === key && this.wallFlip === flipX) return;
    this.wallKey = key;
    this.wallFlip = flipX;
    if (this.sprite.texture.key !== key) {
      this.sprite.setTexture(key);
      placeSprite(this.sprite, this.definition);
    }
    this.sprite.setFlipX(flipX);
  }

  /** Selection glow. */
  setHighlighted(on: boolean): void {
    if (this.sprite) {
      if (on) this.sprite.setTint(0xfff2b0);
      else this.sprite.clearTint();
    }
  }

  // ---- Battle ----

  setHealth(hp: number, maxHp: number): void {
    if (this.ruined) return;
    if (hp >= maxHp) {
      this.bar.clear();
      return;
    }
    const fraction = Phaser.Math.Clamp(hp / maxHp, 0, 1);
    const color = fraction > 0.5 ? 0x6fdc5a : fraction > 0.25 ? 0xffc94d : 0xff5a4d;
    this.drawBar(fraction, color);
  }

  /** Brief warm tint when hit. */
  flash(): void {
    if (!this.sprite || this.ruined) return;
    this.sprite.setTint(0xff9d8a);
    this.scene.time.delayedCall(70, () => {
      if (this.sprite && !this.ruined) this.sprite.clearTint();
    });
  }

  ruin(): void {
    if (this.ruined) return;
    this.ruined = true;
    this.bar.clear();
    this.label.setText('');
    this.sprite?.setVisible(false);
    this.fallback?.setVisible(false);
    if (this.definition.allowAdjacent) return; // walls just vanish
    const key = propKey(this.definition.width >= 3 ? 'rubble_large' : 'rubble_small');
    if (this.scene.textures.exists(key)) {
      const image = this.scene.add.image(0, 0, key);
      placeProp(image, this.definition, 0.95);
      this.addAt(image, 0);
    } else {
      const graphics = this.scene.add.graphics();
      drawDiamond(graphics, this.definition, 0x3a342c, 0.75, 0x1d1a16);
      this.addAt(graphics, 0);
    }
    // Rubble lies flat: draw it under anything still standing nearby.
    this.setDepth(this.depth - 15);
  }

  get isRuined(): boolean {
    return this.ruined;
  }

  /** Height of the art above the footprint centre (for bubbles and effects). */
  get topOffset(): number {
    if (this.sprite) return this.sprite.displayHeight * this.sprite.originY - this.sprite.y;
    return isoHeightOf(this.definition) / 2;
  }
}

/**
 * Ghost Building - placement preview: a validity-tinted footprint diamond and
 * a translucent sprite of what is being placed.
 */
export class GhostBuilding extends Phaser.GameObjects.Container {
  public definition: BuildingDefinition;
  public readonly buildingType: BuildingType;
  private footprint: Phaser.GameObjects.Graphics;
  private sprite: Phaser.GameObjects.Image | null = null;

  constructor(scene: Phaser.Scene, buildingType: BuildingType, age: Age) {
    super(scene);
    this.buildingType = buildingType;
    this.definition = BUILDINGS[buildingType];

    this.footprint = scene.add.graphics();
    this.add(this.footprint);

    const texture = getBuildingTexture(buildingType, age);
    if (texture && scene.textures.exists(texture.key)) {
      this.sprite = scene.add.image(0, 0, texture.key);
      placeSprite(this.sprite, this.definition);
      this.sprite.setAlpha(0.7);
      this.add(this.sprite);
    }

    this.setVisible(false);
    this.setDepth(1_000_000);
    scene.add.existing(this);
  }

  /** Move the ghost to a footprint and tint it by validity. */
  showAt(row: number, col: number, isValid: boolean): void {
    const centre = footprintCentre(this.buildingType, row, col);
    this.setPosition(centre.x, centre.y);
    this.setVisible(true);
    drawDiamond(this.footprint, this.definition, isValid ? 0x4ee06a : 0xff4d4d, 0.45, isValid ? 0x1f7a33 : 0x8a1f1f);
    this.sprite?.setTint(isValid ? 0xffffff : 0xff9a9a);
  }

  hide(): void {
    this.setVisible(false);
  }
}

/** Pick each wall's sprite from its neighbours so runs read as one fence. */
export function retileWalls(
  scene: Phaser.Scene,
  buildings: BuildingData[],
  age: Age,
  views: Map<string, BuildingView>
): void {
  const walls = new Set<string>();
  for (const b of buildings) if (b.type === 'wall') walls.add(cellKey(b.row, b.col));
  if (walls.size === 0) return;
  const straight = getBuildingTexture('wall', age)?.key;
  if (!straight) return;
  for (const b of buildings) {
    if (b.type !== 'wall') continue;
    const variant = wallVariant(walls, b.row, b.col);
    const key = variant === 'corner' && scene.textures.exists(WALL_CORNER_KEY) ? WALL_CORNER_KEY : straight;
    views.get(b.id)?.setSpriteTexture(key, shouldMirrorWall(variant));
  }
}
