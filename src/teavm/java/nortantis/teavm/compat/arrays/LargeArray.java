package nortantis.teavm.compat.arrays;

/** Managed storage boundary for JTransforms. FFT code continues to come from the original dependency. */
public abstract class LargeArray
{
    protected long length;
    protected boolean constant;
    public long length() { return length; }
    public boolean isLarge() { return false; }
    public boolean isConstant() { return constant; }
    public static int getMaxSizeOf32bitArray() { return Integer.MAX_VALUE - 8; }
    public static void setMaxSizeOf32bitArray(int size) {
        if(size != getMaxSizeOf32bitArray()) throw new UnsupportedOperationException("Browser arrays use managed 32-bit indices");
    }
    protected static int size(long length) {
        if(length <= 0 || length > getMaxSizeOf32bitArray()) throw new IllegalArgumentException("Array exceeds browser capacity");
        return (int)length;
    }
    protected int index(long index) {
        if(index < 0 || index >= length) throw new IndexOutOfBoundsException();
        return constant ? 0 : (int)index;
    }
    public abstract Object get(long index);
    public abstract void set(long index,Object value);
    public abstract Object getData();
}
