package nortantis.teavm.compat.arrays;

/** The same element-copy operation, with no native pointers or object serialization. */
public final class LargeArrayUtils
{
    public static void arraycopy(Object source,long sourceOffset,Object target,long targetOffset,long count)
    {
        if(count < 0 || count > Integer.MAX_VALUE || sourceOffset < 0 || targetOffset < 0
                || sourceOffset > Integer.MAX_VALUE || targetOffset > Integer.MAX_VALUE) throw new IndexOutOfBoundsException();
        if(source instanceof LargeArray from && target instanceof LargeArray to) {
            if(sourceOffset + count > from.length() || targetOffset + count > to.length()) throw new IndexOutOfBoundsException();
            if(from == to && targetOffset > sourceOffset) {
                for(long i=count; i-->0;) to.set(targetOffset+i,from.get(sourceOffset+i));
            } else for(long i=0; i<count; i++) to.set(targetOffset+i,from.get(sourceOffset+i));
        } else System.arraycopy(source,(int)sourceOffset,target,(int)targetOffset,(int)count);
    }
}
