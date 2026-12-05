import { CustomTilesApp } from './app/custom-tiles-app.js';
import { captureUserscriptLogs, registerUserscriptMenu } from './ui/userscript-menu.js';
import { isWazeTokenFrame, startWazeTokenBroker } from './providers/waze-token.js';
import { CFG, DW_LAYER_GROUPS, DW_OVERLAY_GROUPS } from './config.js';
import {
	LayerProvider,
	_overzoomPlacement,
	tileProvider,
	arcgisExportProvider,
	tokenTileProvider,
	exportTileBBox,
} from './layers/provider-factories.js';
import { pollingDataLayer } from './layers/polling-data-layer.js';
import {
	_cadVal,
	_formatAddressLine,
	_formatCadastreTooltip,
	_othCanonicalUrlFromLocation,
	_othStreetTypeSlug,
	_slugify,
} from './providers/qld-cadastre.js';
import { _parseAuStreetAddress, _pickJurisdiction } from './providers/cadastre-au.js';
import { QldTokenManager } from './tokens.js';
import { _formatToilet, toiletClosed, toiletFacts, toiletHours, toiletPageUrl, toiletQueryUrl } from './providers/toilets.js';
import { UXO_KINDS, _formatUxo, polygonContains, uxoToElements } from './providers/uxo.js';
import { _formatOldRailway, parseRailways, railQuery, railTileBox, railTilesFor } from './providers/old-railways.js';
import { _formatEasement, _formatPastoral, _formatPipeline, destroyedMarksDynamicLayers, pastoralDynamicLayers } from './providers/extra-layers.js';
import { _formatGaGeology, _formatQldGeology, geologyAgeYears } from './providers/geology.js';
import { _formatDose, gaDoseInfoUrl, gaDoseTileUrl, gaDoseValue } from './providers/ga-radiometrics.js';
import { _formatPostcode, postcodeDynamicLayers, _formatSuburb, suburbDynamicLayers } from './providers/abs-postcodes.js';
import { _fireMonth, _formatFireScar, _formatParkFire, fireScarDynamicLayers, fireScarLayerId, parkFireDynamicLayers } from './providers/qld-fire.js';
import { _formatTrack, tracksDynamicLayers, TRACK_KINDS } from './providers/qld-tracks.js';
import { _formatSurveyMark, _surveyReportUrl, _surveyYear, surveyDynamicLayers } from './providers/qld-survey.js';
import { allTrailsChunkUrls, allTrailsExploreUrl, allTrailsTokenIn, allTrailsViewAround } from './utils/alltrails.js';
import { atAccess, atPopupHtml, atRouteHtml, atSegmentHtml, atToElements } from './providers/alltrails.js';
import { _formatLandUseTooltip, _formatStateLandTooltip, _landArea, _landUseClass, stateLandDynamicLayers, STATE_LAND_TENURES } from './providers/qld-land.js';
import { _formatMineTooltip, _formatShaftTooltip, _formatLeaseTooltip, _mineYear, _miningSectionHtml } from './providers/qld-mining.js';
import { _quadToMatrix3d, _triAffine, _histMapSheet, _histMapsSectionHtml } from './providers/qld-historical-maps.js';
import { oimIcon } from './providers/openinframap.js';
import {
	_vexcelIsCredString,
	_vexcelParseToken,
	_vexcelTokenExp,
	_vexcelTokenValid,
	_vexcelSigninToken,
} from './providers/vexcel-auth.js';
import {
	_vexcelCollectionYear,
	_vexcelObliqueExtractUrl,
	_vexcelObliqueTileBase,
	_vexcelMaxDownsample,
	_vexcelBand,
	_vexcelFootprint,
	_vexcelBilinear,
	_vexcelClipPathToRect,
	_vexcelClipPathToQuad,
	_vexcelDensifyPath,
	_vexcelInvBilinear,
	_vexcelParseObliques,
	_vexcelTileTpl,
} from './providers/vexcel.js';
import {
	_decisionClass,
	_dedupeDeviFeatures,
	_deviAppByIdUrl,
	_deviAppUrl,
	_deviDetailUrl,
	_deviFilterBody,
	_deviKindFromCategory,
	_deviReportUrl,
	_fmtSccDate,
	_formatNotifTooltip,
	_formatSccPopup,
	_formatSccTooltip,
	_histFromFilterResults,
	_histRowHtml,
	_notifPopupProps,
	_parseSccDetailHtml,
	_parseSccDocs,
	_renderSccDetail,
	_renderSccPropertyHistory,
	_sccDefaultState,
	_sccDocDownloadUrl,
	_sccDocsSearchUrl,
	_sccFeatureKey,
	_sccLoadState,
} from './providers/scc-applications.js';
import { _escHtml, esc, _safeColor, _fmtPrice, _fmtDate } from './utils/html.js';
import { hexAlpha, pointInRing, intvlActivityTime, intvlAgo, intvlArea, intvlOwnerKey, intvlOwnerStats, intvlRunLine, intvlSharedNames, intvlTooltipHtml, intvlTrustedActivityTime, intvlLeaderboard, intvlLeaderboardHtml } from './utils/intvl.js';
import {
	mvtDecode,
	parseLayer,
	parseValue,
	parseFeature,
	decodeGeometry,
	zig,
	readVarint,
	skipField,
	utf8,
	prepareLayers,
} from './utils/mvt.js';
import { tileToBBox4326, tileToBBox3857, utfGridCellToLatLng } from './utils/tile-geometry.js';

export function bootUserscript() {
	// When this script instance is running inside the hidden
	// embed.waze.com iframe (see waze-token.js), it exists ONLY to mint
	// reCAPTCHA tokens in the waze.com origin — there is no dynamic.watch
	// map here. Run the broker and stop before touching any map/DOM/L.
	if (isWazeTokenFrame()) {
		startWazeTokenBroker();
		return;
	}
	captureUserscriptLogs(console);

	// Visible version banner — answers "did Tampermonkey actually update?"
	// on every page load without grepping for symptoms.
	const SCRIPT_VERSION =
		(typeof GM_info !== "undefined" && GM_info.script?.version) || "?";
	console.info(
		`%c[CustomTiles] v${SCRIPT_VERSION} loaded`,
		"color:#fff;background:#0277bd;padding:2px 6px;border-radius:3px;",
	);

	if (globalThis.__DW_TEST_EXPORTS__) {
		globalThis.__dw = {
			CFG, DW_LAYER_GROUPS, DW_OVERLAY_GROUPS, QldTokenManager,
			_formatSurveyMark, _surveyReportUrl, _surveyYear, surveyDynamicLayers,
			_formatTrack, tracksDynamicLayers, TRACK_KINDS,
			_formatDose, gaDoseInfoUrl, gaDoseTileUrl, gaDoseValue, _formatGaGeology, _formatQldGeology, geologyAgeYears,
			_formatEasement, _formatPastoral, _formatPipeline, destroyedMarksDynamicLayers, pastoralDynamicLayers,
			_formatOldRailway, parseRailways, railQuery, railTileBox, railTilesFor,
			UXO_KINDS, _formatUxo, polygonContains, uxoToElements,
			_formatToilet, toiletClosed, toiletFacts, toiletHours, toiletPageUrl, toiletQueryUrl,
			_formatPostcode, postcodeDynamicLayers, _formatSuburb, suburbDynamicLayers, exportTileBBox,
			_fireMonth, _formatFireScar, _formatParkFire, fireScarDynamicLayers, fireScarLayerId, parkFireDynamicLayers,
			tileToBBox4326, tileToBBox3857, utfGridCellToLatLng,
			_overzoomPlacement,
			mvtDecode, parseLayer, parseValue, parseFeature,
			decodeGeometry, zig, readVarint, skipField, utf8,
			hexAlpha, pointInRing, prepareLayers,
			intvlActivityTime, intvlAgo, intvlArea, intvlOwnerKey, intvlOwnerStats, intvlRunLine, intvlSharedNames, intvlTooltipHtml, intvlTrustedActivityTime, intvlLeaderboard, intvlLeaderboardHtml,
			allTrailsExploreUrl, allTrailsViewAround, allTrailsChunkUrls, allTrailsTokenIn,
			atAccess, atPopupHtml, atRouteHtml, atSegmentHtml, atToElements,
			_cadVal, _escHtml, esc, _safeColor, _fmtPrice, _fmtDate,
			_slugify, _othStreetTypeSlug, _othCanonicalUrlFromLocation,
			_formatCadastreTooltip, _formatAddressLine,
			_parseAuStreetAddress, _pickJurisdiction,
			_formatMineTooltip, _formatShaftTooltip, _formatLeaseTooltip, _mineYear, _miningSectionHtml,
			_formatLandUseTooltip, _formatStateLandTooltip, _landArea, _landUseClass, stateLandDynamicLayers, STATE_LAND_TENURES,
			_quadToMatrix3d, _triAffine, _histMapSheet, _histMapsSectionHtml,
			_deviAppUrl, _fmtSccDate, _formatSccTooltip, _formatSccPopup,
			_sccDefaultState, _sccLoadState,
			_deviDetailUrl, _parseSccDetailHtml, _renderSccDetail,
			_deviAppByIdUrl, _deviFilterBody, _dedupeDeviFeatures,
			_formatNotifTooltip, _notifPopupProps,
			_deviKindFromCategory, _histFromFilterResults, _decisionClass,
			_histRowHtml, _renderSccPropertyHistory,
			_deviReportUrl, _sccDocsSearchUrl, _sccDocDownloadUrl, _parseSccDocs,
			_sccFeatureKey,
			_vexcelParseToken, _vexcelTokenExp, _vexcelTokenValid, _vexcelSigninToken, _vexcelTileTpl,
			_vexcelCollectionYear, _vexcelParseObliques, _vexcelObliqueExtractUrl,
			_vexcelObliqueTileBase, _vexcelMaxDownsample, _vexcelBand,
			_vexcelFootprint, _vexcelBilinear, _vexcelInvBilinear,
			_vexcelClipPathToQuad, _vexcelClipPathToRect, _vexcelDensifyPath,
			_vexcelIsCredString,
			LayerProvider, tileProvider, tokenTileProvider,
			arcgisExportProvider, pollingDataLayer, oimIcon,
		};
	}

	if (!globalThis.__DW_DISABLE_BOOT__) {
		const app = new CustomTilesApp();
		registerUserscriptMenu({ app });
		app.boot();
	}
}
