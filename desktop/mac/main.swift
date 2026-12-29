import AppKit
import SwiftUI
import WebKit

final class PetSurface: NSView {
    weak var pet: PetApp?
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func hitTest(_ point: NSPoint) -> NSView? { bounds.contains(point) ? self : nil }
    private func location(_ event: NSEvent) -> CGPoint {
        window?.convertPoint(toScreen:event.locationInWindow) ?? NSEvent.mouseLocation
    }
    override func mouseDown(with event: NSEvent) {
        if event.modifierFlags.contains(.control) { rightMouseDown(with:event); return }
        pet?.grab(location(event))
    }
    override func mouseDragged(with event: NSEvent) { pet?.drag(location(event)) }
    override func mouseUp(with event: NSEvent) { pet?.release(at:location(event)) }
    override func rightMouseDown(with event: NSEvent) { pet?.showControls(fromPet:true) }
}

@MainActor
final class PetApp: NSObject, ObservableObject, NSApplicationDelegate, WKScriptMessageHandler, WKNavigationDelegate {
    var state = PetState()
    var clock = CompanionClock()
    var visible = false
    private(set) var viewer: ViewerWindow?
    var top = true
    var minutes = 25
    var ready = false
    var issue = ""
    let status = NSStatusBar.system.statusItem(withLength:NSStatusItem.variableLength)
    let controls = NSPopover()
    let surface = PetSurface()
    let panel = NSPanel(contentRect:.zero, styleMask:[.borderless,.nonactivatingPanel], backing:.buffered, defer:false)
    let bubble = NSPanel(contentRect:.zero, styleMask:[.borderless,.nonactivatingPanel], backing:.buffered, defer:false)
    var web: WKWebView!
    var checking: URL? {
        ProcessInfo.processInfo.environment["HAJIMI_PET_CHECK"].map { URL(fileURLWithPath:$0) }
    }
    var checkingFrames = false
    var framesSeen = 0
    private var ticker: Timer?
    private var anchor: CGPoint?
    private var grabbedAt = CGPoint.zero
    private var lastTick = 0.0, lastFrame = 0.0, lastClock = 0.0
    private var frameBusy = false, failures = 0, loading = 0
    private var pixels = [UInt8]()
    private var bubbleUntil = 0.0
    private var display: NSScreen!
    private let prefs = UserDefaults.standard
    var now: TimeInterval { Date.timeIntervalSinceReferenceDate }
    var uptime: TimeInterval { ProcessInfo.processInfo.systemUptime }
    var screenName: String { display?.localizedName ?? "主屏幕" }
    var label: String {
        if viewer != nil { return "主窗口" }
        if !issue.isEmpty { return "加载失败" }
        if !ready { return "正在加载" }
        if !visible { return "已隐藏" }
        if clock.working { return "安静陪伴" }
        switch state.action {
        case .sleep: return "睡觉中"
        case .nap: return "趴着休息"
        case .held: return "被拎起来了"
        default: return "陪伴中"
        }
    }
    func applicationDidFinishLaunching(_ notification: Notification) {
        NSApp.setActivationPolicy(.regular)
        display = NSScreen.main ?? NSScreen.screens[0]
        state.place(in:display.visibleFrame)
        if checking == nil { restore() }
        state.start(state.mode, at:uptime)
        configure(panel)
        configure(bubble)
        surface.pet = self
        panel.contentView = surface
        panel.setAccessibilityLabel("哈基米桌宠")
        panel.level = top ? .floating : .normal
        panel.ignoresMouseEvents = true
        bubble.level = .popUpMenu
        bubble.hasShadow = true
        bubble.ignoresMouseEvents = true
        position()
        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.userContentController.add(self,name:"pet")
        web = WKWebView(frame:surface.bounds,configuration:config)
        web.autoresizingMask = [.width,.height]
        web.navigationDelegate = self
        web.underPageBackgroundColor = .clear
        web.setValue(false,forKey:"drawsBackground")
        surface.addSubview(web)
        if let button = status.button {
            button.image = NSImage(systemSymbolName:"cat.fill",accessibilityDescription:"哈基米桌宠")
                ?? NSImage(systemSymbolName:"pawprint.fill",accessibilityDescription:"哈基米桌宠")
            button.image?.isTemplate = true
            button.imagePosition = .imageLeading
            button.target = self
            button.action = #selector(menuClicked)
            button.toolTip = "哈基米 · 桌宠与专注"
        }
        controls.behavior = .transient
        controls.animates = false
        controls.contentViewController = NSHostingController(rootView:Dashboard(pet:self))
        controls.contentSize = NSSize(width:320,height:430)
        configureMenus()
        showViewer()
        let timer = Timer(timeInterval:1.0/30.0,repeats:true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
        ticker = timer
        RunLoop.main.add(timer,forMode:.common)
        if checking != nil {
            checkViewer()
            DispatchQueue.main.asyncAfter(deadline:.now()+95){
                fputs("Native WebKit check timed out\n",stderr); exit(3)
            }
        }
    }

    private func configureMenus() {
        let bar = NSMenu()
        let app = NSMenu()
        bar.addItem(withTitle:"Hajimi",action:nil,keyEquivalent:"").submenu = app
        app.addItem(withTitle:"关于 Hajimi",action:#selector(NSApplication.orderFrontStandardAboutPanel(_:)),keyEquivalent:"")
        app.addItem(.separator())
        app.addItem(withTitle:"隐藏 Hajimi",action:#selector(NSApplication.hide(_:)),keyEquivalent:"h")
        app.addItem(withTitle:"退出 Hajimi",action:#selector(NSApplication.terminate(_:)),keyEquivalent:"q")
        let windows = NSMenu(title:"窗口")
        bar.addItem(withTitle:"窗口",action:nil,keyEquivalent:"").submenu = windows
        windows.addItem(withTitle:"打开主窗口",action:#selector(showViewer),keyEquivalent:"1").target = self
        windows.addItem(withTitle:"桌宠模式",action:#selector(showPet),keyEquivalent:"2").target = self
        windows.addItem(.separator())
        windows.addItem(withTitle:"最小化",action:#selector(NSWindow.performMiniaturize(_:)),keyEquivalent:"m")
        windows.addItem(withTitle:"关闭窗口",action:#selector(NSWindow.performClose(_:)),keyEquivalent:"w")
        NSApp.mainMenu = bar
        NSApp.windowsMenu = windows
    }

    @objc func showViewer() {
        controls.performClose(nil)
        if viewer == nil {
            setVisible(false)
            viewer = ViewerWindow(checking:checking) { [weak self] in
                self?.viewer = nil
                self?.setVisible(true)
            }
        }
        NSApp.activate(ignoringOtherApps:true)
        viewer?.show()
        objectWillChange.send()
    }

    @objc func showPet() {
        controls.performClose(nil)
        if let viewer { viewer.window.performClose(nil) }
        else { setVisible(true) }
    }

    private func configure(_ p: NSPanel) {
        p.isOpaque = false
        p.hasShadow = false
        p.backgroundColor = .clear
        p.isReleasedWhenClosed = false
        p.hidesOnDeactivate = false
        p.isFloatingPanel = true
        p.becomesKeyOnlyIfNeeded = true
        p.collectionBehavior = [.canJoinAllSpaces,.fullScreenAuxiliary,.stationary,.ignoresCycle]
    }

    func load() {
        ready = false
        loading += 1
        let attempt=loading
        DispatchQueue.main.asyncAfter(deadline:.now()+45) { [weak self] in
            guard let self,self.loading==attempt,!self.ready,self.issue.isEmpty else {return}
            self.failed("模型加载超时")
        }
        frameBusy = false
        issue = ""
        pixels = []
        panel.ignoresMouseEvents = true
        if visible { panel.orderFrontRegardless() }
        let file = Bundle.main.url(forResource:"index",withExtension:"html")!
        web.loadFileURL(file,allowingReadAccessTo:file.deletingLastPathComponent())
        objectWillChange.send()
    }
    private func failed(_ message: String) {
        ready = false
        issue = message
        panel.orderOut(nil)
        status.button?.title = " !"
        objectWillChange.send()
        NSLog("Hajimi: %@",message)
        if checking != nil { fputs("Renderer: "+message+"\n",stderr); exit(2) }
        say("模型加载失败","点菜单栏猫咪图标重试",seconds:10)
    }
    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        failures += 1
        if failures == 1 { load() } else { failed("渲染进程已停止") }
    }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        failed(error.localizedDescription)
    }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
        if (error as NSError).code != NSURLErrorCancelled { failed(error.localizedDescription) }
    }
    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,let value=message.body as? String else {return}
        guard value.hasPrefix("ready:") else { failed(value); return }
        pixels = Array(value.dropFirst(6).utf8)
        ready = true
        lastClock = 0
        objectWillChange.send()
        if checking != nil { runChecks(); return }
        if visible && !prefs.bool(forKey:"welcomed") {
            say("你好呀，我是哈基米","拖动我，右键打开控制面板",seconds:8)
            prefs.set(true,forKey:"welcomed")
        }
    }

    @objc func menuClicked() { showControls(fromPet:false) }
    func showControls(fromPet: Bool) {
        if controls.isShown { controls.performClose(nil); return }
        if fromPet { bubble.orderOut(nil) }
        objectWillChange.send()
        guard let anchor = fromPet ? surface as NSView? : status.button else {return}
        let edge: NSRectEdge = fromPet && state.center.x < display.visibleFrame.midX ? .maxX : fromPet ? .minX : .minY
        controls.show(relativeTo:anchor.bounds,of:anchor,preferredEdge:edge)
    }

    private func position() {
        panel.setFrame(CGRect(origin:state.origin,size:CGSize(width:state.size,height:state.size)),display:false)
    }
    func place(on screen: NSScreen) {
        display = screen
        state.place(in:screen.visibleFrame)
        state.choose(.idle,at:uptime)
        position()
        setVisible(true)
        save()
    }
    func resize(_ size: CGFloat) {
        state.origin.x += (state.size - size)*0.5
        state.size = size
        state.origin = fit(state.origin,size:size,in:display.visibleFrame)
        position()
        save()
    }
    func setVisible(_ value: Bool) {
        // Timer and preference changes must not dismiss a viewer session.
        if value && viewer != nil { return }
        visible = value
        if value && loading == 0 { load(); return }
        if value { panel.orderFrontRegardless() } else { panel.orderOut(nil); bubble.orderOut(nil) }
        objectWillChange.send()
    }
    func toggleTop() {
        top.toggle()
        panel.level = top ? .floating : .normal
        save()
    }
    func setMode(_ next: MouseMode) {
        state.start(next,at:uptime)
        if next == .roam || next == .chase {
            state.origin.y = display.visibleFrame.minY
            position()
        }
        setVisible(true)
        save()
    }
    func pose(_ action: Action) {
        state.choose(action,at:uptime)
        controls.performClose(nil)
        setVisible(true)
    }
    func grab(_ point: CGPoint) {
        anchor = point
        grabbedAt = state.origin
    }
    func drag(_ point: CGPoint) {
        guard let start=anchor else {return}
        let dx=point.x-start.x,dy=point.y-start.y
        guard state.isHeld || hypot(dx,dy)>3 else {return}
        if !state.isHeld {
            state.choose(.held,at:uptime)
            bubble.orderOut(nil)
        }
        state.origin = CGPoint(x:grabbedAt.x+dx,y:grabbedAt.y+dy)
        panel.setFrameOrigin(state.origin)
    }
    func release(at point: CGPoint) {
        guard anchor != nil else {return}
        anchor = nil
        if state.isHeld {
            display = NSScreen.screens.first(where:{$0.frame.contains(point)}) ?? panel.screen ?? display
            state.origin = fit(state.origin,size:state.size,in:display.visibleFrame)
            if state.origin.y > display.visibleFrame.minY + 1 && state.mode == .roam {
                state.mode = .stay
            }
            state.choose(.land,at:uptime)
            position()
            save()
        } else {
            state.choose(.wave,at:uptime)
        }
    }
    func applicationDidChangeScreenParameters(_ notification: Notification) {
        guard display != nil else { return }
        display = NSScreen.screens.first(where:{$0.frame.contains(state.center)}) ?? NSScreen.main ?? NSScreen.screens[0]
        resize(state.size)
    }
    func applicationShouldHandleReopen(_ sender: NSApplication,hasVisibleWindows flag: Bool) -> Bool {
        showViewer()
        return true
    }
    // A small mask sampled from the last transparent WebGL frame lets the
    // desktop receive clicks right up to the hair and hands. Retain a drag
    // even if the grabbed limb moves away from the cursor.
    func hit(_ mouse: CGPoint) -> Bool {
        guard pixels.count == 48*48 else {return false}
        let x=Int(floor((mouse.x-state.origin.x)*48/state.size))
        let y=47-Int(floor((mouse.y-state.origin.y)*48/state.size))
        guard (0..<48).contains(x),(0..<48).contains(y) else {return false}
        for row in max(0,y-1)...min(47,y+1) {
            for col in max(0,x-1)...min(47,x+1) where pixels[row*48+col] == 49 {return true}
        }
        return false
    }
    func tick() {
        let t=uptime, dt=t-lastTick
        lastTick=t
        if t-lastClock >= 0.5 {
            lastClock=t
            updateClock()
            if bubble.isVisible && t>=bubbleUntil {bubble.orderOut(nil)}
        }
        guard ready,visible,checking==nil || checkingFrames else {return}
        let point=NSEvent.mouseLocation
        if anchor == nil && !controls.isShown {
            let old=state.origin
            state.tick(now:t,dt:dt,screen:display.visibleFrame,mouse:point,focus:clock.working)
            if state.origin != old {panel.setFrameOrigin(state.origin)}
        }
        let ignore=anchor == nil && !hit(point)
        if panel.ignoresMouseEvents != ignore {panel.ignoresMouseEvents=ignore}
        let fps=state.isResting ? 9.0 : state.action == .focus ? 12.0 : state.action == .idle ? 16.0 : 30.0
        guard !frameBusy, t-lastFrame >= 1/fps-0.004 else {return}
        lastFrame=t
        frameBusy=true
        let gaze=state.gaze(point)
        let values:[String:Any]=["action":state.action.rawValue,"x":gaze.x,"y":gaze.y,
                                 "pace":state.pace,"direction":state.direction]
        web.callAsyncJavaScript("return window.petFrame(input)",arguments:["input":values],in:nil,in:.page) { [weak self] result in
            guard let self else {return}
            self.frameBusy=false
            switch result {
            case .success(let value):
                if self.checkingFrames {self.framesSeen+=1}
                if let bits=value as? String,!bits.isEmpty { self.pixels=Array(bits.utf8) }
            case .failure(let error): self.failed(error.localizedDescription)
            }
        }
    }

    func focus() {
        clock.start(minutes:minutes,now:now)
        state.choose(.idle,at:uptime)
        setVisible(true)
        controls.performClose(nil)
        clockChanged()
        say("开始专注 · \(minutes) 分钟","我在这里安静陪你。")
    }
    func clockChanged() {
        save()
        updateClock()
    }
    func updateClock() {
        let date=now
        if let event=clock.tick(date) {
            switch event {
            case .focusEnded:
                state.choose(.wave,at:uptime)
                say("专注完成啦","休息 5 分钟，伸个懒腰吧。",seconds:15)
            case .restEnded:
                say("休息结束","准备好再开始下一轮吧。",seconds:12)
            case .reminder:
                say("休息一下吧","起来走走，看看远处。",seconds:12)
            }
            save()
        }
        let current = clock.phase == .ready ? "" : " "+(clock.paused ? "Ⅱ " : clock.working ? "" : "☕ ")+clock.readout(date)
        if issue.isEmpty && status.button?.title != current {status.button?.title=current}
        if controls.isShown {objectWillChange.send()}
    }
    func say(_ title: String,_ message: String,seconds: Double=4) {
        let view=Notice(title:title,message:message)
        bubble.contentView=NSHostingView(rootView:view)
        let size=CGSize(width:228,height:72), frame=display.visibleFrame
        let x=bounded(state.center.x-size.width/2,frame.minX,frame.maxX-size.width)
        var y=state.origin.y+state.size*(state.isResting ? 0.77 : 1)
        if y+size.height>frame.maxY {y=max(frame.minY,state.origin.y-size.height)}
        bubble.setFrame(CGRect(origin:CGPoint(x:x,y:y),size:size),display:true)
        bubbleUntil=uptime+seconds
        bubble.orderFrontRegardless()
    }
    func save() {
        objectWillChange.send()
        guard checking==nil else {return}
        prefs.set(state.mode.rawValue,forKey:"mode")
        prefs.set(state.size,forKey:"size")
        prefs.set(NSStringFromPoint(state.origin),forKey:"origin")
        prefs.set(state.autoRest,forKey:"rest")
        prefs.set(state.trackEyes,forKey:"eyes")
        prefs.set(top,forKey:"onTop")
        prefs.set(minutes,forKey:"minutes")
        prefs.set(try? JSONEncoder().encode(clock),forKey:"clock")
    }
    private func restore() {
        if let name=prefs.string(forKey:"mode"),let mode=MouseMode(rawValue:name) {state.mode=mode}
        if let raw=prefs.string(forKey:"origin") {
            state.size=bounded(prefs.double(forKey:"size"),160,410)
            state.origin=NSPointFromString(raw)
            if let found=NSScreen.screens.first(where:{$0.frame.contains(state.center)}) {
                display=found
                state.origin=fit(state.origin,size:state.size,in:found.visibleFrame)
            } else {state.place(in:display.visibleFrame)}
        }
        top=prefs.object(forKey:"onTop") as? Bool ?? true
        state.trackEyes=prefs.object(forKey:"eyes") as? Bool ?? true
        state.autoRest=prefs.object(forKey:"rest") as? Bool ?? true
        let selected=prefs.integer(forKey:"minutes")
        if [15,25,45,60].contains(selected){minutes=selected}
        if let data=prefs.data(forKey:"clock"),let saved=try? JSONDecoder().decode(CompanionClock.self,from:data){
            clock=saved
        }
    }
    func applicationWillTerminate(_ notification: Notification) {
        ticker?.invalidate()
        save()
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    let delegate = PetApp()
    app.delegate = delegate
    withExtendedLifetime(delegate) { app.run() }
}
