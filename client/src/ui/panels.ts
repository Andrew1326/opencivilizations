/**
 * The pop-up panels: build menu, army, attack, goals, research and the rest.
 * Each panel is a function from the current state to HTML; the panel that is
 * open is redrawn whenever the state changes.
 */

import type { BuildingData, LeaderboardEntry, Nation, PlayerState, ResourceType, UnitType } from '@shared/types';
import {
  AGES, ALL_TECHS, ALL_UNIT_TYPES, BLESSINGS, BLESSING_DURATION, BLESSING_VALUES, BUILDINGS,
  MARKET_OIL_RATE, MAX_TECH_LEVEL, MAX_UNIT_LEVEL, MEDALS_BY_STARS, NATIONS, TECHS, UNITS,
} from '@shared/constants';
import { buildBlocker } from '@shared/game/actions';
import {
  activeBlessing, ageIndex, armyCapacity, armySpaceUsed, bestLevel, blessingCost, buildTime, buildingLimit,
  canAfford, countBuildings, isComplete, isBuildingUnlocked, marketRate, maxTechLevel, maxUnitLevel,
  researchCost, researchTime, searchCost, storageCaps, techLevel, trainingTime, unitDamage, unitHp,
  unitUpgradeCost, unitUpgradeTime,
} from '@shared/game/formulas';
import { CAMPAIGN, isMissionUnlocked } from '@shared/game/bases';
import { battleBlocker, missionLoot } from '@shared/game/raids';
import { QUEST_COUNT, getQuests } from '@shared/game/quests';
import { app } from '../app';
import { getGuestId, useGuestId } from '../net/LocalBackend';
import { sounds } from '../audio';
import { BuildingCategory, getBuildingCatalog } from '../game/ui/buildingCatalog';
import { icon } from './icons';
import { allianceTabs, allianceView, alliancePanelTitle, initAlliance, loadAllianceList } from './alliance';
import {
  $, ago, button, buildingPicture, countdown, crownPrice, dur, esc, handlers, meter, num, price, progress,
  refreshTimers, setHtml, stars, unitPicture,
} from './dom';

export interface ModalView {
  title: string;
  body: string;
  tabs?: Array<[id: string, label: string]>;
  side?: string;
  footer?: string;
  narrow?: boolean;
  /** False for panels the player has to answer (setup, battle result). */
  closable?: boolean;
  /** Keep the end of the body in view while the reader is there (chat). */
  stickBottom?: boolean;
}

type Renderer = (state: PlayerState, tab: string) => ModalView;

const renderers: Record<string, Renderer> = {};
let current: { name: string; tab: string } | null = null;

export function registerModal(name: string, renderer: Renderer): void {
  renderers[name] = renderer;
}

export function openModal(name: string, tab = ''): void {
  if (!renderers[name]) return;
  current = { name, tab };
  if (name === 'ranks') {
    loadRanks();
    loadAllianceList();
  }
  renderModal(true);
}

export function closeModal(): void {
  if (!current) return;
  current = null;
  codeShown = false;
  setHtml($('modal-root'), '');
}

export function modalOpen(): string | null {
  return current?.name ?? null;
}

function renderModal(fresh = false): void {
  if (!current) return;
  const root = $('modal-root');
  const view = renderers[current.name](app.state, current.tab);
  if (!current.tab && view.tabs) current.tab = view.tabs[0][0];
  const closable = view.closable !== false;
  const before = root.querySelector('.modal-body');
  const scroll = fresh ? 0 : before?.scrollTop ?? 0;
  const atEnd = !before || before.scrollHeight - before.scrollTop - before.clientHeight < 60;
  // A redraw must not eat what is being typed, or where the cursor is.
  const typed = new Map<string, string>();
  if (!fresh) root.querySelectorAll<HTMLInputElement>('input[id]').forEach((field) => typed.set(field.id, field.value));
  const active = document.activeElement as HTMLInputElement | null;
  const focused = !fresh && active && active.id && root.contains(active)
    ? { id: active.id, from: active.selectionStart, to: active.selectionEnd }
    : null;
  const tabs = view.tabs
    ? `<nav class="tabs">${view.tabs.map(([id, label]) =>
        `<button class="tab${id === current?.tab ? ' on' : ''}" data-act="tab" data-tab="${id}">${label}</button>`).join('')}</nav>`
    : '';
  const changed = setHtml(root, `<div class="scrim solid"${closable ? ' data-scrim="1"' : ''}>
    <section class="modal${view.narrow ? ' narrow' : ''}" role="dialog" aria-label="${esc(view.title)}">
      <header><h2>${esc(view.title)}</h2><span class="side">${view.side ?? ''}${closable ? `<button class="x" data-act="close" aria-label="Close">${icon('close')}</button>` : ''}</span></header>
      ${tabs}
      <div class="modal-body">${view.body}</div>
      ${view.footer ? `<footer>${view.footer}</footer>` : ''}
    </section>
  </div>`);
  if (changed) {
    const body = root.querySelector('.modal-body');
    if (body) body.scrollTop = view.stickBottom && (fresh || atEnd) ? body.scrollHeight : scroll;
    for (const [id, value] of typed) {
      const field = root.querySelector<HTMLInputElement>(`#${CSS.escape(id)}`);
      if (field) field.value = value;
    }
    if (focused) {
      const field = root.querySelector<HTMLInputElement>(`#${CSS.escape(focused.id)}`);
      if (field) {
        field.focus({ preventScroll: true });
        if (focused.from !== null && focused.to !== null) field.setSelectionRange(focused.from, focused.to);
      }
    }
  }
  refreshTimers(root, app.now());
}

// ------------------------------------------------------------
// Build
// ------------------------------------------------------------

const BUILD_TABS: Array<[BuildingCategory, string]> = [
  ['economy', 'Economy'], ['army', 'Army'], ['defense', 'Defense'], ['civic', 'Knowledge'],
];

registerModal('build', (state, tab) => {
  const category = (tab || 'economy') as BuildingCategory;
  const cards = getBuildingCatalog().filter((entry) => entry.category === category).map((entry) => {
    const unlocked = isBuildingUnlocked(entry.type, state.age);
    const limit = buildingLimit(entry.type, state.age);
    const count = countBuildings(state.buildings, entry.type);
    const blocker = buildBlocker(state, entry.type);
    const def = BUILDINGS[entry.type];
    const foot = unlocked
      ? `<span>${price({ gold: entry.cost }, state.resources)}</span>${def.instant ? '' : `<span class="muted">${icon('clock')} ${dur(buildTime(state, entry.type, 1))}</span>`}`
      : '';
    return `<button class="card${blocker ? ' locked' : ''}" data-act="build" data-type="${entry.type}"${blocker ? ` data-why="${esc(blocker)}"` : ''}>
      ${buildingPicture(entry.type, state.age)}
      <span class="title"><span>${esc(entry.name)}</span>${unlocked ? `<span class="count">${count}/${limit}</span>` : ''}</span>
      <span class="desc">${esc(entry.description)}</span>
      <span class="foot">${foot}</span>
      ${blocker ? `<span class="why">${icon('lock')}${esc(blocker)}</span>` : ''}
    </button>`;
  }).join('');
  return {
    title: 'Build',
    tabs: BUILD_TABS,
    body: `<div class="cards">${cards}</div>`,
  };
});

// ------------------------------------------------------------
// Army
// ------------------------------------------------------------

function queueEnd(state: PlayerState, buildingId: string): number {
  let end = 0;
  for (const job of state.training) if (job.buildingId === buildingId && job.endsAt > end) end = job.endsAt;
  return end;
}

/** The building that would train this unit soonest, or why none can. */
function trainerFor(state: PlayerState, unit: UnitType): { building?: BuildingData; reason?: string } {
  const def = UNITS[unit];
  const home = BUILDINGS[def.trainedAt];
  const all = state.buildings.filter((b) => b.type === def.trainedAt);
  if (all.length === 0) {
    return { reason: isBuildingUnlocked(def.trainedAt, state.age) ? `Build a ${home.name}` : `${home.name} unlocks in the ${AGES[home.availableFrom].name}` };
  }
  const ready = all.filter((b) => isComplete(b) && b.level >= def.requiresLevel);
  if (ready.length === 0) {
    return { reason: all.some((b) => isComplete(b)) ? `Needs ${home.name} level ${def.requiresLevel}` : `The ${home.name} is still being built` };
  }
  ready.sort((a, b) => queueEnd(state, a.id) - queueEnd(state, b.id));
  return { building: ready[0] };
}

registerModal('army', (state) => {
  const used = armySpaceUsed(state);
  const capacity = armyCapacity(state);
  const owned = ALL_UNIT_TYPES.filter((unit) => state.army[unit] > 0);

  const troops = owned.length
    ? owned.map((unit) => `<span class="troop">${unitPicture(unit)}<span class="n">${state.army[unit]}</span>${UNITS[unit].name}</span>`).join('')
    : `<span class="muted">No troops yet. Train some below.</span>`;

  const rows = ALL_UNIT_TYPES.map((unit) => {
    const def = UNITS[unit];
    const trainer = trainerFor(state, unit);
    const room = Math.floor((capacity - used) / def.space);
    let reason = trainer.reason ?? '';
    if (!reason && room < 1) reason = 'Not enough army space';
    if (!reason && !canAfford(state.resources, def.cost)) reason = 'Not enough resources';
    const five = Math.min(5, room);
    const fiveCost = { food: (def.cost.food ?? 0) * five, gold: (def.cost.gold ?? 0) * five, oil: (def.cost.oil ?? 0) * five };
    const side = trainer.building
      ? `${button('train', 'Train', { kind: 'primary', disabled: !!reason, title: reason, data: { unit, id: trainer.building.id, count: 1 } })}
         ${five > 1 ? button('train', `Train ${five}`, { className: 'small', disabled: !canAfford(state.resources, fiveCost), title: 'Not enough resources', data: { unit, id: trainer.building.id, count: five } }) : ''}`
      : `<span class="tag">${icon('lock')}${esc(reason)}</span>`;
    return `<div class="rowcard${trainer.building ? '' : ' dim'}">
      ${unitPicture(unit)}
      <div>
        <div class="title">${esc(def.name)} <span class="tag">Level ${state.unitLevels[unit]}</span></div>
        <div class="desc">${esc(def.description)}</div>
        <div class="meta">${price(def.cost, state.resources)}<span class="muted">${icon('clock')} ${dur(trainingTime(state, unit))}</span><span class="muted">${icon('army')} ${def.space} space</span>
          <span class="muted">HP ${num(unitHp(unit, state.unitLevels[unit]))} · Damage ${num(unitDamage(unit, state.unitLevels[unit]))}</span></div>
      </div>
      <div class="side">${side}</div>
    </div>`;
  }).join('');

  const buildingsWithJobs = state.buildings.filter((b) => state.training.some((job) => job.buildingId === b.id));
  const queues = buildingsWithJobs.map((b) => {
    const jobs = state.training.filter((job) => job.buildingId === b.id).sort((x, y) => x.startsAt - y.startsAt);
    const end = jobs[jobs.length - 1].endsAt;
    return `<div class="box">
      <div class="split"><b>${esc(BUILDINGS[b.type].name)}</b><span class="muted">Next ${countdown(jobs[0].endsAt)} · all ${countdown(end)}</span></div>
      ${progress(jobs[0].startsAt, jobs[0].endsAt, 'green')}
      <div class="split">
        <div class="queue">${jobs.slice(0, 14).map((job) => `<span class="job">${unitPicture(job.unit)}<button data-act="cancelTraining" data-id="${job.id}" aria-label="Cancel">✕</button></span>`).join('')}${jobs.length > 14 ? `<span class="muted">+${jobs.length - 14}</span>` : ''}</div>
        <button class="btn btn-crown small" data-act="rush" data-target="training" data-id="${b.id}">Finish now ${icon('crown')}<span data-rush="${end}"></span></button>
      </div>
    </div>`;
  }).join('');

  return {
    title: 'Army',
    body: `
      <div class="box">
        <div class="split"><b>Army space</b><span>${used} / ${capacity}</span></div>
        ${meter(used, capacity, 'green tall')}
        <div class="army-strip">${troops}</div>
        <span class="muted">Troops that survive a battle come home. More barracks and higher levels give more space.</span>
      </div>
      ${queues ? `<h3>In training</h3>${queues}` : ''}
      <h3>Train</h3>
      <div class="rows">${rows}</div>`,
  };
});

// ------------------------------------------------------------
// Attack
// ------------------------------------------------------------

registerModal('attack', (state, tab) => {
  const which = tab || 'campaign';
  const blocker = battleBlocker(state);
  const warn = blocker
    ? `<div class="box split"><span>${icon('lock')} ${esc(blocker)}</span>${button('open', 'Open army', { kind: 'gold', className: 'small', data: { modal: 'army' } })}</div>`
    : '';
  let body: string;

  if (which === 'campaign') {
    const total = CAMPAIGN.reduce((sum, mission) => sum + (state.campaign[mission.id] ?? 0), 0);
    body = `<div class="split"><span class="lead">Fight your way through ${CAMPAIGN.length} strongholds. Three stars on a mission earns crowns.</span><span class="tag">${icon('star')} ${total} / ${CAMPAIGN.length * 3}</span></div>
      ${warn}
      <div class="rows">${CAMPAIGN.map((mission, index) => {
        const open = isMissionUnlocked(state.campaign, mission.id);
        const best = state.campaign[mission.id] ?? 0;
        return `<div class="rowcard${open ? '' : ' dim'}">
          <span class="num">${index + 1}</span>
          <div>
            <div class="title">${esc(mission.name)}</div>
            <div class="desc">${esc(mission.blurb)}</div>
            <div class="meta"><span class="tag">${AGES[mission.age].name}</span>${price(missionLoot(mission, best > 0))}${best < 3 ? crownPrice(mission.crowns) : ''}</div>
          </div>
          <div class="side">${stars(best)}${open
            ? button('mission', best > 0 ? 'Attack again' : 'Attack', { kind: 'danger', disabled: !!blocker, title: blocker ?? '', data: { id: mission.id } })
            : `<span class="tag">${icon('lock')}Locked</span>`}</div>
        </div>`;
      }).join('')}</div>`;
  } else {
    const cost = searchCost(state.age);
    const short = state.resources.gold < cost;
    body = `<span class="lead">Scout for a rival of about your strength, look their base over, then attack or move on to the next one.</span>
      ${warn}
      <div class="box">
        <div class="split"><b>What is at stake</b><span>${icon('medal')} ${num(state.medals)} medals</span></div>
        <div class="split"><span>${stars(1)} +${MEDALS_BY_STARS[1]} medals</span><span>${stars(2)} +${MEDALS_BY_STARS[2]}</span><span>${stars(3)} +${MEDALS_BY_STARS[3]}</span><span class="bad">No stars: ${MEDALS_BY_STARS[0]}</span></div>
        <span class="muted">You keep everything you loot. Troops that fall are gone; survivors come home.</span>
      </div>
      ${button('findMatch', `${icon('attack')} Find a rival <span class="sub">${price({ gold: cost }, state.resources)}</span>`,
        { kind: 'danger', className: 'wide', disabled: !!blocker || short, title: blocker ?? 'Not enough gold to scout' })}`;
  }
  return {
    title: 'Attack',
    tabs: [['campaign', 'Campaign'], ['raid', 'Raid rivals']],
    body,
  };
});

// ------------------------------------------------------------
// Battle log, ranks, goals
// ------------------------------------------------------------

registerModal('log', (state) => {
  const now = app.now();
  const rows = state.battleLog.map((entry) => {
    const attack = entry.role === 'attack';
    const won = attack ? entry.stars > 0 : entry.stars === 0;
    const loot = (['food', 'gold', 'oil'] as const)
      .filter((key) => entry.loot[key] > 0)
      .map((key) => `<span class="price ${attack ? 'good' : 'bad'}">${icon(key)}${attack ? '+' : '−'}${num(entry.loot[key])}</span>`).join('');
    return `<div class="rowcard">
      <span class="num">${icon(attack ? 'attack' : 'shield')}</span>
      <div>
        <div class="title">${attack ? 'You attacked' : 'Attacked by'} ${esc(entry.opponent)} <span class="tag ${won ? 'good' : 'bad'}">${won ? 'Victory' : 'Defeat'}</span></div>
        <div class="meta">${stars(entry.stars)}<span>${entry.destruction}% destroyed</span>${loot}
          ${entry.medals ? `<span class="${entry.medals > 0 ? 'good' : 'bad'}">${icon('medal')} ${entry.medals > 0 ? '+' : ''}${entry.medals}</span>` : ''}
          <span class="muted">${ago(entry.at, now)}</span></div>
      </div>
      <div class="side">${entry.replay ? button('replay', `${icon('replay')} Replay`, { className: 'small', data: { id: entry.id } }) : ''}</div>
    </div>`;
  }).join('');
  return {
    title: 'Battles',
    body: rows ? `<div class="rows">${rows}</div>` : `<span class="lead">No battles yet. Train an army and try the first campaign mission.</span>`,
  };
});

let ranks: LeaderboardEntry[] | null = null;
function loadRanks(): void {
  ranks = null;
  app.backend.leaderboard().then(
    (entries) => {
      ranks = entries;
      if (current?.name === 'ranks') renderModal();
    },
    () => {
      ranks = [];
      if (current?.name === 'ranks') renderModal();
    }
  );
}

registerModal('ranks', (state, tab) => {
  const tabs = allianceTabs();
  const shown = tabs.some(([id]) => id === tab) ? tab : tabs[0][0];
  if (shown !== 'players') {
    const view = allianceView(state, shown);
    return { title: alliancePanelTitle(), narrow: true, tabs, body: view.body, footer: view.footer, stickBottom: view.stickBottom };
  }
  const body = ranks === null
    ? `<span class="lead">Loading…</span>`
    : ranks.length === 0
      ? `<span class="lead">Nobody is ranked yet.</span>`
      : `<div class="rows">${ranks.map((entry, index) => {
          const palette = entry.nation ? NATIONS[entry.nation].colorPalette : { primary: '#56657a', secondary: '#2c3644' };
          return `<div class="rowcard${entry.you ? ' you' : ''}">
            <span class="num">${index + 1}</span>
            <div><div class="title">${esc(entry.name || 'Unnamed')}${entry.you ? ' <span class="tag">You</span>' : ''}</div>
              <div class="meta"><span class="tag" style="background:${palette.primary}">${entry.nation ? NATIONS[entry.nation].name : 'No nation'}</span><span class="muted">${AGES[entry.age].name}</span></div></div>
            <div class="side"><b>${icon('medal')} ${num(entry.medals)}</b></div>
          </div>`;
        }).join('')}</div>`;
  return {
    title: alliancePanelTitle(),
    narrow: true,
    tabs,
    body: `${app.backend.online ? '' : '<span class="lead">You are playing offline, so these are computer rivals.</span>'}${body}`,
  };
});

registerModal('goals', (state) => {
  const quests = getQuests(state);
  const finished = quests.filter((q) => q.claimed).length;
  const order = [...quests.filter((q) => q.done && !q.claimed), ...quests.filter((q) => !q.done), ...quests.filter((q) => q.claimed)];
  const rows = order.map((status) => {
    const reward = `${crownPrice(status.quest.crowns)}${status.quest.reward ? price(status.quest.reward) : ''}`;
    return `<div class="rowcard${status.claimed ? ' dim' : ''}">
      <span class="num">${icon(status.claimed ? 'check' : 'goals')}</span>
      <div>
        <div class="title">${esc(status.quest.title)}</div>
        <div class="desc">${esc(status.quest.hint)}</div>
        ${status.claimed ? '' : `<div class="meta" style="display:block">${meter(status.progress, status.goal, 'green')}</div>`}
      </div>
      <div class="side">${status.claimed
        ? '<span class="tag good">Done</span>'
        : status.done
          ? button('claim', `Claim ${reward}`, { kind: 'primary', data: { id: status.quest.id } })
          : `<span class="muted">${num(Math.min(status.progress, status.goal))}/${num(status.goal)}</span><span>${reward}</span>`}</div>
    </div>`;
  }).join('');
  return {
    title: 'Goals',
    side: `<span class="tag">${finished} / ${QUEST_COUNT}</span>`,
    body: `<div class="rows">${rows}</div>`,
  };
});

// ------------------------------------------------------------
// Research, forge, temple, market
// ------------------------------------------------------------

registerModal('research', (state) => {
  if (bestLevel(state, 'library') === 0) {
    return { title: 'Research', narrow: true, body: `<span class="lead">Build a Library to start researching.</span>` };
  }
  const cap = maxTechLevel(state);
  const job = state.research;
  const status = job
    ? `<div class="box">
        <div class="split"><b>Researching ${esc(TECHS[job.id].name)}</b><span>${countdown(job.endsAt)}</span></div>
        ${progress(job.startedAt, job.endsAt, 'blue tall')}
        <div class="split"><span class="muted">One research at a time.</span>
          <button class="btn btn-crown small" data-act="rush" data-target="research" data-id="">Finish now ${icon('crown')}<span data-rush="${job.endsAt}"></span></button></div>
      </div>`
    : '';
  const rows = ALL_TECHS.map((id) => {
    const tech = TECHS[id];
    const level = techLevel(state, id);
    const cost = researchCost(level + 1);
    let side: string;
    if (level >= MAX_TECH_LEVEL) side = '<span class="tag good">Complete</span>';
    else if (level >= cap) side = `<span class="tag">${icon('lock')}${level >= 3 ? 'Needs a University' : 'Upgrade the Library'}</span>`;
    else {
      const reason = job ? 'Another research is in progress' : !canAfford(state.resources, cost) ? 'Not enough resources' : '';
      side = button('research', `Research <span class="sub">${price(cost, state.resources)}</span>`, { kind: 'primary', disabled: !!reason, title: reason, data: { id } })
        + `<span class="muted">${icon('clock')} ${dur(researchTime(level + 1))}</span>`;
    }
    return `<div class="rowcard">
      <span class="num">${level}</span>
      <div><div class="title">${esc(tech.name)}</div><div class="desc">${esc(tech.description.charAt(0).toUpperCase() + tech.description.slice(1))}</div>
        <div class="meta"><span class="tag">Now +${level * tech.perLevel}%</span>${level < MAX_TECH_LEVEL ? `<span class="tag good">Next +${(level + 1) * tech.perLevel}%</span>` : ''}</div></div>
      <div class="side">${side}</div>
    </div>`;
  }).join('');
  return { title: 'Research', body: `${status}<div class="rows">${rows}</div>` };
});

registerModal('forge', (state) => {
  if (bestLevel(state, 'blacksmith') === 0) {
    return { title: 'Blacksmith', narrow: true, body: `<span class="lead">Build a Blacksmith to improve your troops.</span>` };
  }
  const cap = maxUnitLevel(state);
  const job = state.unitUpgrade;
  const status = job
    ? `<div class="box">
        <div class="split"><b>Improving ${esc(UNITS[job.id].name)}</b><span>${countdown(job.endsAt)}</span></div>
        ${progress(job.startedAt, job.endsAt, 'blue tall')}
        <div class="split"><span class="muted">The forge works on one troop type at a time.</span>
          <button class="btn btn-crown small" data-act="rush" data-target="unitUpgrade" data-id="">Finish now ${icon('crown')}<span data-rush="${job.endsAt}"></span></button></div>
      </div>`
    : '';
  const rows = ALL_UNIT_TYPES.map((unit) => {
    const def = UNITS[unit];
    const level = state.unitLevels[unit];
    const cost = unitUpgradeCost(unit, level + 1);
    let side: string;
    if (level >= MAX_UNIT_LEVEL) side = '<span class="tag good">Max level</span>';
    else if (level >= cap) side = `<span class="tag">${icon('lock')}Upgrade the Blacksmith</span>`;
    else {
      const reason = job ? 'The forge is busy' : !canAfford(state.resources, cost) ? 'Not enough resources' : '';
      side = button('upgradeUnit', `Improve <span class="sub">${price(cost, state.resources)}</span>`, { kind: 'primary', disabled: !!reason, title: reason, data: { unit } })
        + `<span class="muted">${icon('clock')} ${dur(unitUpgradeTime(level + 1))}</span>`;
    }
    const next = level < MAX_UNIT_LEVEL
      ? `<span class="tag good">Next: HP ${num(unitHp(unit, level + 1))} · Damage ${num(unitDamage(unit, level + 1))}</span>` : '';
    return `<div class="rowcard">
      ${unitPicture(unit)}
      <div><div class="title">${esc(def.name)} <span class="tag">Level ${level}</span></div>
        <div class="meta"><span class="tag">HP ${num(unitHp(unit, level))} · Damage ${num(unitDamage(unit, level))}</span>${next}</div></div>
      <div class="side">${side}</div>
    </div>`;
  }).join('');
  return { title: 'Blacksmith', body: `${status}<div class="rows">${rows}</div>` };
});

registerModal('temple', (state) => {
  if (bestLevel(state, 'temple') === 0) {
    return { title: 'Temple', narrow: true, body: `<span class="lead">Build a Temple to call on blessings.</span>` };
  }
  const now = app.now();
  const active = activeBlessing(state, now);
  const cost = blessingCost(state.age);
  const rows = (Object.keys(BLESSINGS) as Array<keyof typeof BLESSINGS>).map((id) => {
    const blessing = BLESSINGS[id];
    const on = active?.id === id;
    return `<div class="rowcard${on ? ' you' : ''}">
      <span class="num">${icon('bless')}</span>
      <div><div class="title">${esc(blessing.name)} <span class="tag good">+${BLESSING_VALUES[id]}%</span></div><div class="desc">${esc(blessing.description)}</div></div>
      <div class="side">${on && active
        ? `<span class="tag good">Active ${countdown(active.endsAt)}</span>`
        : button('bless', `Invoke <span class="sub">${price({ gold: cost }, state.resources)}</span>`, { kind: 'primary', disabled: state.resources.gold < cost, title: 'Not enough gold', data: { id } })}</div>
    </div>`;
  }).join('');
  return {
    title: 'Temple',
    body: `<span class="lead">A blessing lasts ${dur(BLESSING_DURATION)}. Invoking a new one replaces the one in effect.</span><div class="rows">${rows}</div>`,
  };
});

registerModal('market', (state) => {
  const rate = marketRate(state);
  if (rate <= 0) {
    return { title: 'Market', narrow: true, body: `<span class="lead">Build a Market to trade resources.</span>` };
  }
  const caps = storageCaps(state);
  const trades: Array<[ResourceType, ResourceType, number]> = [['food', 'gold', rate], ['gold', 'food', rate]];
  if (ageIndex(state.age) >= ageIndex('industrial')) trades.push(['gold', 'oil', rate * MARKET_OIL_RATE]);

  const rows = trades.map(([from, to, each]) => {
    const have = Math.floor(state.resources[from]);
    const room = Math.max(0, caps[to] - state.resources[to]);
    const most = Math.min(have, Math.floor(room / each));
    const options = [0.1, 0.25, 0.5, 1].map((share) => {
      const amount = Math.floor(most * share);
      const get = Math.floor(amount * each);
      return button('trade', `${icon(from)}${num(amount)} → ${icon(to)}${num(get)}`, {
        className: 'small', disabled: get <= 0, title: have <= 0 ? 'Nothing to trade' : 'No storage room for more', data: { from, to, amount },
      });
    }).join('');
    return `<div class="box">
      <div class="split"><b>${icon(from)} ${from[0].toUpperCase() + from.slice(1)} for ${icon(to)} ${to}</b><span class="muted">100 → ${Math.floor(100 * each)}</span></div>
      <div class="queue">${options}</div>
    </div>`;
  }).join('');
  return {
    title: 'Market',
    body: `<span class="lead">Swap what you have too much of. A higher-level Market gives a better rate.</span>${rows}`,
  };
});

// ------------------------------------------------------------
// Settings and first-run setup
// ------------------------------------------------------------

registerModal('settings', (state) => {
  const nation = state.nation ? NATIONS[state.nation] : null;
  const stats = state.stats;
  return {
    title: state.name || 'Your settlement',
    narrow: true,
    body: `
      <div class="box">
        <div class="split"><b>${nation ? esc(nation.name) : 'No nation yet'}</b><span class="tag">${AGES[state.age].name}</span></div>
        ${nation ? `<span class="muted">${nation.bonuses.map((bonus) => esc(bonus.description)).join(' · ')}</span>` : ''}
        <div class="split"><span>${icon('medal')} ${num(state.medals)} medals</span><span>${icon('star')} ${num(stats.starsEarned)} stars</span></div>
        <div class="split"><span>Battles won: ${num(stats.battlesWon)}</span><span>Defenses won: ${num(stats.defensesWon)}</span></div>
        <div class="split"><span>Troops trained: ${num(stats.unitsTrained)}</span><span>Loot taken: ${num(stats.lootTaken)}</span></div>
      </div>
      <div class="box">
        <div class="split"><b>Sound</b>${button('sound', sounds.muted ? `${icon('mute')} Off` : `${icon('sound')} On`, { className: 'small' })}</div>
        <div class="split"><b>Mode</b><span class="tag">${app.backend.online ? 'Online' : 'Offline (saved in this browser)'}</span></div>
      </div>
      ${app.backend.online ? `<div class="box">
        <b>Play on another device</b>
        <span class="muted">Your settlement is tied to a code kept in this browser. Enter it on another device to continue there. Keep it secret: whoever has it plays your game.</span>
        ${codeShown
          ? `<div class="chat-bar"><input id="device-code" readonly value="${esc(getGuestId())}" aria-label="Your code">${button('codeCopy', 'Copy', { className: 'small' })}</div>`
          : button('codeShow', 'Show my code', { className: 'small' })}
        <div class="chat-bar"><input id="device-code-in" autocomplete="off" spellcheck="false" placeholder="Code from another device" aria-label="Code from another device">${button('codeUse', 'Use it', { className: 'small' })}</div>
      </div>` : ''}
      ${import.meta.env.DEV ? `<div class="box"><div class="split"><b>Developer</b>${button('devGrant', 'Fill storage, +200 crowns', { className: 'small' })}</div></div>` : ''}
      ${app.backend.reset ? `<div class="box"><div class="split"><span><b>Start over</b><br><span class="muted">Deletes this settlement for good.</span></span>${button('reset', resetArmed ? 'Really delete?' : 'Reset', { kind: 'danger', className: 'small' })}</div></div>` : ''}`,
  };
});

let resetArmed = false;
let codeShown = false;
let setupNation: Nation = 'romans';
let setupName = '';

registerModal('setup', () => {
  const cards = (Object.keys(NATIONS) as Nation[]).map((id) => {
    const nation = NATIONS[id];
    return `<button class="nation${id === setupNation ? ' on' : ''}" data-act="nation" data-id="${id}">
      <span class="emblem" style="background:linear-gradient(160deg, ${nation.colorPalette.primary}, ${nation.colorPalette.secondary})">${nation.name[0]}</span>
      <b>${esc(nation.name)}</b>
      <span>${nation.bonuses.map((bonus) => esc(bonus.description)).join('<br>')}</span>
    </button>`;
  }).join('');
  return {
    title: 'Found your civilization',
    closable: false,
    body: `
      <span class="lead">Start with a Town Center in the Stone Age. Grow food and gold, raise an army, and lead your people through ten ages.</span>
      <div class="field"><label for="setup-name">Name of your settlement</label>
        <input id="setup-name" maxlength="18" autocomplete="off" spellcheck="false" placeholder="e.g. Riverbend" value="${esc(setupName)}"></div>
      <div class="field"><label>Choose a nation</label><div class="nations">${cards}</div></div>`,
    footer: button('begin', 'Begin', { kind: 'primary' }),
  };
});

// ------------------------------------------------------------
// Handlers
// ------------------------------------------------------------

export function initPanels(): void {
  const root = $('modal-root');
  root.addEventListener('click', (event) => {
    const target = event.target as HTMLElement;
    if (target.dataset.scrim) closeModal();
  });
  root.addEventListener('input', (event) => {
    const target = event.target as HTMLInputElement;
    if (target.id === 'setup-name') setupName = target.value;
  });
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && current && renderers[current.name](app.state, current.tab).closable !== false) closeModal();
  });

  initAlliance(() => {
    if (current?.name === 'ranks') renderModal();
  });
  app.on('alliance', () => {
    if (current?.name !== 'ranks') return;
    // Joining or leaving changes which tabs exist.
    const tabs = allianceTabs();
    if (!tabs.some(([id]) => id === current?.tab)) current.tab = tabs[0][0];
    renderModal();
  });

  handlers.close = () => closeModal();
  handlers.tab = (data) => {
    if (!current) return;
    current.tab = data.tab ?? '';
    renderModal(true);
  };
  handlers.build = (data, element) => {
    if (element.dataset.why) {
      app.toast(element.dataset.why, 'error');
      sounds.play('error');
      return;
    }
    closeModal();
    app.emit('place', data.type as never);
  };
  handlers.train = (data) => void app.act({ type: 'train', buildingId: data.id ?? '', unit: data.unit as UnitType, count: Number(data.count) || 1 });
  handlers.cancelTraining = (data) => void app.act({ type: 'cancelTraining', jobId: data.id ?? '' });
  handlers.research = (data) => void app.act({ type: 'research', tech: data.id as never });
  handlers.upgradeUnit = (data) => void app.act({ type: 'upgradeUnit', unit: data.unit as UnitType });
  handlers.bless = (data) => void app.act({ type: 'bless', blessing: data.id as never }).then((ok) => ok && sounds.play('done'));
  handlers.trade = (data) => void app.act({ type: 'trade', from: data.from as ResourceType, to: data.to as ResourceType, amount: Number(data.amount) })
    .then((ok) => ok && sounds.play('collect'));
  handlers.devGrant = () => void app.act({ type: 'devGrant' });
  handlers.codeShow = () => {
    codeShown = true;
    renderModal();
  };
  handlers.codeCopy = () => {
    void navigator.clipboard?.writeText(getGuestId()).then(
      () => app.toast('Code copied', 'good'),
      () => app.toast('Select the code and copy it by hand', 'info')
    );
  };
  handlers.codeUse = () => {
    const field = document.getElementById('device-code-in') as HTMLInputElement | null;
    if (!field || !useGuestId(field.value)) {
      app.toast('That does not look like a code', 'error');
      sounds.play('error');
      return;
    }
    location.reload();
  };
  handlers.sound = () => {
    sounds.setMuted(!sounds.muted);
    renderModal();
  };
  handlers.reset = () => {
    if (!resetArmed) {
      resetArmed = true;
      renderModal();
      window.setTimeout(() => {
        resetArmed = false;
        if (current?.name === 'settings') renderModal();
      }, 3500);
      return;
    }
    resetArmed = false;
    app.backend.reset?.();
    window.location.reload();
  };
  handlers.nation = (data, element) => {
    setupNation = data.id as Nation;
    element.parentElement?.querySelectorAll('.nation').forEach((card) => card.classList.toggle('on', card === element));
  };
  handlers.begin = () => {
    const name = setupName.trim() || 'Settlement';
    void app.act({ type: 'setup', name, nation: setupNation }).then((ok) => {
      if (ok) {
        closeModal();
        sounds.play('done');
      }
    });
  };

  const startBattle = (request: Promise<import('@shared/types').BattleSetup>): void => {
    request.then(
      (setup) => {
        closeModal();
        app.emit('battle', { setup });
      },
      (error: Error) => {
        app.toast(error.message || 'Could not start the battle', 'error');
        sounds.play('error');
      }
    );
  };
  handlers.mission = (data) => startBattle(app.backend.startMission(data.id ?? ''));
  handlers.findMatch = () => startBattle(app.backend.findMatch(false));
  handlers.nextRival = () => startBattle(app.backend.findMatch(true));
  handlers.replay = (data) => {
    const entry = app.state.battleLog.find((item) => item.id === data.id);
    if (!entry?.replay) return;
    closeModal();
    app.emit('battle', { setup: entry.replay.setup, replay: entry.replay });
  };

  app.on('state', () => renderModal());
  app.on('second', () => {
    if (!current) return;
    // Battle log ages and trade amounts drift slowly; timers are handled by the ticker.
    if (current.name === 'army' || current.name === 'temple') renderModal();
  });
}
