package nortantis.teavm.platform;

import nortantis.platform.Font;
import nortantis.platform.FontStyle;

public final class WasmFont extends Font
{
	private final String name;
	private final FontStyle style;
	private final float size;

	@Override
	public boolean equals(Object other)
	{
		return other instanceof WasmFont font && name.equals(font.name)
				&& style == font.style && Float.compare(size, font.size) == 0;
	}

	@Override
	public int hashCode()
	{
		return java.util.Objects.hash(name, style, size);
	}

	public WasmFont(String name, FontStyle style, float size)
	{
		this.name = name == null || name.isBlank() ? "Serif" : name;
		this.style = style == null ? FontStyle.Plain : style;
		this.size = size;
	}

	@Override
	public Font deriveFont(FontStyle newStyle, float newSize)
	{
		return new WasmFont(name, newStyle, newSize);
	}

	@Override
	public String getName()
	{
		return name;
	}

	@Override
	public String getFamily()
	{
		return name;
	}

	@Override
	public FontStyle getStyle()
	{
		return style;
	}

	@Override
	public float getSize()
	{
		return size;
	}

	@Override
	public int canDisplayUpTo(String str)
	{
		// Browser canvas/OffscreenCanvas performs font fallback. Do not reject Cyrillic at settings-parse time.
		return -1;
	}
}
