/**
 * A troop on the battlefield (or a villager at home): an animated sprite when
 * a sheet exists for the unit, otherwise a small drawn figure.
 */

import Phaser from 'phaser';
import type { UnitType } from '@shared/types';
import { UNITS } from '@shared/constants';
import { UnitSheet, hasUnitArt, unitAnimKey, unitTextureKey } from '../assets';
import { depthOf, facingRow, gridToWorld } from '../iso';

/** On-screen size of one 128 px frame, per unit. */
const DISPLAY_SIZE: Record<UnitSheet, number> = {
  warrior: 62, archer: 62, villager: 54, cavalry: 80, catapult: 80, tank: 90, bomber: 96,
};
/** Where the feet are inside the frame (fraction from the top). */
const FOOT_Y = 0.723;
const FLY_HEIGHT = 46;

export class UnitSprite extends Phaser.GameObjects.Container {
  readonly unit: UnitSheet;
  private art: Phaser.GameObjects.Sprite | null = null;
  private figure: Phaser.GameObjects.Graphics | null = null;
  private bar: Phaser.GameObjects.Graphics;
  private direction = 0;
  private anim: 'move' | 'attack' | 'idle' = 'idle';
  private flying: boolean;

  constructor(scene: Phaser.Scene, unit: UnitSheet, row: number, col: number) {
    const at = gridToWorld(row, col);
    super(scene, at.x, at.y);
    this.unit = unit;
    this.flying = unit !== 'villager' && !!UNITS[unit as UnitType].flying;

    if (hasUnitArt(scene, unit)) {
      this.art = scene.add.sprite(0, 0, unitTextureKey(unit, 'move'), 0);
      this.art.setOrigin(0.5, FOOT_Y);
      this.art.setScale(DISPLAY_SIZE[unit] / 128);
      this.add(this.art);
    } else {
      this.figure = scene.add.graphics();
      this.drawFigure();
      this.add(this.figure);
    }
    this.bar = scene.add.graphics();
    this.bar.y = -(this.flying ? FLY_HEIGHT + 30 : DISPLAY_SIZE[unit] * 0.62);
    this.add(this.bar);

    this.setGrid(row, col);
    scene.add.existing(this);
  }

  private drawFigure(): void {
    if (!this.figure) return;
    const color = this.unit === 'villager' ? 0xd8c8a0 : UNITS[this.unit as UnitType].color;
    const lift = this.flying ? -FLY_HEIGHT : 0;
    this.figure.clear();
    this.figure.fillStyle(0x000000, 0.28);
    this.figure.fillEllipse(0, 2, 16, 7);
    this.figure.fillStyle(color, 1);
    this.figure.lineStyle(1.5, 0x10151c, 1);
    this.figure.fillRoundedRect(-5, lift - 15, 10, 14, 3);
    this.figure.strokeRoundedRect(-5, lift - 15, 10, 14, 3);
    this.figure.fillStyle(0xf1d0a8, 1);
    this.figure.fillCircle(0, lift - 19, 4.5);
    this.figure.strokeCircle(0, lift - 19, 4.5);
  }

  setGrid(row: number, col: number): void {
    const at = gridToWorld(row, col);
    this.setPosition(at.x, at.y);
    this.setDepth(depthOf(row, col) + (this.flying ? 400 : 4));
  }

  /** Face a grid direction and play the matching animation. */
  setMotion(anim: 'move' | 'attack' | 'idle', dRow: number, dCol: number): void {
    const direction = dRow === 0 && dCol === 0 ? this.direction : facingRow(dRow, dCol);
    if (anim === this.anim && direction === this.direction) return;
    this.anim = anim;
    this.direction = direction;
    if (!this.art) return;

    const wanted = anim === 'attack' && this.scene.textures.exists(unitTextureKey(this.unit, 'attack')) ? 'attack' : 'move';
    const key = unitAnimKey(this.unit, wanted, direction);
    if (!this.scene.anims.exists(key)) return;
    if (anim === 'idle') {
      this.art.anims.stop();
      const frames = this.scene.anims.get(key).frames;
      this.art.setTexture(unitTextureKey(this.unit, 'move'), frames[0]?.textureFrame ?? 0);
    } else {
      this.art.play(key, true);
    }
  }

  setHealth(hp: number, maxHp: number): void {
    this.bar.clear();
    if (hp >= maxHp || hp <= 0) return;
    const width = 22;
    const fraction = Phaser.Math.Clamp(hp / maxHp, 0, 1);
    this.bar.fillStyle(0x10151c, 0.8);
    this.bar.fillRect(-width / 2 - 1, -1, width + 2, 5);
    this.bar.fillStyle(fraction > 0.5 ? 0x6fdc5a : fraction > 0.25 ? 0xffc94d : 0xff5a4d, 1);
    this.bar.fillRect(-width / 2, 0, width * fraction, 3);
  }

  /** Fade out and remove. */
  die(): void {
    this.bar.clear();
    this.art?.anims.stop();
    this.scene.tweens.add({
      targets: this,
      alpha: 0,
      y: this.y + (this.flying ? 30 : 6),
      duration: 450,
      onComplete: () => this.destroy(),
    });
  }
}
