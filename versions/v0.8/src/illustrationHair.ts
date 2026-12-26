import * as T from 'three'
import { clamp, sample } from './geometry'

// The guide key matches the Blender lock name, independently of root edits.
// start is the V coordinate where the curl leaves the scalp. Path points use
// the 670 × 1200 drawing for x/y, plus depth in character units. The two
// cheek locks pass in front of the bodice and under the raised fingers.
type Guide={
  start:number
  width?:number
  depth?:[number,...[number,number][]]
  ribbon?:boolean
  path:[number,number,number][]
}
const guides:Record<string,Guide>={
  '肩前卷.L': {
    start:.167,width:.863,path:[
      [396,188,-.756],[399,219,-.624],[394,241,-.497],
      [381,268,-.207],[368,292,.109],[363,321,.436],
      [366,351,.572],[383,374,.583],[404,399,.597],
      [409,423,.522],[391,433,.451]
    ]
  },
  '肩前外丝.L': {
    start:.34,width:.737,path:[
      [404,219,-.719],[401,241,-.565],[393,256,-.369],
      [380,277,-.103],[369,294,.114],[365,307,.337],
      [365,319,.418],[365,328,.449],[368,342,.522]
    ]
  },
  '肩前内丝.L': {
    start:0,width:.643,path:[
      [399,194,-.727],[395,224,-.596],[390,254,-.267],
      [377,268,-.071],[368,283,.103],[360,302,.341],
      [357,322,.444],[359,341,.499],[365,358,.529],
      [381,373,.547],[395,387,.571],[405,399,.584],[407,409,.611]
    ]
  },
  '肩前尾丝.L': {
    start:0,width:.711,path:[
      [364,337,.49],[368,345,.537],[378,358,.563],
      [392,376,.589],[402,389,.613],[410,402,.598],
      [412,416,.559],[409,425,.541],[398,435,.482]
    ]
  },
  '肩前卷.R': {
    start:.186,width:.724,path:[
      [274,208,-.833],[283,232,-.659],[288,258,-.59],
      [284.4,282.6,-.522],[298.6,300.9,-.181],[294,315,.105],
      [291,333,.217],[284,354,.245],[273,375,.213],
      [260,389,.158],[245,392,.089]
    ]
  },
  '肩前外丝.R': {
    start:.34,width:.712,path:[
      [286,247,-.738],[289,257,-.617],[284,269,-.55],
      [282,287,-.462],[297,301,-.174],[291,314,.064],
      [287,329,.241],[281,343,.312]
    ]
  },
  '肩前内丝.R': {
    start:0,width:.76,path:[
      [287,232,-.701],[297,256,-.558],[303,272,-.535],
      [307,287,-.389],[305,301,-.118],[300,318,.18],
      [293,338,.311],[283,358,.328],[272,377,.276],
      [261,386,.209]
    ]
  },
  '肩前尾丝.R': {
    start:0,width:.738,path:[
      [292,333,.227],[286,345,.261],[282,358,.258],
      [277,371,.231],[269,381,.199],[254,391,.162]
    ]
  },
  // Neck veils and flyaways. Keep the roots locked to the skull as the
  // shoulders turn in the opposite direction to the gaze.
  '后颈内衬.R': {
    start:.066,path:[
      [308,226,-1.303],[307,242,-1.291],[308,258,-1.286],
      [305,275,-1.286],[298,290,-1.318],[283,306,-1.393],
      [266,314,-1.46],[248,321,-1.514],[229,328,-1.571]
    ]
  },
  '后颈内衬.L': {
    start:.066,path:[
      [388,198,-1.211],[396,216,-1.1],[401,238,-.975],
      [401,261,-.869],[402,280,-.826],[411,294,-.822],
      [423,304,-.893],[442,312,-.928],[459,319,-.978]
    ]
  },
  '耳后飞丝.R': {
    start:0,width:.794,path:[
      [267,219,-1.529],[266,243,-1.577],[255,266,-1.694],
      [232,285,-1.85],[204,297,-1.964],[183,310,-2.031],
      [177,324,-2.042],[183,340,-1.911],[196,355,-1.818]
    ]
  },
  '耳后垂丝.R': {
    start:0,width:.754,path:[
      [270,232,-1.48],[266,257,-1.535],[248,279,-1.61],
      [225,299,-1.683],[201,313,-1.734],[178,337,-1.81],
      [159,354,-1.911],[141,364,-2.041],[126,367,-2.145]
    ]
  },
  '颈侧弧.R': {
    start:.1,path:[
      [335,241,-1.92],[333,264,-1.878],[323,285,-1.831],
      [309,301,-1.741],[294,309,-1.694],[277,308,-1.664],
      [259,304,-1.617],[244,311,-1.601]
    ]
  },
  '颈侧弧.L': {
    start:.1,path:[
      [385,226,-1.85],[389,247,-1.727],[390,268,-1.603],
      [391,283,-1.474],[399,302,-1.378],[413,309,-1.249],
      [427,306,-1.15],[443,307,-1.024]
    ]
  },
  // Back layers. The inner two locks turn behind the waist. Their tips
  // stay much closer to the dress than the loose curls along the outside.
  '后颈短卷.R': {
    depth:[0.495,[-22,-10],[-283,-125],[-505,-228],[-450,-235],[-337,-235],[-275,-279],[-295,-382],[-394,-513],[-527,-540]],
    ribbon:true,start:.28,width:1.12,path:[
      [325,230,-1.989],[321,266,-1.885],[299,303,-1.802],
      [274,351,-1.888],[263,401,-1.867],[245,448,-1.928],
      [224,488,-2.036],[198,530,-2.151],[163,566,-2.227],
      [126,596,-2.211],[101,614,-2.155],[86,636,-2.022]
    ]
  },
  '后侧长卷.R': {
    depth:[0.31,[19,-3],[25,-40],[-182,-76],[-344,-73],[-353,-51],[-358,-39],[-328,-106],[-228,-122],[-138,-113]],
    ribbon:true,start:.244,width:1.115,path:[
      [290,228,-1.81],[289,275,-1.714],[275,322,-1.656],
      [246,379,-1.468],[229,418,-1.559],[206,459,-1.716],
      [186,507,-1.95],[164,547,-2.169],[127,583,-2.323],
      [83,602,-2.418],[68,620,-2.357],[65,638,-2.259],[78,648,-2.185]
    ]
  },
  '耳后侧卷.R': {
    depth:[0.33,[-21,2],[-247,18],[-425,23],[-346,-47],[-283,-104],[-197,-104],[-117,-76],[-61,-49],[-22,-27]],
    ribbon:true,start:.205,width:.824,path:[
      [268,229,-1.51],[258,275,-1.593],[238,313,-1.695],
      [218,359,-1.852],[206,401,-1.957],[180,444,-2.076],
      [151,476,-2.127],[116,506,-2.304],[93,541,-2.496],
      [79,581,-2.694],[62,598,-2.783],[42,604,-2.814],[29,601,-2.787]
    ]
  },
  '肩胛垂卷.R': {
    depth:[0,[-2,-1],[-50,-19],[-110,-40],[-173,-59],[-174,-61],[-119,-46],[-70,-31],[-36,-18],[-12,-9]],
    start:0,width:0.66,path:[
      [245,367,-1.506],[256,392,-1.583],[275,419,-1.608],
      [286,447,-1.654],[292,475,-1.741],[288,508,-1.792],
      [272,539,-1.791],[250,567,-1.712],[225,588,-1.639],
      [198,605,-1.525]
    ]
  },
  '肩胛垂卷.L': {
    depth:[0,[2,3],[24,4],[42,-16],[42,-58],[24,-60],[5,-66],[-5,-52],[-8,-33],[-8,-18]],
    start:0,width:0.372,path:[
      [393,311,-1.206],[419,331,-1.114],[442,349,-0.974],
      [455,379,-0.918],[461,412,-0.963],[469,451,-1.062],
      [483,489,-1.19],[495,517,-1.288],[507,538,-1.388],
      [524,553,-1.434]
    ]
  },
  '背侧内浪.R': {
    ribbon:true,start:0,width:.86,path:[
      [292,223,-1.392],[277,255,-1.4],[255,294,-1.472],
      [242,341,-1.459],[239,391,-1.49],[227,443,-1.541],
      [210,469,-1.611],[191,477,-1.731]
    ]
  },
  '背侧内浪.L': {
    ribbon:true,start:0,width:.78,path:[
      [393,201,-1.319],[410,257,-1.241],[399,301,-1.196],
      [398,348,-1.059],[407,391,-1.059],[423,434,-1.162],
      [441,456,-1.286],[447,479,-1.357]
    ]
  },
  '腕侧飞丝.R': {
    start:0,width:.732,path:[
      [107,536,-2.311],[92,547,-2.404],[74,555,-2.449],
      [55,565,-2.508],[45,579,-2.487],[42,594,-2.422],
      [48,609,-2.363],[59,613,-2.316]
    ]
  },
  '腕侧飞丝.L': {
    start:0,width:.749,path:[
      [596,564,-1.549],[605,575,-1.628],[620,597,-1.656],
      [622,616,-1.687],[616,632,-1.734],[612,648,-1.808],
      [618,655,-1.899],[629,654,-1.948]
    ]
  },
  '肩后里层.R': {
    depth:[0.38,[7,6],[27,27],[26,26],[18,18],[12,12],[10,9],[11,9],[16,13],[23,18]],
    start:0,width:.914,path:[
      [309,227,-1.331],[300,265,-1.365],[282,299,-1.409],
      [268,335,-1.36],[260,373,-1.314],[245,409,-1.267],
      [225,441,-1.294],[202,469,-1.385],[176,500,-1.468],
      [152,530,-1.597],[135,554,-1.718],[111,578,-1.79],
      [86,598,-1.895],[77,617,-2.009],[88,631,-2.161]
    ]
  },
  '肩后中层.R': {
    depth:[0.17,[-13,-10],[0,-7],[244,131],[241,229],[130,235],[5,212],[-73,244],[-54,244],[-31,152]],
    start:.066,width:.868,path:[
      [277,234,-1.492],[267,272,-1.514],[243,313,-1.553],
      [229,352,-1.561],[211,407,-1.579],[179,442,-1.697],
      [147,461,-1.811],[128,484,-1.978],[112,509,-2.142],
      [99,537,-2.266],[95,560,-2.373],[86,584,-2.488],
      [72,605,-2.566],[65,625,-2.486],[66,637,-2.35]
    ]
  },
  '后颈短卷.L': {
    depth:[0.495,[-21,-17],[-219,-85],[-372,-97],[-328,-102],[-230,-117],[-157,-152],[-125,-201],[-130,-210],[-156,-185]],
    ribbon:true,start:.303,width:1.074,path:[
      [394,219,-1.89],[404,264,-1.781],[405,307,-1.666],
      [393,354,-1.538],[383,402,-1.413],[384,446,-1.38],
      [397,486,-1.442],[424,521,-1.582],[466,554,-1.691],
      [503,582,-1.77],[520,610,-1.676],[515,631,-1.568]
    ]
  },
  '后侧长卷.L': {
    depth:[0.31,[-1,0],[-15,-3],[-19,4],[-55,-56],[-136,-157],[-244,-272],[-262,-281],[-201,-215],[-136,-144]],
    ribbon:true,start:.223,width:1.14,path:[
      [407,173,-1.71],[418,221,-1.6],[416,267,-1.486],
      [418,317,-1.213],[414,361,-1.124],[413,409,-1.058],
      [428,457,-1.127],[451,499,-1.214],[482,535,-1.307],
      [516,564,-1.474],[536,596,-1.508],[541,618,-1.522],
      [533,633,-1.494],[516,636,-1.429]
    ]
  },
  '耳后侧卷.L': {
    depth:[0.33,[-19,-3],[-217,-54],[-367,-110],[-283,-159],[-185,-162],[-109,-126],[-60,-83],[-31,-49],[-12,-24]],
    ribbon:true,start:.194,width:.83,path:[
      [422,168,-1.342],[435,216,-1.219],[450,260,-1.211],
      [474,301,-1.279],[505,336,-1.411],[546,374,-1.566],
      [587,413,-1.774],[617,448,-1.916],[633,489,-2.114],
      [630,525,-2.247],[609,556,-2.329],[582,569,-2.352],
      [560,568,-2.285],[541,555,-2.131]
    ]
  },
  '肩后里层.L': {
    depth:[0.38,[2,0],[6,1],[6,1],[4,1],[4,2],[5,3],[8,4],[9,4],[9,4]],
    start:0,width:1.092,path:[
      [390,199,-1.245],[408,237,-1.098],[422,271,-.898],
      [433,308,-.802],[451,345,-.741],[463,385,-.732],
      [477,425,-.794],[495,465,-.916],[508,505,-1.098],
      [539,543,-1.173],[578,566,-1.219],[603,594,-1.283],
      [605,623,-1.321],[590,649,-1.269],[564,659,-1.146]
    ]
  },
  '肩后中层.L': {
    depth:[0.17,[13,13],[121,130],[163,181],[117,159],[62,151],[25,181],[34,244],[95,244],[151,208]],
    start:.069,width:1.047,path:[
      [424,184,-1.366],[436,226,-1.298],[446,262,-1.252],
      [462,305,-1.168],[484,343,-1.089],[513,383,-1.131],
      [537,424,-1.325],[553,461,-1.514],[558,492,-1.681],
      [554,516,-1.801],[550,535,-1.91],[554,550,-2.019],
      [565,557,-2.118],[582,553,-2.167],[596,540,-2.212]
    ]
  },
  // The strands on the cheek side lift over the elbow, then fold into
  // the lower wave. Their roots follow the inner curtains above.
  '肩外蓝卷.R': {
    start:0,width:.923,path:[
      [268,252,-1.513],[250,285,-1.521],[224,317,-1.578],
      [191,345,-1.726],[159,360,-1.916],[125,368,-2.093],
      [104,380,-2.233],[89,401,-2.347],[88,421,-2.402],
      [102,438,-2.397],[115,439,-2.343],[124,435,-2.259]
    ]
  },
  '肩下一绺.R': {
    start:0,width:.802,path:[
      [209,331,-1.654],[189,351,-1.721],[167,364,-1.821],
      [149,385,-1.966],[142,403,-2.031],[145,418,-2.067],
      [157,426,-2.09],[169,425,-2.076],[176,417,-2.026]
    ]
  },
  '肩上翘丝.R': {
    start:0,width:.856,path:[
      [170,356,-1.856],[153,360,-1.922],[135,355,-2.009],
      [122,345,-2.094],[120,332,-2.126],[124,324,-2.122],[134,322,-2.096]
    ]
  },
  '肩外弧丝.R': {
    start:0,width:.669,path:[
      [158,360,-1.929],[135,361,-2.114],[115,357,-2.237],
      [95,357,-2.356],[80,369,-2.446],[76,386,-2.512],
      [77,407,-2.561],[84,426,-2.598],[99,436,-2.611]
    ]
  },
  '肘上翘梢.R': {
    start:0,width:.818,path:[
      [209,394,-1.947],[190,420,-2.014],[168,443,-2.132],
      [142,453,-2.272],[124,469,-2.361],[117,484,-2.427],
      [115,497,-2.453],[123,499,-2.442],[129,492,-2.409]
    ]
  },
  '肘下细卷.R': {
    start:0,width:.754,path:[
      [191,345,-1.726],[174,366,-1.909],[150,382,-2.041],
      [132,397,-2.121],[119,417,-2.215],[119,434,-2.28],
      [129,444,-2.306],[147,449,-2.307]
    ]
  },
  '外侧大卷.R': {
    depth:[0,[-294,-87],[-42,-119],[147,-43],[234,62],[287,165],[390,230],[304,184],[200,128],[112,80]],
    start:0,width:.941,path:[
      [214,396,-1.578],[190,433,-1.741],[151,453,-1.889],
      [101,459,-2.143],[66,479,-2.344],[61,507,-2.51],
      [79,546,-2.618],[78,578,-2.678],[60,598,-2.681],
      [33,600,-2.645],[14,588,-2.601],[14,571,-2.56],[24,559,-2.514]
    ]
  },
  '中段飞丝.R': {
    start:0,width:.75,path:[
      [168,447,-1.862],[138,453,-2.044],[108,459,-2.205],
      [77,466,-2.367],[54,478,-2.469],[40,497,-2.558],
      [35,520,-2.636],[42,540,-2.671],[63,553,-2.678]
    ]
  },
  '外侧弧丝.R': {
    start:0,width:.743,path:[
      [139,454,-1.936],[110,446,-2.105],[86,439,-2.279],
      [64,443,-2.435],[47,456,-2.528],[44,470,-2.569],[48,483,-2.527]
    ]
  },
  '下段飞丝.R': {
    start:0,width:.724,path:[
      [98,460,-2.166],[69,483,-2.476],[55,506,-2.714],
      [55,526,-2.799],[65,551,-2.847],[70,571,-2.858],
      [61,586,-2.851],[47,588,-2.834],[43,578,-2.762],[50,570,-2.676]
    ]
  },
  '外层回钩.R': {
    start:0,width:.604,path:[
      [114,505,-2.107],[102,523,-2.257],[99,542,-2.346],
      [106,554,-2.379],[117,556,-2.336],[126,551,-2.21],[130,542,-2.08]
    ]
  },
  '后端垂弧.R': {
    start:0,width:.847,path:[
      [96,543,-2.281],[91,565,-2.403],[76,585,-2.521],
      [54,599,-2.622],[35,600,-2.689],[20,594,-2.754],[17,585,-2.753]
    ]
  },
  '外卷底层.R': {
    depth:[0,[2,6],[51,44],[107,25],[173,34],[232,71],[196,98],[116,75],[40,40],[-29,7]],
    start:0,width:.671,path:[
      [183,445,-1.697],[160,458,-1.843],[136,473,-1.942],
      [125,491,-2.079],[117,507,-2.246],[114,523,-2.369],
      [119,533,-2.409],[128,536,-2.342],[136,533,-2.226]
    ]
  },
  // Loose ends below the hand, with a second, more distant plane of hair.
  '肘上翘梢.L': {
    start:0,width:.789,path:[
      [505,336,-1.411],[524,370,-1.535],[552,403,-1.707],
      [577,437,-1.854],[587,474,-1.927],[583,506,-1.983],
      [572,520,-2.008],[557,519,-2.003],[553,510,-1.956]
    ]
  },
  '肘下细卷.L': {
    start:0,width:.789,path:[
      [527,354,-1.486],[555,374,-1.544],[581,382,-1.596],
      [606,390,-1.646],[625,408,-1.709],[634,427,-1.83],[631,450,-1.95]
    ]
  },
  '外卷底层.L': {
    depth:[0,[1,8],[28,86],[64,129],[111,134],[164,127],[189,115],[120,80],[44,52],[-6,46]],
    start:0,width:.848,path:[
      [565,393,-1.642],[595,417,-1.758],[620,448,-1.983],
      [638,479,-2.097],[641,507,-2.212],[635,531,-2.284],
      [611,551,-2.31],[596,560,-2.304],[583,562,-2.272],
      [570,566,-2.216],[564,577,-2.124],[563,591,-2.057],[567,605,-2.029]
    ]
  },
  '中段飞丝.L': {
    start:0,width:.692,path:[
      [594,407,-1.805],[620,413,-1.919],[642,425,-2.055],
      [655,444,-2.198],[658,465,-2.321],[653,481,-2.412],
      [642,495,-2.529],[625,507,-2.564]
    ]
  },
  '下段飞丝.L': {
    start:0,width:.59,path:[
      [610,435,-1.879],[633,452,-2.012],[651,475,-2.183],
      [659,501,-2.314],[658,525,-2.393],[649,544,-2.401],
      [633,553,-2.372],[617,546,-2.315]
    ]
  },
  '外层回钩.L': {
    start:0,width:.718,path:[
      [632,502,-2.203],[630,525,-2.217],[637,548,-2.222],
      [645,568,-2.204],[643,583,-2.149],[630,591,-2.137],
      [620,586,-2.11]
    ]
  },
  '后端垂弧.L': {
    start:0,width:.816,path:[
      [586,559,-1.334],[604,582,-1.433],[614,606,-1.506],
      [611,629,-1.582],[601,645,-1.631],[598,658,-1.643],
      [604,667,-1.602],[613,666,-1.53]
    ]
  },
  // One arc lifts over the extended index finger. The lower sweep turns
  // back under the palm, with two narrow filaments behind the opening.
  '肩外粉卷.L': {
    start:0,path:[
      [427,196,-1.218],[437,231,-1.075],[452,260,-1.033],
      [472,285,-1.065],[496,308,-1.182],[526,329,-1.326],
      [550,331,-1.383],[572,321,-1.549],[592,315,-1.707],
      [615,321,-1.776],[626,342,-1.729],[622,356,-1.628],[608,357,-1.55]
    ]
  },
  '肩外细丝.L': {
    start:0,path:[
      [501,312,-1.192],[534,325,-1.31],[560,319,-1.521],
      [584,311,-1.609],[611,314,-1.781],[620,329,-1.843],
      [618,345,-1.887],[612,352,-1.849]
    ]
  },
  '肩下挑梢.L': {
    start:0,width:1.05,path:[
      [448,265,-.894],[465,299,-.874],[493,328,-.992],
      [517,346,-1.167],[540,371,-1.333],[576,393,-1.503],
      [595,404,-1.688],[614,413,-1.788],[633,412,-1.868],
      [646,402,-1.9],[651,391,-1.911],[648,384,-1.909]
    ]
  },
  '耳后飞丝.L': {
    start:.062,width:.758,path:[
      [424,187,-1.349],[448,210,-1.547],[475,232,-1.749],
      [484,251,-1.908],[473,266,-1.924],[456,264,-1.869]
    ]
  },
  '耳后翘丝.L': {
    start:0,width:.82,path:[
      [426,196,-1.352],[450,230,-1.419],[472,246,-1.464],
      [500,263,-1.533],[515,281,-1.615],[512,299,-1.716],[496,311,-1.746]
    ]
  },
  '肩后细丝.L': {
    start:0,width:.83,path:[
      [451,249,-1.267],[477,270,-1.267],[499,282,-1.231],
      [537,291,-1.311],[555,304,-1.454],[566,319,-1.53],[561,331,-1.572]
    ]
  }
}

// Full-weight head transform in illustration.ts with zero trailing rotation.
// Convert guides to the hair mesh once, without depending on a live camera.
const origin=new T.Vector3(.04671,-.0418,-.82571)
const inverse=new T.Quaternion().setFromEuler(new T.Euler(-.132,-.084,.338,'ZYX')).invert()
const smooth=T.MathUtils.smoothstep

function along(track:Guide,v:number){
  const t=clamp((v-track.start)/(1-track.start)),path=track.path
  return new T.Vector3((sample(path,t,0)-335)/90,(191-sample(path,t,1))/90,sample(path,t,2))
    .sub(origin).applyQuaternion(inverse)
}

// A loose tip springs from a ring *inside* another lock. Keeping the
// same ring in both poses also keeps their roots together at every
// intermediate weight. Parents precede children when a tip forks twice.
const forks:[string,string,number,number][]=[
  ['肘上翘梢.R','肩后中层.R',.303,.359],
  ['肩外弧丝.R','肩外蓝卷.R',.407,.361],
  ['外层回钩.R','耳后侧卷.R',.643,.464],
  ['后端垂弧.R','外层回钩.R',.313,.293],
  ['外侧弧丝.R','外侧大卷.R',.155,.392],
  ['中段飞丝.R','耳后侧卷.R',.541,.25],
  ['肘下细卷.L','耳后侧卷.L',.47,.351],
  ['腕侧飞丝.L','肩后中层.L',.606,.353],
  ['腕侧飞丝.R','肩后中层.R',.606,.353],
  ['背侧内浪.L','后颈内衬.L',.084,.199],
  ['背侧内浪.R','后颈内衬.R',.084,.199],
  ['肩胛垂卷.R','背侧内浪.R',.28,.21],
  ['肩胛垂卷.L','背侧内浪.L',.28,.21],
  ['肩后细丝.L','肩后中层.L',.193,.392],
  ['肘上翘梢.L','耳后侧卷.L',.429,.369],
  ['外卷底层.L','耳后侧卷.L',.489,.263],
  ['外层回钩.L','外卷底层.L',.287,.413],
  ['后端垂弧.L','肩后里层.L',.761,.523]
]

type Ring={a:number,limit:number,step:number}
function joinRoots(g:T.BufferGeometry,rings:Map<string,Ring>,delta:T.BufferAttribute){
  const {position:pos,uv}=g.attributes
  const q=new T.Vector3()
  for(const [id,key,t,span] of forks){
    const tip=rings.get(id),parent=rings.get(key)
    if(!tip||!parent)throw new Error('Missing fork '+id+' / '+key)
    const k=Math.round(t*((parent.limit-parent.a)/parent.step-1))
    const first=parent.a+k*parent.step
    for(const attr of [pos,delta]){
      const d=new T.Vector3()
      for(let i=0;i<parent.step-1;i++)d.add(q.fromBufferAttribute(attr,first+i))
      d.divideScalar(parent.step-1).sub(q.fromBufferAttribute(attr,tip.a))
      for(let i=tip.a;i<tip.limit&&uv.getY(i)<span;i++){
        q.fromBufferAttribute(attr,i).addScaledVector(d,1-smooth(uv.getY(i),0,span))
        attr.setXYZ(i,q.x,q.y,q.z)
      }
    }
  }
  g.computeVertexNormals()
}

// Called once when authoring the loose locks and relative shape key.
// UVs, the head cap and the transforms of the star mounts stay in place.
export function illustrationHair(g:T.BufferGeometry,sections:[number,number,string][]):T.BufferAttribute{
  const {position:pos,uv}=g.attributes
  const result=new T.BufferAttribute(new Float32Array(pos.count*3),3)
  const point=(i:number)=>new T.Vector3().fromBufferAttribute(pos,i)
  // Every dynamic section has exactly one guide. The short highlights
  // above the rear part have UV.v >= 2 and stay attached to the scalp.
  if(!sections?.length)throw new Error('Missing hair sections')
  const used=new Set<string>(),rings=new Map<string,Ring>()
  let cursor=0
  for(const [a,limit,id] of sections){
    if(!id||used.has(id)||a!==cursor||limit<=a||limit>uv.count)throw new Error('Invalid hair section '+id)
    used.add(id)
    cursor=limit
    if(uv.getY(a)>=2)continue
    const key=id.replace(/^细丝 · /,'')
    const track=guides[key]
    if(!track?.path)throw new Error('Missing hair guide '+id)
    let step=1
    while(a+step<limit&&uv.getY(a+step)===0)step++
    if(step<3||(limit-a)%step||uv.getY(limit-1)!==1)throw new Error('Invalid hair rings '+id)
    rings.set(id,{a,limit,step})
    // The last vertex repeats the first at the seam. Count it only once.
    const frames:T.Vector3[]=[],targets:T.Vector3[]=[]
    for(let start=a;start<limit;start+=step){
      const p=new T.Vector3()
      for(let i=0;i<step-1;i++)p.add(point(start+i))
      p.divideScalar(step-1)
      const t=uv.getY(start),w=track.start===0?1:smooth(t,track.start-.058,track.start+.093)
      frames.push(p)
      targets.push(p.clone().lerp(along(track,t),w))
    }
    const turn=new T.Quaternion(),q=new T.Vector3(),bend=new T.Quaternion()
    const pose=new T.Quaternion(),open=new T.Quaternion()
    const front=new T.Vector3(0,0,1).applyQuaternion(inverse),side=new T.Vector3()
    const tangent=(pts:T.Vector3[],k:number)=>new T.Vector3().subVectors(
      pts[Math.min(pts.length-1,k+1)],pts[Math.max(k-1,0)]).normalize()
    for(let k=0;k<frames.length;k++){
      // Transport the previous frame along both splines. Aligning the axes
      // independently at each ring can flip the strand at a tight return.
      if(k===0)turn.setFromUnitVectors(tangent(frames,0),tangent(targets,0))
      else {
        turn.premultiply(bend.setFromUnitVectors(tangent(targets,k-1),tangent(targets,k)))
        turn.multiply(bend.setFromUnitVectors(tangent(frames,k),tangent(frames,k-1)))
      }
      const first=a+k*step,t=uv.getY(first),tip=smooth(t,.79,.984)
      const width=1+((track.width??1)-1)*smooth(t,track.start,track.start+.1)-.29*tip
      pose.copy(turn)
      // The broad ribbons are lofted from two different edge curves. Around
      // the shoulder open the upper edge to prevent twisting into a cord.
      if(track.ribbon&&t>.29&&t<.86){
        const spread=.672*smooth(t,.29,.473)*(1-smooth(t,.635,.86))
        side.crossVectors(tangent(targets,k),front).normalize().multiplyScalar(key.endsWith('.L')?1:-1)
        q.fromBufferAttribute(pos,first).sub(frames[k]).applyQuaternion(turn).normalize()
        open.setFromUnitVectors(q,side)
        pose.premultiply(open.slerp(bend.identity(),1-spread))
      }
      for(let i=first;i<first+step;i++){
        const p=point(i)
        q.copy(p).sub(frames[k]).applyQuaternion(pose).multiplyScalar(width)
          .add(targets[k]).sub(p)
        result.setXYZ(i,q.x,q.y,q.z)
      }
    }
  }
  if(cursor!==pos.count)throw new Error('Incomplete hair sections')
  for(const id of Object.keys(guides)){
    if(!rings.has(id))throw new Error('Unused hair guide '+id)
  }
  // Shape the broad curls in depth, then attach the narrow forks.
  // Each guide starts at a fraction of the length. Subsequent pairs give
  // the displacement of each ring in the rest and pointing poses, × 1000.
  // This leaves the front silhouette and the painted pattern intact.
  for(const [id,{a,limit,step}] of rings){
    const curve=guides[id.replace(/^细丝 · /,'')].depth
    if(!curve)continue
    const [start,...knots]=curve
    for(let row=a;row<limit;row+=step){
      const t=uv.getY(row)
      if(t<=start)continue
      const blend=smooth(t,start,start+(start===0?.144:.097))
      const v=(t-start)/(1-start)
      const home=sample(knots,v,0)/1000
      const reach=sample(knots,v,1)/1000
      let centre=0,shift=0
      for(let i=row;i<row+step-1;i++){
        centre+=pos.getZ(i)
        shift+=result.getZ(i)
      }
      centre/=step-1
      shift/=step-1
      for(let i=row;i<row+step;i++){
        const z=pos.getZ(i),dz=result.getZ(i)
        pos.setZ(i,z+blend*(home+0.29*(centre-z)))
        result.setZ(i,dz+blend*(reach-home+0.29*(shift-dz)))
      }
    }
  }
  joinRoots(g,rings,result)
  return result
}
