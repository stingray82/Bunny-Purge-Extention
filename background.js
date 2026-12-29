importScripts('shared.js');

const MAX_LOGS = 40;
const busy = new Set();
let storageQueue = Promise.resolve();

// Serialise migration and edits from every extension window to avoid losing changes.
function withStorage(task) {
  const result = storageQueue.then(task);
  storageQueue = result.catch(() => {});
  return result;
}

async function readData() {
  const data = await chrome.storage.local.get({ keys: [], sites: [], history: [] });
  let changed = false;
  // v1 stored the account key on each site. Migrate in-place, preserving IDs,
  // domain matching, zone IDs and purge history. Duplicate secrets share a profile.
  for (const site of data.sites) {
    if (!Object.prototype.hasOwnProperty.call(site, 'apiKey')) continue;
    const secret = typeof site.apiKey === 'string' ? site.apiKey.trim() : '';
    if (secret) {
      let profile = data.keys.find(key => key.apiKey === secret);
      if (!profile) {
        profile = { id: crypto.randomUUID(), name: site.name || site.domain || 'Imported key', apiKey: secret };
        data.keys.push(profile);
      }
      site.keyId = profile.id;
    }
    delete site.apiKey;
    changed = true;
  }
  if (changed) await chrome.storage.local.set({ keys: data.keys, sites: data.sites });
  return data;
}

function publicData(data) {
  // Never put key material in popup or options page responses.
  return { ok: true, sites: data.sites, keys: data.keys.map(({ id, name }) => ({ id, name })), history: data.history };
}

function getKey(data, id) {
  const key = data.keys.find(k => k.id === id);
  if (!key?.apiKey?.trim()) throw new Error('Choose a saved API key in Settings.');
  return key;
}
const tidy = (value, max = 80) => String(value ?? '').trim().slice(0, max);

async function updateData(message) {
  const data = await readData();
  const { keys, sites } = data;
  let savedId;
  switch (message.type) {
    case 'SAVE_KEY': {
      const old = message.id ? getKey(data, message.id) : null;
      const name = tidy(message.name);
      const apiKey = String(message.apiKey || '').trim() || old?.apiKey;
      if (!name || !apiKey) throw new Error('Enter a key label and Bunny API key.');
      if (keys.some(k => k.id !== old?.id && k.apiKey === apiKey)) throw new Error('This API key is already saved. Select its existing profile instead.');
      savedId = old?.id || crypto.randomUUID();
      const key = { id: savedId, name, apiKey };
      if (old) keys[keys.indexOf(old)] = key; else keys.push(key);
      break;
    }
    case 'REMOVE_KEY': {
      getKey(data, message.id);
      if (sites.some(s => s.keyId === message.id)) throw new Error('Reassign or remove this key’s websites before deleting it.');
      data.keys = keys.filter(k => k.id !== message.id);
      break;
    }
    case 'SAVE_SITES': {
      if (!Array.isArray(message.sites) || !message.sites.length) throw new Error('Select at least one website.');
      // Validate the entire batch before committing; never replace an existing domain silently.
      const next = [...sites];
      for (const input of message.sites) {
        const old = input.id ? next.find(s => s.id === input.id) : null;
        if (input.id && !old) throw new Error('This website no longer exists.');
        const domain = Bunny.validDomain(input.domain);
        const zoneId = String(input.zoneId ?? '').trim();
        const name = tidy(input.name);
        if (!domain) throw new Error('Enter a valid website domain.');
        if (!Bunny.validZone(zoneId)) throw new Error('Enter a valid positive Pull Zone ID.');
        if (!name) throw new Error('Enter a site label.');
        getKey(data, input.keyId);
        if (next.some(s => s.id !== old?.id && Bunny.normalHost(s.domain) === domain))
          throw new Error(domain + ' is already saved. Edit the existing website to change its key or zone.');
        savedId = old?.id || crypto.randomUUID();
        const site = { id: savedId, name, domain, zoneId, keyId: input.keyId, subdomains: input.subdomains === true };
        if (old) next[next.indexOf(old)] = site; else next.push(site);
      }
      data.sites = next;
      break;
    }
    case 'REMOVE_SITE':
      data.sites = sites.filter(s => s.id !== message.id);
      break;
    case 'CLEAR_HISTORY':
      data.history = [];
      await chrome.storage.local.set({ history: [] });
      return publicData(data);
    default: throw new Error('Unknown request.');
  }
  await chrome.storage.local.set({ keys: data.keys, sites: data.sites });
  return { ...publicData(data), savedId };
}

async function logPurge(entry) {
  return withStorage(async () => {
    const { history = [] } = await chrome.storage.local.get('history');
    await chrome.storage.local.set({ history: [{ ...entry, date: Date.now() }, ...history].slice(0, MAX_LOGS) });
  });
}

async function notify(title, message) {
  try {
    await chrome.notifications.create({ type: 'basic', iconUrl: 'icons/icon128.png', title, message });
  } catch (err) { console.warn('Notification unavailable', err); }
}

async function listZones(keyId) {
  const key = getKey(await withStorage(readData), keyId);
  const zones = [];
  // Bunny supports a paginated Items response and a legacy plain array.
  for (let page = 1; ; page++) {
    const query = new URLSearchParams({ page: String(page), perPage: '1000' });
    const response = await fetch('https://api.bunny.net/pullzone?' + query, {
      method: 'GET', headers: { AccessKey: key.apiKey.trim(), Accept: 'application/json' },
      signal: AbortSignal.timeout(30000), redirect: 'error'
    });
    if (!response.ok) throw new Error('Could not load Pull Zones (Bunny API ' + response.status + '). Check the key and its Pull Zone read permissions. You can still enter a zone ID manually.');
    const body = await response.json();
    const items = Array.isArray(body) ? body : body?.Items;
    if (!Array.isArray(items)) throw new Error('Unexpected Pull Zone list from Bunny.');
    for (const item of items) {
      const id = String(item?.Id ?? '');
      if (!Bunny.validZone(id)) continue;
      const hostnames = [...new Set((Array.isArray(item.Hostnames) ? item.Hostnames : [])
        .map(h => Bunny.validDomain(typeof h === 'string' ? h : h?.Value)).filter(Boolean))];
      zones.push({ id, name: tidy(item.Name) || 'Zone ' + id, hostnames });
    }
    if (Array.isArray(body) || !body.HasMoreItems) break;
    if (!items.length || page >= 1000) throw new Error('Bunny returned an incomplete Pull Zone list. Try again or enter a zone ID manually.');
  }
  return { ok: true, zones };
}

async function purge(siteId, mode, pageUrl) {
  const data = await withStorage(readData);
  const site = data.sites.find(s => s.id === siteId);
  if (!site) throw new Error('This saved site no longer exists.');
  const key = getKey(data, site.keyId);
  if (mode !== 'zone' && mode !== 'url') throw new Error('Unknown purge mode.');
  if (mode === 'zone' && !Bunny.validZone(site.zoneId)) throw new Error('Enter a valid Pull Zone ID.');
  if (mode === 'url') {
    let parsed;
    try { parsed = new URL(pageUrl); } catch { throw new Error('Invalid page URL.'); }
    if (!['https:', 'http:'].includes(parsed.protocol) || Bunny.match(data.sites, pageUrl)?.id !== site.id)
      throw new Error('Page URL does not match this saved website.');
    parsed.hash = '';
    pageUrl = parsed.toString();
  }
  const busyKey = mode === 'zone' ? key.id + ':zone:' + site.zoneId : key.id + ':url:' + pageUrl;
  if (busy.has(busyKey)) throw new Error('A purge is already running for this zone or URL.');
  busy.add(busyKey);
  try {
    const endpoint = mode === 'zone'
      ? 'https://api.bunny.net/pullzone/' + site.zoneId + '/purgeCache'
      : 'https://api.bunny.net/purge?' + new URLSearchParams({ url: pageUrl, async: 'false' });
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        AccessKey: key.apiKey.trim(), Accept: 'application/json',
        ...(mode === 'zone' ? { 'Content-Type': 'application/json' } : {})
      },
      ...(mode === 'zone' ? { body: '{}' } : {}),
      signal: AbortSignal.timeout(30000), redirect: 'error'
    });
    if (!response.ok) throw new Error('Bunny API returned ' + response.status + '. Check your API key permissions and Pull Zone.');
    await logPurge({ site: site.name, mode, url: mode === 'url' ? pageUrl : '', ok: true });
    return { ok: true, site: site.name };
  } catch (error) {
    await logPurge({ site: site.name, mode, url: mode === 'url' ? pageUrl : '', ok: false, error: String(error.message) });
    throw error;
  } finally { busy.delete(busyKey); }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id || !message?.type) return false;
  let result;
  switch (message.type) {
    case 'GET_DATA': result = withStorage(async () => publicData(await readData())); break;
    case 'SAVE_KEY': case 'REMOVE_KEY': case 'SAVE_SITES': case 'REMOVE_SITE': case 'CLEAR_HISTORY':
      result = withStorage(() => updateData(message)); break;
    case 'LIST_ZONES': result = listZones(message.keyId); break;
    case 'PURGE': result = purge(message.siteId, message.mode, message.pageUrl); break;
    default: return false;
  }
  result.then(sendResponse).catch(error => sendResponse({ ok: false, error: error.message }));
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  withStorage(readData).catch(err => console.warn('Website migration failed', err));
});

chrome.commands.onCommand.addListener(async command => {
  if (command !== 'purge-current-site') return;
  try {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    const { sites } = await withStorage(readData);
    const site = Bunny.match(sites, tab?.url || '');
    if (!site) { await notify('Bunny Purge', 'This page does not match a saved site.'); return; }
    await purge(site.id, 'zone');
    await notify('Bunny Purge — success', 'Purged ' + site.name + '’s entire Pull Zone.');
  } catch (error) { await notify('Bunny Purge — failed', error.message); }
});
