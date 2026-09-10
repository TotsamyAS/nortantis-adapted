package nortantis.teavm.compat;

import java.io.File;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.Collections;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;

/** Equivalent Java API calls for operations absent from TeaVM's class library. */
public final class BrowserJava
{
    private static java.util.Properties messages;
    public static String translate(String key) {
        if(messages==null) {
            messages=new java.util.Properties();
            try(var input=BrowserJava.class.getResourceAsStream("/nortantis/swing/translation/messages.properties")) {
                if(input!=null) messages.load(new java.io.InputStreamReader(input,java.nio.charset.StandardCharsets.UTF_8));
            } catch(java.io.IOException e) { throw new IllegalStateException("Unable to read bundled messages",e); }
        }
        return messages.getProperty(key,key);
    }
    public static String translate(String key,Object... args) {
        String pattern=translate(key);
        try { return java.text.MessageFormat.format(pattern,args); }
        catch(IllegalArgumentException e) { return pattern; }
    }
    @SuppressWarnings("deprecation")
    public static java.util.Locale locale(String language) { return new java.util.Locale(language); }
    public static Path toPath(File file) { return Paths.get(file.getPath()); }
    public static Set<Object> newKeySet() { return Collections.newSetFromMap(new ConcurrentHashMap<>()); }
    public static boolean isRunningFromJar() { return false; }
    // Browsers do not expose a JVM heap limit. MapCreator is explicitly put in low-memory mode.
    public static long maxMemory(Runtime runtime) { return Long.MAX_VALUE; }
    public static java.io.Serializable deepCopy(java.io.Serializable value)
    {
        if(value == null) return null;
        if(value instanceof nortantis.MapSettings settings) {
            // MapSettings.deepCopyExceptEdits temporarily clears edits before calling this adapter.
            // The file parser requires an edits object even for a settings-only copy.
            var originalEdits = settings.edits;
            String originalVersion = settings.version;
            try {
                if(originalEdits == null) settings.edits = new nortantis.swing.MapEdits();
                var copy = nortantis.MapSettings.fromJsonWithoutPostLoadConversions(settings.toJsonString());
                if(originalEdits == null) copy.edits = null;
                copy.version = originalVersion;
                return copy;
            } finally {
                settings.edits = originalEdits;
                settings.version = originalVersion;
            }
        }
        throw new IllegalArgumentException("No browser serialization adapter for " + value.getClass().getName());
    }
}
