"""Hajimi pose-space body refinement. Read the fitted master before base_only.

Keep every point, loop, group and original donor UV. Distances below use
Hajimi character space (+Y up, +Z anterior), in units of fourteen cm.
"""
import bpy
import numpy as np
from model_data import C, CI, attr_values, set_points, transform
from hd_sections import transfer


def _smooth(x, lo, hi):
    t = np.clip((x-lo)/(hi-lo),0.,1.)
    return t*t*(3-2*t)


def _bell(v,w):
    return np.exp(-np.square(v/w))


def _area(uv):
    a,b,c = uv.astype(float).transpose(1,0,2)
    u,v = b-a,c-a
    return u[:,0]*v[:,1]-u[:,1]*v[:,0]


def _patch_uv(points,faces):
    """Cut islands in a temporary object, never entering edit mode on Body."""
    idx,local = np.unique(faces,return_inverse=True)
    local = local.reshape(-1,3)
    scene = bpy.context.scene
    layer = bpy.context.view_layer
    active,selected = layer.objects.active, list(bpy.context.selected_objects)
    geo = bpy.data.meshes.new('Hajimi · Unwrap')
    tmp = bpy.data.objects.new(geo.name,geo)
    try:
        scene.collection.objects.link(tmp)
        geo.from_pydata(points[idx].tolist(),[],local.tolist())
        geo.update()
        geo.uv_layers.new(name='HD')
        for obj in selected:
            obj.select_set(False)
        tmp.select_set(True)
        layer.objects.active = tmp
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.mesh.select_all(action='SELECT')
        bpy.ops.uv.smart_project(angle_limit=1.05,island_margin=.006,
                                 margin_method='FRACTION',area_weight=.4)
        bpy.ops.object.mode_set(mode='OBJECT')
        loops = np.empty(len(geo.loops),np.int32)
        geo.loops.foreach_get('vertex_index',loops)
        if not np.array_equal(loops,local.ravel()):
            raise RuntimeError('UV projection changed corner order')
        out = attr_values(geo.uv_layers.active.data,2,'uv').reshape(-1,3,2)
        # Keep orientation consistent with the source atlas (V down).
        out[:,:,1] = 1-out[:,:,1]
        return out
    finally:
        if tmp.mode=='EDIT':
            bpy.ops.object.mode_set(mode='OBJECT')
        bpy.data.objects.remove(tmp,do_unlink=True)
        bpy.data.meshes.remove(geo)
        for obj in selected:
            obj.select_set(True)
        layer.objects.active = active


def _atlas(geo,points,faces):
    uv = attr_values(geo.uv_layers['VRoid'].data,2,'uv').reshape(-1,3,2)
    # Include the wrist bridge. Its non-zero triangles touching (0,0)
    # currently run diagonally across unrelated portions of the donor atlas.
    invalid = np.abs(_area(uv))<1.e-12
    need = invalid | np.all(uv==0,axis=2).any(axis=1)
    used = (uv[:,:,0].max(1)>.26)&(uv[:,:,0].min(1)<.74)&(uv[:,:,1].max(1)>.786)
    if (used&~need).any():
        raise RuntimeError('The atlas panel is occupied')
    right = points[faces,0].mean(1)<0
    for mask,x in ((right,.29),(~right,.51)):
        sel = need&mask
        uv[sel] = _patch_uv(points,faces[sel])*.20+[x,.792]
    if not np.isfinite(uv).all() or (_area(uv)>=-1.e-12).any():
        raise RuntimeError('Collapsed or flipped HD chart')
    # TEXCOORD_0 and Blender's active UV should always be the same chart.
    # Move the original VRoid map to a second layer without changing it.
    if len(geo.uv_layers)!=1:
        raise RuntimeError('Expected the fitted master with a single VRoid atlas')
    geo.uv_layers[0].name='Hajimi HD'
    geo.uv_layers.new(name='VRoid',do_init=True)
    dst = geo.uv_layers['Hajimi HD']
    set_points(dst.data,uv,'uv')
    geo.uv_layers.active = dst
    dst.active_render = True
    print('HD UV:',invalid.sum(),'zero-area faces and',need.sum()-invalid.sum(),
          'wrist triangles re-unwrapped.',flush=True)


def _sculpt(p,faces):
    side = np.sign(p[:,0])
    x,d,z = np.abs(p[:,0]),-p[:,1],p[:,2]
    bell,ramp = _bell,_smooth
    # Cross-sections from Studio with landmark length and girth constrained
    # to this model. Refine local forms that are very small in a full shot.
    delta = transfer(p,faces)
    dx,dy,dz = delta.T
    # The patella and medial quadriceps lie at different heights. The
    # shallow depression underneath separates the patella from the shin.
    k = x-.47
    front = ramp(z,.19,.36)
    back = 1-ramp(z,-.07,.075)
    dz += front*(.039*bell(k,.145)*bell(d-6.995,.177)
                 -.022*bell(k,.166)*bell(d-7.225,.074)
                 +.010*bell(k+.119,.084)*bell(d-6.68,.27)
                 -.011*bell(k-.165,.067)*bell(d-6.99,.23))
    dx += side*(.019*bell(k-.217,.105)*bell(d-7.012,.154)
                -.024*bell(k+.217,.098)*bell(d-6.728,.236)
                -.010*bell(k+.203,.118)*bell(d-7.034,.122))
    dz += back*bell(d-7.105,.165)*(.024*bell(k,.112)-.012*bell(abs(k)-.173,.056))
    # Asymmetric calf heads, tibial crest and offset ankle prominences.
    dz -= back*(.031*bell(d-7.99,.47)*bell(k+.067,.17)
                +.020*bell(d-7.856,.43)*bell(k-.19,.138))
    dz += .017*bell(d-8.246,.89)*bell(k+.009,.068)*ramp(z,.022,.151)
    ankle = bell(z+.098,.102)
    dx += side*ankle*(.036*bell(k-.154,.079)*bell(d-9.867,.139)
                     -.033*bell(k+.150,.083)*bell(d-9.742,.126))
    dx -= side*.020*bell(d-9.658,.377)*bell(z+.241,.085)*np.tanh(k/.061)
    # Keep the foot sole and the forefoot articulation exactly on the
    # original support plane.
    delta *= (1-ramp(d,10.045,10.29))[:,None]

    # Clavicle arcs span the chest to the acromion; a small depression at
    # the throat and the scapular ridge keep the shoulders readable in turn.
    line = 1.386-.155*x+.043*np.sin(5.47*x)
    neck = ramp(x,.018,.146)*(1-ramp(x,.745,.962))
    dz += ramp(z,.084,.283)*(
            neck*(.031*bell(d-line,.061)-.017*bell(d-line+.085,.085))
            -.022*bell(x,.104)*bell(d-1.313,.080)
            +.012*bell(x-(.147-.129*(d-.76)),.051)*bell(d-1.014,.27))
    dz -= (1-ramp(z,-.281,-.121))*(
            .033*bell(x-.51,.25)*bell(d-1.676,.314)
            -.016*bell(x,.087)*bell(d-1.814,.512))
    dx += side*(.033*bell(x-1.085,.182)*bell(d-1.585,.239)
                -.019*bell(x-1.198,.132)*bell(d-1.965,.22))
    dy += .023*bell(x-.872,.179)*bell(d-1.268,.108)
    # Rounded lower rib margin, light abdominal planes and lumbar curve.
    core = 1-ramp(x,.706,.89)
    dz += core*ramp(z,.13,.357)*(
            .016*bell(d-(2.52-.27*x),.112)*bell(x-.342,.234)
            +.015*bell(d-2.844,.348)*bell(x-.128,.103)
            -.009*bell(d-2.796,.36)*bell(x,.050)
            -.017*bell(d-2.917,.353)*bell(x-(.303+.116*(d-2.836)),.081)
            +.013*bell(d-3.422,.253)*bell(x,.311))
    dz += core*(1-ramp(z,-.345,-.216))*(
            .022*bell(x,.081)*bell(d-2.9,.808)
            -.012*bell(x-.162,.117)*bell(d-2.76,.616)
            +.016*bell(x-.304,.074)*bell(d-3.523,.113))
    dx += side*bell(x-.694,.16)*(.021*bell(d-3.447,.246)-.018*bell(d-2.848,.282))
    # Olecranon, brachioradialis and wrist styloids in bent-arm rest space.
    arm = ramp(x,.99,1.21)
    dz -= arm*bell(x-1.379,.139)*bell(z+.389,.126)*bell(d-2.905,.125)*.035
    dz -= arm*bell(x-1.389,.134)*bell(z+.019,.111)*bell(d-2.849,.069)*.022
    dx += side*.027*bell(x-1.642-.391*(d-3.13),.113)*bell(d-3.163,.309)
    dx += side*(.021*bell(x-2.017,.070)*bell(d-4.042,.092)*bell(z+.214,.087)
               -.013*bell(x-1.825,.076)*bell(d-4.098,.096)*bell(z+.017,.087))
    # Sculpt both states in exposed areas. Near the boot, sleeves, bodice
    # and fitted skirt preserve the garment interface, especially the cuff.
    knee = ramp(d,5.94,6.34)*(1-ramp(d,7.23,7.47))
    shoulder = ramp(x,.815,.981)*(1-ramp(d,1.54,1.838))
    arm_end = ramp(x,1.787,1.94)*ramp(d,3.946,4.074)
    collar = (1-ramp(x,.69,.908))*ramp(d,1.2,1.36)*(1-ramp(d,1.411,1.597))
    waist = core*ramp(d,2.421,2.651)*(1-ramp(d,2.967,3.091))
    fitted = delta*np.maximum.reduce([knee,shoulder*.67,arm_end*.66,collar*.51,waist*.59])[:,None]
    return fitted,delta


def _pose_keys(ob,base,p):
    """Use local bend, not global pose, so the corrections survive turns."""
    bell,ramp = _bell,_smooth
    d,z = -p[:,1],p[:,2]
    for s,side in ((1,'L'),(-1,'R')):
        x = p[:,0]*s
        k = x-.47
        knee = np.zeros_like(p)
        # Redistribute volume compressed by linear thigh/shin blending.
        knee[:,0] = s*.028*np.tanh(k/.153)*bell(k,.407)*bell(d-7.018,.24)
        knee[:,2] = bell(k,.236)*(.062*bell(d-7.05,.239)*ramp(z,.157,.422)
                           +.029*bell(d-7.02,.285)*(1-ramp(z,-.018,.134)))
        knee[:,1] = .021*bell(k,.205)*bell(d-6.954,.211)*ramp(z,.213,.445)
        # The back of the knee closes at the shin blend midpoint. Ease
        # the two sides of that fold apart before rotating the shin.
        c = d-.33*(z-.16)-7.115
        fold = ramp(x,.045,.27)*(1-ramp(x,.72,.97))*(1-ramp(z,-.035,.191))
        fold *= ramp(d,5.41,5.85)*(1-ramp(d,8.52,8.86))
        knee[:,1] -= .120*fold*np.tanh(c/.20)*bell(c,.54)
        knee[:,2] += .071*fold*bell(c,.60)
        hip = np.zeros_like(p)
        # Clear the inside of the seated fold while returning lateral
        # volume at the hip socket and supporting the posterior silhouette.
        hip[:,0] = s*.039*bell(x-.827,.19)*bell(d-4.264,.314)*bell(z,.39)
        hip[:,2] = -bell(k,.303)*(.059*bell(d-4.106,.292)*ramp(z,.072,.367)
                    +.041*bell(d-4.372,.286)*(1-ramp(z,-.385,-.071)))
        hip[:,1] = -.032*bell(k,.276)*bell(d-4.297,.218)*(1-ramp(z,-.291,.061))
        side_mask = (ramp(x,.041,.212)*(1-ramp(x,.968,1.137)))[:,None]
        hip *= side_mask
        knee *= side_mask
        # Parameterize by the original thigh-weight ramp in body_hips._bind.
        # At a right-angle bend the transition compresses as 1-2*z*dw/dd.
        # Spread the rows along the leg axis before skinning so the outline
        # does not reverse at the weight midpoint. Limit to the front fold.
        c = d+.27*z-4.19
        fold = ramp(x,.041,.19)*(1-ramp(x,.722,.97))*ramp(z,.135,.395)
        fold *= ramp(d,2.21,2.6)*(1-ramp(d,5.89,6.18))
        hip[:,1] -= .190*fold*np.tanh(c/.226)*bell(c,.66)
        hip[:,2] -= .072*fold*bell(c,.60)
        for name,vec,joint,lo,hi,sign in [('KneeFlex',knee,'shin',20,95,1),
                                           ('HipFlex',hip,'thigh',25,90,-1)]:
            key = ob.shape_key_add(name=name+'.'+side,from_mix=False)
            set_points(key.data,base+transform(vec,C,True))
            drv = key.driver_add('value').driver
            var = drv.variables.new()
            var.name='bend'
            var.type='TRANSFORMS'
            tar = var.targets[0]
            tar.id = ob.parent
            tar.bone_target = joint+'.'+side
            tar.transform_type = 'ROT_X'
            tar.transform_space = 'LOCAL_SPACE'
            tar.rotation_mode = 'SWING_TWIST_X'
            drv.expression = f'smoothstep({np.radians(lo):.8f},{np.radians(hi):.8f},{sign}*bend)'


def refine(body):
    geo = body.data
    keys = geo.shape_keys.key_blocks
    if 'KneeFlex.L' in keys or 'Hajimi HD' in geo.uv_layers:
        raise ValueError('Already refined')
    f = np.empty((len(geo.polygons),3),np.int32)
    geo.polygons.foreach_get('vertices',f.ravel())
    p = transform(attr_values(keys['自然体'].data,3,'co'),CI)
    _atlas(geo,p,f)
    fitted,natural = _sculpt(p,f)
    for key in keys:
        shift = natural if key.name=='自然体' else fitted
        set_points(key.data,attr_values(key.data,3,'co')+transform(shift,C,True))
    base = attr_values(keys[0].data,3,'co')
    set_points(geo.vertices,base)
    _pose_keys(body,base,p)
    body['hd_profile'] = 'Blender Studio Human Base Meshes v1.4.1, 65 sections x 24 angles, CC0'
    geo.update()
    bpy.context.view_layer.update()
    print('Studio HD, fitted and natural peak displacement in mm:',
          [round(np.linalg.norm(d,axis=1).max()*140,2) for d in (fitted,natural)],flush=True)
