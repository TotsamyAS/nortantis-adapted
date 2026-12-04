package nortantis.editor;

import nortantis.BorderPosition;
import nortantis.MapCreator;
import nortantis.MapSettings;
import nortantis.platform.Font;
import nortantis.platform.FontStyle;
import nortantis.platform.PlatformFactory;
import nortantis.platform.awt.AwtFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class EditorRenderQualityTest
{
    @BeforeAll
    static void initializePlatform()
    {
        PlatformFactory.setInstance(new AwtFactory());
    }

    @Test
    void smallMapsKeepNativePixelsIncludingOutsideBorder()
    {
        MapSettings settings = new MapSettings();
        settings.generatedWidth = settings.generatedHeight = 960;
        settings.drawBorder = true;
        settings.borderPosition = BorderPosition.Outside_map;
        settings.borderWidth = 32;
        assertEquals(0.5, EditorRenderQuality.initialResolution(settings, 0.25, 0.8), 1e-10);
        assertEquals(0.5, EditorRenderQuality.initialResolution(settings, 0.5, 0.8), 1e-10);
        assertEquals(0.8, EditorRenderQuality.initialResolution(settings, 1.0, 0.8), 1e-10);
        assertEquals(0.82, EditorRenderQuality.initialResolution(settings, 1.0, 0.82), 1e-10);
        assertEquals(1.64, EditorRenderQuality.initialResolution(settings, 2.0, 0.82), 1e-10);
    }

    @Test
    void newMapsUseCompromiseGraphDensity()
    {
        int[] sizes = {256, 512, 1024, 2048};
        int[] counts = {128, 1250, 4000, 12000};
        for (int i = 0; i < sizes.length; i++)
        {
            MapSettings settings = new MapSettings();
            EditorProjectFactory.applyDefaultProjectOptions(settings, sizes[i], false, 3, "ru");
            EditorProjectFactory.fitResolutionToExactSquareSize(settings, sizes[i]);
            assertEquals(counts[i], settings.worldSize);
            if (sizes[i] == 256) assertEquals(2, settings.regionCount);
            assertEquals(sizes[i], (int) EditorRenderQuality.canonicalLongestSide(settings, settings.resolution));
        }
    }

    @Test
    void defaultFontsHaveReadableCanonicalSizeAndScaleWithPreview()
    {
        Font font = Font.create("Serif", FontStyle.Plain, 8);
        Font enlarged = EditorRenderQuality.minimumFont(font, 0.25, 8);
        assertTrue(enlarged.getSize() * MapCreator.calcSizeMultiplierFromResolutionScale(0.25) >= 8);
        assertEquals(2 * enlarged.getSize() * MapCreator.calcSizeMultiplierFromResolutionScale(0.25),
                enlarged.getSize() * MapCreator.calcSizeMultiplierFromResolutionScale(0.5), 1e-8);
    }

}
