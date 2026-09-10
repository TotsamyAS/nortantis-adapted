package nortantis.teavm.platform;

import nortantis.platform.Color;

public final class WasmColor extends Color
{
	private final int argb;

	@Override
	public boolean equals(Object other)
	{
		return other instanceof WasmColor color && argb == color.argb;
	}

	@Override
	public int hashCode()
	{
		return Integer.hashCode(argb);
	}

	public WasmColor(int red, int green, int blue, int alpha)
	{
		argb = (clamp(alpha) << 24) | (clamp(red) << 16) | (clamp(green) << 8) | clamp(blue);
	}

	public WasmColor(int rgb, boolean hasAlpha)
	{
		argb = hasAlpha ? rgb : (0xff000000 | (rgb & 0x00ffffff));
	}

	private static int clamp(int value)
	{
		return Math.max(0, Math.min(255, value));
	}

	@Override
	public int getRGB()
	{
		return argb;
	}

	@Override
	public int getRed()
	{
		return (argb >>> 16) & 0xff;
	}

	@Override
	public int getGreen()
	{
		return (argb >>> 8) & 0xff;
	}

	@Override
	public int getBlue()
	{
		return argb & 0xff;
	}

	@Override
	public int getAlpha()
	{
		return (argb >>> 24) & 0xff;
	}

	@Override
	public float[] getHSB()
	{
		float r = getRed() / 255f;
		float g = getGreen() / 255f;
		float b = getBlue() / 255f;
		float max = Math.max(r, Math.max(g, b));
		float min = Math.min(r, Math.min(g, b));
		float delta = max - min;
		float hue;
		if (delta == 0f)
		{
			hue = 0f;
		}
		else if (max == r)
		{
			hue = ((g - b) / delta) % 6f;
		}
		else if (max == g)
		{
			hue = ((b - r) / delta) + 2f;
		}
		else
		{
			hue = ((r - g) / delta) + 4f;
		}
		hue /= 6f;
		if (hue < 0f)
		{
			hue += 1f;
		}
		float saturation = max == 0f ? 0f : delta / max;
		return new float[] { hue, saturation, max };
	}

	public static WasmColor fromHSB(float hue, float saturation, float brightness)
	{
		float h = hue - (float) Math.floor(hue);
		float s = Math.max(0f, Math.min(1f, saturation));
		float v = Math.max(0f, Math.min(1f, brightness));
		float c = v * s;
		float x = c * (1f - Math.abs(((h * 6f) % 2f) - 1f));
		float m = v - c;
		float r;
		float g;
		float b;
		int sector = (int) Math.floor(h * 6f);
		switch (sector)
		{
		case 0 -> { r = c; g = x; b = 0f; }
		case 1 -> { r = x; g = c; b = 0f; }
		case 2 -> { r = 0f; g = c; b = x; }
		case 3 -> { r = 0f; g = x; b = c; }
		case 4 -> { r = x; g = 0f; b = c; }
		default -> { r = c; g = 0f; b = x; }
		}
		return new WasmColor(Math.round((r + m) * 255f), Math.round((g + m) * 255f), Math.round((b + m) * 255f), 255);
	}
}
