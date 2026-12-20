import { LayerProvider } from "../layers/provider-factories.js";
import { pollingDataLayer } from "../layers/polling-data-layer.js";
import { gmJsonGet } from "../utils/http.js";
import { _escHtml, esc } from "../utils/html.js";
import { getWazeToken } from "./waze-token.js";

const validPosition = (x, y) => Number.isFinite(x) && Math.abs(x) <= 180 &&
	Number.isFinite(y) && Math.abs(y) <= 90;
const STALE_COLOR_3D = "#9E9E9E"; // 3D dots ignore marker opacity
const STALE_OPACITY = 0.5;

export class FlightsLayerProvider extends LayerProvider {
	create() {
		const OPENSKY = "https://opensky-network.org/api/states/all";
		const markStale = group => {
			if (!group._dwFlights?.size || group._dwStale) return;
			group._dwStale = true;
			const note = "Not updated since " + new Date(group._dwReceived).toLocaleTimeString();
			for (const m of group._dwFlights.values()) {
				if (!group.hasLayer(m)) continue;
				m.setOpacity(STALE_OPACITY);
				m.setTooltipContent(m._dwTip + esc`<br><i>${note}</i>`);
				m._dwData = { name: `${m._dwData.name}: ${note}`, color: STALE_COLOR_3D };
			}
			group._map.fire("dw:shapeschange");
		};
		const renderStates = (group, states) => {
			// Delta update keyed by ICAO24 (s[0], stable per aircraft):
			// reuse existing markers so minor 10s poll moves don't rebuild DOM.
			const prev = group._dwFlights instanceof Map
				? group._dwFlights : new Map();
			const next = new Map();
			for (const s of states) {
				const lon = s[5],
					lat = s[6];
				const id = s[0];
				if (next.has(id)) continue;
				const callsign = String(s[1] || "").trim() || id;
				const track = Number.isFinite(s[10]) ? s[10] : 0;
				const onGround = s[8];
				const altM = s[7];
				const speedMs = s[9];
				const country = s[2] || "";
				const altStr =
					altM != null ? Math.round(altM) + "\u202fm" : "\u2014";
				const spdStr =
					speedMs != null
						? Math.round(speedMs * 1.944) + "\u202fkts"
						: "\u2014";
				const fill = onGround ? "#aaa" : "#FFE066";
				const stroke = onGround ? "#666" : "#444";
				const plane =
					`<svg viewBox="0 0 20 20" width="20" height="20" xmlns="http://www.w3.org/2000/svg">` +
					`<g transform="translate(10,10) rotate(${track})">` +
					`<ellipse rx="1.5" ry="7" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/>` +
					`<polygon points="0,-2 -9,4 -8,5.5 0,2 8,5.5 9,4" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/>` +
					`<polygon points="0,5 -4,8 -3.5,9 0,7 3.5,9 4,8" fill="${fill}" stroke="${stroke}" stroke-width="0.6"/>` +
					`</g></svg>`;
				const icon = L.divIcon({
					className: "dw-flight-icon",
					html: plane,
					iconSize: [20, 20],
					iconAnchor: [10, 10],
				});
				const tip = esc`<b>${callsign}</b><br>Alt: ${altStr}&nbsp; Speed: ${spdStr}<br>${country}`;
				let m = prev.get(id);
				if (m && group.hasLayer(m)) {
					m.setLatLng([lat, lon]);
					if (group._dwStale) m.setOpacity(1);
					if (m._dwIconKey !== plane) { m.setIcon(icon); m._dwIconKey = plane; }
					m.setTooltipContent(tip);
					prev.delete(id);
				} else {
					m = L.marker([lat, lon], {
						icon,
						pane: "dwFlightsPane",
						interactive: true,
					}).bindTooltip(tip, { className: "dw-flight-tip", sticky: true })
						.addTo(group);
					m._dwIconKey = plane;
				}
				m._dwTip = tip;
				m._dwData = { name: callsign };
				next.set(id, m);
			}
			for (const m of prev.values()) {
				if (group.hasLayer(m)) group.removeLayer(m);
			}
			if (!group._dwFlights) group.once("remove", () => clearTimeout(group._dwExpiry));
			group._dwFlights = next;
			group._dwStale = false;
			group._dwReceived = Date.now();
			// Bound the lifetime even if the next poll hangs or the tab is hidden.
			clearTimeout(group._dwExpiry);
			if (next.size) group._dwExpiry = setTimeout(() => {
				group.clearLayers();
				next.clear();
			}, 60000);
			// Moving existing markers doesn't generate layeradd/layerremove.
			group._map.fire("dw:shapeschange");
		};

		const FlightsLayer = pollingDataLayer({
			pane: "dwFlightsPane", paneZIndex: 450,
			minZoom: 6, pollMs: 10000,
			attribution: 'Flights © <a href="https://opensky-network.org" target="_blank" rel="noreferrer">OpenSky Network</a>',
			fetch: (map, group, _layer, isCurrent, done) => {
				const b = map.getBounds();
				const url = OPENSKY +
					"?lamin=" + b.getSouth().toFixed(3) +
					"&lomin=" + b.getWest().toFixed(3) +
					"&lamax=" + b.getNorth().toFixed(3) +
					"&lomax=" + b.getEast().toFixed(3);
				gmJsonGet(url, (err, data) => {
					done();
					if (!isCurrent()) return;
					// OpenSky uses null for no aircraft. An error body or unreadable
					// list is not evidence that every aircraft has left.
					if (err || !(data?.states === null || Array.isArray(data?.states))) return markStale(group);
					const states = data.states || [];
					const valid = states.filter(s => Array.isArray(s) && typeof s[0] === "string" &&
						s[0] && validPosition(s[5], s[6]));
					if (states.length && !valid.length) return markStale(group);
					renderStates(group, valid);
				});
			},
		});
		return new FlightsLayer();
	}
}

export class WazeLayerProvider extends LayerProvider {
	create() {
		const GEORSS = "https://www.waze.com/live-map/api/georss";
		const POLL_MS = 30000;

		// Waze shards the world across three server environments; the
		// wrong env returns an empty result set rather than an error.
		function wazeEnv(lat, lon) {
			if (lat >= 29 && lat <= 34 && lon >= 34 && lon <= 36) return "il";
			if (lat >= 12 && lat <= 76 && lon >= -170 && lon <= -48) return "na";
			return "row";
		}

		const ALERT_STYLE = {
			POLICE:        { glyph: "\u{1F46E}", color: "#4A89F3" },
			ACCIDENT:      { glyph: "\u{1F4A5}", color: "#E74C3C" },
			HAZARD:        { glyph: "⚠️", color: "#F0A500" },
			WEATHERHAZARD: { glyph: "⚠️", color: "#F0A500" },
			ROAD_CLOSED:   { glyph: "⛔", color: "#C0392B" },
			JAM:           { glyph: "\u{1F697}", color: "#E67E22" },
			CONSTRUCTION:  { glyph: "\u{1F6A7}", color: "#E67E22" },
			CHIT_CHAT:     { glyph: "\u{1F4AC}", color: "#90A4AE" },
		};
		const DEFAULT_STYLE = { glyph: "\u{1F4CD}", color: "#90A4AE" };
		// Jam severity is 0-5 (5 = standstill); index by clamped level.
		const JAM_COLORS =
			["#7CB342", "#C0CA33", "#F0A500", "#E67E22", "#D9534F", "#7F1D1D"];

		// Wazer "mood" is Waze's avatar id. Base moods are 1-60 (matching
		// Waze's own enum); FIRST_CUSTOM_MOOD=100, so anything >=100 is a
		// paid/seasonal custom avatar with no base emotion — Waze itself
		// renders those as the default "happy" face, so we do too. Female
		// variants (14-26) map to the same emoji as their base.
		const MOOD_EMOJI = {
			1: "🙂", 14: "🙂",          // HAPPY
			2: "😢", 15: "😢",          // SAD
			3: "😠", 16: "😠",          // MAD
			4: "😐", 17: "😐",          // BORED
			5: "💨", 18: "💨",          // SPEEDY
			6: "😋", 19: "😋",          // STARVING
			7: "😴", 20: "😴",          // SLEEPY
			8: "😎", 21: "😎",          // COOL
			9: "😍", 22: "😍",          // IN_LOVE
			10: "😂", 23: "😂",         // LOL
			11: "😌", 24: "😌",         // PEACEFUL
			12: "🎤", 25: "🎤",         // SINGING
			13: "🤔", 26: "🤔",         // WONDERING
			27: "🤖", 28: "👾", 29: "🦕", // ROBOT, BIT, DINO
			30: "😫", 31: "😫",         // BUSY
			32: "🏃", 33: "🏃",         // IN_A_HURRY
			34: "👶", 35: "👹",         // BABY, MONSTER
			36: "🦆", 37: "🦆",         // DUCK
			38: "🤓", 39: "🤓",         // GEEK
			40: "😏", 41: "😏",         // SARCASTIC
			42: "😊", 43: "😊",         // SHY
			44: "🤒", 45: "🤒",         // SICK
			46: "🥷", 47: "🥷",         // NINJA
			48: "🐶", 49: "🐱",         // DOG, CAT
			50: "🌻", 51: "🧟", 52: "😤", 53: "😤", // SUNFLOWER, ZOMBIE, PROUD
			54: "🗑️", 55: "❄️", 56: "👨‍🔬", 57: "🐛", // GARBAGE, SNOW, ALBERT, BUG_BUSTER
			58: "🏍️", 59: "🏍️",        // BIKER_RED, BIKER_DARK
		};
		const moodEmoji = (m) => MOOD_EMOJI[m] || "🙂";
		// Wazer marker: the mood emoji on a blue disc (keeps the "live
		// driver" identity while replacing the bare dot).
		const wazerIcon = (emoji) => L.divIcon({
			className: "dw-waze-user-icon",
			html: `<div style="background:#33ccff;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;line-height:1;border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.5);">${emoji}</div>`,
			iconSize: [20, 20], iconAnchor: [10, 10],
		});

		const agoStr = (ms) => {
			if (!ms) return "";
			const s = Math.max(0, (Date.now() - ms) / 1000);
			if (s < 90) return Math.round(s) + "s ago";
			if (s < 5400) return Math.round(s / 60) + " min ago";
			return (s / 3600).toFixed(1) + " h ago";
		};
		const titleCase = (s) => String(s || "").replace(/_/g, " ")
			.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
		// Prefer the (more specific) subtype, e.g. "Police With Mobile
		// Camera", falling back to the coarse type.
		const alertTitle = (a) => titleCase(a.subtype || a.type) || "Report";
		const placeStr = (o) =>
			[o.street, o.city].filter(Boolean).join(", ");
		// Count community thumbs-up on an alert's comment thread.
		const thumbsCount = (a) => {
			if (typeof a.nThumbsUp === "number") return a.nThumbsUp;
			if (Array.isArray(a.comments))
				return a.comments.filter((c) => c && c.isThumbsUp).length;
			return 0;
		};
		// Trim + cap free-text so a giant council road-closure notice
		// doesn't blow the tooltip out.
		const clip = (s, n) => {
			const t = String(s || "").trim().replace(/\s+/g, " ");
			return t.length > n ? t.slice(0, n - 1) + "…" : t;
		};

		const markStale = group => {
			if (!group._dwWaze?.size || group._dwStale) return;
			group._dwStale = true;
			const note = "Not updated since " + new Date(group._dwReceived).toLocaleTimeString();
			for (const [key, lyr] of group._dwWaze) {
				if (!group.hasLayer(lyr)) continue;
				// Don't keep showing a previous speed or a frozen "0s ago".
				const title = key.startsWith("u:") ? "Waze driver" : lyr._dwData?.name || "Traffic";
				lyr.setTooltipContent(esc`<b>${title}</b><br><i>${note}</i>`);
				if (key.startsWith("j:")) {
					lyr.setStyle({ color: STALE_COLOR_3D, opacity: 0.4 });
				} else {
					lyr.setOpacity(STALE_OPACITY);
					lyr._dwData = { color: STALE_COLOR_3D, name: `${title}: ${note}` };
				}
			}
			group._map.fire("dw:shapeschange");
		};

		const render = (group, data) => {
			// A type can be absent, but an error body isn't an empty road.
			const lists = [data?.alerts, data?.jams, data?.users];
			if (data?.error || !lists.some(Array.isArray) || lists.some(v => v != null && !Array.isArray(v))) {
				return markStale(group);
			}
			// Delta update keyed by stable id, same pattern as flights:
			// alerts are static and jams only mutate speed/level, so
			// 30s polls mostly reuse existing DOM.
			const prev = group._dwWaze instanceof Map
				? group._dwWaze : new Map();
			const next = new Map();
			const keep = (key, make, update) => {
				if (next.has(key)) return;
				let lyr = prev.get(key);
				if (lyr && group.hasLayer(lyr)) {
					update(lyr);
					if (group._dwStale && !key.startsWith("j:")) lyr.setOpacity(1);
					prev.delete(key);
				} else {
					lyr = make();
					if (!lyr) return;
					lyr.addTo(group);
				}
				next.set(key, lyr);
			};

			for (const a of data.alerts || []) {
				const loc = a?.location;
				if (!a?.id || !loc || !validPosition(loc.x, loc.y)) continue;
				const style = ALERT_STYLE[a.type] || DEFAULT_STYLE;
				const title = alertTitle(a);
				const meta = [placeStr(a), agoStr(a.pubMillis)]
					.filter(Boolean).join(" · ");
				const thumbs = thumbsCount(a);
				const thumbStr = thumbs ? ` · \u{1F44D} ${thumbs}` : "";
				// Reporter's free-text note (e.g. "Pothole Detected",
				// "Disabled Car Ahead", closure schedules).
				const desc = clip(a.reportDescription, 160);
				const descStr = desc ? esc`<br><i>${desc}</i>` : "";
				// Attribution — usually an official feed (Waymo, HAAS,
				// council road-works), occasionally a community handle.
				const by = clip(a.reportBy || a.provider, 48);
				const byStr = by ? esc`<br><span class="dw-cad-sub">via ${by}</span>` : "";
				const metaStr = (meta || thumbStr)
					? esc`<br><span class="dw-cad-sub">${meta}${thumbStr}</span>` : "";
				const tip = esc`<b>${style.glyph} ${title}</b>` +
					descStr + metaStr + byStr;
				const details = { color: style.color, name: title + (a.street ? " — " + a.street : "") };
				const alertIcon = () => L.divIcon({
					className: "dw-waze-icon",
					html: `<div style="background:${style.color};width:22px;height:22px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;border:2px solid #fff;box-shadow:0 0 3px rgba(0,0,0,.6);">${style.glyph}</div>`,
					iconSize: [22, 22], iconAnchor: [11, 11],
				});
				keep("a:" + a.id, () => {
					const m = L.marker([loc.y, loc.x], {
						icon: alertIcon(), pane: "dwWazePane", interactive: true,
					}).bindTooltip(tip, { className: "dw-waze-tip", sticky: true });
					m._dwData = details;
					return m;
				}, m => {
					m.setLatLng([loc.y, loc.x]);
					if (m._dwData.color !== details.color) m.setIcon(alertIcon());
					m._dwData = details;
					m.setTooltipContent(tip);
				});
			}

			for (const j of data.jams || []) {
				if (j?.id == null || !Array.isArray(j.line) || j.line.length < 2)
					continue;
				const pts = j.line
					.filter((p) => p && validPosition(p.x, p.y))
					.map((p) => [p.y, p.x]);
				if (pts.length < 2) continue;
				const level = Math.max(0, Math.min(5, j.level || 0));
				const color = JAM_COLORS[level];
				// `speed` is m/s; `delay` (when present) is seconds lost.
				const kmh = j.speed != null ? Math.round(j.speed * 3.6) : null;
				const spdStr = kmh != null ? kmh + " km/h" : "";
				const delayStr = j.delay > 0
					? "+" + Math.round(j.delay / 60) + " min" : "";
				const lenStr = j.length != null
					? (j.length / 1000).toFixed(1) + " km" : "";
				const place = placeStr(j);
				// endNode names the cross-street the jam clears at.
				const endTo = clip(j.endNode, 40);
				const head = "Traffic" +
					(place ? " — " + place : "") +
					(endTo ? " → " + endTo : "");
				const meta = [spdStr, delayStr, lenStr, agoStr(j.updateMillis)]
					.filter(Boolean).join(" · ");
				// Waze often attributes a jam to the alert that caused it
				// (crash / hazard / construction) — name it if present.
				const ca = j.causeAlert;
				const cause = ca
					? clip(alertTitle(ca) +
						(ca.reportDescription ? " — " + ca.reportDescription : ""), 140)
					: "";
				const causeStr = cause
					? esc`<br><span class="dw-cad-sub">Cause: ${cause}</span>` : "";
				const tip = esc`<b>\u{1F697} ${head}</b>` +
					(meta ? esc`<br><span class="dw-cad-sub">${meta}</span>` : "") +
					causeStr;
				keep("j:" + j.id, () =>
					L.polyline(pts, {
						pane: "dwWazePane", color, weight: 5, opacity: 0.8,
						interactive: true,
					}).bindTooltip(tip, { className: "dw-waze-tip", sticky: true }),
				(pl) => {
					pl.setLatLngs(pts);
					pl.setStyle({ color, opacity: 0.8 });
					pl.setTooltipContent(tip);
				});
			}

			for (const u of data.users || []) {
				const loc = u?.location;
				if (u?.id == null || !loc || !validPosition(loc.x, loc.y))
					continue;
				// The public georss anonymises wazers: userName is "guest"
				// for everyone but you/your friends, and there's no heading
				// or destination. Surface what's actually there — name when
				// present, speed when the region includes it, and the live
				// coordinates (which is the one thing that always updates).
				const named = u.userName && u.userName !== "guest"
					? u.userName : "";
				const title = named || "Active Waze driver";
				const spd = u.speed != null && u.speed > 0
					? Math.round(u.speed * 3.6) + " km/h" : "";
				const coords = loc.y.toFixed(5) + ", " + loc.x.toFixed(5);
				const meta = [spd, coords].filter(Boolean).join(" · ");
				const emoji = moodEmoji(u.mood);
				const tip = esc`<b>${emoji} ${title}</b><br>` +
					esc`<span class="dw-cad-sub">${meta}</span>`;
				keep("u:" + u.id, () => {
					const m = L.marker([loc.y, loc.x], {
						icon: wazerIcon(emoji), pane: "dwWazePane", interactive: true,
					}).bindTooltip(tip, { className: "dw-waze-tip", sticky: true });
					m._dwEmoji = emoji;
					m._dwData = { color: "#33ccff", name: title };
					return m;
				}, (m) => {
					m.setLatLng([loc.y, loc.x]);
					m._dwData = { color: "#33ccff", name: title };
					if (m._dwEmoji !== emoji) { m.setIcon(wazerIcon(emoji)); m._dwEmoji = emoji; }
					m.setTooltipContent(tip);
				});
			}

			if (!next.size && lists.some(list => list?.length)) return markStale(group);
			for (const lyr of prev.values()) {
				if (group.hasLayer(lyr)) group.removeLayer(lyr);
			}
			if (!group._dwWaze) group.once("remove", () => {
				clearTimeout(group._dwFade);
				clearTimeout(group._dwExpiry);
			});
			group._dwWaze = next;
			group._dwStale = false;
			group._dwReceived = Date.now();
			// Bound the lifetime even if a reply never arrives. Count from
			// the last valid view, not from the most recent failure.
			clearTimeout(group._dwFade);
			clearTimeout(group._dwExpiry);
			if (next.size) {
				group._dwFade = setTimeout(() => markStale(group), 2 * POLL_MS);
				group._dwExpiry = setTimeout(() => {
					group.clearLayers();
					next.clear();
				}, 3 * POLL_MS);
			}
			group._map.fire("dw:shapeschange");
		};

		const WazeLayer = pollingDataLayer({
			pane: "dwWazePane", paneZIndex: 445,
			minZoom: 9, pollMs: POLL_MS,
			attribution: 'Traffic © <a href="https://www.waze.com/live-map" target="_blank" rel="noreferrer">Waze</a>',
			fetch: (map, group, _layer, isCurrent, done) => {
				const b = map.getBounds();
				const c = map.getCenter();
				const url = GEORSS +
					"?top=" + b.getNorth().toFixed(6) +
					"&bottom=" + b.getSouth().toFixed(6) +
					"&left=" + b.getWest().toFixed(6) +
					"&right=" + b.getEast().toFixed(6) +
					"&env=" + wazeEnv(c.lat, c.lng) +
					"&types=alerts,traffic,users";
				const failed = () => {
					done();
					if (isCurrent()) markStale(group);
				};
				getWazeToken().then((token) => {
					if (!isCurrent()) return done();
					if (!token) return failed();
					gmJsonGet(url, {
						headers: {
							Referer: "https://www.waze.com/live-map",
							"X-Recaptcha-Token": token,
						},
					}, (err, data) => {
						if (err) return failed();
						done();
						if (isCurrent()) render(group, data);
					});
				}, failed);
			},
		});
		return new WazeLayer();
	}
}

export class MarineTrafficLayerProvider extends LayerProvider {
	create() {
		const MAX_TILES = 25;
		// How long a ship may stay on the map while its tile keeps failing.
		const MAX_STALE_MS = 10 * 60 * 1000;
		const MT_BASE = "https://www.marinetraffic.com/getData/get_data_json_4";

		// Leaflet can pan through ±180° into another copy of the world.
		// Count columns in that view, wrapping only the service tile keys.
		const wrapX = (x, n) => ((x % n) + n) % n;
		function latLonToTile(lat, lon, z) {
			lat = Math.max(-85.0511, Math.min(85.0511, lat));
			const n = Math.pow(2, z);
			const x = Math.floor(((lon + 180) / 360) * n);
			const rad = (lat * Math.PI) / 180;
			const y = Math.floor(
				((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
			);
			return {
				x,
				y: Math.max(0, Math.min(n - 1, y)),
			};
		}

		function shipColor(type) {
			const t = parseInt(type) || 0;
			if (t === 7) return "#5B9BD5";
			if (t === 8) return "#D9534F";
			if (t === 6) return "#9B59B6";
			if (t === 4) return "#F0A500";
			if (t === 3) return "#2ECC71";
			if (t === 5) return "#2980B9";
			if (t >= 70 && t < 80) return "#5B9BD5";
			if (t >= 80 && t < 90) return "#D9534F";
			if (t >= 60 && t < 70) return "#9B59B6";
			if (t >= 40 && t < 50) return "#F0A500";
			if (t === 30) return "#2ECC71";
			if (t >= 36 && t <= 37) return "#2980B9";
			return "#90A4AE";
		}

		const shipKey = (v) => {
			const mmsi = v.MMSI || v.mmsi;
			if (mmsi && mmsi !== "0") return "m:" + mmsi;
			return v.SHIP_ID ? "s:" + v.SHIP_ID : `${v.LAT ?? v.lat},${v.LON ?? v.lon}`;
		};

		// Rows from a tile reply, or null when it isn't a vessel list. Error
		// bodies can arrive with HTTP 200, so null must not be read as "no ships".
		function tileRows(parsed) {
			const raw = [parsed?.data?.rows, parsed?.data, parsed].find(Array.isArray);
			if (!raw) return null;
			if (!raw.length) return [];
			const header = Array.isArray(raw[0]) ? raw[0] : null;
			const rows = header ? raw.slice(1).filter(Array.isArray).map(row =>
				Object.fromEntries(header.map((h, i) => [h, row[i]]))) : raw;
			const valid = rows.filter(v => Number.isFinite(parseFloat(v?.LAT ?? v?.lat)) &&
				Number.isFinite(parseFloat(v?.LON ?? v?.lon)));
			return valid.length || (header && raw.length === 1 && header.some(h => /^lat$/i.test(h))) ? valid : null;
		}

		// Add the last known ships that lie inside tiles that failed this time.
		// Everything else is dropped, so the store never outgrows the view.
		function keepFailedTileShips(vessels, prev, failed, tileZ) {
			const oldest = Date.now() - MAX_STALE_MS;
			for (const [key, rec] of prev) {
				if (vessels.has(key) || rec.at < oldest) continue;
				const lat = parseFloat(rec.row.LAT ?? rec.row.lat);
				const lon = parseFloat(rec.row.LON ?? rec.row.lon);
				const t = latLonToTile(lat, lon, tileZ);
				if (failed.has(wrapX(t.x, 2 ** tileZ) + "/" + t.y)) vessels.set(key, { ...rec, stale: true });
			}
		}

		function renderShip(group, v) {
			const fill = shipColor(v.type);
			const svg =
				`<svg viewBox="0 0 14 20" width="14" height="20" xmlns="http://www.w3.org/2000/svg">` +
				`<g transform="translate(7,10) rotate(${v.hdg})">` +
				`<polygon points="0,-9 4.5,8 0,5 -4.5,8" fill="${fill}" stroke="#333" stroke-width="0.7"/>` +
				`</g></svg>`;
			const icon = L.divIcon({ className: "dw-marine-icon", html: svg,
				iconSize: [14, 20], iconAnchor: [7, 10] });
			const note = v.stale
				? "Not updated since " + new Date(v.at).toLocaleTimeString() : "";
			const stale = note ? esc`<br><i>${note}</i>` : "";
			const m = L.marker([v.lat, v.lon], { icon, pane: "dwMarinePane", interactive: true,
				opacity: v.stale ? STALE_OPACITY : 1 })
				.bindTooltip(
					esc`<b>${v.name}</b><br>MMSI: ${v.mmsi}<br>Speed: ${v.spdKts} kts Hdg: ${Math.round(v.hdg)}°` + stale,
					{ className: "dw-marine-tip", sticky: true });
			// Mapbox draws `label` on every dot. Keep the detail in the hover text.
			m._dwData = { name: note ? `${v.name}: ${note}` : v.name };
			if (note) m._dwData.color = STALE_COLOR_3D;
			m.addTo(group);
		}

		function renderCluster(group, map, lat, lon, vessels) {
			const count = vessels.length;
			const size = count < 6 ? 22 : count < 21 ? 28 : 36;
			const fontPx = Math.round(size * 0.42);
			const fill = count < 6 ? "#5b9bd5" : count < 21 ? "#2e6a98" : "#1c4870";
			const icon = L.divIcon({
				className: "dw-marine-cluster",
				html: `<div style="background:${fill};color:#fff;width:${size}px;height:${size}px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:bold ${fontPx}px/1 sans-serif;border:2px solid rgba(255,255,255,0.85);box-shadow:0 0 4px rgba(0,0,0,.5);">${count}</div>`,
				iconSize: [size, size], iconAnchor: [size / 2, size / 2],
			});
			const sample = vessels.slice(0, 5).map((v) => _escHtml(v.name)).join("<br>");
			const more = vessels.length > 5 ? `<br><i>+${vessels.length - 5} more</i>` : "";
			const staleCount = vessels.filter((v) => v.stale).length;
			const stale = staleCount ? `<br><i>${staleCount} not updated</i>` : "";
			const m = L.marker([lat, lon], { icon, pane: "dwMarinePane", interactive: true,
				opacity: staleCount === count ? STALE_OPACITY : 1 })
				.bindTooltip(
					`<b>${count} vessels</b><br><span class="dw-cad-sub">${sample}${more}${stale}</span>`,
					{ className: "dw-marine-tip", sticky: true })
				.on("click", () => {
					const zoom = Math.min(map.getZoom() + 2, map.getMaxZoom());
					const noMotion = window.matchMedia &&
						window.matchMedia("(prefers-reduced-motion: reduce)").matches;
					if (noMotion) map.setView([lat, lon], zoom, { animate: false });
					else map.flyTo([lat, lon], zoom, { duration: 0.5 });
				});
			m._dwData = { name: `${count} vessels` + (staleCount ? `, ${staleCount} not updated` : "") };
			if (staleCount === count) m._dwData.color = STALE_COLOR_3D;
			m.addTo(group);
		}

		function renderRows(group, map, records) {
			group.clearLayers();
			const pick = (obj, ...keys) => {
				for (const k of keys) {
					const v = obj[k];
					if (v !== undefined && v !== null && v !== "") return v;
				}
				return "";
			};
			const vessels = [];
			const centerLng = map.getCenter().lng;
			for (const { row: v, at, stale } of records) {
				const lat = parseFloat(pick(v, "LAT", "lat"));
				const lng = parseFloat(pick(v, "LON", "lon"));
				if (!isFinite(lat) || !isFinite(lng)) continue;
				// Cluster and draw in the visible copy; keep the original row for retries.
				const lon = lng + 360 * Math.round((centerLng - lng) / 360);
				const name = String(pick(v, "SHIPNAME", "shipname", "NAME", "name", "MMSI") || "").trim() || "Unknown";
				const mmsi = pick(v, "MMSI", "mmsi") || "";
				const type = parseInt(pick(v, "SHIPTYPE", "shiptype", "TYPE", "type") || "0") || 0;
				const hdg  = parseFloat(pick(v, "HEADING", "heading", "COURSE", "course") || "0") || 0;
				const rawSpd = parseFloat(pick(v, "SPEED", "speed") || "0") || 0;
				const spdKts = rawSpd > 102 ? (rawSpd / 10).toFixed(1) : rawSpd.toFixed(1);
				vessels.push({ lat, lon, name, mmsi, type, hdg, spdKts, at, stale });
			}
			if (!vessels.length) return;
			const CELL_PX = 50;
			const zoom = map.getZoom();
			const cells = new Map();
			for (const v of vessels) {
				const pt = map.project([v.lat, v.lon], zoom);
				const key = Math.floor(pt.x / CELL_PX) + "/" + Math.floor(pt.y / CELL_PX);
				let cell = cells.get(key);
				if (!cell) { cell = { vessels: [], sumLat: 0, sumLon: 0 }; cells.set(key, cell); }
				cell.vessels.push(v);
				cell.sumLat += v.lat;
				cell.sumLon += v.lon;
			}
			for (const cell of cells.values()) {
				if (cell.vessels.length === 1) {
					renderShip(group, cell.vessels[0]);
				} else {
					renderCluster(group, map,
						cell.sumLat / cell.vessels.length,
						cell.sumLon / cell.vessels.length,
						cell.vessels);
				}
			}
		}

		const MTLayer = pollingDataLayer({
			pane: "dwMarinePane", paneZIndex: 440,
			minZoom: 6, pollMs: 20000,
			attribution: 'Vessels © <a href="https://www.marinetraffic.com" target="_blank" rel="noreferrer">MarineTraffic</a>',
			fetch: (map, group, _layer, isCurrent, done) => {
				let tileZ = Math.min(Math.floor(map.getZoom()), 8);
				const b = map.getBounds();
				const center = map.getCenter();
				const west = b.getWest(), east = b.getEast() < west ? b.getEast() + 360 : b.getEast();
				let nw, se, columns;
				// A wide screen needs more tiles than the limit. Use coarser ones
				// rather than leaving the bottom of the map without ships.
				for (;; tileZ--) {
					nw = latLonToTile(b.getNorth(), west, tileZ);
					se = latLonToTile(b.getSouth(), east, tileZ);
					columns = Math.min(2 ** tileZ, se.x - nw.x + 1);
					if (columns * (se.y - nw.y + 1) <= MAX_TILES || tileZ <= 0) break;
				}
				const apiZ = tileZ + 1;
				const tiles = [];
				for (let y = nw.y; y <= se.y; y++) {
					for (let i = 0; i < columns; i++) {
						tiles.push({ x: wrapX(nw.x + i, 2 ** tileZ), y });
					}
				}
				if (!tiles.length) { done(); return; }
				const vessels = new Map(); // ship key -> { row, at, stale }
				const failed = new Set();
				let remaining = tiles.length;
				const referer = `https://www.marinetraffic.com/en/ais/home/centerx:${center.lng.toFixed(1)}/centery:${center.lat.toFixed(1)}/zoom:${tileZ}`;
				const tileDone = () => {
					if (--remaining) return;
					done();
					if (!isCurrent()) return;
					if (failed.size && group._dwMarine) {
						keepFailedTileShips(vessels, group._dwMarine, failed, tileZ);
					}
					group._dwMarine = vessels;
					renderRows(group, map, vessels.values());
				};
				for (const { x, y } of tiles) {
					const url = `${MT_BASE}/z:${apiZ}/X:${x}/Y:${y}/station:0`;
					gmJsonGet(url, {
						headers: {
							"Accept": "*/*",
							"X-Requested-With": "XMLHttpRequest",
							"Referer": referer,
						},
					}, (err, parsed) => {
						const rows = err ? null : tileRows(parsed);
						if (!rows) failed.add(x + "/" + y);
						const at = Date.now();
						for (const row of rows || []) {
							const key = shipKey(row);
							if (!vessels.has(key)) vessels.set(key, { row, at, stale: false });
						}
						tileDone();
					});
				}
			},
		});
		return new MTLayer();
	}
}
