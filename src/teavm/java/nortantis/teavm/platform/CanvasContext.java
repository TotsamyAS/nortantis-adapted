package nortantis.teavm.platform;

import org.teavm.jso.JSObject;
import org.teavm.jso.JSProperty;

/** Worker-safe Canvas 2D binding; no DOM objects or Nortantis algorithms in JavaScript. */
interface CanvasContext extends JSObject
{
    void save();
    void restore();
    void beginPath();
    void closePath();
    void moveTo(double x, double y);
    void lineTo(double x, double y);
    void stroke();
    void fill();
    void fill(String rule);
    void clip();
    void rect(double x, double y, double width, double height);
    void ellipse(double x, double y, double rx, double ry, double rotation, double start, double end);
    void fillRect(double x, double y, double width, double height);
    void strokeRect(double x, double y, double width, double height);
    void clearRect(double x, double y, double width, double height);
    void translate(double x, double y);
    void rotate(double angle);
    void setTransform(JSObject transform);
    JSObject getTransform();
    void drawImage(JSObject image, double sx, double sy, double sw, double sh, double dx, double dy, double dw, double dh);
    void fillText(String text, double x, double y);
    void setLineDash(double[] dash);
    @JSProperty void setFillStyle(String color);
    @JSProperty void setStrokeStyle(String color);
    @JSProperty void setFont(String font);
    @JSProperty void setLineWidth(double width);
    @JSProperty void setLineCap(String cap);
    @JSProperty void setLineJoin(String join);
    @JSProperty void setGlobalAlpha(double alpha);
    @JSProperty void setGlobalCompositeOperation(String operation);
    @JSProperty void setImageSmoothingEnabled(boolean enabled);
    @JSProperty void setImageSmoothingQuality(String quality);
}
