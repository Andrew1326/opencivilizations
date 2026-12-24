import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import {
  allBuildingTextures, artAgeFor, buildingCategory, colorToHex, getBuildingCatalog,
  getBuildingImageUrl, getBuildingTexture, hasBuildingImage,
} from '../src/game/ui/buildingCatalog';
import { BUILDING_IMAGE_AGES } from '../src/game/ui/buildingImageManifest';
import { AGE_ORDER, ALL_BUILDING_TYPES, BUILDINGS } from '../../shared/constants';
import type { BuildingType } from '../../shared/types';

const PUBLIC = join(__dirname, '..', 'public');

describe('getBuildingCatalog', () => {
  const catalog = getBuildingCatalog();

  it('lists every building except the Town Center', () => {
    expect(catalog.map((entry) => entry.type).sort()).toEqual(
      ALL_BUILDING_TYPES.filter((type) => type !== 'townCenter').sort()
    );
  });

  it('copies name, size and cost from the shared definitions', () => {
    for (const entry of catalog) {
      const def = BUILDINGS[entry.type];
      expect(entry.name).toBe(def.name);
      expect(entry.width).toBe(def.width);
      expect(entry.height).toBe(def.height);
      expect(entry.cost).toBe(def.cost);
      expect(entry.age).toBe(def.availableFrom);
    }
  });

  it('is sorted by age, then by name', () => {
    for (let i = 1; i < catalog.length; i++) {
      const before = AGE_ORDER.indexOf(catalog[i - 1].age);
      const after = AGE_ORDER.indexOf(catalog[i].age);
      expect(before).toBeLessThanOrEqual(after);
      if (before === after) expect(catalog[i - 1].name.localeCompare(catalog[i].name)).toBeLessThanOrEqual(0);
    }
  });

  it('puts every building in a category', () => {
    for (const type of ALL_BUILDING_TYPES) {
      expect(['economy', 'army', 'defense', 'civic']).toContain(buildingCategory(type));
    }
    expect(buildingCategory('wall')).toBe('defense');
    expect(buildingCategory('barracks')).toBe('army');
    expect(buildingCategory('farm')).toBe('economy');
  });
});

describe('colorToHex', () => {
  it('pads to six digits', () => {
    expect(colorToHex(0xff)).toBe('#0000ff');
    expect(colorToHex(0x8b4513)).toBe('#8b4513');
  });
});

describe('building art', () => {
  it('has a sprite for every building', () => {
    for (const type of ALL_BUILDING_TYPES) expect(hasBuildingImage(type), type).toBe(true);
  });

  it('only lists files that exist', () => {
    for (const texture of allBuildingTextures()) {
      expect(existsSync(join(PUBLIC, texture.url)), texture.url).toBe(true);
    }
  });

  it('uses the newest art that is not from the future', () => {
    // House art exists for stone, classical, medieval, industrial and digital.
    expect(artAgeFor('house', 'stone')).toBe('stone');
    expect(artAgeFor('house', 'iron')).toBe('stone');
    expect(artAgeFor('house', 'classical')).toBe('classical');
    expect(artAgeFor('house', 'gunpowder')).toBe('medieval');
    expect(artAgeFor('house', 'digital')).toBe('digital');
  });

  it('falls back to the oldest art when the building is ahead of its art', () => {
    // The tower is buildable from the Bronze Age but drawn for the medieval one.
    expect(BUILDING_IMAGE_AGES.tower).toEqual(['medieval']);
    expect(artAgeFor('tower', 'bronze')).toBe('medieval');
  });

  it('changes the Town Center with every age', () => {
    const keys = AGE_ORDER.map((age) => getBuildingTexture('townCenter', age)?.key);
    expect(new Set(keys).size).toBe(AGE_ORDER.length);
  });

  it('builds matching keys and urls', () => {
    const texture = getBuildingTexture('farm', 'medieval');
    expect(texture).toEqual({ key: 'building-farm-medieval', url: 'assets/buildings/medieval/romans/farm.png' });
    expect(getBuildingImageUrl('farm', 'medieval')).toBe(texture?.url);
  });

  it('gives undefined for a type without art', () => {
    expect(artAgeFor('nothing' as BuildingType, 'stone')).toBeUndefined();
    expect(getBuildingTexture('nothing' as BuildingType, 'stone')).toBeUndefined();
  });
});
