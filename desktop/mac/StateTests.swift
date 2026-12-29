import Foundation
import CoreGraphics

@main
enum Tests {
    static func main() throws {
        let screen=CGRect(x:-1312,y:380,width:1312,height:840)
        var pet=PetState()
        pet.place(in:screen)
        let initial=pet.origin
        var turns=0
        for step in 1...2700 {
            let prior=pet.direction
            pet.tick(now:Double(step)/30,dt:1/30,screen:screen,mouse:.zero,focus:false)
            if prior != pet.direction {turns+=1}
            precondition(screen.contains(CGRect(origin:pet.origin,size:CGSize(width:pet.size,height:pet.size))))
            precondition(pet.origin.y==screen.minY)
        }
        precondition(turns>1 && initial != pet.origin && pet.action == .nap)
        pet.tick(now:153,dt:0.1,screen:screen,mouse:.zero,focus:false)
        precondition(pet.action == .sleep)
        pet.choose(.wave,at:155)
        pet.tick(now:156,dt:0.1,screen:screen,mouse:.zero,focus:false)
        precondition(pet.action == .wave)
        pet.choose(.held,at:160)
        pet.tick(now:165,dt:0.1,screen:screen,mouse:.zero,focus:true)
        precondition(pet.isHeld)
        pet.choose(.land,at:166)
        pet.tick(now:167,dt:0.1,screen:screen,mouse:.zero,focus:false)
        precondition(pet.action == .land)
        pet.tick(now:168,dt:0.1,screen:screen,mouse:.zero,focus:true)
        precondition(pet.action == .focus)
        let near=CGPoint(x:screen.midX,y:screen.minY+122),far=CGPoint(x:screen.minX+50,y:screen.midY)
        pet.origin.x=screen.midX-pet.size/2
        pet.start(.stay,at:0)
        pet.tick(now:11,dt:0.1,screen:screen,mouse:far,focus:false)
        precondition(pet.action == .idle && pet.gaze(far).x<0)
        pet.trackEyes=false
        precondition(pet.gaze(far) == .zero)
        pet.start(.chase,at:0)
        pet.tick(now:1,dt:0.1,screen:screen,mouse:near,focus:false)
        precondition(pet.action == .pounce)
        pet.tick(now:2,dt:0.1,screen:screen,mouse:far,focus:false)
        precondition(pet.action == .chase && pet.direction == -1 && pet.pace>1)
        pet.start(.follow,at:0)
        pet.tick(now:1,dt:0.1,screen:screen,mouse:far,focus:false)
        precondition(pet.action == .walk && pet.direction == -1 && pet.pace<1 && pet.origin.y>screen.minY)
        pet.start(.dodge,at:0)
        pet.tick(now:1,dt:0.1,screen:screen,mouse:near,focus:false)
        precondition(pet.action == .dodge && pet.direction == -1)
        let before=pet.origin
        pet.tick(now:1.1,dt:0.1,screen:screen,mouse:near,focus:true)
        precondition(pet.action == .focus && pet.origin==before)
        for mode in MouseMode.allCases {
            pet.start(mode,at:0)
            for step in 1...600 {
                let x=screen.minX+CGFloat(step*41 % 1312)
                pet.tick(now:Double(step)/30,dt:1/30,screen:screen,mouse:CGPoint(x:x,y:screen.minY+30),focus:false)
                precondition(fit(pet.origin,size:pet.size,in:screen)==pet.origin)
            }
        }
        print("PASS    5,700 movement samples, edge turns, gaze, drag, rest, sleep and five modes")

        var timer=CompanionClock()
        timer.setReminder(20,now:0)
        precondition(timer.tick(1199) == nil && timer.tick(1200) == .reminder && timer.tick(1201) == nil)
        timer.start(minutes:25,now:1500)
        precondition(timer.working && timer.readout(1500)=="25:00")
        timer.togglePause(1510)
        precondition(timer.paused && !timer.working && timer.seconds(4000)==1490 && timer.tick(4000)==nil)
        timer=try JSONDecoder().decode(CompanionClock.self,from:JSONEncoder().encode(timer))
        timer.togglePause(4010)
        precondition(timer.tick(5499)==nil && timer.tick(5500) == .focusEnded && timer.readout(5500)=="05:00")
        timer.togglePause(5550)
        precondition(timer.tick(5999)==nil && timer.readout(5999)=="04:10")
        timer.togglePause(6000)
        precondition(timer.tick(6250) == .restEnded && timer.phase == .ready)
        precondition(timer.tick(7450) == .reminder && timer.tick(7451)==nil)
        timer.start(minutes:15,now:7500)
        precondition(timer.tick(9999) == .restEnded && timer.tick(10000)==nil)
        timer.setReminder(0,now:10000)
        timer.start(minutes:45,now:10002)
        timer.stop(10003)
        precondition(timer.tick(20000)==nil && !timer.paused && timer.phase == .ready)
        print("PASS    focus, five-minute break, reminders, pause, persistence and wake from sleep")
    }
}
