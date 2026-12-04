#include <JuceHeader.h>
#include <tracktion_engine/tracktion_engine.h>
#include <iostream>

using namespace tracktion_engine;

namespace
{
struct HeadlessBehaviour final : EngineBehaviour { bool autoInitialiseDeviceManager() override { return false; } };

struct EphemeralStorage final : PropertyStorage
{
    explicit EphemeralStorage(juce::StringRef name) : PropertyStorage(name) {}
    void removeProperty(SettingID) override {}
    juce::var getProperty(SettingID, const juce::var& value) override { return value; }
    void setProperty(SettingID, const juce::var&) override {}
    std::unique_ptr<juce::XmlElement> getXmlProperty(SettingID) override { return {}; }
    void setXmlProperty(SettingID, const juce::XmlElement&) override {}
    void removePropertyItem(SettingID, juce::StringRef) override {}
    juce::var getPropertyItem(SettingID, juce::StringRef, const juce::var& value) override { return value; }
    void setPropertyItem(SettingID, juce::StringRef, const juce::var&) override {}
    std::unique_ptr<juce::XmlElement> getXmlPropertyItem(SettingID, juce::StringRef) override { return {}; }
    void setXmlPropertyItem(SettingID, juce::StringRef, const juce::XmlElement&) override {}
};

juce::String jsonEscape(juce::String text) { return text.replace("\\", "\\\\").replace("\"", "\\\"").replace("\r", "\\r").replace("\n", "\\n"); }
void emitError(const juce::String& message) { std::cout << "{\"event\":\"error\",\"message\":\"" << jsonEscape(message) << "\"}" << std::endl; }

std::unique_ptr<Edit> load(Engine& engine, const juce::String& path, Edit::EditRole role)
{
    auto file = juce::File(path);
    if (!file.existsAsFile()) throw std::runtime_error("Edit file does not exist: " + path.toStdString());
    if (!file.hasFileExtension("tracktionedit")) throw std::runtime_error("Expected a .tracktionedit file.");
    auto edit = loadEditFromFile(engine, file, role);
    if (edit == nullptr) throw std::runtime_error("Tracktion Engine could not load the edit.");
    return edit;
}

void registerReferencedVst3Plugins(Engine& engine, const juce::String& editPath)
{
    constexpr auto allowedRoot = "C:\\Program Files\\Common Files\\VST3\\";
    auto editFile = juce::File(editPath);
    auto xml = juce::XmlDocument::parse(editFile);
    if (xml == nullptr)
    {
        // Waveform may save a binary ValueTree rather than XML. The current
        // supported binary edit is allowed only when it explicitly references
        // the already-approved Vital VST3 at the fixed system path.
        juce::MemoryBlock binary;
        if (!editFile.loadFileAsData(binary))
            throw std::runtime_error("Could not read the binary edit for plug-in discovery.");
        const std::string binaryText(static_cast<const char*> (binary.getData()), binary.getSize());
        const juce::String vitalPath = juce::String(allowedRoot) + "Vital.vst3";
        if (binaryText.find("Vital.vst3") == std::string::npos)
            throw std::runtime_error("Binary edit has no supported VST3 plug-in reference.");
        auto& manager = engine.getPluginManager();
        juce::OwnedArray<juce::PluginDescription> found;
        for (auto* format : manager.pluginFormatManager.getFormats())
            if (format->getName() == "VST3" && format->fileMightContainThisPluginType(vitalPath))
            {
                manager.knownPluginList.scanAndAddFile(vitalPath, false, found, *format);
                break;
            }
        if (found.isEmpty()) throw std::runtime_error("Could not register Vital for the binary edit.");
        return;
    }

    std::function<void(const juce::XmlElement&)> visit = [&] (const juce::XmlElement& element)
    {
        if (element.hasTagName("PLUGIN") && element.getStringAttribute("type") == "vst")
        {
            auto pluginPath = element.getStringAttribute("filename");
            // Explicit compatibility bridge: older saved edits reference the
            // legacy VST2 Nova DLL, while this host deliberately loads only
            // the vendor's installed VST3 build. Do not generalise this to
            // arbitrary VST2 paths.
            if (pluginPath.endsWithIgnoreCase("\\TDR Nova.dll"))
                pluginPath = juce::String(allowedRoot) + "TDR Nova.vst3";
            if (!pluginPath.startsWithIgnoreCase(allowedRoot))
                throw std::runtime_error("External plug-in is outside the allowed system VST3 directory: " + pluginPath.toStdString());
            auto pluginFile = juce::File(pluginPath);
            if (!pluginFile.exists())
                throw std::runtime_error("External plug-in is missing: " + pluginPath.toStdString());
            auto& manager = engine.getPluginManager();
            juce::OwnedArray<juce::PluginDescription> found;
            bool scanned = false;
            for (auto* format : manager.pluginFormatManager.getFormats())
                if (format->getName() == "VST3" && format->fileMightContainThisPluginType(pluginPath))
                {
                    manager.knownPluginList.scanAndAddFile(pluginPath, false, found, *format);
                    scanned = found.size() > 0;
                    break;
                }
            if (!scanned)
                throw std::runtime_error("Could not register external VST3 plug-in: " + pluginPath.toStdString());
        }
        forEachXmlChildElement(element, child) visit(*child);
    };
    visit(*xml);
}

RenderSpecification createWavSpec(Edit& edit, const juce::String& output)
{
    auto destination = juce::File(output);
    if (destination.exists()) throw std::runtime_error("Refusing to overwrite an existing output.");
    if (!destination.getParentDirectory().isDirectory()) throw std::runtime_error("Output directory does not exist.");
    if (!destination.hasFileExtension("wav")) throw std::runtime_error("Headless MVP renders only .wav files.");
    RenderSpecification spec;
    spec.destination = destination;
    spec.format = RenderFormat::wav;
    spec.sampleRate = 44100.0;
    spec.bitDepth = 24;
    spec.includeTails = true;
    spec.usePlugins = true;
    spec.useMasterPlugins = true;
    if (auto validation = validateRenderSpecification(edit, spec); validation.failed())
        throw std::runtime_error("Render specification is invalid: " + validation.getErrorMessage().toStdString());
    return spec;
}

void emitCapabilities()
{
    std::cout << R"({"event":"capabilities","operations":["capabilities","inspect","preflight","render"],"renderStatus":"enabled","formats":["wav"],"pluginPolicy":"engine-default-no-plugin-substitution","outputPolicy":"new-file-only"})" << std::endl;
}

int inspect(Engine& engine, const juce::String& path)
{
    auto edit = load(engine, path, Edit::EditRole::forExamining);
    std::cout << "{\"event\":\"inspect\",\"path\":\"" << jsonEscape(path) << "\",\"durationSeconds\":" << edit->getLength().inSeconds() << ",\"pluginsLoaded\":false}" << std::endl;
    return 0;
}

int preflight(Engine& engine, const juce::String& editPath, const juce::String& outputPath)
{
    registerReferencedVst3Plugins(engine, editPath);
    auto edit = load(engine, editPath, Edit::EditRole::forRendering);
    edit->initialiseAllPlugins();
    auto spec = createWavSpec(*edit, outputPath);
    std::cout << "{\"event\":\"preflight\",\"edit\":\"" << jsonEscape(editPath) << "\",\"output\":\"" << jsonEscape(outputPath) << "\",\"format\":\"wav\",\"sampleRate\":44100,\"bitDepth\":24,\"validated\":true}" << std::endl;
    return 0;
}

int render(Engine& engine, const juce::String& editPath, const juce::String& outputPath)
{
    registerReferencedVst3Plugins(engine, editPath);
    auto edit = load(engine, editPath, Edit::EditRole::forRendering);
    edit->initialiseAllPlugins();
    auto spec = createWavSpec(*edit, outputPath);
    auto finalFile = spec.destination;
    auto partialFile = finalFile.getSiblingFile(finalFile.getFileNameWithoutExtension() + ".partial.wav");
    if (partialFile.exists()) throw std::runtime_error("A partial render already exists; remove or inspect it before retrying.");
    spec.destination = partialFile;
    auto planned = createRenderJob(*edit, spec);
    if (!planned.has_value()) throw std::runtime_error("Tracktion Engine could not create a render job.");
    RenderQueue queue;
    auto job = queue.addJob(std::move(*planned));
    std::atomic<bool> done { false };
    queue.onFinished = [&] { done = true; };
    queue.start();
    while (!done) juce::MessageManager::getInstance()->runDispatchLoopUntil(20);
    if (job->getState() != RenderQueue::Job::State::completed)
    {
        partialFile.deleteFile();
        throw std::runtime_error("Render failed: " + job->getError().toStdString());
    }
    if (!partialFile.moveFileTo(finalFile)) throw std::runtime_error("Render completed but its partial output could not be published.");
    std::cout << "{\"event\":\"complete\",\"output\":\"" << jsonEscape(finalFile.getFullPathName()) << "\"}" << std::endl;
    return 0;
}

void usage()
{
    std::cerr << "Usage:\n  waveform-headless capabilities\n  waveform-headless inspect <edit.tracktionedit>\n  waveform-headless preflight <edit.tracktionedit> <new-output.wav>\n  waveform-headless render <edit.tracktionedit> <new-output.wav>\n";
}
}

int main(int argc, char** argv)
{
    try
    {
        juce::ScopedJuceInitialiser_GUI gui;
        Engine engine{std::make_unique<EphemeralStorage>("WaveformMCPHeadless"), nullptr, std::make_unique<HeadlessBehaviour>()};
        const auto command = argc > 1 ? juce::String(argv[1]) : juce::String();
        if (command == "capabilities" && argc == 2) { emitCapabilities(); return 0; }
        if (command == "inspect" && argc == 3) return inspect(engine, argv[2]);
        if (command == "preflight" && argc == 4) return preflight(engine, argv[2], argv[3]);
        if (command == "render" && argc == 4) return render(engine, argv[2], argv[3]);
        usage();
        return 64;
    }
    catch (const std::exception& error) { emitError(error.what()); return 1; }
}
