cmake_minimum_required(VERSION 3.15)
project(waveform_headless VERSION 0.1.0 LANGUAGES CXX)

# Set TRACKTION_ENGINE_SOURCE to a checkout with `modules/juce` initialised.
set(TRACKTION_ENGINE_SOURCE "${CMAKE_CURRENT_LIST_DIR}/../tracktion_engine_source" CACHE PATH "Tracktion Engine source checkout")
if(NOT EXISTS "${TRACKTION_ENGINE_SOURCE}/modules/juce/CMakeLists.txt")
  message(FATAL_ERROR "Tracktion Engine's JUCE submodule is missing. Run: git -C ${TRACKTION_ENGINE_SOURCE} submodule update --init --recursive")
endif()

set(TE_ADD_EXAMPLES OFF CACHE BOOL "" FORCE)
add_subdirectory("${TRACKTION_ENGINE_SOURCE}" "${CMAKE_BINARY_DIR}/tracktion_engine")

juce_add_console_app(waveform-headless NEEDS_CURL FALSE NEEDS_WEB_BROWSER FALSE)
juce_generate_juce_header(waveform-headless)
target_compile_features(waveform-headless PRIVATE cxx_std_20)
target_sources(waveform-headless PRIVATE src/main.cpp)
target_compile_definitions(waveform-headless PRIVATE
  JUCE_PLUGINHOST_VST3=1
  JUCE_STRICT_REFCOUNTEDPOINTER=1
  JUCE_MODAL_LOOPS_PERMITTED=1
  JUCE_USE_CURL=0
  JUCE_WEB_BROWSER=0
  TRACKTION_ENABLE_TIMESTRETCH_SOUNDTOUCH=1
  TRACKTION_ENABLE_TIMESTRETCH_SIGNALSMITH=1)
target_link_libraries(waveform-headless PRIVATE
  tracktion::tracktion_core
  tracktion::tracktion_engine
  tracktion::tracktion_graph
  juce::juce_audio_devices
  juce::juce_audio_processors
  juce::juce_audio_utils
  juce::juce_recommended_warning_flags)

if(MSVC)
  set(CMAKE_MSVC_RUNTIME_LIBRARY "MultiThreaded$<$<CONFIG:Debug>:Debug>")
  target_compile_options(waveform-headless PRIVATE /W4)
endif()
