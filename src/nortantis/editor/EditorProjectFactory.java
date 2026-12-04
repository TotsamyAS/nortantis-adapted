package nortantis.editor;

import nortantis.BorderPosition;
import nortantis.ArtProfileVegetation;
import nortantis.ArtProfileMagicLocations;
import nortantis.platform.Font;
import nortantis.swing.MapEdits;
import nortantis.LandShape;
import nortantis.MapCreator;
import nortantis.MapSettings;
import nortantis.ImageCache;
import nortantis.IconType;
import nortantis.NameLanguagePack;
import nortantis.SettingsGenerator;
import nortantis.WorldGraph;
import nortantis.util.Assets;
import java.util.Random;
import nortantis.graph.voronoi.Center;

/**
 * Shared project initialization used by both the JVM REST compatibility layer and the TeaVM editor runtime.
 * Keeping these choices in Java prevents the browser client from drifting into a second implementation of
 * Nortantis generation rules.
 */
public final class EditorProjectFactory
{
	private EditorProjectFactory()
	{
	}

	/** Explicit style selection; old clients retain the original style. */
	public static MapSettings generateSettings(String requestedArtPack, String vegetationBiomes)
	{
		return generateSettings(requestedArtPack, vegetationBiomes, null, null, null, null, null, null, null, null, null);
	}

	public static MapSettings generateSettings(String requestedArtPack, String vegetationBiomes, String family, String cityPack, String cityGroup)
	{
		return generateSettings(requestedArtPack, vegetationBiomes, family, cityPack, cityGroup, null, null, null, null, null, null);
	}

	public static MapSettings generateSettings(String requestedArtPack, String vegetationBiomes, String family, String cityPack, String cityGroup,
			String selectedReliefPacks, String selectedCityGroups, String selectedMagicTypes, Boolean randomMagicBiomes, Integer magicCount, Boolean magicLabels)
	{
		String artPack = requestedArtPack == null || requestedArtPack.isBlank() ? Assets.installedArtPack : requestedArtPack;
		if ((!Assets.installedArtPack.equals(artPack) && !Assets.isExpandedArtPack(artPack)) || !Assets.artPackExists(artPack, null))
		{
			throw new IllegalArgumentException("Unknown editor art pack: " + artPack);
		}
		boolean explicitFamily = family != null && !family.isBlank();
		if (explicitFamily)
		{
			if (!ArtProfileVegetation.allowsRelief(family, artPack) || cityPack == null || !ArtProfileVegetation.allowsCities(family, cityPack)
					|| !Assets.artPackExists(cityPack, null) || cityGroup == null || cityGroup.startsWith("magic-")
					|| !ImageCache.getInstance(cityPack, null).getIconGroupNames(IconType.cities).contains(cityGroup))
				throw new IllegalArgumentException("Invalid editor fantasy style selection");
		}
		String validatedBiomes = ArtProfileVegetation.validateSelection(vegetationBiomes);
		MapSettings settings = SettingsGenerator.generate(new Random(), artPack, null);
		settings.vegetationBiomes = validatedBiomes;
		settings.editorForestDensityPercent = 100;
		settings.editorMagicLocationCount = magicCount == null ? 4 : Math.max(0, Math.min(20, magicCount));
		settings.editorMagicLocationTypes = ArtProfileMagicLocations.validateSelection(selectedMagicTypes);
		settings.editorMagicLocationsRandomBiomes = randomMagicBiomes != null ? randomMagicBiomes : Boolean.FALSE;
		settings.editorMagicLocationLabels = magicLabels != null ? magicLabels : Boolean.TRUE;
		if (explicitFamily)
		{
			settings.editorFantasyStyle = family;
			settings.editorCityArtPack = cityPack;
			settings.cityIconTypeName = cityGroup;
			settings.editorReliefPacks = validateReliefPacks(family, selectedReliefPacks, artPack);
			settings.editorCityGroups = validateCityGroups(family, selectedCityGroups, cityPack + "/cities/" + cityGroup);
		}
		return settings;
	}

	private static String validateReliefPacks(String family, String selection, String primary)
	{
		if (selection == null || selection.isBlank()) return null;
		java.util.Set<String> packs = new java.util.LinkedHashSet<>();
		for (String pack : selection.split(",", -1))
		{
			if (!ArtProfileVegetation.allowsRelief(family, pack) || !Assets.artPackExists(pack, null))
				throw new IllegalArgumentException("Invalid relief pack: " + pack);
			packs.add(pack);
		}
		if (!packs.contains(primary)) throw new IllegalArgumentException("Missing primary relief pack");
		return String.join(",", packs);
	}

	private static String validateCityGroups(String family, String selection, String primary)
	{
		if (selection == null || selection.isBlank()) return null;
		java.util.Set<String> groups = new java.util.LinkedHashSet<>();
		for (String key : selection.split(",", -1))
		{
			String[] parts = key.split("/", -1);
			if (parts.length != 3 || !"cities".equals(parts[1]) || parts[2].startsWith("magic-")
					|| !ArtProfileVegetation.allowsCities(family, parts[0]) || !Assets.artPackExists(parts[0], null)
					|| !ImageCache.getInstance(parts[0], null).getIconGroupNames(IconType.cities).contains(parts[2]))
				throw new IllegalArgumentException("Invalid city group: " + key);
			groups.add(key);
		}
		if (!groups.contains(primary)) throw new IllegalArgumentException("Missing primary city group");
		return String.join(",", groups);
	}

	public static void applyDefaultProjectOptions(MapSettings settings, int size, boolean blank, Integer requestedRegionCount, String locale)
	{
		settings.nameLocale = NameLanguagePack.normalizeLocale(locale == null ? "ru" : locale);
		if ("ru".equals(settings.nameLocale))
		{
			settings.titleFont = fontWithCyrillicFallback(settings.titleFont);
			settings.regionFont = fontWithCyrillicFallback(settings.regionFont);
			settings.mountainRangeFont = fontWithCyrillicFallback(settings.mountainRangeFont);
			settings.otherMountainsFont = fontWithCyrillicFallback(settings.otherMountainsFont);
			settings.citiesFont = fontWithCyrillicFallback(settings.citiesFont);
			settings.riverFont = fontWithCyrillicFallback(settings.riverFont);
		}
		settings.generatedWidth = size;
		settings.generatedHeight = size;
		settings.worldSize = worldSizeForMapSize(size);
		settings.regionCount = readRegionCount(requestedRegionCount, settings.worldSize, blank);
		settings.resolution = MapSettings.defaultResolution;
		if (size == 256)
		{
			settings.regionCount = Math.min(settings.regionCount, 2);
			settings.cityProbability *= 0.5;
			if (settings.editorMagicLocationCount != null) settings.editorMagicLocationCount = Math.min(2, settings.editorMagicLocationCount);
		}
		if (size == 256 || size == 512)
		{
			// Use a 1024-pixel design space so fonts, strokes and effects scale with the small output.
			// Outside border plus interior must both be multiples of four for exact quarter-size output.
			settings.borderWidth = Math.min(64, Math.max(4, ((settings.borderWidth + 2) / 4) * 4));
			int outsideBorder = settings.drawBorder && settings.borderPosition == BorderPosition.Outside_map ? settings.borderWidth * 2 : 0;
			settings.generatedWidth = 1024 - outsideBorder;
			settings.generatedHeight = settings.generatedWidth;
			settings.resolution = size / 1024.0;
			// Modest typography floor for new small maps; keep original project units.
			settings.titleFont = EditorRenderQuality.minimumFont(settings.titleFont, settings.resolution, 12);
			settings.regionFont = EditorRenderQuality.minimumFont(settings.regionFont, settings.resolution, 10);
			settings.mountainRangeFont = EditorRenderQuality.minimumFont(settings.mountainRangeFont, settings.resolution, 8);
			settings.otherMountainsFont = EditorRenderQuality.minimumFont(settings.otherMountainsFont, settings.resolution, 8);
			settings.citiesFont = EditorRenderQuality.minimumFont(settings.citiesFont, settings.resolution, 8);
			settings.riverFont = EditorRenderQuality.minimumFont(settings.riverFont, settings.resolution, 8);
			// Do not generate tens of thousands of frayed-edge polygons for a few hundred pixels.
			settings.frayedBorderSize = Math.min(settings.frayedBorderSize, size == 256 ? 9 : 10);
		}
		if (blank)
		{
			settings.centerLandToWaterProbability = 0.0;
			settings.edgeLandToWaterProbability = 0.0;
			settings.landShape = LandShape.Scattered;
			settings.cityProbability = 0.0;
			settings.drawRegionBoundaries = false;
			settings.drawRegionColors = false;
			settings.drawText = false;
			settings.drawBoldBackground = false;
			settings.edits = new MapEdits();
			WorldGraph graph = MapCreator.createGraph(settings, true);
			settings.edits.initializeCenterEdits(graph.centers);
			for (Center center : graph.centers)
			{
				settings.edits.centerEdits.put(center.index, new CenterEdit(center.index, true, false, null, null, null));
			}
		}
	}

	private static int readRegionCount(Integer requestedRegionCount, int worldSize, boolean blank)
	{
		if (blank || requestedRegionCount == null)
		{
			return SettingsGenerator.maxGeneratedRegionCount(worldSize);
		}
		int regionCount = requestedRegionCount;
		if (regionCount < SettingsGenerator.minRegionCount || regionCount > SettingsGenerator.maxRegionCount)
		{
			throw new IllegalArgumentException("regionCount must be between " + SettingsGenerator.minRegionCount + " and " + SettingsGenerator.maxRegionCount);
		}
		return regionCount;
	}

	private static Font fontWithCyrillicFallback(Font font)
	{
		if (font == null || font.canDisplayUpTo("Карта земель Северин") < 0)
		{
			return font;
		}
		return Font.create("Serif", font.getStyle(), font.getSize());
	}

	public static int validateForestDensity(double percent)
	{
		if (!Double.isFinite(percent) || percent != Math.rint(percent) || percent < 0 || percent > 200)
			throw new IllegalArgumentException("Forest density must be an integer between 0 and 200");
		return (int) percent;
	}

	public static int normalizeMapSize(int size)
	{
		if (size <= 256) return 256;
		if (size <= 512) return 512;
		if (size <= 1024)
		{
			return 1024;
		}
		if (size >= 4096)
		{
			return 4096;
		}
		return 2048;
	}

	public static boolean isSupportedEditorGenerationSize(int size)
	{
		return size == 256 || size == 512 || size == 1024 || size == 2048;
	}

	private static int worldSizeForMapSize(int size)
	{
		// Smaller maps need fewer polygons, not just fewer output pixels.
		if (size <= 256) return 128;
		if (size <= 512) return 1250;
		if (size <= 1024)
		{
			return 4000;
		}
		if (size >= 4096)
		{
			return 12000;
		}
		return 12000;
	}

	public static void fitResolutionToExactSquareSize(MapSettings settings, int targetSize)
	{
		double low = 0.0;
		double high = 2.0;
		for (int iteration = 0; iteration < 80; iteration++)
		{
			double candidate = (low + high) / 2.0;
			if (outputSizeAtResolution(settings, candidate) < targetSize)
			{
				low = candidate;
			}
			else
			{
				high = candidate;
			}
		}
		settings.resolution = high;
		if (outputSizeAtResolution(settings, settings.resolution) != targetSize)
		{
			throw new IllegalStateException("Unable to fit Nortantis map to " + targetSize + " pixels");
		}
	}

	private static int outputSizeAtResolution(MapSettings settings, double resolution)
	{
		int mapSize = (int) (settings.generatedWidth * resolution);
		int outsideBorder = settings.drawBorder && settings.borderPosition == BorderPosition.Outside_map
				? (int) (settings.borderWidth * resolution) * 2
				: 0;
		return mapSize + outsideBorder;
	}
}
