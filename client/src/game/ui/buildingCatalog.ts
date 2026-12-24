/**
 * Building Catalog - pure helpers describing every placeable building and the
 * art that represents it. Kept free of DOM/Phaser so it can be unit-tested.
 */

import type { Age, BuildingType } from '@shared/types';
import { BUILDINGS, AGES, AGE_ORDER, ALL_BUILDING_TYPES } from '@shared/constants';
import { BUILDING_IMAGE_AGES } from './buildingImageManifest';

export type BuildingCategory = 'economy' | 'army' | 'defense' | 'civic';

export interface CatalogEntry {
  type: BuildingType;
  name: string;
  description: string;
  width: number;
  height: number;
  cost: number;
  age: Age;
  ageName: string;
  category: BuildingCategory;
  /** CSS hex color used as a fallback swatch when no image is available. */
  color: string;
}

/** Phaser texture key used for a building's canvas sprite. */
export interface BuildingTexture {
  key: string;
  url: string;
}

const NATION_ART = 'romans';

const CATEGORY: Record<BuildingType, BuildingCategory> = {
  townCenter: 'civic', house: 'economy', farm: 'economy', goldMine: 'economy',
  oilWell: 'economy', storage: 'economy', market: 'economy', dataCentre: 'economy',
  barracks: 'army', stable: 'army', factory: 'army', airfield: 'army', blacksmith: 'army',
  wall: 'defense', tower: 'defense', castle: 'defense',
  temple: 'civic', library: 'civic', university: 'civic',
};

export function buildingCategory(type: BuildingType): BuildingCategory {
  return CATEGORY[type];
}

/** Convert a Phaser numeric color (0xRRGGBB) to a CSS hex string. */
export function colorToHex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`;
}

function imagePath(age: Age, type: BuildingType): string {
  return `assets/buildings/${age}/${NATION_ART}/${type}.png`;
}

/**
 * Which rendered age to show for a building while the player is in `age`:
 * the newest art that is not from the future, otherwise the oldest there is.
 * Returns undefined when the building has no render at all.
 */
export function artAgeFor(type: BuildingType, age: Age): Age | undefined {
  const available = BUILDING_IMAGE_AGES[type];
  if (!available || available.length === 0) return undefined;
  const current = AGE_ORDER.indexOf(age);
  let best: Age | undefined;
  for (const candidate of available) {
    if (AGE_ORDER.indexOf(candidate) <= current) best = candidate;
  }
  return best ?? available[0];
}

/** True when a rendered sprite exists for this building. */
export function hasBuildingImage(type: BuildingType): boolean {
  return (BUILDING_IMAGE_AGES[type]?.length ?? 0) > 0;
}

/** Sprite URL for a building as it looks in `age`, or undefined without art. */
export function getBuildingImageUrl(type: BuildingType, age: Age = BUILDINGS[type].availableFrom): string | undefined {
  const artAge = artAgeFor(type, age);
  return artAge ? imagePath(artAge, type) : undefined;
}

/** Phaser texture key + URL for a building as it looks in `age`. */
export function getBuildingTexture(type: BuildingType, age: Age = BUILDINGS[type].availableFrom): BuildingTexture | undefined {
  const artAge = artAgeFor(type, age);
  return artAge ? { key: `building-${type}-${artAge}`, url: imagePath(artAge, type) } : undefined;
}

/** Every building texture that exists, for preloading. */
export function allBuildingTextures(): BuildingTexture[] {
  const list: BuildingTexture[] = [];
  for (const type of ALL_BUILDING_TYPES) {
    for (const age of BUILDING_IMAGE_AGES[type] ?? []) {
      list.push({ key: `building-${type}-${age}`, url: imagePath(age, type) });
    }
  }
  return list;
}

/**
 * The full catalog, sorted by age then name so the menu reads as a tech tree.
 * The Town Center is not buildable and is left out.
 */
export function getBuildingCatalog(): CatalogEntry[] {
  return ALL_BUILDING_TYPES
    .filter((type) => type !== 'townCenter')
    .map((type): CatalogEntry => {
      const def = BUILDINGS[type];
      return {
        type,
        name: def.name,
        description: def.description,
        width: def.width,
        height: def.height,
        cost: def.cost,
        age: def.availableFrom,
        ageName: AGES[def.availableFrom].name,
        category: CATEGORY[type],
        color: colorToHex(def.color),
      };
    })
    .sort((a, b) => {
      const ageDiff = AGE_ORDER.indexOf(a.age) - AGE_ORDER.indexOf(b.age);
      return ageDiff !== 0 ? ageDiff : a.name.localeCompare(b.name);
    });
}
