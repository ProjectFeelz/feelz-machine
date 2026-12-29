// FM Studio Helper 2: lists the plugins on this PC and runs VST3 plugins for
// FM Studio in the browser. FM Studio sends it audio and MIDI over a local
// WebSocket (127.0.0.1:47800, only from feelzmachine.com, studio.feelzmachine.com or this computer);
// the plugin runs here, its own window opens here, and the sound goes back.
#include "JuceHeader.h"
#include <map>
#include <atomic>

static const char* kVersion = "2.2.3";
static const int kPort = 47800;

//==============================================================================
// SHA-1 for the WebSocket handshake (RFC 3174)
static juce::String wsAccept (const juce::String& key)
{
    juce::String s = key.trim() + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";
    std::string msg = s.toStdString();
    uint32_t h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    uint64_t ml = (uint64_t) msg.size() * 8;
    msg += (char) 0x80;
    while (msg.size() % 64 != 56) msg += (char) 0;
    for (int i = 7; i >= 0; --i) msg += (char) ((ml >> (i * 8)) & 0xff);
    auto rol = [] (uint32_t v, int b) { return (v << b) | (v >> (32 - b)); };
    for (size_t c = 0; c < msg.size(); c += 64)
    {
        uint32_t w[80];
        for (int i = 0; i < 16; ++i)
            w[i] = ((uint32_t)(uint8_t) msg[c + i*4] << 24) | ((uint32_t)(uint8_t) msg[c + i*4 + 1] << 16) | ((uint32_t)(uint8_t) msg[c + i*4 + 2] << 8) | (uint32_t)(uint8_t) msg[c + i*4 + 3];
        for (int i = 16; i < 80; ++i) w[i] = rol (w[i-3] ^ w[i-8] ^ w[i-14] ^ w[i-16], 1);
        uint32_t a = h0, b = h1, cc = h2, d = h3, e = h4;
        for (int i = 0; i < 80; ++i)
        {
            uint32_t f, k;
            if (i < 20)      { f = (b & cc) | (~b & d);           k = 0x5A827999; }
            else if (i < 40) { f = b ^ cc ^ d;                    k = 0x6ED9EBA1; }
            else if (i < 60) { f = (b & cc) | (b & d) | (cc & d); k = 0x8F1BBCDC; }
            else             { f = b ^ cc ^ d;                    k = 0xCA62C1D6; }
            uint32_t t = rol (a, 5) + f + e + k + w[i];
            e = d; d = cc; cc = rol (b, 30); b = a; a = t;
        }
        h0 += a; h1 += b; h2 += cc; h3 += d; h4 += e;
    }
    uint8_t out[20]; uint32_t hs[5] = { h0, h1, h2, h3, h4 };
    for (int i = 0; i < 5; ++i) for (int j = 0; j < 4; ++j) out[i*4 + j] = (uint8_t) (hs[i] >> (24 - j*8));
    return juce::Base64::toBase64 (out, 20);
}

//==============================================================================
static bool allowedOrigin (const juce::String& o)
{
    return o == "https://www.feelzmachine.com" || o == "https://feelzmachine.com" || o == "https://studio.feelzmachine.com"
        || o.startsWith ("http://localhost:") || o.startsWith ("http://127.0.0.1:");
}

static juce::Array<juce::File> pluginFolders()
{
    juce::Array<juce::File> list;
    auto env = [] (const char* n) { return juce::SystemStats::getEnvironmentVariable (n, {}); };
    juce::String pf = env ("ProgramFiles"), pf86 = env ("ProgramFiles(x86)"), common = env ("CommonProgramFiles"), local = env ("LOCALAPPDATA");
    if (pf.isEmpty()) pf = "C:\\Program Files";
    if (common.isEmpty()) common = pf + "\\Common Files";
    for (auto p : { common + "\\VST3", common + "\\CLAP", pf + "\\VSTPlugins", pf + "\\Steinberg\\VSTPlugins", pf + "\\VST2", pf + "\\Vstplugins" })
        list.add (juce::File (p));
    if (pf86.isNotEmpty()) for (auto p : { pf86 + "\\VSTPlugins", pf86 + "\\Steinberg\\VSTPlugins", pf86 + "\\Common Files\\VST3" }) list.add (juce::File (p));
    if (local.isNotEmpty()) for (auto p : { local + "\\Programs\\Common\\VST3", local + "\\Programs\\Common\\CLAP" }) list.add (juce::File (p));
    // Extra folders: fm-helper-folders.json next to the exe, {"folders":["D:\\MyPlugins"]}
    auto cfg = juce::File::getSpecialLocation (juce::File::currentExecutableFile).getSiblingFile ("fm-helper-folders.json");
    if (cfg.existsAsFile())
    {
        auto parsed = juce::JSON::parse (cfg);
        auto folders = parsed.getProperty ("folders", {});
        if (auto* arr = folders.getArray())
            for (auto& v : *arr) list.add (juce::File (v.toString()));
    }
    juce::Array<juce::File> out;
    for (auto& f : list) if (! out.contains (f)) out.add (f);
    return out;
}

//==============================================================================
// What is inside each VST3 file (name, instrument or effect, vendor). Filled in the
// background one file at a time, kept in fm-helper-cache.json next to the helper so
// it is only done once per plugin version. A file that crashed the helper while it
// was being read is remembered and skipped.
// cat is the plugin's own VST3 category ("Fx|EQ", "Instrument|Synth"); hasCat says it was read.
struct TypeInfo { juce::String name, vendor; bool instrument = false; juce::String cat; bool hasCat = false; };
struct TypeCache
{
    static TypeCache& get() { static TypeCache c; return c; }
    juce::CriticalSection lock;
    std::map<juce::String, std::pair<juce::int64, std::vector<TypeInfo>>> files;
    juce::StringArray bad;
    bool loaded = false;
    juce::File file() const { return juce::File::getSpecialLocation (juce::File::currentExecutableFile).getSiblingFile ("fm-helper-cache.json"); }
    void load()
    {
        const juce::ScopedLock sl (lock);
        if (loaded) return; loaded = true;
        auto v = juce::JSON::parse (file());
        if (auto* b = v.getProperty ("bad", {}).getArray()) for (auto& x : *b) bad.addIfNotAlreadyThere (x.toString());
        auto scanning = v.getProperty ("scanning", {}).toString();
        // A new helper version gives every skipped plugin another try.
        if (v.getProperty ("version", {}).toString() != kVersion) { bad.clear(); scanning = {}; }
        if (scanning.isNotEmpty()) bad.addIfNotAlreadyThere (scanning);
        if (auto* fs = v.getProperty ("files", {}).getArray())
            for (auto& e : *fs)
            {
                std::vector<TypeInfo> ts;
                if (auto* arr = e.getProperty ("types", {}).getArray())
                    for (auto& t : *arr) ts.push_back ({ t.getProperty ("name", {}).toString(), t.getProperty ("vendor", {}).toString(), (bool) t.getProperty ("instrument", false), t.getProperty ("cat", {}).toString(), t.hasProperty ("cat") });
                files[e.getProperty ("path", {}).toString()] = { (juce::int64) e.getProperty ("mtime", 0), ts };
            }
        if (scanning.isNotEmpty()) saveLocked ({});
    }
    void saveLocked (const juce::String& scanning)
    {
        juce::DynamicObject::Ptr root = new juce::DynamicObject();
        juce::Array<juce::var> fs;
        for (auto& kv : files)
        {
            juce::DynamicObject::Ptr e = new juce::DynamicObject();
            e->setProperty ("path", kv.first); e->setProperty ("mtime", kv.second.first);
            juce::Array<juce::var> ts;
            for (auto& t : kv.second.second) { juce::DynamicObject::Ptr o = new juce::DynamicObject(); o->setProperty ("name", t.name); o->setProperty ("vendor", t.vendor); o->setProperty ("instrument", t.instrument); o->setProperty ("cat", t.cat); ts.add (juce::var (o.get())); }
            e->setProperty ("types", ts); fs.add (juce::var (e.get()));
        }
        root->setProperty ("files", fs); root->setProperty ("version", kVersion);
        juce::Array<juce::var> b; for (auto& x : bad) b.add (x); root->setProperty ("bad", b);
        if (scanning.isNotEmpty()) root->setProperty ("scanning", scanning);
        file().replaceWithText (juce::JSON::toString (juce::var (root.get()), true));
    }
    // Known types for this file now (empty when not read yet).
    std::vector<TypeInfo> known (const juce::File& f)
    {
        load();
        const juce::ScopedLock sl (lock);
        auto it = files.find (f.getFullPathName());
        if (it == files.end() || it->second.first != f.getLastModificationTime().toMilliseconds() / 1000) return {};
        return it->second.second;
    }
    bool needs (const juce::File& f)
    {
        load();
        const juce::ScopedLock sl (lock);
        if (bad.contains (f.getFullPathName())) return false;
        auto it = files.find (f.getFullPathName());
        if (it == files.end() || it->second.first != f.getLastModificationTime().toMilliseconds() / 1000) return true;
        // Read again once if this file was read before categories were kept.
        for (auto& t : it->second.second) if (! t.hasCat) return true;
        return false;
    }
};
static std::vector<TypeInfo> cachedTypes (const juce::File& f) { return TypeCache::get().known (f); }

static juce::var listPlugins()
{
    std::map<juce::String, juce::DynamicObject::Ptr> found;
    for (auto& root : pluginFolders())
    {
        if (! root.isDirectory()) continue;
        std::function<void (const juce::File&, int)> walk = [&] (const juce::File& dir, int depth)
        {
            if (depth > 6) return;
            for (auto& f : dir.findChildFiles (juce::File::findFilesAndDirectories, false, "*"))
            {
                auto ext = f.getFileExtension().toLowerCase();
                juce::String fmt = ext == ".vst3" ? "VST3" : ext == ".clap" ? "CLAP" : (ext == ".dll" && ! f.isDirectory()) ? "VST2" : "";
                if (fmt.isNotEmpty())
                {
                    auto name = f.getFileNameWithoutExtension();
                    auto parent = f.getParentDirectory();
                    juce::DynamicObject::Ptr o = new juce::DynamicObject();
                    o->setProperty ("name", name);
                    o->setProperty ("format", fmt);
                    o->setProperty ("vendor", parent == root ? juce::String() : parent.getFileName());
                    o->setProperty ("path", f.getFullPathName());
                    o->setProperty ("modified", (juce::int64) (f.getLastModificationTime().toMilliseconds() / 1000));
                    o->setProperty ("loadable", fmt == "VST3");
                    juce::String kind;
                    if (fmt == "VST3")
                    {
                        // Shell plugins (Waves WaveShell and others) hold many plugins in one
                        // file: each one is listed on its own, as "file::plugin name".
                        auto types = cachedTypes (f);
                        if (types.size() > 1)
                        {
                            for (auto& t : types)
                            {
                                juce::DynamicObject::Ptr so = new juce::DynamicObject();
                                so->setProperty ("name", t.name);
                                so->setProperty ("format", fmt);
                                so->setProperty ("vendor", t.vendor.isNotEmpty() ? t.vendor : name);
                                so->setProperty ("path", f.getFullPathName() + "::" + t.name);
                                so->setProperty ("modified", (juce::int64) (f.getLastModificationTime().toMilliseconds() / 1000));
                                so->setProperty ("loadable", true);
                                so->setProperty ("kind", t.instrument ? "instrument" : "effect"); so->setProperty ("category", t.cat);
                                so->setProperty ("shell", name);
                                found[(t.name + "|" + fmt + "|" + name).toLowerCase()] = so;
                            }
                            continue;
                        }
                        if (types.size() == 1) { kind = types[0].instrument ? "instrument" : "effect"; o->setProperty ("category", types[0].cat); if (types[0].vendor.isNotEmpty()) o->setProperty ("vendor", types[0].vendor); }
                    }
                    o->setProperty ("kind", kind);
                    found[(name + "|" + fmt).toLowerCase()] = o;
                }
                else if (f.isDirectory()) walk (f, depth + 1);
            }
        };
        walk (root, 0);
    }
    juce::Array<juce::var> arr;
    for (auto& kv : found) arr.add (juce::var (kv.second.get()));
    return arr;
}

//==============================================================================
struct Log
{
    static Log& get() { static Log l; return l; }
    void add (const juce::String& s) { const juce::ScopedLock sl (lock); lines.add (juce::Time::getCurrentTime().toString (false, true, true, true) + "  " + s); if (lines.size() > 200) lines.remove (0); ++version; }
    juce::StringArray snapshot() { const juce::ScopedLock sl (lock); return lines; }
    juce::CriticalSection lock; juce::StringArray lines; std::atomic<int> version { 0 };
};

class PluginWindow : public juce::DocumentWindow
{
public:
    PluginWindow (juce::AudioProcessorEditor* ed, const juce::String& title)
        : DocumentWindow (title, juce::Colour (0xff111114), DocumentWindow::closeButton)
    {
        setUsingNativeTitleBar (true);
        setContentOwned (ed, true);
        setResizable (ed->isResizable(), false);
        centreWithSize (getWidth(), getHeight());
        setVisible (true);
        setAlwaysOnTop (true);
        toFront (true);
    }
    std::function<void()> onClose;
    void closeButtonPressed() override { if (onClose) onClose(); else setVisible (false); }
};

// Gives plugins a running song position. Some (Waves among them) work harder or glitch without one.
struct SlotPlayHead : public juce::AudioPlayHead
{
    juce::int64 pos = 0; double sr = 48000.0, bpm = 120.0; bool playing = true, fromStudio = false;
    juce::Optional<PositionInfo> getPosition() const override
    {
        PositionInfo p;
        p.setTimeInSamples (pos); p.setTimeInSeconds ((double) pos / sr); p.setBpm (bpm);
        p.setTimeSignature (TimeSignature { 4, 4 });
        p.setPpqPosition ((double) pos / sr * bpm / 60.0);
        p.setIsPlaying (playing);
        return p;
    }
};

// Windows "Pro Audio" scheduling for the thread that runs plugin sound, as DAWs do.
static void makeAudioThread()
{
    static thread_local bool done = false;
    if (done) return;
    done = true;
   #if JUCE_WINDOWS
    static juce::DynamicLibrary avrt;
    if (avrt.getNativeHandle() != nullptr || avrt.open ("avrt.dll"))
    {
        using Fn = void* (__stdcall*) (const wchar_t*, unsigned long*);
        if (auto f = (Fn) avrt.getFunction ("AvSetMmThreadCharacteristicsW")) { unsigned long idx = 0; f (L"Pro Audio", &idx); }
    }
   #endif
}

struct Slot
{
    SlotPlayHead playHead;
    double slowMs = 0; int slowCount = 0; juce::uint32 slowLogged = 0;
    std::unique_ptr<juce::AudioPluginInstance> plugin;
    std::unique_ptr<PluginWindow> window;
    juce::AudioBuffer<float> buffer;
    juce::MidiBuffer midi;
    bool instrument = false;
    juce::CriticalSection lock;
    std::shared_ptr<bool> alive = std::make_shared<bool> (true);
    ~Slot() { *alive = false; window.reset(); }
};

static juce::AudioPluginFormatManager& formats()
{
    static juce::AudioPluginFormatManager fm;
    static bool done = false;
    if (! done) { done = true; fm.addFormat (std::make_unique<juce::VST3PluginFormat>()); }
    return fm;
}

//==============================================================================
// Update: downloads the newest helper from feelzmachine.com, checks it really is a
// newer version, swaps it in next to this one and starts it. The old copy is
// removed on the next start.
static int versionNumber (const juce::String& v)
{
    auto p = juce::StringArray::fromTokens (v.trim(), ".", {});
    return p[0].getIntValue() * 10000 + p[1].getIntValue() * 100 + p[2].getIntValue();
}
struct Updater : public juce::Thread
{
    static Updater& get() { static Updater u; return u; }
    Updater() : Thread ("fm-update") {}
    std::atomic<int> stage { 0 };   // 0 idle, 1 working, 2 newest already, 3 failed, 4 restarting
    juce::String message;
    juce::CriticalSection lock;
    void setMsg (int st, const juce::String& m) { { const juce::ScopedLock sl (lock); message = m; } stage = st; Log::get().add (m); }
    juce::String msg() { const juce::ScopedLock sl (lock); return message; }
    void begin() { if (stage == 1 || isThreadRunning()) return; stage = 1; startThread(); }
    static void cleanOld()
    {
        auto old = juce::File::getSpecialLocation (juce::File::currentExecutableFile).getSiblingFile ("FMStudioHelper.old.exe");
        if (old.existsAsFile()) old.deleteFile();
    }
    void run() override
    {
        setMsg (1, "Checking for a newer helper...");
        auto exe = juce::File::getSpecialLocation (juce::File::currentExecutableFile);
        auto fresh = exe.getSiblingFile ("FMStudioHelper.new.exe");
        fresh.deleteFile();
        juce::URL url ("https://www.feelzmachine.com/studio/helper/FMStudioHelper.exe?v=" + juce::String (juce::Time::currentTimeMillis()));
        int status = 0;
        auto in = url.createInputStream (juce::URL::InputStreamOptions (juce::URL::ParameterHandling::inAddress).withConnectionTimeoutMs (15000).withStatusCode (&status).withNumRedirectsToFollow (5));
        if (in == nullptr || status != 200) { setMsg (3, "Could not reach feelzmachine.com. Check your internet and try again."); return; }
        {
            juce::FileOutputStream out (fresh);
            if (! out.openedOk()) { setMsg (3, "Could not write next to the helper. Move it to a folder you can write to."); return; }
            out.writeFromInputStream (*in, -1);
        }
        if (fresh.getSize() < 200000) { fresh.deleteFile(); setMsg (3, "The download was incomplete. Try again."); return; }
       #if JUCE_WINDOWS
        auto newVer = fresh.getVersion();
        if (versionNumber (newVer) <= versionNumber (kVersion))
        {
            fresh.deleteFile();
            setMsg (2, "You have the newest helper (" + juce::String (kVersion) + ")."); return;
        }
        auto old = exe.getSiblingFile ("FMStudioHelper.old.exe");
        old.deleteFile();
        if (! exe.moveFileTo (old) || ! fresh.moveFileTo (exe))
        {
            if (! exe.existsAsFile() && old.existsAsFile()) old.moveFileTo (exe);
            setMsg (3, "Could not replace the helper. Close it, then run the new download from FM Studio."); return;
        }
        // A tiny script starts the new helper two seconds after this one has closed.
        auto cmd = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("fm-helper-update.cmd");
        cmd.replaceWithText ("@echo off\r\nping -n 3 127.0.0.1 >nul\r\nstart \"\" \"" + exe.getFullPathName() + "\"\r\ndel \"%~f0\"\r\n");
        setMsg (4, "Updated to " + newVer + ". Restarting...");
        cmd.startAsProcess();
        juce::MessageManager::callAsync ([] { juce::JUCEApplication::getInstance()->systemRequestedQuit(); });
       #else
        fresh.deleteFile();
        setMsg (2, "Updates install on Windows only.");
       #endif
    }
};

//==============================================================================
// Reads what is inside each VST3 in the background (one file at a time, on the
// message thread, which plugins need), so the list can say instrument or effect and
// shell plugins show every plugin they hold.
class Scanner : public juce::Thread
{
public:
    Scanner() : Thread ("fm-scan") {}
    ~Scanner() override { stopThread (10000); }
    void run() override
    {
        wait (1500);
        auto& tc = TypeCache::get();
        tc.load();
        juce::Array<juce::File> todo;
        for (auto& root : pluginFolders())
            if (root.isDirectory())
                for (auto& f : root.findChildFiles (juce::File::findFilesAndDirectories, true, "*.vst3"))
                {
                    // A .vst3 bundle holds another .vst3 file inside it: read the bundle only.
                    bool inner = false;
                    for (auto p = f.getParentDirectory(); p != root && p.getFullPathName().length() > root.getFullPathName().length(); p = p.getParentDirectory())
                        if (p.getFileExtension().equalsIgnoreCase (".vst3")) { inner = true; break; }
                    if (! inner && tc.needs (f)) todo.add (f);
                }
        for (auto& f : todo)
        {
            if (threadShouldExit()) return;
            { const juce::ScopedLock sl (tc.lock); tc.saveLocked (f.getFullPathName()); }
            // Each plugin file is read by a short-lived copy of the helper, so a slow or
            // crashing plugin (or a shell with hundreds inside) never freezes this one.
            struct Job { std::vector<TypeInfo> out; };
            Job job;
            auto outFile = juce::File::getSpecialLocation (juce::File::tempDirectory).getChildFile ("fm-helper-scan-" + juce::String (juce::Random::getSystemRandom().nextInt (1 << 30)) + ".json");
            juce::ChildProcess cp;
            juce::StringArray args { juce::File::getSpecialLocation (juce::File::currentExecutableFile).getFullPathName(), "--scan", f.getFullPathName(), "--out", outFile.getFullPathName() };
            bool ok = cp.start (args, 0);
            if (ok && ! cp.waitForProcessToFinish (240000)) { cp.kill(); ok = false; Log::get().add ("Skipped " + f.getFileNameWithoutExtension() + " (took too long to read)"); }
            bool got = ok && outFile.existsAsFile();
            if (got)
            {
                auto v = juce::JSON::parse (outFile);
                if (auto* arr = v.getArray())
                    for (auto& t : *arr) job.out.push_back ({ t.getProperty ("name", {}).toString(), t.getProperty ("vendor", {}).toString(), (bool) t.getProperty ("instrument", false), t.getProperty ("cat", {}).toString(), true });
            }
            outFile.deleteFile();
            if (! got) { const juce::ScopedLock sl (tc.lock); tc.bad.addIfNotAlreadyThere (f.getFullPathName()); tc.saveLocked ({}); continue; }
            {
                const juce::ScopedLock sl (tc.lock);
                tc.files[f.getFullPathName()] = { f.getLastModificationTime().toMilliseconds() / 1000, job.out };
                tc.saveLocked ({});
            }
            if (job.out.size() > 1) Log::get().add (f.getFileNameWithoutExtension() + ": " + juce::String ((int) job.out.size()) + " plugins inside");
            wait (50);
        }
        if (todo.size()) Log::get().add ("Plugin list ready (" + juce::String (todo.size()) + " read)");
    }
};

//==============================================================================
class Connection : public juce::Thread
{
public:
    explicit Connection (std::unique_ptr<juce::StreamingSocket> s) : Thread ("fm-conn"), sock (std::move (s)) {}
    ~Connection() override { stopThread (2000); closeAll(); }

    void run() override
    {
        juce::String head;
        if (! readHeader (head)) return;
        auto lines = juce::StringArray::fromLines (head);
        auto reqLine = lines[0];
        auto method = reqLine.upToFirstOccurrenceOf (" ", false, false);
        auto path = reqLine.fromFirstOccurrenceOf (" ", false, false).upToFirstOccurrenceOf (" ", false, false);
        juce::StringPairArray h;
        for (int i = 1; i < lines.size(); ++i)
            if (lines[i].contains (":"))
                h.set (lines[i].upToFirstOccurrenceOf (":", false, false).trim().toLowerCase(), lines[i].fromFirstOccurrenceOf (":", false, false).trim());
        auto origin = h["origin"];
        if (origin.isNotEmpty() && ! allowedOrigin (origin)) { sendHttp (403, "text/plain", "not allowed", origin); return; }

        if (method == "OPTIONS") { sendHttp (204, "text/plain", "", origin); return; }
        if (h["upgrade"].equalsIgnoreCase ("websocket") && path.startsWith ("/ws"))
        {
            if (origin.isEmpty()) { sendHttp (403, "text/plain", "origin required", origin); return; }
            juce::String resp = "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + wsAccept (h["sec-websocket-key"]) + "\r\n\r\n";
            writeAll (resp.toRawUTF8(), (int) resp.getNumBytesAsUTF8());
            Log::get().add ("FM Studio connected");
            wsLoop();
            Log::get().add ("FM Studio disconnected");
            closeAll();
            return;
        }
        if (method != "GET") { sendHttp (405, "text/plain", "read only", origin); return; }
        if (path.startsWith ("/status"))
        {
            juce::DynamicObject::Ptr o = new juce::DynamicObject();
            o->setProperty ("app", "fm-studio-helper"); o->setProperty ("version", kVersion); o->setProperty ("os", "windows"); o->setProperty ("host", true); o->setProperty ("launch", true); o->setProperty ("update", true);
            juce::Array<juce::var> f; for (auto& x : pluginFolders()) f.add (x.getFullPathName()); o->setProperty ("folders", f);
            sendHttp (200, "application/json", juce::JSON::toString (juce::var (o.get()), true), origin);
            return;
        }
        if (path.startsWith ("/plugins"))
        {
            auto list = listPlugins();
            juce::DynamicObject::Ptr o = new juce::DynamicObject();
            o->setProperty ("count", list.size()); o->setProperty ("plugins", list);
            sendHttp (200, "application/json", juce::JSON::toString (juce::var (o.get()), true), origin);
            return;
        }
        sendHttp (404, "text/plain", "not found", origin);
    }

private:
    std::unique_ptr<juce::StreamingSocket> sock;
    std::map<int, std::unique_ptr<Slot>> slots;
    int nextSlot = 1;
    double sampleRate = 48000.0;
    int blockSize = 512;

    bool readHeader (juce::String& out)
    {
        juce::MemoryBlock mb; char c;
        while (mb.getSize() < 16384)
        {
            if (sock->waitUntilReady (true, 5000) <= 0) return false;
            if (sock->read (&c, 1, true) != 1) return false;
            mb.append (&c, 1);
            auto n = mb.getSize();
            if (n >= 4 && memcmp ((char*) mb.getData() + n - 4, "\r\n\r\n", 4) == 0) { out = mb.toString(); return true; }
        }
        return false;
    }
    bool readExact (void* dst, size_t n)
    {
        auto* p = (char*) dst; size_t got = 0;
        while (got < n)
        {
            if (threadShouldExit()) return false;
            int r = sock->waitUntilReady (true, 500);
            if (r < 0) return false;
            if (r == 0) continue;
            int k = sock->read (p + got, (int) (n - got), false);
            if (k <= 0) return false;
            got += (size_t) k;
        }
        return true;
    }
    void writeAll (const void* data, int n) { auto* p = (const char*) data; int sent = 0; while (sent < n) { int k = sock->write (p + sent, n - sent); if (k <= 0) return; sent += k; } }
    void sendHttp (int code, const juce::String& type, const juce::String& body, const juce::String& origin)
    {
        juce::String status = code == 200 ? "OK" : code == 204 ? "No Content" : code == 403 ? "Forbidden" : code == 404 ? "Not Found" : "Method Not Allowed";
        juce::String r = "HTTP/1.1 " + juce::String (code) + " " + status + "\r\nContent-Type: " + type + "\r\nCache-Control: no-store\r\nConnection: close\r\n";
        if (origin.isNotEmpty() && allowedOrigin (origin))
            r << "Access-Control-Allow-Origin: " << origin << "\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\n";
        auto bytes = body.toUTF8();
        r << "Content-Length: " << (int) body.getNumBytesAsUTF8() << "\r\n\r\n";
        writeAll (r.toRawUTF8(), (int) r.getNumBytesAsUTF8());
        writeAll (bytes.getAddress(), (int) body.getNumBytesAsUTF8());
    }
    void sendFrame (int opcode, const void* data, size_t n)
    {
        juce::MemoryBlock f;
        uint8_t b0 = (uint8_t) (0x80 | opcode); f.append (&b0, 1);
        if (n < 126) { uint8_t l = (uint8_t) n; f.append (&l, 1); }
        else if (n < 65536) { uint8_t l[3] = { 126, (uint8_t) (n >> 8), (uint8_t) n }; f.append (l, 3); }
        else { uint8_t l[9]; l[0] = 127; for (int i = 0; i < 8; ++i) l[1 + i] = (uint8_t) ((uint64_t) n >> (56 - i * 8)); f.append (l, 9); }
        f.append (data, n);
        writeAll (f.getData(), (int) f.getSize());
    }
    void sendJson (const juce::var& v) { auto s = juce::JSON::toString (v, true); sendFrame (1, s.toRawUTF8(), s.getNumBytesAsUTF8()); }

    void wsLoop()
    {
        juce::MemoryBlock msg; int msgOp = 0;
        while (! threadShouldExit())
        {
            uint8_t hdr[2];
            if (! readExact (hdr, 2)) return;
            bool fin = hdr[0] & 0x80; int op = hdr[0] & 0x0f; bool masked = hdr[1] & 0x80;
            uint64_t len = hdr[1] & 0x7f;
            if (len == 126) { uint8_t e[2]; if (! readExact (e, 2)) return; len = ((uint64_t) e[0] << 8) | e[1]; }
            else if (len == 127) { uint8_t e[8]; if (! readExact (e, 8)) return; len = 0; for (int i = 0; i < 8; ++i) len = (len << 8) | e[i]; }
            if (len > 64 * 1024 * 1024) return;
            uint8_t mask[4] = { 0, 0, 0, 0 };
            if (masked && ! readExact (mask, 4)) return;
            juce::MemoryBlock payload ((size_t) len);
            if (len && ! readExact (payload.getData(), (size_t) len)) return;
            auto* p = (uint8_t*) payload.getData();
            if (masked) for (uint64_t i = 0; i < len; ++i) p[i] ^= mask[i % 4];
            if (op == 8) { sendFrame (8, nullptr, 0); return; }
            if (op == 9) { sendFrame (10, p, (size_t) len); continue; }
            if (op == 10) continue;
            if (op != 0) { msg.reset(); msgOp = op; }
            msg.append (p, (size_t) len);
            if (! fin) continue;
            if (msgOp == 1) handleText (msg.toString());
            else if (msgOp == 2) handleBinary (msg);
            msg.reset();
        }
    }

    juce::var reply (const juce::var& req, bool ok, const juce::String& err = {})
    {
        juce::DynamicObject::Ptr o = new juce::DynamicObject();
        o->setProperty ("id", req.getProperty ("id", {})); o->setProperty ("ok", ok);
        if (err.isNotEmpty()) o->setProperty ("error", err);
        return juce::var (o.get());
    }

    void handleText (const juce::String& text)
    {
        auto req = juce::JSON::parse (text);
        auto op = req.getProperty ("op", {}).toString();
        if (op == "hello")
        {
            auto r = reply (req, true);
            r.getDynamicObject()->setProperty ("version", kVersion);
            sendJson (r);
        }
        else if (op == "prepare")
        {
            sampleRate = (double) req.getProperty ("sampleRate", 48000.0);
            blockSize = juce::jlimit (64, 8192, (int) req.getProperty ("block", 512));
            for (auto& kv : slots) { const juce::ScopedLock sl (kv.second->lock); kv.second->plugin->releaseResources(); kv.second->plugin->prepareToPlay (sampleRate, blockSize); }
            sendJson (reply (req, true));
        }
        else if (op == "load") loadPlugin (req);
        else if (op == "unload")
        {
            int id = (int) req.getProperty ("slot", 0);
            auto it = slots.find (id);
            if (it != slots.end())
            {
                auto* s = it->second.release(); slots.erase (it);
                juce::MessageManager::callAsync ([s] { delete s; });
            }
            sendJson (reply (req, true));
        }
        else if (op == "editor")
        {
            auto it = slots.find ((int) req.getProperty ("slot", 0));
            if (it == slots.end()) { sendJson (reply (req, false, "no such plugin")); return; }
            auto* s = it->second.get();
            juce::MessageManager::callAsync ([s]
            {
                if (s->window == nullptr)
                {
                    if (! s->plugin->hasEditor()) return;
                    if (auto* ed = s->plugin->createEditorAndMakeActive())
                    {
                        s->window = std::make_unique<PluginWindow> (ed, s->plugin->getName() + " (FM Studio)");
                        std::weak_ptr<bool> alive = s->alive;
                        // Closing throws the window away, so the next open builds a fresh editor.
                        s->window->onClose = [s, alive] { juce::MessageManager::callAsync ([s, alive] { if (auto a = alive.lock()) if (*a) s->window.reset(); }); };
                    }
                }
                else { s->window->setVisible (true); s->window->setMinimised (false); s->window->toFront (true); }
            });
            sendJson (reply (req, true));
        }
        else if (op == "param")
        {
            auto it = slots.find ((int) req.getProperty ("slot", 0));
            if (it != slots.end())
            {
                auto& ps = it->second->plugin->getParameters();
                int i = (int) req.getProperty ("index", -1);
                if (i >= 0 && i < ps.size()) ps[i]->setValueNotifyingHost ((float) (double) req.getProperty ("value", 0.0));
            }
            sendJson (reply (req, true));
        }
        else if (op == "getState")
        {
            auto it = slots.find ((int) req.getProperty ("slot", 0));
            if (it == slots.end()) { sendJson (reply (req, false, "no such plugin")); return; }
            juce::MemoryBlock mb;
            { const juce::ScopedLock sl (it->second->lock); it->second->plugin->getStateInformation (mb); }
            auto r = reply (req, true); r.getDynamicObject()->setProperty ("state", mb.toBase64Encoding());
            sendJson (r);
        }
        else if (op == "update")
        {
            juce::MessageManager::callAsync ([] { Updater::get().begin(); });
            sendJson (reply (req, true));
        }
        else if (op == "setState")
        {
            auto it = slots.find ((int) req.getProperty ("slot", 0));
            if (it == slots.end()) { sendJson (reply (req, false, "no such plugin")); return; }
            juce::MemoryBlock mb; mb.fromBase64Encoding (req.getProperty ("state", {}).toString());
            { const juce::ScopedLock sl (it->second->lock); it->second->plugin->setStateInformation (mb.getData(), (int) mb.getSize()); }
            sendJson (reply (req, true));
        }
        else sendJson (reply (req, false, "unknown op"));
    }

    void loadPlugin (const juce::var& req)
    {
        juce::String path = req.getProperty ("path", {}).toString(), sub;
        if (path.contains ("::")) { sub = path.fromFirstOccurrenceOf ("::", false, false); path = path.upToFirstOccurrenceOf ("::", false, false); }
        juce::File file (path);
        if (! file.exists() || file.getFileExtension().toLowerCase() != ".vst3") { sendJson (reply (req, false, "Only VST3 plugins can run in FM Studio for now")); return; }
        std::unique_ptr<juce::AudioPluginInstance> inst; juce::String err; juce::PluginDescription desc;
        double sr = sampleRate; int bs = blockSize;
        struct LoadJob { juce::File* file; std::unique_ptr<juce::AudioPluginInstance>* inst; juce::String* err; juce::PluginDescription* desc; double sr; int bs; juce::String sub; };
        LoadJob job { &file, &inst, &err, &desc, sr, bs, sub };
        juce::MessageManager::getInstance()->callFunctionOnMessageThread ([] (void* ctx) -> void*
        {
            auto* a = (LoadJob*) ctx;
            juce::OwnedArray<juce::PluginDescription> types;
            for (auto* f : formats().getFormats())
                f->findAllTypesForFile (types, a->file->getFullPathName());
            if (types.isEmpty()) { *a->err = "That plugin did not open"; return nullptr; }
            auto* pick = types[0];
            if (a->sub.isNotEmpty())
            {
                pick = nullptr;
                for (auto* t : types) if (t->name == a->sub) { pick = t; break; }
                if (pick == nullptr) for (auto* t : types) if (t->name.equalsIgnoreCase (a->sub)) { pick = t; break; }
                if (pick == nullptr) { *a->err = a->sub + " is not in " + a->file->getFileNameWithoutExtension(); return nullptr; }
            }
            *a->desc = *pick;
            juce::String e;
            *a->inst = formats().createPluginInstance (*pick, a->sr, a->bs, e);
            if (*a->inst == nullptr) *a->err = e.isNotEmpty() ? e : "That plugin did not open";
            return nullptr;
        }, &job);
        if (inst == nullptr) { Log::get().add ("Could not open " + file.getFileName() + ": " + err); sendJson (reply (req, false, err)); return; }

        auto slot = std::make_unique<Slot>();
        slot->instrument = desc.isInstrument;
        // Stereo in and out where the plugin allows it; instruments get no input.
        auto layout = inst->getBusesLayout();
        if (layout.outputBuses.size() > 0) layout.outputBuses.getReference (0) = juce::AudioChannelSet::stereo();
        if (layout.inputBuses.size() > 0) layout.inputBuses.getReference (0) = slot->instrument ? juce::AudioChannelSet::disabled() : juce::AudioChannelSet::stereo();
        if (! inst->setBusesLayout (layout) && ! slot->instrument)
        {
            // Mono plugins (WaveTune Mono and the like): mono in with stereo out, else mono in and out.
            auto mono = inst->getBusesLayout();
            if (mono.inputBuses.size() > 0) mono.inputBuses.getReference (0) = juce::AudioChannelSet::mono();
            if (mono.outputBuses.size() > 0) mono.outputBuses.getReference (0) = juce::AudioChannelSet::stereo();
            if (! inst->setBusesLayout (mono))
            {
                if (mono.outputBuses.size() > 0) mono.outputBuses.getReference (0) = juce::AudioChannelSet::mono();
                inst->setBusesLayout (mono);
            }
        }
        inst->setPlayConfigDetails (inst->getTotalNumInputChannels(), inst->getTotalNumOutputChannels(), sr, bs);
        slot->playHead.sr = sr;
        inst->setPlayHead (&slot->playHead);
        inst->setNonRealtime (false);
        inst->prepareToPlay (sr, bs);
        slot->plugin = std::move (inst);
        int id = nextSlot++;

        auto r = reply (req, true);
        auto* o = r.getDynamicObject();
        o->setProperty ("slot", id);
        o->setProperty ("name", slot->plugin->getName());
        o->setProperty ("vendor", desc.manufacturerName);
        o->setProperty ("instrument", slot->instrument);
        o->setProperty ("inputs", slot->plugin->getTotalNumInputChannels());
        o->setProperty ("outputs", slot->plugin->getTotalNumOutputChannels());
        o->setProperty ("latency", slot->plugin->getLatencySamples());
        o->setProperty ("hasEditor", slot->plugin->hasEditor());
        juce::Array<juce::var> params;
        auto& ps = slot->plugin->getParameters();
        for (int i = 0; i < juce::jmin (ps.size(), 128); ++i)
        {
            juce::DynamicObject::Ptr p = new juce::DynamicObject();
            p->setProperty ("index", i); p->setProperty ("name", ps[i]->getName (40)); p->setProperty ("value", ps[i]->getValue());
            params.add (juce::var (p.get()));
        }
        o->setProperty ("params", params);
        Log::get().add ("Opened " + slot->plugin->getName() + (slot->instrument ? " (instrument)" : " (effect)"));
        slots[id] = std::move (slot);
        auto st = req.getProperty ("state", {}).toString();
        if (st.isNotEmpty()) { juce::MemoryBlock mb; mb.fromBase64Encoding (st); slots[id]->plugin->setStateInformation (mb.getData(), (int) mb.getSize()); }
        sendJson (r);
    }

    // Binary audio block: "FMSP" slot seq frames inCh nMidi, midi[nMidi] {u32 offset, u8 status, u8 d1, u8 d2, u8 pad}, float32 planar input
    void handleBinary (const juce::MemoryBlock& m)
    {
        juce::ScopedNoDenormals noDenormals;
        makeAudioThread();
        auto* d = (const uint8_t*) m.getData(); size_t n = m.getSize();
        if (n < 24 || memcmp (d, "FMSP", 4) != 0) return;
        auto u32 = [&] (size_t at) { uint32_t v; memcpy (&v, d + at, 4); return v; };
        int slotId = (int) u32 (4); uint32_t seq = u32 (8); int frames = (int) u32 (12); int inCh = (int) u32 (16); int nMidi = (int) u32 (20);
        if (frames <= 0 || frames > 8192 || inCh < 0 || inCh > 8 || nMidi < 0 || nMidi > 4096) return;
        size_t midiAt = 24, audioAt = midiAt + (size_t) nMidi * 8;
        if (n < audioAt + (size_t) inCh * frames * 4) return;
        // Optional song position after the audio: "FMTP" flags f64 pos f64 bpm
        const size_t audioEnd = audioAt + (size_t) inCh * frames * 4;
        bool hasTp = n >= audioEnd + 24 && memcmp (d + audioEnd, "FMTP", 4) == 0;
        uint32_t tpFlags = 0; double tpPos = 0, tpBpm = 120;
        if (hasTp) { memcpy (&tpFlags, d + audioEnd + 4, 4); memcpy (&tpPos, d + audioEnd + 8, 8); memcpy (&tpBpm, d + audioEnd + 16, 8); }
        auto it = slots.find (slotId);
        int outCh = 2;
        juce::MemoryBlock out (24 + (size_t) outCh * frames * 4, true);
        auto* o = (uint8_t*) out.getData();
        memcpy (o, "FMSR", 4);
        auto put = [&] (size_t at, uint32_t v) { memcpy (o + at, &v, 4); };
        put (4, (uint32_t) slotId); put (8, seq); put (12, (uint32_t) frames); put (16, (uint32_t) outCh); put (20, 0);
        if (it != slots.end())
        {
            auto& s = *it->second;
            const juce::ScopedLock sl (s.lock);
            int ch = juce::jmax (s.plugin->getTotalNumInputChannels(), s.plugin->getTotalNumOutputChannels(), 2);
            s.buffer.setSize (ch, frames, false, false, true);
            s.buffer.clear();
            for (int c = 0; c < juce::jmin (inCh, s.plugin->getTotalNumInputChannels()); ++c)
                memcpy (s.buffer.getWritePointer (c), d + audioAt + (size_t) c * frames * 4, (size_t) frames * 4);
            if (inCh == 1 && s.plugin->getTotalNumInputChannels() > 1) s.buffer.copyFrom (1, 0, s.buffer, 0, 0, frames);
            // A one-input plugin hears both sides, not only the left.
            if (inCh >= 2 && s.plugin->getTotalNumInputChannels() == 1)
            {
                auto* l = s.buffer.getWritePointer (0); auto* r = (const float*) (d + audioAt + (size_t) frames * 4);
                for (int i = 0; i < frames; ++i) { float rv; memcpy (&rv, r + i, 4); l[i] = 0.5f * (l[i] + rv); }
            }
            s.midi.clear();
            for (int i = 0; i < nMidi; ++i)
            {
                auto* e = d + midiAt + (size_t) i * 8;
                uint32_t off; memcpy (&off, e, 4);
                uint8_t bytes[3] = { e[4], e[5], e[6] };
                int len = (bytes[0] & 0xf0) == 0xc0 || (bytes[0] & 0xf0) == 0xd0 ? 2 : 3;
                s.midi.addEvent (bytes, len, (int) juce::jmin<uint32_t> (off, (uint32_t) frames - 1));
            }
            if (s.plugin->getPlayHead() == nullptr) {}
            if (hasTp) { s.playHead.fromStudio = true; s.playHead.playing = (tpFlags & 1) != 0; s.playHead.pos = (juce::int64) tpPos; if (tpBpm > 20 && tpBpm < 999) s.playHead.bpm = tpBpm; }
            const double t0 = juce::Time::getMillisecondCounterHiRes();
            s.plugin->processBlock (s.buffer, s.midi);
            if (! s.playHead.fromStudio) s.playHead.pos += frames;
            // Tell the log when a plugin needs more time than the sound it makes.
            const double took = juce::Time::getMillisecondCounterHiRes() - t0, budget = 1000.0 * frames / juce::jmax (1.0, sampleRate);
            if (took > budget * 0.8) { ++s.slowCount; s.slowMs = juce::jmax (s.slowMs, took); }
            auto nowMs = juce::Time::getMillisecondCounter();
            if (s.slowCount > 0 && nowMs - s.slowLogged > 5000)
            {
                Log::get().add (s.plugin->getName() + " is heavy: " + juce::String (s.slowMs, 1) + " ms for " + juce::String (budget, 1) + " ms of sound (" + juce::String (s.slowCount) + " times)");
                s.slowLogged = nowMs; s.slowCount = 0; s.slowMs = 0;
            }
            for (int c = 0; c < outCh; ++c)
            {
                int src = juce::jmin (c, s.plugin->getTotalNumOutputChannels() - 1);
                if (src >= 0) memcpy (o + 24 + (size_t) c * frames * 4, s.buffer.getReadPointer (src), (size_t) frames * 4);
            }
            put (20, (uint32_t) s.plugin->getLatencySamples());
        }
        sendFrame (2, out.getData(), out.getSize());
    }

    void closeAll()
    {
        for (auto& kv : slots)
        {
            auto* s = kv.second.release();
            juce::MessageManager::callAsync ([s] { delete s; });
        }
        slots.clear();
    }
};

//==============================================================================
class Server : public juce::Thread
{
public:
    Server() : Thread ("fm-server") {}
    ~Server() override { listener.close(); stopThread (3000); }
    bool start()
    {
        if (! listener.createListener (kPort, "127.0.0.1")) return false;
        startThread(); return true;
    }
    void run() override
    {
        while (! threadShouldExit())
        {
            std::unique_ptr<juce::StreamingSocket> c (listener.waitForNextConnection());
            if (c == nullptr) { if (threadShouldExit()) return; continue; }
            auto* conn = new Connection (std::move (c));
            { const juce::ScopedLock sl (lock); for (int i = conns.size(); --i >= 0;) if (! conns[i]->isThreadRunning()) conns.remove (i); conns.add (conn); }
            conn->startThread (juce::Thread::Priority::highest);
        }
    }
    juce::StreamingSocket listener;
    juce::OwnedArray<Connection> conns;
    juce::CriticalSection lock;
};

//==============================================================================
//==============================================================================
// Windows hooks: an fmhelper:// link so FM Studio can open the helper, and an
// optional entry that starts it with Windows. Both point at wherever this exe is
// now, so moving the file keeps them working after one run.
namespace WinHooks
{
    static juce::String exePath() { return juce::File::getSpecialLocation (juce::File::currentExecutableFile).getFullPathName(); }
    static const char* runKey = "HKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\\FMStudioHelper";
    static bool startsWithWindows()
    {
       #if JUCE_WINDOWS
        return juce::WindowsRegistry::valueExists (runKey);
       #else
        return false;
       #endif
    }
    static void setStartWithWindows (bool on)
    {
       #if JUCE_WINDOWS
        if (on) juce::WindowsRegistry::setValue (runKey, "\"" + exePath() + "\" --minimised");
        else juce::WindowsRegistry::deleteValue (runKey);
       #else
        juce::ignoreUnused (on);
       #endif
    }
    static void registerLink()
    {
       #if JUCE_WINDOWS
        const juce::String base ("HKEY_CURRENT_USER\\Software\\Classes\\fmhelper\\");
        juce::WindowsRegistry::setValue (base, "URL:FM Studio Helper");
        juce::WindowsRegistry::setValue (base + "URL Protocol", "");
        juce::WindowsRegistry::setValue (base + "DefaultIcon\\", "\"" + exePath() + "\",0");
        juce::WindowsRegistry::setValue (base + "shell\\open\\command\\", "\"" + exePath() + "\" --minimised \"%1\"");
        if (startsWithWindows()) setStartWithWindows (true);
       #endif
    }
}

class StatusComponent : public juce::Component, private juce::Timer
{
public:
    StatusComponent (bool ok) : listening (ok)
    {
        boot.setButtonText ("Start with Windows (opens minimised)");
        boot.setColour (juce::ToggleButton::textColourId, juce::Colours::white.withAlpha (0.85f));
        boot.setColour (juce::ToggleButton::tickColourId, juce::Colour (0xff8aa82c));
        boot.setToggleState (WinHooks::startsWithWindows(), juce::dontSendNotification);
        boot.onClick = [this] { WinHooks::setStartWithWindows (boot.getToggleState()); Log::get().add (boot.getToggleState() ? "Starts with Windows" : "Does not start with Windows"); };
        addAndMakeVisible (boot);
        update.setButtonText ("Update");
        update.setColour (juce::TextButton::buttonColourId, juce::Colour (0xff3b82f6));
        update.setColour (juce::TextButton::textColourOffId, juce::Colours::white);
        update.onClick = [] { Updater::get().begin(); };
        addAndMakeVisible (update);
        setSize (520, 380); startTimerHz (2);
    }
    void resized() override { boot.setBounds (16, getHeight() - 40, getWidth() - 140, 28); update.setBounds (getWidth() - 116, getHeight() - 40, 100, 28); }
    void paint (juce::Graphics& g) override
    {
        g.fillAll (juce::Colour (0xff0e0e12));
        g.setColour (juce::Colour (0xff8aa82c));
        g.setFont (juce::FontOptions (20.0f, juce::Font::bold));
        g.drawText ("FM Studio Helper " + juce::String (kVersion), 20, 16, getWidth() - 40, 28, juce::Justification::left);
        g.setColour (juce::Colours::white.withAlpha (0.8f));
        g.setFont (juce::FontOptions (13.0f));
        g.drawText (listening ? "Running. FM Studio can use your VST3 plugins while this window is open."
                              : "Another copy is already running, or port 47800 is busy. You can close this one.",
                    20, 48, getWidth() - 40, 20, juce::Justification::left);
        g.setColour (juce::Colours::white.withAlpha (0.45f));
        g.setFont (juce::FontOptions (11.0f));
        auto lines = Log::get().snapshot();
        int y = 84;
        for (int i = juce::jmax (0, lines.size() - 15); i < lines.size(); ++i) { g.drawText (lines[i], 20, y, getWidth() - 40, 15, juce::Justification::left); y += 15; }
    }
private:
    void timerCallback() override
    {
        if (Log::get().version != seen) { seen = Log::get().version; repaint(); }
        bool busy = Updater::get().stage == 1 || Updater::get().stage == 4;
        if (update.isEnabled() == busy) { update.setEnabled (! busy); update.setButtonText (busy ? "Updating..." : "Update"); }
    }
    bool listening; int seen = -1;
    juce::ToggleButton boot;
    juce::TextButton update;
};

class MainWindow : public juce::DocumentWindow
{
public:
    MainWindow (bool ok, bool minimised) : DocumentWindow ("FM Studio Helper", juce::Colour (0xff0e0e12), DocumentWindow::minimiseButton | DocumentWindow::closeButton)
    {
        setUsingNativeTitleBar (true);
        setContentOwned (new StatusComponent (ok), true);
        centreWithSize (getWidth(), getHeight());
        setVisible (true);
        if (minimised) setMinimised (true);
    }
    void closeButtonPressed() override { juce::JUCEApplication::getInstance()->systemRequestedQuit(); }
};

class HelperApp : public juce::JUCEApplication
{
public:
    const juce::String getApplicationName() override { return "FM Studio Helper"; }
    const juce::String getApplicationVersion() override { return kVersion; }
    bool moreThanOneInstanceAllowed() override { return true; }
    void initialise (const juce::String& cmd) override
    {
        // Scan mode: read one plugin file, write what is inside it, and exit.
        if (cmd.contains ("--scan"))
        {
            auto args = juce::StringArray::fromTokens (cmd, true);
            juce::String path, out;
            for (int i = 0; i < args.size(); ++i) { if (args[i] == "--scan") path = args[i + 1].unquoted(); if (args[i] == "--out") out = args[i + 1].unquoted(); }
            juce::OwnedArray<juce::PluginDescription> types;
            for (auto* f : formats().getFormats()) f->findAllTypesForFile (types, path);
            juce::Array<juce::var> arr;
            for (auto* t : types) { juce::DynamicObject::Ptr o = new juce::DynamicObject(); o->setProperty ("name", t->name); o->setProperty ("vendor", t->manufacturerName); o->setProperty ("instrument", t->isInstrument); o->setProperty ("cat", t->category); arr.add (juce::var (o.get())); }
            if (out.isNotEmpty()) juce::File (out).replaceWithText (juce::JSON::toString (juce::var (arr), true));
            scanMode = true; quit(); return;
        }
        // One helper at a time.
        single = std::make_unique<juce::InterProcessLock> ("FMStudioHelperMain");
        if (! single->enter (0)) { scanMode = true; quit(); return; }
        WinHooks::registerLink();
        Updater::cleanOld();
        server = std::make_unique<Server>();
        bool ok = server->start();
        Log::get().add (ok ? "Listening on 127.0.0.1:" + juce::String (kPort) : "Port " + juce::String (kPort) + " is busy");
        window = std::make_unique<MainWindow> (ok, cmd.contains ("--minimised"));
        scanner = std::make_unique<Scanner>(); scanner->startThread (juce::Thread::Priority::low);
    }
    void shutdown() override { if (scanMode) return; Updater::get().stopThread (3000); scanner = nullptr; server = nullptr; window = nullptr; }
    void systemRequestedQuit() override { quit(); }
    // FM Studio opened the fmhelper:// link while the helper is already running
    void anotherInstanceStarted (const juce::String&) override {}
private:
    std::unique_ptr<Server> server;
    std::unique_ptr<MainWindow> window;
    std::unique_ptr<Scanner> scanner;
    std::unique_ptr<juce::InterProcessLock> single;
    bool scanMode = false;
};

START_JUCE_APPLICATION (HelperApp)
