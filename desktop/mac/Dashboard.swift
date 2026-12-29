import AppKit
import SwiftUI

private let purple = Color(red:0.46,green:0.32,blue:0.83)

struct Notice: View {
    let title: String
    let message: String
    var body: some View {
        HStack(spacing:10){
            Image(systemName:"sparkles").font(.system(size:22)).foregroundColor(purple)
            VStack(alignment:.leading,spacing:5){
                Text(title).font(.headline)
                Text(message).font(.system(size:12)).foregroundStyle(.secondary)
            }
            Spacer(minLength:0)
        }
        .padding(.horizontal,16).frame(width:228,height:72)
        .background(.regularMaterial,in:RoundedRectangle(cornerRadius:19))
        .overlay(RoundedRectangle(cornerRadius:19).stroke(purple.opacity(0.27)))
    }
}

struct Dashboard: View {
    @ObservedObject var pet: PetApp
    private var hint: String {
        if timer.working { return "专注期间暂停走动，休息时恢复。" }
        switch pet.state.mode {
        case .roam: return "沿屏幕底边来回走动，拖到高处可停驻。"
        case .stay: return "留在放下的位置，轻点我会招手。"
        case .follow: return "跟着鼠标上下左右移动，留一点距离。"
        case .chase: return "沿底边跑向鼠标，把指针放低试试。"
        case .dodge: return "鼠标靠近时跑开。可从菜单栏切换模式。"
        }
    }
    private var timer: CompanionClock {pet.clock}
    private var title: String {
        timer.phase == .ready ? "番茄钟" : timer.paused ? "已暂停" : timer.working ? "专注中" : "休息中"
    }
    private func control(_ name:String,_ symbol:String,_ handler:@escaping ()->Void)->some View {
        Button(action:handler){
            HStack(spacing:4){
                Image(systemName:symbol)
                Text(name)
            }.frame(maxWidth:.infinity,minHeight:30)
                .background(purple.opacity(0.09),in:RoundedRectangle(cornerRadius:9))
                .contentShape(Rectangle())
        }.buttonStyle(.plain)
    }
    private var appearance: some View {
        VStack(spacing:11){
            HStack{
                Text("活动方式")
                Spacer()
                Menu(pet.state.mode.rawValue){
                    ForEach(MouseMode.allCases,id:\.self){mode in
                        Button(mode.rawValue){pet.setMode(mode)}
                    }
                }.frame(width:128)
            }
            Text(hint).font(.system(size:11.5)).foregroundStyle(.secondary)
                .frame(maxWidth:.infinity,alignment:.leading)
            HStack{
                Toggle("看向鼠标",isOn:Binding(get:{pet.state.trackEyes},set:{pet.state.trackEyes=$0;pet.save()}))
                Spacer()
                Toggle("自动小憩",isOn:Binding(get:{pet.state.autoRest},set:{pet.state.autoRest=$0;pet.save()}))
                    .help("自由散步或原地陪伴时，90 秒后趴下，150 秒后入睡。")
            }.toggleStyle(.switch).controlSize(.small)
            HStack{
                Text("大小")
                Slider(value:Binding(get:{Double(pet.state.size)},set:{pet.resize($0)}),in:160...410)
                Toggle("置顶",isOn:Binding(get:{pet.top},set:{_ in pet.toggleTop()})).toggleStyle(.switch).controlSize(.small)
            }
            HStack(spacing:7){
                if pet.viewer != nil {
                    control("切换到桌宠模式","pawprint.fill"){pet.showPet()}
                } else {
                    control("招手","hand.wave"){pet.pose(.wave)}
                    control("趴下","moon.haze"){pet.pose(.nap)}
                    if pet.state.isResting {
                        control("醒来","sun.max"){pet.pose(.idle)}
                    } else {
                        control("睡觉","moon.zzz"){pet.pose(.sleep)}
                    }
                }
            }.font(.system(size:12,weight:.medium))
        }
    }
    private var focus: some View {
        VStack(spacing:10){
            HStack{
                Label(title,systemImage:"timer").font(.headline)
                Spacer()
                if timer.phase != .ready {
                    Text(timer.readout(pet.now)).font(.system(size:18,weight:.semibold,design:.rounded)).monospacedDigit()
                } else {
                    Text("结束后休息 5 分钟").font(.caption).foregroundStyle(.secondary)
                }
            }
            HStack(spacing:8){
                if timer.phase == .ready {
                    Picker("分钟",selection:Binding(get:{pet.minutes},set:{pet.minutes=$0;pet.save()})){
                        ForEach([15,25,45,60],id:\.self){Text(String($0)).tag($0)}
                    }.pickerStyle(.segmented).labelsHidden()
                    Button {pet.focus()} label:{
                        Text("专注 \(pet.minutes) 分钟").font(.system(size:12,weight:.medium))
                            .foregroundColor(.white).padding(.horizontal,9).frame(height:26)
                            .background(purple,in:RoundedRectangle(cornerRadius:8))
                    }.buttonStyle(.plain)
                } else {
                    control(timer.paused ? "继续" : "暂停",timer.paused ? "play.fill" : "pause.fill"){
                        pet.clock.togglePause(pet.now)
                        pet.clockChanged()
                    }
                    control("结束","stop.fill"){
                        pet.clock.stop(pet.now)
                        pet.clockChanged()
                    }
                }
            }
            HStack{
                Text("定时休息提醒").foregroundStyle(.secondary)
                Spacer()
                Menu(timer.reminderMinutes == 0 ? "关闭" : "每 \(timer.reminderMinutes) 分钟"){
                    ForEach([0,20,30,45,60],id:\.self){n in
                        Button(n==0 ? "关闭" : "每 \(n) 分钟"){
                            pet.clock.setReminder(n,now:pet.now)
                            pet.clockChanged()
                        }
                    }
                }.frame(width:120)
            }.font(.system(size:12)).help("番茄钟运行期间，独立提醒暂停。")
        }
        .padding(13).background(purple.opacity(0.08),in:RoundedRectangle(cornerRadius:14))
    }
    var body: some View {
        VStack(spacing:13){
            HStack(spacing:11){
                Image(systemName:"pawprint.fill").font(.system(size:19)).foregroundColor(.white)
                    .frame(width:40,height:40)
                    .background(LinearGradient(colors:[.indigo,purple,.pink.opacity(0.6)],startPoint:.topLeading,endPoint:.bottomTrailing),in:RoundedRectangle(cornerRadius:13))
                VStack(alignment:.leading,spacing:2){
                    Text("哈基米").font(.system(size:18,weight:.bold))
                    Text(pet.label).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                if pet.viewer == nil {
                    if !pet.issue.isEmpty {Button("重新加载"){pet.load()}}
                    else if !pet.ready {ProgressView().controlSize(.small)}
                }
                Button {pet.controls.performClose(nil)} label:{Image(systemName:"xmark.circle.fill").font(.system(size:17)).foregroundStyle(.secondary)}
                    .buttonStyle(.plain).help("收起")
            }
            Divider()
            appearance
            focus
            HStack{
                Menu("移到屏幕"){
                    ForEach(NSScreen.screens.indices,id:\.self){i in
                        let screen=NSScreen.screens[i]
                        Button("\(i+1) · \(screen.localizedName)"){pet.place(on:screen)}
                    }
                }.frame(width:102).help(pet.screenName)
                Spacer()
                Button("主窗口"){pet.showViewer()}
                if pet.viewer == nil {
                    Button(pet.visible ? "隐藏" : "显示"){pet.setVisible(!pet.visible)}
                }
                Button("退出"){NSApp.terminate(nil)}
            }.controlSize(.regular)
        }.padding(18).frame(width:320,height:430)
        .background(Color(nsColor:.windowBackgroundColor))
        .accentColor(purple)
    }
}
