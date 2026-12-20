import { CFG } from "../config.js";
import { mountPlannerButton, setPlannerButtonLabel } from "../ui/planner-toolbar.js";
import { cachedFetch, gmCancel, gmGet, gmJsonGet } from "../utils/http.js";
import { _escHtml, esc } from "../utils/html.js";
import { decodeGeometry, mvtDecode } from "../utils/mvt.js";
import {
	createRouteIndex,
	haversine,
	longestGap,
	measureRoute,
	routeParts,
	routePasses,
	routeSignature,
	routeTiles,
	sliceRoute,
} from "../utils/route-geometry.js";
import { _dwGetRouteModel } from "../utils/route-model.js";
import {
	abbreviate, climbLabel, climbTopLabel, creekCrossings, findClimbs, trackSections,
} from "../utils/route-features.js";
import { resampleRoute } from "../utils/route-profile.js";
import { fetchRouteElevations } from "./route-elevation.js";
import { sampleClimbProfile } from "../lidar/route-heights.js";

/* -- POIs along the planned route ---------------------------------------
 * The planner-toolbar button reads dynamic.watch's route, loads the z14
 * OpenMapTiles vector tiles (OpenFreeMap: keyless, CDN-cached) covering a
 * corridor around it, and pins useful stops — water, toilets, food, shops,
 * views, shelter — with their distance along the route. The same tiles and
 * an elevation profile give course features on the route itself (climbs,
 * creek crossings, named track sections). Each can be added to the plan as a
 * named waypoint, which dynamic.watch exports to the watch's Up Ahead list
 * once the route is saved.
 */

export const POI_CATEGORIES = [
	{ id: "climb", label: "Climbs", icon: "fa-line-chart", color: "#d84315", types: ["climb"] },
	{ id: "climbtop", label: "Climb tops", icon: "fa-flag", color: "#6a1b9a", types: ["climb_top"] },
	{ id: "creek", label: "Creek crossings", glyph: "≈", color: "#0277bd", types: ["creek_crossing"] },
	{ id: "track", label: "Track sections", icon: "fa-road", color: "#6d4c41", types: ["track_section"] },
	{ id: "water", label: "Water", icon: "fa-tint", color: "#1e88e5",
		types: ["drinking_water", "water_point", "water_tap", "spring"] },
	{ id: "toilets", label: "Toilets", glyph: "WC", color: "#5d4037",
		types: ["toilets"] },
	{ id: "food", label: "Food & drink", icon: "fa-coffee", color: "#ef6c00",
		types: ["cafe", "restaurant", "fast_food", "pub", "bar", "biergarten", "ice_cream", "food_court"] },
	{ id: "shop", label: "Shops & fuel", icon: "fa-shopping-cart", color: "#2e7d32",
		types: ["supermarket", "convenience", "bakery", "greengrocer", "deli", "fuel"] },
	{ id: "views", label: "Views & peaks", icon: "fa-binoculars", color: "#7b1fa2",
		types: ["viewpoint", "peak", "volcano"] },
	{ id: "shelter", label: "Shelter & camping", icon: "fa-home", color: "#455a64",
		types: ["shelter", "alpine_hut", "wilderness_hut", "camp_site"] },
	{ id: "parking", label: "Car parks & picnic", glyph: "P", color: "#546e7a",
		types: ["parking", "picnic_site"] },
	{ id: "medical", label: "Medical", icon: "fa-medkit", color: "#c62828",
		types: ["pharmacy", "hospital", "defibrillator"] },
	{ id: "bike", label: "Bike", icon: "fa-wrench", color: "#00838f",
		types: ["bicycle_repair_station", "bicycle"] },
	// Queensland only; hidden until switched on in the list.
	{ id: "marks", label: "Survey marks", glyph: "△", color: "#15803d",
		types: ["survey_mark"], defaultHidden: true },
];

const CATEGORY = Object.fromEntries(POI_CATEGORIES.map((c) => [c.id, c]));
const CATEGORY_BY_TYPE = new Map(
	POI_CATEGORIES.flatMap((c) => c.types.map((type) => [type, c.id])));

const TYPE_LABELS = {
	drinking_water: "Drinking water", water_point: "Water point", water_tap: "Water tap",
	spring: "Spring", toilets: "Toilets", cafe: "Café", restaurant: "Restaurant",
	fast_food: "Fast food", pub: "Pub", bar: "Bar", biergarten: "Beer garden",
	ice_cream: "Ice cream", food_court: "Food court", supermarket: "Supermarket",
	convenience: "Convenience store", bakery: "Bakery", greengrocer: "Greengrocer",
	deli: "Deli", fuel: "Fuel station", viewpoint: "Viewpoint", peak: "Peak",
	volcano: "Volcano", shelter: "Shelter", alpine_hut: "Hut", wilderness_hut: "Hut",
	camp_site: "Campsite", pharmacy: "Pharmacy", hospital: "Hospital",
	defibrillator: "Defibrillator", bicycle_repair_station: "Bike repair",
	bicycle: "Bike shop", parking: "Car park", picnic_site: "Picnic area",
	climb: "Climb", climb_top: "Top of climb", creek_crossing: "Creek crossing",
	track_section: "Track or road", survey_mark: "Survey mark",
};
const TYPE_GLYPHS = { peak: "▲", volcano: "▲" };
const COURSE_TYPES = new Set(["climb", "climb_top", "creek_crossing", "track_section"]);
// OpenMapTiles transportation classes in plain words.
const TRACK_KINDS = {
	path: "path", track: "track", minor: "road", service: "road", tertiary: "road",
	secondary: "main road", primary: "main road", trunk: "highway", motorway: "motorway",
};

export const POI_RADIUS_OPTIONS = [50, 100, 250, 500];

// OpenMapTiles `poi` (subclass/class) and `mountain_peak` (class) features.
export function classifyPoi(layerName, props) {
	if (layerName === "mountain_peak") {
		const type = String(props.class || "");
		return type === "peak" || type === "volcano" ? { category: "views", type } : null;
	}
	if (layerName !== "poi") return null;
	const type = String(props.subclass || props.class || "");
	const category = CATEGORY_BY_TYPE.get(type);
	return category ? { category, type } : null;
}

function cleanName(value) {
	return String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
}

const LINE_WATERWAYS = new Set(["river", "stream", "canal"]);

// Decode one z/x/y vector tile into category POIs, bus-stop positions (used
// to drop the many bus shelters tagged amenity=shelter), and waterway and
// named road lines. Lines stay in tile pixels (Int16) so the tile cache stays
// small; tileLines() turns them into [lng, lat].
export function decodePoiTile(buffer, z, x, y) {
	const n = 2 ** z;
	const pois = [], busStops = [], lines = [];
	for (const layer of mvtDecode(buffer)) {
		const water = layer.name === "waterway", road = layer.name === "transportation_name";
		if (layer.name !== "poi" && layer.name !== "mountain_peak" && !water && !road) continue;
		const ext = layer.extent || 4096;
		for (const f of layer.features) {
			const props = {};
			for (let i = 0; i + 1 < f.tags.length; i += 2) {
				props[layer.keys[f.tags[i]]] = layer.values[f.tags[i + 1]];
			}
			if (water || road) {
				const name = cleanName(props.name);
				if (f.type !== 2 || (water && !LINE_WATERWAYS.has(String(props.class))) || (road && !name)) continue;
				for (const line of decodeGeometry(f.geom)) {
					if (line.length > 1) lines.push({ kind: water ? "water" : "road", name, cls: String(props.class || ""), ext, xy: Int16Array.from(line.flat()) });
				}
				continue;
			}
			const busStop = layer.name === "poi" && props.subclass === "bus_stop";
			const kind = busStop ? null : classifyPoi(layer.name, props);
			if (!busStop && !kind) continue;
			const p = decodeGeometry(f.geom)[0]?.[0];
			if (!p) continue;
			const lng = (x + p[0] / ext) / n * 360 - 180;
			const lat = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + p[1] / ext) / n))) * 180 / Math.PI;
			if (busStop) { busStops.push([lng, lat]); continue; }
			const ele = Number(props.ele);
			pois.push({
				...kind, name: cleanName(props.name),
				ele: props.ele != null && Number.isFinite(ele) ? Math.round(ele) : null,
				lng, lat,
			});
		}
	}
	return { pois, busStops, lines, z, x, y };
}

export function tileLines(tile) {
	const n = 2 ** tile.z;
	return (tile.lines || []).map(({ kind, name, cls, ext, xy }) => {
		const line = [];
		for (let i = 0; i + 1 < xy.length; i += 2) {
			line.push([(tile.x + xy[i] / ext) / n * 360 - 180,
				Math.atan(Math.sinh(Math.PI * (1 - 2 * (tile.y + xy[i + 1] / ext) / n))) * 180 / Math.PI]);
		}
		return { kind, name, cls, line };
	});
}

// Course features as list items shaped like POIs (on the route: offset 0).
export function courseFeatures({ route, samples, elevations, lines, metric = true }) {
	const items = [], ids = new Set();
	const baseId = (type, lng, lat) => type + ":" + lat.toFixed(5) + "," + lng.toFixed(5);
	const item = (type, category, at, name, passes, extra) => {
		let id = baseId(type, at.lng, at.lat);
		for (let i = 2; ids.has(id); i++) id = id.replace(/#\d+$/, "") + "#" + i;
		ids.add(id);
		return {
			id, category, type, name, ele: null, lng: at.lng, lat: at.lat,
			passes: passes.map((along) => ({ along, offset: 0 })), along: passes[0], offset: 0, ...extra,
		};
	};
	for (const c of creekCrossings(route, lines.filter((l) => l.kind === "water"))) {
		items.push(item("creek_crossing", "creek", c, c.name, c.passes, { cls: c.cls }));
	}
	for (const t of trackSections(samples, lines.filter((l) => l.kind === "road"))) {
		items.push(item("track_section", "track", t, t.name, [t.along], { cls: t.cls, until: t.to }));
	}
	for (const c of findClimbs(samples, elevations)) {
		const base = samples[c.startIndex], top = samples[c.endIndex];
		items.push(item("climb", "climb", base, climbLabel(c, metric), [c.from], { climb: c, ele: Math.round(c.base) }));
		items.push(item("climb_top", "climbtop", top, climbTopLabel(c, metric), [c.to], { climb: c, ele: Math.round(c.top) }));
	}
	// A lap need not be a multiple of the sample step. The next climb
	// marker may land a few samples away on the same path. Space waypoints
	// on every traversal, but keep each climb's own distances in the list.
	if (items.length) {
		const index = createRouteIndex(route, 1);
		for (const poi of items) {
			const visits = routePasses(index, poi.lng, poi.lat);
			if (visits.length > 1) poi.spacingPasses = visits;
		}
	}
	return items;
}

// Keep POIs within `radius` of the route, merge the copies that appear in
// neighbouring tiles' buffers, and order them by distance along the route.
export function selectRoutePois(tiles, route, radius) {
	const index = createRouteIndex(route, radius);
	const stopCells = new Map();
	const cellKey = (lng, lat) => Math.round(lng * 2000) + "," + Math.round(lat * 2000);
	for (const tile of tiles) {
		for (const stop of tile.busStops || []) {
			const key = cellKey(stop[0], stop[1]);
			if (!stopCells.has(key)) stopCells.set(key, []);
			stopCells.get(key).push(stop);
		}
	}
	const nearBusStop = (poi) => {
		const cx = Math.round(poi.lng * 2000), cy = Math.round(poi.lat * 2000);
		for (let dx = -1; dx <= 1; dx++) {
			for (let dy = -1; dy <= 1; dy++) {
				for (const stop of stopCells.get((cx + dx) + "," + (cy + dy)) || []) {
					if (haversine(stop, [poi.lng, poi.lat]) <= 25) return true;
				}
			}
		}
		return false;
	};
	const seen = new Map(), ids = new Set(), kept = [];
	for (const tile of tiles) {
		for (const poi of tile.pois || []) {
			if (poi.type === "shelter" && nearBusStop(poi)) continue;
			const key = poi.type + "|" + poi.name.toLowerCase();
			const same = seen.get(key) || [];
			if (same.some((q) => haversine([q.lng, q.lat], [poi.lng, poi.lat]) < 15)) continue;
			const passes = routePasses(index, poi.lng, poi.lat);
			if (!passes.length) continue;
			same.push(poi);
			seen.set(key, same);
			let id = poi.type + ":" + poi.lat.toFixed(5) + "," + poi.lng.toFixed(5);
			for (let i = 2; ids.has(id); i++) id = id.replace(/#\d+$/, "") + "#" + i;
			ids.add(id);
			kept.push({
				...poi, id, passes,
				along: passes[0].along,
				offset: Math.min(...passes.map((pass) => pass.offset)),
			});
		}
	}
	return kept.sort((a, b) => a.along - b.along || a.offset - b.offset);
}

export function poiTypeLabel(poi) {
	return TYPE_LABELS[poi.type] || CATEGORY[poi.category]?.label || "Point of interest";
}

// dynamic.watch caps waypoint names (16 characters); watches render plain text.
export function waypointName(poi, maxLength = 16) {
	return waypointLabel(poi, { mode: "name", maxLength });
}

// How POI waypoints are named. dynamic.watch syncs only a waypoint's location
// and name, so the distance has to travel inside the name.
export const NAME_MODES = [
	{ id: "name", label: "Name only" },
	{ id: "km", label: "Distance + name" },
];

const DISTANCE_PREFIX = /^(\d+(?:\.\d)?(?:k|mi)) (.*)$/;

// The name part of a waypoint label, shortened to fit `room` characters.
function fitName(poi, room, metric) {
	let base;
	if (poi.climb && poi.type === "climb") base = climbLabel(poi.climb, metric, room);
	else if (poi.climb && poi.type === "climb_top") base = climbTopLabel(poi.climb, metric, room);
	else base = (poi.name || poiTypeLabel(poi)).replace(/\s+/g, " ").trim();
	if (base.length > room) base = abbreviate(base);
	return base.slice(0, room);
}

export function waypointLabel(poi, { mode = "name", along = poi.along, metric = true, maxLength = 16 } = {}) {
	const max = Math.max(1, maxLength);
	let prefix = "";
	if (mode === "km" && Number.isFinite(along)) {
		const d = along / (metric ? 1000 : 1609.344);
		prefix = (d < 10 ? d.toFixed(1) : String(Math.round(d))) + (metric ? "k" : "mi") + " ";
	}
	return (prefix + fitName(poi, Math.max(1, max - prefix.length), metric)).slice(0, max).trim();
}

// Whether `name` is what the script would have called this POI, in either
// name mode and at any distance. Used to spot names worth refreshing; never
// as grounds for removing a waypoint.
export function looksGenerated(name, poi, { metric = true, maxLength = 16 } = {}) {
	const max = Math.max(1, maxLength);
	const text = String(name || "").trim();
	if (!text) return false;
	const m = DISTANCE_PREFIX.exec(text);
	if (m && m[2] === fitName(poi, Math.max(1, max - m[1].length - 1), metric).trim()) return true;
	return text === fitName(poi, max, metric).trim();
}

// Climb names carry figures that change with the route and the units, so the
// script's own climb waypoints are recognised by the shape of their name.
const CLIMB_NAMES = {
	climb: /^(Climb \d+(m|ft)( [\d.]+(k|mi))?|\+\d+(m|ft))$/,
	climb_top: /^Top( \d+(m|ft)( climb)?)?$/,
};

function nameSuits(name, poi, opts) {
	if (looksGenerated(name, poi, opts)) return true;
	const shape = poi.climb && CLIMB_NAMES[poi.type];
	return !!shape && shape.test(String(name || "").trim().replace(DISTANCE_PREFIX, "$2"));
}

// The POI a waypoint stands for: the nearest within 15 m. Course features can
// share one spot (a climb starting where a track does), so for the script's
// own waypoints a POI that suits the name comes first.
function poiForWaypoint(wp, pois, opts) {
	let best = null, nearest = SAME_SPOT_M, suited = false;
	for (const poi of pois || []) {
		const d = haversine([wp.lng, wp.lat], [poi.lng, poi.lat]);
		if (d >= SAME_SPOT_M) continue;
		const suits = !!wp.mine && nameSuits(wp.name, poi, opts);
		if (suits === suited ? d < nearest : suits) { best = poi; nearest = d; suited = suits; }
	}
	return best;
}

// What "Build Up Ahead" should do. `pois` are the ones shown; `waypoints` are
// the planner's, as { id, lat, lng, name, mine } where `mine` means the script
// added it. Waypoints that aren't the script's are never removed, and the
// stretch around each is left alone. The script's own are rebuilt from
// scratch: kept where still wanted, removed where not. `all` includes hidden
// POIs, so a hidden climb's waypoint isn't taken for the track beside it.
export function planUpAhead(pois, waypoints, { all = pois, ...opts } = {}) {
	const on = new Map();
	const placed = new Set();
	const shown = new Set(pois || []);
	for (const wp of waypoints || []) {
		const best = poiForWaypoint(wp, wp.mine ? all : pois, opts);
		if (!best || !shown.has(best)) continue;
		const current = on.get(best.id);
		// Someone else's waypoint on a POI takes precedence over the script's.
		if (!current || (current.mine && !wp.mine)) on.set(best.id, wp);
	}
	const taken = (pois || []).filter((poi) => on.has(poi.id) && !on.get(poi.id).mine);
	const candidates = (pois || []).filter((poi) => !on.has(poi.id) || on.get(poi.id).mine);
	const chosen = thinClusters(candidates, taken);
	const add = [];
	for (const poi of chosen) {
		const wp = on.get(poi.id);
		if (wp) placed.add(wp.id);
		else add.push(poi);
	}
	const remove = (waypoints || []).filter((wp) => wp.mine && !placed.has(wp.id));
	return { add, remove, kept: placed.size, skipped: candidates.length - chosen.length };
}

// Up Ahead shows only the next few entries, so several waypoints at one spot
// waste them. When adding in bulk, keep the most useful items spaced more than
// `windowM` metres apart and outside that stretch around waypoints from the
// list (`taken`). Priority decides first; ties go to the earlier stop.
const CATEGORY_PRIORITY = {
	water: 0, toilets: 1, food: 2, shop: 2, medical: 3, climb: 4, climbtop: 4, creek: 5, track: 6,
	views: 7, shelter: 7, bike: 7, marks: 8,
};
const TYPE_PRIORITY = { picnic_site: 8, parking: 9 };

export function waypointPriority(poi) {
	return TYPE_PRIORITY[poi.type] ?? CATEGORY_PRIORITY[poi.category] ?? 7;
}

// A POI this close to a waypoint counts as having one; a second isn't added.
const SAME_SPOT_M = 15;

// Whether two stops share a stretch of `windowM` metres on any pass: an
// out-and-back route or a lap goes by the same place again much further along.
// Distance along the route runs on from one separate line to the next, so
// stops either side of that jump can be kilometres apart: on one line they are
// never farther apart than the stretch plus their own distances off the route.
function sameStretch(a, b, windowM) {
	const apart = haversine([a.lng, a.lat], [b.lng, b.lat]);
	if (apart < SAME_SPOT_M) return true;
	const passes = (poi) => poi.spacingPasses || (poi.passes?.length ? poi.passes : [poi]);
	// 5% slack: offsets are measured on a flat approximation.
	return passes(a).some((p) => passes(b).some((q) => Math.abs(p.along - q.along) <= windowM &&
		apart <= (windowM + (p.offset ?? 0) + (q.offset ?? 0)) * 1.05));
}

export function thinClusters(candidates, taken = [], windowM = 100) {
	const pool = (candidates || [])
		.map((poi, index) => ({ poi, index }))
		.filter(({ poi }) => !taken.some((stop) => sameStretch(poi, stop, windowM)))
		.sort((a, b) => waypointPriority(a.poi) - waypointPriority(b.poi) ||
			a.poi.along - b.poi.along || a.index - b.index);
	const keep = [];
	for (const { poi } of pool) {
		if (keep.some((chosen) => sameStretch(chosen, poi, windowM))) continue;
		keep.push(poi);
	}
	return keep.sort((a, b) => a.along - b.along);
}

export function formatRouteDistance(metres, metric = true) {
	return metric ? (metres / 1000).toFixed(1) + " km" : (metres / 1609.344).toFixed(1) + " mi";
}

export function formatRange(from, to, metric = true) {
	const unit = metric ? 1000 : 1609.344;
	return (from / unit).toFixed(1) + "–" + (to / unit).toFixed(1) + (metric ? " km" : " mi");
}

// Water drives the gap warning; cafés and shops can usually refill a bottle.
export const SUPPLY_GAPS = {
	water: ["water"],
	resupply: ["water", "food", "shop"],
};

// Longest stretch of the route without a POI from `categories`, counting
// every pass of an out-and-back route. `count` is the number of such POIs.
export function supplyGap(pois, total, categories) {
	const wanted = new Set(categories);
	const sources = (pois || []).filter((poi) => wanted.has(poi.category));
	const gap = longestGap(sources.flatMap((poi) => poi.passes.map((pass) => pass.along)), total);
	return gap && { ...gap, count: sources.length };
}

export function formatOffset(metres, metric = true) {
	return metric ? Math.round(metres) + " m" : Math.round(metres * 3.28084) + " ft";
}

/* -- Tile loading -------------------------------------------------------- */

const _tileCache = new Map();
const TILE_CACHE_MAX = 800;
const TEMPLATE_RE = /^https:\/\/tiles\.openfreemap\.org\/[^?#\s]*\{z\}\/\{x\}\/\{y\}\.pbf$/;

function cacheTile(key, value) {
	_tileCache.delete(key);
	_tileCache.set(key, value);
	while (_tileCache.size > TILE_CACHE_MAX) _tileCache.delete(_tileCache.keys().next().value);
}

// The TileJSON names the current planet build; its tile URLs are immutable.
function resolveTileTemplate(cb) {
	cachedFetch("openfreemap_tiles_v1", 12 * 3600 * 1000, (done) => {
		gmJsonGet(CFG.OPENFREEMAP_TILEJSON, { timeout: 15000 }, (err, data) => {
			const template = data && Array.isArray(data.tiles) ? String(data.tiles[0] || "") : "";
			if (err || !TEMPLATE_RE.test(template)) { done(err || new Error("tilejson")); return; }
			done(null, template);
		});
	}, cb);
}

function gmFetchTile(url, cb) {
	const handle = gmGet(url, { responseType: "arraybuffer", timeout: 20000 }, (err, r) => {
		if (err || !r || r.status !== 200 || !r.response) cb(err || new Error("HTTP " + (r && r.status)));
		else cb(null, r.response);
	});
	return { abort: () => gmCancel(handle) };
}

// Fetch and decode tiles with bounded concurrency and one retry each.
export function loadPoiTiles(tiles, { template, z, fetchTile = gmFetchTile, concurrency = 6, onProgress }, cb) {
	const results = new Array(tiles.length);
	const inflight = new Set();
	let next = 0, completed = 0, failed = 0, cancelled = false, finished = false;
	const progress = () => { if (onProgress) onProgress(completed, tiles.length); };
	const finish = () => {
		if (finished || cancelled || completed < tiles.length) return;
		finished = true;
		cb(null, { tiles: results.filter(Boolean), failed });
	};
	const pump = () => {
		while (!cancelled && inflight.size < concurrency && next < tiles.length) {
			const i = next++;
			const [x, y] = tiles[i];
			const key = template + "|" + z + "/" + x + "/" + y;
			const cached = _tileCache.get(key);
			if (cached) {
				_tileCache.delete(key);
				_tileCache.set(key, cached);
				results[i] = cached;
				completed++;
				progress();
				continue;
			}
			const url = template.replace("{z}", z).replace("{x}", x).replace("{y}", y);
			const attempt = (retry) => {
				const slot = {};
				inflight.add(slot);
				slot.request = fetchTile(url, (err, buffer) => {
					inflight.delete(slot);
					if (cancelled) return;
					let decoded = null;
					if (!err && buffer) {
						try { decoded = decodePoiTile(buffer, z, x, y); } catch (_) {}
					}
					if (!decoded && !retry) { attempt(true); return; }
					if (decoded) { results[i] = decoded; cacheTile(key, decoded); }
					else failed++;
					completed++;
					progress();
					pump();
				});
			};
			attempt(false);
		}
		finish();
	};
	pump();
	return {
		cancel() {
			cancelled = true;
			for (const slot of inflight) {
				try { slot.request && slot.request.abort && slot.request.abort(); } catch (_) {}
			}
			inflight.clear();
		},
	};
}

/* -- Survey marks (Queensland) --------------------------------------------
 * Named survey marks in good condition, from the same government service as
 * the Survey Marks overlay. Most marks are numbered plaques in footpaths;
 * the named ones (Baroon, Montville, Big Pineapple…) are the hilltop and
 * landmark stations worth a waypoint. Each carries a surveyed height.
 */
const SM = "sirpub.prop.qld_surveycontrol_scdb.";
const QLD_BOX = { west: 137.9, south: -29.3, east: 153.7, north: -9.0 };

// Query URLs for the named, good marks in a [west, south, east, north] box,
// or [] when the box is outside Queensland. No resultRecordCount: this
// server then returns only a couple of the matches.
export function surveyMarkQueryUrls(box) {
	const [w, s, e, n] = box;
	if (e < QLD_BOX.west || w > QLD_BOX.east || n < QLD_BOX.south || s > QLD_BOX.north) return [];
	const where = `${SM}alt1_nm IS NOT NULL AND ${SM}mrkcnd_de = 'Good'`;
	const fields = ["mrk_id", "alt1_nm", "mrktype_de", "ahdheight"].map((f) => SM + f).join(",");
	return [3, 4, 16].map((id) => `${CFG.QLD_SURVEY_SERVICE}/${id}/query` +
		`?where=${encodeURIComponent(where)}` +
		`&geometry=${[w, s, e, n].map((v) => v.toFixed(5)).join(",")}&geometryType=esriGeometryEnvelope` +
		`&inSR=4326&outSR=4326&spatialRel=esriSpatialRelIntersects` +
		`&outFields=${encodeURIComponent(fields)}&returnGeometry=true&f=json`);
}

// "BIG PINEAPPLE" → "Big Pineapple"; words with digits stay as written.
function markName(raw) {
	return String(raw || "").trim().split(/\s+/)
		.map((w) => (/^[A-Z]+$/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : w)).join(" ");
}

// One query answer → survey-mark POIs ready for selectRoutePois.
export function parseSurveyMarks(data) {
	const out = [];
	for (const f of (data && Array.isArray(data.features)) ? data.features : []) {
		const a = f.attributes || {}, g = f.geometry || {};
		const name = markName(a[SM + "alt1_nm"]);
		if (!name || !Number.isFinite(g.x) || !Number.isFinite(g.y)) continue;
		const ele = Number(a[SM + "ahdheight"]);
		out.push({
			category: "marks", type: "survey_mark", name, lng: g.x, lat: g.y,
			ele: a[SM + "ahdheight"] != null && Number.isFinite(ele) ? Math.round(ele) : null,
			markId: String(a[SM + "mrk_id"] || ""),
		});
	}
	return out;
}

// Route parts → [west, south, east, north], padded by `padM` metres.
export function routeBox(parts, padM) {
	let w = 180, s = 90, e = -180, n = -90;
	for (const part of parts) for (const [lng, lat] of part) {
		if (lng < w) w = lng; if (lng > e) e = lng; if (lat < s) s = lat; if (lat > n) n = lat;
	}
	const dLat = padM / 111320, dLng = padM / (111320 * Math.max(0.1, Math.cos(((s + n) / 2) * Math.PI / 180)));
	return [w - dLng, s - dLat, e + dLng, n + dLat];
}

// The marks along a route; errors leave the list empty rather than fail the search.
function fetchSurveyMarks(box, cb) {
	const urls = surveyMarkQueryUrls(box);
	if (!urls.length) { cb([]); return { cancel() {} }; }
	let left = urls.length, done = false;
	const marks = [], handles = [];
	const one = () => { if (--left === 0 && !done) { done = true; cb(marks); } };
	for (const url of urls) {
		try {
			handles.push(gmJsonGet(url, { timeout: 20000 }, (err, data) => {
				if (!err) marks.push(...parseSurveyMarks(data));
				one();
			}));
		} catch (_) { one(); }
	}
	return { cancel() { done = true; for (const h of handles) { try { gmCancel(h); } catch (_) {} } } };
}

function poiError(code, message) {
	const error = new Error(message);
	error.code = code;
	return error;
}

// Same callback contract as fetchRouteElevations, using one survey's
// real ground instead of the coarser AWS profile.
function fetchLidarElevations({ source, survey }, progress) {
	return (samples, done) => {
		const controller = new AbortController();
		sampleClimbProfile(samples, source, survey, controller.signal, progress).then(
			(profile) => { if (!controller.signal.aborted) done(null, profile.values, profile); },
			(error) => { if (!controller.signal.aborted) done(error); });
		return { cancel: () => controller.abort() };
	};
}

// Route paths ([lng, lat] arrays per planner segment) → POIs and course
// features along the route. Map tiles and the elevation profile load in
// parallel; without elevations the search still succeeds, minus climbs.
export function findRoutePois(paths, radius, opts, cb) {
	opts = opts || {};
	const parts = routeParts(paths);
	if (!parts.length) {
		cb(poiError("noroute", "Draw a route first, then try again."));
		return { cancel() {} };
	}
	const route = measureRoute(parts);
	const z = CFG.ROUTE_POI_TILE_ZOOM;
	const tiles = routeTiles(route, radius, z);
	if (tiles.length > CFG.ROUTE_POI_MAX_TILES) {
		cb(poiError("toolong", "This route is too long to search in one go — " +
			"try a smaller corridor or split the route."));
		return { cancel() {} };
	}
	const samples = resampleRoute(route);
	let cancelled = false, inner = null, elevationJob = null, tileResult = null, elevation = null;
	let marks = null, marksJob = null;
	const stop = () => {
		cancelled = true;
		if (inner) inner.cancel();
		if (elevationJob && elevationJob.cancel) elevationJob.cancel();
		if (marksJob && marksJob.cancel) marksJob.cancel();
	};
	const fail = (error) => { if (!cancelled) { stop(); cb(error); } };
	const finish = () => {
		if (cancelled || !tileResult || !elevation || !marks) return;
		cancelled = true;
		const lines = tileResult.tiles.flatMap(tileLines);
		const features = courseFeatures({ route, samples, elevations: elevation.values, lines, metric: opts.metric !== false });
		const pois = selectRoutePois(tileResult.tiles.concat([{ pois: marks, busStops: [] }]), route, radius).concat(features)
			.sort((a, b) => a.along - b.along || a.offset - b.offset);
		cb(null, {
			pois, route, samples, elevations: elevation.values, elevationError: elevation.err || null,
			elevationMissing: elevation.failed, elevationTileCount: elevation.total,
			uncoveredSamples: elevation.uncovered || 0,
			tileCount: tiles.length, failedTiles: tileResult.failed,
		});
	};
	let terrainDone = 0, terrainTotal = 0;
	const terrainProgress = (done, total) => {
		terrainDone = done;
		terrainTotal = total;
		if (!cancelled && tileResult && !elevation && done < total) opts.onTerrainProgress?.(done, total);
	};
	const fetchElevations = opts.fetchElevations || (opts.lidarTerrain
		? fetchLidarElevations(opts.lidarTerrain, terrainProgress)
		: ((points, done) => fetchRouteElevations(points, {}, done)));
	try {
		elevationJob = fetchElevations(samples, (err, values, info) => {
			elevation = { err: err || null, values: err ? null : values, failed: info?.failed || 0,
				total: info?.total || 0, uncovered: info?.uncovered || 0 };
			finish();
		});
	} catch (e) {
		elevation = { err: e, values: null, failed: 0, total: 0 };
	}
	try {
		marksJob = (opts.fetchSurveyMarks || fetchSurveyMarks)(routeBox(parts, radius + 50), (list) => {
			marks = Array.isArray(list) ? list : [];
			finish();
		});
	} catch (e) {
		marks = [];
	}
	(opts.resolveTemplate || resolveTileTemplate)((err, template) => {
		if (cancelled) return;
		if (err || !template) {
			fail(poiError("tiles", "Couldn't reach the OpenFreeMap map-data index. Try again shortly."));
			return;
		}
		inner = loadPoiTiles(tiles, {
			template, z, fetchTile: opts.fetchTile, onProgress: opts.onProgress,
		}, (_err, result) => {
			if (cancelled) return;
			if (tiles.length && result.failed === tiles.length) {
				fail(poiError("tiles", "Couldn't load map data for this route. Try again shortly."));
				return;
			}
			tileResult = result;
			terrainProgress(terrainDone, terrainTotal);
			finish();
		});
	});
	return { cancel: stop };
}

/* -- Map UI -------------------------------------------------------------- */

function climbWarning(result, lidar) {
	if (result.elevationError) {
		if (lidar && result.elevationError instanceof RangeError)
			return " · route too long for LiDAR climbs — split the route";
		return " · no climbs (elevation data didn't load)";
	}
	if (result.uncoveredSamples && result.uncoveredSamples === result.samples.length)
		return lidar ? " · no climbs — this survey has no heights on the route" : " · no climbs — no terrain heights on the route";
	const failed = result.elevationMissing
		? ` · ${result.elevationMissing} of ${result.elevationTileCount} elevation tiles didn't load` : "";
	if (!result.uncoveredSamples) return failed;
	return failed + (lidar ? " · some climbs may be missing where the survey has gaps" :
		" · some climbs may be missing where terrain heights are unavailable");
}

function pageWindow() {
	return typeof unsafeWindow !== "undefined" ? unsafeWindow : window;
}

// Firefox userscript managers isolate the sandbox; hand page code a page array.
function toPage(value) {
	return typeof cloneInto === "function" ? cloneInto(value, pageWindow()) : value;
}

export function loadPrefs() {
	let prefs = {};
	try { prefs = JSON.parse(GM_getValue(CFG.ROUTE_POI_PREFS_KEY, "{}")) || {}; } catch (_) {}
	const radius = Number(prefs.radius);
	// 7.15's "distance + time" names fall back to distance only.
	const nameMode = prefs.nameMode === "km-time" ? "km" : prefs.nameMode;
	// A category added since the user last saved starts hidden when it is
	// marked defaultHidden; `known` remembers which ones they have seen.
	const known = Array.isArray(prefs.known) ? prefs.known : [];
	const hidden = Array.isArray(prefs.hidden) ? prefs.hidden.filter((id) => CATEGORY[id]) : [];
	for (const cat of POI_CATEGORIES) if (cat.defaultHidden && !known.includes(cat.id) && !hidden.includes(cat.id)) hidden.push(cat.id);
	return {
		radius: POI_RADIUS_OPTIONS.includes(radius) ? radius : 100,
		hidden,
		known: POI_CATEGORIES.map((c) => c.id),
		nameMode: NAME_MODES.some((m) => m.id === nameMode) ? nameMode : "name",
	};
}

const MAX_REMEMBERED_ROUTES = 40;

function waypointEntry(lat, lng, name) {
	return [Number(lat.toFixed(6)), Number(lng.toFixed(6)), name];
}

// Each snapshot made by native Undo contains a prefix of the original
// waypoints. Never shorten the history on the strength of counts alone.
function isWaypointReplay({ stack, base, point, before }) {
	const saved = point?.waypoints;
	return Array.isArray(saved) && saved.length === before.length && before.every((_, i) => {
		const partial = stack[base + i]?.waypoints;
		return Array.isArray(partial) && partial.length === i && partial.every((wp, j) => {
			const old = saved[j];
			return wp?.name === old?.name && wp?.location?.length === 2 && old?.location?.length === 2 &&
				wp.location[0] === old.location[0] && wp.location[1] === old.location[1];
		});
	});
}

// The waypoints the script added, per route, as [lat, lng, name]. The planner
// saves only a waypoint's position and name, so this is how a later visit
// tells its own waypoints from yours. "new" holds an unsaved route's.
function loadAddedLedger() {
	try {
		const all = JSON.parse(GM_getValue(CFG.ROUTE_POI_ADDED_KEY, "{}"));
		return all && typeof all === "object" && !Array.isArray(all) ? all : {};
	} catch (_) { return {}; }
}

function saveAddedLedger(all) {
	const keys = Object.keys(all).filter((key) => Array.isArray(all[key]) && all[key].length);
	const trimmed = {};
	for (const key of keys.slice(-MAX_REMEMBERED_ROUTES)) trimmed[key] = all[key].slice(-400);
	try { GM_setValue(CFG.ROUTE_POI_ADDED_KEY, JSON.stringify(trimmed)); } catch (_) {}
}

// Whether two sets of route paths are the same to about a metre. The planner's
// Undo rounds the points it restores, which is no reason to refuse a click.
function sameRoute(a, b) {
	const close = (p, q) => Math.abs(p[0] - q[0]) <= 1.1e-5 && Math.abs(p[1] - q[1]) <= 1.1e-5;
	return !!a && !!b && a.length === b.length && a.every((path, i) =>
		path.length === b[i].length && path.every((point, j) => close(point, b[i][j])));
}

const LIST_LIMIT = 300;
const CONFIRM_ADD_ALL_OVER = 20;
// While POIs are shown, poll the route this often; an edit must hold for two
// polls (router responses included) before the search re-runs.
const ROUTE_WATCH_MS = 1500;

export class RoutePoiController {
	constructor(map, getTerrain) {
		this._map = map;
		this._getTerrain = typeof getTerrain === "function" ? getTerrain : null;
		this._state = "idle";
		this._gen = 0;
		this._handle = null;
		this._pois = [];
		this._route = null;
		this._markers = new Map();
		this._added = new Set();
		this._group = null;
		this._panel = null;
		this._btn = null;
		this._status = { text: "", error: false, note: false };
		this._summary = null;
		this._prefs = loadPrefs();
		this._syncTimer = null;
		this._gapLayer = null;
		this._watchTimer = null;
		this._searchedSig = null;
		this._searchedPaths = null;
		this._pendingSig = null;
		this._scrollReset = false;
		this._hasElevation = false;
		this._terrainKey = null;
		this._terrainLabel = null;
		this._waypointSig = null;
		this._metricShown = null;
		this._onTerrain = () => this._checkTerrain();
		this._ledger = null;
		this._waypointUndo = [];
		// Undo restores all markers synchronously. Check once after that replay,
		// before a second click, even with the POI panel closed.
		this._onUndoLayer = () => {
			const step = this._waypointUndo[this._waypointUndo.length - 1];
			if (!step || step.pending || step.stack[step.base] === step.point) return;
			step.pending = true;
			const start = step.stack.length === step.base || step.stack.length === step.base + 1;
			queueMicrotask(() => {
				step.pending = false;
				this._syncWaypointUndo(undefined, start ? step : null);
			});
		};
		// Undo, deleting a waypoint or reloading the plan swaps planner markers;
		// re-derive which POIs are waypoints after any marker change.
		this._onMapLayers = () => {
			clearTimeout(this._syncTimer);
			this._syncTimer = setTimeout(() => this._syncAdded(), 200);
		};
	}

	attachButton() {
		mountPlannerButton({
			id: "dw-poi-btn",
			className: "dw-poi-btn",
			title: "Find POIs along the route",
			iconClass: "fa-map-signs",
			onClick: () => this.toggle(),
			onMount: (btn) => { this._btn = btn; this._syncButton(); },
		});
	}

	toggle() {
		if (this._state === "idle") this.search();
		else this.clear();
	}

	search(auto = false, message) {
		this._cancel();
		const gen = ++this._gen;
		const opening = !this._panel || this._panel.classList.contains("dw-poi-panel--collapsed");
		this._ensurePanel();
		this._setState("loading");
		this._setStatus(message || (auto ? "Route changed — updating POIs…" : "Finding POIs along the route…"));
		if (opening && !this._panel.classList.contains("dw-poi-panel--collapsed"))
			this._map.fire("dw:panel-opened", { panel: "route-pois" });
		const paths = this._currentPaths();
		const terrain = this._terrain();
		this._terrainKey = terrain ? terrain.survey : null;
		this._terrainLabel = terrain?.label || null;
		this._searchedSig = routeSignature(paths);
		this._searchedPaths = paths;
		this._pendingSig = null;
		this._startWatching();
		this._handle = findRoutePois(paths, this._prefs.radius, {
			metric: this._metric(),
			lidarTerrain: terrain,
			onProgress: (done, total) => {
				if (gen === this._gen) this._setStatus(`Reading map data… ${done}/${total} tiles`);
			},
			onTerrainProgress: (done, total) => {
				if (gen === this._gen) this._setStatus(`Reading LiDAR heights… ${done}/${total} tiles`);
			},
		}, (err, result) => {
			if (gen !== this._gen) return;
			this._handle = null;
			this._pois = err ? [] : result.pois;
			this._route = err ? null : result.route;
			this._map.off("layeradd layerremove", this._onMapLayers);
			if (this._pois.length) this._map.on("layeradd layerremove", this._onMapLayers);
			this._clearGap();
			this._waypointSig = this._waypointSignature();
			this._renderMarkers();
			this._scrollReset = true;
			this._setState("active");
			this._hasElevation = !err && !!result.elevations?.some(Number.isFinite);
			if (err) {
				this._summary = { text: err.message, error: true };
				this._setStatus(err.message, true);
				return;
			}
			const metric = this._metric();
			this._metricShown = metric;
			this._relabelClimbs(metric);
			const course = this._pois.filter((poi) => COURSE_TYPES.has(poi.type)).length;
			const nearby = this._pois.length - course;
			const found = [
				nearby ? `${nearby} POI${nearby === 1 ? "" : "s"}` : "",
				course ? `${course} course point${course === 1 ? "" : "s"}` : "",
			].filter(Boolean).join(" · ") || "No POIs or course points";
			const failed = (result.failedTiles
				? ` · ${result.failedTiles} of ${result.tileCount} map tiles didn't load` : "") +
				climbWarning(result, terrain);
			this._summary = {
				found, radius: this._prefs.radius, total: result.route.total, failed,
				error: !!failed,
			};
			this._summary.text = this._summaryText(metric);
			this._setStatus(this._summary.text, this._summary.error);
		});
	}

	clear() {
		this._cancel();
		this._gen++;
		this._pois = [];
		this._route = null;
		this._map.off("layeradd layerremove", this._onMapLayers);
		clearTimeout(this._syncTimer);
		this._stopWatching();
		this._hasElevation = false;
		this._terrainKey = this._terrainLabel = null;
		this._waypointSig = null;
		this._metricShown = null;
		this._clearGap();
		this._map.getContainer().classList.remove("dw-poi-panel-open");
		if (this._group) { this._group.remove(); this._group = null; }
		this._markers.clear();
		if (this._panel) { this._panel.remove(); this._panel = null; }
		this._setState("idle");
	}

	_cancel() {
		if (this._handle) { this._handle.cancel(); this._handle = null; }
	}

	_currentPaths() {
		return _dwGetRouteModel().paths.map((entry) => entry.points);
	}

	// -- Following route edits ----------------------------------------------

	_terrain() {
		try { return this._getTerrain?.() || null; } catch (_) { return null; }
	}

	_startWatching() {
		if (this._watchTimer) return;
		this._watchTimer = setInterval(() => this._checkRoute(), ROUTE_WATCH_MS);
		this._map.on("dw:lidar-elevation", this._onTerrain);
	}

	_stopWatching() {
		clearInterval(this._watchTimer);
		this._watchTimer = null;
		this._map.off("dw:lidar-elevation", this._onTerrain);
		this._searchedSig = this._pendingSig = this._searchedPaths = null;
	}

	// Whether the POIs shown belong to the route as it is now. Every click that
	// changes waypoints asks first: the route watcher waits for an edit to
	// settle, and until then the list is the old route's.
	_routeIsCurrent() {
		if (this._state !== "active") return false;
		if (sameRoute(this._currentPaths(), this._searchedPaths)) return true;
		this.search(true);
		return false;
	}

	_checkTerrain() {
		if (this._state === "idle") return;
		const terrain = this._terrain();
		if ((terrain ? terrain.survey : null) !== this._terrainKey)
			this.search(true, "Terrain source changed — updating POIs…");
	}

	_summaryText(metric) {
		const s = this._summary;
		return `${s.found} within ${formatOffset(s.radius, metric)} of the ` +
			`${formatRouteDistance(s.total, metric)} route${s.failed}`;
	}

	_relabelClimbs(metric) {
		for (const poi of this._pois) {
			if (!poi.climb) continue;
			if (poi.type === "climb") poi.name = climbLabel(poi.climb, metric);
			else if (poi.type === "climb_top") poi.name = climbTopLabel(poi.climb, metric);
		}
	}

	// Planner metric/imperial changes affect names and wording without new data.
	_checkUnits() {
		if (this._state === "idle") return;
		const metric = this._metric();
		if (metric === this._metricShown) return;
		this._metricShown = metric;
		this._relabelClimbs(metric);
		// Leaflet evaluates the bound content when opened. Refresh visible
		// content in place; keep keyboard focus through the popup's redraw.
		for (const marker of this._markers.values()) {
			if (marker.isTooltipOpen?.()) marker.getTooltip().update();
			if (!marker.isPopupOpen?.()) continue;
			const popup = marker.getPopup(), el = popup.getElement();
			const focused = el.querySelector(".dw-poi-pop-actions :focus")?.tagName;
			popup.update();
			if (focused) el.querySelector(`.dw-poi-pop-actions ${focused}`)?.focus({ preventScroll: true });
		}
		if (this._summary && this._summary.found != null) {
			const old = this._summary.text;
			this._summary.text = this._summaryText(metric);
			if (!this._status.note && this._status.text === old)
				this._status = { ...this._summary, note: false };
		}
		this._renderPanel();
	}

	_waypointSignature() {
		const plan = this._plan();
		const list = plan && Array.isArray(plan.waypoints) ? plan.waypoints : [];
		return list.map((wp) => {
			const ll = wp && wp.marker && typeof wp.marker.getLatLng === "function" ? wp.marker.getLatLng() : null;
			return ll && Number.isFinite(ll.lat) && Number.isFinite(ll.lng)
				? `${wp.markerId ?? ""}:${ll.lat.toFixed(6)},${ll.lng.toFixed(6)}:${String(wp.name || "")}` : "";
		}).join("|");
	}

	_checkRoute() {
		if (this._state === "idle") return;
		if (typeof document !== "undefined" && document.hidden) return;
		this._checkUnits();
		const sig = routeSignature(this._currentPaths());
		if (sig === this._searchedSig) {
			const waypoints = this._waypointSignature();
			if (waypoints !== this._waypointSig) {
				this._waypointSig = waypoints;
				this._waypointRecords();
				this._syncAdded();
				this._refreshPopups();
				this._renderPanel();
			}
			this._pendingSig = null;
			return;
		}
		if (sig !== this._pendingSig) { this._pendingSig = sig; return; }
		this.search(true);
	}

	// -- Supply gaps ---------------------------------------------------------

	_gap(kind) {
		return this._route ? supplyGap(this._pois, this._route.total, SUPPLY_GAPS[kind]) : null;
	}

	_clearGap() {
		if (this._gapLayer) { this._gapLayer.remove(); this._gapLayer = null; }
	}

	// Highlight a gap on the route and fit it beside the panel.
	_showGap(kind) {
		const gap = this._gap(kind);
		if (!gap) return;
		const lines = sliceRoute(this._route, gap.from, gap.to)
			.map((line) => line.map((p) => [p[1], p[0]]));
		if (!lines.length) return;
		this._clearGap();
		this._gapLayer = L.layerGroup(lines.map((line) => L.polyline(line, {
			color: "#e53935", weight: 9, opacity: 0.45, dashArray: "10 8",
			lineCap: "butt", interactive: false,
		}))).addTo(this._map);
		const bounds = L.latLngBounds(lines.flat());
		const size = this._map.getSize();
		let collapsed = !this._panel || this._panel.classList.contains("dw-poi-panel--collapsed");
		if (!collapsed) {
			const panelWidth = this._panel.offsetWidth + 24;
			if (size.x < panelWidth + 160) {
				this._panel.classList.add("dw-poi-panel--collapsed");
				this._renderPanel();
				collapsed = true;
			}
		}
		const paddingTopLeft = collapsed ? [40, 120] : [this._panel.offsetWidth + 24, 50];
		this._map.fitBounds(bounds, { paddingTopLeft, paddingBottomRight: [40, 70] });
	}

	_gapHtml() {
		if (this._state !== "active" || !this._route) return "";
		const metric = this._metric();
		const radius = formatOffset(this._prefs.radius, metric);
		const water = this._gap("water");
		const resupply = this._gap("resupply");
		if (!water) return "";
		const line = (kind, gap, label) =>
			esc`<button type="button" class="dw-poi-gap" data-poi-gap="${kind}" title="Show this stretch on the map">` +
			esc`${label}: <b>${formatRouteDistance(gap.length, metric)}</b> (${formatRange(gap.from, gap.to, metric)})</button>`;
		const parts = [];
		if (!water.count) {
			parts.push(esc`<div class="dw-poi-gap-warn"><i class="fa fa-tint"></i> No drinking water within ${radius} of the route</div>`);
		} else {
			parts.push(`<div><i class="fa fa-tint"></i> ` + line("water", water, "Longest stretch without water") + `</div>`);
		}
		// Only worth a line when cafés and shops shorten the gap noticeably.
		if (resupply && resupply.count > water.count && resupply.length < water.length - 250) {
			parts.push(`<div class="dw-poi-gap-sub">` + line("resupply", resupply, "Counting cafés & shops") + `</div>`);
		}
		return `<div class="dw-poi-gaps">${parts.join("")}</div>`;
	}

	_plan() {
		try { return pageWindow().leafletPlan || null; } catch (_) { return null; }
	}

	_metric() {
		const plan = this._plan();
		return !plan || plan.unitsMetric !== false;
	}

	_savePrefs() {
		try { GM_setValue(CFG.ROUTE_POI_PREFS_KEY, JSON.stringify(this._prefs)); } catch (_) {}
	}

	_setState(state) {
		this._state = state;
		this._syncButton();
		this._refreshPopups();
	}

	_syncButton() {
		const btn = this._btn;
		if (!btn) return;
		btn.classList.toggle("active", this._state !== "idle");
		btn.setAttribute("aria-pressed", this._state === "idle" ? "false" : "true");
		const icon = btn.querySelector("i");
		if (icon) icon.className = this._state === "loading" ? "fa fa-spinner fa-spin" : "fa fa-map-signs";
		setPlannerButtonLabel(btn, this._state === "idle" ? "Find POIs along the route" : "Clear route POIs");
	}

	_setStatus(text, error = false) {
		this._status = { text, error, note: false };
		this._renderPanel();
	}

	// Waypoint messages replace the search summary until the waypoints change.
	_note(text, error = false) {
		this._status = { text, error, note: true };
		this._renderPanel();
	}

	_visiblePois() {
		const hidden = new Set(this._prefs.hidden);
		return this._pois.filter((poi) => !hidden.has(poi.category));
	}

	// -- Markers ----------------------------------------------------------

	_icon(poi) {
		const cat = CATEGORY[poi.category];
		const glyph = TYPE_GLYPHS[poi.type] || cat.glyph;
		const inner = glyph ? `<b>${_escHtml(glyph)}</b>` : `<i class="fa ${cat.icon}"></i>`;
		return L.divIcon({
			className: "dw-poi-icon" + (this._added.has(poi.id) ? " dw-poi-icon--added" : ""),
			html: `<span class="dw-poi-pin" style="background:${cat.color}">${inner}</span>`,
			// A teardrop whose tip marks the POI, so its head stays visible and
			// clickable when a planner marker sits on the same spot.
			iconSize: [22, 22], iconAnchor: [11, 27], popupAnchor: [0, -27], tooltipAnchor: [0, -27],
		});
	}

	_renderMarkers() {
		this._refreshAdded();
		if (!this._group) this._group = L.layerGroup().addTo(this._map);
		this._group.clearLayers();
		this._markers.clear();
		for (const poi of this._visiblePois()) {
			// Below the planner's own draggable route markers.
			const marker = L.marker([poi.lat, poi.lng], {
				icon: this._icon(poi), keyboard: false, riseOnHover: true, zIndexOffset: -1000,
			});
			marker.bindTooltip(() => this._tooltipHtml(poi), { direction: "top", className: "dw-poi-tip" });
			marker.bindPopup(() => this._popupHtml(poi), { className: "dw-poi-popup", maxWidth: 260 });
			marker.on("popupopen", (e) => this._onPopupOpen(e));
			marker.on("popupclose", () => {
				const plan = this._plan();
				if (plan && typeof plan.ignoreMapClicks === "function") plan.ignoreMapClicks(false);
			});
			this._group.addLayer(marker);
			this._markers.set(poi.id, marker);
		}
	}

	_passesText(poi) {
		const metric = this._metric();
		return poi.passes.map((pass) => formatRouteDistance(pass.along, metric)).join(" & ");
	}

	_tooltipHtml(poi) {
		const label = poiTypeLabel(poi);
		return esc`<b>${poi.name || label}</b><br>${label} · ${this._passesText(poi)}`;
	}

	// Extra popup lines for climbs and track sections.
	_featureHtml(poi) {
		const metric = this._metric();
		const c = poi.climb;
		if (c) {
			const dist = formatRouteDistance(c.length, metric);
			const pct = (g) => Math.round(g * 100) + "%";
			const line = esc`↑ ${formatOffset(c.gain, metric)} over ${dist} · average ${pct(c.grade)} · steepest ${pct(c.steepest)}`;
			const span = poi.type === "climb_top"
				? esc`From ${formatRouteDistance(c.from, metric)} (${formatOffset(c.base, metric)})`
				: esc`Top at ${formatRouteDistance(c.to, metric)} (${formatOffset(c.top, metric)})`;
			return `<div>${line}</div><div>${span}</div>`;
		}
		if (poi.type === "track_section" && poi.until != null) {
			const kind = TRACK_KINDS[poi.cls] || "";
			return esc`<div>Until about ${formatRouteDistance(poi.until, metric)}${kind ? " · " + kind : ""}</div>`;
		}
		return "";
	}

	_popupHtml(poi) {
		const label = poiTypeLabel(poi);
		const metric = this._metric();
		const ele = poi.ele != null ? ` · ${formatOffset(poi.ele, metric)}` : "";
		const added = this._added.has(poi.id);
		const maps = "https://www.google.com/maps/search/?api=1&query=" +
			poi.lat.toFixed(6) + "," + poi.lng.toFixed(6);
		const onRoute = COURSE_TYPES.has(poi.type);
		return `<div class="dw-poi-pop">` +
			esc`<b>${poi.name || label}</b>` +
			esc`<div class="dw-poi-pop-sub">${label}${ele}</div>` +
			this._featureHtml(poi) +
			esc`<div>At ${this._passesText(poi)}${onRoute ? "" : ` · ${formatOffset(poi.offset, metric)} off route`}</div>` +
			`<div class="dw-poi-pop-actions">` +
			esc`<button type="button" class="dw-poi-add-btn" data-poi-id="${poi.id}"` +
			(added ? " disabled>Waypoint added" : this._state === "loading"
				? ` aria-disabled="true">Updating POIs…` : ">Add as waypoint") + `</button>` +
			esc`<a href="${maps}" target="_blank" rel="noreferrer">Google Maps ↗</a>` +
			`</div></div>`;
	}

	_onPopupOpen(e) {
		const plan = this._plan();
		if (plan && typeof plan.ignoreMapClicks === "function") plan.ignoreMapClicks(true);
		// Leaflet re-renders function content when an open popup is reopened
		// (e.g. from the list) without another popupopen, so delegate from the
		// popup's persistent container instead of binding the button itself.
		const el = e.popup.getElement ? e.popup.getElement() : e.popup._container;
		if (!el || el._dwPoiBound) return;
		el._dwPoiBound = true;
		L.DomEvent.on(el, "click", (ev) => {
			const btn = ev.target && ev.target.closest ? ev.target.closest(".dw-poi-add-btn") : null;
			if (!btn) return;
			L.DomEvent.stop(ev);
			if (!this._routeIsCurrent()) return;
			const target = this._poiById(btn.dataset.poiId);
			if (!target) return;
			if (this._addWaypoint(target) || this._added.has(target.id)) {
				btn.disabled = true;
				btn.textContent = "Waypoint added";
			}
		});
	}

	_focusPoi(poi) {
		const marker = this._markers.get(poi.id);
		let panel = this._panel && !this._panel.classList.contains("dw-poi-panel--collapsed") ? this._panel : null;
		let shift = 0;
		if (panel) {
			const size = this._map.getSize(), panelWidth = panel.offsetWidth + 24;
			if (size.x < panelWidth + 320) {
				// A phone panel leaves no room for the popup beside it; tuck the
				// panel away so the popup is visible on the map instead.
				panel.classList.add("dw-poi-panel--collapsed");
				this._renderPanel();
				panel = null;
			} else shift = panelWidth / 2;
		}
		const zoom = Math.max(this._map.getZoom(), 16);
		// Centre the POI in the map beside the panel. Without animation, so the
		// popup's auto-pan can't cut the move short and leave it under the panel.
		const centre = this._map.unproject(this._map.project([poi.lat, poi.lng], zoom).subtract([shift, 0]), zoom);
		this._map.setView(centre, zoom, { animate: false });
		if (marker) marker.openPopup();
	}

	// -- Waypoints ----------------------------------------------------------

	// -- Which waypoints are the script's own ---------------------------------

	_routeKey() {
		const plan = this._plan();
		return plan && plan.routeId ? String(plan.routeId) : "new";
	}

	_mine() {
		const key = this._routeKey();
		if (this._ledger && this._ledger.key === key) return this._ledger.list;
		const all = loadAddedLedger();
		let list = Array.isArray(all[key]) ? all[key] : [];
		// A route saved for the first time gets an id: carry over what was
		// added while it was unsaved, where those waypoints are still here.
		if (key !== "new" && !list.length && Array.isArray(all.new)) {
			const here = this._waypointList();
			list = all.new.filter((e) => here.some((wp) => this._sameWaypoint(e, wp)));
			if (list.length) {
				all[key] = list;
				delete all.new;
				saveAddedLedger(all);
			}
		}
		this._ledger = { key, list: list.filter((e) => Array.isArray(e) && e.length === 3) };
		return this._ledger.list;
	}

	_saveMine() {
		if (!this._ledger) return;
		const all = loadAddedLedger();
		delete all[this._ledger.key];
		all[this._ledger.key] = this._ledger.list;
		saveAddedLedger(all);
	}

	_sameWaypoint(entry, wp) {
		return entry[2] === wp.name && haversine([entry[1], entry[0]], [wp.lng, wp.lat]) < 3;
	}

	_recordMine(lat, lng, name) {
		const list = this._mine().filter((e) => haversine([e[1], e[0]], [lng, lat]) >= 3);
		list.push(waypointEntry(lat, lng, name));
		this._ledger.list = list;
		this._saveMine();
	}

	_forgetMine(lat, lng) {
		const list = this._mine();
		const kept = list.filter((e) => haversine([e[1], e[0]], [lng, lat]) >= 3);
		if (kept.length === list.length) return;
		this._ledger.list = kept;
		this._saveMine();
	}

	_waypointList() {
		const plan = this._plan();
		const out = [];
		for (const wp of plan && Array.isArray(plan.waypoints) ? plan.waypoints : []) {
			const ll = wp && wp.marker && typeof wp.marker.getLatLng === "function" ? wp.marker.getLatLng() : null;
			if (!ll) continue;
			out.push({ id: wp.markerId, lat: ll.lat, lng: ll.lng, name: String(wp.name || ""), wp });
		}
		return out;
	}

	// The planner's waypoints as plain records; `mine` when the script added
	// it and it hasn't been renamed or moved since.
	_waypointRecords() {
		const here = this._waypointList();
		this._syncWaypointUndo(here);
		for (const rec of here) rec.mine = false;
		for (const entry of this._mine()) {
			// Never guess which of two identical waypoints is ours.
			const matches = here.filter(rec => this._sameWaypoint(entry, rec));
			if (matches.length === 1) matches[0].mine = true;
		}
		return here;
	}

	_nameOptions() {
		const plan = this._plan();
		return { metric: this._metric(), maxLength: Number(plan && plan.waypointNameLength) || 16 };
	}

	// Waypoints on a POI whose name the script wrote
	// and that no longer match: the route changed before them, or the name
	// setting did. Each as { rec, poi, name } with the name it should have.
	_staleNames() {
		const plan = this._plan();
		if (!plan || !this._pois.length) return [];
		const opts = this._nameOptions();
		const stale = [];
		for (const rec of this._waypointRecords()) {
			const poi = rec.mine ? poiForWaypoint(rec, this._pois, opts) : null;
			if (!poi) continue;
			const name = waypointLabel(poi, { mode: this._prefs.nameMode, ...opts });
			if (name !== rec.name) stale.push({ rec, poi, name });
		}
		return stale;
	}

	_renameWaypoint(rec, name) {
		const wp = rec.wp;
		try {
			wp.name = name;
			const marker = wp.marker;
			if (marker && typeof marker.getTooltip === "function" && marker.getTooltip()) marker.setTooltipContent(name);
			else if (marker && typeof marker.bindTooltip === "function") marker.bindTooltip(name);
		} catch (e) {
			console.warn("[CustomTiles] Route POIs: rename failed", e);
			return false;
		}
		if (rec.mine) this._recordMine(rec.lat, rec.lng, name);
		return true;
	}

	// The planner recreates the markers on Undo. Restore ownership only when
	// it popped our step and brought back the whole previous set of stops.
	// A familiar name or a new marker at the same spot isn't evidence of Undo.
	_syncWaypointUndo(here, observed) {
		const history = this._waypointUndo;
		if (!history.length) return;
		const stack = this._plan()?.undoStack;
		const last = history[history.length - 1];
		if (last.stack !== stack || last.key !== this._routeKey()) {
			history.length = 0;
			this._map.off?.("layeradd layerremove", this._onUndoLayer);
			return;
		}
		let step;
		while (history.length) {
			const top = history[history.length - 1];
			if (stack[top.base] === top.point) break;
			step = history.pop();
		}
		if (!step) return;
		if (!history.length) this._map.off?.("layeradd layerremove", this._onUndoLayer);
		here ??= this._waypointList();
		// Native Undo replays addWaypoint, pushing snapshots of 0, 1, …,
		// n - 1 stops. Some planners just pop the entry. Neither rounds stops.
		const replay = stack.length === step.base + here.length &&
			here.every((_, i) => stack[step.base + i]?.waypoints?.length === i);
		const restored = (stack.length === step.base || replay) && stack[step.base - 1] === step.previous &&
			here.length === step.before.length && here.every(({ lat, lng, name }, i) => {
				const old = step.before[i];
				return old.lat === lat && old.lng === lng && old.name === name;
			});
		// Leave every earlier edit in place. Otherwise the next Undo would
		// restore a partial snapshot, dropping the last stop of this one.
		if (step === observed && restored && replay && here.length && isWaypointReplay(step)) {
			stack.splice(step.base, here.length);
		}
		// A different edit can follow Undo before the next marker refresh.
		// In that case discard undone additions, but don't claim any new stops.
		const current = this._mine();
		this._ledger.list = restored ? step.mine : current.filter(entry =>
			step.mine.some(old => this._sameWaypoint(old, { lat: entry[0], lng: entry[1], name: entry[2] })));
		this._saveMine();
	}

	// Single adds and removals already push an Undo point. For a batch keep
	// just the first one, including when a later change fails.
	_oneUndoStep(fn, batch = true) {
		const plan = this._plan();
		const stack = plan && Array.isArray(plan.undoStack) ? plan.undoStack : null;
		const records = stack ? this._waypointRecords() : [];
		const base = stack ? stack.length : 0;
		const previous = stack?.[base - 1];
		try { if (batch && typeof plan?.setUndoPoint === "function") plan.setUndoPoint(); } catch (_) {}
		try { return fn(); } finally {
			try { if (batch && stack && stack.length > base + 1) stack.splice(base + 1); } catch (_) {}
			if (stack && stack.length === base + 1) {
				const before = records.map(({ lat, lng, name }) => ({ lat, lng, name }));
				const mine = records.filter(r => r.mine).map(r => waypointEntry(r.lat, r.lng, r.name));
				if (!this._waypointUndo.length) this._map.on?.("layeradd layerremove", this._onUndoLayer);
				this._waypointUndo.push({ stack, key: this._routeKey(), base, previous, point: stack[base], before, mine });
			}
		}
	}

	_updateNames() {
		const stale = this._staleNames();
		if (!stale.length) { this._note("Waypoint names are already up to date."); return; }
		let count = 0;
		this._oneUndoStep(() => { for (const { rec, name } of stale) if (this._renameWaypoint(rec, name)) count++; });
		this._note(`Updated ${count} waypoint name${count === 1 ? "" : "s"} — save the route to keep ${count === 1 ? "it" : "them"}.`);
	}

	_addWaypoint(poi, quiet = false) {
		const plan = this._plan();
		if (!plan || typeof plan.addWaypoint !== "function") {
			this._note("This dynamic.watch page doesn't support adding waypoints.", true);
			return false;
		}
		if (this._waypointNear(poi)) {
			this._markAdded(poi);
			if (!quiet) this._note("A waypoint is already there.");
			return false;
		}
		const max = Number(plan.waypointCountMax);
		if (Number.isFinite(max) && Array.isArray(plan.waypoints) && plan.waypoints.length >= max) {
			this._note(`This route already has the maximum of ${max} waypoints.`, true);
			return false;
		}
		const name = waypointLabel(poi, {
			mode: this._prefs.nameMode, metric: this._metric(),
			maxLength: Number(plan.waypointNameLength) || 16,
		});
		let added = null;
		const add = () => plan.addWaypoint(toPage([poi.lat, poi.lng]), name, false);
		try { added = quiet ? add() : this._oneUndoStep(add, false); } catch (e) {
			console.warn("[CustomTiles] Route POIs: addWaypoint failed", e);
		}
		if (!added) {
			this._note("dynamic.watch didn't accept the waypoint.", true);
			return false;
		}
		this._recordMine(poi.lat, poi.lng, name);
		this._markAdded(poi);
		if (!quiet) this._note(`Added “${name}” as a waypoint — save the route to keep it.`);
		return true;
	}

	// The planner waypoint on a POI (the nearest within 15 m), if there is one.
	_waypointAt(poi) {
		const plan = this._plan();
		const waypoints = plan && Array.isArray(plan.waypoints) ? plan.waypoints : [];
		let found = null, nearest = SAME_SPOT_M;
		for (const wp of waypoints) {
			const ll = wp && wp.marker && typeof wp.marker.getLatLng === "function" ? wp.marker.getLatLng() : null;
			const d = ll ? haversine([ll.lng, ll.lat], [poi.lng, poi.lat]) : Infinity;
			if (d < nearest) { found = wp; nearest = d; }
		}
		return found;
	}

	_waypointNear(poi) {
		return !!this._waypointAt(poi);
	}

	_canRemoveWaypoints() {
		const plan = this._plan();
		return !!plan && typeof plan.removeWaypoint === "function";
	}

	// Take the waypoint on a POI off the plan again, as its Delete button would.
	_removeWaypoint(poi) {
		const plan = this._plan();
		const wp = this._waypointAt(poi);
		// dynamic.watch's removeWaypoint removes the *last* waypoint when it is
		// given an id it doesn't know, so only ever pass one that is in the plan.
		if (!this._canRemoveWaypoints() || !wp || wp.markerId == null ||
			!plan.waypoints.some((w) => w && w.markerId === wp.markerId)) {
			this._syncAdded();
			return false;
		}
		const name = String(wp.name || "").trim() || poi.name || poiTypeLabel(poi);
		const spot = wp.marker.getLatLng();
		try { this._oneUndoStep(() => plan.removeWaypoint(wp.markerId), false); } catch (e) {
			console.warn("[CustomTiles] Route POIs: removeWaypoint failed", e);
		}
		if (plan.waypoints.some((w) => w && w.markerId === wp.markerId)) {
			this._note("dynamic.watch didn't remove the waypoint.", true);
			return false;
		}
		// The waypoint may stand on a neighbouring POI up to 15 m away.
		this._forgetMine(spot.lat, spot.lng);
		this._syncAdded();
		this._note(`Removed “${name}” — Undo brings it back.`);
		return true;
	}

	_refreshAdded() {
		const next = new Set(this._pois.filter((poi) => this._waypointNear(poi)).map((poi) => poi.id));
		const changed = next.size !== this._added.size || [...next].some((id) => !this._added.has(id));
		this._added = next;
		return changed;
	}

	_syncAdded() {
		this._syncWaypointUndo();
		if (!this._refreshAdded()) return;
		for (const poi of this._pois) {
			const marker = this._markers.get(poi.id);
			if (marker) marker.setIcon(this._icon(poi));
		}
		// e.g. Undo removed the waypoint a note said was added. Never erase an
		// error explanation from a partial Build Up Ahead.
		if (this._status.note && !this._status.error && this._summary)
			this._status = { ...this._summary, note: false };
		this._refreshPopups();
		this._renderPanel();
	}

	_refreshPopups() {
		for (const [id, marker] of this._markers) {
			if (typeof marker.isPopupOpen !== "function" || !marker.isPopupOpen()) continue;
			const popup = typeof marker.getPopup === "function" ? marker.getPopup() : null;
			const el = popup && (typeof popup.getElement === "function" ? popup.getElement() : popup._container);
			const btn = el && typeof el.querySelector === "function" ? el.querySelector(".dw-poi-add-btn") : null;
			if (!btn) continue;
			const added = this._added.has(id), loading = this._state === "loading";
			btn.disabled = added;
			// aria-disabled, so a focused button keeps keyboard focus meanwhile.
			if (loading && !added) btn.setAttribute?.("aria-disabled", "true");
			else btn.removeAttribute?.("aria-disabled");
			btn.textContent = added ? "Waypoint added" : loading ? "Updating POIs…" : "Add as waypoint";
		}
	}

	_markAdded(poi) {
		this._added.add(poi.id);
		const marker = this._markers.get(poi.id);
		if (marker) marker.setIcon(this._icon(poi));
		this._refreshPopups();
		this._renderPanel();
	}

	// Make the plan's waypoints match what's shown: add what's missing (one
	// per 100 m stretch), take away the script's own that are no longer
	// wanted, and refresh names. Waypoints you added yourself are left alone.
	_buildUpAhead() {
		const plan = this._plan();
		if (!plan || typeof plan.addWaypoint !== "function") {
			this._note("This dynamic.watch page doesn't support adding waypoints.", true);
			return;
		}
		this._refreshAdded();
		const build = planUpAhead(this._visiblePois(), this._waypointRecords(),
			{ all: this._pois, ...this._nameOptions() });
		// Only waypoints this page can identify and remove.
		const remove = this._canRemoveWaypoints()
			? build.remove.filter((rec) => rec.id != null && plan.waypoints.some((w) => w && w.markerId === rec.id)) : [];
		const going = new Set(remove.map((rec) => rec.id));
		const stale = this._staleNames().filter(({ rec }) => !going.has(rec.id));
		if (!build.add.length && !remove.length && !stale.length) {
			this._note(build.kept || build.skipped
				? "Up Ahead already matches what's shown." : "Nothing shown to add.");
			return;
		}
		if (build.add.length + remove.length > CONFIRM_ADD_ALL_OVER &&
			!window.confirm(`Build Up Ahead: add ${build.add.length} and remove ${remove.length} waypoints?`)) return;
		let added = 0, removed = 0, renamed = 0, failed = false;
		this._status = { text: "", error: false, note: true };
		this._oneUndoStep(() => {
			for (const rec of remove) {
				try { plan.removeWaypoint(rec.id); } catch (e) {
					console.warn("[CustomTiles] Route POIs: removeWaypoint failed", e);
				}
				if (plan.waypoints.some((w) => w && w.markerId === rec.id)) continue;
				this._forgetMine(rec.lat, rec.lng);
				removed++;
			}
			for (const poi of build.add) {
				if (this._addWaypoint(poi, true)) added++;
				else if (this._status.error) { failed = true; return; }
			}
			for (const { rec, name } of stale) if (this._renameWaypoint(rec, name)) renamed++;
		});
		this._syncAdded();
		if (failed) return;
		const parts = [];
		if (added) parts.push(`${added} added`);
		if (removed) parts.push(`${removed} removed`);
		if (renamed) parts.push(`${renamed} renamed`);
		const skipped = build.skipped ? ` (${build.skipped} next to a more useful one left out)` : "";
		this._note(parts.length
			? `Up Ahead built: ${parts.join(", ")}${skipped} — one Undo reverts it; save the route to keep it.`
			: "Those POIs already have waypoints.");
	}

	// -- Panel --------------------------------------------------------------

	_ensurePanel() {
		if (this._panel) return;
		const el = L.DomUtil.create("div", "dw-poi-panel", this._map.getContainer());
		el.setAttribute("role", "region");
		el.setAttribute("aria-label", "POIs along route");
		L.DomEvent.disableClickPropagation(el);
		L.DomEvent.disableScrollPropagation(el);
		// Re-rendering detaches the clicked element, after which Leaflet can no
		// longer see it was inside the panel and would add a route point.
		el.addEventListener("click", (e) => {
			e.stopPropagation();
			this._onPanelClick(e);
		});
		el.addEventListener("change", (e) => this._onPanelChange(e));
		// The panel lives inside the map container: keep typing from panning or
		// zooming the map and from reaching dynamic.watch's shortcuts.
		const isField = (t) => t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.nodeName);
		for (const type of ["keydown", "keypress", "keyup"]) {
			el.addEventListener(type, (e) => { if (isField(e.target)) e.stopPropagation(); });
		}
		this._panel = el;
	}

	_capturePanelFocus(el) {
		const active = typeof document !== "undefined" ? document.activeElement : null;
		if (!active || !el.contains(active)) return null;
		const key = {};
		for (const name of ["poiAct", "poiCat", "poiAdd", "poiRemove", "poiOpen"])
			if (active.dataset?.[name] != null) key[name] = active.dataset[name];
		if (active.dataset?.poiGap != null) key.gap = active.dataset.poiGap;
		const row = active.closest?.("[data-poi-row]");
		if (row?.dataset?.poiRow != null) key.row = row.dataset.poiRow;
		if (active.hasAttribute?.("data-poi-radius")) key.radius = true;
		if (active.hasAttribute?.("data-poi-names")) key.names = true;
		return Object.keys(key).length ? key : null;
	}

	_restorePanelFocus(el, key) {
		if (!key) return;
		const nodes = [...el.querySelectorAll("button,select,[tabindex]")];
		const targetId = key.poiAdd ?? key.poiRemove;
		let next = nodes.find((node) => {
			if (node.disabled) return false;
			if (["poiAct", "poiCat", "poiAdd", "poiRemove", "poiOpen"].some((name) =>
				key[name] != null && node.dataset?.[name] === key[name])) return true;
			if (targetId != null && (node.dataset?.poiAdd === targetId || node.dataset?.poiRemove === targetId))
				return true;
			if (key.gap != null && node.dataset?.poiGap === key.gap) return true;
			return (key.radius && node.hasAttribute("data-poi-radius")) ||
				(key.names && node.hasAttribute("data-poi-names"));
		});
		if (!next && key.row != null) {
			const row = [...el.querySelectorAll("[data-poi-row]")].find((node) => node.dataset?.poiRow === key.row);
			next = row ? [...row.querySelectorAll("button,select,[tabindex]")].find((node) =>
				!node.disabled && node.dataset?.poiOpen != null) : null;
		}
		// A control removed by its own action (Update names, Build) falls back to
		// the panel's persistent refresh control instead of dropping to <body>.
		if (!next) next = nodes.find((node) => !node.disabled && node.dataset?.poiAct === "refresh") ||
			nodes.find((node) => !node.disabled && node.dataset?.poiAct === "collapse");
		next?.focus({ preventScroll: true });
	}

	_renderPanel() {
		const el = this._panel;
		if (!el) return;
		const focus = this._capturePanelFocus(el);
		const metric = this._metric();
		const counts = {};
		for (const poi of this._pois) counts[poi.category] = (counts[poi.category] || 0) + 1;
		const hidden = new Set(this._prefs.hidden);
		const chips = POI_CATEGORIES.filter((cat) => counts[cat.id]).map((cat) =>
			`<button type="button" class="dw-poi-chip${hidden.has(cat.id) ? " dw-poi-chip--off" : ""}"` +
			esc` data-poi-cat="${cat.id}" aria-pressed="${hidden.has(cat.id) ? "false" : "true"}">` +
			`<span class="dw-poi-dot" style="background:${cat.color}"></span>` +
			esc`${cat.label} <span class="dw-poi-count">${counts[cat.id]}</span></button>`).join("");
		const visible = this._visiblePois();
		const canRemove = this._canRemoveWaypoints();
		const loading = this._state === "loading";
		const stale = this._state === "active" ? this._staleNames().length : 0;
		const rows = visible.slice(0, LIST_LIMIT).map((poi) => {
			const cat = CATEGORY[poi.category];
			const added = this._added.has(poi.id);
			const label = poi.name || poiTypeLabel(poi);
			let button = esc`<button type="button" class="dw-poi-row-add" data-poi-add="${poi.id}"` +
				esc`${loading ? " disabled" : ""} title="Add as waypoint" aria-label="Add ${label} as waypoint">+</button>`;
			if (added && canRemove) {
				button = esc`<button type="button" class="dw-poi-row-add dw-poi-row-add--added" data-poi-remove="${poi.id}"` +
					esc`${loading ? " disabled" : ""} title="Remove this waypoint" aria-label="Remove ${label} as waypoint">` +
					`<span class="dw-poi-tick">✓</span><span class="dw-poi-untick">×</span></button>`;
			} else if (added) {
				button = esc`<button type="button" class="dw-poi-row-add dw-poi-row-add--added" data-poi-add="${poi.id}"` +
					esc` disabled title="Waypoint added" aria-label="${label} is a waypoint">✓</button>`;
			}
			return esc`<li class="dw-poi-row" data-poi-row="${poi.id}">` +
				esc`<button type="button" class="dw-poi-open" data-poi-open="${poi.id}" title="Show ${label}">` +
					`<span class="dw-poi-dot" style="background:${cat.color}"></span>` +
					esc`<span class="dw-poi-name" title="${label}">${label}</span>` +
					esc`<span class="dw-poi-km">${formatRouteDistance(poi.along, metric)}</span>` +
				`</button>` + button + `</li>`;
		}).join("");
		const more = visible.length > LIST_LIMIT
			? `<li class="dw-poi-more">+${visible.length - LIST_LIMIT} more on the map</li>` : "";
		const radiusOptions = POI_RADIUS_OPTIONS.map((r) =>
			`<option value="${r}"${r === this._prefs.radius ? " selected" : ""}>${_escHtml(formatOffset(r, metric))}</option>`).join("");
		const collapsed = el.classList.contains("dw-poi-panel--collapsed");
		const oldList = el.querySelector(".dw-poi-list");
		const scrollTop = oldList && !this._scrollReset ? oldList.scrollTop : 0;
		this._scrollReset = false;
		const nameOptions = NAME_MODES.map((m) =>
			`<option value="${m.id}"${m.id === this._prefs.nameMode ? " selected" : ""}>${_escHtml(m.label)}</option>`).join("");
		el.innerHTML =
			`<div class="dw-poi-hd"><b>POIs along route</b><span class="dw-poi-hd-btns">` +
			`<button type="button" data-poi-act="collapse" aria-controls="dw-poi-body" aria-expanded="${collapsed ? "false" : "true"}"` +
			` aria-label="${collapsed ? "Expand route POIs" : "Collapse route POIs"}" title="${collapsed ? "Expand" : "Collapse"}">${collapsed ? "+" : "–"}</button>` +
			`<button type="button" data-poi-act="close" aria-label="Close and clear route POIs" title="Close and clear POIs">×</button></span></div>` +
			`<div class="dw-poi-body" id="dw-poi-body">` +
			esc`<div class="dw-poi-status${this._status.error ? " dw-poi-status--error" : ""}" role="status">${this._status.text}</div>` +
			this._gapHtml() +
			`<div class="dw-poi-opts"><label>Within <select data-poi-radius>${radiusOptions}</select></label>` +
			`<button type="button" data-poi-act="refresh"${loading ? ' aria-disabled="true"' : ""}>Search again</button></div>` +
			`<div class="dw-poi-opts"><label title="Waypoint names are all that reach the watch">Waypoint names ` +
			`<select data-poi-names>${nameOptions}</select></label></div>` +
			(chips ? `<div class="dw-poi-chips">${chips}</div>` : "") +
			(rows ? `<ol class="dw-poi-list">${rows}${more}</ol>` : "") +
			(visible.length || stale ? `<div class="dw-poi-ft">` +
				(visible.length ? `<button type="button" data-poi-act="build"${loading ? " disabled" : ""} title="Add what's shown as waypoints, and replace the ones this button added before">Build Up Ahead</button>` : "") +
				(stale ? esc`<button type="button" data-poi-act="update-names" title="Rename them to match the current route and name setting">Update ${stale} name${stale === 1 ? "" : "s"}</button>` : "") +
				`</div>` : "") +
			`<div class="dw-poi-attr">POI data © <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> ` +
			`© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors, via ` +
			`<a href="https://openfreemap.org/" target="_blank" rel="noreferrer">OpenFreeMap</a>` +
			(this._state === "active" && this._hasElevation
				? this._terrainLabel
					? ` · Elevation Queensland DEM Time Series · ${_escHtml(this._terrainLabel)}`
					: ` · Elevation <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">AWS Terrain Tiles</a>`
				: "") +
			`</div></div>`;
		// Keep the list where the user left it when adding waypoints or filtering.
		const list = el.querySelector(".dw-poi-list");
		if (list && scrollTop) list.scrollTop = scrollTop;
		this._restorePanelFocus(el, focus);
		this._map.getContainer().classList.toggle("dw-poi-panel-open",
			this._state !== "idle" && !collapsed);
	}

	_poiById(id) {
		return this._pois.find((poi) => poi.id === id) || null;
	}

	_onPanelClick(e) {
		const target = e.target && typeof e.target.closest === "function" ? e.target : null;
		if (!target) return;
		const act = target.closest("[data-poi-act]");
		if (act) {
			if (act.disabled || act.getAttribute?.("aria-disabled") === "true") return;
			const action = act.dataset.poiAct;
			if (action === "close") this.clear();
			else if (action === "refresh") this.search();
			else if (action === "build") { if (this._routeIsCurrent()) this._buildUpAhead(); }
			else if (action === "update-names") { if (this._routeIsCurrent()) this._updateNames(); }
			else if (action === "collapse") {
				const collapsed = this._panel.classList.toggle("dw-poi-panel--collapsed");
				this._renderPanel();
				if (!collapsed) this._map.fire("dw:panel-opened", { panel: "route-pois" });
			}
			return;
		}
		const gap = target.closest("[data-poi-gap]");
		if (gap) {
			this._showGap(gap.dataset.poiGap);
			return;
		}
		const chip = target.closest("[data-poi-cat]");
		if (chip) {
			const id = chip.dataset.poiCat;
			const hidden = new Set(this._prefs.hidden);
			if (hidden.has(id)) hidden.delete(id);
			else hidden.add(id);
			this._prefs.hidden = [...hidden];
			this._savePrefs();
			this._renderMarkers();
			this._renderPanel();
			return;
		}
		const remove = target.closest("[data-poi-remove]");
		if (remove) {
			if (!this._routeIsCurrent()) return;
			const poi = this._poiById(remove.dataset.poiRemove);
			if (poi) this._removeWaypoint(poi);
			return;
		}
		const add = target.closest("[data-poi-add]");
		if (add) {
			if (!this._routeIsCurrent()) return;
			const poi = this._poiById(add.dataset.poiAdd);
			if (poi) this._addWaypoint(poi);
			return;
		}
		const row = target.closest("[data-poi-row]");
		if (row) {
			const poi = this._poiById(row.dataset.poiRow);
			if (poi) this._focusPoi(poi);
		}
	}

	_onPanelChange(e) {
		const names = e.target && e.target.closest ? e.target.closest("[data-poi-names]") : null;
		if (names) {
			if (NAME_MODES.some((m) => m.id === names.value)) {
				this._prefs.nameMode = names.value;
				this._savePrefs();
				this._renderPanel();
			}
			return;
		}
		const select = e.target && e.target.closest ? e.target.closest("[data-poi-radius]") : null;
		if (!select) return;
		const radius = Number(select.value);
		if (!POI_RADIUS_OPTIONS.includes(radius)) return;
		this._prefs.radius = radius;
		this._savePrefs();
		this.search();
	}
}
