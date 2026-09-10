package nortantis.teavm.compat;

import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** The worker already provides isolation. Jobs execute in submission order without JVM executors. */
public final class ThreadHelper
{
    private static final ThreadHelper INSTANCE = new ThreadHelper();
    public static ThreadHelper getInstance() { return INSTANCE; }
    public int getThreadCount() { return 1; }
    public void processSerial(List<Runnable> jobs) { for (Runnable job : jobs) job.run(); }
    public void processInParallel(List<Runnable> jobs, boolean fixed) { processSerial(jobs); }
    public void processRowsInParallel(int start, int count, Consumer<Integer> row)
    {
        for (int i=start; i<start+count; i++) row.accept(i);
    }
    public <T> Future<T> submit(Callable<T> job) { return new Completed<>(job); }
    public Future<?> submit(Runnable job) { return submit(() -> { job.run(); return null; }); }
    public <T> T getResult(Future<T> task)
    {
        if (task == null) return null;
        try { return task.get(); }
        catch (ExecutionException e) {
            if (e.getCause() instanceof RuntimeException cause) throw cause;
            throw new RuntimeException(e);
        }
        catch (InterruptedException e) { throw new RuntimeException(e); }
    }
    private static final class Completed<T> implements Future<T>
    {
        private T value;
        private Exception error;
        Completed(Callable<T> job) { try { value=job.call(); } catch (Exception e) { error=e; } }
        public T get() throws ExecutionException { if(error!=null) throw new ExecutionException(error); return value; }
        public T get(long timeout,TimeUnit unit) throws ExecutionException { return get(); }
        public boolean cancel(boolean interrupt) { return false; }
        public boolean isCancelled() { return false; }
        public boolean isDone() { return true; }
    }
}
