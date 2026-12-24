/**
 * Battle - attack on another base (or a replay of one).
 *
 * The shared battle simulation does all the fighting; this scene feeds it the
 * player's deployments, steps it at a fixed rate and draws what happens. The
 * recorded deployments are sent to the backend, which re-runs the same
 * simulation to check the result.
 */

import Phaser from 'phaser';
import type { BattleCommand, BattleReplay, BattleSetup, UnitType } from '@shared/types';
import {
  ALL_UNIT_TYPES, BATTLE_MARGIN, BATTLE_TICK_RATE, DEPLOY_BUFFER, GRID_SIZE,
} from '@shared/constants';
import {
  BattleSim, SimEvent, applyCommands, createBattle, deploy, deployError, destructionPercent,
  lootOf, rectDistance, remainingTroops, resultOf, retreat, starsOf, step,
} from '@shared/game/battle';
import { app, BattleHudState } from '../../app';
import { sounds } from '../../audio';
import { CameraController } from '../camera';
import { drawTerrain, fieldBounds } from '../terrain';
import { BuildingView, retileWalls } from '../entities/Building';
import { UnitSprite } from '../entities/UnitSprite';
import { gridToWorld, worldToGrid } from '../iso';
import { burst, collapse, floatText, ring } from '../fx';

const TICK_MS = 1000 / BATTLE_TICK_RATE;
const HOLD_DELAY = 320;      // ms before a held press starts streaming troops
const HOLD_INTERVAL = 110;

interface BattleData {
  setup: BattleSetup;
  replay?: BattleReplay;
}

/** How each kind of shot looks: [arc height, start height, radius, colour]. */
const SHOT_STYLE: Record<string, [number, number, number, number]> = {
  archer: [10, 16, 2.2, 0xf3e3bd],
  catapult: [70, 14, 5, 0x4a4038],
  tank: [3, 14, 3.4, 0xffd34d],
  bomber: [0, 46, 4.5, 0x2a2f3a],
  tower: [12, 52, 2.6, 0xfff2b0],
  castle: [46, 70, 5, 0x4a4038],
  townCenter: [12, 46, 2.6, 0xfff2b0],
};

export class Battle extends Phaser.Scene {
  private setup!: BattleSetup;
  private replay: BattleReplay | null = null;
  private sim!: BattleSim;
  private views: BuildingView[] = [];
  private viewById = new Map<string, BuildingView>();
  private lastHp: number[] = [];
  private units = new Map<number, UnitSprite>();
  private unitHp = new Map<number, number>();
  private shots!: Phaser.GameObjects.Graphics;
  private zone!: Phaser.GameObjects.Graphics;
  private zoneDirty = true;
  private controller!: CameraController;
  private commands: BattleCommand[] = [];
  private cursor = { index: 0 };
  private accumulator = 0;
  private started = false;
  private finished = false;
  private selected: UnitType | null = null;
  private speed = 1;
  private stars = 0;
  private hudClock = 0;
  private holdTime = 0;
  private holdClock = 0;
  private holdDeployed = false;
  private unsubscribe: Array<() => void> = [];

  constructor() {
    super({ key: 'Battle' });
  }

  init(data: BattleData): void {
    this.setup = data.setup;
    this.replay = data.replay ?? null;
  }

  create(): void {
    this.views = [];
    this.viewById.clear();
    this.lastHp = [];
    this.units.clear();
    this.unitHp.clear();
    this.commands = [];
    this.cursor = { index: 0 };
    this.accumulator = 0;
    this.started = false;
    this.finished = false;
    this.speed = 1;
    this.stars = 0;
    this.zoneDirty = true;
    this.unsubscribe = [];

    this.sim = createBattle(this.setup);
    drawTerrain(this, 7 + (this.setup.seed % 1000));
    this.cameras.main.setBackgroundColor(0x24462c);
    this.zone = this.add.graphics().setDepth(-850);
    this.shots = this.add.graphics().setDepth(3_000_000);

    const age = this.setup.defender.age;
    for (const b of this.sim.buildings) {
      const data = this.setup.defender.buildings.find((d) => d.id === b.id);
      if (!data) continue;
      const view = new BuildingView(this, { ...data, constructionEndsAt: undefined, upgradeEndsAt: undefined }, age);
      this.views[b.index] = view;
      this.viewById.set(b.id, view);
      this.lastHp[b.index] = b.hp;
    }
    retileWalls(this, this.setup.defender.buildings, age, this.viewById);

    const bounds = fieldBounds();
    this.controller = new CameraController(this, {
      bounds: new Phaser.Geom.Rectangle(bounds.x - 200, bounds.y - 200, bounds.width + 400, bounds.height + 400),
      onTap: (pointer) => this.onTap(pointer),
    });
    this.frameBase();

    this.selected = this.replay ? null : this.firstAvailable();
    this.unsubscribe.push(
      app.on('battleSelect', (unit) => {
        this.selected = unit;
        this.pushHud();
      }),
      app.on('battleStop', () => this.stop()),
      app.on('battleSpeed', (speed) => {
        this.speed = speed;
        this.pushHud();
      })
    );
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      for (const off of this.unsubscribe) off();
      app.emit('battleHud', null);
    });

    if (this.replay) this.started = true;
    this.pushHud();
  }

  /** Fit the defender's buildings on screen. */
  private frameBase(): void {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const b of this.sim.buildings) {
      for (const [r, c] of [[b.row, b.col], [b.row + b.size, b.col], [b.row, b.col + b.size], [b.row + b.size, b.col + b.size]]) {
        const p = gridToWorld(r, c);
        minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
        minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
      }
    }
    if (!Number.isFinite(minX)) {
      const f = fieldBounds();
      this.controller.frame(f);
      return;
    }
    const pad = this.cameras.main.width < 700 ? 150 : 250;
    this.controller.frame(new Phaser.Geom.Rectangle(minX - pad, minY - pad, maxX - minX + pad * 2, maxY - minY + pad * 2), 1);
  }

  private firstAvailable(): UnitType | null {
    return ALL_UNIT_TYPES.find((unit) => this.sim.remaining[unit] > 0) ?? null;
  }

  // ------------------------------------------------------------
  // Input
  // ------------------------------------------------------------

  private onTap(pointer: Phaser.Input.Pointer): void {
    sounds.unlock();
    if (this.holdDeployed) {
      this.holdDeployed = false;
      return;
    }
    this.deployAt(pointer, true);
  }

  private deployAt(pointer: Phaser.Input.Pointer, explain: boolean): void {
    if (this.replay || this.finished || !this.selected) return;
    const grid = worldToGrid(pointer.worldX, pointer.worldY);
    const row = Math.round(grid.row * 100) / 100;
    const col = Math.round(grid.col * 100) / 100;
    const error = deployError(this.sim, this.selected, row, col);
    if (error) {
      if (explain) {
        app.toast(error, 'error');
        sounds.play('error', 200);
        this.flashZone();
      }
      return;
    }
    if (!deploy(this.sim, this.selected, row, col)) return;
    this.commands.push({ tick: this.sim.tick, type: 'deploy', unit: this.selected, row, col });
    if (!this.started) {
      // The fight (and the server's clock for it) starts with the first troop.
      this.started = true;
      app.backend.battleBegin(this.setup.id);
    }
    sounds.play('deploy', 50);
    this.handleEvents();
    if (this.sim.remaining[this.selected] <= 0) this.selected = this.firstAvailable();
    this.pushHud();
  }

  /** End the battle now (retreat), or just stop watching a replay. */
  private stop(): void {
    if (this.finished) return;
    if (this.replay || !this.started) {
      // Leaving a replay, or a base that was only scouted, costs nothing.
      this.finished = true;
      app.emit('home', null);
      return;
    }
    this.commands.push({ tick: this.sim.tick, type: 'end' });
    retreat(this.sim);
    this.finish();
  }

  private flashZone(): void {
    this.tweens.killTweensOf(this.zone);
    this.zone.setAlpha(1);
    this.tweens.add({ targets: this.zone, alpha: 0.75, duration: 700 });
  }

  /** Shade the ground troops cannot be dropped on. */
  private drawZone(): void {
    this.zoneDirty = false;
    this.zone.clear();
    if (this.replay) return;
    const standing = this.sim.buildings.filter((b) => !b.destroyed);
    const lo = -BATTLE_MARGIN;
    const span = GRID_SIZE + BATTLE_MARGIN * 2;
    const blocked = new Uint8Array(span * span);
    for (let row = 0; row < span; row++) {
      for (let col = 0; col < span; col++) {
        for (const b of standing) {
          if (rectDistance(row + lo + 0.5, col + lo + 0.5, b) < DEPLOY_BUFFER) {
            blocked[row * span + col] = 1;
            break;
          }
        }
      }
    }
    const isBlocked = (row: number, col: number): boolean =>
      row >= 0 && col >= 0 && row < span && col < span && blocked[row * span + col] === 1;

    this.zone.fillStyle(0xff4a38, 0.55);
    for (let row = 0; row < span; row++) {
      for (let col = 0; col < span; col++) {
        if (!blocked[row * span + col]) continue;
        const r = row + lo;
        const c = col + lo;
        const p = [gridToWorld(r, c), gridToWorld(r, c + 1), gridToWorld(r + 1, c + 1), gridToWorld(r + 1, c)];
        this.zone.beginPath();
        this.zone.moveTo(p[0].x, p[0].y);
        for (let i = 1; i < 4; i++) this.zone.lineTo(p[i].x, p[i].y);
        this.zone.closePath();
        this.zone.fillPath();
      }
    }
    // A bright edge makes the line between "here" and "not here" obvious.
    this.zone.lineStyle(3, 0xfff0e0, 0.95);
    for (let row = 0; row < span; row++) {
      for (let col = 0; col < span; col++) {
        if (!blocked[row * span + col]) continue;
        const r = row + lo;
        const c = col + lo;
        const n = gridToWorld(r, c), e = gridToWorld(r, c + 1), s2 = gridToWorld(r + 1, c + 1), w = gridToWorld(r + 1, c);
        if (!isBlocked(row - 1, col)) this.zone.lineBetween(n.x, n.y, e.x, e.y);
        if (!isBlocked(row, col + 1)) this.zone.lineBetween(e.x, e.y, s2.x, s2.y);
        if (!isBlocked(row + 1, col)) this.zone.lineBetween(s2.x, s2.y, w.x, w.y);
        if (!isBlocked(row, col - 1)) this.zone.lineBetween(w.x, w.y, n.x, n.y);
      }
    }
    if (this.zone.alpha === 1) this.zone.setAlpha(0.75);
  }

  // ------------------------------------------------------------
  // Simulation -> picture
  // ------------------------------------------------------------

  private handleEvents(): void {
    for (const event of this.sim.events) this.handleEvent(event);
    this.sim.events.length = 0;
  }

  private handleEvent(event: SimEvent): void {
    switch (event.type) {
      case 'deploy': {
        const unit = this.sim.units.find((u) => u.id === event.unitId);
        if (!unit) break;
        const sprite = new UnitSprite(this, unit.type, unit.r, unit.c);
        this.units.set(unit.id, sprite);
        this.unitHp.set(unit.id, unit.hp);
        const at = gridToWorld(unit.r, unit.c);
        burst(this, at.x, at.y, { color: 0xe8dfc6, count: 5, speed: 40, size: 0.35, life: 350 });
        break;
      }
      case 'attack': {
        this.views[event.buildingIndex]?.flash();
        sounds.play('hit', 90);
        break;
      }
      case 'defenseShot':
        sounds.play('shot', 120);
        break;
      case 'impact': {
        const at = gridToWorld(event.r, event.c);
        if (event.splash > 0) {
          ring(this, at.x, at.y, event.splash * 46, 0xffb347);
          burst(this, at.x, at.y, { color: 0xff9a3c, count: 9, speed: 110, size: 0.5, life: 420 });
          burst(this, at.x, at.y, { color: 0x5a5148, count: 6, speed: 70, size: 0.6, life: 650 });
          sounds.play('boom', 140);
          if (event.source === 'bomber' || event.source === 'catapult' || event.source === 'castle') {
            this.cameras.main.shake(90, 0.0025);
          }
        } else {
          burst(this, at.x, at.y - 8, { color: 0xf3e3bd, count: 3, speed: 50, size: 0.25, life: 220 });
        }
        break;
      }
      case 'unitDied': {
        const sprite = this.units.get(event.unitId);
        sprite?.die();
        this.units.delete(event.unitId);
        this.unitHp.delete(event.unitId);
        break;
      }
      case 'destroyed': {
        const b = this.sim.buildings[event.buildingIndex];
        const view = this.views[event.buildingIndex];
        if (!view) break;
        view.ruin();
        this.zoneDirty = true;
        if (b.isWall) {
          burst(this, view.x, view.y, { color: 0xcbbd9f, count: 6, speed: 50, size: 0.45, life: 450 });
          sounds.play('hit', 60);
          break;
        }
        collapse(this, view.x, view.y, b.size);
        sounds.play('collapse', 120);
        this.cameras.main.shake(140, 0.004);
        let line = 0;
        for (const key of ['food', 'gold', 'oil'] as const) {
          const amount = Math.floor(event.loot[key] * (1 + this.setup.attacker.lootBonus / 100));
          if (amount <= 0) continue;
          const color = key === 'food' ? '#ff8f7a' : key === 'gold' ? '#ffd866' : '#b9c6da';
          floatText(this, view.x, view.y - 24 - line * 18, `+${amount}`, color, 17);
          line++;
        }
        break;
      }
    }
  }

  private drawUnits(alpha: number): void {
    for (const unit of this.sim.units) {
      const sprite = this.units.get(unit.id);
      if (!sprite || unit.state === 'dead') continue;
      const row = unit.prevR + (unit.r - unit.prevR) * alpha;
      const col = unit.prevC + (unit.c - unit.prevC) * alpha;
      sprite.setGrid(row, col);
      if (unit.state === 'moving') sprite.setMotion('move', unit.faceR, unit.faceC);
      else if (unit.state === 'attacking') sprite.setMotion('attack', unit.faceR, unit.faceC);
      else sprite.setMotion('idle', unit.faceR, unit.faceC);
      if (this.unitHp.get(unit.id) !== unit.hp) {
        this.unitHp.set(unit.id, unit.hp);
        sprite.setHealth(unit.hp, unit.maxHp);
      }
    }
  }

  private drawBuildings(): void {
    for (const b of this.sim.buildings) {
      if (b.destroyed || this.lastHp[b.index] === b.hp) continue;
      this.lastHp[b.index] = b.hp;
      const view = this.views[b.index];
      if (!view) continue;
      view.setHealth(b.hp, b.maxHp);
    }
  }

  private drawShots(alpha: number): void {
    const g = this.shots;
    g.clear();
    for (const p of this.sim.projectiles) {
      const style = SHOT_STYLE[p.source] ?? SHOT_STYLE.archer;
      const [arc, startHeight, radius, color] = style;
      const t = Phaser.Math.Clamp((p.totalTicks - p.ticksLeft + alpha) / Math.max(1, p.totalTicks), 0, 1);
      const row = p.startR + (p.toR - p.startR) * t;
      const col = p.startC + (p.toC - p.startC) * t;
      const ground = gridToWorld(row, col);
      const height = Math.sin(Math.PI * t) * arc + startHeight * (1 - t) + 8 * t;
      g.fillStyle(0x000000, 0.22);
      g.fillEllipse(ground.x, ground.y, radius * 2.4, radius * 1.1);
      g.fillStyle(0x10151c, 1);
      g.fillCircle(ground.x, ground.y - height, radius + 1.2);
      g.fillStyle(color, 1);
      g.fillCircle(ground.x, ground.y - height, radius);
    }
  }

  // ------------------------------------------------------------
  // Flow
  // ------------------------------------------------------------

  private pushHud(): void {
    const sim = this.sim;
    const state: BattleHudState = {
      setup: this.setup,
      replay: !!this.replay,
      started: this.started,
      ended: this.finished,
      secondsLeft: Math.max(0, Math.ceil((sim.maxTicks - sim.tick) / BATTLE_TICK_RATE)),
      stars: starsOf(sim),
      destruction: destructionPercent(sim),
      loot: lootOf(sim),
      remaining: { ...sim.remaining },
      selected: this.selected,
      speed: this.speed,
    };
    app.emit('battleHud', state);
  }

  private finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.pushHud();
    const result = resultOf(this.sim);
    const setup = this.setup;

    if (this.replay) {
      app.emit('battleResult', { setup, result, outcome: null, replay: true });
      return;
    }
    app.backend.battleEnd(setup.id, this.commands).then(
      (outcome) => {
        const kept = outcome.result.loot;
        const storageFull = kept.food < result.loot.food || kept.gold < result.loot.gold || kept.oil < result.loot.oil;
        app.emit('battleResult', { setup, result: outcome.result, outcome, replay: false, storageFull });
      },
      (error: Error) => {
        app.toast(error.message || 'The battle could not be saved', 'error');
        app.emit('battleResult', { setup, result, outcome: null, replay: false });
      }
    );
  }

  update(_time: number, delta: number): void {
    const sim = this.sim;

    // Holding a finger down streams troops onto the field.
    const pointer = this.input.activePointer;
    if (!this.replay && pointer.isDown && !this.controller.dragging && !this.finished) {
      this.holdTime += delta;
      if (this.holdTime > HOLD_DELAY) {
        this.holdClock += delta;
        if (this.holdClock >= HOLD_INTERVAL) {
          this.holdClock = 0;
          this.holdDeployed = true;
          this.deployAt(pointer, false);
        }
      }
    } else {
      this.holdTime = 0;
      this.holdClock = HOLD_INTERVAL;
    }

    if (this.started && !sim.ended) {
      this.accumulator += Math.min(delta, 250) * this.speed;
      while (this.accumulator >= TICK_MS && !sim.ended) {
        this.accumulator -= TICK_MS;
        if (this.replay) {
          applyCommands(sim, this.replay.commands, this.cursor);
          this.handleEvents();
          if (sim.ended) break;
        }
        step(sim);
        this.handleEvents();
      }
      const stars = starsOf(sim);
      if (stars > this.stars) {
        this.stars = stars;
        sounds.play('star', 200);
        const camera = this.cameras.main;
        floatText(this, camera.midPoint.x, camera.midPoint.y - 60 / camera.zoom, '★'.repeat(stars), '#ffd34d', 44);
      }
    }
    if (sim.ended && !this.finished) this.finish();

    const alpha = sim.ended || !this.started ? 1 : Phaser.Math.Clamp(this.accumulator / TICK_MS, 0, 1);
    this.drawUnits(alpha);
    this.drawBuildings();
    this.drawShots(alpha);
    if (this.zoneDirty) this.drawZone();
    this.zone.setVisible(!this.replay && !this.finished && remainingTroops(sim) > 0);

    this.hudClock += delta;
    if (this.hudClock > 200) {
      this.hudClock = 0;
      this.pushHud();
    }
  }
}
