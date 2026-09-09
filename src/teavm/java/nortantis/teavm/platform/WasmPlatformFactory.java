package nortantis.teavm.platform;

import java.io.InputStream;

import nortantis.platform.BackgroundTask;
import nortantis.platform.Color;
import nortantis.platform.Font;
import nortantis.platform.FontStyle;
import nortantis.platform.Image;
import nortantis.platform.ImageHelper;
import nortantis.platform.ImageType;
import nortantis.platform.PlatformFactory;

/**
 * TeaVM platform boundary. Color/font support is enough for project parsing and reachability analysis.
 * Image/Painter are intentionally hard failures until the OffscreenCanvas backend is migrated; the Worker
 * converts those failures into an explicit REST fallback rather than silently changing rendering algorithms.
 */
public final class WasmPlatformFactory extends PlatformFactory
{
	private static UnsupportedOperationException imageBackendMissing()
	{
		return new UnsupportedOperationException("TeaVM browser Image/Painter backend is not migrated yet; use JavaRESTSERVER fallback");
	}

	@Override
	protected ImageHelper createImageHelper()
	{
		return new ImageHelper()
		{
		};
	}

	@Override
	public Image createImage(int width, int height, ImageType type)
	{
		throw imageBackendMissing();
	}

	@Override
	public Image createImage(int width, int height, ImageType type, boolean forceCPU)
	{
		throw imageBackendMissing();
	}

	@Override
	public Image readImage(String filePath)
	{
		throw imageBackendMissing();
	}

	@Override
	public Image readImage(InputStream stream)
	{
		throw imageBackendMissing();
	}

	@Override
	public void writeImage(Image image, String filePath)
	{
		throw imageBackendMissing();
	}

	@Override
	public boolean isFontInstalled(String fontFamily)
	{
		return true;
	}

	@Override
	public Font createFont(String name, FontStyle style, float size)
	{
		return new WasmFont(name, style, size);
	}

	@Override
	public Color createColor(int rgb, boolean hasAlpha)
	{
		return new WasmColor(rgb, hasAlpha);
	}

	@Override
	public Color createColor(int red, int green, int blue)
	{
		return new WasmColor(red, green, blue, 255);
	}

	@Override
	public Color createColor(float red, float green, float blue)
	{
		return new WasmColor(Math.round(red * 255f), Math.round(green * 255f), Math.round(blue * 255f), 255);
	}

	@Override
	public Color createColor(int red, int green, int blue, int alpha)
	{
		return new WasmColor(red, green, blue, alpha);
	}

	@Override
	public Color createColorFromHSB(float hue, float saturation, float brightness)
	{
		return WasmColor.fromHSB(hue, saturation, brightness);
	}

	@Override
	public <T> void doInBackgroundThread(BackgroundTask<T> task)
	{
		try
		{
			T result = task.doInBackground();
			task.done(result);
		}
		catch (Exception ex)
		{
			throw new RuntimeException(ex);
		}
	}

	@Override
	public void doInMainUIThreadAsynchronous(Runnable toRun)
	{
		toRun.run();
	}

	@Override
	public boolean supportsParallelThreads()
	{
		return false;
	}
}
