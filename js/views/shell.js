import { el, icon, logo, avatar, popMenu } from '../ui.js';
import { api } from '../api.js';
import { BRAND } from '../brand.js';
import { renameDialog } from './appearance.js';
import { dashboardPage } from './dashboard.js';
import { presetsPage, channelsPage, rolesPage } from './lists.js';
import { settingsPage, bypassPage } from './pages.js';
import { botPage } from './bot.js';
import { messagingPage } from './messaging.js';
import { membersPage } from './members.js';
import { pluginsPage } from './plugins.js';

export const ROUTES = [
  { id: 'dashboard', label: 'Dashboard', title: 'Dashboard', sub: 'Overview of your server and activities.', page: dashboardPage },
  { id: 'presets', label: 'Presets', title: 'Presets', sub: 'Saved channel and role setups you can reuse on any server.', page: presetsPage },
  { id: 'channels', label: 'Channels', title: 'Channels', sub: 'Every channel in the selected server.', page: channelsPage },
  { id: 'roles', label: 'Roles', title: 'Roles', sub: 'Every role in the selected server.', page: rolesPage },
  { id: 'members', label: 'Members', title: 'Members', sub: 'Select members and run timeout, kick, ban, or role changes across the selection.', page: membersPage },
  { id: 'messaging', label: 'Messaging', title: 'Messaging', sub: 'Send messages through the bot.', page: messagingPage },
  { id: 'plugins', label: 'Plugins', title: 'Plugins', sub: 'Add a .txt or .js plugin and use it right away.', page: pluginsPage },
  { id: 'settings', label: 'Settings', title: 'Settings', sub: 'Theme, name, logo and preferences.', page: settingsPage, ownerOnly: true },
  { id: 'bot', label: 'Bot', title: 'Bot', sub: 'Your bot and its invite link.', page: botPage },
  { id: 'bypass', label: 'Bot Bypass', title: 'Bot Bypass', sub: 'Remove Administrator from another bot\u2019s own role in this server.', page: bypassPage, divider: true },
];

export function shellView(app) {
  let route = null, pageView = null, alive = true, timer = null;
  const nav = el('nav', { class: 'nav' });
  const links = new Map();
  for (const r of ROUTES) {
    if (r.hidden) continue;
    if (r.ownerOnly && app.role !== 'owner') continue;   // Settings: owner-tier licence keys only
    if (r.divider) nav.append(el('hr'));
    const a = el('a', { role: 'button', tabindex: '0', 'data-route': r.id, onClick: () => go(r.id), onKeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(r.id); } } }, el('span', { text: r.label }), el('i', { class: 'marker' }));
    links.set(r.id, a); nav.append(a);
  }
  const footDot = el('i', { class: 'dot live' }), footText = el('span', { text: 'Connecting…' });
  const footState = el('div', { class: 'state' }, footDot, footText);
  const side = el('aside', { class: 'sidebar' },
    el('div', { class: 'side-panel brand' }, logo(52), el('div', {}, el('b', { text: BRAND.portalA, 'data-brand': 'portalA' }), el('small', { text: BRAND.portalB, 'data-brand': 'portalB' }))),
    el('div', { class: 'side-panel', style: { overflow: 'hidden', display: 'grid', 'min-height': '0' } }, nav),
    el('div', { class: 'side-panel side-foot' }, footState, el('small', {}, el('span', { text: BRAND.appName, 'data-brand': 'appName' }), ` v${app.info.version}`)));

  const title = el('h1'), sub = el('p');
  const statePill = el('div', { class: 'pill ok' }, el('i', { class: 'dot live' }), 'Online');
  const userName = el('span', { class: 'name', text: BRAND.owner, 'data-brand': 'owner' });
  const userAv = el('span', {}, avatar(null, BRAND.fallbackOwner, 36));
  const userBtn = el('button', { class: 'user-btn', 'aria-haspopup': 'menu', 'aria-expanded': 'false', onClick: () => {
    userBtn.setAttribute('aria-expanded', 'true');
    const m = popMenu(userBtn, [
      { label: 'Change name', icon: 'user', onClick: () => renameDialog() },
      { label: 'Sign out', icon: 'logout', kind: 'danger', onClick: () => app.logout() }]);
    m.style.setProperty('left', `${userBtn.getBoundingClientRect().right - 220}px`);
    const obs = new MutationObserver(() => { if (!m.isConnected) { userBtn.setAttribute('aria-expanded', 'false'); obs.disconnect(); } });
    obs.observe(document.body, { childList: true });
  } }, userAv, userName, icon('down', 16));
  // Narrow screens (phones): the sidebar becomes an off-canvas drawer opened by this button and closed by
  // the backdrop or picking a page; see the @media block at the end of shell.css for the drawer itself.
  const navToggle = el('button', { class: 'nav-toggle', 'aria-label': 'Open menu', onClick: () => root.classList.add('nav-open') }, icon('menu', 22));
  const navBackdrop = el('div', { class: 'nav-backdrop', onClick: () => root.classList.remove('nav-open') });
  const head = el('header', { class: 'page-head' }, el('div', { style: { display: 'flex', 'align-items': 'flex-start', gap: '14px' } }, navToggle, el('div', {}, title, sub)), el('div', { class: 'head-right' }, statePill, el('div', { class: 'vr' }), el('div', { class: 'user' }, userBtn)));
  const page = el('main', { class: 'page' });
  const root = el('div', { class: 'shell' }, side, navBackdrop, el('div', { class: 'main' }, head, page));

  const ctx = Object.assign(app, { navigate: go });   // one shared object: pages mutate guild state on it

  function go(id) {
    let r = ROUTES.find((x) => x.id === id) || ROUTES[0];
    if (r.ownerOnly && app.role !== 'owner') r = ROUTES[0];   // normal-user session: no Settings, ever
    root.classList.remove('nav-open');   // close the mobile drawer (no-op on desktop widths)
    if (route === r.id) return;
    route = r.id;
    pageView?.destroy?.();
    for (const [rid, a] of links) a.classList.toggle('active', rid === r.id);
    title.textContent = r.title; sub.textContent = r.sub;
    page.replaceChildren(); page.scrollTop = 0;
    pageView = r.page(ctx);
    pageView.el.classList.add('reveal');
    page.append(pageView.el);
  }

  function setOnline(on) {
    statePill.className = `pill ${on ? 'ok' : 'off'}`;
    statePill.replaceChildren(el('i', { class: `dot ${on ? 'live' : 'off'}` }), on ? 'Online' : 'Offline');
    footDot.className = `dot ${on ? 'live' : 'off'}`;
    footState.classList.toggle('off', !on);
    footText.textContent = on ? 'Connected' : 'Offline';
  }

  async function refresh() {
    try { const d = await api('/api/bot'); if (alive) setOnline(d.bot.ready); } catch { if (alive) setOnline(false); }
  }
  async function loadUser() {
    try {
      const { players } = await api('/api/team');
      const owner = players.find((p) => p.isOwner) || players[0];
      if (owner && alive) userAv.replaceChildren(avatar(owner.avatar, BRAND.owner, 36));
    } catch { /* keeps the fallback */ }
  }

  refresh(); loadUser();
  timer = setInterval(refresh, 8000);
  go('dashboard');
  return { el: root, destroy: () => { alive = false; clearInterval(timer); pageView?.destroy?.(); document.querySelectorAll('.menu.pop').forEach((m) => m.remove()); } };
}
