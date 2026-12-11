import SwiftUI
import UniformTypeIdentifiers
import WebKit

@main struct SeeleApp: App {
    @StateObject private var library = Library()

    var body: some Scene {
        WindowGroup { Home(library: library) }
    }
}

private struct Home: View {
    @ObservedObject var library: Library
    @State private var offline = false
    @State private var picking = false

    var body: some View {
        VStack(spacing: 0) {
            Picker("Seele", selection: $offline) {
                Text("Seele").tag(false)
                Text("Офлайн").tag(true)
            }
            .pickerStyle(.segmented)
            .frame(maxWidth: 420)
            .padding(.horizontal)
            .padding(.vertical, 8)

            ZStack {
                SeeleWeb(library: library, showOffline: { offline = true })
                    .opacity(offline ? 0 : 1)
                    .accessibilityHidden(offline)
                    .allowsHitTesting(!offline)
                if offline { offlineLibrary }
            }
        }
        .preferredColorScheme(.dark)
        .fileImporter(isPresented: $picking, allowedContentTypes: [.audio], allowsMultipleSelection: true) { result in
            do {
                for url in try result.get() {
                    let scoped = url.startAccessingSecurityScopedResource()
                    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
                    do { try library.add(url) }
                    catch { library.message = error.localizedDescription }
                }
            } catch { library.message = error.localizedDescription }
        }
        .alert("Seele", isPresented: Binding(get: { library.message != nil }, set: {
            if !$0 { library.message = nil }
        })) {
            Button("OK", role: .cancel) { library.message = nil }
        } message: { Text(library.message ?? "") }
    }

    private var offlineLibrary: some View {
        GeometryReader { geometry in
            let wide = geometry.size.width >= 780
            let layout = wide ? AnyLayout(HStackLayout(alignment: .top, spacing: 24)) :
                AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            layout {
                libraryList
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
                if let song = library.current {
                    offlinePlayer(song, wide: wide)
                        .frame(maxWidth: wide ? min(360, geometry.size.width * 0.39) : .infinity)
                }
            }
            .padding(.horizontal, wide ? 28 : 16)
            .padding(.vertical, wide ? 20 : 8)
            .frame(maxWidth: 1180)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        }
        .background(Color(uiColor: .systemBackground))
    }

    private var libraryList: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Офлайн-библиотека").font(.title2.bold())
            Button { picking = true } label: { Label("Добавить аудио из «Файлов»", systemImage: "plus") }
                .buttonStyle(.bordered)
                .controlSize(.large)
            if library.songs.isEmpty {
                Text("Скачай трек в Seele. Затем открой «Мои файлы» и нажми «Сохранить для офлайна».")
                    .foregroundStyle(.secondary)
            } else {
                List(library.songs) { song in
                    Button { library.play(song) } label: {
                        HStack(spacing: 12) {
                            Image(systemName: song.id == library.current?.id ? "waveform" : "music.note")
                                .frame(width: 32)
                                .foregroundStyle(song.id == library.current?.id ? Color.accentColor : Color.secondary)
                                .accessibilityHidden(true)
                            VStack(alignment: .leading, spacing: 3) {
                                Text(song.title).lineLimit(2)
                                if !song.artist.isEmpty { Text(song.artist).font(.caption).foregroundStyle(.secondary).lineLimit(1) }
                            }
                            Spacer(minLength: 0)
                        }
                        .frame(minHeight: 44)
                        .contentShape(Rectangle())
                    }
                    .swipeActions {
                        Button("Удалить", role: .destructive) { library.remove(song) }
                    }
                }
                .listStyle(.plain)
            }
        }
    }

    private func offlinePlayer(_ song: Song, wide: Bool) -> some View {
        VStack(alignment: .leading, spacing: wide ? 16 : 8) {
            if wide {
                Image(systemName: "waveform")
                    .font(.system(size: 48, weight: .light))
                    .foregroundStyle(Color.accentColor)
                    .frame(maxWidth: .infinity, minHeight: 120)
                    .accessibilityHidden(true)
            }
            VStack(alignment: .leading, spacing: 3) {
                Text(song.title).font(wide ? .title2.bold() : .headline).lineLimit(2)
                if !song.artist.isEmpty { Text(song.artist).font(.subheadline).foregroundStyle(.secondary).lineLimit(1) }
            }
            Timeline(library: library)
            HStack(spacing: 18) {
                playbackButton("Предыдущий трек", symbol: "backward.end.fill") { library.step(-1) }
                playbackButton(library.playing ? "Пауза" : "Воспроизвести",
                               symbol: library.playing ? "pause.fill" : "play.fill") { library.toggle() }
                    .background(Color.accentColor.opacity(0.18), in: Circle())
                playbackButton("Следующий трек", symbol: "forward.end.fill") { library.step(1) }
            }
            .frame(maxWidth: .infinity)
        }
        .padding(wide ? 22 : 12)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 20))
    }

    private func playbackButton(_ label: String, symbol: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .font(.title3)
                .frame(width: 48, height: 48)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

private struct Timeline: View {
    @ObservedObject var library: Library
    @State private var editing = false
    @State private var target = 0.0
    var body: some View {
        Slider(value: Binding(get: { editing ? target : library.position }, set: { target = $0 }),
               in: 0...max(library.duration, 0.01), onEditingChanged: { active in
            if active { target = library.position }
            else { library.seek(target) }
            editing = active
        })
        .accessibilityLabel("Перемотка")
    }
}

private struct SeeleWeb: UIViewRepresentable {
    let library: Library
    let showOffline: () -> Void

    func makeCoordinator() -> Bridge { Bridge(library: library, showOffline: showOffline) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.4"
        config.applicationNameForUserAgent = "SeeleIOS/\(version)"
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .defaultClient, name: "seeleOffline")
        if UIDevice.current.userInterfaceIdiom == .pad,
           let url = Bundle.main.url(forResource: "ipad", withExtension: "css"),
           let css = try? String(contentsOf: url, encoding: .utf8),
           let json = try? JSONEncoder().encode(css) {
            let source = """
            (() => {
                if (location.origin !== 'https://seele-music.cc') return;
                document.documentElement.dataset.seeleIpad = 'on';
                const style = document.createElement('style');
                style.textContent = \(String(decoding: json, as: UTF8.self));
                document.head.append(style);
            })();
            """
            config.userContentController.addUserScript(WKUserScript(
                source: source, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        }
        config.userContentController.addUserScript(WKUserScript(
            source: Bridge.script, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        let web = WKWebView(frame: .zero, configuration: config)
        context.coordinator.webView = web
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: URL(string: "https://seele-music.cc")!, cachePolicy: .reloadRevalidatingCacheData))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.showOffline = showOffline
    }
}
