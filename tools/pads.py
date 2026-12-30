"""Original molded pad and machined slider caps, viewed straight on.

Run from the project root with Blender 4.3 and ImageMagick 7:
  blender -b --factory-startup -t 4 -P tools/pads.py

Only the solid faces cast into the image. The browser supplies the contact
shadow against the case, and the printing and velocity indicator on each pad.
"""
import math
import os
from pathlib import Path
import subprocess
import tempfile

import bpy
from mathutils import Vector

DEST = Path(os.environ.get("CAP_DEST", Path(__file__).resolve().parents[1] / "src/assets"))
SAMPLES = int(os.environ.get("CAP_SAMPLES", "28"))
SCALE = int(os.environ.get("CAP_SCALE", "2"))


def softbox(position, width, height, power, color):
    bpy.ops.object.light_add(type="AREA", location=position)
    lamp = bpy.context.object
    lamp.data.shape = "RECTANGLE"
    lamp.data.size, lamp.data.size_y = width, height
    lamp.data.color, lamp.data.energy = color, power
    lamp.rotation_euler = (Vector((0, 0, .25)) - lamp.location).to_track_quat("-Z", "Y").to_euler()


def setup(name, width, height):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.name = name
    s.render.engine = "CYCLES"
    s.render.threads_mode = "FIXED"
    s.render.threads = 4
    s.cycles.samples = SAMPLES
    s.cycles.max_bounces = 3
    s.cycles.use_denoising = False
    s.cycles.use_adaptive_sampling = False
    s.render.image_settings.file_format = "PNG"
    s.render.image_settings.color_mode = "RGBA"
    s.render.film_transparent = True
    s.render.resolution_percentage = 100
    s.render.resolution_x = width * SCALE
    s.render.resolution_y = height * SCALE
    s.view_settings.view_transform = "Khronos PBR Neutral"
    s.world = bpy.data.worlds.new("Neutral studio")
    s.world.use_nodes = True
    s.world.node_tree.nodes["Background"].inputs["Color"].default_value = (.050, .055, .065, 1)
    bpy.ops.object.camera_add(location=(0, 0, 7))
    s.camera = bpy.context.object
    s.camera.data.type = "ORTHO"
    s.camera.data.ortho_scale = 2.02 * max(1, width / height)
    return s


def surface(name, color, roughness, metallic=0, grain=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    shader = nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = roughness
    shader.inputs["Metallic"].default_value = metallic
    if grain:
        rubber = grain == "rubber"
        tex = nodes.new("ShaderNodeTexCoord")
        stretch = nodes.new("ShaderNodeVectorMath")
        stretch.operation = "MULTIPLY"
        stretch.inputs[1].default_value = (1, 1, 1) if rubber else (.04, 1, 1)
        noise = nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = 78 if rubber else 115
        noise.inputs["Detail"].default_value = 2
        noise.inputs["Roughness"].default_value = .58
        link(tex.outputs["Object"], stretch.inputs[0])
        link(stretch.outputs[0], noise.inputs["Vector"])
        bump = nodes.new("ShaderNodeBump")
        bump.inputs["Distance"].default_value = .009 if rubber else .004
        bump.inputs["Strength"].default_value = .25 if rubber else .16
        link(noise.outputs["Fac"], bump.inputs["Height"])
        link(bump.outputs["Normal"], shader.inputs["Normal"])
        remap = nodes.new("ShaderNodeMapRange")
        remap.inputs["To Min"].default_value = roughness - .12
        remap.inputs["To Max"].default_value = roughness + .12
        link(noise.outputs["Fac"], remap.inputs["Value"])
        link(remap.outputs["Result"], shader.inputs["Roughness"])
    return mat


def solid(name, vertices, faces, material, bevel=0):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(material)
    for face in mesh.polygons:
        face.use_smooth = True
    if bevel:
        edge = obj.modifiers.new("Machined edge", "BEVEL")
        edge.width = bevel
        edge.segments = 5
        edge.harden_normals = True
        edge = obj.modifiers.new("Weighted normals", "WEIGHTED_NORMAL")
        edge.keep_sharp = True
    return obj


def ring(width, height, radius, x, y, z):
    for corner in range(4):
        cx = x + (1 if corner in (0, 3) else -1) * (width/2 - radius)
        cy = y + (1 if corner < 2 else -1) * (height/2 - radius)
        for step in range(17):
            angle = (corner + step/16)*math.pi/2
            yield (cx + radius*math.cos(angle), cy + radius*math.sin(angle), z)


def pad(orange):
    color = (.995, .088, .014) if orange else (.074, .076, .078)
    mat = surface("Pigmented silicone", color, .49, grain="rubber")
    # The tapered skirt is slightly deeper along the lower and right edges.
    # Cross sections blend into a broad rolled lip and a gently crowned face.
    profile = [
        (.010, .000, .00, .175), (0, .035, .00, .180),
        (.020, .065, .20, .176), (.035, .155, .65, .171),
        (.049, .210, .94, .166), (.056, .244, 1., .161),
        (.067, .269, 1., .151), (.084, .289, 1., .137),
        (.106, .301, 1., .120), (.134, .307, 1., .111),
        (.168, .310, 1., .112), (.255, .313, 1., .150),
        (.430, .316, 1., .195), (.680, .318, 1., .220)
    ]
    vertices, faces = [], []
    count = 68
    for inset, z, shift, radius in profile:
        start = len(vertices)
        vertices.extend(ring(2.86-2*inset, 2-2*inset, radius, -.023*shift, .032*shift, z))
        if start:
            for i in range(count):
                a, b = start+i, start+(i+1)%count
                faces.append((a-count, b-count, b, a))
    faces += [tuple(reversed(range(count))), tuple(range(start, start+count))]
    solid("Molded key", vertices, faces, mat)
    softbox((-3.6, 4.2, 5.1), 4.6, 3.8, 507, (1, .97, .935))
    softbox((-4.2, 1.2, 2), 1.2, 3.4, 63, (.88, .94, 1))
    softbox((.4, 4.4, 1.7), 4, .88, 65, (.94, .97, 1))
    softbox((4.7, -1., 3.8), 2.2, 3.8, 52, (1, .985, .97))


def rail(name, width, profile, mat, bevel):
    n = len(profile)
    vertices = [(x,y,z) for x in (-width/2, width/2) for y,z in profile]
    faces = [(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    faces += [tuple(reversed(range(n))), tuple(range(n,2*n))]
    solid(name,vertices,faces,mat,bevel)


def strip(name, width, y, depth, z, thickness, mat, bevel):
    a, b = y-depth/2, y+depth/2
    rail(name, width, [(a,z),(b,z),(b,z+thickness),(a,z+thickness)], mat, bevel)


def slider():
    shoe = surface("Black foot", (.008,.009,.01), .41)
    carbon = surface("Brushed graphite", (.143,.149,.161), .41, .68, "brushed")
    silver = surface("Burnished aluminium", (.48,.49,.51), .27, .90, "brushed")
    black = surface("Index inset", (.012,.013,.015), .44)
    porcelain = surface("White enamel", (.88,.89,.89), .3)
    strip("Mount", 1.72, 0, 2, 0, .15, shoe, .067)
    profile = [(-.974,.085),(.974,.085),(.974,.30),(.942,.36),(.852,.393),(.76,.402),
               (.635,.394),(.36,.316),(.207,.297),(-.207,.297),(-.36,.316),(-.635,.394),
               (-.76,.402),(-.852,.393),(-.942,.36),(-.974,.30)]
    rail("Alloy saddle",1.68,profile,silver,.029)
    rail("Anodized face",1.594,[(y*.97,z+.024) for y,z in profile],carbon,.026)
    strip("Recessed divider",1.60,0,.402,.28,.054,black,.011)
    strip("Flush position mark",1.611,0,.098,.318,.022,porcelain,.006)
    for side in [-1,1]:
        for i in range(3):
            t = .48+.103*i
            strip("Milled grip",1.49,side*t,.052,.362+.026*i,.035,carbon,.014)
    softbox((.3,.5,6.3),3.5,2,34,(1,.98,.95))
    softbox((-3.2,3.4,4.2),3.1,2.4,245,(1,.971,.953))
    softbox((3.7,-1.2,3.2),1.5,3.4,105,(.87,.93,1))
    softbox((0,3.6,1.5),4.2,.63,120,(1,.99,.96))
    softbox((0,-4.5,1.7),4.2,.55,46,(.94,.96,1))


with tempfile.TemporaryDirectory() as tmp:
    DEST.mkdir(parents=True,exist_ok=True)
    for name,w,h in [("ss-pad-dark",429,300),("ss-pad-orange",429,300),("ss-fade",172,200)]:
        scene=setup(name,w,h)
        if name=="ss-fade":
            slider()
        else:
            pad(name=="ss-pad-orange")
        png=Path(tmp)/(name+".png")
        scene.render.filepath=str(png)
        bpy.ops.render.render(write_still=True)
        subprocess.run(["magick",str(png),"-resize",f"{w}x{h}","-define","webp:lossless=true",
                        str(DEST/(name+".webp"))],check=True)
