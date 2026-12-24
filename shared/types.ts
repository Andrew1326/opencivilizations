/**
 * Shared type definitions for OpenCivilizations
 */

// ============================================================
// Basics
// ============================================================

export type BuildingType =
  | 'townCenter' | 'house' | 'farm' | 'goldMine' | 'oilWell'
  | 'barracks' | 'wall' | 'tower' | 'storage'
  | 'blacksmith' | 'market' | 'temple' | 'library'
  | 'stable' | 'castle' | 'university' | 'factory'
  | 'airfield' | 'dataCentre';

export type Age =
  | 'stone' | 'bronze' | 'iron' | 'classical' | 'medieval'
  | 'gunpowder' | 'enlightenment' | 'industrial' | 'modern' | 'digital';

export type Nation =
  | 'romans' | 'greeks' | 'egyptians' | 'chinese'
  | 'japanese' | 'vikings' | 'british' | 'persians';

export type NationBonusType =
  | 'resourceProduction' | 'buildSpeed' | 'unitTraining'
  | 'combatDamage' | 'buildingHp' | 'lootBonus' | 'storageCapacity';

export type ResourceType = 'food' | 'gold' | 'oil';

export interface Resources {
  food: number;
  gold: number;
  oil: number;
}

export interface ResourceCost {
  food?: number;
  gold?: number;
  oil?: number;
}

export interface GridPosition {
  row: number;
  col: number;
}

export interface ScreenPosition {
  x: number;
  y: number;
}

// ============================================================
// Definitions (static game data)
// ============================================================

export interface NationBonus {
  type: NationBonusType;
  value: number;        // Percentage modifier (e.g., 10 = +10%)
  description: string;
}

export interface NationDefinition {
  id: Nation;
  name: string;
  description: string;
  colorPalette: { primary: string; secondary: string; accent: string };
  bonuses: NationBonus[];
}

export interface AgeDefinition {
  id: Age;
  name: string;
  era: string;
  order: number;
  unlocksBuildings: BuildingType[];
  advanceCost: ResourceCost;
  advanceTime: number;            // seconds
  storageCap: number;             // food/gold the Town Center itself can hold
  oilCap: number;                 // oil the Town Center itself can hold
  townCenterHp: number;
}

export interface DefenseStats {
  damage: number;        // per shot at level 1
  range: number;         // tiles, measured from the building centre
  attackSpeed: number;   // shots per second
  splash?: number;       // radius in tiles (0 = single target)
}

export interface BuildingDefinition {
  type: BuildingType;
  name: string;
  description: string;
  width: number;
  height: number;
  color: number;            // fallback colour when a sprite is missing
  cost: number;             // gold, level 1
  buildTime: number;        // seconds, level 1
  hp: number;               // level 1
  availableFrom: Age;
  limits: number[];         // max count per age (index = age order)
  produces?: ResourceType;
  productionRate?: number;  // per hour at level 1
  storage?: number;         // food/gold capacity added at level 1
  armyCapacity?: [base: number, perLevel: number];
  defense?: DefenseStats;
  isDefensive?: boolean;
  allowAdjacent?: boolean;  // walls: may touch other buildings
  instant?: boolean;        // built and upgraded without a worker or a timer
  trains?: UnitType[];
  fixedLevel?: boolean;     // level follows the age (Town Center)
}

export type UnitType = 'warrior' | 'archer' | 'cavalry' | 'catapult' | 'tank' | 'bomber';

export type TargetPreference = 'any' | 'defensive' | 'resource';

export interface UnitDefinition {
  type: UnitType;
  name: string;
  description: string;
  hp: number;
  damage: number;          // per hit at level 1
  attackSpeed: number;     // hits per second
  range: number;           // tiles
  moveSpeed: number;       // tiles per second
  space: number;           // army capacity used
  cost: ResourceCost;
  trainingTime: number;    // seconds
  trainedAt: BuildingType;
  requiresLevel: number;   // level of the training building
  preferredTarget: TargetPreference;
  splash?: number;
  wallDamageMultiplier?: number;
  flying?: boolean;
  projectileSpeed?: number; // tiles per second; melee when undefined
  color: number;
}

export type TechId =
  | 'irrigation' | 'prospecting' | 'masonry' | 'ballistics'
  | 'tactics' | 'logistics' | 'plunder' | 'engineering';

export interface TechDefinition {
  id: TechId;
  name: string;
  description: string;
  perLevel: number;        // percent (or flat amount) per level
}

export type BlessingId = 'harvest' | 'valor' | 'aegis';

export interface BlessingDefinition {
  id: BlessingId;
  name: string;
  description: string;
}

// ============================================================
// Player state
// ============================================================

export interface BuildingData {
  id: string;
  type: BuildingType;
  row: number;
  col: number;
  level: number;
  /** Set while a new building is under construction (it does nothing until done). */
  constructionStartedAt?: number;
  constructionEndsAt?: number;
  /** Set while an upgrade is running (the building keeps working at its current level). */
  upgradeStartedAt?: number;
  upgradeEndsAt?: number;
  /** Producers: when the internal store was last emptied. */
  lastCollectedAt?: number;
}

export interface BaseLayout {
  buildings: BuildingData[];
  lastSaved: number;
}

export type NodeType = 'berry' | 'ore';

export interface ResourceNode {
  id: string;
  type: NodeType;
  row: number;
  col: number;
}

export interface TrainingJob {
  id: string;
  buildingId: string;
  unit: UnitType;
  startsAt: number;
  endsAt: number;
}

export interface TimedJob<T extends string> {
  id: T;
  startedAt: number;
  endsAt: number;
}

export type ArmyCounts = Record<UnitType, number>;

export interface PlayerStats {
  battlesWon: number;
  battlesLost: number;
  starsEarned: number;
  defensesWon: number;
  defensesLost: number;
  unitsTrained: number;
  nodesGathered: number;
  resourcesCollected: number;
  lootTaken: number;
  buildingsBuilt: number;
  upgradesDone: number;
}

export interface BattleLogEntry {
  id: string;
  at: number;
  role: 'attack' | 'defense';
  opponent: string;
  stars: number;
  destruction: number;
  loot: Resources;       // gained (attack) or lost (defense)
  medals: number;        // delta
  replay?: BattleReplay;
}

export interface PlayerState {
  version: number;
  id: string;
  name: string;
  nation: Nation | null;
  age: Age;
  ageAdvance: { startedAt: number; endsAt: number } | null;
  resources: Resources;
  crowns: number;
  medals: number;
  buildings: BuildingData[];
  nodes: ResourceNode[];
  nextNodeAt: number;
  army: ArmyCounts;
  training: TrainingJob[];
  unitLevels: ArmyCounts;
  unitUpgrade: TimedJob<UnitType> | null;
  techs: Partial<Record<TechId, number>>;
  research: TimedJob<TechId> | null;
  blessing: { id: BlessingId; endsAt: number } | null;
  campaign: Record<string, number>;   // mission id -> best stars
  questsClaimed: string[];
  stats: PlayerStats;
  shieldUntil: number;
  battleLog: BattleLogEntry[];
  /** The alliance this player belongs to (online play only). */
  allianceId: string | null;
  lastTroopRequestAt: number;
  seq: number;          // id / rng counter
  createdAt: number;
  updatedAt: number;
}

// ============================================================
// Actions (client -> game core)
// ============================================================

export type RushTarget = 'building' | 'age' | 'research' | 'unitUpgrade' | 'training';

export type GameAction =
  | { type: 'setup'; name: string; nation: Nation }
  | { type: 'place'; buildingType: BuildingType; row: number; col: number }
  | { type: 'move'; buildingId: string; row: number; col: number }
  | { type: 'remove'; buildingId: string }
  | { type: 'upgrade'; buildingId: string }
  | { type: 'cancel'; buildingId: string }
  | { type: 'rush'; target: RushTarget; id?: string }
  | { type: 'collect'; buildingId: string }
  | { type: 'collectAll' }
  | { type: 'gather'; nodeId: string }
  | { type: 'advanceAge' }
  | { type: 'train'; buildingId: string; unit: UnitType; count?: number }
  | { type: 'cancelTraining'; jobId: string }
  | { type: 'research'; tech: TechId }
  | { type: 'upgradeUnit'; unit: UnitType }
  | { type: 'bless'; blessing: BlessingId }
  | { type: 'trade'; from: ResourceType; to: ResourceType; amount: number }
  | { type: 'claimQuest'; questId: string }
  | { type: 'devGrant' };

export interface GameEvent {
  type:
    | 'collected' | 'gathered' | 'built' | 'upgraded' | 'ageAdvanced'
    | 'trained' | 'researched' | 'unitUpgraded' | 'questClaimed' | 'refund';
  buildingId?: string;
  row?: number;
  col?: number;
  resources?: ResourceCost;
  crowns?: number;
  text?: string;
}

export interface ActionResult {
  ok: boolean;
  error?: string;
  events: GameEvent[];
}

// ============================================================
// Battles
// ============================================================

export type BattleKind = 'raid' | 'campaign';

export interface BattleDefender {
  id: string;               // player id, mission id, or bot id
  name: string;
  nation: Nation | null;
  age: Age;
  medals: number;
  isBot: boolean;
  buildings: BuildingData[];
  loot: Resources;          // what a full clear can take
  hpBonus: number;          // percent
  defenseBonus: number;     // percent
}

export interface BattleAttacker {
  id: string;
  name: string;
  nation: Nation | null;
  army: ArmyCounts;
  unitLevels: ArmyCounts;
  damageBonus: number;      // percent
  lootBonus: number;        // percent
}

export interface BattleSetup {
  id: string;
  kind: BattleKind;
  seed: number;
  missionId?: string;
  defender: BattleDefender;
  attacker: BattleAttacker;
}

export type BattleCommand =
  | { tick: number; type: 'deploy'; unit: UnitType; row: number; col: number }
  | { tick: number; type: 'end' };

export interface BattleResult {
  battleId: string;
  stars: number;
  destruction: number;      // 0-100
  loot: Resources;           // what the attacker receives (bonuses included)
  taken: Resources;          // what the defender loses
  deployed: ArmyCounts;
  losses: ArmyCounts;
  ticks: number;
  townCenterDestroyed: boolean;
}

export interface BattleReplay {
  setup: BattleSetup;
  commands: BattleCommand[];
}

export interface BattleOutcome {
  result: BattleResult;
  medals: number;           // delta applied to the attacker
  crowns: number;           // campaign rewards
  firstClear: boolean;
}

// ============================================================
// Campaign & quests
// ============================================================

export interface CampaignMission {
  id: string;
  name: string;
  blurb: string;
  age: Age;
  strength: number;         // 0..1 how built-up the base is
  seed: number;
  loot: Resources;
  crowns: number;           // reward for the first three-star clear
}

export interface QuestDefinition {
  id: string;
  title: string;
  hint: string;
  crowns: number;
  reward?: ResourceCost;
}

export interface QuestStatus {
  quest: QuestDefinition;
  progress: number;
  goal: number;
  done: boolean;
  claimed: boolean;
}

// ============================================================
// Alliances
// ============================================================

export type AllianceRole = 'leader' | 'member';

export interface AllianceMember {
  id: string;
  name: string;
  nation: Nation | null;
  age: Age;
  medals: number;
  role: AllianceRole;
  joinedAt: number;
  /** Troops given to other members. */
  donated: number;
}

/** A member asking the others for troops. */
export interface TroopRequest {
  /** Army space the request can take. */
  space: number;
  filled: { unit: UnitType; from: string }[];
  /** How many of `filled` the requester has already taken home. */
  claimed: number;
}

export interface AllianceMessage {
  id: string;
  at: number;
  /** Player id, or '' for a notice written by the game. */
  from: string;
  fromName: string;
  kind: 'text' | 'notice' | 'request';
  text: string;
  request?: TroopRequest;
}

export interface Alliance {
  id: string;
  name: string;
  description: string;
  members: AllianceMember[];
  chat: AllianceMessage[];
  createdAt: number;
  seq: number;
}

/** One line of the list of alliances to join. */
export interface AllianceSummary {
  id: string;
  name: string;
  description: string;
  members: number;
  medals: number;
  full: boolean;
}

/** Everything a player can ask of the alliance system. */
export type AllianceOp =
  | { op: 'list' }
  | { op: 'create'; name: string; description: string }
  | { op: 'join'; allianceId: string }
  | { op: 'leave' }
  | { op: 'kick'; memberId: string }
  | { op: 'say'; text: string }
  | { op: 'request' }
  | { op: 'donate'; messageId: string; unit: UnitType };

// ============================================================
// Network messages
// ============================================================

export interface LeaderboardEntry {
  name: string;
  nation: Nation | null;
  age: Age;
  medals: number;
  you?: boolean;
}

/** Client -> server message names and payloads. */
export interface ClientMessages {
  action: { seq: number; action: GameAction };
  findMatch: { skip?: boolean };
  startMission: { missionId: string };
  /** Sent when the first troop can be dropped: the server starts its battle clock. */
  battleBegin: { battleId: string };
  battleEnd: { battleId: string; commands: BattleCommand[] };
  leaderboard: Record<string, never>;
  alliance: AllianceOp;
}

/** Server -> client message names and payloads. */
export interface ServerMessages {
  state: { state: PlayerState; now: number };
  actionResult: { seq: number; result: ActionResult };
  battleSetup: { setup: BattleSetup };
  battleOutcome: { outcome: BattleOutcome };
  leaderboard: { entries: LeaderboardEntry[] };
  /** The player's alliance as it is now (null: in none). Sent on login and on every change. */
  alliance: { alliance: Alliance | null };
  allianceList: { entries: AllianceSummary[] };
  error: { code: string; message: string };
}
