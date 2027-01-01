// Members page: search/select members (or target every eligible member at once) and run timeout, kick,
// ban, or role assign/remove across the whole selection in one go. The bot's own account, the server
// owner, and anyone whose top role already outranks HAVOC's are always skipped server-side (bridge/
// actions.py: _bulk_targets) - Discord would refuse those anyway, this just avoids confusing per-row
// failures. Kick/ban past a handful of members needs a typed confirmation, enforced by the server itself
// (bridge/actions.py: BULK_DESTRUCTIVE_CONFIRM_THRESHOLD), not just this page's own modal.
import { el, icon, avatar, fmtFull, toast, modal, debounce } from '../ui.js';
import { api } from '../api.js';

function confirmText(n, verb) {
  return `This will ${verb} ${fmtFull(n)} members. This cannot be undone. Type ${n} below to confirm.`;
}

export function membersPage(ctx) {
  let alive = true, targetAll = false, total = 0;
  const selected = new Map();   // id -> display name, for the toast/summary only

  const searchIn = el('input', { placeholder: 'Search by name or ID', spellcheck: 'false' });
  const allToggle = el('input', { type: 'checkbox' });
  const selLabel = el('span', { style: { color: 'var(--muted)', 'font-size': '13.5px' } });
  const rows = el('div');
  const roleSel = el('select');
  const minutesIn = el('input', { type: 'number', min: '1', max: '40320', value: '60', style: { width: '90px' } });

  function eligible(m) { return !m.bot && !m.isOwner; }

  function syncButtons() {
    const has = targetAll || selected.size > 0;
    for (const b of actionBtns) b.disabled = !has;
    selLabel.textContent = targetAll ? 'Every eligible member of the server' : selected.size ? `${fmtFull(selected.size)} selected` : 'Nothing selected';
  }

  function row(m) {
    const can = eligible(m);
    const cb = el('input', { type: 'checkbox', disabled: !can || targetAll, checked: selected.has(m.id) });
    cb.addEventListener('change', () => { if (cb.checked) selected.set(m.id, m.displayName); else selected.delete(m.id); syncButtons(); });
    return el('div', { class: 'trow', style: { 'grid-template-columns': '30px minmax(0,2fr) minmax(0,1fr) 170px' } },
      el('label', { class: 'check' }, cb),
      el('div', { class: 'nm' }, avatar(m.avatar, m.displayName, 28),
        el('span', {}, el('span', { text: m.displayName }), m.name !== m.displayName ? el('span', { style: { color: 'var(--muted)' }, text: ` @${m.name}` }) : null)),
      el('span', { style: { color: 'var(--muted)' }, text: m.topRole || '—' }),
      el('span', { style: { display: 'flex', gap: '6px', 'flex-wrap': 'wrap' } },
        m.bot ? el('span', { class: 'chip', text: 'Bot' }) : null,
        m.isOwner ? el('span', { class: 'chip', text: 'Owner' }) : null,
        m.timedOut ? el('span', { class: 'chip', text: 'Timed out' }) : null));
  }

  async function search() {
    if (!ctx.guildId) { rows.replaceChildren(el('div', { class: 'empty' }, 'Select a server on the Dashboard first.')); return; }
    try {
      const d = await api(`/api/guilds/${ctx.guildId}/members?query=${encodeURIComponent(searchIn.value.trim())}&limit=200`);
      if (!alive) return;
      total = d.total;
      rows.replaceChildren(...(d.members.length ? d.members.map(row) : [el('div', { class: 'empty' }, 'No matches.')]));
    } catch (e) { rows.replaceChildren(el('div', { class: 'empty' }, e.message)); }
  }
  const searchDebounced = debounce(search, 300);
  searchIn.addEventListener('input', searchDebounced);
  allToggle.addEventListener('change', () => { targetAll = allToggle.checked; search(); syncButtons(); });

  async function loadRoles() {
    if (!ctx.guildId) return;
    try {
      const { roles } = await api(`/api/guilds/${ctx.guildId}/roles`);
      roleSel.replaceChildren(...roles.filter((r) => !r.everyone && !r.managed).map((r) => el('option', { value: r.id, text: r.name })));
    } catch { /* role pickers stay empty */ }
  }

  async function send(action, extra = {}) {
    const mode = targetAll ? 'all' : 'ids';
    const ids = targetAll ? undefined : [...selected.keys()];
    if (!targetAll && !ids.length) return toast('Select at least one member first.', 'err');
    try {
      const res = await api(`/api/guilds/${ctx.guildId}/members/action`, { method: 'POST', body: { mode, ids, action, ...extra } });
      toast(`${res.ok} succeeded${res.failed.length ? `, ${res.failed.length} failed` : ''}.`, res.failed.length ? '' : 'ok');
      selected.clear(); targetAll = false; allToggle.checked = false;
      search(); syncButtons();
    } catch (e) {
      if (e.data?.needsConfirm) return confirmThen(e.data.needsConfirm, action, extra);
      toast(e.message, 'err');
    }
  }

  function confirmThen(n, action, extra) {
    const verbLabel = action === 'ban' ? 'ban' : 'kick';
    const typed = el('input', { placeholder: String(n), inputmode: 'numeric' });
    const err = el('div', { class: 'field-error' });
    modal({ title: `Confirm bulk ${verbLabel}`, body: el('div', { style: { display: 'grid', gap: '12px' } },
      el('p', { text: confirmText(n, verbLabel) }), el('div', { class: 'input' }, typed), err),
      actions: [{ label: 'Cancel' }, { label: `${verbLabel === 'ban' ? 'Ban' : 'Kick'} ${n} members`, kind: 'danger', onClick: async () => {
        if (Number(typed.value) !== n) { err.textContent = `Type ${n} exactly.`; return false; }
        await send(action, { ...extra, confirmCount: n });
      } }] });
  }

  function confirmSimple(title, body, label, action, extra = {}) {
    modal({ title, body, actions: [{ label: 'Cancel' }, { label, kind: 'danger', onClick: () => send(action, extra) }] });
  }

  const timeoutBtn = el('button', { class: 'btn' }, icon('clock', 16), 'Timeout');
  const untimeoutBtn = el('button', { class: 'btn' }, 'Remove timeout');
  const kickBtn = el('button', { class: 'btn danger' }, 'Kick');
  const banBtn = el('button', { class: 'btn danger' }, 'Ban');
  const assignBtn = el('button', { class: 'btn' }, 'Assign role');
  const removeRoleBtn = el('button', { class: 'btn' }, 'Remove role');
  const actionBtns = [timeoutBtn, untimeoutBtn, kickBtn, banBtn, assignBtn, removeRoleBtn];

  timeoutBtn.addEventListener('click', () => {
    const mins = Number(minutesIn.value);
    if (!(mins >= 1 && mins <= 40320)) return toast('Timeout length must be 1 to 40320 minutes (28 days).', 'err');
    confirmSimple('Timeout members?', `Time out ${targetAll ? 'every eligible member' : `${selected.size} member(s)`} for ${mins} minute(s)?`, 'Timeout', 'timeout', { minutes: mins });
  });
  untimeoutBtn.addEventListener('click', () => send('untimeout'));
  kickBtn.addEventListener('click', () => confirmSimple('Kick members?', `Kick ${targetAll ? 'every eligible member' : `${selected.size} member(s)`} from this server? They can rejoin with an invite.`, 'Kick', 'kick'));
  banBtn.addEventListener('click', () => confirmSimple('Ban members?', `Ban ${targetAll ? 'every eligible member' : `${selected.size} member(s)`} from this server? This cannot be undone from here.`, 'Ban', 'ban'));
  assignBtn.addEventListener('click', () => { if (roleSel.value) send('assign-role', { roleId: roleSel.value }); });
  removeRoleBtn.addEventListener('click', () => { if (roleSel.value) send('remove-role', { roleId: roleSel.value }); });

  loadRoles(); search(); syncButtons();

  return { el: el('div', { class: 'dash' },
    el('div', { class: 'card note-card' },
      el('h3', { text: 'Members' }),
      el('p', { text: 'Pick members below, or target every eligible member at once, then run one action across the whole selection. The owner, the bot itself, and anyone who outranks Kyzex\u2019s own role are always left out.' }),
      el('div', { style: { display: 'flex', gap: '14px', 'align-items': 'center', 'flex-wrap': 'wrap', 'margin-bottom': '10px' } },
        el('div', { class: 'field', style: { flex: '1', 'min-width': '220px' } }, el('div', { class: 'input' }, searchIn)),
        el('label', { class: 'check', style: { display: 'flex', 'align-items': 'center', gap: '8px' } }, allToggle, 'Target ALL members'),
        selLabel),
      el('div', { class: 'card table', style: { 'max-height': '360px', overflow: 'auto' } },
        el('div', { class: 'trow head', style: { 'grid-template-columns': '30px minmax(0,2fr) minmax(0,1fr) 170px' } },
          [' ', 'Member', 'Top role', 'Flags'].map((h) => el('span', { text: h }))),
        rows)),
    el('div', { class: 'card note-card' },
      el('h3', { text: 'Actions' }),
      el('div', { style: { display: 'flex', gap: '10px', 'flex-wrap': 'wrap', 'align-items': 'center' } },
        el('div', { class: 'field' }, el('label', { text: 'Minutes' }), el('div', { class: 'input' }, minutesIn)), timeoutBtn, untimeoutBtn),
      el('hr'),
      el('div', { style: { display: 'flex', gap: '10px', 'flex-wrap': 'wrap', 'align-items': 'center' } },
        el('div', { class: 'field' }, el('label', { text: 'Role' }), el('div', { class: 'input' }, roleSel)), assignBtn, removeRoleBtn),
      el('hr'),
      el('div', { style: { display: 'flex', gap: '10px', 'flex-wrap': 'wrap' } }, kickBtn, banBtn))),
    destroy: () => { alive = false; } };
}
