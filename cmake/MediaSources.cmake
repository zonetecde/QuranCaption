# Keep desktop download tools outside mobile builds.
file(GLOB media_source_files CONFIGURE_DEPENDS
    src/media/sources/*.cpp src/media/sources/*.h
    src/media/sources/visual/*.cpp src/media/sources/visual/*.h
    src/media/sources/recitations/*.cpp src/media/sources/recitations/*.h)
target_sources(media_engines PRIVATE ${media_source_files})
if(ANDROID)
    target_link_libraries(media_engines PRIVATE mediandk)
elseif(IOS)
    enable_language(OBJCXX)
    target_sources(media_engines PRIVATE src/media/sources/visual/HlsMuxIos.mm)
    set_source_files_properties(src/media/sources/visual/HlsMuxIos.mm PROPERTIES COMPILE_OPTIONS "-fobjc-arc")
    target_link_libraries(media_engines PRIVATE "-framework AVFoundation" "-framework Foundation" "-framework CoreMedia")
endif()
if(NOT ANDROID AND NOT IOS)
    file(GLOB desktop_link_files CONFIGURE_DEPENDS src/media/sources/link/*.cpp src/media/sources/link/*.h)
    target_sources(media_engines PRIVATE ${desktop_link_files})
endif()
