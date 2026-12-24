/**
 * MainMap - the player's own base.
 *
 * Shows the state held by the backend and turns taps into requests. It owns
 * no game rules: what is allowed comes from the shared core.
 */

import Phaser from 'phaser';
import type { BuildingData, BuildingType, GameEvent, PlayerState, ResourceCost, ResourceNode } from '@shared/types';
import { BUILDINGS, GRID_SIZE, NATIONS, TILE_HEIGHT_HALF, TILE_WIDTH_HALF } from '@shared/constants';
import { buildBlocker, placementError } from '@shared/game/actions';
import { defenseDamage, isComplete, producerCapacity, producerStored, totalWorkers } from '@shared/game/formulas';
import { app } from '../../app';
import { sounds } from '../../audio';
import { CameraController } from '../camera';
import { drawGridOverlay, drawTerrain, fieldBounds } from '../terrain';
import { BuildingView, GhostBuilding, footprintCentre, retileWalls } from '../entities/Building';
import { UnitSprite } from '../entities/UnitSprite';
import { propKey } from '../assets';
import { depthOf, footprintCorners, gridToWorld, worldToGrid } from '../iso';
import { burst, floatText } from '../fx';
import { cellKey } from '../systems/wallTiling';
import { gridLineCells } from '../systems/gridLine';

type Mode =
  | { kind: 'idle' }
  | { kind: 'place'; type: BuildingType }
  | { kind: 'move'; id: string; type: BuildingType };

interface Villager {
  sprite: UnitSprite;
  row: number;
  col: number;
  toRow: number;
  toCol: number;
  wait: number;
  siteId: string | null;
}

const RESOURCE_COLORS: Record<string, string> = { food: '#ff8f7a', gold: '#ffd866', oil: '#b9c6da' };
const BUBBLE_SHOW_FRACTION = 0.08;
const VILLAGER_SPEED = 1.5;
const MAX_VILLAGERS = 8;

export class MainMap extends Phaser.Scene {
  private views = new Map<string, BuildingView>();
  private nodeViews = new Map<string, Phaser.GameObjects.Container>();
  private bubbles = new Map<string, Phaser.GameObjects.Container>();
  private villagers: Villager[] = [];
  private occupied = new Uint8Array(GRID_SIZE * GRID_SIZE);
  private mode: Mode = { kind: 'idle' };
  private ghost: GhostBuilding | null = null;
  private ghostCell: { row: number; col: number } | null = null;
  private ghostValid = false;
  private selectedId: string | null = null;
  private selection!: Phaser.GameObjects.Graphics;
  private gridOverlay!: Phaser.GameObjects.Graphics;
  private flag: Phaser.GameObjects.Image | null = null;
  private controller!: CameraController;
  private painting = false;
  private paintLast: { row: number; col: number } | null = null;
  private painted = new Set<string>();
  private lastZoom = 0;
  private keys!: Phaser.Types.Input.Keyboard.CursorKeys;
  private bubbleClock = 0;
  private asleep = false;

  constructor() {
    super({ key: 'MainMap' });
  }

  create(): void {
    drawTerrain(this);
    this.gridOverlay = drawGridOverlay(this);
    this.selection = this.add.graphics().setDepth(-800);

    const bounds = fieldBounds();
    this.controller = new CameraController(this, {
      bounds: new Phaser.Geom.Rectangle(bounds.x - 200, bounds.y - 200, bounds.width + 400, bounds.height + 400),
      canPan: (pointer) => !this.startsPaint(pointer) && !this.startsGhostDrag(pointer),
      onTap: (pointer) => this.onTap(pointer),
    });
    this.cameras.main.setBackgroundColor(0x24462c);
    this.focusOnBase(app.state);

    this.input.on('pointermove', (pointer: Phaser.Input.Pointer) => this.onPointerMove(pointer));
    this.input.on('pointerup', () => this.stopPaint());
    this.input.on('pointerupoutside', () => this.stopPaint());
    this.keys = this.input.keyboard!.createCursorKeys();
    this.input.keyboard!.on('keydown-ESC', () => {
      if (this.mode.kind !== 'idle') this.setMode({ kind: 'idle' });
      else app.emit('select', null);
    });

    app.on('state', (state) => this.sync(state));
    app.on('gameEvents', (events) => this.showEvents(events));
    app.on('select', (id) => this.setSelected(id));
    app.on('place', (type) => this.setMode(type ? { kind: 'place', type } : { kind: 'idle' }));
    app.on('move', (id) => {
      const building = id ? app.state.buildings.find((b) => b.id === id) : null;
      this.setMode(building ? { kind: 'move', id: building.id, type: building.type } : { kind: 'idle' });
    });
    app.on('confirmPlace', () => this.confirmGhost());
    app.on('focus', (id) => {
      const view = this.views.get(id);
      if (view) this.cameras.main.pan(view.x, view.y, 350, 'Sine.easeInOut');
    });
    app.on('battle', (data) => {
      this.setMode({ kind: 'idle' });
      app.emit('select', null);
      this.asleep = true;
      this.scene.sleep();
      this.scene.run('Battle', data);
    });
    app.on('home', () => {
      this.scene.stop('Battle');
      this.scene.wake();
      this.asleep = false;
      this.sync(app.state);
    });

    this.sync(app.state);
    this.game.events.emit('map-ready');
  }

  private focusOnBase(state: PlayerState): void {
    const town = state.buildings.find((b) => b.type === 'townCenter');
    const centre = town ? footprintCentre('townCenter', town.row, town.col) : gridToWorld(GRID_SIZE / 2, GRID_SIZE / 2);
    const camera = this.cameras.main;
    camera.setZoom(camera.width < 700 ? 0.8 : 1.05);
    camera.centerOn(centre.x, centre.y);
  }

  // ------------------------------------------------------------
  // State -> views
  // ------------------------------------------------------------

  private sync(state: PlayerState): void {
    if (this.asleep) return;
    const seen = new Set<string>();
    for (const data of state.buildings) {
      seen.add(data.id);
      const view = this.views.get(data.id);
      if (view) view.sync(data, state.age);
      else this.views.set(data.id, new BuildingView(this, data, state.age));
    }
    for (const [id, view] of this.views) {
      if (seen.has(id)) continue;
      view.destroy();
      this.views.delete(id);
      this.bubbles.get(id)?.destroy();
      this.bubbles.delete(id);
      if (this.selectedId === id) app.emit('select', null);
    }

    this.rebuildOccupancy(state);
    retileWalls(this, state.buildings, state.age, this.views);
    this.syncNodes(state.nodes);
    this.syncFlag(state);
    this.syncVillagers(state);
    this.refreshBubbles();
    this.drawSelection();
    this.applyOverlayScale(true);
    if (this.mode.kind !== 'idle') this.refreshGhost();
  }

  private rebuildOccupancy(state: PlayerState): void {
    this.occupied.fill(0);
    for (const b of state.buildings) {
      const def = BUILDINGS[b.type];
      for (let r = b.row; r < b.row + def.height; r++) {
        for (let c = b.col; c < b.col + def.width; c++) this.occupied[r * GRID_SIZE + c] = 1;
      }
    }
  }

  private isFree(row: number, col: number): boolean {
    const r = Math.floor(row);
    const c = Math.floor(col);
    if (r < 0 || c < 0 || r >= GRID_SIZE || c >= GRID_SIZE) return false;
    return this.occupied[r * GRID_SIZE + c] === 0;
  }

  private syncNodes(nodes: ResourceNode[]): void {
    const seen = new Set<string>();
    for (const node of nodes) {
      seen.add(node.id);
      if (this.nodeViews.has(node.id)) continue;
      const at = gridToWorld(node.row + 0.5, node.col + 0.5);
      const container = this.add.container(at.x, at.y).setDepth(depthOf(node.row + 0.5, node.col + 0.5));
      const key = propKey(node.type === 'berry' ? 'berryBush' : 'goldOre');
      if (this.textures.exists(key)) {
        const image = this.add.image(0, 0, key).setOrigin(0.5, 0.82);
        image.setScale(58 / image.width);
        container.add(image);
      } else {
        const g = this.add.graphics();
        g.fillStyle(node.type === 'berry' ? 0xc0392b : 0xf1c40f, 1);
        g.fillCircle(0, -8, 11);
        g.lineStyle(2, 0x10151c, 1);
        g.strokeCircle(0, -8, 11);
        container.add(g);
      }
      const hint = this.add.image(0, -44, node.type === 'berry' ? 'icon-food' : 'icon-gold').setScale(0.2);
      container.add(hint);
      this.tweens.add({ targets: hint, y: -50, duration: 800, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
      container.setScale(0.2);
      this.tweens.add({ targets: container, scale: 1, duration: 260, ease: 'Back.easeOut' });
      this.nodeViews.set(node.id, container);
    }
    for (const [id, view] of this.nodeViews) {
      if (seen.has(id)) continue;
      view.destroy();
      this.nodeViews.delete(id);
    }
  }

  /** The nation's banner flies in front of the Town Center. */
  private syncFlag(state: PlayerState): void {
    const town = state.buildings.find((b) => b.type === 'townCenter');
    const key = propKey('flag');
    if (!town || !state.nation || !this.textures.exists(key)) {
      this.flag?.setVisible(false);
      return;
    }
    if (!this.flag) {
      this.flag = this.add.image(0, 0, key).setOrigin(0.3, 0.95);
      this.flag.setScale(46 / this.flag.width);
    }
    const def = BUILDINGS.townCenter;
    const row = town.row + def.height + 0.35;
    const col = town.col + def.width - 0.4;
    const at = gridToWorld(row, col);
    this.flag.setPosition(at.x, at.y).setVisible(true).setDepth(depthOf(row, col));
    this.flag.setTint(Phaser.Display.Color.HexStringToColor(NATIONS[state.nation].colorPalette.primary).color);
  }

  // ------------------------------------------------------------
  // Collect bubbles
  // ------------------------------------------------------------

  private refreshBubbles(): void {
    const state = app.state;
    const now = app.now();
    for (const b of state.buildings) {
      const def = BUILDINGS[b.type];
      if (!def.produces) continue;
      const view = this.views.get(b.id);
      if (!view) continue;
      const capacity = producerCapacity(b);
      const stored = isComplete(b) ? producerStored(state, b, now) : 0;
      const show = stored >= 1 && stored >= capacity * BUBBLE_SHOW_FRACTION;
      let bubble = this.bubbles.get(b.id);
      if (!show) {
        bubble?.setVisible(false);
        continue;
      }
      if (!bubble) {
        bubble = this.makeBubble(def.produces);
        this.bubbles.set(b.id, bubble);
      }
      bubble.setVisible(true);
      bubble.setPosition(view.x, view.y - view.topOffset - 14);
      bubble.setDepth(view.depth + 600);
      bubble.setData('full', stored >= capacity);
    }
  }

  private makeBubble(resource: string): Phaser.GameObjects.Container {
    const back = this.add.graphics();
    back.fillStyle(0xfdf6e3, 1);
    back.lineStyle(2.5, 0x1b2430, 1);
    back.fillCircle(0, 0, 17);
    back.strokeCircle(0, 0, 17);
    back.fillTriangle(-6, 14, 6, 14, 0, 24);
    back.lineBetween(-6, 15, 0, 24);
    back.lineBetween(6, 15, 0, 24);
    const image = this.add.image(0, 0, `icon-${resource}`).setScale(0.27);
    return this.add.container(0, 0, [back, image]);
  }

  // ------------------------------------------------------------
  // Villagers (decoration: workers walk around and gather at building sites)
  // ------------------------------------------------------------

  private syncVillagers(state: PlayerState): void {
    const wanted = Math.min(MAX_VILLAGERS, totalWorkers(state));
    const town = state.buildings.find((b) => b.type === 'townCenter');
    while (this.villagers.length < wanted) {
      const row = (town?.row ?? 18) + 3.5 + Math.random() * 2;
      const col = (town?.col ?? 18) + Math.random() * 4;
      this.villagers.push({
        sprite: new UnitSprite(this, 'villager', row, col),
        row, col, toRow: row, toCol: col, wait: Math.random() * 2, siteId: null,
      });
    }
    while (this.villagers.length > wanted) this.villagers.pop()?.sprite.destroy();

    // Send one villager to each active building site.
    const sites = state.buildings.filter((b) => b.constructionEndsAt || b.upgradeEndsAt);
    const siteIds = new Set(sites.map((b) => b.id));
    for (const villager of this.villagers) {
      if (villager.siteId && !siteIds.has(villager.siteId)) {
        villager.siteId = null;
        villager.wait = 0.3;
      }
    }
    for (const site of sites) {
      if (this.villagers.some((v) => v.siteId === site.id)) continue;
      const free = this.villagers.find((v) => !v.siteId);
      if (!free) break;
      const def = BUILDINGS[site.type];
      free.siteId = site.id;
      free.toRow = site.row + def.height + 0.3;
      free.toCol = site.col + def.width * (0.25 + Math.random() * 0.5);
      free.wait = 0;
    }
  }

  private pathClear(fromRow: number, fromCol: number, toRow: number, toCol: number): boolean {
    const distance = Math.hypot(toRow - fromRow, toCol - fromCol);
    const steps = Math.ceil(distance / 0.4);
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (!this.isFree(fromRow + (toRow - fromRow) * t, fromCol + (toCol - fromCol) * t)) return false;
    }
    return true;
  }

  private updateVillagers(dt: number): void {
    for (const v of this.villagers) {
      const dRow = v.toRow - v.row;
      const dCol = v.toCol - v.col;
      const distance = Math.hypot(dRow, dCol);
      if (distance > 0.05) {
        const stepSize = Math.min(distance, VILLAGER_SPEED * dt);
        v.row += (dRow / distance) * stepSize;
        v.col += (dCol / distance) * stepSize;
        v.sprite.setGrid(v.row, v.col);
        v.sprite.setMotion('move', dRow, dCol);
        continue;
      }
      if (v.siteId) {
        // Face the site and look busy.
        v.sprite.setMotion('idle', -1, 0);
        v.sprite.y = gridToWorld(v.row, v.col).y - Math.abs(Math.sin(this.time.now / 140)) * 3;
        continue;
      }
      v.sprite.setMotion('idle', 0, 0);
      v.wait -= dt;
      if (v.wait > 0) continue;
      v.wait = 1 + Math.random() * 4;
      const stuck = !this.isFree(v.row, v.col);
      for (let attempt = 0; attempt < 6; attempt++) {
        const row = Phaser.Math.Clamp(v.row + (Math.random() - 0.5) * 9, 1, GRID_SIZE - 1);
        const col = Phaser.Math.Clamp(v.col + (Math.random() - 0.5) * 9, 1, GRID_SIZE - 1);
        if (!this.isFree(row, col)) continue;
        if (!stuck && !this.pathClear(v.row, v.col, row, col)) continue;
        v.toRow = row;
        v.toCol = col;
        break;
      }
    }
  }

  // ------------------------------------------------------------
  // Selection
  // ------------------------------------------------------------

  private setSelected(id: string | null): void {
    if (this.selectedId && this.selectedId !== id) this.views.get(this.selectedId)?.setHighlighted(false);
    this.selectedId = id && this.views.has(id) ? id : null;
    if (this.selectedId) this.views.get(this.selectedId)?.setHighlighted(true);
    this.drawSelection();
    this.revealSelected();
  }

  /** On narrow screens the panel covers the lower half; slide the building above it. */
  private revealSelected(): void {
    const view = this.selectedId ? this.views.get(this.selectedId) : undefined;
    const camera = this.cameras.main;
    if (!view || camera.width > 720) return;
    const screenY = (view.y - camera.worldView.y) * camera.zoom;
    const screenX = (view.x - camera.worldView.x) * camera.zoom;
    const limit = camera.height * 0.42;
    if (screenY < limit && screenY > 120 && screenX > 40 && screenX < camera.width - 40) return;
    camera.pan(view.x, view.y + (camera.height * 0.2) / camera.zoom, 260, 'Sine.easeInOut');
  }

  private drawSelection(): void {
    this.selection.clear();
    const data = this.selectedId ? app.state.buildings.find((b) => b.id === this.selectedId) : null;
    if (!data) return;
    const def = BUILDINGS[data.type];
    const corners = footprintCorners(data.row, data.col, def.height, def.width);
    this.selection.fillStyle(0xfff2b0, 0.35);
    this.selection.lineStyle(2.5, 0xffe27a, 1);
    this.selection.beginPath();
    this.selection.moveTo(corners[0].x, corners[0].y);
    for (let i = 1; i < 4; i++) this.selection.lineTo(corners[i].x, corners[i].y);
    this.selection.closePath();
    this.selection.fillPath();
    this.selection.strokePath();

    if (def.defense && defenseDamage(data.type, data.level) > 0) {
      const centre = footprintCentre(data.type, data.row, data.col);
      const radius = def.defense.range * TILE_WIDTH_HALF * Math.SQRT2;
      this.selection.lineStyle(2, 0xff7a6b, 0.8);
      this.selection.fillStyle(0xff7a6b, 0.08);
      this.selection.fillEllipse(centre.x, centre.y, radius * 2, radius);
      this.selection.strokeEllipse(centre.x, centre.y, radius * 2, radius);
    }
  }

  // ------------------------------------------------------------
  // Placing and moving
  // ------------------------------------------------------------

  private setMode(mode: Mode): void {
    if (this.mode.kind === 'move') this.views.get(this.mode.id)?.setAlpha(1);
    this.ghost?.destroy();
    this.ghost = null;
    this.ghostCell = null;
    this.stopPaint();
    this.mode = mode;
    this.gridOverlay.setVisible(mode.kind !== 'idle');

    if (mode.kind === 'idle') {
      app.emit('placing', null);
      return;
    }
    app.emit('select', null);
    this.ghost = new GhostBuilding(this, mode.type, app.state.age);
    if (mode.kind === 'move') {
      const data = app.state.buildings.find((b) => b.id === mode.id);
      this.views.get(mode.id)?.setAlpha(0.35);
      if (data) this.ghostCell = { row: data.row, col: data.col };
    } else {
      this.ghostCell = this.findOpenCellNearView(mode.type);
    }
    this.refreshGhost();
  }

  /** Top-left cell of a footprint centred on a world point, kept on the map. */
  private cellFor(type: BuildingType, worldX: number, worldY: number): { row: number; col: number } {
    const def = BUILDINGS[type];
    const grid = worldToGrid(worldX, worldY);
    return {
      row: Phaser.Math.Clamp(Math.round(grid.row - def.height / 2), 0, GRID_SIZE - def.height),
      col: Phaser.Math.Clamp(Math.round(grid.col - def.width / 2), 0, GRID_SIZE - def.width),
    };
  }

  /** A valid spot close to the middle of the screen to start the ghost on. */
  private findOpenCellNearView(type: BuildingType): { row: number; col: number } {
    const camera = this.cameras.main;
    const start = this.cellFor(type, camera.midPoint.x, camera.midPoint.y);
    for (let radius = 0; radius < 14; radius++) {
      for (let dRow = -radius; dRow <= radius; dRow++) {
        for (let dCol = -radius; dCol <= radius; dCol++) {
          if (Math.max(Math.abs(dRow), Math.abs(dCol)) !== radius) continue;
          const row = start.row + dRow;
          const col = start.col + dCol;
          if (placementError(app.state, type, row, col) === null) return { row, col };
        }
      }
    }
    return start;
  }

  private refreshGhost(): void {
    if (!this.ghost || !this.ghostCell || this.mode.kind === 'idle') return;
    const { row, col } = this.ghostCell;
    const state = app.state;
    this.ghostValid = this.mode.kind === 'move'
      ? placementError(state, this.mode.type, row, col, this.mode.id) === null
      : placementError(state, this.mode.type, row, col) === null && buildBlocker(state, this.mode.type) === null;
    this.ghost.showAt(row, col, this.ghostValid);
    app.emit('placing', { type: this.mode.type, moving: this.mode.kind === 'move', valid: this.ghostValid });
  }

  private pointerInGhost(pointer: Phaser.Input.Pointer): boolean {
    if (!this.ghostCell || this.mode.kind === 'idle') return false;
    const def = BUILDINGS[this.mode.type];
    const grid = worldToGrid(pointer.worldX, pointer.worldY);
    return (
      grid.row >= this.ghostCell.row - 0.5 && grid.row < this.ghostCell.row + def.height + 0.5 &&
      grid.col >= this.ghostCell.col - 0.5 && grid.col < this.ghostCell.col + def.width + 0.5
    );
  }

  private isWallMode(): boolean {
    return this.mode.kind === 'place' && this.mode.type === 'wall';
  }

  /** A press in wall mode starts painting a run of walls instead of panning. */
  private startsPaint(pointer: Phaser.Input.Pointer): boolean {
    if (!this.isWallMode()) return false;
    this.painting = true;
    this.painted.clear();
    this.paintLast = null;
    this.paintTo(pointer);
    return true;
  }

  /** A press on the ghost drags it (touch); elsewhere it pans the map. */
  private ghostDrag = false;
  private startsGhostDrag(pointer: Phaser.Input.Pointer): boolean {
    this.ghostDrag = this.mode.kind !== 'idle' && !this.isWallMode() && this.pointerInGhost(pointer);
    return this.ghostDrag;
  }

  private stopPaint(): void {
    this.painting = false;
    this.paintLast = null;
    this.ghostDrag = false;
  }

  private paintTo(pointer: Phaser.Input.Pointer): void {
    const grid = worldToGrid(pointer.worldX, pointer.worldY);
    const cell = {
      row: Phaser.Math.Clamp(Math.floor(grid.row), 0, GRID_SIZE - 1),
      col: Phaser.Math.Clamp(Math.floor(grid.col), 0, GRID_SIZE - 1),
    };
    const from = this.paintLast ?? cell;
    if (this.paintLast && from.row === cell.row && from.col === cell.col) return;
    this.paintLast = cell;
    this.ghostCell = cell;
    for (const step of gridLineCells(from.row, from.col, cell.row, cell.col)) {
      const key = cellKey(step.row, step.col);
      if (this.painted.has(key)) continue;
      this.painted.add(key);
      if (placementError(app.state, 'wall', step.row, step.col) !== null) continue;
      if (buildBlocker(app.state, 'wall') !== null) {
        if (this.painted.size === 1) app.toast(buildBlocker(app.state, 'wall') ?? '', 'error');
        break;
      }
      sounds.play('place', 70);
      void app.act({ type: 'place', buildingType: 'wall', row: step.row, col: step.col }, true);
    }
    this.refreshGhost();
  }

  private onPointerMove(pointer: Phaser.Input.Pointer): void {
    if (this.mode.kind === 'idle') return;
    if (this.painting && pointer.isDown) {
      this.paintTo(pointer);
      return;
    }
    // The ghost follows a hovering mouse, or a finger that grabbed it.
    const follows = pointer.isDown ? this.ghostDrag : !pointer.wasTouch;
    if (!follows || this.controller.dragging) return;
    const cell = this.isWallMode()
      ? { row: Phaser.Math.Clamp(Math.floor(worldToGrid(pointer.worldX, pointer.worldY).row), 0, GRID_SIZE - 1),
          col: Phaser.Math.Clamp(Math.floor(worldToGrid(pointer.worldX, pointer.worldY).col), 0, GRID_SIZE - 1) }
      : this.cellFor(this.mode.type, pointer.worldX, pointer.worldY);
    if (this.ghostCell && cell.row === this.ghostCell.row && cell.col === this.ghostCell.col) return;
    this.ghostCell = cell;
    this.refreshGhost();
  }

  private confirmGhost(): void {
    if (this.mode.kind === 'idle' || !this.ghostCell) return;
    const { row, col } = this.ghostCell;
    const mode = this.mode;
    if (!this.ghostValid) {
      const reason = mode.kind === 'move'
        ? placementError(app.state, mode.type, row, col, mode.id)
        : placementError(app.state, mode.type, row, col) ?? buildBlocker(app.state, mode.type);
      app.toast(reason ?? 'Cannot place here', 'error');
      sounds.play('error');
      return;
    }
    if (mode.kind === 'move') {
      void app.act({ type: 'move', buildingId: mode.id, row, col }).then((ok) => {
        if (ok) sounds.play('place');
      });
      this.setMode({ kind: 'idle' });
      return;
    }
    void app.act({ type: 'place', buildingType: mode.type, row, col }).then((ok) => {
      if (ok) sounds.play('place');
    });
    this.setMode({ kind: 'idle' });
  }

  // ------------------------------------------------------------
  // Taps
  // ------------------------------------------------------------

  private onTap(pointer: Phaser.Input.Pointer): void {
    sounds.unlock();
    if (this.mode.kind !== 'idle') {
      if (this.isWallMode()) return; // the press already placed a wall
      if (this.pointerInGhost(pointer)) {
        this.confirmGhost();
      } else {
        this.ghostCell = this.cellFor(this.mode.type, pointer.worldX, pointer.worldY);
        this.refreshGhost();
      }
      return;
    }

    const x = pointer.worldX;
    const y = pointer.worldY;

    // Collect bubbles float above their buildings; check them first.
    for (const [id, bubble] of this.bubbles) {
      if (!bubble.visible) continue;
      const reach = 24 * bubble.scale;
      if (Math.abs(x - bubble.x) < reach && Math.abs(y - bubble.y) < reach * 1.2) {
        this.collect(id);
        return;
      }
    }

    const grid = worldToGrid(x, y);
    for (const node of app.state.nodes) {
      if (Math.abs(grid.row - (node.row + 0.5)) < 0.9 && Math.abs(grid.col - (node.col + 0.5)) < 0.9) {
        void app.act({ type: 'gather', nodeId: node.id });
        return;
      }
    }

    const hit = this.buildingAt(x, y);
    if (!hit) {
      app.emit('select', null);
      return;
    }
    if (this.bubbles.get(hit.id)?.visible) {
      this.collect(hit.id);
      return;
    }
    sounds.play('click');
    app.emit('select', hit.id === this.selectedId ? null : hit.id);
  }

  private collect(buildingId: string): void {
    void app.act({ type: 'collect', buildingId }, true).then((ok) => {
      if (!ok) app.toast('Storage is full', 'error');
    });
  }

  /** The building under a world point: by footprint first, then by its art. */
  private buildingAt(x: number, y: number): BuildingData | null {
    const grid = worldToGrid(x, y);
    const buildings = app.state.buildings;
    for (const b of buildings) {
      const def = BUILDINGS[b.type];
      if (grid.row >= b.row && grid.row < b.row + def.height && grid.col >= b.col && grid.col < b.col + def.width) return b;
    }
    let best: BuildingData | null = null;
    let bestDepth = -Infinity;
    for (const b of buildings) {
      const view = this.views.get(b.id);
      if (!view) continue;
      const def = BUILDINGS[b.type];
      const halfWidth = (def.width + def.height) * TILE_WIDTH_HALF * 0.36;
      const inside =
        Math.abs(x - view.x) < halfWidth &&
        y > view.y - view.topOffset * 0.92 &&
        y < view.y + (def.width + def.height) * TILE_HEIGHT_HALF * 0.5;
      if (inside && view.depth > bestDepth) {
        best = b;
        bestDepth = view.depth;
      }
    }
    return best;
  }

  // ------------------------------------------------------------
  // Feedback
  // ------------------------------------------------------------

  private showResources(x: number, y: number, resources: ResourceCost | undefined): void {
    if (!resources) return;
    let line = 0;
    for (const key of ['food', 'gold', 'oil'] as const) {
      const amount = resources[key];
      if (!amount) continue;
      floatText(this, x, y - line * 18, `+${Math.floor(amount)}`, RESOURCE_COLORS[key], 17);
      line++;
    }
  }

  private showEvents(events: GameEvent[]): void {
    if (this.asleep) return;
    for (const event of events) {
      const view = event.buildingId ? this.views.get(event.buildingId) : undefined;
      const at = view
        ? { x: view.x, y: view.y - view.topOffset * 0.6 }
        : event.row !== undefined && event.col !== undefined
          ? gridToWorld(event.row + 0.5, event.col + 0.5)
          : null;
      switch (event.type) {
        case 'collected':
        case 'gathered':
        case 'refund':
          if (at) this.showResources(at.x, at.y - 10, event.resources);
          sounds.play('collect', 60);
          break;
        case 'built':
          if (at && event.text !== 'placed') {
            burst(this, at.x, at.y, { color: 0xffe27a, count: 14, speed: 90, size: 0.4, life: 700 });
            floatText(this, at.x, at.y - 16, 'Built!', '#aef0a0', 18);
            sounds.play('done', 300);
          }
          break;
        case 'upgraded':
          if (at) {
            burst(this, at.x, at.y, { color: 0x7be0ff, count: 14, speed: 90, size: 0.4, life: 700 });
            floatText(this, at.x, at.y - 16, 'Upgraded!', '#9fe3ff', 18);
            sounds.play('upgrade', 300);
          }
          break;
        case 'trained':
          if (at) floatText(this, at.x, at.y - 10, 'Ready!', '#ffffff', 14);
          break;
        default:
          break;
      }
    }
  }

  private applyOverlayScale(force = false): void {
    const zoom = this.cameras.main.zoom;
    if (!force && zoom === this.lastZoom) return;
    this.lastZoom = zoom;
    const scale = Phaser.Math.Clamp(1 / zoom, 0.85, 2.2);
    for (const view of this.views.values()) view.setOverlayScale(scale);
    for (const bubble of this.bubbles.values()) bubble.setScale(scale);
  }

  update(_time: number, delta: number): void {
    const dt = Math.min(0.1, delta / 1000);
    const now = app.now();
    for (const view of this.views.values()) view.updateProgress(now);
    this.updateVillagers(dt);
    this.applyOverlayScale();

    // Bubbles: refresh what is ready about twice a second, bob every frame.
    this.bubbleClock += dt;
    if (this.bubbleClock > 0.5) {
      this.bubbleClock = 0;
      this.refreshBubbles();
    }
    const bob = Math.sin(this.time.now / 260) * 3;
    for (const [id, bubble] of this.bubbles) {
      if (!bubble.visible) continue;
      const view = this.views.get(id);
      if (!view) continue;
      const lift = bubble.getData('full') ? bob * 1.8 : bob;
      bubble.y = view.y - view.topOffset - 14 * bubble.scale + lift;
    }

    // Keyboard panning.
    const camera = this.cameras.main;
    const speed = (520 * dt) / camera.zoom;
    if (this.keys.left.isDown) camera.scrollX -= speed;
    if (this.keys.right.isDown) camera.scrollX += speed;
    if (this.keys.up.isDown) camera.scrollY -= speed;
    if (this.keys.down.isDown) camera.scrollY += speed;
  }
}
