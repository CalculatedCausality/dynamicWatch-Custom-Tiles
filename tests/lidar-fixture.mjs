// Single-strip GeoTIFF with a continuous corrugated hillside in map coordinates.
export function terrainTiff(url) {
	const query = new URL(url).searchParams;
	const [west, , east, north] = query.get("bbox").split(",").map(Number);
	const base = query.has("mosaicRule") ? (JSON.parse(query.get("mosaicRule")).lockRasterIds[0] === 41 ? 495 : 500) : 350;
	const cell = (east - west) / 288;
	const bytes = new ArrayBuffer(256 + 288 * 288 * 4);
	const view = new DataView(bytes);
	const tags = [[256, 288], [257, 288], [258, 32], [273, 256], [279, bytes.byteLength - 256],
		[339, 3], [33550, 144, 12, 3], [33922, 168, 12, 6], [42113, 216, 2, 6]];
	view.setUint32(0, 0x49492a00);
	view.setUint32(4, 8, true);
	view.setUint16(8, tags.length, true);
	tags.forEach(([id, value, type = 4, count = 1], i) => {
		const at = 10 + i * 12;
		view.setUint16(at, id, true);
		view.setUint16(at + 2, type, true);
		view.setUint32(at + 4, count, true);
		view.setUint32(at + 8, value, true);
	});
	new Float64Array(bytes, 144, 9).set([cell, cell, 0, 0, 0, 0, west, north, 0]);
	new Uint8Array(bytes, 216).set(new TextEncoder().encode("-9999"));
	const heights = new Float32Array(bytes, 256);
	for (let y = 0; y < 288; y++) for (let x = 0; x < 288; x++) {
		heights[y * 288 + x] = base + 18 * Math.sin((west + x * cell) / 53) + 12 * Math.cos((north - y * cell) / 33);
	}
	heights[0] = -9999;
	return bytes;
}
