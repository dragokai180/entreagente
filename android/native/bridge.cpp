#include <jni.h>
#include <stdlib.h>
#include <string.h>
namespace node { int Start(int argc, char** argv); }

extern "C" JNIEXPORT jint JNICALL
Java_br_com_entreagente_mobile_NodeRuntime_start(JNIEnv* env, jclass, jobjectArray arguments) {
    const int count = env->GetArrayLength(arguments);
    char** parts = static_cast<char**>(calloc(count + 1, sizeof(char*)));
    size_t size = 0;
    for (int i = 0; i < count; ++i) {
        jstring value = static_cast<jstring>(env->GetObjectArrayElement(arguments, i));
        const char* text = env->GetStringUTFChars(value, nullptr);
        parts[i] = strdup(text);
        size += strlen(text) + 1;
        env->ReleaseStringUTFChars(value, text);
        env->DeleteLocalRef(value);
    }
    // Node exige argv em um bloco contínuo, gravável, durante toda a execução.
    char* memory = static_cast<char*>(malloc(size));
    char* cursor = memory;
    for (int i = 0; i < count; ++i) {
        const size_t length = strlen(parts[i]) + 1;
        memcpy(cursor, parts[i], length);
        free(parts[i]); parts[i] = cursor; cursor += length;
    }
    const int result = node::Start(count, parts);
    free(memory); free(parts);
    return result;
}
