#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>
#include <time.h>
extern void *qrtt_engine_new(const char *, const char *, float, int);
extern int qrtt_engine_set(void *, const char *, const char *);
extern char *qrtt_run_file(void *, const char *);
extern void qrtt_string_free(char *);
extern void qrtt_engine_free(void *);
/** Test the Android C ABI against a local public audio file. */
int main(int argc, char **argv) {
  struct timespec t, u;
  clock_gettime(CLOCK_MONOTONIC, &t);
  void *e = qrtt_engine_new(".", "hafs", 4, 1);
  if (!e || qrtt_engine_set(e, "model", "vad.onnx") ||
      qrtt_engine_set(e, "zip_model", "zip.onnx") ||
      qrtt_engine_set(e, "tokens", "tokens.txt"))
    return 1;
  char *p = qrtt_run_file(e, argv[1]);
  if (!p)
    return 2;
  puts(p);
  qrtt_string_free(p);
  qrtt_engine_free(e);
  struct rusage r;
  getrusage(RUSAGE_SELF, &r);
  clock_gettime(CLOCK_MONOTONIC, &u);
  fprintf(stderr, "%s %.3fs %ld KiB\n", argv[1],
          (u.tv_sec - t.tv_sec) + (u.tv_nsec - t.tv_nsec) * 1e-9, r.ru_maxrss);
}
