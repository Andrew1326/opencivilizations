/**
 * Texture and animation registry: what to load and how to refer to it.
 * Anything that fails to load simply is not there; callers check
 * `scene.textures.exists(key)` and fall back to drawn shapes.
 */

import Phaser from 'phaser';
import type { UnitType } from '@shared/types';
import { allBuildingTextures } from './ui/buildingCatalog';

export const WALL_CORNER_KEY = 'building-wall-corner';

export const PROPS = [
  'tree_a', 'tree_b', 'tree_c', 'rock', 'berryBush', 'goldOre',
  'rubble_small', 'rubble_large', 'construction', 'flag',
] as const;
export type PropName = (typeof PROPS)[number];

export function propKey(name: PropName): string {
  return `prop-${name}`;
}

export type UnitSheet = UnitType | 'villager';
type UnitAnim = 'move' | 'attack';

/** File stem per unit and animation (the archer keeps its original file names). */
const UNIT_FILES: Record<UnitSheet, Partial<Record<UnitAnim, string>>> = {
  warrior: { move: 'warrior_move', attack: 'warrior_attack' },
  archer: { move: 'rangedShooter_move', attack: 'rangedShooter_shoot' },
  cavalry: { move: 'cavalry_move', attack: 'cavalry_attack' },
  catapult: { move: 'catapult_move', attack: 'catapult_attack' },
  tank: { move: 'tank_move', attack: 'tank_attack' },
  bomber: { move: 'bomber_move', attack: 'bomber_attack' },
  villager: { move: 'villager_move' },
};

const UNIT_FRAME = 128;
const DIRECTIONS = 8;

export function unitTextureKey(unit: UnitSheet, anim: UnitAnim): string {
  return `unit-${unit}-${anim}`;
}

export function unitAnimKey(unit: UnitSheet, anim: UnitAnim, direction: number): string {
  return `unit-${unit}-${anim}-${direction}`;
}

/** Queue every image the game uses. */
export function preloadAll(scene: Phaser.Scene): void {
  for (const texture of allBuildingTextures()) scene.load.image(texture.key, texture.url);
  scene.load.image(WALL_CORNER_KEY, 'assets/buildings/medieval/romans/wall_corner.png');
  for (const name of PROPS) scene.load.image(propKey(name), `assets/props/${name}.png`);
  for (const unit of Object.keys(UNIT_FILES) as UnitSheet[]) {
    for (const anim of Object.keys(UNIT_FILES[unit]) as UnitAnim[]) {
      scene.load.spritesheet(unitTextureKey(unit, anim), `assets/units/${UNIT_FILES[unit][anim]}.png`, {
        frameWidth: UNIT_FRAME,
        frameHeight: UNIT_FRAME,
      });
    }
  }
}

/** Build one looping animation per unit, animation and direction. */
export function createUnitAnimations(scene: Phaser.Scene): void {
  for (const unit of Object.keys(UNIT_FILES) as UnitSheet[]) {
    for (const anim of Object.keys(UNIT_FILES[unit]) as UnitAnim[]) {
      const key = unitTextureKey(unit, anim);
      if (!scene.textures.exists(key)) continue;
      const source = scene.textures.get(key).getSourceImage() as HTMLImageElement;
      const columns = Math.max(1, Math.floor(source.width / UNIT_FRAME));
      for (let direction = 0; direction < DIRECTIONS; direction++) {
        const animKey = unitAnimKey(unit, anim, direction);
        if (scene.anims.exists(animKey)) continue;
        scene.anims.create({
          key: animKey,
          frames: scene.anims.generateFrameNumbers(key, {
            start: direction * columns,
            end: direction * columns + columns - 1,
          }),
          frameRate: anim === 'move' ? 12 : 14,
          repeat: -1,
        });
      }
    }
  }
}

export function hasUnitArt(scene: Phaser.Scene, unit: UnitSheet): boolean {
  return scene.textures.exists(unitTextureKey(unit, 'move'));
}

export interface SpriteBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  width: number;
  height: number;
}

const boxes = new Map<string, SpriteBox>();

/** Opaque bounding box of a loaded texture, in pixels (measured once). */
export function spriteBox(scene: Phaser.Scene, key: string): SpriteBox | null {
  const known = boxes.get(key);
  if (known) return known;
  if (!scene.textures.exists(key)) return null;
  const image = scene.textures.get(key).getSourceImage() as HTMLImageElement;
  const width = image.width;
  const height = image.height;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0);
  const alpha = context.getImageData(0, 0, width, height).data;
  let x0 = width, x1 = 0, y0 = height, y1 = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (alpha[(y * width + x) * 4 + 3] > 40) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  const box: SpriteBox = x1 >= x0
    ? { x0, x1: x1 + 1, y0, y1: y1 + 1, width, height }
    : { x0: 0, x1: width, y0: 0, y1: height, width, height };
  boxes.set(key, box);
  return box;
}
