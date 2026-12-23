import { mountMapBar } from "../ui/map-bar.js";
import { surveysAt } from "../lidar/source.js";
import { bases, overlays } from "./catalog.js";
import { visibleGrid } from "./grid.js";
import { lidar, makeTiles } from "./tiles.js";

function mount(pane) {
	const map = pane.closest(".leaflet-container");
	const host = document.createElement("div");
	host.className = "gc-course-layers";
	const remove = mountMapBar({ getContainer: () => map }, host);
	const credit = document.createElement("div");
	credit.style.cssText = "position:absolute;bottom:0;left:0;z-index:800;max-width:60%;background:#fffe;" +
		"color:#162b38;font:11px/1.25 system-ui,sans-serif;pointer-events:none";
	map.append(credit);
	const root = host.attachShadow({ mode: "open" });
	root.innerHTML = `
		<style>
			:host { display:flex; flex-direction:column; min-height:0; color:#162b38; font:15px/1.35 system-ui,sans-serif; cursor:default; }
			[hidden] { display:none!important }
			* { box-sizing:border-box }
			button,select { font:inherit; color:#074e7b; min-height:44px; cursor:pointer; background:white; border:1px solid #99b4c3; border-radius:5px }
			button { padding:0 12px; font-weight:600 }
			#toggle { display:flex; align-items:center; justify-content:center; gap:9px; border:0; background:transparent }
			#toggle[aria-expanded=true] { border-bottom:1px solid #cbdae0; justify-content:space-between; border-radius:0 }
			#toggle[aria-expanded=true] svg { transform:rotate(180deg) }
			#panel { width:310px; max-width:100%; min-height:0; padding:0 12px 10px; overflow:auto; overscroll-behavior:contain; touch-action:pan-y }
			label, strong { display:block; font-weight:600; margin:10px 0 5px }
			select { width:100%; padding:0 6px }
			.row { display:flex; gap:10px; align-items:center; min-height:44px; font-weight:400; margin:0; border-top:1px solid #dce4e9; cursor:pointer }
			input { width:20px; height:20px; margin:0; accent-color:#00669e; flex:none }
			#terrain button, #reset { margin-top:8px; width:100% }
			p { margin:6px 0; font-size:14px }
			:focus-visible { outline:2px solid #00669e; outline-offset:-3px }
		</style>
		<button type="button" id="toggle" aria-expanded="false" aria-controls="panel">
			<span>Layers</span>
			<svg width="16" height="10" viewBox="0 0 16 10" aria-hidden="true"><path d="M1 1l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2"/></svg>
		</button>
		<div id="panel" hidden>
			<label for="base">Base map</label>
			<select id="base"><option value="">Garmin</option></select>
			<p id="status" role="status"></p>
			<button type="button" id="retry" hidden>Retry tiles</button>
			<div id="terrain" hidden>
				<label for="survey">Survey</label>
				<select id="survey"><option value="latest">Latest available terrain</option></select>
				<p>Latest can include coarser heights where LiDAR is missing.</p>
				<button type="button" id="find">Find surveys at map centre</button>
				<p id="lookup" role="status"></p>
				<label for="mode">Terrain view</label>
				<select id="mode"><option value="shade">Hillshade</option><option value="relief">Local relief</option><option value="slope">Slope</option></select>
				<label class="row"><input type="checkbox" id="tracks">Lost Tracks</label>
				<p>Pink marks show possible benches in the terrain. They don’t confirm a path or right of access.</p>
			</div>
			<strong>Overlays</strong>
			<div id="overlays"></div>
			<button type="button" id="reset">Restore Garmin map</button>
		</div>`;
	const get = id => root.getElementById(id);
	const base = get("base"), survey = get("survey"), toggle = get("toggle"), panel = get("panel");
	const choices = [...bases, lidar];
	for (const layer of choices) base.add(new Option(layer.label, layer.id));
	const checks = overlays.map(layer => {
		const label = document.createElement("label");
		label.className = "row";
		const box = document.createElement("input");
		box.type = "checkbox";
		label.append(box, layer.label);
		get("overlays").append(label);
		return box;
	});
	const tiles = makeTiles(pane, (note, failed) => {
		get("status").textContent = note;
		get("retry").hidden = !failed;
		toggle.querySelector("span").textContent = panel.hidden ? (failed ? "Layers: retry" : "Layers") : "Close layers";
	});
	let lookup;
	function cancelLookup() {
		lookup?.abort();
		get("find").disabled = false;
		get("lookup").textContent = "";
	}
	function update() {
		const selected = choices.filter(l => l.id === base.value);
		get("terrain").hidden = !selected.includes(lidar);
		if (get("terrain").hidden) cancelLookup();
		selected.push(...overlays.filter((_, i) => checks[i].checked));
		const credits = [...new Set(selected.map(l => l.credit))];
		if (selected.includes(lidar) && get("tracks").checked) credits.unshift("Pink: possible benches only");
		credit.textContent = credits.join(" · ");
		tiles.update(selected, { survey: survey.value, mode: get("mode").value, tracks: get("tracks").checked });
	}
	function open(show) {
		panel.hidden = !show;
		host.style.width = show ? "310px" : "auto";
		toggle.setAttribute("aria-expanded", String(show));
		toggle.querySelector("span").textContent = show ? "Close layers" : get("retry").hidden ? "Layers" : "Layers: retry";
		if (show) {
			panel.scrollTop = 0;
			if (map.clientWidth < 1024) map.dispatchEvent(new CustomEvent("dw:panel-opened", { bubbles: true }));
		} else toggle.focus({ preventScroll: true });
	}
	toggle.onclick = () => open(panel.hidden);
	get("retry").onclick = tiles.retry;
	get("reset").onclick = () => {
		base.value = "";
		for (const box of checks) box.checked = false;
		survey.value = "latest";
		get("tracks").checked = false;
		get("mode").value = "shade";
		update();
		open(false);
	};
	get("find").onclick = async () => {
		const point = visibleGrid(pane)[0], message = get("lookup");
		if (!point) { message.textContent = "Wait for the map to load and try again."; return; }
		cancelLookup();
		lookup = new AbortController();
		const { signal } = lookup;
		get("find").disabled = true;
		message.textContent = "Looking for surveys…";
		try {
			const nearby = await surveysAt(point.lat, point.lng, signal);
			if (signal.aborted) return;
			// Keep a pinned survey even if the map has moved beyond its footprint.
			const pinned = survey.selectedOptions[0];
			survey.replaceChildren(survey.options[0]);
			if (pinned.value !== "latest") survey.add(pinned);
			for (const { label, id } of nearby) if (id !== pinned.value) survey.add(new Option(label, id));
			survey.value = pinned.value;
			message.textContent = nearby.length ? "Choose a survey above." : "No named surveys at that point.";
		} catch {
			if (!signal.aborted) message.textContent = "Couldn’t load surveys. Try again.";
		} finally {
			if (!signal.aborted) get("find").disabled = false;
		}
	};
	panel.addEventListener("change", update);
	host.addEventListener("keydown", e => {
		if (e.key === "Escape" && !panel.hidden) open(false);
		e.stopPropagation();
	});
	for (const type of ["click", "dblclick", "contextmenu", "pointerdown", "mousedown", "touchstart", "wheel"])
		host.addEventListener(type, e => e.stopPropagation());
	return () => { cancelLookup(); tiles.destroy(); credit.remove(); remove(); };
}

// Connect replaces the map on client-side transitions, including on Back.
// Check the path even when the old editor stays mounted in the background.
let current, path, dispose;
function reconcile() {
	const next = /^\/app\/course\/edit\/\d+\/?$/.test(location.pathname)
		? document.querySelector(".courseMapMainContainer .leaflet-container .leaflet-tile-pane") : null;
	if (next === current && path === location.pathname) return;
	dispose?.();
	current = next;
	path = location.pathname;
	dispose = next ? mount(next) : null;
}
reconcile();
window.addEventListener("popstate", reconcile);
setInterval(reconcile, 500);
