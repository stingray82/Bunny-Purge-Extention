const $ = id => document.getElementById(id);
let sites = [], keys = [], matched = null, activeUrl = '', currentHost = '';
let lookupToken = 0, lookupRunning = false, saving = false;

function notice(msg, error = false) {
  const el = $('notice'); el.textContent = msg; el.className = 'toast' + (error ? ' error' : '');
}
function option(select, value, label) {
  const el = document.createElement('option'); el.value = value; el.textContent = label; select.append(el);
}
function keyName(id) { return keys.find(k => k.id === id)?.name || 'No API key'; }
function ready(site) { return !!site && keys.some(k => k.id === site.keyId); }
async function run(btn, site, mode, url) {
  if (!ready(site)) return;
  const text = mode === 'zone'
    ? 'Purge the ENTIRE Bunny CDN Pull Zone ' + site.zoneId + ' for "' + site.name + '"? This clears cached files for every website using this zone.'
    : 'Purge this exact page URL from "' + site.name + '"?';
  if (!confirm(text)) return;
  btn.disabled = true;
  const original = btn.textContent; btn.textContent = 'Purging…';
  try {
    await Bunny.message({ type: 'PURGE', siteId: site.id, mode, pageUrl: url });
    notice('✓ Bunny accepted the ' + (mode === 'zone' ? 'full zone' : 'URL') + ' purge for ' + site.name + '.');
  } catch (err) { notice(err.message, true); }
  finally { btn.disabled = false; btn.textContent = original; }
}
function render() {
  matched = Bunny.match(sites, activeUrl);
  const exact = sites.some(s => Bunny.normalHost(s.domain) === currentHost);
  $('count').textContent = sites.length + ' site' + (sites.length === 1 ? '' : 's');
  $('currentUrl').textContent = currentHost || 'Not a web page';
  $('currentName').textContent = matched ? matched.name : 'No matching site';
  $('currentKey').textContent = matched ? keyName(matched.keyId) + ' · Zone ' + matched.zoneId : '';
  $('currentStatus').textContent = ready(matched) ? '✓ Site configured' : matched ? 'API key required' : 'Not configured';
  $('currentStatus').className = 'status' + (ready(matched) ? '' : ' no');
  $('purgeZone').disabled = $('purgeUrl').disabled = !ready(matched);
  const canAdd = !!Bunny.validDomain(currentHost) && !exact;
  $('quickAdd').classList.toggle('hidden', !canAdd || !keys.length);
  $('quickAdd').textContent = matched ? 'Add exact domain separately' : 'Add current domain to an API key';
  $('noKeys').classList.toggle('hidden', !!keys.length || (!canAdd && !matched));
  const selected = $('selectSite').value;
  $('selectSite').replaceChildren();
  if (!sites.length) option($('selectSite'), '', 'No saved websites');
  for (const site of sites) option($('selectSite'), site.id, site.name + ' — ' + site.domain + ' (' + keyName(site.keyId) + ')');
  if (sites.some(s => s.id === selected)) $('selectSite').value = selected;
  $('purgeSelected').disabled = !ready(sites.find(s => s.id === $('selectSite').value));
}
function quickState() {
  const manual = $('zonePicker').classList.contains('hidden') || $('quickZone').value === 'manual';
  $('manualZone').classList.toggle('hidden', !manual);
  $('quickZoneId').required = manual;
  $('quickZoneId').disabled = !manual;
  const zone = manual ? $('quickZoneId').value.trim() : $('quickZone').value;
  $('findZones').disabled = lookupRunning || saving || !$('quickKey').value;
  $('saveQuick').disabled = saving || lookupRunning || !$('quickKey').value || !Bunny.validZone(zone);
  $('saveQuick').textContent = saving ? 'Saving…' : 'Save domain';
  $('quickKey').disabled = saving;
  $('closeQuick').disabled = saving;
}
function resetLookup() {
  lookupToken++; lookupRunning = false;
  $('zonePicker').classList.add('hidden'); $('quickZone').replaceChildren(); $('quickZoneId').value = '';
  $('lookupStatus').textContent = 'Choose a key to look up its Pull Zones.'; quickState();
}
async function findZones() {
  resetLookup();
  const keyId = $('quickKey').value, token = lookupToken;
  if (!keyId) return;
  lookupRunning = true; $('lookupStatus').textContent = 'Checking registered hostnames…'; quickState();
  try {
    const { zones } = await Bunny.message({ type: 'LIST_ZONES', keyId });
    if (token !== lookupToken || keyId !== $('quickKey').value) return;
    const matches = zones.filter(z => z.hostnames.includes(currentHost));
    const others = zones.filter(z => !z.hostnames.includes(currentHost));
    if (zones.length) {
      $('zonePicker').classList.remove('hidden');
      option($('quickZone'), '', 'Choose a Pull Zone');
      for (const zone of [...matches, ...others]) option($('quickZone'), zone.id, (matches.includes(zone) ? '✓ Hostname match · ' : '') + zone.name + ' (' + zone.id + ')');
      option($('quickZone'), 'manual', 'Enter zone ID manually');
      if (matches.length === 1) $('quickZone').value = matches[0].id;
      $('lookupStatus').textContent = matches.length === 1
        ? 'Matching Pull Zone found. Confirm and save.'
        : matches.length > 1
        ? 'Multiple zones list this hostname. Choose the correct one.'
        : 'No registered hostname match. Choose the correct zone yourself, or enter its ID.';
    } else $('lookupStatus').textContent = 'No Pull Zones returned. Enter a zone ID manually.';
  } catch (err) {
    if (token === lookupToken) $('lookupStatus').textContent = err.message;
  } finally {
    if (token === lookupToken) { lookupRunning = false; quickState(); }
  }
}
function closeQuick() {
  resetLookup(); $('quickForm').classList.add('hidden');
  render();
}
function openQuick() {
  $('quickForm').reset(); $('quickKey').replaceChildren();
  option($('quickKey'), '', 'Choose a saved API key');
  for (const key of keys) option($('quickKey'), key.id, key.name);
  if (ready(matched)) $('quickKey').value = matched.keyId;
  else if (keys.length === 1) $('quickKey').value = keys[0].id;
  $('quickName').value = currentHost; $('addDomain').textContent = currentHost;
  $('quickAdd').classList.add('hidden'); $('quickForm').classList.remove('hidden');
  findZones();
}
$('quickAdd').onclick = openQuick;
$('closeQuick').onclick = closeQuick;
$('quickKey').onchange = findZones;
$('findZones').onclick = findZones;
$('quickZone').onchange = quickState;
$('quickZoneId').oninput = quickState;
$('quickForm').onsubmit = async e => {
  e.preventDefault();
  if (saving || lookupRunning) return;
  const manual = $('zonePicker').classList.contains('hidden') || $('quickZone').value === 'manual';
  const zoneId = manual ? $('quickZoneId').value.trim() : $('quickZone').value;
  saving = true; quickState();
  try {
    const data = await Bunny.message({ type: 'SAVE_SITES', sites: [{
      name: $('quickName').value, domain: currentHost, zoneId,
      keyId: $('quickKey').value, subdomains: $('quickSubdomains').checked
    }] });
    ({ sites, keys } = data); closeQuick(); notice('✓ ' + currentHost + ' saved. You can now purge it using the linked API key.');
  } catch (err) { notice(err.message, true); }
  finally { saving = false; quickState(); }
};
$('purgeZone').onclick = () => run($('purgeZone'), matched, 'zone');
$('purgeUrl').onclick = () => run($('purgeUrl'), matched, 'url', activeUrl);
$('selectSite').onchange = () => { $('purgeSelected').disabled = !ready(sites.find(s => s.id === $('selectSite').value)); };
$('purgeSelected').onclick = () => run($('purgeSelected'), sites.find(s => s.id === $('selectSite').value), 'zone');
$('shortcuts').onclick = async e => { e.preventDefault(); await chrome.tabs.create({ url: 'chrome://extensions/shortcuts' }); };
(async () => {
  ({ sites, keys } = await Bunny.data());
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  activeUrl = tab?.url || ''; currentHost = Bunny.hostForUrl(activeUrl);
  render();
})().catch(err => notice(err.message, true));
