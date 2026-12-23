import { bases, overlays } from "../garmin/catalog.js";
import { lidar, raster, terrain } from "../garmin/tiles.js";
import { createTerrainSource, surveysAt } from "../lidar/source.js";
import { mountMapBar } from "../ui/map-bar.js";
import { camera, placements } from "./view.js";

// Google paints a canvas, not a Leaflet grid. Draw above the scene, below
// its controls. Never capture a map pixel or handle a Google pointer event.
function findMap() {
	for (const canvas of document.querySelectorAll('[role="application"] canvas, #scene canvas')) {
		if (canvas.closest(".custom-google-surface")) continue;
		const map = canvas.closest('[role="application"], #scene');
		const rect = canvas.getBoundingClientRect();
		if (map.clientWidth >= 200 && map.clientHeight >= 150 &&
			rect.width >= map.clientWidth / 2 && rect.height >= map.clientHeight / 2) return map;
	}
	return null;
}

function mount(map) {
	const source = createTerrainSource();
	const surface = document.createElement("div");
	surface.className = "custom-google-surface";
	surface.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;opacity:.65";
	surface.setAttribute("aria-hidden", "true");
	map.append(surface);
	// Keep the panel separate from Google's canvas input handlers and its search field.
	const anchor = document.createElement("div");
	anchor.id = "custom-google-layers";
	anchor.style.cssText = "position:fixed;z-index:1001;pointer-events:none";
	document.body.append(anchor);
	const host = document.createElement("div");
	const remove = mountMapBar({ getContainer: () => anchor }, host);
	const root = host.attachShadow({ mode: "open" });
	root.innerHTML = `
		<style>
			:host { min-height:0; font:15px/1.4 system-ui,sans-serif; color:#172f42; display:flex; flex-direction:column }
			[hidden] {display:none!important}
			* {box-sizing:border-box}
			select,button,input {width:100%; font:inherit; min-height:44px; margin:0; accent-color:#006da8; cursor:pointer}
			select,button {background:white; color:#064f80; padding:0 10px; border:1px solid #96afc1; border-radius:5px}
			button {font-weight:600}
			#toggle {border:none; white-space:nowrap}
			#panel {overflow:auto; overscroll-behavior:contain; touch-action:pan-y; min-height:0; padding:0 12px 12px; border-top:1px solid #cbd8df}
			label {display:block; margin-top:9px; font-weight:600}
			select {margin:4px 0; font-weight:400}
			label.row {display:flex;align-items:center;gap:10px;margin:0;font-weight:400;border-top:1px solid #d4dfe6}
			input[type=checkbox] {width:20px;flex:none}
			p {font-size:14px;margin:6px 0}
			#status {color:#793b00}
			:focus-visible {outline:2px solid #006da8;outline-offset:-2px}
		</style>
		<button id="toggle" aria-controls="panel" aria-expanded="false">Map layers</button>
		<div id="panel" hidden>
			<p id="status" role="status"></p>
			<button id="retry" hidden>Refresh view</button>
			<label>Map image<select id="base"><option value="">Google Maps only</option></select></label>
			<div id="terrain" hidden>
				<label>Survey<select id="survey"><option value="latest">Latest available terrain</option></select></label>
				<p>Latest may use coarser terrain outside LiDAR coverage.</p>
				<button id="find">Find surveys at map centre</button>
				<p id="note" role="status"></p>
				<label>View<select id="mode"><option value="shade">Hillshade</option><option value="relief">Local relief</option><option value="slope">Slope</option></select></label>
				<label class="row"><input type="checkbox" id="tracks">Lost Tracks</label>
				<p>Pink marks show possible benches. Confirm the path and access separately.</p>
			</div>
			<label>Layer opacity <output id="value">65%</output><input id="blend" type="range" min="0" max="100" value="65"></label>
			<strong>Overlays</strong>
			<div id="options"></div>
			<p>Approximate alignment. Use a flat, north-up map. Selected providers receive the area in view.</p>
			<button id="clear">Remove all layers</button>
		</div>`;
	const byId = id => root.getElementById(id);
	const base = byId("base"), survey = byId("survey"), panel = byId("panel"), toggle = byId("toggle");
	const choices = [...bases, lidar];
	for (const layer of choices) base.add(new Option(layer.label, layer.id));
	const boxes = overlays.map(layer => {
		const box = document.createElement("input"), label = document.createElement("label");
		box.type = "checkbox";
		label.className = "row";
		label.append(box, layer.label);
		byId("options").append(label);
		return box;
	});
	const credit = document.createElement("div");
	credit.style.cssText = "position:absolute;bottom:32px;left:8px;max-width:65%;font:11px/1.3 system-ui,sans-serif;background:#fffe;color:#192f40";
	anchor.append(credit);
	let render, lookup, frame, lastView, stalePath, pointer, timer;
	let selected = [];
	const view = () => camera(location.pathname, map.clientHeight);
	function message(text = "", retry = false) {
		byId("status").textContent = text;
		byId("retry").hidden = !retry;
		toggle.textContent = !panel.hidden ? "Close layers" : retry ? "Layers paused" : "Map layers";
	}
	function clear() {
		render?.abort();
		surface.replaceChildren();
		credit.textContent = "";
		clearTimeout(timer);
	}
	function paint() {
		clear();
		if (!selected.length) return message();
		const current = view();
		if (!current) return message("Open a flat map with a centre and zoom in the address bar.", true);
		if (pointer?.dragged || stalePath === location.pathname) return message("Waiting for the map position to update.", true);
		const width = map.clientWidth, height = map.clientHeight;
		if (width * height > 4096 * 2160) return message("Reduce the map window to display layers.", true);
		render = new AbortController();
		const { signal } = render;
		const settings = { survey: survey.value, mode: byId("mode").value, tracks: byId("tracks").checked };
		const credits = new Set();
		let pending = 0, failed = false, gap = false, min = 0;
		function report() {
			if (failed) return message("Some tiles didn’t load.", true);
			if (pending) return message("Loading layers…");
			if (min) return message(`Zoom in to level ${min} for all selected layers.`);
			if (gap) return message("No survey heights in parts of this view.");
			if (settings.tracks && selected.includes(lidar) && current.zoom < 17)
				return message("Zoom in to level 17 for Lost Tracks.");
			message();
		}
		for (const layer of selected) {
			const cells = placements(current, width, height, layer);
			if (!cells.length) { min = Math.max(min, layer.minZoom); continue; }
			const canvas = document.createElement("canvas");
			canvas.width = width;
			canvas.height = height;
			canvas.style.cssText = "position:absolute;inset:0;pointer-events:none";
			if (layer.id === "qld-parks") canvas.style.opacity = ".5";
			surface.append(canvas);
			credits.add(layer.credit);
			const context = canvas.getContext("2d");
			for (const cell of cells) {
				pending++;
				const load = layer === lidar ? terrain(source, cell.tile, settings, signal) : raster(layer, cell.tile, signal);
				load.then(image => {
					try {
						if (signal.aborted) return;
						if (!image) { gap = true; return; }
						context.drawImage(image, cell.left, cell.top, cell.width, cell.height);
					} finally { image?.close?.(); }
				}).catch(() => { failed = true; }).finally(() => {
					if (!signal.aborted && --pending === 0) report();
				});
			}
		}
		if (settings.tracks && selected.includes(lidar)) credits.add("Pink: possible benches only");
		credit.textContent = [...credits].join(" · ");
		report();
	}
	function stopLookup() {
		lookup?.abort();
		byId("find").disabled = false;
		byId("note").textContent = "";
	}
	function update() {
		selected = choices.filter(l => base.value === l.id).concat(overlays.filter((_, i) => boxes[i].checked));
		byId("terrain").hidden = !selected.includes(lidar);
		if (!selected.includes(lidar)) stopLookup();
		paint();
	}
	function open(show) {
		panel.hidden = !show;
		host.style.width = show ? "310px" : "auto";
		toggle.setAttribute("aria-expanded", String(show));
		message(byId("status").textContent, !byId("retry").hidden);
		if (show) {
			panel.scrollTop = 0;
			if (map.clientWidth < 1024) map.dispatchEvent(new CustomEvent("dw:panel-opened", { bubbles: true }));
		} else toggle.focus({ preventScroll: true });
	}
	toggle.onclick = () => open(panel.hidden);
	host.addEventListener("keydown", e => {
		if (e.key === "Escape") open(false);
		e.stopPropagation();
	});
	panel.addEventListener("change", e => { if (e.target !== byId("blend")) update(); });
	byId("blend").oninput = () => {
		const value = byId("blend").value;
		surface.style.opacity = String(value / 100);
		byId("value").textContent = value + "%";
	};
	byId("clear").onclick = () => {
		for (const box of boxes) box.checked = false;
		base.value = "";
		byId("tracks").checked = false;
		survey.value = "latest";
		byId("blend").value = 65;
		byId("blend").oninput();
		update();
		open(false);
	};
	byId("retry").onclick = () => { stalePath = null; paint(); };
	byId("find").onclick = async () => {
		const point = view();
		if (!point || stalePath === location.pathname) return message("Check the map position first.", true);
		stopLookup();
		lookup = new AbortController();
		const { signal } = lookup;
		byId("find").disabled = true;
		byId("note").textContent = "Finding surveys…";
		try {
			const found = await surveysAt(point.lat, point.lng, signal);
			if (signal.aborted) return;
			const pin = survey.selectedOptions[0];
			survey.replaceChildren(survey.options[0]);
			if (pin.value !== "latest") survey.add(pin);
			for (const item of found) if (item.id !== pin.value) survey.add(new Option(item.label, item.id));
			survey.value = pin.value;
			byId("note").textContent = found.length ? "Choose a survey above." : "No named surveys here.";
		} catch {
			if (!signal.aborted) byId("note").textContent = "Survey lookup failed. Try again.";
		} finally {
			if (!signal.aborted) byId("find").disabled = false;
		}
	};
	// The camera in the address bar lags gestures. Hide the previous view
	// immediately and leave it hidden if Google doesn't supply a new position.
	function moving() {
		if (!selected.length) return;
		stalePath = location.pathname;
		clear();
		stopLookup();
		message("Waiting for the map position to update.", true);
	}
	function down(e) { pointer = { x: e.clientX, y: e.clientY }; }
	function move(e) {
		if (pointer && Math.hypot(pointer.x - e.clientX, pointer.y - e.clientY) > 4 && !pointer.dragged) {
			pointer.dragged = true;
			moving();
		}
	}
	function up() {
		if (!pointer) return;
		pointer = null;
		if (stalePath !== location.pathname && selected.length && !surface.childElementCount) schedule();
	}
	function schedule() {
		clear();
		stopLookup();
		timer = setTimeout(paint, 300);
	}
	const events = new AbortController();
	const listen = (node, type, fn) => node.addEventListener(type, fn, { passive: true, capture: true, signal: events.signal });
	listen(map, "pointerdown", down);
	listen(window, "pointermove", move);
	listen(window, "pointerup", up);
	listen(window, "pointercancel", up);
	listen(map, "wheel", moving);
	listen(map, "dblclick", moving);
	function sync() {
		const rect = map.getBoundingClientRect();
		const frameKey = [rect.left, rect.top, rect.width, rect.height].join();
		if (frame !== frameKey) {
			const offset = rect.height > 360 ? 80 : 48;
			Object.assign(anchor.style, { left: rect.left + "px", top: (rect.top + offset) + "px",
				width: rect.width + "px", height: (rect.height - offset) + "px" });
			frame = frameKey;
		}
		const key = `${frame}:${location.pathname}`;
		if (lastView === key) return;
		lastView = key;
		if (stalePath !== location.pathname) stalePath = null;
		if (selected.length) schedule();
	}
	sync();
	return {
		surface, sync,
		destroy() {
			clear();
			stopLookup();
			events.abort();
			source.clear();
			remove();
			anchor.remove();
			surface.remove();
		},
	};
}

let map, active;
function reconcile() {
	if (!document.body) return;
	const next = /^\/maps(?:\/|$)/.test(location.pathname) ? findMap() : null;
	if (map !== next || (active && !active.surface.isConnected)) {
		active?.destroy();
		map = next;
		active = map ? mount(map) : null;
	} else active?.sync();
}
reconcile();
setInterval(reconcile, 300);
