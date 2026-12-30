import AppKit
import SwiftUI
import WebKit
import UniformTypeIdentifiers

private struct LoadingView: View {
    var failed: Bool
    var retry: () -> Void

    var body: some View {
        ZStack {
            LinearGradient(colors:[Color(red:0.87,green:0.91,blue:1),Color(red:0.99,green:0.93,blue:1)],
                           startPoint:.topLeading,endPoint:.bottomTrailing)
            VStack(spacing:14) {
                Image(nsImage:NSApp.applicationIconImage).resizable().frame(width:80,height:80)
                Text("Hajimi").font(.system(size:27,weight:.bold,design:.rounded))
                if failed {
                    Text("角色界面未能载入")
                    Button("重新载入",action:retry)
                } else {
                    ProgressView().controlSize(.small)
                    Text("正在载入角色…").font(.callout)
                }
            }.foregroundStyle(Color(red:0.23,green:0.20,blue:0.38))
        }
    }
}

// The main window owns the full offline viewer. Closing it releases the WebGL
// scene and its media session before returning to the small desktop renderer.
@MainActor
final class ViewerWindow: NSObject, NSWindowDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
    let window: NSWindow
    let web: WKWebView
    private let file = Bundle.main.url(forResource:"Hajimi",withExtension:"html")!
    private let onClose: () -> Void
    private let checking: URL?
    private var cover: NSView?
    private var downloads: [WKDownload:URL] = [:]
    private(set) var loaded = false
    private(set) var failed = false
    private(set) var savedPhoto: URL?

    init(checking: URL?, onClose: @escaping () -> Void) {
        self.checking = checking
        self.onClose = onClose
        let screen = (NSScreen.main ?? NSScreen.screens[0]).visibleFrame
        let size = NSSize(width:min(1240,screen.width*0.9),height:min(800,screen.height*0.87))
        window = NSWindow(contentRect:NSRect(origin:.zero,size:size),
                          styleMask:[.titled,.closable,.miniaturizable,.resizable],
                          backing:.buffered,defer:false)
        let config = WKWebViewConfiguration()
        config.preferences.isElementFullscreenEnabled = true
        // Reactions can start several frames after the user's tap. Navigation
        // remains restricted to the bundled local viewer.
        config.mediaTypesRequiringUserActionForPlayback = []
        if checking != nil { Self.configureChecks(config) }
        web = WKWebView(frame:NSRect(origin:.zero,size:size),configuration:config)
        super.init()
        window.title = "Hajimi"
        window.collectionBehavior = [.moveToActiveSpace,.fullScreenPrimary]
        window.isReleasedWhenClosed = false
        window.contentMinSize = NSSize(width:820,height:570)
        window.contentView = web
        window.delegate = self
        window.center()
        if checking == nil { window.setFrameAutosaveName("HajimiMain") }
        let pet = NSButton(title:"桌宠模式",target:window,action:#selector(NSWindow.performClose(_:)))
        pet.image = NSImage(systemSymbolName:"pawprint.fill",accessibilityDescription:nil)
        pet.imagePosition = .imageLeading
        pet.bezelStyle = .accessoryBarAction
        pet.toolTip = "收起主窗口，回到桌面陪伴 (⌘2)"
        pet.sizeToFit()
        let accessory = NSTitlebarAccessoryViewController()
        accessory.layoutAttribute = .right
        accessory.view = NSView(frame:NSRect(x:0,y:0,width:pet.frame.width+20,height:pet.frame.height+6))
        pet.setFrameOrigin(NSPoint(x:4,y:3))
        accessory.view.addSubview(pet)
        window.addTitlebarAccessoryViewController(accessory)
        web.navigationDelegate = self
        web.uiDelegate = self
        load()
    }

    func show() {
        if window.isMiniaturized { window.deminiaturize(nil) }
        window.makeKeyAndOrderFront(nil)
        window.makeFirstResponder(web)
    }

    private func overlay(failed: Bool) {
        self.failed = failed
        loaded = false
        cover?.removeFromSuperview()
        let view = NSHostingView(rootView:LoadingView(failed:failed) { [weak self] in self?.load() })
        view.frame = web.bounds
        view.autoresizingMask = [.width,.height]
        web.addSubview(view)
        cover = view
    }

    private func load() {
        overlay(failed:false)
        web.loadFileURL(file,allowingReadAccessTo:file)
    }

    func windowWillClose(_ notification: Notification) {
        web.navigationDelegate = nil
        web.uiDelegate = nil
        web.stopLoading()
        web.pauseAllMediaPlayback(completionHandler:nil)
        web.setCameraCaptureState(.none,completionHandler:nil)
        window.contentView = nil
        onClose()
    }
    func webView(_ webView: WKWebView,didFinish navigation: WKNavigation!) {
        cover?.removeFromSuperview()
        cover = nil
        loaded = true
    }
    func webView(_ webView: WKWebView,didFail navigation: WKNavigation!,withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { overlay(failed:true) }
    }
    func webView(_ webView: WKWebView,didFailProvisionalNavigation navigation: WKNavigation!,withError error: Error) {
        self.webView(webView,didFail:navigation,withError:error)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { overlay(failed:true) }

    func webView(_ webView: WKWebView,decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let url = action.request.url
        if action.navigationType == .linkActivated, action.sourceFrame.isMainFrame,
           let url, url.absoluteString == "https://github.com/Younai2021/HajimiProject/releases/latest" {
            decisionHandler(.cancel)
            if checking == nil { NSWorkspace.shared.open(url) }
            return
        }
        if action.shouldPerformDownload && url?.scheme == "blob" {
            decisionHandler(.download)
        } else {
            decisionHandler(url == file ? .allow : .cancel)
        }
    }

    func webView(_ webView: WKWebView,requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                 initiatedByFrame frame: WKFrameInfo,type: WKMediaCaptureType,
                 decisionHandler: @escaping (WKPermissionDecision) -> Void) {
        let camera = checking == nil && frame.isMainFrame && webView.url == file && type == .camera
        decisionHandler(camera ? .prompt : .deny)
    }

    func webView(_ webView: WKWebView,runOpenPanelWith parameters: WKOpenPanelParameters,
                 initiatedByFrame frame: WKFrameInfo,completionHandler: @escaping ([URL]?) -> Void) {
        let picker = NSOpenPanel()
        picker.title = "导入 VRMA 动作"
        if let type = UTType(filenameExtension:"vrma") { picker.allowedContentTypes = [type] }
        picker.beginSheetModal(for:window) { response in
            completionHandler(response == .OK ? picker.urls : nil)
        }
    }

    // The viewer exports a PNG blob. WebKit needs a unique, nonexistent path
    // for it, even when the user later confirms replacing a saved screenshot.
    func webView(_ webView: WKWebView,navigationAction: WKNavigationAction,didBecome download: WKDownload) {
        download.delegate = self
    }
    func download(_ download: WKDownload,decideDestinationUsing response: URLResponse,
                  suggestedFilename: String,completionHandler: @escaping (URL?) -> Void) {
        guard response.mimeType == "image/png" else { completionHandler(nil);return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString+".png")
        downloads[download] = url
        completionHandler(url)
    }
    func downloadDidFinish(_ download: WKDownload) {
        guard let url = downloads.removeValue(forKey:download) else {return}
        defer {try? FileManager.default.removeItem(at:url)}
        do {
            let data = try Data(contentsOf:url)
            if let folder = checking {
                let photo = folder.appendingPathComponent("viewer-photo.png")
                try data.write(to:photo,options:.atomic)
                savedPhoto = photo
                return
            }
            let picker = NSSavePanel()
            picker.allowedContentTypes = [.png]
            picker.nameFieldStringValue = "Hajimi-\(Int(Date().timeIntervalSince1970)).png"
            picker.beginSheetModal(for:window) { response in
                guard response == .OK,let destination = picker.url else {return}
                do {try data.write(to:destination,options:.atomic)}
                catch {NSApp.presentError(error)}
            }
        } catch {NSApp.presentError(error)}
    }
    func download(_ download: WKDownload,didFailWithError error: Error,resumeData: Data?) {
        if let url = downloads.removeValue(forKey:download) {try? FileManager.default.removeItem(at:url)}
        if checking == nil {NSApp.presentError(error)}
    }
}
