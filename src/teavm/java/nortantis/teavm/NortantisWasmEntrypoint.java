package nortantis.teavm;

import java.nio.charset.StandardCharsets;

import org.teavm.jso.JSExport;

import nortantis.MapSettings;
import nortantis.platform.PlatformFactory;
import nortantis.teavm.platform.WasmPlatformFactory;

/**
 * TeaVM/Wasm GC entry point used by nortantis-wasm-worker.js.
 *
 * Keep this layer deliberately thin: it owns browser-runtime state and exposes original Java core methods.
 * Complex Nortantis algorithms remain in the existing Java classes and are made reachable from TeaVM here.
 */
public final class NortantisWasmEntrypoint
{
	private static MapSettings currentSettings;
	private static byte[] currentProjectBytes;
	private static boolean initialized;

	private NortantisWasmEntrypoint()
	{
	}

	public static void main(String[] args)
	{
		initialize();
	}

	private static void initialize()
	{
		if (initialized)
		{
			return;
		}
		PlatformFactory.setInstance(new WasmPlatformFactory());
		initialized = true;
	}

	@JSExport
	public static String probe()
	{
		initialize();
		return "{\"runtime\":\"teavm-wasm-gc\",\"projectValidation\":true,\"projectRoundTrip\":\"opaque-bytes\",\"generate\":false,\"render\":false,\"edit\":false,\"transport\":\"typed-array\"}";
	}

	@JSExport
	public static boolean openProject(byte[] projectBytes)
	{
		initialize();
		if (projectBytes == null || projectBytes.length == 0)
		{
			throw new IllegalArgumentException("Empty Nortantis project");
		}
		currentSettings = MapSettings.fromJsonWithoutPostLoadConversions(new String(projectBytes, StandardCharsets.UTF_8));
		currentProjectBytes = copyBytes(projectBytes);
		return true;
	}

	@JSExport
	public static byte[] currentProject()
	{
		initialize();
		if (currentSettings == null || currentProjectBytes == null)
		{
			throw new IllegalStateException("No Nortantis project is open in the Wasm runtime");
		}
		return copyBytes(currentProjectBytes);
	}

	private static byte[] copyBytes(byte[] source)
	{
		byte[] copy = new byte[source.length];
		System.arraycopy(source, 0, copy, 0, source.length);
		return copy;
	}

	/*
	 * Generation/render exports intentionally stay out of the TeaVM reachability graph until their
	 * browser platform dependencies are migrated. Keeping them exported here pulled JVM-only code
	 * (JTransforms/jlargearrays Unsafe, java.util.concurrent executors, filesystem APIs, etc.) into
	 * every Wasm build even though the Worker already advertises render/edit as unavailable and
	 * falls back to JavaRESTSERVER.
	 *
	 * The original Java algorithms remain untouched. Re-enable exports incrementally as the Java
	 * platform/resource implementations become TeaVM-compatible.
	 */
}
