package nortantis.teavm.platform;

import java.io.InputStream;
import java.io.IOException;
import java.io.ByteArrayInputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.Arrays;
import java.util.LinkedList;
import java.util.function.Supplier;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSObject;
import org.teavm.jso.core.JSPromise;
import nortantis.util.Assets;

import nortantis.platform.BackgroundTask;
import nortantis.platform.Color;
import nortantis.platform.Font;
import nortantis.platform.FontStyle;
import nortantis.platform.Image;
import nortantis.platform.ImageHelper;
import nortantis.platform.ImageType;
import nortantis.platform.PlatformFactory;
import nortantis.platform.PixelReader;

/**
 * Browser platform boundary for the original Java renderer. Assets are installed before opening a
 * project; drawing uses OffscreenCanvas and image files are decoded asynchronously inside the Worker.
 */
public final class WasmPlatformFactory extends PlatformFactory
{
    private static final Map<String, byte[]> resources = new HashMap<>();

    public static void installResource(String path, byte[] bytes)
    {
        resources.put(normalize(path), bytes);
    }

    private static String normalize(String path)
    {
        String normalized = path.replace('\\', '/');
        return normalized.startsWith("/") ? normalized.substring(1) : normalized;
    }

    public static void initializeResources()
    {
        // The Worker only has installed resources, not APPDATA/user.home. Reuse the existing
        // packaged-only switch (historically named for tests) before any icon art-pack lookup.
        Assets.disableAddedArtPacksForUnitTests();
        Assets.setAssetInputStreamProvider(path -> {
            byte[] bytes = resources.get(normalize(path));
            if(bytes == null) throw new IOException("Browser resource is not installed: " + path);
            return new ByteArrayInputStream(bytes);
        });
    }

	@Override
	protected ImageHelper createImageHelper()
	{
		return new CachedImageHelper();
	}

    /** Memoizes original convolution results; color changes often reuse identical masks. */
    static final class CachedImageHelper extends ImageHelper
    {
        // Bound retained CPU image samples, input samples and kernel coefficients.
        private static final long CACHE_BYTES = 32L * 1024 * 1024;
        private final LinkedList<Convolution> convolutions = new LinkedList<>();
        private long retainedBytes;
        long cacheHits, cacheMisses;

        @Override public Image convolveGrayscale(Image input, float[][] kernel, boolean contrast, boolean pad)
        {
            ImageType outputType = input.getType() == ImageType.Grayscale16Bit ? ImageType.Grayscale16Bit : ImageType.Grayscale8Bit;
            return cached(input, kernel, contrast, pad, 0, outputType, false,
                    () -> super.convolveGrayscale(input, kernel, contrast, pad));
        }

        @Override public Image convolveGrayscaleThenScale(Image input, float[][] kernel, float scale, boolean pad, ImageType outputType)
        {
            return cached(input, kernel, false, pad, scale, outputType, true,
                    () -> super.convolveGrayscaleThenScale(input, kernel, scale, pad, outputType));
        }

        private Image cached(Image input, float[][] kernel, boolean contrast, boolean pad, float scale,
                ImageType outputType, boolean scaled, Supplier<Image> calculate)
        {
            long bytes = (long) input.getWidth() * input.getHeight() * 8;
            for (float[] row : kernel) bytes += (long) row.length * 4;
            if (bytes > CACHE_BYTES) return calculate.get();
            int[] samples = new int[input.getWidth() * input.getHeight()];
            try (PixelReader pixels = input.createPixelReader())
            {
                int index = 0;
                for (int y = 0; y < input.getHeight(); y++)
                    for (int x = 0; x < input.getWidth(); x++) samples[index++] = pixels.getGrayLevel(x, y);
            }
            int hash = Arrays.hashCode(samples);
            var iterator = convolutions.iterator();
            while (iterator.hasNext())
            {
                Convolution entry = iterator.next();
                if (entry.hash == hash && entry.width == input.getWidth() && entry.height == input.getHeight()
                        && entry.inputType == input.getType() && entry.output.getType() == outputType
                        && entry.contrast == contrast && entry.pad == pad && entry.scaled == scaled
                        && Float.compare(entry.scale, scale) == 0 && Arrays.deepEquals(entry.kernel, kernel)
                        && Arrays.equals(entry.samples, samples))
                {
                    iterator.remove();
                    convolutions.addFirst(entry);
                    cacheHits++;
                    // Callers can mutate or close the result without changing the cached image.
                    return entry.output.deepCopy();
                }
            }
            cacheMisses++;
            Image result = calculate.get();
            while (!convolutions.isEmpty() && (retainedBytes + bytes > CACHE_BYTES || convolutions.size() >= 128))
            {
                Convolution removed = convolutions.removeLast();
                retainedBytes -= removed.bytes;
                removed.output.close();
            }
            Convolution entry = new Convolution();
            entry.width = input.getWidth(); entry.height = input.getHeight(); entry.inputType = input.getType();
            entry.samples = samples; entry.hash = hash; entry.bytes = bytes;
            entry.contrast = contrast; entry.pad = pad; entry.scale = scale; entry.scaled = scaled;
            entry.kernel = new float[kernel.length][];
            for (int i = 0; i < kernel.length; i++) entry.kernel[i] = kernel[i].clone();
            entry.output = result.deepCopy();
            convolutions.addFirst(entry);
            retainedBytes += bytes;
            return result;
        }

        private static final class Convolution
        {
            int width, height, hash;
            long bytes;
            ImageType inputType;
            int[] samples;
            float[][] kernel;
            boolean contrast, pad, scaled;
            float scale;
            Image output;
        }
    }

	@Override
	public Image createImage(int width, int height, ImageType type)
	{
		return new WasmImage(width, height, type);
	}

	@Override
	public Image createImage(int width, int height, ImageType type, boolean forceCPU)
	{
		return createImage(width, height, type);
	}

	@Override
	public Image readImage(String filePath)
	{
        byte[] bytes = resources.get(normalize(filePath));
        if(bytes == null) throw new IllegalArgumentException("Browser image is not installed: " + filePath);
        return decodeImage(bytes);
	}

	@Override
	public Image readImage(InputStream stream)
	{
        try { return decodeImage(stream.readAllBytes()); }
        catch(IOException e) { throw new RuntimeException("Unable to decode browser image", e); }
	}

    private static Image decodeImage(byte[] bytes)
    {
        ImageType type = ImageType.ARGB;
        if(bytes.length > 25 && bytes[0] == (byte)137 && bytes[1] == 80 && bytes[2] == 78 && bytes[3] == 71) {
            int colorType = bytes[25] & 255;
            if(colorType == 0) {
                if(bytes[24] == 16) throw new IllegalArgumentException("16-bit PNG decoding requires a lossless browser decoder");
                type = bytes[24] == 1 ? ImageType.Binary : ImageType.Grayscale8Bit;
            } else if(colorType == 2) type = ImageType.RGB;
        }
        return WasmImage.fromBitmap(decode(bytes).await(), type);
    }

    @JSBody(params="bytes", script="return createImageBitmap(new Blob([bytes]));")
    private static native JSPromise<JSObject> decode(byte[] bytes);

	@Override
	public void writeImage(Image image, String filePath)
	{
		throw new UnsupportedOperationException("Image export belongs to the server; browser edits return RGBA");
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
