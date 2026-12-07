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
        VStack(alignment: .leading, spacing: 12) {
            Text("Офлайн-библиотека").font(.title2.bold())
            Button { picking = true } label: { Label("Добавить аудио из «Файлов»", systemImage: "plus") }
                .buttonStyle(.bordered)
            if library.songs.isEmpty {
                Text("Скачай трек в Seele. Затем открой «Мои файлы» и нажми «Сохранить для офлайна на iPhone».")
                    .foregroundStyle(.secondary)
                Spacer()
            } else {
                List(library.songs) { song in
                    Button { library.play(song) } label: {
                        HStack {
                            Image(systemName: song.id == library.current?.id ? "waveform" : "music.note")
                            VStack(alignment: .leading) {
                                Text(song.title)
                                if !song.artist.isEmpty { Text(song.artist).font(.caption).foregroundStyle(.secondary) }
                            }
                            Spacer(minLength: 0)
                        }
                    }
                    .swipeActions {
                        Button("Удалить", role: .destructive) { library.remove(song) }
                    }
                }
                .listStyle(.plain)
            }
            if let song = library.current {
                Text(song.title).font(.headline).lineLimit(1)
                Timeline(library: library)
                HStack(spacing: 32) {
                    Button { library.step(-1) } label: { Image(systemName: "backward.end.fill") }
                        .accessibilityLabel("Предыдущий трек")
                    Button { library.toggle() } label: { Image(systemName: library.playing ? "pause.fill" : "play.fill") }
                        .accessibilityLabel(library.playing ? "Пауза" : "Воспроизвести")
                    Button { library.step(1) } label: { Image(systemName: "forward.end.fill") }
                        .accessibilityLabel("Следующий трек")
                }
                .frame(maxWidth: .infinity)
                .padding(.bottom)
            }
        }
        .padding(.horizontal)
        .padding(.top, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(Color(uiColor: .systemBackground))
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
        config.applicationNameForUserAgent = "SeeleIOS/1.1"
        config.mediaTypesRequiringUserActionForPlayback = []
        config.userContentController.addScriptMessageHandler(context.coordinator, contentWorld: .defaultClient, name: "seeleOffline")
        config.userContentController.addUserScript(WKUserScript(
            source: Bridge.script, injectionTime: .atDocumentEnd, forMainFrameOnly: true, in: .defaultClient))
        let web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = context.coordinator
        web.load(URLRequest(url: URL(string: "https://seele-music.cc")!))
        return web
    }

    func updateUIView(_ web: WKWebView, context: Context) {
        context.coordinator.showOffline = showOffline
    }
}
