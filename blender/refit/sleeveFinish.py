"""Dress the cleaned sleeve cut in the same frame as pcSleeves.unwrap."""
import numpy as np
from ornament import divide, star

def finish(layers):
    (p,t,c),lining=layers
    x,s,z=p.T
    r=np.hypot(x,z)
    a=np.arctan2(x,z)
    # The scalloped cuff has a pale insert facing the palm. Keep the
    # embroidered row level while its lower edge follows the flounce.
    h=s+.055*np.sin(a-.35)+.03*np.cos(2*a)
    h+=.043*np.cos(a*4+.32)*np.clip((s-.65)/.42,0,1)
    h+=.39*np.exp(-((a-.13)/.54)**4)*np.clip((s-.72)/.43,0,1)
    h-=.136*np.clip(-np.cos(a),0,1)*np.clip((s-.38)/.64,0,1)
    h=np.where(s<-.2,s-.07*np.sin(a)**2,h)
    # Follow the flared rim without projecting texture marks down a fold.
    h-=.084*np.clip((r-.31)/.16,0,1)*np.clip((-s-.7)/.32,0,1)
    h-=.2*np.clip((.334-r)/.088,0,1)*np.clip(1-abs(s+.62)/.33,0,1)
    gold=[244,200,126];navy=[65,47,112];violet=[148,99,206]
    pale=[242,231,253];dark=[46,34,92]
    steps=[(-1.182,violet),(-1.164,gold),(-1.02,[170,127,224]),(-1.006,[255,221,150]),
           (-.673,pale),(-.657,gold),(.566,navy),(.582,violet),(.611,dark),(.64,gold),
           (.677,navy),(.692,[255,226,159]),(1.075,[83,61,134]),(1.093,[182,145,225]),
           (1.148,dark),(1.169,gold),(1.215,violet),(1.24,[198,160,242])]
    pieces=divide(p,t,h,[k for k,_ in steps])
    out=[]
    for (xyz,faces),color in zip(pieces,[c for _,c in steps]+[pale]):
        u,d,v=xyz.T
        a=np.arctan2(u,v)
        lum=.98+.086*np.cos(3*a-d*1.4)+.032*np.cos(a*9+d)
        if color==pale:lum=.962+.036*np.cos(8*a+.4*d)
        if color==gold:lum=.98+.09*np.sin(3*a+d)
        out.append((xyz,faces,lum[:,None]*color))
    out.append(lining)
    # Folded rims face opposite directions. Seat the brooch backs into the
    # ridge itself and include every facet in the deforming sleeve pattern.
    for phi,level,radius,size,tone in [(162,-.438,.52,.143,'ice'),(32,-.51,.456,.119,'gold'),
                                        (32,-.322,.401,.056,'ice')]:
        a=np.radians(phi)
        out.append(star([radius*np.sin(a),level,radius*np.cos(a)],[-np.cos(a),0,np.sin(a)],
                        [0,-1,0],size,1.16*size,.059,tone))
    return out
