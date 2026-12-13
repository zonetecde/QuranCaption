cmake_minimum_required(VERSION 3.21)

project(QuranCaption VERSION 4.0.0 LANGUAGES CXX)

find_package(Qt6 6.8 REQUIRED COMPONENTS Quick QuickControls2 Multimedia LinguistTools Concurrent Network)
qt_standard_project_setup(REQUIRES 6.8)


include(cmake/NativeSources.cmake)
qt_add_executable(qurancaption ${editor_native_sources})
include(cmake/Segmentation.cmake)
include(cmake/MediaSources.cmake)
set_target_properties(qurancaption PROPERTIES
    WIN32_EXECUTABLE TRUE
    MACOSX_BUNDLE TRUE
)
if(ANDROID)
    set_target_properties(qurancaption PROPERTIES
        QT_ANDROID_PACKAGE_NAME "org.qurancaption.v4"
        QT_ANDROID_APP_NAME "Quran Caption"
    )
endif()
target_compile_features(qurancaption PRIVATE cxx_std_17)
target_include_directories(qurancaption PRIVATE src)
target_link_libraries(qurancaption PRIVATE media_engines Qt6::QuickControls2)

include(cmake/EditorQml.cmake)
# Keep relative imports the same from the local QML directory and the embedded module.
foreach(qml_file IN LISTS editor_qml)
    string(REGEX REPLACE "^qml/" "" qml_alias "${qml_file}")
    set_source_files_properties("${qml_file}" PROPERTIES QT_RESOURCE_ALIAS "${qml_alias}")
endforeach()
qt_add_qml_module(qurancaption
    URI QuranCaption
    QML_FILES ${editor_qml}
    DEPENDENCIES QtMultimedia
)
foreach(index RANGE 1 11)
    list(APPEND project_thumbnails "assets/ui/thumbnails/${index}.jpg")
endforeach()
qt_add_resources(qurancaption "ui_assets" PREFIX "/QuranCaption" FILES
    assets/quran-caption.png
    ${project_thumbnails}
    assets/ui/Inter.ttf assets/ui/Inter-OFL.txt
    assets/ui/IBMPlexMono-Regular.ttf assets/ui/IBMPlexMono-OFL.txt
    assets/ui/material-icons.ttf assets/ui/material-icons-outlined.otf assets/ui/MaterialIcons-LICENSE.txt
    assets/MaterialSymbolsOutlined-Regular.ttf
    assets/material-symbols-LICENSE.txt
)

set(subtitle_catalogs assets/tanzil-simple-minimal-1.1.json assets/subtitle-formulas-v1.json
    assets/quran/surahs.json)
foreach(surah RANGE 1 114)
    list(APPEND subtitle_catalogs "assets/quran/${surah}.json")
endforeach()
qt_add_resources(qurancaption "subtitle_catalogs" PREFIX "/QuranCaption" FILES ${subtitle_catalogs})
file(GLOB_RECURSE quran_font_files CONFIGURE_DEPENDS
    assets/quran/fonts/* assets/quran/quran-metadata/* assets/quran/reciters/*)
qt_add_resources(qurancaption "quran_fonts" PREFIX "/QuranCaption" BASE "${CMAKE_CURRENT_SOURCE_DIR}"
    FILES ${quran_font_files} assets/quran/FONT-NOTICES.md assets/quran/Hafs.ttf
        assets/quran/IndoPak.ttf assets/quran/Basmalah-1-to-122.ttf assets/quran/Elgharib-istieadha.ttf
        assets/quran/Surahs.ttf assets/quran/Surahs2.ttf)

# Avoid compiling the full page fonts as generated C++ byte arrays.
foreach(collection QPC1 QPC2 riwayat)
    file(GLOB_RECURSE collection_files CONFIGURE_DEPENDS "assets/quran/${collection}/*")
    qt_add_resources(qurancaption "quran_${collection}" BIG_RESOURCES PREFIX "/QuranCaption"
        BASE "${CMAKE_CURRENT_SOURCE_DIR}" FILES ${collection_files})
endforeach()

set(translation_options -nounfinished)
if(Qt6_VERSION VERSION_LESS "6.10")
    list(APPEND translation_options -idbased)
endif()
qt_add_lrelease(qurancaption
    TS_FILES i18n/QuranCaption_en.ts
    OPTIONS ${translation_options}
    QM_FILES_OUTPUT_VARIABLE ui_catalogs
)
qt_add_resources(qurancaption "ui_catalogs"
    PREFIX "/i18n"
    BASE "${CMAKE_CURRENT_BINARY_DIR}"
    FILES ${ui_catalogs}
)

include(CTest)
if(BUILD_TESTING AND NOT ANDROID)
    include(cmake/ProjectTests.cmake)
endif()
