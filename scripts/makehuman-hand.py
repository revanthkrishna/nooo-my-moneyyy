"""Exports a MakeHuman right hand (CC0) as assets/hands/right.glb, with the bone names our rig uses.

Run with Blender 4.2+ and the MPFB extension enabled (MakeHuman's plugin), e.g.
  Blender -b --python scripts/makehuman-hand.py -- assets/hands/right.glb
Builds a default MakeHuman body with its default skeleton, keeps only the right hand (cut at the
wrist; the animation adds its own forearm), renames the bones to WebXR hand joint names, adds a
bone at each fingertip, smooths the mesh one level and exports it."""
import sys
import bpy
import bmesh
from mathutils import Vector
from bl_ext.user_default.mpfb.services.humanservice import HumanService

out = sys.argv[sys.argv.index('--') + 1]

for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)
body = HumanService.create_human(mask_helpers=False, detailed_helpers=True, extra_vertex_groups=True, feet_on_ground=True, scale=0.1)
rig = HumanService.add_builtin_rig(body, "default")
print('WRIST', tuple(round(v, 3) for v in rig.data.bones['wrist.R'].head_local), 'ELBOW', tuple(round(v, 3) for v in rig.data.bones['lowerarm01.R'].head_local))

# Bake transforms and shape keys so the mesh is plain geometry in metres.
for o in (rig, body):
    o.select_set(True)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
if body.data.shape_keys:
    bpy.context.view_layer.objects.active = body
    body.shape_key_add(name='mix', from_mix=True)
    for kb in list(body.data.shape_keys.key_blocks):
        if kb.name != 'mix':
            body.shape_key_remove(kb)
    body.shape_key_remove(body.data.shape_keys.key_blocks['mix'])

FINGERS = ['index-finger', 'middle-finger', 'ring-finger', 'pinky-finger']
NAMES = {'wrist.R': 'wrist', 'finger1-1.R': 'thumb-metacarpal', 'finger1-2.R': 'thumb-phalanx-proximal', 'finger1-3.R': 'thumb-phalanx-distal'}
for i, f in enumerate(FINGERS):
    NAMES[f'metacarpal{i + 1}.R'] = f'{f}-metacarpal'
    for k, seg in enumerate(['phalanx-proximal', 'phalanx-intermediate', 'phalanx-distal']):
        NAMES[f'finger{i + 2}-{k + 1}.R'] = f'{f}-{seg}'
HAND = set(NAMES)

# Keep only vertices that belong mostly to the hand (and no helper geometry).
groups = {g.index: g.name for g in body.vertex_groups}
bm = bmesh.new()
bm.from_mesh(body.data)
deform = bm.verts.layers.deform.active
drop = []
for v in bm.verts:
    w = v[deform]
    names = {groups[i]: x for i, x in w.items()}
    if names.get('HelperGeometry', 0) > 0 or names.get('JointCubes', 0) > 0:
        drop.append(v); continue
    hand = sum(x for n, x in names.items() if n in HAND)
    total = sum(x for n, x in names.items() if n in rig.data.bones)
    if total == 0 or hand / total < 0.5:
        drop.append(v)
bmesh.ops.delete(bm, geom=drop, context='VERTS')
bm.to_mesh(body.data)
bm.free()
for g in list(body.vertex_groups):
    if g.name not in HAND:
        body.vertex_groups.remove(g)

# Skeleton: just the hand, renamed, with fingertip bones.
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode='EDIT')
eb = rig.data.edit_bones
for b in list(eb):
    if b.name not in HAND:
        eb.remove(b)
for f, distal in [('thumb', 'finger1-3.R')] + [(f, f'finger{i + 2}-3.R') for i, f in enumerate(FINGERS)]:
    d = eb[distal]
    tip = eb.new(f'{f}-tip')
    tip.head = d.tail
    tip.tail = d.tail + (d.tail - d.head).normalized() * 0.006
    tip.roll = d.roll
    tip.parent = d
    tip.use_connect = True
for old, new in NAMES.items():
    eb[old].name = new
bpy.ops.object.mode_set(mode='OBJECT')
for g in body.vertex_groups:  # Blender renames the vertex groups along with the bones; make sure
    if g.name in NAMES:
        g.name = NAMES[g.name]

# Smooth once (weights carry over), keeping the armature deform on top.
bpy.context.view_layer.objects.active = body
for m in list(body.modifiers):
    if m.type != 'ARMATURE':
        body.modifiers.remove(m)
sub = body.modifiers.new('smooth', 'SUBSURF')
sub.levels = 1
sub.render_levels = 1
bpy.ops.object.modifier_move_to_index(modifier='smooth', index=0)
bpy.ops.object.modifier_apply(modifier='smooth')
bpy.ops.object.shade_smooth()
body.name = 'Hand'
body.data.materials.clear()

bpy.ops.object.select_all(action='DESELECT')
rig.select_set(True)
body.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, use_selection=True, export_format='GLB', export_skins=True,
                          export_animations=False, export_morph=False, export_yup=True, export_materials='NONE')
print('LOC', tuple(rig.location), tuple(body.location), tuple(rig.scale), tuple(body.scale), body.parent.name if body.parent else None)
print('EXPORTED', out, len(body.data.vertices), 'verts,', len(rig.data.bones), 'bones')
