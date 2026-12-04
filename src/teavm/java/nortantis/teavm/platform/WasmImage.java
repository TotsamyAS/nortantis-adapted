package nortantis.teavm.platform;

import java.util.Arrays;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import nortantis.geom.IntRectangle;
import nortantis.platform.*;
import org.imgscalr.Scalr.Method;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSBuffer;
import org.teavm.jso.JSBufferType;
import org.teavm.jso.JSObject;
import org.teavm.jso.core.JSPromise;
import org.teavm.jso.typedarrays.Uint8ClampedArray;

/** CPU samples plus an on-demand OffscreenCanvas. Subimages share the original samples. */
public final class WasmImage extends Image
{
    public static WasmImage fromBitmap(JSObject bitmap, ImageType type)
    {
        WasmImage image = new WasmImage(bitmapWidth(bitmap), bitmapHeight(bitmap), type);
        drawBitmap(image.canvas(), bitmap);
        image.drawn();
        return image;
    }

    @JSBody(params="bitmap", script="return bitmap.width;")
    private static native int bitmapWidth(JSObject bitmap);
    @JSBody(params="bitmap", script="return bitmap.height;")
    private static native int bitmapHeight(JSObject bitmap);
    @JSBody(params={"canvas","bitmap"}, script="canvas.getContext('2d').drawImage(bitmap,0,0); bitmap.close();")
    private static native void drawBitmap(JSObject canvas, JSObject bitmap);

    public JSPromise<JSObject> encode(String mimeType)
    {
        return encodeCanvas(canvas(), mimeType);
    }

    @JSBody(params={"canvas","mimeType"}, script="return canvas.convertToBlob({type:mimeType,quality:0.95});")
    private static native JSPromise<JSObject> encodeCanvas(JSObject canvas, String mimeType);
    private final WasmImage root;
    final int xOffset, yOffset;
    private final int width, height;
    private int[] samples;
    private JSObject canvas;
    private boolean canvasDirty;
    private boolean samplesDirty;
    private IntRectangle canvasDirtyBounds;
    private IntRectangle samplesDirtyBounds;
    private int uploadVersion;
    private boolean closed;
    // Canvas calls are synchronous and Worker operations are serialized. Reuse one transfer buffer.
    private static ByteBuffer transferPixels;

    private static ByteBuffer pixelBuffer(int byteCount)
    {
        if (transferPixels == null || transferPixels.capacity() < byteCount)
            transferPixels = ByteBuffer.allocateDirect(byteCount).order(ByteOrder.LITTLE_ENDIAN);
        transferPixels.clear();
        transferPixels.limit(byteCount);
        return transferPixels;
    }

    public WasmImage(int width, int height, ImageType type)
    {
        super(type);
        if (width <= 0 || height <= 0) throw new IllegalArgumentException("Invalid image dimensions");
        this.width = width;
        this.height = height;
        root = this;
        xOffset = yOffset = 0;
        samples = new int[Math.multiplyExact(width, height)];
        if (type == ImageType.RGB) Arrays.fill(samples, 0xff000000);
        canvasDirty = true;
        canvasDirtyBounds = new IntRectangle(0, 0, width, height);
    }

    private WasmImage(WasmImage parent, IntRectangle bounds)
    {
        super(parent.getType());
        if (bounds.x < 0 || bounds.y < 0 || bounds.width <= 0 || bounds.height <= 0
                || bounds.x + bounds.width > parent.width || bounds.y + bounds.height > parent.height)
            throw new IllegalArgumentException("Subimage outside image");
        root = parent.root;
        xOffset = parent.xOffset + bounds.x;
        yOffset = parent.yOffset + bounds.y;
        width = bounds.width;
        height = bounds.height;
    }

    private void checkOpen()
    {
        if (closed || root.closed) throw new IllegalStateException("Image is closed");
    }

    @Override public int getWidth() { return width; }
    @Override public int getHeight() { return height; }
    @Override public Painter createPainter(DrawQuality quality) { checkOpen(); return new WasmPainter(this, quality); }
    @Override public Image getSubImage(IntRectangle bounds) { checkOpen(); return new WasmImage(this, bounds); }
    @Override public Image deepCopy() { return copySubImage(new IntRectangle(0, 0, width, height), false); }
    @Override public Image copyAndAddAlphaChanel() { return copySubImage(new IntRectangle(0, 0, width, height), true); }

    @Override public Image copySubImage(IntRectangle bounds, boolean addAlphaChanel)
    {
        checkOpen();
        WasmImage copy = new WasmImage(bounds.width, bounds.height, addAlphaChanel ? ImageType.ARGB : getType());
        if (root.samplesDirty && !isGrayscaleOrBinary() && bounds.x >= 0 && bounds.y >= 0
                && bounds.x + bounds.width <= width && bounds.y + bounds.height <= height)
        {
            // IconDrawer requests a tiny snippet for each icon. Reading the whole map here
            // made that existing optimization quadratic in map area and icon count.
            copy.canvas = createCanvas(copy.width, copy.height);
            copyCanvasRegion(canvas(), copy.canvas, xOffset + bounds.x, yOffset + bounds.y, bounds.width, bounds.height);
            copy.canvasDirty = false;
            copy.canvasDirtyBounds = null;
            copy.samplesDirty = true;
            copy.samplesDirtyBounds = new IntRectangle(0, 0, copy.width, copy.height);
            return copy;
        }
        if (copy.getType() == getType() || (getType() == ImageType.RGB && copy.getType() == ImageType.ARGB))
        {
            readCanvas();
            int left = Math.max(0, bounds.x), right = Math.min(width, bounds.x + bounds.width);
            if (right > left)
                for (int y = Math.max(0, bounds.y); y < Math.min(height, bounds.y + bounds.height); y++)
                    System.arraycopy(root.samples, (yOffset + y) * root.width + xOffset + left,
                            copy.samples, (y - bounds.y) * copy.width + left - bounds.x, right - left);
            return copy;
        }
        try (PixelReader reader = createPixelReader(); PixelWriter writer = copy.createPixelWriter())
        {
            for (int y = Math.max(0, bounds.y); y < Math.min(height, bounds.y + bounds.height); y++)
                for (int x = Math.max(0, bounds.x); x < Math.min(width, bounds.x + bounds.width); x++)
                    if (copy.isGrayscaleOrBinary()) writer.setGrayLevel(x - bounds.x, y - bounds.y, reader.getGrayLevel(x, y));
                    else writer.setRGB(x - bounds.x, y - bounds.y, reader.getRGB(x, y));
        }
        return copy;
    }

    @Override public Image scale(Method method, int width, int height)
    {
        WasmImage result = new WasmImage(width, height, getType());
        try (Painter painter = result.createPainter(method == Method.SPEED ? DrawQuality.Normal : DrawQuality.High))
        {
            painter.drawImage(this, 0, 0, width, height);
        }
        return result;
    }

    JSObject canvas()
    {
        checkOpen();
        if (root.canvas == null) root.canvas = createCanvas(root.width, root.height);
        if (root.canvasDirty)
        {
            IntRectangle bounds = root.canvasDirtyBounds;
            ByteBuffer rgba = pixelBuffer(Math.multiplyExact(bounds.width * bounds.height, 4));
            int index = 0;
            for (int y = bounds.y; y < bounds.y + bounds.height; y++)
            for (int x = bounds.x; x < bounds.x + bounds.width; x++)
            {
                int rgb = root.toRGB(root.samples[y * root.width + x]);
                rgba.putInt(index++ * 4, (rgb & 0xff00ff00) | (rgb >>> 16 & 255) | ((rgb & 255) << 16));
            }
            putPixels(root.canvas, rgba, bounds.width, bounds.height, bounds.x, bounds.y);
            root.canvasDirty = false;
            root.canvasDirtyBounds = null;
            root.uploadVersion++;
        }
        return root.canvas;
    }

    void drawn() { drawn(new IntRectangle(xOffset, yOffset, width, height)); }

    // Bounds are in root-canvas coordinates (the Painter transform includes subimage offsets).
    void drawn(IntRectangle bounds)
    {
        IntRectangle clipped = bounds.findIntersection(new IntRectangle(xOffset, yOffset, width, height));
        if (clipped == null || clipped.isEmpty()) return;
        root.samplesDirtyBounds = root.samplesDirtyBounds == null ? clipped : root.samplesDirtyBounds.add(clipped);
        root.samplesDirty = true;
    }

    private void readCanvas()
    {
        checkOpen();
        if (!root.samplesDirty) return;
        IntRectangle bounds = root.samplesDirtyBounds;
        ByteBuffer rgba = pixelBuffer(Math.multiplyExact(bounds.width * bounds.height, 4));
        readPixels(root.canvas, rgba, bounds.width, bounds.height, bounds.x, bounds.y);
        int index = 0;
        for (int y = bounds.y; y < bounds.y + bounds.height; y++)
        for (int x = bounds.x; x < bounds.x + bounds.width; x++)
        {
            int packed = rgba.getInt(index++ * 4);
            int r = packed & 255, g = packed >>> 8 & 255, b = packed >>> 16 & 255, a = packed >>> 24;
            root.samples[y * root.width + x] = isGrayscaleOrBinary() ? Math.round(r * getMaxPixelLevel() / 255f)
                    : ((hasAlpha() ? a : 255) << 24) | r << 16 | g << 8 | b;
        }
        root.samplesDirty = false;
        root.samplesDirtyBounds = null;
    }

    private int toRGB(int sample)
    {
        if (!isGrayscaleOrBinary()) return sample;
        int gray = getType() == ImageType.Binary ? sample * 255 : getType() == ImageType.Grayscale16Bit ? sample >>> 8 : sample;
        return 0xff000000 | gray << 16 | gray << 8 | gray;
    }

    /** A fresh transferable buffer. Never detach the runtime's image storage. */
    public Uint8ClampedArray rgba(IntRectangle bounds)
    {
        return getPixels(canvas(), xOffset + bounds.x, yOffset + bounds.y, bounds.width, bounds.height);
    }

    @Override protected PixelReader innerCreateNewPixelReader(IntRectangle bounds) { readCanvas(); return new Pixels(bounds); }
    @Override protected PixelReaderWriter innerCreateNewPixelReaderWriter(IntRectangle bounds) { readCanvas(); return new Pixels(bounds); }
    @Override protected PixelWriter innerCreateNewPixelWriter(IntRectangle bounds) { readCanvas(); return new Pixels(bounds); }

    private final class Pixels implements PixelReaderWriter
    {
        private final IntRectangle writeBounds;
        private int dirtyVersion = -1;
        Pixels(IntRectangle bounds)
        {
            IntRectangle local = new IntRectangle(0, 0, width, height);
            if (bounds != null) local = local.findIntersection(bounds);
            writeBounds = local == null || local.isEmpty() ? null
                    : new IntRectangle(local.x + xOffset, local.y + yOffset, local.width, local.height);
        }
        private void writing()
        {
            // A retained writer can be reused after a Painter or canvas upload.
            if (root.samplesDirty) readCanvas();
            if (dirtyVersion == root.uploadVersion || writeBounds == null) return;
            root.canvasDirtyBounds = root.canvasDirtyBounds == null ? writeBounds : root.canvasDirtyBounds.add(writeBounds);
            root.canvasDirty = true;
            dirtyVersion = root.uploadVersion;
        }
        private int index(int x, int y)
        {
            checkOpen();
            if (x < 0 || y < 0 || x >= width || y >= height) throw new IndexOutOfBoundsException();
            return (yOffset + y) * root.width + xOffset + x;
        }
        public int getGrayLevel(int x, int y) { return isGrayscaleOrBinary() ? root.samples[index(x,y)] : getRGB(x,y) >>> 16 & 255; }
        public int getRGB(int x, int y) { return toRGB(root.samples[index(x,y)]); }
        public int getAlpha(int x, int y) { return hasAlpha() ? getRGB(x,y) >>> 24 : 255; }
        public Color getPixelColor(int x, int y) { return new WasmColor(getRGB(x,y), hasAlpha()); }
        public float getNormalizedPixelLevel(int x, int y) { return getGrayLevel(x,y) / (float) getMaxPixelLevel(); }
        public int getBandLevel(int x, int y, int band)
        {
            if (isGrayscaleOrBinary()) return band == 3 ? 255 : getType() == ImageType.Binary ? getGrayLevel(x,y) * 255 : getGrayLevel(x,y);
            return getRGB(x,y) >>> (band == 3 ? 24 : (2 - band) * 8) & 255;
        }
        public void setGrayLevel(int x, int y, int level)
        {
            if (!isGrayscaleOrBinary()) { setBandLevel(x,y,0,level); return; }
            writing();
            root.samples[index(x,y)] = level & getMaxPixelLevel();
        }
        public void setBandLevel(int x, int y, int band, int level)
        {
            if (isGrayscaleOrBinary()) { if (band != 3) setGrayLevel(x,y,level); return; }
            int shift = band == 3 ? 24 : (2 - band) * 8;
            setRGB(x,y,(getRGB(x,y) & ~(255 << shift)) | (level & 255) << shift);
        }
        public void setRGB(int x, int y, int rgb)
        {
            if (isGrayscaleOrBinary())
            {
                int gray = rgb >>> 16 & 255;
                setGrayLevel(x,y,getType() == ImageType.Grayscale16Bit ? gray * 257 : gray);
            }
            else { writing(); root.samples[index(x,y)] = hasAlpha() ? rgb : rgb | 0xff000000; }
        }
        public void setRGB(int x,int y,int r,int g,int b) { setRGB(x,y,r,g,b,255); }
        public void setRGB(int x,int y,int r,int g,int b,int a) { setRGB(x,y,a << 24 | r << 16 | g << 8 | b); }
        public void setPixelColor(int x,int y,Color color) { setRGB(x,y,color.getRGB()); }
        public void refreshRegion(IntRectangle bounds) { readCanvas(); }
        public void close() { }
    }

    @Override public void close()
    {
        closed = true;
        if (root == this) { samples = null; canvas = null; }
    }

    @JSBody(params = {"width", "height"}, script = "return new OffscreenCanvas(width, height);")
    private static native JSObject createCanvas(int width, int height);
    @JSBody(params = {"canvas", "rgba", "width", "height", "x", "y"}, script = "var pixels = new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, width * height * 4); canvas.getContext('2d', {willReadFrequently:true}).putImageData(new ImageData(pixels, width, height), x, y);")
    private static native void putPixels(JSObject canvas, @JSBuffer(JSBufferType.UINT8) ByteBuffer rgba, int width, int height, int x, int y);
    @JSBody(params = {"canvas", "rgba", "width", "height", "x", "y"}, script = "rgba.set(canvas.getContext('2d', {willReadFrequently:true}).getImageData(x, y, width, height).data);")
    private static native void readPixels(JSObject canvas, @JSBuffer(JSBufferType.UINT8) ByteBuffer rgba, int width, int height, int x, int y);
    @JSBody(params = {"source", "target", "x", "y", "width", "height"}, script = "var ctx = target.getContext('2d', {willReadFrequently:true}); ctx.save(); ctx.globalCompositeOperation = 'copy'; ctx.imageSmoothingEnabled = false; ctx.drawImage(source, x, y, width, height, 0, 0, width, height); ctx.restore();")
    private static native void copyCanvasRegion(JSObject source, JSObject target, int x, int y, int width, int height);
    @JSBody(params = {"canvas", "x", "y", "width", "height"}, script = "return canvas.getContext('2d', {willReadFrequently:true}).getImageData(x,y,width,height).data;")
    private static native Uint8ClampedArray getPixels(JSObject canvas, int x, int y, int width, int height);
}
