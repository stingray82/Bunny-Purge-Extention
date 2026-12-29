# Bunny Purge — Chrome extension (v1.1.0)

Clear bunny.net CDN Pull Zones for multiple websites. Save each API key once and assign as many domains and Pull Zones to it as needed.

## Update an existing installation

1. Keep your existing unpacked extension folder and make a backup of its files (not a fresh extension installation).
2. Unzip the new archive and replace the files in the **same folder** you originally loaded in Chrome, keeping `manifest.json` at the folder root.
3. Open `chrome://extensions` and click **Reload** on Bunny Purge. Do not remove the old extension first.
4. Open **Manage sites & keys**. Existing websites, IDs, domain-matching settings, API keys and purge history migrate automatically. Identical API keys become one reusable profile, initially named after the first website using that key. Rename it in Settings if you like.

If you load the extension from a different folder or remove it first, Chrome may create a new extension identity or discard the old local storage.

## First-time install

1. Unzip the archive into a permanent folder.
2. Visit `chrome://extensions`, switch on **Developer mode**, and select **Load unpacked**.
3. Select the unzipped folder containing `manifest.json`.
4. Pin **Bunny Purge** to your Chrome toolbar and open **Manage sites & keys**.

## Managing keys and domains

- **API keys:** Save a named Bunny account or scoped API key once. Rename or rotate it in Settings; every assigned website uses the updated key. To remove a key, reassign or remove its websites first.
- **Import domains from Bunny:** Select a saved key, then **Load domains**. The extension reads the key's Pull Zones and their registered hostnames from Bunny. Filter the list, select individual domains or use **Select visible**, and click **Add selected domains**. Already saved hostnames cannot be imported again. If a domain appears on multiple zones, explicitly choose the right zone and tick it. Imported hosts initially match exactly, avoiding automatic assignment of unlisted subdomains.
- **Add manually:** Choose a saved key and enter the website's domain and Pull Zone ID. This also works when the key lacks permission to read Pull Zones, or when the site isn't a registered hostname in Bunny.
- **Add as you browse:** Visit an unconfigured domain, click the toolbar icon, then **Add current domain to an API key**. Choose a key (auto-selected if only one is saved), and the extension looks for the exact hostname in its Pull Zones. A unique match is preselected. For multiple or no matches, choose a zone yourself or enter the ID manually. Save the domain without leaving the page. If a parent domain already matches the page, **Add exact domain separately** lets you configure the specific hostname.
- **Saved websites:** Filter by API key, edit a website to reassign its key or zone, or remove it without deleting its shared key.

The importer and quick-add create only local extension settings. They do not modify Bunny's actual DNS, hostname or CDN configuration.

## Purging

- Open a configured site and click the icon to purge its entire zone or the current page URL. Or select any saved website to purge its full zone.
- Press **Ctrl+Shift+9** (Mac: **Command+Shift+9**) to purge the matched site's entire zone. Configure or resolve shortcut conflicts at `chrome://extensions/shortcuts`.
- A full-zone purge affects every domain sharing that Pull Zone, even if only one domain is selected.

## Bunny API

- Discovery: `GET https://api.bunny.net/pullzone?page=1&perPage=1000` (additional pages if needed; requires Pull Zone read access).
- Full zone: `POST https://api.bunny.net/pullzone/{id}/purgeCache`
- Exact page URL: `POST https://api.bunny.net/purge?url={encoded_url}&async=false`
- Authentication: `AccessKey` request header containing the selected Bunny API key. Scoped keys need appropriate permissions and access to the relevant Pull Zones for the actions you use. See [Bunny API documentation](https://bunny.net/docs/api-reference/core/pull-zone/list-pull-zones).

## Security and behavior

- Credentials are saved in **chrome.storage.local**, not synced or encrypted with a separate passphrase. Anyone with access to the Chrome profile or extension data may be able to retrieve them.
- Requests go directly to `api.bunny.net`; no third-party service, backend, tracking or analytics. No new extension permissions are required.
- Saved domains match exact hostnames or subdomains if enabled. The longest matching domain wins. A domain can have only one saved website mapping, preventing ambiguous key selection.
- The popup confirms purges. The keyboard shortcut directly triggers a full-zone purge with a system notification; it never falls back to an unrelated site.
- URL purges are restricted to matching configured websites and URL fragments are removed.
- After full-zone purges, the origin can see temporary additional load as caches refill.
- Chrome notification display varies with OS/Chrome settings.

## Limitations

- Handles Bunny CDN / Pull Zones, not Bunny Stream or Storage cache management.
- Discovery shows the hostnames reported by Bunny's Pull Zone API. It cannot infer the correct zone for an unlisted website; manual assignment is available. Verify manual assignments before purging.
- Saving a key or a manually entered mapping does not verify that it has purge access. Bunny will return an API error if a purge is unauthorized.
- All files are plain HTML, CSS and JavaScript; no build step or external libraries.
