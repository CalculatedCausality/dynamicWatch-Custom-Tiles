/* -- Minimal float GeoTIFF reader ----------------------------------------
 * Reads what ArcGIS ImageServer returns for format=tiff&pixelType=F32: one
 * uncompressed 32-bit float band in strips or tiles. Anything else throws,
 * so an unexpected encoding is never drawn as terrain. Missing cells are NaN.
 */

const TYPE_BYTES = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
const MAX_CELLS = 4096 * 4096;

export function decodeFloatTiff(buffer) {
	const view = new DataView(buffer);
	const bytes = view.byteLength;
	const bad = (why) => new Error("TIFF: " + why);
	const order = bytes >= 8 ? view.getUint16(0) : 0;
	if (order !== 0x4949 && order !== 0x4d4d) throw bad("not a TIFF image");
	const le = order === 0x4949;
	if (view.getUint16(2, le) !== 42) throw bad("unsupported TIFF version");

	const tags = new Map();
	const dir = view.getUint32(4, le);
	if (dir + 2 > bytes) throw bad("truncated directory");
	const entries = view.getUint16(dir, le);
	if (dir + 2 + entries * 12 > bytes) throw bad("truncated directory");
	for (let i = 0; i < entries; i++) {
		const at = dir + 2 + i * 12;
		const type = view.getUint16(at + 2, le), count = view.getUint32(at + 4, le);
		const size = (TYPE_BYTES[type] || 0) * count;
		const from = size > 4 ? view.getUint32(at + 8, le) : at + 8;
		if (from + size > bytes) throw bad("truncated tag");
		tags.set(view.getUint16(at, le), { type, count, from });
	}
	const numbers = (id) => {
		const tag = tags.get(id);
		if (!tag) return [];
		const read = { 1: "getUint8", 3: "getUint16", 4: "getUint32", 12: "getFloat64" }[tag.type];
		if (!read) throw bad("unexpected type for tag " + id);
		return Array.from({ length: tag.count }, (_, i) => view[read](tag.from + i * TYPE_BYTES[tag.type], le));
	};
	const number = (id, fallback) => {
		const [value] = numbers(id);
		return value === undefined ? fallback : value;
	};
	const text = (id) => {
		const tag = tags.get(id);
		if (!tag) return "";
		let out = "";
		for (let i = 0; i < tag.count; i++) {
			const code = view.getUint8(tag.from + i);
			if (code) out += String.fromCharCode(code);
		}
		return out.trim();
	};

	const width = number(256, 0), height = number(257, 0);
	if (!width || !height || width * height > MAX_CELLS) throw bad("invalid image size");
	if (number(258, 1) !== 32 || number(339, 1) !== 3 || number(277, 1) !== 1) throw bad("expected one 32-bit float band");
	if (number(259, 1) !== 1) throw bad("unsupported compression " + number(259, 1));

	const tiled = tags.has(324);
	const blockWidth = tiled ? number(322, 0) : width;
	const blockHeight = tiled ? number(323, 0) : Math.min(number(278, height), height);
	if (!blockWidth || !blockHeight) throw bad("invalid block size");
	const offsets = numbers(tiled ? 324 : 273), counts = numbers(tiled ? 325 : 279);
	const across = Math.ceil(width / blockWidth), down = Math.ceil(height / blockHeight);
	if (offsets.length !== across * down || counts.length !== offsets.length) throw bad("missing image blocks");

	const declared = text(42113);
	const noData = declared === "" ? NaN : Number(declared);
	const heights = new Float32Array(width * height).fill(NaN);
	for (let block = 0; block < offsets.length; block++) {
		// GDAL writes an all-missing block as offset 0, length 0.
		if (offsets[block] === 0 && counts[block] === 0) continue;
		const left = (block % across) * blockWidth, top = Math.floor(block / across) * blockHeight;
		const rows = Math.min(blockHeight, height - top), cols = Math.min(blockWidth, width - left);
		const needed = ((rows - 1) * blockWidth + cols) * 4;
		if (counts[block] < needed || offsets[block] + needed > bytes) throw bad("truncated image block");
		for (let y = 0; y < rows; y++) {
			let from = offsets[block] + y * blockWidth * 4;
			let to = (top + y) * width + left;
			for (let x = 0; x < cols; x++, from += 4, to++) {
				const value = view.getFloat32(from, le);
				if (value !== noData && Number.isFinite(value)) heights[to] = value;
			}
		}
	}
	// Where the image sits: centre-independent outer NW corner and cell size.
	const scale = numbers(33550), tie = numbers(33922);
	const origin = scale.length >= 2 && tie.length >= 6
		? { west: tie[3] - tie[0] * scale[0], north: tie[4] + tie[1] * scale[1], cellX: scale[0], cellY: scale[1] }
		: null;
	return { width, height, heights, origin };
}
