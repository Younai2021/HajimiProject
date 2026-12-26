"""Read the native VRoid rest coordinates before fitting them to Hajimi's rig.

The authoring source is an uncompressed VRM 1.0 export from VRoid Studio.
Keep the original shared point numbers, weights and expression deltas. The
Blender glTF importer normally splits these at material seams. Only the
first authoring pass reads this file. Publishing a .blend is self-contained.
"""
import json
from pathlib import Path
import struct
import numpy as np

ASSETS = Path(__file__).resolve().parents[1]/'assets'/'VRoid'
FORMAT = {5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}
WIDTH = {'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}


class Base:
    def __init__(self, path=None):
        self.path = Path(path) if path else ASSETS/'Hajimi.vrm'
        blob = self.path.read_bytes()
        magic,version,length,n,kind = struct.unpack_from('<4sIII4s',blob)
        if magic!=b'glTF' or version!=2 or length!=len(blob) or kind!=b'JSON':
            raise ValueError(f'Invalid binary glTF in {self.path.name}')
        self.gltf = json.loads(blob[20:20+n])
        self.meta = self.gltf['extensions']['VRMC_vrm']
        b,chunk = struct.unpack_from('<I4s',blob,20+n)
        if chunk!=b'BIN\0' or b+28+n!=length:
            raise ValueError('Missing VRM mesh buffer')
        self.bin = memoryview(blob)[28+n:]
        self.shapes = self.gltf['meshes'][0]['extras']['targetNames']
        self.preset = self.meta['expressions']['preset']

    def accessor(self, index):
        a = self.gltf['accessors'][index]
        v = self.gltf['bufferViews'][a['bufferView']]
        if v['buffer']!=0 or a.get('sparse') or a.get('normalized'):
            raise ValueError('Expected standard VRoid Studio geometry')
        width = WIDTH[a['type']]
        dtype = np.dtype(FORMAT[a['componentType']])
        stride = v.get('byteStride',dtype.itemsize*width)
        offset = v.get('byteOffset',0)+a.get('byteOffset',0)
        return np.ndarray((a['count'],width),dtype,buffer=self.bin,offset=offset,
                          strides=(stride,dtype.itemsize))

    def primitive(self, mesh_no, primitive_no):
        p = self.gltf['meshes'][mesh_no]['primitives'][primitive_no]
        if p.get('mode',4)!=4:
            raise ValueError('Expected triangles')
        attributes = {key:self.accessor(i) for key,i in p['attributes'].items()}
        attributes['indices'] = self.accessor(p['indices']).reshape(-1,3)
        return attributes

    def delta(self, key):
        target = self.gltf['meshes'][0]['primitives'][0]['targets'][self.shapes.index(key)]
        return self.accessor(target['POSITION'])

    def expression(self, name):
        return sum(self.delta(self.shapes[b['index']])*b['weight']
                   for b in self.preset[name]['morphTargetBinds'] if b['node']==0)
