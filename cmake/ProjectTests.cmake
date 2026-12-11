find_package(Qt6 6.8 REQUIRED COMPONENTS Test)

foreach(source_test RecitationSources LinkDownload VisualProvider)
    if(IOS AND source_test STREQUAL "LinkDownload")
        continue()
    elseif(source_test STREQUAL "VisualProvider")
        set(test_files tests/media/visual_provider_test.cpp tests/media/VisualProviderTest.h tests/media/VisualPagingTest.cpp)
    else()
        set(test_files tests/media/${source_test}Test.cpp)
    endif()
    qt_add_executable(${source_test}_test ${test_files})
    target_link_libraries(${source_test}_test PRIVATE media_engines Qt6::Test)
    add_test(NAME ${source_test} COMMAND ${source_test}_test)
endforeach()
qt_add_resources(RecitationSources_test "recitation_catalogs" PREFIX "/QuranCaption" FILES ${subtitle_catalogs})

qt_add_library(project_test_fixtures STATIC tests/fixtures/ProjectFixtures.cpp)
target_include_directories(project_test_fixtures PUBLIC tests)
target_link_libraries(project_test_fixtures PUBLIC project_editing Qt6::Test)

qt_add_executable(media_acquisition_test tests/media/MediaAcquisitionTest.cpp)
target_link_libraries(media_acquisition_test PRIVATE media_engines project_test_fixtures)
qt_add_resources(media_acquisition_test "source_catalogs" PREFIX "/QuranCaption" FILES ${subtitle_catalogs})
add_test(NAME media_acquisition COMMAND media_acquisition_test)
qt_add_executable(visual_drop_test tests/media/VisualDropTest.cpp)
target_link_libraries(visual_drop_test PRIVATE media_engines project_test_fixtures)
add_test(NAME visual_drop COMMAND visual_drop_test)

function(add_project_test name)
    qt_add_executable(${name}_test ${ARGN})
    target_link_libraries(${name}_test PRIVATE project_test_fixtures)
    add_test(NAME ${name} COMMAND ${name}_test)
endfunction()

add_project_test(edit_session
    tests/project/CanvasCommandsTest.cpp
    tests/project/edit_session_test.cpp
    tests/project/EditSessionTest.h
    tests/project/HistoryTest.cpp
    tests/project/TrackCommandsTest.cpp
)
add_project_test(manifest
    tests/project/manifest_test.cpp
    tests/project/ManifestCreationTest.cpp
    tests/project/ManifestOpeningTest.cpp
    tests/project/ManifestTest.h
    tests/project/ManifestValidationTest.cpp
)
add_project_test(projectstore
    tests/project/projectstore_test.cpp
    tests/project/ProjectStoreContractTest.cpp
    tests/project/ProjectStoreTest.h
)
add_project_test(subtitle_commands
    tests/subtitles/AlignmentReviewTest.cpp
    tests/subtitles/AlignmentProposalTest.cpp
    tests/subtitles/subtitle_commands_test.cpp
    tests/subtitles/SubtitleCommandsTest.h
    tests/subtitles/SubtitleContentTest.cpp
    tests/subtitles/SubtitleTimingTest.cpp
)
add_project_test(timeline_clip
    tests/timeline/SubtitleAudioTest.cpp
    tests/timeline/ClipClipboardTest.cpp
    tests/timeline/ClipLinksTest.cpp
    tests/timeline/ClipSelectionTest.cpp
    tests/timeline/ClipSplitTest.cpp
    tests/timeline/ClipTrimTest.cpp
    tests/timeline/timeline_clip_test.cpp
    tests/timeline/TimelineClipTest.h
)
add_project_test(timeline_drop
    tests/timeline/DropTargetsTest.cpp
    tests/timeline/GroupDropTest.cpp
    tests/timeline/MediaOverwriteTest.cpp
    tests/timeline/SubtitleOverwriteTest.cpp
    tests/timeline/timeline_drop_test.cpp
    tests/timeline/TimelineDropTest.h
)

qt_add_resources(subtitle_commands_test "subtitle_catalogs" PREFIX "/QuranCaption" FILES ${subtitle_catalogs})

qt_add_executable(mp4audiomix_test tests/export/mp4audiomix_test.cpp src/export/audio/Mp4AudioMix.cpp)
target_compile_features(mp4audiomix_test PRIVATE cxx_std_17)
target_include_directories(mp4audiomix_test PRIVATE src)
target_link_libraries(mp4audiomix_test PRIVATE Qt6::Test Qt6::Multimedia)
add_test(NAME mp4audiomix COMMAND mp4audiomix_test)

add_project_test(cloud_alignment tests/segmentation/CloudAlignmentTest.cpp src/segmentation/cloud/CloudAlignment.cpp)
add_project_test(local_alignment tests/segmentation/local/local_cues_test.cpp src/segmentation/local/LocalCues.cpp)
qt_add_executable(timelinewav_test tests/segmentation/timelinewav_test.cpp)
target_link_libraries(timelinewav_test PRIVATE media_engines Qt6::Test)
add_test(NAME timelinewav COMMAND timelinewav_test)

qt_add_executable(segmentation_job_test tests/segmentation/SegmentationJobTest.cpp)
target_link_libraries(segmentation_job_test PRIVATE media_engines Qt6::Test)
qt_add_resources(segmentation_job_test "test_alignment_catalogs" PREFIX "/QuranCaption" FILES ${subtitle_catalogs})
qt_add_resources(segmentation_job_test "test_local_alignment_setup" PREFIX "/QuranCaption" FILES
    src/segmentation/local/setup_engine.py)
add_test(NAME segmentation_job COMMAND segmentation_job_test)
set_tests_properties(segmentation_job PROPERTIES ENVIRONMENT "QT_QPA_PLATFORM=offscreen")

add_executable(media_pipeline_test
    tests/export/MediaPipelineTest.h tests/export/MediaPipelineTest.cpp
    tests/export/RealMediaPipelineTest.cpp
    tests/export/SubtitleRenderTest.cpp
    tests/export/StillImageTest.cpp
)
target_link_libraries(media_pipeline_test PRIVATE media_engines Qt6::Test)
add_test(NAME media_pipeline COMMAND media_pipeline_test)
set_tests_properties(media_pipeline PROPERTIES ENVIRONMENT "QT_QPA_PLATFORM=offscreen")

if(TARGET Qt6::qmltestrunner)
    add_test(NAME editor_qml COMMAND Qt6::qmltestrunner
        -input "${CMAKE_CURRENT_SOURCE_DIR}/tests/qml" -translation ${ui_catalogs})
    set_tests_properties(editor_qml PROPERTIES
        ENVIRONMENT "QT_QPA_PLATFORM=offscreen;QT_QUICK_BACKEND=software;QT_QUICK_CONTROLS_STYLE=Basic")
    if(WIN32)
        set_property(TEST editor_qml APPEND PROPERTY ENVIRONMENT "QT_QPA_FONTDIR=$ENV{WINDIR}/Fonts")
    endif()
endif()
