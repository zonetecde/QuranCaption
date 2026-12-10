target_sources(media_engines PRIVATE
    src/segmentation/cloud/CloudTokenStorage.cpp
    src/segmentation/AlignmentSettings.cpp
    src/segmentation/AlignmentProvider.h
    src/segmentation/AlignmentProvider.cpp
    src/segmentation/SegmentationJob.cpp
    src/segmentation/audio/TimelineWav.cpp
    src/segmentation/audio/PcmReader.cpp
    src/segmentation/cloud/CloudAligner.cpp
    src/segmentation/cloud/CloudAlignment.cpp
)
if(NOT TARGET Qt6::MultimediaPrivate)
    find_package(Qt6 REQUIRED COMPONENTS MultimediaPrivate)
endif()
target_link_libraries(media_engines PUBLIC Qt6::Network Qt6::Concurrent PRIVATE Qt6::MultimediaPrivate)

if(ANDROID)
    qt_add_android_permission(qurancaption NAME android.permission.INTERNET)
    include(src/segmentation/android/AndroidTls.cmake)
    if(CMAKE_ANDROID_ARCH_ABI MATCHES "^(arm64-v8a|x86_64)$")
        target_sources(media_engines PRIVATE src/segmentation/local/LocalCues.cpp src/segmentation/local/LocalDownload.cpp)
        include(src/segmentation/android/AndroidRuntime.cmake)
    endif()
elseif(NOT IOS)
    target_sources(media_engines PRIVATE
        src/segmentation/local/LocalAligner.cpp
        src/segmentation/local/LocalCues.cpp
        src/segmentation/local/LocalDownload.cpp
        src/segmentation/local/LocalRuntime.cpp
        src/segmentation/local/LocalProcess.cpp
        src/segmentation/local/LocalPython.cpp
    )
    qt_add_resources(qurancaption "local_alignment_setup" PREFIX "/QuranCaption" FILES
        src/segmentation/local/setup_engine.py)
endif()
