# Run from project root with blender -b -t 8 -P tools/deck.py
# For the interactive tonearm, use ARM_ONLY=1 SIZE=1536 SAMPLES=128.
# Convert the transparent arm.png to src/assets/arm.webp with cwebp -q 96 -m 6.
import bpy, math, os
from math import cos,sin,pi
from mathutils import Vector
b=bpy
b.ops.wm.read_factory_settings(use_empty=True)
s=b.context.scene
s.render.engine='CYCLES'
s.cycles.samples=int(os.getenv("SAMPLES", "32")); s.cycles.max_bounces=4; s.cycles.use_denoising=False
s.render.resolution_x=s.render.resolution_y=int(os.getenv("SIZE","640"))
s.render.resolution_percentage=100
s.render.film_transparent=True
s.render.image_settings.file_format='PNG';s.render.image_settings.color_mode='RGBA'
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.world=b.data.worlds.new("Studio");s.world.use_nodes=True
s.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.20,.22,.26,1)
def material(name,rgb,metal=0,rough=.34,light=0):
 m=b.data.materials.new(name);m.use_nodes=True
 p=m.node_tree.nodes['Principled BSDF']; p.inputs['Base Color'].default_value=(*rgb,1)
 p.inputs['Roughness'].default_value=rough;p.inputs['Metallic'].default_value=metal
 if light: p.inputs['Emission Color'].default_value=(*rgb,1);p.inputs['Emission Strength'].default_value=light
 return m
def mono(name,v,metal=.7,rough=.33):return material(name,(v*.95,v,v*1.065),metal,rough)
silver=mono('machined alloy',.47,.91,.26)
bright=mono('polished edges',.76,.91,.17)
gun=mono('graphite',.084,.76,.32)
black=mono('black',.011,.45,.4)
rubber=mono('rubber',.011,.04,.68)
matte=mono('matte grey',.142,.54,.46)
ink=mono('ivory ink',.85,.05,.6)
fig=mono('ink grey',.55,.1,.4)
red=material('signal',(1,.043,.002),.14,.53)
led=material('neon',(1,.049,.002),.03,.32,3)
steel=mono('brush steel',.23,.68,.39)
# Anisotropic brushed aluminum
def brush(m):
 n=m.node_tree.nodes;l=m.node_tree.links.new
 vec=n.new('ShaderNodeTexCoord');v=n.new('ShaderNodeVectorMath');v.operation='MULTIPLY';v.inputs[1].default_value=(3,300,7)
 l(vec.outputs['Generated'],v.inputs[0]);a=n.new('ShaderNodeTexNoise');a.inputs['Scale'].default_value=4;a.inputs['Detail'].default_value=1
 l(v.outputs[0],a.inputs['Vector'])
 c=n.new('ShaderNodeValToRGB');c.color_ramp.elements[0].color=(.108,.115,.126,1);c.color_ramp.elements[1].color=(.20,.21,.24,1)
 l(a.outputs['Fac'],c.inputs[0]);l(c.outputs[0],n['Principled BSDF'].inputs['Base Color'])
brush(steel)
# Concentric groove index, paired angled light fans and microgroove modulation
vinyl=mono("long play",.009,.42,.38)
def groove(m):
 n=m.node_tree.nodes;l=m.node_tree.links.new
 def mathn(op,a,b=None):
  v=n.new('ShaderNodeMath');v.operation=op
  for i,x in enumerate([a,b]):
   if x is None:continue
   if isinstance(x,(float,int)):v.inputs[i].default_value=x
   else:l(x,v.inputs[i])
  return v.outputs[0]
 tex=n.new('ShaderNodeTexCoord');xyz=n.new('ShaderNodeSeparateXYZ');l(tex.outputs['Object'],xyz.inputs[0])
 x,y=xyz.outputs[0],xyz.outputs[1]
 a=mathn('ARCTAN2',y,x);r=mathn('SQRT',mathn('ADD',mathn('MULTIPLY',x,x),mathn('MULTIPLY',y,y)))
 def fan(ang,p):return mathn('POWER',mathn('ABSOLUTE',mathn('COSINE',mathn('ADD',a,ang))),p)
 v=mathn('ADD',mathn('MULTIPLY',fan(.96,10),.08),mathn('MULTIPLY',fan(.79,52),.09))
 v=mathn('ADD',v,mathn('MULTIPLY',fan(2.38,12),.038))
 bands=mathn('ADD',.82, mathn('MULTIPLY',mathn('SINE',mathn('MULTIPLY',r,138)),.18))
 f=mathn('ADD',.007,mathn('MULTIPLY',v,bands))
 # Mostly neutral vinyl with slight blue steel reflection
 rgb=n.new('ShaderNodeVectorMath');rgb.operation='MULTIPLY';rgb.inputs[1].default_value=(.90,.985,1.12)
 l(f,rgb.inputs[0]);p=n['Principled BSDF']
 l(rgb.outputs[0],p.inputs['Base Color']);l(rgb.outputs[0],p.inputs['Emission Color']);p.inputs['Emission Strength'].default_value=.27
groove(vinyl)
arm=[];base=[];group=base
def finish(o,m,bev=0,sm=False):
 group.append(o);o.data.materials.append(m)
 if sm:
  for f in o.data.polygons:f.use_smooth=True
 if bev:
  q=o.modifiers.new('fillet','BEVEL');q.width=bev;q.segments=3
  q=o.modifiers.new('normal','WEIGHTED_NORMAL');q.keep_sharp=True
 return o
def cube(x,y,z,w,h,d,m,bev=.015,ang=0):
 b.ops.mesh.primitive_cube_add(size=1,location=(x,y,z));o=b.context.object
 o.scale=(w,h,d);b.ops.object.transform_apply(location=False,rotation=False,scale=True)
 o.rotation_euler.z=ang
 return finish(o,m,bev)
def cyl(x,y,z,r,d,m,bev=.008,verts=96):
 b.ops.mesh.primitive_cylinder_add(vertices=verts,radius=r,depth=d,location=(x,y,z))
 return finish(b.context.object,m,bev,True)
def ring(x,y,z,r,t,m,N=128):
 b.ops.mesh.primitive_torus_add(major_radius=r,minor_radius=t,major_segments=N,minor_segments=8,location=(x,y,z))
 return finish(b.context.object,m,0,True)
def rod(start,end,r,m,be=.012):
 a=Vector(start);d=Vector(end)-a;o=cyl(*(a+d*.5),r,d.length,m,be,48);o.rotation_euler=d.to_track_quat('Z','Y').to_euler();return o
def screw(x,y,z,r=.09,angle=.41):
 cyl(x,y,z,r*1.16,.026,black,.011,32);cyl(x,y,z+.016,r,.03,silver,.012,32)
 for a in (angle,angle+pi/2):cube(x,y,z+.031,r*1.45,r*.29,.008,black,.002,a)
font_path='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
font=b.data.fonts.load(font_path) if os.path.isfile(font_path) else None
def text(x,y,z,txt,size=.13,m=ink):
 b.ops.object.text_add(location=(x,y,z));o=b.context.object;group.append(o)
 if font:o.data.font=font
 o.data.body=txt;o.data.align_x='CENTER';o.data.align_y='CENTER';o.data.size=size;o.data.materials.append(m)
def buttons(x,y):
 cyl(x,y,.095,.161,.13,black,.015,36);cyl(x,y,.155,.14,.074,bright,.024,36)
# square dark plinth
cube(0,0,-.30,9.99,9.99,.65,black,.22);cube(0,0,-.085,9.92,9.92,.29,steel,.12)
for x in (-4.67,4.67):
 for y in (-4.67,4.67):screw(x,y,.065,.086)
# disc and four rows of strobe dots
X,Y=-.8,.4
def disk(z,r,d,m,b=.012):return cyl(X,Y,z,r,d,m,b,256)
def rim(z,r,t,m):return ring(X,Y,z,r,t,m,256)
disk(.093,4.086,.055,black);disk(.143,4.038,.074,gun);rim(.177,4.005,.023,bright);disk(.169,3.965,.053,black)
for r,t,N in [(3.945,.033,238),(3.852,.048,214),(3.763,.026,268)]:
 verts=[];faces=[]
 for i in range(N):
  dx=X+r*cos(2*pi*i/N);dy=Y+r*sin(2*pi*i/N);offset=len(verts)
  for k in range(4):
   h=k*pi/8
   for j in range(9):verts.append((dx+t*cos(h)*cos(2*pi*j/9),dy+t*cos(h)*sin(2*pi*j/9),.194+t*sin(h)))
  for k in range(3):
   for j in range(9):
    p=offset+k*9+j;q=offset+k*9+(j+1)%9;faces.append((p,q,q+9,p+9))
  faces.append(tuple(offset+27+j for j in range(9)))
 mesh=b.data.meshes.new('dots');mesh.from_pydata(verts,[],faces);o=b.data.objects.new('dots',mesh);s.collection.objects.link(o);finish(o,bright,0,True)
rim(.207,3.698,.026,silver);disk(.24,3.679,.085,rubber);disk(.305,3.613,.07,black,.024)
disk(.343,3.56,.014,vinyl,.005)
for r in [1.27,1.32,1.39,1.84,2.21,2.74,3.17,3.47,3.53]:
 rim(.35,r,.011,black);rim(.35,r+.018,.004,gun)
disk(.354,1.27,.016,black)
disk(.37,1.18,.016,red,.006)
for r in [1.12,1.062,.54]:rim(.378,r,.009,black)
# Index mark across the outer ring.
cube(X,Y+.868,.388,.192,.51,.012,black,.004)
for k in range(4):cube(X+.154+.046*k,Y+.852,.388,.019,.28-k*.034,.012,black,.001)
text(X,Y-.802,.389,"A",.398,black)
disk(.385,.234,.024,red)
disk(.402,.16,.038,black);disk(.46,.092,.148,bright,.027)
# square transport, power and speed buttons
cube(-3.81,-4.17,.12,1.10,.87,.17,black,.068)
cube(-3.81,-4.16,.216,1.0,.77,.16,silver,.047)
cube(-3.81,-4.16,.286,.905,.672,.035,matte,.015)
text(-3.81,-4.15,.307,'START',.178);text(-3.81,-4.38,.31,'STOP',.124)
for x,word,lit in [(-2.69,'33',led),(-1.98,'45',black)]:
 cube(x,-4.25,.096,.60,.37,.08,black,.052)
 cube(x,-4.25,.159,.54,.31,.107,silver,.036)
 text(x,-3.9,.072,word,.202)
 cyl(x,-4.25,.215,.05,.012,lit,.005,32)
cyl(-4.27,-3.04,.13,.39,.13,black,.032);cyl(-4.27,-3.04,.22,.343,.09,led,.016)
cyl(-4.27,-3.04,.345,.34,.235,gun,.036);ring(-4.27,-3.04,.454,.279,.008,silver)
cube(-4.22,-2.88,.464,.03,.155,.01,ink,.003,-.28)
text(-3.61,-3.43,.068,'POWER',.142)
# pitch fader
cube(4.015,-2.12,.068,.45,4.02,.043,gun,.021)
cube(4.015,-2.12,.09,.123,3.78,.028,black,.008)
for i in range(-12,13):
 y=-2.12+i*.146
 cube(3.611,y,.08,.29 if not i%3 else .16,.019,.012,ink,.003)
 if not i%3:text(3.25,y,.075,str(abs(i)//3*2),.129)
text(4,-4.45,.066,'PITCH',.178)
cube(4.015,-2.12,.168,.846,.486,.203,black,.048);cube(4.015,-2.12,.268,.809,.42,.154,silver,.038)
cube(4.015,-2.12,.349,.756,.048,.016,black,.006)
for i in [-1,1]:cube(4.015,-2.12+.124*i,.349,.687,.016,.011,gun,.004)
cyl(3.25,-2.12,.085,.059,.03,led)
# popup light
cube(1.84,-4.08,.094,1.23,.521,.085,black,.035)
cube(1.84,-4.08,.15,1.155,.452,.071,gun,.03)
cyl(1.596,-4.08,.28,.176,.263,bright,.021)
cyl(2.147,-4.08,.20,.141,.09,silver,.019)
# arm mount and hardware
cx,cy=3.56,2.83
for z,r,h,m in [(.105,1.16,.11,gun),(.185,1.04,.11,black),(.247,.917,.136,silver),(.302,.844,.10,gun),(.387,.61,.214,black)]:
 cyl(cx,cy,z,r,h,m,.029)
for a in [0,2*pi/3,4*pi/3]:screw(cx+.991*cos(a),cy+.991*sin(a),.234,.068)
buttons(4.30,1.604)
text(3.96,1.16,.07,'ANTI-SKATE',.137)
cube(3.91,.61,.195,.761,.31,.31,black,.052)
cube(3.91,.61,.358,.624,.266,.117,silver,.033)
group=arm
# counterweight
rod((3.56,cy,.73),(3.574,4.535,.73),.126,bright)
for a,bb,r,m in [(3.61,4.368,.369,gun),(3.593,3.79,.393,black),(3.88,4.313,.375,silver),(4.34,4.39,.316,black)]:
 rod((3.56,a,.73),(3.56,bb,.73),r,m)
for i in range(-4,5):
 x=3.56+.078*i;cube(x,3.69,.73+math.sqrt(.393**2-(.078*i)**2),.022,.111 if i%2 else .165,.013,ink,.003)
# molded chrome S arm, round bearings and joints
verts=[(3.56,cy,.74),(3.56,1.94,.74),(3.43,1.31,.74),(2.35,.21,.74),(1.993,-.45,.74),(1.90,-1.03,.74)]
curve=b.data.curves.new('arm','CURVE');curve.dimensions='3D';curve.bevel_depth=.112;curve.bevel_resolution=6
spl=curve.splines.new('BEZIER');spl.bezier_points.add(len(verts)-1)
for pt,co in zip(spl.bezier_points,verts):pt.co=co;pt.handle_left_type=pt.handle_right_type='AUTO'
o=b.data.objects.new('arm',curve);s.collection.objects.link(o);group.append(o);o.data.materials.append(bright)
rod((2.85,cy,.747),(4.26,cy,.747),.178,silver)
for x in [3.042,4.088]:cube(x,cy,.717,.252,.634,.745,gun,.09);screw(x,cy,1.084,.067)
cyl(cx,cy,.835,.428,.414,silver,.041);cyl(cx,cy,1.04,.337,.124,gun,.037);ring(cx,cy,1.106,.25,.019,bright)
screw(cx,cy,1.12,.139)
rod((3.56,2.08,.74),(3.56,2.46,.74),.16,gun)
rod((1.99,-.52,.74),(1.88,-1.24,.74),.16,gun)
for j in range(4):rod((1.968-.018*j,-.694-.09*j,.74),(1.962-.018*j,-.738-.09*j,.74),.168,silver)
# Put the shoe, cartridge and both crossheads on the headshell's own axes.
# A world-horizontal pair of screws tilts against the end of the shell.
shell_angle=-.158
def shell(x,y):
 return (1.78+x*cos(shell_angle)-y*sin(shell_angle),
         -1.734+x*sin(shell_angle)+y*cos(shell_angle))
cube(*shell(0,.042),.535,.407,1.266,.217,black,.041,shell_angle)
cube(*shell(0,0),.716,.419,1.142,.136,gun,.04,shell_angle)
cube(*shell(0,-.516),.545,.361,.355,.19,red,.03,shell_angle)
for x in (-.102,.102):screw(*shell(x,-.256),.79,.065,shell_angle)
rod((1.89,-1.397,.718),(2.436,-1.608,.87),.051,bright)
rod((2.438,-1.608,.87),(2.584,-1.772,.935),.063,bright)
# The browser rotates this neutral pose around the same gimbal.
from mathutils import Matrix
pivot=Matrix.Translation((cx,cy,0))
motion=pivot @ Matrix.Rotation(math.radians(-6),4,"Z") @ pivot.inverted()
b.context.view_layer.update()
for o in arm:o.matrix_world=motion @ o.matrix_world
# studio
def area(pos,size,energy,tint,w):
 b.ops.object.light_add(type='AREA',location=pos);o=b.context.object;o.data.energy=energy;o.data.color=tint;o.data.shape='RECTANGLE';o.data.size=size;o.data.size_y=w;o.rotation_euler=(-Vector(pos)).to_track_quat('-Z','Y').to_euler()
area((-4,6,8),7,800,(1,.977,.929),3)
area((7,3,6),1.3,530,(.87,.90,1),8)
area((-4,-5,5),8,310,(1,.923,.85),1.1)
b.ops.object.camera_add(location=(0,0,20));s.camera=b.context.object;s.camera.data.type='ORTHO';s.camera.data.ortho_scale=10
def render(name):
 s.render.filepath=os.path.abspath("tools/"+name+".png");b.ops.render.render(write_still=True)
for o in arm:o.visible_camera=False
if os.getenv('ARM_ONLY')!='1':render('deck')
for o in arm:o.visible_camera=True
for o in base:o.visible_camera=False
render('arm')
