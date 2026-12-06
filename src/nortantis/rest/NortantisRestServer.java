package nortantis.rest;

import static nortantis.editor.EditorCommands.*;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import nortantis.ImageCache;
import nortantis.ImageAndMasks;
import nortantis.Background;
import nortantis.BorderPosition;
import nortantis.IconType;
import nortantis.IconDrawer;
import nortantis.GraphRiver;
import nortantis.LandShape;
import nortantis.MapCreator;
import nortantis.MapSettings;
import nortantis.MapText;
import nortantis.NameCreator;
import nortantis.NameLanguagePack;
import nortantis.Region;
import nortantis.SettingsGenerator;
import nortantis.TextDrawer;
import nortantis.TextType;
import nortantis.WorldGraph;
import nortantis.editor.CenterEdit;
import nortantis.editor.EditorProjectFactory;
import nortantis.editor.CenterIcon;
import nortantis.editor.CenterIconType;
import nortantis.editor.CenterTrees;
import nortantis.editor.MapParts;
import nortantis.editor.RegionBoundary;
import nortantis.editor.RegionEdit;
import nortantis.editor.River;
import nortantis.editor.RiverPathNode;
import nortantis.editor.Road;
import nortantis.editor.RoadPathNode;
import nortantis.editor.TerrainDeltaCodec;
import nortantis.geom.Dimension;
import nortantis.geom.IntRectangle;
import nortantis.geom.Point;
import nortantis.geom.RotatedRectangle;
import nortantis.graph.voronoi.Center;
import nortantis.graph.voronoi.Corner;
import nortantis.graph.voronoi.Edge;
import nortantis.platform.Image;
import nortantis.platform.Font;
import nortantis.platform.FontStyle;
import nortantis.platform.Color;
import nortantis.platform.ImageHelper;
import nortantis.platform.PlatformFactory;
import nortantis.platform.awt.AwtFactory;
import nortantis.swing.MapEdits;
import nortantis.swing.translation.Translation;
import nortantis.util.GeometryHelper;
import org.json.simple.JSONArray;
import org.json.simple.JSONObject;
import org.json.simple.parser.JSONParser;
import org.imgscalr.Scalr.Method;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.InputStreamReader;
import java.net.InetSocketAddress;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.PriorityQueue;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;

public class NortantisRestServer
{
	private static final String BRUSH_LOG_PREFIX = "[nortantis-brush-service]";
	private static final String BORDERS_LOG_PREFIX = "[nortantis-borders-service]";
	private static final String REGION_PAINT_LOG_PREFIX = "[nortantis-region-paint-service]";
	private static final String TEXT_LOG_PREFIX = "[nortantis-text-service]";
	private static final String ICONS_LOG_PREFIX = "[nortantis-icons-service]";
	private static final String FORESTS_LOG_PREFIX = "[nortantis-forests-service]";
	private static final String ROADS_LOG_PREFIX = "[nortantis-roads-service]";
	private static final String RIVERS_LOG_PREFIX = "[nortantis-rivers-service]";
	private static final String GENERATION_LOG_PREFIX = "[nortantis-generation-service]";
	private static final String PROJECTS_LOG_PREFIX = "[nortantis-projects-service]";
	private static final String SAVE_EXPORT_LOG_PREFIX = "[nortantis-save-export-service]";
	private static final String ASSETS_LOG_PREFIX = "[nortantis-assets-service]";
	private static final String TOPOLOGY_LOG_PREFIX = "[nortantis-topology-service]";
	private static final String OPTIMISTIC_RENDER_LOG_PREFIX = "[nortantis-optimistic-render]";
	private static final String GESTURE_BATCH_LOG_PREFIX = "[nortantis-gesture-batch]";
	private static final String PATCH_PIPELINE_LOG_PREFIX = "[nortantis-patch-pipeline]";
	private static final ConcurrentHashMap<String, Boolean> SERVICE_LOGGING = new ConcurrentHashMap<>();
	private static final ConcurrentHashMap<String, EditorSession> EDITOR_SESSIONS = new ConcurrentHashMap<>();
	private static final double DEFAULT_BROWSER_RESOLUTION_PERCENT = 82.0;
	private static final String EDITOR_ASSET_BASE = editorAssetBase();
	private static double browserResolutionPercent = DEFAULT_BROWSER_RESOLUTION_PERCENT;

	public static void main(String[] args) throws IOException
	{
		System.setProperty("java.awt.headless", "true");
		PlatformFactory.setInstance(new AwtFactory());
		Translation.initialize();
		loadServiceConfig();
		nortantis.util.Logger.setInfoLoggingEnabled(isServiceLoggingEnabled("ENGINE_LOGGING"));
        setDiagnostics(new Diagnostics() {
            public boolean enabled(String category) { return isServiceLoggingEnabled(category + "_LOGGING"); }
            public void log(String category,String event,Object... values) {
                for(ToolLog tool : ToolLog.values()) if(tool.configKey.equals(category + "_LOGGING")) {
                    writeToolLog(tool.prefix,event,values); return;
                }
            }
        });

		int port = Integer.parseInt(System.getenv().getOrDefault("NORTANTIS_REST_PORT", "8091"));
		HttpServer server = HttpServer.create(new InetSocketAddress(port), 0);
		server.createContext("/editor", NortantisRestServer::editor);
		server.createContext("/health", NortantisRestServer::health);
		server.createContext("/api/editor/session/open-stream", NortantisRestServer::editorSessionOpenStream);
		server.createContext("/api/editor/session/project", NortantisRestServer::editorSessionProject);
		server.createContext("/api/editor/session/generate-stream", NortantisRestServer::editorSessionGenerateStream);
		server.createContext("/api/projects/default", NortantisRestServer::defaultProject);
		server.createContext("/api/projects/export", NortantisRestServer::exportProject);
		server.start();
		System.out.println("Nortantis REST server listening on " + port);
	}

	private static String editorAssetBase()
	{
		try
		{
			Path artifact = Path.of(NortantisRestServer.class.getProtectionDomain().getCodeSource().getLocation().toURI());
			if (Files.isRegularFile(artifact))
			{
				MessageDigest digest = MessageDigest.getInstance("SHA-256");
				try (DigestInputStream stream = new DigestInputStream(Files.newInputStream(artifact), digest))
				{
					stream.transferTo(OutputStream.nullOutputStream());
				}
				return "/editor/v/" + HexFormat.of().formatHex(digest.digest());
			}
		}
		catch (IOException | URISyntaxException | NoSuchAlgorithmException ex)
		{
			System.err.println("[nortantis-assets-service] Could not version editor assets: " + ex.getMessage());
		}
		return "/editor";
	}

	private static void editor(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("GET"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		String path = exchange.getRequestURI().getPath();
		boolean versioned = path.startsWith("/editor/v/");
		if (versioned)
		{
			if (EDITOR_ASSET_BASE.equals("/editor") || !path.startsWith(EDITOR_ASSET_BASE + "/"))
			{
				send(exchange, 404, "application/json", "{\"ok\":false,\"error\":\"notFound\"}".getBytes(StandardCharsets.UTF_8));
				return;
			}
			path = "/editor" + path.substring(EDITOR_ASSET_BASE.length());
		}
		String resource;
		String contentType;
		if ("/editor".equals(path) || "/editor/".equals(path))
		{
			resource = "/nortantis/rest/editor/index.html";
			contentType = "text/html; charset=utf-8";
		}
		else if ("/editor/editor.css".equals(path))
		{
			resource = "/nortantis/rest/editor/editor.css";
			contentType = "text/css; charset=utf-8";
		}
		else if ("/editor/editor.js".equals(path))
		{
			resource = "/nortantis/rest/editor/editor.js";
			contentType = "text/javascript; charset=utf-8";
		}
		else if ("/editor/nortantis-wasm-worker.js".equals(path))
		{
			resource = "/nortantis/rest/editor/nortantis-wasm-worker.js";
			contentType = "text/javascript; charset=utf-8";
		}
		else if ("/editor/wasm/nortantis-editor.wasm".equals(path))
		{
			resource = "/nortantis/rest/editor/wasm/nortantis-editor.wasm";
			contentType = "application/wasm";
		}
		else if ("/editor/wasm/nortantis-editor.wasm-runtime.js".equals(path))
		{
			resource = "/nortantis/rest/editor/wasm/nortantis-editor.wasm-runtime.js";
			contentType = "text/javascript; charset=utf-8";
		}
		else if ("/editor/wasm/nortantis-editor.wasm-deobfuscator.wasm".equals(path))
		{
			resource = "/nortantis/rest/editor/wasm/nortantis-editor.wasm-deobfuscator.wasm";
			contentType = "application/wasm";
		}
		else if ("/editor/wasm/nortantis-editor.wasm.map".equals(path))
		{
			resource = "/nortantis/rest/editor/wasm/nortantis-editor.wasm.map";
			contentType = "application/json; charset=utf-8";
		}
		else if ("/editor/wasm/nortantis-editor.wasm.teadbg".equals(path))
		{
			resource = "/nortantis/rest/editor/wasm/nortantis-editor.wasm.teadbg";
			contentType = "application/octet-stream";
		}
		else if ("/editor/loadscreen_small.png".equals(path))
		{
			resource = "/nortantis/rest/editor/loadscreen_small.png";
			contentType = "image/png";
		}
		else if (path.matches("^/editor/i18n/[a-z]{2}(?:-[a-z0-9]{2,8})*\\.json$"))
		{
			resource = "/nortantis/rest/editor" + path.substring("/editor".length());
			contentType = "application/json; charset=utf-8";
		}
		else if (path.startsWith("/editor/assets/") && !path.contains("\\")
				&& java.util.Arrays.stream(path.split("/", -1)).noneMatch(part -> part.equals("..") || part.equals(".")))
		{
			resource = path.substring("/editor".length());
			contentType = path.endsWith(".png") ? "image/png" : "application/octet-stream";
		}
		else
		{
			send(exchange, 404, "application/json", "{\"ok\":false,\"error\":\"notFound\"}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		try (InputStream input = NortantisRestServer.class.getResourceAsStream(resource))
		{
			if (input == null)
			{
				send(exchange, 500, "application/json", "{\"ok\":false,\"error\":\"editorAssetMissing\"}".getBytes(StandardCharsets.UTF_8));
				return;
			}
			byte[] body = input.readAllBytes();
			boolean editorShell = contentType.startsWith("text/html");
			if (editorShell)
			{
				body = new String(body, StandardCharsets.UTF_8)
						.replace("__EDITOR_ASSET_BASE__", EDITOR_ASSET_BASE)
						.replace("__BROWSER_RESOLUTION_PERCENT__", Double.toString(browserResolutionPercent))
						.replace("__EDITOR_LOGGING__", clientLoggingJson())
						.getBytes(StandardCharsets.UTF_8);
			}
			exchange.getResponseHeaders().set("Cache-Control", versioned && !editorShell ? "public, max-age=31536000, immutable" : "no-store");
			send(exchange, 200, contentType, body);
		}
	}

	private static void editorSessionOpenStream(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		JSONObject input;
		String sessionId;
		String projectBase64;
		try
		{
			input = readJsonBody(exchange);
			sessionId = input.get("sessionId") instanceof String ? ((String) input.get("sessionId")).trim() : "";
			projectBase64 = input.get("projectBase64") instanceof String ? (String) input.get("projectBase64") : "";
			if (sessionId.isEmpty() || projectBase64.isBlank())
			{
				throw new IllegalArgumentException("Missing session");
			}
		}
		catch (Exception ex)
		{
			send(exchange, 400, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
			return;
		}

		exchange.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
		exchange.getResponseHeaders().set("Cache-Control", "no-store");
		exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
		exchange.sendResponseHeaders(200, 0);
		long startedAt = System.nanoTime();
		try (OutputStream output = exchange.getResponseBody())
		{
			SseEmitter emitter = new SseEmitter(output);
			try
			{
				byte[] projectBytes = Base64.getDecoder().decode(projectBase64);
				if (isToolLoggingEnabled(ToolLog.PROJECTS))
				{
					toolLog(ToolLog.PROJECTS, "session-open-stream:start", "sessionId", sessionId, "projectBytes", projectBytes.length);
				}
				MapSettings settings = MapSettings.fromJson(new String(projectBytes, StandardCharsets.UTF_8));
				ensureEdits(settings);
				double projectResolution = settings.resolution;
				settings.resolution = browserResolution(settings, projectResolution);
				String browserProjectBase64 = Base64.getEncoder().encodeToString(settings.toJsonString().getBytes(StandardCharsets.UTF_8));
				emitter.send("result", "{\"projectBase64\":\"" + browserProjectBase64 + "\",\"projectResolution\":" + projectResolution
						+ ",\"browserResolution\":" + settings.resolution + ",\"metadata\":{\"logging\":" + clientLoggingJson() + "}}");
				emitter.send("done", "{}");
				if (isToolLoggingEnabled(ToolLog.PROJECTS))
				{
					toolLog(ToolLog.PROJECTS, "session-open-stream:success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt));
				}
			}
			catch (Exception ex)
			{
				if (isToolLoggingEnabled(ToolLog.PROJECTS))
				{
					toolLog(ToolLog.PROJECTS, "session-open-stream:error", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "error", ex.toString());
				}
				emitter.send("error", "{\"error\":\"" + escape(ex.getMessage()) + "\"}");
			}
		}
	}

	private static void editorSessionProject(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		Path project = Files.createTempFile("nortantis-editor-project-", MapSettings.fileExtensionWithDot);
		long startedAt = System.nanoTime();
		String operationId = "untracked";
		try
		{
			JSONObject input = readJsonBody(exchange);
			operationId = normalizeOperationId(input.get("operationId"));
			String sessionId = (String) input.get("sessionId");
			if (isToolLoggingEnabled(ToolLog.SAVE_EXPORT))
			{
				toolLog(ToolLog.SAVE_EXPORT, "serialize:start", "operationId", operationId, "projectId", sessionId);
			}
			EditorSession session = sessionId == null ? null : EDITOR_SESSIONS.get(sessionId);
			if (session == null)
			{
				throw new IllegalArgumentException("Missing editor session");
			}
			synchronized (session)
			{
				session.settings.writeToFile(project.toString());
			}
			String result = "{\"ok\":true,\"projectBase64\":\"" + Base64.getEncoder().encodeToString(Files.readAllBytes(project)) + "\",\"metadata\":" + sessionMetadataJson(session) + "}";
			if (isToolLoggingEnabled(ToolLog.SAVE_EXPORT))
			{
				toolLog(ToolLog.SAVE_EXPORT, "serialize:success", "operationId", operationId, "projectId", sessionId, "durationMs", elapsedMs(startedAt), "projectBytes", Files.size(project));
			}
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (isToolLoggingEnabled(ToolLog.SAVE_EXPORT))
			{
				toolLog(ToolLog.SAVE_EXPORT, "serialize:error", "operationId", operationId, "durationMs", elapsedMs(startedAt), "errorType", ex.getClass().getSimpleName());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
		finally
		{
			Files.deleteIfExists(project);
		}
	}

	private static void editorSessionHistory(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		try
		{
			JSONObject input = readJsonBody(exchange);
			String sessionId = input.get("sessionId") instanceof String ? ((String) input.get("sessionId")).trim() : "";
			String action = input.get("action") instanceof String ? ((String) input.get("action")).trim() : "";
			EditorSession session = EDITOR_SESSIONS.get(sessionId);
			if (session == null || !("undo".equals(action) || "redo".equals(action)))
			{
				throw new IllegalArgumentException("Invalid editor history request");
			}
			boolean changed;
			synchronized (session)
			{
				changed = restoreEditorHistory(session, action);
			}
			String result = "{\"ok\":true,\"changed\":" + changed
					+ ",\"canUndo\":" + session.canUndo()
					+ ",\"canRedo\":" + session.canRedo()
					+ ",\"previewBase64\":\"" + imageToBase64(session.map, ".png") + "\",\"metadata\":" + sessionMetadataJson(session) + "}";
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			send(exchange, 400, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
	}

	private static void editorSessionTopology(HttpExchange exchange) throws IOException
	{
		long startedAt = System.nanoTime();
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		try
		{
			JSONObject input = readJsonBody(exchange);
			String sessionId = input.get("sessionId") instanceof String ? ((String) input.get("sessionId")).trim() : "";
			EditorSession session = EDITOR_SESSIONS.get(sessionId);
			if (session == null)
			{
				throw new IllegalArgumentException("Missing editor session");
			}
			String result;
			synchronized (session)
			{
				StringBuilder topology = new StringBuilder("{\"ok\":true,\"sessionReady\":true,\"metadata\":");
				topology.append(sessionMetadataJson(session));
				topology.append(",\"polygons\":");
				appendPolygonsJson(topology, new HashSet<>(session.mapParts.graph.centers), session, true);
				topology.append("}");
				result = topology.toString();
			}
			if (isToolLoggingEnabled(ToolLog.TOPOLOGY))
			{
				toolLog(ToolLog.TOPOLOGY, "response:success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "centerCount", session.mapParts.graph.centers.size(), "responseChars", result.length());
			}
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (isToolLoggingEnabled(ToolLog.TOPOLOGY))
			{
				toolLog(ToolLog.TOPOLOGY, "response:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 400, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
	}

	private static void editorSessionPathPreview(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		try
		{
			JSONObject input = readJsonBody(exchange);
			String sessionId = input.get("sessionId") instanceof String ? ((String) input.get("sessionId")).trim() : "";
			JSONObject command = input.get("command") instanceof JSONObject ? (JSONObject) input.get("command") : null;
			EditorSession session = EDITOR_SESSIONS.get(sessionId);
			if (session == null || command == null)
			{
				throw new IllegalArgumentException("Invalid path preview request");
			}
			String result;
			synchronized (session)
			{
				List<Point> inputLine = readLineGraphPoints(session.settings, command, true, borderPadding(session));
				String type = command.get("type") instanceof String ? (String) command.get("type") : "";
				if ("region.islands.lasso".equals(type))
				{
					List<Point> closedLasso = closePolygon(inputLine);
					Set<Center> selected = selectLandComponentsFullyInsideLasso(session.settings, session.mapParts.graph, closedLasso);
					result = pathPreviewJson(closedLasso, selected, session);
				}
				else
				{
				double radius = command.get("radius") instanceof Number
						? ((Number) command.get("radius")).doubleValue() * (session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution)
						: Math.max(8.0, averageNeighborDistance(session.mapParts.graph) * 0.5);
				List<Point> previewLine = inputLine;
				if (type.startsWith("region.boundary"))
				{
					SnappedBoundary snapped = snapBoundaryToRegionEdges(session.settings, session.mapParts.graph, inputLine, radius);
					if (snapped != null && !snapped.points().isEmpty())
					{
						previewLine = snapped.points();
					}
				}
				else if (type.startsWith("river."))
				{
					SnappedPath snapped = snapLineToGraphEdges(session.mapParts.graph, inputLine, radius);
					if (snapped != null && !snapped.points().isEmpty())
					{
						previewLine = snapped.points();
					}
				}
				Set<Center> selected = centersNearBoundaryLine(session.settings, session.mapParts.graph, previewLine, Math.max(radius, averageNeighborDistance(session.mapParts.graph) * 0.65));
				result = pathPreviewJson(previewLine, selected, session);
				}
			}
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			send(exchange, 400, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
	}

	private static void editorSessionGenerateStream(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}

		JSONObject input;
		String sessionId;
		int size;
		long startedAt = System.nanoTime();
		try
		{
			input = readJsonBody(exchange);
			sessionId = input.get("sessionId") instanceof String ? ((String) input.get("sessionId")).trim() : "";
			if (sessionId.isEmpty() || !(input.get("size") instanceof Number requestedSize))
			{
				throw new IllegalArgumentException("Missing generation parameters");
			}
			size = requestedSize.intValue();
			if (!EditorProjectFactory.isSupportedEditorGenerationSize(size) || requestedSize.doubleValue() != size)
			{
				throw new IllegalArgumentException("Unsupported map size");
			}
		}
		catch (Exception ex)
		{
			send(exchange, 400, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
			return;
		}

		exchange.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
		exchange.getResponseHeaders().set("Cache-Control", "no-store");
		exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
		exchange.sendResponseHeaders(200, 0);
		Path project = Files.createTempFile("nortantis-editor-generate-", MapSettings.fileExtensionWithDot);
		try (OutputStream output = exchange.getResponseBody())
		{
			SseEmitter emitter = new SseEmitter(output);
			try
			{
				if (isToolLoggingEnabled(ToolLog.GENERATION))
				{
					toolLog(ToolLog.GENERATION, "start", "sessionId", sessionId, "size", size, "blank", Boolean.TRUE.equals(input.get("blank")));
				}
				MapSettings settings = EditorProjectFactory.generateSettings(input.get("artPack") instanceof String ? (String) input.get("artPack") : null,
						input.get("vegetationBiomes") instanceof String ? (String) input.get("vegetationBiomes") : null,
						input.get("fantasyStyle") instanceof String ? (String) input.get("fantasyStyle") : null,
						input.get("cityArtPack") instanceof String ? (String) input.get("cityArtPack") : null,
						input.get("cityGroup") instanceof String ? (String) input.get("cityGroup") : null,
						input.get("selectedReliefPacks") instanceof String ? (String) input.get("selectedReliefPacks") : null,
						input.get("selectedCityGroups") instanceof String ? (String) input.get("selectedCityGroups") : null,
						input.get("selectedMagicTypes") instanceof String ? (String) input.get("selectedMagicTypes") : null,
						input.get("randomMagicBiomes") instanceof Boolean ? (Boolean) input.get("randomMagicBiomes") : null,
						input.get("magicLocationCount") instanceof Number ? ((Number) input.get("magicLocationCount")).intValue() : null,
						input.get("magicLocationLabels") instanceof Boolean ? (Boolean) input.get("magicLocationLabels") : null);
				applyDefaultProjectOptions(settings, input);
				String title = input.get("name") instanceof String ? ((String) input.get("name")).trim() : "";
				if (!title.isBlank())
				{
					NameCreator.forcedTitle.set(title);
				}
				MapParts mapParts = new MapParts();
				fitResolutionToExactSquareSize(settings, size);
				Dimension maxDimensions = new Dimension(size, size);
				Image result = new MapCreator(message -> emitGenerationPhase(emitter, message)).createMap(settings, null, mapParts);
				if (result.getWidth() != size || result.getHeight() != size)
				{
					throw new IllegalStateException("Generated map size mismatch: " + result.getWidth() + "x" + result.getHeight());
				}
				storeEditorSession(sessionId, settings, mapParts, result, maxDimensions);
				settings.writeToFile(project.toString());
				EditorSession session = EDITOR_SESSIONS.get(sessionId);
				double projectResolution = settings.resolution;
				MapSettings browserSettings = settings.deepCopy();
				browserSettings.resolution = browserResolution(browserSettings, projectResolution);
				String browserProjectBase64 = Base64.getEncoder().encodeToString(browserSettings.toJsonString().getBytes(StandardCharsets.UTF_8));
				emitter.send("result", "{\"previewBase64\":\"" + imageToBase64(result, ".png") + "\",\"projectBase64\":\"" + browserProjectBase64 + "\",\"projectResolution\":"
						+ projectResolution + ",\"browserResolution\":" + browserSettings.resolution + ",\"metadata\":" + sessionMetadataJson(session) + "}");
				emitter.send("done", "{}");
				if (isToolLoggingEnabled(ToolLog.GENERATION))
				{
					toolLog(ToolLog.GENERATION, "success", "sessionId", sessionId, "size", size, "durationMs", elapsedMs(startedAt), "mapWidth", result.getWidth(), "mapHeight", result.getHeight());
				}
			}
			catch (Exception ex)
			{
				if (isToolLoggingEnabled(ToolLog.GENERATION))
				{
					toolLog(ToolLog.GENERATION, "error", "sessionId", sessionId, "size", size, "durationMs", elapsedMs(startedAt), "error", ex.toString());
				}
				emitter.send("error", "{\"error\":\"" + escape(ex.getMessage()) + "\"}");
			}
			finally
			{
				NameCreator.forcedTitle.remove();
			}
		}
		finally
		{
			Files.deleteIfExists(project);
		}
	}
	private static void health(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("GET"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		send(exchange, 200, "application/json", "{\"ok\":true}".getBytes());
	}

	private static void defaultProject(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path temp = Files.createTempFile("nortantis-default-", MapSettings.fileExtensionWithDot);
		try
		{
			JSONObject input = readJsonBody(exchange);
			MapSettings settings = EditorProjectFactory.generateSettings(input.get("artPack") instanceof String ? (String) input.get("artPack") : null,
						input.get("vegetationBiomes") instanceof String ? (String) input.get("vegetationBiomes") : null,
						input.get("fantasyStyle") instanceof String ? (String) input.get("fantasyStyle") : null,
						input.get("cityArtPack") instanceof String ? (String) input.get("cityArtPack") : null,
						input.get("cityGroup") instanceof String ? (String) input.get("cityGroup") : null,
						input.get("selectedReliefPacks") instanceof String ? (String) input.get("selectedReliefPacks") : null,
						input.get("selectedCityGroups") instanceof String ? (String) input.get("selectedCityGroups") : null,
						input.get("selectedMagicTypes") instanceof String ? (String) input.get("selectedMagicTypes") : null,
						input.get("randomMagicBiomes") instanceof Boolean ? (Boolean) input.get("randomMagicBiomes") : null,
						input.get("magicLocationCount") instanceof Number ? ((Number) input.get("magicLocationCount")).intValue() : null,
						input.get("magicLocationLabels") instanceof Boolean ? (Boolean) input.get("magicLocationLabels") : null);
			applyDefaultProjectOptions(settings, input);
			settings.writeToFile(temp.toString());
			send(exchange, 200, "application/octet-stream", Files.readAllBytes(temp));
		}
		catch (Exception ex)
		{
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes());
		}
		finally
		{
			Files.deleteIfExists(temp);
		}
	}

	private static JSONObject readJsonBody(HttpExchange exchange) throws Exception
	{
		byte[] body = exchange.getRequestBody().readAllBytes();
		if (body.length == 0)
		{
			return new JSONObject();
		}
		String text = new String(body, StandardCharsets.UTF_8).trim();
		if (text.isEmpty())
		{
			return new JSONObject();
		}
		return (JSONObject) new JSONParser().parse(text);
	}

	private static void applyDefaultProjectOptions(MapSettings settings, JSONObject input)
	{
		int size = readMapSize(input);
		boolean blank = Boolean.TRUE.equals(input.get("blank"));
		Object forestDensity = input.get("forestDensityPercent");
		if (forestDensity != null)
		{
			if (!(forestDensity instanceof Number)) throw new IllegalArgumentException("Forest density must be a number");
			settings.editorForestDensityPercent = EditorProjectFactory.validateForestDensity(((Number) forestDensity).doubleValue());
		}
		Object magicCount = input.get("magicLocationCount");
		if (magicCount != null)
		{
			if (!(magicCount instanceof Number)) throw new IllegalArgumentException("Magic location count must be a number");
			settings.editorMagicLocationCount = nortantis.ArtProfileMagicLocations.validateCount(((Number) magicCount).doubleValue());
		}
		if (input.get("selectedMagicTypes") instanceof String types) settings.editorMagicLocationTypes = nortantis.ArtProfileMagicLocations.validateSelection(types);
		if (input.get("randomMagicBiomes") instanceof Boolean randomMagicBiomes) settings.editorMagicLocationsRandomBiomes = randomMagicBiomes;
		if (input.get("magicLocationLabels") instanceof Boolean magicLocationLabels) settings.editorMagicLocationLabels = magicLocationLabels;
		Integer regionCount = null;
		Object value = input.get("regionCount");
		if (value != null)
		{
			if (!(value instanceof Number))
			{
				throw new IllegalArgumentException("regionCount must be a number");
			}
			double rawRegionCount = ((Number) value).doubleValue();
			if (!Double.isFinite(rawRegionCount) || rawRegionCount != Math.rint(rawRegionCount))
			{
				throw new IllegalArgumentException("regionCount must be an integer");
			}
			regionCount = (int) rawRegionCount;
		}
		EditorProjectFactory.applyDefaultProjectOptions(settings, size, blank, regionCount,
				input.get("locale") instanceof String ? (String) input.get("locale") : "ru");
	}

	private static int readMapSize(JSONObject input)
	{
		Object value = input.get("size");
		return EditorProjectFactory.normalizeMapSize(value instanceof Number ? ((Number) value).intValue() : 2048);
	}

	private static void fitResolutionToExactSquareSize(MapSettings settings, int targetSize)
	{
		EditorProjectFactory.fitResolutionToExactSquareSize(settings, targetSize);
	}

	private static void exportProject(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path project = Files.createTempFile("nortantis-project-", MapSettings.fileExtensionWithDot);
		ExportFormat exportFormat = readExportFormat(exchange);
		Dimension maxDimensions = readMaxDimensions(exchange);
		String sessionId = readSessionId(exchange);
		String operationId = normalizeOperationId(exchange.getRequestHeaders().getFirst("X-Nortantis-Operation-Id"));
		long startedAt = System.nanoTime();
		Path image = Files.createTempFile("nortantis-export-", exportFormat.extension);
		try
		{
			byte[] projectBytes = exchange.getRequestBody().readAllBytes();
			if (isToolLoggingEnabled(ToolLog.SAVE_EXPORT))
			{
				toolLog(ToolLog.SAVE_EXPORT, "render:start", "operationId", operationId, "format", exportFormat.extension.substring(1), "projectBytes", projectBytes.length);
			}
			Files.write(project, projectBytes);
			MapSettings settings = new MapSettings(project.toString());
			// An editor session retains its own render resolution; standalone exports match tiny-map preview quality.
			if (sessionId == null)
			{
				settings.resolution = nortantis.editor.EditorRenderQuality.exportResolution(settings);
			}
			ImageCache.clear();
			MapParts mapParts = sessionId == null ? null : new MapParts();
			Image result = new MapCreator().createMap(settings, maxDimensions, mapParts);
			if (sessionId != null)
			{
				storeEditorSession(sessionId, settings, mapParts, result, maxDimensions);
			}
			ImageHelper.getInstance().write(result, image.toString());
			ImageCache.clear();
			byte[] imageBytes = Files.readAllBytes(image);
			if (isToolLoggingEnabled(ToolLog.SAVE_EXPORT))
			{
				toolLog(ToolLog.SAVE_EXPORT, "render:success", "operationId", operationId, "format", exportFormat.extension.substring(1), "imageBytes", imageBytes.length,
						"width", result.getWidth(), "height", result.getHeight(), "durationMs", elapsedMs(startedAt));
			}
			send(exchange, 200, exportFormat.contentType, imageBytes);
		}
		catch (Exception ex)
		{
			if (isToolLoggingEnabled(ToolLog.SAVE_EXPORT))
			{
				toolLog(ToolLog.SAVE_EXPORT, "render:error", "operationId", operationId, "durationMs", elapsedMs(startedAt), "errorType", ex.getClass().getSimpleName());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes());
		}
		finally
		{
			NameCreator.forcedTitle.remove();
			Files.deleteIfExists(project);
			Files.deleteIfExists(image);
		}
	}


	private static void editProject(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path project = null;
		long startedAt = System.nanoTime();
		ToolLog commandLog = null;
		try
		{
			JSONObject input = (JSONObject) new JSONParser().parse(new InputStreamReader(exchange.getRequestBody(), StandardCharsets.UTF_8));
			String projectBase64 = (String) input.get("projectBase64");
			JSONObject command = (JSONObject) input.get("command");
			String sessionId = (String) input.get("sessionId");
			boolean omitProjectBytes = Boolean.TRUE.equals(input.get("omitProjectBytes"));
			commandLog = toolLogForCommand(command);
			if (isToolLoggingEnabled(commandLog))
			{
				toolLog(commandLog, "edit:start", "command", command, "payloadBase64Length", projectBase64 != null ? projectBase64.length() : 0, "sessionId", sessionId);
			}
			EditorSession existingSession = sessionId == null || sessionId.isBlank() ? null : EDITOR_SESSIONS.get(sessionId);
			MapSettings settings;
			if (projectBase64 != null && !projectBase64.isBlank())
			{
				project = Files.createTempFile("nortantis-edit-", MapSettings.fileExtensionWithDot);
				Files.write(project, Base64.getDecoder().decode(projectBase64));
				settings = new MapSettings(project.toString());
			}
			else if (existingSession != null && command != null && isIncrementalCommand(command))
			{
				settings = existingSession.settings;
			}
			else
			{
				throw new IllegalStateException("Missing project data and editor session");
			}
			String previewBase64 = null;
			IncrementalPreview previewPatch = null;
			EditorSession editSession = null;
			if (sessionId != null && !sessionId.isBlank() && command != null && isIncrementalCommand(command))
			{
				editSession = existingSession != null ? existingSession : getOrCreateEditorSession(sessionId, project, readMaxDimensions(input));
				MapSettings historyBefore = editSession.prepareHistory(command);
				if (isRegionColorCommand(command) && !editSession.settings.drawRegionColors)
				{
					editSession = applyFirstRegionPaint(sessionId, command, editSession);
					settings = editSession.settings;
					previewBase64 = readReturnPreview(input) ? imageToBase64(editSession.map, ".png") : null;
				}
				else
				{
					previewPatch = applyIncrementalEdit(settings, command, editSession, readReturnPreview(input));
				}
				editSession.commitHistory(historyBefore, command);
			}
			else
			{
				applyEditCommand(settings, command);
			}

			String serializedProjectBase64 = null;
			if (!omitProjectBytes)
			{
				if (project == null)
				{
					project = Files.createTempFile("nortantis-edit-", MapSettings.fileExtensionWithDot);
				}
				settings.writeToFile(project.toString());
				serializedProjectBase64 = Base64.getEncoder().encodeToString(Files.readAllBytes(project));
			}

			String result = "{\"ok\":true"
					+ (serializedProjectBase64 == null ? "" : ",\"projectBase64\":\"" + serializedProjectBase64 + "\"")
					+ (previewBase64 == null ? "" : ",\"previewBase64\":\"" + previewBase64 + "\"")
					+ (previewPatch == null ? "" : ",\"previewPatchBase64\":\"" + previewPatch.base64() + "\",\"previewPatch\":" + rectangleJson(previewPatch.bounds()))
					+ (editSession == null ? "" : ",\"metadata\":" + sessionMetadataJson(editSession)) + "}";
			if (isToolLoggingEnabled(commandLog))
			{
				toolLog(commandLog, "edit:success", "durationMs", elapsedMs(startedAt), "resultBase64Length", result.length(), "hasPreview", previewBase64 != null || previewPatch != null);
			}
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (isToolLoggingEnabled(commandLog))
			{
				toolLog(commandLog, "edit:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes());
		}
		finally
		{
			if (project != null)
			{
				Files.deleteIfExists(project);
			}
		}
	}


	private static void editorSessionTerrainDelta(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes(StandardCharsets.UTF_8));
			return;
		}
		long startedAt = System.nanoTime();
		try
		{
			String sessionId = exchange.getRequestHeaders().getFirst("X-Nortantis-Session-Id");
			if (sessionId == null || sessionId.isBlank())
			{
				throw new IllegalArgumentException("Missing editor session id");
			}
			EditorSession session = EDITOR_SESSIONS.get(sessionId);
			if (session == null)
			{
				throw new IllegalStateException("Missing editor session");
			}
			byte[] body = exchange.getRequestBody().readNBytes(1024 * 1024 + 1);
			if (body.length > 1024 * 1024)
			{
				throw new IllegalArgumentException("Terrain delta is too large");
			}
			List<TerrainDeltaCodec.Entry> delta = TerrainDeltaCodec.decode(body);
			long decodedAt = System.nanoTime();
			String historyGroup = exchange.getRequestHeaders().getFirst("X-Nortantis-History-Group");
			JSONObject historyCommand = new JSONObject();
			historyCommand.put("type", "terrain.stroke");
			if (historyGroup != null && !historyGroup.isBlank())
			{
				historyCommand.put("historyGroup", historyGroup);
			}
			IncrementalPreview preview;
			int changedCount;
			long applyFinishedAt;
			long renderFinishedAt;
			long encodeFinishedAt;
			synchronized (session)
			{
				ensureEdits(session.settings);
				if (!session.settings.edits.isInitialized())
				{
					session.settings.edits.initializeCenterEdits(session.mapParts.graph.centers);
				}
				MapSettings historyBefore = session.prepareHistory(historyCommand);
				Set<Integer> changedIds = new HashSet<>();
				for (TerrainDeltaCodec.Entry entry : delta)
				{
					if (entry.index() < 0 || entry.index() >= session.mapParts.graph.centers.size())
					{
						throw new IllegalArgumentException("Terrain delta center index out of range");
					}
					CenterEdit previous = session.settings.edits.centerEdits.get(entry.index());
					if (previous == null)
					{
						Center center = session.mapParts.graph.centers.get(entry.index());
						previous = new CenterEdit(entry.index(), center.isWater, center.isLake, center.region == null ? null : center.region.id, null, null);
					}
					CenterEdit next = new CenterEdit(entry.index(), entry.isWater(), entry.isLake(), entry.regionId(), previous.icon,
							entry.isWater() ? null : previous.trees);
					if (!next.equals(previous))
					{
						session.settings.edits.centerEdits.put(entry.index(), next);
						changedIds.add(entry.index());
					}
				}
				changedCount = changedIds.size();
				applyFinishedAt = System.nanoTime();
				IntRectangle updateBounds = changedIds.isEmpty() ? null
						: new MapCreator().incrementalUpdateForCentersAndEdges(session.settings, session.mapParts, session.map, changedIds, null, false);
				renderFinishedAt = System.nanoTime();
				preview = createIncrementalPreview(session.map, updateBounds);
				encodeFinishedAt = System.nanoTime();
				session.commitHistory(historyBefore, historyCommand);
			}
			if (isToolLoggingEnabled(ToolLog.PATCH_PIPELINE)) writeToolLog("[nortantis-teavm-render]", "terrain-delta",
					"sessionId", sessionId,
					"deltaCount", delta.size(),
					"changedCount", changedCount,
					"decodeMs", durationMs(startedAt, decodedAt),
					"applyMs", durationMs(decodedAt, applyFinishedAt),
					"renderMs", durationMs(applyFinishedAt, renderFinishedAt),
					"encodeMs", durationMs(renderFinishedAt, encodeFinishedAt),
					"totalMs", elapsedMs(startedAt));
			String result = "{\"ok\":true,\"changedCount\":" + changedCount
					+ (preview == null ? "" : ",\"previewPatchBase64\":\"" + preview.base64() + "\",\"previewPatch\":" + rectangleJson(preview.bounds()))
					+ ",\"metadata\":" + sessionMetadataJson(session) + "}";
			if (isBrushLoggingEnabled())
			{
				brushLog("wasm:terrain-delta-render", "sessionId", sessionId, "deltaCount", delta.size(), "changedCount", changedCount, "durationMs", elapsedMs(startedAt));
			}
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (isBrushLoggingEnabled())
			{
				brushLog("wasm:terrain-delta-error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
	}

	private static void iconAssets(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path project = Files.createTempFile("nortantis-assets-", MapSettings.fileExtensionWithDot);
		long startedAt = System.nanoTime();
		try
		{
			byte[] body = exchange.getRequestBody().readAllBytes();
			if (exchange.getRequestURI().getPath().startsWith("/api/editor/"))
			{
				JSONObject input = body.length == 0 ? new JSONObject() : (JSONObject) new JSONParser().parse(new String(body, StandardCharsets.UTF_8));
				String sessionId = input.get("sessionId") instanceof String ? (String) input.get("sessionId") : "";
				EditorSession session = EDITOR_SESSIONS.get(sessionId);
				if (session == null)
				{
					throw new IllegalStateException("Missing editor session");
				}
				synchronized (session)
				{
					String result = iconAssetsJson(session.settings);
					if (isToolLoggingEnabled(ToolLog.ASSETS))
					{
						toolLog(ToolLog.ASSETS, "list:success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "responseLength", result.length());
					}
					send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
					return;
				}
			}
			MapSettings settings;
			if (body.length > 0)
			{
				Files.write(project, body);
				settings = new MapSettings(project.toString());
			}
			else
			{
				settings = SettingsGenerator.generate(null);
			}
			send(exchange, 200, "application/json", iconAssetsJson(settings).getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (isToolLoggingEnabled(ToolLog.ASSETS))
			{
				toolLog(ToolLog.ASSETS, "list:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
		finally
		{
			Files.deleteIfExists(project);
		}
	}

	private static void iconPreview(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path project = Files.createTempFile("nortantis-icon-preview-", MapSettings.fileExtensionWithDot);
		Path image = Files.createTempFile("nortantis-icon-preview-", ".png");
		long startedAt = System.nanoTime();
		try
		{
			byte[] body = exchange.getRequestBody().readAllBytes();
			MapSettings settings;
			IconType type;
			String group;
			String name;
			String artPack = exchange.getRequestHeaders().getFirst("X-Nortantis-Art-Pack");
			if (exchange.getRequestURI().getPath().startsWith("/api/editor/"))
			{
				JSONObject input = body.length == 0 ? new JSONObject() : (JSONObject) new JSONParser().parse(new String(body, StandardCharsets.UTF_8));
				String sessionId = input.get("sessionId") instanceof String ? (String) input.get("sessionId") : "";
				EditorSession session = EDITOR_SESSIONS.get(sessionId);
				if (session == null)
				{
					throw new IllegalStateException("Missing editor session");
				}
				settings = session.settings;
				type = IconType.valueOf((String) input.get("type"));
				group = (String) input.get("group");
				name = (String) input.get("name");
				if (input.get("artPack") instanceof String requestedPack) artPack = requestedPack;
			}
			else if (body.length > 0)
			{
				Files.write(project, body);
				settings = new MapSettings(project.toString());
				type = IconType.valueOf(requiredHeader(exchange, "X-Nortantis-Icon-Type"));
				group = requiredHeader(exchange, "X-Nortantis-Icon-Group");
				name = requiredHeader(exchange, "X-Nortantis-Icon-Name");
			}
			else
			{
				settings = SettingsGenerator.generate(null);
				type = IconType.valueOf(requiredHeader(exchange, "X-Nortantis-Icon-Type"));
				group = requiredHeader(exchange, "X-Nortantis-Icon-Group");
				name = requiredHeader(exchange, "X-Nortantis-Icon-Name");
			}
			ImageAndMasks icon = findEditorIconPreview(settings, artPack, type, group, name);
			if (icon == null)
			{
				send(exchange, 404, "application/json", "{\"ok\":false,\"error\":\"notFound\"}".getBytes(StandardCharsets.UTF_8));
				return;
			}
			int max = 96;
			double scale = Math.min((double) max / icon.image.getWidth(), (double) max / icon.image.getHeight());
			int width = Math.max(1, (int) Math.round(icon.image.getWidth() * scale));
			int height = Math.max(1, (int) Math.round(icon.image.getHeight() * scale));
			try (Image scaled = icon.image.scale(Method.QUALITY, width, height))
			{
				ImageHelper.getInstance().write(scaled, image.toString());
			}
			send(exchange, 200, "image/png", Files.readAllBytes(image));
			if (isToolLoggingEnabled(ToolLog.ASSETS))
			{
				toolLog(ToolLog.ASSETS, "preview:success", "type", type, "group", group, "name", name, "durationMs", elapsedMs(startedAt), "width", width, "height", height);
			}
		}
		catch (Exception ex)
		{
			if (isToolLoggingEnabled(ToolLog.ASSETS))
			{
				toolLog(ToolLog.ASSETS, "preview:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
		finally
		{
			Files.deleteIfExists(project);
			Files.deleteIfExists(image);
		}
	}

	private static String requiredHeader(HttpExchange exchange, String name)
	{
		String value = exchange.getRequestHeaders().getFirst(name);
		if (value == null || value.isBlank())
		{
			throw new IllegalArgumentException("Missing header " + name);
		}
		return new String(Base64.getDecoder().decode(value), StandardCharsets.UTF_8);
	}

	private static void brushSelection(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		long startedAt = System.nanoTime();
		boolean forestSelection = false;
		try
		{
			JSONObject input = (JSONObject) new JSONParser().parse(new InputStreamReader(exchange.getRequestBody(), StandardCharsets.UTF_8));
			String sessionId = (String) input.get("sessionId");
			JSONObject command = (JSONObject) input.get("command");
			Object type = command == null ? null : command.get("type");
			forestSelection = "trees.brush".equals(type);
			if (sessionId == null || sessionId.isBlank() || !("terrain.brush".equals(type) || forestSelection || "relief.erase".equals(type) || "icon.center.set".equals(type)))
			{
				send(exchange, 400, "application/json", "{\"ok\":false,\"error\":\"invalid\"}".getBytes(StandardCharsets.UTF_8));
				return;
			}
			EditorSession session = EDITOR_SESSIONS.get(sessionId);
			if (session == null)
			{
				if (forestSelection ? isForestsLoggingEnabled() : isBrushLoggingEnabled())
				{
					toolLog(forestSelection ? ToolLog.FORESTS : ToolLog.BRUSH, "selection:session-missing", "sessionId", sessionId);
				}
				send(exchange, 200, "application/json", "{\"ok\":true,\"polygons\":[],\"sessionReady\":false}".getBytes(StandardCharsets.UTF_8));
				return;
			}
			String result;
			synchronized (session)
			{
				double resolution = session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution;
				int borderPadding = borderPadding(session);
				double commandX = ((Number) command.get("x")).doubleValue();
				double commandY = ((Number) command.get("y")).doubleValue();
				double commandRadius = ((Number) command.get("radius")).doubleValue();
				double x = commandX * resolution - borderPadding;
				double y = commandY * resolution - borderPadding;
				double radius = commandRadius * resolution;
				Set<Center> selected = selectCentersForBrushPreview(session.mapParts.graph, new Point(x, y), radius, type);
				result = brushSelectionJson(selected, session);
				if (forestSelection ? isForestsLoggingEnabled() : isBrushLoggingEnabled())
				{
					toolLog(forestSelection ? ToolLog.FORESTS : ToolLog.BRUSH, "coordinates:selection", "sessionId", sessionId, "commandX", commandX, "commandY", commandY, "commandRadius", commandRadius, "scaledX", x, "scaledY", y,
							"scaledRadius", radius, "resolution", resolution, "mapWidth", session.map.getWidth(), "mapHeight", session.map.getHeight(), "coordinateWidth",
							session.map.getWidth() / resolution, "coordinateHeight", session.map.getHeight() / resolution, "borderPadding", borderPadding,
							"borderPaddingRi", borderPadding / resolution, "selectedCount", selected.size());
					toolLog(forestSelection ? ToolLog.FORESTS : ToolLog.BRUSH, "selection:success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "selectedCount", selected.size());
				}
			}
			send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (forestSelection ? isForestsLoggingEnabled() : isBrushLoggingEnabled())
			{
				toolLog(forestSelection ? ToolLog.FORESTS : ToolLog.BRUSH, "selection:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
	}

	private static void regionColor(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path project = Files.createTempFile("nortantis-region-color-", MapSettings.fileExtensionWithDot);
		long startedAt = System.nanoTime();
		try
		{
			JSONObject input = (JSONObject) new JSONParser().parse(new InputStreamReader(exchange.getRequestBody(), StandardCharsets.UTF_8));
			JSONObject command = (JSONObject) input.get("command");
			String sessionId = (String) input.get("sessionId");
			EditorSession session = sessionId == null || sessionId.isBlank() ? null : EDITOR_SESSIONS.get(sessionId);
			MapSettings settings;
			WorldGraph graph;
			Integer borderPaddingOverride = null;
			if (session != null)
			{
					synchronized (session)
					{
						settings = session.settings;
						graph = session.mapParts.graph;
						borderPaddingOverride = borderPadding(session);
						String result = regionColorJson(settings, graph, command, true, borderPaddingOverride);
						if (isRegionPaintLoggingEnabled())
						{
							regionPaintLog("picker:success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "command", command, "result", result);
						}
						send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
						return;
				}
			}
			String projectBase64 = (String) input.get("projectBase64");
			if (projectBase64 == null || projectBase64.isBlank())
			{
				throw new IllegalStateException("Missing project data and editor session");
			}
			Files.write(project, Base64.getDecoder().decode(projectBase64));
			settings = new MapSettings(project.toString());
			ensureEdits(settings);
			graph = MapCreator.createGraph(settings, !settings.edits.isInitialized());
			if (!settings.edits.isInitialized())
			{
				settings.edits.initializeCenterEdits(graph.centers);
			}
			if (settings.edits.regionEdits.isEmpty())
			{
				settings.edits.initializeRegionEdits(graph.regions.values());
			}
			send(exchange, 200, "application/json", regionColorJson(settings, graph, command, false, null).getBytes(StandardCharsets.UTF_8));
		}
		catch (Exception ex)
		{
			if (isRegionPaintLoggingEnabled())
			{
				regionPaintLog("picker:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
		finally
		{
			Files.deleteIfExists(project);
		}
	}

	private static void textPick(HttpExchange exchange) throws IOException
	{
		if (!exchange.getRequestMethod().equals("POST"))
		{
			send(exchange, 405, "application/json", "{\"ok\":false}".getBytes());
			return;
		}
		Path project = Files.createTempFile("nortantis-text-pick-", MapSettings.fileExtensionWithDot);
		long startedAt = System.nanoTime();
		try
		{
			JSONObject input = (JSONObject) new JSONParser().parse(new InputStreamReader(exchange.getRequestBody(), StandardCharsets.UTF_8));
			JSONObject command = (JSONObject) input.get("command");
			String sessionId = (String) input.get("sessionId");
			EditorSession activeSession = sessionId == null || sessionId.isBlank() ? null : EDITOR_SESSIONS.get(sessionId);
			if (activeSession != null)
			{
				synchronized (activeSession)
				{
					String result = textPickJson(activeSession, command);
					if (isTextFieldLoggingEnabled())
					{
						textLog("pick:session-success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "result", result);
					}
					send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
					return;
				}
			}
			String projectBase64 = (String) input.get("projectBase64");
			if (projectBase64 == null || projectBase64.isBlank())
			{
				throw new IllegalStateException("Missing project data");
			}
			Files.write(project, Base64.getDecoder().decode(projectBase64));
			EditorSession session = sessionId == null || sessionId.isBlank()
					? getOrCreateEditorSession("text-pick-" + System.nanoTime(), project, readMaxDimensions(input))
					: getOrCreateEditorSession(sessionId, project, readMaxDimensions(input));
			synchronized (session)
			{
				String result = textPickJson(session, command);
				if (isTextFieldLoggingEnabled())
				{
					textLog("pick:success", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "result", result);
				}
				send(exchange, 200, "application/json", result.getBytes(StandardCharsets.UTF_8));
			}
		}
		catch (Exception ex)
		{
			if (isTextFieldLoggingEnabled())
			{
				textLog("pick:error", "durationMs", elapsedMs(startedAt), "error", ex.toString());
			}
			send(exchange, 500, "application/json", ("{\"ok\":false,\"error\":\"" + escape(ex.getMessage()) + "\"}").getBytes(StandardCharsets.UTF_8));
		}
		finally
		{
			Files.deleteIfExists(project);
		}
	}

	private static void send(HttpExchange exchange, int status, String contentType, byte[] body) throws IOException
	{
		exchange.getResponseHeaders().set("Content-Type", contentType);
		exchange.getResponseHeaders().set("Access-Control-Allow-Origin", "*");
		exchange.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type, X-Nortantis-Session-Id, X-Nortantis-Max-Dimension, X-Nortantis-Export-Format, X-Nortantis-Map-Title-Base64, X-Nortantis-Icon-Type, X-Nortantis-Icon-Group, X-Nortantis-Icon-Name, X-Nortantis-History-Group");
		exchange.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
		exchange.sendResponseHeaders(status, body.length);
		try (OutputStream output = exchange.getResponseBody())
		{
			output.write(body);
		}
	}

	private static String escape(String input)
	{
		if (input == null)
		{
			return "";
		}
		return input.replace("\\", "\\\\").replace("\"", "\\\"");
	}

	private static String readMapTitle(HttpExchange exchange)
	{
		String encoded = exchange.getRequestHeaders().getFirst("X-Nortantis-Map-Title-Base64");
		if (encoded == null || encoded.isBlank())
		{
			return null;
		}
		return new String(Base64.getDecoder().decode(encoded), StandardCharsets.UTF_8);
	}

	private static ExportFormat readExportFormat(HttpExchange exchange)
	{
		String format = exchange.getRequestHeaders().getFirst("X-Nortantis-Export-Format");
		if ("jpg".equalsIgnoreCase(format) || "jpeg".equalsIgnoreCase(format))
		{
			return new ExportFormat(".jpg", "image/jpeg");
		}
		return new ExportFormat(".png", "image/png");
	}

	private static String readSessionId(HttpExchange exchange)
	{
		String value = exchange.getRequestHeaders().getFirst("X-Nortantis-Session-Id");
		if (value == null || value.isBlank())
		{
			return null;
		}
		return value.trim();
	}

	private static Dimension readMaxDimensions(HttpExchange exchange)
	{
		String raw = exchange.getRequestHeaders().getFirst("X-Nortantis-Max-Dimension");
		if (raw == null || raw.isBlank())
		{
			return null;
		}
		try
		{
			int max = Integer.parseInt(raw.trim());
			if (max <= 0)
			{
				return null;
			}
			return new Dimension(max, max);
		}
		catch (NumberFormatException ignored)
		{
			return null;
		}
	}

	private static Dimension readMaxDimensions(JSONObject input)
	{
		Object value = input.get("previewMaxDimensionPixels");
		if (!(value instanceof Number))
		{
			return null;
		}
		int max = ((Number) value).intValue();
		return max > 0 ? new Dimension(max, max) : null;
	}

	private static boolean readReturnPreview(JSONObject input)
	{
		Object value = input.get("returnPreview");
		return !(value instanceof Boolean) || ((Boolean) value);
	}

	private static String sessionMetadataJson(EditorSession session)
	{
		return "{" + sessionMetadataFieldsJson(session) + "}";
	}

	private static String sessionMetadataFieldsJson(EditorSession session)
	{
		return nortantis.editor.EditorCommands.sessionMetadataFieldsJson(session)
				+ ",\"logging\":" + clientLoggingJson();
	}

	private static String clientLoggingJson()
	{
		return "{\"TOPOLOGY_LOGGING\":" + isServiceLoggingEnabled("TOPOLOGY_LOGGING")
				+ ",\"OPTIMISTIC_RENDER_LOGGING\":" + isServiceLoggingEnabled("OPTIMISTIC_RENDER_LOGGING")
				+ ",\"GESTURE_BATCH_LOGGING\":" + isServiceLoggingEnabled("GESTURE_BATCH_LOGGING")
				+ ",\"PATCH_PIPELINE_LOGGING\":" + isServiceLoggingEnabled("PATCH_PIPELINE_LOGGING")
                + ",\"WASM_LOGGING\":" + isServiceLoggingEnabled("WASM_LOGGING")
                + ",\"ENGINE_LOGGING\":" + isServiceLoggingEnabled("ENGINE_LOGGING") + "}";
	}

	private static void storeEditorSession(String sessionId, MapSettings settings, MapParts mapParts, Image map, Dimension maxDimensions)
	{
		// The first render already generated text, free icons and rivers. Seal that
		// state before handing the canonical project to another renderer.
		ensureEdits(settings);
		if (!settings.edits.isInitialized())
		{
			settings.edits.initializeCenterEdits(mapParts.graph.centers);
		}
		settings.edits.hasIconEdits = true;
		if (settings.edits.regionEdits.isEmpty())
		{
			settings.edits.initializeRegionEdits(mapParts.graph.regions.values());
		}
		EditorSession previous = EDITOR_SESSIONS.put(sessionId, new EditorSession(settings, mapParts, map, maxDimensions));
		if (previous != null)
		{
			previous.close();
		}
		if (isBrushLoggingEnabled())
		{
			brushLog("session:stored", "sessionId", sessionId, "mapWidth", map.getWidth(), "mapHeight", map.getHeight(), "resolution", settings.resolution);
		}
	}

	private static EditorSession getOrCreateEditorSession(String sessionId, Path project, Dimension maxDimensions) throws Exception
	{
		EditorSession existing = EDITOR_SESSIONS.get(sessionId);
		if (existing != null)
		{
			return existing;
		}
		long startedAt = System.nanoTime();
		MapSettings settings = new MapSettings(project.toString());
		MapParts mapParts = new MapParts();
		Image map = new MapCreator().createMap(settings, maxDimensions, mapParts);
		EditorSession session = new EditorSession(settings, mapParts, map, maxDimensions);
		EditorSession previous = EDITOR_SESSIONS.put(sessionId, session);
		if (previous != null)
		{
			previous.close();
		}
		if (isBrushLoggingEnabled())
		{
			brushLog("session:created", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "mapWidth", map.getWidth(), "mapHeight", map.getHeight(), "resolution", settings.resolution);
		}
		return session;
	}

	private static void applyEditCommand(MapSettings settings, JSONObject command)
	{
		if (command == null)
		{
			throw new IllegalArgumentException("Missing edit command");
		}
		String type = (String) command.get("type");
		if ("text.add".equals(type))
		{
			ensureEdits(settings);
			double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
			double x = ((Number) command.get("x")).doubleValue() * resolution;
			double y = ((Number) command.get("y")).doubleValue() * resolution;
			String text = ((String) command.get("text")).trim();
			MapText mapText = TextDrawer.createMapText(text, new Point(x, y), 0.0, readTextType(command.get("textType")), settings.resolution);
			settings.edits.text.add(mapText);
			settings.edits.textBoundsNeedRefresh = true;
			return;
		}
		if ("text.update".equals(type))
		{
			ensureEdits(settings);
			int index = ((Number) command.get("index")).intValue();
			if (index < 0 || index >= settings.edits.text.size())
			{
				throw new IllegalArgumentException("Text index out of range");
			}
			MapText mapText = settings.edits.text.get(index);
			if (command.get("x") instanceof Number && command.get("y") instanceof Number)
			{
				mapText.location = new Point(((Number) command.get("x")).doubleValue(), ((Number) command.get("y")).doubleValue());
			}
			mapText.value = ((String) command.get("text")).trim();
			mapText.type = readTextType(command.get("textType"));
			mapText.line1Bounds = null;
			mapText.line2Bounds = null;
			settings.edits.textBoundsNeedRefresh = true;
			return;
		}
		if ("text.delete".equals(type))
		{
			ensureEdits(settings);
			String text = ((String) command.get("text")).trim();
			settings.edits.text.removeIf(mapText -> text.equals(mapText.value));
			settings.edits.textBoundsNeedRefresh = true;
			return;
		}
		if ("terrain.brush".equals(type) || "terrain.stroke".equals(type))
		{
			applyTerrainCommand(settings, command);
			return;
		}
		WorldGraph graph = MapCreator.createGraph(settings, !settings.edits.isInitialized());
		if (!settings.edits.isInitialized())
		{
			settings.edits.initializeCenterEdits(graph.centers);
		}
		if (settings.edits.regionEdits.isEmpty())
		{
			settings.edits.initializeRegionEdits(graph.regions.values());
		}
		if (isRepeatedBrushCommand(command))
		{
			applyRepeatedBrushCommand(settings, graph, command, false, null);
			return;
		}
		if ("icon.center.set".equals(type) || "icon.center.clear".equals(type) || "relief.erase".equals(type) || "trees.center.set".equals(type) || "trees.center.clear".equals(type) || "road.add".equals(type) || "road.draw".equals(type) || "road.erase".equals(type)
				|| "river.draw".equals(type) || "river.erase".equals(type) || "region.paint".equals(type) || "region.islands.lasso".equals(type) || "region.boundary.draw".equals(type)
				|| "region.boundary.erase".equals(type))
		{
			applyMapToolCommand(settings, graph, command, false, null);
			return;
		}
		throw new IllegalArgumentException("Unknown edit command: " + type);
	}

	private static void applyTerrainCommand(MapSettings settings, JSONObject command)
	{
		long startedAt = System.nanoTime();
		ensureEdits(settings);
		String mode = readTerrainMode(command);
		double resolution = settings.resolution == 0.0 ? 1.0 : settings.resolution;
		int borderPadding = borderPadding(settings);
		double radius = readTerrainRadius(command) * resolution;
		List<Point> commandPoints = readTerrainCommandPoints(command);
		WorldGraph graph = MapCreator.createGraph(settings, !settings.edits.isInitialized());
		if (!settings.edits.isInitialized())
		{
			settings.edits.initializeCenterEdits(graph.centers);
		}
		Set<Integer> changedIds = new HashSet<>();
		for (Point commandPoint : commandPoints)
		{
			Point point = new Point(commandPoint.x * resolution - borderPadding, commandPoint.y * resolution - borderPadding);
			Set<Center> selected = selectCentersForBrush(graph, point, radius);
			Integer regionIdToExpand = "land".equals(mode) ? findOrCreateLandRegionId(settings, graph, point, selected) : null;
			for (Center center : selected)
			{
				if (applyCenterTerrainEdit(settings, center, mode, regionIdToExpand))
				{
					changedIds.add(center.index);
				}
			}
		}
		if (isBrushLoggingEnabled())
		{
			brushLog("command:terrain", "type", command.get("type"), "mode", mode, "pointCount", commandPoints.size(), "radius", radius, "changedCount", changedIds.size(), "durationMs", elapsedMs(startedAt));
		}
	}

	private static IncrementalPreview applyIncrementalEdit(MapSettings persistedSettings, JSONObject command, EditorSession session, boolean returnPreview) throws IOException
	{
		long startedAt = System.nanoTime();
		synchronized (session)
		{
			ensureEdits(persistedSettings);
			ensureEdits(session.settings);
			if (!session.settings.edits.isInitialized())
			{
				session.settings.edits.initializeCenterEdits(session.mapParts.graph.centers);
			}
			if (!persistedSettings.edits.isInitialized())
			{
				persistedSettings.edits.initializeCenterEdits(session.mapParts.graph.centers);
			}
			if (session.settings.edits.regionEdits.isEmpty())
			{
				session.settings.edits.initializeRegionEdits(session.mapParts.graph.regions.values());
			}
			if (persistedSettings.edits.regionEdits.isEmpty())
			{
				persistedSettings.edits.initializeRegionEdits(session.mapParts.graph.regions.values());
			}
			boolean sharedSettings = persistedSettings == session.settings;
			Set<Integer> changedIds;
			if ("terrain.brush".equals(command.get("type")) || "terrain.stroke".equals(command.get("type")))
			{
				changedIds = applyTerrainCommandToSession(persistedSettings, command, session, sharedSettings);
			}
			else if (isRepeatedBrushCommand(command))
			{
				Integer sessionBorderPadding = borderPadding(session);
				changedIds = applyRepeatedBrushCommand(session.settings, session.mapParts.graph, command, true, sessionBorderPadding);
				if (!sharedSettings)
				{
					applyRepeatedBrushCommand(persistedSettings, session.mapParts.graph, command, true, sessionBorderPadding);
				}
			}
			else if (isTextCommand(command))
			{
				Integer sessionBorderPadding = borderPadding(session);
				List<MapText> changedText = new ArrayList<>();
				Object commandType = command.get("type");
				if (("text.update".equals(commandType) || "text.delete".equals(commandType)) && command.get("index") instanceof Number)
				{
					int index = ((Number) command.get("index")).intValue();
					if (index >= 0 && index < session.settings.edits.text.size())
					{
						changedText.add(session.settings.edits.text.get(index).deepCopy());
					}
				}
				changedIds = applyMapToolCommand(session.settings, session.mapParts.graph, command, true, sessionBorderPadding);
				if (!sharedSettings)
				{
					applyMapToolCommand(persistedSettings, session.mapParts.graph, command, true, sessionBorderPadding);
				}
				if ("text.add".equals(commandType) && !session.settings.edits.text.isEmpty())
				{
					changedText.add(session.settings.edits.text.get(session.settings.edits.text.size() - 1));
				}
				else if ("text.update".equals(commandType) && command.get("index") instanceof Number)
				{
					int index = ((Number) command.get("index")).intValue();
					if (index >= 0 && index < session.settings.edits.text.size())
					{
						changedText.add(session.settings.edits.text.get(index));
					}
				}
				IntRectangle updateBounds = null;
				if (returnPreview && !changedText.isEmpty())
				{
					updateBounds = new MapCreator().incrementalUpdateText(session.settings, session.mapParts, session.map, changedText);
				}
				if (isTextFieldLoggingEnabled())
				{
					textLog("incremental:redraw", "durationMs", elapsedMs(startedAt), "changedCount", changedIds.size(), "textBounds", changedText.size(), "command", command);
				}
				return returnPreview ? createIncrementalPreview(session.map, updateBounds) : null;
			}
			else
			{
				Integer sessionBorderPadding = borderPadding(session);
				changedIds = applyMapToolCommand(session.settings, session.mapParts.graph, command, true, sessionBorderPadding);
				if (!sharedSettings)
				{
					applyMapToolCommand(persistedSettings, session.mapParts.graph, command, true, sessionBorderPadding);
				}
			}

			if (!returnPreview)
			{
				if (isBrushLoggingEnabled())
				{
					brushLog("incremental:settings-only", "durationMs", elapsedMs(startedAt), "changedCount", changedIds.size());
				}
				return null;
			}

			if (changedIds.isEmpty() && ("terrain.brush".equals(command.get("type")) || "terrain.stroke".equals(command.get("type"))))
			{
				return null;
			}
			long redrawStartedAt = System.nanoTime();
			IntRectangle updateBounds = new MapCreator().incrementalUpdateForCentersAndEdges(session.settings, session.mapParts, session.map, changedIds, null, false);
			IncrementalPreview preview = createIncrementalPreview(session.map, updateBounds);
			if (isBrushLoggingEnabled())
			{
				brushLog("incremental:success", "durationMs", elapsedMs(startedAt), "redrawAndEncodeMs", elapsedMs(redrawStartedAt), "selectedCount", changedIds.size(), "mapWidth", session.map.getWidth(),
						"mapHeight", session.map.getHeight(), "patchWidth", updateBounds == null ? 0 : updateBounds.width, "patchHeight", updateBounds == null ? 0 : updateBounds.height);
			}
			return preview;
		}
	}

	private static IncrementalPreview createIncrementalPreview(Image map, IntRectangle bounds) throws IOException
	{
		long startedAt = System.nanoTime();
		if (bounds == null)
		{
			return null;
		}
		IntRectangle clipped = bounds.findIntersection(new IntRectangle(0, 0, map.getWidth(), map.getHeight()));
		if (clipped == null || clipped.isEmpty())
		{
			return null;
		}
		try (Image patch = map.copySubImage(clipped))
		{
			String base64 = imageToBase64(patch, ".png");
			if (isToolLoggingEnabled(ToolLog.PATCH_PIPELINE))
			{
				toolLog(ToolLog.PATCH_PIPELINE, "encode:success", "durationMs", elapsedMs(startedAt), "x", clipped.x, "y", clipped.y, "width", clipped.width, "height", clipped.height, "base64Length", base64.length());
			}
			return new IncrementalPreview(base64, clipped);
		}
	}

	private static String rectangleJson(IntRectangle bounds)
	{
		return "{\"x\":" + bounds.x + ",\"y\":" + bounds.y + ",\"width\":" + bounds.width + ",\"height\":" + bounds.height + "}";
	}

	private static EditorSession applyFirstRegionPaint(String sessionId, JSONObject command, EditorSession previous) throws IOException
	{
		long startedAt = System.nanoTime();
		synchronized (previous)
		{
			MapSettings nextSettings = previous.settings.deepCopy();
			ensureEdits(nextSettings);
			if (!nextSettings.edits.isInitialized())
			{
				nextSettings.edits.initializeCenterEdits(previous.mapParts.graph.centers);
			}
			if (nextSettings.edits.regionEdits.isEmpty())
			{
				nextSettings.edits.initializeRegionEdits(previous.mapParts.graph.regions.values());
			}
			applyMapToolCommand(nextSettings, previous.mapParts.graph, command, true, borderPadding(previous));
			MapParts nextParts = new MapParts();
			Image nextMap = null;
			try
			{
				nextMap = new MapCreator().createMap(nextSettings, previous.maxDimensions, nextParts);
				EditorSession next = new EditorSession(nextSettings, nextParts, nextMap, previous.maxDimensions);
				next.copyHistoryFrom(previous);
				if (!EDITOR_SESSIONS.replace(sessionId, previous, next))
				{
					throw new IllegalStateException("Editor session changed during region color initialization");
				}
				previous.close();
				if (isRegionPaintLoggingEnabled())
				{
					regionPaintLog("cache:initialized", "sessionId", sessionId, "durationMs", elapsedMs(startedAt), "mapWidth", nextMap.getWidth(), "mapHeight", nextMap.getHeight());
				}
				return next;
			}
			catch (Exception ex)
			{
				if (nextMap != null)
				{
					nextMap.close();
				}
				nextParts.closeImages();
				throw ex instanceof IOException ? (IOException) ex : new IOException("Unable to initialize region colors", ex);
			}
		}
	}

	private static String imageToBase64(Image image, String extension) throws IOException
	{
		Path temp = Files.createTempFile("nortantis-incremental-", extension);
		try
		{
			ImageHelper.getInstance().write(image, temp.toString());
			return Base64.getEncoder().encodeToString(Files.readAllBytes(temp));
		}
		finally
		{
			Files.deleteIfExists(temp);
		}
	}

	private record IncrementalPreview(String base64, IntRectangle bounds)
	{
	}

	private record ExportFormat(String extension, String contentType)
	{
	}



	private static boolean isBrushLoggingEnabled()
	{
		return isServiceLoggingEnabled("BRUSH_LOGGING");
	}

	private static boolean isBordersLoggingEnabled()
	{
		return isServiceLoggingEnabled("BORDERS_LOGGING");
	}

	private static boolean isTextFieldLoggingEnabled()
	{
		return isServiceLoggingEnabled("TEXT_FIELD_LOGGING");
	}

	private static boolean isRegionPaintLoggingEnabled()
	{
		return isServiceLoggingEnabled("REGION_PAINT_LOGGING");
	}

	private static boolean isIconsLoggingEnabled()
	{
		return isServiceLoggingEnabled("ICONS_LOGGING");
	}

	private static boolean isForestsLoggingEnabled()
	{
		return isServiceLoggingEnabled("FORESTS_LOGGING");
	}

	private static boolean isRoadsLoggingEnabled()
	{
		return isServiceLoggingEnabled("ROADS_LOGGING");
	}

	private static boolean isRiversLoggingEnabled()
	{
		return isServiceLoggingEnabled("RIVERS_LOGGING");
	}

	private static boolean isServiceLoggingEnabled(String key)
	{
		return Boolean.TRUE.equals(SERVICE_LOGGING.get(key));
	}

	private static String normalizeOperationId(Object value)
	{
		String operationId = value instanceof String ? ((String) value).trim() : "";
		return operationId.matches("[A-Za-z0-9][A-Za-z0-9_-]{0,63}") ? operationId : "untracked";
	}

	private static void loadServiceConfig()
	{
		SERVICE_LOGGING.clear();
		browserResolutionPercent = DEFAULT_BROWSER_RESOLUTION_PERCENT;
		for (ToolLog tool : ToolLog.values())
		{
			SERVICE_LOGGING.put(tool.configKey, false);
		}
		String explicit = System.getenv("NORTANTIS_CONFIG_PATH");
		Path path = explicit == null || explicit.isBlank() ? findServiceConfigPath() : Paths.get(explicit);
		if (!Files.exists(path))
		{
			System.err.println("[nortantis-config] config not found path=" + path.toAbsolutePath());
			return;
		}
		try
		{
			JSONObject root = (JSONObject) new JSONParser().parse(Files.readString(path, StandardCharsets.UTF_8));
			JSONObject rendering = root.get("rendering") instanceof JSONObject ? (JSONObject) root.get("rendering") : new JSONObject();
			Object configuredPercent = rendering.get("browserResolutionPercent");
			if (configuredPercent instanceof Number)
			{
				double percent = ((Number) configuredPercent).doubleValue();
				if (Double.isFinite(percent) && percent > 0.0 && percent <= 100.0)
				{
					browserResolutionPercent = percent;
				}
				else
				{
					System.err.println("[nortantis-config] rendering.browserResolutionPercent must be in (0, 100], using " + DEFAULT_BROWSER_RESOLUTION_PERCENT);
				}
			}
			JSONObject logging = root.get("logging") instanceof JSONObject ? (JSONObject) root.get("logging") : new JSONObject();
			for (ToolLog tool : ToolLog.values())
			{
				SERVICE_LOGGING.put(tool.configKey, Boolean.TRUE.equals(logging.get(tool.configKey)));
			}
		}
		catch (Exception ex)
		{
			System.err.println("[nortantis-config] invalid config path=" + path.toAbsolutePath() + " error=" + ex.getMessage());
		}
	}

	private static double browserResolution(MapSettings settings, double projectResolution)
	{
		double resolution = projectResolution == 0.0 ? 1.0 : projectResolution;
		return nortantis.editor.EditorRenderQuality.initialResolution(settings, resolution, browserResolutionPercent / 100.0);
	}

	private static Path findServiceConfigPath()
	{
		Path local = Paths.get("config.json");
		if (Files.exists(local))
		{
			return local;
		}
		return Paths.get("services/nortantis-adapted/config.json");
	}

	private static long elapsedMs(long startedAt)
	{
		return durationMs(startedAt, System.nanoTime());
	}

	private static long durationMs(long startedAt, long finishedAt)
	{
		return Math.round((finishedAt - startedAt) / 1_000_000.0);
	}

	private static void brushLog(String event, Object... pairs)
	{
		writeToolLog(BRUSH_LOG_PREFIX, event, pairs);
	}

	private static void borderLog(String event, Object... pairs)
	{
		writeToolLog(BORDERS_LOG_PREFIX, event, pairs);
	}

	private static void textLog(String event, Object... pairs)
	{
		writeToolLog(TEXT_LOG_PREFIX, event, pairs);
	}

	private static void regionPaintLog(String event, Object... pairs)
	{
		writeToolLog(REGION_PAINT_LOG_PREFIX, event, pairs);
	}

	private static void iconLog(String event, Object... pairs)
	{
		writeToolLog(ICONS_LOG_PREFIX, event, pairs);
	}

	private static void forestLog(String event, Object... pairs)
	{
		writeToolLog(FORESTS_LOG_PREFIX, event, pairs);
	}

	private static void roadLog(String event, Object... pairs)
	{
		writeToolLog(ROADS_LOG_PREFIX, event, pairs);
	}

	private static void riverLog(String event, Object... pairs)
	{
		writeToolLog(RIVERS_LOG_PREFIX, event, pairs);
	}

	private static void toolLog(ToolLog tool, String event, Object... pairs)
	{
		writeToolLog(tool.prefix, event, pairs);
	}

	private static void writeToolLog(String prefix, String event, Object... pairs)
	{
		StringBuilder message = new StringBuilder(prefix).append(" ").append(event);
		for (int index = 0; index + 1 < pairs.length; index += 2)
		{
			message.append(" ").append(pairs[index]).append("=").append(pairs[index + 1]);
		}
		System.err.println(message);
	}

	private static ToolLog toolLogForCommand(JSONObject command)
	{
		if (command == null || !(command.get("type") instanceof String))
		{
			return null;
		}
		return switch ((String) command.get("type"))
		{
			case "terrain.brush", "terrain.stroke" -> ToolLog.BRUSH;
			case "region.boundary.draw", "region.boundary.erase" -> ToolLog.BORDERS;
			case "region.paint", "region.islands.lasso" -> ToolLog.REGION_PAINT;
			case "text.add", "text.update", "text.delete" -> ToolLog.TEXT;
			case "icon.center.set", "icon.center.clear", "relief.erase", "relief.erase.stroke" -> ToolLog.ICONS;
			case "trees.center.set", "trees.center.clear", "trees.stroke" -> ToolLog.FORESTS;
			case "road.add", "road.draw", "road.erase" -> ToolLog.ROADS;
			case "river.draw", "river.erase" -> ToolLog.RIVERS;
			default -> null;
		};
	}

	private static boolean isToolLoggingEnabled(ToolLog tool)
	{
		return tool != null && isServiceLoggingEnabled(tool.configKey);
	}

	private enum ToolLog
	{
		BRUSH("BRUSH_LOGGING", BRUSH_LOG_PREFIX),
		BORDERS("BORDERS_LOGGING", BORDERS_LOG_PREFIX),
		REGION_PAINT("REGION_PAINT_LOGGING", REGION_PAINT_LOG_PREFIX),
		TEXT("TEXT_FIELD_LOGGING", TEXT_LOG_PREFIX),
		ICONS("ICONS_LOGGING", ICONS_LOG_PREFIX),
		FORESTS("FORESTS_LOGGING", FORESTS_LOG_PREFIX),
		ROADS("ROADS_LOGGING", ROADS_LOG_PREFIX),
		RIVERS("RIVERS_LOGGING", RIVERS_LOG_PREFIX),
		GENERATION("GENERATION_LOGGING", GENERATION_LOG_PREFIX),
		PROJECTS("PROJECTS_LOGGING", PROJECTS_LOG_PREFIX),
		SAVE_EXPORT("SAVE_EXPORT_LOGGING", SAVE_EXPORT_LOG_PREFIX),
		ASSETS("ASSETS_LOGGING", ASSETS_LOG_PREFIX),
		TOPOLOGY("TOPOLOGY_LOGGING", TOPOLOGY_LOG_PREFIX),
		OPTIMISTIC_RENDER("OPTIMISTIC_RENDER_LOGGING", OPTIMISTIC_RENDER_LOG_PREFIX),
		GESTURE_BATCH("GESTURE_BATCH_LOGGING", GESTURE_BATCH_LOG_PREFIX),
		PATCH_PIPELINE("PATCH_PIPELINE_LOGGING", PATCH_PIPELINE_LOG_PREFIX),
        WASM("WASM_LOGGING", "[nortantis-teavm]"),
        ENGINE("ENGINE_LOGGING", "[nortantis-engine]");

		final String configKey;
		final String prefix;

		ToolLog(String configKey, String prefix)
		{
			this.configKey = configKey;
			this.prefix = prefix;
		}
	}

	private static class SseEmitter
	{
		private final OutputStream output;

		SseEmitter(OutputStream output)
		{
			this.output = output;
		}

		synchronized void send(String event, String data) throws IOException
		{
			output.write(("event: " + event + "\n").getBytes(StandardCharsets.UTF_8));
			output.write(("data: " + data + "\n\n").getBytes(StandardCharsets.UTF_8));
			output.flush();
		}
	}

	private static void emitGenerationPhase(SseEmitter emitter, String message)
	{
		String normalized = message == null ? "" : message.trim();
		String key = MapCreator.progressPhaseKey(normalized);
		if (key == null)
		{
			return;
		}
		try
		{
			emitter.send("phase", "{\"key\":\"" + key + "\",\"message\":\"" + escape(normalized) + "\"}");
		}
		catch (IOException ex)
		{
			throw new IllegalStateException("Generation progress stream closed", ex);
		}
	}

}
