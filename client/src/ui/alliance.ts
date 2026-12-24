/**
 * The alliance part of the Alliance panel: finding or founding one, the chat
 * with its requests for troops, and the member list.
 */

import type { Alliance, AllianceMessage, AllianceSummary, PlayerState, UnitType } from '@shared/types';
import { AGES, ALL_UNIT_TYPES, NATIONS, UNITS } from '@shared/constants';
import {
  ALLIANCE_CREATE_COST, ALLIANCE_DESCRIPTION_MAX, ALLIANCE_MAX_MEMBERS, ALLIANCE_MESSAGE_MAX,
  ALLIANCE_NAME_MAX, DONATIONS_PER_REQUEST, TROOP_REQUEST_COOLDOWN, createBlocker,
  donateBlocker, findMember, leaderOf, requestRoom, requestUsed, reinforcementSpace,
} from '@shared/game/alliances';
import { app } from '../app';
import { sounds } from '../audio';
import { icon } from './icons';
import { ago, button, countdown, esc, handlers, meter, num, price, unitPicture } from './dom';

export interface AllianceView {
  body: string;
  footer?: string;
  /** Keep the newest chat line in view. */
  stickBottom?: boolean;
}

let list: AllianceSummary[] | null = null;
let confirmLeave = false;
let refresh: () => void = () => {};

/** Tabs of the panel: they depend on being online and on having an alliance. */
export function allianceTabs(): Array<[string, string]> {
  if (!app.backend.online) return [['players', 'Top players'], ['alliance', 'Alliance']];
  return app.alliance
    ? [['alliance', 'Chat'], ['members', 'Members'], ['players', 'Top players']]
    : [['alliance', 'Alliance'], ['players', 'Top players']];
}

export function alliancePanelTitle(): string {
  return app.alliance?.name ?? 'Alliance';
}

/** Fetch the list of alliances to join (when the player has none). */
export function loadAllianceList(): void {
  confirmLeave = false;
  if (!app.backend.listAlliances || app.alliance) return;
  list = null;
  app.backend.listAlliances().then(
    (entries) => { list = entries; refresh(); },
    () => { list = []; refresh(); }
  );
}

function input(id: string): HTMLInputElement | null {
  return document.getElementById(id) as HTMLInputElement | null;
}

// ------------------------------------------------------------
// No alliance yet
// ------------------------------------------------------------

function joinView(state: PlayerState): AllianceView {
  const rows = list === null
    ? `<span class="lead">Looking for alliances…</span>`
    : list.length === 0
      ? `<span class="lead">Nobody has founded an alliance yet. Be the first.</span>`
      : `<div class="rows">${list.map((entry) => `<div class="rowcard">
          <span class="num">${icon('flag')}</span>
          <div><div class="title">${esc(entry.name)}</div>
            ${entry.description ? `<div class="desc">${esc(entry.description)}</div>` : ''}
            <div class="meta"><span>${icon('worker')} ${entry.members}/${ALLIANCE_MAX_MEMBERS}</span><span>${icon('medal')} ${num(entry.medals)}</span></div></div>
          <div class="side">${entry.full
            ? '<span class="tag">Full</span>'
            : button('allyJoin', 'Join', { kind: 'primary', className: 'small', data: { id: entry.id } })}</div>
        </div>`).join('')}</div>`;
  const poor = state.resources.gold < ALLIANCE_CREATE_COST;
  return {
    body: `<div class="rows">
      <span class="lead">Members of an alliance talk to each other and lend each other troops.</span>
      <div class="split"><h3>Join one</h3>${button('allyRefresh', `${icon('replay')} Refresh`, { className: 'small' })}</div>
      ${rows}
      <h3>Or found your own</h3>
      <div class="box">
        <div class="field"><label for="ally-name">Name</label>
          <input id="ally-name" maxlength="${ALLIANCE_NAME_MAX}" autocomplete="off" spellcheck="false" placeholder="e.g. Iron Wolves"></div>
        <div class="field"><label for="ally-about">A line about it (optional)</label>
          <input id="ally-about" maxlength="${ALLIANCE_DESCRIPTION_MAX}" autocomplete="off" placeholder="Who should join?"></div>
        ${button('allyCreate', `Found an alliance <span class="sub">${price({ gold: ALLIANCE_CREATE_COST }, state.resources)}</span>`, {
          kind: 'primary', disabled: poor, title: poor ? 'Not enough gold' : undefined,
        })}
      </div>
    </div>`,
  };
}

// ------------------------------------------------------------
// Chat
// ------------------------------------------------------------

function requestCard(alliance: Alliance, state: PlayerState, message: AllianceMessage): string {
  const request = message.request!;
  const mine = message.from === state.id;
  const used = requestUsed(message);
  const open = requestRoom(message) > 0 && !!findMember(alliance, message.from);
  const counts = new Map<UnitType, number>();
  for (const troop of request.filled) counts.set(troop.unit, (counts.get(troop.unit) ?? 0) + 1);
  const given = [...counts].map(([unit, count]) =>
    `<span class="troop">${unitPicture(unit)}<span class="n">${count}</span></span>`).join('');

  let action = '';
  if (!open) {
    action = `<span class="tag">${used > 0 ? 'Filled' : 'Closed'}</span>`;
  } else if (mine) {
    action = `<span class="muted">Troops your allies give join your army at once.</span>`;
  } else {
    const gaveAll = request.filled.filter((troop) => troop.from === state.id).length >= DONATIONS_PER_REQUEST;
    const choices = ALL_UNIT_TYPES
      .filter((unit) => state.army[unit] > 0 && !donateBlocker(alliance, state, message.id, unit))
      .map((unit) => `<button class="give" data-act="allyDonate" data-id="${message.id}" data-unit="${unit}" title="Give one ${UNITS[unit].name}">
        ${unitPicture(unit)}<span class="n">${state.army[unit]}</span><span>Give</span></button>`).join('');
    action = choices
      ? `<div class="gives">${choices}</div>`
      : `<span class="muted">${gaveAll ? 'You have given all you can here.' : 'You have no troops that fit.'}</span>`;
  }

  return `<div class="chat-req${mine ? ' mine' : ''}">
    <div class="who"><b>${mine ? 'You asked for troops' : `${esc(message.fromName)} asks for troops`}</b><span class="muted">${ago(message.at, app.now())}</span></div>
    <div class="split">${meter(used, request.space)}<span class="count">${used}/${request.space}</span></div>
    ${given ? `<div class="army-strip">${given}</div>` : ''}
    ${action}
  </div>`;
}

function chatView(alliance: Alliance, state: PlayerState): AllianceView {
  const now = app.now();
  const lines = alliance.chat.map((message) => {
    if (message.kind === 'notice') return `<div class="chat-note">${esc(message.text)}</div>`;
    if (message.kind === 'request' && message.request) return requestCard(alliance, state, message);
    const mine = message.from === state.id;
    return `<div class="chat-msg${mine ? ' mine' : ''}">
      <div class="who"><b>${mine ? 'You' : esc(message.fromName)}</b><span class="muted">${ago(message.at, now)}</span></div>
      <div class="text">${esc(message.text)}</div>
    </div>`;
  }).join('');

  const readyAt = state.lastTroopRequestAt + TROOP_REQUEST_COOLDOWN * 1000;
  const waiting = readyAt > now;
  const alone = alliance.members.length < 2;
  const ask = button('allyRequest',
    waiting ? `${icon('clock')} ${countdown(readyAt)}` : `${icon('army')} Ask for troops`,
    {
      disabled: waiting || alone,
      title: alone ? 'Nobody else is here to help yet' : waiting ? 'You asked not long ago' : `Room for ${reinforcementSpace(state)} army space`,
    });

  return {
    stickBottom: true,
    body: `<div class="chat">${lines}</div>`,
    footer: `<div class="chat-bar">
      <input id="ally-text" maxlength="${ALLIANCE_MESSAGE_MAX}" autocomplete="off" placeholder="Write to your alliance" aria-label="Message">
      ${button('allySay', 'Send', { kind: 'primary' })}
      ${ask}
    </div>`,
  };
}

// ------------------------------------------------------------
// Members
// ------------------------------------------------------------

function membersView(alliance: Alliance, state: PlayerState): AllianceView {
  const iLead = leaderOf(alliance)?.id === state.id;
  const members = [...alliance.members].sort((a, b) => b.medals - a.medals || a.joinedAt - b.joinedAt);
  const rows = members.map((member, index) => {
    const you = member.id === state.id;
    const palette = member.nation ? NATIONS[member.nation].colorPalette : { primary: '#56657a' };
    return `<div class="rowcard${you ? ' you' : ''}">
      <span class="num">${index + 1}</span>
      <div><div class="title">${esc(member.name)}${you ? ' <span class="tag">You</span>' : ''}${member.role === 'leader' ? ' <span class="tag gold">Leader</span>' : ''}</div>
        <div class="meta"><span class="tag" style="background:${palette.primary}">${member.nation ? NATIONS[member.nation].name : 'No nation'}</span><span class="muted">${AGES[member.age].name}</span><span class="muted">${member.donated} troops given</span></div></div>
      <div class="side"><b>${icon('medal')} ${num(member.medals)}</b>${iLead && !you ? button('allyKick', 'Remove', { className: 'small', data: { id: member.id } }) : ''}</div>
    </div>`;
  }).join('');
  const total = alliance.members.reduce((sum, member) => sum + member.medals, 0);
  return {
    body: `<div class="rows">
      ${alliance.description ? `<span class="lead">${esc(alliance.description)}</span>` : ''}
      <div class="split"><span>${icon('worker')} ${alliance.members.length}/${ALLIANCE_MAX_MEMBERS} members</span><span>${icon('medal')} ${num(total)}</span></div>
      ${rows}
    </div>`,
    footer: confirmLeave
      ? `<span class="muted">Leave ${esc(alliance.name)}?</span>${button('allyLeaveNo', 'Stay')}${button('allyLeave', 'Leave', { kind: 'danger' })}`
      : button('allyLeaveAsk', 'Leave the alliance'),
  };
}

/** What the panel shows on its alliance tabs. */
export function allianceView(state: PlayerState, tab: string): AllianceView {
  if (!app.backend.online) {
    return {
      body: `<div class="rows"><span class="lead">Alliances are part of the online game: members chat and lend each other troops. Start the game server to found or join one.</span></div>`,
    };
  }
  const alliance = app.alliance;
  if (!alliance) return joinView(state);
  if (tab === 'members') return membersView(alliance, state);
  app.markAllianceRead();
  return chatView(alliance, state);
}

export function initAlliance(rerender: () => void): void {
  refresh = rerender;
  const send = (op: Parameters<NonNullable<typeof app.backend.sendAlliance>>[0]): void => {
    app.backend.sendAlliance?.(op);
  };

  handlers.allyRefresh = () => {
    loadAllianceList();
    refresh();
  };
  handlers.allyJoin = (data) => {
    if (data.id) send({ op: 'join', allianceId: data.id });
  };
  handlers.allyCreate = () => {
    const name = input('ally-name')?.value ?? '';
    const blocker = createBlocker(app.state, name);
    if (blocker) {
      app.toast(blocker, 'error');
      sounds.play('error');
      return;
    }
    send({ op: 'create', name, description: input('ally-about')?.value ?? '' });
  };
  handlers.allySay = () => {
    const field = input('ally-text');
    const text = field?.value.trim() ?? '';
    if (!field || !text) return;
    send({ op: 'say', text });
    field.value = '';
    field.focus();
  };
  handlers.allyRequest = () => send({ op: 'request' });
  handlers.allyDonate = (data) => {
    if (!data.id || !data.unit) return;
    send({ op: 'donate', messageId: data.id, unit: data.unit as UnitType });
    sounds.play('done');
  };
  handlers.allyKick = (data) => {
    if (data.id) send({ op: 'kick', memberId: data.id });
  };
  handlers.allyLeaveAsk = () => { confirmLeave = true; refresh(); };
  handlers.allyLeaveNo = () => { confirmLeave = false; refresh(); };
  handlers.allyLeave = () => {
    confirmLeave = false;
    send({ op: 'leave' });
  };

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.target as HTMLElement | null)?.id === 'ally-text') handlers.allySay({}, event.target as HTMLElement);
  });
}
