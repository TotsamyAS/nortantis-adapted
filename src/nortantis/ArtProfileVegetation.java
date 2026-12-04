package nortantis;

/** Explicit biome compatibility for bundled art profiles. Missing groups are not substituted. */
public final class ArtProfileVegetation
{
	private ArtProfileVegetation() { }

	public static boolean enabled(String selection, Biome biome)
	{
		if (selection == null || "all".equals(selection)) return true;
		if (biome == null) return false;
		for (String name : selection.split(",")) if (name.equals(biome.name())) return true;
		return false;
	}

	public static String validateSelection(String selection)
	{
		if (selection == null || "all".equals(selection)) return "all";
		if (selection.isEmpty()) return "";
		java.util.Set<String> values = new java.util.TreeSet<>();
		for (String name : selection.split(",", -1))
		{
			Biome biome = Biome.valueOf(name);
			if (biome == Biome.OCEAN || biome == Biome.LAKE || biome == Biome.ICE || biome == Biome.TUNDRA)
				throw new IllegalArgumentException("No vegetation choice for " + biome);
			values.add(biome.name());
		}
		return String.join(",", values);
	}

	public static boolean isFamily(String family)
	{
		return "west".equals(family) || "east".equals(family);
	}

	public static boolean allowsRelief(String family, String pack)
	{
		if (pack == null) return false;
		return "west".equals(family) ? java.util.List.of("nortantis", "do-sketch").contains(pack)
				: "east".equals(family) && java.util.List.of("do-japanese", "do-chinese-ink", "do-chinese-wash").contains(pack);
	}

	public static boolean allowsCities(String family, String pack)
	{
		return allowsRelief(family, pack) || ("west".equals(family) && "do-engraving".equals(pack));
	}

	/** Ordered, biome-specific fallback. No arbitrary group selection. */
	public static java.util.List<String> vegetationPacks(String family, String reliefPack)
	{
		if ("east".equals(family)) return java.util.List.of("do-japanese", "do-sketch", "do-symbols");
		if ("west".equals(family)) return "nortantis".equals(reliefPack)
				? java.util.List.of("nortantis", "do-sketch", "do-symbols") : java.util.List.of("do-sketch", "nortantis", "do-symbols");
		return java.util.List.of(reliefPack);
	}

	public static String groupFor(String profile, Biome biome)
	{
		if (biome == null) return null;
		return switch (profile)
		{
			case "nortantis" -> switch (biome)
			{
				case TAIGA, HIGH_TEMPERATE_DECIDUOUS_FOREST, SHRUBLAND -> "pine";
				case TEMPERATE_RAIN_FOREST, TEMPERATE_DECIDUOUS_FOREST -> "deciduous";
				case TEMPERATE_DESERT, HIGH_TEMPERATE_DESERT, SUBTROPICAL_DESERT -> "cacti";
				default -> null;
			};
			case "do-sketch" -> switch (biome)
			{
				case TAIGA, HIGH_TEMPERATE_DECIDUOUS_FOREST -> "pine";
				case TEMPERATE_RAIN_FOREST, TEMPERATE_DECIDUOUS_FOREST -> "deciduous";
				case TROPICAL_RAIN_FOREST, TROPICAL_SEASONAL_FOREST -> "jungle";
				case SHRUBLAND -> "cypress";
				case GRASSLAND -> "acacia";
				case MARSH -> "cattails";
				default -> null;
			};
			case "do-japanese" -> switch (biome)
			{
				case TAIGA, HIGH_TEMPERATE_DECIDUOUS_FOREST -> "pine";
				case TEMPERATE_RAIN_FOREST -> "evergreen";
				case TEMPERATE_DECIDUOUS_FOREST -> "cherry";
				case TROPICAL_RAIN_FOREST, TROPICAL_SEASONAL_FOREST -> "bamboo";
				case MARSH -> "willow";
				default -> null;
			};
			case "do-symbols" -> switch (biome)
			{
				case SUBTROPICAL_DESERT, TEMPERATE_DESERT, HIGH_TEMPERATE_DESERT -> "cacti";
				case TROPICAL_RAIN_FOREST, TROPICAL_SEASONAL_FOREST -> "palms";
				default -> null;
			};
			default -> null;
		};
	}

	public static double density(String group)
	{
		return switch (group)
		{
			case "cacti" -> 0.0625;
			case "acacia", "cypress", "cattails", "willow" -> 0.15;
			case "pine", "evergreen", "jungle" -> 0.65;
			default -> 0.35;
		};
	}
}
