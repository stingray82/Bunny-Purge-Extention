const Bunny = {
  async data() { return Bunny.message({ type: 'GET_DATA' }); },
  hostForUrl(value) {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol)
        ? url.hostname.toLowerCase().replace(/\.$/, '') : '';
    } catch { return ''; }
  },
  normalHost(value) {
    if (typeof value !== 'string') return '';
    const raw = value.trim();
    if (!raw) return '';
    return Bunny.hostForUrl(raw.includes('://') ? raw : 'https://' + raw);
  },
  validDomain(value) {
    const host = Bunny.normalHost(value);
    return host.length <= 253 && host.includes('.') &&
      host.split('.').every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label)) ? host : '';
  },
  validZone(value) { return /^[1-9]\d*$/.test(String(value)); },
  match(sites, url) {
    const host = Bunny.hostForUrl(url);
    if (!host) return null;
    return [...sites].filter(site => {
      const domain = Bunny.normalHost(site.domain);
      return domain && (host === domain || (site.subdomains !== false && host.endsWith('.' + domain)));
    }).sort((a, b) => Bunny.normalHost(b.domain).length - Bunny.normalHost(a.domain).length)[0] || null;
  },
  async message(request) {
    const result = await chrome.runtime.sendMessage(request);
    if (!result?.ok) throw new Error(result?.error || 'Request failed');
    return result;
  },
  formatDate(ts) { return new Date(ts).toLocaleString(); }
};
