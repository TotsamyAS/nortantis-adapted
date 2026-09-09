package nortantis.teavm;

import java.util.ArrayList;
import java.util.List;

import nortantis.MapSettings;
import nortantis.editor.CenterEdit;
import nortantis.editor.TerrainDeltaCodec;

/**
 * Browser-side terrain editing state backed by topology exported from the original JVM WorldGraph.
 * Brush selection and center mutations stay in Java; the browser only transports topology and deltas.
 */
final class WasmTerrainEditor
{
	private static final int TOPOLOGY_MAGIC = 0x3150544e; // NTP1
	private static final int COMMAND_MAGIC = 0x3143544e; // NTC1
	private static final int NULL_REGION = Integer.MIN_VALUE;
	private static final int MAX_STROKE_POINTS = 2048;

	private Cell[] cells;
	private int cellCount;
	private double minX;
	private double minY;
	private double maxX;
	private double maxY;
	private List<CenterEdit> pendingUndo;

	boolean isReady()
	{
		return cells != null && cellCount > 0;
	}

	void installTopology(byte[] bytes)
	{
		Reader reader = new Reader(bytes);
		if (reader.readInt() != TOPOLOGY_MAGIC)
		{
			throw new IllegalArgumentException("Invalid Nortantis topology header");
		}
		int count = reader.readInt();
		if (count <= 0 || count > 1_000_000)
		{
			throw new IllegalArgumentException("Invalid Nortantis topology center count");
		}
		Cell[] parsed = new Cell[count];
		double parsedMinX = Double.POSITIVE_INFINITY;
		double parsedMinY = Double.POSITIVE_INFINITY;
		double parsedMaxX = Double.NEGATIVE_INFINITY;
		double parsedMaxY = Double.NEGATIVE_INFINITY;
		for (int position = 0; position < count; position++)
		{
			Cell cell = readCell(reader, count);
			if (parsed[cell.index] != null)
			{
				throw new IllegalArgumentException("Duplicate Nortantis topology center index");
			}
			parsed[cell.index] = cell;
			for (int corner = 0; corner < cell.corners.length; corner += 2)
			{
				parsedMinX = Math.min(parsedMinX, cell.corners[corner]);
				parsedMinY = Math.min(parsedMinY, cell.corners[corner + 1]);
				parsedMaxX = Math.max(parsedMaxX, cell.corners[corner]);
				parsedMaxY = Math.max(parsedMaxY, cell.corners[corner + 1]);
			}
		}
		reader.requireFinished();
		validateCompleteTopology(parsed);
		cells = parsed;
		cellCount = count;
		minX = parsedMinX;
		minY = parsedMinY;
		maxX = parsedMaxX;
		maxY = parsedMaxY;
		pendingUndo = null;
	}

	private static Cell readCell(Reader reader, int maxCenterCount)
	{
		int index = reader.readInt();
		if (index < 0 || index >= maxCenterCount)
		{
			throw new IllegalArgumentException("Invalid Nortantis topology center index");
		}
		double centerX = reader.readDouble();
		double centerY = reader.readDouble();
		int flags = reader.readUnsignedByte();
		int regionValue = reader.readInt();
		Integer regionId = regionValue == NULL_REGION ? null : regionValue;
		int cornerCount = reader.readInt();
		int neighborCount = reader.readInt();
		if (cornerCount < 3 || cornerCount > 1024 || neighborCount < 0 || neighborCount > maxCenterCount)
		{
			throw new IllegalArgumentException("Invalid Nortantis topology center record");
		}
		double[] corners = new double[cornerCount * 2];
		for (int corner = 0; corner < corners.length; corner++)
		{
			corners[corner] = reader.readDouble();
		}
		int[] neighbors = new int[neighborCount];
		for (int neighbor = 0; neighbor < neighborCount; neighbor++)
		{
			int neighborIndex = reader.readInt();
			if (neighborIndex < 0 || neighborIndex >= maxCenterCount)
			{
				throw new IllegalArgumentException("Invalid Nortantis topology neighbor index");
			}
			neighbors[neighbor] = neighborIndex;
		}
		return new Cell(index, centerX, centerY, (flags & 1) != 0, (flags & 2) != 0, regionId, corners, neighbors);
	}

	private static void validateCompleteTopology(Cell[] parsed)
	{
		for (Cell cell : parsed)
		{
			if (cell == null)
			{
				throw new IllegalArgumentException("Nortantis topology indices must be contiguous");
			}
		}
	}

	byte[] applyStroke(MapSettings settings, byte[] commandBytes)
	{
		if (!isReady())
		{
			throw new IllegalStateException("Nortantis topology is not installed in the Wasm runtime");
		}
		if (pendingUndo != null)
		{
			throw new IllegalStateException("Previous terrain edit has not been committed or rolled back");
		}
		Command command = readCommand(commandBytes);
		ensureCenterEdits(settings);
		boolean[] changed = new boolean[cellCount];
		CenterEdit[] undoByIndex = new CenterEdit[cellCount];
		for (int pointIndex = 0; pointIndex < command.points.length; pointIndex += 2)
		{
			double x = command.points[pointIndex];
			double y = command.points[pointIndex + 1];
			int[] selected = selectCenters(x, y, command.radius);
			Integer regionIdToExpand = command.land ? findNearestRegionId(settings, x, y) : null;
			for (int centerIndex : selected)
			{
				CenterEdit previous = settings.edits.centerEdits.get(centerIndex);
				if (undoByIndex[centerIndex] == null)
				{
					undoByIndex[centerIndex] = previous;
				}
				CenterEdit next;
				if (command.land)
				{
					Integer regionId = previous.regionId != null ? previous.regionId : regionIdToExpand;
					next = new CenterEdit(centerIndex, false, false, regionId, previous.icon, previous.trees);
				}
				else
				{
					next = new CenterEdit(centerIndex, true, false, null, previous.icon, null);
				}
				if (!next.equals(previous))
				{
					settings.edits.centerEdits.put(centerIndex, next);
					changed[centerIndex] = true;
				}
			}
		}

		List<TerrainDeltaCodec.Entry> delta = new ArrayList<>();
		List<CenterEdit> undo = new ArrayList<>();
		for (int index = 0; index < changed.length; index++)
		{
			if (!changed[index])
			{
				continue;
			}
			delta.add(toDelta(settings.edits.centerEdits.get(index)));
			undo.add(undoByIndex[index]);
		}
		pendingUndo = undo;
		return TerrainDeltaCodec.encode(delta);
	}

	void commit()
	{
		pendingUndo = null;
	}

	void rollback(MapSettings settings)
	{
		if (pendingUndo == null)
		{
			return;
		}
		for (CenterEdit entry : pendingUndo)
		{
			settings.edits.centerEdits.put(entry.index, entry);
		}
		pendingUndo = null;
	}

	private void ensureCenterEdits(MapSettings settings)
	{
		if (settings.edits == null)
		{
			throw new IllegalStateException("Nortantis project has no edits container");
		}
		boolean initializedAny = false;
		for (Cell cell : cells)
		{
			if (!settings.edits.centerEdits.containsKey(cell.index))
			{
				settings.edits.centerEdits.put(cell.index, new CenterEdit(cell.index, cell.isWater, cell.isLake, cell.regionId, null, null));
				initializedAny = true;
			}
		}
		if (initializedAny)
		{
			settings.edits.hasIconEdits = true;
		}
	}

	private int[] selectCenters(double x, double y, double radius)
	{
		if (x + radius < minX || x - radius > maxX || y + radius < minY || y - radius > maxY)
		{
			return new int[0];
		}
		int start = findContainingOrClosestCenter(x, y);
		if (start < 0)
		{
			return new int[0];
		}
		if (radius <= 0.5)
		{
			return new int[] { start };
		}
		boolean[] explored = new boolean[cellCount];
		int[] queue = new int[cellCount];
		int queueStart = 0;
		int queueEnd = 0;
		queue[queueEnd++] = start;
		explored[start] = true;
		while (queueStart < queueEnd)
		{
			Cell current = cells[queue[queueStart++]];
			for (int neighborIndex : current.neighbors)
			{
				if (!explored[neighborIndex] && overlapsCircle(cells[neighborIndex], x, y, radius))
				{
					explored[neighborIndex] = true;
					queue[queueEnd++] = neighborIndex;
				}
			}
		}
		int[] result = new int[queueEnd];
		System.arraycopy(queue, 0, result, 0, queueEnd);
		return result;
	}

	private Integer findNearestRegionId(MapSettings settings, double x, double y)
	{
		int closestIndex = findContainingOrClosestCenter(x, y);
		if (closestIndex >= 0)
		{
			CenterEdit closestEdit = settings.edits.centerEdits.get(closestIndex);
			if (closestEdit != null && closestEdit.regionId != null)
			{
				return closestEdit.regionId;
			}
			if (cells[closestIndex].regionId != null)
			{
				return cells[closestIndex].regionId;
			}
		}
		Integer bestRegion = null;
		double bestDistance = Double.POSITIVE_INFINITY;
		for (Cell cell : cells)
		{
			CenterEdit edit = settings.edits.centerEdits.get(cell.index);
			if (edit == null || edit.regionId == null)
			{
				continue;
			}
			double distance = squaredDistance(cell.centerX, cell.centerY, x, y);
			if (distance < bestDistance)
			{
				bestDistance = distance;
				bestRegion = edit.regionId;
			}
		}
		return bestRegion;
	}

	private int findContainingOrClosestCenter(double x, double y)
	{
		int closest = -1;
		double closestDistance = Double.POSITIVE_INFINITY;
		for (Cell cell : cells)
		{
			if (contains(cell, x, y))
			{
				return cell.index;
			}
			double distance = squaredDistance(cell.centerX, cell.centerY, x, y);
			if (distance < closestDistance)
			{
				closestDistance = distance;
				closest = cell.index;
			}
		}
		return closest;
	}

	private static boolean overlapsCircle(Cell cell, double x, double y, double radius)
	{
		double radiusSquared = radius * radius;
		if (squaredDistance(cell.centerX, cell.centerY, x, y) <= radiusSquared)
		{
			return true;
		}
		for (int offset = 0; offset < cell.corners.length; offset += 2)
		{
			if (squaredDistance(cell.corners[offset], cell.corners[offset + 1], x, y) <= radiusSquared)
			{
				return true;
			}
		}
		return false;
	}

	private static boolean contains(Cell cell, double x, double y)
	{
		boolean inside = false;
		int pointCount = cell.corners.length / 2;
		for (int current = 0, previous = pointCount - 1; current < pointCount; previous = current++)
		{
			double currentX = cell.corners[current * 2];
			double currentY = cell.corners[current * 2 + 1];
			double previousX = cell.corners[previous * 2];
			double previousY = cell.corners[previous * 2 + 1];
			boolean crosses = (currentY > y) != (previousY > y)
					&& x < (previousX - currentX) * (y - currentY) / (previousY - currentY) + currentX;
			if (crosses)
			{
				inside = !inside;
			}
		}
		return inside;
	}

	private static double squaredDistance(double x1, double y1, double x2, double y2)
	{
		double dx = x1 - x2;
		double dy = y1 - y2;
		return dx * dx + dy * dy;
	}

	private static TerrainDeltaCodec.Entry toDelta(CenterEdit edit)
	{
		return new TerrainDeltaCodec.Entry(edit.index, edit.isWater, edit.isLake, edit.regionId);
	}

	private static Command readCommand(byte[] bytes)
	{
		Reader reader = new Reader(bytes);
		if (reader.readInt() != COMMAND_MAGIC)
		{
			throw new IllegalArgumentException("Invalid Nortantis terrain command header");
		}
		int mode = reader.readUnsignedByte();
		if (mode != 0 && mode != 1)
		{
			throw new IllegalArgumentException("Invalid Nortantis terrain mode");
		}
		double radius = reader.readDouble();
		if (!Double.isFinite(radius) || radius < 0.0 || radius > 4096.0)
		{
			throw new IllegalArgumentException("Invalid Nortantis terrain radius");
		}
		int pointCount = reader.readInt();
		if (pointCount <= 0 || pointCount > MAX_STROKE_POINTS)
		{
			throw new IllegalArgumentException("Invalid Nortantis terrain point count");
		}
		double[] points = new double[pointCount * 2];
		for (int index = 0; index < points.length; index++)
		{
			points[index] = reader.readDouble();
			if (!Double.isFinite(points[index]))
			{
				throw new IllegalArgumentException("Invalid Nortantis terrain point coordinate");
			}
		}
		reader.requireFinished();
		return new Command(mode == 0, radius, points);
	}

	private static final class Command
	{
		final boolean land;
		final double radius;
		final double[] points;

		Command(boolean land, double radius, double[] points)
		{
			this.land = land;
			this.radius = radius;
			this.points = points;
		}
	}

	private static final class Cell
	{
		final int index;
		final double centerX;
		final double centerY;
		final boolean isWater;
		final boolean isLake;
		final Integer regionId;
		final double[] corners;
		final int[] neighbors;

		Cell(int index, double centerX, double centerY, boolean isWater, boolean isLake, Integer regionId, double[] corners, int[] neighbors)
		{
			this.index = index;
			this.centerX = centerX;
			this.centerY = centerY;
			this.isWater = isWater;
			this.isLake = isLake;
			this.regionId = regionId;
			this.corners = corners;
			this.neighbors = neighbors;
		}
	}

	private static final class Reader
	{
		private final byte[] bytes;
		private int offset;

		Reader(byte[] bytes)
		{
			if (bytes == null)
			{
				throw new IllegalArgumentException("Missing Nortantis binary payload");
			}
			this.bytes = bytes;
		}

		int readUnsignedByte()
		{
			require(1);
			return bytes[offset++] & 0xff;
		}

		int readInt()
		{
			require(4);
			int value = (bytes[offset] & 0xff)
					| ((bytes[offset + 1] & 0xff) << 8)
					| ((bytes[offset + 2] & 0xff) << 16)
					| ((bytes[offset + 3] & 0xff) << 24);
			offset += 4;
			return value;
		}

		double readDouble()
		{
			long bits = readLong();
			return Double.longBitsToDouble(bits);
		}

		private long readLong()
		{
			require(8);
			long value = (bytes[offset] & 0xffL)
					| ((bytes[offset + 1] & 0xffL) << 8)
					| ((bytes[offset + 2] & 0xffL) << 16)
					| ((bytes[offset + 3] & 0xffL) << 24)
					| ((bytes[offset + 4] & 0xffL) << 32)
					| ((bytes[offset + 5] & 0xffL) << 40)
					| ((bytes[offset + 6] & 0xffL) << 48)
					| ((bytes[offset + 7] & 0xffL) << 56);
			offset += 8;
			return value;
		}

		void requireFinished()
		{
			if (offset != bytes.length)
			{
				throw new IllegalArgumentException("Unexpected trailing bytes in Nortantis binary payload");
			}
		}

		private void require(int count)
		{
			if (offset < 0 || count < 0 || offset + count > bytes.length)
			{
				throw new IllegalArgumentException("Truncated Nortantis binary payload");
			}
		}
	}
}
