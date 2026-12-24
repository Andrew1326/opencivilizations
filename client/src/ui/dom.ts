/**
 * Small helpers for the HTML interface.
 */

import type Phaser from 'phaser';
import type { Age, BuildingType, ResourceCost, UnitType } from '@shared/types';
import { UNITS } from '@shared/constants';
import { formatDuration, formatNumber, rushCost } from '@shared/game/formulas';
import { getBuildingImageUrl, colorToHex } from '../game/ui/buildingCatalog';
import { unitTextureKey } from '../game/assets';
import { BUILDINGS } from '@shared/constants';
import { icon, IconName } from './icons';

export function $(id: string): HTMLElement {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element;
}

export function esc(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
}

export const num = formatNumber;
export const dur = formatDuration;

/** "120 gold · 40 food" style price, red where the player is short. */
export function price(cost: ResourceCost, have?: { food: number; gold: number; oil: number }): string {
  const parts: string[] = [];
  for (const key of ['food', 'gold', 'oil'] as const) {
    const amount = cost[key];
    if (!amount) continue;
    const short = have && have[key] < amount;
    parts.push(`<span class="price${short ? ' short' : ''}">${icon(key)}${num(amount)}</span>`);
  }
  return parts.join('');
}

export function crownPrice(crowns: number, have?: number): string {
  const short = have !== undefined && have < crowns;
  return `<span class="price${short ? ' short' : ''}">${icon('crown')}${num(crowns)}</span>`;
}

/** A countdown that the ticker keeps fresh without re-rendering. */
export function countdown(endsAt: number): string {
  return `<span data-until="${endsAt}"></span>`;
}

/** A progress bar that the ticker keeps fresh without re-rendering. */
export function progress(startedAt: number, endsAt: number, className = ''): string {
  return `<span class="bar ${className}"><i data-from="${startedAt}" data-to="${endsAt}"></i></span>`;
}

export function meter(value: number, max: number, className = ''): string {
  const percent = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return `<span class="bar ${className}"><i style="width:${percent.toFixed(1)}%"></i></span>`;
}

/** Refresh every countdown and timed bar inside a container. */
export function refreshTimers(root: HTMLElement, now: number): void {
  root.querySelectorAll<HTMLElement>('[data-until]').forEach((element) => {
    const left = Math.max(0, (Number(element.dataset.until) - now) / 1000);
    element.textContent = formatDuration(left);
  });
  root.querySelectorAll<HTMLElement>('[data-from]').forEach((element) => {
    const from = Number(element.dataset.from);
    const to = Number(element.dataset.to);
    const fraction = to > from ? Math.max(0, Math.min(1, (now - from) / (to - from))) : 1;
    element.style.width = `${(fraction * 100).toFixed(1)}%`;
  });
  // Crown prices for finishing something early fall as its timer runs down.
  root.querySelectorAll<HTMLElement>('[data-rush]').forEach((element) => {
    element.textContent = String(rushCost(Number(element.dataset.rush) - now));
  });
}

export function button(
  act: string,
  label: string,
  options: { kind?: 'primary' | 'gold' | 'danger' | 'plain' | 'crown'; disabled?: boolean; title?: string; data?: Record<string, string | number>; className?: string } = {}
): string {
  const { kind = 'plain', disabled = false, title, data = {}, className = '' } = options;
  const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(String(v))}"`).join('');
  return `<button class="btn btn-${kind} ${className}" data-act="${act}"${attrs}${disabled ? ' aria-disabled="true"' : ''}${title ? ` title="${esc(title)}"` : ''}>${label}</button>`;
}

// ---- Pictures ----

let game: Phaser.Game | null = null;
const unitIcons = new Map<string, string>();

export function setGame(instance: Phaser.Game): void {
  game = instance;
}

/** Cut one frame out of a unit sheet, cropped to the figure itself. */
function cropFrame(key: string): string {
  if (!game || !game.textures.exists(key)) return '';
  const sheet = game.textures.get(key).getSourceImage() as HTMLImageElement;
  const size = 128;
  // Row 7 of a sheet faces the viewer's right at three quarters: the clearest view.
  const row = Math.min(7, Math.floor(sheet.height / size) - 1);
  const frame = document.createElement('canvas');
  frame.width = size;
  frame.height = size;
  const context = frame.getContext('2d', { willReadFrequently: true });
  if (!context) return '';
  context.drawImage(sheet, 0, row * size, size, size, 0, 0, size, size);
  const data = context.getImageData(0, 0, size, size).data;
  let x0 = size, x1 = 0, y0 = size, y1 = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Ignore the soft ground shadow: only solid pixels count.
      if (data[(y * size + x) * 4 + 3] > 200) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 <= x0 || y1 <= y0) return '';
  const side = Math.max(x1 - x0, y1 - y0) * 1.16;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const out = document.createElement('canvas');
  out.width = 112;
  out.height = 112;
  const target = out.getContext('2d');
  if (!target) return '';
  target.imageSmoothingQuality = 'high';
  target.drawImage(frame, cx - side / 2, cy - side / 2, side, side, 0, 0, 112, 112);
  return out.toDataURL('image/png');
}

/** A unit's portrait, or a coloured dot when it has no art. */
export function unitPicture(unit: UnitType): string {
  let url = unitIcons.get(unit);
  if (url === undefined) {
    try {
      url = cropFrame(unitTextureKey(unit, 'move'));
    } catch {
      url = '';
    }
    if (game) unitIcons.set(unit, url);
  }
  if (url) return `<span class="unit-pic"><img src="${url}" alt="" draggable="false"></span>`;
  return `<span class="unit-pic"><i style="background:${colorToHex(UNITS[unit].color)}"></i></span>`;
}

export function buildingPicture(type: BuildingType, age: Age): string {
  const url = getBuildingImageUrl(type, age);
  if (url) return `<span class="building-pic"><img src="${url}" alt="" draggable="false" loading="lazy"></span>`;
  return `<span class="building-pic"><i style="background:${colorToHex(BUILDINGS[type].color)}"></i></span>`;
}

export function stars(count: number, className = ''): string {
  let html = '';
  for (let i = 0; i < 3; i++) html += icon(i < count ? 'star' : 'starOff');
  return `<span class="stars ${className}">${html}</span>`;
}

export function ago(at: number, now: number): string {
  const seconds = Math.max(0, (now - at) / 1000);
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h ago`;
  return `${Math.floor(seconds / 86400)} d ago`;
}

export type Handler = (data: DOMStringMap, element: HTMLElement) => void;

/** Click handlers by `data-act` name; every part of the interface registers here. */
export const handlers: Record<string, Handler> = {};

/** Set a container's HTML only when it changed, so clicks are never lost to a redraw. */
const lastHtml = new WeakMap<HTMLElement, string>();
export function setHtml(element: HTMLElement, html: string): boolean {
  if (lastHtml.get(element) === html) return false;
  lastHtml.set(element, html);
  element.innerHTML = html;
  return true;
}

export type { IconName };
