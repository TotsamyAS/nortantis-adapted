package nortantis.teavm.platform;

import java.util.List;
import java.util.Arrays;
import nortantis.Stroke;
import nortantis.StrokeType;
import nortantis.geom.FloatPoint;
import nortantis.geom.IntRectangle;
import nortantis.platform.*;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSObject;

/** Implements the existing Java drawing boundary on a Worker's OffscreenCanvas. */
final class WasmPainter extends Painter
{
    private final WasmImage target;
    private final CanvasContext context;
    private final DrawQuality quality;
    private Color color = new WasmColor(0, false);
    private Font font = new WasmFont("Serif", FontStyle.Plain, 12);
    private boolean disposed;

    WasmPainter(WasmImage target, DrawQuality quality)
    {
        this.target = target;
        this.quality = quality;
        context = context(target.canvas());
        context.save();
        context.translate(target.xOffset, target.yOffset);
        context.beginPath();
        context.rect(0, 0, target.getWidth(), target.getHeight());
        context.clip();
        context.setImageSmoothingEnabled(true);
        context.setImageSmoothingQuality(quality == DrawQuality.High ? "high" : "low");
        setColor(color);
        setFont(font);
        setBasicStroke(1);
    }

    @Override public void drawImage(Image image, int x, int y) { drawImage(image,x,y,image.getWidth(),image.getHeight()); }
    @Override public void drawImage(Image image, int x, int y, int width, int height)
    {
        WasmImage source = (WasmImage) image;
        context.save();
        context.beginPath();
        context.rect(x,y,width,height);
        context.clip();
        context.drawImage(source.canvas(),source.xOffset,source.yOffset,image.getWidth(),image.getHeight(),x,y,width,height);
        context.restore();
        drawnRectangle(x,y,width,height);
    }
    @Override public void setAlphaComposite(AlphaComposite composite) { setAlphaComposite(composite,1); }
    @Override public void setAlphaComposite(AlphaComposite composite, float alpha)
    {
        context.setGlobalAlpha(alpha);
        context.setGlobalCompositeOperation(switch(composite) {
            case SrcOver -> "source-over"; case Src -> "copy"; case SrcAtop -> "source-atop";
            case DstIn -> "destination-in"; case Dst -> "destination-over"; case DstOver -> "destination-over";
            case SrcIn -> "source-in"; case SrcOut -> "source-out"; case DstOut -> "destination-out";
            case DstAtop -> "destination-atop"; case Xor -> "xor"; case Clear -> "destination-out";
        });
        if (composite == AlphaComposite.Dst) context.setGlobalAlpha(0);
    }
    private static String css(Color color) { return "rgba("+color.getRed()+","+color.getGreen()+","+color.getBlue()+","+(color.getAlpha()/255.0)+")"; }
    @Override public void setColor(Color color) { this.color = color; context.setFillStyle(css(color)); context.setStrokeStyle(css(color)); }
    @Override public Color getColor() { return color; }
    @Override public void drawRect(int x,int y,int w,int h) { context.strokeRect(x,y,w,h); target.drawn(); }
    @Override public void fillRect(int x,int y,int w,int h) {
        context.save(); context.beginPath(); context.rect(x,y,w,h); context.clip(); context.fillRect(x,y,w,h); context.restore(); drawnRectangle(x,y,w,h);
    }
    private void drawnRectangle(int x,int y,int width,int height) {
        double[] m=transformValues(context);
        double x0=m[0]*x+m[2]*y+m[4], y0=m[1]*x+m[3]*y+m[5];
        double dx=m[0]*width, dy=m[1]*width, ex=m[2]*height, ey=m[3]*height;
        int left=(int)Math.floor(x0+Math.min(0,dx)+Math.min(0,ex));
        int top=(int)Math.floor(y0+Math.min(0,dy)+Math.min(0,ey));
        int right=(int)Math.ceil(x0+Math.max(0,dx)+Math.max(0,ex));
        int bottom=(int)Math.ceil(y0+Math.max(0,dy)+Math.max(0,ey));
        target.drawn(new IntRectangle(left,top,right-left,bottom-top));
    }
    @Override public void rotate(double angle,double x,double y) { context.translate(x,y); context.rotate(angle); context.translate(-x,-y); }
    @Override public void translate(double x,double y) { context.translate(x,y); }
    @Override public void setFont(Font font)
    {
        this.font = font;
        String family = font.getFamily().replace("\\", "\\\\").replace("\"", "\\\"");
        if (family.equalsIgnoreCase("Serif")) family = "serif";
        else if (family.equalsIgnoreCase("SansSerif") || family.equalsIgnoreCase("Dialog")) family = "sans-serif";
        else if (family.equalsIgnoreCase("Monospaced") || family.equalsIgnoreCase("DialogInput")) family = "monospace";
        else family = "\"" + family + "\"";
        context.setFont((font.isItalic() ? "italic " : "") +
            (font.getStyle() == FontStyle.Bold || font.getStyle() == FontStyle.BoldItalic ? "bold " : "") + font.getSize()+"px "+family);
    }
    @Override public Font getFont() { return font; }
    @Override public void drawString(String text,double x,double y) { context.fillText(text,x,y); target.drawn(); }
    private static final class CanvasTransform extends Transform
    {
        final JSObject value;
        CanvasTransform(JSObject value) { this.value = value; }
    }
    @Override public Transform getTransform() { return new CanvasTransform(context.getTransform()); }
    @Override public void setTransform(Transform transform) { context.setTransform(((CanvasTransform)transform).value); }
    private void path(int[] xs,int[] ys,boolean closed)
    {
        if (xs.length != ys.length) throw new IllegalArgumentException("Polygon coordinate lengths differ");
        context.beginPath();
        for(int i=0;i<xs.length;i++) { if(i==0) context.moveTo(xs[i],ys[i]); else context.lineTo(xs[i],ys[i]); }
        if(closed) context.closePath();
    }
    @Override public void fillPolygon(int[] xs,int[] ys) {
        if(xs.length != ys.length) throw new IllegalArgumentException("Polygon coordinate lengths differ");
        if(quality == DrawQuality.High) { path(xs,ys,true); context.fill("evenodd"); }
        else {
            // Normal Java2D fills do not antialias. Region-index images contain
            // encoded IDs, so blending adjacent triangles corrupts those IDs.
            double[] m=transformValues(context);
            double[] x=new double[xs.length], y=new double[ys.length];
            for(int i=0;i<xs.length;i++) {
                // Java2D's normal shape pipeline normalizes vertices to quarter pixels.
                x[i]=Math.floor(m[0]*xs[i]+m[2]*ys[i]+m[4]+0.25)+0.25;
                y[i]=Math.floor(m[1]*xs[i]+m[3]*ys[i]+m[5]+0.25)+0.25;
            }
            fillSpans(context,polygonSpans(x,y,target.xOffset+target.getWidth(),target.yOffset+target.getHeight()));
        }
        target.drawn();
    }

    // Scan conversion belongs to the drawing adapter, not the map algorithms.
    // Half-open spans assign a shared edge to exactly one polygon.
    static int[] polygonSpans(double[] xs,double[] ys,int width,int height) {
        if(xs.length < 3) return new int[0];
        double minY=ys[0], maxY=ys[0];
        for(double y:ys) { minY=Math.min(minY,y); maxY=Math.max(maxY,y); }
        int first=Math.max(0,(int)Math.ceil(minY-0.5));
        int last=Math.min(height,(int)Math.ceil(maxY-0.5));
        int[] spans=new int[Math.max(0,last-first)*3];
        double[] crossings=new double[xs.length];
        int count=0;
        for(int row=first;row<last;row++) {
            double scan=row+0.5;
            int n=0;
            for(int i=0,j=xs.length-1;i<xs.length;j=i++) {
                int low=ys[i]<ys[j] ? i : j, high=low==i ? j : i;
                if(ys[low]<=scan && scan<ys[high])
                    crossings[n++]=xs[low]+(scan-ys[low])*(xs[high]-xs[low])/(ys[high]-ys[low]);
            }
            Arrays.sort(crossings,0,n);
            for(int i=0;i+1<n;i+=2) {
                int left=Math.max(0,(int)Math.ceil(crossings[i]-0.5));
                int right=Math.min(width,(int)Math.ceil(crossings[i+1]-0.5));
                if(right<=left) continue;
                if(count+3>spans.length) spans=Arrays.copyOf(spans,Math.max(count+3,spans.length*2));
                spans[count++]=left; spans[count++]=row; spans[count++]=right-left;
            }
        }
        return Arrays.copyOf(spans,count);
    }
    @Override public void drawPolygon(int[] xs,int[] ys) { path(xs,ys,true); context.stroke(); target.drawn(); }
    @Override public void drawPolyline(int[] xs,int[] ys) { path(xs,ys,false); context.stroke(); target.drawn(); }
    @Override public void drawPolygonFloat(List<FloatPoint> points)
    {
        context.beginPath();
        for(int i=0;i<points.size();i++) { FloatPoint p=points.get(i); if(i==0) context.moveTo(p.x,p.y); else context.lineTo(p.x,p.y); }
        context.closePath(); context.stroke(); target.drawn();
    }
    @Override public void setGradient(float x1,float y1,Color c1,float x2,float y2,Color c2) { gradient(context,x1,y1,css(c1),x2,y2,css(c2)); }
    @Override public void setBasicStroke(float width) { stroke(width,"round",new double[0]); }
    @Override public void setStrokeToSolidLineWithNoEndDecorations(float width) { stroke(width,"butt",new double[0]); }
    private void stroke(double width,String cap,double[] dash) { context.setLineWidth(width); context.setLineCap(cap); context.setLineJoin("round"); context.setLineDash(dash); }
    @Override public void setStroke(Stroke stroke,double resolution)
    {
        double scale=stroke.width*resolution;
        if(stroke.type==StrokeType.Solid) stroke(scale,"round",new double[0]);
        else if(stroke.type==StrokeType.Dashes) stroke(scale,"butt",new double[]{6*scale,3*scale});
        else if(stroke.type==StrokeType.Rounded_Dashes) stroke(scale,"round",new double[]{6*scale,4*scale});
        else if(stroke.type==StrokeType.Dots) { double dot=scale*(3.9f/2.7f); stroke(dot,"round",new double[]{0,2*dot}); }
        else throw new IllegalArgumentException("Unknown stroke type");
    }
    @Override public void drawLine(int x1,int y1,int x2,int y2) { drawLine((float)x1,(float)y1,(float)x2,(float)y2); }
    @Override public void drawLine(float x1,float y1,float x2,float y2) { context.beginPath(); context.moveTo(x1,y1); context.lineTo(x2,y2); context.stroke(); target.drawn(); }
    private void oval(int x,int y,int w,int h) { context.beginPath(); if(w>=0 && h>=0) context.ellipse(x+w/2.0,y+h/2.0,w/2.0,h/2.0,0,0,Math.PI*2); }
    @Override public void drawOval(int x,int y,int w,int h) { oval(x,y,w,h); context.stroke(); target.drawn(); }
    @Override public void fillOval(int x,int y,int w,int h) { oval(x,y,w,h); context.fill(); target.drawn(); }
    @Override public int stringWidth(String text) { return (int)Math.round(measure(context,text,"width")); }
    @Override public int charWidth(char c) { return stringWidth(String.valueOf(c)); }
    @Override public int getFontAscent() { return (int)Math.ceil(measure(context,"Mg","fontBoundingBoxAscent")); }
    @Override public int getFontDescent() { return (int)Math.ceil(measure(context,"Mg","fontBoundingBoxDescent")); }
    @Override public void setClip(int x,int y,int w,int h) { context.beginPath(); context.rect(x,y,w,h); context.clip(); }
    @Override public void dispose() { if(!disposed) { context.restore(); disposed=true; } }

    @JSBody(params="canvas",script="return canvas.getContext('2d', {willReadFrequently:true});")
    private static native CanvasContext context(JSObject canvas);
    @JSBody(params="ctx",script="var m=ctx.getTransform(); return [m.a,m.b,m.c,m.d,m.e,m.f];")
    private static native double[] transformValues(CanvasContext ctx);
    @JSBody(params={"ctx","spans"},script="if(spans.length===0) return; ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.beginPath(); for(var i=0;i<spans.length;i+=3) ctx.rect(spans[i],spans[i+1],spans[i+2],1); ctx.clip(); ctx.fill(); ctx.restore();")
    private static native void fillSpans(CanvasContext ctx,int[] spans);
    @JSBody(params={"ctx","text","field"},script="var m=ctx.measureText(text); return m[field] === undefined ? m[field.replace('fontBoundingBox','actualBoundingBox')] : m[field];")
    private static native double measure(CanvasContext ctx,String text,String field);
    @JSBody(params={"ctx","x1","y1","c1","x2","y2","c2"},script="var g=ctx.createLinearGradient(x1,y1,x2,y2); g.addColorStop(0,c1); g.addColorStop(1,c2); ctx.fillStyle=g; ctx.strokeStyle=g;")
    private static native void gradient(CanvasContext ctx,double x1,double y1,String c1,double x2,double y2,String c2);
}
