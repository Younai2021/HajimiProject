import AppKit
import WebKit

extension ViewerWindow {
    static func configureChecks(_ config:WKWebViewConfiguration) {
        config.websiteDataStore = .nonPersistent()
        config.userContentController.addUserScript(WKUserScript(source:"""
            window.checkErrors = []; window.checkFrames = 0
            addEventListener('error', e => checkErrors.push(String(e.message).slice(0,200)))
            addEventListener('unhandledrejection', e => checkErrors.push(String(e.reason).slice(0,200)))
            requestAnimationFrame(function count(){checkFrames++;requestAnimationFrame(count)})
            """,injectionTime:.atDocumentStart,forMainFrameOnly:true))
    }
}

extension PetApp {
    private func check(_ value: Bool, _ line: Int = #line) throws {
        guard value else {
            fputs("Smoke.swift line \(line): \(state.action), panel \(panel.frame), level \(panel.level.rawValue)\n",stderr)
            throw NSError(domain:"Hajimi app check",code:line)
        }
    }
    private func simulate(_ kind: NSEvent.EventType, at point: CGPoint) {
        let event = NSEvent.mouseEvent(with:kind,location:panel.convertPoint(fromScreen:point),
            modifierFlags:[],timestamp:uptime,windowNumber:panel.windowNumber,context:nil,
            eventNumber:1,clickCount:1,pressure:1)!
        switch kind {
        case .leftMouseDown: surface.mouseDown(with:event)
        case .leftMouseDragged: surface.mouseDragged(with:event)
        case .leftMouseUp: surface.mouseUp(with:event)
        case .rightMouseDown: surface.rightMouseDown(with:event)
        default: break
        }
    }

    private func snapshot(_ view:NSView, to url:URL) throws {
        guard let rep=view.bitmapImageRepForCachingDisplay(in:view.bounds) else {
            throw NSError(domain:"Dashboard",code:3)
        }
        view.cacheDisplay(in:view.bounds,to:rep)
        try rep.representation(using:.png,properties:[:])?.write(to:url)
    }

    func checkViewer() {
        guard let folder = checking,let main = viewer else {return}
        Task { @MainActor in
            do {
                setbuf(stdout,nil)
                main.window.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary]
                main.window.level = .floating
                main.window.orderFrontRegardless()
                print("Viewer frame",main.window.frame,"screen",main.window.screen?.localizedName ?? "")
                try check(main.window.isVisible && !panel.isVisible && !visible)
                let start = uptime
                while !main.loaded && !main.failed && uptime-start < 40 {
                    try await Task.sleep(nanoseconds:100_000_000)
                }
                try check(main.loaded && main.web.url?.isFileURL == true)
                print("Viewer loaded",uptime-start,"s")
                let loadedAt = uptime
                while uptime-loadedAt < 15 {
                    if try await main.web.evaluateJavaScript("!document.hidden && checkFrames >= 8") as? Bool == true {break}
                    try await Task.sleep(nanoseconds:200_000_000)
                }
                try await Task.sleep(nanoseconds:1_100_000_000)
                let info = try await main.web.evaluateJavaScript("""
                    JSON.stringify({visibility:document.visibilityState,frames:checkFrames,errors:checkErrors,
                        cameraAPI:isSecureContext && !!navigator.mediaDevices?.getUserMedia && !!window.OffscreenCanvas})
                    """)
                print("Viewer",info ?? "")
                @MainActor func capture(_ name:String) async throws {
                    let image = try await main.web.takeSnapshot(configuration:nil)
                    guard let tiff=image.tiffRepresentation,let bitmap=NSBitmapImageRep(data:tiff) else {
                        throw NSError(domain:"Viewer snapshot",code:2)
                    }
                    try bitmap.representation(using:.png,properties:[:])?.write(to:folder.appendingPathComponent(name+".png"))
                    if name == "viewer" {
                        // The middle of the initial full-body view contains the dark outfit.
                        // A hidden WebView can load every control while the stage stays empty.
                        let color = bitmap.colorAt(x:bitmap.pixelsWide/2,y:bitmap.pixelsHigh/2)
                        try check((color?.usingColorSpace(.sRGB)?.greenComponent ?? 1) < 0.8)
                    }
                }
                try await capture("viewer")
                guard let accessory = main.window.titlebarAccessoryViewControllers.first?.view,
                      let petButton = accessory.subviews.first as? NSButton else {
                    throw NSError(domain:"Pet mode control",code:1)
                }
                try check(petButton.window === main.window && !petButton.isHiddenOrHasHiddenAncestor)
                try snapshot(accessory,to:folder.appendingPathComponent("viewer-button.png"))
                let available = try await main.web.evaluateJavaScript("""
                    !document.hidden && checkFrames >= 8 && !checkErrors.length &&
                    !document.querySelector('#preview').disabled && document.querySelector('#gallery').hidden &&
                    document.querySelector('#scene').width > 400 && document.querySelectorAll('[data-clip]').length >= 30
                    """)
                try check(available as? Bool == true)
                _ = try await main.web.evaluateJavaScript("""
                    document.querySelector('#voice-audio').muted = true
                    document.querySelector('#voice').click()
                    document.querySelector('#voice-play').click()
                    """)
                let playStart = uptime
                while uptime-playStart < 4 {
                    if try await main.web.evaluateJavaScript("document.querySelector('#voice-audio').currentTime > 0.1") as? Bool == true {break}
                    try await Task.sleep(nanoseconds:100_000_000)
                }
                let audio = try await main.web.evaluateJavaScript("""
                    document.querySelector('#voice-audio').pause()
                    document.querySelector('#voice').click()
                    document.querySelector('#voice-audio').currentTime
                    """)
                print("Muted speech playback",audio ?? "")
                try check((audio as? Double ?? 0) > 0)
                let panels = try await main.web.evaluateJavaScript("""
                    (() => {
                        const el = id => document.getElementById(id)
                        el('settings').click()
                        if (el('settings-panel').hidden || document.querySelector('nav #body-mode')) return 'settings'
                        if (el('companion-cue').options.length !== 50 || el('effect-choice').options.length !== 22 ||
                            !el('pref-effects') || el('voice-line').options.length !== 124) return 'interaction assets'
                        el('pref-voice').click()
                        el('pref-replies').click()
                        el('body-mode').click()
                        if (el('body-tools').hidden) return 'inspection'
                        el('interaction-mode').click()
                        if (!el('body-tools').hidden || el('interaction-mode').getAttribute('aria-pressed') !== 'true' ||
                            el('pref-replies').checked || !el('interaction-tone').disabled) return 'interaction'
                        el('preview').click()
                        if (el('interaction-mode').getAttribute('aria-pressed') !== 'false') return 'exit interaction'
                        for (const [button,panel] of [['refs','gallery'],['preview','scene'],['motion','motions'],
                                ['library','library-panel'],['voice','speech'],['mood','expressions']]) {
                            el(button).click()
                            if (el(panel).hidden) return panel
                            if (panel === 'motions') {
                                for (const action of el(panel).querySelectorAll('[data-action],#pause')) {
                                    action.click()
                                    if (el(panel).hidden || el('motion').getAttribute('aria-expanded') !== 'true') return 'motion closed'
                                }
                                el('pause').click()
                                el(panel).querySelector('[data-action="idle"]').click()
                                el('outfit').click()
                                const wardrobe = el('outfit-panel')
                                if (!el(panel).hidden || wardrobe.hidden || wardrobe.getBoundingClientRect().right < innerWidth * .9) return 'outfit'
                                el('outfit-close').click()
                                if (!wardrobe.hidden) return 'outfit close'
                            }
                        }
                        el('mood').click()
                        el('closeup').click()
                        if (el('shots').hidden) return 'shots'
                        el('mood').click()
                        return el('voice-line').options.length > 0 ? 'OK' : 'voice'
                    })()
                    """)
                print("Viewer controls",panels ?? "")
                try check(panels as? String == "OK")
                try await Task.sleep(nanoseconds:900_000_000)
                try await capture("viewer-closeup")
                _ = try await main.web.evaluateJavaScript("document.querySelector('#shot').click()")
                let shot = uptime
                while main.savedPhoto == nil && uptime-shot < 12 {try await Task.sleep(nanoseconds:100_000_000)}
                try check(main.savedPhoto.flatMap { NSImage(contentsOf:$0) }?.isValid == true)
                try check(applicationShouldHandleReopen(NSApp,hasVisibleWindows:true) && viewer === main)
                focus()
                try check(viewer === main && !panel.isVisible && clock.working)
                petButton.performClick(nil)
                try check(viewer == nil && panel.isVisible && visible && clock.working)
                clock.stop(now)
                bubble.orderOut(nil)
                clockChanged()
                print("PASS    offline viewer, controls, screenshot and desktop mode")
            } catch {fputs("Hajimi viewer check: "+String(describing:error)+"\n",stderr);exit(1)}
        }
    }

    func runChecks() {
        guard let folder = checking else {return}
        Task { @MainActor in
            do {
                setbuf(stdout,nil)
                guard !hit(state.origin), hit(state.center) else {throw NSError(domain:"Silhouette check",code:1)}
                try check(panel.level == .floating && !panel.isOpaque && panel.backgroundColor.alphaComponent == 0)
                try check(NSApp.activationPolicy() == .regular)
                try check(Bundle.main.object(forInfoDictionaryKey:"LSUIElement") as? Bool != true)
                guard let icon = Bundle.main.object(forInfoDictionaryKey:"CFBundleIconFile") as? String,
                      let url = Bundle.main.url(forResource:icon,withExtension:nil),
                      NSImage(contentsOf:url)?.isValid == true else { throw NSError(domain:"Dock icon",code:1) }
                setVisible(false)
                try check(!panel.isVisible)
                try check(applicationShouldHandleReopen(NSApp,hasVisibleWindows:false) && viewer?.window.isVisible == true)
                try check(!panel.isVisible)
                viewer?.window.performClose(nil)
                try check(viewer == nil && panel.isVisible)
                print("PASS    Dock app, bundled logo, reopen and close to desktop")
                for screen in NSScreen.screens {
                    let target = CGPoint(x:screen.visibleFrame.midX,y:screen.visibleFrame.midY)
                    simulate(.leftMouseDown,at:state.center)
                    simulate(.leftMouseDragged,at:target)
                    try check(state.isHeld)
                    simulate(.leftMouseUp,at:target)
                    try check(state.action == .land && screen.visibleFrame.contains(panel.frame))
                    print("drag",screen.localizedName,screen.visibleFrame,panel.frame)
                }
                place(on:NSScreen.screens[0])
                toggleTop()
                try check(panel.level == .normal)
                toggleTop()
                resize(208)
                try check(panel.frame.width==208)
                resize(262)
                setMode(.roam)
                checkingFrames=true
                try await Task.sleep(nanoseconds:1_600_000_000)
                checkingFrames=false
                print("live frames in 1.6s",framesSeen)
                try check(framesSeen>0)
                let image: NSImage = try await withCheckedThrowingContinuation { continuation in
                    web.takeSnapshot(with:nil){image,error in
                        if let image {continuation.resume(returning:image)}
                        else {continuation.resume(throwing:error ?? NSError(domain:"WebKit snapshot",code:1))}
                    }
                }
                if let tiff=image.tiffRepresentation,let bitmap=NSBitmapImageRep(data:tiff) {
                    print("WebKit corner and center alpha",bitmap.colorAt(x:0,y:0)?.alphaComponent ?? -1,
                          bitmap.colorAt(x:bitmap.pixelsWide/2,y:bitmap.pixelsHigh/2)?.alphaComponent ?? -1)
                    try bitmap.representation(using:.png,properties:[:])?.write(to:folder.appendingPathComponent("native.png"))
                }
                for action in ["idle","walk","held","nap","sleep","wave"] {
                    let result: Any = try await withCheckedThrowingContinuation { continuation in
                        web.callAsyncJavaScript("""
                        for(let i=0;i<16;i++){
                            petFrame({action,pace:action==='walk'?1:0,direction:1,x:0,y:0},.065)
                        }
                        return document.querySelector('canvas').toDataURL().split(',')[1]
                        """,arguments:["action":action],in:nil,in:.page) { continuation.resume(with:$0) }
                    }
                    guard let url=result as? String,let png=Data(base64Encoded:url),png.count>5000 else {
                        throw NSError(domain:"Offline canvas",code:2)
                    }
                    try png.write(to:folder.appendingPathComponent("mac-"+action+".png"))
                    print("frame",action,png.count)
                }
                simulate(.rightMouseDown,at:state.center)
                try await Task.sleep(nanoseconds:400_000_000)
                guard controls.isShown,let view=controls.contentViewController?.view else {
                    throw NSError(domain:"Controls",code:3)
                }
                try snapshot(view,to:folder.appendingPathComponent("controls.png"))
                controls.performClose(nil)
                menuClicked()
                try await Task.sleep(nanoseconds:300_000_000)
                try check(controls.isShown)
                focus()
                try check(clock.working && bubble.isVisible)
                menuClicked()
                try await Task.sleep(nanoseconds:300_000_000)
                try snapshot(view,to:folder.appendingPathComponent("timer.png"))
                controls.performClose(nil)
                clock.start(minutes:25,now:now-1501)
                updateClock()
                try check(clock.phase == .rest)
                try await Task.sleep(nanoseconds:250_000_000)
                try snapshot(bubble.contentView!,to:folder.appendingPathComponent("break.png"))
                print("PASS   controls, menu bar, timer and reminder")
                NSApp.terminate(nil)
            } catch {fputs("Hajimi native check: "+String(describing:error)+"\n",stderr);exit(1)}
        }
    }
}
