import { mountMapBar } from "../ui/map-bar.js";
import { bindCoverage } from "./coverage.js";
import { bindGpx } from "./gpx.js";

// The note under Compare after Find photos has refreshed the aerial list.
export function photoNote(list, value, label) {
	const chosen = value ? label || value : "";
	if (!list.length) return chosen ? `No photos found here. Keeping ${chosen}.` : "No photos found at this point.";
	if (value && value !== "latest" && !list.some((item) => item.id === value))
		return `Keeping ${chosen} (not listed here). Pick another or gaps show terrain.`;
	return "";
}

// Keep the planner's Bootstrap styles and shortcuts out of terrain controls.
export function makePanel(map, settings, actions, source) {
	const host = document.createElement("div");
	host.className = "dw-lidar-panel";
	host.style.cssText = "order:1;width:390px;min-height:0;display:flex;container-type:inline-size";
	const root = host.attachShadow({ mode: "open" });
	root.innerHTML = `
		<style>
			* { box-sizing:border-box }
			section { width:100%;color:#222;font-size:12px;line-height:1.4;
				text-align:left;display:flex;flex-direction:column;overflow:hidden }
			header,.row,label,nav { display:flex;gap:7px;align-items:center }
			header { padding:4px 6px;flex:none }
			button,select { font:inherit;color:#333;background:#fff;border:1px solid #ccc;
				border-radius:4px;padding:5px 8px;min-width:0;min-height:30px;cursor:pointer }
			button:hover { background:#e6e6e6;border-color:#adadad }
			button:disabled { opacity:.55;cursor:default }
			header button,nav button,#mode { background:transparent;border:0;padding:2px 5px;min-height:26px }
			#fold { font-weight:700;white-space:nowrap }
			#fold::after { content:"";display:inline-block;border:4px solid transparent;border-top-color:currentColor;vertical-align:-2px;margin-left:5px }
			#fold[aria-expanded=true]::after { transform:rotate(180deg);vertical-align:2px }
			#close { font-size:18px;line-height:1;color:#555;width:26px }
			#mode { flex:none;width:99px;cursor:pointer }
			header label { margin:0;flex:1;min-width:0;font-size:11px }
			header label span,header output { flex:none;width:auto }
			header input { width:0 }
			header button:hover,#mode:hover,nav button:hover { background:#eee }
			nav { gap:2px;border-bottom:1px solid #ddd;padding:0 0 3px }
			nav button { flex:auto;white-space:nowrap }
			nav button[aria-pressed=true],#fold[aria-expanded=true] { color:var(--accent,#337ab7);background:rgba(0,0,0,.055);font-weight:600 }
			#body { padding:4px 10px 6px;overflow:auto;overscroll-behavior:contain;min-height:0;border-top:1px solid #ddd }
			label,.row { margin:7px 0 }
			.row label { margin:0 }
			label span { flex:0 0 55px }
			select,input[type=range] { flex:1;min-width:0 }
			input { accent-color:var(--accent,#337ab7);margin:0;cursor:pointer }
			#light label { min-height:20px;margin:4px 0 }
			output { width:40px;text-align:right;font-variant-numeric:tabular-nums }
			#notice,small,summary { font-size:11.5px;color:#555 }
			small { display:block }
			summary { cursor:pointer }
			details { margin-top:6px }
			#notice { margin-top:5px }
			.route-tools { border-top:1px solid #ddd;padding-top:6px;margin-top:5px;display:flex;flex-direction:column;gap:5px }
			.route-tools .row { margin:0;gap:8px }
			#coverage,#gpx { flex:none }
			#coverageNote,#gpxNote { flex:1;min-width:0;overflow-wrap:anywhere }
			#hint { font-size:11px;color:#555;padding:0 8px 5px }
			#retry { margin:4px }
			#fold[data-alert] { color:#a23d19 }
			#fold[data-alert]::before { content:"! ";font-weight:bold }
			#notice:empty,[hidden] { display:none!important }
			input[type=checkbox] { width:15px;height:15px }
			#warning { padding:6px;background:#fcf8e3;color:#795b25;border-radius:4px }
			@container (max-width:350px) {
				header,nav,.row { gap:3px }
				header output,header label span { display:none }
				header button,#mode,nav button { font-size:11px;padding:2px }
				#mode { width:84px }
				#body { padding:4px 6px 6px }
				#body select,#body button { padding-inline:3px }
				#body label span { flex-basis:56px }
				.row { flex-wrap:wrap }
				.row select { flex-basis:76px }
				#survey { flex-basis:100px }
				#surveyLabel { display:none }
			}
			@media (pointer:coarse) {
				button,select,label,header button,#mode,nav button,#light label { min-height:34px }
			}
		</style>
		<section aria-label="Queensland LiDAR">
			<header>
				<button id="fold" aria-expanded="false" aria-controls="body" title="LiDAR settings">LiDAR</button>
				<select id="mode" aria-label="Surface">
					<option value="shade">Hillshade</option><option value="relief">Local relief</option>
					<option value="slope">Slope</option>
				</select>
				<div id="opacitySlot" style="display:contents"></div>
				<button id="close" aria-label="Remove LiDAR layer" title="Remove LiDAR layer">×</button>
			</header>
			<div id="hint" hidden></div>
			<div id="body" hidden>
				<nav aria-label="LiDAR settings">
					<button id="lightTab" aria-controls="light">Lighting</button>
					<button id="compareTab" aria-controls="compare">Compare</button>
					<button id="tracksTab" aria-controls="paths">Lost Tracks</button>
				</nav>
				<div id="light"></div>
				<div id="compare" hidden>
				<div class="row"><label id="surveyLabel" for="survey"><span>Survey</span></label><select aria-label="Elevation survey" id="survey">
					<option value="latest">Service mosaic</option>
				</select><button id="find" title="Find surveys at the centre of this view">Years here</button></div>
				<small id="surveyNote"></small>
				<label><span>Compare</span><select id="comparison">
					<option value="none">Terrain only</option>
					<option value="difference">Height difference</option>
					<option value="aerial">Aerial photo</option>
					<option value="sheet" disabled>Aligned map sheet</option>
				</select></label>
				<label id="referenceRow" hidden><span>Against</span><select id="reference">
					<option value="">Choose survey</option>
				</select></label>
				<div class="row" id="photoRow" hidden>
					<select id="aerial" aria-label="Aerial capture"><option value="">Choose photo</option></select>
					<button id="findPhotos">Find photos</button>
				</div>
				<small id="compareNote"></small>
				</div>
				<div id="paths" hidden>
				<label><input id="tracks" type="checkbox">Lost Tracks · possible benches</label>
				<label id="roadRow" hidden><input id="hideRoads" type="checkbox">Hide near mapped QLD roads</label>
				<small id="warning" hidden>Experimental terrain clues only. Not verified paths or access. Zoom in for detail.</small>
				</div>
				<div id="notice" role="status"></div>
				<div class="route-tools">
					<div class="row">
						<button id="coverage" type="button" aria-describedby="coverageNote">Check coverage</button>
						<small id="coverageNote" role="status"></small>
					</div>
					<div class="row">
						<button id="gpx" type="button" aria-describedby="gpxNote">Export GPX</button>
						<small id="gpxNote" role="status"></small>
					</div>
				</div>
				<details><summary>© State of Queensland · CC BY-NC</summary>
					<small>Derived from Queensland DEM Time Series, Aerial Ortho, Roads and Tracks and historical sheets. Includes material © State of Queensland
					(Department of Natural Resources and Mines, Manufacturing, and Regional and Rural Development);
					© Commonwealth of Australia (Geoscience Australia, The Australian Hydrographic Office);
					© www.deepreef.org ${new Date().getFullYear()}. Survey coverage and resolution vary.
					In consideration of the State of Queensland permitting use of this data you acknowledge and agree
					that the State gives no warranty in relation to the data (including accuracy, reliability, completeness,
					currency or suitability) and accepts no liability (including without limitation, liability in negligence)
					for any loss, damage or costs (including consequential damage) relating to any use of the data.</small>
				</details>
			</div>
			<button id="retry" hidden>Retry missing tiles</button>
		</section>`;
	const el = id => root.getElementById(id);
	for (const name of ["pointerdown", "mousedown", "dblclick", "click", "wheel", "touchstart", "contextmenu", "keydown"]) {
		host.addEventListener(name, e => e.stopPropagation());
	}
	const detach = mountMapBar(map, host);
	// Use the planner's primary button colour without importing Bootstrap's
	// global form layout or letting map shortcuts capture slider input.
	const sample = document.createElement("button");
	sample.className = "btn btn-primary";
	sample.style.display = "none";
	host.appendChild(sample);
	const accent = getComputedStyle(sample).backgroundColor;
	if (getComputedStyle(sample).color === "rgb(255, 255, 255)" && accent !== "rgba(0, 0, 0, 0)")
		host.style.setProperty("--accent", accent);
	sample.remove();
	const narrow = () => map.getSize().x < 1024;
	const open = (value, notify = true) => {
		const was = !el("body").hidden;
		el("body").hidden = !value;
		el("hint").hidden = value || !el("hint").textContent;
		el("fold").setAttribute("aria-expanded", String(value));
		map.getContainer().classList.toggle("dw-lidar-panel-open", value);
		if (notify && value && !was && narrow())
			map.fire("dw:panel-opened", { panel: "lidar" });
	};
	const onOtherPanel = e => {
		if (e.panel !== "lidar" && narrow() && !el("body").hidden) open(false, false);
	};
	map.on("dw:panel-opened", onOtherPanel);
	el("fold").onclick = () => open(el("body").hidden);
	const outside = e => { if (!e.composedPath().includes(host)) open(false); };
	map.getContainer().addEventListener("pointerdown", outside, true);
	root.addEventListener("keydown", e => {
		if (e.key === "Escape") { open(false); el("fold").focus(); }
	});
	const tabs = root.querySelectorAll("nav button");
	for (const tab of tabs) tab.onclick = () => {
		for (const item of tabs) {
			item.setAttribute("aria-pressed", String(item === tab));
			el(item.getAttribute("aria-controls")).hidden = item !== tab;
		}
	};
	el("lightTab").onclick();
	el("close").onclick = actions.remove;
	el("find").onclick = actions.listSurveys;
	el("findPhotos").onclick = actions.listPhotos;
	el("retry").onclick = actions.retry;
	function choices(key, list) {
		const select = el(key), value = settings[key];
		select.length = 1;
		for (const item of list) select.add(new Option(item.label, item.id));
		if (value && value !== "latest" && !list.some(item => item.id === value))
			select.add(new Option(settings[key + "Label"] || value, value));
		select.value = value;
	}
	function explain() {
		const { comparison, survey, reference } = settings;
		el("referenceRow").hidden = comparison !== "difference";
		el("photoRow").hidden = comparison !== "aerial";
		el("blend").parentNode.hidden = comparison === "none";
		el("compareNote").textContent = comparison === "difference"
			? (survey === "latest" || !reference || survey === reference
				? "Use Years here and choose two different named surveys."
				: "Selected ground vs Against: orange higher, blue lower. Colour starts at 25 cm, strongest at 2 m. Survey error can look like change.")
			: comparison === "sheet" ? "Uses the active sheet’s control points. Check alignment against landmarks."
			: comparison === "aerial" ? "Find photos at the view centre. Gaps show terrain."
			: el("comparison").querySelector('[value="sheet"]').disabled ? "Align a Historic Map Sheet in 2D to compare it here." : "";
	}
	for (const key of ["survey", "reference", "aerial"]) choices(key, []);
	const resetGpx = bindGpx(root, settings, source);
	const resetCoverage = bindCoverage(root, settings, source);
	for (const key of ["mode", "survey", "comparison", "reference", "aerial"]) {
		el(key).value = settings[key];
		el(key).onchange = () => {
			settings[key + "Label"] = el(key).selectedOptions[0].textContent;
			actions.change(key, el(key).value);
			if (key === "survey") {
				resetGpx();
				resetCoverage();
			}
			explain();
			if (key === "comparison" && settings.comparison === "aerial" && !settings.aerial) actions.listPhotos();
			if (key === "comparison" && settings.comparison === "difference" && el("survey").length === 1) actions.listSurveys();
		};
	}
	for (const [key, title, min, max, step, unit] of [
		["blend", "Blend", 0, 100, 5, "%"],
		["azimuth", "Light", 0, 360, 5, "°"], ["altitude", "Sun angle", 5, 85, 5, "°"],
		["exaggeration", "Height", 1, 4, 0.25, "×"], ["opacity", "Opacity", 0, 100, 5, "%"],
	]) {
		const label = document.createElement("label");
		label.innerHTML = `<span>${title}</span><input id="${key}" aria-label="${title}" type="range" min="${min}" max="${max}"
			step="${step}" value="${settings[key]}"><output>${settings[key]}${unit}</output>`;
		el(key === "opacity" ? "opacitySlot" : key === "blend" ? "compare" : "light").appendChild(label);
		el(key).oninput = () => {
			const value = Number(el(key).value);
			label.querySelector("output").value = `${value}${unit}`;
			actions.change(key, value);
		};
	}
	el("hideRoads").checked = settings.hideRoads;
	el("hideRoads").onchange = () => actions.change("hideRoads", el("hideRoads").checked);
	el("roadRow").hidden = el("warning").hidden = !(el("tracks").checked = settings.tracks);
	el("tracks").onchange = () => {
		el("roadRow").hidden = el("warning").hidden = !el("tracks").checked;
		actions.change("tracks", el("tracks").checked);
	};
	return {
		sheet(available) {
			el("comparison").querySelector('[value="sheet"]').disabled = !available;
			if (!available && settings.comparison === "sheet") {
				el("comparison").value = "none";
				actions.change("comparison", "none");
			}
			explain();
		},
		photoBusy(busy) {
			el("findPhotos").disabled = busy;
			el("findPhotos").textContent = busy ? "Finding…" : "Find photos";
		},
		photoError() {
			if (settings.comparison === "aerial")
				el("compareNote").textContent = "Photo lookup failed. Try Find photos again.";
		},
		photos(list) {
			if (settings.comparison !== "aerial") return;
			choices("aerial", list);
			const chosen = settings.aerial ? el("aerial").selectedOptions[0]?.textContent : "";
			const note = photoNote(list, settings.aerial, chosen);
			if (note) el("compareNote").textContent = note;
			else explain();
		},
		hint(text) { this.status(text, false, true); },
		status(text, failed = false, hint = false) {
			if (el("notice").textContent !== text) el("notice").textContent = text;
			el("hint").textContent = hint ? text : "";
			el("hint").hidden = !el("body").hidden || !hint;
			el("fold").title = text ? `LiDAR settings · ${text}` : "LiDAR settings";
			el("fold").toggleAttribute("data-alert", failed);
			el("retry").hidden = !failed;
		},
		searching(busy) {
			el("find").disabled = busy;
			el("find").textContent = busy ? "Finding…" : "Years here";
		},
		searchError() { el("surveyNote").textContent = "Could not load survey years. Try again."; },
		surveys(list) {
			choices("survey", list);
			choices("reference", list);
			el("surveyNote").textContent = list.length ? "Named surveys stay pinned. Refresh years after panning."
				: "No surveys found at this point.";
		},
		remove() {
			resetCoverage();
			resetGpx();
			map.off("dw:panel-opened", onOtherPanel);
			map.getContainer().classList.remove("dw-lidar-panel-open");
			map.getContainer().removeEventListener("pointerdown", outside, true);
			detach();
		},
	};
}
