package nortantis.editor;

import java.util.ArrayList;
import java.util.List;

/**
 * Compact binary transport for terrain center state changes shared by the TeaVM editor runtime and
 * the temporary JVM render fallback.
 */
public final class TerrainDeltaCodec
{
	private static final int MAGIC = 0x3144544e; // NTD1, little endian on the wire.
	private static final int NULL_REGION = Integer.MIN_VALUE;
	private static final int HEADER_BYTES = 8;
	private static final int ENTRY_BYTES = 9;

	public static final class Entry
	{
		private final int index;
		private final boolean water;
		private final boolean lake;
		private final Integer regionId;

		public Entry(int index, boolean isWater, boolean isLake, Integer regionId)
		{
			this.index = index;
			water = isWater;
			lake = isLake;
			this.regionId = regionId;
		}

		public int index()
		{
			return index;
		}

		public boolean isWater()
		{
			return water;
		}

		public boolean isLake()
		{
			return lake;
		}

		public Integer regionId()
		{
			return regionId;
		}
	}

	private TerrainDeltaCodec()
	{
	}

	public static byte[] encode(List<Entry> entries)
	{
		byte[] result = new byte[HEADER_BYTES + entries.size() * ENTRY_BYTES];
		writeInt(result, 0, MAGIC);
		writeInt(result, 4, entries.size());
		int offset = HEADER_BYTES;
		for (Entry entry : entries)
		{
			writeInt(result, offset, entry.index());
			offset += 4;
			int flags = (entry.isWater() ? 1 : 0) | (entry.isLake() ? 2 : 0);
			result[offset++] = (byte) flags;
			writeInt(result, offset, entry.regionId() == null ? NULL_REGION : entry.regionId());
			offset += 4;
		}
		return result;
	}

	public static List<Entry> decode(byte[] bytes)
	{
		if (bytes == null || bytes.length < HEADER_BYTES || readInt(bytes, 0) != MAGIC)
		{
			throw new IllegalArgumentException("Invalid terrain delta header");
		}
		int count = readInt(bytes, 4);
		if (count < 0 || bytes.length != HEADER_BYTES + count * ENTRY_BYTES)
		{
			throw new IllegalArgumentException("Invalid terrain delta length");
		}
		List<Entry> result = new ArrayList<>(count);
		int offset = HEADER_BYTES;
		for (int index = 0; index < count; index++)
		{
			int centerIndex = readInt(bytes, offset);
			offset += 4;
			int flags = bytes[offset++] & 0xff;
			int region = readInt(bytes, offset);
			offset += 4;
			result.add(new Entry(centerIndex, (flags & 1) != 0, (flags & 2) != 0, region == NULL_REGION ? null : region));
		}
		return result;
	}

	private static int readInt(byte[] bytes, int offset)
	{
		return (bytes[offset] & 0xff)
				| ((bytes[offset + 1] & 0xff) << 8)
				| ((bytes[offset + 2] & 0xff) << 16)
				| ((bytes[offset + 3] & 0xff) << 24);
	}

	private static void writeInt(byte[] bytes, int offset, int value)
	{
		bytes[offset] = (byte) value;
		bytes[offset + 1] = (byte) (value >>> 8);
		bytes[offset + 2] = (byte) (value >>> 16);
		bytes[offset + 3] = (byte) (value >>> 24);
	}
}
