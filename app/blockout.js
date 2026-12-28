// Tripo -> Blender blockout -> Wan reference pipeline (Cars Redline).
// Why: text-to-video drifts identity (angle, color, wheels, wing morphs).
// Lock geometry first: Tripo makes the car mesh, Blender renders a grey
// blockout driver video with exact camera + motion, Wan VACE follows the
// driver depth while the gated start frame locks identity and look.
// Honest status: VACE route is a free community ZeroGPU space, quota
// limited and unproven end to end in Vima. Until a driver render exists,
// Vima falls back to gated start frame + judge, and says so in the UI.

export const VACE_ROUTE = {
  id: "vace",
  name: "Wan 2.1 VACE control",
  // rurrence-wan-vvce host died (404, verified Dec 28 cycle). Live route
  // is fffiloni Wan2.1-VACE-1.3B; schema read from its gradio_api/info
  // and probe-verified Dec 28: uploads + queue join accepted, anonymous
  // ZeroGPU quota rejected the job (error null), same as Wan i2v spaces.
  // Token paste in Backstage is the unlock; until then unproven.
  host: "fffiloni-wan2-1-vace-1-3b.hf.space",
  ep: "generate",
  // data: [output_gallery [], src_video driver, src_mask null,
  //   ref_image_1 gated frame, ref_2 null, ref_3 null, prompt, negative,
  //   shift 16, steps 25, context 1, guide 5, seed,
  //   height "832", width "480", fps "16", frames "81"]
  size: "480*832",
  free: true,
  proven: false,
  note: "Free ZeroGPU space, 1.3B, portrait 480x832, driver video plus gated reference frame. Anonymous quota rejects jobs; needs the HF token from Backstage. Without quota or a driver render, Vima uses gated start frame reference instead.",
};

export function tripoPrompt(car) {
  // Positive-only: negation words primed Flux into plates/silver (Dec 27
  // cycle); same risk in a mesh prompt, so describe only what must exist.
  return `${car}, single car, clean hard-surface mesh, correct proportions, ` +
    `gloss black wheels, smooth unmarked rear bumper, clean trunk lid, ` +
    `neutral studio turntable pose, watertight geometry for animation`;
}

export const BLOCKOUT_STEPS = [
  "1 Tripo: generate car mesh from the Tripo prompt (or image to 3D from the gated start frame). Export GLB. Reject meshes with wrong wheels, wing, or plate geometry. No Tripo account: procedural sedan blockout renders the same driver (angle/motion only, proven Dec 28), identity still comes from the gated start frame.",
  "2 Blender: import GLB, scale to real car length, matte grey clay material, wheels as separate objects so they can spin.",
  "3 Blender blockout: animate exact shot, rear three-quarter held, car path, wheel rotation matched to ground speed, handheld camera shake keyframed, never smooth orbit. Leg 1 model-to-real: car scale grows 0.22 to 1.0 (smoothstep, frames 16-64 of 80) while sill and window frame sink away and 50mm lens, camera behind-left pulls back 1.55m to 6.85m (side 0.85 to 3.15m, aim offset +0.38m at full scale) so whole car and both taillights hold at both scales; window frame uprights sit on the far side of the sill (near side puts them behind camera, invisible) and sink frames 18-48. Proven render Dec 28 03:55 cycle, leg1-driver.mp4 480x832 16fps 80 frames.",
  "4 Render driver: 480x832, 16fps, grey clay on plain background, plus first and last frame stills. Headless without libEGL, EEVEE aborts: Cycles CPU 12 samples no denoise renders the clay driver anywhere (proven Dec 28); PNG sequence plus ffmpeg avoids truncated mp4. This driver carries motion and angle only, no look.",
  "5 Wan VACE: driver video plus gated start frame as identity reference, prompt carries wet night look. Depth preprocess inside VACE locks motion to blockout.",
  "6 Judge identity vs blockout: angle, wheel position, color, no wing, no plate. Fail rerolls, never ships drift.",
  "Fallback when no driver render or VACE quota out: gated start frame into Wan image to video, same judge. Weaker control, labeled honestly in UI.",
];

// Identity judge spec: finished frames compared against blockout + gate.
export function blockoutJudgeSpec(car) {
  return `same exact ${car} as reference, rear three-quarter angle held like blockout, ` +
    `black wheels in correct positions and turning, same color, no wing or spoiler, ` +
    `no license plate, no text, wet night environment, imperfect handheld camera`;
}

export function blockoutSpec(car, format = "model-to-real") {
  return {
    pipeline: "tripo-blender-wan",
    car, format,
    tripo_prompt: tripoPrompt(car),
    blender: {
      import: "GLB from Tripo, real-world scale, clay grey material, wheels separate",
      camera: "rear three-quarter held, handheld shake keyframes, 50mm lens, pull-back matched to scale growth",
      motion: format === "model-to-real"
        ? "diecast scale on windowsill plane, rolls forward, scale grows to real car, same angle through transition, then wet street drive"
        : "car drives forward, wheels rotate at ground speed, background planes stream past",
      render: "480x832 portrait, 16fps, driver.mp4 plus first.png last.png, plain background",
    },
    wan: {
      route: VACE_ROUTE.name, host: VACE_ROUTE.host, endpoint: VACE_ROUTE.ep,
      inputs: "prompt + gated start frame + end frame + blockout driver video",
      fallback: "gated start frame into Wan image to video when driver or quota missing",
    },
    judge: blockoutJudgeSpec(car),
    steps: BLOCKOUT_STEPS,
  };
}

// Blender Python: builds the blockout scene around an imported car GLB.
// Run inside Blender scripting workspace, set CAR_GLB path first.
export function blenderScript(car) {
  return `# Vima blockout driver render: ${car}
# 1. Set CAR_GLB to your Tripo export. 2. Run in Blender Scripting.
# 3. Render Animation -> driver.mp4 (480x832, 16fps) for Wan VACE.
import bpy, math
CAR_GLB = "/path/to/tripo-car.glb"
FPS, FRAMES = 16, 80  # 5s leg
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = FPS
scene.frame_start, scene.frame_end = 1, FRAMES
scene.render.resolution_x, scene.render.resolution_y = 480, 832
# EEVEE_NEXT only exists in Blender 4.2+; 4.0/4.1 call it BLENDER_EEVEE
# and raise on the new name (verified Dec 28 cycle, Blender 4.0.2).
try:
    scene.render.engine = "BLENDER_EEVEE_NEXT"
except Exception:
    scene.render.engine = "BLENDER_EEVEE"
# Headless VM without libEGL: EEVEE aborts at render. Fallback that
# rendered the proven Dec 28 driver: Cycles CPU, 12 samples, no denoise.
# scene.render.engine = "CYCLES"; scene.cycles.samples = 12
# scene.cycles.use_denoising = False; scene.cycles.device = "CPU"
scene.render.filepath = "//driver.mp4"
scene.render.image_settings.file_format = "FFMPEG"
scene.render.ffmpeg.format = "MPEG4"
# Clay material: geometry and motion only, look comes from Wan + gate frame
clay = bpy.data.materials.new("clay"); clay.use_nodes = True
clay.node_tree.nodes["Principled BSDF"].inputs[0].default_value = (0.45,0.45,0.47,1)
bpy.ops.import_scene.gltf(filepath=CAR_GLB)
car = [o for o in bpy.context.selected_objects if o.type == "MESH"]
for o in car:
    o.data.materials.clear(); o.data.materials.append(clay)
# Normalize: Tripo exports arrive at arbitrary scale/offset. Scale longest
# horizontal axis to 4.7m, center on origin, wheels resting on z=0.
from mathutils import Vector
pts = [o.matrix_world @ Vector(c) for o in car for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
s = 4.7 / max(hi.x - lo.x, hi.y - lo.y)
root = bpy.data.objects.new("car_root", None); scene.collection.objects.link(root)
for o in car:
    o.parent = root
    o.matrix_parent_inverse = root.matrix_world.inverted()
root.scale = (s, s, s)
root.location = (-(lo.x + hi.x) / 2 * s, -(lo.y + hi.y) / 2 * s, -lo.z * s)
bpy.context.view_layer.update()
# Ground plane (plain for depth; look comes from Wan + gate frame)
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 7, 0))
ground = bpy.context.object; ground.data.materials.append(clay)
# Car path: rolls forward 14m, rear three-quarter held by tracking camera.
# Assumes car forward is +Y after import; rotate root z if Tripo faced +X.
base = root.location.copy()
root.keyframe_insert("location", frame=1)
root.location = base + Vector((0, 14, 0)); root.keyframe_insert("location", frame=FRAMES)
root.location = base
# Wheels: spin matched to ground speed (name wheel objects wheel_* in Tripo
# cleanup; radius from each wheel bbox height, spin about local X)
for o in car:
    if "wheel" in o.name.lower():
        r = max(o.dimensions.z, 0.2) / 2
        o.rotation_euler.x = 0; o.keyframe_insert("rotation_euler", frame=1)
        o.rotation_euler.x = -14 / r; o.keyframe_insert("rotation_euler", frame=FRAMES)
        o.rotation_euler.x = 0
# Camera: rear three-quarter, Track To the car so framing holds while it
# moves, handheld shake keyframed on location, never smooth orbit
cam_data = bpy.data.cameras.new("cam"); cam_data.lens = 35
cam = bpy.data.objects.new("cam", cam_data); scene.collection.objects.link(cam)
scene.camera = cam
track = cam.constraints.new("TRACK_TO"); track.target = root
track.track_axis = "TRACK_NEGATIVE_Z"; track.up_axis = "UP_Y"
import random; random.seed(42)
for f in range(1, FRAMES + 1, 4):
    t = (f - 1) / (FRAMES - 1)
    # Behind-left, matching the gate fix wording (rear + left side, both
    # taillights). +X put the camera on the right, contradicting the gate.
    # Distance verified Dec 28 render: -3.3/-5.4 cropped the car and hid
    # one taillight; -4.1/-7.4 keeps whole car + both taillights in frame.
    cam.location = (-4.1 + random.uniform(-0.07,0.07), 14*t - 7.4 + random.uniform(-0.07,0.07), 1.65 + random.uniform(-0.05,0.05))
    cam.keyframe_insert("location", frame=f)
# Sun BEFORE stills: it used to be added after, so first/last reference
# stills rendered near-black while the driver video was lit (Dec 28).
sun = bpy.data.lights.new("sun", "SUN"); sun.energy = 3
so = bpy.data.objects.new("sun", sun); scene.collection.objects.link(so)
so.rotation_euler = (math.radians(50), 0, math.radians(30))
world = bpy.data.worlds.new("w"); scene.world = world
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.08, 0.09, 0.12, 1)
# First/last stills for Wan start/end reference, then restore video output
for f, name in ((1, "//first.png"), (FRAMES, "//last.png")):
    scene.frame_set(f)
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = name
    bpy.ops.render.render(write_still=True)
scene.render.image_settings.file_format = "FFMPEG"
scene.render.filepath = "//driver.mp4"
scene.frame_set(1)
print("Vima blockout ready: render animation for driver.mp4, save frame 1 and last as stills")
`;
}
