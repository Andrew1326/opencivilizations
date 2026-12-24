/**
 * Isometric projection shared by every scene. Grid (0, 0) is the top corner
 * of the map at world (0, 0); rows run down-left, columns down-right.
 */

import { TILE_HEIGHT_HALF, TILE_WIDTH_HALF } from '@shared/constants';

export interface Point {
  x: number;
  y: number;
}

export function gridToWorld(row: number, col: number): Point {
  return {
    x: (col - row) * TILE_WIDTH_HALF,
    y: (col + row) * TILE_HEIGHT_HALF,
  };
}

/** Fractional grid position under a world point. */
export function worldToGrid(x: number, y: number): { row: number; col: number } {
  return {
    row: (y / TILE_HEIGHT_HALF - x / TILE_WIDTH_HALF) / 2,
    col: (x / TILE_WIDTH_HALF + y / TILE_HEIGHT_HALF) / 2,
  };
}

/** Draw order: things nearer the bottom of the screen cover things behind. */
export function depthOf(row: number, col: number): number {
  return (row + col) * 10;
}

/**
 * Which of 8 sprite-sheet rows faces a grid direction.
 * Sheets are ordered S, SW, W, NW, N, NE, E, SE (S = towards the camera).
 */
export function facingRow(dRow: number, dCol: number): number {
  const towardsCamera = dRow + dCol;
  const right = dCol - dRow;
  if (towardsCamera === 0 && right === 0) return 0;
  const angle = Math.atan2(towardsCamera, right);
  const index = Math.round((angle - Math.PI / 2) / (Math.PI / 4));
  return ((index % 8) + 8) % 8;
}

/** Outline of a rectangular footprint as world points (N, E, S, W corners). */
export function footprintCorners(row: number, col: number, height: number, width: number): Point[] {
  return [
    gridToWorld(row, col),
    gridToWorld(row, col + width),
    gridToWorld(row + height, col + width),
    gridToWorld(row + height, col),
  ];
}
