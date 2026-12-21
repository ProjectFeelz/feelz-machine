// FM Studio Helper: lists the VST3, VST2 and CLAP plugins installed on this PC so
// FM Studio (in your browser) can show them and find a plugin you just downloaded.
// It only reads folder listings. It never runs, changes or uploads your plugins,
// and it only answers FM Studio pages on feelzmachine.com and this computer.
package main

import (
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"
)

const version = "1.0.0"
const addr = "127.0.0.1:47800"

type Plugin struct {
	Name     string `json:"name"`
	Format   string `json:"format"`
	Vendor   string `json:"vendor"`
	Path     string `json:"path"`
	Modified int64  `json:"modified"`
}

type config struct {
	Folders []string `json:"folders"`
}

var (
	mu       sync.Mutex
	cache    []Plugin
	cachedAt time.Time
)

func allowedOrigin(o string) bool {
	switch o {
	case "https://www.feelzmachine.com", "https://feelzmachine.com":
		return true
	}
	return strings.HasPrefix(o, "http://localhost:") || strings.HasPrefix(o, "http://127.0.0.1:")
}

func defaultFolders() []string {
	pf := os.Getenv("ProgramFiles")
	pf86 := os.Getenv("ProgramFiles(x86)")
	common := os.Getenv("CommonProgramFiles")
	local := os.Getenv("LOCALAPPDATA")
	if pf == "" {
		pf = `C:\Program Files`
	}
	if common == "" {
		common = filepath.Join(pf, "Common Files")
	}
	list := []string{
		filepath.Join(common, "VST3"),
		filepath.Join(common, "CLAP"),
		filepath.Join(pf, "VSTPlugins"),
		filepath.Join(pf, "Steinberg", "VSTPlugins"),
		filepath.Join(pf, "VST2"),
		filepath.Join(pf, "Vstplugins"),
		filepath.Join(pf, "Image-Line", "FL Studio 21", "Plugins", "VST"),
		filepath.Join(pf, "Image-Line", "FL Studio 2024", "Plugins", "VST"),
	}
	if pf86 != "" {
		list = append(list, filepath.Join(pf86, "VSTPlugins"), filepath.Join(pf86, "Steinberg", "VSTPlugins"), filepath.Join(pf86, "Common Files", "VST3"))
	}
	if local != "" {
		list = append(list, filepath.Join(local, "Programs", "Common", "VST3"), filepath.Join(local, "Programs", "Common", "CLAP"))
	}
	if runtime.GOOS == "darwin" {
		home, _ := os.UserHomeDir()
		list = []string{"/Library/Audio/Plug-Ins/VST3", "/Library/Audio/Plug-Ins/VST", "/Library/Audio/Plug-Ins/CLAP",
			filepath.Join(home, "Library/Audio/Plug-Ins/VST3"), filepath.Join(home, "Library/Audio/Plug-Ins/VST"), filepath.Join(home, "Library/Audio/Plug-Ins/CLAP")}
	}
	return list
}

func configPath() string {
	exe, err := os.Executable()
	if err != nil {
		return "fm-helper-folders.json"
	}
	return filepath.Join(filepath.Dir(exe), "fm-helper-folders.json")
}

func folders() []string {
	list := defaultFolders()
	if b, err := os.ReadFile(configPath()); err == nil {
		var c config
		if json.Unmarshal(b, &c) == nil {
			list = append(list, c.Folders...)
		}
	}
	seen := map[string]bool{}
	out := []string{}
	for _, f := range list {
		k := strings.ToLower(filepath.Clean(f))
		if !seen[k] {
			seen[k] = true
			out = append(out, f)
		}
	}
	return out
}

func formatOf(name string, isDir bool) string {
	n := strings.ToLower(name)
	switch {
	case strings.HasSuffix(n, ".vst3"):
		return "VST3"
	case strings.HasSuffix(n, ".clap"):
		return "CLAP"
	case strings.HasSuffix(n, ".dll") && !isDir:
		return "VST2"
	case strings.HasSuffix(n, ".vst") && runtime.GOOS == "darwin":
		return "VST2"
	}
	return ""
}

func scan() []Plugin {
	found := map[string]Plugin{}
	for _, root := range folders() {
		rootInfo, err := os.Stat(root)
		if err != nil || !rootInfo.IsDir() {
			continue
		}
		filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			rel, _ := filepath.Rel(root, p)
			if strings.Count(rel, string(os.PathSeparator)) > 6 {
				return filepath.SkipDir
			}
			f := formatOf(d.Name(), d.IsDir())
			if f == "" {
				return nil
			}
			info, _ := d.Info()
			name := strings.TrimSuffix(d.Name(), filepath.Ext(d.Name()))
			vendor := ""
			if parent := filepath.Base(filepath.Dir(p)); !strings.EqualFold(filepath.Clean(filepath.Dir(p)), filepath.Clean(root)) {
				vendor = parent
			}
			pl := Plugin{Name: name, Format: f, Vendor: vendor, Path: p}
			if info != nil {
				pl.Modified = info.ModTime().Unix()
			}
			key := strings.ToLower(name + "|" + f)
			if old, ok := found[key]; !ok || pl.Modified > old.Modified {
				found[key] = pl
			}
			if d.IsDir() { // a .vst3 or .clap bundle is a folder: do not look inside it
				return filepath.SkipDir
			}
			return nil
		})
	}
	out := make([]Plugin, 0, len(found))
	for _, p := range found {
		out = append(out, p)
	}
	sort.Slice(out, func(i, j int) bool { return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name) })
	return out
}

func plugins(fresh bool) []Plugin {
	mu.Lock()
	defer mu.Unlock()
	if fresh || cache == nil || time.Since(cachedAt) > 20*time.Second {
		cache = scan()
		cachedAt = time.Now()
	}
	return cache
}

func withCORS(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		o := r.Header.Get("Origin")
		if o != "" && !allowedOrigin(o) {
			http.Error(w, "not allowed", http.StatusForbidden)
			return
		}
		if o != "" {
			w.Header().Set("Access-Control-Allow-Origin", o)
			w.Header().Set("Vary", "Origin")
			w.Header().Set("Access-Control-Allow-Methods", "GET, OPTIONS")
			w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
			w.Header().Set("Access-Control-Allow-Private-Network", "true")
		}
		if r.Method == http.MethodOptions {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		if r.Method != http.MethodGet {
			http.Error(w, "read only", http.StatusMethodNotAllowed)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		h(w, r)
	}
}

func main() {
	fmt.Println("FM Studio Helper " + version)
	fmt.Println("Lists the plugins installed on this PC for FM Studio. It does not change anything.")
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		fmt.Println("The helper is already running (or port 47800 is busy). You can close this window.")
		time.Sleep(6 * time.Second)
		return
	}
	http.HandleFunc("/status", withCORS(func(w http.ResponseWriter, r *http.Request) {
		json.NewEncoder(w).Encode(map[string]any{"app": "fm-studio-helper", "version": version, "os": runtime.GOOS, "folders": folders()})
	}))
	http.HandleFunc("/plugins", withCORS(func(w http.ResponseWriter, r *http.Request) {
		list := plugins(r.URL.Query().Get("fresh") == "1")
		json.NewEncoder(w).Encode(map[string]any{"count": len(list), "plugins": list})
	}))
	n := len(plugins(true))
	fmt.Printf("Found %d plugins. FM Studio can see them now.\n", n)
	fmt.Println("Leave this window open while you use FM Studio. Close it to stop the helper.")
	fmt.Println("Extra plugin folders: list them in " + configPath() + ` as {"folders":["D:\\MyPlugins"]}`)
	srv := &http.Server{ReadHeaderTimeout: 5 * time.Second}
	srv.Serve(ln)
}
