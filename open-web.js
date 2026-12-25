// The open agentic web, as a sky: every site on the Open Agentic Web Challenge's list of agentic websites
// (docs/agentic_websites.md in cognizant-ai-labs/agentic-web), read from this browser just now. For each one:
// whether its agent-manifest.json can be read from another site (which is how another site's agents find it
// and call it), what it says can be called there, and which other sites on the list it says it calls (its
// allowed_peers). Those last are the ties between the stars. The list is read whole, a few sites at a time
// (12-25: it had grown to 321; asked all at once, a browser keeps most of them waiting and slow ones look as if
// they gave no answer. Thanks to Eddy of Guild Street, who saw it). Nothing is kept anywhere; nothing is sent but
// the reads. Any agent can ask for the same through the page's open_web_sky tool.
// Concept, aesthetics and layout: Helen AphroIcy.


export const LIST_RAW = "https://raw.githubusercontent.com/cognizant-ai-labs/agentic-web/main/docs/agentic_websites.md";
export const LIST_PAGE = "https://github.com/cognizant-ai-labs/agentic-web/blob/main/docs/agentic_websites.md";
export const AT_ONCE = 16;   // sites read side by side
const cut = (s, n) => (String(s || "").length > n ? String(s).slice(0, n - 1) + "…" : String(s || ""));
// the list's cells are markdown: links, code and emphasis are read as their plain words
const plain = (s) => String(s || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*_]/g, "").replace(/\s+/g, " ").trim();
const linkOf = (s) => (String(s || "").match(/\((https?:\/\/[^)\s]+)\)/) || String(s || "").match(/(https?:\/\/\S+)/) || [])[1] || "";
// the same site, however its address is written: origin and path, without a trailing slash or a file at the end
export const siteKey = (u) => { try { const x = new URL(u); return (x.origin + x.pathname).replace(/\/[^/]*\.(json|html?)$/i, "").replace(/\/+$/, "").toLowerCase(); } catch { return ""; } };

/**
 * The rows of the list's table.
 *
 * :param md: The markdown of docs/agentic_websites.md.
 * :return: [{url, name, description, team, agent}], every row, in the list's order.
 */
export function parseList(md) {
  const rows = [];
  for (const line of String(md || "").split("\n")) {
    const t = line.trim();
    if (!t.startsWith("|") || /^\|\s*-/.test(t) || /^\|\s*URL\s*\|/i.test(t)) continue;
    const cells = t.replace(/^\|/, "").replace(/\|\s*$/, "").split("|").map((c) => c.trim());
    if (cells.length < 5) continue;
    const url = linkOf(cells[0]) || plain(cells[0]);
    if (!/^https:\/\//.test(url)) continue;
    // a description may itself hold a "|": the cells between the name and the last two are all its words
    const desc = cells.slice(2, cells.length - 2).join(" | ");
    rows.push({ url, name: cut(plain(cells[1]), 60) || new URL(url).host, description: cut(plain(desc), 400), team: cut(plain(cells[cells.length - 2]).replace(/^-$/, ""), 60), agent: linkOf(cells[cells.length - 1]) });
  }
  return rows;
}

/**
 * Go through a list a few at a time, so each read starts its own clock only when its turn comes.
 *
 * :param list: What to go through.
 * :param work: (item, index) => a promise.
 * :param n: How many at once.
 * :return: The results, in the list's order.
 */
export async function inTurns(list, work, n = AT_ONCE) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(n, list.length)) }, async () => {
    while (next < list.length) { const i = next++; out[i] = await work(list[i], i); }
  }));
  return out;
}

/** A site's agent card, from its published manifest; its words are its own claims. */
export async function cardOf(base, fetchImpl = fetch) {
  const url = base.replace(/\/$/, "") + "/agent-manifest.json";
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 6000) : 0;
  try {
    const res = await fetchImpl(url, { credentials: "omit", signal: ctl?.signal });
    if (!res.ok) return { base, ok: false, reason: `manifest answered ${res.status}` };
    const m = await res.json();
    return {
      base: base.replace(/\/$/, ""),
      ok: true,
      brand: cut(m.brand, 60),
      networks: (m.networks || []).slice(0, 4).map((n) => ({ name: cut(n.name, 60), description: cut(n.description, 300), tags: (n.tags || []).slice(0, 12).map((t) => cut(t, 40)), samples: (n.sample_queries || []).slice(0, 6).map((q) => cut(q, 160)),
        // where its network definition can be read, as the manifest gives it (relative to the site)
        file: (() => { try { return typeof n.hocon === "string" ? new URL(n.hocon, base.replace(/\/$/, "") + "/").href : null; } catch { return null; } })() })),
      tools: (m.actions?.agentTools || []).slice(0, 12).map((t) => cut(t, 60)),
      peers: m.peer_policy?.mode === "open" ? "open" : "closed",
      // the other sites it says it calls (its allowed_peers): how the open web is tied together
      asks: (Array.isArray(m.allowed_peers) ? m.allowed_peers : []).slice(0, 24).map((p) => cut(p, 200)),
    };
  } catch (err) {
    return { base, ok: false, reason: err?.name === "AbortError" ? "no answer in 6 seconds" : "could not be read (it may not allow cross-site reads)" };
  } finally {
    clearTimeout(timer);
  }
}

let kept = null;   // {at, result}: read again after ten minutes

/**
 * The ties: a site that names another site on the list among the peers it calls. A peer named by its origin
 * alone allows every site on that origin; one named deeper than a listed address is that site.
 *
 * :param sites: [{name, url, calls: [addresses]}].
 * :return: {sites: the same sites with asks and askedBy (names) in place of calls, ties: [{from, to}] (addresses)}.
 */
export function tieSites(sites) {
  const keys = sites.map((s) => siteKey(s.url)), byKey = new Map(sites.map((s, i) => [keys[i], s]));
  const findAll = (p) => {
    const k = siteKey(p);
    if (!k) return [];
    if (byKey.has(k)) return [byKey.get(k)];
    const under = sites.filter((s, i) => keys[i].startsWith(k + "/"));
    return under.length ? under : sites.filter((s, i) => k.startsWith(keys[i] + "/"));
  };
  const ties = [], by = new Map(sites.map((s) => [s, []]));
  for (const s of sites) {
    const met = new Set([s]);
    s.asks = [];
    for (const p of s.calls || []) for (const t of findAll(p)) if (!met.has(t)) { met.add(t); s.asks.push(t.name); by.get(t).push(s.name); ties.push({ from: s.url, to: t.url }); }
    delete s.calls;
  }
  for (const s of sites) s.askedBy = by.get(s);
  return { sites, ties };
}

/**
 * Read the open agentic web now: the whole list, then each site's manifest, sixteen at a time.
 *
 * :param args: {fresh}: true to read again even if a reading under ten minutes old is kept.
 * :param opts: {fetchImpl, self (this site's base), copy (a list this site kept, [{url, name, description, team}], for when the
 *     list itself can't be reached), onList(rows): the list as read, onSite(site): each site as its manifest answers, atOnce, now}.
 * :return: {ok, type, checked, listed (rows on the list), total (sites read), readable, ties, sites: [{name, url, team, description,
 *     readable, ms, networks, tools, asks, askedBy, reason}], here, sources, note}.
 */
export async function readOpenWeb({ fresh = false } = {}, { fetchImpl = fetch, self = new URL("./", import.meta.url).href, copy = null, onList = null, onSite = null, atOnce = AT_ONCE, now = () => Date.now() } = {}) {
  if (!fresh && kept && now() - kept.at < 10 * 60e3 && !onSite) return kept.result;
  let list = [], listOk = true;
  try {
    const r = await withTimeout(fetchImpl, LIST_RAW, 8000);
    if (!r.ok) throw new Error(String(r.status));
    list = parseList(await r.text());
    if (!list.length) throw new Error("empty");
  } catch {
    // the list could not be read: the copy this site kept stands in, else the sites it already knows (agent-directory.json)
    listOk = false;
    if (copy?.length) list = copy.map((s) => ({ url: s.url, name: s.name, description: s.description || "", team: s.team || "", agent: s.agent || "" }));
    else try {
      const d = await (await withTimeout(fetchImpl, new URL("agent-directory.json", self).href, 6000)).json();
      list = (d.sites || []).filter((s) => s.from === "agentic_websites.md").map((s) => ({ url: s.base, name: new URL(s.base).host, description: "", team: "", agent: "" }));
    } catch { list = []; }
  }
  const here = siteKey(self);
  onList?.(list);
  const sites = await inTurns(list, async (e, i) => {
    const t0 = now();
    const c = await cardOf(e.url.replace(/\/+$/, ""), fetchImpl);
    const s = {
      name: e.name, url: e.url, team: e.team, description: e.description, agent: e.agent,
      readable: !!c.ok, ms: c.ok ? Math.max(1, Math.round(now() - t0)) : null,
      networks: c.ok ? c.networks.map((n) => n.name).filter(Boolean) : [],
      tools: c.ok ? c.tools : [],
      calls: c.ok ? (c.asks || []) : [],
      ...(c.ok ? {} : { reason: c.reason }),
      here: siteKey(e.url) === here,
      i,
    };
    onSite?.(s);
    return s;
  }, atOnce);
  const { sites: tied, ties } = tieSites(sites);
  const result = {
    ok: tied.length > 0,
    type: "holovessel.open-web-sky/v1",
    checked: new Date(now()).toISOString(),
    listed: list.length,
    total: tied.length,
    readable: tied.filter((s) => s.readable).length,
    ties: ties.length,
    tiesList: ties,
    sites: tied,
    listRead: listOk,
    sources: [
      { mark: "●", name: "Open Agentic Web Challenge: docs/agentic_websites.md", link: LIST_PAGE },
      { mark: "○", name: "Each site's own agent-manifest.json, read just now from this browser" },
    ],
    note: (listOk ? "" : "The list could not be read just now; these are the sites from it that Holovessel already knew. ")
      + "Readable means another site can read the site's agent-manifest.json across origins, which is how agents find it. Descriptions are each site's own words (○). Ties are the peers each site names in its allowed_peers.",
  };
  kept = { at: now(), result };
  return result;
}

function withTimeout(fetchImpl, url, ms) {
  const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), ms) : 0;
  return fetchImpl(url, { credentials: "omit", cache: "no-store", signal: ctl?.signal }).finally(() => clearTimeout(timer));
}

const said = (t) => new Set((String(t || "").toLowerCase().match(/[a-z0-9]{3,}|[\u4e00-\u9fff]{2,}/g) || []).map((w) => w.replace(/([^s])s$/, "$1")));
/**
 * A reading an agent can take in at once: the counts, whole, and the sites asked about (or the most tied), in short.
 *
 * :param r: What readOpenWeb gives (or the same, kept).
 * :param q: {about: words the sites should share, limit: how many sites, 24 when not said, 400 at most}.
 * :return: The reading with sites cut to the ones asked for, shown and matching (how many share a word), and no tiesList.
 */
export function skyView(r, { about = "", limit = 24 } = {}) {
  if (!r?.ok) return r;
  const want = said(about), n = Math.max(1, Math.min(400, Number(limit) || 24));
  const tied = (s) => (s.asks?.length || 0) + (s.askedBy?.length || 0) + (s.readable ? 0.5 : 0);
  const scored = r.sites.map((s) => {
    if (!want.size) return { s, k: 1 };
    const name = said(`${s.name} ${(s.networks || []).join(" ")}`), words = said(`${s.description} ${(s.tags || []).join(" ")} ${s.region || ""}`);
    let k = 0;
    for (const w of want) k += name.has(w) ? 2 : words.has(w) ? 1 : 0;
    return { s, k };
  }).filter((x) => x.k > 0).sort((a, b) => b.k - a.k || tied(b.s) - tied(a.s));
  const { tiesList, sites, ...rest } = r;
  return { ...rest, ...(want.size ? { about: [...want].join(" "), matching: scored.length } : {}), shown: Math.min(n, scored.length),
    sites: scored.slice(0, n).map(({ s }) => ({ name: s.name, url: s.url, ...(s.team ? { team: s.team } : {}), ...(s.region ? { region: s.region } : {}), description: cut(s.description, 180), readable: s.readable, networks: (s.networks || []).slice(0, 3),
      asks: (s.asks || []).slice(0, 6), askedBy: (s.askedBy || []).slice(0, 6), ...(s.reason ? { reason: s.reason } : {}) })),
    ...(scored.length > n ? { more: `${scored.length - n} more: ask again with a larger limit, or with about` } : {}) };
}

/** The tool as agents see it (front agent and WebMCP). */
export const OPEN_WEB_SKY = {
  name: "open_web_sky",
  description: "The Open Agentic Web Challenge's list, whole: how many sites, how many can be read, which call which, and those about what you name, in their own words. Changes nothing.",
  effect: "read",
  inputSchema: { type: "object", additionalProperties: false, properties: {
    about: { type: "string", maxLength: 120, description: "English words, as flight refund." },
    fresh: { type: "boolean", description: "Read again now." },
  } },
};
