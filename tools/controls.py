"""Studio controls for Sample Sniffer.

From the project root, with Blender 4.3+ and ImageMagick installed:
    blender -b --factory-startup -t 6 -P tools/controls.py

Transparent images are fixed to the camera. A separate CSS needle turns,
so the encoders' lighting stays consistent throughout their travel.
"""
import math
import os
from pathlib import Path
import subprocess
import tempfile

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parent.parent
ASSETS = ROOT / 'src/assets'
SIZE = int(os.environ.get('SIZE', '640'))
SAMPLES = int(os.environ.get('SAMPLES', '64'))


def setup(name, aspect, span, elevation, target_z):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.name = name
    s.render.engine = 'CYCLES'
    s.render.resolution_x = SIZE
    s.render.resolution_y = round(SIZE / aspect)
    s.render.resolution_percentage = 100
    s.cycles.samples = SAMPLES
    s.cycles.max_bounces = 4
    s.cycles.use_denoising = False
    s.cycles.use_adaptive_sampling = False
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'PNG'
    s.render.image_settings.color_mode = 'RGBA'
    s.view_settings.view_transform = 'AgX'
    s.view_settings.look = 'AgX - Medium High Contrast'
    s.world = bpy.data.worlds.new('Softbox')
    s.world.use_nodes = True
    s.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.10,.11,.13,1)
    bpy.ops.object.camera_add(location=(0,-math.tan(math.radians(elevation))*8,8+target_z))
    camera = bpy.context.object
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = span
    camera.rotation_euler = (math.radians(elevation), 0, 0)
    s.camera = camera
    return s


def softbox(location, width, height, power, color=(1,1,1)):
    bpy.ops.object.light_add(type='AREA', location=location)
    obj = bpy.context.object
    obj.data.shape = 'RECTANGLE'
    obj.data.energy = power
    obj.data.size = width
    obj.data.size_y = height
    obj.data.color = color
    obj.rotation_euler = (Vector((0,0,.25))-obj.location).to_track_quat('-Z', 'Y').to_euler()


def material(name, value, metal, rough, tint=(.975,1,1.052)):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    p = m.node_tree.nodes['Principled BSDF']
    p.inputs['Base Color'].default_value = (*(v*value for v in tint),1)
    p.inputs['Roughness'].default_value = rough
    p.inputs['Metallic'].default_value = metal
    return m


def lathe_finish():
    m = material('Turned black anodized alloy', .075, .89, .34)
    n = m.node_tree.nodes
    link = m.node_tree.links.new
    p = n['Principled BSDF']
    p.inputs['Anisotropic'].default_value = .89
    tangent = n.new('ShaderNodeTangent')
    tangent.direction_type = 'RADIAL'
    tangent.axis = 'Z'
    link(tangent.outputs[0], p.inputs['Tangent'])
    uv = n.new('ShaderNodeTexCoord')
    r = n.new('ShaderNodeVectorMath')
    r.operation = 'LENGTH'
    link(uv.outputs['Object'], r.inputs[0])
    wave = n.new('ShaderNodeMath')
    wave.operation = 'MULTIPLY'
    wave.inputs[1].default_value = 290
    link(r.outputs['Value'], wave.inputs[0])
    sine = n.new('ShaderNodeMath')
    sine.operation = 'SINE'
    link(wave.outputs[0], sine.inputs[0])
    remap = n.new('ShaderNodeMath')
    remap.operation = 'MULTIPLY_ADD'
    remap.inputs[1].default_value = .043
    remap.inputs[2].default_value = .34
    link(sine.outputs[0], remap.inputs[0])
    link(remap.outputs[0], p.inputs['Roughness'])
    return m


def soften(obj, mat, size):
    obj.data.materials.append(mat)
    for face in obj.data.polygons:
        face.use_smooth = True
    if size:
        q = obj.modifiers.new('Milled edge','BEVEL')
        q.width = size
        q.segments = 5
        q.harden_normals = True
        q = obj.modifiers.new('Surface normals','WEIGHTED_NORMAL')
        q.keep_sharp = True
    return obj


def disc(radius, z, height, mat, bevel):
    bpy.ops.mesh.primitive_cylinder_add(vertices=192, radius=radius, depth=height, location=(0,0,z))
    return soften(bpy.context.object, mat, bevel)


def geometry(name, points, faces, mat, bevel=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(points, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.collection.objects.link(obj)
    return soften(obj, mat, bevel)


def flutes(mat):
    # A continuous rounded grip, including a chamfer along the top of each rib.
    profile = [
        (.895,.025,0),(.93,.04,.014),(.96,.068,.03),
        (.97,.12,.03),(.97,.43,.03),(.968,.461,.03),
        (.959,.488,.03),(.944,.506,.029),(.915,.525,.024),
        (.888,.541,.015),(.861,.553,.004),(.83,.555,0),
    ]
    teeth, segments = 40, 16
    step = teeth*segments
    points = []
    faces = []
    for j, (radius, z, depth) in enumerate(profile):
        for i in range(step):
            phase = 2*math.pi*i/step
            r = radius + depth*math.tanh(1.5*math.cos(teeth*phase))
            points.append((r*math.cos(phase), r*math.sin(phase), z))
            if j:
                a, b = j*step+i, j*step+(i+1)%step
                faces.append((a-step,b-step,b,a))
    geometry('Scalloped grip', points, faces, mat)


def encoder():
    s = setup('Encoder', 1, 2.12, 8, .285)
    grip = material('Satin grip', .018, .32, .34)
    black = material('Phenolic sleeve', .005, .16, .45)
    rim = material('Exposed metal', .45, .91, .25)
    graphite = material('Oxidized rim', .043, .87, .29)
    disc(.973,.058,.115,black,.04)
    disc(.855,.326,.52,black,.03)
    flutes(grip)
    disc(.855,.556,.069,graphite,.017)
    disc(.83,.588,.038,rim,.012)
    disc(.80,.605,.038,black,.009)
    disc(.786,.623,.034,lathe_finish(),.012)
    softbox((-3,3,5),3.5,2.2,365,(1,.973,.95))
    softbox((1.9,3.6,2.4),.85,3.3,160,(.83,.91,1))
    softbox((3,-3.6,3.6),1.7,3,135,(.96,.98,1))
    softbox((-3.4,-1.2,1.3),.72,3.9,47)
    return s


def fader():
    s = setup('Fader',2,2.48,7,.205)
    silver = material('Extruded alloy',.48,.83,.33)
    dark = material('Dark index inlay',.009,.31,.37)
    white = material('Porcelain index',.89,.08,.41)
    white.node_tree.nodes['Principled BSDF'].inputs['Emission Color'].default_value = (.6,.6,.6,1)
    white.node_tree.nodes['Principled BSDF'].inputs['Emission Strength'].default_value = .45

    def rail(name,width,py,mat,bevel):
        points = [(x,y,z) for x in (-width/2,width/2) for y,z in py]
        length = len(py)
        faces = [(i,(i+1)%length,(i+1)%length+length,i+length) for i in range(length)]
        faces.extend([tuple(reversed(range(length))),tuple(range(length,2*length))])
        geometry(name,points,faces,mat,bevel)

    def band(name,width,depth,center,base,top,mat,bevel):
        neg, pos = center-depth/2,center+depth/2
        rail(name,width,[(neg,base),(pos,base),(pos,top),(neg,top)],mat,bevel)

    band('Shoe',2.32,1.12,0,0,.125,dark,.043)
    rail('Saddle',2.28,[(-.558,.066),(.558,.066),(.558,.34),(.48,.407),(.405,.407),
                        (.196,.286),(.14,.276),(-.14,.276),(-.196,.286),
                        (-.405,.407),(-.48,.407),(-.558,.34)],silver,.026)
    band('Index inlay',2.292,.349,0,.162,.298,dark,.013)
    band('Indicator',2.27,.091,0,.293,.31,white,.005)
    for sign in (-1,1):
        band('Grip scoring',2.209,.028,sign*.445,.4,.412,dark,.005)
    softbox((-3,2.8,5),3.7,2.4,300,(1,.971,.949))
    softbox((3.7,-2.1,4),1.6,3.3,175,(.90,.94,1))
    softbox((0,-3.4,2),4.7,1.2,85)
    return s


with tempfile.TemporaryDirectory() as scratch:
    for build in (encoder,fader):
        scene = build()
        name = scene.name.lower()
        png = Path(scratch) / (name + '.png')
        scene.render.filepath = str(png)
        bpy.ops.render.render(write_still=True)
        subprocess.run(['magick',str(png),'-resize','320x>','-define','webp:lossless=true',
                        str(ASSETS/(name+'.webp'))],check=True)
