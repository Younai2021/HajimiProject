// Same order as the numbered gesture catalogue, followed by five local responses.
export const gestures=[
  '歪头蹭手','仰头求摸','猫爪撒娇','捧脸摇晃','双手比心','求抱抱','害羞扭动','闭眼享受',
  '向前扑','轻拍屏幕','做鬼脸','叉腰挺胸','背手探头','开心小跳','横跳躲避','捂嘴偷笑',
  '抱胸扭头','跺脚','护耳','护尾','捂脸颊','后仰躲避','猫爪威吓','生闷气',
  '打喷嚏','揉鼻子','检查衣服','抱尾巴','猫咪洗脸','摇摆哼哼','蹲下发呆','竖耳转头',
  '击掌','展示衣袖','护发','揉额头','缩脚'
] as const
export type Gesture=typeof gestures[number]
