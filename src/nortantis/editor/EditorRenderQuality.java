package nortantis.editor;

import nortantis.BorderPosition;
import nortantis.MapSettings;
import nortantis.MapCreator;
import nortantis.platform.Font;

/** Fixed interactive raster quality, selected once when opening or generating a project. */
public final class EditorRenderQuality
{
    private EditorRenderQuality() { }

    public static double designLongestSide(MapSettings settings)
    {
        return Math.max(settings.generatedWidth, settings.generatedHeight)
                + (settings.drawBorder && settings.borderPosition == BorderPosition.Outside_map ? 2.0 * settings.borderWidth : 0.0);
    }

    public static double canonicalLongestSide(MapSettings settings, double canonicalResolution)
    {
        return designLongestSide(settings) * canonicalResolution;
    }

    public static double initialResolution(MapSettings settings, double canonicalResolution, double requestedScale)
    {
        double side = canonicalLongestSide(settings, canonicalResolution);
        // Fixed 512 px working raster for tiny maps; no zoom-triggered render.
        double scale = side <= 256.01 ? 2.0 : side <= 512.01 ? 1.0 : requestedScale;
        return canonicalResolution * scale;
    }

    /** Match the tiny-map working raster for exports, without changing saved project resolution. */
    public static double exportResolution(MapSettings settings)
    {
        return initialResolution(settings, settings.resolution, 1.0);
    }

    /** Keep generated default typography readable at the canonical small-map size, without changing user-edited fonts. */
    public static Font minimumFont(Font font, double resolution, double minimumPixels)
    {
        if (font == null) return null;
        double multiplier = MapCreator.calcSizeMultiplierFromResolutionScale(resolution);
        float minimum = (float) Math.ceil(minimumPixels / multiplier);
        return font.getSize() >= minimum ? font : font.deriveFont(font.getStyle(), minimum);
    }
}
