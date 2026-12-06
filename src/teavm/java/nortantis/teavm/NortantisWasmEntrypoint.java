package nortantis.teavm;

import static nortantis.editor.EditorCommands.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import nortantis.*;
import nortantis.editor.*;
import nortantis.geom.*;
import nortantis.graph.voronoi.Center;
import nortantis.platform.Image;
import nortantis.platform.PlatformFactory;
import nortantis.teavm.platform.WasmImage;
import nortantis.teavm.platform.WasmPlatformFactory;
import org.json.simple.JSONObject;
import org.json.simple.parser.JSONParser;
import org.teavm.jso.*;
import org.teavm.jso.core.JSPromise;
import org.teavm.jso.typedarrays.Uint8ClampedArray;
import org.teavm.jso.typedarrays.Uint8Array;

/** Owns the editor session inside one Worker. All edit algorithms are shared with the JVM editor. */
public final class NortantisWasmEntrypoint
{
    private static EditorSession session;
    private static boolean initialized;
    private static boolean renderValid;
    private static boolean timingLogging;

    @JSExport public static void configureLogging(boolean timing, boolean engine) {
        timingLogging=timing;
        nortantis.util.Logger.setInfoLoggingEnabled(engine);
    }
    private static double canonicalProjectResolution;
    private static double[][] topologyState;
    private static double[] topologyScratch = new double[32];

    public static void main(String[] args) { initialize(); }
    private static void initialize() {
        if(initialized) return;
        PlatformFactory.setInstance(new WasmPlatformFactory());
        initialized=true;
    }
    @JSExport public static String probe() {
        initialize();
        return "{\"runtime\":\"teavm-wasm-gc\",\"projectValidation\":true,\"projectRoundTrip\":\"canonical\",\"generate\":true,\"render\":true,\"edit\":true,\"transport\":\"rgba\"}";
    }
    @JSExport public static void installResource(String path,byte[] bytes) { WasmPlatformFactory.installResource(path,bytes); }
    @JSExport public static void initializeResources() { WasmPlatformFactory.initializeResources(); }
    @JSExport public static String editorArtPacks() { return org.json.simple.JSONValue.toJSONString(nortantis.util.Assets.listBundledArtPacks()); }

    // Promise values must already be JS objects: generics do not marshal Java strings/arrays.
    private static <T extends JSObject> JSPromise<T> callAsync(java.util.concurrent.Callable<T> operation) {
        return JSPromise.callAsync(() -> {
            try { return operation.call(); }
            catch(Exception error) {
                reportJavaError(error.getClass().getName() + ": " + error.getMessage());
                throw error;
            }
        });
    }
    @JSBody(params="message",script="console.error('[nortantis-teavm-java] ' + message);")
    private static native void reportJavaError(String message);

    @JSFunctor
    public interface OpenProgress extends JSObject {
        void report(String phase);
    }

    @JSExport public static JSPromise<JSObject> openProject(byte[] bytes,double projectResolution,OpenProgress progress) {
        return callAsync(() -> {
            initialize();
            if(bytes == null || bytes.length == 0) throw new IllegalArgumentException("Empty project");
            // The server may lower only the Worker copy's resolution for interactive rendering. Keep the canonical project resolution
            // separately so save/export serializes the original quality setting instead of persisting the browser performance knob.
            MapSettings settings=MapSettings.fromJsonWithoutPostLoadConversions(new String(bytes,StandardCharsets.UTF_8));
            double canonicalResolution=Double.isFinite(projectResolution) && projectResolution > 0.0 ? projectResolution : settings.resolution;
            return replaceSession(settings,canonicalResolution,progress);
        });
    }

    @JSExport public static JSPromise<JSObject> openStoredProject(byte[] bytes,double resolutionScale,OpenProgress progress) {
        return callAsync(() -> {
            MapSettings settings=MapSettings.fromJson(new String(bytes,StandardCharsets.UTF_8));
            double canonicalResolution=settings.resolution==0.0 ? 1.0 : settings.resolution;
            settings.resolution=EditorRenderQuality.initialResolution(settings,canonicalResolution,resolutionScale);
            return replaceSession(settings,canonicalResolution,progress);
        });
    }

    @JSExport public static JSPromise<JSObject> renderProject(byte[] bytes,String mimeType,int maxDimensionPixels) {
        return callAsync(() -> {
            if(!"image/png".equals(mimeType) && !"image/jpeg".equals(mimeType))
                throw new IllegalArgumentException("Unsupported map image format");
            MapSettings settings=MapSettings.fromJson(new String(bytes,StandardCharsets.UTF_8));
            settings.resolution=EditorRenderQuality.exportResolution(settings);
            Dimension limit=maxDimensionPixels > 0 ? new Dimension(maxDimensionPixels,maxDimensionPixels) : null;
            MapParts parts=new MapParts();
            MapCreator creator=new MapCreator();
            creator.overrideMemoryMode(true);
            try(Image image=creator.createMap(settings,limit,parts)) {
                return ((WasmImage)image).encode(mimeType).await();
            } finally {
                parts.closeImages();
            }
        });
    }

    @JSExport public static JSPromise<JSObject> generateProject(int size,boolean blank,int regionCount,String locale,
            String title,double resolutionScale,String artPack,String vegetationBiomes,String fantasyStyle,String cityArtPack,String cityGroup,String selectedReliefPacks,String selectedCityGroups,double forestDensityPercent,String selectedMagicTypes,boolean randomMagicBiomes,int magicLocationCount,boolean magicLocationLabels,OpenProgress progress) {
        return callAsync(() -> {
            if(!EditorProjectFactory.isSupportedEditorGenerationSize(size)) throw new IllegalArgumentException("Unsupported map size");
            initialize();
            MapSettings settings=EditorProjectFactory.generateSettings(artPack,vegetationBiomes,fantasyStyle,cityArtPack,cityGroup,selectedReliefPacks,selectedCityGroups,selectedMagicTypes,randomMagicBiomes,magicLocationCount,magicLocationLabels);
            settings.editorForestDensityPercent=EditorProjectFactory.validateForestDensity(forestDensityPercent);
            settings.editorMagicLocationCount=nortantis.ArtProfileMagicLocations.validateCount(magicLocationCount);
            settings.editorMagicLocationTypes=nortantis.ArtProfileMagicLocations.validateSelection(selectedMagicTypes);
            settings.editorMagicLocationsRandomBiomes=randomMagicBiomes;
            settings.editorMagicLocationLabels=magicLocationLabels;
            EditorProjectFactory.applyDefaultProjectOptions(settings,size,blank,regionCount==0 ? null : regionCount,locale);
            EditorProjectFactory.fitResolutionToExactSquareSize(settings,size);
            double canonicalResolution=settings.resolution;
            settings.resolution=EditorRenderQuality.initialResolution(settings,canonicalResolution,resolutionScale);
            if(title!=null && !title.isBlank()) NameCreator.forcedTitle.set(title.trim());
            try {
                return replaceSession(settings,canonicalResolution,progress);
            } finally {
                NameCreator.forcedTitle.remove();
            }
        });
    }

    private static JSObject replaceSession(MapSettings settings,double canonicalResolution,OpenProgress progress) {
        EditorSession next=createSession(settings,null,message -> {
            String phase=MapCreator.progressPhaseKey(message);
            if(progress!=null && phase!=null) progress.report(phase);
        });
        EditorSession previous=session;
        double previousResolution=canonicalProjectResolution;
        boolean previousRenderValid=renderValid;
        double[][] previousTopology=topologyState;
        session=next;
        canonicalProjectResolution=canonicalResolution;
        renderValid=true;
        JSObject frame;
        try {
            frame=result(fullBounds(),true,true);
        } catch(RuntimeException | Error failure) {
            session=previous;
            canonicalProjectResolution=previousResolution;
            renderValid=previousRenderValid;
            topologyState=previousTopology;
            next.close();
            throw failure;
        }
        if(previous!=null) previous.close();
        return frame;
    }
    private static EditorSession createSession(MapSettings settings,Dimension dimensions,java.util.function.Consumer<String> progress) {
        MapParts parts=new MapParts();
        try {
            MapCreator creator=new MapCreator(progress);
            creator.overrideMemoryMode(true);
            creator.cacheMapBeforeAddingTextInLowMemoryMode(true);
            Image map=creator.createMap(settings,dimensions,parts);
            ensureEdits(settings);
            if(!settings.edits.isInitialized()) settings.edits.initializeCenterEdits(parts.graph.centers);
            settings.edits.hasIconEdits=true;
            if(settings.edits.regionEdits.isEmpty()) settings.edits.initializeRegionEdits(parts.graph.regions.values());
            // Older blank-map sessions could contain user-painted land with no regionId. Repair that project state when the Worker takes
            // ownership so region paint/boundary tools work immediately after reopening the project.
            ensureRegionsForUnassignedLand(settings,parts.graph);
            return new EditorSession(settings,parts,map,dimensions);
        } catch(RuntimeException e) { parts.closeImages(); throw e; }
    }
    private static void requireSession() { if(session==null) throw new IllegalStateException("No editor session"); }
    private static void requireRender() { requireSession(); if(!renderValid) throw new IllegalStateException("Reload the project after the renderer failed"); }
    private static IntRectangle fullBounds() { return new IntRectangle(0,0,session.map.getWidth(),session.map.getHeight()); }
    private static IntRectangle union(IntRectangle a,IntRectangle b) { return a==null ? b : a.add(b); }

    @JSExport public static JSPromise<JSObject> edit(byte[] bytes) {
        return callAsync(() -> {
            requireRender();
            JSONObject command=(JSONObject)new JSONParser().parse(new String(bytes,StandardCharsets.UTF_8));
            if(!isIncrementalCommand(command)) throw new IllegalArgumentException("Unknown editor command: " + command.get("type"));
            long startedAt=System.currentTimeMillis();
            MapSettings historyBefore=session.prepareHistory(command);
            MapSettings rollback=historyBefore==null ? session.settings.deepCopy() : historyBefore;
            long copiedAt=System.currentTimeMillis();
            boolean renderStarted=false;
            try {
                MapSettings settings=session.settings;
                List<MapText> textChanged=new ArrayList<>();
                String type=(String)command.get("type");
                boolean textBoundsWereCurrent=!settings.edits.textBoundsNeedRefresh;
                int textIndex=command.get("index") instanceof Number ? ((Number)command.get("index")).intValue() : -1;
                if(isTextCommand(command) && textIndex>=0 && textIndex<settings.edits.text.size())
                    textChanged.add(settings.edits.text.get(textIndex).deepCopy());
                boolean firstRegionPaint=isRegionColorCommand(command) && !settings.drawRegionColors;
                Set<Integer> changed;
                boolean terrain=type.equals("terrain.stroke") || type.equals("terrain.brush");
                if(terrain)
                    changed=applyTerrainCommandToSession(settings,command,session,true);
                else if(isRepeatedBrushCommand(command))
                    changed=applyRepeatedBrushCommand(settings,session.mapParts.graph,command,true,borderPadding(session));
                else changed=applyMapToolCommand(settings,session.mapParts.graph,command,true,borderPadding(session));
                long appliedAt=System.currentTimeMillis();
                // Only terrain commands have a precise change set. Other tools may change settings without center IDs.
                if(terrain && changed.isEmpty()) {
                    JSObject response=result(null,false,false,false);
                    if(timingLogging) editTiming(type,(int)(copiedAt-startedAt),(int)(appliedAt-copiedAt),0,
                        (int)(System.currentTimeMillis()-appliedAt),0,false,0);
                    return response;
                }
                IntRectangle bounds=null;
                int renderPasses=0;
                if(firstRegionPaint) {
                    renderStarted=true;
                    renderPasses=1;
                    EditorSession next=createSession(settings,session.maxDimensions,null);
                    next.copyHistoryFrom(session);
                    session.close(); session=next;
                    bounds=fullBounds();
                } else {
                    renderStarted=true;
                    MapCreator creator=new MapCreator();
                    if(timingLogging) creator.enableIncrementalTiming();
                    long passStartedAt=System.currentTimeMillis();
                    if(isTextCommand(command)) {
                        if(type.equals("text.add")) textChanged.add(settings.edits.text.get(settings.edits.text.size()-1));
                        else if(type.equals("text.update") && textIndex>=0 && textIndex<settings.edits.text.size()) textChanged.add(settings.edits.text.get(textIndex));
                        // A direct text edit only invalidates the changed label. The incremental draw below refreshes that label's bounds;
                        // unchanged labels can keep their already-current bounds instead of forcing TextDrawer to measure every label again.
                        if(textBoundsWereCurrent) settings.edits.textBoundsNeedRefresh=false;
                        if(!textChanged.isEmpty()) bounds=creator.incrementalUpdateText(settings,session.mapParts,session.map,textChanged);
                    } else bounds=creator.incrementalUpdateForCentersAndEdges(settings,session.mapParts,session.map,changed,null,false,!isIconPlacementCommand(type));
                    if(bounds!=null) {
                        renderPasses++;
                        if(timingLogging) logRenderPass(creator,renderPasses,passStartedAt,bounds);
                    }
                    // Coastline smoothing/dashed borders can schedule a second, larger repaint.
                    if(!creator.centersToRedrawLowPriority.isEmpty()) {
                        passStartedAt=System.currentTimeMillis();
                        if(timingLogging) creator.enableIncrementalTiming();
                        IntRectangle second=creator.incrementalUpdateForCentersAndEdges(settings,session.mapParts,session.map,
                            new HashSet<>(creator.centersToRedrawLowPriority.keySet()),null,true);
                        if(second!=null) {
                            renderPasses++;
                            if(timingLogging) logRenderPass(creator,renderPasses,passStartedAt,second);
                            bounds=union(bounds,second);
                        }
                    }
                }
                long renderedAt=System.currentTimeMillis();
                session.commitHistory(historyBefore,command);
                JSObject response=result(bounds,true,firstRegionPaint,commandMayChangeTopology(type),timingLogging);
                if(timingLogging) editTiming(type,(int)(copiedAt-startedAt),(int)(appliedAt-copiedAt),
                    (int)(renderedAt-appliedAt),(int)(System.currentTimeMillis()-renderedAt),changed.size(),true,renderPasses);
                return response;
            } catch(Exception error) {
                session.settings=rollback;
                // Validation/snap failures happen before any pixels are touched, so rollback is enough and the editor stays usable.
                // Once rendering starts, a thrown exception can leave a partial frame/graph mutation; require reload in that case.
                if(renderStarted) renderValid=false;
                throw error;
            }
        });
    }
    @JSExport public static JSPromise<JSObject> history(String action) {
        return callAsync(() -> {
            requireRender();
            if(!action.equals("undo") && !action.equals("redo")) throw new IllegalArgumentException("Invalid history action");
            try {
                HistoryFrame restored=restoreEditorHistoryFrame(session,action);
                return result(restored.bounds(),restored.changed(),false,restored.topologyChanged());
            } catch(Exception error) { renderValid=false; throw error; }
        });
    }
    private static boolean commandMayChangeTopology(String type) {
        // Only terrain and region tools mutate the center water/region state or the noisy center geometry exposed through polygon updates.
        // Text, icons/trees, roads and rivers can skip the O(center-count) topology diff after their pixel patch is rendered.
        return type.startsWith("terrain.") || type.startsWith("region.");
    }
    private static boolean isIconPlacementCommand(String type) {
        // addOrUpdateIconsFromEdits reports both the previous and replacement bounds for these commands, so they do not need the outer
        // terrain-effects expansion. Erase/clear commands keep the conservative path because removed free-icon bounds are not carried
        // through EditorCommands today.
        return type.equals("icon.center.set") || type.equals("trees.center.set") || type.equals("trees.stroke");
    }
    @JSExport public static JSPromise<Uint8Array> currentProject() {
        return callAsync(() -> {
            requireSession();
            double renderResolution=session.settings.resolution;
            try {
                if(Double.isFinite(canonicalProjectResolution) && canonicalProjectResolution > 0.0)
                    session.settings.resolution=canonicalProjectResolution;
                return toJsBytes(session.settings.toJsonString().getBytes(StandardCharsets.UTF_8));
            } finally {
                session.settings.resolution=renderResolution;
            }
        });
    }
    @JSExport public static JSPromise<JSObject> query(String operation,byte[] bytes) {
        return callAsync(() -> {
            requireRender();
            JSONObject command=bytes.length==0 ? new JSONObject() : (JSONObject)new JSONParser().parse(new String(bytes,StandardCharsets.UTF_8));
            String json = switch(operation) {
                case "topology" -> "{\"ok\":true,\"polygons\":"+topology()+"}";
                case "region-color" -> regionColorJson(session.settings,session.mapParts.graph,command,true,borderPadding(session));
                case "text-pick" -> textPickJson(session,command);
                case "icons" -> iconAssetsJson(session.settings);
                case "brush-selection" -> brushSelectionJson(selectCentersForBrushPreview(session.mapParts.graph,
                        readGraphPointScaled(session.settings,command,true,borderPadding(session)),
                        ((Number)command.get("radius")).doubleValue()*(session.settings.resolution == 0.0 ? 1.0 : session.settings.resolution),
                        command.get("type")),session);
                case "path-preview" -> pathPreview(command);
                default -> throw new IllegalArgumentException("Unknown editor query: "+operation);
            };
            // Generic Promise values are not automatically converted from Java String to JS string.
            return parseJson(json);
        });
    }
    @JSBody(params={"type","snapshotMs","commandMs","renderMs","responseMs","centers","changed","renderPasses"},script="console.debug('[nortantis-teavm-java] edit:timing', {type:type,snapshotMs:snapshotMs,commandMs:commandMs,renderMs:renderMs,responseMs:responseMs,centers:centers,changed:changed,renderPasses:renderPasses});")
    private static native void editTiming(String type,int snapshotMs,int commandMs,int renderMs,int responseMs,int centers,boolean changed,int renderPasses);
    private static void logRenderPass(MapCreator creator,int pass,long startedAt,IntRectangle bounds) {
        renderPassTiming(pass,(int)(System.currentTimeMillis()-startedAt),bounds.width,bounds.height,
            JSONObject.toJSONString(creator.getIncrementalTiming()));
    }
    @JSBody(params={"pass","durationMs","replaceWidth","replaceHeight","stages"},script="console.debug('[nortantis-teavm-java] render:pass', {pass:pass,durationMs:durationMs,replaceWidth:replaceWidth,replaceHeight:replaceHeight,stages:JSON.parse(stages)});")
    private static native void renderPassTiming(int pass,int durationMs,int replaceWidth,int replaceHeight,String stages);
    @JSBody(params="json",script="return JSON.parse(json);")
    private static native JSObject parseJson(String json);
    @JSBody(params="bytes",script="return new Uint8Array(bytes);")
    private static native Uint8Array toJsBytes(byte[] bytes);
    private static String pathPreview(JSONObject command) {
        List<Point> line=readLineGraphPoints(session.settings,command,true,borderPadding(session));
        String type=command.get("type") instanceof String ? (String)command.get("type") : "";
        if(type.equals("region.islands.lasso")) {
            List<Point> closed=closePolygon(line);
            return pathPreviewJson(closed,selectLandComponentsFullyInsideLasso(session.settings,session.mapParts.graph,closed),session);
        }
        double spacing=averageNeighborDistance(session.mapParts.graph);
        double radius=command.get("radius") instanceof Number ? ((Number)command.get("radius")).doubleValue()*session.settings.resolution : Math.max(8.0,spacing*0.5);
        if(type.startsWith("region.boundary")) {
            SnappedBoundary snapped=snapBoundaryToRegionEdges(session.settings,session.mapParts.graph,line,radius);
            if(snapped!=null && !snapped.points().isEmpty()) line=snapped.points();
        } else if(type.startsWith("river.")) {
            SnappedPath snapped=snapLineToGraphEdges(session.mapParts.graph,line,radius);
            if(snapped!=null && !snapped.points().isEmpty()) line=snapped.points();
        }
        return pathPreviewJson(line,centersNearBoundaryLine(session.settings,session.mapParts.graph,line,Math.max(radius,spacing*0.65)),session);
    }
    @JSExport public static JSPromise<JSObject> iconPreview(String type,String group,String name,String artPack) {
        return callAsync(() -> {
            requireSession();
            ImageAndMasks icon=findEditorIconPreview(session.settings,artPack,IconType.valueOf(type),group,name);
            if(icon==null) throw new IllegalArgumentException("Missing icon");
            double scale=Math.min(96.0/icon.image.getWidth(),96.0/icon.image.getHeight());
            try(Image scaled=icon.image.scale(org.imgscalr.Scalr.Method.QUALITY,Math.max(1,(int)Math.round(icon.image.getWidth()*scale)),Math.max(1,(int)Math.round(icon.image.getHeight()*scale)))) {
                return frame(((WasmImage)scaled).rgba(new IntRectangle(0,0,scaled.getWidth(),scaled.getHeight())),0,0,scaled.getWidth(),scaled.getHeight(),"{}",null,null,false);
            }
        });
    }
    private static String topology() {
        StringBuilder json=new StringBuilder();
        appendPolygonsJson(json,new HashSet<>(session.mapParts.graph.centers),session,true);
        return json.toString();
    }
    private static String topologyChanges(boolean full) {
        List<Center> centers=session.mapParts.graph.centers;
        if(full || topologyState==null || topologyState.length!=centers.size())
            topologyState=new double[centers.size()][];
        Set<Center> updates=new LinkedHashSet<>();
        // Smoothing may move shared corners beyond the brush's selected centers.
        // Compare numeric geometry everywhere, but serialize only changed polygons.
        for(Center center:centers) {
            CenterEdit edit=session.settings.edits.centerEdits.get(center.index);
            Integer region=edit!=null ? edit.regionId : center.region==null ? null : center.region.id;
            int length=5+center.corners.size()*2;
            if(topologyScratch.length<length) topologyScratch=new double[length];
            topologyScratch[0]=center.loc.x; topologyScratch[1]=center.loc.y;
            topologyScratch[2]=(edit!=null ? edit.isWater : center.isWater) ? 1 : 0;
            topologyScratch[3]=(edit!=null ? edit.isLake : center.isLake) ? 1 : 0;
            topologyScratch[4]=region==null ? -1 : region;
            for(int i=0;i<center.corners.size();i++) {
                var corner=center.corners.get(i);
                Point point=corner==null ? null : corner.loc;
                topologyScratch[5+i*2]=point==null ? Double.POSITIVE_INFINITY : point.x;
                topologyScratch[6+i*2]=point==null ? Double.POSITIVE_INFINITY : point.y;
            }
            double[] previous=topologyState[center.index];
            boolean different=previous==null || previous.length!=length;
            for(int i=0;!different && i<length;i++) different=previous[i]!=topologyScratch[i];
            if(different) {
                topologyState[center.index]=Arrays.copyOf(topologyScratch,length);
                updates.add(center);
            }
        }
        StringBuilder json=new StringBuilder();
        appendPolygonsJson(json,updates,session,true);
        return json.toString();
    }
    private static String metadata() {
        return sessionMetadataJson(session);
    }
    private static JSObject result(IntRectangle bounds,boolean changed,boolean includeTopology) {
        return result(bounds,changed,includeTopology,true);
    }
    private static JSObject result(IntRectangle bounds,boolean changed,boolean includeTopology,boolean topologyMayHaveChanged) {
        return result(bounds,changed,includeTopology,topologyMayHaveChanged,false);
    }
    private static JSObject result(IntRectangle bounds,boolean changed,boolean includeTopology,boolean topologyMayHaveChanged,boolean logTiming) {
        IntRectangle clipped=bounds==null ? null : bounds.findIntersection(fullBounds());
        if(clipped!=null && clipped.isEmpty()) clipped=null;
        long startedAt=logTiming ? System.currentTimeMillis() : 0;
        Uint8ClampedArray rgba=clipped==null ? null : ((WasmImage)session.map).rgba(clipped);
        long rgbaAt=logTiming ? System.currentTimeMillis() : 0;
        String polygons=includeTopology ? topologyChanges(true) : changed && topologyMayHaveChanged ? topologyChanges(false) : null;
        long topologyAt=logTiming ? System.currentTimeMillis() : 0;
        JSObject response=frame(rgba,clipped==null ? 0 : clipped.x,clipped==null ? 0 : clipped.y,clipped==null ? 0 : clipped.width,
            clipped==null ? 0 : clipped.height,metadata(),includeTopology ? polygons : null,includeTopology ? null : polygons,changed);
        if(logTiming) frameTiming((int)(rgbaAt-startedAt),(int)(topologyAt-rgbaAt),(int)(System.currentTimeMillis()-topologyAt),
            clipped==null ? 0 : clipped.width,clipped==null ? 0 : clipped.height);
        return response;
    }
    @JSBody(params={"rgbaMs","topologyMs","frameMs","width","height"},script="console.debug('[nortantis-teavm-java] frame:timing', {rgbaMs:rgbaMs,topologyMs:topologyMs,frameMs:frameMs,patchWidth:width,patchHeight:height,patchArea:width*height});")
    private static native void frameTiming(int rgbaMs,int topologyMs,int frameMs,int width,int height);
    @JSBody(params={"rgba","x","y","width","height","metadata","topology","updates","changed"},script="return {handled:true,ok:true,rgba:rgba,x:x,y:y,width:width,height:height,metadata:JSON.parse(metadata),polygons:topology===null?null:JSON.parse(topology),polygonUpdates:updates===null?null:JSON.parse(updates),changed:changed};")
    private static native JSObject frame(Uint8ClampedArray rgba,int x,int y,int width,int height,String metadata,String topology,String updates,boolean changed);
}
