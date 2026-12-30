"""Render the five rack hardware sprites with Blender 4.3 and ImageMagick.
Run blender -b --factory-startup -t 4 -P tools/rack_controls.py
The index line and cast shadow are applied by the controls in the browser.
"""
import os
import math
from pathlib import Path
import tempfile
import subprocess
import shutil

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1] / 'src/assets'
COLORS = {
    'orange': (1.0, .116, .012),
    'cream': (.84, .82, .764),
    'blue': (.037, .207, .595),
    'black': (.035, .038, .04),
}
TAU = math.tau


def studio(bolt):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.render.threads_mode = 'FIXED'
    scene.render.threads = 4
    scene.render.resolution_x = scene.render.resolution_y = int(os.getenv('SIZE', '480'))
    scene.render.resolution_percentage = 100
    scene.cycles.samples = int(os.getenv('SAMPLES', '28'))
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.view_settings.view_transform = 'Khronos PBR Neutral'
    scene.world = bpy.data.worlds.new('Room')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs['Color'].default_value = (.135, .139, .145, 1)
    angle = math.radians(8)
    z = .13 if bolt else .365
    bpy.ops.object.camera_add(location=(0, -math.sin(angle)*8, z+math.cos(angle)*8))
    scene.camera = camera = bpy.context.object
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 2.085 if bolt else 2.187
    camera.rotation_euler = (angle, 0, 0)

    def light(location, width, height, energy, color=(1, 1, 1)):
        bpy.ops.object.light_add(type='AREA', location=location)
        panel = bpy.context.object
        panel.data.shape = 'RECTANGLE'
        panel.data.size = width
        panel.data.size_y = height
        panel.data.energy = energy
        panel.data.color = color
        panel.rotation_euler = (Vector((0, 0, .4))-panel.location).to_track_quat('-Z', 'Y').to_euler()

    light((-1.75, 1.88, 3.55), 2.94, 2.42, 134, (1, .977, .943))
    if not bolt:
        light((-3.1, 2.1, 1.9), 1.02, 3.1, 58, (1, .98, .94))
    light((3.1, .5, 3.4), .76, 3.7, 44, (.86, .925, 1))
    light((-3.8, -1.8, 1.25), .95, 3.0, 32)
    light((1.6, -4.9, 1.8), 2.3, 2.25, 18, (.9, .95, 1))
    return scene


def finish(name, color, rough, metal=0, grain=.0017):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    graph = material.node_tree
    bsdf = graph.nodes['Principled BSDF']
    bsdf.inputs['Base Color'].default_value = (*color, 1)
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    coord = graph.nodes.new('ShaderNodeTexCoord')
    noise = graph.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 122 if metal else 94
    noise.inputs['Detail'].default_value = 2.0
    bump = graph.nodes.new('ShaderNodeBump')
    bump.inputs['Distance'].default_value = grain
    bump.inputs['Strength'].default_value = .48
    graph.links.new(coord.outputs['Object'], noise.inputs['Vector'])
    graph.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    graph.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])
    return material


def turn(name, profile, material, segments=240, shaping=None):
    """Revolve from the underside to the face. Third coordinate controls relief."""
    vertices, faces = [], []
    for j, (radius, z, *detail) in enumerate(profile):
        for i in range(segments):
            phi = TAU * i / segments
            r = radius + (detail[0]*shaping(phi) if detail else 0)
            vertices.append((r*math.cos(phi), r*math.sin(phi), z))
            if j:
                a = (j-1)*segments+i
                b = (j-1)*segments+(i+1) % segments
                faces.append((a, b, b+segments, a+segments))
    faces.append(tuple(reversed(range(segments))))
    faces.append(tuple(range(len(vertices)-segments, len(vertices))))
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.materials.append(material)
    for poly in mesh.polygons:
        poly.use_smooth = True
    return obj


def knob(color):
    dark = finish('Undercut', (.009, .0095, .01), .46)
    edge = finish('Satin gunmetal', (.21, .222, .23), .295, .91, .0007)
    grip = finish('Elastomer grip', tuple(v*.56 for v in color), .44)
    cap = finish('Fine-grain ABS', color, .397, grain=.00245)
    turn('Seat', [(.92, .0), (.962, .016), (.970, .04), (.963, .078), (.92, .095)], dark)
    turn('Grip', [(.945, .04), (.97, .06, .012), (.986, .087, .014),
                  (.987, .108, .014), (.987, .513, .014), (.981, .543, .013),
                  (.971, .562, .009), (.956, .581), (.939, .59), (.92, .595)], grip,
         96*8, lambda t: .80*math.cos(96*t))
    turn('Steel edge', [(.94, .545), (.954, .562), (.956, .58), (.954, .593),
                        (.948, .6), (.937, .604), (.91, .604)], edge)
    turn('Part line', [(.9, .595), (.932, .599), (.938, .61), (.93, .625)], dark)
    turn('Molded cap', [(.886, .601), (.925, .602), (.939, .608), (.945, .62),
                        (.947, .643), (.945, .68), (.939, .7), (.927, .721),
                        (.911, .737), (.891, .749), (.868, .757), (.839, .76),
                        (.79, .768), (.62, .784), (.47, .794), (.21, .806), (.095, .808)], cap)


def screw():
    washer = finish('Blackened seat', (.028, .03, .034), .41, .4)
    steel = finish('Nickel', (.48, .49, .49), .32, .92, .003)
    turn('Recess', [(.976, 0), (.992, .016), (.99, .039), (.965, .067), (.941, .073),
                    (.912, .064), (.879, .031), (.81, .03)], washer)
    # Shape the inward part of the profile as a real six-wall deep socket.
    turn('Socket head', [(.72, .035), (.835, .04), (.868, .057), (.878, .081),
                         (.867, .107), (.826, .146), (.736, .199), (.619, .235),
                         (.475, .255), (.425, .258), (.374, .258, .374), (.348, .25, .348),
                         (.318, .218, .318), (.314, .2, .314), (.314, .088, .314),
                         (.317, .081, .317), (.384, .077)], steel, 288,
         lambda phi: 1/math.cos((phi+.07) % (TAU/6)-TAU/12)-1)
    turn('Socket floor', [(.373, .06), (.373, .093)], finish('Socket shadow', (.008, .009, .01), .57))


with tempfile.TemporaryDirectory() as scratch:
    for key in os.getenv('PARTS', 'orange,cream,blue,black,bolt').split(','):
        bolt = key == 'bolt'
        scene = studio(bolt)
        if bolt:
            screw()
        else:
            knob(COLORS[key])
        png = Path(scratch) / 'finish.png'
        scene.render.filepath = str(png)
        bpy.ops.render.render(write_still=True)
        name = 'ss-bolt' if bolt else 'ss-knob-' + key
        subprocess.run([shutil.which('magick') or 'convert', str(png),
                        '-resize', '192x192' if bolt else '320x320',
                        '-define', 'webp:lossless=true', str(ROOT / (name+'.webp'))], check=True)
