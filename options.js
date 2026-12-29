const $ = id => document.getElementById(id);
let sites = [], keys = [], history = [];
let candidates = [], chosen = new Map(), loadedKey = '', loadToken = 0;

function notify(msg, error = false) {
  const n = $('notice'); n.textContent = msg; n.className = 'toast' + (error ? ' error' : '');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
function button(label, handler, danger = false) {
  const el = document.createElement('button');
  el.type = 'button'; el.className = 'btn' + (danger ? ' danger' : ''); el.textContent = label;
  el.onclick = handler; return el;
}
function option(select, value, label) {
  const item = document.createElement('option'); item.value = value; item.textContent = label; select.append(item);
}
function keyName(id) { return keys.find(k => k.id === id)?.name || 'No API key'; }
function fillKeys(select, placeholder, filter = false) {
  const value = select.value;
  select.replaceChildren();
  option(select, '', placeholder);
  for (const key of keys) option(select, key.id, key.name);
  if (keys.some(k => k.id === value)) select.value = value;
  else if (!filter && keys.length === 1) select.value = keys[0].id;
}
function row(title, subtitle, buttons) {
  const el = document.createElement('div'); el.className = 'site-row';
  const info = document.createElement('div'); info.className = 'row-info';
  const name = document.createElement('strong'); name.textContent = title;
  const meta = document.createElement('small'); meta.textContent = subtitle; info.append(name, meta);
  const actions = document.createElement('div'); actions.className = 'inline wrap'; actions.append(...buttons);
  el.append(info, actions); return el;
}
function resetKey() {
  $('keyForm').reset(); $('keyId').value = ''; $('apiKey').required = true;
  $('apiKey').placeholder = 'Enter API key'; $('apiKey').type = 'password'; $('showKey').textContent = 'Show';
  $('keyFormTitle').textContent = 'API keys'; $('saveKey').textContent = 'Save key'; $('cancelKey').classList.add('hidden');
}
function editKey(key) {
  resetKey(); $('keyId').value = key.id; $('keyName').value = key.name; $('apiKey').required = false;
  $('apiKey').placeholder = 'Leave blank to keep existing key'; $('keyFormTitle').textContent = 'Edit API key';
  $('saveKey').textContent = 'Update key'; $('cancelKey').classList.remove('hidden');
  $('keysSection').scrollIntoView({ behavior: 'smooth' });
}
function resetSite() {
  const previousKey = $('siteKey').value;
  $('siteForm').reset(); $('siteId').value = ''; $('formTitle').textContent = 'Add a website manually';
  $('save').textContent = 'Save website'; $('cancel').classList.add('hidden'); $('subdomains').checked = true;
  if (keys.some(k => k.id === previousKey)) $('siteKey').value = previousKey;
  else if (keys.length === 1) $('siteKey').value = keys[0].id;
}
function editSite(site) {
  $('siteId').value = site.id; $('name').value = site.name; $('domain').value = site.domain;
  $('zoneId').value = site.zoneId; $('siteKey').value = site.keyId || ''; $('subdomains').checked = site.subdomains !== false;
  $('formTitle').textContent = 'Edit website'; $('save').textContent = 'Update website'; $('cancel').classList.remove('hidden');
  $('siteSection').scrollIntoView({ behavior: 'smooth' });
}
function renderSites() {
  $('siteCount').textContent = sites.length + ' configured';
  const list = $('siteList'); list.replaceChildren();
  const visible = sites.filter(site => !$('siteFilter').value || site.keyId === $('siteFilter').value);
  if (!visible.length) list.textContent = 'No websites configured for this selection.';
  for (const site of visible) list.append(row(site.name,
    site.domain + ' · Zone ' + site.zoneId + ' · ' + keyName(site.keyId) + (site.subdomains !== false ? ' · Includes subdomains' : ''),
    [button('Edit', () => editSite(site)), button('Remove', async () => {
      if (!confirm('Remove ' + site.name + '? Its API key will remain saved.')) return;
      try {
        accept(await Bunny.message({ type: 'REMOVE_SITE', id: site.id }));
        if ($('siteId').value === site.id) resetSite(); notify('Website removed.');
      } catch (err) { notify(err.message, true); }
    }, true)]));
}
function renderKeys() {
  $('keyCount').textContent = keys.length + ' saved';
  const list = $('keyList'); list.replaceChildren();
  if (!keys.length) list.textContent = 'Save an API key to get started.';
  for (const key of keys) {
    const count = sites.filter(s => s.keyId === key.id).length;
    const remove = button('Remove', async () => {
      if (!confirm('Remove the unused key "' + key.name + '"?')) return;
      try {
        accept(await Bunny.message({ type: 'REMOVE_KEY', id: key.id }));
        if ($('keyId').value === key.id) resetKey(); notify('API key removed.');
      } catch (err) { notify(err.message, true); }
    }, true);
    remove.disabled = count > 0; remove.title = count ? 'Reassign or remove the websites using this key first' : 'Remove key';
    list.append(row(key.name, count + ' assigned website' + (count === 1 ? '' : 's'),
      [button('Import domains', () => {
        $('importKey').value = key.id; resetImport(); $('importSection').scrollIntoView({ behavior: 'smooth' }); loadDomains();
      }), button('Edit', () => editKey(key)), remove]));
  }
}
function renderHistory() {
  const list = $('historyList'); list.replaceChildren();
  if (!history.length) { list.textContent = 'No purges yet.'; return; }
  for (const item of history) {
    const el = document.createElement('div'); el.className = 'history-row';
    const title = document.createElement('strong'); title.className = item.ok ? 'good' : 'bad';
    title.textContent = (item.ok ? '✓ ' : '✗ ') + item.site + ' — ' + (item.mode === 'zone' ? 'Full Pull Zone' : 'Single URL');
    const sub = document.createElement('div'); sub.className = 'muted';
    sub.textContent = Bunny.formatDate(item.date) + (item.url ? ' · ' + item.url : '') + (item.error ? ' · ' + item.error : '');
    el.append(title, sub); list.append(el);
  }
}
function accept(data) {
  ({ sites, keys, history } = data);
  fillKeys($('siteKey'), 'Choose a saved API key');
  fillKeys($('importKey'), 'Choose a saved API key');
  fillKeys($('siteFilter'), 'All API keys', true);
  $('save').disabled = !keys.length;
  $('loadZones').disabled = !$('importKey').value;
  if (loadedKey && loadedKey !== $('importKey').value) resetImport();
  renderKeys(); renderSites(); renderHistory(); renderDomains();
}
function resetImport() {
  loadToken++; loadedKey = ''; candidates = []; chosen.clear();
  $('domainSearch').value = ''; $('importStatus').textContent = 'No domains loaded yet.';
  $('importResults').classList.add('hidden'); $('loadZones').disabled = !$('importKey').value;
}
function availableCandidates() {
  const query = $('domainSearch').value.trim().toLowerCase();
  return candidates.filter(c => c.domain.includes(query) || c.zones.some(z => (z.name + ' ' + z.id).toLowerCase().includes(query)));
}
function updateSelected() {
  $('selectedCount').textContent = chosen.size + ' selected';
  $('importSelected').disabled = !chosen.size;
}
function renderDomains() {
  if (!loadedKey) return;
  const list = $('domainList'); list.replaceChildren();
  const visible = availableCandidates();
  const existing = new Map(sites.map(s => [Bunny.normalHost(s.domain), s]));
  candidates.forEach(c => { if (existing.has(c.domain)) chosen.delete(c.domain); });
  for (const c of visible) {
    const el = document.createElement('div'); el.className = 'domain-row';
    const check = document.createElement('input'); check.type = 'checkbox';
    check.setAttribute('aria-label', 'Select ' + c.domain);
    const info = document.createElement('div'); info.className = 'row-info';
    const title = document.createElement('strong'); title.textContent = c.domain; info.append(title);
    const saved = existing.get(c.domain);
    let zoneSelect;
    let zone = c.zones.length === 1 ? c.zones[0].id : chosen.get(c.domain) || '';
    if (saved) {
      const line = document.createElement('small'); line.textContent = 'Already saved · ' + keyName(saved.keyId) + ' · Zone ' + saved.zoneId;
      check.disabled = true; info.append(line);
    } else if (c.zones.length === 1) {
      const line = document.createElement('small'); line.textContent = c.zones[0].name + ' · Zone ' + zone; info.append(line);
    } else {
      zoneSelect = document.createElement('select'); zoneSelect.className = 'input compact';
      zoneSelect.setAttribute('aria-label', 'Pull Zone for ' + c.domain);
      option(zoneSelect, '', 'Choose a Pull Zone');
      for (const z of c.zones) option(zoneSelect, z.id, z.name + ' · Zone ' + z.id);
      zoneSelect.value = zone;
      check.disabled = !zone;
      zoneSelect.onchange = () => {
        zone = zoneSelect.value; check.disabled = !zone;
        if (!zone) { check.checked = false; chosen.delete(c.domain); }
        else if (check.checked) chosen.set(c.domain, zone);
        updateSelected();
      };
      info.append(zoneSelect);
    }
    check.checked = chosen.has(c.domain);
    check.onchange = () => { if (check.checked && zone) chosen.set(c.domain, zone); else chosen.delete(c.domain); updateSelected(); };
    el.append(check, info); list.append(el);
  }
  if (!visible.length) list.textContent = 'No matching registered domains.';
  updateSelected();
}
async function loadDomains() {
  const keyId = $('importKey').value;
  if (!keyId) return;
  resetImport();
  const token = loadToken;
  $('loadZones').disabled = true; $('importStatus').textContent = 'Loading registered hostnames from Bunny…';
  try {
    const { zones } = await Bunny.message({ type: 'LIST_ZONES', keyId });
    if (token !== loadToken || keyId !== $('importKey').value) return;
    const grouped = new Map();
    for (const zone of zones) for (const domain of zone.hostnames) {
      if (!grouped.has(domain)) grouped.set(domain, []);
      if (!grouped.get(domain).some(z => z.id === zone.id)) grouped.get(domain).push(zone);
    }
    candidates = [...grouped].map(([domain, zones]) => ({ domain, zones })).sort((a, b) => a.domain.localeCompare(b.domain));
    loadedKey = keyId; $('importResults').classList.remove('hidden');
    $('importStatus').textContent = candidates.length + ' registered hostname' + (candidates.length === 1 ? '' : 's') + ' across ' + zones.length + ' Pull Zone' + (zones.length === 1 ? '' : 's') + '.';
    renderDomains();
  } catch (err) {
    if (token === loadToken) $('importStatus').textContent = err.message;
  } finally { if (token === loadToken) $('loadZones').disabled = !$('importKey').value; }
}
$('keyForm').onsubmit = async e => {
  e.preventDefault(); $('saveKey').disabled = true;
  const id = $('keyId').value;
  try {
    accept(await Bunny.message({ type: 'SAVE_KEY', id, name: $('keyName').value, apiKey: $('apiKey').value }));
    if (id && $('importKey').value === id) resetImport();
    resetKey(); notify(id ? 'API key updated for all linked websites.' : 'API key saved. You can now import or add websites.');
  } catch (err) { notify(err.message, true); }
  finally { $('saveKey').disabled = false; }
};
$('siteForm').onsubmit = async e => {
  e.preventDefault(); $('save').disabled = true;
  const id = $('siteId').value;
  try {
    accept(await Bunny.message({ type: 'SAVE_SITES', sites: [{
      id, name: $('name').value, domain: $('domain').value, zoneId: $('zoneId').value,
      keyId: $('siteKey').value, subdomains: $('subdomains').checked
    }] }));
    resetSite(); notify(id ? 'Website updated.' : 'Website saved. You can now purge it from the toolbar.');
  } catch (err) { notify(err.message, true); }
  finally { $('save').disabled = !keys.length; }
};
$('cancelKey').onclick = resetKey;
$('cancel').onclick = resetSite;
$('showKey').onclick = () => {
  const shown = $('apiKey').type === 'password'; $('apiKey').type = shown ? 'text' : 'password'; $('showKey').textContent = shown ? 'Hide' : 'Show';
};
$('siteFilter').onchange = renderSites;
$('importKey').onchange = resetImport;
$('loadZones').onclick = loadDomains;
$('domainSearch').oninput = renderDomains;
$('clearSelection').onclick = () => { chosen.clear(); renderDomains(); };
$('selectAll').onclick = () => {
  const saved = new Set(sites.map(s => Bunny.normalHost(s.domain)));
  for (const c of availableCandidates()) if (!saved.has(c.domain) && c.zones.length === 1) chosen.set(c.domain, c.zones[0].id);
  renderDomains();
};
$('importSelected').onclick = async () => {
  if (!loadedKey || loadedKey !== $('importKey').value || !chosen.size) return;
  const batch = [...chosen].map(([domain, zoneId]) => ({ domain, zoneId, keyId: loadedKey, name: domain, subdomains: false }));
  $('importSelected').disabled = true;
  try {
    accept(await Bunny.message({ type: 'SAVE_SITES', sites: batch }));
    chosen.clear(); renderDomains(); notify(batch.length + ' website' + (batch.length === 1 ? '' : 's') + ' added.');
  } catch (err) { notify(err.message, true); updateSelected(); }
};
$('clearHistory').onclick = async () => {
  if (!confirm('Clear the purge history?')) return;
  try { accept(await Bunny.message({ type: 'CLEAR_HISTORY' })); } catch (err) { notify(err.message, true); }
};
(async () => { resetKey(); resetSite(); accept(await Bunny.data()); })().catch(err => notify(err.message, true));
