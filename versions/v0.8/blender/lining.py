"""Fit a separate fabric lining underneath the moving outer skirt."""
import bpy
import numpy as np
from model_data import C, CI, attr_values, set_points, transform
from paint import material_for
from topology import _ints


def make_lining(source,body,obj,group):
    # Follow the hips at a small normal offset. The garment has its own
    # vertices, colour, binding and visibility. No skin masking.
    geo = obj.data
    p = np.asarray(body.xyz)
    f = _ints(geo.loops,'vertex_index').reshape(-1,3)
    zones = _ints(geo.attributes['Body Region'].data,'value')
    keep = np.isin(zones,[4,5,6]) & (p[f,1].min(1)<-3.48) & (p[f,1].max(1)>-4.72)
    normal = transform(attr_values(geo.vertices,3,'normal'),CI,True)
    normal /= np.maximum(np.linalg.norm(normal,axis=1,keepdims=True),1.e-8)
    # Clip the top and both cuffs at fixed planes. Cache cut-edge vertices
    # so consecutive triangles share a continuous fabric rim.
    bones = ['hips','thigh.R','thigh.L']
    mapped,xyz,weights,cells = {},[],[],[]
    def point(a,b,t):
        key = (min(a,b),max(a,b))
        if key not in mapped:
            mapped[key] = len(xyz)
            x = p[a]*(1-t)+p[b]*t
            delta = normal[a]*(1-t)+normal[b]*t
            # A full outer offset would fold through the sharp concavity
            # where the two thigh loops meet. Reduce ease along the inseam.
            distance = np.hypot(x[0],.6*x[2])
            t0 = np.clip((distance-.168)/.18,0.,1.)
            ease = .0025+.0125*t0*t0*(3.-2.*t0)
            xyz.append(x+ease*delta)
            weights.append([(1-t)*body.weights[a].get(k,0)+t*body.weights[b].get(k,0) for k in bones])
        return mapped[key]
    for poly in f[keep]:
        vs = []
        for i,a in enumerate(poly):
            b = poly[(i+1)%3]
            y,z = p[a,1],p[b,1]
            if -4.72<=y<=-3.48:
                vs.append(point(a,a,0))
            for cut in (-4.72,-3.48):
                if (y-cut)*(z-cut)<0:
                    vs.append(point(a,b,(cut-y)/(z-y)))
        for i in range(1,len(vs)-1):
            cells.append((vs[0],vs[i],vs[i+1]))
    points = np.asarray(xyz)
    mesh = bpy.data.meshes.new('Lining')
    mesh.from_pydata(transform(points,C).tolist(),[],cells)
    mesh.update()
    mesh.polygons.foreach_set('use_smooth',np.ones(len(cells),dtype=np.bool_))
    item = bpy.data.objects.new('Lining · 裙装内衬',mesh)
    group.objects.link(item)
    item['hajimi_id'] = 'Lining'
    item.parent = obj.parent
    mod = item.modifiers.new('Hajimi · Rig','ARMATURE')
    mod.object = obj.parent
    for key,column in zip(bones,np.asarray(weights).T):
        vg = item.vertex_groups.new(name=key)
        for i in np.flatnonzero(column>1.e-7):
            vg.add([int(i)],float(column[i]),'REPLACE')
    # Cool shaded indigo with a narrow lighter woven edge.
    x,y,z = points.T
    light = np.exp(-np.square((abs(x)-.51)/.34))*np.clip(.6+z,0,1)
    edge = np.exp(-np.square((y+4.719)/.037))
    tone = np.array([.025,.019,.068])+light[:,None]*[.030,.024,.059]+edge[:,None]*[.083,.062,.124]
    layer = mesh.color_attributes.new(name='Hajimi',type='FLOAT_COLOR',domain='POINT')
    set_points(layer.data,np.c_[tone,np.ones(len(points))],'color')
    material_for(source,{'id':'Lining'},item,None)
    source.parts['Lining'] = dict(id='Lining',name='裙装内衬',rest=np.eye(4,dtype=int).ravel().tolist(),bones=bones)
    source.info['nodes'].append(dict(name='裙装内衬',parent=0,local=[0,0,0,0,0,0,1,1,1,1],part='Lining'))
    return item
