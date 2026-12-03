cmake_minimum_required(VERSION 3.21)

project(QuranCaption VERSION 4.0.0 LANGUAGES CXX)

find_package(Qt6 6.8 REQUIRED COMPONENTS Quick QuickControls2 Multimedia LinguistTools)
qt_standard_project_setup(REQUIRES 6.8)

set(projectstore_sources
    src/project/ProjectStore.cpp src/project/ProjectStore.h src/project/ProjectCanvas.cpp
    src/media/MediaImport.cpp
    src/subtitles/QuranText.cpp src/subtitles/QuranText.h
)
qt_add_executable(qurancaption src/main.cpp
    ${projectstore_sources}
    src/media/MediaPreview.cpp src/media/MediaPreview.h src/media/TimelineMedia.cpp src/media/TimelineMedia.h
    src/subtitles/SubtitleRender.cpp src/subtitles/SubtitleRender.h
    src/subtitles/SubtitleFile.cpp src/subtitles/SubtitleFile.h
    src/export/Mp4AudioMix.cpp src/export/Mp4AudioMix.h
    src/export/Mp4Encoder.cpp src/export/Mp4Encoder.h
    src/export/Mp4Export.cpp src/export/Mp4Export.h
)
if(WIN32)
    target_sources(qurancaption PRIVATE src/export/Mp4OfflineExport.cpp src/export/Mp4OfflineExport.h)
endif()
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
target_link_libraries(qurancaption PRIVATE Qt6::Quick Qt6::QuickControls2 Qt6::Multimedia)

set(editor_qml
    qml/Main.qml
    qml/components/AppTheme.qml qml/components/EditorMenu.qml qml/components/Toast.qml
    qml/components/EditorPanel.qml qml/components/EditorPanelHeading.qml
    qml/editor/EditorView.qml qml/editor/CanvasOfferDialog.qml
    qml/editor/MediaBin.qml qml/editor/ProgramMonitor.qml qml/editor/ProjectInspector.qml
    qml/timeline/TimelineView.qml qml/timeline/TimelineClip.qml qml/timeline/TimelineClipMedia.qml
    qml/timeline/TimelineTrackHeader.qml qml/timeline/TimelineMovePreview.qml
    qml/timeline/TimelineContextMenus.qml qml/timeline/TimelineSelection.qml
    qml/timeline/TimelineNavigation.qml qml/timeline/TimelineRuler.qml
    qml/subtitles/SubtitleWorkspace.qml qml/subtitles/QuranWordPicker.qml
    qml/subtitles/TranscriptComposer.qml qml/subtitles/SubtitleFileDialog.qml
    qml/subtitles/TranslationWorkspace.qml qml/subtitles/SubtitleTranslationDialog.qml
    qml/export/ExportWorkspace.qml qml/export/ExportDialog.qml
)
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
qt_add_resources(qurancaption "ui_assets" PREFIX "/QuranCaption" FILES
    assets/quran-caption.png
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
    find_package(Qt6 6.8 REQUIRED COMPONENTS Test)
    qt_add_executable(projectstore_test tests/projectstore_test.cpp ${projectstore_sources})
    qt_add_resources(projectstore_test "subtitle_catalogs" PREFIX "/QuranCaption" FILES ${subtitle_catalogs})
    target_compile_features(projectstore_test PRIVATE cxx_std_17)
    target_include_directories(projectstore_test PRIVATE src)
    target_link_libraries(projectstore_test PRIVATE Qt6::Test Qt6::Multimedia)
    add_test(NAME projectstore COMMAND projectstore_test)
    qt_add_executable(mp4audiomix_test tests/mp4audiomix_test.cpp src/export/Mp4AudioMix.cpp)
    target_compile_features(mp4audiomix_test PRIVATE cxx_std_17)
    target_include_directories(mp4audiomix_test PRIVATE src)
    target_link_libraries(mp4audiomix_test PRIVATE Qt6::Test Qt6::Multimedia)
    add_test(NAME mp4audiomix COMMAND mp4audiomix_test)
endif()
