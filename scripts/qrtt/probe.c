#include <stdio.h>
#include <stdlib.h>
#include <sys/resource.h>
#include <time.h>
extern void *qrtt_engine_new(const char *, const char *, float, int);
extern int qrtt_engine_set(void *, const char *, const char *);
extern char *qrtt_run_file(void *, const char *);
extern void qrtt_string_free(char *);
extern void qrtt_engine_free(void *);
#ifndef LETTERS
extern void *qrtt_words_new(const char *);
extern char *qrtt_words_run(void *, const char *, const char *);
extern void qrtt_words_free(void *);

/** Exerce deux passages successifs sur la même session du module. */
static int test_words(const char *audio, const char *words) {
  void *engine = qrtt_words_new(".");
  if (!engine)
    return 3;
  for (int i = 0; i < 2; i++) {
    char *result = qrtt_words_run(engine, audio, words);
    if (!result) {
      qrtt_words_free(engine);
      return 4;
    }
    puts(result);
    qrtt_string_free(result);
  }
  qrtt_words_free(engine);
  return 0;
}
#endif
/** Test the Android C ABI against a local public audio file. */
int main(int argc, char **argv) {
#ifndef LETTERS
  if (argc == 3)
    return test_words(argv[1], argv[2]);
#endif
  if (argc != 2)
    return 1;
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
