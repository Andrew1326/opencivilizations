import { describe, it, expect } from 'vitest';
import { depthOf, facingRow, footprintCorners, gridToWorld, worldToGrid } from '../src/game/iso';
import { TILE_HEIGHT_HALF, TILE_WIDTH_HALF } from '../../shared/constants';

describe('gridToWorld / worldToGrid', () => {
  it('puts the grid origin at the world origin', () => {
    expect(gridToWorld(0, 0)).toEqual({ x: 0, y: 0 });
  });

  it('moves down-right along columns and down-left along rows', () => {
    expect(gridToWorld(0, 1)).toEqual({ x: TILE_WIDTH_HALF, y: TILE_HEIGHT_HALF });
    expect(gridToWorld(1, 0)).toEqual({ x: -TILE_WIDTH_HALF, y: TILE_HEIGHT_HALF });
  });

  it('round-trips whole and fractional cells', () => {
    for (const [row, col] of [[0, 0], [3, 7], [39, 39], [12.25, 4.75], [-3, 41.5]]) {
      const world = gridToWorld(row, col);
      const back = worldToGrid(world.x, world.y);
      expect(back.row).toBeCloseTo(row, 9);
      expect(back.col).toBeCloseTo(col, 9);
    }
  });
});

describe('depthOf', () => {
  it('draws cells nearer the viewer later', () => {
    expect(depthOf(5, 5)).toBeGreaterThan(depthOf(4, 5));
    expect(depthOf(5, 5)).toBeGreaterThan(depthOf(5, 4));
    expect(depthOf(2, 8)).toBe(depthOf(8, 2));
  });
});

describe('facingRow', () => {
  // Sheet rows: S, SW, W, NW, N, NE, E, SE (S faces the viewer).
  it('maps the four grid axes to the diagonal rows', () => {
    expect(facingRow(1, 0)).toBe(1);   // +row: down-left on screen
    expect(facingRow(0, -1)).toBe(3);  // -col: up-left
    expect(facingRow(-1, 0)).toBe(5);  // -row: up-right
    expect(facingRow(0, 1)).toBe(7);   // +col: down-right
  });

  it('maps the grid diagonals to the straight rows', () => {
    expect(facingRow(1, 1)).toBe(0);   // towards the viewer
    expect(facingRow(1, -1)).toBe(2);  // screen left
    expect(facingRow(-1, -1)).toBe(4); // away
    expect(facingRow(-1, 1)).toBe(6);  // screen right
  });

  it('does not depend on the length of the step', () => {
    expect(facingRow(0.01, 0)).toBe(facingRow(40, 0));
    expect(facingRow(-3, 3)).toBe(facingRow(-0.2, 0.2));
  });

  it('faces the viewer when there is no direction', () => {
    expect(facingRow(0, 0)).toBe(0);
  });

  it('always returns a row of the sheet', () => {
    for (let angle = 0; angle < 360; angle += 7) {
      const row = facingRow(Math.sin(angle), Math.cos(angle));
      expect(row).toBeGreaterThanOrEqual(0);
      expect(row).toBeLessThan(8);
    }
  });
});

describe('footprintCorners', () => {
  it('returns the N, E, S, W corners of a footprint', () => {
    const [n, e, s, w] = footprintCorners(10, 10, 3, 3);
    expect(n).toEqual(gridToWorld(10, 10));
    expect(e).toEqual(gridToWorld(10, 13));
    expect(s).toEqual(gridToWorld(13, 13));
    expect(w).toEqual(gridToWorld(13, 10));
    expect(n.y).toBeLessThan(s.y);
    expect(w.x).toBeLessThan(e.x);
  });
});
