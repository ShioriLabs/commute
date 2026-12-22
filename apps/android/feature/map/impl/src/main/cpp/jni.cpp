// MapNative's methods: a handle to a Renderer, and the calls the render thread makes on it.

#include <android/bitmap.h>
#include <android/native_window_jni.h>
#include <jni.h>

#include <vector>

#include "renderer.h"

using commute::map::Draw;
using commute::map::Impulse;
using commute::map::Pixels;
using commute::map::Renderer;

namespace {

Renderer *renderer(jlong handle) { return reinterpret_cast<Renderer *>(handle); }

} // namespace

extern "C" {

JNIEXPORT jlong JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_create(JNIEnv *env, jclass, jobject surface) {
    ANativeWindow *window = ANativeWindow_fromSurface(env, surface);
    if (window == nullptr) return 0;
    Renderer *created = Renderer::create(window);
    // The renderer took its own reference.
    ANativeWindow_release(window);
    return reinterpret_cast<jlong>(created);
}

JNIEXPORT void JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_destroy(JNIEnv *, jclass, jlong handle) {
    delete renderer(handle);
}

JNIEXPORT jboolean JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_attach(JNIEnv *env, jclass, jlong handle, jobject surface) {
    ANativeWindow *window = ANativeWindow_fromSurface(env, surface);
    if (window == nullptr) return JNI_FALSE;
    const bool attached = renderer(handle)->attach(window);
    // The renderer took its own reference.
    ANativeWindow_release(window);
    return attached ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_detach(JNIEnv *, jclass, jlong handle) {
    renderer(handle)->detach();
}

JNIEXPORT void JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_resize(JNIEnv *, jclass, jlong handle) {
    renderer(handle)->resize();
}

JNIEXPORT jboolean JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_supportsRgb565(JNIEnv *, jclass, jlong handle) {
    return renderer(handle)->supportsRgb565() ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jstring JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_deviceName(JNIEnv *env, jclass, jlong handle) {
    return env->NewStringUTF(renderer(handle)->deviceName());
}

JNIEXPORT jboolean JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_upload(JNIEnv *env, jclass, jlong handle, jint key, jobject bitmap) {
    AndroidBitmapInfo info;
    if (AndroidBitmap_getInfo(env, bitmap, &info) != ANDROID_BITMAP_RESULT_SUCCESS) return JNI_FALSE;
    const bool rgb565 = info.format == ANDROID_BITMAP_FORMAT_RGB_565;
    if (!rgb565 && info.format != ANDROID_BITMAP_FORMAT_RGBA_8888) return JNI_FALSE;
    void *data = nullptr;
    if (AndroidBitmap_lockPixels(env, bitmap, &data) != ANDROID_BITMAP_RESULT_SUCCESS) return JNI_FALSE;
    const bool uploaded = renderer(handle)->upload(key, Pixels{data, info.width, info.height, info.stride, rgb565});
    AndroidBitmap_unlockPixels(env, bitmap);
    return uploaded ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT void JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_release(JNIEnv *, jclass, jlong handle, jint key) {
    renderer(handle)->release(key);
}

// `keys[i]` is drawn over the world rect `rects[4i..4i+3]` (x, y, w, h), in order, under
// `overlay`, packed as OverlayPack.kt lays it out, warped by `impulseCount` impulses packed five
// floats each (x, y, radius, amount, kind) as MapController.packImpulses lays them out.
JNIEXPORT jboolean JNICALL
Java_id_shiorilabs_commute_feature_map_render_MapNative_draw(JNIEnv *env, jclass, jlong handle, jfloat tx, jfloat ty,
                                                            jfloat scale, jintArray keys, jfloatArray rects, jint count,
                                                            jfloatArray overlay, jfloatArray impulses,
                                                            jint impulseCount, jfloat dpr) {
    std::vector<Draw> draws(static_cast<size_t>(count));
    if (count > 0) {
        jint *keyData = env->GetIntArrayElements(keys, nullptr);
        jfloat *rectData = env->GetFloatArrayElements(rects, nullptr);
        for (jint i = 0; i < count; i++) {
            draws[i] = Draw{keyData[i], rectData[i * 4], rectData[i * 4 + 1], rectData[i * 4 + 2], rectData[i * 4 + 3]};
        }
        env->ReleaseFloatArrayElements(rects, rectData, JNI_ABORT);
        env->ReleaseIntArrayElements(keys, keyData, JNI_ABORT);
    }
    std::vector<Impulse> warps(static_cast<size_t>(impulseCount));
    if (impulseCount > 0 && env->GetArrayLength(impulses) >= impulseCount * 5) {
        jfloat *data = env->GetFloatArrayElements(impulses, nullptr);
        for (jint i = 0; i < impulseCount; i++) {
            const jfloat *at = data + i * 5;
            warps[i] = Impulse{at[0], at[1], at[2], at[3], at[4] > 0.5f};
        }
        env->ReleaseFloatArrayElements(impulses, data, JNI_ABORT);
    } else {
        warps.clear();
    }
    const jsize overlayLength = env->GetArrayLength(overlay);
    jfloat *overlayData = env->GetFloatArrayElements(overlay, nullptr);
    const bool drawn = renderer(handle)->draw(tx, ty, scale, draws.data(), draws.size(), overlayData,
                                              static_cast<size_t>(overlayLength), warps.data(), warps.size(), dpr);
    env->ReleaseFloatArrayElements(overlay, overlayData, JNI_ABORT);
    return drawn ? JNI_TRUE : JNI_FALSE;
}

} // extern "C"
