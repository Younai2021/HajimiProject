import Foundation
import CoreGraphics

enum MouseMode: String, CaseIterable {
    case roam = "自由散步", stay = "原地陪伴", follow = "跟随鼠标", chase = "追逐鼠标", dodge = "躲避鼠标"
}
enum Action: String {
    case idle, walk, chase, dodge, pounce, nap, sleep, wave, held, land, focus
}

func bounded(_ value: CGFloat, _ lower: CGFloat, _ upper: CGFloat) -> CGFloat {
    max(lower, min(value, upper))
}

func fit(_ origin: CGPoint, size: CGFloat, in screen: CGRect) -> CGPoint {
    CGPoint(x: bounded(origin.x, screen.minX, screen.maxX - size),
            y: bounded(origin.y, screen.minY, screen.maxY - size))
}

struct PetState {
    var origin = CGPoint.zero
    var size: CGFloat = 262
    var mode = MouseMode.roam
    var direction: CGFloat = -1
    var trackEyes = true
    var autoRest = true
    private(set) var action = Action.idle
    private(set) var pace: CGFloat = 0
    private var manual: Action?
    private var entered: TimeInterval = 0
    private var until: TimeInterval = 0
    private var lastPounce: TimeInterval = -10
    private var dodgingUntil: TimeInterval = 0

    var center: CGPoint { CGPoint(x: origin.x + size/2, y: origin.y + size/2) }
    var isResting: Bool { action == .nap || action == .sleep }
    var isHeld: Bool { action == .held }

    mutating func place(in screen: CGRect) {
        origin = fit(CGPoint(x: screen.maxX - size - 22, y: screen.minY), size: size, in: screen)
    }
    mutating func choose(_ next: Action, at now: TimeInterval) {
        manual = next == .idle ? nil : next
        entered = now
        dodgingUntil = 0
        until = now + (next == .land ? 1.35 : next == .wave ? 2.7 : next == .pounce ? 0.62 : 0)
        action = next
        pace = 0
    }
    mutating func start(_ mode: MouseMode, at now: TimeInterval) {
        self.mode = mode
        choose(.idle, at: now)
    }
    // Native screen coordinates have a bottom-left origin. Keep locomotion on
    // the current display until the pet is explicitly moved to another one.
    mutating func tick(now: TimeInterval, dt: TimeInterval, screen: CGRect, mouse: CGPoint, focus: Bool) {
        pace = 0
        if isHeld { return }
        origin = fit(origin, size: size, in: screen)
        if let fixed = manual {
            if fixed == .nap || fixed == .sleep || now < until { return }
            manual = nil
            entered = now
        }
        if focus { action = .focus; entered = now; return }
        let elapsed = now - entered
        let dx = mouse.x - center.x, dy = mouse.y - center.y
        let nearby = screen.contains(mouse)
        action = .idle
        if autoRest && (mode == .roam || mode == .stay) && elapsed >= 90 {
            action = elapsed >= 150 ? .sleep : .nap
            return
        }
        var goal = origin.x
        let right = screen.maxX - size
        switch mode {
        case .stay: return
        case .roam:
            let cycle = elapsed.truncatingRemainder(dividingBy: 19)
            guard cycle >= 4 && cycle < 12 else { return }
            if origin.x <= screen.minX + 0.5 { direction = 1 }
            if origin.x >= right - 0.5 { direction = -1 }
            goal = direction > 0 ? right : screen.minX
            pace = 0.85
        case .follow:
            // Keep a clear radius around the pointer, including during
            // vertical travel. Chase remains a faster ground-level game.
            let distance=hypot(dx,dy)
            guard nearby, distance > size * 0.55 else { return }
            let step=min(distance-size*0.54, size*0.34*min(dt,0.1))/distance
            let next=fit(CGPoint(x:origin.x+dx*step,y:origin.y+dy*step),size:size,in:screen)
            guard next != origin else { return }
            if abs(dx)>4 { direction=dx>0 ? 1 : -1 }
            origin=next
            action = .walk
            pace=0.95
            return
        case .chase:
            guard nearby else { return }
            if abs(dx) < size * 0.18 {
                if abs(dy) < size * 0.64 && now - lastPounce >= 3.5 {
                    lastPounce = now
                    choose(.pounce, at: now)
                }
                return
            }
            goal = mouse.x - size/2
            pace = 1.55
        case .dodge:
            if now >= dodgingUntil {
                guard nearby, abs(dx) < size * 0.58, abs(dy) < size * 0.63 else { return }
                direction = dx > 0 ? -1 : 1
                if origin.x - screen.minX < size * 0.5 { direction = 1 }
                if right - origin.x < size * 0.5 { direction = -1 }
                dodgingUntil = now + 1.32
            }
            goal = direction > 0 ? right : screen.minX
            pace = 1.65
        }
        let distance = bounded(goal, screen.minX, right) - origin.x
        guard abs(distance) > 0.5 else { pace = 0; return }
        direction = distance > 0 ? 1 : -1
        // Match the distance covered per step to the scale of the model.
        origin.x += direction * min(abs(distance), size * 0.36 * pace * min(dt,0.1))
        action = mode == .chase ? .chase : mode == .dodge ? .dodge : .walk
    }
    func gaze(_ mouse: CGPoint) -> CGPoint {
        guard trackEyes && action != .focus && !isResting else { return .zero }
        return CGPoint(x: bounded((mouse.x - center.x) / size, -1, 1),
                       y: bounded((origin.y + size * 0.8 - mouse.y) / size, -1, 1))
    }
}

struct CompanionClock: Codable {
    enum Phase: String, Codable { case ready, focus, rest }
    enum Event { case focusEnded, restEnded, reminder }
    private(set) var phase = Phase.ready
    private(set) var deadline: TimeInterval?
    private(set) var pausedSeconds: TimeInterval?
    private(set) var reminderMinutes = 0
    private var remindAt: TimeInterval?
    var paused: Bool { pausedSeconds != nil }
    var working: Bool { phase == .focus && !paused }
    func seconds(_ now: TimeInterval) -> Int {
        max(0, Int(ceil(pausedSeconds ?? ((deadline ?? now) - now))))
    }
    func readout(_ now: TimeInterval) -> String {
        let s = seconds(now)
        return String(format: "%02d:%02d", s/60, s%60)
    }
    mutating func start(minutes: Int, now: TimeInterval) {
        phase = .focus
        deadline = now + Double(minutes * 60)
        pausedSeconds = nil
        remindAt = nil
    }
    mutating func togglePause(_ now: TimeInterval) {
        if let t = pausedSeconds {
            deadline = now + t
            pausedSeconds = nil
        } else if let end = deadline {
            pausedSeconds = max(0, end - now)
            deadline = nil
        }
    }
    mutating func setReminder(_ minutes: Int, now: TimeInterval) {
        reminderMinutes = minutes
        remindAt = minutes > 0 && phase == .ready ? now + Double(minutes * 60) : nil
    }
    mutating func stop(_ now: TimeInterval) {
        deadline = nil
        pausedSeconds = nil
        phase = .ready
        setReminder(reminderMinutes, now: now)
    }
    // Absolute times survive the Mac sleeping or a temporarily blocked UI.
    // Missed reminders collapse to one, never to a backlog of alerts.
    mutating func tick(_ now: TimeInterval) -> Event? {
        if let end = deadline, now >= end {
            if phase == .focus && now < end + 300 {
                phase = .rest
                deadline = end + 300
                return .focusEnded
            }
            stop(now)
            return .restEnded
        }
        if let at = remindAt, now >= at {
            setReminder(reminderMinutes, now: now)
            return .reminder
        }
        return nil
    }
}
