package nortantis.teavm.compat;

import java.io.File;
import java.nio.file.Path;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.teavm.model.*;
import org.teavm.model.instructions.*;
import org.teavm.vm.spi.TeaVMPlugin;
import org.teavm.vm.spi.TeaVMHost;

/** Narrow call-site adaptations; does not rewrite drawing or map algorithms. */
public final class BrowserJavaPlugin implements TeaVMPlugin
{
    @Override public void install(TeaVMHost host)
    {
        host.add((ClassHolderTransformer)(cls, context) -> {
            if(!cls.getName().startsWith("nortantis.") || cls.getName().startsWith("nortantis.teavm.compat.")) return;
            for(MethodHolder method : cls.getMethods()) {
                Program program=method.getProgram();
                if(program==null) continue;
                for(int i=0;i<program.basicBlockCount();i++) for(Instruction instruction : program.basicBlockAt(i)) {
                    if(!(instruction instanceof InvokeInstruction call)) continue;
                    MethodReference ref=call.getMethod();
                    if(ref.getClassName().equals("nortantis.swing.translation.Translation") && ref.getName().equals("get")) {
                        call.setMethod(new MethodReference(BrowserJava.class.getName(),"translate",ref.getSignature()));
                    } else if(ref.getClassName().equals("nortantis.util.Helper") && ref.getName().equals("deepCopy")) {
                        call.setMethod(new MethodReference(BrowserJava.class,"deepCopy",java.io.Serializable.class,java.io.Serializable.class));
                    } else if(ref.getClassName().equals("java.io.File") && ref.getName().equals("toPath")) {
                        call.setArguments(call.getInstance()); call.setInstance(null); call.setType(InvocationType.SPECIAL);
                        call.setMethod(new MethodReference(BrowserJava.class,"toPath",File.class,Path.class));
                    } else if(ref.getClassName().equals("java.lang.Runtime") && ref.getName().equals("maxMemory")) {
                        call.setArguments(call.getInstance()); call.setInstance(null); call.setType(InvocationType.SPECIAL);
                        call.setMethod(new MethodReference(BrowserJava.class,"maxMemory",Runtime.class,long.class));
                    } else if(ref.getClassName().equals("java.util.Locale") && ref.getName().equals("of") && ref.parameterCount()==1) {
                        call.setMethod(new MethodReference(BrowserJava.class,"locale",String.class,Locale.class));
                    } else if(ref.getClassName().equals("java.util.concurrent.ConcurrentHashMap") && ref.getName().equals("newKeySet") && ref.parameterCount()==0) {
                        call.setMethod(new MethodReference(BrowserJava.class,"newKeySet",Set.class));
                    } else if(ref.getName().equals("keySet") && ref.parameterCount()==0
                            && (ref.getClassName().equals("java.util.concurrent.ConcurrentHashMap")
                                || ref.getClassName().equals("nortantis.util.ConcurrentHashMapF"))) {
                        // JDK 21 emits the covariant KeySetView return type, absent from TeaVM 0.15.
                        // Dispatch through Map to retain the live key view without changing core code.
                        call.setMethod(new MethodReference(Map.class,"keySet",Set.class));
                        call.setType(InvocationType.VIRTUAL);
                    } else if(ref.getClassName().equals("java.util.concurrent.ConcurrentHashMap$KeySetView")) {
                        // Chained calls (notably FreeIconCollection's keySet().equals()) use this owner too.
                        call.setMethod(new MethodReference(Set.class.getName(),ref.getName(),ref.getSignature()));
                        call.setType(InvocationType.VIRTUAL);
                    } else if(ref.getClassName().equals("nortantis.util.Assets") && ref.getName().equals("isRunningFromJar")) {
                        call.setMethod(new MethodReference(BrowserJava.class,"isRunningFromJar",boolean.class));
                    }
                }
            }
        });
    }
}
