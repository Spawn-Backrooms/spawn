// A stand-in for NVIDIA's Vulkan driver, for tests on a computer without a graphics card. It passes everything on to
// Mesa's software driver and says that it is an RTX 3060. It can also be a broken one:
//   STAND_IN_REAL  the driver behind it
//   STAND_IN_AT    the Vulkan call that goes wrong, such as vkCreateDevice
//   STAND_IN_HOW   "hang" or "crash"
//   STAND_IN_WHO   only in programs whose command line holds these letters, such as gpu-process
#define _GNU_SOURCE
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

typedef void (*call)(void);
typedef call (*finder)(void *, const char *);
typedef struct { uint32_t api, driver, vendor, device, type; char name[256]; } about;
typedef struct { uint32_t kind; void *next; about it; } about2;
typedef struct { uint32_t kind; void *next; uint32_t id; char name[256], info[256]; } maker;

static void *behind(void) {
  static void *library;
  if (!library) library = dlopen(getenv("STAND_IN_REAL"), RTLD_NOW | RTLD_LOCAL);
  return library;
}

static int me(void) {
  const char *who = getenv("STAND_IN_WHO");
  char line[8192] = {0};
  FILE *file = who ? fopen("/proc/self/cmdline", "r") : NULL;
  if (!file) return !who;
  size_t length = fread(line, 1, sizeof line - 1, file);
  fclose(file);
  return memmem(line, length, who, strlen(who)) != NULL;
}

static void nvidia_driver_goes_wrong(void) {
  const char *how = getenv("STAND_IN_HOW");
  if (how && !strcmp(how, "crash")) abort();
  for (;;) sleep(1000);
}

static void lie(about *it) {
  it->vendor = 0x10de;
  it->device = 0x2504;
  it->type = 2;
  strcpy(it->name, "NVIDIA GeForce RTX 3060");
}

static void (*real_about)(void *, about *);
static void (*real_about2)(void *, about2 *);
static void about_me(void *device, about *it) { real_about(device, it); lie(it); }
static void about_me2(void *device, about2 *it) {
  real_about2(device, it);
  lie(&it->it);
  for (maker *one = it->next; one; one = one->next)
    if (one->kind == 1000196000 || one->kind == 52) { one->id = 4; strcpy(one->name, "NVIDIA"); strcpy(one->info, "555.58.02"); }
}

static call find(void *instance, const char *name, call real) {
  const char *at = getenv("STAND_IN_AT");
  if (at && !strcmp(name, at) && me()) return nvidia_driver_goes_wrong;
  if (real && !strcmp(name, "vkGetPhysicalDeviceProperties")) { real_about = (void *)real; return (call)about_me; }
  if (real && !strncmp(name, "vkGetPhysicalDeviceProperties2", 30)) { real_about2 = (void *)real; return (call)about_me2; }
  return real;
}

call vk_icdGetInstanceProcAddr(void *instance, const char *name) {
  return find(instance, name, ((finder)dlsym(behind(), "vk_icdGetInstanceProcAddr"))(instance, name));
}

call vk_icdGetPhysicalDeviceProcAddr(void *instance, const char *name) {
  finder real = (finder)dlsym(behind(), "vk_icdGetPhysicalDeviceProcAddr");
  return real ? find(instance, name, real(instance, name)) : NULL;
}

int vk_icdNegotiateLoaderICDInterfaceVersion(uint32_t *version) {
  int (*real)(uint32_t *) = dlsym(behind(), "vk_icdNegotiateLoaderICDInterfaceVersion");
  return real ? real(version) : 0;
}
