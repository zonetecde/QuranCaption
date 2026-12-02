cmake_minimum_required(VERSION 3.21)

project(QuranCaption VERSION 4.0.0 LANGUAGES CXX)

find_package(Qt6 6.8 REQUIRED COMPONENTS Quick)
qt_standard_project_setup(REQUIRES 6.8)

qt_add_executable(qurancaption main.cpp)
set_target_properties(qurancaption PROPERTIES
    WIN32_EXECUTABLE TRUE
    MACOSX_BUNDLE TRUE
)
target_compile_features(qurancaption PRIVATE cxx_std_17)
target_link_libraries(qurancaption PRIVATE Qt6::Quick)

qt_add_qml_module(qurancaption
    URI QuranCaption
    QML_FILES Main.qml
)
