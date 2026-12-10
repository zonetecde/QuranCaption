# CPython's Android builds ship upstream OpenSSL 3 with names isolated from Android's system libraries.
set(tls_version "3.5.10")
set(tls_release "openssl-${tls_version}-0")
set(tls_url "https://github.com/beeware/cpython-android-source-deps/releases/download/${tls_release}")
set(tls_dir "${CMAKE_CURRENT_BINARY_DIR}/android-openssl")
set(tls_abis ${QT_ANDROID_ABIS})
if(NOT tls_abis)
    set(tls_abis "${CMAKE_ANDROID_ARCH_ABI}")
endif()

foreach(tls_abi IN LISTS tls_abis)
    if(tls_abi STREQUAL "arm64-v8a")
        set(tls_triple aarch64-linux-android)
        set(tls_hash f187d0a7830efac13f5d92db58604ccb29d2b51fb772497f18007bcc9b7c4bf9)
    elseif(tls_abi STREQUAL "armeabi-v7a")
        set(tls_triple arm-linux-androideabi)
        set(tls_hash fc8c0ca1e0f5f0f0cb8561ac4de503726073ea71d6a174bd7aaddcb0b103cdf8)
    elseif(tls_abi STREQUAL "x86_64")
        set(tls_triple x86_64-linux-android)
        set(tls_hash 7eda286e48dda7d147fd3ec5b55b99f4854fb912c85b0d13500fe9818ca243a4)
    elseif(tls_abi STREQUAL "x86")
        set(tls_triple i686-linux-android)
        set(tls_hash a66e28eab4ec8382e664b430d05ecd45c426f79b86ed5d3de44ed5c087fd98a1)
    else()
        message(FATAL_ERROR "No Android OpenSSL build for ${tls_abi}.")
    endif()
    set(tls_archive "${tls_release}-${tls_triple}.tar.gz")
    file(DOWNLOAD "${tls_url}/${tls_archive}" "${tls_dir}/${tls_archive}" TLS_VERIFY ON EXPECTED_HASH SHA256=${tls_hash})
    file(ARCHIVE_EXTRACT INPUT "${tls_dir}/${tls_archive}" DESTINATION "${tls_dir}/${tls_abi}"
        PATTERNS lib/libcrypto_python.so lib/libssl_python.so)
    set_property(TARGET qurancaption APPEND PROPERTY QT_ANDROID_EXTRA_LIBS
        "${tls_dir}/${tls_abi}/lib/libcrypto_python.so" "${tls_dir}/${tls_abi}/lib/libssl_python.so")
endforeach()

file(DOWNLOAD "https://raw.githubusercontent.com/openssl/openssl/openssl-${tls_version}/LICENSE.txt"
    "${tls_dir}/OpenSSL-LICENSE.txt" TLS_VERIFY ON
    EXPECTED_HASH SHA256=7d5450cb2d142651b8afa315b5f238efc805dad827d91ba367d8516bc9d49e7a)
qt_add_resources(qurancaption "android_tls_notice" PREFIX "/notices" BASE "${tls_dir}"
    FILES "${tls_dir}/OpenSSL-LICENSE.txt")
