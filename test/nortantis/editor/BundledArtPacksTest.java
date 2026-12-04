package nortantis.editor;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import nortantis.ImageCache;
import nortantis.ArtProfileVegetation;
import nortantis.Biome;
import nortantis.MapSettings;
import nortantis.platform.PlatformFactory;
import nortantis.platform.awt.AwtFactory;
import nortantis.util.Assets;
import org.json.simple.JSONArray;
import org.json.simple.JSONObject;
import org.json.simple.parser.JSONParser;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.*;

class BundledArtPacksTest
{
    @BeforeAll
    static void initializePlatform()
    {
        PlatformFactory.setInstance(new AwtFactory());
    }

    @Test
    void fantasyFamiliesKeepReliefAndCityChoicesIndependent()
    {
        assertTrue(ArtProfileVegetation.allowsRelief("east", "do-chinese-ink"));
        assertTrue(ArtProfileVegetation.allowsCities("east", "do-japanese"));
        assertFalse(ArtProfileVegetation.allowsCities("east", "do-engraving"));
        assertTrue(ArtProfileVegetation.allowsCities("west", "do-engraving"));
        assertFalse(ArtProfileVegetation.allowsRelief("west", "do-engraving"));
        assertEquals(List.of("do-japanese", "do-sketch", "do-symbols"), ArtProfileVegetation.vegetationPacks("east", "do-chinese-wash"));
        assertEquals("bamboo", ArtProfileVegetation.groupFor("do-japanese", Biome.TROPICAL_RAIN_FOREST));
        assertNull(ArtProfileVegetation.groupFor("do-japanese", Biome.GRASSLAND));
        assertEquals("acacia", ArtProfileVegetation.groupFor("do-sketch", Biome.GRASSLAND));
        assertEquals("cacti", ArtProfileVegetation.groupFor("do-symbols", Biome.SUBTROPICAL_DESERT));
        assertNull(ArtProfileVegetation.groupFor("do-japanese", Biome.TUNDRA));
    }

    @Test
    void packagedCatalogIncludesOtherStylesWithoutChangingMapStyle() throws Exception
    {
        String manifest = """
                assets/installed art pack/\tD
                assets/installed art pack/cities/\tD
                assets/installed art pack/cities/settlements/\tD
                assets/installed art pack/cities/settlements/castle width=32.png\tF
                assets/expanded art packs/do-japanese/\tD
                assets/expanded art packs/do-japanese/cities/\tD
                assets/expanded art packs/do-japanese/cities/settlements/\tD
                assets/expanded art packs/do-japanese/cities/settlements/temple width=32.png\tF
                assets/expanded art packs/do-sketch/\tD
                assets/expanded art packs/do-sketch/trees/\tD
                assets/expanded art packs/do-sketch/trees/pine/\tD
                assets/expanded art packs/do-sketch/trees/pine/pine 1 height=20.png\tF
                """;
        Assets.setAssetInputStreamProvider(path -> {
            if (path.equals("assets/manifest.txt")) return new ByteArrayInputStream(manifest.getBytes(StandardCharsets.UTF_8));
            throw new IOException("Catalog enumeration must not decode image resources: " + path);
        });
        ImageCache.clear();
        try
        {
            assertEquals(List.of("nortantis", "do-sketch", "do-japanese"), Assets.listBundledArtPacks());
            assertTrue(Assets.artPackExists("do-japanese", null));
            assertFalse(Assets.artPackExists("do-symbols", null));
            MapSettings settings = new MapSettings();
            settings.artPack = Assets.installedArtPack;
            JSONObject catalog = (JSONObject) new JSONParser().parse(EditorCommands.iconAssetsJson(settings));
            JSONArray packs = (JSONArray) catalog.get("packs");
            assertEquals(3, packs.size());
            JSONObject japanese = (JSONObject) packs.get(2);
            assertEquals("do-japanese", japanese.get("artPack"));
            JSONArray types = (JSONArray) japanese.get("types");
            JSONObject cities = null;
            for (Object value : types)
            {
                JSONObject type = (JSONObject) value;
                if ("cities".equals(type.get("type"))) cities = type;
            }
            assertNotNull(cities);
            JSONObject group = (JSONObject) ((JSONArray) cities.get("groups")).get(0);
            assertEquals("settlements", group.get("id"));
            assertEquals(List.of("temple"), group.get("icons"));
            JSONObject edit = (JSONObject) new JSONParser().parse("""
                    {"iconKind":"cities","artPack":"do-japanese","groupId":"settlements","iconName":"temple"}
                    """);
            CenterIcon icon = EditorCommands.readCenterIcon(settings, edit);
            assertEquals("do-japanese", icon.artPack);
            assertEquals("temple", icon.iconName);
            assertEquals(Assets.installedArtPack, settings.artPack);
        }
        finally
        {
            Assets.setAssetInputStreamProvider(null);
            ImageCache.clear();
        }
    }
}
