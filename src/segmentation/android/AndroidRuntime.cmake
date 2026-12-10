# Each APK includes only the engine for its target ABI.
if(ANDROID_ABI STREQUAL "arm64-v8a")
    set(qrtt_library "${CMAKE_CURRENT_LIST_DIR}/libqrtt_vad.so")
    set(qrtt_expected "af6d8a52b3f1b70ea80aa107b2793538a6dd51f8b383bd2ec40fb5e8d75922e6")
elseif(ANDROID_ABI STREQUAL "x86_64")
    set(qrtt_library "${CMAKE_CURRENT_LIST_DIR}/x86_64/libqrtt_vad.so")
    set(qrtt_expected "177be91187485b332409530222c8442446cf750563d2c2abd93a91f9a81fd79d")
else()
    return()
endif()

set(qrtt_package "${CMAKE_CURRENT_BINARY_DIR}/qrtt-android-package")
set(qrtt_cache "${CMAKE_CURRENT_BINARY_DIR}/qrtt-runtime")
set(qrtt_libs "${qrtt_package}/libs/${ANDROID_ABI}")
set(qrtt_notices "${qrtt_package}/assets/notices")
file(MAKE_DIRECTORY "${qrtt_libs}" "${qrtt_cache}" "${qrtt_notices}")
file(SHA256 "${qrtt_library}" qrtt_digest)
if(NOT qrtt_digest STREQUAL qrtt_expected)
    message(FATAL_ERROR "The packaged QRTT library for ${ANDROID_ABI} failed its integrity check.")
endif()
configure_file("${qrtt_library}" "${qrtt_libs}/libqrtt_vad.so" COPYONLY)
configure_file("${CMAKE_CURRENT_LIST_DIR}/QRTT-LICENSE.txt" "${qrtt_notices}/QRTT-LICENSE.txt" COPYONLY)
configure_file("${CMAKE_CURRENT_LIST_DIR}/QRTT-ThirdPartyNotices.txt" "${qrtt_notices}/QRTT-ThirdPartyNotices.txt" COPYONLY)

set(ort_archive "${qrtt_cache}/onnxruntime-android-1.23.2.aar")
file(DOWNLOAD
    "https://repo.maven.apache.org/maven2/com/microsoft/onnxruntime/onnxruntime-android/1.23.2/onnxruntime-android-1.23.2.aar"
    "${ort_archive}" TLS_VERIFY ON EXPECTED_HASH SHA256=82048d1f462218adae4ba76477089ab0ba76093d84f733540066db1a8ba6b827)
file(ARCHIVE_EXTRACT INPUT "${ort_archive}" DESTINATION "${qrtt_cache}" PATTERNS "jni/${ANDROID_ABI}/libonnxruntime.so")
configure_file("${qrtt_cache}/jni/${ANDROID_ABI}/libonnxruntime.so" "${qrtt_libs}/libonnxruntime.so" COPYONLY)
set(ort_source "https://raw.githubusercontent.com/microsoft/onnxruntime/v1.23.2")
file(DOWNLOAD "${ort_source}/LICENSE" "${qrtt_notices}/ORT-LICENSE.txt" TLS_VERIFY ON
    EXPECTED_HASH SHA256=2f07c72751aed99790b8a4869cf2311df85a860b22ded05fa22803587a48922c)
file(DOWNLOAD "${ort_source}/ThirdPartyNotices.txt" "${qrtt_notices}/ORT-ThirdPartyNotices.txt" TLS_VERIFY ON
    EXPECTED_HASH SHA256=e9e90971a8e75a9a8ac0c6412e29c1202d079998389915aa485f46c816c3b4cc)

set_property(TARGET qurancaption PROPERTY QT_ANDROID_PACKAGE_SOURCE_DIR "${qrtt_package}")
target_compile_definitions(media_engines PRIVATE QC_ANDROID_ALIGNER)
target_sources(media_engines PRIVATE
    "${CMAKE_CURRENT_LIST_DIR}/AndroidAligner.cpp" "${CMAKE_CURRENT_LIST_DIR}/AndroidAligner.h"
    "${CMAKE_CURRENT_LIST_DIR}/AndroidModels.cpp" "${CMAKE_CURRENT_LIST_DIR}/AndroidModels.h")
