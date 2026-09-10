package nortantis.teavm.compat.arrays;

import java.util.concurrent.Callable;
import java.util.concurrent.Future;
import java.util.concurrent.ExecutionException;
import nortantis.teavm.compat.ThreadHelper;

public final class ConcurrencyUtils
{
    public static int getNumberOfProcessors() { return 1; }
    public static int getNumberOfThreads() { return 1; }
    public static long getConcurrentThreshold() { return Long.MAX_VALUE; }
    public static void setNumberOfThreads(int count) { }
    public static void setConcurrentThreshold(long count) { }
    public static <T> Future<T> submit(Callable<T> task) { return ThreadHelper.getInstance().submit(task); }
    public static Future<?> submit(Runnable task) { return ThreadHelper.getInstance().submit(task); }
    public static void waitForCompletion(Future<?>[] tasks) throws InterruptedException,ExecutionException {
        for(Future<?> task:tasks) task.get();
    }
    public static void shutdownThreadPoolAndAwaitTermination() { }
}
