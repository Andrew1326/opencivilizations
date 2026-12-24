/**
 * Map camera: drag to pan, wheel or pinch to zoom, and a clean "tap" signal
 * for anything that was a click rather than a drag.
 */

import Phaser from 'phaser';

const DRAG_THRESHOLD = 8;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.2;

export interface CameraOptions {
  /** World-space rectangle the view centre may not leave. */
  bounds: Phaser.Geom.Rectangle;
  /** Return false to stop a drag from panning (e.g. while painting walls). */
  canPan?: (pointer: Phaser.Input.Pointer) => boolean;
  onTap?: (pointer: Phaser.Input.Pointer) => void;
}

export class CameraController {
  dragging = false;
  private pinchDistance = 0;
  private pinchZoom = 1;
  private startX = 0;
  private startY = 0;
  private scrollX = 0;
  private scrollY = 0;
  private panAllowed = true;
  private pressed = false;

  constructor(private scene: Phaser.Scene, private options: CameraOptions) {
    const input = scene.input;
    input.addPointer(1);
    input.mouse?.disableContextMenu();

    input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      const [a, b] = this.touches();
      if (a && b) {
        this.pinchDistance = Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y);
        this.pinchZoom = scene.cameras.main.zoom;
        this.dragging = true; // a pinch is never a tap
        return;
      }
      this.dragging = false;
      this.pressed = true;
      this.startX = pointer.x;
      this.startY = pointer.y;
      this.scrollX = scene.cameras.main.scrollX;
      this.scrollY = scene.cameras.main.scrollY;
      this.panAllowed = options.canPan ? options.canPan(pointer) : true;
    });

    input.on('pointermove', (pointer: Phaser.Input.Pointer) => {
      const camera = scene.cameras.main;
      const [a, b] = this.touches();
      if (a && b && this.pinchDistance > 0) {
        const distance = Phaser.Math.Distance.Between(a.x, a.y, b.x, b.y);
        this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, this.pinchZoom * (distance / this.pinchDistance));
        return;
      }
      if (!pointer.isDown || !this.panAllowed) return;
      const dx = pointer.x - this.startX;
      const dy = pointer.y - this.startY;
      if (!this.dragging && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
      this.dragging = true;
      camera.setScroll(this.scrollX - dx / camera.zoom, this.scrollY - dy / camera.zoom);
      this.clamp();
    });

    const release = (pointer: Phaser.Input.Pointer): void => {
      // A release that did not start on the map (e.g. on a button) is not a tap.
      const wasTap = this.pressed && !this.dragging;
      this.pressed = false;
      const [a, b] = this.touches();
      if (!a || !b) this.pinchDistance = 0;
      if (!a && !b) this.dragging = false;
      if (wasTap && options.onTap && !pointer.rightButtonReleased()) options.onTap(pointer);
    };
    input.on('pointerup', release);
    input.on('pointerupoutside', () => {
      this.pressed = false;
      this.dragging = false;
      this.pinchDistance = 0;
    });

    input.on('wheel', (pointer: Phaser.Input.Pointer, _over: unknown, _dx: number, dy: number) => {
      const camera = scene.cameras.main;
      this.zoomAt(pointer.x, pointer.y, camera.zoom * (dy > 0 ? 0.9 : 1.1));
    });
  }

  private touches(): Array<Phaser.Input.Pointer | undefined> {
    const input = this.scene.input;
    const down = [input.pointer1, input.pointer2].filter((p) => p && p.isDown);
    return [down[0], down[1]];
  }

  /** Zoom keeping the world point under a screen position fixed. */
  zoomAt(screenX: number, screenY: number, zoom: number): void {
    const camera = this.scene.cameras.main;
    const next = Phaser.Math.Clamp(zoom, MIN_ZOOM, MAX_ZOOM);
    const before = camera.getWorldPoint(screenX, screenY);
    camera.setZoom(next);
    camera.preRender();
    const after = camera.getWorldPoint(screenX, screenY);
    camera.setScroll(camera.scrollX + before.x - after.x, camera.scrollY + before.y - after.y);
    this.clamp();
  }

  /** Show a world rectangle, as large as fits. */
  frame(rect: Phaser.Geom.Rectangle, padding = 0.9): void {
    const camera = this.scene.cameras.main;
    const zoom = Math.min(camera.width / rect.width, camera.height / rect.height) * padding;
    camera.setZoom(Phaser.Math.Clamp(zoom, MIN_ZOOM, MAX_ZOOM));
    camera.centerOn(rect.centerX, rect.centerY);
  }

  private clamp(): void {
    const camera = this.scene.cameras.main;
    const b = this.options.bounds;
    const cx = Phaser.Math.Clamp(camera.midPoint.x, b.left, b.right);
    const cy = Phaser.Math.Clamp(camera.midPoint.y, b.top, b.bottom);
    if (cx !== camera.midPoint.x || cy !== camera.midPoint.y) camera.centerOn(cx, cy);
  }
}
