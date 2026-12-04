package nortantis;

import java.util.List;
import nortantis.editor.EditorProjectFactory;
import nortantis.geom.Rectangle;
import nortantis.platform.PlatformFactory;
import nortantis.platform.awt.AwtFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class GeneratedForestAndSizeTest
{
    @BeforeAll
    static void initializePlatform()
    {
        PlatformFactory.setInstance(new AwtFactory());
    }

    @Test
    void smallMapsKeepExactOutputDimensionsIncludingBorder()
    {
        for (int size : new int[]{256, 512})
        {
            for (int width = 25; width <= 299; width++)
            {
                for (boolean drawBorder : new boolean[]{true, false})
                {
                    MapSettings settings = new MapSettings();
                    settings.drawBorder = drawBorder;
                    settings.borderPosition = BorderPosition.Outside_map;
                    settings.borderWidth = width;
                    EditorProjectFactory.applyDefaultProjectOptions(settings, size, false, 3, "en");
                    EditorProjectFactory.fitResolutionToExactSquareSize(settings, size);
                    int border = drawBorder ? (int) (settings.borderWidth * settings.resolution) : 0;
                    assertEquals(size, (int) (settings.generatedWidth * settings.resolution) + 2 * border);
                    assertEquals(size, (int) (settings.generatedHeight * settings.resolution) + 2 * border);
                    assertEquals(size == 256 ? 500 : 1500, settings.worldSize);
                    assertEquals(size / 1024.0, settings.resolution);
                }
            }
        }
        for (int size : new int[]{256, 512, 1024, 2048})
        {
            assertTrue(EditorProjectFactory.isSupportedEditorGenerationSize(size));
            assertEquals(size, EditorProjectFactory.normalizeMapSize(size));
        }
        assertFalse(EditorProjectFactory.isSupportedEditorGenerationSize(4096));
    }

    @Test
    void rejectsInvalidForestDensity()
    {
        for (int percent : new int[]{0, 50, 100, 150, 200})
            assertEquals(percent, EditorProjectFactory.validateForestDensity(percent));
        for (double invalid : new double[]{-1, 200.1, 201, Double.NaN, Double.POSITIVE_INFINITY})
            assertThrows(IllegalArgumentException.class, () -> EditorProjectFactory.validateForestDensity(invalid));
    }

    @Test
    void clearsCityFootprintAndOnlyThinsNearbyForest()
    {
        List<Rectangle> clear = List.of(new Rectangle(10, 10, 20, 20));
        List<Rectangle> sparse = List.of(new Rectangle(0, 0, 40, 40));
        Rectangle overlapping = new Rectangle(25, 25, 10, 10);
        Rectangle nearby = new Rectangle(2, 2, 4, 4);
        Rectangle distant = new Rectangle(50, 50, 5, 5);
        int removed = 0;
        for (int i = 0; i < 1000; i++)
        {
            long seed = i * 1000003L;
            assertTrue(IconDrawer.shouldRemoveGeneratedTree(overlapping, clear, sparse, seed));
            assertFalse(IconDrawer.shouldRemoveGeneratedTree(distant, clear, sparse, seed));
            if (IconDrawer.shouldRemoveGeneratedTree(nearby, clear, sparse, seed)) removed++;
        }
        assertTrue(removed > 650 && removed < 850, "Expected roughly 75% thinning, got " + removed);
    }
    @Test
    void magicLocationAvoidsActualSettlementAndLandmarkBounds()
    {
        List<Rectangle> occupied = List.of(new Rectangle(10, 10, 30, 20), new Rectangle(70, 50, 20, 20));
        assertTrue(IconDrawer.overlapsGeneratedLandmarks(new Rectangle(35, 20, 12, 12), occupied, 0));
        assertTrue(IconDrawer.overlapsGeneratedLandmarks(new Rectangle(41, 20, 12, 12), occupied, 4));
        assertTrue(IconDrawer.overlapsGeneratedLandmarks(new Rectangle(75, 55, 10, 10), occupied, 0));
        assertFalse(IconDrawer.overlapsGeneratedLandmarks(new Rectangle(43, 20, 12, 12), occupied, 4));
    }

    @Test
    void magicNamesUseLogicalTypeInsteadOfSettlementName()
    {
        assertNull(ArtProfileMagicLocations.logicalTypeForGroup("middle ages"));
        assertNull(ArtProfileMagicLocations.logicalTypeForGroup(null));
        assertEquals("stone-circle", ArtProfileMagicLocations.logicalTypeForGroup("magic-sacred-rocks"));
        for (String type : ArtProfileMagicLocations.allTypes())
            assertEquals(type, ArtProfileMagicLocations.logicalTypeForGroup("magic-" + type));
        for (int seed = 0; seed < 30; seed++)
        {
            assertTrue(ArtProfileMagicLocations.createDisplayName("ruins", "ru", new java.util.Random(seed)).contains("руины"));
            assertTrue(ArtProfileMagicLocations.createDisplayName("stone-circle", "ru", new java.util.Random(seed)).toLowerCase().contains("круг"));
        }
    }
}
