namespace NortantisClient {
	export type RasterCanvas = HTMLCanvasElement | OffscreenCanvas;
	export type RasterContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
	export type Rgba = [number, number, number, number];
	export type Point = { x: number; y: number };
	export type PointTuple = [number, number];
	export type Rect = { x: number; y: number; width: number; height: number };
	export type StrokeType = 'Solid' | 'Dashes' | 'Rounded_Dashes' | 'Dots';
	export type LineStyle = 'Jagged' | 'Splines' | 'SplinesWithSmoothedCoastlines';
	export type OceanWaves = 'Blur' | 'Ripples' | 'ConcentricWaves' | 'FadingConcentricWaves' | 'None';

	export interface StrokeModel {
		type: StrokeType;
		width: number;
	}

	export interface TextStyleModel {
		fontFamily: string;
		fontName: string;
		size: number;
		weight: number;
		italic: boolean;
		boldBackground: boolean;
		color: string;
		boldBackgroundColor: string;
	}

	export interface RenderConstants {
		sizeMultiplier: number;
		sizeMultiplierRounded: number;
		coastlineShadingScale: number;
		concentricWaveWidthBetweenWaves: number;
		concentricWaveLineWidth: number;
		regionBlurColorScale: number;
	}

	export interface RenderSettings {
		resolution: number;
		mapWidth: number;
		mapHeight: number;
		interiorWidth: number;
		interiorHeight: number;
		borderPadding: number;
		lineStyle: LineStyle;
		drawRegionColors: boolean;
		drawRegionBoundaries: boolean;
		drawRoads: boolean;
		drawText: boolean;
		drawGridOverlay: boolean;
		drawGrunge: boolean;
		frayedBorder: boolean;
		drawOceanEffectsInLakes: boolean;
		coastShadingLevel: number;
		oceanWavesLevel: number;
		oceanShadingLevel: number;
		oceanWavesType: OceanWaves;
		concentricWaveCount: number;
		jitterToConcentricWaves: boolean;
		brokenLinesForConcentricWaves: boolean;
		fadeConcentricWaves: boolean;
		backgroundRandomSeed: string;
		randomSeed: string;
		coastlineWidth: number;
		grungeWidth: number;
		frayedBorderBlurLevel: number;
		frayedBorderColor: Rgba;
		coastlineColor: Rgba;
		coastShadingColor: Rgba;
		oceanWavesColor: Rgba;
		oceanShadingColor: Rgba;
		riverColor: Rgba;
		roadColor: Rgba;
		regionBoundaryColor: Rgba;
		landColor: Rgba;
		oceanColor: Rgba;
		textColor: Rgba;
		boldBackgroundColor: Rgba;
		regionBoundaryStyle: StrokeModel | null;
		roadStyle: StrokeModel | null;
		textStyles: Record<string, TextStyleModel>;
		landColorizeAlgorithm: 'none' | 'algorithm2' | 'algorithm3' | 'solidColor';
		constants: RenderConstants;
	}

	export interface CenterPieceModel {
		edgeIndex: number;
		points: PointTuple[];
	}

	export interface CenterModel {
		index: number;
		x: number;
		y: number;
		isWater: boolean;
		isLake: boolean;
		isBorder: boolean;
		regionId: number | null;
		neighbors: number[];
		pieces: CenterPieceModel[];
		polygon?: PointTuple[];
	}

	export interface EdgeModel {
		index: number;
		d0: number | null;
		d1: number | null;
		river: number;
		coast: boolean;
		lakeShore: boolean;
		regionBoundary: boolean;
		v0?: number | null;
		v1?: number | null;
		v0Point?: PointTuple | null;
		v1Point?: PointTuple | null;
		points: PointTuple[];
	}

	export interface TopologyModel {
		centers: CenterModel[];
		edges: EdgeModel[];
	}

	export interface RegionModel {
		id: number;
		color: Rgba;
	}

	export interface RoadModel {
		points: PointTuple[];
	}

	export interface RiverNodeModel {
		x: number;
		y: number;
		widthLevelToNext: number;
		seedToNext: string;
		edgeIndexToNext: number;
	}

	export interface RiverModel {
		nodes: RiverNodeModel[];
	}

	export interface TextModel {
		index: number;
		text: string;
		textType: string;
		/** True only for labels produced by the client generator. Manual labels are never collision-suppressed. */
		generated?: boolean;
		x: number;
		y: number;
		angle: number;
		curvature: number;
		spacing: number;
		backgroundFade: number;
		colorOverride: Rgba | null;
		boldBackgroundColorOverride: Rgba | null;
	}

	export interface IconModel {
		type: string;
		artPack?: string;
		groupId?: string;
		iconName?: string;
		/** Kept only for opening v11 client snapshots; new generation always uses the installed art pack. */
		proceduralKind?: 'mountain' | 'hill' | 'tree' | 'city' | 'dune';
		proceduralVariant?: number;
		x: number;
		y: number;
		centerX: number;
		centerY: number;
		width: number;
		height: number;
		imageBase64: string;
		contentMaskBase64: string;
		shadingMaskBase64: string;
	}

	export interface RenderImagesModel {
		land: string | null;
		landBase: string | null;
		landColoredBeforeIcons: string | null;
		ocean: string | null;
		mapBeforeText: string | null;
		textBackground: string | null;
		grunge: string | null;
		frayedBorderBlur: string | null;
		frayedBorderMask: string | null;
	}

	export interface RenderModel {
		ok: boolean;
		metadata: Record<string, unknown>;
		settings: RenderSettings;
		topology: TopologyModel;
		regions: RegionModel[];
		roads: RoadModel[];
		rivers: RiverModel[];
		texts: TextModel[];
		icons: IconModel[];
		images: RenderImagesModel;
	}

	export interface RenderDelta {
		revision: number;
		commandTypes?: string[];
		settings: RenderSettings;
		topology: TopologyModel;
		regions?: RegionModel[];
		roads?: RoadModel[];
		rivers?: RiverModel[];
		texts?: TextModel[];
		icons?: IconModel[];
	}

	export interface BrushEdge {
		index?: number;
		internal?: boolean;
		points: PointTuple[];
	}

	export interface BrushPolygon {
		index?: number;
		center?: PointTuple;
		points: PointTuple[];
		isWater?: boolean;
		isLake?: boolean;
		regionId?: number | null;
	}

	export interface BrushGhostPayload {
		tool: string;
		mode: string;
		projectPoint: Point;
		radius: number;
		edges: BrushEdge[];
		polygons: BrushPolygon[];
	}

	export type RendererOperation = Record<string, any> & {
		type?: string;
		historyGroup?: string;
	};

	export interface RendererFactoryOptions {
		mapSurface: HTMLElement;
		mapCanvas: HTMLCanvasElement;
		optimisticCanvas: HTMLCanvasElement;
		svgOverlay: SVGElement;
		log?: (flag: string, event: string, payload?: Record<string, unknown>) => void;
	}
}
