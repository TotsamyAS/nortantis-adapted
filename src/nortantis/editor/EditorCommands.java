package nortantis.editor;

import nortantis.ImageCache;
import nortantis.ImageAndMasks;
import nortantis.Background;
import nortantis.IconType;
import nortantis.IconDrawer;
import nortantis.IconDrawTask;
import nortantis.FreeIconCollection;
import nortantis.geom.Rectangle;
import nortantis.geom.IntRectangle;
import nortantis.GraphRiver;
import nortantis.MapCreator;
import nortantis.MapSettings;
import nortantis.MapText;
import nortantis.Region;
import nortantis.TextDrawer;
import nortantis.TextType;
import nortantis.WorldGraph;
import nortantis.editor.CenterEdit;
import nortantis.editor.CenterIcon;
import nortantis.editor.CenterIconType;
import nortantis.editor.CenterTrees;
import nortantis.editor.MapParts;
import nortantis.editor.RegionBoundary;
import nortantis.editor.RegionEdit;
import nortantis.editor.River;
import nortantis.editor.RiverPathNode;
import nortantis.editor.Road;
import nortantis.editor.RoadPathNode;
import nortantis.geom.Dimension;
import nortantis.geom.Point;
import nortantis.geom.RotatedRectangle;
import nortantis.graph.voronoi.Center;
import nortantis.graph.voronoi.Corner;
import nortantis.graph.voronoi.Edge;
import nortantis.platform.Image;
import nortantis.platform.Font;
import nortantis.platform.FontStyle;
import nortantis.platform.Color;
import nortantis.swing.MapEdits;
import nortantis.util.GeometryHelper;
import nortantis.util.Assets;
import org.json.simple.JSONArray;
import org.json.simple.JSONObject;
import java.util.ArrayList;
import java.util.ArrayDeque;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

/** Shared original editor commands, extracted from the REST transport for use by JVM and TeaVM. */
public final class EditorCommands
{
    public static final int MAX_TERRAIN_STROKE_POINTS = 2048;

    public interface Diagnostics {
        boolean enabled(String category);
        void log(String category,String event,Object... values);
    }
    private static Diagnostics diagnostics;
    public static void setDiagnostics(Diagnostics value) { diagnostics=value; }
    private static boolean isToolLoggingEnabled(String key) { return diagnostics!=null && diagnostics.enabled(key); }
    private static void toolLog(String key,String event,Object... values) { if(diagnostics!=null) diagnostics.log(key,event,values); }
    private static long elapsedMs(long start) { return Math.round((System.nanoTime()-start)/1_000_000.0); }
    private static String escape(String value) { return value == null ? "" : org.json.simple.JSONValue.escape(value); }
    private static boolean isBordersLoggingEnabled() { return isToolLoggingEnabled("BORDERS"); }
    private static void borderLog(String event,Object... values) { toolLog("BORDERS",event,values); }
    private static boolean isTextFieldLoggingEnabled() { return isToolLoggingEnabled("TEXT_FIELD"); }
    private static void textLog(String event,Object... values) { toolLog("TEXT_FIELD",event,values); }
    private static boolean isRegionPaintLoggingEnabled() { return isToolLoggingEnabled("REGION_PAINT"); }
    private static void regionPaintLog(String event,Object... values) { toolLog("REGION_PAINT",event,values); }
    private static boolean isIconsLoggingEnabled() { return isToolLoggingEnabled("ICONS"); }
    private static void iconLog(String event,Object... values) { toolLog("ICONS",event,values); }
    private static boolean isForestsLoggingEnabled() { return isToolLoggingEnabled("FORESTS"); }
    private static void forestLog(String event,Object... values) { toolLog("FORESTS",event,values); }
    private static boolean isRoadsLoggingEnabled() { return isToolLoggingEnabled("ROADS"); }
    private static void roadLog(String event,Object... values) { toolLog("ROADS",event,values); }
    private static boolean isRiversLoggingEnabled() { return isToolLoggingEnabled("RIVERS"); }
    private static void riverLog(String event,Object... values) { toolLog("RIVERS",event,values); }

	public static boolean isIncrementalCommand(JSONObject command)
	{
		Object type = command.get("type");
		return "terrain.brush".equals(type) || "terrain.stroke".equals(type) || "trees.stroke".equals(type) || "relief.erase.stroke".equals(type) || "text.add".equals(type) || "text.update".equals(type) || "text.delete".equals(type) || "icon.center.set".equals(type) || "icon.center.clear".equals(type) || "relief.erase".equals(type) || "trees.center.set".equals(type) || "trees.center.clear".equals(type) || "road.add".equals(type) || "road.draw".equals(type) || "road.erase".equals(type)
				|| "river.draw".equals(type) || "river.erase".equals(type) || "region.paint".equals(type) || "region.islands.lasso".equals(type)
				|| "region.boundary.draw".equals(type) || "region.boundary.erase".equals(type);
	}

	public static boolean isRegionColorCommand(JSONObject command)
	{
		if (command == null)
		{
			return false;
		}
		Object type = command.get("type");
		return "region.paint".equals(type) || "region.islands.lasso".equals(type);
	}

	public static boolean isTextCommand(JSONObject command)
	{
		if (command == null)
		{
			return false;
		}
		Object type = command.get("type");
		return "text.add".equals(type) || "text.update".equals(type) || "text.delete".equals(type);
	}

	public static boolean isRepeatedBrushCommand(JSONObject command)
	{
		if (command == null || !(command.get("type") instanceof String))
		{
			return false;
		}
		String type = (String) command.get("type");
		return "trees.stroke".equals(type) || "relief.erase.stroke".equals(type);
	}

	public static String repeatedBrushSingleType(JSONObject command)
	{
		return switch ((String) command.get("type"))
		{
			case "trees.stroke" -> "trees.center.set";
			case "relief.erase.stroke" -> "relief.erase";
			default -> throw new IllegalArgumentException("Unknown repeated brush command");
		};
	}

	public static Set<Integer> applyRepeatedBrushCommand(MapSettings settings, WorldGraph graph, JSONObject command, boolean sessionCoordinates, Integer sessionBorderPadding)
	{
		long startedAt = System.nanoTime();
		List<Point> points = readStrokePoints(command);
		String singleType = repeatedBrushSingleType(command);
		Set<Integer> changed = new HashSet<>();
		for (Point point : points)
		{
			JSONObject single = new JSONObject();
			single.putAll(command);
			single.put("type", singleType);
			single.remove("points");
			single.put("x", point.x);
			single.put("y", point.y);
			changed.addAll(applyMapToolCommand(settings, graph, single, sessionCoordinates, sessionBorderPadding));
		}
		if (isToolLoggingEnabled("GESTURE_BATCH"))
		{
			toolLog("GESTURE_BATCH", "brush:applied", "type", command.get("type"), "pointCount", points.size(), "uniqueChangedCount", changed.size(), "durationMs", elapsedMs(startedAt));
		}
		return changed;
	}

	public static List<Point> readStrokePoints(JSONObject command)
	{
		if (!(command.get("points") instanceof JSONArray))
		{
			throw new IllegalArgumentException("Missing brush stroke points");
		}
		JSONArray rawPoints = (JSONArray) command.get("points");
		if (rawPoints.isEmpty() || rawPoints.size() > MAX_TERRAIN_STROKE_POINTS)
		{
			throw new IllegalArgumentException("Invalid brush stroke point count");
		}
		List<Point> points = new ArrayList<>(rawPoints.size());
		for (Object rawPoint : rawPoints)
		{
			if (!(rawPoint instanceof JSONArray) || ((JSONArray) rawPoint).size() < 2)
			{
				throw new IllegalArgumentException("Invalid brush stroke point");
			}
			JSONArray pair = (JSONArray) rawPoint;
			points.add(readTerrainCommandPoint(pair.get(0), pair.get(1)));
		}
		return points;
	}


	public static String readTerrainMode(JSONObject command)
	{
		String mode = command.get("mode") instanceof String ? ((String) command.get("mode")).trim() : "";
		if (!("land".equals(mode) || "water".equals(mode)))
		{
			throw new IllegalArgumentException("Unknown terrain brush mode: " + mode);
		}
		return mode;
	}

	public static double readTerrainRadius(JSONObject command)
	{
		if (!(command.get("radius") instanceof Number))
		{
			throw new IllegalArgumentException("Missing terrain brush radius");
		}
		double radius = ((Number) command.get("radius")).doubleValue();
		if (!Double.isFinite(radius) || radius < 0.0 || radius > 4096.0)
		{
			throw new IllegalArgumentException("Invalid terrain brush radius");
		}
		return radius;
	}

	public static List<Point> readTerrainCommandPoints(JSONObject command)
	{
		if ("terrain.brush".equals(command.get("type")))
		{
			return List.of(readTerrainCommandPoint(command.get("x"), command.get("y")));
		}
		return readStrokePoints(command);
	}

	public static Point readTerrainCommandPoint(Object xValue, Object yValue)
	{
		if (!(xValue instanceof Number) || !(yValue instanceof Number))
		{
			throw new IllegalArgumentException("Invalid terrain point coordinates");
		}
		double x = ((Number) xValue).doubleValue();
		double y = ((Number) yValue).doubleValue();
		if (!Double.isFinite(x) || !Double.isFinite(y))
		{
			throw new IllegalArgumentException("Invalid terrain point coordinates");
		}
		return new Point(x, y);
	}


	public static Set<Integer> applyMapToolCommand(MapSettings settings, WorldGraph graph, JSONObject command, boolean sessionCoordinates, Integer sessionBorderPadding)
	{
		String type = (String) command.get("type");
		if ("text.add".equals(type))
		{
			settings.drawText = true;
			Point point = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
			String text = ((String) command.get("text")).trim();
			TextType textType = readTextType(command.get("textType"));
			MapText mapText = TextDrawer.createMapText(text, point, 0.0, textType, settings.resolution);
			settings.edits.text.add(mapText);
			settings.edits.textBoundsNeedRefresh = true;
			if (isTextFieldLoggingEnabled())
			{
				textLog("command:add", "text", text, "textType", textType, "point", point, "count", settings.edits.text.size());
			}
			Center center = graph.findClosestCenter(point, true);
			return center == null ? Set.of() : Set.of(center.index);
		}
		if ("text.update".equals(type))
		{
			settings.drawText = true;
			int index = ((Number) command.get("index")).intValue();
			if (index < 0 || index >= settings.edits.text.size())
			{
				throw new IllegalArgumentException("Text index out of range");
			}
			MapText mapText = settings.edits.text.get(index);
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			Point previousPoint = mapText.location.mult(resolution);
			Point nextPoint = previousPoint;
			if (command.get("x") instanceof Number && command.get("y") instanceof Number)
			{
				nextPoint = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
				mapText.location = nextPoint.mult(1.0 / resolution);
			}
			mapText.value = ((String) command.get("text")).trim();
			mapText.type = readTextType(command.get("textType"));
			mapText.line1Bounds = null;
			mapText.line2Bounds = null;
			settings.edits.textBoundsNeedRefresh = true;
			if (isTextFieldLoggingEnabled())
			{
				textLog("command:update", "index", index, "text", mapText.value, "textType", mapText.type, "previousPoint", previousPoint, "nextPoint", nextPoint, "location", mapText.location,
						"sessionCoordinates", sessionCoordinates, "sessionBorderPadding", sessionBorderPadding);
			}
			Set<Integer> changed = new HashSet<>();
			Center previousCenter = graph.findClosestCenter(previousPoint, true);
			Center nextCenter = graph.findClosestCenter(nextPoint, true);
			if (previousCenter != null)
			{
				changed.add(previousCenter.index);
			}
			if (nextCenter != null)
			{
				changed.add(nextCenter.index);
			}
			return changed;
		}
		if ("text.delete".equals(type))
		{
			int index = ((Number) command.get("index")).intValue();
			if (index < 0 || index >= settings.edits.text.size())
			{
				throw new IllegalArgumentException("Text index out of range");
			}
			MapText removed = settings.edits.text.remove(index);
			settings.edits.textBoundsNeedRefresh = true;
			Point previousPoint = removed.location.mult(settings.resolution == 0.0 ? 1.0 : settings.resolution);
			Center previousCenter = graph.findClosestCenter(previousPoint, true);
			if (isTextFieldLoggingEnabled())
			{
				textLog("command:delete", "index", index, "text", removed.value, "point", previousPoint, "remaining", settings.edits.text.size());
			}
			return previousCenter == null ? Set.of() : Set.of(previousCenter.index);
		}
		if ("relief.erase".equals(type))
		{
			Point point = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double radius = command.get("radius") instanceof Number ? ((Number) command.get("radius")).doubleValue() * resolution : 48.0 * resolution;
			Set<Center> selected = selectCentersForBrush(graph, point, radius);
			Set<Integer> changed = new HashSet<>();
			List<nortantis.editor.FreeIcon> removedIcons = settings.edits.freeIcons.doWithLockAndReturnResult(() ->
			{
				List<nortantis.editor.FreeIcon> removed = new ArrayList<>();
				for (nortantis.editor.FreeIcon icon : settings.edits.freeIcons)
				{
					if (icon == null)
					{
						continue;
					}
					boolean selectedAnchor = icon.centerIndex != null && selected.stream().anyMatch(center -> center.index == icon.centerIndex);
					boolean selectedLocation = icon.getScaledLocation(resolution).distanceTo(point) <= radius;
					if (selectedAnchor || selectedLocation)
					{
						removed.add(icon);
					}
				}
				settings.edits.freeIcons.removeAll(removed);
				return removed;
			});
			for (Center center : selected)
			{
				CenterEdit edit = settings.edits.centerEdits.get(center.index);
				if (edit == null)
				{
					edit = new CenterEdit(center.index, center.isWater, center.isLake, center.region != null ? center.region.id : null, null, null);
				}
				settings.edits.centerEdits.put(center.index, new CenterEdit(edit.index, edit.isWater, edit.isLake, edit.regionId, null, null));
				changed.add(center.index);
			}
			for (nortantis.editor.FreeIcon icon : removedIcons)
			{
				Center center = icon.centerIndex != null && icon.centerIndex >= 0 && icon.centerIndex < graph.centers.size()
						? graph.centers.get(icon.centerIndex)
						: graph.findClosestCenter(icon.getScaledLocation(resolution), true);
				if (center != null)
				{
					changed.add(center.index);
				}
			}
			settings.edits.hasIconEdits = true;
			if (isIconsLoggingEnabled())
			{
				iconLog("relief:erased", "point", point, "radius", radius, "selectedCenters", selected.size(), "removedIcons", removedIcons.size(), "changedCount", changed.size());
			}
			return changed;
		}
		if ("icon.center.set".equals(type) || "icon.center.clear".equals(type))
		{
			Point point = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
			Center center = graph.findClosestCenter(point, true);
			if (center == null)
			{
				return Set.of();
			}
			CenterEdit edit = settings.edits.centerEdits.get(center.index);
			if (edit == null)
			{
				edit = new CenterEdit(center.index, center.isWater, center.isLake, center.region != null ? center.region.id : null, null, null);
			}
			CenterIcon icon = null;
			if ("icon.center.set".equals(type))
			{
				if (command.get("groupId") instanceof String group && group.startsWith("magic-") && isCurrentWater(settings, center))
				{
					throw new IllegalArgumentException("Magic locations must be placed on land");
				}
				icon = readCenterIcon(settings, command);
			}
			settings.edits.centerEdits.put(edit.index, new CenterEdit(edit.index, edit.isWater, edit.isLake, edit.regionId, icon, edit.trees));
			settings.edits.hasIconEdits = true;
			if (isIconsLoggingEnabled())
			{
				iconLog("center:changed", "type", type, "centerId", center.index, "point", point, "icon", icon);
			}
			return Set.of(center.index);
		}
		if ("trees.center.set".equals(type) || "trees.center.clear".equals(type))
		{
			Point point = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double radius = command.get("radius") instanceof Number ? ((Number) command.get("radius")).doubleValue() * resolution : 0.0;
			Set<Center> selected = radius > 0.0 ? selectCentersForBrush(graph, point, radius) : new HashSet<>();
			if (selected.isEmpty())
			{
				Center closest = graph.findClosestCenter(point, true);
				if (closest != null)
				{
					selected.add(closest);
				}
			}
			String artPack = command.get("artPack") instanceof String && !((String) command.get("artPack")).isBlank() ? (String) command.get("artPack") : settings.artPack;
			String treeType = command.get("treeType") instanceof String ? ((String) command.get("treeType")).trim() : "";
			if ("trees.center.set".equals(type) && treeType.isBlank())
			{
				throw new IllegalArgumentException("Missing tree type");
			}
			double density = command.get("density") instanceof Number ? ((Number) command.get("density")).doubleValue() : 0.5;
			Set<Integer> changed = new HashSet<>();
			for (Center center : selected)
			{
				CenterEdit edit = settings.edits.centerEdits.get(center.index);
				if (edit == null)
				{
					edit = new CenterEdit(center.index, center.isWater, center.isLake, center.region != null ? center.region.id : null, null, null);
				}
				CenterTrees trees = "trees.center.set".equals(type)
						? new CenterTrees(artPack, treeType, Math.max(0.1, Math.min(1.0, density)), center.treeSeed)
						: null;
				settings.edits.centerEdits.put(edit.index, new CenterEdit(edit.index, edit.isWater, edit.isLake, edit.regionId, edit.icon, trees));
				changed.add(center.index);
			}
			settings.edits.hasIconEdits = true;
			if (isForestsLoggingEnabled())
			{
				forestLog("centers:changed", "type", type, "point", point, "radius", radius, "selectedCount", selected.size(), "changedCount", changed.size(), "treeType", treeType, "density", density);
			}
			return changed;
		}
		if ("road.add".equals(type) || "road.draw".equals(type) || "road.erase".equals(type))
		{
			List<Point> graphLine = readLineGraphPoints(settings, command, sessionCoordinates, sessionBorderPadding);
			Set<Integer> changed = new HashSet<>();
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double radius = command.get("radius") instanceof Number ? ((Number) command.get("radius")).doubleValue() * resolution : Math.max(8.0, averageNeighborDistance(graph) * 0.5);
			addCentersAndNeighbors(changed, centersNearBoundaryLine(settings, graph, graphLine, Math.max(radius, averageNeighborDistance(graph))));
			settings.drawRoads = true;
			if (!"road.erase".equals(type))
			{
				settings.edits.roads.add(Road.fromLocations(graphLine.stream().map(point -> point.mult(1.0 / resolution)).toList()));
			}
			else
			{
				List<Road> replacement = new ArrayList<>();
				int touched = 0;
				for (Road road : settings.edits.roads)
				{
					List<Road> parts = splitRoadOutsideStroke(road, graphLine, radius, resolution);
					if (parts.size() != 1 || parts.get(0) != road)
					{
						touched++;
					}
					replacement.addAll(parts);
				}
				settings.edits.roads = new CopyOnWriteArrayList<>(replacement);
				if (isRoadsLoggingEnabled())
				{
					roadLog("path:erased", "touched", touched, "remaining", replacement.size(), "changedCount", changed.size());
				}
			}
			if (isRoadsLoggingEnabled())
			{
				roadLog("path:changed", "type", type, "pointCount", graphLine.size(), "changedCount", changed.size(), "roadCount", settings.edits.roads.size());
			}
			return changed;
		}
		if ("river.draw".equals(type) || "river.erase".equals(type))
		{
			List<Point> graphLine = readLineGraphPoints(settings, command, sessionCoordinates, sessionBorderPadding);
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double radius = command.get("radius") instanceof Number ? ((Number) command.get("radius")).doubleValue() * resolution : Math.max(8.0, averageNeighborDistance(graph) * 0.5);
			Set<Integer> changed = new HashSet<>();
			if ("river.draw".equals(type))
			{
				SnappedPath snapped = snapLineToGraphEdges(graph, graphLine, radius);
				if (snapped == null || snapped.edges().isEmpty())
				{
					throw new IllegalArgumentException("River could not be snapped to map edges");
				}
				int sliderBase = command.get("width") instanceof Number ? ((Number) command.get("width")).intValue() : 2;
				int widthLevel = GraphRiver.sliderBaseToRiverLevel(Math.max(0, Math.min(GraphRiver.MAX_RIVER_SLIDER_BASE, sliderBase)));
				List<RiverPathNode> nodes = new ArrayList<>();
				for (int index = 0; index < snapped.points().size(); index++)
				{
					boolean last = index == snapped.points().size() - 1;
					Edge edge = last ? null : snapped.edges().get(index);
					nodes.add(new RiverPathNode(snapped.points().get(index).mult(1.0 / resolution), last ? 0 : widthLevel, last ? 0L : edge.noisyEdgesSeed,
							last ? RiverPathNode.EDGE_INDEX_NONE : edge.index));
				}
				settings.edits.rivers.add(new River(nodes));
				addCentersAndNeighbors(changed, graph.getCentersFromEdges(snapped.edges()));
				if (isRiversLoggingEnabled())
				{
					riverLog("path:added", "edgeIds", snapped.edges().stream().map(edge -> edge.index).toList(), "widthLevel", widthLevel, "changedCount", changed.size());
				}
			}
			else
			{
				List<River> replacement = new ArrayList<>();
				int touched = 0;
				for (River river : settings.edits.rivers)
				{
					List<River> parts = splitRiverOutsideStroke(river, graphLine, radius, resolution);
					if (parts.size() != 1 || parts.get(0) != river)
					{
						touched++;
					}
					replacement.addAll(parts);
				}
				settings.edits.rivers = new CopyOnWriteArrayList<>(replacement);
				addCentersAndNeighbors(changed, centersNearBoundaryLine(settings, graph, graphLine, Math.max(radius, averageNeighborDistance(graph))));
				if (isRiversLoggingEnabled())
				{
					riverLog("path:erased", "touched", touched, "remaining", replacement.size(), "changedCount", changed.size());
				}
			}
			return changed;
		}
		if ("region.islands.lasso".equals(type))
		{
			long paintStartedAt = System.nanoTime();
			List<Point> lasso = closePolygon(readLineGraphPoints(settings, command, sessionCoordinates, sessionBorderPadding));
			Set<Center> selected = selectLandComponentsFullyInsideLasso(settings, graph, lasso);
			if (selected.isEmpty())
			{
				if (isRegionPaintLoggingEnabled())
				{
					regionPaintLog("island-lasso:empty", "durationMs", elapsedMs(paintStartedAt), "lassoPoints", lasso.size());
				}
				return Set.of();
			}
			int targetRegionId = createNewRegionId(settings, graph);
			for (Center center : selected)
			{
				CenterEdit edit = settings.edits.centerEdits.get(center.index);
				if (edit == null)
				{
					edit = new CenterEdit(center.index, center.isWater, center.isLake, center.region != null ? center.region.id : null, null, null);
				}
				settings.edits.centerEdits.put(edit.index, new CenterEdit(edit.index, edit.isWater, edit.isLake, targetRegionId, edit.icon, edit.trees));
			}
			settings.drawRegionColors = true;
			settings.edits.regionEdits.put(targetRegionId, new RegionEdit(targetRegionId, parseHexColor((String) command.get("color"))));
			Set<Integer> changed = new HashSet<>();
			addCentersAndNeighbors(changed, selected);
			if (isRegionPaintLoggingEnabled())
			{
				regionPaintLog("island-lasso:assigned", "durationMs", elapsedMs(paintStartedAt), "lassoPoints", lasso.size(), "selectedCenters", selected.size(), "targetRegionId", targetRegionId, "changedCount", changed.size());
			}
			return changed;
		}
		if ("region.paint".equals(type))
		{
			long paintStartedAt = System.nanoTime();
			Point point = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
			Center center = graph.findClosestCenter(point, true);
			if (center == null)
			{
				return Set.of();
			}
			CenterEdit edit = settings.edits.centerEdits.get(center.index);
			Integer regionId = edit != null && edit.regionId != null ? edit.regionId : center.region != null ? center.region.id : null;
			if (regionId == null)
			{
				throw new IllegalArgumentException("No region at point");
			}
			double barrierRadius = customBoundaryBarrierRadius(settings, graph);
			Set<Edge> blockedEdges = findCustomBoundaryEdges(settings, graph, regionId, barrierRadius);
			Set<Center> paintedCenters = collectRegionComponent(settings, center, regionId, blockedEdges);
			if (paintedCenters.isEmpty())
			{
				paintedCenters = Set.of(center);
			}
			Set<Center> sameRegionCenters = centersForRegion(settings, graph, regionId);
			double resolvedBarrierRadius = barrierRadius;
			int componentCount = blockedEdges.isEmpty() ? 1 : countRegionComponents(settings, graph, regionId, blockedEdges);
			boolean isPartialRegion = !blockedEdges.isEmpty() && componentCount > 1 && paintedCenters.size() < sameRegionCenters.size();
			int targetRegionId = regionId;
			if (isPartialRegion)
			{
				targetRegionId = createNewRegionId(settings, graph);
				for (Center paintedCenter : paintedCenters)
				{
					CenterEdit centerEdit = settings.edits.centerEdits.get(paintedCenter.index);
					if (centerEdit == null)
					{
						centerEdit = new CenterEdit(
								paintedCenter.index,
								paintedCenter.isWater,
								paintedCenter.isLake,
								paintedCenter.region != null ? paintedCenter.region.id : null,
								null,
								null);
					}
					settings.edits.centerEdits.put(centerEdit.index, new CenterEdit(centerEdit.index, centerEdit.isWater, centerEdit.isLake, targetRegionId, centerEdit.icon, centerEdit.trees));
				}
			}
			settings.drawRegionColors = true;
			settings.edits.regionEdits.put(targetRegionId, new RegionEdit(targetRegionId, parseHexColor((String) command.get("color"))));
			Set<Integer> changed = new HashSet<>();
			if (isPartialRegion)
			{
				addCentersAndNeighbors(changed, paintedCenters);
			}
			else
			{
				for (Center graphCenter : graph.centers)
				{
					Integer centerRegionId = getCenterRegionId(settings, graphCenter);
					if (centerRegionId != null && targetRegionId == centerRegionId)
					{
						changed.add(graphCenter.index);
					}
				}
			}
			if (isRegionPaintLoggingEnabled())
			{
				regionPaintLog("component", "durationMs", elapsedMs(paintStartedAt), "sourceRegionId", regionId, "targetRegionId", targetRegionId, "partialRegion", isPartialRegion,
						"split", componentCount > 1, "componentCount", componentCount, "barrierRadius", barrierRadius, "resolvedBarrierRadius", resolvedBarrierRadius, "blockedEdges", blockedEdges.size(),
						"sameRegionCenters", sameRegionCenters.size(), "paintedCenters", paintedCenters.size(), "changedCount", changed.size());
			}
			return changed;
		}
		if ("region.boundary.draw".equals(type) || "region.boundary.erase".equals(type))
		{
			long borderStartedAt = System.nanoTime();
			settings.drawRegionBoundaries = true;
			if (settings.edits.regionBoundaryLines == null)
			{
				settings.edits.regionBoundaryLines = new CopyOnWriteArrayList<>();
			}
			List<Point> line = readLineGraphPoints(settings, command, sessionCoordinates, sessionBorderPadding);
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double radius = ((Number) command.get("radius")).doubleValue() * resolution;
			Set<Integer> changed = new HashSet<>();
			if ("region.boundary.draw".equals(type))
			{
				SnappedBoundary snapped = snapBoundaryToRegionEdges(settings, graph, line, radius);
				if (snapped == null || snapped.edges().isEmpty() || snapped.points().size() < 2)
				{
					throw new IllegalArgumentException("Boundary could not be snapped to a region edge path");
				}
				List<Point> snappedRi = snapped.points().stream().map(point -> point.mult(1.0 / resolution)).toList();
				double selectionRadius = Math.max(radius * 1.75, 42.0);
				Set<Center> centersToRedraw = centersNearBoundaryLine(settings, graph, snapped.points(), selectionRadius);
				BoundarySplit split = splitRegionAlongBoundary(settings, graph, snapped);
				centersToRedraw.addAll(split.centers());
				if (isBordersLoggingEnabled())
				{
					borderLog("boundary:snapped", "inputPoints", line.size(), "snappedPoints", snapped.points().size(), "snappedEdges", snapped.edges().size(), "edgeIds", snapped.edges().stream().map(edge -> edge.index).toList(),
							"sourceRegionId", snapped.sourceRegionId(), "createdRegionId", split.createdRegionId(), "selectionRadius", selectionRadius, "splitCenters", split.centers().size(), "redrawCenters", centersToRedraw.size());
				}
				settings.edits.regionBoundaryLines.add(new RegionBoundary(snappedRi, snapped.edges().stream().map(edge -> edge.index).toList(), snapped.sourceRegionId(), split.createdRegionId()));
				addCentersAndNeighbors(changed, centersToRedraw);
				if (isBordersLoggingEnabled())
				{
					borderLog("boundary:draw-success", "durationMs", elapsedMs(borderStartedAt), "changedCount", changed.size(), "lineCount", settings.edits.regionBoundaryLines.size());
				}
				return changed;
			}
			int removedLines = 0;
			List<RegionBoundary> removed = new ArrayList<>();
			for (RegionBoundary boundaryLine : settings.edits.regionBoundaryLines)
			{
				if (boundaryLine.nodes == null || boundaryLine.nodes.size() < 2)
				{
					continue;
				}
				List<Point> boundaryGraphLine = new ArrayList<>();
				for (RoadPathNode node : boundaryLine.nodes)
				{
					boundaryGraphLine.add(node.getLoc().mult(settings.resolution == 0.0 ? 1.0 : settings.resolution));
				}
				Set<Edge> boundaryEdges = resolveBoundaryEdges(boundaryLine, graph, resolution);
				boolean touched = boundaryEdges.stream().anyMatch(edge -> edge.v0 != null && edge.v1 != null && lineTouchesSegment(line, edge.v0.loc, edge.v1.loc, radius));
				if (!touched)
				{
					touched = linesAreClose(boundaryGraphLine, line, radius);
				}
				if (touched)
				{
					removed.add(boundaryLine);
					mergeBoundaryRegions(settings, graph, boundaryLine, changed);
					addCentersAndNeighbors(changed, centersNearBoundaryLine(settings, graph, boundaryGraphLine, Math.max(radius * 1.75, 42.0)));
					if (isBordersLoggingEnabled())
					{
						borderLog("boundary:erase-hit", "edgeIds", boundaryLine.edgeIds, "sourceRegionId", boundaryLine.sourceRegionId, "createdRegionId", boundaryLine.createdRegionId,
								"resolvedEdges", boundaryEdges.size());
					}
				}
			}
			for (RegionBoundary boundaryLine : removed)
			{
				if (settings.edits.regionBoundaryLines.remove(boundaryLine))
				{
					removedLines++;
				}
			}
			if (isBordersLoggingEnabled())
			{
				borderLog("boundary:erase-success", "durationMs", elapsedMs(borderStartedAt), "removedLines", removedLines, "changedCount", changed.size(), "lineCount", settings.edits.regionBoundaryLines.size());
			}
			if (removedLines == 0)
			{
				Set<String> mergedPairs = new HashSet<>();
				for (Edge edge : findNativeRegionEdgesNearLine(settings, graph, line, radius))
				{
					if (edge.d0 == null || edge.d1 == null || !isEditableRegionCenter(settings, edge.d0) || !isEditableRegionCenter(settings, edge.d1))
					{
						continue;
					}
					Integer first = getCenterRegionId(settings, edge.d0);
					Integer second = getCenterRegionId(settings, edge.d1);
					if (first == null || second == null || first.equals(second))
					{
						continue;
					}
					int retained = Math.min(first, second);
					int removedRegion = Math.max(first, second);
					if (mergedPairs.add(retained + ":" + removedRegion))
					{
						mergeRegionIds(settings, graph, retained, removedRegion, changed);
					}
				}
				if (isBordersLoggingEnabled())
				{
					borderLog("boundary:native-erase", "mergedPairs", mergedPairs, "changedCount", changed.size());
				}
			}
			return changed;
		}
		throw new IllegalArgumentException("Unknown map tool command: " + type);
	}

	public static String regionColorJson(MapSettings settings, WorldGraph graph, JSONObject command, boolean sessionCoordinates, Integer sessionBorderPadding)
	{
		ensureEdits(settings);
		if (!settings.edits.isInitialized())
		{
			settings.edits.initializeCenterEdits(graph.centers);
		}
		if (settings.edits.regionEdits.isEmpty())
		{
			settings.edits.initializeRegionEdits(graph.regions.values());
		}
		Point point = readGraphPointScaled(settings, command, sessionCoordinates, sessionBorderPadding);
		Center center = graph.findClosestCenter(point, true);
		if (center == null)
		{
			return "{\"ok\":false,\"error\":\"notFound\"}";
		}
		Integer regionId = getCenterRegionId(settings, center);
		if (regionId == null)
		{
			return "{\"ok\":false,\"error\":\"notFound\"}";
		}
		nortantis.platform.Color color = getRegionColor(settings, graph, regionId);
		if (color == null)
		{
			return "{\"ok\":false,\"error\":\"notFound\"}";
		}
		return "{\"ok\":true,\"regionId\":" + regionId + ",\"color\":\"" + colorToHex(color) + "\"}";
	}


	public static Integer getCenterRegionId(MapSettings settings, Center center)
	{
		CenterEdit edit = settings.edits.centerEdits.get(center.index);
		if (edit != null && edit.regionId != null)
		{
			return edit.regionId;
		}
		return center.region == null ? null : center.region.id;
	}

	public static nortantis.platform.Color getRegionColor(MapSettings settings, WorldGraph graph, int regionId)
	{
		RegionEdit edit = settings.edits.regionEdits.get(regionId);
		if (edit != null)
		{
			return edit.color;
		}
		Region region = graph.regions.get(regionId);
		return region == null ? null : region.backgroundColor;
	}

	public static int createNewRegionId(MapSettings settings, WorldGraph graph)
	{
		int largest = -1;
		for (Integer id : graph.regions.keySet())
		{
			largest = Math.max(largest, id);
		}
		for (RegionEdit edit : settings.edits.regionEdits.values())
		{
			largest = Math.max(largest, edit.regionId);
		}
		return largest + 1;
	}

	public static List<Point> readLineGraphPoints(MapSettings settings, JSONObject command, boolean sessionCoordinates, Integer sessionBorderPadding)
	{
		JSONArray values = (JSONArray) command.get("points");
		if (values == null || values.size() < 2)
		{
			throw new IllegalArgumentException("Boundary line requires at least two points");
		}
		List<Point> result = new ArrayList<>();
		for (Object value : values)
		{
			if (value instanceof JSONObject)
			{
				result.add(readGraphPointScaled(settings, (JSONObject) value, sessionCoordinates, sessionBorderPadding));
			}
		}
		if (result.size() < 2)
		{
			throw new IllegalArgumentException("Boundary line requires at least two valid points");
		}
		return result;
	}

	public static void addCentersAndNeighbors(Set<Integer> changed, Set<Center> centers)
	{
		for (Center center : centers)
		{
			changed.add(center.index);
			for (Center neighbor : center.neighbors)
			{
				changed.add(neighbor.index);
			}
		}
	}

	public static boolean linesAreClose(List<Point> first, List<Point> second, double radius)
	{
		for (int i = 0; i < first.size() - 1; i++)
		{
			Point a = first.get(i);
			Point b = first.get(i + 1);
			for (int j = 0; j < second.size() - 1; j++)
			{
				if (segmentsClose(a, b, second.get(j), second.get(j + 1), radius))
				{
					return true;
				}
			}
		}
		return false;
	}

	public static SnappedBoundary snapBoundaryToRegionEdges(MapSettings settings, WorldGraph graph, List<Point> line, double radius)
	{
		Center sourceCenter = graph.centers.stream()
				.filter(center -> isEditableRegionCenter(settings, center))
				.min(Comparator.comparingDouble(center -> center.loc.distanceTo(line.get(0))))
				.orElse(null);
		Integer sourceRegionId = sourceCenter == null ? null : getCenterRegionId(settings, sourceCenter);
		if (sourceRegionId == null)
		{
			return null;
		}

		Set<Edge> allowedEdges = new HashSet<>();
		Set<Corner> allowedCorners = new HashSet<>();
		for (Edge edge : graph.edges)
		{
			if (edge.v0 == null || edge.v1 == null || edge.d0 == null || edge.d1 == null)
			{
				continue;
			}
			if (!sourceRegionId.equals(getCenterRegionId(settings, edge.d0)) || !sourceRegionId.equals(getCenterRegionId(settings, edge.d1)))
			{
				continue;
			}
			if (!isEditableRegionCenter(settings, edge.d0) || !isEditableRegionCenter(settings, edge.d1))
			{
				continue;
			}
			allowedEdges.add(edge);
			allowedCorners.add(edge.v0);
			allowedCorners.add(edge.v1);
		}
		if (allowedEdges.isEmpty())
		{
			return null;
		}

		double neighborDistance = averageNeighborDistance(graph);
		boolean closed = line.size() >= 4 && line.get(0).distanceTo(line.get(line.size() - 1)) <= Math.max(radius * 1.5, neighborDistance * 1.35);
		List<Corner> waypoints = boundaryWaypoints(line, allowedCorners, sourceRegionId, settings, neighborDistance, closed);
		if (waypoints.size() < 2)
		{
			return null;
		}
		List<Edge> orderedEdges = new ArrayList<>();
		for (int index = 0; index < waypoints.size() - 1; index++)
		{
			Corner start = waypoints.get(index);
			Corner end = waypoints.get(index + 1);
			List<Point> target = List.of(start.loc, end.loc);
			List<Edge> segment = shortestEdgePath(start, end, allowedEdges, target, Math.max(8.0, radius));
			if (segment.isEmpty())
			{
				return null;
			}
			for (Edge edge : segment)
			{
				if (!orderedEdges.isEmpty() && orderedEdges.get(orderedEdges.size() - 1).equals(edge))
				{
					continue;
				}
				orderedEdges.add(edge);
			}
		}
		if (orderedEdges.isEmpty())
		{
			return null;
		}
		List<Point> orderedPoints = new ArrayList<>();
		Corner current = waypoints.get(0);
		orderedPoints.add(current.loc);
		for (Edge edge : orderedEdges)
		{
			Corner next = edge.getOtherCorner(current);
			if (next == null)
			{
				return null;
			}
			current = next;
			orderedPoints.add(current.loc);
		}
		if (isBordersLoggingEnabled())
		{
			borderLog("boundary:waypoints", "closed", closed, "inputPoints", line.size(), "waypoints", waypoints.stream().map(corner -> corner.index).toList(),
					"edgeIds", orderedEdges.stream().map(edge -> edge.index).toList());
		}
		return new SnappedBoundary(orderedEdges, orderedPoints, sourceRegionId);
	}

	public static List<Corner> boundaryWaypoints(List<Point> line, Set<Corner> corners, Integer sourceRegionId, MapSettings settings, double spacing, boolean closed)
	{
		List<Corner> result = new ArrayList<>();
		Corner start = closed
				? nearestCorner(corners, line.get(0), null)
				: nearestRegionBoundaryAnchor(corners, line.get(0), sourceRegionId, settings, null);
		if (start == null)
		{
			return result;
		}
		result.add(start);
		double accumulated = 0.0;
		Point previous = line.get(0);
		double sampleSpacing = Math.max(8.0, spacing * 0.65);
		for (int index = 1; index < line.size() - 1; index++)
		{
			Point point = line.get(index);
			accumulated += previous.distanceTo(point);
			previous = point;
			if (accumulated < sampleSpacing)
			{
				continue;
			}
			Corner waypoint = nearestCorner(corners, point, result.get(result.size() - 1));
			if (waypoint != null)
			{
				result.add(waypoint);
				accumulated = 0.0;
			}
		}
		Corner end = closed
				? start
				: nearestRegionBoundaryAnchor(corners, line.get(line.size() - 1), sourceRegionId, settings, result.get(result.size() - 1));
		if (end != null && (closed || !end.equals(result.get(result.size() - 1))))
		{
			result.add(end);
		}
		return result;
	}

	public static Corner nearestCorner(Set<Corner> corners, Point point, Corner excluded)
	{
		return corners.stream().filter(corner -> excluded == null || !corner.equals(excluded)).min(Comparator.comparingDouble(corner -> corner.loc.distanceTo(point))).orElse(null);
	}

	public static Corner nearestRegionBoundaryAnchor(Set<Corner> corners, Point point, Integer sourceRegionId, MapSettings settings, Corner excluded)
	{
		Corner anchored = corners.stream()
				.filter(corner -> (excluded == null || !corner.equals(excluded)) && isRegionBoundaryAnchor(corner, sourceRegionId, settings))
				.min(Comparator.comparingDouble(corner -> corner.loc.distanceTo(point)))
				.orElse(null);
		return anchored != null ? anchored : nearestCorner(corners, point, excluded);
	}

	public static List<Edge> shortestEdgePath(Corner start, Corner end, Set<Edge> allowedEdges, List<Point> targetLine, double attractionScale)
	{
		if (start.equals(end))
		{
			return List.of();
		}
		Map<Corner, Double> distances = new HashMap<>();
		Map<Corner, Edge> previousEdges = new HashMap<>();
		PriorityQueue<BoundaryQueueNode> queue = new PriorityQueue<>(Comparator.comparingDouble(BoundaryQueueNode::distance));
		distances.put(start, 0.0);
		queue.add(new BoundaryQueueNode(start, 0.0));
		while (!queue.isEmpty())
		{
			BoundaryQueueNode node = queue.poll();
			if (node.distance() > distances.getOrDefault(node.corner(), Double.MAX_VALUE))
			{
				continue;
			}
			if (node.corner().equals(end))
			{
				break;
			}
			for (Edge edge : node.corner().protrudes)
			{
				if (!allowedEdges.contains(edge))
				{
					continue;
				}
				Corner next = edge.getOtherCorner(node.corner());
				if (next == null)
				{
					continue;
				}
				double lineDistance = distanceToLine(edge.midpoint, targetLine) / attractionScale;
				double weight = edge.v0.loc.distanceTo(edge.v1.loc) * (1.0 + lineDistance * lineDistance * 10.0);
				double nextDistance = node.distance() + weight;
				if (nextDistance < distances.getOrDefault(next, Double.MAX_VALUE))
				{
					distances.put(next, nextDistance);
					previousEdges.put(next, edge);
					queue.add(new BoundaryQueueNode(next, nextDistance));
				}
			}
		}
		if (!previousEdges.containsKey(end))
		{
			return List.of();
		}
		List<Edge> reversed = new ArrayList<>();
		Corner current = end;
		while (!current.equals(start))
		{
			Edge edge = previousEdges.get(current);
			if (edge == null)
			{
				return List.of();
			}
			reversed.add(edge);
			current = edge.getOtherCorner(current);
		}
		List<Edge> result = new ArrayList<>(reversed.size());
		for (int index = reversed.size() - 1; index >= 0; index--)
		{
			result.add(reversed.get(index));
		}
		return result;
	}

	public static SnappedPath snapLineToGraphEdges(WorldGraph graph, List<Point> line, double radius)
	{
		Set<Edge> allowedEdges = new HashSet<>();
		Set<Corner> corners = new HashSet<>();
		for (Edge edge : graph.edges)
		{
			if (edge.v0 == null || edge.v1 == null)
			{
				continue;
			}
			allowedEdges.add(edge);
			corners.add(edge.v0);
			corners.add(edge.v1);
		}
		if (allowedEdges.isEmpty())
		{
			return null;
		}
		List<Corner> waypoints = new ArrayList<>();
		Corner start = nearestCorner(corners, line.get(0), null);
		if (start == null)
		{
			return null;
		}
		waypoints.add(start);
		double spacing = Math.max(8.0, averageNeighborDistance(graph) * 0.65);
		double accumulated = 0.0;
		Point previous = line.get(0);
		for (int index = 1; index < line.size() - 1; index++)
		{
			Point point = line.get(index);
			accumulated += previous.distanceTo(point);
			previous = point;
			if (accumulated < spacing)
			{
				continue;
			}
			Corner waypoint = nearestCorner(corners, point, waypoints.get(waypoints.size() - 1));
			if (waypoint != null)
			{
				waypoints.add(waypoint);
				accumulated = 0.0;
			}
		}
		Corner end = nearestCorner(corners, line.get(line.size() - 1), waypoints.get(waypoints.size() - 1));
		if (end != null)
		{
			waypoints.add(end);
		}
		List<Edge> edges = new ArrayList<>();
		for (int index = 0; index < waypoints.size() - 1; index++)
		{
			List<Edge> segment = shortestEdgePath(waypoints.get(index), waypoints.get(index + 1), allowedEdges,
					List.of(waypoints.get(index).loc, waypoints.get(index + 1).loc), Math.max(8.0, radius));
			if (segment.isEmpty())
			{
				return null;
			}
			for (Edge edge : segment)
			{
				if (edges.isEmpty() || !edges.get(edges.size() - 1).equals(edge))
				{
					edges.add(edge);
				}
			}
		}
		if (edges.isEmpty())
		{
			return null;
		}
		List<Point> points = new ArrayList<>();
		Corner current = waypoints.get(0);
		points.add(current.loc);
		for (Edge edge : edges)
		{
			current = edge.getOtherCorner(current);
			if (current == null)
			{
				return null;
			}
			points.add(current.loc);
		}
		return new SnappedPath(edges, points);
	}

	public static boolean isRegionBoundaryAnchor(Corner corner, Integer sourceRegionId, MapSettings settings)
	{
		for (Edge edge : corner.protrudes)
		{
			Integer leftRegion = edge.d0 == null ? null : getCenterRegionId(settings, edge.d0);
			Integer rightRegion = edge.d1 == null ? null : getCenterRegionId(settings, edge.d1);
			boolean leftSource = sourceRegionId.equals(leftRegion) && isEditableRegionCenter(settings, edge.d0);
			boolean rightSource = sourceRegionId.equals(rightRegion) && isEditableRegionCenter(settings, edge.d1);
			if (leftSource != rightSource)
			{
				return true;
			}
		}
		return corner.isBorder;
	}

	public static BoundarySplit splitRegionAlongBoundary(MapSettings settings, WorldGraph graph, SnappedBoundary boundary)
	{
		Set<Edge> blockedEdges = new HashSet<>(boundary.edges());
		for (Edge edge : boundary.edges())
		{
			if (edge.d0 == null || edge.d1 == null)
			{
				continue;
			}
			if (!boundary.sourceRegionId().equals(getCenterRegionId(settings, edge.d0)) || !boundary.sourceRegionId().equals(getCenterRegionId(settings, edge.d1)))
			{
				continue;
			}
			Set<Center> left = collectRegionComponent(settings, edge.d0, boundary.sourceRegionId(), blockedEdges);
			Set<Center> right = collectRegionComponent(settings, edge.d1, boundary.sourceRegionId(), blockedEdges);
			if (left.isEmpty() || right.isEmpty() || left.equals(right))
			{
				continue;
			}
			Set<Center> splitCenters = left.size() <= right.size() ? left : right;
			int newRegionId = createNewRegionId(settings, graph);
			nortantis.platform.Color sourceColor = getRegionColor(settings, graph, boundary.sourceRegionId());
			settings.edits.regionEdits.put(newRegionId, new RegionEdit(newRegionId, sourceColor == null ? settings.regionBaseColor : sourceColor));
			for (Center center : splitCenters)
			{
				CenterEdit edit = settings.edits.centerEdits.get(center.index);
				if (edit == null)
				{
					edit = new CenterEdit(center.index, center.isWater, center.isLake, boundary.sourceRegionId(), null, null);
				}
				settings.edits.centerEdits.put(center.index, edit.copyWithRegionId(newRegionId));
			}
			if (isBordersLoggingEnabled())
			{
				borderLog("boundary:region-split", "sourceRegionId", boundary.sourceRegionId(), "newRegionId", newRegionId, "leftSize", left.size(), "rightSize", right.size(), "movedCenters", splitCenters.size());
			}
			return new BoundarySplit(splitCenters, newRegionId);
		}
		throw new IllegalArgumentException("Boundary must connect existing region or coast boundaries");
	}

	public static void mergeBoundaryRegions(MapSettings settings, WorldGraph graph, RegionBoundary boundary, Set<Integer> changed)
	{
		Integer retainedRegion = boundary.sourceRegionId;
		Integer removedRegion = boundary.createdRegionId;
		if (retainedRegion == null || removedRegion == null)
		{
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			for (Edge edge : resolveBoundaryEdges(boundary, graph, resolution))
			{
				Integer left = edge.d0 == null ? null : getCenterRegionId(settings, edge.d0);
				Integer right = edge.d1 == null ? null : getCenterRegionId(settings, edge.d1);
				if (left != null && right != null && !left.equals(right))
				{
					retainedRegion = Math.min(left, right);
					removedRegion = Math.max(left, right);
					break;
				}
			}
		}
		if (retainedRegion == null || removedRegion == null || retainedRegion.equals(removedRegion))
		{
			return;
		}
		if (!regionsConnectedWithoutBoundary(settings, graph, retainedRegion, removedRegion, boundary))
		{
			if (isBordersLoggingEnabled())
			{
				borderLog("boundary:merge-skipped", "retainedRegionId", retainedRegion, "removedRegionId", removedRegion, "reason", "remaining-barrier");
			}
			return;
		}
		Set<Center> merged = centersForRegion(settings, graph, removedRegion);
		for (Center center : merged)
		{
			CenterEdit edit = settings.edits.centerEdits.get(center.index);
			if (edit == null)
			{
				edit = new CenterEdit(center.index, center.isWater, center.isLake, removedRegion, null, null);
			}
			settings.edits.centerEdits.put(center.index, edit.copyWithRegionId(retainedRegion));
		}
		settings.edits.regionEdits.remove(removedRegion);
		addCentersAndNeighbors(changed, merged);
		if (isBordersLoggingEnabled())
		{
			borderLog("boundary:region-merged", "removedRegionId", removedRegion, "retainedRegionId", retainedRegion, "mergedCenters", merged.size());
		}
	}

	public static void mergeRegionIds(MapSettings settings, WorldGraph graph, int retainedRegion, int removedRegion, Set<Integer> changed)
	{
		Set<Center> merged = centersForRegion(settings, graph, removedRegion);
		for (Center center : merged)
		{
			CenterEdit edit = settings.edits.centerEdits.get(center.index);
			if (edit == null)
			{
				edit = new CenterEdit(center.index, center.isWater, center.isLake, removedRegion, null, null);
			}
			settings.edits.centerEdits.put(center.index, edit.copyWithRegionId(retainedRegion));
		}
		settings.edits.regionEdits.remove(removedRegion);
		addCentersAndNeighbors(changed, merged);
		if (isBordersLoggingEnabled())
		{
			borderLog("boundary:native-region-merged", "removedRegionId", removedRegion, "retainedRegionId", retainedRegion, "mergedCenters", merged.size());
		}
	}

	public static boolean regionsConnectedWithoutBoundary(MapSettings settings, WorldGraph graph, Integer firstRegion, Integer secondRegion, RegionBoundary excluded)
	{
		double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
		Set<Edge> blocked = new HashSet<>();
		for (RegionBoundary other : settings.edits.regionBoundaryLines)
		{
			if (other != excluded)
			{
				blocked.addAll(resolveBoundaryEdges(other, graph, resolution));
			}
		}
		Center start = graph.centers.stream().filter(center -> firstRegion.equals(getCenterRegionId(settings, center))).findFirst().orElse(null);
		if (start == null)
		{
			return false;
		}
		Set<Center> visited = new HashSet<>();
		ArrayDeque<Center> queue = new ArrayDeque<>();
		visited.add(start);
		queue.add(start);
		while (!queue.isEmpty())
		{
			Center current = queue.removeFirst();
			if (secondRegion.equals(getCenterRegionId(settings, current)))
			{
				return true;
			}
			for (Edge edge : current.borders)
			{
				if (blocked.contains(edge))
				{
					continue;
				}
				Center next = edge.d0 == current ? edge.d1 : edge.d0;
				if (next == null || visited.contains(next))
				{
					continue;
				}
				Integer nextRegion = getCenterRegionId(settings, next);
				if (firstRegion.equals(nextRegion) || secondRegion.equals(nextRegion))
				{
					visited.add(next);
					queue.add(next);
				}
			}
		}
		return false;
	}

	public static Set<Edge> resolveBoundaryEdges(RegionBoundary boundary, WorldGraph graph, double resolution)
	{
		Set<Edge> result = new HashSet<>();
		if (boundary.edgeIds != null && !boundary.edgeIds.isEmpty())
		{
			Set<Integer> ids = new HashSet<>(boundary.edgeIds);
			for (Edge edge : graph.edges)
			{
				if (ids.contains(edge.index))
				{
					result.add(edge);
				}
			}
		}
		if (!result.isEmpty() || boundary.nodes == null || boundary.nodes.size() < 2)
		{
			return result;
		}
		List<Point> graphLine = boundary.nodes.stream().map(node -> node.getLoc().mult(resolution)).toList();
		return findEdgesMatchingLineSegments(graph, graphLine, Math.max(2.0, averageNeighborDistance(graph) * 0.12));
	}

	public static boolean lineTouchesSegment(List<Point> line, Point start, Point end, double radius)
	{
		for (int index = 0; index < line.size() - 1; index++)
		{
			if (segmentsClose(start, end, line.get(index), line.get(index + 1), radius))
			{
				return true;
			}
		}
		return false;
	}

	public static List<Road> splitRoadOutsideStroke(Road road, List<Point> stroke, double radius, double resolution)
	{
		if (road.nodes == null || road.nodes.size() < 2)
		{
			return List.of();
		}
		List<Road> result = new ArrayList<>();
		List<RoadPathNode> current = new ArrayList<>();
		current.add(road.nodes.get(0));
		boolean touched = false;
		for (int index = 0; index < road.nodes.size() - 1; index++)
		{
			RoadPathNode next = road.nodes.get(index + 1);
			boolean erase = lineTouchesSegment(stroke, road.nodes.get(index).getLoc().mult(resolution), next.getLoc().mult(resolution), radius);
			if (erase)
			{
				touched = true;
				if (current.size() >= 2)
				{
					result.add(new Road(current));
				}
				current = new ArrayList<>();
				current.add(next);
			}
			else
			{
				current.add(next);
			}
		}
		if (current.size() >= 2)
		{
			result.add(new Road(current));
		}
		return touched ? result : List.of(road);
	}

	public static List<River> splitRiverOutsideStroke(River river, List<Point> stroke, double radius, double resolution)
	{
		if (river.nodes == null || river.nodes.size() < 2)
		{
			return List.of();
		}
		List<River> result = new ArrayList<>();
		List<RiverPathNode> current = new ArrayList<>();
		current.add(river.nodes.get(0));
		boolean touched = false;
		for (int index = 0; index < river.nodes.size() - 1; index++)
		{
			RiverPathNode next = river.nodes.get(index + 1);
			boolean erase = lineTouchesSegment(stroke, river.nodes.get(index).getLoc().mult(resolution), next.getLoc().mult(resolution), radius);
			if (erase)
			{
				touched = true;
				appendRiverPart(result, current);
				current = new ArrayList<>();
				current.add(next);
			}
			else
			{
				current.add(next);
			}
		}
		appendRiverPart(result, current);
		return touched ? result : List.of(river);
	}

	public static void appendRiverPart(List<River> result, List<RiverPathNode> nodes)
	{
		if (nodes.size() < 2)
		{
			return;
		}
		List<RiverPathNode> copy = new ArrayList<>(nodes);
		RiverPathNode last = copy.get(copy.size() - 1);
		copy.set(copy.size() - 1, new RiverPathNode(last.getLoc(), 0, 0L, RiverPathNode.EDGE_INDEX_NONE, last.getCornerIndexAnchor()));
		result.add(new River(copy));
	}

	public static Set<Edge> findEdgesMatchingLineSegments(WorldGraph graph, List<Point> line, double tolerance)
	{
		Set<Edge> result = new HashSet<>();
		for (int index = 0; index < line.size() - 1; index++)
		{
			Point start = line.get(index);
			Point end = line.get(index + 1);
			for (Edge edge : graph.edges)
			{
				if (edge.v0 == null || edge.v1 == null)
				{
					continue;
				}
				boolean forward = edge.v0.loc.distanceTo(start) <= tolerance && edge.v1.loc.distanceTo(end) <= tolerance;
				boolean reverse = edge.v1.loc.distanceTo(start) <= tolerance && edge.v0.loc.distanceTo(end) <= tolerance;
				if (forward || reverse)
				{
					result.add(edge);
					break;
				}
			}
		}
		return result;
	}

	public static Set<Edge> findNativeRegionEdgesNearLine(MapSettings settings, WorldGraph graph, List<Point> line, double radius)
	{
		Set<Edge> result = new HashSet<>();
		double hitRadius = Math.max(radius, averageNeighborDistance(graph) * 0.55);
		for (Edge edge : graph.edges)
		{
			if (edge.d0 == null || edge.d1 == null || edge.v0 == null || edge.v1 == null)
			{
				continue;
			}
			Integer first = getCenterRegionId(settings, edge.d0);
			Integer second = getCenterRegionId(settings, edge.d1);
			if (first == null || second == null || first.equals(second))
			{
				continue;
			}
			if (lineTouchesSegment(line, edge.v0.loc, edge.v1.loc, hitRadius) || lineTouchesSegment(line, edge.d0.loc, edge.d1.loc, hitRadius))
			{
				result.add(edge);
			}
		}
		return result;
	}

	public static Set<Center> centersNearBoundaryLine(MapSettings settings, WorldGraph graph, List<Point> line, double radius)
	{
		Set<Center> result = new HashSet<>();
		for (Center center : graph.centers)
		{
			if (!isEditableRegionCenter(settings, center))
			{
				continue;
			}
			if (distanceToLine(center.loc, line) <= radius)
			{
				result.add(center);
			}
		}
		double sampleStep = Math.max(6.0, radius * 0.35);
		for (int index = 0; index < line.size() - 1; index++)
		{
			Point start = line.get(index);
			Point end = line.get(index + 1);
			double segmentLength = start.distanceTo(end);
			int samples = Math.max(1, (int) Math.ceil(segmentLength / sampleStep));
			for (int sample = 0; sample <= samples; sample++)
			{
				double t = samples == 0 ? 0.0 : (double) sample / samples;
				Point point = new Point(start.x + (end.x - start.x) * t, start.y + (end.y - start.y) * t);
				Center center = graph.findClosestCenter(point, true);
				if (center != null && isEditableRegionCenter(settings, center))
				{
					result.add(center);
				}
			}
		}
		if (result.size() < 3)
		{
			Set<Center> expanded = new HashSet<>(result);
			for (Center center : result)
			{
				for (Center neighbor : center.neighbors)
				{
					if (isEditableRegionCenter(settings, neighbor) && distanceToLine(neighbor.loc, line) <= radius * 2.0)
					{
						expanded.add(neighbor);
					}
				}
			}
			result = expanded;
		}
		return result;
	}

	public static boolean isEditableRegionCenter(MapSettings settings, Center center)
	{
		CenterEdit edit = settings.edits.centerEdits.get(center.index);
		boolean isWater = edit != null ? edit.isWater : center.isWater;
		return !isWater && getCenterRegionId(settings, center) != null;
	}

	public static List<Point> closePolygon(List<Point> points)
	{
		if (points.size() < 3)
		{
			throw new IllegalArgumentException("Lasso requires at least three points");
		}
		List<Point> closed = new ArrayList<>(points);
		if (closed.get(0).distanceTo(closed.get(closed.size() - 1)) > 0.001)
		{
			closed.add(closed.get(0));
		}
		return closed;
	}

	public static Set<Center> selectLandComponentsFullyInsideLasso(MapSettings settings, WorldGraph graph, List<Point> closedLasso)
	{
		double minX = closedLasso.stream().mapToDouble(point -> point.x).min().orElse(0.0);
		double maxX = closedLasso.stream().mapToDouble(point -> point.x).max().orElse(0.0);
		double minY = closedLasso.stream().mapToDouble(point -> point.y).min().orElse(0.0);
		double maxY = closedLasso.stream().mapToDouble(point -> point.y).max().orElse(0.0);
		Set<Center> visited = new HashSet<>();
		Set<Center> selected = new HashSet<>();
		for (Center center : graph.centers)
		{
			if (visited.contains(center) || isCurrentWater(settings, center) || center.loc.x < minX || center.loc.x > maxX || center.loc.y < minY || center.loc.y > maxY)
			{
				continue;
			}
			Set<Center> component = collectConnectedLand(settings, center);
			visited.addAll(component);
			if (isLandComponentFullyInsideLasso(settings, graph, component, closedLasso))
			{
				selected.addAll(component);
			}
		}
		return selected;
	}

	public static Set<Center> collectConnectedLand(MapSettings settings, Center start)
	{
		Set<Center> result = new HashSet<>();
		ArrayDeque<Center> queue = new ArrayDeque<>();
		queue.add(start);
		while (!queue.isEmpty())
		{
			Center current = queue.removeFirst();
			if (!result.add(current))
			{
				continue;
			}
			for (Center neighbor : current.neighbors)
			{
				if (!result.contains(neighbor) && !isCurrentWater(settings, neighbor))
				{
					queue.addLast(neighbor);
				}
			}
		}
		return result;
	}

	public static boolean isLandComponentFullyInsideLasso(MapSettings settings, WorldGraph graph, Set<Center> component, List<Point> closedLasso)
	{
		double tolerance = Math.max(2.0, Math.min(8.0, averageNeighborDistance(graph) * 0.18));
		for (Center center : component)
		{
			if (!isPointInsideOrNearPolygon(center.loc, closedLasso, tolerance))
			{
				return false;
			}
		}
		Set<Integer> checkedCoastEdges = new HashSet<>();
		int coastEdgeCount = 0;
		for (Center center : component)
		{
			for (Edge edge : center.borders)
			{
				if (edge == null || !checkedCoastEdges.add(edge.index))
				{
					continue;
				}
				Center other = edge.d0 == center ? edge.d1 : edge.d0;
				if (other != null && !isCurrentWater(settings, other))
				{
					continue;
				}
				coastEdgeCount++;
				List<Point> coastline = graph.noisyEdges.getNoisyEdge(edge.index);
				if ((coastline == null || coastline.size() < 2) && edge.v0 != null && edge.v1 != null)
				{
					coastline = List.of(edge.v0.loc, edge.v1.loc);
				}
				if (coastline == null || coastline.isEmpty())
				{
					return false;
				}
				for (Point point : coastline)
				{
					if (!isPointInsideOrNearPolygon(point, closedLasso, tolerance))
					{
						return false;
					}
				}
			}
		}
		return coastEdgeCount > 0;
	}

	public static boolean isCurrentWater(MapSettings settings, Center center)
	{
		CenterEdit edit = settings.edits.centerEdits.get(center.index);
		return edit != null ? edit.isWater : center.isWater;
	}

	public static boolean isPointInsideOrNearPolygon(Point point, List<Point> closedPolygon, double tolerance)
	{
		return isPointInsidePolygon(point, closedPolygon) || distanceToLine(point, closedPolygon) <= tolerance;
	}

	public static boolean isPointInsidePolygon(Point point, List<Point> closedPolygon)
	{
		boolean inside = false;
		for (int index = 0; index < closedPolygon.size() - 1; index++)
		{
			Point start = closedPolygon.get(index);
			Point end = closedPolygon.get(index + 1);
			if (GeometryHelper.distanceFromPointToSegment(point, start, end) <= 0.75)
			{
				return true;
			}
			boolean crosses = (start.y > point.y) != (end.y > point.y)
					&& point.x < (end.x - start.x) * (point.y - start.y) / (end.y - start.y) + start.x;
			if (crosses)
			{
				inside = !inside;
			}
		}
		return inside;
	}

	public static double signedDistanceToNearestLineSegment(Point point, List<Point> line)
	{
		double bestDistance = Double.MAX_VALUE;
		double bestSignedDistance = 0.0;
		for (int index = 0; index < line.size() - 1; index++)
		{
			Point start = line.get(index);
			Point end = line.get(index + 1);
			double distance = GeometryHelper.distanceFromPointToSegment(point, start, end);
			if (distance < bestDistance)
			{
				bestDistance = distance;
				double dx = end.x - start.x;
				double dy = end.y - start.y;
				double length = Math.hypot(dx, dy);
				bestSignedDistance = length == 0.0 ? 0.0 : (dx * (point.y - start.y) - dy * (point.x - start.x)) / length;
			}
		}
		return bestSignedDistance;
	}

	public static double distanceToLine(Point point, List<Point> line)
	{
		double bestDistance = Double.MAX_VALUE;
		for (int index = 0; index < line.size() - 1; index++)
		{
			bestDistance = Math.min(bestDistance, GeometryHelper.distanceFromPointToSegment(point, line.get(index), line.get(index + 1)));
		}
		return bestDistance;
	}

	public static boolean segmentsClose(Point a, Point b, Point c, Point d, double radius)
	{
		return GeometryHelper.distanceFromPointToSegment(a, c, d) <= radius
				|| GeometryHelper.distanceFromPointToSegment(b, c, d) <= radius
				|| GeometryHelper.distanceFromPointToSegment(c, a, b) <= radius
				|| GeometryHelper.distanceFromPointToSegment(d, a, b) <= radius
				|| linesIntersect(a, b, c, d);
	}

	public static boolean linesIntersect(Point a, Point b, Point c, Point d)
	{
		int o1 = orientation(a, b, c);
		int o2 = orientation(a, b, d);
		int o3 = orientation(c, d, a);
		int o4 = orientation(c, d, b);
		if (o1 != o2 && o3 != o4)
		{
			return true;
		}
		return o1 == 0 && onSegment(a, c, b) || o2 == 0 && onSegment(a, d, b) || o3 == 0 && onSegment(c, a, d) || o4 == 0 && onSegment(c, b, d);
	}

	public static int orientation(Point a, Point b, Point c)
	{
		double value = (b.y - a.y) * (c.x - b.x) - (b.x - a.x) * (c.y - b.y);
		if (Math.abs(value) < 0.0000001)
		{
			return 0;
		}
		return value > 0 ? 1 : 2;
	}

	public static boolean onSegment(Point a, Point b, Point c)
	{
		return b.x <= Math.max(a.x, c.x) && b.x >= Math.min(a.x, c.x) && b.y <= Math.max(a.y, c.y) && b.y >= Math.min(a.y, c.y);
	}

	public static double customBoundaryBarrierRadius(MapSettings settings, WorldGraph graph)
	{
		double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
		double neighborDistance = averageNeighborDistance(graph);
		return Math.max(8.0, Math.min(Math.max(14.0 * resolution, neighborDistance * 0.55), 24.0));
	}

	public static double averageNeighborDistance(WorldGraph graph)
	{
		double total = 0.0;
		int count = 0;
		for (Center center : graph.centers)
		{
			for (Center neighbor : center.neighbors)
			{
				if (neighbor.index <= center.index)
				{
					continue;
				}
				total += center.loc.distanceTo(neighbor.loc);
				count++;
				if (count >= 600)
				{
					return total / count;
				}
			}
		}
		return count == 0 ? 42.0 : total / count;
	}

	public static Set<Edge> findCustomBoundaryEdges(MapSettings settings, WorldGraph graph, Integer regionId, double radius)
	{
		Set<Edge> result = new HashSet<>();
		if (regionId == null || settings.edits.regionBoundaryLines == null || settings.edits.regionBoundaryLines.isEmpty())
		{
			return result;
		}
		double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
		int lineIndex = 0;
		for (RegionBoundary boundaryLine : settings.edits.regionBoundaryLines)
		{
			lineIndex++;
			if (boundaryLine.nodes == null || boundaryLine.nodes.size() < 2)
			{
				continue;
			}
			List<Point> graphLine = new ArrayList<>();
			for (RoadPathNode node : boundaryLine.nodes)
			{
				graphLine.add(node.getLoc().mult(resolution));
			}
			Set<Edge> lineEdges = resolveBoundaryEdges(boundaryLine, graph, resolution);
			if (lineEdges.isEmpty())
			{
				lineEdges = findBarrierEdgesNearLine(settings, graph, graphLine, regionId, radius);
			}
			else
			{
				lineEdges.removeIf(edge -> edge.d0 == null || edge.d1 == null || !regionId.equals(getCenterRegionId(settings, edge.d0)) || !regionId.equals(getCenterRegionId(settings, edge.d1)));
			}
			result.addAll(lineEdges);
			if (isRegionPaintLoggingEnabled())
			{
				regionPaintLog("line-barrier", "lineIndex", lineIndex, "regionId", regionId, "linePoints", graphLine.size(), "radius", radius, "lineEdges", lineEdges.size(), "totalEdges", result.size());
			}
		}
		if (isRegionPaintLoggingEnabled())
		{
			regionPaintLog("blocked-edges", "regionId", regionId, "lineCount", settings.edits.regionBoundaryLines.size(), "radius", radius, "blockedEdges", result.size());
		}
		return result;
	}

	public static Set<Edge> findBarrierEdgesNearLine(MapSettings settings, WorldGraph graph, List<Point> line, Integer regionId, double radius)
	{
		Set<Edge> result = new HashSet<>();
		double edgeRadius = Math.max(3.0, radius * 0.6);
		for (Edge edge : graph.edges)
		{
			if (edge.d0 == null || edge.d1 == null || edge.v0 == null || edge.v1 == null)
			{
				continue;
			}
			if (!regionId.equals(getCenterRegionId(settings, edge.d0)) || !regionId.equals(getCenterRegionId(settings, edge.d1)))
			{
				continue;
			}
			for (int index = 0; index < line.size() - 1; index++)
			{
				Point start = line.get(index);
				Point end = line.get(index + 1);
				boolean centersStraddleLine = pointsStraddleLine(edge.d0.loc, edge.d1.loc, line, radius);
				if (linesIntersect(edge.v0.loc, edge.v1.loc, start, end)
						|| linesIntersect(edge.d0.loc, edge.d1.loc, start, end)
						|| centersStraddleLine && (segmentsClose(edge.v0.loc, edge.v1.loc, start, end, edgeRadius) || segmentsClose(edge.d0.loc, edge.d1.loc, start, end, radius)))
				{
					result.add(edge);
					break;
				}
			}
		}
		return result;
	}

	public static boolean pointsStraddleLine(Point left, Point right, List<Point> line, double tolerance)
	{
		double leftSigned = signedDistanceToNearestLineSegment(left, line);
		double rightSigned = signedDistanceToNearestLineSegment(right, line);
		if (leftSigned == 0.0 || rightSigned == 0.0)
		{
			return true;
		}
		if (leftSigned < 0.0 && rightSigned > 0.0 || leftSigned > 0.0 && rightSigned < 0.0)
		{
			return true;
		}
		return Math.abs(leftSigned) <= tolerance && distanceToLine(right, line) <= tolerance
				|| Math.abs(rightSigned) <= tolerance && distanceToLine(left, line) <= tolerance;
	}

	public static Set<Center> centersForRegion(MapSettings settings, WorldGraph graph, Integer regionId)
	{
		Set<Center> result = new HashSet<>();
		if (regionId == null)
		{
			return result;
		}
		for (Center center : graph.centers)
		{
			if (regionId.equals(getCenterRegionId(settings, center)))
			{
				result.add(center);
			}
		}
		return result;
	}

	public static int countRegionComponents(MapSettings settings, WorldGraph graph, Integer regionId, Set<Edge> blockedEdges)
	{
		Set<Center> remaining = centersForRegion(settings, graph, regionId);
		int components = 0;
		while (!remaining.isEmpty())
		{
			Center start = remaining.iterator().next();
			Set<Center> component = collectRegionComponent(settings, start, regionId, blockedEdges);
			remaining.removeAll(component);
			components++;
		}
		return components;
	}

	public static Set<Center> collectRegionComponent(MapSettings settings, Center start, Integer regionId, Set<Edge> blockedEdges)
	{
		Set<Center> result = new HashSet<>();
		ArrayList<Center> queue = new ArrayList<>();
		queue.add(start);
		while (!queue.isEmpty())
		{
			Center current = queue.remove(queue.size() - 1);
			if (!result.add(current))
			{
				continue;
			}
			for (Center neighbor : current.neighbors)
			{
				if (!regionId.equals(getCenterRegionId(settings, neighbor)) || result.contains(neighbor) || isBlockedBetween(current, neighbor, blockedEdges))
				{
					continue;
				}
				queue.add(neighbor);
			}
		}
		return result;
	}

	public static boolean isBlockedBetween(Center left, Center right, Set<Edge> blockedEdges)
	{
		for (Edge edge : blockedEdges)
		{
			if ((edge.d0 == left && edge.d1 == right) || (edge.d0 == right && edge.d1 == left))
			{
				return true;
			}
		}
		return false;
	}

	public static String colorToHex(nortantis.platform.Color color)
	{
		return String.format("#%02x%02x%02x", color.getRed(), color.getGreen(), color.getBlue());
	}

	public static CenterIcon readCenterIcon(MapSettings settings, JSONObject command)
	{
		String kind = ((String) command.get("iconKind")).trim();
		CenterIconType iconType = switch (kind)
		{
			case "mountains" -> CenterIconType.Mountain;
			case "hills" -> CenterIconType.Hill;
			case "sand" -> CenterIconType.Dune;
			case "cities" -> CenterIconType.City;
			default -> throw new IllegalArgumentException("Unsupported center icon kind: " + kind);
		};
		String artPack = command.get("artPack") instanceof String && !((String) command.get("artPack")).isBlank() ? (String) command.get("artPack") : settings.artPack;
		String groupId = command.get("groupId") instanceof String && !((String) command.get("groupId")).isBlank() ? (String) command.get("groupId") : "";
		String iconName = command.get("iconName") instanceof String && !((String) command.get("iconName")).isBlank() ? (String) command.get("iconName") : null;
		if (iconType == CenterIconType.City && iconName != null)
		{
			return new CenterIcon(iconType, artPack, groupId, iconName);
		}
		return new CenterIcon(iconType, artPack, groupId, iconName == null ? 0 : findIconIndex(IconDrawer.centerIconTypeToIconType(iconType), artPack, groupId, iconName, settings.customImagesPath));
	}

	public static int findIconIndex(IconType type, String artPack, String groupId, String iconName, String customImagesPath)
	{
		List<ImageAndMasks> icons = ImageCache.getInstance(artPack, customImagesPath).getIconsInGroup(type, groupId);
		for (int index = 0; index < icons.size(); index++)
		{
			if (iconName.equals(icons.get(index).fileNameWithoutParametersOrExtension))
			{
				return index;
			}
		}
		return 0;
	}

	public static Point readGraphPointScaled(MapSettings settings, JSONObject command, boolean sessionCoordinates, Integer sessionBorderPadding)
	{
		Point ri = readGraphPointRi(settings, command, sessionCoordinates, sessionBorderPadding);
		double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
		return ri.mult(resolution);
	}

	public static Point readGraphPointRi(MapSettings settings, JSONObject command, boolean sessionCoordinates, Integer sessionBorderPadding)
	{
		double x = ((Number) command.get("x")).doubleValue();
		double y = ((Number) command.get("y")).doubleValue();
		if (sessionCoordinates)
		{
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double paddingRi = (sessionBorderPadding == null ? borderPadding(settings) : sessionBorderPadding) / resolution;
			return new Point(x - paddingRi, y - paddingRi);
		}
		return new Point(x, y);
	}

	public static TextType readTextType(Object value)
	{
		if (!(value instanceof String) || ((String) value).isBlank())
		{
			return TextType.Other_mountains;
		}
		try
		{
			return TextType.valueOf(((String) value).trim());
		}
		catch (IllegalArgumentException ex)
		{
			throw new IllegalArgumentException("Invalid text type");
		}
	}

	public static nortantis.platform.Color parseHexColor(String color)
	{
		if (color == null || !color.matches("^#[0-9a-fA-F]{6}$"))
		{
			throw new IllegalArgumentException("Invalid color");
		}
		int red = Integer.parseInt(color.substring(1, 3), 16);
		int green = Integer.parseInt(color.substring(3, 5), 16);
		int blue = Integer.parseInt(color.substring(5, 7), 16);
		return nortantis.platform.Color.create(red, green, blue);
	}

	public static boolean applyCenterTerrainEdit(MapSettings settings, Center center, String mode, Integer regionIdToExpand)
	{
		CenterEdit previous = settings.edits.centerEdits.get(center.index);
		CenterEdit edit = previous;
		if (edit == null)
		{
			edit = new CenterEdit(center.index, center.isWater, center.isLake, center.region != null ? center.region.id : null, null, null);
		}
		CenterEdit next;
		if ("water".equals(mode))
		{
			next = new CenterEdit(edit.index, true, false, null, edit.icon, null);
		}
		else if ("land".equals(mode))
		{
			Integer regionId = edit.regionId != null ? edit.regionId : regionIdToExpand;
			next = new CenterEdit(edit.index, false, false, regionId, edit.icon, edit.trees);
		}
		else
		{
			throw new IllegalArgumentException("Unknown terrain brush mode: " + mode);
		}
		// Preserve missing-edit initialization; otherwise compare every persisted field, not just isWater.
		if (next.equals(previous))
		{
			return false;
		}
		settings.edits.centerEdits.put(edit.index, next);
		return true;
	}


	public static Set<Center> selectCentersForBrush(WorldGraph graph, Point point, double radius)
	{
		Set<Center> selected = new HashSet<>();
		if (!new RotatedRectangle(graph.bounds).overlapsCircle(point, radius))
		{
			return selected;
		}
		Center closest = graph.findClosestCenter(point);
		if (closest == null)
		{
			return selected;
		}
		selected.add(closest);
		if (radius <= 0.5)
		{
			return selected;
		}
		return graph.breadthFirstSearch(center -> isCenterOverlappingCircle(center, point, radius), closest);
	}

	public static boolean isCenterOverlappingCircle(Center center, Point point, double radius)
	{
		if (center.loc.distanceTo(point) <= radius)
		{
			return true;
		}
		for (Corner corner : center.corners)
		{
			if (corner.loc.distanceTo(point) <= radius)
			{
				return true;
			}
		}
		return false;
	}


	public static Integer findNearestRegionId(MapSettings settings, WorldGraph graph, Point point)
	{
		Center closest = graph.findClosestCenter(point, true);
		if (closest != null)
		{
			CenterEdit closestEdit = settings.edits.centerEdits.get(closest.index);
			if (closestEdit != null && closestEdit.regionId != null)
			{
				return closestEdit.regionId;
			}
			if (closest.region != null)
			{
				return closest.region.id;
			}
		}
		return settings.edits.centerEdits.values().stream()
				.filter(edit -> edit.regionId != null && edit.index >= 0 && edit.index < graph.centers.size())
				.min((left, right) -> Double.compare(
						graph.centers.get(left.index).loc.distanceTo(point),
						graph.centers.get(right.index).loc.distanceTo(point)))
				.map(edit -> edit.regionId)
				.orElse(null);
	}

	/**
	 * Resolves the region a land brush stroke should extend. Blank maps deliberately start with every center as water and no center-level
	 * region assignment, so the first user-painted land would otherwise remain regionless forever. Region tools (paint/boundary) operate on
	 * region ids, therefore the first non-empty land stroke must bootstrap a region. Later strokes keep the existing nearest-region behavior.
	 */
	public static Integer findOrCreateLandRegionId(MapSettings settings, WorldGraph graph, Point point, Set<Center> selected)
	{
		Integer existing = findNearestRegionId(settings, graph, point);
		if (existing != null || selected == null || selected.isEmpty())
		{
			return existing;
		}

		ensureEdits(settings);
		int regionId = createNewRegionId(settings, graph);
		nortantis.platform.Color color = settings.regionBaseColor != null ? settings.regionBaseColor : settings.landColor;
		settings.edits.regionEdits.put(regionId, new RegionEdit(regionId, color));
		if (isBrushLoggingEnabled())
		{
			brushLog("land-region:created", "regionId", regionId, "selectedCenters", selected.size());
		}
		return regionId;
	}

	/**
	 * Repairs projects produced by the blank-map workflow before land strokes started bootstrapping regions. Those projects can contain
	 * perfectly valid land centers whose CenterEdit.regionId is null; region paint and boundary tools cannot operate on such centers.
	 * Assign one region id to each connected component of regionless land while preserving every terrain/icon/tree edit.
	 */
	public static int ensureRegionsForUnassignedLand(MapSettings settings, WorldGraph graph)
	{
		ensureEdits(settings);
		Set<Center> remaining = new HashSet<>();
		for (Center center : graph.centers)
		{
			CenterEdit edit = settings.edits.centerEdits.get(center.index);
			boolean isWater = edit != null ? edit.isWater : center.isWater;
			// Center.region can be regenerated from the underlying random graph after a reload even when a manually painted blank-map center
			// never received a persisted region id. CenterEdit is the project source of truth here: repair every edited land center whose
			// persisted regionId is still null, regardless of a transient generated Center.region value.
			boolean hasPersistedRegion = edit != null ? edit.regionId != null : center.region != null;
			if (!isWater && !hasPersistedRegion)
			{
				remaining.add(center);
			}
		}

		int repairedComponents = 0;
		int repairedCenters = 0;
		while (!remaining.isEmpty())
		{
			Center start = remaining.iterator().next();
			Set<Center> component = new HashSet<>();
			ArrayDeque<Center> queue = new ArrayDeque<>();
			queue.add(start);
			while (!queue.isEmpty())
			{
				Center current = queue.removeFirst();
				if (!remaining.remove(current))
				{
					continue;
				}
				component.add(current);
				for (Center neighbor : current.neighbors)
				{
					if (remaining.contains(neighbor))
					{
						queue.addLast(neighbor);
					}
				}
			}

			if (component.isEmpty())
			{
				continue;
			}
			int regionId = createNewRegionId(settings, graph);
			nortantis.platform.Color color = settings.regionBaseColor != null ? settings.regionBaseColor : settings.landColor;
			settings.edits.regionEdits.put(regionId, new RegionEdit(regionId, color));
			for (Center center : component)
			{
				CenterEdit edit = settings.edits.centerEdits.get(center.index);
				if (edit == null)
				{
					edit = new CenterEdit(center.index, center.isWater, center.isLake, null, null, null);
				}
				settings.edits.centerEdits.put(center.index, edit.copyWithRegionId(regionId));
			}
			repairedComponents++;
			repairedCenters += component.size();
		}

		if (repairedCenters > 0 && isBrushLoggingEnabled())
		{
			brushLog("land-region:repaired", "components", repairedComponents, "centers", repairedCenters);
		}
		return repairedCenters;
	}


	public static void ensureEdits(MapSettings settings)
	{
		if (settings.edits == null)
		{
			settings.edits = new MapEdits();
		}
		if (settings.edits.text == null)
		{
			settings.edits.text = new CopyOnWriteArrayList<>();
		}
		if (settings.edits.centerEdits == null)
		{
			settings.edits.centerEdits = new ConcurrentHashMap<>();
		}
		if (settings.edits.regionEdits == null)
		{
			settings.edits.regionEdits = new ConcurrentHashMap<>();
		}
		if (settings.edits.roads == null)
		{
			settings.edits.roads = new CopyOnWriteArrayList<>();
		}
		if (settings.edits.rivers == null)
		{
			settings.edits.rivers = new CopyOnWriteArrayList<>();
		}
		if (settings.edits.regionBoundaryLines == null)
		{
			settings.edits.regionBoundaryLines = new CopyOnWriteArrayList<>();
		}
	}


	public record BoundaryQueueNode(Corner corner, double distance)
	{
	}

	public record SnappedBoundary(List<Edge> edges, List<Point> points, Integer sourceRegionId)
	{
	}

	public record BoundarySplit(Set<Center> centers, Integer createdRegionId)
	{
	}

	public record SnappedPath(List<Edge> edges, List<Point> points)
	{
	}
	public static String textStylesJson(MapSettings settings)
	{
		StringBuilder result = new StringBuilder("{");
		appendTextStyleJson(result, "Title", settings.titleFont, settings.drawBoldBackground, settings.textColor, settings.boldBackgroundColor);
		appendTextStyleJson(result, "Region", settings.regionFont, settings.drawBoldBackground, settings.textColor, settings.boldBackgroundColor);
		appendTextStyleJson(result, "Mountain_range", settings.mountainRangeFont, false, settings.textColor, settings.boldBackgroundColor);
		appendTextStyleJson(result, "Other_mountains", settings.otherMountainsFont, false, settings.textColor, settings.boldBackgroundColor);
		appendTextStyleJson(result, "City", settings.citiesFont, false, settings.textColor, settings.boldBackgroundColor);
		appendTextStyleJson(result, "Lake", settings.riverFont, false, settings.textColor, settings.boldBackgroundColor);
		appendTextStyleJson(result, "River", settings.riverFont, false, settings.textColor, settings.boldBackgroundColor);
		return result.append("}").toString();
	}

	public static void appendTextStyleJson(StringBuilder result, String type, Font font, boolean boldBackground, Color textColor, Color boldBackgroundColor)
	{
		if (result.length() > 1)
		{
			result.append(',');
		}
		FontStyle fontStyle = font == null ? FontStyle.Plain : font.getStyle();
		boolean bold = fontStyle == FontStyle.Bold || fontStyle == FontStyle.BoldItalic;
		boolean italic = fontStyle == FontStyle.Italic || fontStyle == FontStyle.BoldItalic;
		result.append('"').append(type).append("\":{")
				.append("\"fontFamily\":\"").append(escape(font == null ? "Serif" : font.getFamily())).append("\",")
				.append("\"fontName\":\"").append(escape(font == null ? "Serif" : font.getName())).append("\",")
				.append("\"size\":").append(font == null ? 16.0f : font.getSize()).append(',')
				.append("\"weight\":").append(bold ? 700 : 400).append(',')
				.append("\"italic\":").append(italic).append(',')
				.append("\"boldBackground\":").append(boldBackground).append(',')
				.append("\"color\":\"").append(cssColor(textColor)).append("\",")
				.append("\"boldBackgroundColor\":\"").append(cssColor(boldBackgroundColor)).append("\"}");
	}

	public static String cssColor(Color color)
	{
		if (color == null)
		{
			return "rgba(250, 249, 217, 1)";
		}
		return "rgba(" + color.getRed() + ", " + color.getGreen() + ", " + color.getBlue() + ", " + (color.getAlpha() / 255.0) + ")";
	}

	public static String iconAssetsJson(MapSettings settings)
	{
		StringBuilder result = new StringBuilder("{\"ok\":true,\"artPack\":\"").append(escape(settings.artPack)).append("\",\"types\":");
		String currentTypes = iconTypesJson(settings.artPack, settings.customImagesPath);
		result.append(currentTypes).append(",\"packs\":[");
		List<String> packs = Assets.listBundledArtPacks();
		// Preserve access to a pre-existing non-bundled map pack on the JVM.
		if (!packs.contains(settings.artPack) && Assets.artPackExists(settings.artPack, settings.customImagesPath))
		{
			packs.add(settings.artPack);
		}
		for (String pack : packs)
		{
			if (!pack.equals(packs.get(0))) result.append(",");
			result.append("{\"artPack\":\"").append(escape(pack)).append("\",\"types\":")
					.append(pack.equals(settings.artPack) ? currentTypes : iconTypesJson(pack, settings.customImagesPath)).append("}");
		}
		return result.append("]}").toString();
	}

	/** The catalog is independent of the generation style; each entry keeps its source art pack. */
	private static String iconTypesJson(String artPack, String customImagesPath)
	{
		StringBuilder result = new StringBuilder("[");
		boolean firstType = true;
		ImageCache cache = ImageCache.getInstance(artPack, customImagesPath);
		for (IconType type : IconType.values())
		{
			if (type != IconType.mountains && type != IconType.hills && type != IconType.sand && type != IconType.trees && type != IconType.cities)
			{
				continue;
			}
			if (!firstType)
			{
				result.append(",");
			}
			firstType = false;
			result.append("{\"type\":\"").append(type.name()).append("\",\"groups\":[");
			boolean firstGroup = true;
			for (String group : cache.getIconGroupNames(type))
			{
				if (!firstGroup)
				{
					result.append(",");
				}
				firstGroup = false;
				result.append("{\"id\":\"").append(escape(group)).append("\",\"icons\":[");
				boolean firstIcon = true;
				int count = 0;
				for (String iconName : cache.getIconGroupFileNamesWithoutWidthOrExtensionAsList(type, group))
				{
					if (count++ >= 120)
					{
						break;
					}
					if (!firstIcon)
					{
						result.append(",");
					}
					firstIcon = false;
					result.append("\"").append(escape(iconName)).append("\"");
				}
				result.append("]}");
			}
			result.append("]}");
		}
		return result.append("]").toString();
	}

	/** Resolve previews using the chosen asset's pack, not the map's generation pack. */
	public static ImageAndMasks findEditorIconPreview(MapSettings settings, String requestedArtPack, IconType type, String group, String name)
	{
		String pack = requestedArtPack == null || requestedArtPack.isBlank() ? settings.artPack : requestedArtPack;
		if (!Objects.equals(pack, settings.artPack) && !Assets.listBundledArtPacks().contains(pack)) return null;
		if (!Assets.artPackExists(pack, settings.customImagesPath)) return null;
		ImageCache cache = ImageCache.getInstance(pack, settings.customImagesPath);
		if (group == null || name == null || !cache.hasNamedIcon(type, group, name)) return null;
		return cache.getIconsByNameForGroup(type, group).get(name);
	}

	public static String sessionMetadataJson(EditorSession session)
	{
		return "{" + sessionMetadataFieldsJson(session) + "}";
	}

	public static String sessionMetadataFieldsJson(EditorSession session)
	{
		double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
		double width = session.map.getWidth() / resolution;
		double height = session.map.getHeight() / resolution;
		int borderPadding = borderPadding(session);
		return "\"width\":" + width + ",\"height\":" + height + ",\"resolution\":" + resolution + ",\"previewWidth\":" + session.map.getWidth() + ",\"previewHeight\":"
				+ session.map.getHeight() + ",\"borderPadding\":" + (borderPadding / resolution) + ",\"previewBorderPadding\":" + borderPadding
				+ ",\"textStyles\":" + textStylesJson(session.settings)
				+ ",\"canUndo\":" + session.canUndo() + ",\"canRedo\":" + session.canRedo()
				+ ",\"capabilities\":{\"text\":true,\"landWaterBrush\":true,\"terrainStroke\":true,\"clientTopology\":true,\"jpgExport\":true,\"icons\":true,\"roads\":true,\"regions\":true}";
	}

	public static int borderPadding(MapSettings settings)
	{
		return Background.calcBorderWidthScaledByResolution(settings);
	}

	public static int borderPadding(EditorSession session)
	{
		return session.mapParts != null && session.mapParts.background != null
				? session.mapParts.background.getBorderPaddingScaledByResolution()
				: borderPadding(session.settings);
	}


	public static String textPickJson(EditorSession session, JSONObject command)
	{
		ensureEdits(session.settings);
		TextDrawer textDrawer = new TextDrawer(session.settings);
		textDrawer.setMapTexts(session.settings.edits.text);
		textDrawer.updateTextBoundsIfNeeded(session.mapParts.graph);
		Point point = readGraphPointScaled(session.settings, command, true, borderPadding(session));
		MapText selected = session.settings.edits.findTextPicked(point);
		if (isTextFieldLoggingEnabled())
		{
			textLog("pick:point", "point", point, "textCount", session.settings.edits.text.size(), "selected", selected);
		}
		if (selected == null)
		{
			return "{\"ok\":true,\"text\":null}";
		}
		int index = session.settings.edits.text.indexOf(selected);
		double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
		double paddingRi = borderPadding(session) / resolution;
		return "{\"ok\":true,\"text\":{\"index\":" + index
				+ ",\"text\":\"" + escape(selected.value) + "\""
				+ ",\"textType\":\"" + selected.type.name() + "\""
				+ ",\"x\":" + (selected.location.x + paddingRi)
				+ ",\"y\":" + (selected.location.y + paddingRi)
				+ "}}";
	}


	public static Set<Center> selectCentersForBrushPreview(WorldGraph graph, Point point, double radius, Object type)
	{
		if ("icon.center.set".equals(type))
		{
			// Match the single-cell placement command, including clicks on the map border.
			Center center = graph.findClosestCenter(point, true);
			return center == null ? Set.of() : Set.of(center);
		}
		return selectCentersForBrush(graph, point, radius);
	}

	public static String brushSelectionJson(Set<Center> selected, EditorSession session)
	{
		StringBuilder result = new StringBuilder("{\"ok\":true,\"sessionReady\":true,\"metadata\":");
		result.append(sessionMetadataJson(session));
		result.append(",\"polygons\":");
		appendPolygonsJson(result, selected, session);
		result.append(",\"edges\":");
		appendSelectionEdgesJson(result, selected, session);
		result.append("}");
		return result.toString();
	}

	public static void appendSelectionEdgesJson(StringBuilder result, Set<Center> selected, EditorSession session)
	{
		double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
		int borderPadding = borderPadding(session);
		Set<Integer> appendedEdges = new HashSet<>();
		result.append("[");
		boolean firstEdge = true;
		for (Center center : selected)
		{
			for (Edge edge : center.borders)
			{
				if (edge == null || !appendedEdges.add(edge.index))
				{
					continue;
				}
				List<Point> points = session.mapParts.graph.noisyEdges.getNoisyEdge(edge.index);
				if ((points == null || points.size() < 2) && edge.v0 != null && edge.v1 != null)
				{
					points = List.of(edge.v0.loc, edge.v1.loc);
				}
				if (points == null || points.size() < 2)
				{
					continue;
				}
				boolean internal = edge.d0 != null && edge.d1 != null && selected.contains(edge.d0) && selected.contains(edge.d1);
				if (!firstEdge)
				{
					result.append(",");
				}
				firstEdge = false;
				result.append("{\"index\":").append(edge.index)
						.append(",\"internal\":").append(internal)
						.append(",\"points\":[");
				for (int pointIndex = 0; pointIndex < points.size(); pointIndex++)
				{
					if (pointIndex > 0)
					{
						result.append(",");
					}
					Point point = points.get(pointIndex);
					result.append("[")
							.append((point.x + borderPadding) / resolution)
							.append(",")
							.append((point.y + borderPadding) / resolution)
							.append("]");
				}
				result.append("]}");
			}
		}
		result.append("]");
	}

	public static String pathPreviewJson(List<Point> points, Set<Center> selected, EditorSession session)
	{
		double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
		int borderPadding = borderPadding(session);
		StringBuilder result = new StringBuilder("{\"ok\":true,\"points\":[");
		for (int index = 0; index < points.size(); index++)
		{
			if (index > 0)
			{
				result.append(",");
			}
			Point point = points.get(index);
			result.append("[").append((point.x + borderPadding) / resolution).append(",").append((point.y + borderPadding) / resolution).append("]");
		}
		result.append("],\"polygons\":");
		appendPolygonsJson(result, selected, session);
		result.append(",\"edges\":");
		appendSelectionEdgesJson(result, selected, session);
		result.append("}");
		return result.toString();
	}

	public static void appendPolygonsJson(StringBuilder result, Set<Center> selected, EditorSession session)
	{
		appendPolygonsJson(result, selected, session, false);
	}

	public static void appendPolygonsJson(StringBuilder result, Set<Center> selected, EditorSession session, boolean includeNeighbors)
	{
		double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
		int borderPadding = borderPadding(session);
		result.append("[");
		boolean firstCenter = true;
		for (Center center : selected)
		{
			if (center.corners == null || center.corners.isEmpty())
			{
				continue;
			}
			if (!firstCenter)
			{
				result.append(",");
			}
			firstCenter = false;
			CenterEdit centerEdit = session.settings.edits.centerEdits.get(center.index);
			boolean isWater = centerEdit != null ? centerEdit.isWater : center.isWater;
			boolean isLake = centerEdit != null ? centerEdit.isLake : center.isLake;
			Integer regionId = centerEdit != null ? centerEdit.regionId : center.region == null ? null : center.region.id;
			result.append("{\"index\":").append(center.index)
					.append(",\"center\":[").append((center.loc.x + borderPadding) / resolution).append(",").append((center.loc.y + borderPadding) / resolution).append("]")
					.append(",\"isWater\":").append(isWater)
					.append(",\"isLake\":").append(isLake)
					.append(",\"regionId\":").append(regionId == null ? "null" : regionId);
			if (includeNeighbors)
			{
				result.append(",\"neighbors\":[");
				for (int neighborIndex = 0; neighborIndex < center.neighbors.size(); neighborIndex++)
				{
					if (neighborIndex > 0)
					{
						result.append(",");
					}
					result.append(center.neighbors.get(neighborIndex).index);
				}
				result.append("]");
			}
			result.append(",\"points\":[");
			boolean firstCorner = true;
			for (Corner corner : center.corners)
			{
				if (corner == null || corner.loc == null)
				{
					continue;
				}
				if (!firstCorner)
				{
					result.append(",");
				}
				firstCorner = false;
				result.append("[")
						.append((corner.loc.x + borderPadding) / resolution)
						.append(",")
						.append((corner.loc.y + borderPadding) / resolution)
						.append("]");
			}
			result.append("]}");
		}
		result.append("]");
	}

	/** Multiset difference: keep removed and added icons, including coincident duplicates. */
	static List<FreeIcon> changedHistoryIcons(FreeIconCollection current, FreeIconCollection target)
	{
		Map<FreeIcon, Integer> counts = new HashMap<>();
		for (FreeIcon icon : current) counts.merge(icon, 1, Integer::sum);
		for (FreeIcon icon : target) counts.merge(icon, -1, Integer::sum);
		List<FreeIcon> changed = new ArrayList<>();
		for (Map.Entry<FreeIcon, Integer> entry : counts.entrySet())
			if (entry.getValue() != 0) changed.add(entry.getKey());
		return changed;
	}

	public record HistoryFrame(boolean changed, IntRectangle bounds, boolean topologyChanged) { }

	public static boolean restoreEditorHistory(EditorSession session, String action)
	{
		return restoreEditorHistoryFrame(session, action).changed();
	}

	public static HistoryFrame restoreEditorHistoryFrame(EditorSession session, String action)
	{
		MapSettings target = session.historyTarget(action);
		if (target == null)
		{
			return new HistoryFrame(false, null, false);
		}
		MapSettings current = session.settings;
		ensureEdits(current);
		ensureEdits(target);
		Set<Integer> changedCenters = new HashSet<>();
		boolean topologyChanged = false;
		Set<Integer> centerIds = new HashSet<>(current.edits.centerEdits.keySet());
		centerIds.addAll(target.edits.centerEdits.keySet());
		for (Integer centerId : centerIds)
		{
			CenterEdit from = current.edits.centerEdits.get(centerId);
			CenterEdit to = target.edits.centerEdits.get(centerId);
			if (!Objects.equals(from, to))
			{
				changedCenters.add(centerId);
				// Pending/dormant tree records can differ without changing polygon geometry.
				topologyChanged |= from == null || to == null || from.isWater != to.isWater
						|| from.isLake != to.isLake || !Objects.equals(from.regionId, to.regionId);
			}
		}

		Set<Integer> changedRegions = new HashSet<>(current.edits.regionEdits.keySet());
		changedRegions.addAll(target.edits.regionEdits.keySet());
		changedRegions.removeIf(regionId -> Objects.equals(current.edits.regionEdits.get(regionId), target.edits.regionEdits.get(regionId)));
		if (!changedRegions.isEmpty())
		{
			topologyChanged = true;
			for (Center center : session.mapParts.graph.centers)
			{
				Integer currentRegion = getCenterRegionId(current, center);
				Integer targetRegion = getCenterRegionId(target, center);
				if (changedRegions.contains(currentRegion) || changedRegions.contains(targetRegion))
				{
					changedCenters.add(center.index);
				}
			}
		}
		if (current.drawRegionColors != target.drawRegionColors || current.drawRegionBoundaries != target.drawRegionBoundaries
				|| !Objects.equals(current.edits.regionBoundaryLines, target.edits.regionBoundaryLines)
				|| !Objects.equals(current.edits.roads, target.edits.roads) || !Objects.equals(current.edits.rivers, target.edits.rivers))
		{
			topologyChanged = true;
			for (Center center : session.mapParts.graph.centers)
			{
				changedCenters.add(center.index);
			}
		}

		// The icon drawer consumes CenterIcon/CenterTrees into FreeIcons during rendering.
		// Compare persisted icons and include BOTH old and new raster extents, even when
		// every center edit is identical (including unanchored icons).
		Rectangle iconBounds = null;
		for (FreeIcon icon : changedHistoryIcons(current.edits.freeIcons, target.edits.freeIcons))
		{
			IconDrawTask task = session.mapParts.iconDrawer.toIconDrawTask(icon);
			if (task != null) iconBounds = Rectangle.add(iconBounds, task.createBounds());
		}
		if (iconBounds != null) iconBounds = iconBounds.pad(4, 4);
		boolean textChanged = !Objects.equals(current.edits.text, target.edits.text);
		List<MapText> changedText = new ArrayList<>();
		if (textChanged)
		{
			current.edits.text.forEach(text -> changedText.add(text.deepCopy()));
			target.edits.text.forEach(text -> changedText.add(text.deepCopy()));
		}

		session.settings = target;
		try
		{
			MapCreator creator = new MapCreator();
			IntRectangle bounds = null;
			if (!changedCenters.isEmpty() || iconBounds != null)
			{
				bounds = creator.incrementalUpdateForCentersAndEdges(target, session.mapParts, session.map, changedCenters, null, false, topologyChanged, iconBounds);
				if (!creator.centersToRedrawLowPriority.isEmpty())
				{
					IntRectangle second = creator.incrementalUpdateForCentersAndEdges(target, session.mapParts, session.map,
							new HashSet<>(creator.centersToRedrawLowPriority.keySet()), null, true);
					if (second != null) bounds = bounds == null ? second : bounds.add(second);
				}
			}
			if (textChanged && !changedText.isEmpty())
			{
				IntRectangle textBounds = creator.incrementalUpdateText(target, session.mapParts, session.map, changedText);
				if (textBounds != null) bounds = bounds == null ? textBounds : bounds.add(textBounds);
			}
			session.completeHistory(action, current);
			return new HistoryFrame(true, bounds, topologyChanged);
		}
		catch (RuntimeException ex)
		{
			session.settings = current;
			throw ex;
		}
	}


	public static class EditorSession
	{
		private static final int MAX_HISTORY = 50;
		public MapSettings settings;
		public final MapParts mapParts;
		public final Image map;
		public final Dimension maxDimensions;
		public final ArrayDeque<MapSettings> undoHistory = new ArrayDeque<>();
		public final ArrayDeque<MapSettings> redoHistory = new ArrayDeque<>();
		public String activeHistoryGroup;

		public EditorSession(MapSettings settings, MapParts mapParts, Image map, Dimension maxDimensions)
		{
			this.settings = settings;
			this.mapParts = mapParts;
			this.map = map;
			this.maxDimensions = maxDimensions;
		}

		public MapSettings prepareHistory(JSONObject command)
		{
			String group = historyGroup(command);
			if (group != null && group.equals(activeHistoryGroup))
			{
				return null;
			}
			return settings.deepCopy();
		}

		public void commitHistory(MapSettings before, JSONObject command)
		{
			if (before == null)
			{
				return;
			}
			String group = historyGroup(command);
			if (before.equals(settings))
			{
				return;
			}
			activeHistoryGroup = group;
			undoHistory.push(before);
			while (undoHistory.size() > MAX_HISTORY)
			{
				undoHistory.removeLast();
			}
			redoHistory.clear();
		}

		public MapSettings historyTarget(String action)
		{
			ArrayDeque<MapSettings> source = "undo".equals(action) ? undoHistory : redoHistory;
			return source.isEmpty() ? null : source.peek().deepCopy();
		}

		public void completeHistory(String action, MapSettings current)
		{
			ArrayDeque<MapSettings> source = "undo".equals(action) ? undoHistory : redoHistory;
			ArrayDeque<MapSettings> destination = "undo".equals(action) ? redoHistory : undoHistory;
			source.pop();
			destination.push(current.deepCopy());
			while (destination.size() > MAX_HISTORY)
			{
				destination.removeLast();
			}
			activeHistoryGroup = null;
		}

		public void copyHistoryFrom(EditorSession source)
		{
			undoHistory.addAll(source.undoHistory);
			redoHistory.addAll(source.redoHistory);
			activeHistoryGroup = source.activeHistoryGroup;
		}

		public boolean canUndo()
		{
			return !undoHistory.isEmpty();
		}

		public boolean canRedo()
		{
			return !redoHistory.isEmpty();
		}

		public static String historyGroup(JSONObject command)
		{
			if (command == null || !(command.get("historyGroup") instanceof String))
			{
				return null;
			}
			String value = ((String) command.get("historyGroup")).trim();
			return value.isEmpty() ? null : value;
		}

		public void close()
		{
			map.close();
			mapParts.closeImages();
		}
	}


	public static Set<Integer> applyTerrainCommandToSession(MapSettings persistedSettings, JSONObject command, EditorSession session, boolean sharedSettings)
	{
		long startedAt = System.nanoTime();
		String mode = readTerrainMode(command);
		double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
		int borderPadding = borderPadding(session);
		double radius = readTerrainRadius(command) * resolution;
		List<Point> commandPoints = readTerrainCommandPoints(command);
		Set<Integer> changedIds = new HashSet<>();
		int selectionCount = 0;
		for (Point commandPoint : commandPoints)
		{
			Point point = new Point(commandPoint.x * resolution - borderPadding, commandPoint.y * resolution - borderPadding);
			Set<Center> selected = selectCentersForBrush(session.mapParts.graph, point, radius);
			selectionCount += selected.size();
			Integer regionIdToExpand = "land".equals(mode) ? findOrCreateLandRegionId(session.settings, session.mapParts.graph, point, selected) : null;
			if (!sharedSettings && regionIdToExpand != null && !persistedSettings.edits.regionEdits.containsKey(regionIdToExpand))
			{
				RegionEdit source = session.settings.edits.regionEdits.get(regionIdToExpand);
				if (source != null)
				{
					persistedSettings.edits.regionEdits.put(regionIdToExpand, source.deepCopy());
				}
			}
			for (Center center : selected)
			{
				boolean changed = applyCenterTerrainEdit(session.settings, center, mode, regionIdToExpand);
				if (!sharedSettings)
				{
					changed |= applyCenterTerrainEdit(persistedSettings, center, mode, regionIdToExpand);
				}
				if (changed)
				{
					changedIds.add(center.index);
				}
			}
		}
		if (isBrushLoggingEnabled())
		{
			brushLog("coordinates:edit", "type", command.get("type"), "mode", mode, "pointCount", commandPoints.size(), "selectionCount", selectionCount, "uniqueChangedCount", changedIds.size(), "radius", radius, "resolution", resolution, "borderPadding", borderPadding, "durationMs", elapsedMs(startedAt));
		}
		if (isToolLoggingEnabled("GESTURE_BATCH"))
		{
			toolLog("GESTURE_BATCH", "terrain:applied", "pointCount", commandPoints.size(), "selectionCount", selectionCount, "uniqueChangedCount", changedIds.size(), "durationMs", elapsedMs(startedAt));
		}
		return changedIds;
	}


    private static boolean isBrushLoggingEnabled() { return isToolLoggingEnabled("BRUSH"); }
    private static void brushLog(String event,Object... values) { toolLog("BRUSH",event,values); }
}
