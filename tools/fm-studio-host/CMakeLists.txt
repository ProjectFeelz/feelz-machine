# FM Studio Helper 2 (plugin host). Built on Windows by
# .github/workflows/build-fm-studio-helper.yml; you never need to build it yourself.
cmake_minimum_required(VERSION 3.22)
project(FMStudioHelper VERSION 2.2.2)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")

add_subdirectory(${JUCE_DIR} juce)

juce_add_gui_app(FMStudioHelper
    PRODUCT_NAME "FMStudioHelper"
    COMPANY_NAME "Project Feelz"
    ICON_BIG ${CMAKE_CURRENT_SOURCE_DIR}/helper-1024.png
    ICON_SMALL ${CMAKE_CURRENT_SOURCE_DIR}/helper-256.png
    VERSION 2.2.2)

target_sources(FMStudioHelper PRIVATE Main.cpp)
file(WRITE ${CMAKE_CURRENT_BINARY_DIR}/JuceHeader.h "#pragma once\n#include <juce_core/juce_core.h>\n#include <juce_events/juce_events.h>\n#include <juce_data_structures/juce_data_structures.h>\n#include <juce_graphics/juce_graphics.h>\n#include <juce_gui_basics/juce_gui_basics.h>\n#include <juce_audio_basics/juce_audio_basics.h>\n#include <juce_audio_processors/juce_audio_processors.h>\n")
target_include_directories(FMStudioHelper PRIVATE ${CMAKE_CURRENT_BINARY_DIR})

target_compile_definitions(FMStudioHelper PRIVATE
    JUCE_PLUGINHOST_VST3=1
    JUCE_PLUGINHOST_VST=0
    JUCE_PLUGINHOST_LV2=0
    JUCE_PLUGINHOST_LADSPA=0
    JUCE_PLUGINHOST_ARA=0
    JUCE_WEB_BROWSER=0
    JUCE_USE_CURL=0
    JUCE_DISPLAY_SPLASH_SCREEN=0
    JUCE_REPORT_APP_USAGE=0
    JUCE_APPLICATION_NAME_STRING="$<TARGET_PROPERTY:FMStudioHelper,JUCE_PRODUCT_NAME>"
    JUCE_APPLICATION_VERSION_STRING="$<TARGET_PROPERTY:FMStudioHelper,JUCE_VERSION>")

target_link_libraries(FMStudioHelper PRIVATE
    juce::juce_core juce::juce_events juce::juce_data_structures juce::juce_graphics
    juce::juce_gui_basics juce::juce_gui_extra juce::juce_audio_basics juce::juce_audio_processors
    juce::juce_recommended_config_flags juce::juce_recommended_warning_flags)
