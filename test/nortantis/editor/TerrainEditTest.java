package nortantis.editor;

import nortantis.MapSettings;
import nortantis.graph.voronoi.Center;
import nortantis.platform.PlatformFactory;
import nortantis.platform.awt.AwtFactory;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static nortantis.editor.EditorCommands.applyCenterTerrainEdit;
import static org.junit.jupiter.api.Assertions.*;

class TerrainEditTest
{
    @BeforeAll
    static void initializePlatform()
    {
        PlatformFactory.setInstance(new AwtFactory());
    }

    @Test
    void waterStrokeChangesLakeRegionAndTreesButPreservesIcon()
    {
        MapSettings settings = new MapSettings();
        Center center = new Center();
        center.index = 4;
        CenterIcon icon = new CenterIcon(CenterIconType.Mountain, "test", "group", 0);
        CenterTrees trees = new CenterTrees("test", "forest", 1.0, 7L);
        settings.edits.centerEdits.put(center.index, new CenterEdit(center.index, true, true, 3, icon, trees));

        assertTrue(applyCenterTerrainEdit(settings, center, "water", null));
        CenterEdit water = settings.edits.centerEdits.get(center.index);
        assertEquals(new CenterEdit(center.index, true, false, null, icon, null), water);
        assertFalse(applyCenterTerrainEdit(settings, center, "water", null));
        assertSame(water, settings.edits.centerEdits.get(center.index));
    }

    @Test
    void landStrokeAssignsMissingRegionThenPreservesExistingLand()
    {
        MapSettings settings = new MapSettings();
        Center center = new Center();
        center.index = 1;
        settings.edits.centerEdits.put(center.index, new CenterEdit(center.index, true, false, null, null, null));

        assertTrue(applyCenterTerrainEdit(settings, center, "land", 8));
        CenterEdit land = settings.edits.centerEdits.get(center.index);
        assertEquals(new CenterEdit(center.index, false, false, 8, null, null), land);
        assertFalse(applyCenterTerrainEdit(settings, center, "land", 9));
        assertSame(land, settings.edits.centerEdits.get(center.index));
    }

    @Test
    void missingCenterEditIsInitializedEvenIfTerrainMatches()
    {
        MapSettings settings = new MapSettings();
        Center center = new Center();
        center.index = 5;
        center.isWater = true;
        assertTrue(applyCenterTerrainEdit(settings, center, "water", null));
        assertFalse(applyCenterTerrainEdit(settings, center, "water", null));
    }
}
