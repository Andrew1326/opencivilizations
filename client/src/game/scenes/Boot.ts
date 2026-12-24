/**
 * Boot - loads every texture with a progress bar, then opens the base.
 */

import Phaser from 'phaser';
import { createUnitAnimations, preloadAll } from '../assets';
import { ensureFxTextures } from '../fx';
import { ICONS } from '../../ui/icons';

export class Boot extends Phaser.Scene {
  constructor() {
    super({ key: 'Boot' });
  }

  preload(): void {
    const bar = document.getElementById('loading-bar');
    this.load.on('progress', (value: number) => {
      if (bar) bar.style.width = `${Math.round(value * 100)}%`;
    });
    // Art that has not been rendered yet is simply skipped.
    this.load.on('loaderror', (file: Phaser.Loader.File) => {
      console.info(`No art for ${file.key} (using a placeholder)`);
    });
    preloadAll(this);
  }

  create(): void {
    createUnitAnimations(this);
    ensureFxTextures(this);
    void this.loadIcons().then(() => {
      document.getElementById('loading')?.classList.add('hidden');
      this.scene.start('MainMap');
    });
  }

  /** The resource icons are SVG; rasterise them once so the map can use them too. */
  private loadIcons(): Promise<void[]> {
    const names = ['food', 'gold', 'oil'] as const;
    return Promise.all(names.map((name) => new Promise<void>((resolve) => {
      const image = new Image();
      image.onload = () => {
        if (!this.textures.exists(`icon-${name}`)) this.textures.addImage(`icon-${name}`, image);
        resolve();
      };
      image.onerror = () => resolve();
      const svg = ICONS[name].replace('width="32" height="32"', 'width="96" height="96"');
      image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    })));
  }
}
