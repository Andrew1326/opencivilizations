/**
 * Battle interface: who is being attacked, the clock, stars and loot, the
 * troop bar, and the result screen.
 */

import type { UnitType } from '@shared/types';
import { AGES, ALL_UNIT_TYPES, NATIONS, UNITS } from '@shared/constants';
import { searchCost } from '@shared/game/formulas';
import { getMission } from '@shared/game/bases';
import { app, AppEvents, BattleHudState } from '../app';
import { sounds } from '../audio';
import { icon } from './icons';
import { $, button, crownPrice, dur, esc, handlers, num, setHtml, stars, unitPicture } from './dom';
import { closeModal, openModal, registerModal } from './panels';

let lastResult: AppEvents['battleResult'] | null = null;

function render(hud: BattleHudState | null): void {
  const root = $('battle');
  root.classList.toggle('hidden', hud === null);
  if (!hud) {
    setHtml($('battle-top'), '');
    setHtml($('battle-bottom'), '');
    return;
  }
  const defender = hud.setup.defender;
  const mission = hud.setup.missionId ? getMission(hud.setup.missionId) : undefined;
  const nation = defender.nation ? NATIONS[defender.nation].name : mission ? 'Campaign' : 'Rival';
  const available = defender.loot;
  // The attacker's loot bonus raises what the base can pay out.
  const bonus = 1 + hud.setup.attacker.lootBonus / 100;
  const lootRow = (['food', 'gold', 'oil'] as const)
    .filter((key) => available[key] > 0 || hud.loot[key] > 0)
    .map((key) => `<span>${icon(key)} ${num(hud.loot[key])}<span class="muted"> / ${num(Math.floor(available[key] * bonus))}</span></span>`).join('');

  setHtml($('battle-top'), `
    <div class="b-card solid">
      <span class="name">${hud.replay ? 'Replay · ' : ''}${esc(defender.name)}</span>
      <span class="sub"><span class="b-nation">${esc(nation)}</span><span>${AGES[defender.age].name}</span>${hud.setup.kind === 'raid' ? `<span>${icon('medal')} ${num(defender.medals)}</span>` : ''}</span>
    </div>
    <div class="b-card b-mid solid">
      <span class="time">${hud.started ? dur(hud.secondsLeft) : 'Scouting'}</span>
      ${stars(hud.stars)}
      <span class="sub">${hud.destruction}% destroyed</span>
    </div>
    <div class="b-card right solid">
      <span class="sub">Loot</span>
      <span class="b-loot">${lootRow || '<span class="muted">Nothing to take</span>'}</span>
    </div>`);

  let bar = '';
  let actions = '';
  let hint = '';
  if (hud.replay) {
    actions = [1, 2, 4].map((speed) => button('battleSpeed', `${speed}×`, { kind: hud.speed === speed ? 'gold' : 'plain', data: { speed } })).join('')
      + button('battleStop', `${icon('home')} Leave`, { kind: 'danger' });
  } else {
    const types = ALL_UNIT_TYPES.filter((unit) => hud.setup.attacker.army[unit] > 0);
    bar = `<div class="troop-bar solid">${types.map((unit) => {
      const left = hud.remaining[unit];
      return `<button class="troop-btn${hud.selected === unit ? ' on' : ''}${left <= 0 ? ' empty' : ''}" data-act="battleSelect" data-unit="${unit}">
        ${unitPicture(unit)}<span class="n">${left}</span>${UNITS[unit].name}</button>`;
    }).join('')}</div>`;
    if (!hud.started) {
      hint = `<div class="b-hint solid">Pick a troop, then tap outside the marked area. Hold to send many.</div>`;
      const cost = searchCost(app.state.age);
      actions = (hud.setup.kind === 'raid'
        ? button('nextRival', `Next rival <span class="sub">${icon('gold')}${num(cost)}</span>`, { disabled: app.state.resources.gold < cost, title: 'Not enough gold to scout' })
        : '') + button('battleStop', `${icon('home')} Go home`);
    } else if (!hud.ended) {
      actions = button('battleStop', 'End battle', { kind: 'danger' });
    }
  }
  setHtml($('battle-bottom'), `${bar || '<span></span>'}${hint}<div class="b-actions solid">${actions}</div>`);
}

registerModal('result', () => {
  const data = lastResult;
  if (!data) return { title: 'Battle', body: '', closable: false };
  const { result, outcome, replay, setup } = data;
  const won = result.stars > 0;
  const loot = (['food', 'gold', 'oil'] as const)
    .filter((key) => result.loot[key] > 0)
    .map((key) => `<span>${icon(key)} +${num(result.loot[key])}</span>`).join('');
  const lost = ALL_UNIT_TYPES.filter((unit) => result.losses[unit] > 0)
    .map((unit) => `<span class="troop">${unitPicture(unit as UnitType)}<span class="n">−${result.losses[unit]}</span></span>`).join('');
  const extras: string[] = [];
  if (outcome?.medals) extras.push(`<span class="${outcome.medals > 0 ? 'good' : 'bad'}">${icon('medal')} ${outcome.medals > 0 ? '+' : ''}${outcome.medals} medals</span>`);
  if (outcome?.crowns) extras.push(`<span class="good">+${crownPrice(outcome.crowns)}</span>`);
  if (outcome?.firstClear) extras.push(`<span class="tag good">First victory here</span>`);

  return {
    title: replay ? 'Replay finished' : won ? 'Victory!' : 'Defeat',
    narrow: true,
    closable: false,
    body: `<div class="rows result">
      <span class="lead">${esc(setup.defender.name)}</span>
      ${stars(result.stars, 'big')}
      <b>${result.destruction}% destroyed</b>
      ${loot ? `<div class="loot">${loot}</div>` : replay ? '' : '<span class="muted">No loot taken.</span>'}
      ${data.storageFull ? '<span class="muted">Your stores are full, the rest was left behind.</span>' : ''}
      ${extras.length ? `<div class="loot">${extras.join('')}</div>` : ''}
      ${lost ? `<div class="box"><span class="muted">Troops lost</span><div class="losses">${lost}</div></div>` : replay ? '' : '<span class="good">No troops lost.</span>'}
      ${!replay && !outcome ? '<span class="bad">The result could not be saved.</span>' : ''}
    </div>`,
    footer: button('battleHome', `${icon('home')} Return home`, { kind: 'primary' }),
  };
});

export function initBattleHud(): void {
  handlers.battleSelect = (data) => app.emit('battleSelect', data.unit as UnitType);
  handlers.battleStop = () => app.emit('battleStop', null);
  handlers.battleSpeed = (data) => app.emit('battleSpeed', Number(data.speed) || 1);
  handlers.battleHome = () => {
    lastResult = null;
    closeModal();
    app.emit('home', null);
  };

  app.on('battleHud', render);
  app.on('battleResult', (data) => {
    lastResult = data;
    if (!data.replay) sounds.play(data.result.stars > 0 ? 'victory' : 'defeat');
    // Let the last collapse play out before the summary covers it.
    window.setTimeout(() => {
      if (lastResult === data) openModal('result');
    }, data.replay ? 300 : 900);
  });
  app.on('home', () => render(null));
}
