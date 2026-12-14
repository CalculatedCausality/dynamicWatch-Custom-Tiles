// Keep the planner's Bootstrap styles and shortcuts out of terrain controls.
export function makePanel(map, settings, actions) {
	const host = document.createElement("div");
	host.className = "dw-lidar-panel leaflet-control";
	host.style.cssText = "position:absolute;right:10px;bottom:28px;z-index:1002;pointer-events:auto;margin:0";
	const root = host.attachShadow({ mode: "open" });
	root.innerHTML = `
		<style>
			:host { color-scheme:light; }
			section { box-sizing:border-box;width:min(298px,calc(100vw - 36px));background:#fcfcf8;
				color:#233832;border:1px solid #bccbc4;border-radius:12px;box-shadow:0 3px 18px #132a2433;
				max-width:100%;font:13px/1.4 system-ui,sans-serif;text-align:left;overflow:auto;overscroll-behavior:contain }
			header,.row,label { display:flex;gap:7px;align-items:center }
			header { position:sticky;top:0;background:#fcfcf8;padding:7px 10px;z-index:1 }
			button,select { font:inherit;color:inherit;background:white;border:1px solid #c6d2cb;
				border-radius:7px;padding:6px 8px;min-width:0;cursor:pointer }
			button:hover { background:#e2efe8 }
			button:disabled { opacity:.55;cursor:default }
			#fold { flex:1;text-align:left;font-size:13px;font-weight:650;background:none;border:none;padding-inline:0 }
			#view { background:#115e50;color:white;font-weight:600 }
			#body { padding:0 10px 8px }
			label,.row { margin:7px 0 }
			label span { width:64px }
			select,input[type=range] { flex:1;min-width:0 }
			input { accent-color:#116858;margin:0;cursor:pointer }
			output { width:40px;text-align:right;font-variant-numeric:tabular-nums }
			#notice,small,summary { font-size:11.5px;color:#48615a }
			small { display:block }
			summary { cursor:pointer }
			details { margin-top:8px;border-top:1px solid #dce4df;padding-top:6px }
			#notice { position:sticky;bottom:0;background:#fcfcf8;padding:5px 10px 8px }
			#notice:empty,[hidden] { display:none!important }
			#tracks { width:16px;height:16px }
			#warning { padding:6px;background:#fcf1d9;color:#714309;border-radius:6px }
		</style>
		<section aria-label="Queensland LiDAR">
			<header>
				<button id="fold" aria-expanded="true" aria-controls="body">▾ QLD LiDAR</button>
				<button id="view">3D terrain</button>
				<button id="close" aria-label="Remove LiDAR layer" title="Remove LiDAR layer">×</button>
			</header>
			<div id="body">
				<label>Surface <select id="mode">
					<option value="shade">Hillshade</option><option value="relief">Local relief</option>
					<option value="slope">Slope</option>
				</select></label>
				<div class="row"><select aria-label="Elevation survey" id="survey">
					<option value="latest">Service mosaic</option>
				</select><button id="find" title="Find surveys at the centre of this view">Years here</button></div>
				<small id="surveyNote"></small>
				<label>Compare <select id="comparison">
					<option value="none">Terrain only</option>
					<option value="difference">Height difference</option>
					<option value="aerial">Aerial photo</option>
					<option value="sheet" disabled>Aligned map sheet</option>
				</select></label>
				<label id="referenceRow" hidden>Against <select id="reference">
					<option value="">Choose survey</option>
				</select></label>
				<div class="row" id="photoRow" hidden>
					<select id="aerial" aria-label="Aerial capture"><option value="">Choose photo</option></select>
					<button id="findPhotos">Find photos</button>
				</div>
				<small id="compareNote"></small>
				<div id="ranges"></div>
				<label><input id="tracks" type="checkbox">Lost Tracks · possible benches</label>
				<label id="roadRow" hidden><input id="hideRoads" type="checkbox">Hide near mapped QLD roads</label>
				<small id="warning" hidden>Experimental terrain clues only. Not verified paths or access. Zoom in for detail.</small>
				<small id="hint" hidden>Drag to rotate and tilt · right-drag or two fingers to pan · scroll or pinch to zoom · Esc to exit</small>
				<button id="retry" hidden>Retry missing tiles</button>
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
			<div id="notice" role="status"></div>
		</section>`;
	const el = id => root.getElementById(id);
	for (const name of ["pointerdown", "mousedown", "dblclick", "click", "wheel", "touchstart", "contextmenu", "keydown"]) {
		host.addEventListener(name, e => e.stopPropagation());
	}
	const resize = () => {
		root.querySelector("section").style.maxHeight = Math.max(90, map.getSize().y - 50) + "px";
		host.style.maxWidth = Math.max(140, map.getSize().x - 20) + "px";
	};
	map.getContainer().appendChild(host);
	map.on("resize", resize);
	resize();
	el("fold").onclick = () => {
		const folded = el("body").hidden = !el("body").hidden;
		el("fold").textContent = `${folded ? "▸" : "▾"} QLD LiDAR`;
		el("fold").setAttribute("aria-expanded", String(!folded));
	};
	el("view").onclick = actions.toggle3d;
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
	for (const key of ["mode", "survey", "comparison", "reference", "aerial"]) {
		el(key).value = settings[key];
		el(key).onchange = () => {
			settings[key + "Label"] = el(key).selectedOptions[0].textContent;
			actions.change(key, el(key).value);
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
		label.innerHTML = `<span>${title}</span><input id="${key}" type="range" min="${min}" max="${max}"
			step="${step}" value="${settings[key]}"><output>${settings[key]}${unit}</output>`;
		el("ranges").appendChild(label);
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
		photoError() { el("compareNote").textContent = "Photo lookup failed. Try Find photos again."; },
		photos(list) {
			choices("aerial", list);
			if (!list.length) el("compareNote").textContent = "No photos found at this point.";
			else explain();
		},
		status(text, failed = false) {
			if (el("notice").textContent !== text) el("notice").textContent = text;
			el("retry").hidden = !failed;
		},
		block(hidden) { el("view").disabled = hidden; },
		set3d(active) {
			el("view").textContent = active ? "Back to 2D" : "3D terrain";
			el("opacity").parentNode.hidden = active;
			el("hint").hidden = !active;
			el("retry").hidden = true;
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
		remove() { map.off("resize", resize); host.remove(); },
	};
}
