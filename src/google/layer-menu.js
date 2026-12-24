import { CFG, DW_LAYER_GROUPS, DW_OVERLAY_GROUPS } from "../config.js";
import { LayerManagerUI } from "../ui/layer-manager-ui.js";
import { THUMBNAILS } from "./thumbnails.js";

const NATIVE_TYPES = ["map", "satellite"].map(t => `button[jsaction*="layerswitcher.intent.${t}"]`);
const CLOSED_KEY = "dw_google_closed_groups";

const shortNames = Object.assign({}, ...DW_LAYER_GROUPS.map(g => g.shortLabels));
const label = name => shortNames[name] ? (name === CFG.LAYER_TOPO ? "QLD Topo" : `QLD ${shortNames[name]}`) : name;

const el = (tag, props = {}, ...children) => {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children);
	return node;
};

/* Adds the layers to Google's own Layers panel. Base maps join "Map type";
 * overlays follow as groups of tick boxes. Google's class names are generated
 * and change, so the look comes from copies of its own buttons and headings.
 *
 * `layers()` returns { ctrl, map } and builds the layers on first use. */
export function createLayerMenu({ layers, getOpacity, setOpacity }) {
	let types, overlays, managing = false, sample;
	// All but the everyday groups start folded: there are more than forty layers.
	let closed = new Set(DW_OVERLAY_GROUPS.map(g => g.header).filter(h => h !== "Property" && h !== "Walks"));
	try { closed = new Set(JSON.parse(localStorage.getItem(CLOSED_KEY)) ?? closed); } catch { /* keep the defaults */ }

	const entries = () => layers().ctrl._layers
		// Google draws its own satellite imagery; a second copy adds nothing.
		.filter(item => item.name !== CFG.LAYER_GOOGLE);
	const activeBase = () => entries().find(i => !i.overlay && layers().map.hasLayer(i.layer));

	function chooseBase(item) {
		const { map } = layers();
		for (const other of entries()) if (!other.overlay && other !== item && map.hasLayer(other.layer)) map.removeLayer(other.layer);
		if (item && !map.hasLayer(item.layer)) map.addLayer(item.layer);
		map.fire("dw:basechosen", { name: item?.name || "" });
		if (!item) map.fire("baselayerchange", {});
		update();
	}

	// -- Copies of Google's controls ------------------------------------

	function readSample(native) {
		const tile = native.closest("li"), list = tile.parentElement, section = list.parentElement;
		const on = document.querySelector(NATIVE_TYPES.map(s => s + '[aria-checked="true"]').join());
		const off = document.querySelector(NATIVE_TYPES.map(s => s + '[aria-checked="false"]').join());
		const chosen = on && off ? [...on.classList].filter(c => !off.classList.contains(c)) : sample?.chosen || [];
		return { tile, list, section, panel: section.parentElement, chosen,
			heading: section.querySelector("h2"), row: document.querySelector('button[jsaction*="layerswitcher.intent.labels"]')?.closest("li") };
	}
	function tile(item) {
		const li = el("li", { className: sample.tile.className });
		const source = sample.tile.querySelector("button");
		const button = el("button", { type: "button", className: source.className });
		button.classList.remove(...sample.chosen);
		button.setAttribute("role", "radio");
		const picture = el("div", { className: source.querySelector("div").classList[0] });
		if (THUMBNAILS[item.name]) picture.style.backgroundImage = `url(${THUMBNAILS[item.name]})`;
		picture.classList.add("dw-g-thumb");
		button.append(picture, el("label", { className: source.querySelector("label").className, textContent: label(item.name) }));
		button.onclick = () => chooseBase(activeBase() === item ? null : item);
		button.dataset.dwLayer = item.name;
		li.append(button);
		return li;
	}
	function row(name, checked, onChange) {
		const box = el("input", { type: "checkbox", checked });
		box.dataset.dwLayer = name;
		box.onchange = () => onChange(box.checked);
		const text = sample.row?.querySelector("label");
		return el("label", { className: "dw-g-row " + (text?.className || "") }, box, label(name));
	}
	const heading = text => el("h2", { className: sample.heading.className, textContent: text });

	// -- Panel ----------------------------------------------------------

	function build() {
		const { ctrl, map } = layers();
		const manager = new LayerManagerUI(ctrl), hidden = manager.getArchived();
		const items = entries(), byName = new Map(items.map(i => [i.name, i]));
		const shown = item => managing || !hidden.has(item.name) || map.hasLayer(item.layer);
		const manage = item => row(item.name, !hidden.has(item.name), keep => manager.toggleArchived(item.name, !keep));

		const names = DW_LAYER_GROUPS.flatMap(g => g.names).filter(n => byName.has(n));
		const bases = names.map(n => byName.get(n)).filter(shown);
		types.replaceChildren();
		if (managing) types.append(el("p", { className: "dw-g-hint", textContent: "Untick a layer to hide it from this panel." }), ...bases.map(manage));
		else {
			const list = el("ul", { className: sample.list.className });
			list.append(...bases.map(tile));
			const opacity = el("input", { type: "range", min: 10, max: 100, value: getOpacity() });
			opacity.setAttribute("aria-label", "Map image opacity");
			opacity.oninput = () => setOpacity(+opacity.value);
			types.append(list, el("label", { className: "dw-g-opacity", title: "Google’s roads, labels and directions sit under the image" }, "Image opacity", opacity));
		}

		overlays.replaceChildren(heading("Map overlays"));
		const listed = new Set(DW_OVERLAY_GROUPS.flatMap(g => g.names));
		const other = items.filter(i => i.overlay && !listed.has(i.name)).map(i => i.name);
		for (const { header, names } of [...DW_OVERLAY_GROUPS, { header: "Other", names: other }]) {
			const group = names.map(n => byName.get(n)).filter(Boolean).filter(shown);
			if (!group.length) continue;
			const body = el("div", {}, ...group.map(item => managing ? manage(item) : row(item.name, map.hasLayer(item.layer), on => {
				if (on) map.addLayer(item.layer); else map.removeLayer(item.layer);
				update();
			})));
			const details = el("details", { open: managing || !closed.has(header) },
				el("summary", { className: sample.row?.querySelector("label")?.className || "" }, header, el("span", { className: "dw-g-count" })), body);
			details.ontoggle = () => {
				if (managing) return;
				if (details.open) closed.delete(header); else closed.add(header);
				try { localStorage.setItem(CLOSED_KEY, JSON.stringify([...closed])); } catch { /* private mode */ }
			};
			overlays.append(details);
		}
		const done = el("button", { type: "button", className: "dw-g-link", textContent: managing ? "Done" : "Manage layers" });
		done.onclick = () => { managing = !managing; build(); overlays.querySelector(".dw-g-link").focus(); };
		const clear = el("button", { type: "button", className: "dw-g-link dw-g-clear", textContent: "Clear layers" });
		clear.onclick = () => {
			for (const item of entries()) if (item.overlay && map.hasLayer(item.layer)) map.removeLayer(item.layer);
			chooseBase(null);
		};
		overlays.append(el("div", { className: "dw-g-foot" }, done, ...(managing ? [] : [clear])));
		update();
	}

	// Reflect the map without rebuilding, so focus and scroll stay put.
	function update() {
		if (!types?.isConnected || managing) return;
		const { map } = layers(), base = activeBase(), on = new Set(entries().filter(i => map.hasLayer(i.layer)).map(i => i.name));
		for (const button of types.querySelectorAll("button[data-dw-layer]")) {
			const checked = button.dataset.dwLayer === base?.name;
			button.setAttribute("aria-checked", String(checked));
			for (const c of sample.chosen) button.classList.toggle(c, checked);
		}
		for (const box of overlays.querySelectorAll("input[data-dw-layer]")) box.checked = on.has(box.dataset.dwLayer);
		for (const group of overlays.querySelectorAll("details")) {
			const count = group.querySelectorAll("input:checked").length;
			group.querySelector(".dw-g-count").textContent = count ? `${count} on` : "";
		}
		overlays.querySelector(".dw-g-clear")?.toggleAttribute("hidden", !on.size);
		types.querySelector(".dw-g-opacity")?.toggleAttribute("hidden", !base);
		// Our image covers whichever Google type is underneath: show one choice.
		sample.section.classList.toggle("dw-g-base-on", !!base);
	}

	const events = new AbortController();
	const listen = (type, fn) => window.addEventListener(type, fn, { capture: true, signal: events.signal });
	listen("click", e => {
		if (types?.isConnected && e.target.closest?.(NATIVE_TYPES.join()) && activeBase()) chooseBase(null);
	});

	// Google shows "More", the way into this panel, only under a hovering mouse;
	// a tap just flips to Satellite. On touch, open the panel instead.
	let touched = false;
	listen("pointerdown", e => { touched = e.pointerType === "touch"; });
	listen("click", e => {
		const button = touched && e.target.closest?.('button[jsaction*="minimap.main"]');
		if (!button) return;
		e.preventDefault();
		e.stopImmediatePropagation();
		for (const type of ["mouseover", "mousemove"])
			button.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window, clientX: e.clientX, clientY: e.clientY }));
		let tries = 20;
		const wait = setInterval(() => {
			const more = document.querySelector('[jsaction*="layerswitcher.quick.more"]');
			if (more) more.click();
			if (more || !--tries) clearInterval(wait);
		}, 100);
	});

	return {
		destroy() { events.abort(); types?.remove(); overlays?.remove(); },
		// Google redraws this panel at will; put our part back when it goes.
		tick() {
			const native = document.querySelector(NATIVE_TYPES[0]);
			if (!native?.getClientRects().length) return;
			if (types?.isConnected && overlays.isConnected) return;
			sample = readSample(native);
			types = el("div", { className: "dw-g-types" });
			overlays = el("div", { className: `${sample.section.className} dw-g-overlays` });
			for (const part of [types, overlays]) {
				// The panel has its own arrow-key handling and hover timers.
				for (const type of ["keydown", "click", "mousedown", "pointerdown"])
					part.addEventListener(type, e => { if (e.key !== "Escape") e.stopPropagation(); });
			}
			sample.section.append(types);
			sample.panel.append(overlays);
			build();
		},
		update,
	};
}
