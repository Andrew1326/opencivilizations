/**
 * Small visual effects shared by the scenes: floating numbers, dust, sparks.
 */

import Phaser from 'phaser';

const DOT = 'fx-dot';

export function ensureFxTextures(scene: Phaser.Scene): void {
  if (scene.textures.exists(DOT)) return;
  const g = scene.make.graphics({ x: 0, y: 0 }, false);
  g.fillStyle(0xffffff, 1);
  g.fillCircle(8, 8, 8);
  g.generateTexture(DOT, 16, 16);
  g.destroy();
}

/** A number or word that drifts up and fades. */
export function floatText(scene: Phaser.Scene, x: number, y: number, text: string, color = '#ffffff', size = 16): void {
  const zoom = scene.cameras.main.zoom;
  const label = scene.add.text(x, y, text, {
    fontFamily: 'system-ui, sans-serif',
    fontSize: `${size}px`,
    fontStyle: 'bold',
    color,
    stroke: '#10151c',
    strokeThickness: 4,
  }).setOrigin(0.5).setDepth(2_000_000).setResolution(2).setScale(Phaser.Math.Clamp(1 / zoom, 0.7, 2.4));
  scene.tweens.add({
    targets: label,
    y: y - 46 / zoom,
    alpha: { from: 1, to: 0 },
    duration: 1300,
    ease: 'Cubic.easeOut',
    onComplete: () => label.destroy(),
  });
}

/** A burst of particles (dust, smoke, sparks). */
export function burst(
  scene: Phaser.Scene,
  x: number,
  y: number,
  options: { color: number; count?: number; speed?: number; size?: number; life?: number; gravity?: number; depth?: number }
): void {
  ensureFxTextures(scene);
  const { color, count = 10, speed = 70, size = 0.5, life = 600, gravity = 0, depth = 1_500_000 } = options;
  const emitter = scene.add.particles(x, y, DOT, {
    speed: { min: speed * 0.3, max: speed },
    angle: { min: 200, max: 340 },
    scale: { start: size, end: 0 },
    alpha: { start: 0.9, end: 0 },
    lifespan: { min: life * 0.5, max: life },
    gravityY: gravity,
    tint: color,
    emitting: false,
  });
  emitter.setDepth(depth);
  emitter.explode(count);
  scene.time.delayedCall(life + 100, () => emitter.destroy());
}

/** Dust and debris when a building falls. */
export function collapse(scene: Phaser.Scene, x: number, y: number, size: number): void {
  burst(scene, x, y, { color: 0xcbbd9f, count: 10 + size * 6, speed: 40 + size * 22, size: 0.7 + size * 0.2, life: 900 });
  burst(scene, x, y - 10, { color: 0x4a4038, count: 6 + size * 3, speed: 90 + size * 20, size: 0.35, life: 700, gravity: 260 });
  burst(scene, x, y - 14, { color: 0xff9a3c, count: 6, speed: 60, size: 0.45, life: 380 });
}

export function ring(scene: Phaser.Scene, x: number, y: number, radius: number, color: number): void {
  const g = scene.add.graphics({ x, y }).setDepth(1_400_000);
  g.lineStyle(3, color, 0.9);
  g.strokeEllipse(0, 0, radius * 2, radius);
  g.setScale(0.2);
  scene.tweens.add({ targets: g, scale: 1, alpha: 0, duration: 380, onComplete: () => g.destroy() });
}
