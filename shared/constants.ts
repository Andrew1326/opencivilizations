/**
 * Game constants and balance for OpenCivilizations
 */

import type {
  Age, Nation, NationDefinition, AgeDefinition,
  BuildingDefinition, BuildingType, NationBonusType,
  Resources, UnitDefinition, UnitType, TechDefinition, TechId,
  BlessingDefinition, BlessingId, ArmyCounts,
} from './types';

// ============================================================
// Grid
// ============================================================

export const GRID_SIZE = 40;
export const TILE_WIDTH = 64;
export const TILE_HEIGHT = 32;
export const TILE_WIDTH_HALF = TILE_WIDTH / 2;
export const TILE_HEIGHT_HALF = TILE_HEIGHT / 2;

// ============================================================
// Ages
// ============================================================

export const AGE_ORDER: Age[] = [
  'stone', 'bronze', 'iron', 'classical', 'medieval',
  'gunpowder', 'enlightenment', 'industrial', 'modern', 'digital',
];

export const AGES: Record<Age, AgeDefinition> = {
  stone: {
    id: 'stone', name: 'Stone Age', era: 'Ancient', order: 0,
    unlocksBuildings: ['townCenter', 'house', 'farm', 'goldMine', 'storage', 'wall'],
    advanceCost: {}, advanceTime: 0,
    storageCap: 800, oilCap: 0, townCenterHp: 1500,
  },
  bronze: {
    id: 'bronze', name: 'Bronze Age', era: 'Ancient', order: 1,
    unlocksBuildings: ['barracks', 'tower'],
    advanceCost: { food: 300, gold: 300 }, advanceTime: 20,
    storageCap: 1500, oilCap: 0, townCenterHp: 2400,
  },
  iron: {
    id: 'iron', name: 'Iron Age', era: 'Ancient', order: 2,
    unlocksBuildings: ['blacksmith', 'temple'],
    advanceCost: { food: 1200, gold: 1200 }, advanceTime: 60,
    storageCap: 3000, oilCap: 0, townCenterHp: 3600,
  },
  classical: {
    id: 'classical', name: 'Classical Age', era: 'Classical', order: 3,
    unlocksBuildings: ['library', 'market', 'stable'],
    advanceCost: { food: 3500, gold: 3500 }, advanceTime: 120,
    storageCap: 6000, oilCap: 0, townCenterHp: 5200,
  },
  medieval: {
    id: 'medieval', name: 'Medieval Age', era: 'Medieval', order: 4,
    unlocksBuildings: ['castle'],
    advanceCost: { food: 9000, gold: 9000 }, advanceTime: 240,
    storageCap: 12000, oilCap: 0, townCenterHp: 7500,
  },
  gunpowder: {
    id: 'gunpowder', name: 'Gunpowder Age', era: 'Early Modern', order: 5,
    unlocksBuildings: [],
    advanceCost: { food: 20000, gold: 20000 }, advanceTime: 360,
    storageCap: 22000, oilCap: 0, townCenterHp: 10500,
  },
  enlightenment: {
    id: 'enlightenment', name: 'Enlightenment Age', era: 'Early Modern', order: 6,
    unlocksBuildings: ['university'],
    advanceCost: { food: 40000, gold: 40000 }, advanceTime: 480,
    storageCap: 40000, oilCap: 0, townCenterHp: 14000,
  },
  industrial: {
    id: 'industrial', name: 'Industrial Age', era: 'Modern', order: 7,
    unlocksBuildings: ['oilWell', 'factory'],
    advanceCost: { food: 80000, gold: 80000 }, advanceTime: 600,
    storageCap: 70000, oilCap: 20000, townCenterHp: 19000,
  },
  modern: {
    id: 'modern', name: 'Modern Age', era: 'Modern', order: 8,
    unlocksBuildings: ['airfield'],
    advanceCost: { food: 150000, gold: 150000, oil: 20000 }, advanceTime: 900,
    storageCap: 120000, oilCap: 60000, townCenterHp: 25000,
  },
  digital: {
    id: 'digital', name: 'Digital Age', era: 'Contemporary', order: 9,
    unlocksBuildings: ['dataCentre'],
    advanceCost: { food: 280000, gold: 280000, oil: 80000 }, advanceTime: 1200,
    storageCap: 200000, oilCap: 150000, townCenterHp: 33000,
  },
};

// ============================================================
// Nations
// ============================================================

export const NATIONS: Record<Nation, NationDefinition> = {
  romans: {
    id: 'romans', name: 'Romans',
    description: 'Masters of engineering and infrastructure.',
    colorPalette: { primary: '#8B0000', secondary: '#DAA520', accent: '#FFFFF0' },
    bonuses: [
      { type: 'buildSpeed', value: 15, description: '15% faster construction' },
      { type: 'buildingHp', value: 10, description: '10% more building HP' },
    ],
  },
  greeks: {
    id: 'greeks', name: 'Greeks',
    description: 'Scholars and strategists with cultural dominance.',
    colorPalette: { primary: '#1E90FF', secondary: '#FFFFFF', accent: '#FFD700' },
    bonuses: [
      { type: 'resourceProduction', value: 15, description: '15% more resource production' },
      { type: 'combatDamage', value: 5, description: '5% more troop damage' },
    ],
  },
  egyptians: {
    id: 'egyptians', name: 'Egyptians',
    description: 'Builders of wonders with vast resource stores.',
    colorPalette: { primary: '#C5A033', secondary: '#2E1A0E', accent: '#00CED1' },
    bonuses: [
      { type: 'storageCapacity', value: 20, description: '20% more resource storage' },
      { type: 'buildSpeed', value: 10, description: '10% faster construction' },
    ],
  },
  chinese: {
    id: 'chinese', name: 'Chinese',
    description: 'Innovative civilization with economic strength.',
    colorPalette: { primary: '#CC0000', secondary: '#FFD700', accent: '#1A1A1A' },
    bonuses: [
      { type: 'resourceProduction', value: 10, description: '10% more resource production' },
      { type: 'storageCapacity', value: 10, description: '10% more resource storage' },
    ],
  },
  japanese: {
    id: 'japanese', name: 'Japanese',
    description: 'Disciplined warriors with fast-training armies.',
    colorPalette: { primary: '#BC002D', secondary: '#FFFFFF', accent: '#1B1B1B' },
    bonuses: [
      { type: 'unitTraining', value: 15, description: '15% faster unit training' },
      { type: 'combatDamage', value: 10, description: '10% more troop damage' },
    ],
  },
  vikings: {
    id: 'vikings', name: 'Vikings',
    description: 'Fierce raiders who plunder enemy riches.',
    colorPalette: { primary: '#2F4F4F', secondary: '#8B4513', accent: '#C0C0C0' },
    bonuses: [
      { type: 'lootBonus', value: 20, description: '20% more loot from attacks' },
      { type: 'combatDamage', value: 8, description: '8% more troop damage' },
    ],
  },
  british: {
    id: 'british', name: 'British',
    description: 'A balanced empire with strong defenses.',
    colorPalette: { primary: '#00247D', secondary: '#CF142B', accent: '#FFFFFF' },
    bonuses: [
      { type: 'buildingHp', value: 15, description: '15% more building HP' },
      { type: 'resourceProduction', value: 5, description: '5% more resource production' },
    ],
  },
  persians: {
    id: 'persians', name: 'Persians',
    description: 'Wealthy empire with grand economic power.',
    colorPalette: { primary: '#4B0082', secondary: '#DAA520', accent: '#40E0D0' },
    bonuses: [
      { type: 'resourceProduction', value: 20, description: '20% more resource production' },
    ],
  },
};

/** Total percentage a nation adds for one bonus type (0 when none / no nation). */
export function nationBonus(nation: Nation | null, bonusType: NationBonusType): number {
  if (!nation) return 0;
  return NATIONS[nation].bonuses
    .filter((b) => b.type === bonusType)
    .reduce((sum, b) => sum + b.value, 0);
}

/** Apply a nation's percentage bonus to a base value. */
export function applyNationBonus(baseValue: number, nation: Nation, bonusType: NationBonusType): number {
  return Math.round(baseValue * (1 + nationBonus(nation, bonusType) / 100));
}

// ============================================================
// Buildings
// ============================================================

// Counts are per age, index = AGE_ORDER position.
export const BUILDINGS: Record<BuildingType, BuildingDefinition> = {
  townCenter: {
    type: 'townCenter', name: 'Town Center', width: 3, height: 3, color: 0x8B4513,
    description: 'The heart of your civilization. Advance it to enter a new age.',
    cost: 0, buildTime: 0, hp: 1500, availableFrom: 'stone',
    limits: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1], fixedLevel: true,
    defense: { damage: 18, range: 5.5, attackSpeed: 1 },
  },
  house: {
    type: 'house', name: 'House', width: 2, height: 2, color: 0x4169E1,
    description: 'Each house adds one worker, so more can be built at once.',
    cost: 60, buildTime: 8, hp: 300, availableFrom: 'stone',
    limits: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10],
  },
  farm: {
    type: 'farm', name: 'Farm', width: 2, height: 2, color: 0x228B22,
    description: 'Grows food. Collect it before the granary fills up.',
    cost: 80, buildTime: 10, hp: 350, availableFrom: 'stone',
    limits: [2, 3, 4, 5, 6, 6, 7, 7, 8, 8],
    produces: 'food', productionRate: 1800,
  },
  goldMine: {
    type: 'goldMine', name: 'Gold Mine', width: 2, height: 2, color: 0xFFD700,
    description: 'Digs gold. Collect it before the vault fills up.',
    cost: 100, buildTime: 10, hp: 350, availableFrom: 'stone',
    limits: [1, 2, 3, 4, 5, 5, 6, 6, 7, 7],
    produces: 'gold', productionRate: 1800,
  },
  storage: {
    type: 'storage', name: 'Storehouse', width: 2, height: 2, color: 0x8B7355,
    description: 'Raises how much food, gold and oil you can keep.',
    cost: 150, buildTime: 12, hp: 500, availableFrom: 'stone',
    limits: [1, 2, 2, 3, 3, 4, 4, 5, 5, 5],
    storage: 1000,
  },
  wall: {
    type: 'wall', name: 'Wall', width: 1, height: 1, color: 0x808080,
    description: 'Blocks ground troops until it is broken. Drag to lay a run.',
    cost: 20, buildTime: 0, hp: 400, availableFrom: 'stone',
    limits: [30, 50, 75, 100, 125, 150, 175, 200, 225, 250],
    isDefensive: true, allowAdjacent: true, instant: true,
  },
  barracks: {
    type: 'barracks', name: 'Barracks', width: 3, height: 3, color: 0xB22222,
    description: 'Trains foot soldiers and siege engines, and houses your army.',
    cost: 300, buildTime: 20, hp: 700, availableFrom: 'bronze',
    limits: [0, 1, 1, 1, 2, 2, 2, 2, 2, 2],
    armyCapacity: [10, 4], trains: ['warrior', 'archer', 'catapult'],
  },
  tower: {
    type: 'tower', name: 'Watch Tower', width: 2, height: 2, color: 0x696969,
    description: 'Shoots the nearest attacker in range.',
    cost: 250, buildTime: 20, hp: 800, availableFrom: 'bronze',
    limits: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9],
    isDefensive: true, defense: { damage: 30, range: 6.5, attackSpeed: 1.25 },
  },
  blacksmith: {
    type: 'blacksmith', name: 'Blacksmith', width: 2, height: 2, color: 0x4A4A4A,
    description: 'Forges better weapons: upgrade your troops here.',
    cost: 500, buildTime: 30, hp: 500, availableFrom: 'iron',
    limits: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  temple: {
    type: 'temple', name: 'Temple', width: 3, height: 3, color: 0xDEB887,
    description: 'Call a blessing to boost harvests, attacks or defenses for a while.',
    cost: 700, buildTime: 40, hp: 800, availableFrom: 'iron',
    limits: [0, 0, 1, 1, 1, 1, 1, 1, 1, 1],
  },
  library: {
    type: 'library', name: 'Library', width: 3, height: 3, color: 0xF5DEB3,
    description: 'Research technologies that improve your whole civilization.',
    cost: 1200, buildTime: 45, hp: 700, availableFrom: 'classical',
    limits: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1],
  },
  market: {
    type: 'market', name: 'Market', width: 3, height: 3, color: 0xDAA520,
    description: 'Trade one resource for another.',
    cost: 900, buildTime: 40, hp: 600, availableFrom: 'classical',
    limits: [0, 0, 0, 1, 1, 1, 1, 1, 1, 1],
  },
  stable: {
    type: 'stable', name: 'Stable', width: 3, height: 3, color: 0xA0522D,
    description: 'Trains cavalry and adds army space.',
    cost: 1100, buildTime: 45, hp: 800, availableFrom: 'classical',
    limits: [0, 0, 0, 1, 1, 1, 2, 2, 2, 2],
    armyCapacity: [2, 2], trains: ['cavalry'],
  },
  castle: {
    type: 'castle', name: 'Castle', width: 4, height: 4, color: 0x708090,
    description: 'A fortress with long-range artillery and room for more troops.',
    cost: 6000, buildTime: 120, hp: 4500, availableFrom: 'medieval',
    limits: [0, 0, 0, 0, 1, 1, 1, 1, 1, 1],
    isDefensive: true, defense: { damage: 80, range: 8, attackSpeed: 0.8, splash: 1.5 },
    armyCapacity: [8, 1],
  },
  university: {
    type: 'university', name: 'University', width: 3, height: 3, color: 0x800020,
    description: 'Unlocks the highest levels of every technology.',
    cost: 15000, buildTime: 150, hp: 1200, availableFrom: 'enlightenment',
    limits: [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
  },
  oilWell: {
    type: 'oilWell', name: 'Oil Well', width: 2, height: 2, color: 0x1C1C1C,
    description: 'Pumps oil for tanks and aircraft.',
    cost: 8000, buildTime: 60, hp: 600, availableFrom: 'industrial',
    limits: [0, 0, 0, 0, 0, 0, 0, 2, 3, 4],
    produces: 'oil', productionRate: 1200,
  },
  factory: {
    type: 'factory', name: 'Factory', width: 3, height: 3, color: 0x5C4033,
    description: 'Builds tanks and adds army space.',
    cost: 30000, buildTime: 180, hp: 1500, availableFrom: 'industrial',
    limits: [0, 0, 0, 0, 0, 0, 0, 1, 1, 1],
    armyCapacity: [6, 3], trains: ['tank'],
  },
  airfield: {
    type: 'airfield', name: 'Airfield', width: 4, height: 4, color: 0x4682B4,
    description: 'Launches bombers that fly over walls.',
    cost: 60000, buildTime: 240, hp: 2000, availableFrom: 'modern',
    limits: [0, 0, 0, 0, 0, 0, 0, 0, 1, 1],
    armyCapacity: [6, 2], trains: ['bomber'],
  },
  dataCentre: {
    type: 'dataCentre', name: 'Data Centre', width: 3, height: 3, color: 0x00CED1,
    description: 'Optimizes everything: +10% production per level.',
    cost: 120000, buildTime: 300, hp: 2500, availableFrom: 'digital',
    limits: [0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
  },
};

export const ALL_BUILDING_TYPES = Object.keys(BUILDINGS) as BuildingType[];

export const MAX_BUILDING_LEVEL = 10;
export const UPGRADE_COST_MULTIPLIER = 1.7;
export const BUILD_TIME_MULTIPLIER = 1.45;
export const PRODUCTION_RATE_MULTIPLIER = 1.3;
export const STORAGE_MULTIPLIER = 1.5;
export const BUILDING_HP_MULTIPLIER = 1.22;
export const DEFENSE_DAMAGE_MULTIPLIER = 1.22;
export const BUILDING_REFUND_RATE = 0.5;
/** A producer holds this many hours of output before it stops. */
export const PRODUCER_BUFFER_HOURS = 1 / 3;
/** Share of a storehouse's capacity that also counts towards oil. */
export const STORAGE_OIL_SHARE = 0.2;
export const DATA_CENTRE_BONUS = 10;

// ============================================================
// Player economy
// ============================================================

export const STARTING_RESOURCES: Resources = { food: 400, gold: 600, oil: 0 };
export const STARTING_CROWNS = 30;
export const BASE_WORKERS = 2;
/** One crown skips this many seconds of any timer. */
export const SECONDS_PER_CROWN = 15;

export const MAX_NODES = 6;
export const NODE_SPAWN_INTERVAL = 40;   // seconds
export const NODE_BASE_REWARD = 40;
export const NODE_REWARD_GROWTH = 1.7;   // per age

export const BLESSING_DURATION = 30 * 60; // seconds
export const BLESSING_BASE_COST = 200;    // gold, grows with age

export const MARKET_BASE_RATE = 0.7;
export const MARKET_RATE_PER_LEVEL = 0.03;
export const MARKET_OIL_RATE = 0.25;      // gold -> oil

export const RESEARCH_BASE_COST = 800;
export const RESEARCH_COST_GROWTH = 2;
export const RESEARCH_BASE_TIME = 30;
export const RESEARCH_TIME_GROWTH = 1.8;
export const MAX_TECH_LEVEL = 5;
export const LIBRARY_TECH_CAP = 3;        // levels above this need a University

export const MAX_UNIT_LEVEL = 8;
export const UNIT_LEVEL_MULTIPLIER = 1.15;
export const UNIT_UPGRADE_COST_FACTOR = 12;
export const UNIT_UPGRADE_COST_GROWTH = 1.7;
export const UNIT_UPGRADE_BASE_TIME = 30;
export const UNIT_UPGRADE_TIME_GROWTH = 1.5;

// ============================================================
// Technologies and blessings
// ============================================================

export const TECHS: Record<TechId, TechDefinition> = {
  irrigation: { id: 'irrigation', name: 'Irrigation', description: 'more food from farms', perLevel: 8 },
  prospecting: { id: 'prospecting', name: 'Prospecting', description: 'more gold from mines', perLevel: 8 },
  masonry: { id: 'masonry', name: 'Masonry', description: 'more building HP', perLevel: 8 },
  ballistics: { id: 'ballistics', name: 'Ballistics', description: 'more damage from defenses', perLevel: 8 },
  tactics: { id: 'tactics', name: 'Tactics', description: 'more troop damage', perLevel: 6 },
  logistics: { id: 'logistics', name: 'Logistics', description: 'more army space', perLevel: 4 },
  plunder: { id: 'plunder', name: 'Plunder', description: 'more loot from raids', perLevel: 8 },
  engineering: { id: 'engineering', name: 'Engineering', description: 'faster construction', perLevel: 6 },
};

export const ALL_TECHS = Object.keys(TECHS) as TechId[];

export const BLESSINGS: Record<BlessingId, BlessingDefinition> = {
  harvest: { id: 'harvest', name: 'Blessing of Harvest', description: '+50% production from farms, mines and wells' },
  valor: { id: 'valor', name: 'Blessing of Valor', description: '+20% troop damage in your attacks' },
  aegis: { id: 'aegis', name: 'Blessing of the Aegis', description: '+25% building HP and defense damage when attacked' },
};

export const BLESSING_VALUES: Record<BlessingId, number> = { harvest: 50, valor: 20, aegis: 25 };

// ============================================================
// Units
// ============================================================

export const UNITS: Record<UnitType, UnitDefinition> = {
  warrior: {
    type: 'warrior', name: 'Warrior', description: 'Sturdy foot soldier. Attacks whatever is closest.',
    hp: 110, damage: 18, attackSpeed: 1, range: 0.8, moveSpeed: 2.2, space: 1,
    cost: { food: 30 }, trainingTime: 6, trainedAt: 'barracks', requiresLevel: 1,
    preferredTarget: 'any', color: 0xCC3300,
  },
  archer: {
    type: 'archer', name: 'Archer', description: 'Shoots over walls from a distance. Fragile.',
    hp: 60, damage: 14, attackSpeed: 1, range: 4, moveSpeed: 2.2, space: 1,
    cost: { food: 45 }, trainingTime: 8, trainedAt: 'barracks', requiresLevel: 2,
    preferredTarget: 'any', projectileSpeed: 12, color: 0x00CC66,
  },
  catapult: {
    type: 'catapult', name: 'Catapult', description: 'Slow siege engine. Smashes walls and defenses from afar.',
    hp: 180, damage: 90, attackSpeed: 0.3, range: 7, moveSpeed: 1.2, space: 4,
    cost: { food: 250, gold: 100 }, trainingTime: 30, trainedAt: 'barracks', requiresLevel: 4,
    preferredTarget: 'defensive', splash: 1.2, wallDamageMultiplier: 4, projectileSpeed: 8, color: 0x996633,
  },
  cavalry: {
    type: 'cavalry', name: 'Cavalry', description: 'Fast and tough. Rides straight for the defenses.',
    hp: 320, damage: 34, attackSpeed: 0.9, range: 1, moveSpeed: 4, space: 3,
    cost: { food: 150 }, trainingTime: 18, trainedAt: 'stable', requiresLevel: 1,
    preferredTarget: 'defensive', color: 0x6633CC,
  },
  tank: {
    type: 'tank', name: 'Tank', description: 'Armoured and hard-hitting. Needs oil.',
    hp: 1400, damage: 120, attackSpeed: 0.7, range: 5, moveSpeed: 2, space: 8,
    cost: { food: 800, oil: 300 }, trainingTime: 45, trainedAt: 'factory', requiresLevel: 1,
    preferredTarget: 'any', wallDamageMultiplier: 2, projectileSpeed: 16, color: 0x556B2F,
  },
  bomber: {
    type: 'bomber', name: 'Bomber', description: 'Flies over walls and bombs defenses. Needs oil.',
    hp: 500, damage: 300, attackSpeed: 0.35, range: 1.5, moveSpeed: 5, space: 6,
    cost: { food: 600, oil: 500 }, trainingTime: 45, trainedAt: 'airfield', requiresLevel: 1,
    preferredTarget: 'defensive', splash: 1.5, flying: true, projectileSpeed: 6, color: 0x4682B4,
  },
};

export const ALL_UNIT_TYPES = Object.keys(UNITS) as UnitType[];

export function emptyArmy(): ArmyCounts {
  return { warrior: 0, archer: 0, cavalry: 0, catapult: 0, tank: 0, bomber: 0 };
}

// ============================================================
// Battle
// ============================================================

export const BATTLE_TICK_RATE = 20;
export const BATTLE_MAX_DURATION = 180;       // seconds
/** Extra tiles around the base where troops can always be deployed. */
export const BATTLE_MARGIN = 3;
/** Troops cannot be dropped closer than this to a standing building. */
export const DEPLOY_BUFFER = 2;
/** Pathfinding cost of walking "through" a wall (it has to be broken first). */
export const WALL_PATH_COST = 9;

export const STAR_DESTRUCTION_THRESHOLD = 50;
export const MEDALS_BY_STARS = [-12, 12, 20, 30];
/** Share of a real player's stored resources that a full clear takes. */
export const LOOT_PERCENTAGE = 0.2;
export const SHIELD_HOURS_BY_STARS = [0, 2, 4, 8];
export const SEARCH_BASE_COST = 20;           // gold, doubles each age
export const BATTLE_LOG_LIMIT = 12;
export const REPLAY_LIMIT = 6;

// ============================================================
// Colors
// ============================================================

export const GRID_LINE_COLOR = 0x444444;
export const VALID_PLACEMENT_COLOR = 0x00FF00;
export const INVALID_PLACEMENT_COLOR = 0xFF0000;
export const GRID_FILL_COLOR = 0x1a1a2e;

// ============================================================
// Storage keys and server
// ============================================================

export const STORAGE_KEY = 'opencivilizations_save_v2';
export const GUEST_ID_KEY = 'opencivilizations_guest_id';
export const DEFAULT_SERVER_PORT = 2567;
export const STATE_VERSION = 2;
