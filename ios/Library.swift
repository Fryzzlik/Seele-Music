import AVFoundation
import MediaPlayer
import SwiftUI

struct Song: Codable, Identifiable {
    let id: String
    let file: String
    let title: String
    let artist: String
}

@MainActor final class Library: NSObject, ObservableObject, AVAudioPlayerDelegate {
    @Published private(set) var songs: [Song] = []
    @Published private(set) var current: Song?
    @Published private(set) var playing = false
    @Published private(set) var position = 0.0
    @Published private(set) var duration = 0.0
    @Published var message: String?
    let folder = URL.applicationSupportDirectory.appendingPathComponent("SeeleLibrary", isDirectory: true)
    private var player: AVAudioPlayer?
    private var timer: Timer?
    private var indexURL: URL { folder.appendingPathComponent("songs.json") }

    override init() {
        super.init()
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            if FileManager.default.fileExists(atPath: indexURL.path) {
                songs = try JSONDecoder().decode([Song].self, from: Data(contentsOf: indexURL))
            }
        } catch { message = error.localizedDescription }
        let commands = MPRemoteCommandCenter.shared()
        commands.playCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.resume() }
            return .success
        }
        commands.pauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.pause() }
            return .success
        }
        commands.togglePlayPauseCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.toggle() }
            return .success
        }
        commands.nextTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.step(1) }
            return .success
        }
        commands.previousTrackCommand.addTarget { [weak self] _ in
            Task { @MainActor in self?.step(-1) }
            return .success
        }
        commands.changePlaybackPositionCommand.addTarget { [weak self] event in
            guard let event = event as? MPChangePlaybackPositionCommandEvent else { return .commandFailed }
            let time = event.positionTime
            Task { @MainActor in self?.seek(time) }
            return .success
        }
        updateCommands()
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            Task { @MainActor in self?.tick() }
        }
    }

    func contains(_ id: String) -> Bool { songs.contains { $0.id == id } }

    func add(_ url: URL, id: String = UUID().uuidString, title: String? = nil, artist: String = "") throws {
        guard !contains(id) else { return }
        // Validate that iOS can decode the file before adding it to the library.
        _ = try AVAudioPlayer(contentsOf: url)
        let ext = url.pathExtension.lowercased()
        let file = UUID().uuidString + (ext.isEmpty ? "" : "." + ext)
        let target = folder.appendingPathComponent(file)
        try FileManager.default.copyItem(at: url, to: target)
        let song = Song(id: id, file: file, title: title ?? url.deletingPathExtension().lastPathComponent, artist: artist)
        do { try save(songs + [song]) }
        catch {
            try? FileManager.default.removeItem(at: target)
            throw error
        }
    }

    func remove(_ song: Song) {
        do {
            try save(songs.filter { $0.id != song.id })
            if current?.id == song.id {
                pause()
                player = nil
                current = nil
                position = 0
                duration = 0
                publish()
            }
            try FileManager.default.removeItem(at: folder.appendingPathComponent(song.file))
        } catch { message = error.localizedDescription }
    }

    private func save(_ next: [Song]) throws {
        try JSONEncoder().encode(next).write(to: indexURL, options: .atomic)
        songs = next
        updateCommands()
    }

    func play(_ song: Song) {
        do {
            let next = try AVAudioPlayer(contentsOf: folder.appendingPathComponent(song.file))
            player?.stop()
            player = next
            next.delegate = self
            current = song
            position = 0
            duration = next.duration
            resume()
        } catch { message = error.localizedDescription }
    }

    func resume() {
        guard let player else {
            if let first = songs.first { play(first) }
            return
        }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playback)
            try session.setActive(true)
            playing = player.play()
            if !playing { message = "Не удалось запустить трек." }
            publish()
        } catch { message = error.localizedDescription }
    }

    func pause() {
        player?.pause()
        playing = false
        position = player?.currentTime ?? 0
        publish()
    }

    func toggle() { playing ? pause() : resume() }

    func step(_ direction: Int) {
        guard let index = songs.firstIndex(where: { $0.id == current?.id }) else { resume(); return }
        let target = index + direction
        if songs.indices.contains(target) { play(songs[target]) }
        else if direction < 0 { seek(0) }
    }

    func seek(_ time: Double) {
        guard let player, time.isFinite else { return }
        player.currentTime = min(max(0, time), duration)
        position = player.currentTime
        publish()
    }

    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) {
        let finished = ObjectIdentifier(player)
        Task { @MainActor in
            guard let active = self.player, ObjectIdentifier(active) == finished else { return }
            if flag, let index = self.songs.firstIndex(where: { $0.id == self.current?.id }),
               self.songs.indices.contains(index + 1) {
                self.step(1)
            } else {
                self.pause()
                self.seek(0)
            }
        }
    }

    private func tick() {
        guard let player else { return }
        if playing != player.isPlaying {
            playing = player.isPlaying
            position = player.currentTime
            publish()
        } else if playing {
            position = player.currentTime
        }
    }

    private func updateCommands() {
        let commands = MPRemoteCommandCenter.shared()
        commands.changePlaybackPositionCommand.isEnabled = current != nil
        commands.nextTrackCommand.isEnabled = current != nil && songs.count > 1
        commands.previousTrackCommand.isEnabled = current != nil
    }

    private func publish() {
        updateCommands()
        let center = MPNowPlayingInfoCenter.default()
        guard let current else { center.nowPlayingInfo = nil; return }
        center.nowPlayingInfo = [
            MPMediaItemPropertyTitle: current.title,
            MPMediaItemPropertyArtist: current.artist,
            MPMediaItemPropertyPlaybackDuration: duration,
            MPNowPlayingInfoPropertyElapsedPlaybackTime: position,
            MPNowPlayingInfoPropertyPlaybackRate: playing ? 1.0 : 0.0
        ]
    }
}
