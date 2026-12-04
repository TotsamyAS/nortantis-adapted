package nortantis;

import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.Random;
import java.util.List;
import java.util.Set;
import nortantis.util.Assets;

/** Rules for automatic generation of editor magic locations. */
public final class ArtProfileMagicLocations
{
	private static final List<String> ALL_TYPES = List.of("temple", "stone-circle", "crystals", "ruins", "pyramid", "volcano");

	private ArtProfileMagicLocations() { }

	public static List<String> allTypes()
	{
		return ALL_TYPES;
	}

	public static String validateSelection(String selection)
	{
		if (selection == null || selection.isBlank()) return String.join(",", ALL_TYPES);
		Set<String> values = new LinkedHashSet<>();
		for (String value : selection.split(",", -1))
		{
			String trimmed = value.trim();
			if (!ALL_TYPES.contains(trimmed)) throw new IllegalArgumentException("Unknown magic location type: " + trimmed);
			values.add(trimmed);
		}
		return String.join(",", values);
	}

	public static int validateCount(double count)
	{
		if (!Double.isFinite(count) || count != Math.rint(count) || count < 0 || count > 20)
			throw new IllegalArgumentException("Magic location count must be an integer between 0 and 20");
		return (int) count;
	}

	public static List<String> parseSelection(String selection)
	{
		List<String> result = new ArrayList<>();
		if (selection == null || selection.isBlank()) return new ArrayList<>(ALL_TYPES);
		for (String value : selection.split(",", -1))
		{
			String trimmed = value.trim();
			if (!trimmed.isEmpty() && ALL_TYPES.contains(trimmed) && !result.contains(trimmed)) result.add(trimmed);
		}
		return result.isEmpty() ? new ArrayList<>(ALL_TYPES) : result;
	}

	/** Ordered pack/group preferences by family. */
	public static List<String> groupsFor(String family, String logicalType)
	{
		return switch (logicalType)
		{
			case "temple" -> "east".equals(family)
					? List.of("do-japanese/cities/magic-temple", "do-chinese-wash/cities/magic-temple", "do-symbols/cities/magic-temple")
					: List.of("do-engraving/cities/magic-temple", "do-symbols/cities/magic-temple", "do-japanese/cities/magic-temple");
			case "stone-circle" -> "east".equals(family)
					? List.of("do-japanese/cities/magic-sacred-rocks", "do-fantasy-ink/cities/magic-stone-circle")
					: List.of("do-fantasy-ink/cities/magic-stone-circle", "do-japanese/cities/magic-sacred-rocks");
			case "crystals" -> List.of("do-fantasy-ink/cities/magic-crystals");
			case "ruins" -> List.of("do-symbols/cities/magic-ruins");
			case "pyramid" -> List.of("do-symbols/cities/magic-pyramid");
			case "volcano" -> List.of("do-symbols/cities/magic-volcano");
			default -> List.of();
		};
	}


	/** Physical asset groups are shared by both families; sacred rocks are the eastern stone-circle variant. */
	public static String logicalTypeForGroup(String groupId)
	{
		if (groupId == null || !groupId.startsWith("magic-")) return null;
		String type = groupId.substring("magic-".length());
		if ("sacred-rocks".equals(type)) return "stone-circle";
		return ALL_TYPES.contains(type) ? type : null;
	}

	public static String createDisplayName(String logicalType, String locale, Random random)
	{
		boolean russian = locale == null || locale.isBlank() || locale.toLowerCase().startsWith("ru");
		return russian ? createRussianDisplayName(logicalType, random) : createEnglishDisplayName(logicalType, random);
	}

	private static String createRussianDisplayName(String logicalType, Random random)
	{
		return switch (logicalType)
		{
			case "temple" -> sample(random, "Таинственный храм", "Древний храм", "Забытый храм");
			case "stone-circle" -> sample(random, "Круг древних камней", "Священный круг камней", "Таинственный круг камней");
			case "crystals" -> sample(random, "Магические кристаллы", "Кристаллическая россыпь", "Сияющие кристаллы");
			case "ruins" -> sample(random, "Неизведанные руины", "Древние руины", "Забытые руины");
			case "pyramid" -> sample(random, "Древняя пирамида", "Затерянная пирамида", "Ступенчатая пирамида");
			case "volcano" -> sample(random, "Дымящийся вулкан", "Огненный вулкан", "Спящий вулкан");
			default -> sample(random, "Магическое место", "Древнее место");
		};
	}

	private static String createEnglishDisplayName(String logicalType, Random random)
	{
		return switch (logicalType)
		{
			case "temple" -> sample(random, "Mysterious Temple", "Ancient Temple", "Forgotten Temple");
			case "stone-circle" -> sample(random, "Circle of Ancient Stones", "Sacred Stone Circle", "Mysterious Stone Circle");
			case "crystals" -> sample(random, "Magic Crystals", "Crystal Cluster", "Shining Crystals");
			case "ruins" -> sample(random, "Uncharted Ruins", "Ancient Ruins", "Forgotten Ruins");
			case "pyramid" -> sample(random, "Ancient Pyramid", "Lost Pyramid", "Step Pyramid");
			case "volcano" -> sample(random, "Smoking Volcano", "Fire Volcano", "Sleeping Volcano");
			default -> sample(random, "Magic Site", "Ancient Site");
		};
	}

	private static String sample(Random random, String... variants)
	{
		return variants[random == null || variants.length == 1 ? 0 : random.nextInt(variants.length)];
	}

	public static String resolveGroupKey(String family, String logicalType)
	{
		for (String key : groupsFor(family, logicalType))
		{
			String[] parts = key.split("/", -1);
			if (parts.length == 3 && Assets.artPackExists(parts[0], null)) return key;
		}
		return null;
	}
}
