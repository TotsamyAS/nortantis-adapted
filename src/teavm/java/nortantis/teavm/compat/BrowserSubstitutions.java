package nortantis.teavm.compat;

import org.teavm.extension.Autoregistered;
import org.teavm.extension.spi.substitution.SubstitutionPolicy;
import org.teavm.extension.spi.substitution.SubstitutionSink;

/** Compile-time platform substitutions. JVM code and Nortantis algorithms remain unchanged. */
@Autoregistered
public final class BrowserSubstitutions implements SubstitutionPolicy, org.teavm.extension.spi.resources.ResourcesPolicy
{
    @Override public String[] supplyResources(java.util.Collection<? extends String> classes) {
        return new String[] {"nortantis/swing/translation/messages.properties"};
    }
    @Override public void contribute(SubstitutionSink sink)
    {
        sink.substitutePackage("org.visnow.jlargearrays", "nortantis.teavm.compat.arrays");
        sink.selectClasses(name -> name.equals("nortantis.util.ThreadHelper"))
            .replacePackage("nortantis.util", "nortantis.teavm.compat");
        sink.selectClasses(name -> name.equals("java.util.concurrent.Future"))
            .replacePackage("java.util.concurrent", "nortantis.teavm.compat");
    }
}
