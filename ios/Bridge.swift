import AVFoundation
import SwiftUI
import UIKit
import WebKit

@MainActor final class Bridge: NSObject, WKScriptMessageHandlerWithReply, WKNavigationDelegate {
    let library: Library
    var showOffline: () -> Void
    weak var webView: WKWebView?
    private struct Transfer {
        let url: URL
        let id: String
        let title: String
        let artist: String
        let size: Int
        let handle: FileHandle
        var written = 0
    }
    private var transfer: Transfer?
    private enum TransferError: LocalizedError {
        case invalid
        var errorDescription: String? { "Не удалось перенести аудиофайл." }
    }

    init(library: Library, showOffline: @escaping () -> Void) {
        self.library = library
        self.showOffline = showOffline
        super.init()
        NotificationCenter.default.addObserver(self, selector: #selector(audioRouteChanged(_:)),
            name: AVAudioSession.routeChangeNotification, object: nil)
    }

    @objc private nonisolated func audioRouteChanged(_ notification: Notification) {
        guard let reason = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
              reason == AVAudioSession.RouteChangeReason.oldDeviceUnavailable.rawValue,
              let previous = notification.userInfo?[AVAudioSessionRouteChangePreviousRouteKey]
                as? AVAudioSessionRouteDescription else { return }
        let headphoneTypes: Set<AVAudioSession.Port> = [.headphones, .bluetoothA2DP, .bluetoothHFP, .bluetoothLE]
        let currentOutputs = AVAudioSession.sharedInstance().currentRoute.outputs
        guard previous.outputs.contains(where: { old in
            headphoneTypes.contains(old.portType) && !currentOutputs.contains(where: { $0.uid == old.uid })
        }) else { return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            if library.playing { library.pause() }
            webView?.pauseAllMediaPlayback(completionHandler: nil)
        }
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage,
                               replyHandler: @escaping (Any?, String?) -> Void) {
        let origin = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame, origin.protocol == "https",
              origin.host == "seele-music.cc", origin.port == 0 || origin.port == 443,
              let data = message.body as? [String: Any], let action = data["action"] as? String else {
            replyHandler(nil, "Запрос отклонён.")
            return
        }
        do {
            switch action {
            case "start":
                cancel()
                guard let id = data["id"] as? String, !id.isEmpty, id.count <= 1024,
                      let size = data["size"] as? Int, (1...250_000_000).contains(size) else { throw TransferError.invalid }
                if library.contains(id) { replyHandler(false, nil); return }
                let ext = data["ext"] as? String ?? ""
                guard ["", "mp3", "m4a", "aac", "wav", "flac", "caf", "aiff", "mp4", "ogg", "opus", "webm"].contains(ext) else {
                    throw TransferError.invalid
                }
                let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + (ext.isEmpty ? "" : "." + ext))
                try Data().write(to: url)
                do {
                    transfer = try Transfer(url: url, id: id,
                        title: String((data["title"] as? String ?? "Без названия").prefix(200)),
                        artist: String((data["artist"] as? String ?? "").prefix(200)), size: size,
                        handle: FileHandle(forWritingTo: url))
                } catch {
                    try? FileManager.default.removeItem(at: url)
                    throw error
                }
                replyHandler(true, nil)
            case "chunk":
                guard var current = transfer, let encoded = data["bytes"] as? String, encoded.count <= 180_000,
                      let bytes = Data(base64Encoded: encoded), current.written + bytes.count <= current.size else {
                    throw TransferError.invalid
                }
                try current.handle.write(contentsOf: bytes)
                current.written += bytes.count
                transfer = current
                replyHandler(true, nil)
            case "finish":
                guard let current = transfer, current.written == current.size else { throw TransferError.invalid }
                defer { cancel() }
                try current.handle.synchronize()
                try library.add(current.url, id: current.id, title: current.title, artist: current.artist)
                replyHandler(true, nil)
            case "offline":
                showOffline()
                replyHandler(true, nil)
            case "cancel":
                cancel()
                replyHandler(true, nil)
            default:
                throw TransferError.invalid
            }
        } catch {
            cancel()
            replyHandler(nil, error.localizedDescription)
        }
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { cancel() }

    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let origin = action.sourceFrame.securityOrigin
        guard action.sourceFrame.isMainFrame, origin.protocol == "https",
              origin.host == "seele-music.cc", origin.port == 0 || origin.port == 443,
              let url = action.request.url,
              let parts = URLComponents(url: url, resolvingAgainstBaseURL: false),
              parts.scheme == "https", parts.host == "seele-music.cc", parts.port == nil,
              parts.path == "/login", parts.queryItems?.count == 1,
              let pair = parts.queryItems?.first, pair.name == "app_pair",
              let code = pair.value, code.utf8.count == 48,
              code.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else {
            decisionHandler(.allow)
            return
        }
        decisionHandler(.cancel)
        UIApplication.shared.open(url)
    }

    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
                 withError error: any Error) {
        let networkError = error as NSError
        if networkError.domain == NSURLErrorDomain && networkError.code == NSURLErrorNotConnectedToInternet {
            showOffline()
        }
    }

    private func cancel() {
        guard let current = transfer else { return }
        transfer = nil
        try? current.handle.close()
        try? FileManager.default.removeItem(at: current.url)
    }

    static let script = #"""
    (() => {
      if (location.origin !== 'https://seele-music.cc') return;
      const send = (action, params = {}) => webkit.messageHandlers.seeleOffline.postMessage({action, ...params});
      const open = () => new Promise((resolve, reject) => {
        const request = indexedDB.open('seele-files', 1);
        request.onupgradeneeded = () => request.result.createObjectStore('files', {keyPath:'id'});
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const query = (db, work) => new Promise((resolve, reject) => {
        const request = work(db.transaction('files').objectStore('files'));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      const encode = blob => new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result.split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      const extensions = {'audio/mpeg':'mp3','audio/mp3':'mp3','audio/mp4':'m4a','audio/aac':'aac','audio/x-m4a':'m4a',
        'audio/wav':'wav','audio/x-wav':'wav','audio/flac':'flac','audio/webm':'webm','audio/ogg':'ogg','video/mp4':'mp4'};
      const save = async record => {
        const blob = record.audio;
        if (!(blob instanceof Blob) || !blob.size) return false;
        const ext = extensions[blob.type.split(';')[0]] || (record.name || '').match(/.(mp3|m4a|aac|wav|flac|caf|aiff|mp4|ogg|opus|webm)$/i)?.[1]?.toLowerCase() || '';
        const {id, title, artist} = record;
        if (!await send('start', {id, title, artist, size:blob.size, ext})) return false;
        for (let offset = 0; offset < blob.size; offset += 96 * 1024) {
          await send('chunk', {bytes:await encode(blob.slice(offset, offset + 96 * 1024))});
        }
        await send('finish');
        return true;
      };
      const locale = document.documentElement.lang;
      const strings = ({
        en:['Save offline','Saving…','Saved','Skipped','Failed','Open offline library','Download a track in Seele first.'],
        de:['Offline speichern','Speichern…','Gespeichert','Übersprungen','Fehlgeschlagen','Offline-Bibliothek öffnen','Lade zuerst einen Titel in Seele herunter.']
      })[locale] || ['Сохранить для офлайна','Сохраняем…','Сохранено','Пропущено','Ошибки','Открыть офлайн-библиотеку','Сначала скачай трек в Seele.'];
      let busy = false;
      const render = () => {
        if (document.documentElement.dataset.view !== 'files') return;
        const container = document.querySelector('[data-action="play-files"]')?.parentElement;
        if (!container || container.querySelector('#seele-ios-save')) return;
        const button = Object.assign(document.createElement('button'), {id:'seele-ios-save',type:'button',className:'outline-button',textContent:strings[0]});
        const show = Object.assign(document.createElement('button'), {type:'button',className:'outline-button',textContent:strings[5]});
        const status = document.createElement('span');
        status.setAttribute('role','status');
        show.onclick = () => send('offline');
        button.onclick = async () => {
          if (busy) return;
          busy = button.disabled = true;
          status.textContent = strings[1];
          let db;
          try {
            db = await open();
            const keys = await query(db, store => store.getAllKeys());
            if (!keys.length) {status.textContent = strings[6]; return;}
            let saved = 0, skipped = 0, failed = 0;
            for (const key of keys) {
              try {
                const record = await query(db, store => store.get(key));
                if (record && await save(record)) saved++;
                else skipped++;
              } catch {
                failed++;
                await send('cancel').catch(() => {});
              }
              status.textContent = strings[2] + ' ' + saved + ' · ' + strings[3] + ' ' + skipped + ' · ' + strings[4] + ' ' + failed;
            }
          } catch { status.textContent = strings[4]; }
          finally { db?.close(); busy = button.disabled = false; }
        };
        container.append(button, show, status);
      };
      new MutationObserver(render).observe(document.documentElement, {subtree:true, childList:true, attributes:true, attributeFilter:['data-view']});
      render();
    })();
    """#
}
