package nortantis.teavm.compat.arrays;

import java.util.Arrays;

public final class DoubleLargeArray extends LargeArray
{
    private final double[] data;
    public DoubleLargeArray(long length) { this(length,true); }
    public DoubleLargeArray(long length,boolean zero) { this.length=length; data=new double[size(length)]; }
    public DoubleLargeArray(double[] data) { this.data=data; length=data.length; }
    public DoubleLargeArray(long length,double value) { this(length,value,true); }
    public DoubleLargeArray(long length,double value,boolean constant) {
        size(length); this.length=length; this.constant=constant;
        data=new double[constant ? 1 : (int)length]; Arrays.fill(data,value);
    }
    @Override public double[] getData() { return data; }
    @Override public Double get(long i) { return data[index(i)]; }
    @Override public void set(long i,Object value) { setDouble(i,((Number)value).doubleValue()); }
    public double getDouble(long i) { return data[index(i)]; }
    public void setDouble(long i,double value) {
        if(constant) throw new IllegalStateException("Constant array is immutable");
        data[index(i)]=value;
    }
    public float getFloat(long i) { return (float)getDouble(i); }
    public void setFloat(long i,float value) { setDouble(i,(double)value); }
    public long getLong(long i) { return (long)getDouble(i); }
    public void setLong(long i,long value) { setDouble(i,(double)value); }
    public int getInt(long i) { return (int)getDouble(i); }
    public void setInt(long i,int value) { setDouble(i,(double)value); }
    public byte getByte(long i) { return (byte)getDouble(i); }
    public void setByte(long i,byte value) { setDouble(i,(double)value); }
    public short getShort(long i) { return (short)getDouble(i); }
    public void setShort(long i,short value) { setDouble(i,(double)value); }
    public DoubleLargeArray clone() {
        if(constant) return new DoubleLargeArray(length,data[0]);
        return new DoubleLargeArray(data.clone());
    }
}

