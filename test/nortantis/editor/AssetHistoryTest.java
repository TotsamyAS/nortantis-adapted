package nortantis.editor;

import nortantis.FreeIconCollection;
import nortantis.IconType;
import nortantis.MapSettings;
import nortantis.geom.Point;
import nortantis.platform.PlatformFactory;
import nortantis.platform.awt.AwtFactory;
import org.json.simple.JSONObject;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

class AssetHistoryTest
{
    @BeforeAll
    static void initializePlatform()
    {
        PlatformFactory.setInstance(new AwtFactory());
    }

    private static FreeIcon icon(IconType type, int variant, Integer anchor)
    {
        return new FreeIcon(new Point(10, 20), 1.0, type, "do-sketch", "relief", variant, null, anchor,
                0.0, null, null, false, false, 1.0);
    }

    @Test
    void replacementAndEraseAreDetectedInBothHistoryDirections()
    {
        FreeIcon oldMountain = icon(IconType.mountains, 0, 3);
        FreeIcon newMountain = icon(IconType.mountains, 1, 3);
        FreeIcon tree = icon(IconType.trees, 0, 7);
        FreeIconCollection before = new FreeIconCollection();
        before.addOrReplace(oldMountain);
        before.addOrReplace(tree);
        FreeIconCollection after = new FreeIconCollection(before);
        after.addOrReplace(newMountain);
        after.clearTrees(7);
        for (List<FreeIcon> delta : List.of(EditorCommands.changedHistoryIcons(before, after), EditorCommands.changedHistoryIcons(after, before)))
        {
            assertEquals(3, delta.size());
            assertTrue(delta.containsAll(List.of(oldMountain, newMountain, tree)));
        }
        assertTrue(EditorCommands.changedHistoryIcons(before, new FreeIconCollection(before)).isEmpty());
    }

    @Test
    void groupedFreeIconEditsHaveUndoAndRedoSnapshotsEvenWhenCentersDoNotChange()
    {
        MapSettings settings = new MapSettings();
        EditorCommands.EditorSession session = new EditorCommands.EditorSession(settings, null, null, null);
        JSONObject command = new JSONObject();
        command.put("historyGroup", "stroke-1");
        MapSettings before = session.prepareHistory(command);
        settings.edits.freeIcons.addOrReplace(icon(IconType.mountains, 0, 3));
        session.commitHistory(before, command);
        assertTrue(session.canUndo());
        assertNull(session.prepareHistory(command));
        settings.edits.freeIcons.addOrReplace(icon(IconType.trees, 0, 4));
        MapSettings target = session.historyTarget("undo");
        assertEquals(settings.edits.centerEdits, target.edits.centerEdits);
        assertEquals(2, EditorCommands.changedHistoryIcons(settings.edits.freeIcons, target.edits.freeIcons).size());
        session.completeHistory("undo", settings);
        session.settings = target;
        assertFalse(session.canUndo());
        assertTrue(session.canRedo());
        assertEquals(2, EditorCommands.changedHistoryIcons(target.edits.freeIcons, session.historyTarget("redo").edits.freeIcons).size());
    }

    @Test
    void coincidentUnanchoredIconsWithDifferentMultiplicityAreDetected()
    {
        FreeIcon icon = icon(IconType.decorations, 0, null);
        FreeIconCollection before = new FreeIconCollection();
        before.addOrReplace(icon);
        FreeIconCollection after = new FreeIconCollection(before);
        after.addOrReplace(icon);
        assertEquals(List.of(icon), EditorCommands.changedHistoryIcons(before, after));
    }
}
