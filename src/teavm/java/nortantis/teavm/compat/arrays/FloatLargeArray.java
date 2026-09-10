package nortantis.teavm.compat.arrays;

import java.util.Arrays;

public final class FloatLargeArray extends LargeArray
{
    private final float[] data;
    public FloatLargeArray(long length) { this(length,true); }
    public FloatLargeArray(long length,boolean zero) { this.length=length; data=new float[size(length)]; }
    public FloatLargeArray(float[] data) { this.data=data; length=data.length; }
    public FloatLargeArray(long length,float value) { this(length,value,true); }
    public FloatLargeArray(long length,float value,boolean constant) {
        size(length); this.length=length; this.constant=constant;
        data=new float[constant ? 1 : (int)length]; Arrays.fill(data,value);
    }
    @Override public float[] getData() { return data; }
    @Override public Float get(long i) { return data[index(i)]; }
    @Override public void set(long i,Object value) { setFloat(i,((Number)value).floatValue()); }
    public float getFloat(long i) { return data[index(i)]; }
    public void setFloat(long i,float value) {
        if(constant) throw new IllegalStateException("Constant array is immutable");
        data[index(i)]=value;
    }
    public long getLong(long i) { return (long)getFloat(i); }
    public void setLong(long i,long value) { setFloat(i,(float)value); }
    public double getDouble(long i) { return (double)getFloat(i); }
    public void setDouble(long i,double value) { setFloat(i,(float)value); }
    public int getInt(long i) { return (int)getFloat(i); }
    public void setInt(long i,int value) { setFloat(i,(float)value); }
    public byte getByte(long i) { return (byte)getFloat(i); }
    public void setByte(long i,byte value) { setFloat(i,(float)value); }
    public short getShort(long i) { return (short)getFloat(i); }
    public void setShort(long i,short value) { setFloat(i,(float)value); }
    public FloatLargeArray clone() {
        if(constant) return new FloatLargeArray(length,data[0]);
        return new FloatLargeArray(data.clone());
    }
}

