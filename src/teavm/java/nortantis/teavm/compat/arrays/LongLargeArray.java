package nortantis.teavm.compat.arrays;

import java.util.Arrays;

public final class LongLargeArray extends LargeArray
{
    private final long[] data;
    public LongLargeArray(long length) { this(length,true); }
    public LongLargeArray(long length,boolean zero) { this.length=length; data=new long[size(length)]; }
    public LongLargeArray(long[] data) { this.data=data; length=data.length; }
    public LongLargeArray(long length,long value) { this(length,value,true); }
    public LongLargeArray(long length,long value,boolean constant) {
        size(length); this.length=length; this.constant=constant;
        data=new long[constant ? 1 : (int)length]; Arrays.fill(data,value);
    }
    @Override public long[] getData() { return data; }
    @Override public Long get(long i) { return data[index(i)]; }
    @Override public void set(long i,Object value) { setLong(i,((Number)value).longValue()); }
    public long getLong(long i) { return data[index(i)]; }
    public void setLong(long i,long value) {
        if(constant) throw new IllegalStateException("Constant array is immutable");
        data[index(i)]=value;
    }
    public float getFloat(long i) { return (float)getLong(i); }
    public void setFloat(long i,float value) { setLong(i,(long)value); }
    public double getDouble(long i) { return (double)getLong(i); }
    public void setDouble(long i,double value) { setLong(i,(long)value); }
    public int getInt(long i) { return (int)getLong(i); }
    public void setInt(long i,int value) { setLong(i,(long)value); }
    public byte getByte(long i) { return (byte)getLong(i); }
    public void setByte(long i,byte value) { setLong(i,(long)value); }
    public short getShort(long i) { return (short)getLong(i); }
    public void setShort(long i,short value) { setLong(i,(long)value); }
    public LongLargeArray clone() {
        if(constant) return new LongLargeArray(length,data[0]);
        return new LongLargeArray(data.clone());
    }
}

