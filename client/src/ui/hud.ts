/**
 * The always-visible interface at home: resources, goals, the dock, the panel
 * for the selected building, placement controls, toasts.
 */

import type { BuildingData, BuildingType, GameEvent, PlayerState } from '@shared/types';
import { AGES, BUILDINGS, MAX_BUILDING_LEVEL, NATIONS, TECHS, UNITS } from '@shared/constants';
import {
  activeBlessing, armyCapacity, armySpaceUsed, buildTime, buildingCost, buildingMaxHp, buildingRefund,
  canAfford, defenseDamage, freeWorkers, isComplete, maxBuildingLevel, nextAge, producerCapacity,
  producerStored, productionRate, rushCost, storageCaps, totalWorkers,
} from '@shared/game/formulas';
import { getActiveQuests, getQuests } from '@shared/game/quests';
import { app } from '../app';
import { sounds } from '../audio';
import { icon } from './icons';
import {
  $, button, countdown, crownPrice, dur, esc, handlers, meter, num, price, progress, refreshTimers, setHtml,
} from './dom';
import { closeModal, modalOpen, openModal } from './panels';

let selectedId: string | null = null;
let confirmDemolish: string | null = null;
let placing: { type: BuildingType; moving: boolean; valid: boolean } | null = null;
let inBattle = false;
const lastResources = { food: -1, gold: -1, oil: -1, crowns: -1 };

// ------------------------------------------------------------
// Top bar
// ------------------------------------------------------------

export function emblem(state: { nation: PlayerState['nation']; name: string }): string {
  const palette = state.nation ? NATIONS[state.nation].colorPalette : { primary: '#56657a', secondary: '#2c3644' };
  const letter = (state.nation ? NATIONS[state.nation].name : state.name || '?').charAt(0).toUpperCase();
  return `<span class="emblem" style="background:linear-gradient(160deg, ${palette.primary}, ${palette.secondary})">${esc(letter)}</span>`;
}

function renderTop(state: PlayerState): void {
  const now = app.now();
  const caps = storageCaps(state);
  const shield = state.shieldUntil > now
    ? `<span class="tag" title="Rivals cannot attack you">${icon('shield')}${countdown(state.shieldUntil)}</span>` : '';
  const blessing = activeBlessing(state, now);

  const pill = (key: 'food' | 'gold' | 'oil'): string => {
    const value = Math.floor(state.resources[key]);
    const full = value >= caps[key];
    return `<div class="pill${full ? ' full' : ''}" data-res="${key}" title="${key}: ${num(value)} of ${num(caps[key])}">
      ${icon(key)}<span><b>${num(value)}</b> <small>/ ${num(caps[key])}</small></span>${meter(value, caps[key], full ? 'red' : '')}
    </div>`;
  };
  const showOil = caps.oil > 0 || state.resources.oil > 0;

  setHtml($('top'), `
    <button class="player solid" data-act="open" data-modal="settings">
      ${emblem(state)}
      <span>
        <span class="name">${esc(state.name || 'New settlement')}</span>
        <span class="sub"><span class="age">${AGES[state.age].name}</span><span>${icon('medal')} ${num(state.medals)}</span>${shield}</span>
      </span>
    </button>
    <div class="resources solid">
      ${pill('food')}${pill('gold')}${showOil ? pill('oil') : ''}
      <div class="pill narrow" data-res="crowns" title="Crowns speed things up">${icon('crown')}<b>${num(state.crowns)}</b></div>
      <div class="pill narrow" title="Free workers / all workers">${icon('worker')}<b>${freeWorkers(state)}/${totalWorkers(state)}</b></div>
      ${blessing ? `<div class="pill narrow" title="Blessing active">${icon('bless')}<b>${countdown(blessing.endsAt)}</b></div>` : ''}
    </div>`);

  // A little bounce when an amount goes up.
  const values = { food: state.resources.food, gold: state.resources.gold, oil: state.resources.oil, crowns: state.crowns };
  for (const key of Object.keys(values) as Array<keyof typeof values>) {
    if (lastResources[key] >= 0 && values[key] > lastResources[key]) {
      const element = document.querySelector<HTMLElement>(`[data-res="${key}"]`);
      if (element) {
        element.classList.remove('pulse');
        void element.offsetWidth;
        element.classList.add('pulse');
      }
    }
    lastResources[key] = values[key];
  }
}

// ------------------------------------------------------------
// Goals and dock
// ------------------------------------------------------------

function renderGoals(state: PlayerState): void {
  if (!state.nation) {
    setHtml($('goals'), '');
    return;
  }
  const html = getActiveQuests(state, 3).slice(0, 3).map((status) => {
    const reward = `${crownPrice(status.quest.crowns)}${status.quest.reward ? price(status.quest.reward) : ''}`;
    return `<div class="goal solid${status.done ? ' done' : ''}">
      <div class="row"><span class="title">${esc(status.quest.title)}</span>
        ${status.done ? '' : `<span class="count">${num(Math.min(status.progress, status.goal))}/${num(status.goal)}</span>`}</div>
      ${status.done
        ? button('claim', `Claim ${reward}`, { kind: 'primary', className: 'small', data: { id: status.quest.id } })
        : `<span class="hint">${esc(status.quest.hint)}</span>${meter(status.progress, status.goal, 'green')}`}
    </div>`;
  }).join('');
  setHtml($('goals'), html);
}

function renderDock(state: PlayerState): void {
  const claimable = getQuests(state).filter((q) => q.done && !q.claimed).length;
  const used = armySpaceUsed(state);
  const capacity = armyCapacity(state);
  const unread = modalOpen() === 'ranks' ? 0 : app.allianceUnread();
  const dock = (act: string, modal: string, name: string, label: string, extra = '', className = ''): string =>
    `<button class="dock-btn solid ${className}" data-act="${act}" data-modal="${modal}">${icon(name as never)}<span>${label}</span>${extra}</button>`;
  setHtml($('dock'), `
    ${dock('open', 'build', 'build', 'Build', '', 'build')}
    ${dock('open', 'army', 'army', 'Army', capacity > 0 ? `<span class="badge neutral">${used}/${capacity}</span>` : '')}
    ${dock('open', 'attack', 'attack', 'Attack', '', 'attack')}
    ${dock('open', 'goals', 'goals', 'Goals', claimable > 0 ? `<span class="badge">${claimable}</span>` : '')}
    ${dock('open', 'log', 'log', 'Battles')}
    ${dock('open', 'ranks', 'flag', 'Alliance', unread > 0 ? `<span class="badge">${unread}</span>` : '')}`);
}

// ------------------------------------------------------------
// Selected building
// ------------------------------------------------------------

function facts(state: PlayerState, b: BuildingData): string {
  const def = BUILDINGS[b.type];
  const now = app.now();
  const tags: string[] = [];
  tags.push(`<span class="tag">HP ${num(buildingMaxHp(b.type, b.level, state.age))}</span>`);
  if (def.produces) {
    tags.push(`<span class="tag">${icon(def.produces)} ${num(Math.round(productionRate(state, b, now)))}/h</span>`);
    tags.push(`<span class="tag">Holds <span data-stored="${b.id}">${num(producerStored(state, b, now))}</span> / ${num(producerCapacity(b))}</span>`);
  }
  if (def.defense) {
    tags.push(`<span class="tag">Damage ${num(defenseDamage(b.type, b.level))}</span>`);
    tags.push(`<span class="tag">Range ${def.defense.range}</span>`);
  }
  if (def.armyCapacity) {
    tags.push(`<span class="tag">${icon('army')} +${def.armyCapacity[0] + def.armyCapacity[1] * (b.level - 1)} army space</span>`);
  }
  if (b.type === 'house') tags.push(`<span class="tag">${icon('worker')} +1 worker</span>`);
  return tags.join('');
}

function rushButton(target: string, id: string, endsAt: number): string {
  const crowns = rushCost(endsAt - app.now());
  return `<button class="btn btn-crown small" data-act="rush" data-target="${target}" data-id="${esc(id)}">
    Finish now ${icon('crown')}<span data-rush="${endsAt}">${crowns}</span></button>`;
}

function upgradeBlock(state: PlayerState, b: BuildingData): string {
  const def = BUILDINGS[b.type];
  if (def.fixedLevel) return '';
  if (b.level >= MAX_BUILDING_LEVEL) return `<span class="note">Fully upgraded.</span>`;
  if (b.level >= maxBuildingLevel(b.type, state.age)) {
    return `<span class="note">${icon('lock')} Reach the next age to upgrade this further.</span>`;
  }
  const cost = buildingCost(b.type, b.level + 1);
  const seconds = buildTime(state, b.type, b.level + 1);
  const reason = state.resources.gold < cost ? 'Not enough gold'
    : !def.instant && freeWorkers(state) <= 0 ? 'All workers are busy' : '';
  return button('upgrade', `<span>${icon('up')} Upgrade to level ${b.level + 1}</span><span class="sub">${price({ gold: cost }, state.resources)}${def.instant ? '' : `<span>${icon('clock')} ${dur(seconds)}</span>`}</span>`,
    { kind: 'primary', disabled: !!reason, title: reason, data: { id: b.id } });
}

function ageBlock(state: PlayerState): string {
  if (state.ageAdvance) {
    return `<div class="status">
      <div class="row"><span>Advancing to the ${AGES[nextAge(state.age) ?? state.age].name}</span><span>${countdown(state.ageAdvance.endsAt)}</span></div>
      ${progress(state.ageAdvance.startedAt, state.ageAdvance.endsAt, 'blue tall')}
      <div class="row"><span class="note">A worker is busy with this.</span>${rushButton('age', '', state.ageAdvance.endsAt)}</div>
    </div>`;
  }
  const next = nextAge(state.age);
  if (!next) return `<span class="note">You have reached the final age.</span>`;
  const age = AGES[next];
  const reason = !canAfford(state.resources, age.advanceCost) ? 'Not enough resources'
    : freeWorkers(state) <= 0 ? 'All workers are busy' : '';
  const unlocks = age.unlocksBuildings.map((type) => BUILDINGS[type].name).join(', ');
  return `<span class="note">The ${age.name} raises every level cap${unlocks ? ` and unlocks: ${esc(unlocks)}` : ''}.</span>
    ${button('advance', `<span>${icon('up')} Advance to the ${age.name}</span><span class="sub">${price(age.advanceCost, state.resources)}<span>${icon('clock')} ${dur(age.advanceTime)}</span></span>`,
      { kind: 'gold', disabled: !!reason, title: reason })}`;
}

function renderSelection(state: PlayerState): void {
  const root = $('selection');
  const b = selectedId ? state.buildings.find((x) => x.id === selectedId) : undefined;
  if (!b || placing || inBattle) {
    setHtml(root, '');
    return;
  }
  const def = BUILDINGS[b.type];
  const now = app.now();
  let status = '';
  const actions: string[] = [];

  if (b.constructionEndsAt && b.constructionStartedAt) {
    status = `<div class="status">
      <div class="row"><span>Under construction</span><span>${countdown(b.constructionEndsAt)}</span></div>
      ${progress(b.constructionStartedAt, b.constructionEndsAt, 'tall')}
      <div class="row">${button('cancel', 'Cancel', { className: 'small', data: { id: b.id } })}${rushButton('building', b.id, b.constructionEndsAt)}</div>
    </div>`;
  } else if (b.upgradeEndsAt && b.upgradeStartedAt) {
    status = `<div class="status">
      <div class="row"><span>Upgrading to level ${b.level + 1}</span><span>${countdown(b.upgradeEndsAt)}</span></div>
      ${progress(b.upgradeStartedAt, b.upgradeEndsAt, 'blue tall')}
      <div class="row">${button('cancel', 'Cancel', { className: 'small', data: { id: b.id } })}${rushButton('building', b.id, b.upgradeEndsAt)}</div>
    </div>`;
  }

  if (isComplete(b)) {
    if (b.type === 'townCenter') actions.push(ageBlock(state));
    if (!b.upgradeEndsAt) actions.push(upgradeBlock(state, b));
    if (def.produces) {
      actions.push(button('collect', `${icon(def.produces)} Collect`, { kind: 'gold', data: { id: b.id }, disabled: producerStored(state, b, now) < 1, title: 'Nothing to collect yet' }));
      actions.push(button('collectAll', 'Collect all'));
    }
    if (def.trains) actions.push(button('open', `${icon('army')} Train troops`, { kind: 'gold', data: { modal: 'army' } }));
    if (b.type === 'library' || b.type === 'university') actions.push(button('open', `${icon('research')} Research`, { kind: 'gold', data: { modal: 'research' } }));
    if (b.type === 'blacksmith') actions.push(button('open', `${icon('up')} Improve troops`, { kind: 'gold', data: { modal: 'forge' } }));
    if (b.type === 'temple') actions.push(button('open', `${icon('bless')} Blessings`, { kind: 'gold', data: { modal: 'temple' } }));
    if (b.type === 'market') actions.push(button('open', `${icon('trade')} Trade`, { kind: 'gold', data: { modal: 'market' } }));
  }
  actions.push(button('move', `${icon('move')} Move`, { data: { id: b.id } }));
  if (b.type !== 'townCenter' && !b.constructionEndsAt) {
    const refund = buildingRefund(b.type, b.level);
    actions.push(confirmDemolish === b.id
      ? button('demolish', `Really demolish? ${price({ gold: refund })} back`, { kind: 'danger', data: { id: b.id, sure: 1 } })
      : button('demolish', `${icon('trash')} Demolish`, { data: { id: b.id } }));
  }

  setHtml(root, `<div class="sheet solid">
    <header>
      <span><h3>${esc(def.name)}</h3>${def.fixedLevel ? `<span class="level">${AGES[state.age].name}</span>` : `<span class="level">Level ${b.level}</span>`}</span>
      <button class="x" data-act="deselect" aria-label="Close">${icon('close')}</button>
    </header>
    <span class="note">${esc(def.description)}</span>
    <div class="facts">${facts(state, b)}</div>
    ${status}
    <div class="actions">${actions.filter(Boolean).join('')}</div>
  </div>`);
  refreshTimers(root, now);
}

function renderPlacebar(state: PlayerState): void {
  const root = $('placebar');
  if (!placing || inBattle) {
    setHtml(root, '');
    return;
  }
  const def = BUILDINGS[placing.type];
  const isWall = placing.type === 'wall' && !placing.moving;
  const title = placing.moving ? `Move the ${def.name}` : `Place a ${def.name}`;
  const hint = isWall
    ? `Drag across the map to draw walls. ${price({ gold: def.cost }, state.resources)} each`
    : 'Tap the map to choose a spot, then confirm.';
  setHtml(root, `<div class="sheet solid">
    <span><h3>${esc(title)}</h3><span class="note">${hint}</span></span>
    <span class="buttons">
      ${isWall
        ? button('placeCancel', 'Done', { kind: 'primary' })
        : `${button('placeCancel', icon('close'), { kind: 'danger', className: 'round' })}${button('placeConfirm', icon('check'), { kind: 'primary', className: 'round', disabled: !placing.valid, title: 'It does not fit there' })}`}
    </span>
  </div>`);
}

// ------------------------------------------------------------
// Toasts and banner
// ------------------------------------------------------------

function toast(text: string, kind: 'info' | 'error' | 'good'): void {
  const root = $('toasts');
  // The same message twice in a row just refreshes the first one.
  const last = root.lastElementChild as HTMLElement | null;
  if (last && last.dataset.text === text && !last.classList.contains('out')) return;
  const element = document.createElement('div');
  element.className = `toast ${kind === 'info' ? '' : kind}`;
  element.dataset.text = text;
  element.textContent = text;
  root.appendChild(element);
  while (root.children.length > 3) root.firstElementChild?.remove();
  window.setTimeout(() => element.classList.add('out'), 2200);
  window.setTimeout(() => element.remove(), 2600);
}

let reloadOnBannerClose = false;

function banner(kicker: string, title: string, items: string[], action = 'Continue'): void {
  const root = $('banner');
  root.classList.remove('hidden');
  root.classList.add('solid');
  root.innerHTML = `<div class="inner">
    <span class="kicker">${esc(kicker)}</span>
    <h1>${esc(title)}</h1>
    ${items.length ? `<div class="unlocks">${items.map((item) => `<span class="tag">${esc(item)}</span>`).join('')}</div>` : ''}
    ${button('bannerClose', action, { kind: 'gold' })}
  </div>`;
}

function onGameEvents(events: GameEvent[]): void {
  for (const event of events) {
    switch (event.type) {
      case 'ageAdvanced': {
        const age = AGES[app.state.age];
        sounds.play('victory');
        banner('A new age begins', age.name, age.unlocksBuildings.map((type) => `New: ${BUILDINGS[type].name}`));
        break;
      }
      case 'questClaimed':
        sounds.play('done');
        toast(`Goal complete: ${event.text ?? ''}`, 'good');
        break;
      case 'researched':
        sounds.play('done');
        toast(`Research finished: ${TECHS[event.text as keyof typeof TECHS]?.name ?? event.text}`, 'good');
        break;
      case 'unitUpgraded':
        sounds.play('done');
        toast(`${UNITS[event.text as keyof typeof UNITS]?.name ?? event.text} improved`, 'good');
        break;
      default:
        break;
    }
  }
}

// ------------------------------------------------------------
// Wiring
// ------------------------------------------------------------

function renderAll(): void {
  const state = app.state;
  for (const id of ['top', 'goals', 'dock']) $(id).classList.toggle('hidden', inBattle);
  if (!inBattle) {
    renderTop(state);
    renderGoals(state);
    renderDock(state);
  }
  renderSelection(state);
  renderPlacebar(state);
  refreshTimers($('top'), app.now());
}

function tick(): void {
  const now = app.now();
  const ui = $('ui');
  refreshTimers(ui, now);
  const state = app.state;
  ui.querySelectorAll<HTMLElement>('[data-stored]').forEach((element) => {
    const b = state.buildings.find((x) => x.id === element.dataset.stored);
    if (b) element.textContent = num(producerStored(state, b, now));
  });
}

export function initHud(): void {
  const ui = $('ui');

  ui.addEventListener('click', (event) => {
    const element = (event.target as HTMLElement).closest<HTMLElement>('[data-act]');
    if (!element) return;
    sounds.unlock();
    if (element.getAttribute('aria-disabled') === 'true') {
      if (element.title) toast(element.title, 'error');
      sounds.play('error');
      return;
    }
    const handler = handlers[element.dataset.act ?? ''];
    if (!handler) return;
    sounds.play('click');
    handler(element.dataset, element);
  });
  handlers.open = (data) => openModal(data.modal as never);
  handlers.deselect = () => app.emit('select', null);
  handlers.claim = (data) => void app.act({ type: 'claimQuest', questId: data.id ?? '' });
  handlers.upgrade = (data) => void app.act({ type: 'upgrade', buildingId: data.id ?? '' }).then((ok) => ok && sounds.play('place'));
  handlers.cancel = (data) => void app.act({ type: 'cancel', buildingId: data.id ?? '' });
  handlers.rush = (data) => void app.act({ type: 'rush', target: data.target as never, id: data.id || undefined });
  handlers.collect = (data) => void app.act({ type: 'collect', buildingId: data.id ?? '' });
  handlers.collectAll = () => void app.act({ type: 'collectAll' });
  handlers.advance = () => void app.act({ type: 'advanceAge' }).then((ok) => ok && sounds.play('upgrade'));
  handlers.move = (data) => app.emit('move', data.id ?? null);
  handlers.demolish = (data) => {
    if (!data.sure) {
      confirmDemolish = data.id ?? null;
      renderSelection(app.state);
      window.setTimeout(() => {
        confirmDemolish = null;
        renderSelection(app.state);
      }, 3500);
      return;
    }
    confirmDemolish = null;
    void app.act({ type: 'remove', buildingId: data.id ?? '' });
  };
  handlers.placeConfirm = () => app.emit('confirmPlace', null);
  handlers.placeCancel = () => app.emit('place', null);
  handlers.bannerClose = () => {
    if (reloadOnBannerClose) {
      window.location.reload();
      return;
    }
    const root = $('banner');
    root.classList.add('hidden');
    root.innerHTML = '';
  };

  app.on('state', renderAll);
  app.on('alliance', renderAll);
  app.on('second', tick);
  app.on('toast', ({ text, kind }) => toast(text, kind));
  app.on('gameEvents', onGameEvents);
  app.on('select', (id) => {
    selectedId = id;
    confirmDemolish = null;
    renderSelection(app.state);
  });
  app.on('placing', (value) => {
    placing = value;
    if (value) closeModal();
    renderSelection(app.state);
    renderPlacebar(app.state);
  });
  app.on('battleHud', (hud) => {
    const battle = hud !== null;
    if (battle === inBattle) return;
    inBattle = battle;
    renderAll();
  });
  app.on('home', () => {
    inBattle = false;
    renderAll();
  });
  app.on('disconnected', ({ replaced }) => {
    closeModal();
    if (replaced) {
      // No automatic reconnect: two devices would keep throwing each other out.
      banner('Opened somewhere else', 'Playing on another device', [], 'Play here');
      reloadOnBannerClose = true;
      return;
    }
    banner('Connection lost', 'Reconnecting…', []);
    window.setTimeout(() => window.location.reload(), 2500);
  });

  renderAll();
  if (!app.state.nation) openModal('setup');
}
