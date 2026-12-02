cmake_minimum_required(VERSION 3.21)

project(QuranCaption VERSION 4.0.0 LANGUAGES CXX)

find_package(Qt6 6.8 REQUIRED COMPONENTS Quick QuickControls2 Multimedia LinguistTools)
qt_standard_project_setup(REQUIRES 6.8)

qt_add_executable(qurancaption main.cpp
    ProjectStore.cpp ProjectStore.h MediaImport.cpp
    MediaPreview.cpp MediaPreview.h TimelineMedia.cpp TimelineMedia.h
)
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
target_link_libraries(qurancaption PRIVATE Qt6::Quick Qt6::QuickControls2 Qt6::Multimedia)

qt_add_qml_module(qurancaption
    URI QuranCaption
    QML_FILES
        AppTheme.qml Main.qml EditorView.qml
        EditorPanel.qml EditorPanelHeading.qml EditorMenu.qml
        MediaBin.qml ProgramMonitor.qml ProjectInspector.qml
        TimelineView.qml TimelineClip.qml TimelineClipMedia.qml
        TimelineTrackHeader.qml TimelineMovePreview.qml TimelineContextMenus.qml TimelineSelection.qml
    DEPENDENCIES QtMultimedia
    RESOURCES
        assets/quran-caption.png
        assets/MaterialSymbolsOutlined-Regular.ttf
        assets/material-symbols-LICENSE.txt
)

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
    qt_add_executable(projectstore_test tests/projectstore_test.cpp ProjectStore.cpp ProjectStore.h MediaImport.cpp)
    target_compile_features(projectstore_test PRIVATE cxx_std_17)
    target_include_directories(projectstore_test PRIVATE ${CMAKE_CURRENT_SOURCE_DIR})
    target_link_libraries(projectstore_test PRIVATE Qt6::Test Qt6::Multimedia)
    add_test(NAME projectstore COMMAND projectstore_test)
endif()
