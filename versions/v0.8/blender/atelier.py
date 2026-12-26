"""Blender-only construction: articulated crystal drops and the hair switch."""
from math import pi, sin, cos
import bpy
from mathutils import Matrix, Vector
from model_data import C, SCALE, collection
from paint import base_material


def tint(code):
    rgb = [int(code[i:i+2],16)/255 for i in (0,2,4)]
    return [v/12.92 if v <= .04045 else ((v+.055)/1.055)**2.4 for v in rgb] + [1.]


def pigment(code):
    key = 'Jewel · '+code
    if key in bpy.data.materials:
        return bpy.data.materials[key]
    mat,tree,surface = base_material(key)
    surface.default_value = mat.diffuse_color = tint(code)
    return mat


def parent_to_bone(obj, rig, name):
    obj['hajimi_attachment'] = name
    obj.parent = rig
    obj.parent_type = 'BONE'
    obj.parent_bone = name
    rest = rig.data.bones[name]
    obj.matrix_parent_inverse = (rest.matrix_local @ Matrix.Translation((0,rest.length,0))).inverted()


def earrings(rig, owner):
    group = collection('04 · 星形耳坠',owner)
    for side, s in [('L',1),('R',-1)]:
        anchor = 'drop.'+side
        start = Vector((s*1.005,-.47,-.231))
        roll = Matrix.Rotation(.765*s,3,'Y')
        def point(x,y,z):
            return C @ (start + roll @ Vector((x*s,y,z)))
        # The wire is a real Bezier with a round bevel. Its spline, control
        # handles and the surrounding setting remain editable in the file.
        def wire(label, path, radius, color, loop=False):
            geo = bpy.data.curves.new(label+'.'+side,'CURVE')
            geo.dimensions = '3D'
            geo.resolution_u = 5
            geo.bevel_depth = radius*SCALE
            geo.bevel_resolution = 3
            geo.use_fill_caps = True
            spline = geo.splines.new('BEZIER')
            spline.bezier_points.add(len(path)-1)
            for key, pt in zip(spline.bezier_points,path):
                key.co = point(*pt)
                key.handle_left_type = key.handle_right_type = 'AUTO'
            spline.use_cyclic_u = loop
            geo.materials.append(pigment(color))
            ob = bpy.data.objects.new(label+'.'+side,geo)
            group.objects.link(ob)
            parent_to_bone(ob,rig,anchor)

        wire('Ear hook',[(0,.01,0),(.006,-.022,.012),(.009,-.047,.014)],.0081,'9f633c')
        wire('Jump ring',[(.009+.021*sin(k*pi/3),-.053+.024*cos(k*pi/3),.011)
                          for k in range(6)],.0068,'ffd582',True)
        center = (.01,-.175,.016)
        coords, faces, colors = [],[],[]
        def ring(r, depth):
            indices = []
            for i in range(8):
                mag = (.409 if i%2 else 1.)*r
                indices.append(len(coords))
                coords.append(point(center[0]+.101*sin(i*pi/4)*mag,center[1]+.126*cos(i*pi/4)*mag,
                                    center[2]+depth))
            return indices
        def polygon(ids, color):
            faces.append(ids if s==1 else list(reversed(ids)))
            colors.append(color)
        for f in (1,-1):
            rings = [ring(1.025,0),ring(1.012,f*.007),ring(.905,f*.014),ring(.84,f*.017)]
            tones = [['533657'],['ffedbc','f7c780','a05c56','ffe6ab','ae6956','ffeea7','f59564','fff8dd'],['6d4364']]
            for k, shades in enumerate(tones):
                a,b = rings[k:k+2]
                for i in range(8):
                    j=(i+1)%8
                    ids=[a[i],a[j],b[j],b[i]]
                    polygon(ids if f<0 else ids[::-1],shades[i%len(shades)])
            mids = len(coords)
            coords.append(point(center[0],center[1]+.004,center[2]+.052*f))
            palette = ['ffc0ff','e089df','ac80f8','8172dd','9df1ff','7ba6fb','fff8f6','ddd4ff']
            for i in range(8):
                ids=[mids,rings[-1][i],rings[-1][(i+1)%8]]
                polygon(ids if f<0 else ids[::-1],palette[i])
        geo = bpy.data.meshes.new('Aurora · '+side)
        geo.from_pydata(coords,[],faces)
        geo.update()
        palette = list(dict.fromkeys(colors))
        for color in palette:
            geo.materials.append(pigment(color))
        for poly,color in zip(geo.polygons,colors):
            poly.material_index = palette.index(color)
        ob = bpy.data.objects.new('Aurora · '+side,geo)
        group.objects.link(ob)
        parent_to_bone(ob,rig,anchor)


# The value of each dropdown entry is its atlas tile plus one. Zero lets the
# animated channel on the head bone take over. No add-on or text script runs
# when the master is opened in the Blender UI.
MOODS = [('Smile','微笑'),('Happy','开心'),('Wink','眨眼'),('Surprise','惊讶'),
         ('Shy','害羞'),('Closed','闭眼'),('Oh','轻声哦')]


def face_controls(rig, surfaces, skin_nodes, tiles, eyes, mouth):
    rig['Swept'] = False
    rig.id_properties_ui('Swept').update(description='Lift the fringe · 露额发型')
    options = [('AUTO','自动 · 跟随时间轴','随动作切换表情',0)]
    options.extend((name,label,label,tiles.index(name)+1) for name,label in MOODS)
    rig['Expression'] = 0
    rig.id_properties_ui('Expression').update(items=options,default=0,description='表情预设')
    for key in ('Look X','Look Y'):
        rig[key] = 0.
        rig.id_properties_ui(key).update(min=-1.,max=1.,default=0.)
    paths = {'swept':'["Swept"]','mood':'["Expression"]','lx':'["Look X"]','ly':'["Look Y"]'}
    paths.update(camscale='camera.data.ortho_scale')
    for name in ['tile','smile','round_lips','blink','down','up']:
        paths[name] = rig.pose.bones['head'].path_from_id()+'["'+name+'"]'

    def driven(o, path, expression, index=-1):
        driver = o.driver_add(path,index).driver
        driver.type = 'SCRIPTED'
        for key,source in paths.items():
            if key not in expression:
                continue
            var = driver.variables.new()
            var.name = key
            var.type = 'SINGLE_PROP'
            if key.startswith('cam'):
                var.targets[0].id_type = 'SCENE'
                var.targets[0].id = bpy.context.scene
            else:
                var.targets[0].id = rig
            var.targets[0].data_path = source
        driver.expression = expression

    index = '(mood-1 if mood else tile)'
    for face_nodes in skin_nodes:
        offset = face_nodes.nodes['Expression'].inputs[2]
        driven(offset,'default_value',f'({index}%4)*0.25',0)
        driven(offset,'default_value',f'(7-floor({index}/4))*0.125-0.5*swept',1)
    happy,oh,surprise = (tiles.index(key)+1 for key in ['Happy','Oh','Surprise'])
    wink,closed,shy = (tiles.index(key)+1 for key in ['Wink','Closed','Shy'])
    # A single set of controls drives the skin, the upper arch and tongue.
    # The automatic track has a softer greeting than the full happy pose.
    lip_channels = {
        '露齿': f'(mood=={happy}) if mood else smile',
        '圆唇': f'(mood=={oh})+0.64*(mood=={surprise}) if mood else round_lips',
        '招呼': '0 if mood else min(1,smile/0.76)',
        '惊讶': f'mood=={surprise}',
        '含羞': f'mood=={shy}',
        '俯唇': 'down'
    }
    for ob in [surfaces['Face'],*mouth.values()]:
        lip = ob.data.shape_keys.key_blocks
        for key,expr in lip_channels.items():
            if key in lip:
                driven(lip[key],'value',expr)
    # Detail cameras exclude the stage decoration. No camera drives a transform.
    driven(surfaces['Stars'],'hide_render',f'camscale<{8.1*SCALE}')
    for pid,ob in eyes.items():
        if not ob.data.shape_keys:
            continue
        right = pid.endswith('.R')
        joy = f'(mood=={happy} or mood=={wink})' if right else f'(mood=={happy})'
        formulas = {'Blink':f'(mood=={closed}) if mood else blink',
                    'Joy':joy,'Wide':f'mood=={surprise}','Shy':f'mood=={shy}',
                    'Down':'down','Up':'up','Rise':'max(0,-ly)','Fall':'max(0,ly)',
                    'Out':'max(0,-lx)' if right else 'max(0,lx)',
                    'In':'max(0,lx)' if right else 'max(0,-lx)'}
        if not pid.startswith(('Iris.','Spark.')):
            # An expression or a blink closes this aperture in head space.
            # Keep gaze independent from the changing shape of the eyelids.
            opening = f'(1-({formulas["Blink"]})-({joy})-(mood=={surprise})-(mood=={shy}))'
            formulas.update(Down='down*'+opening,Up='up*'+opening)
        for key in list(ob.data.shape_keys.key_blocks)[1:]:
            driven(key,'value',formulas[key.name])
    rig.update_tag()
    bpy.context.scene.frame_set(1)
    # Blender skips deformation evaluation on hidden objects. Delay the
    # visibility drivers until both sets of locks have passed the rig check.
    def hair_switch():
        for name, expr in [('Fringe','swept'),('Swept','1-swept')]:
            for attr in ['hide_viewport','hide_render']:
                driven(surfaces[name],attr,expr)
        bpy.context.scene.frame_set(1)
    return hair_switch
