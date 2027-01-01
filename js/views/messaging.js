import { el, icon, toast, debounce } from '../ui.js';
import { api } from '../api.js';
import { trackJob, describeEvent } from './jobrunner.js';
import { pluginBox } from '../plugins.js';

const MAX_LEN = 2000;

function progressLog() {
  const box = el('div', { class: 'console-log', style: { 'max-height': '220px' } });
  return { node: el('div', { class: 'card', style: { padding: '0' } }, box), box,
           add: (ev) => { const { text, cls } = describeEvent(ev); if (!text) return; box.append(el('div', { class: `l ${cls}`, text })); box.scrollTop = box.scrollHeight; } };
}

export function messagingPage(ctx) {
  let channels = [], sending = false;
  let allMode = true;             // true = "every channel the bot can post in"; false = exactly `selected`
  const selected = new Set();     // channel ids, only meaningful when allMode is false

  const textarea = el('textarea', { placeholder: 'Write your message…', maxlength: String(MAX_LEN), rows: '6',
    style: { width: '100%', resize: 'vertical', background: 'var(--panel)', border: '1px solid var(--line)', borderRadius: '14px', padding: '14px 16px', color: 'var(--text)', font: '14px/1.5 inherit' } });
  const counter = el('span', { text: `0 / ${MAX_LEN}` });
  textarea.addEventListener('input', () => { counter.textContent = `${textarea.value.length} / ${MAX_LEN}`; });

  const chPicker = el('button', { class: 'picker', type: 'button', style: { border: '1px solid var(--line)', borderRadius: '12px', height: '44px', padding: '0 16px' } },
    el('span', { text: 'All sendable channels' }), el('span', { class: 'caret' }, icon('down', 18)));
  const panel = el('div', { class: 'card', style: { display: 'none', 'max-height': '280px', overflow: 'auto', padding: '10px 6px' } });
  let panelOpen = false;

  function pickerLabel() {
    if (allMode) return 'All sendable channels';
    if (!selected.size) return 'Choose channels';
    if (selected.size === 1) { const c = channels.find((x) => x.id === [...selected][0]); return c ? `#${c.name}` : '1 channel selected'; }
    return `${selected.size} channels selected`;
  }
  function refreshLabel() { chPicker.replaceChildren(el('span', { text: pickerLabel() }), el('span', { class: 'caret' }, icon('down', 18))); }

  function renderPanel() {
    const allRow = el('label', { class: 'check', style: { padding: '8px 10px', display: 'flex' } },
      el('input', { type: 'checkbox', checked: allMode }), el('span', { text: 'All channels I can post in' }));
    allRow.querySelector('input').addEventListener('change', (e) => { allMode = e.target.checked; if (allMode) selected.clear(); refreshLabel(); renderPanel(); });
    const rows = channels.filter((c) => c.type !== 'category').map((c) => {
      const box = el('input', { type: 'checkbox', checked: !allMode && selected.has(c.id), disabled: allMode });
      box.addEventListener('change', () => { box.checked ? selected.add(c.id) : selected.delete(c.id); refreshLabel(); });
      return el('label', { class: 'check', style: { padding: '6px 10px', display: 'flex', opacity: allMode ? '.45' : '1' } }, box, el('span', { text: `#${c.name}` }));
    });
    panel.replaceChildren(allRow, el('hr'), ...(rows.length ? rows : [el('div', { class: 'empty' }, 'No channels found.')]));
  }
  function togglePanel() { panelOpen = !panelOpen; panel.style.setProperty('display', panelOpen ? 'block' : 'none'); if (panelOpen) renderPanel(); }
  chPicker.addEventListener('click', togglePanel);
  document.addEventListener('click', (e) => { if (panelOpen && !panel.contains(e.target) && e.target !== chPicker && !chPicker.contains(e.target)) togglePanel(); });

  const mentionBox = el('input', { type: 'checkbox' });
  const mentionRow = el('label', { class: 'check', style: { display: 'flex', 'align-items': 'center', gap: '8px' } },
    mentionBox, el('span', { text: 'Allow @mentions (@everyone, @here, roles, users) to actually ping' }));
  const limitBox = el('input', { type: 'number', min: '1', max: '50', value: '25', style: { width: '70px' } });
  const limitRow = el('div', { class: 'field', style: { 'max-width': '220px' } },
    el('label', { text: 'Limit (channels per send)' }), el('div', { class: 'input' }, limitBox));

  const plugin = pluginBox(textarea);
  const progress = progressLog();
  const sendBtn = el('button', { class: 'btn primary' }, icon('send', 18), 'Send');
  const result = el('div');

  function targetCount() { return allMode ? null : selected.size; }

  async function send() {
    const text = textarea.value.trim();
    if (!text && !plugin.active()) return toast('Write a message first.', 'err');
    if (!allMode && !selected.size) return toast('Choose at least one channel, or pick \u201cAll channels I can post in\u201d.', 'err');
    sending = true; sendBtn.classList.add('loading'); sendBtn.disabled = true;
    progress.box.replaceChildren(); result.replaceChildren();
    try {
      const single = !allMode && selected.size === 1;
      const path = single ? `/api/guilds/${ctx.guildId}/message` : `/api/guilds/${ctx.guildId}/broadcast`;
      const allowMentions = mentionBox.checked;
      const limit = Math.max(1, Math.min(50, Number(limitBox.value) || 25));
      const body = single ? { channelId: [...selected][0], text, allowMentions }
        : allMode ? { text, allowMentions, limit } : { text, channelIds: [...selected], allowMentions, limit };
      const messages = await plugin.messages();
      if (messages) body.messages = messages;
      const { jobId } = await api(path, { method: 'POST', body });
      const d = await trackJob(jobId, (ev) => progress.add(ev));
      if (d.status === 'done') {
        toast('Message sent.', 'ok');
        result.replaceChildren(el('div', { class: 'banner info' }, d.result.sent ? `Sent to ${d.result.sent.length} channel(s).${d.result.failed?.length ? ` ${d.result.failed.length} failed.` : ''}` : `Sent to #${d.result.channel}.`));
      } else {
        result.replaceChildren(el('div', { class: 'banner err' }, d.error));
      }
    } catch (e) { result.replaceChildren(el('div', { class: 'banner err' }, e.message)); }
    sending = false; sendBtn.classList.remove('loading'); sendBtn.disabled = false;
  }
  let confirm_ = false;
  sendBtn.addEventListener('click', () => {
    const n = targetCount();
    const needsConfirm = allMode || (n !== null && n > 1);   // only a single, explicitly chosen channel skips this
    if (needsConfirm && !confirm_) {
      sendBtn.replaceChildren(icon('send', 18), 'Click again to confirm');
      confirm_ = true;
      setTimeout(() => { confirm_ = false; if (!sending) sendBtn.replaceChildren(icon('send', 18), 'Send'); }, 4000);
      return;
    }
    confirm_ = false;
    send();
  });

  const root = el('div', { class: 'dash' },
    el('div', { class: 'card note-card', style: { 'max-width': '720px' } },
      el('h3', { text: 'Compose' }),
      el('div', { class: 'field' }, el('label', { text: 'Send to' }), chPicker, panel),
      plugin.node, textarea, mentionRow, limitRow,
      el('div', { style: { display: 'flex', 'justify-content': 'space-between', 'align-items': 'center' } }, counter, sendBtn),
      result),
    el('div', { class: 'section-title' }, el('h2', { text: 'Delivery log' }), el('p', { text: 'One line per channel; mentions only ping when "Allow @mentions" above is ticked.' })),
    progress.node);

  (async () => {
    try {
      if (!ctx.guildId) throw new Error('Select a server on the Dashboard first.');
      const { channels: list } = await api(`/api/guilds/${ctx.guildId}/channels`);
      channels = list; refreshLabel();
    } catch (e) { toast(e.message, 'err'); }
  })();
  return { el: root };
}
