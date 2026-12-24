/**
 * The ground: a grassy field for the base, wilder land around it, and a ring
 * of trees and rocks so the map does not end in a void.
 */

import Phaser from 'phaser';
import { GRID_SIZE, TILE_HEIGHT_HALF, TILE_WIDTH_HALF } from '@shared/constants';
import { Rng } from '@shared/rng';
import { depthOf, gridToWorld } from './iso';
import { PropName, propKey } from './assets';

const WILD_MARGIN = 14;      // tiles of wilderness drawn around the field
const CLEAR_MARGIN = 4;      // tiles around the field kept free of trees

export const FIELD_COLORS = { light: 0x6aa84f, dark: 0x62a049, edge: 0x4a7d3a, wild: 0x3f7040, far: 0x2f5a35 };

function diamond(g: Phaser.GameObjects.Graphics, r0: number, c0: number, r1: number, c1: number): void {
  const p = [gridToWorld(r0, c0), gridToWorld(r0, c1), gridToWorld(r1, c1), gridToWorld(r1, c0)];
  g.beginPath();
  g.moveTo(p[0].x, p[0].y);
  for (let i = 1; i < 4; i++) g.lineTo(p[i].x, p[i].y);
  g.closePath();
  g.fillPath();
}

/** World-space rectangle that contains the playable field. */
export function fieldBounds(): Phaser.Geom.Rectangle {
  const w = GRID_SIZE * TILE_WIDTH_HALF;
  return new Phaser.Geom.Rectangle(-w, 0, w * 2, GRID_SIZE * TILE_HEIGHT_HALF * 2);
}

export function drawTerrain(scene: Phaser.Scene, seed = 20240): void {
  const ground = scene.add.graphics().setDepth(-1000);

  ground.fillStyle(FIELD_COLORS.far, 1);
  diamond(ground, -WILD_MARGIN, -WILD_MARGIN, GRID_SIZE + WILD_MARGIN, GRID_SIZE + WILD_MARGIN);
  ground.fillStyle(FIELD_COLORS.wild, 1);
  diamond(ground, -CLEAR_MARGIN - 1, -CLEAR_MARGIN - 1, GRID_SIZE + CLEAR_MARGIN + 1, GRID_SIZE + CLEAR_MARGIN + 1);
  ground.fillStyle(FIELD_COLORS.edge, 1);
  diamond(ground, -0.6, -0.6, GRID_SIZE + 0.6, GRID_SIZE + 0.6);
  ground.fillStyle(FIELD_COLORS.dark, 1);
  diamond(ground, 0, 0, GRID_SIZE, GRID_SIZE);

  // Checker of slightly lighter tiles gives the grass some texture and scale.
  ground.fillStyle(FIELD_COLORS.light, 1);
  for (let row = 0; row < GRID_SIZE; row++) {
    for (let col = (row % 2); col < GRID_SIZE; col += 2) {
      diamond(ground, row, col, row + 1, col + 1);
    }
  }

  // Tufts and patches, scattered by a fixed seed so the map never changes.
  const rng = new Rng(seed);
  for (let i = 0; i < 220; i++) {
    const row = rng.next() * (GRID_SIZE + 16) - 8;
    const col = rng.next() * (GRID_SIZE + 16) - 8;
    const at = gridToWorld(row, col);
    const inside = row > 0 && col > 0 && row < GRID_SIZE && col < GRID_SIZE;
    ground.fillStyle(inside ? 0x74b356 : 0x355f38, inside ? 0.55 : 0.6);
    ground.fillEllipse(at.x, at.y, 14 + rng.next() * 26, 6 + rng.next() * 10);
  }

  scatterProps(scene, rng);
}

function scatterProps(scene: Phaser.Scene, rng: Rng): void {
  const names: PropName[] = ['tree_a', 'tree_b', 'tree_a', 'tree_c', 'tree_b', 'rock'];
  const outer = WILD_MARGIN - 1;
  let placed = 0;
  for (let attempt = 0; attempt < 900 && placed < 170; attempt++) {
    const row = rng.next() * (GRID_SIZE + outer * 2) - outer;
    const col = rng.next() * (GRID_SIZE + outer * 2) - outer;
    const clear =
      row > -CLEAR_MARGIN && col > -CLEAR_MARGIN &&
      row < GRID_SIZE + CLEAR_MARGIN && col < GRID_SIZE + CLEAR_MARGIN;
    if (clear) continue;
    const name = names[rng.int(0, names.length - 1)];
    const at = gridToWorld(row, col);
    const size = (name === 'rock' ? 44 : 78) * (0.8 + rng.next() * 0.5);
    const key = propKey(name);
    if (scene.textures.exists(key)) {
      const image = scene.add.image(at.x, at.y, key).setOrigin(0.5, 0.88);
      image.setScale(size / image.width);
      image.setDepth(depthOf(row, col));
      if (rng.next() < 0.5) image.setFlipX(true);
    } else {
      const g = scene.add.graphics({ x: at.x, y: at.y }).setDepth(depthOf(row, col));
      if (name === 'rock') {
        g.fillStyle(0x8a8f96, 1);
        g.fillEllipse(0, -6, size * 0.6, size * 0.4);
      } else {
        g.fillStyle(0x5b3d24, 1);
        g.fillRect(-3, -size * 0.35, 6, size * 0.35);
        g.fillStyle(name === 'tree_b' ? 0x2d6a3e : 0x3f8a45, 1);
        g.fillEllipse(0, -size * 0.55, size * 0.55, size * 0.6);
      }
    }
    placed++;
  }
}

/** Thin grid lines shown while placing or moving a building. */
export function drawGridOverlay(scene: Phaser.Scene): Phaser.GameObjects.Graphics {
  const g = scene.add.graphics().setDepth(-900);
  g.lineStyle(1, 0xffffff, 0.16);
  for (let i = 0; i <= GRID_SIZE; i++) {
    const a = gridToWorld(i, 0);
    const b = gridToWorld(i, GRID_SIZE);
    g.lineBetween(a.x, a.y, b.x, b.y);
    const c = gridToWorld(0, i);
    const d = gridToWorld(GRID_SIZE, i);
    g.lineBetween(c.x, c.y, d.x, d.y);
  }
  g.setVisible(false);
  return g;
}
